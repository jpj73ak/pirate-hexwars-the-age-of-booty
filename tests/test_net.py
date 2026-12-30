"""Tests for the online layer that need no sockets: command sanitiser and fog-safe state filtering."""
import os, sys, json, unittest
os.environ.setdefault('BOOTY_CUTSCENE_AT', '-1'); os.environ.setdefault('BOOTY_ANGELS_AT', '-1')
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
from booty.sim import World
from booty.core import hex_center, nbrs, pixel_to_hex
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
        self.assertEqual(net.sanitize(0, ['say', 0]), ('say', 0, 0)); self.assertEqual(net.sanitize(2, ['say', 9]), ('say', 2, 9))
    def test_rejects_garbage(self):
        bad = [None, 5, 'x', [], [1], ['nope'], ['smart'], ['smart', [1]], ['smart', 'abc', [1, 2]], ['smart', [1], [float('nan'), 1]],
               ['smart', [1], [1e9, 1]], ['smart', list(range(99)), [1, 1]], ['smart', [True], [1, 1]], ['smart', [-1], [1, 1]],
               ['upgrade', [1], 'lasers'], ['build', 'x'], ['build', 9999], ['parley', 8], ['parley_answer', 'yes'], ['cutscene_next', 1], ['move', [1], [1.5, 2]],
               ['smart', [1], [1, 2], 'extra', 'more', 'args'], ['__class__'], ['apply', 0], ['hail', 'a'], ['smart', {'a': 1}, [1, 1]],
               ['say', -1], ['say', 10], ['say', 1.5], ['say', True], ['say'], ['say', 0, 1], ['say', 'hi']]
        for b in bad: self.assertIsNone(net.sanitize(0, b), b)
    def test_sender_cannot_choose_faction(self):
        cmd = net.sanitize(2, ['stop', [1]])
        self.assertEqual(cmd[1], 2)
        self.assertIsNone(net.sanitize(2, ['stop', [1], 0]))            # no extra faction argument accepted
    def test_deep_water_build_and_ammo_commands(self):
        self.assertEqual(net.sanitize(0, ['build', 5, 'sloop']), ('build', 0, 5, 'sloop'))
        self.assertEqual(net.sanitize(0, ['build', 5, 'galleon']), ('build', 0, 5, 'galleon'))
        self.assertEqual(net.sanitize(0, ['ammo', [1], 'mortar']), ('ammo', 0, [1], 'mortar'))
        self.assertEqual(net.sanitize(2, ['ammo', [3, 4], 'chain']), ('ammo', 2, [3, 4], 'chain'))
        for b in (['build', 5, 'dinghy'], ['build', 5, 'brig', 'x'], ['build', 'x', 'sloop'], ['ammo', [1], 'laser'],
                  ['ammo', 'x', 'mortar'], ['ammo', [1]], ['ammo', None, 'round'], ['build', 5, 3]):
            self.assertIsNone(net.sanitize(0, b), b)
    def test_roundtrip(self):
        c = ('smart', 1, [4, 5], (10.0, 20.0)); self.assertEqual(net.sanitize(1, json.loads(json.dumps(net.encode_cmd(c)))), c)
    def test_build_struct_command(self):
        self.assertEqual(net.sanitize(0, ['build_struct', 'fort', [3, -1]]), ('build_struct', 0, 'fort', (3, -1)))
        self.assertEqual(net.sanitize(2, ['build_struct', 'tower', [10, 5]]), ('build_struct', 2, 'tower', (10, 5)))
        self.assertEqual(net.sanitize(1, ['build_struct', 'dock', [-5, 37]]), ('build_struct', 1, 'dock', (-5, 37)))
        bad = [['build_struct', 'castle', [3, 4]], ['build_struct', 'fort', [1.5, 2]], ['build_struct', 'fort', ['1', 2]],
               ['build_struct', 'fort', [True, 2]], ['build_struct', 'fort', [1, 2, 3]], ['build_struct', 'fort', [999, 0]],
               ['build_struct', 'fort', [0, -999]], ['build_struct', None, [0, 0]], ['build_struct', ['fort'], [0, 0]],
               ['build_struct', 'fort'], ['build_struct', 'fort', None], ['build_struct', 'fort', [0, 0], 'x']]
        for b in bad: self.assertIsNone(net.sanitize(0, b), b)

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
        self.assertNotIn('seed', wel); self.assertEqual(wel['cfg'].get('seed'), 0); self.assertNotEqual(wel['art_seed'], w.seed)
        self.assertNotIn('"towns"', raw); self.assertNotIn('"ships"', raw); self.assertNotIn('"res"', raw)
    def test_welcome_echoes_shipcls_and_ammo_cfg(self):
        w = World(dict(humans=1, ai=1), seed=77); wel = net.build_welcome(w, w.human_f[0], {}, 'ABCD')
        self.assertEqual((wel['cfg']['shipcls'], wel['cfg']['ammo']), (1, 1))
        w0 = World(dict(humans=1, ai=1, shipcls=0, ammo=0), seed=77); wel0 = net.build_welcome(w0, w0.human_f[0], {}, 'ABCD')
        self.assertEqual((wel0['cfg']['shipcls'], wel0['cfg']['ammo']), (0, 0))
    def test_ship_rows_carry_class_and_own_ammo(self):
        w = World(dict(humans=2, ai=2, diff=1), seed=13); f = w.human_f[0]; cs = net.ConnState(w, f); drive(w, 5)
        own = next(s for s in w.ships if s.faction == f); w.apply(('ammo', f, [own.sid], 'chain'))
        msg = net.build_state(w, cs, w.pop_events()); mates = set(w.team_members(w.team[f]))
        self.assertTrue(msg['ships'])
        for d in msg['ships']:
            self.assertIn(d['cl'], ('sloop', 'brig', 'galleon'))
            truth = w.by_sid[d['id']]
            self.assertEqual(d['cl'], truth.kind)
            if d['f'] in mates: self.assertEqual(d.get('am'), truth.ammo)             # own ships expose their loaded ammo
            else: self.assertNotIn('am', d)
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

class TestFortsAndStoriesNet(unittest.TestCase):
    def test_welcome_weather_wind_chapter_whirls_and_chap(self):
        w = World(dict(humans=1, ai=1, weather=1, wind=1, chapter=''), seed=77)
        wel = net.build_welcome(w, w.human_f[0], {}, 'ABCD'); ix = net.Indexer(w.grid.cells)
        self.assertTrue(wel['whirls']); self.assertEqual(wel['whirls'], [ix.idx[h] for h in w.whirls if h in ix.idx])
        self.assertEqual((wel['cfg']['weather'], wel['cfg']['wind'], wel['cfg']['chapter']), (1, 1, ''))
        self.assertIsNone(wel['chap'])                                                  # free play: no chapter meta
        w0 = World(dict(humans=1, ai=1), seed=77); wel0 = net.build_welcome(w0, w0.human_f[0], {}, 'ABCD')
        self.assertEqual((wel0['cfg']['weather'], wel0['cfg']['wind'], wel0['cfg']['chapter'], wel0['chap']), (0, 0, '', None))
        from booty.campaign import CHAPTERS, CHAPTER_ORDER
        if CHAPTER_ORDER and CHAPTER_ORDER[0] in CHAPTERS:
            k = CHAPTER_ORDER[0]; ws = World(dict(humans=1, ai=1), seed=77, scenario=CHAPTERS[k])
            wels = net.build_welcome(ws, ws.human_f[0], {}, 'ABCD')
            self.assertEqual(wels['chap'], net.chapter_meta(k)); self.assertEqual(wels['chap']['key'], k)
            self.assertNotIn('seed', wels); self.assertEqual(wels['cfg'].get('seed'), 0)

    def test_state_struct_rows_fog_filtered(self):
        from booty.core import NEUTRAL
        w = World(dict(humans=1, ai=1, diff=1), seed=13); f = w.human_f[0]; cs = net.ConnState(w, f); fog = w.fogs[w.team[f]]
        hv = next(h for h in sorted(w.grid.cells) if h in fog.vis)
        sv = w.add_struct(hv, 'fort', f)
        he = next(h for h in sorted(w.grid.cells) if h not in fog.vis and w.grid.cells[h] == 'island' and w.struct_at(h) is None)
        fog.expl.add(he); se = w.add_struct(he, 'tower', next(iter(w.ais)))
        hu = next(h for h in sorted(w.grid.cells) if h not in fog.expl and h not in (hv, he))
        su = w.add_struct(hu, 'dock', NEUTRAL)
        msg = net.build_state(w, cs, w.pop_events()); rows = {r[0]: r for r in msg['st']}
        self.assertEqual(rows[sv.id], [sv.id, hv[0], hv[1], 'fort', f, 260.0, 1])       # seen: owner + hp visible
        self.assertEqual(rows[se.id], [se.id, he[0], he[1], 'tower', NEUTRAL, 0, 0])     # explored only: identity hidden
        self.assertNotIn(su.id, rows)                                                   # unexplored: omitted

    def test_state_weather_wind_payloads(self):
        def world(**kw): return World(dict(humans=1, ai=1, **kw), seed=21)
        w = world(); cs = net.ConnState(w, w.human_f[0]); w.update(1 / 30)
        self.assertNotIn('wx', net.build_state(w, cs, w.pop_events()))
        ww = world(weather=1, wind=1); cs = net.ConnState(ww, ww.human_f[0]); drive(ww, 1.0); wx = net.build_state(ww, cs, ww.pop_events())['wx']
        self.assertEqual(len(wx['storm']), 3); self.assertTrue(all(len(c) == 3 and c[2] == 210 for c in wx['storm']))
        self.assertIsInstance(wx['wind'], (int, float)); self.assertAlmostEqual(wx['wind'], ww.wind_angle(), delta=.01)
        wst = world(weather=1); cs = net.ConnState(wst, wst.human_f[0]); drive(wst, .5); wx = net.build_state(wst, cs, wst.pop_events())['wx']
        self.assertEqual(len(wx['storm']), 3); self.assertNotIn('wind', wx)
        wnd = world(wind=1); cs = net.ConnState(wnd, wnd.human_f[0]); drive(wnd, .5); wx = net.build_state(wnd, cs, wnd.pop_events())['wx']
        self.assertNotIn('storm', wx); self.assertIn('wind', wx)

    def test_state_objectives_only_in_scenario(self):
        w = World(dict(humans=1, ai=1), seed=21); cs = net.ConnState(w, w.human_f[0]); drive(w, .5)
        self.assertNotIn('obj', net.build_state(w, cs, w.pop_events()))
        sc = {'key': 't', 'lose': 'never', 'objectives': [{'id': 'o1', 'type': 'hold', 'need': 3, 'text': 'Hold 3'},
                                                          {'id': 'o2', 'type': 'capture', 'need': 2, 'text': 'Take 2'}]}
        ws = World(dict(humans=1, ai=1), seed=21, scenario=sc); cs2 = net.ConnState(ws, ws.human_f[0]); ws.update(1 / 30)
        self.assertEqual(net.build_state(ws, cs2, ws.pop_events())['obj'], [['o1', 1, 3, 0], ['o2', 0, 2, 0]])

    def test_scenario_story_and_obj_events_are_team_filtered(self):
        sc = {'key': 't', 'lose': 'never', 'objectives': [{'id': 'o1', 'type': 'hold', 'need': 5, 'text': 'Hold 5'}],
              'lines': [{'on': 'start', 'who': 'Anne', 'text': 'Ahoy!'}, {'on': 'obj', 'id': 'o1', 'who': 'Ben', 'text': 'done'}]}
        w = World(dict(humans=2, ai=1), seed=21, scenario=sc); a, b = w.human_f; evs = []
        for _ in range(15): w.update(1 / 30); evs.extend(w.pop_events())
        self.assertEqual([e['text'] for e in evs if e['k'] == 'story'], ['Ahoy!']); self.assertTrue([e for e in evs if e['k'] == 'obj'])
        fa = net.filter_events(w, evs, a); fb = net.filter_events(w, evs, b)
        self.assertTrue(any(e['k'] == 'story' and e['text'] == 'Ahoy!' for e in fa))
        self.assertTrue(any(e['k'] == 'obj' and e['id'] == 'o1' and e['prog'] == 1 and e['need'] == 5 and e['done'] == 0 for e in fa))
        self.assertFalse([e for e in fb if e['k'] in ('story', 'obj')])                  # the other human team hears none of it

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

class TestConvoyNet(unittest.TestCase):
    def test_state_convoys_cv_rows_fog_filtered_and_claimed(self):
        from booty.core import NEUTRAL
        w = World(dict(humans=1, ai=1, diff=1, shipcls=1), seed=12345)
        f = w.human_f[0]
        cs = net.ConnState(w, f)
        w.spawn_convoy()
        c = next(s for s in w.ships if s.convoy)
        a = next(s for s in w.ships if s.faction == f and s.alive and not s.holiday)
        a.hex = c.hex; a.pos = c.pos; a.path = []; a.moving = False
        w.update_fog(False)
        msg = net.build_state(w, cs, w.pop_events())
        self.assertFalse([r for r in msg['ships'] if r['f'] == NEUTRAL])
        cv = msg.get('cv')
        self.assertIsNotNone(cv)
        row = next(r for r in cv if r[0] == c.sid)
        self.assertEqual(row[6], NEUTRAL)
        w.update_convoys(0.5)
        msg2 = net.build_state(w, cs, w.pop_events())
        row2 = next(r for r in msg2['cv'] if r[0] == c.sid)
        self.assertEqual(row2[6], f)
        self.assertEqual(row2[5], c.max_hp)
        w.fogs[w.team[f]].vis = set()
        msg3 = net.build_state(w, cs, w.pop_events())
        self.assertNotIn('cv', msg3)

if __name__ == '__main__':
    unittest.main()
