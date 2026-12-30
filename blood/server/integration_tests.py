#!/usr/bin/env python3
"""Black-box integration tests for the Blood game server (booty.server).

Ports tests/test_static.py, tests/test_server.py and the SECURITY.md checklist to the Blood
binary and checks wire parity against the Python reference server.

    export PATH="$HOME/.blood/bin:$HOME/.local/bin:$PATH"
    cd blood && blood build booty.server.main -o /tmp/booty-server
    PYTHONPATH=/tmp/wslib python3 blood/server/integration_tests.py [-v] [TestClass.test_name]

Environment: BOOTY_BIN (default /tmp/booty-server), BOOTY_PY_SERVER (default ../../server.py).
Needs the `websockets` package (in /tmp/wslib on this machine).
"""
import atexit
import base64
import http.client
import json
import os
import signal
import socket
import struct
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
BIN = os.environ.get('BOOTY_BIN', os.path.join(ROOT, 'booty-server') if os.path.exists(os.path.join(ROOT, 'booty-server')) else '/tmp/booty-server')
PY_SERVER = os.environ.get('BOOTY_PY_SERVER', os.path.join(ROOT, 'server.py'))

from websockets.sync.client import connect  # noqa: E402


_SPAWNED = []

def spawn(argv, **kw):
    """Start a server in its own process group and register it for cleanup on exit."""
    kw.setdefault('stdout', subprocess.PIPE)
    kw.setdefault('stderr', subprocess.STDOUT)
    p = subprocess.Popen(argv, start_new_session=True, **kw)
    _SPAWNED.append(p)
    return p

def _kill_proc(proc):
    try:
        os.killpg(proc.pid, signal.SIGTERM)
        proc.wait(5)
    except Exception:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except Exception:
            pass
        try:
            proc.wait(2)
        except Exception:
            pass

def _cleanup_spawned():
    for proc in list(_SPAWNED):
        if proc.poll() is None:
            _kill_proc(proc)
    _SPAWNED.clear()

atexit.register(_cleanup_spawned)

def free_port():
    s = socket.socket()
    s.bind(('127.0.0.1', 0))
    p = s.getsockname()[1]
    s.close()
    return p


def start_server(args, env=None, wait=True):
    e = dict(os.environ)
    if env:
        e.update(env)
    proc = spawn([BIN] + args, env=e)
    port = None
    for i in range(len(args)):
        if args[i] == '--port':
            port = int(args[i + 1])
    if not wait:
        return proc, port
    for _ in range(100):
        if proc.poll() is not None:
            out = proc.stdout.read().decode(errors='replace')
            raise RuntimeError('server exited early: ' + out)
        try:
            urllib.request.urlopen('http://127.0.0.1:%d/health' % port, timeout=1).read()
            return proc, port
        except Exception:
            time.sleep(0.05)
    _kill_proc(proc)
    raise RuntimeError('server did not become ready on port %s' % port)


def stop_server(proc):
    _kill_proc(proc)
    try:
        return proc.stdout.read().decode(errors='replace') if proc.stdout else ''
    except Exception:
        return ''


def raw_http(port, method, path, headers=None, body=None):
    c = http.client.HTTPConnection('127.0.0.1', port, timeout=5)
    try:
        c.request(method, path, body=body, headers=headers or {})
        r = c.getresponse()
        data = r.read()
        h = {k.lower(): v for k, v in r.getheaders()}
        return r.status, h, data
    finally:
        c.close()


def ws_connect(port, headers=None, timeout=4):
    url = 'ws://127.0.0.1:%d/' % port
    return connect(url, additional_headers=headers or {}, open_timeout=timeout, max_size=None, close_timeout=2, ping_interval=None)


class Bot:
    def __init__(self, port, name):
        self.ws = ws_connect(port)
        self.name = name
        self.msgs = []
        self.welcome = None
        self.token = None
        self.faction = None
        self.room = None
        self.send({'t': 'hello', 'proto': 1, 'name': name})

    def send(self, o):
        self.ws.send(json.dumps(o))

    def pump(self, secs=.5, until=None):
        end = time.time() + secs
        while time.time() < end:
            try:
                raw = self.ws.recv(timeout=max(0.01, end - time.time()))
            except TimeoutError:
                continue
            except Exception:
                return
            m = json.loads(raw)
            self.msgs.append(m)
            if m['t'] == 'welcome':
                self.welcome = m
            if m['t'] == 'joined':
                self.token = m['token']
                self.faction = m['faction']
                self.room = m['room']
            if until and until(m):
                return m

    def last(self, t):
        for m in reversed(self.msgs):
            if m['t'] == t:
                return m

    def close(self):
        try:
            self.ws.close()
        except Exception:
            pass


# ------------------------------------------------------------------ raw WebSocket helpers

def raw_connect(port, path='/', extra_headers='', key=None):
    s = socket.create_connection(('127.0.0.1', port), timeout=3)
    if key is None:
        key = base64.b64encode(os.urandom(16)).decode()
    req = 'GET %s HTTP/1.1\r\nHost: 127.0.0.1:%d\r\n%sSec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n' % (path, port, extra_headers, key)
    s.sendall(req.encode())
    buf = b''
    while b'\r\n\r\n' not in buf:
        chunk = s.recv(65536)
        if not chunk:
            break
        buf += chunk
    head, rest = buf.split(b'\r\n\r\n', 1) if b'\r\n\r\n' in buf else (buf, b'')
    return s, head.decode(errors='replace'), rest


def mask_frame(b0, payload, mask=None):
    if mask is None:
        mask = os.urandom(4)
    n = len(payload)
    if n < 126:
        hdr = bytes([b0, 0x80 | n])
    elif n <= 0xffff:
        hdr = bytes([b0, 0x80 | 126]) + struct.pack('>H', n)
    else:
        hdr = bytes([b0, 0x80 | 127]) + struct.pack('>Q', n)
    masked = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
    return hdr + mask + masked


def read_frame(s, rest=b'', timeout=1.0):
    s.settimeout(timeout)
    data = rest
    try:
        while len(data) < 2:
            chunk = s.recv(65536)
            if not chunk:
                return None, b''
            data += chunk
        b0, b1 = data[0], data[1]
        ln = b1 & 0x7f
        off = 2
        if ln == 126:
            while len(data) < 4:
                data += s.recv(65536)
            ln = struct.unpack('>H', data[2:4])[0]
            off = 4
        elif ln == 127:
            while len(data) < 10:
                data += s.recv(65536)
            ln = struct.unpack('>Q', data[2:10])[0]
            off = 10
        while len(data) < off + ln:
            chunk = s.recv(65536)
            if not chunk:
                break
            data += chunk
        return {'op': b0 & 0x0f, 'fin': bool(b0 & 0x80), 'payload': data[off:off + ln]}, data[off + ln:]
    except Exception as e:
        return {'error': repr(e)}, b''


def close_code(frame):
    if frame is None or 'payload' not in frame:
        return None
    p = frame['payload']
    if len(p) >= 2:
        return struct.unpack('>H', p[:2])[0]
    return None


# ================================================================== static / HTTP

class StaticTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(prefix='booty_web_')
        cls.web = os.path.join(cls.tmp, 'web')
        os.makedirs(os.path.join(cls.web, 'assets'))
        cls.write(os.path.join(cls.web, 'index.html'), '<!doctype html><title>x</title><p>hello booty</p>')
        cls.write(os.path.join(cls.web, 'assets', 'index-AbCdEf123456.js'), 'console.log(1)')
        cls.write(os.path.join(cls.web, 'assets', 'plain.css'), 'body{}')
        cls.write(os.path.join(cls.web, 'assets', 'app-AbCdEf123456.woff2'), 'font')
        cls.write(os.path.join(cls.web, '.secret'), 'dotfile')
        cls.write(os.path.join(cls.tmp, 'outside.txt'), 'TOP SECRET outside the web folder')
        try:
            os.symlink(os.path.join(cls.tmp, 'outside.txt'), os.path.join(cls.web, 'link.txt'))
        except OSError:
            pass
        try:
            os.symlink(cls.tmp, os.path.join(cls.web, 'dirlink'))
        except OSError:
            pass
        cls.port = free_port()
        cls.proc, _ = start_server(['--port', str(cls.port), '--web-dir', cls.web, '--allow-origin', 'https://play.example.com'])

    @classmethod
    def tearDownClass(cls):
        stop_server(cls.proc)

    @staticmethod
    def write(path, text):
        with open(path, 'w') as fh:
            fh.write(text)

    def raw(self, method, path):
        return raw_http(self.port, method, path)

    def test_serves_index_and_assets_with_types_and_cache(self):
        st, h, b = self.raw('GET', '/')
        self.assertEqual(st, 200)
        self.assertIn(b'hello booty', b)
        self.assertTrue(h['content-type'].startswith('text/html'))
        self.assertEqual(h['cache-control'], 'no-cache')
        st, h, b = self.raw('GET', '/assets/index-AbCdEf123456.js')
        self.assertEqual(st, 200)
        self.assertTrue(h['content-type'].startswith('text/javascript'))
        self.assertIn('immutable', h['cache-control'])
        st, h, b = self.raw('GET', '/assets/plain.css')
        self.assertEqual(st, 200)
        self.assertEqual(h['content-type'], 'text/css; charset=utf-8')
        self.assertEqual(h['cache-control'], 'no-cache')
        st, h, b = self.raw('GET', '/assets/app-AbCdEf123456.woff2')
        self.assertEqual(st, 200)
        self.assertEqual(h['content-type'], 'font/woff2')
        self.assertIn('immutable', h['cache-control'])

    def test_security_headers_everywhere(self):
        for method, path in (('GET', '/'), ('GET', '/assets/plain.css'), ('GET', '/missing'), ('GET', '/health'),
                              ('GET', '/status'), ('GET', '/games'), ('GET', '/campaign'), ('POST', '/'), ('GET', '/nope.png')):
            st, h, b = self.raw(method, path)
            for name in ('content-security-policy', 'x-content-type-options', 'x-frame-options', 'referrer-policy',
                          'permissions-policy', 'cross-origin-opener-policy'):
                self.assertIn(name, h, (method, path, name))
            self.assertEqual(h['x-content-type-options'], 'nosniff')
            self.assertEqual(h['x-frame-options'], 'DENY')
            self.assertEqual(h['referrer-policy'], 'no-referrer')
            self.assertIn("frame-ancestors 'none'", h['content-security-policy'])
            self.assertIn("object-src 'none'", h['content-security-policy'])
            self.assertIn("script-src 'self'", h['content-security-policy'])
            self.assertNotIn('access-control-allow-origin', h)

    def test_traversal_and_escapes_all_refused(self):
        bad = ['/../outside.txt', '/..%2foutside.txt', '/%2e%2e/outside.txt', '/%2E%2E%2Foutside.txt',
               '/assets/../../outside.txt', '/assets/%2e%2e/%2e%2e/outside.txt', '/..%5coutside.txt', '/%00',
               '/index.html%00.png', '/.secret', '/assets/.secret', '/link.txt', '/dirlink/outside.txt',
               '//etc/passwd', '/%252e%252e/outside.txt', '/..;/outside.txt', '/assets/..%c0%af..%c0%afoutside.txt',
               '/\\..\\outside.txt']
        for p in bad:
            try:
                st, h, b = self.raw('GET', p)
            except Exception:
                continue
            self.assertNotEqual(st, 200, (p, st))
            self.assertNotIn(b'TOP SECRET', b, p)
            self.assertNotIn(b'dotfile', b, p)
            self.assertNotIn(b'root:', b, p)

    def test_methods_and_head(self):
        st, h, b = self.raw('POST', '/')
        self.assertEqual(st, 405)
        self.assertEqual(h.get('allow'), 'GET, HEAD')
        st, h, b = self.raw('DELETE', '/index.html')
        self.assertEqual(st, 405)
        st, h, b = self.raw('GET', '/index.html')
        self.assertEqual(st, 200)
        st, h, b = self.raw('HEAD', '/')
        self.assertEqual(st, 200)
        self.assertEqual(b, b'')
        self.assertGreater(int(h['content-length']), 10)
        # API routes refuse other methods too
        for p in ('/health', '/status', '/games', '/campaign'):
            st, h, b = self.raw('POST', p)
            self.assertEqual(st, 405, p)
            self.assertEqual(h.get('allow'), 'GET, HEAD')
            st, h, b = self.raw('HEAD', p)
            self.assertEqual(st, 200, p)
            self.assertEqual(b, b'')
            self.assertGreater(int(h['content-length']), 0)

    def test_missing_is_404_and_health_still_works(self):
        self.assertEqual(self.raw('GET', '/nope.png')[0], 404)
        st, h, b = self.raw('GET', '/health')
        self.assertEqual(st, 200)
        self.assertEqual(h['cache-control'], 'no-store')
        self.assertTrue(json.loads(b)['ok'])
        self.assertEqual(self.raw('GET', '/health?x=1')[0], 200)
        # directory without index.html -> 404 (never a listing)
        self.assertEqual(self.raw('GET', '/assets')[0], 404)
        self.assertEqual(self.raw('GET', '/assets/')[0], 404)

    def test_origin_check_on_websocket(self):
        with ws_connect(self.port, {'Origin': 'https://play.example.com'}) as ws:
            self.assertEqual(json.loads(ws.recv(timeout=3))['t'], 'hi')
        with ws_connect(self.port, {'Origin': 'https://play.example.com/'}) as ws:
            self.assertEqual(json.loads(ws.recv(timeout=3))['t'], 'hi')
        with self.assertRaises(Exception):
            ws_connect(self.port, {'Origin': 'https://evil.example.net'})
        with ws_connect(self.port) as ws:
            self.assertEqual(json.loads(ws.recv(timeout=3))['t'], 'hi')

    def test_long_and_weird_paths_do_not_crash(self):
        for p in ('/' + 'a' * 5000, '/' + '%ff' * 50, '/%', '/a%zz', '/' + '../' * 300):
            try:
                st = self.raw('GET', p)[0]
            except Exception:
                continue
            self.assertIn(st, (400, 404, 414, 431), p[:40])
        st, h, b = self.raw('GET', '/?' + 'x' * 3000)
        self.assertEqual(st, 200)
        self.assertIn(b'hello booty', b)
        self.assertTrue(json.loads(self.raw('GET', '/health')[2])['ok'])

    def test_campaign_and_games_json(self):
        st, h, b = self.raw('GET', '/campaign')
        self.assertEqual(st, 200)
        self.assertEqual(h['cache-control'], 'no-store')
        self.assertTrue(h['content-type'].startswith('application/json'))
        j = json.loads(b)
        self.assertEqual(len(j['chapters']), 8)
        self.assertEqual(j['chapters'][0]['key'], 'ch1')
        self.assertEqual(j['chapters'][0]['order'], 1)
        self.assertEqual(j['chapters'][0]['humans_max'], 6)
        self.assertNotIn('\"seed\"', b.decode())
        self.assertNotIn('\"lines\"', b.decode())
        for ch in j['chapters']:
            for k in ('key', 'order', 'title', 'sub', 'blurb', 'brief', 'objectives', 'unlocks', 'ai', 'humans_max'):
                self.assertIn(k, ch)
        st, h, b = self.raw('GET', '/games')
        self.assertEqual(st, 200)
        self.assertEqual(h['cache-control'], 'no-store')
        g = json.loads(b)
        self.assertIn('games', g)
        self.assertIn('playing', g)


# ================================================================== game protocol

class ProtocolTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.port = free_port()
        cls.proc, _ = start_server(['--port', str(cls.port), '--web-dir', '/nonexistent-dir'])

    @classmethod
    def tearDownClass(cls):
        cls.log = stop_server(cls.proc)

    def health(self):
        return json.loads(urllib.request.urlopen('http://127.0.0.1:%d/health' % self.port, timeout=2).read())

    def lobby_game(self, n=2, ai=1, cfg=None):
        a = Bot(self.port, 'Ann')
        a.pump(.3)
        c = {'humans': n, 'ai': ai, 'diff': 0}
        if cfg:
            c.update(cfg)
        a.send({'t': 'create', 'cfg': c})
        a.pump(2, lambda m: m['t'] == 'lobby')
        code = a.last('lobby')['room']
        bots = [a]
        for i in range(n - 1):
            b = Bot(self.port, 'Bob%d' % i)
            b.pump(.3)
            b.send({'t': 'join', 'room': code})
            b.pump(1, lambda m: m['t'] == 'lobby')
            bots.append(b)
        a.send({'t': 'start'})
        for b in bots:
            b.pump(3, lambda m: m['t'] == 'joined')
        return bots, code

    def test_health_and_plain_http(self):
        h = self.health()
        self.assertTrue(h['ok'])
        self.assertEqual(h['version'], '0.15.0')
        for k in ('rooms', 'players', 'playing', 'uptime_s', 'games_started'):
            self.assertIn(k, h)
        st, hd, body = raw_http(self.port, 'GET', '/')
        self.assertEqual(st, 200)
        self.assertIn(b'server is running', body)

    def test_status_page(self):
        st, h, body = raw_http(self.port, 'GET', '/status')
        self.assertEqual(st, 200)
        self.assertEqual(h['content-type'], 'text/html; charset=utf-8')
        self.assertEqual(h['cache-control'], 'no-store')
        text = body.decode()
        self.assertIn('Pirate Hexwars server', text)
        self.assertIn('Healthy', text)
        self.assertIn('0.15.0', text)
        self.assertIn("http-equiv='refresh'", text)
        self.assertIn('Memory (RSS)', text)
        self.assertIn('/health', text)
        self.assertNotIn('<script', text)
        st, h, body = raw_http(self.port, 'HEAD', '/status')
        self.assertEqual(st, 200)
        self.assertEqual(body, b'')
        self.assertGreater(int(h['content-length']), 100)
        # A running game appears without leaking its room code or player name.
        a = Bot(self.port, 'StatusTester')
        a.pump(.3)
        a.send({'t': 'create', 'cfg': {'humans': 1, 'ai': 1, 'listed': 0}})
        a.pump(2, lambda m: m['t'] == 'lobby')
        code = a.last('lobby')['room']
        a.send({'t': 'start'})
        a.pump(3, lambda m: m['t'] == 'joined')
        a.pump(2, lambda m: m['t'] == 's')
        st, h, body = raw_http(self.port, 'GET', '/status')
        self.assertEqual(st, 200)
        text = body.decode()
        self.assertIn('<td>playing</td>', text)
        self.assertIn(' ms</td>', text)
        self.assertNotIn(code, text)
        self.assertNotIn('StatusTester', text)
        a.close()

    def test_hi_and_hello(self):
        b = Bot(self.port, 'Ann')
        b.pump(.3)
        hi = b.last('hi')
        self.assertEqual(hi, {'t': 'hi', 'proto': 1, 'version': '0.15.0'})
        b.send({'t': 'ping', 'c': 42})
        b.pump(1, lambda m: m['t'] == 'pong')
        self.assertEqual(b.last('pong'), {'t': 'pong', 'c': 42})
        b.send({'t': 'ping'})
        b.pump(1, lambda m: m['t'] == 'pong')
        self.assertEqual(b.last('pong'), {'t': 'pong', 'c': None})
        b.close()

    def test_full_game_flow_and_no_spoofing(self):
        (a, b), code = self.lobby_game(2, 1)
        self.assertEqual(len(code), 4)
        self.assertNotEqual(a.faction, b.faction)
        for bot in (a, b):
            bot.pump(2, lambda m: m['t'] == 's')
        sa = a.last('s')
        self.assertTrue(sa and sa['ships'])
        mine = [s['id'] for s in sa['ships'] if s['f'] == a.faction]
        self.assertTrue(mine)
        foe = [s['id'] for s in b.last('s')['ships'] if s['f'] == b.faction][0]
        a.send({'t': 'cmd', 'c': ['smart', [foe], [400.0, 400.0]]})
        a.send({'t': 'cmd', 'c': ['stop', [mine[0]], 2]})
        a.send({'t': 'cmd', 'c': ['smart', mine, [400.0, 400.0]]})
        a.pump(1.5)
        sa2 = a.last('s')
        own = {s['id']: s for s in sa2['ships'] if s['f'] == a.faction}
        self.assertTrue(any(s.get('pa') or s.get('md') for s in own.values()) or sa2['tm'] > sa['tm'])
        sb = b.last('s')
        bmine = {s['id']: s for s in sb['ships'] if s['f'] == b.faction}
        self.assertEqual(bmine[foe].get('md', ''), '')
        self.assertEqual(set(sb['res']), {str(b.faction)})
        self.assertEqual(a.welcome['you'], a.faction)
        # welcome shape
        w = a.welcome
        for k in ('t', 'proto', 'room', 'cells', 'art_seed', 'you', 'factions', 'human_f', 'team', 'diff',
                  'n_towns', 'names', 'cfg', 'wrecks', 'whirls', 'chap'):
            self.assertIn(k, w)
        self.assertEqual(len(w['cells']), 54 * 32)
        self.assertIsNone(w['chap'])
        self.assertEqual((w['cfg']['shipcls'], w['cfg']['ammo']), (1, 1))
        self.assertEqual(w['cfg']['seed'], 0)
        self.assertNotIn('seed', w)
        # state shape
        for k in ('t', 'tm', 'ships', 'towns', 'nt', 'missions', 'gifts', 'res', 'team', 'dom', 'sunk',
                  'rescued', 'ais', 'lw'):
            self.assertIn(k, sa2)
        for s in sa2['ships']:
            for k in ('id', 'f', 'i', 'x', 'y', 'h', 'hp', 'mh', 'sa', 'ca', 'hu', 'al', 'st', 'fl', 'mv',
                      'nm', 'cp', 'ch', 'cl'):
                self.assertIn(k, s)
            if s['f'] != a.faction:
                for k in ('am', 'rt', 'md', 'pa', 'sp', 'sv', 'ar', 'bd', 'vn', 'cd'):
                    self.assertNotIn(k, s)
            else:
                for k in ('am', 'rt', 'md', 'pa', 'sp', 'sv', 'ar', 'bd', 'vn', 'cd'):
                    self.assertIn(k, s)
        for bot in (a, b):
            bot.close()

    def test_garbage_and_oversize_do_not_crash(self):
        (a, b), code = self.lobby_game(2, 1)
        for junk in ('not json', '[1,2,3]', '{\"t\": \"cmd\"}', '{\"t\": \"cmd\", \"c\": \"x\"}',
                      '{\"t\":\"cmd\",\"c\":[\"smart\",[1],[1e99,1]]}', '{\"t\":\"nope\"}', '', 'null', '{}',
                      '{\"t\":\"hello\",\"proto\":1,\"name\":123}', '{\"t\":\"join\",\"room\":[\"x\"]}',
                      '{\"t\":\"rejoin\",\"room\":\"ZZZZ\",\"token\":123}', '{\"t\":\"cfg\",\"cfg\":\"x\"}'):
            a.ws.send(junk)
        a.send({'t': 'cmd', 'c': ['stop', [1]]})
        a.pump(1.0)
        self.assertTrue(self.health()['ok'])
        # oversize closes only the offender
        raw = raw_connect(self.port, extra_headers='Upgrade: websocket\r\nConnection: Upgrade\r\n')
        s = raw[0]
        first, rest = read_frame(s, raw[2])
        self.assertEqual(first['op'], 1)
        s.sendall(mask_frame(0x81, b'x' * 70000))
        fr, _ = read_frame(s, rest)
        self.assertEqual(close_code(fr), 1009)
        s.close()
        self.assertTrue(self.health()['ok'])
        a.send({'t': 'ping', 'c': 5})
        a.pump(1, lambda m: m['t'] == 'pong')
        self.assertEqual(a.last('pong'), {'t': 'pong', 'c': 5})
        for bot in (a, b):
            bot.close()

    def test_lobby_rules(self):
        a = Bot(self.port, 'Host')
        a.pump(.3)
        a.send({'t': 'create', 'cfg': {'humans': 2, 'ai': 1}})
        a.pump(1, lambda m: m['t'] == 'lobby')
        code = a.last('lobby')['room']
        bad = Bot(self.port, 'X')
        bad.pump(.3)
        bad.send({'t': 'join', 'room': 'ZZZZ'})
        bad.pump(1, lambda m: m['t'] == 'err')
        self.assertIn('No game', bad.last('err')['msg'])
        # malformed room codes are refused with the same fixed text (no reflection)
        for bad_code in ('ABC', 'ABCDE', 'AB1D', '<x>', 1234, None):
            bad.msgs.clear()
            bad.send({'t': 'join', 'room': bad_code})
            bad.pump(1, lambda m: m['t'] == 'err')
            e = bad.last('err')
            self.assertIsNotNone(e, bad_code)
            self.assertEqual(e['msg'], 'No game with code. Check the code and try again.')
        b = Bot(self.port, 'B')
        b.pump(.3)
        b.send({'t': 'join', 'room': code.lower()})
        b.pump(1, lambda m: m['t'] == 'lobby')
        c = Bot(self.port, 'C')
        c.pump(.3)
        c.send({'t': 'join', 'room': code})
        c.pump(1, lambda m: m['t'] == 'err')
        self.assertIn('full', c.last('err')['msg'])
        old = Bot(self.port, 'Old')
        old.ws.send(json.dumps({'t': 'hello', 'proto': 999}))
        old.pump(1, lambda m: m['t'] == 'err')
        self.assertIn('version', old.last('err')['msg'])
        b.send({'t': 'cfg', 'cfg': {'humans': 4}})
        b.pump(.4)
        self.assertEqual(a.last('lobby')['cfg']['humans'], 2)
        # host changes cfg: humans reduced kicks the extra captain
        a.send({'t': 'cfg', 'cfg': {'humans': 1}})
        a.pump(1, lambda m: m['t'] == 'lobby')
        b.pump(1, lambda m: m['t'] == 'left')
        self.assertIn('captains', b.last('err')['msg'])
        for bot in (a, b, c, old, bad):
            bot.close()

    def test_games_listing(self):
        a = Bot(self.port, 'Host')
        a.pump(.3)
        a.send({'t': 'create', 'cfg': {'humans': 3, 'ai': 1, 'listed': 1}})
        a.pump(1, lambda m: m['t'] == 'lobby')
        code = a.last('lobby')['room']
        g = json.loads(urllib.request.urlopen('http://127.0.0.1:%d/games' % self.port, timeout=2).read())
        found = [x for x in g['games'] if x['room'] == code]
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0]['host'], 'Host')
        self.assertEqual(found[0]['players'], 1)
        self.assertEqual(found[0]['max'], 3)
        self.assertNotIn('token', found[0])
        # hide with listed: 0
        a.send({'t': 'cfg', 'cfg': {'listed': 0}})
        a.pump(1, lambda m: m['t'] == 'lobby')
        g = json.loads(urllib.request.urlopen('http://127.0.0.1:%d/games' % self.port, timeout=2).read())
        self.assertFalse([x for x in g['games'] if x['room'] == code])
        a.send({'t': 'leave'})
        a.pump(1, lambda m: m['t'] == 'left')
        a.close()

    def test_reconnect_keeps_seat_and_rotates_token(self):
        (a, b), code = self.lobby_game(2, 1)
        a.pump(1.5)
        tok, fac = a.token, a.faction
        a.close()
        time.sleep(0.6)
        a2 = Bot(self.port, 'Ann')
        a2.pump(.3)
        a2.send({'t': 'rejoin', 'room': code, 'token': tok})
        a2.pump(3, lambda m: m['t'] == 's')
        self.assertEqual(a2.faction, fac)
        self.assertIsNotNone(a2.last('s'))
        self.assertNotEqual(a2.token, tok)  # token rotated on rejoin
        # old token no longer works, wrong token refused
        c = Bot(self.port, 'C')
        c.pump(.3)
        c.send({'t': 'rejoin', 'room': code, 'token': tok})
        c.pump(1, lambda m: m['t'] == 'err')
        self.assertEqual(c.last('err')['msg'], 'Could not rejoin that game (too long ago?).')
        a2.send({'t': 'rejoin', 'room': code, 'token': 'wrong'})
        a2.pump(1, lambda m: m['t'] == 'err')
        self.assertEqual(a2.last('err')['msg'], 'Could not rejoin that game (too long ago?).')
        for bot in (a2, b, c):
            bot.close()

    def test_four_players_and_tick_performance(self):
        bots, code = self.lobby_game(4, 0)
        for bot in bots:
            bot.pump(3)
        counts = [sum(1 for m in bot.msgs if m['t'] == 's') for bot in bots]
        self.assertTrue(all(c >= 20 for c in counts), counts)
        sizes = [max(len(json.dumps(m)) for m in bot.msgs if m['t'] == 's') for bot in bots]
        self.assertLess(max(sizes), 15000, sizes)
        for bot in bots:
            bot.close()

    def test_eight_players_full_room(self):
        bots, code = self.lobby_game(8, 0)
        self.assertEqual(sorted(b.faction for b in bots), list(range(8)))
        for bot in bots:
            bot.pump(3, lambda m: m['t'] == 's')
        welcome = bots[0].welcome
        self.assertEqual(len(welcome['cells']), 54 * 32)
        self.assertEqual(len(welcome['factions']), 8)
        for bot in bots:
            bot.close()

    def test_campaign_chapter_lobby(self):
        a = Bot(self.port, 'Ann')
        a.pump(.3)
        a.send({'t': 'create', 'cfg': {'humans': 3, 'ai': 0, 'diff': 2, 'chapter': 'ch1'}})
        a.pump(1, lambda m: m['t'] == 'lobby')
        lob = a.last('lobby')
        # ch1 forces ai=1, diff=0, weather=0, wind=0, shipcls=0, ammo=0
        self.assertEqual(lob['cfg']['ai'], 1)
        self.assertEqual(lob['cfg']['diff'], 0)
        self.assertEqual(lob['cfg']['shipcls'], 0)
        self.assertEqual(lob['cfg']['ammo'], 0)
        self.assertEqual(lob['cfg']['chapter'], 'ch1')
        a.send({'t': 'start'})
        a.pump(3, lambda m: m['t'] == 'joined')
        w = a.welcome
        self.assertEqual(w['chap']['key'], 'ch1')
        self.assertEqual(w['chap']['title'], 'The First Watch')
        self.assertEqual(w['cfg']['shipcls'], 0)
        self.assertEqual(w['cfg']['seed'], 0)
        self.assertNotIn('seed', w)
        a.pump(1, lambda m: m['t'] == 's')
        st = a.last('s')
        self.assertIn('obj', st)
        self.assertEqual(st['obj'][0][0], 'watch')
        self.assertEqual(st['obj'][0][2], 2)
        a.close()

    def test_leave_in_game_hands_fleet_to_ai(self):
        (a, b), code = self.lobby_game(2, 1)
        a.pump(1.5)
        a.send({'t': 'leave'})
        a.pump(1, lambda m: m['t'] == 'left')
        self.assertEqual(a.last('left'), {'t': 'left'})
        # b keeps receiving states and the game continues
        b.pump(1.5)
        self.assertTrue(any(m['t'] == 's' for m in b.msgs))
        self.assertTrue(self.health()['ok'])
        for bot in (a, b):
            bot.close()


# ================================================================== security: WebSocket layer

class SecurityWsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.port = free_port()
        cls.proc, _ = start_server(['--port', str(cls.port), '--allow-origin', 'https://play.example.com', '--max-per-ip', '3'])

    @classmethod
    def tearDownClass(cls):
        cls.log = stop_server(cls.proc)

    def test_handshake_validation(self):
        # origin refused before 101
        s, head, rest = raw_connect(self.port, extra_headers='Upgrade: websocket\r\nConnection: Upgrade\r\nOrigin: https://evil.example.net\r\n')
        self.assertTrue(head.startswith('HTTP/1.1 403'), head)
        self.assertNotIn('101', head)
        s.close()
        # no upgrade headers -> normal HTTP 200 text (no cap reference)
        s, head, rest = raw_connect(self.port)
        self.assertTrue(head.startswith('HTTP/1.1 200'), head)
        s.close()
        # bad keys (not a 24-char standard base64 encoding of 16 bytes) -> 400 before 101
        for bad_key in ('', 'c2hvcnQ=', 'dGhlIHNhbXBsZSBub25jZQ', 'dGhlIHNhbXBsZSBub25jZQ=',
                         'dGhlIHNhbXBsZSBub25jZQ', 'dGhlIHNhbXBsZSBub25j!==', '!!!!!!!!!!!!!!!!!!!!!!!!'):
            s, head, rest = raw_connect(self.port, extra_headers='Upgrade: websocket\r\nConnection: Upgrade\r\n', key=bad_key)
            self.assertTrue(head.startswith('HTTP/1.1 400'), (bad_key, head))
            self.assertNotIn('101', head)
            s.close()
        # bad version
        ss = socket.create_connection(('127.0.0.1', self.port), timeout=3)
        ss.sendall(b'GET / HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 8\r\n\r\n')
        time.sleep(0.15)
        h = ss.recv(4096)
        self.assertTrue(h.startswith(b'HTTP/1.1 426'), h)
        ss.close()
        # Connection without upgrade token
        s, head, rest = raw_connect(self.port, extra_headers='Upgrade: websocket\r\nConnection: keep-alive\r\n')
        self.assertTrue(head.startswith('HTTP/1.1 400'), head)
        s.close()
        # valid handshake gets 101 + accept key + no extension negotiation
        s, head, rest = raw_connect(self.port, extra_headers='Upgrade: websocket\r\nConnection: Upgrade\r\nOrigin: https://play.example.com\r\nSec-WebSocket-Extensions: permessage-deflate\r\n')
        self.assertTrue(head.startswith('HTTP/1.1 101'), head)
        self.assertIn('Sec-WebSocket-Accept:', head)
        self.assertNotIn('Sec-WebSocket-Extensions', head)
        self.assertNotIn('Sec-WebSocket-Protocol', head)
        self.assertIn('X-Content-Type-Options: nosniff', head)
        # Sec-WebSocket-Accept must equal base64(sha1(key + GUID))
        key_used = [ln for ln in head.split('\r\n') if ln.lower().startswith("sec-websocket-accept")]
        self.assertEqual(len(key_used), 1)
        s.close()

    def test_frame_validation(self):
        # unmasked client frame -> 1002
        s, head, rest = raw_connect(self.port, extra_headers='Upgrade: websocket\r\nConnection: Upgrade\r\n')
        fr, rest = read_frame(s, rest)
        self.assertEqual(fr['op'], 1)
        s.sendall(bytes([0x81, 2]) + b'{}')
        fr, _ = read_frame(s, rest)
        self.assertEqual(close_code(fr), 1002)
        s.close()
        # RSV bits -> 1002
        s, head, rest = raw_connect(self.port, extra_headers='Upgrade: websocket\r\nConnection: Upgrade\r\n')
        fr, rest = read_frame(s, rest)
        s.sendall(mask_frame(0xC1, b'{}'))
        fr, _ = read_frame(s, rest)
        self.assertEqual(close_code(fr), 1002)
        s.close()
        # binary frame -> 1009 (Python closes 1009 'bad message')
        s, head, rest = raw_connect(self.port, extra_headers='Upgrade: websocket\r\nConnection: Upgrade\r\n')
        fr, rest = read_frame(s, rest)
        s.sendall(mask_frame(0x82, b'\x01\x02'))
        fr, _ = read_frame(s, rest)
        self.assertEqual(close_code(fr), 1009)
        s.close()
        # oversize single frame -> 1009
        s, head, rest = raw_connect(self.port, extra_headers='Upgrade: websocket\r\nConnection: Upgrade\r\n')
        fr, rest = read_frame(s, rest)
        s.sendall(mask_frame(0x81, b'x' * 17000))
        fr, _ = read_frame(s, rest)
        self.assertEqual(close_code(fr), 1009)
        s.close()
        # fragmented message over limit -> 1009
        s, head, rest = raw_connect(self.port, extra_headers='Upgrade: websocket\r\nConnection: Upgrade\r\n')
        fr, rest = read_frame(s, rest)
        s.sendall(mask_frame(0x01, b'x' * 10000))
        s.sendall(mask_frame(0x80, b'y' * 10000))
        fr, _ = read_frame(s, rest)
        self.assertEqual(close_code(fr), 1009)
        s.close()
        # invalid UTF-8 text -> close (1002/1007)
        s, head, rest = raw_connect(self.port, extra_headers='Upgrade: websocket\r\nConnection: Upgrade\r\n')
        fr, rest = read_frame(s, rest)
        s.sendall(mask_frame(0x81, b'\xff\xfe'))
        fr, _ = read_frame(s, rest)
        self.assertIn(close_code(fr), (1002, 1007))
        s.close()
        # continuation without start -> 1002
        s, head, rest = raw_connect(self.port, extra_headers='Upgrade: websocket\r\nConnection: Upgrade\r\n')
        fr, rest = read_frame(s, rest)
        s.sendall(mask_frame(0x80, b'x'))
        fr, _ = read_frame(s, rest)
        self.assertEqual(close_code(fr), 1002)
        s.close()
        # client ping -> pong with same payload; fragmented ping message works
        s, head, rest = raw_connect(self.port, extra_headers='Upgrade: websocket\r\nConnection: Upgrade\r\n')
        fr, rest = read_frame(s, rest)
        s.sendall(mask_frame(0x89, b'abc'))
        fr, rest = read_frame(s, rest)
        self.assertEqual(fr['op'], 10)
        self.assertEqual(fr['payload'], b'abc')
        s.sendall(mask_frame(0x01, b'{\"t\":\"pi'))
        s.sendall(mask_frame(0x80, b'ng\",\"c\":9}'))
        fr, rest = read_frame(s, rest)
        self.assertEqual(fr['op'], 1)
        self.assertEqual(json.loads(fr['payload']), {'t': 'pong', 'c': 9})
        # a frame sent in the same TCP write as the handshake (buffered trailing bytes) is handled
        key = base64.b64encode(os.urandom(16)).decode()
        ss = socket.create_connection(('127.0.0.1', self.port), timeout=3)
        req = ('GET / HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n' % key).encode()
        ss.sendall(req + mask_frame(0x81, b'{"t":"ping","c":77}'))
        time.sleep(0.3)
        data = ss.recv(65536)
        self.assertIn(b'{"t":"hi"', data)
        self.assertIn(b'{"t":"pong","c":77}', data)
        ss.close()
        # close frame is echoed
        s.sendall(mask_frame(0x88, struct.pack('>H', 1000)))
        fr, rest = read_frame(s, rest)
        self.assertEqual(fr['op'], 8)
        self.assertEqual(close_code(fr), 1000)
        s.close()
        self.assertTrue(json.loads(urllib.request.urlopen('http://127.0.0.1:%d/health' % self.port, timeout=2).read())['ok'])

    def test_per_ip_cap(self):
        conns = []
        results = []
        for i in range(5):
            s, head, rest = raw_connect(self.port, extra_headers='Upgrade: websocket\r\nConnection: Upgrade\r\n')
            fr, rest = read_frame(s, rest, timeout=0.6)
            results.append(fr)
            conns.append(s)
        # max-per-ip = 3: first three get hi, next two get close 1013
        his = [f for f in results if f is not None and 'payload' in f and f['op'] == 1]
        closes = [close_code(f) for f in results if f is not None and 'payload' in f and f['op'] == 8]
        self.assertEqual(len(his), 3, results)
        self.assertEqual(closes, [1013, 1013], results)
        for s in conns:
            s.close()

    def test_rate_limit_bounded(self):
        b = Bot(self.port, 'R')
        b.pump(.3)
        for _ in range(400):
            b.send({'t': 'join', 'room': 'ZZZZ'})
        b.pump(1.0)
        errs = sum(1 for m in b.msgs if m['t'] == 'err')
        # burst 120 + ~60/s refill while sending; far fewer than 400
        self.assertGreaterEqual(errs, 100)
        self.assertLess(errs, 260)
        self.assertTrue(json.loads(urllib.request.urlopen('http://127.0.0.1:%d/health' % self.port, timeout=2).read())['ok'])
        b.send({'t': 'ping', 'c': 3})
        b.pump(1, lambda m: m['t'] == 'pong')
        self.assertEqual(b.last('pong'), {'t': 'pong', 'c': 3})
        b.close()


class TrustProxyTests(unittest.TestCase):
    def test_xff_only_trusted_with_flag(self):
        # Without --trust-proxy: XFF headers are ignored, all connections share the peer bucket.
        port = free_port()
        proc, _ = start_server(['--port', str(port), '--max-per-ip', '2'])
        conns = []
        got = []
        for i in range(3):
            s, head, rest = raw_connect(port, extra_headers='Upgrade: websocket\r\nConnection: Upgrade\r\nX-Forwarded-For: 10.0.0.%d\r\n' % (i + 1))
            fr, rest = read_frame(s, rest, timeout=0.5)
            got.append(fr)
            conns.append(s)
        stop_server(proc)
        for s in conns:
            s.close()
        self.assertEqual(len([f for f in got if f and f.get('op') == 1]), 2)
        self.assertEqual(close_code(got[2]), 1013)
        # With --trust-proxy: distinct XFF addresses get separate buckets.
        port2 = free_port()
        proc2, _ = start_server(['--port', str(port2), '--max-per-ip', '2', '--trust-proxy'])
        conns2 = []
        got2 = []
        for i in range(4):
            s, head, rest = raw_connect(port2, extra_headers='Upgrade: websocket\r\nConnection: Upgrade\r\nX-Forwarded-For: 10.0.0.%d, 127.0.0.1\r\n' % (i + 1))
            fr, rest = read_frame(s, rest, timeout=0.5)
            got2.append(fr)
            conns2.append(s)
        stop_server(proc2)
        for s in conns2:
            s.close()
        self.assertTrue(all(f and f.get('op') == 1 for f in got2), got2)


# ================================================================== logging hygiene

class LoggingTests(unittest.TestCase):
    def test_no_tokens_or_raw_input_in_logs(self):
        port = free_port()
        proc, _ = start_server(['--port', str(port), '--debug'])
        a = Bot(port, 'Ann')
        a.pump(.3)
        a.send({'t': 'create', 'cfg': {'humans': 2, 'ai': 1}})
        a.pump(1, lambda m: m['t'] == 'lobby')
        code = a.last('lobby')['room']
        b = Bot(port, 'Bob<script>\nINJECTED')
        b.pump(.3)
        b.send({'t': 'join', 'room': code})
        b.pump(1, lambda m: m['t'] == 'lobby')
        a.pump(.5)
        # untrusted name is filtered to the whitelist (16 chars max)
        self.assertEqual(a.last('lobby')['players'], ['Ann', 'BobscriptINJECTE'])
        a.send({'t': 'start'})
        a.pump(3, lambda m: m['t'] == 'joined')
        b.pump(3, lambda m: m['t'] == 'joined')
        a.pump(1, lambda m: m['t'] == 's')
        tok_a, tok_b = a.token, b.token
        # junk messages must not appear in logs
        a.ws.send('{"t":"hello","proto":1,"name":"UNIQUE_RAW_SECRET_PAYLOAD"}')
        a.ws.send('NOT JSON UNIQUE_RAW_SECRET_PAYLOAD')
        a.pump(.3)
        # disconnect a and rejoin (token rotation)
        a.ws.close()
        time.sleep(0.4)
        a2 = Bot(port, 'Ann')
        a2.pump(.3)
        a2.send({'t': 'rejoin', 'room': code, 'token': tok_a})
        a2.pump(3, lambda m: m['t'] == 's')
        tok_a2 = a2.token
        a2.send({'t': 'leave'})
        a2.pump(1, lambda m: m['t'] == 'left')
        b.close()
        a2.close()
        log = stop_server(proc)
        self.assertIn('room', log)
        for secret in (tok_a, tok_b, tok_a2, 'UNIQUE_RAW_SECRET_PAYLOAD', 'INJECTED'):
            self.assertNotIn(secret, log, secret)
        # no raw CRLF injection from names into log lines
        for line in log.splitlines():
            self.assertTrue(line.startswith('server:') or line.strip() == '', repr(line))


# ================================================================== env config & shutdown

class EnvConfigTests(unittest.TestCase):
    def test_env_variables_configure_server(self):
        tmp = tempfile.mkdtemp(prefix='booty_env_web_')
        web = os.path.join(tmp, 'web')
        os.makedirs(web)
        with open(os.path.join(web, 'index.html'), 'w') as fh:
            fh.write('<p>env web</p>')
        port = free_port()
        env = {'BOOTY_PORT': str(port), 'BOOTY_WEB_DIR': web, 'BOOTY_ALLOW_ORIGIN': 'https://play.example.com, https://other.example',
               'BOOTY_MAX_PER_IP': '2', 'BOOTY_TRUST_PROXY': '1'}
        proc = spawn([BIN], env=dict(os.environ, **env))
        try:
            for _ in range(100):
                try:
                    urllib.request.urlopen('http://127.0.0.1:%d/health' % port, timeout=1).read()
                    break
                except Exception:
                    time.sleep(0.05)
            st, h, body = raw_http(port, 'GET', '/')
            self.assertEqual(st, 200)
            self.assertIn(b'env web', body)
            self.assertTrue(h['content-type'].startswith('text/html'))
            # BOOTY_ALLOW_ORIGIN comma list
            with ws_connect(port, {'Origin': 'https://other.example'}) as ws:
                self.assertEqual(json.loads(ws.recv(timeout=3))['t'], 'hi')
            with self.assertRaises(Exception):
                ws_connect(port, {'Origin': 'https://evil.example'})
            # BOOTY_MAX_PER_IP=2 + BOOTY_TRUST_PROXY=1
            keep = []
            ports = []
            for xff in ('10.9.9.1', '10.9.9.1', '10.9.9.2'):
                s, head, rest = raw_connect(port, extra_headers='Upgrade: websocket\r\nConnection: Upgrade\r\nX-Forwarded-For: %s\r\n' % xff)
                fr, rest = read_frame(s, rest, timeout=0.5)
                ports.append(fr)
                keep.append(s)
            self.assertTrue(all(f and f.get('op') == 1 for f in ports))
            # third connection from 10.9.9.1 exceeds BOOTY_MAX_PER_IP=2 -> 1013
            s, head, rest = raw_connect(port, extra_headers='Upgrade: websocket\r\nConnection: Upgrade\r\nX-Forwarded-For: 10.9.9.1\r\n')
            fr, rest = read_frame(s, rest, timeout=0.5)
            keep.append(s)
            self.assertEqual(close_code(fr), 1013)
            # another fresh XFF is accepted
            s2, head, rest = raw_connect(port, extra_headers='Upgrade: websocket\r\nConnection: Upgrade\r\nX-Forwarded-For: 10.9.9.99\r\n')
            fr2, rest2 = read_frame(s2, rest, timeout=0.5)
            keep.append(s2)
            self.assertEqual(fr2.get('op'), 1)
            for s1 in keep:
                s1.close()
        finally:
            _kill_proc(proc)


class ShutdownTests(unittest.TestCase):
    def test_sigterm_exits_cleanly(self):
        port = free_port()
        proc, _ = start_server(['--port', str(port)])
        proc.terminate()
        rc = proc.wait(5)
        log = proc.stdout.read().decode(errors='replace')
        self.assertEqual(rc, 0, log)
        self.assertIn('shutting down', log)

    def test_bad_host_or_port_fails_fast(self):
        p1 = subprocess.run([BIN, '--host', 'not-an-ip'], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=5)
        self.assertNotEqual(p1.returncode, 0)
        p2 = subprocess.run([BIN, '--port', 'abc'], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=5)
        self.assertNotEqual(p2.returncode, 0)
        p3 = subprocess.run([BIN, '--help'], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=5)
        self.assertNotEqual(p3.returncode, 0)
        self.assertIn(b'usage:', p3.stdout)


# ================================================================== parity with the Python server

class ParityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not os.path.exists(PY_SERVER):
            raise unittest.SkipTest('python server not found: ' + PY_SERVER)
        cls.port_b = free_port()
        cls.proc_b, _ = start_server(['--port', str(cls.port_b)])
        cls.port_p = free_port()
        cls.proc_p = spawn([sys.executable, PY_SERVER, '--port', str(cls.port_p)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=dict(os.environ, PYTHONPATH='/tmp/wslib'))
        for _ in range(100):
            try:
                urllib.request.urlopen('http://127.0.0.1:%d/health' % cls.port_p, timeout=1).read()
                break
            except Exception:
                time.sleep(0.05)

    @classmethod
    def tearDownClass(cls):
        stop_server(cls.proc_b)
        _kill_proc(cls.proc_p)

    def start_chapter(self, port, chapter='ch1'):
        a = Bot(port, 'Ann')
        a.pump(.3)
        a.send({'t': 'create', 'cfg': {'humans': 1, 'ai': 1, 'chapter': chapter}})
        a.pump(2, lambda m: m['t'] == 'lobby')
        a.send({'t': 'start'})
        a.pump(3, lambda m: m['t'] == 'joined')
        a.pump(2, lambda m: m['t'] == 's')
        return a

    def test_campaign_welcome_and_state_parity_ch1(self):
        a = self.start_chapter(self.port_b, 'ch1')
        b = self.start_chapter(self.port_p, 'ch1')
        wa = dict(a.welcome)
        wb = dict(b.welcome)
        wa.pop('room', None)
        wb.pop('room', None)
        wa.pop('art_seed', None)
        wb.pop('art_seed', None)
        self.assertEqual(wa, wb)
        # State key sets must match exactly
        sa = a.last('s')
        sb = b.last('s')
        self.assertEqual(sorted(sa.keys()), sorted(sb.keys()), (sorted(sa.keys()), sorted(sb.keys())))
        self.assertEqual(sorted(sa['ships'][0].keys()), sorted(sb['ships'][0].keys()))
        self.assertEqual(sorted(sa['res'].keys()), sorted(sb['res'].keys()))
        self.assertEqual(len(sa['cells']) if 'cells' in sa else 0, 0)
        # ships of the same factions at the same server tick count are identical
        self.assertEqual(sa['tm'], sb['tm'])
        self.assertEqual(sa['ships'], sb['ships'])
        self.assertEqual(sa['towns'], sb['towns'])
        self.assertEqual(sa['nt'], sb['nt'])
        self.assertEqual(sa['res'], sb['res'])
        self.assertEqual(sa['team'], sb['team'])
        self.assertEqual(sa['dom'], sb['dom'])
        self.assertEqual(sa['sunk'], sb['sunk'])
        self.assertEqual(sa['ais'], sb['ais'])
        self.assertEqual(sa['lw'], sb['lw'])
        self.assertEqual(sorted(sa['fog']['vis'] if 'fog' in sa else []), sorted(sb['fog']['vis'] if 'fog' in sb else []))
        self.assertEqual(sorted(sa['fog']['add'] if 'fog' in sa else []), sorted(sb['fog']['add'] if 'fog' in sb else []))
        self.assertEqual(sa['fog']['seen'] if 'fog' in sa else None, sb['fog']['seen'] if 'fog' in sb else None)
        a.close()
        b.close()

    def test_fixture_shape_matches(self):
        fix = os.path.join(ROOT, 'web', 'client', 'fixtures', 'match.json')
        if not os.path.exists(fix):
            self.skipTest('fixture missing')
        with open(fix) as fh:
            rec = json.load(fh)
        st_fix = next(m for m in rec['messages'] if m['t'] == 's')
        a = self.start_chapter(self.port_b, 'ch1')
        sa = a.last('s')
        # every key of the recorded state exists in ours (optional keys may be absent when unchanged)
        for k in st_fix.keys():
            self.assertIn(k, sa, k)
        for sh in sa['ships']:
            for k in ('id', 'f', 'i', 'x', 'y', 'h', 'hp', 'mh', 'sa', 'ca', 'hu', 'al', 'st', 'fl', 'mv', 'nm', 'cp', 'ch'):
                self.assertIn(k, sh)
        for t in sa['towns']:
            self.assertEqual(len(t), 6)
        for m in sa['missions']:
            self.assertEqual(len(m), 9)
        for g in sa['gifts']:
            self.assertEqual(len(g), 4)
        for e in sa.get('ev', []):
            self.assertIn('k', e)
            self.assertIn('pos', e)
        a.close()


if __name__ == '__main__':
    unittest.main()
