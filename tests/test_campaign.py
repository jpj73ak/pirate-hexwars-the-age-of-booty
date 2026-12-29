"""Story campaign data + scenario wiring (booty/campaign.py). Run: PYTHONPATH=/tmp/wslib python3 -m unittest tests.test_campaign"""
import os, sys, unittest
os.environ.setdefault('BOOTY_CUTSCENE_AT', '-1'); os.environ.setdefault('BOOTY_ANGELS_AT', '-1')
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
from booty.campaign import CHAPTERS, CHAPTER_ORDER, chapter_meta, catalog
from booty.core import CLASSES, NEUTRAL
from booty.data import CAPTAINS, RESCUED, HOLIDAY
from booty.sim import World

NAMES = {c.name for grp in CAPTAINS.values() for c in grp} | {c.name for c in RESCUED} | {c.name for c in HOLIDAY}
OBJ_TYPES = {'capture', 'hold', 'dig', 'rescue', 'sink', 'discover', 'defend'}
REQUIRED = ('key', 'title', 'sub', 'blurb', 'brief', 'seed', 'ai', 'diff', 'weather', 'wind', 'shipcls', 'ammo', 'gold', 'wood', 'ships', 'objectives', 'lose', 'lines', 'unlocks')


class TestCampaignSchema(unittest.TestCase):
    def test_order_and_keys(self):
        self.assertEqual(CHAPTER_ORDER, ['ch1', 'ch2', 'ch3', 'ch4', 'ch5', 'ch6', 'ch7', 'ch8'])
        self.assertEqual(set(CHAPTERS), set(CHAPTER_ORDER))
        self.assertEqual(len(CHAPTERS), 8)
        for k in CHAPTER_ORDER: self.assertEqual(CHAPTERS[k]['key'], k)

    def test_chapter_fields(self):
        for k in CHAPTER_ORDER:
            c = CHAPTERS[k]
            for key in REQUIRED: self.assertIn(key, c, (k, key))
            self.assertIsInstance(c['seed'], int); self.assertNotIsInstance(c['seed'], bool)
            self.assertIn(c['ai'], (1, 2), k); self.assertIn(c['diff'], (0, 1, 2), k)
            for key in ('weather', 'wind', 'shipcls', 'ammo'): self.assertIn(c[key], (0, 1), (k, key))
            for key in ('gold', 'wood'): self.assertIsInstance(c[key], int, (k, key)); self.assertGreaterEqual(c[key], 0)
            self.assertIn(c['lose'], ('no_towns', 'never'), k)
            for key in ('title', 'sub', 'blurb', 'brief', 'unlocks'):
                self.assertIsInstance(c[key], str, (k, key)); self.assertTrue(c[key].strip(), (k, key))
            self.assertLessEqual(len(c['sub']), 80, k); self.assertLessEqual(len(c['title']), 40, k)
            self.assertGreaterEqual(len(c['blurb']), 40, k); self.assertLessEqual(len(c['blurb']), 260, k)
            self.assertGreaterEqual(len(c['brief']), 120, k); self.assertLessEqual(len(c['brief']), 800, k)
            self.assertTrue(c['unlocks'].startswith('Unlocks:'), k)
            self.assertIsInstance(c['ships'], list); self.assertTrue(1 <= len(c['ships']) <= 6, k)
            for kd in c['ships']:
                self.assertIn(kd, CLASSES, (k, kd))
                if not c['shipcls']: self.assertEqual(kd, 'brig', (k, kd))      # Ship() forces brig when classes are off
        self.assertEqual(len({CHAPTERS[k]['seed'] for k in CHAPTER_ORDER}), 8)   # every chapter has its own map

    def test_objectives(self):
        for k in CHAPTER_ORDER:
            c = CHAPTERS[k]; objs = c['objectives']
            self.assertTrue(1 <= len(objs) <= 3, k)
            ids = [o['id'] for o in objs]
            self.assertEqual(len(ids), len(set(ids)), k)
            for o in objs:
                for key in ('id', 'type', 'need', 'text', 'optional'): self.assertIn(key, o, (k, o))
                self.assertIn(o['type'], OBJ_TYPES, (k, o))
                self.assertIsInstance(o['need'], int, (k, o)); self.assertGreaterEqual(o['need'], 1, (k, o))
                self.assertIn(o['optional'], (0, 1), (k, o))
                self.assertIsInstance(o['text'], str, (k, o)); self.assertTrue(0 < len(o['text']) <= 60, (k, o['text']))
            self.assertTrue(any(not o['optional'] for o in objs), k)            # at least one required objective

    def test_lines(self):
        for k in CHAPTER_ORDER:
            c = CHAPTERS[k]; lines = c['lines']; ids = {o['id'] for o in c['objectives']}
            self.assertTrue(4 <= len(lines) <= 8, k)
            opening = False; closing = False
            for ln in lines:
                self.assertIn('who', ln, k); self.assertIn(ln['who'], NAMES, (k, ln['who']))
                self.assertIsInstance(ln.get('text'), str, k); self.assertTrue(0 < len(ln['text']) <= 200, (k, ln.get('text')))
                if 'at' in ln:
                    self.assertIsInstance(ln['at'], (int, float), k); self.assertNotIsInstance(ln['at'], bool)
                    self.assertGreater(ln['at'], 0, k); self.assertLessEqual(ln['at'], 60, k)
                    if 0.5 <= ln['at'] <= 3: opening = True
                elif 'on' in ln:
                    trig = ln['on']
                    self.assertIn(trig, ('start', 'capture', 'dig', 'rescue', 'sink', 'obj'), (k, ln))
                    if trig in ('capture', 'dig', 'rescue', 'sink'): self.assertGreaterEqual(ln.get('n', 1), 1, (k, ln))
                    if trig == 'obj':
                        self.assertIn(ln.get('id'), ids, (k, ln)); closing = True
                else: self.fail('line without trigger: %r (%s)' % (ln, k))
            self.assertTrue(opening, k + ': needs an opening line at 0.5-3 s')
            self.assertTrue(closing, k + ': needs a closing line on an objective')
        times = [sorted(ln['at'] for ln in CHAPTERS[k]['lines'] if 'at' in ln) for k in CHAPTER_ORDER]
        for k, ts in zip(CHAPTER_ORDER, times): self.assertEqual(len(ts), len(set(ts)), k)   # one voice at a time on opening

    def test_meta_and_catalog(self):
        for k in CHAPTER_ORDER:
            c = CHAPTERS[k]; m = chapter_meta(k)
            self.assertEqual(m['key'], k); self.assertEqual(m['title'], c['title'])
            self.assertNotIn('lines', m); self.assertNotIn('seed', m); self.assertEqual(m['brief'], c['brief'])
            self.assertEqual(m['objectives'], [[o['id'], o['text'], o['optional']] for o in c['objectives']])
            self.assertEqual(m['humans_max'], 6); self.assertEqual(m['ai'], c['ai']); self.assertEqual(m['unlocks'], c['unlocks'])
        self.assertIsNone(chapter_meta('nope')); self.assertEqual(chapter_meta(''), None)
        cat = catalog(); self.assertEqual([x['key'] for x in cat], CHAPTER_ORDER); self.assertEqual([x['order'] for x in cat], list(range(1, 9)))
        for row in cat: self.assertEqual(row['title'], CHAPTERS[row['key']]['title'])


class TestCampaignWorld(unittest.TestCase):
    def test_every_chapter_builds_and_runs(self):
        for k in CHAPTER_ORDER:
            c = CHAPTERS[k]
            w = World(dict(humans=1, chapter=k), scenario=c)
            f = w.human_f[0]; tid = w.team[f]
            self.assertEqual(w.chap, k); self.assertEqual(w.seed, c['seed'])
            self.assertEqual(len(w.human_f), 1); self.assertEqual(len(w.ais), c['ai'])
            for key in ('ai', 'diff', 'weather', 'wind', 'shipcls', 'ammo'): self.assertEqual(w.cfg[key], c[key], (k, key))
            self.assertEqual(w.cfg['chapter'], k)
            self.assertEqual(w.res[f]['gold'], c['gold'], k); self.assertEqual(w.res[f]['wood'], c['wood'], k)
            mine = [s for s in w.ships if s.faction in w.human_f]
            want = [kd if (kd == 'brig' or c['shipcls']) else 'brig' for kd in c['ships']]
            self.assertEqual([s.kind for s in mine], want, k)
            self.assertEqual([o['id'] for o in w.objectives], [o['id'] for o in c['objectives']], k)
            self.assertTrue(all(o['prog'] == 0 and not o['done'] for o in w.objectives), k)
            texts = {ln['text'] for ln in c['lines']}
            story = []; early = None
            for tick in range(int(30 * 30)):
                w.update(1 / 30)
                ev = w.pop_events()
                for e in ev:
                    if e.get('k') == 'story':
                        self.assertEqual(e.get('team'), tid, k); self.assertIn(e.get('who'), NAMES, k); self.assertIn(e.get('text'), texts, k)
                        story.append(e['text']); early = early if early is not None else (tick + 1) / 30
            self.assertIsNotNone(early, k + ': no story line fired in 30 s')
            self.assertLessEqual(early, 5.0, (k, early))                            # opening line in the first 5 s
            self.assertEqual(len(story), len(set(story)), k)                        # no line repeats
            self.assertGreaterEqual(len(story), 2, k)                               # opening plus a reaction
            self.assertTrue(all(o['prog'] >= 0 for o in w.objectives), k)

    def test_ch1_capture_two_towns_wins(self):
        c = CHAPTERS['ch1']; w = World(dict(humans=1, chapter='ch1'), scenario=c)
        f = w.human_f[0]; tid = w.team[f]; self.assertEqual(tid, 0)
        neutral = [t for t in w.towns if t.owner == NEUTRAL][:2]
        self.assertEqual(len(neutral), 2)
        for t in neutral: w.capture(t, f)
        self.assertEqual(w.caps.get(tid), 2)
        w.update(1 / 30)
        ev = w.pop_events()
        self.assertTrue(any(o['id'] == 'watch' and o['done'] for o in w.objectives))
        self.assertEqual(w.winner, tid); self.assertEqual(w.win_fs, [f])
        self.assertTrue(any(e.get('k') == 'obj' and e.get('id') == 'watch' and e.get('done') == 1 and e.get('team') == tid for e in ev))
        self.assertTrue(any(e.get('k') == 'story' and e.get('who') == 'Old Maggie Flint' for e in ev))
        for _ in range(10): w.update(1 / 30); w.pop_events()
        self.assertEqual(w.winner, tid)

if __name__ == '__main__': unittest.main()
