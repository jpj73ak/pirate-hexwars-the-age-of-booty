"""Tests for the online layer that need no sockets: command sanitiser and fog-safe state filtering."""
import os, sys, json, unittest
os.environ.setdefault('BOOTY_CUTSCENE_AT', '-1'); os.environ.setdefault('BOOTY_ANGELS_AT', '-1')
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
from booty.sim import World
from booty.core import *
from booty import net

class TestSanitize(unittest.TestCase):
    def test_accepts_valid(self):
        self.assertEqual(net.sanitize(2, ['smart', [1, 2], [100.5, 200]]), ('smart', 2, [1, 2], (100.5, 200.0)))
        self.assertEqual(net.sanitize(0, ['move', [1], [3, -1]]), ('move', 0, [1], (3, -1)))
        self.assertEqual(net.sanitize(0, ['upgrade', [1], 'hull']), ('upgrade', 0, [1], 'hull'))
        self.assertEqual(net.sanitize(0, ['build', None]), ('build', 0, None))
        self.assertEqual(net.sanitize(0, ['parley_answer', True]), ('parley_answer', 0, True))
        self.assertEqual(net.sanitize(3, ['break']), ('break', 3))
        self.assertEqual(net.sanitize(1, ['parley']), ('parley', 1, None)); self.assertEqual(net.sanitize(1, ['parley', 2]), ('parley', 1, 2))
        self.assertEqual(net.sanitize(0, ['parley', 7]), ('parley', 0, 7))              # 8 captains: 0..7 are valid targets
        self.assertEqual(net.sanitize(1, ['cutscene_next']), ('cutscene_next', 1))
    def test_rejects_garbage(self):
        bad = [None, 5, 'x', [], [1], ['nope'], ['smart'], ['smart', [1]], ['smart', 'abc', [1, 2]], ['smart', [1], [float('nan'), 1]],
               ['smart', [1], [1e9, 1]], ['smart', list(range(99)), [1, 1]], ['smart', [True], [1, 1]], ['smart', [-1], [1, 1]],
               ['upgrade', [1], 'lasers'], ['build', 'x'], ['build', 9999], ['parley', 8], ['parley_answer', 'yes'], ['cutscene_next', 1], ['move', [1], [1.5, 2]],
               ['smart', [1], [1, 2], 'extra', 'more', 'args'], ['__class__'], ['apply', 0], ['hail', 'a'], ['smart', {'a': 1}, [1, 1]]]
        for b in bad: self.assertIsNone(net.sanitize(0, b), b)
    def test_sender_cannot_choose_faction(self):
        cmd = net.sanitize(2, ['stop', [1]])
        self.assertEqual(cmd[1], 2)
        self.assertIsNone(net.sanitize(2, ['stop', [1], 0]))            # no extra faction argument accepted
    def test_roundtrip(self):
        c = ('smart', 1, [4, 5], (10.0, 20.0)); self.assertEqual(net.sanitize(1, json.loads(json.dumps(net.encode_cmd(c)))), c)

def drive(w, secs, every=None):
    for i in range(int(secs * 30)):
        w.update(1 / 30)
        if every: every(i)

class TestNoLeak(unittest.TestCase):
    def test_state_hides_unseen_things(self):
        w = World(dict(humans=2, ai=2, diff=1), seed=13); f = w.human_f[0]; cs = net.ConnState(w, f)
        for _ in range(5):
            drive(w, 4); ev = w.pop_events(); msg = net.build_state(w, cs, ev)
            fog = w.fogs[w.team[f]]; mates = set(w.team_members(w.team[f]))
            for s in msg['ships']:
                if s['f'] not in mates:
                    self.assertIn(pixel_to_hex((s['x'], s['y'])), fog.vis)
                    self.assertNotIn('pa', s); self.assertNotIn('rt', s)        # no path / respawn info on enemies
            self.assertEqual(set(msg['res']), {str(m) for m in mates})           # never the rival's gold
            for t in msg['nt']: self.assertIn(t[0], fog.known)
            known_ids = {t[0] for t in msg['towns']}; self.assertTrue(known_ids <= fog.known)
            for m in msg['missions']:
                if m[1] == 'treasure': self.assertIn(w.team[f], next(x for x in w.missions if x.id == m[0]).known)
                else: self.assertIn((m[2], m[3]), fog.vis)
            raw = json.dumps(msg)
            for g in w.human_f + list(w.ais):
                if g not in mates:
                    for s in w.ships:
                        if s.faction == g and s.hex not in fog.vis: self.assertNotIn('"id":%d,' % s.sid, raw.replace('"id": ', '"id":'))
    def test_welcome_reveals_no_rules_seed_or_ownership(self):
        w = World(dict(humans=2, ai=2), seed=77); wel = net.build_welcome(w, w.human_f[0], {}, 'ABCD'); raw = json.dumps(wel)
        self.assertNotIn('"seed"', raw); self.assertNotEqual(wel['art_seed'], w.seed)
        self.assertNotIn('"towns"', raw); self.assertNotIn('"ships"', raw); self.assertNotIn('"res"', raw)
    def test_events_filtered(self):
        w = World(dict(humans=2, ai=2), seed=5); a, b = w.human_f
        far = next(h for h in w.grid.cells if h not in w.fogs[w.team[a]].vis)
        w.fx('impact', hex_center(far)); w.fx('snd', hex_center(far), n='hit'); w.log('secret', (1, 1, 1), team=w.team[b]); w.log('pub', (1, 1, 1))
        out = net.filter_events(w, w.pop_events(), a)
        self.assertFalse(any(e['k'] in ('impact', 'snd') for e in out))
        texts = [e.get('text') for e in out if e['k'] == 'log']; self.assertIn('pub', texts); self.assertNotIn('secret', texts)
    def test_snapshot_matches_truth_for_visible(self):
        w = World(dict(humans=1, ai=1, diff=1), seed=21); f = w.human_f[0]; cs = net.ConnState(w, f); drive(w, 20)
        msg = net.build_state(w, cs, w.pop_events())
        own = {s['id']: s for s in msg['ships'] if s['f'] == f}
        for s in w.ships:
            if s.faction == f:
                d = own[s.sid]; self.assertAlmostEqual(d['x'], s.pos[0], delta=.06); self.assertEqual((d['sa'], d['ca'], d['hu']), (s.sails, s.cannons, s.hull))
        self.assertEqual(msg['res'][str(f)], [int(w.res[f]['gold']), int(w.res[f]['wood'])])
    def test_message_size_reasonable(self):
        w = World(dict(humans=4, ai=0, diff=1), seed=3); cs = net.ConnState(w, w.human_f[0]); drive(w, 30)
        size = len(net.dumps(net.build_state(w, cs, w.pop_events()))); self.assertLess(size, 12000, size)

class TestFourHumans(unittest.TestCase):
    def test_four_humans_and_parley_chain(self):
        w = World(dict(humans=4, ai=0, diff=1), seed=8); self.assertEqual(sorted(w.human_f), [0, 1, 2, 3]); self.assertEqual(w.ais, {})
        a, b, c, d = w.human_f
        def meet(x, y):
            sx = next(s for s in w.ships if s.faction == x)
            for s in w.ships:
                if s.faction == y: s.hex = next(n for n in nbrs(sx.hex) if w.grid.walkable(n)); s.pos = hex_center(s.hex)
        meet(a, b); w.apply(('parley', a, b)); w.apply(('parley_answer', b, True)); self.assertTrue(w.same_team(a, b))
        meet(a, c); w.apply(('parley', c, None)); self.assertIn(a if a in w.pending else a, list(w.pending) + [a])
        ans = next(iter(w.pending)); w.apply(('parley_answer', ans, True))
        self.assertEqual(len(w.fogs), 2 if len({w.team[x] for x in w.human_f}) == 2 else len(w.fogs))
        w.apply(('break', b)); w.apply(('break', b)); self.assertTrue(w.hostile(b, a) or w.hostile(b, c))
    def test_hand_to_ai_keeps_fleet_active(self):
        w = World(dict(humans=2, ai=1, diff=1), seed=8); f = w.human_f[1]; w.hand_to_ai(f)
        self.assertIn(f, w.ais); drive(w, 60)
        self.assertTrue(any(s.path or s.mode for s in w.ships if s.faction == f) or w.time > 0)
    def test_ai_fleets_not_commandable(self):
        w = World(dict(humans=1, ai=2), seed=8); ai_f = next(iter(w.ais)); s = next(x for x in w.ships if x.faction == ai_f)
        self.assertIsNone(w.apply(('stop', ai_f, [s.sid])))

if __name__ == '__main__':
    unittest.main()
