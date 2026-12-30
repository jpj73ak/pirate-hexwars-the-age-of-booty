"""Gate: moving the view (touchpad, wheel, pad), the movable minimap, phone layout, and quiet captains. Real browser, real server."""
import os, sys, time, socket, subprocess, urllib.request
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
FAKE_PAD = """window.__pad = { axes: [0,0,0,0], buttons: Array.from({length: 17}, () => ({pressed: false, value: 0})), connected: true, id: 'Xbox (fake)' };
navigator.getGamepads = () => [window.__pad];"""
URL = 'http://127.0.0.1:%d/?create=1&ai=2&name=Kid&diff=0&nosw=1' % port
try:
    for _ in range(60):
        try: urllib.request.urlopen('http://127.0.0.1:%d/health' % port, timeout=1).read(); break
        except Exception: time.sleep(.2)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('CHROME_BIN', '/usr/bin/chromium'), args=['--no-sandbox'])
        # ---------------- laptop: touchpad, wheel, minimap
        ctx = b.new_context(viewport={'width': 1280, 'height': 720}); pg = ctx.new_page(); pg.on('pageerror', lambda e: logs.append(str(e)[:200]))
        pg.goto(URL); wait(lambda: (pg.evaluate('window.__booty.frames') or 0) > 10); time.sleep(1)
        J = pg.evaluate
        pg.mouse.move(640, 360)
        # a touchpad swipe arrives as small fractional wheel deltas, often sideways too
        x0, y0 = J('[__booty.cam.x, __booty.cam.y]')
        for i in range(8): pg.mouse.wheel(40, 0); time.sleep(.016)
        x1 = J('__booty.cam.x'); z1 = J('__booty.cam.z')
        check('touchpad two-finger swipe (sideways) moves the map', x1 > x0 + 100, (round(x0), round(x1)))
        y1 = J('__booty.cam.y')
        for i in range(8): pg.mouse.wheel(0, 37); time.sleep(.016)       # a fine vertical swipe, not a wheel notch
        y2 = J('__booty.cam.y'); check('touchpad swipe (down) moves the map and does not zoom', y2 > y1 + 50 and abs(J('__booty.cam.z') - z1) < 1e-6, (round(y1), round(y2)))
        time.sleep(.4)
        z0 = J('__booty.cam.z'); pg.mouse.wheel(0, -100); time.sleep(.3); z2 = J('__booty.cam.z')
        check('a mouse wheel notch still zooms', z2 > z0, (round(z0, 2), round(z2, 2)))
        # pinch on a touchpad = wheel + ctrl
        pg.keyboard.down('Control'); z0 = J('__booty.cam.z'); pg.mouse.wheel(0, -60); time.sleep(.2); pg.keyboard.up('Control'); z3 = J('__booty.cam.z')
        check('touchpad pinch (ctrl + wheel) zooms', z3 > z0, (round(z0, 2), round(z3, 2)))
        # shift + wheel moves sideways
        time.sleep(.4); x0 = J('__booty.cam.x'); pg.keyboard.down('Shift'); pg.mouse.wheel(0, 120); time.sleep(.2); pg.keyboard.up('Shift')
        check('Shift + wheel moves the map sideways', abs(J('__booty.cam.x') - x0) > 40)
        # minimap: drag by its top bar
        mm = J('__booty.renderer.mini.rect()'); hb = J('__booty.renderer.mini.handle()')
        check('minimap starts bottom-left', mm['x'] < 30 and mm['y'] > 720 - mm['h'] - 40, mm)
        sx, sy = hb['x'] + hb['w'] / 2, hb['y'] + hb['h'] / 2
        pg.mouse.move(sx, sy); pg.mouse.down(); pg.mouse.move(sx + 500, sy - 250, steps=8); pg.mouse.up(); time.sleep(.3)
        mm2 = J('__booty.renderer.mini.rect()')
        check('dragging the minimap by its top bar moves it', mm2['x'] > mm['x'] + 300 and mm2['y'] < mm['y'] - 100, (round(mm2['x']), round(mm2['y'])))
        check('it stays clear of the top bar', mm2['y'] >= J('(__booty.hud.top + 10) * __booty.hud.u') - 2, round(mm2['y']))
        saved = J("localStorage.getItem('booty.minimap')"); check('its position is remembered', bool(saved) and '"x"' in saved, saved)
        # hide with N and with the x, bring back with the Map button
        pg.keyboard.press('n'); time.sleep(.2); check('N hides the minimap', J('__booty.renderer.mini.visible') is False)
        rb = J('__booty.renderer.mini.restoreBtn()'); pg.mouse.click(rb['x'] + rb['w'] / 2, rb['y'] + rb['h'] / 2); time.sleep(.3)
        check('the "Map" button brings it back', J('__booty.renderer.mini.visible') is True)
        cb = J('__booty.renderer.mini.closeBtn()'); pg.mouse.click(cb['x'] + cb['w'] / 2, cb['y'] + cb['h'] / 2); time.sleep(.3)
        check('the x hides it', J('__booty.renderer.mini.visible') is False)
        pg.keyboard.press('n'); time.sleep(.2)
        # clicking the minimap body still jumps the camera
        mm3 = J('__booty.renderer.mini.rect()'); pg.mouse.click(mm3['x'] + mm3['w'] * .85, mm3['y'] + mm3['h'] * .7); time.sleep(.3)
        check('clicking the minimap map area still jumps the view', J('__booty.cam.x + __booty.cam.vw / __booty.cam.z / 2') > 1400)
        pg.screenshot(path='/tmp/view_laptop.png')
        # moving the minimap does not leave a ship selected / ordered by accident
        check('no page errors (laptop)', not logs, logs[:2])
        ctx.close()
        # ---------------- captains are quiet: count speech in a minute of play + orders
        q = b.new_context(viewport={'width': 1280, 'height': 720}); qp = q.new_page(); qp.goto(URL); wait(lambda: (qp.evaluate('window.__booty.frames') or 0) > 10); time.sleep(1)
        qp.evaluate("window.__barks = 0; const w = __booty.world; const orig = w.popEvents.bind(w); w.popEvents = () => { const e = orig(); for (const x of e) if (x.k === 'bark') window.__barks++; return e; };")
        for i in range(8):                                               # only selecting: clicks, Tab, Q, Esc. Nothing sails.
            qp.keyboard.press('q'); qp.keyboard.press('Tab'); qp.mouse.click(300, 300 + i * 20); qp.keyboard.press('Escape'); time.sleep(.3)
        time.sleep(1.5)
        check('selecting ships over and over makes no captain talk', qp.evaluate('window.__barks') == 0, qp.evaluate('window.__barks'))
        for i in range(6): qp.keyboard.press('q'); qp.mouse.click(600 + i * 40, 300, button='right'); time.sleep(.4)
        time.sleep(2)
        check('six sail orders produce at most one line (a newly found port may get a comment)', qp.evaluate('window.__barks') <= 1, qp.evaluate('window.__barks'))
        q.close()
        # ---------------- phone: landscape, real touch, everything must fit
        ph = b.new_context(viewport={'width': 844, 'height': 390}, device_scale_factor=3, has_touch=True, is_mobile=True)
        pp = ph.new_page(); pp.on('pageerror', lambda e: logs.append('phone: ' + str(e)[:200])); pp.goto(URL); wait(lambda: (pp.evaluate('window.__booty.frames') or 0) > 10); time.sleep(1.5)
        P = pp.evaluate
        check('phone starts in touch mode without being touched', P('__booty.input.mode') == 'touch')
        check('phone uses the slim top bar', P('__booty.hud.compact') is True and P('__booty.hud.top') == 40)
        u = P('__booty.hud.u'); btns = P('__booty.hud.buttons.map(b => ({x: b.r.x, y: b.r.y, w: b.r.w, h: b.r.h}))')
        check('phone: all buttons fit on the screen', all(b['x'] * u >= -1 and (b['x'] + b['w']) * u <= 845 and (b['y'] + b['h']) * u <= 391 for b in btns), round(u, 2))
        check('phone: buttons are thumb sized (>= 36 px)', all(b['h'] * u >= 36 for b in btns if b['w'] * u < 200), sorted(round(b['h'] * u) for b in btns)[:3])
        mmp = P('__booty.renderer.mini.rect()'); check('phone: minimap is small (under 150 px wide)', mmp['w'] <= 151, round(mmp['w']))
        zoom = P('__booty.cam.z'); check('phone: starts zoomed out enough to see around', zoom <= .9, round(zoom, 2))
        # how much of the screen do the panels cover? the sea must stay visible
        covered = P("(() => { const u = __booty.hud.u, r = __booty.hud.blockers.reduce((a, b) => a + Math.max(0, b.w) * Math.max(0, b.h), 0) * u * u; return r / (844 * 390); })()")
        check('phone: the HUD covers less than 45% of the screen', covered < .45, round(covered, 2))
        pp.screenshot(path='/tmp/view_phone.png')
        # drag the minimap by finger
        hb = P('__booty.renderer.mini.handle()'); cdp = ph.new_cdp_session(pp)
        def touch(kind, pts): cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': x, 'y': y, 'id': i} for i, (x, y) in enumerate(pts)]})
        sx, sy = hb['x'] + hb['w'] / 2, hb['y'] + hb['h'] / 2; touch('touchStart', [(sx, sy)])
        for k in range(1, 9): touch('touchMove', [(sx + k * 40, sy - k * 12)]); time.sleep(.02)
        touch('touchEnd', []); time.sleep(.3); mm4 = P('__booty.renderer.mini.rect()')
        check('phone: the minimap can be dragged with a finger', mm4['x'] > mmp['x'] + 100, (round(mmp['x']), round(mm4['x'])))
        check('no page errors (phone)', not [l for l in logs if l.startswith('phone')], logs[:2])
        ph.close()
        # ---------------- controller: right stick moves the view
        gc = b.new_context(viewport={'width': 1280, 'height': 720}); gc.add_init_script(FAKE_PAD); gp = gc.new_page(); gp.goto(URL); wait(lambda: (gp.evaluate('window.__booty.frames') or 0) > 10); time.sleep(1)
        gp.evaluate('window.__pad.axes[0] = 0.5'); time.sleep(.4); gp.evaluate('window.__pad.axes[0] = 0')
        for ax, name in ((2, 'right'), (3, 'down')):
            a0 = gp.evaluate('[__booty.cam.x, __booty.cam.y]'); gp.evaluate('window.__pad.axes[%d] = 1' % ax); time.sleep(.6); gp.evaluate('window.__pad.axes[%d] = 0' % ax); a1 = gp.evaluate('[__booty.cam.x, __booty.cam.y]')
            check('controller right stick moves the view %s' % name, (a1[0] > a0[0] + 40) if ax == 2 else (a1[1] > a0[1] + 40), (a0, a1))
        gp.screenshot(path='/tmp/view_pad.png'); gc.close()
        b.close()
finally:
    proc.terminate()
print('\nFAILED: %s' % fails if fails else '\nALL PASSED'); sys.exit(1 if fails else 0)
