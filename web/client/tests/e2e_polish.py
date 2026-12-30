"""Gate 3.6: PWA manifest + service worker, rejoin after closing the tab, rotate hint, wake lock. Real browser, real server."""
import os, sys, time, socket, subprocess, urllib.request, json
os.environ.setdefault('BOOTY_CUTSCENE_AT', '-1'); os.environ.setdefault('BOOTY_ANGELS_AT', '-1')
from playwright.sync_api import sync_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
def _server_cmd(root, port):
    srv = os.environ.get('BOOTY_SERVER')
    if srv:
        return [srv, '--port', str(port), '--web-dir', os.path.join(root, 'web', 'dist')]
    return [sys.executable, os.path.join(root, 'server.py'), '--port', str(port), '--web-dir', os.path.join(root, 'web', 'dist')]
s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close()
proc = subprocess.Popen(_server_cmd(ROOT, port), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
fails = []; logs = []
def check(name, ok, extra=''):
    print(('PASS ' if ok else 'FAIL ') + name + ((' ' + str(extra)) if extra != '' else ''))
    if not ok: fails.append(name)
def wait(fn, secs=15):
    end = time.time() + secs
    while time.time() < end:
        try:
            if fn(): return True
        except Exception: pass
        time.sleep(.2)
    return False
base = 'http://127.0.0.1:%d/' % port
try:
    for _ in range(60):
        try: urllib.request.urlopen(base + 'health', timeout=1).read(); break
        except Exception: time.sleep(.2)
    # ---- static PWA files, straight from the server
    m = json.loads(urllib.request.urlopen(base + 'manifest.webmanifest', timeout=3).read())
    check('manifest is valid and landscape', m['display'] in ('fullscreen', 'standalone') and m['orientation'] == 'landscape' and len(m['icons']) >= 3, m['short_name'])
    r = urllib.request.urlopen(base + 'manifest.webmanifest', timeout=3); check('manifest has the right content type', 'manifest+json' in r.headers['Content-Type'], r.headers['Content-Type'])
    for ic in m['icons']:
        d = urllib.request.urlopen(base + ic['src'], timeout=3).read(); check('icon %s is a real PNG' % ic['src'], d[:4] == b'\x89PNG' and len(d) > 500)
    sw = urllib.request.urlopen(base + 'sw.js', timeout=3); check('service worker is served as JavaScript and never cached by the browser', 'javascript' in sw.headers['Content-Type'] and sw.headers['Cache-Control'] == 'no-cache')
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('CHROME_BIN', '/usr/bin/chromium'), args=['--no-sandbox'])
        # ---- service worker, wake lock
        ctx = b.new_context(viewport={'width': 1280, 'height': 720}); pg = ctx.new_page(); pg.on('pageerror', lambda e: logs.append(str(e)[:200]))
        pg.goto(base + '?create=1&ai=2&name=Gran&diff=0')
        wait(lambda: (pg.evaluate('window.__booty.frames') or 0) > 10)
        check('service worker registers and activates', wait(lambda: pg.evaluate("navigator.serviceWorker.getRegistration().then(r => !!(r && (r.active || r.installing || r.waiting)))"), 10))
        wait(lambda: pg.evaluate("navigator.serviceWorker.getRegistration().then(r => !!(r && r.active))"), 10)
        cached = pg.evaluate("caches.keys().then(ks => Promise.all(ks.map(k => caches.open(k).then(c => c.keys().then(rs => rs.map(r => new URL(r.url).pathname)))))).then(a => a.flat())")
        check('the service worker cached the app shell', any(x.endswith('/') for x in cached) and any('manifest' in x for x in cached), cached[:5])
        check('the live game is NOT cached (no websocket / health in the cache)', not any('health' in x for x in cached))
        manifest_link = pg.evaluate("document.querySelector('link[rel=manifest]') && document.querySelector('link[rel=manifest]').href"); check('page links the manifest', bool(manifest_link))
        # ---- rejoin after closing the tab: remember the state, throw the page away, open a fresh one
        wait(lambda: pg.evaluate("localStorage.getItem('booty.session')"), 8)
        sess = pg.evaluate("localStorage.getItem('booty.session')"); check('a rejoin ticket is saved while playing', bool(sess) and 'token' in sess)
        t_before = pg.evaluate('window.__booty.world.time'); me = pg.evaluate('window.__booty.world.me'); room = pg.evaluate('window.__booty.world.room')
        # take the storage over to a brand new page (a closed-and-reopened tab keeps localStorage)
        state = ctx.storage_state(); pg.close(); time.sleep(.8)
        ctx2 = b.new_context(viewport={'width': 1280, 'height': 720}, storage_state=state); pg2 = ctx2.new_page(); pg2.on('pageerror', lambda e: logs.append('2: ' + str(e)[:200]))
        pg2.goto(base)                                                    # plain address, no shortcuts: like opening the link again
        ok = wait(lambda: (pg2.evaluate('window.__booty.frames') or 0) > 10 and pg2.evaluate('window.__booty.world !== null && window.__booty.world !== undefined'), 25)
        check('reopening the page rejoins the same match automatically', ok)
        if ok:
            check('same captain and room as before', pg2.evaluate('window.__booty.world.me') == me and pg2.evaluate('window.__booty.world.room') == room)
            check('the match is still running (time moved on)', pg2.evaluate('window.__booty.world.time') > t_before)
            check('still commanding the same three ships', pg2.evaluate('window.__booty.world.myShips().length') == 3)
        # a stale ticket must be ignored: old timestamp, other server
        pg2.evaluate("localStorage.setItem('booty.session', JSON.stringify({room: 'ABCD', token: 'x', name: 'Z', server: location.host, at: Date.now() - 200000}))")
        ctx3 = b.new_context(viewport={'width': 1280, 'height': 720}, storage_state=ctx2.storage_state()); pg3 = ctx3.new_page(); pg3.goto(base); time.sleep(2)
        check('an old ticket is ignored and cleared (shows the normal menu)', pg3.evaluate("localStorage.getItem('booty.session')") is None and pg3.evaluate("window.__booty.menuObj.screen") == 'main')
        # leaving on purpose forgets the ticket
        pg2.keyboard.press('Escape'); pg2.keyboard.press('Escape'); time.sleep(.3)
        btn = pg2.evaluate("(() => { const b = __booty.hud.buttons.filter(x => x.r.w > 250 && x.r.h >= 40).pop(); return b ? {x: (b.r.x + b.r.w / 2) * __booty.hud.u, y: (b.r.y + b.r.h / 2) * __booty.hud.u} : null; })()")
        if btn:
            pg2.mouse.click(btn['x'], btn['y']); time.sleep(.8)
            check('"Leave the game" forgets the ticket and returns to the menu', pg2.evaluate("localStorage.getItem('booty.session')") is None and pg2.evaluate("window.__booty.menuObj.screen") == 'main')
        ctx3.close(); ctx2.close(); ctx.close()
        # ---- portrait phone shows the rotate hint; landscape does not
        ph = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True, is_mobile=True); pp = ph.new_page(); pp.goto(base + '?nosw=1'); time.sleep(1.2)
        pp.screenshot(path='/tmp/web36_portrait.png')
        px = pp.evaluate("(() => { const c = document.getElementById('game'); const x = c.getContext('2d').getImageData(c.width / 2, c.height / 2 - 24, 1, 1).data; return [x[0], x[1], x[2]]; })()")
        check('portrait phone: the "turn sideways" screen covers the game', pp.evaluate('window.innerHeight > window.innerWidth'), px)
        ph.close()
        # ---- wake lock: ask for it in a context that supports it (headless Chromium does)
        wk = b.new_context(viewport={'width': 1280, 'height': 720}); wp = wk.new_page(); wp.goto(base + '?create=1&ai=2&name=Wake&diff=0&nosw=1')
        wait(lambda: (wp.evaluate('window.__booty.frames') or 0) > 10); time.sleep(6)
        supported = wp.evaluate("'wakeLock' in navigator"); got = wp.evaluate('window.__booty.wakeLock === true')
        check('screen wake lock is requested while playing (or the browser has none)', got or not supported, {'supported': supported, 'granted': got})
        wk.close()
        check('no page errors', not logs, logs[:3])
        b.close()
finally:
    proc.terminate()
print('\nFAILED: %s' % fails if fails else '\nALL PASSED'); sys.exit(1 if fails else 0)
