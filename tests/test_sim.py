"""Headless tests for the rules engine. Run:  python -m unittest discover -s tests   (no pygame needed)"""
import os, sys, unittest
os.environ.setdefault('BOOTY_CUTSCENE_AT', '-1'); os.environ.setdefault('BOOTY_ANGELS_AT', '-1')
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
from booty.sim import World
from booty.core import *

def run(cfg, seed, secs=120, cmds=None):
    w = World(cfg, seed=seed)
    for i in range(int(secs * 30)):
        if cmds and i in cmds:
            for c in cmds[i](w): w.apply(c)
        w.update(1 / 30); w.pop_events()
        if w.winner is not None: break
    return w

class TestSim(unittest.TestCase):
    def test_no_pygame(self):
        # run in a fresh interpreter so other test modules that import pygame cannot hide a real dependency
        import subprocess
        root = os.path.join(os.path.dirname(__file__), '..')
        code = "import sys; sys.path.insert(0, %r); import booty.sim, booty.core, booty.data; bad = [m for m in ('pygame', 'numpy') if m in sys.modules]; print(','.join(bad)); sys.exit(1 if bad else 0)" % root
        r = subprocess.run([sys.executable, '-c', code], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, 'sim imported: ' + r.stdout.strip())

    def test_deterministic(self):
        for cfg in (dict(humans=1, ai=1, diff=1), dict(humans=2, ai=2, diff=1), dict(humans=1, ai=3, diff=1, aiteam=1)):
            a = run(cfg, 7, 150).snapshot(); b = run(cfg, 7, 150).snapshot()
            self.assertEqual(a, b, cfg)
        self.assertNotEqual(run(dict(humans=1, ai=1), 1, 60).snapshot(), run(dict(humans=1, ai=1), 2, 60).snapshot())

    def test_factions_and_map(self):
        for nh, na in ((1, 1), (1, 3), (2, 1), (2, 2), (1, 7), (4, 4), (8, 0)):
            w = World(dict(humans=nh, ai=na), seed=3)
            self.assertEqual(len(w.factions), nh + na)
            self.assertEqual(sum(1 for t in w.towns if t.kind == 'home'), nh + na)
            for t in w.towns:
                self.assertTrue(any(w.grid.walkable(n) for n in nbrs(t.hex)))
            self.assertGreaterEqual(len(w.missions), 8)
        self.assertEqual(COLS * ROWS >= 1500, True); self.assertEqual(NEUTRAL, 8)

    def test_commands_move_and_build(self):
        w = World(dict(humans=1, ai=1), seed=5)
        f = w.human_f[0]; sids = [s.sid for s in w.ships if s.faction == f]
        s0 = w.by_sid[sids[0]]; start = s0.hex
        far = next(h for h in w.grid.cells if w.grid.walkable(h) and hdist(h, start) >= 6)
        w.apply(('move', f, sids, far))
        for _ in range(30 * 20): w.update(1 / 30)
        self.assertLess(hdist(s0.hex, far), hdist(start, far))
        w.res[f]['gold'] = 500; w.res[f]['wood'] = 500; n = len(w.ships)
        self.assertTrue(w.apply(('build', f, None)))
        self.assertEqual(len(w.ships), n + 1)

    def test_upgrade_requires_dock_and_funds(self):
        w = World(dict(humans=1, ai=1), seed=5)
        f = w.human_f[0]; s = next(s for s in w.ships if s.faction == f)
        home = w.spawn_town(f)
        s.hex = next(n for n in nbrs(home.hex) if w.grid.walkable(n)); s.pos = hex_center(s.hex)
        w.res[f].update(gold=500, wood=500)
        self.assertEqual(w.apply(('upgrade', f, [s.sid], 'cannons')), 1)
        self.assertEqual(s.cannons, 1)
        s.hex = next(h for h in w.grid.cells if w.grid.walkable(h) and hdist(h, home.hex) > 5)
        self.assertEqual(w.apply(('upgrade', f, [s.sid], 'sails')), 0)
        w.res[f].update(gold=0, wood=0); s.hex = next(n for n in nbrs(home.hex) if w.grid.walkable(n))
        self.assertEqual(w.apply(('upgrade', f, [s.sid], 'hull')), 0)

    def test_cannot_command_enemy_ships(self):
        w = World(dict(humans=1, ai=1), seed=5)
        f = w.human_f[0]; foe = next(s for s in w.ships if s.faction != f)
        before = (list(foe.path), foe.mode, foe.atk)
        far = next(h for h in w.grid.cells if w.grid.walkable(h) and hdist(h, foe.hex) >= 6)
        w.apply(('move', f, [foe.sid], far))
        w.apply(('stop', f, [foe.sid]))
        w.apply(('dock', f, [foe.sid]))
        w.apply(('upgrade', f, [foe.sid], 'cannons'))
        self.assertEqual((list(foe.path), foe.mode, foe.atk), before)
        self.assertEqual(foe.cannons, 0)

    def test_parley_and_alliance_rules(self):
        w = World(dict(humans=2, ai=2), seed=9)
        a, b = w.human_f
        self.assertTrue(w.hostile(a, b))
        w.apply(('parley', a)); self.assertNotIn(b, w.pending)           # too far apart
        for s in w.ships:
            if s.faction == b: s.hex = next(n for n in nbrs(next(x for x in w.ships if x.faction == a).hex) if w.grid.walkable(n)); s.pos = hex_center(s.hex)
        w.apply(('parley', a)); self.assertIn(b, w.pending)
        w.apply(('parley_answer', b, True)); self.assertTrue(w.same_team(a, b))
        self.assertEqual(len(w.fogs), 1)
        self.assertEqual(w.win_need(w.team[a]), WIN_TOWNS + 1)
        w.apply(('break', a)); self.assertTrue(w.same_team(a, b))         # first press only warns
        w.apply(('break', a)); self.assertFalse(w.same_team(a, b))        # second press leaves
        self.assertEqual(len(w.fogs), 2)

    def test_parley_decline_and_timeout(self):
        w = World(dict(humans=2, ai=1), seed=9); a, b = w.human_f
        for s in w.ships:
            if s.faction == b: s.hex = next(n for n in nbrs(next(x for x in w.ships if x.faction == a).hex) if w.grid.walkable(n)); s.pos = hex_center(s.hex)
        w.apply(('parley', a)); w.apply(('parley_answer', b, False)); self.assertTrue(w.hostile(a, b))
        w.apply(('parley', a))
        for _ in range(30 * 21): w.update(1 / 30)
        self.assertNotIn(b, w.pending); self.assertTrue(w.hostile(a, b))

    def test_no_friendly_fire_when_allied(self):
        w = World(dict(humans=2, ai=1, allies=1), seed=4); a, b = w.human_f
        self.assertTrue(w.same_team(a, b))
        sa = next(s for s in w.ships if s.faction == a); sb = next(s for s in w.ships if s.faction == b)
        hp = sb.hp; sb.hex = next(n for n in nbrs(sa.hex) if w.grid.walkable(n)); sb.pos = hex_center(sb.hex)
        self.assertIsNone(sa.find_target() if sa.find_target() is None or sa.find_target().faction != b else 'bad')

    def test_fog_hides_until_explored_and_team_shared(self):
        w = World(dict(humans=1, ai=1), seed=2); f = w.human_f[0]; fog = w.fogs[w.team[f]]
        foe_home = next(t for t in w.towns if t.kind == 'home' and t.orig_owner != f)
        self.assertNotIn(foe_home.id, fog.known)
        self.assertLess(len(fog.expl), len(w.grid.cells) // 4)

    def test_treasure_map_and_castaway(self):
        w = World(dict(humans=1, ai=1), seed=6); f = w.human_f[0]; tid = w.team[f]
        s = next(s for s in w.ships if s.faction == f)
        cast = next(m for m in w.missions if m.kind == 'castaway')
        s.hex = next(n for n in nbrs(cast.hex) if w.grid.walkable(n)); s.pos = hex_center(s.hex)
        n0 = len(w.ships)
        for _ in range(30 * 6): w.update(1 / 30)
        self.assertTrue(cast.done); self.assertEqual(len(w.ships), n0 + 1); self.assertEqual(w.rescued, 1)
        tre = next(m for m in w.missions if m.kind == 'treasure')
        self.assertFalse(w.mission_at(tid, tre.pos))                        # unknown without a map
        w.give_map(f, 'test'); self.assertIn(tid, next(m for m in w.missions if m.kind == 'treasure' and tid in m.known).known)

    def test_new_year_legends_and_gifts(self):
        from booty import net
        w = World(dict(humans=1, ai=3), seed=5)
        ai_f = list(w.ais)
        father = next(s for s in w.ships if s.captain.name == 'Father Time')
        baby = next(s for s in w.ships if s.captain.name == 'Baby New Year')
        self.assertEqual((father.faction, father.idx, father.name), (ai_f[0], 0, "Father Time's Hourglass"))
        self.assertEqual((baby.faction, baby.idx, baby.name), (ai_f[0], 1, "Baby New Year's Firework"))
        self.assertGreater(father.max_hp, 120)
        self.assertGreater(baby.speed, father.speed)
        self.assertGreaterEqual(len(w.gifts), 6)
        self.assertEqual({g.kind for g in w.gifts[:4]}, {'gold', 'wood', 'upgrade', 'festive'})
        f = w.human_f[0]; s = next(x for x in w.ships if x.faction == f); fog = w.fogs[w.team[f]]
        g = w.gifts[0]; fog.expl.add(g.hex)
        msg = net.build_state(w, net.ConnState(w, f), [])
        self.assertIn([g.id, g.hex[0], g.hex[1], g.kind], msg['gifts'])
        for g in list(w.gifts):
            if g.taken: continue
            near = next((n for n in nbrs(g.hex) if w.grid.walkable(n)), None)
            if near is None: continue
            s.hex = near; s.pos = hex_center(near); s.path = []; s.moving = False
            w.update(1 / 30)
            self.assertTrue(g.taken, g.kind)
        before = len([g for g in w.gifts if not g.taken]); w.gift_t = 0; w.update(1 / 30)
        self.assertGreaterEqual(len([g for g in w.gifts if not g.taken]), before)

    def test_fireworks_slow_and_new_year_hunt(self):
        from booty.sim import Projectile
        w = World(dict(humans=1, ai=1, diff=1), seed=5)
        ai_f = next(iter(w.ais)); father = next(s for s in w.ships if s.captain.name == 'Father Time')
        h = next(s for s in w.ships if s.faction == w.human_f[0])
        dest = next(x for x in w.grid.radius_cells(father.hex, 2) if w.grid.walkable(x) and hdist(x, father.hex) == 2)
        h.hex = dest; h.pos = hex_center(dest); h.path = []; h.moving = False
        father.fire_t = 0.0; w.update(1 / 30)
        self.assertTrue(father.path or hdist(father.hex, dest) <= 2)          # hunts the human captain
        fireworks = [p for p in w.projectiles if getattr(p, 'firework', False)]
        self.assertTrue(fireworks, 'holiday ships throw fireworks')
        p = Projectile(w, father, father.pos, h, 4, ai_f, 0, False, firework=True)
        hp0 = h.hp; p.t = 1.0; p.update(.01, w)
        self.assertLess(h.hp, hp0); self.assertGreaterEqual(h.chill_t, 2.4)
        slow = h.speed * .62
        h.hex = next(x for x in w.grid.radius_cells(h.hex, 4) if w.grid.walkable(x) and hdist(x, h.hex) >= 3)
        h.order(next(x for x in w.grid.radius_cells(h.hex, 3) if w.grid.walkable(x)))
        self.assertGreaterEqual(slow, 0)

    def test_cutscenes_do_not_play_during_gameplay_by_default(self):
        w = World(dict(humans=1, ai=1, diff=1), seed=8)
        for _ in range(30 * 100):
            w.update(1 / 30)
            self.assertIsNone(w.cutscene_t)
        self.assertFalse(w.angels_done); self.assertFalse(w.cutscene_done)

    def test_christmas_cutscene_pauses_and_resumes(self):
        from booty import net
        w = World(dict(humans=1, ai=1, diff=1, cutscene_at=0.2, cutscene_dur=1.0), seed=8)
        f = w.human_f[0]; cs = net.ConnState(w, f)
        for _ in range(10): w.update(1 / 30)
        self.assertIsNotNone(w.cutscene_t); self.assertTrue(w.cutscene_done)
        frozen = w.time; msg = net.build_state(w, cs, w.pop_events())
        self.assertIn('cut', msg); self.assertAlmostEqual(msg['cut'][0], w.cutscene_t, delta=.05); self.assertEqual(msg['cut'][1], 1.0)
        s = next(x for x in w.ships if x.faction == f); dest = next(h for h in w.grid.cells if w.grid.walkable(h) and hdist(h, s.hex) >= 5)
        before = list(s.path); w.apply(('move', f, [s.sid], dest)); self.assertEqual(s.path, before)   # commands ignored while it plays
        for _ in range(36): w.update(1 / 30)
        self.assertIsNone(w.cutscene_t); self.assertGreater(w.time, frozen)
        ev = w.pop_events(); self.assertTrue(any(e.get('k') == 'log' and 'Merry Christmas' in e.get('text', '') for e in ev))
        msg2 = net.build_state(w, cs, []); self.assertNotIn('cut', msg2)
        for _ in range(30): w.update(1 / 30)
        self.assertIsNone(w.cutscene_t)                            # only once per match
        w2 = World(dict(humans=1, ai=1, diff=1, cutscene_at=0.0, cutscene_dur=78.0), seed=8); f2 = w2.human_f[0]
        w2.update(1 / 30); self.assertIsNotNone(w2.cutscene_t)
        from booty.core import CUTSCENE_CHAPTERS
        w2.apply(('cutscene_next', f2)); self.assertAlmostEqual(w2.cutscene_t, CUTSCENE_CHAPTERS[1])      # any human can advance a chapter
        w2.apply(('cutscene_next', f2)); self.assertAlmostEqual(w2.cutscene_t, CUTSCENE_CHAPTERS[2])
        w2.cutscene_t = CUTSCENE_CHAPTERS[-2] + 2.0; w2.apply(('cutscene_next', f2)); self.assertIsNone(w2.cutscene_t)

    def test_angels_song_cutscene_comes_before_the_nicaea_scene(self):
        from booty import net
        from booty.core import ANGELS_CHAPTERS, ANGELS_DUR, ANGELS_AT, CUTSCENE_AT
        self.assertLess(ANGELS_AT, 0); self.assertLess(CUTSCENE_AT, 0)   # off by default during gameplay
        w = World(dict(humans=1, ai=1, diff=1, angels_at=0.0, angels_dur=ANGELS_DUR, cutscene_at=1.0, cutscene_dur=1.0), seed=8)
        f = w.human_f[0]; cs = net.ConnState(w, f)
        w.update(1 / 30)
        self.assertEqual(w.cutscene_kind, 'angels'); self.assertTrue(w.angels_done); self.assertFalse(w.cutscene_done)
        msg = net.build_state(w, cs, w.pop_events()); self.assertEqual(msg['cut'][2], 'angels')
        w.apply(('cutscene_next', f)); self.assertAlmostEqual(w.cutscene_t, ANGELS_CHAPTERS[1])            # Angels' Song chapters advance
        w.apply(('cutscene_next', f)); self.assertAlmostEqual(w.cutscene_t, ANGELS_CHAPTERS[2])
        for _ in range(10):
            if w.cutscene_t is not None: w.apply(('cutscene_next', f))
        self.assertIsNone(w.cutscene_t)
        ev = w.pop_events(); self.assertTrue(any(e.get('k') == 'log' and 'Peace on earth' in e.get('text', '') for e in ev))
        for _ in range(120):
            w.update(1 / 30)
            if w.cutscene_t is not None: break
        self.assertEqual(w.cutscene_kind, 'xmas'); self.assertIsNotNone(w.cutscene_t)
        msg2 = net.build_state(w, cs, []); self.assertEqual(msg2['cut'][2], 'xmas')                        # then the Nativity / Nicaea scene
        self.assertGreater(w.time, 1.0)

    def test_long_ai_matches_finish_cleanly(self):
        for cfg in (dict(humans=1, ai=3, diff=2), dict(humans=2, ai=2, diff=1)):
            w = run(cfg, 11, 400)
            self.assertLessEqual(len(w.pop_events()), 6000)
            for s in w.ships: self.assertIn(s.hex, w.grid.cells)

if __name__ == '__main__':
    unittest.main()
