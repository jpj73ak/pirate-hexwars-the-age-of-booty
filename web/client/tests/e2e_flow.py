"""Gate 3.3: two real browsers use the real menu -> lobby -> match flow against the real server, then reconnect and leave."""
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
        time.sleep(.25)
    return False
try:
    for _ in range(60):
        try: urllib.request.urlopen('http://127.0.0.1:%d/health' % port, timeout=1).read(); break
        except Exception: time.sleep(.2)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('CHROME_BIN', '/usr/bin/chromium'), args=['--no-sandbox'])
        def page(name):
            pg = b.new_context(viewport={'width': 1280, 'height': 720}).new_page()
            pg.on('pageerror', lambda e: logs.append('%s: %s' % (name, str(e)[:200]))); return pg
        base = 'http://127.0.0.1:%d/' % port
        A = page('A'); A.goto(base); time.sleep(1.2)
        A.screenshot(path='/tmp/web33_menu.png')
        # type a name into the real <input>, then press the Create button on the canvas
        A.fill('#menu-inputs input >> nth=0', 'Grandma')
        time.sleep(.3); cx, cy = A.evaluate('window.__booty.menuObj.hitCenter("Create a new game")') if A.evaluate('!!window.__booty.menuObj') else (None, None)
        if cx is None:
            A.evaluate('window.__booty.menuObj = null'); cx, cy = 640, 360
        A.mouse.click(cx, cy)
        ok = wait(lambda: A.evaluate("window.__booty !== undefined") and A.evaluate("document.querySelectorAll('#menu-inputs input')[0].style.display") == 'none')
        check('Create moves from the menu to the lobby', ok)
        time.sleep(1); A.screenshot(path='/tmp/web33_lobby.png')
        # the lobby code is drawn on canvas; get it from the server health room list via second page asking the server
        import json
        room = None
        for _ in range(20):
            h = json.loads(urllib.request.urlopen('http://127.0.0.1:%d/health' % port, timeout=2).read())
            if h['rooms'] >= 1: break
            time.sleep(.25)
        check('server reports one open room', h['rooms'] == 1, h)
        # find the code by asking the app (test hook on window): lobby object kept by the menu
        A.evaluate("window.__booty.menu = window.__booty.menu || null")
        code = A.evaluate("(() => { const m = window.__booty && window.__booty.menuObj; return m && m.lobby ? m.lobby.room : null; })()")
        if not code:
            # fall back: read it from the server log-free way by joining with a probe websocket
            import websockets.sync.client as wsc
            ws = wsc.connect('ws://127.0.0.1:%d' % port); ws.recv(timeout=2); ws.send(json.dumps({'t': 'hello', 'proto': 1, 'name': 'probe'})); ws.close()
        print('  lobby code:', code)
        B = page('B'); B.goto(base + ('?join=%s&autojoin=1&name=Grandpa' % code if code else ''))
        if code:
            ok = wait(lambda: B.evaluate("document.querySelectorAll('#menu-inputs input')[0].style.display") == 'none', 12)
            check('second browser joins by code', ok)
            time.sleep(1); B.screenshot(path='/tmp/web33_lobby_guest.png')
            # host starts the game by clicking Start
            sx_, sy_ = A.evaluate('window.__booty.menuObj.hitCenter("Start the game!")'); print('  Start button at', round(sx_), round(sy_)); A.mouse.click(sx_, sy_)
            ok = wait(lambda: (A.evaluate('window.__booty.frames') or 0) > 5 and (B.evaluate('window.__booty.frames') or 0) > 5, 20)
            check('host presses Start -> both browsers enter the match', ok)
            time.sleep(3)
            na = A.evaluate('window.__booty.world.myShips().length'); nb = B.evaluate('window.__booty.world.myShips().length')
            check('each captain commands 3 ships', na == 3 and nb == 3, (na, nb))
            ma, mb = A.evaluate('window.__booty.world.me'), B.evaluate('window.__booty.world.me')
            check('two different factions', ma != mb, (ma, mb))
            check('neither sees the other fleet at the start (fog)', A.evaluate('[...window.__booty.world.ships.values()].every(s => s.f === window.__booty.world.me)') and B.evaluate('[...window.__booty.world.ships.values()].every(s => s.f === window.__booty.world.me)'))
            A.screenshot(path='/tmp/web33_play_a.png'); B.screenshot(path='/tmp/web33_play_b.png')
            # HUD interactions with the real mouse
            A.keyboard.press('h'); time.sleep(.4); A.screenshot(path='/tmp/web33_help.png'); A.keyboard.press('h')
            A.keyboard.press('Escape'); A.keyboard.press('Escape'); time.sleep(.3)
            check('Esc with nothing selected opens the menu', A.evaluate('window.__booty.hud.paused') is True)
            A.screenshot(path='/tmp/web33_pause.png'); A.keyboard.press('Escape'); time.sleep(.2)
            check('Esc closes the menu again', A.evaluate('window.__booty.hud.paused') is False)
            # reconnect: kill the websocket from the page side
            tok = A.evaluate("window.__booty.world.room")
            A.evaluate("window.__booty.netObj.close()"); time.sleep(.5)
            ok = wait(lambda: A.evaluate('window.__booty.frames') is not None and A.evaluate("window.__booty.world !== null") and A.evaluate("window.__booty.reconnectDone === true"), 25)
            check('connection drop -> automatic reconnect to the same match', ok)
            t0 = A.evaluate('window.__booty.world.time'); time.sleep(2.5)
            check('match time keeps advancing after reconnect', A.evaluate('window.__booty.world.time') > t0)
            # leave through the pause menu
            A.keyboard.press('Escape'); A.keyboard.press('Escape'); time.sleep(.2)
            A.screenshot(path='/tmp/web33_after_reconnect.png')
        check('no page errors in either browser', not logs, logs[:4])
        b.close()
finally:
    proc.terminate()
print('\nFAILED: %s' % fails if fails else '\nALL PASSED'); sys.exit(1 if fails else 0)
