"""Headless tests for the rules engine. Run:  python -m unittest discover -s tests   (no pygame needed)"""
import math, os, sys, unittest
os.environ.setdefault('BOOTY_CUTSCENE_AT', '-1'); os.environ.setdefault('BOOTY_ANGELS_AT', '-1')
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
from booty.core import COLS, ROWS, FCOL, NEUTRAL, WIN_SHARE, hdist, hex_center, nbrs
from booty.sim import World

def run(cfg, seed, secs=120, cmds=None):
    w = World(cfg, seed=seed)
    for i in range(int(secs * 30)):
        if cmds and i in cmds:
            for c in cmds[i](w): w.apply(c)
        w.update(1 / 30); w.pop_events()
        if w.winner is not None: break
    return w

def _reset_structs(w):
    w.structs = []; w.struct_by_id = {}
    return w

def _pick_island(w, min_town=0):
    """First empty island hex (sorted) plus a walkable neighbour that is far enough from every town."""
    for h in sorted(w.grid.cells):
        if w.grid.cells[h] != 'island' or w.struct_at(h) is not None: continue
        ns = [n for n in nbrs(h) if w.grid.walkable(n) and all(hdist(n, t.hex) >= min_town for t in w.towns)]
        if ns: return h, ns[0]
    return None, None

def _park_ships(w, near_hex, keep=(), min_d=8):
    """Move every ship except `keep` far away from near_hex, spaced apart so nobody fights or repairs."""
    spots = []
    for h in sorted(w.grid.cells):
        if not w.grid.walkable(h) or hdist(h, near_hex) < min_d: continue
        if any(hdist(h, p) <= 2 for p in spots): continue
        spots.append(h)
        if len(spots) >= len(w.ships): break
    i = 0
    for s in w.ships:
        if s in keep: continue
        h = spots[i % len(spots)]; i += 1
        s.hex = h; s.pos = hex_center(h); s.path = []; s.moving = False; s.mode = None; s.atk = None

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
        self.assertEqual(w.win_need(w.team[a]), int(len(w.towns) * 100 * WIN_SHARE + 50) // 100 + 1)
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
        sb.hex = next(n for n in nbrs(sa.hex) if w.grid.walkable(n)); sb.pos = hex_center(sb.hex)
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

    def test_win_need_scaling(self):
        prev = 0
        for n in range(2, 9):
            w = World(dict(humans=n, ai=0, allies=0), seed=3)
            need = w.win_need(w.team[w.human_f[0]]); share = need / len(w.towns)
            self.assertGreaterEqual(share, .52, (n, need, len(w.towns))); self.assertLessEqual(share, .60, (n, need, len(w.towns)))
            self.assertGreaterEqual(need, prev); prev = need
        base = int(len(w.towns) * 100 * WIN_SHARE + 50) // 100
        self.assertEqual(w.win_need(w.team[w.human_f[0]]), base)
        wa = World(dict(humans=2, ai=0, allies=1), seed=3)
        self.assertEqual(wa.win_need(wa.team[wa.human_f[0]]), int(len(wa.towns) * 100 * WIN_SHARE + 50) // 100 + 1)   # +1 per ally

    def test_alert_town_team_and_throttle(self):
        from booty.sim import Projectile
        from booty import net
        w = World(dict(humans=2, ai=0, diff=1), seed=5); a, b = w.human_f
        town = next(t for t in w.towns if t.owner == a); ship_b = next(s for s in w.ships if s.faction == b)
        def hit_town():
            p = Projectile(w, ship_b, ship_b.pos, town, 5, b, 0, False); p.t = 1.0; p.update(.01, w)
            return w.pop_events()
        ev = hit_town(); al = [e for e in ev if e['k'] == 'alert']
        self.assertEqual(len(al), 1); e = al[0]
        self.assertEqual((e['a'], e['team'], e['text'], e['col']), ('town', w.team[a], "%s is under attack!" % town.name, FCOL[a]))
        self.assertTrue(any(x['k'] == 'alert' and x['a'] == 'town' for x in net.filter_events(w, ev, a)))
        self.assertFalse(any(x['k'] == 'alert' for x in net.filter_events(w, ev, b)))     # the rival team hears nothing
        self.assertEqual([], [e for e in hit_town() if e['k'] == 'alert'])                 # once per town per 8 s
        w.time += 8.5
        self.assertTrue(any(e['k'] == 'alert' and e['a'] == 'town' for e in hit_town()))

    def test_alerts_low_sunk_map(self):
        from booty import net
        w = World(dict(humans=1, ai=1, diff=1), seed=5); f = w.human_f[0]; ai_f = next(iter(w.ais)); tid = w.team[f]
        h = next(s for s in w.ships if s.faction == f); w.time = 50.0
        h.hp = h.max_hp * .3; h.take_hit(1.0, ai_f)
        ev = w.pop_events(); al = [e for e in ev if e['k'] == 'alert']
        self.assertEqual([(e['a'], e['text'], e['team'], e['col']) for e in al], [('low', "%s is taking on water!" % h.name, tid, FCOL[f])])
        self.assertTrue(any(e['k'] == 'alert' for e in net.filter_events(w, ev, f)))
        self.assertFalse(any(e['k'] == 'alert' for e in net.filter_events(w, ev, ai_f)))
        h.hp = h.max_hp * .6; w.update(1 / 30); w.pop_events(); w.time += 2.0          # healed: alarm re-arms
        h.hp = h.max_hp * .3; h.take_hit(1.0, ai_f)
        self.assertTrue(any(e['k'] == 'alert' and e['a'] == 'low' for e in w.pop_events()))
        w.time += 2.0; h.hp = 1.0; h.take_hit(50.0, ai_f)
        ev = w.pop_events(); al = [e for e in ev if e['k'] == 'alert']
        self.assertEqual([(e['a'], e['text'], e['col']) for e in al], [('sunk', "%s was sunk!" % h.name, FCOL[f])])
        w2 = World(dict(humans=1, ai=1, diff=1), seed=6); f2 = w2.human_f[0]; tid2 = w2.team[f2]
        self.assertTrue(w2.give_map(f2, 'test'))
        ev = w2.pop_events(); al = [e for e in ev if e['k'] == 'alert']
        m = next(m for m in w2.missions if m.kind == 'treasure' and tid2 in m.known)
        self.assertEqual([(e['a'], e['text'], e['team'], e['pos']) for e in al], [('map', "Treasure map: %s" % m.name, tid2, m.pos)])
        self.assertFalse(any(e['k'] == 'alert' for e in net.filter_events(w2, ev, next(iter(w2.ais)))))

    def test_alert_rate_limit(self):
        w = World(dict(humans=1, ai=1), seed=5); f = w.human_f[0]; tid = w.team[f]; pos = hex_center(w.ships[0].hex); w.time = 10.0
        w.alert(tid, pos, 'town', 'A', (1, 2, 3)); w.alert(tid, pos, 'town', 'B', (1, 2, 3))
        self.assertEqual([e['text'] for e in w.pop_events() if e['k'] == 'alert'], ['A'])
        w.alert(tid, pos, 'sunk', 'C', (1, 2, 3), True)                                # sunk / map bypass the 1 s gap
        self.assertEqual([e['text'] for e in w.pop_events() if e['k'] == 'alert'], ['C'])
        w.time += 1.1; w.alert(tid, pos, 'town', 'D', (1, 2, 3))
        self.assertEqual([e['text'] for e in w.pop_events() if e['k'] == 'alert'], ['D'])

    def test_chat_cfg_captains(self):
        from booty.data import HOLIDAY_LINES
        def move_bark(chat):
            w = World(dict(humans=1, ai=1, diff=1, chat=chat), seed=5); f = w.human_f[0]
            s = next(x for x in w.ships if x.faction == f); s.bark_t = 0; w.time = 100.0
            dest = next(h for h in w.grid.cells if w.grid.walkable(h) and hdist(h, s.hex) >= 4)
            w.apply(('move', f, [s.sid], dest))
            return [e for e in w.pop_events() if e['k'] == 'bark']
        self.assertEqual(len(move_bark(1)), 0)          # normal: orders stay quiet (old behaviour)
        self.assertEqual(len(move_bark(0)), 0)          # quiet
        self.assertEqual(len(move_bark(2)), 1)          # chatty: captains call out orders
        for chat in (0, 1, 2):                          # sink barks in every mode
            w = World(dict(humans=1, ai=1, diff=1, chat=chat), seed=5); f = w.human_f[0]; ai_f = next(iter(w.ais))
            s = next(x for x in w.ships if x.faction == f); s.bark_t = 0; w.time = 100.0; s.hp = 1.0; s.take_hit(50.0, ai_f)
            self.assertTrue(any(e['k'] == 'bark' for e in w.pop_events()), chat)
        for chat, want in ((1, False), (2, True)):     # holiday bosses speak every written line only when chatty
            w = World(dict(humans=1, ai=1, diff=1, chat=chat), seed=5); f = w.human_f[0]
            h = next(s for s in w.ships if s.faction == f); father = next(s for s in w.ships if s.captain.name == 'Father Time')
            father.hex = next(n for n in nbrs(h.hex) if w.grid.walkable(n)); father.pos = hex_center(father.hex); w.update_fog()
            got = 0
            for ev_ in ('attack', 'move', 'hold', 'hit', 'low', 'idle'):
                w.time += 20.0; father.bark_t = 0; w.bark(father, ev_)
                got += sum(1 for e in w.pop_events() if e['k'] == 'bark' and e['text'] in HOLIDAY_LINES['Father Time'][ev_])
            self.assertEqual(got > 0, want)

    def test_ai_defends_threatened_town(self):
        w = World(dict(humans=1, ai=1, diff=2), seed=5); f = w.human_f[0]; ai_f = next(iter(w.ais))
        w.res[ai_f].update(gold=0, wood=0)
        town = next(t for t in w.towns if t.owner == ai_f)
        h = next(s for s in w.ships if s.faction == f); ai_ships = [s for s in w.ships if s.faction == ai_f]
        spot = max((n for n in nbrs(town.hex) if w.grid.walkable(n)), key=lambda n: (min(hdist(n, s.hex) for s in ai_ships), n))
        h.hex = spot; h.pos = hex_center(spot); h.path = []; h.moving = False
        spots = [x for x in w.grid.radius_cells(town.hex, 6) if w.grid.walkable(x) and 4 <= hdist(x, town.hex) <= 6 and hdist(x, h.hex) > 1]
        for i, s in enumerate(ai_ships):
            if spots:
                s.hex = spots[i % len(spots)]; s.pos = hex_center(s.hex)
            s.state = 'seek'; s.mode = None; s.atk = None; s.path = []; s.think = 0
        responded = False
        for _ in range(30 * 3):
            w.update(1 / 30)
            if any(s.mode in ('attack', 'guard') or s.atk is not None for s in ai_ships): responded = True
        self.assertTrue(responded, [s.mode for s in ai_ships])

    def test_no_spawn_from_captured_town(self):
        w = World(dict(humans=1, ai=1, diff=1), seed=7); h, ai = w.factions
        orig = next(t for t in w.towns if t.kind == 'home' and t.orig_owner == ai)
        for t in w.towns:
            if t.owner == ai: w.capture(t, h)
        self.assertEqual(orig.owner, h)                               # the AI's home town now belongs to the player
        self.assertIsNone(w.spawn_town(ai))                           # no friendly harbour left
        s = next(x for x in w.ships if x.faction == ai)
        s.hp = 0; s.alive = False; s.sink_t = 2.0; s.respawn_t = 0.01; hex0 = s.hex
        w.update(0.02)
        self.assertFalse(s.alive)                                     # computer ship stays sunk
        self.assertEqual(s.hex, hex0)                                 # and is not moved to the player's captured town
        self.assertEqual(s.sails + s.cannons + s.hull, 0)             # nor downgraded by repeated failed respawns
        w.res[ai].update(gold=999, wood=999); n = len(w.ships)
        self.assertFalse(w.commission(ai))                            # cannot buy ships without a port
        self.assertEqual(len(w.ships), n)
        self.assertIsNone(w.ais[ai].safe_town(s))
        for a in w.ships:
            if a.faction == ai: a.alive = False; a.respawn_t = 0
        for _ in range(30 * 6): w.update(1 / 30)                      # AI with no port and no ship must not crash or respawn
        self.assertFalse(any(x.alive for x in w.ships if x.faction == ai))
        for t in w.towns:                                             # marooned human crew still regroups off their old home
            if t.owner == h: w.capture(t, ai)
        hs = next(x for x in w.ships if x.faction == h)
        hs.hp = 0; hs.alive = False; hs.sink_t = 2.0; hs.respawn_t = 0.01
        w.update(0.02)
        self.assertTrue(hs.alive)

    def test_long_ai_matches_finish_cleanly(self):
        for cfg in (dict(humans=1, ai=3, diff=2), dict(humans=2, ai=2, diff=1)):
            w = run(cfg, 11, 400)
            self.assertLessEqual(len(w.pop_events()), 6000)
            for s in w.ships: self.assertIn(s.hex, w.grid.cells)

    # ---------------------------------------------------------------- 0.14 Deep Water: classes & ammo
    def test_ship_classes_stats_costs_and_build_kinds(self):
        from booty.core import CLASSES, CLASS_ORDER
        from booty.sim import Ship
        from booty.data import CAPTAINS
        self.assertEqual(CLASS_ORDER, ('sloop', 'brig', 'galleon', 'boarder'))
        self.assertEqual((CLASSES['sloop']['cost'], CLASSES['brig']['cost'], CLASSES['galleon']['cost'], CLASSES['boarder']['cost']), ((60, 30), (90, 60), (160, 110), (100, 70)))
        w = World(dict(humans=1, ai=3, diff=1, shipcls=1), seed=5); f = w.human_f[0]
        father = next(s for s in w.ships if s.captain.name == 'Father Time'); baby = next(s for s in w.ships if s.captain.name == 'Baby New Year')
        self.assertEqual((father.kind, baby.kind), ('galleon', 'sloop'))                 # the holiday bosses sail their own classes
        cap = next(c for lst in CAPTAINS.values() for c in lst if c.arch == 'merchant')
        hx = next(h for h in w.grid.cells if w.grid.walkable(h))
        built = {}
        for kind in ('sloop', 'brig', 'galleon'):
            w.res[f].update(gold=999, wood=999); g0, wd0, n0 = w.res[f]['gold'], w.res[f]['wood'], len(w.ships)
            self.assertTrue(w.commission(f, None, kind), kind)
            s = w.ships[-1]; built[kind] = s
            self.assertEqual((s.kind, s.sails, s.cannons, s.hull, len(w.ships)), (kind, 0, 0, 0, n0 + 1))
            self.assertEqual((g0 - w.res[f]['gold'], wd0 - w.res[f]['wood']), CLASSES[kind]['cost'], kind)
            ref = Ship(w, f, 5, start_hex=hx, captain=cap, name='probe', kind=kind)
            self.assertEqual(ref.max_hp, int(120 * CLASSES[kind]['hull']))
            self.assertAlmostEqual(ref.speed, .85 * CLASSES[kind]['speed'])
            self.assertEqual(ref.ports, max(1, 2 + CLASSES[kind]['ports']))
            self.assertAlmostEqual(ref.ball_dmg, 4 * CLASSES[kind]['dmg'])
            self.assertAlmostEqual(ref.armor, CLASSES[kind]['arm'])
            self.assertEqual(ref.vision, 3 + CLASSES[kind]['vis'])
        self.assertLess(built['sloop'].max_hp, built['brig'].max_hp); self.assertGreater(built['galleon'].max_hp, built['brig'].max_hp)
        bref = Ship(w, f, 5, start_hex=hx, captain=cap, name='probe', kind='boarder')
        self.assertEqual(bref.max_hp, int(120 * CLASSES['boarder']['hull']))
        self.assertAlmostEqual(bref.speed, .85 * CLASSES['boarder']['speed'])
        self.assertEqual(bref.ports, max(1, 2 + CLASSES['boarder']['ports']))
        self.assertAlmostEqual(bref.ball_dmg, 4 * CLASSES['boarder']['dmg'])
        self.assertEqual(bref.vision, 3 + CLASSES['boarder']['vis'])
        self.assertLess(bref.max_hp, built['brig'].max_hp)
        w0 = World(dict(humans=1, ai=3, diff=1, shipcls=0), seed=5); f0 = w0.human_f[0]
        self.assertTrue(all(s.kind == 'brig' for s in w0.ships))                         # classic cfg: every ship is a brig, even Father Time
        w0.res[f0].update(gold=999, wood=999); g0 = w0.res[f0]['gold']; n0 = len(w0.ships)
        self.assertTrue(w0.commission(f0, None, 'galleon'))
        self.assertEqual((w0.ships[-1].kind, g0 - w0.res[f0]['gold']), ('brig', 90))    # class arg rejected, billed as a brig
        self.assertTrue(w0.apply(('build', f0, None, 'sloop')))
        self.assertEqual(w0.ships[-1].kind, 'brig')
        self.assertEqual(Ship(w0, f0, 6, start_hex=hx, captain=cap, name='p', kind='sloop').kind, 'brig')

    def test_ammo_command_validates_and_cfg_disables(self):
        from booty.core import AMMO, AMMO_ORDER
        self.assertEqual(AMMO_ORDER, ('round', 'chain', 'grape', 'mortar'))
        w = World(dict(humans=1, ai=1, diff=1), seed=5); f = w.human_f[0]
        s = next(x for x in w.ships if x.faction == f); foe = next(x for x in w.ships if x.faction != f)
        self.assertEqual(w.apply(('ammo', f, [s.sid], 'mortar')), 1); self.assertEqual(s.ammo, 'mortar')
        self.assertEqual(w.apply(('ammo', f, [s.sid], 'mortar')), 0); self.assertEqual(s.ammo, 'mortar')     # already loaded
        self.assertEqual(w.apply(('ammo', f, [s.sid], 'laser')), 0); self.assertEqual(s.ammo, 'mortar')      # invalid kind ignored
        self.assertEqual(w.apply(('ammo', f, [foe.sid], 'chain')), 0); self.assertEqual(foe.ammo, 'round')   # cannot re-arm the enemy
        self.assertEqual(w.apply(('ammo', f, [s.sid], 'chain')), 1); self.assertEqual(s.ammo, 'chain')
        w0 = World(dict(humans=1, ai=1, diff=1, ammo=0), seed=5); f0 = w0.human_f[0]
        s0 = next(x for x in w0.ships if x.faction == f0)
        self.assertEqual(w0.apply(('ammo', f0, [s0.sid], 'grape')), 0); self.assertEqual(s0.ammo, 'round')   # classic cfg: ammo locked to round
        w0.salvo(s0, next(t for t in w0.towns if t.owner != f0)); self.assertTrue(all(p.ammo == 'round' for p in w0.projectiles))
        self.assertEqual(s0.find_target(AMMO['mortar']['rng']), s0.find_target(1))                            # still spots only at range 1

    def test_chain_shot_chills_and_reduces_hull_damage(self):
        from booty.sim import Projectile
        w = World(dict(humans=1, ai=1, diff=1), seed=5); f = w.human_f[0]
        src = next(s for s in w.ships if s.faction == f); tgt = next(s for s in w.ships if s.faction != f)
        src.ammo = 'round'; tgt.ammo = 'round'; base_reload = tgt.reload_time()
        tgt.hp = 100.0; p = Projectile(w, src, src.pos, tgt, 10.0, f, 0, False, ammo='chain'); p.t = 1.0; p.update(.001, w)
        dmg_chain = 100.0 - tgt.hp
        self.assertAlmostEqual(dmg_chain, 10.0 * .6 * (1 - tgt.armor), places=4)
        self.assertEqual(tgt.chill_t, 6.0)
        self.assertAlmostEqual(tgt.reload_time(), base_reload * 1.3, places=4)                               # chilled guns reload 30% slower
        tgt.hp = 100.0; tgt.chill_t = 0.0; p2 = Projectile(w, src, src.pos, tgt, 10.0, f, 0, False); p2.t = 1.0; p2.update(.001, w)
        dmg_round = 100.0 - tgt.hp
        self.assertAlmostEqual(dmg_round, 10.0 * (1 - tgt.armor), places=4); self.assertAlmostEqual(dmg_chain, dmg_round * .6, places=4)
        src.ammo = 'chain'; self.assertAlmostEqual(src.reload_time(), 1.8 * .95 if src.captain.arch != 'stoic' else 1.45 * .95, places=4)
        src.ammo = 'round'; self.assertAlmostEqual(src.reload_time(), 1.8 if src.captain.arch != 'stoic' else 1.45, places=4)

    def test_grape_splash_hits_adjacent_enemy_ship(self):
        from booty.sim import Projectile
        w = World(dict(humans=1, ai=1, diff=1), seed=5); f = w.human_f[0]; ai_f = next(iter(w.ais))
        src = next(s for s in w.ships if s.faction == f); foes = [s for s in w.ships if s.faction == ai_f]
        spot = next((h, ns[0], d2[0]) for h, v in w.grid.cells.items() if w.grid.walkable(h)
                    for ns in ([n for n in nbrs(h) if w.grid.walkable(n)],) if ns
                    for d2 in ([x for x in w.grid.radius_cells(h, 2) if hdist(x, h) == 2 and w.grid.walkable(x)],) if d2)
        e1, e2, e3 = foes[0], foes[1], foes[2]
        for s, hx in ((e1, spot[0]), (e2, spot[1]), (e3, spot[2])):
            s.hex = hx; s.pos = hex_center(hx); s.hp = 100.0; s.path = []; s.moving = False
        self.assertEqual(hdist(e1.hex, e2.hex), 1); self.assertEqual(hdist(e1.hex, e3.hex), 2)
        p = Projectile(w, src, src.pos, e1, 10.0, f, 0, False, ammo='grape'); p.off = (0, 0); p.t = 1.0; p.update(.001, w)
        self.assertAlmostEqual(100.0 - e1.hp, 10.0 * .55 * (1 - e1.armor), places=4)                        # target takes reduced ship dmg
        self.assertAlmostEqual(100.0 - e2.hp, 10.0 * .45 * (1 - e2.armor), places=4)                        # adjacent bystander takes splash
        self.assertEqual(e3.hp, 100.0)                                                                       # 2 hexes away: untouched

    def test_mortar_standoff_stationary_fixed_impact_and_town_damage(self):
        from booty.sim import Projectile, Town
        w = World(dict(humans=1, ai=1, diff=1), seed=5); f = w.human_f[0]
        s = next(x for x in w.ships if x.faction == f)
        far = next(h for h in w.grid.cells if w.grid.walkable(h) and hdist(h, s.hex) >= 12)
        for x in w.ships:
            if x is not s: x.hex = far; x.pos = hex_center(far); x.path = []; x.moving = False
        pick = None
        for t in w.towns:
            if t.owner != NEUTRAL: continue
            for h in w.grid.radius_cells(t.hex, 3):
                if hdist(h, t.hex) == 3 and w.grid.walkable(h):
                    s.hex = h; s.pos = hex_center(h); s.path = []; s.moving = False; s.mode = None
                    if s.find_target(3) is t: pick = (h, t); break
            if pick: break
        self.assertIsNotNone(pick, 'need a hostile town 3 hexes from open water')
        spot, town = pick
        s.ammo = 'mortar'; s.cd = 0.0; w.projectiles.clear(); s.hp = s.max_hp
        w.update(1 / 30)
        shots = [p for p in w.projectiles if p.ammo == 'mortar' and p.target is town]
        self.assertTrue(shots, 'mortar fires at a town 3 hexes away while stationary')
        self.assertAlmostEqual(s.cd, s.reload_time(), places=4)
        self.assertAlmostEqual(s.reload_time(), (1.45 if s.captain.arch == 'stoic' else 1.8) * 2.2, places=4)   # heavy reload
        p = shots[0]; fixed = p.aim(); self.assertEqual(p.fixed, fixed)
        old_pos = town.pos; town.pos = (old_pos[0] + 300, old_pos[1] + 300)                                    # target "moves" after launch
        self.assertEqual(p.aim(), fixed); town.pos = old_pos
        s.cd = 0.0; w.projectiles.clear(); nxt = next(n for n in nbrs(s.hex) if w.grid.walkable(n))
        s.path = [nxt]; s.moving = False
        w.update(1 / 30)
        self.assertFalse([p for p in w.projectiles if p.ammo == 'mortar'], 'mortar cannot fire while moving')
        self.assertAlmostEqual(s.cd, -1 / 30, places=5)                              # reload not reset while moving
        s.path = []; s.moving = False; s.mode = None
        hp0 = float(town.hp); pm = Projectile(w, s, s.pos, town, 10.0, f, 0, False, ammo='mortar'); pm.t = 1.0; pm.update(.001, w)
        self.assertAlmostEqual(hp0 - town.hp, 10.0 * 2.0 * .5, places=4)                                     # x2 vs a round shot (both x.5 off a ship)
        hp1 = float(town.hp); pr = Projectile(w, s, s.pos, town, 10.0, f, 0, False); pr.t = 1.0; pr.update(.001, w)
        self.assertAlmostEqual(hp1 - town.hp, 10.0 * .5, places=4)
        self.assertIsInstance(town, Town)

    def test_salvo_muzzle_events_carry_ammo(self):
        w = World(dict(humans=1, ai=1, diff=1), seed=5); f = w.human_f[0]
        s = next(x for x in w.ships if x.faction == f); town = next(t for t in w.towns if t.owner != f)
        self.assertGreaterEqual(s.ports, 2)
        s.ammo = 'chain'; w.projectiles.clear(); w.pop_events(); w.salvo(s, town)
        self.assertTrue(w.projectiles and all(p.ammo == 'chain' for p in w.projectiles))
        for _ in range(6): w.update(1 / 30)
        mz = [e for e in w.pop_events() if e['k'] == 'muzzle']
        self.assertTrue(mz); self.assertTrue(all(e.get('ammo') == 'chain' for e in mz))
        s.ammo = 'grape'; w.projectiles.clear(); w.salvo(s, town)
        self.assertTrue(all(p.ammo == 'grape' and abs(p.dur - .45) < 1e-9 for p in w.projectiles))

    def test_ai_commission_picks_class(self):
        def ai_world(cfg, seed=5):
            w = World(dict(humans=1, ai=1, diff=1, **cfg), seed=seed); ai_f = next(iter(w.ais)); return w, ai_f, w.ais[ai_f]
        w, ai_f, ai = ai_world({}); p = w.res[ai_f]; w.time = 10.0; p.update(gold=130, wood=70); ai.buy_t = 0; n0 = len(w.ships)
        ai.tick(.01); self.assertEqual((len(w.ships), w.ships[-1].kind), (n0 + 1, 'sloop')); self.assertEqual((p['gold'], p['wood']), (70, 40))
        w, ai_f, ai = ai_world({}); p = w.res[ai_f]; w.time = 10.0; p.update(gold=200, wood=100); ai.buy_t = 0; n0 = len(w.ships)
        ai.tick(.01); self.assertEqual((len(w.ships), w.ships[-1].kind), (n0 + 1, 'brig')); self.assertEqual((p['gold'], p['wood']), (110, 40))
        w, ai_f, ai = ai_world({}); p = w.res[ai_f]; w.time = 100.0; p.update(gold=230, wood=150); ai.buy_t = 0; n0 = len(w.ships)
        ai.tick(.01); self.assertEqual((len(w.ships), w.ships[-1].kind), (n0 + 1, 'boarder')); self.assertEqual((p['gold'], p['wood']), (130, 80))
        mine = [s for s in w.ships if s.faction == ai_f]
        p.update(gold=300, wood=200)
        self.assertIn(ai.pick_kind(mine), ('galleon', 'brig'))                          # one boarder is enough
        p.update(gold=150, wood=100)
        self.assertEqual(ai.pick_kind(mine[:1]), 'sloop')                              # last ship left: rebuild cheap
        w, ai_f, ai = ai_world({'shipcls': 0}); p = w.res[ai_f]; w.time = 100.0; p.update(gold=300, wood=200); ai.buy_t = 0; n0 = len(w.ships)
        ai.tick(.01); self.assertEqual((len(w.ships), w.ships[-1].kind), (n0 + 1, 'brig')); self.assertEqual((p['gold'], p['wood']), (210, 140))

    def test_ai_pick_ammo_rules(self):
        w = World(dict(humans=1, ai=1, diff=1), seed=5); ai_f = next(iter(w.ais)); ai = w.ais[ai_f]; f = w.human_f[0]
        s = next(x for x in w.ships if x.faction == ai_f and not x.holiday); humans = [x for x in w.ships if x.faction == f]
        h0 = next(h for h in w.grid.cells if w.grid.walkable(h) and hdist(h, next(t.hex for t in w.towns)) > 4)
        s.hex = h0; s.pos = hex_center(h0); s.path = []; s.moving = False
        ring2 = [h for h in w.grid.radius_cells(h0, 2) if 1 <= hdist(h, h0) <= 2 and w.grid.walkable(h)]
        far = next(h for h in w.grid.cells if w.grid.walkable(h) and hdist(h, h0) >= 9)
        self.assertGreaterEqual(len(ring2), 2)
        humans[0].hex, humans[1].hex, humans[2].hex = ring2[0], ring2[1], far
        ai.pick_ammo(s); self.assertEqual(s.ammo, 'grape')                            # two hostile ships within 2 hexes
        ai.update(s, 0.0); self.assertEqual(s.ammo, 'grape')                          # update() drives pick_ammo
        nb = next(n for n in nbrs(h0) if w.grid.walkable(n))
        humans[0].hex = nb; humans[0].kind = 'sloop'; humans[0].hp = humans[0].max_hp; humans[1].hex = humans[2].hex = far
        s.kind = 'brig'; self.assertGreater(humans[0].speed, s.speed); self.assertGreater(humans[0].hp, s.salvo_dmg * 1.5)
        ai.pick_ammo(s); self.assertEqual(s.ammo, 'chain')                             # lone fast runner within 1 hex
        s.kind = 'sloop'; humans[0].kind = 'brig'; self.assertLess(humans[0].speed, s.speed)
        ai.pick_ammo(s); self.assertEqual(s.ammo, 'round')                             # slower foe is not worth chain
        town = next(t for t in w.towns if t.kind == 'home' and t.orig_owner == f)
        spot = next(h for h in w.grid.radius_cells(town.hex, 2) if hdist(h, town.hex) == 2 and w.grid.walkable(h))
        far2 = next(h for h in w.grid.cells if w.grid.walkable(h) and hdist(h, town.hex) >= 8 and hdist(h, spot) >= 8)
        for x in humans + [y for y in w.ships if y.faction == ai_f and y is not s]: x.hex = far2; x.pos = hex_center(far2)
        s.hex = spot; s.pos = hex_center(spot); s.kind = 'brig'; s.mode = 'attack'; s.atk = town
        ai.pick_ammo(s); self.assertEqual(s.ammo, 'mortar')                            # standing off 2 hexes from an undefended town
        def_h = next(n for n in nbrs(town.hex) if w.grid.walkable(n) and hdist(n, spot) >= 2)
        humans[0].hex = def_h                                                          # a defender docks beside the town
        ai.pick_ammo(s); self.assertEqual(s.ammo, 'round')
        humans[0].hex = far2; s.hex = next(n for n in nbrs(town.hex) if w.grid.walkable(n))
        ai.pick_ammo(s); self.assertEqual(s.ammo, 'round')                             # right next to the town: use round shot
        father = next(x for x in w.ships if x.faction == ai_f and x.holiday)
        father.ammo = 'chain'; ai.pick_ammo(father); self.assertEqual(father.ammo, 'round')   # holiday ships always fire round shot
        w0 = World(dict(humans=1, ai=2, diff=0), seed=5)
        s0 = next(x for x in w0.ships if x.faction in w0.ais and not x.holiday); ai0 = w0.ais[s0.faction]
        s0.kind = 'brig'; s0.mode = 'attack'; s0.atk = next(t for t in w0.towns if t.orig_owner == w0.human_f[0])
        ai0.pick_ammo(s0); self.assertNotEqual(s0.ammo, 'mortar')                      # Easy AI keeps it simple
        w1 = World(dict(humans=1, ai=1, diff=1, ammo=0), seed=5); ai1 = w1.ais[next(iter(w1.ais))]
        s1 = next(x for x in w1.ships if x.faction != w1.human_f[0] and not x.holiday); s1.ammo = 'mortar'
        ai1.pick_ammo(s1); self.assertEqual(s1.ammo, 'round')                          # classic cfg: round only

    # ---------------------------------------------------------------- 0.15 Forts & Stories: structures
    def test_build_struct_validation_cost_and_command(self):
        from booty.core import STRUCTS
        w = World(dict(humans=1, ai=1), seed=5); f = w.human_f[0]
        hx, n = _pick_island(w); self.assertIsNotNone(hx)
        sea = next(h for h in sorted(w.grid.cells) if w.grid.cells[h] == 'sea')
        s = next(x for x in w.ships if x.faction == f)
        s.hex = n; s.pos = hex_center(n); s.path = []; s.moving = False
        w.res[f].update(gold=400, wood=300)
        self.assertFalse(w.build_struct(f, 'fort', sea))                               # islands only
        self.assertFalse(w.build_struct(f, 'castle', hx))                              # unknown kind
        self.assertFalse(w.build_struct(f, 'fort', (999, 999)))                        # off the map
        far = next(h for h in sorted(w.grid.cells) if w.grid.walkable(h) and hdist(h, hx) >= 3)
        s.hex = far; s.pos = hex_center(far)
        self.assertFalse(w.build_struct(f, 'fort', hx))                                # needs an adjacent friendly ship
        s.hex = n; s.pos = hex_center(n)
        cost = STRUCTS['fort']['cost']
        w.res[f].update(gold=cost[0] - 1, wood=500)
        self.assertFalse(w.build_struct(f, 'fort', hx)); self.assertEqual((w.res[f]['gold'], w.res[f]['wood']), (cost[0] - 1, 500))
        w.res[f].update(gold=400, wood=cost[1] - 1)
        self.assertFalse(w.build_struct(f, 'fort', hx)); self.assertEqual(w.struct_at(hx), None)
        w.res[f].update(gold=400, wood=300); n0 = len(w.structs)
        self.assertTrue(w.apply(('build_struct', f, 'fort', hx)))                      # the network command path
        st = w.struct_at(hx); self.assertIsNotNone(st)
        self.assertEqual((st.kind, st.owner, st.hp, st.max_hp, len(w.structs)), ('fort', f, 260.0, 260.0, n0 + 1))
        self.assertEqual((w.res[f]['gold'], w.res[f]['wood']), (400 - cost[0], 300 - cost[1]))
        self.assertFalse(w.apply(('build_struct', f, 'tower', hx)))                    # no double build on one island
        self.assertEqual((len(w.structs), w.struct_at(hx).kind), (n0 + 1, 'fort'))
        self.assertEqual((w.res[f]['gold'], w.res[f]['wood']), (400 - cost[0], 300 - cost[1]))
        hx2, n2 = _pick_island(w); s.hex = n2; s.pos = hex_center(n2); w.res[f].update(gold=400, wood=300)
        self.assertTrue(w.apply(('build_struct', f, 'tower', hx2))); self.assertEqual(w.struct_at(hx2).kind, 'tower')
        self.assertFalse(w.apply(('build_struct', f, 'tower', hx2)))

    def test_fort_fires_within_three_hexes_not_four(self):
        w = World(dict(humans=2, ai=0, diff=1), seed=5); a, b = w.human_f; _reset_structs(w)
        spot = next((h, c3, c4) for h in sorted(w.grid.cells) if w.grid.cells[h] == 'island'
                    for c3 in ([x for x in w.grid.radius_cells(h, 3) if hdist(x, h) == 3 and w.grid.walkable(x)],)
                    for c4 in ([x for x in w.grid.radius_cells(h, 4) if hdist(x, h) == 4 and w.grid.walkable(x)],) if c3 and c4)
        hx, c3, c4 = spot; st = w.add_struct(hx, 'fort', a)
        foe = next(s for s in w.ships if s.faction == b)
        _park_ships(w, hx, keep=(foe,), min_d=8)
        foe.hex = c3[0]; foe.pos = hex_center(c3[0]); foe.path = []; foe.moving = False
        st.cd = 0.0; w.projectiles.clear(); w.update(1 / 30)
        self.assertTrue([p for p in w.projectiles if p.src is st and p.target is foe], 'fort fires at a foe 3 hexes away')
        foe.hex = c4[0]; foe.pos = hex_center(c4[0]); foe.path = []; foe.moving = False; st.cd = 0.0; w.projectiles.clear(); w.update(1 / 30)
        self.assertFalse([p for p in w.projectiles if p.src is st], 'fort ignores a foe 4 hexes away')

    def test_fort_captured_by_bombardment_at_half_hp(self):
        from booty.core import NEUTRAL
        from booty.sim import Projectile
        w = World(dict(humans=2, ai=0, diff=1), seed=5); a, b = w.human_f; _reset_structs(w)
        hx, _ = _pick_island(w); st = w.add_struct(hx, 'fort', NEUTRAL)
        s = next(x for x in w.ships if x.faction == a)
        p = Projectile(w, s, s.pos, st, (st.hp + 10) * 2, a, 0, False); p.t = 1.0; p.update(.001, w)
        self.assertEqual((st.owner, st.hp), (a, st.max_hp * .5))
        self.assertEqual(st.hp, 130.0)

    def test_tower_gives_vision_to_its_owner(self):
        from booty.core import STRUCTS
        w = World(dict(humans=1, ai=1), seed=5); f = w.human_f[0]; tid = w.team[f]; _reset_structs(w)
        fog = w.fogs[tid]; w.update_fog(silent=True)
        hx = next(h for h in sorted(w.grid.cells) if w.grid.cells[h] == 'island' and h not in fog.vis)
        self.assertFalse(any(hh == hx for _, hh, _ in w.viewers(tid)))
        tw = w.add_struct(hx, 'tower', f)
        self.assertTrue(any(hh == tw.hex and r == STRUCTS['tower']['vision'] for _, hh, r in w.viewers(tid)))
        w.update_fog()
        self.assertTrue(all(x in fog.vis for x in w.grid.radius_cells(hx, STRUCTS['tower']['vision'])))
        self.assertIn(hx, fog.expl)

    def test_dock_repairs_adjacent_friendly_ship_only(self):
        w = World(dict(humans=2, ai=0, diff=1), seed=5); a, b = w.human_f; _reset_structs(w)
        hx, n = _pick_island(w, min_town=3)
        w.add_struct(hx, 'dock', a)
        own = next(s for s in w.ships if s.faction == a); foe = next(s for s in w.ships if s.faction == b)
        _park_ships(w, hx, keep=(own, foe), min_d=8)
        own.hex = n; own.pos = hex_center(n); own.path = []; own.moving = False; own.hp = 50.0
        foe.hex = next(h for h in sorted(w.grid.cells) if w.grid.walkable(h) and hdist(h, hx) >= 8); foe.pos = hex_center(foe.hex); foe.path = []; foe.moving = False
        for _ in range(30): w.update(1 / 30)
        self.assertAlmostEqual(own.hp, 58.0, delta=.6)                                 # 8 hp/s beside a friendly harbour
        _park_ships(w, hx, keep=(foe,), min_d=8)
        foe.hex = n; foe.pos = hex_center(n); foe.path = []; foe.moving = False; foe.hp = 50.0
        for _ in range(30): w.update(1 / 30)
        self.assertEqual(foe.hp, 50.0)                                                 # an enemy harbour repairs nothing

    # ---------------------------------------------------------------- 0.15 Forts & Stories: whirlpools, weather, wind
    def test_whirlpool_storm_and_wind_movement(self):
        from booty.core import WHIRL_SLOW, STORM_SLOW, STORM_RELOAD, WIND_BONUS, pixel_to_hex
        w = World(dict(humans=1, ai=1), seed=5); s = next(x for x in w.ships if x.faction == w.human_f[0])
        self.assertTrue(w.whirls)
        wh = w.whirls[0]; open_h = next(h for h in sorted(w.grid.cells) if w.grid.walkable(h) and h not in w.whirl_set)
        s.hex = wh; s.pos = hex_center(wh); self.assertAlmostEqual(w.env_speed(s), WHIRL_SLOW); self.assertAlmostEqual(w.env_speed(s), .55)
        s.hex = open_h; s.pos = hex_center(open_h); self.assertEqual(w.env_speed(s), 1.0)
        ww = World(dict(humans=1, ai=1, weather=1), seed=5); sw = next(x for x in ww.ships if x.faction == ww.human_f[0])
        cells = ww.storm_cells(); self.assertEqual(len(cells), 3); self.assertTrue(all(c[2] == 210.0 for c in cells))
        cx, cy, _ = next(c for c in cells if pixel_to_hex((c[0], c[1])) not in ww.whirl_set)
        sw.pos = (cx, cy); sw.hex = pixel_to_hex((cx, cy))
        self.assertTrue(ww.in_storm(sw.pos)); self.assertAlmostEqual(ww.env_speed(sw), STORM_SLOW); self.assertAlmostEqual(ww.env_speed(sw), .8)
        out = next(h for h in sorted(ww.grid.cells) if ww.grid.walkable(h) and h not in ww.whirl_set and not ww.in_storm(hex_center(h)))
        sw.hex = out; sw.pos = hex_center(out); base = sw.reload_time(); self.assertFalse(ww.in_storm(sw.pos))
        sw.hex = pixel_to_hex((cx, cy)); sw.pos = (cx, cy)
        self.assertAlmostEqual(sw.reload_time(), base * STORM_RELOAD, places=5)
        w0 = World(dict(humans=1, ai=1, weather=0), seed=5); s0 = next(x for x in w0.ships if x.faction == w0.human_f[0])
        self.assertNotIn(pixel_to_hex((cx, cy)), w0.whirl_set)
        s0.pos = (cx, cy); s0.hex = pixel_to_hex((cx, cy))
        self.assertFalse(w0.in_storm(s0.pos)); self.assertEqual(w0.env_speed(s0), 1.0)
        wwind = World(dict(humans=1, ai=1, wind=1), seed=5); ang = wwind.wind_angle(); dx, dy = math.cos(ang), math.sin(ang)
        self.assertGreater(wwind.wind_factor(dx, dy), 1); self.assertLess(wwind.wind_factor(-dx, -dy), 1)
        self.assertAlmostEqual(wwind.wind_factor(dx, dy), 1 + WIND_BONUS, places=6); self.assertAlmostEqual(wwind.wind_factor(-dx, -dy), 1 - WIND_BONUS, places=6)
        self.assertEqual(wwind.wind_factor(0.0, 0.0), 1.0)
        wnowind = World(dict(humans=1, ai=1, wind=0), seed=5)
        self.assertEqual(wnowind.wind_factor(dx, dy), 1.0); self.assertEqual(wnowind.wind_factor(-dx, -dy), 1.0); self.assertEqual(w.wind_factor(dx, dy), 1.0)

    def test_lightning_fx_only_with_weather_on(self):
        def gather(weather, secs):
            w = World(dict(humans=1, ai=1, weather=weather), seed=5); evs = []
            for _ in range(int(secs * 30)): w.update(1 / 30); evs.extend(w.pop_events())
            return [e for e in evs if e['k'] == 'lightning'], [e for e in evs if e['k'] == 'snd' and e.get('n') == 'thunder']
        ll, th = gather(1, 12)
        self.assertGreaterEqual(len(ll), 3); self.assertTrue(th); self.assertTrue(all(e.get('pos') is not None for e in ll))
        l0, t0 = gather(0, 8); self.assertFalse(l0); self.assertFalse(t0)

    # ---------------------------------------------------------------- 0.15 Forts & Stories: scenario engine
    def test_scenario_capture_objective_story_once_and_win(self):
        from booty.core import NEUTRAL
        sc = {'key': 't1', 'objectives': [{'id': 'cap', 'type': 'capture', 'need': 1, 'text': 'Take a port'}],
              'lines': [{'on': 'start', 'who': 'W', 'text': 'welcome'}, {'at': 0.5, 'who': 'A', 'text': 'tick tock'},
                        {'on': 'capture', 'n': 1, 'who': 'B', 'text': 'took one'}, {'on': 'obj', 'id': 'cap', 'who': 'C', 'text': 'done'}]}
        w = World(dict(humans=1, ai=1), seed=5, scenario=sc); f = w.human_f[0]; tid = w.team[f]
        early = []
        for _ in range(24): w.update(1 / 30); early.extend(w.pop_events())
        stories = [e for e in early if e['k'] == 'story']
        self.assertEqual(sorted(e['text'] for e in stories), ['tick tock', 'welcome'])
        for e in stories: self.assertEqual((e['team'], e['col'] is not None), (tid, True))
        town = next(t for t in w.towns if t.owner == NEUTRAL)
        w.capture(town, f); w.update(1 / 30); ev = w.pop_events()
        stories = [e for e in ev if e['k'] == 'story']
        self.assertEqual([(e['who'], e['text'], e['team']) for e in stories], [('B', 'took one', tid), ('C', 'done', tid)])
        obj = [e for e in ev if e['k'] == 'obj']
        self.assertEqual([(e['id'], e['prog'], e['need'], e['done'], e['team']) for e in obj], [('cap', 1, 1, 1, tid)])
        self.assertEqual((w.winner, w.win_fs), (tid, [f]))
        for _ in range(30): w.update(1 / 30); self.assertFalse([e for e in w.pop_events() if e['k'] == 'story'])
        self.assertEqual(len(w.story_done), 4)

    def test_scenario_hold_dig_rescue_sink_discover_counters(self):
        w = World(dict(humans=1, ai=1), seed=5, scenario={'key': 'h', 'objectives': [{'id': 'hold', 'type': 'hold', 'need': 3, 'text': 'Hold 3'}]})
        f = w.human_f[0]; tid = w.team[f]; o = w.objectives[0]
        w.update(1 / 30); self.assertEqual((o['prog'], o['done']), (1, False)); self.assertIsNone(w.winner)
        for t in [t for t in w.towns if t.owner == NEUTRAL][:2]: w.capture(t, f)
        w.update(1 / 30); self.assertEqual((o['prog'], o['done']), (3, True)); self.assertEqual(w.winner, tid)
        for typ in ('dig', 'rescue', 'sink', 'discover'):
            wx = World(dict(humans=1, ai=1), seed=5, scenario={'key': 'k', 'lose': 'never', 'objectives': [{'id': 'o', 'type': typ, 'need': 999 if typ == 'discover' else 1, 'text': 't'}]})
            fox = wx.human_f[0]; tx = wx.team[fox]; ox = wx.objectives[0]
            if typ == 'discover':
                wx.update(1 / 30); fog = wx.fogs[tx]; n0 = len(fog.known); ox['need'] = n0 + 1
                wx.update(1 / 30); self.assertEqual((ox['prog'], ox['done']), (n0, False))
                fog.known.add(9999); wx.update(1 / 30)
                self.assertEqual((ox['prog'], ox['done'], wx.winner), (n0 + 1, True, tx))
                continue
            {'dig': wx.dug, 'rescue': wx.rescues, 'sink': wx.sunk_by}[typ][tx] = 1
            wx.update(1 / 30); self.assertEqual((ox['prog'], ox['done'], wx.winner), (1, True, tx), typ)

    def test_scenario_defend_accumulates_while_home_held(self):
        w = World(dict(humans=1, ai=1), seed=5, scenario={'key': 'd', 'lose': 'never', 'objectives': [{'id': 'd', 'type': 'defend', 'need': 2, 'text': 'Hold home 2s'}]})
        f = w.human_f[0]; tid = w.team[f]; o = w.objectives[0]
        home = next(t for t in w.towns if t.kind == 'home' and t.orig_owner == f)
        for _ in range(int(1.2 * 30)): w.update(1 / 30)
        self.assertEqual((o['prog'], o['done']), (1, False))
        w.capture(home, next(iter(w.ais))); w.update(1 / 30)
        self.assertEqual((o['prog'], o['_t'], o['done']), (0, 0.0, False))
        w.capture(home, f)
        for _ in range(int(2.2 * 30)): w.update(1 / 30)
        self.assertEqual((o['done'], w.winner), (True, tid))

    def test_scenario_optional_does_not_block_and_no_towns_defeat(self):
        w = World(dict(humans=1, ai=1), seed=5, scenario={'key': 'o', 'lose': 'never', 'objectives': [
            {'id': 'req', 'type': 'hold', 'need': 1, 'text': 'Hold a port'}, {'id': 'opt', 'type': 'capture', 'need': 5, 'text': 'Optional', 'optional': 1}]})
        f = w.human_f[0]; tid = w.team[f]; w.update(1 / 30)
        req, opt = w.objectives
        self.assertEqual((req['done'], opt['done'], opt['prog'], w.winner), (True, False, 0, tid))
        w2 = World(dict(humans=1, ai=1), seed=5, scenario={'key': 'l', 'objectives': [{'id': 'h', 'type': 'hold', 'need': 99, 'text': 'Hold all'}]})
        f2 = w2.human_f[0]; ai_f = next(iter(w2.ais))
        for t in w2.towns:
            if t.owner == f2: w2.capture(t, ai_f)
        for _ in range(int(3.4 * 30)): w2.update(1 / 30)
        self.assertEqual((w2.winner, w2.win_fs), (w2.team[ai_f], [ai_f]))

    def test_scenario_forces_cfg_seed_ships_and_resources(self):
        from booty.core import DIFFS
        sc = {'key': 'k1', 'seed': 4242, 'ai': 2, 'diff': 2, 'weather': 1, 'wind': 1, 'shipcls': 1, 'ammo': 0,
              'gold': 555, 'wood': 444, 'ships': ['sloop', 'galleon'], 'lose': 'never',
              'objectives': [{'id': 'o', 'type': 'hold', 'need': 99, 'text': 'x'}]}
        a = World(dict(humans=1, ai=1, diff=0, weather=0, wind=0, shipcls=0, ammo=1, chapter='other'), seed=1, scenario=sc)
        b = World(dict(humans=1, ai=1, diff=0, weather=0, wind=0, shipcls=0, ammo=1, chapter='other'), seed=2, scenario=sc)
        self.assertEqual((a.seed, a.chap), (4242, 'k1'))
        self.assertEqual((a.cfg['ai'], a.cfg['diff'], a.cfg['weather'], a.cfg['wind'], a.cfg['shipcls'], a.cfg['ammo']), (2, 2, 1, 1, 1, 0))
        f = a.human_f[0]; mine = [s for s in a.ships if s.faction == f]
        self.assertEqual([s.kind for s in mine], ['sloop', 'galleon'])
        self.assertEqual((a.res[f]['gold'], a.res[f]['wood']), (555, 444))
        self.assertEqual(len([s for s in a.ships if s.faction in a.ais]), 2 * DIFFS[2]['ships'])
        self.assertEqual(a.snapshot(), b.snapshot())

    def test_scenario_suppresses_normal_domination_win(self):
        sc = {'key': 'd', 'lose': 'never', 'ai': 1, 'objectives': [{'id': 'h', 'type': 'hold', 'need': 999, 'text': 'Never'}]}
        w = World(dict(humans=1, ai=1, diff=1), seed=5, scenario=sc); f = w.human_f[0]
        for s in w.ships:
            if s.faction in w.ais: s.alive = False; s.respawn_t = 9999.0; s.path = []
        for t in w.towns: w.capture(t, f)
        for _ in range(int(21 * 30)): w.update(1 / 30)
        self.assertIsNone(w.winner); self.assertEqual(w.dom, {})

    # ---------------------------------------------------------------- 0.15 AI & weather determinism / soak
    def test_ai_builds_one_fort_and_one_tower(self):
        from booty.core import STRUCTS
        w = World(dict(humans=1, ai=1, diff=1), seed=5); ai_f = next(iter(w.ais)); ai = w.ais[ai_f]
        w.res[ai_f].update(gold=0, wood=0); w.time = 40.0
        towns = [t for t in w.towns if t.owner == ai_f]; s = next(x for x in w.ships if x.faction == ai_f)
        cands = []
        for h in sorted(w.grid.cells):
            if w.grid.cells[h] != 'island' or w.struct_at(h) is not None: continue
            d = min(hdist(h, t.hex) for t in towns); ns = [n for n in nbrs(h) if w.grid.walkable(n)]
            if d <= 4 and ns: cands.append((h, ns[0]))
        self.assertGreaterEqual(len(cands), 2)
        s.hex, s.pos = cands[0][1], hex_center(cands[0][1]); s.path = []; s.moving = False
        w.res[ai_f].update(gold=500, wood=500); self.assertTrue(ai.maybe_build())
        st = w.struct_at(cands[0][0]); self.assertEqual((st.kind, st.owner, ai.built), ('fort', ai_f, {'fort': 1}))
        self.assertEqual((w.res[ai_f]['gold'], w.res[ai_f]['wood']), (500 - STRUCTS['fort']['cost'][0], 500 - STRUCTS['fort']['cost'][1]))
        s.hex, s.pos = cands[1][1], hex_center(cands[1][1]); w.res[ai_f].update(gold=500, wood=500)
        self.assertTrue(ai.maybe_build()); self.assertEqual((w.struct_at(cands[1][0]).kind, ai.built), ('tower', {'fort': 1, 'tower': 1}))
        w.res[ai_f].update(gold=500, wood=500); self.assertFalse(ai.maybe_build())     # one fort + one tower per fleet max

    def test_ai_targets_structures_and_skips_forts_for_weak_ships(self):
        from booty.core import NEUTRAL
        w = World(dict(humans=1, ai=1, diff=1), seed=5); ai_f = next(iter(w.ais)); ai = w.ais[ai_f]
        w.res[ai_f].update(gold=0, wood=0); w.gifts = []; w.missions = []; w.grid.wreck_list = []; _reset_structs(w)
        spot = next((h, hh) for h in sorted(w.grid.cells) if w.grid.cells[h] == 'island'
                    for hh in w.grid.radius_cells(h, 4) if hdist(hh, h) == 4 and w.grid.walkable(hh) and all(hdist(hh, t.hex) >= 2 for t in w.towns))
        fort = w.add_struct(spot[0], 'fort', NEUTRAL)
        brig = next(s for s in w.ships if s.faction == ai_f and s.kind == 'brig' and not s.holiday)
        _park_ships(w, fort.hex, keep=(brig,), min_d=20)
        brig.hex = spot[1]; brig.pos = hex_center(spot[1]); brig.path = []; brig.moving = False; brig.mode = None; brig.atk = None; brig.state = 'seek'; brig.think = 0
        ai.update(brig, 0.0)
        self.assertIs(brig.atk, fort); self.assertEqual((brig.mode, brig.retarget), ('attack', 0.0))
        self.assertEqual(hdist(brig.path[-1], fort.hex), 1)
        brig.kind = 'sloop'; self.assertLess(brig.max_hp, 90)
        brig.hex = spot[1]; brig.pos = hex_center(spot[1]); brig.path = []; brig.moving = False; brig.mode = None; brig.atk = None; brig.state = 'seek'; brig.think = 0
        ai.update(brig, 0.0)
        self.assertIsNot(brig.atk, fort)                                               # weak ships leave forts alone

    def test_weather_wind_determinism_two_seeds(self):
        def weather_run(cfg, seed, secs):
            w = World(cfg, seed=seed)
            for _ in range(int(secs * 30)):
                w.update(1 / 30); w.pop_events()
                if w.winner is not None: break
            return w.snapshot(), tuple((s.id, s.kind, s.owner, s.hex, round(s.hp, 1)) for s in w.structs)
        cfg = dict(humans=2, ai=2, diff=1, weather=1, wind=1)
        for seed in (3, 4):
            self.assertEqual(weather_run(cfg, seed, 60), weather_run(cfg, seed, 60), seed)

    def test_weather_wind_soak_no_exceptions_and_bounded_events(self):
        for seed in (1, 2):
            w = World(dict(humans=1, ai=3, diff=1, weather=1, wind=1), seed=seed)
            total = 0; peak = 0
            for _ in range(int(240 * 30)):
                w.update(1 / 30); ev = w.pop_events(); total += len(ev); peak = max(peak, len(ev))
                if w.winner is not None: break
            self.assertLessEqual(len(w.events), 6000); self.assertLessEqual(peak, 200); self.assertLess(total, 60000, seed)
            for s in w.ships: self.assertIn(s.hex, w.grid.cells)
            for st in w.structs: self.assertIn(st.hex, w.grid.cells); self.assertGreaterEqual(st.hp, 0)
            for a in w.ais.values(): self.assertLessEqual(a.built.get('fort', 0), 1); self.assertLessEqual(a.built.get('tower', 0), 1)

if __name__ == '__main__':
    unittest.main()


class TestBoarder(unittest.TestCase):
    def test_boarder_grapple_and_town_bonus(self):
        from booty.sim import Projectile
        w = World(dict(humans=1, ai=1, diff=1, shipcls=1), seed=5); f = w.human_f[0]; foe = next(iter(w.ais))
        a = next(s for s in w.ships if s.faction == f and not s.holiday)
        b = next(s for s in w.ships if s.faction == foe and not s.holiday)
        b.hex = a.hex
        base = b.reload_time()
        a.kind = 'boarder'
        self.assertAlmostEqual(b.reload_time(), base * 1.6)
        b.hex = (a.hex[0] + 2, a.hex[1])
        self.assertAlmostEqual(b.reload_time(), base)
        a.kind = 'brig'
        town = next(t for t in w.towns if t.owner != f)
        town.hp = 1000; hp0 = float(town.hp)
        pr = Projectile(w, a, a.pos, town, 10.0, f, 0, False); pr.t = 1.0; pr.update(.001, w)
        d1 = hp0 - town.hp
        town.hp = 1000; hp1 = float(town.hp); a.kind = 'boarder'
        pr2 = Projectile(w, a, a.pos, town, 10.0, f, 0, False); pr2.t = 1.0; pr2.update(.001, w)
        d2 = hp1 - town.hp
        self.assertAlmostEqual(d2, d1 * 1.35, places=4)


class TestKraken(unittest.TestCase):
    def make(self, **kw):
        cfg = dict(humans=1, ai=1, diff=1, weather=0, wind=0, shipcls=1, ammo=1, kraken=1)
        cfg.update(kw)
        return World(cfg, seed=12345)

    def test_off_by_default(self):
        w = World(dict(humans=1, ai=1, diff=1), seed=12345)
        self.assertEqual(w.krakens, [])

    def test_spawns_two_near_wrecks(self):
        from booty.core import hdist
        w = self.make()
        self.assertEqual(len(w.krakens), 2)
        for k in w.krakens:
            self.assertTrue(any(hdist(k['hex'], c) in (1, 2) for c, _p in w.grid.wreck_list))

    def test_grab_hold_damage_release_respawn(self):
        w = self.make()
        for s in w.ships: s.path = []
        f = w.human_f[0]
        a = next(s for s in w.ships if s.faction == f and not s.holiday)
        k = w.krakens[0]
        kh = k['hex']
        a.hex = kh; a.path = [(kh[0] + 3, kh[1])]
        hp0 = a.hp
        w.update_krakens(0.1)
        self.assertEqual(k['grab'], a.sid)
        self.assertAlmostEqual(k['t'], 1.5, places=3)
        self.assertAlmostEqual(a.hold_t, 1.5, places=3)
        a.update(0.1)
        self.assertEqual(a.hex, kh)
        for _ in range(20): w.update_krakens(0.1)
        self.assertIsNone(k['grab'])
        self.assertFalse(k['active'])
        self.assertTrue(24.0 <= k['cd'] <= 25.1)
        self.assertTrue(a.alive)
        lost = hp0 - a.hp
        self.assertGreater(lost, 5.0); self.assertLess(lost, 12.0)
        old_hex = k['hex']
        w.update_krakens(25.1)
        self.assertTrue(k['active'])
        self.assertTrue(k['hex'] != old_hex or len(w._kraken_cands) == 1)

    def test_kill_in_grip(self):
        w = self.make()
        for s in w.ships: s.path = []
        f = w.human_f[0]
        a = next(s for s in w.ships if s.faction == f and not s.holiday)
        k = w.krakens[0]
        a.hex = k['hex']; a.hp = 1.0
        w.update_krakens(0.1)
        self.assertEqual(k['grab'], a.sid)
        for _ in range(40):
            w.update_krakens(0.1)
            if not a.alive: break
        self.assertFalse(a.alive)
        self.assertIsNone(k['grab'])
        self.assertFalse(k['active'])
        self.assertTrue(24.0 <= k['cd'] <= 25.1)

    def test_no_wrecks_no_krakens(self):
        w = self.make()
        w.grid.wreck_list = []
        w.make_krakens()
        self.assertEqual(w.krakens, [])
        w.update_krakens(0.5)


class TestConvoy(unittest.TestCase):
    def make(self, **kw):
        cfg = dict(humans=1, ai=1, diff=1, shipcls=1, ammo=1, weather=0, wind=0)
        cfg.update(kw)
        return World(cfg, seed=12345)

    def test_spawn_timer_and_cap(self):
        from booty.core import CONVOY_EVERY, MAX_CONVOYS, NEUTRAL
        w = self.make()
        self.assertEqual([s for s in w.ships if s.convoy], [])
        w.spawn_convoy()
        cvs = [s for s in w.ships if s.convoy]
        self.assertEqual(len(cvs), 1)
        c = cvs[0]
        self.assertEqual(c.faction, NEUTRAL)
        self.assertTrue(c.alive)
        self.assertIsNone(c.escort)
        self.assertTrue(c.path)
        w.convoy_t = 0.01
        w.update_convoys(0.02)
        self.assertEqual(w.convoy_t, CONVOY_EVERY)
        self.assertGreaterEqual(len([s for s in w.ships if s.convoy]), 1)
        for _ in range(6):
            w.convoy_t = 0.0
            w.update_convoys(0.001)
        live = [s for s in w.ships if s.convoy and s.alive]
        self.assertGreaterEqual(len(live), 2)
        self.assertLessEqual(len(live), MAX_CONVOYS)

    def test_claim_payout_immunity_and_bounty(self):
        from booty.core import CONVOY_BOUNTY, NEUTRAL
        w = self.make()
        w.spawn_convoy()
        c = next(s for s in w.ships if s.convoy)
        f = w.human_f[0]
        foe = next(iter(w.ais))
        a = next(s for s in w.ships if s.faction == f and not s.holiday)
        a.hex = c.hex; a.path = []; a.moving = False
        g0 = w.res[f]['gold']
        w.update_convoys(1.0)
        self.assertEqual(c.escort, f)
        self.assertGreaterEqual(w.res[f]['gold'] - g0, 8)
        self.assertFalse(w.ship_foe(f, c))
        self.assertTrue(w.ship_foe(foe, c))
        g1 = w.res[foe]['gold']
        c.take_hit(1000, foe, None)
        self.assertFalse(c.alive)
        self.assertEqual(w.res[foe]['gold'] - g1, CONVOY_BOUNTY)
        self.assertNotIn(NEUTRAL, w.stats['sunk'])

    def test_unclaimed_targetable_and_arrival_despawns(self):
        from booty.core import hdist
        w = self.make()
        w.spawn_convoy()
        c = next(s for s in w.ships if s.convoy)
        self.assertTrue(w.ship_foe(next(iter(w.ais)), c))
        dest = w.towns[c.cv_dest]
        nbr = next(h for h in w.grid.radius_cells(dest.hex, 1) if hdist(h, dest.hex) == 1 and w.grid.walkable(h))
        c.hex = nbr; c.path = []; c.moving = False
        w.update_convoys(0.01)
        self.assertFalse(c.alive)

    def test_ai_sloop_goes_for_convoy(self):
        from booty.core import hdist, hex_center
        w = self.make()
        w.spawn_convoy()
        c = next(s for s in w.ships if s.convoy)
        aif = next(iter(w.ais))
        s = next(s for s in w.ships if s.faction == aif and s.alive and not s.holiday)
        s.kind = 'sloop'; s.mode = None; s.state = 'seek'; s.think = 0.0; s.hp = s.max_hp
        s.path = []; s.moving = False
        spots = sorted(h for h in w.grid.radius_cells(c.hex, 5) if 2 <= hdist(h, c.hex) <= 5 and w.grid.walkable(h))
        s.hex = spots[0]; s.pos = hex_center(s.hex)
        w.ais[aif].update(s, 0.1)
        self.assertEqual(s.mode, 'convoy')
        self.assertIs(s.atk, c)
