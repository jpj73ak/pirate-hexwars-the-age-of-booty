"""End-to-end online tests: a real server process on a local port, bot clients over real WebSockets."""
import os, sys, json, time, subprocess, unittest, urllib.request, socket
os.environ.setdefault('BOOTY_CUTSCENE_AT', '-1'); os.environ.setdefault('BOOTY_ANGELS_AT', '-1')
ROOT = os.path.join(os.path.dirname(__file__), '..')
sys.path.insert(0, ROOT)
from booty.core import COLS, ROWS
try:
    from websockets.sync.client import connect
    HAVE_WS = True
except Exception:
    HAVE_WS = False

def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p

class Bot:
    def __init__(self, port, name):
        self.ws = connect('ws://127.0.0.1:%d' % port, max_size=None, close_timeout=1, ping_interval=None); self.name = name; self.msgs = []; self.welcome = None; self.token = None; self.faction = None
        self.send({'t': 'hello', 'proto': 1, 'name': name})
    def send(self, o): self.ws.send(json.dumps(o))
    def pump(self, secs=.5, until=None):
        end = time.time() + secs
        while time.time() < end:
            try: raw = self.ws.recv(timeout=.1)
            except TimeoutError: continue
            except Exception: return
            m = json.loads(raw); self.msgs.append(m)
            if m['t'] == 'welcome': self.welcome = m
            if m['t'] == 'joined': self.token = m['token']; self.faction = m['faction']; self.room = m['room']
            if until and until(m): return m
    def last(self, t):
        for m in reversed(self.msgs):
            if m['t'] == t: return m
    def close(self):
        try: self.ws.close()
        except Exception: pass

@unittest.skipUnless(HAVE_WS, 'websockets not installed')
class TestServer(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.port = free_port()
        cls.proc = subprocess.Popen([sys.executable, os.path.join(ROOT, 'server.py'), '--port', str(cls.port)], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        for _ in range(60):
            try: urllib.request.urlopen('http://127.0.0.1:%d/health' % cls.port, timeout=1).read(); break
            except Exception: time.sleep(.2)
    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate(); cls.proc.wait(5)
    def health(self): return json.loads(urllib.request.urlopen('http://127.0.0.1:%d/health' % self.port, timeout=2).read())

    def lobby_game(self, n=2, ai=1):
        a = Bot(self.port, 'Ann'); a.pump(.3)
        a.send({'t': 'create', 'cfg': {'humans': n, 'ai': ai, 'diff': 0}}); m = a.pump(2, lambda m: m['t'] == 'lobby'); code = a.last('lobby')['room']
        bots = [a]
        for i in range(n - 1):
            b = Bot(self.port, 'Bob%d' % i); b.pump(.3); b.send({'t': 'join', 'room': code}); b.pump(1, lambda m: m['t'] == 'lobby'); bots.append(b)
        a.send({'t': 'start'})
        for b in bots: b.pump(3, lambda m: m['t'] == 'joined')
        return bots, code

    def test_health_and_plain_http(self):
        h = self.health(); self.assertTrue(h['ok'])
        body = urllib.request.urlopen('http://127.0.0.1:%d/' % self.port, timeout=2).read().decode(); self.assertIn('server is running', body)

    def test_full_game_flow_and_no_spoofing(self):
        (a, b), code = self.lobby_game(2, 1)
        self.assertEqual(len(code), 4); self.assertNotEqual(a.faction, b.faction)
        for bot in (a, b): bot.pump(2, lambda m: m['t'] == 's')
        sa = a.last('s'); self.assertTrue(sa and sa['ships'])
        mine = [s['id'] for s in sa['ships'] if s['f'] == a.faction]
        self.assertTrue(mine)
        raw_before = len(a.msgs)
        # A orders its ship; also try to order B's ship (must be ignored) and to smuggle a faction
        foe = [s['id'] for s in b.last('s')['ships'] if s['f'] == b.faction][0]
        far = [400.0, 400.0]
        a.send({'t': 'cmd', 'c': ['smart', [foe], far]}); a.send({'t': 'cmd', 'c': ['stop', [mine[0]], 2]}); a.send({'t': 'cmd', 'c': ['smart', mine, far]})
        a.pump(3); sa2 = a.last('s'); own = {s['id']: s for s in sa2['ships'] if s['f'] == a.faction}
        self.assertTrue(any(s.get('pa') or s.get('md') for s in own.values()) or sa2['tm'] > sa['tm'])
        sb = b.last('s'); bmine = {s['id']: s for s in sb['ships'] if s['f'] == b.faction}
        self.assertEqual(bmine[foe].get('md', ''), '')                              # A could not command B's ship
        self.assertEqual(set(sb['res']), {str(b.faction)})                          # B never sees A's resources
        self.assertEqual(a.welcome['you'], a.faction)
        for bot in (a, b): bot.close()

    def test_garbage_and_oversize_do_not_crash(self):
        (a, b), code = self.lobby_game(2, 1)
        for junk in ('not json', '[1,2,3]', '{"t": "cmd"}', '{"t": "cmd", "c": "x"}', '{"t":"cmd","c":["smart",[1],[1e99,1]]}', '{"t":"nope"}'):
            a.ws.send(junk)
        a.send({'t': 'cmd', 'c': ['stop', [1]]}); a.pump(1.5)
        self.assertTrue(self.health()['ok'])
        c = Bot(self.port, 'Big'); c.pump(.3)
        try: c.ws.send('x' * 70000); c.pump(1)
        except Exception: pass
        self.assertTrue(self.health()['ok'])
        for bot in (a, b, c): bot.close()

    def test_lobby_rules(self):
        a = Bot(self.port, 'Host'); a.pump(.3); a.send({'t': 'create', 'cfg': {'humans': 2, 'ai': 1}}); a.pump(1, lambda m: m['t'] == 'lobby'); code = a.last('lobby')['room']
        bad = Bot(self.port, 'X'); bad.pump(.3); bad.send({'t': 'join', 'room': 'ZZZZ'}); bad.pump(1, lambda m: m['t'] == 'err'); self.assertIn('No game', bad.last('err')['msg'])
        b = Bot(self.port, 'B'); b.pump(.3); b.send({'t': 'join', 'room': code.lower()}); b.pump(1, lambda m: m['t'] == 'lobby')
        c = Bot(self.port, 'C'); c.pump(.3); c.send({'t': 'join', 'room': code}); c.pump(1, lambda m: m['t'] == 'err'); self.assertIn('full', c.last('err')['msg'])
        old = Bot(self.port, 'Old'); old.ws.send(json.dumps({'t': 'hello', 'proto': 999})); old.pump(1, lambda m: m['t'] == 'err'); self.assertIn('version', old.last('err')['msg'])
        b.send({'t': 'cfg', 'cfg': {'humans': 4}}); b.pump(.5); self.assertEqual(a.last('lobby')['cfg']['humans'], 2)    # non-host cannot change settings
        for bot in (a, b, c, old, bad): bot.close()

    def test_reconnect_keeps_seat(self):
        (a, b), code = self.lobby_game(2, 1); a.pump(1.5); tok, fac = a.token, a.faction
        a.close(); time.sleep(.6)
        a2 = Bot(self.port, 'Ann'); a2.pump(.3); a2.send({'t': 'rejoin', 'room': code, 'token': tok}); a2.pump(3, lambda m: m['t'] == 's')
        self.assertEqual(a2.faction, fac); self.assertIsNotNone(a2.last('s'))
        a2.send({'t': 'rejoin', 'room': code, 'token': 'wrong'}); a2.pump(1)
        for bot in (a2, b): bot.close()

    def test_four_players_and_tick_performance(self):
        bots, code = self.lobby_game(4, 0)
        for bot in bots: bot.pump(6)
        counts = [sum(1 for m in bot.msgs if m['t'] == 's') for bot in bots]
        self.assertTrue(all(c >= 40 for c in counts), counts)                        # about 15 states per second each
        sizes = [max(len(json.dumps(m)) for m in bot.msgs if m['t'] == 's') for bot in bots]; self.assertLess(max(sizes), 15000, sizes)
        for bot in bots: bot.close()

    def test_eight_players_full_room(self):
        bots, code = self.lobby_game(8, 0)
        self.assertEqual(sorted(b.faction for b in bots), list(range(8)))
        for bot in bots: bot.pump(3, lambda m: m['t'] == 's')
        welcome = bots[0].welcome
        self.assertEqual(len(welcome['cells']), COLS * ROWS)
        self.assertEqual(len(welcome['factions']), 8)
        for bot in bots: bot.close()

if __name__ == '__main__':
    unittest.main()
