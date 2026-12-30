"""Gate 3.1: load the built site from the real game server in Chromium, join a live match, screenshot it and measure frame time.
Usage: uv run --with websockets --with playwright python web/client/tests/e2e_render.py [cpu_throttle] [WxH]"""
import os, sys, time, socket, subprocess, urllib.request, json
os.environ.setdefault('BOOTY_CUTSCENE_AT', '-1'); os.environ.setdefault('BOOTY_ANGELS_AT', '-1')
from playwright.sync_api import sync_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
def _server_cmd(root, port):
    srv = os.environ.get('BOOTY_SERVER')
    if srv:
        return [srv, '--port', str(port), '--web-dir', os.path.join(root, 'web', 'dist')]
    return [sys.executable, os.path.join(root, 'server.py'), '--port', str(port), '--web-dir', os.path.join(root, 'web', 'dist')]
throttle = float(sys.argv[1]) if len(sys.argv) > 1 else 1
size = tuple(int(v) for v in (sys.argv[2] if len(sys.argv) > 2 else '1280x720').split('x'))
s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close()
proc = subprocess.Popen(_server_cmd(ROOT, port), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
logs = []
try:
    for _ in range(60):
        try: urllib.request.urlopen('http://127.0.0.1:%d/health' % port, timeout=1).read(); break
        except Exception: time.sleep(.2)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('CHROME_BIN', '/usr/bin/chromium'), args=['--no-sandbox'])
        ctx = b.new_context(viewport={'width': size[0], 'height': size[1]}); pg = ctx.new_page()
        pg.on('response', lambda r: logs.append('[http %d] %s' % (r.status, r.url)) if r.status >= 400 else None); pg.on('console', lambda m: logs.append('[%s] %s' % (m.type, m.text[:200]))); pg.on('pageerror', lambda e: logs.append('[pageerror] %s' % str(e)[:300]))
        if throttle > 1: ctx.new_cdp_session(pg).send('Emulation.setCPUThrottlingRate', {'rate': throttle})
        t0 = time.time(); pg.goto('http://127.0.0.1:%d/?create=1&ai=2&name=Dad&diff=0' % port)
        for _ in range(60):
            time.sleep(.5)
            if pg.evaluate('window.__booty && window.__booty.frames') and pg.evaluate('window.__booty.frames') > 5: break
        print('first game frame after %.1fs' % (time.time() - t0))
        time.sleep(8); pg.screenshot(path='/tmp/web31_a.png')
        st = pg.evaluate('window.__booty'); print('after 8s:', json.dumps(st))
        # measure a clean window
        f0 = pg.evaluate('window.__booty.frames'); time.sleep(5); f1 = pg.evaluate('window.__booty.frames')
        st = pg.evaluate('window.__booty'); print('frames in 5s: %d  (%.1f fps)   draw %.1f ms   states received %d' % (f1 - f0, (f1 - f0) / 5, st['drawMs'], st['states']))
        pg.screenshot(path='/tmp/web31_b.png')
        errs = [l for l in logs if l.startswith('[pageerror]') or l.startswith('[error]') or l.startswith('[http')]
        print('page errors:', errs[:5] if errs else 'none')
        b.close()
finally:
    proc.terminate()
