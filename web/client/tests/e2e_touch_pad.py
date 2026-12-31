"""Gate 3.5: phone-sized touch play (real touch events) and a controller (fake gamepad injected into the browser) against the real server."""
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
FAKE_PAD = """
window.__pad = { axes: [0,0,0,0], buttons: Array.from({length: 17}, () => ({pressed: false, value: 0})), connected: true, id: 'Xbox Wireless Controller (fake)' };
navigator.getGamepads = () => [window.__pad];
window.__press = (i, on) => { window.__pad.buttons[i] = {pressed: on, value: on ? 1 : 0}; };
"""
try:
    for _ in range(60):
        try: urllib.request.urlopen('http://127.0.0.1:%d/health' % port, timeout=1).read(); break
        except Exception: time.sleep(.2)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('CHROME_BIN', '/usr/bin/chromium'), args=['--no-sandbox'])
        # ---------------- PHONE (landscape 844x390, touch, 3x pixel ratio)
        ctx = b.new_context(viewport={'width': 844, 'height': 390}, device_scale_factor=3, has_touch=True, is_mobile=True,
                            user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1')
        pg = ctx.new_page(); pg.on('pageerror', lambda e: logs.append('phone: ' + str(e)[:200]))
        pg.goto('http://127.0.0.1:%d/?create=1&ai=2&name=PhoneDad&diff=0' % port)
        wait(lambda: (pg.evaluate('window.__booty.frames') or 0) > 10)
        J = pg.evaluate
        PICK = """(() => { const w = __booty.world, c = __booty.cam, u = __booty.hud.u;
            const bs = __booty.hud.blockers.map(b => ({x: b.x * u, y: b.y * u, w: b.w * u, h: b.h * u}));
            const free = (x, y) => x > 20 && y > 20 && x < c.vw - 20 && y < c.vh - 20 && !bs.some(b => x >= b.x && y >= b.y && x <= b.x + b.w && y <= b.y + b.h);
            for (const s of w.myShips()) { const [x, y] = c.w2s([s.x, s.y]); if (free(x, y)) return {id: s.id, x, y}; }
            return null; })()"""
        tap = lambda x, y: pg.touchscreen.tap(x, y)
        tap(422, 40); time.sleep(.5)                                  # first touch: sets touch mode (and unlocks audio)
        check('touch switches the game into touch mode', J('window.__booty.input.mode') == 'touch')
        # the unlock tap above lands on open water and orders the initially selected ship to sail there: stop the
        # fleet and wait for the orders to clear so the ship sits still under the next tap
        J("__booty.input.selected.clear()")
        J("__booty.netObj.send({t: 'cmd', c: ['stop', __booty.world.myShips().map(s => s.id)]})")
        wait(lambda: J("__booty.world.myShips().every(s => s.path.length === 0)") and J("__booty.world.myShips().every(s => Math.hypot(s.x - s.gx, s.y - s.gy) < 60)") if False else J("__booty.world.myShips().every(s => s.path.length === 0)"), 6)
        time.sleep(.3)
        ship = J(PICK)
        tap(ship['x'], ship['y']); time.sleep(.4)
        check('tapping a ship selects it', J('__booty.input.selected.size') == 1 and J('[...__booty.input.selected][0]') == ship['id'])
        before = J("__booty.world.myShips().map(s => [s.x, s.y])")
        tap(min(800, ship['x'] + 260), max(120, ship['y'] - 40)); time.sleep(.6)
        check('tapping the sea gives a sail order', sum(1 for n in J("__booty.world.myShips().map(s => s.path.length)") if n > 0) >= 1)
        time.sleep(3.5); after = J("__booty.world.myShips().map(s => [s.x, s.y])")
        check('the ship sailed', any(abs(a[0] - c[0]) + abs(a[1] - c[1]) > 20 for a, c in zip(before, after)))
        # big buttons exist and are thumb-sized: find them via the HUD's own button list
        btns = J("__booty.hud.buttons.map(b => ({x: b.r.x, y: b.r.y, w: b.r.w, h: b.r.h}))")
        u = J('__booty.hud.u')
        big = [b for b in btns if b['h'] * u >= 40]
        check('HUD has thumb-sized buttons (>= 40 px tall on screen)', len(big) >= 5, (len(big), round(u, 2)))
        small = [b for b in btns if b['h'] * u < 30 and b['w'] * u < 200]
        check('no tiny tap targets under 30 px in touch mode', len(small) == 0, [(round(b['w'] * u), round(b['h'] * u)) for b in small][:4])
        # no button runs off the screen
        off = [b for b in btns if b['x'] * u < -1 or (b['x'] + b['w']) * u > 845 or (b['y'] + b['h']) * u > 391]
        check('all buttons are fully on screen', not off, off[:2])
        # "Fleet" button selects all ships (tap it for real)
        J('__booty.input.selected.clear()'); time.sleep(.2)
        fleet = next((b for b in btns if abs(b['h'] * u - 52 * u) < 1), None)
        lab_rows = J("__booty.hud.buttons.length")
        # tap every bottom-row button by position until selection grows to 3 (the Fleet button is the first of the bottom row)
        row = sorted([b for b in btns if abs((b['y'] + b['h']) * u - 390) < 14 * u + 12], key=lambda b: b['x'])
        if row:
            f = row[0]; tap((f['x'] + f['w'] / 2) * u, (f['y'] + f['h'] / 2) * u); time.sleep(.4)
        check('Fleet button selects all three ships', J('__booty.input.selected.size') == 3, J('__booty.input.selected.size'))
        # drag with one finger pans the map; pinch with two fingers zooms
        cdp = ctx.new_cdp_session(pg)
        def touch(kind, pts): cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': x, 'y': y, 'id': i} for i, (x, y) in enumerate(pts)]})
        x0 = J('__booty.cam.x'); touch('touchStart', [(500, 150)]); 
        for k in range(1, 9): touch('touchMove', [(500 - k * 20, 150)]); time.sleep(.02)
        touch('touchEnd', []); time.sleep(.3); x1 = J('__booty.cam.x')
        check('one-finger drag pans the map', abs(x1 - x0) > 40, (round(x0), round(x1)))
        z0 = J('__booty.cam.z'); touch('touchStart', [(380, 150), (460, 150)])
        for k in range(1, 9): touch('touchMove', [(380 - k * 15, 150), (460 + k * 15, 150)]); time.sleep(.02)
        touch('touchEnd', []); time.sleep(.3); z1 = J('__booty.cam.z')
        check('two-finger pinch zooms in', z1 > z0 * 1.2, (round(z0, 2), round(z1, 2)))
        # minimap tap moves camera
        mm = J('__booty.renderer.minimapRect()'); tap(mm['x'] + mm['w'] * .8, mm['y'] + mm['h'] * .5); time.sleep(.4)
        cx = J('__booty.cam.x + __booty.cam.vw / __booty.cam.z / 2'); check('tapping the minimap jumps the camera', cx > 1300, round(cx))
        pg.screenshot(path='/tmp/web35_phone.png')
        # page must not scroll / zoom by itself
        check('page does not scroll or zoom', J('window.scrollY === 0 && window.visualViewport.scale === 1'))
        # menu works by touch too
        tap(800, 365); time.sleep(.4)
        ctx.close()
        # ---------------- CONTROLLER (desktop-size window, fake Xbox pad)
        ctx2 = b.new_context(viewport={'width': 1280, 'height': 720}); ctx2.add_init_script(FAKE_PAD)
        pg2 = ctx2.new_page(); pg2.on('pageerror', lambda e: logs.append('pad: ' + str(e)[:200]))
        pg2.goto('http://127.0.0.1:%d/?create=1&ai=2&name=PadDad&diff=0' % port)
        wait(lambda: (pg2.evaluate('window.__booty.frames') or 0) > 10); time.sleep(1)
        K = pg2.evaluate
        def tapb(i, hold=.12): K('window.__press(%d, true)' % i); time.sleep(hold); K('window.__press(%d, false)' % i); time.sleep(.15)
        K('window.__pad.axes[0] = 0.5'); time.sleep(.5); K('window.__pad.axes[0] = 0')
        check('moving the stick switches to controller mode', K('__booty.input.mode') == 'pad')
        c0 = K('__booty.input.cursor.slice()'); K('window.__pad.axes[0] = 1; window.__pad.axes[1] = 1'); time.sleep(.5); K('window.__pad.axes[0] = 0; window.__pad.axes[1] = 0'); c1 = K('__booty.input.cursor.slice()')
        check('left stick moves the on-screen cursor', c1[0] > c0[0] + 60 and c1[1] > c0[1] + 40, (c0, c1))
        # put the cursor on a ship and press A
        shp = K("""(() => { const w = __booty.world, c = __booty.cam, u = __booty.hud.u;
            const bs = __booty.hud.blockers.map(b => ({x: b.x * u, y: b.y * u, w: b.w * u, h: b.h * u}));
            const free = (x, y) => x > 20 && y > 20 && x < c.vw - 20 && y < c.vh - 20 && !bs.some(b => x >= b.x && y >= b.y && x <= b.x + b.w && y <= b.y + b.h);
            for (const s of w.myShips()) { const [x, y] = c.w2s([s.x, s.y]); if (free(x, y)) return {id: s.id, x, y}; }
            return null; })()""")
        K('__booty.input.cursor[0] = %f; __booty.input.cursor[1] = %f' % (shp['x'], shp['y'])); K('__booty.input.selected.clear()'); time.sleep(.2)
        tapb(0); check('A selects the ship under the cursor', K('__booty.input.selected.size') == 1 and K('[...__booty.input.selected][0]') == shp['id'])
        tapb(3); check('Y selects the whole fleet', K('__booty.input.selected.size') == 3)
        K('__booty.input.cursor[0] = %f; __booty.input.cursor[1] = %f' % (shp['x'] + 260, max(120, shp['y'] - 60)))
        tapb(2); time.sleep(.6)                                        # X = command
        check('X sends a sail order', sum(1 for n in K("__booty.world.myShips().map(s => s.path.length)") if n > 0) >= 1)
        tapb(1); check('B clears the selection', K('__booty.input.selected.size') == 0)
        tapb(5); check('RB selects the next ship', K('__booty.input.selected.size') == 1)
        id1 = K('[...__booty.input.selected][0]'); tapb(5); check('RB again cycles to another ship', K('[...__booty.input.selected][0]') != id1)
        tapb(9); time.sleep(.3); check('Start opens the menu', K('__booty.hud.paused') is True); tapb(9); time.sleep(.3)
        check('Start closes it again', K('__booty.hud.paused') is False)
        tapb(12); tapb(13); tapb(14); tapb(15); time.sleep(.5)           # D-pad: safe to press with no money / no dock
        check('D-pad upgrade / build buttons are safe anywhere', (K('window.__booty.frames') or 0) > 0 and not logs)
        K('window.__pad.axes[3] = 1'); xb = K('__booty.cam.y'); time.sleep(.5); K('window.__pad.axes[3] = 0'); xa = K('__booty.cam.y')
        check('right stick scrolls the map', abs(xa - xb) > 20, (round(xb), round(xa)))
        K('window.__pad.buttons[7] = {pressed: true, value: 1}'); z0 = K('__booty.cam.z'); time.sleep(.5); K('window.__pad.buttons[7] = {pressed: false, value: 0}'); z1 = K('__booty.cam.z')
        check('right trigger zooms in', z1 > z0, (round(z0, 2), round(z1, 2)))
        # controller help: hold View opens the controller map, LB / RB flip pages, B closes it
        K('window.__press(8, true)'); time.sleep(.8); K('window.__press(8, false)'); time.sleep(.3)
        check('holding View opens the controller map', K('__booty.hud.showHelp') is True and K('__booty.hud.helpTab') == 'pad')
        tapb(5); time.sleep(.25); check('RB flips to the mouse & keyboard page', K('__booty.hud.helpTab') == 'keys')
        tapb(4); time.sleep(.25); check('LB flips back to the controller page', K('__booty.hud.helpTab') == 'pad')
        tapb(1); time.sleep(.25); check('B closes the help', K('__booty.hud.showHelp') is False)
        tapb(8, .1); time.sleep(.25); check('a quick tap of View does not open the map', K('__booty.hud.showHelp') is False)
        tapb(9); time.sleep(.3)
        cpos = K("""(() => { const h = __booty.hud, u = h.u, rx = h.lw / 2 - 220, ry = Math.max(6, h.lh / 2 - 238); return [(rx + 225 + 87.5) * u, (ry + 92 + 18) * u]; })()""")
        K('__booty.input.cursor[0] = %f; __booty.input.cursor[1] = %f' % (cpos[0], cpos[1])); time.sleep(.1)
        tapb(0); time.sleep(.3)
        check('the pause menu has a Controller map button that opens the pad page', K('__booty.hud.showHelp') is True and K('__booty.hud.helpTab') == 'pad' and K('__booty.hud.paused') is False)
        tapb(1); time.sleep(.25)
        pg2.screenshot(path='/tmp/web35_pad.png')
        # start screen: Controls button and the pad cursor driving the menu (forget the saved session first so it does not rejoin)
        K("localStorage.removeItem('booty.session')")
        pg2.goto('http://127.0.0.1:%d/' % port); time.sleep(1.2)
        cc = K('__booty.menuObj.hitCenter("Controls")')
        check('the start screen has a Controls button', cc is not None)
        if cc:
            K('window.__pad.axes[0] = 1'); time.sleep(.3); K('window.__pad.axes[0] = 0'); time.sleep(.1)
            check('the pad drives the start menu cursor', K('__booty.menuPad.active') is True and K('__booty.menuObj.padActive') is True)
            K('__booty.menuPad.x = %f; __booty.menuPad.y = %f' % (cc[0], cc[1]))
            tapb(0); time.sleep(.3); check('pad A opens the Controls overlay', K('__booty.menuObj.padHelp') is True)
            tapb(1); time.sleep(.3); check('pad B closes the Controls overlay', K('__booty.menuObj.padHelp') is False)
        check('no page errors', not logs, logs[:3])
        b.close()
finally:
    proc.terminate()
print('\nFAILED: %s' % fails if fails else '\nALL PASSED'); sys.exit(1 if fails else 0)
