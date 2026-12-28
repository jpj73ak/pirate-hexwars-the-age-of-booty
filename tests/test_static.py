"""Static file serving safety: path traversal, headers, content types, origin check. Real server process, real HTTP."""
import os, sys, socket, subprocess, tempfile, time, unittest, urllib.request, urllib.error, http.client, json

def write(path, text):
    with open(path, 'w') as fh: fh.write(text)
ROOT = os.path.join(os.path.dirname(__file__), '..'); sys.path.insert(0, ROOT)
try:
    from websockets.sync.client import connect
    HAVE_WS = True
except Exception:
    HAVE_WS = False

def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p

@unittest.skipUnless(HAVE_WS, 'websockets not installed')
class TestStatic(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(prefix='booty_web_'); cls.web = os.path.join(cls.tmp, 'web'); os.makedirs(os.path.join(cls.web, 'assets'))
        write(os.path.join(cls.web, 'index.html'), '<!doctype html><title>x</title><p>hello booty</p>')
        write(os.path.join(cls.web, 'assets', 'index-AbCdEf123456.js'), 'console.log(1)')
        write(os.path.join(cls.web, 'assets', 'plain.css'), 'body{}')
        write(os.path.join(cls.web, '.secret'), 'dotfile')
        write(os.path.join(cls.tmp, 'outside.txt'), 'TOP SECRET outside the web folder')
        try: os.symlink(os.path.join(cls.tmp, 'outside.txt'), os.path.join(cls.web, 'link.txt'))
        except OSError: pass
        try: os.symlink(cls.tmp, os.path.join(cls.web, 'dirlink'))
        except OSError: pass
        cls.port = free_port()
        cls.proc = subprocess.Popen([sys.executable, os.path.join(ROOT, 'server.py'), '--port', str(cls.port), '--web-dir', cls.web, '--allow-origin', 'https://play.example.com'],
                                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(60):
            try: urllib.request.urlopen('http://127.0.0.1:%d/health' % cls.port, timeout=1).read(); break
            except Exception: time.sleep(.2)
    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate(); cls.proc.wait(5)

    def raw(self, method, path):
        c = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5); c.request(method, path); r = c.getresponse(); body = r.read(); h = dict(r.getheaders()); c.close(); return r.status, h, body

    def test_serves_index_and_assets_with_types_and_cache(self):
        st, h, b = self.raw('GET', '/'); self.assertEqual(st, 200); self.assertIn(b'hello booty', b); self.assertTrue(h['Content-Type'].startswith('text/html'))
        self.assertEqual(h['Cache-Control'], 'no-cache')
        st, h, b = self.raw('GET', '/assets/index-AbCdEf123456.js'); self.assertEqual(st, 200); self.assertTrue(h['Content-Type'].startswith('text/javascript'))
        self.assertIn('immutable', h['Cache-Control'])
        st, h, b = self.raw('GET', '/assets/plain.css'); self.assertEqual(st, 200); self.assertEqual(h['Cache-Control'], 'no-cache')
    def test_security_headers_everywhere(self):
        for path in ('/', '/assets/plain.css', '/missing', '/health'):
            st, h, b = self.raw('GET', path)
            for name in ('Content-Security-Policy', 'X-Content-Type-Options', 'X-Frame-Options', 'Referrer-Policy'):
                self.assertIn(name, h, (path, name))
            self.assertEqual(h['X-Content-Type-Options'], 'nosniff'); self.assertIn("frame-ancestors 'none'", h['Content-Security-Policy'])
    def test_traversal_and_escapes_all_refused(self):
        bad = ['/../outside.txt', '/..%2foutside.txt', '/%2e%2e/outside.txt', '/%2E%2E%2Foutside.txt', '/assets/../../outside.txt', '/assets/%2e%2e/%2e%2e/outside.txt',
               '/..%5coutside.txt', '/%00', '/index.html%00.png', '/.secret', '/assets/.secret', '/link.txt', '/dirlink/outside.txt', '//etc/passwd', '/%252e%252e/outside.txt',
               '/..;/outside.txt', '/assets/..%c0%af..%c0%afoutside.txt', '/\\..\\outside.txt']
        for p in bad:
            st, h, b = self.raw('GET', p)
            self.assertNotEqual(st, 200, (p, st)); self.assertNotIn(b'TOP SECRET', b, p); self.assertNotIn(b'dotfile', b, p); self.assertNotIn(b'root:', b, p)
    def test_methods_and_head(self):
        st, h, b = self.raw('POST', '/'); self.assertEqual(st, 405)
        st, h, b = self.raw('DELETE', '/index.html'); self.assertEqual(st, 405)
        st, h, b = self.raw('HEAD', '/'); self.assertEqual(st, 200); self.assertEqual(b, b''); self.assertGreater(int(h['Content-Length']), 10)
    def test_missing_is_404_and_health_still_works(self):
        self.assertEqual(self.raw('GET', '/nope.png')[0], 404)
        st, h, b = self.raw('GET', '/health'); self.assertEqual(st, 200); self.assertTrue(json.loads(b)['ok'])
        self.assertEqual(self.raw('GET', '/health?x=1')[0], 200)
    def test_origin_check_on_websocket(self):
        url = 'ws://127.0.0.1:%d' % self.port
        with connect(url, additional_headers={'Origin': 'https://play.example.com'}, open_timeout=4) as ws: self.assertEqual(json.loads(ws.recv(timeout=3))['t'], 'hi')
        with self.assertRaises(Exception): connect(url, additional_headers={'Origin': 'https://evil.example.net'}, open_timeout=4)
        with connect(url, open_timeout=4) as ws: self.assertEqual(json.loads(ws.recv(timeout=3))['t'], 'hi')      # non-browser client: no Origin header
    def test_long_and_weird_paths_do_not_crash(self):
        for p in ('/' + 'a' * 5000, '/' + '%ff' * 50, '/%', '/a%zz', '/' + '../' * 300):
            try: st = self.raw('GET', p)[0]
            except Exception: continue
            self.assertIn(st, (400, 404, 414, 431), p[:40])
        st, h, b = self.raw('GET', '/?' + 'x' * 3000)            # a long query string on the home page is fine: it is still the home page
        self.assertEqual(st, 200); self.assertIn(b'hello booty', b)
        self.assertTrue(json.loads(self.raw('GET', '/health')[2])['ok'])

if __name__ == '__main__':
    unittest.main()
