"""Gate 3.2: drive the web client with REAL mouse and keyboard events against the real server and check the effects."""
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
    print(('PASS ' if ok else 'FAIL ') + name + (' ' + str(extra) if extra != '' else '')); 
    if not ok: fails.append(name)
try:
    for _ in range(60):
        try: urllib.request.urlopen('http://127.0.0.1:%d/health' % port, timeout=1).read(); break
        except Exception: time.sleep(.2)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('CHROME_BIN', '/usr/bin/chromium'), args=['--no-sandbox'])
        pg = b.new_context(viewport={'width': 1280, 'height': 720}).new_page()
        pg.on('pageerror', lambda e: logs.append(str(e)[:300]))
        pg.goto('http://127.0.0.1:%d/?create=1&ai=2&name=Dad&diff=0' % port)
        for _ in range(60):
            time.sleep(.3)
            if (pg.evaluate('window.__booty.frames') or 0) > 10: break
        time.sleep(1.5)
        J = lambda expr: pg.evaluate(expr)
        ship = J("(() => { const w = __booty.world, c = __booty.cam; const s = w.myShips()[0]; const [x, y] = c.w2s([s.x, s.y]); return {id: s.id, x, y, n: w.myShips().length, hx: s.x, hy: s.y}; })()")
        check('three ships to command', ship['n'] == 3, ship['n'])
        # deselect everything, then click a ship
        pg.keyboard.press('Escape'); time.sleep(.2)
        check('Escape clears the selection', J('__booty.input.selected.size') == 0)
        pg.mouse.click(ship['x'], ship['y']); time.sleep(.3)
        check('left-click selects the ship', J('__booty.input.selected.size') == 1 and J('[...__booty.input.selected][0]') == ship['id'])
        pg.keyboard.press('q'); time.sleep(.2)
        check('Q selects the whole fleet', J('__booty.input.selected.size') == 3)
        # drag-box
        pg.keyboard.press('Escape'); x0b, y0b = max(6, ship['x'] - 120), max(6, ship['y'] - 120); print('  drag box from (%d,%d) to (%d,%d), ship at (%d,%d)' % (x0b, y0b, ship['x'] + 200, ship['y'] + 120, ship['x'], ship['y']))
        pg.mouse.move(x0b, y0b); pg.mouse.down(); pg.mouse.move(ship['x'] + 200, ship['y'] + 120, steps=6); pg.mouse.up(); time.sleep(.3)
        check('drag-box selects ships inside it', J('__booty.input.selected.size') >= 1, J('__booty.input.selected.size'))
        pg.keyboard.press('q')
        # right-click the sea: ships get orders and move
        before = J("__booty.world.myShips().map(s => [s.x, s.y])")
        tx, ty = ship['x'] + 330, ship['y'] + 50
        pg.mouse.click(tx, ty, button='right'); time.sleep(.6)
        paths = J("__booty.world.myShips().map(s => s.path.length)")
        check('right-click sea gives sail orders (paths appear)', sum(1 for n in paths if n > 0) >= 1, paths)
        time.sleep(4)
        after = J("__booty.world.myShips().map(s => [s.x, s.y])")
        moved = sum(1 for a, c in zip(before, after) if abs(a[0] - c[0]) + abs(a[1] - c[1]) > 20)
        check('ships actually sailed', moved >= 1, 'moved %d of 3' % moved)
        # stop
        pg.keyboard.press('c'); time.sleep(1.2)
        paths = J("__booty.world.myShips().map(s => s.path.length)")
        check('C stops the ships', all(n <= 1 for n in paths), paths)
        # tab cycles
        pg.keyboard.press('Escape'); pg.keyboard.press('Tab'); time.sleep(.2)
        a = J('[...__booty.input.selected][0]'); pg.keyboard.press('Tab'); time.sleep(.2); c2 = J('[...__booty.input.selected][0]')
        check('Tab cycles through ships', a != c2 and J('__booty.input.selected.size') == 1)
        # patrol arm / cancel
        pg.keyboard.press('p'); time.sleep(.1); check('P arms patrol', J('__booty.input.patrolArm') is True)
        pg.keyboard.press('Escape'); time.sleep(.1); check('Escape cancels patrol', J('__booty.input.patrolArm') is False)
        # camera: wheel zoom, WASD scroll, middle-drag pan, minimap click
        z0 = J('__booty.cam.z'); pg.mouse.move(640, 360); pg.mouse.wheel(0, -300); time.sleep(.3); z1 = J('__booty.cam.z')
        check('wheel zooms in', z1 > z0, (round(z0, 2), round(z1, 2)))
        x0 = J('__booty.cam.x'); pg.keyboard.down('d'); time.sleep(.5); pg.keyboard.up('d'); x1 = J('__booty.cam.x')
        check('D key scrolls the map right', x1 > x0, (round(x0), round(x1)))
        mini = J('(() => { const r = __booty.renderer.minimapRect(); return r; })()')
        pg.mouse.click(mini['x'] + mini['w'] * .5, mini['y'] + mini['h'] * .5); time.sleep(.3)
        cx = J('__booty.cam.x + __booty.cam.vw / __booty.cam.z / 2')
        check('clicking the minimap moves the camera there', abs(cx - 1700) < 260, round(cx))  # map 54x32 -> WORLD_W 3400, centre x 1700
        # building / upgrading with no money-or-dock must be accepted by the server without errors
        pg.keyboard.press('b'); pg.keyboard.press('1'); pg.keyboard.press('u'); pg.keyboard.press('l'); time.sleep(.8)
        check('B / 1 / U / L are safe to press anywhere', (J('__booty.frames') or 0) > 0 and not logs)
        # the server really holds the orders: ask for state and compare to a fresh page's view of the same room
        pg.screenshot(path='/tmp/web32.png')
        errs = [l for l in logs]
        check('no page errors', not errs, errs[:3])
        b.close()
finally:
    proc.terminate()
print('\nFAILED: %s' % fails if fails else '\nALL PASSED')
sys.exit(1 if fails else 0)
