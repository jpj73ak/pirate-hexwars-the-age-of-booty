"""Games-waiting list on the start page: API, privacy, full/started games hidden, click-to-join in a real browser."""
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
base = 'http://127.0.0.1:%d' % port
def games(): return json.loads(urllib.request.urlopen(base + '/games', timeout=3).read())
try:
    for _ in range(60):
        try: urllib.request.urlopen(base + '/health', timeout=1).read(); break
        except Exception: time.sleep(.2)
    check('empty server lists no games', games()['games'] == [])
    r = urllib.request.urlopen(base + '/games', timeout=3); check('/games is JSON and never cached', 'json' in r.headers['Content-Type'] and r.headers['Cache-Control'] == 'no-store')
    try: urllib.request.urlopen(urllib.request.Request(base + '/games', data=b'x', method='POST'), timeout=3); code = 200
    except urllib.error.HTTPError as e: code = e.code
    except Exception: code = 0            # connection dropped without an answer: the websocket library refuses non-GET requests outright
    check('POST to /games is refused', code != 200, code)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('CHROME_BIN', '/usr/bin/chromium'), args=['--no-sandbox'])
        host = b.new_context(viewport={'width': 1280, 'height': 720}).new_page(); host.on('pageerror', lambda e: logs.append(str(e)[:200]))
        host.goto(base + '/?nosw=1&name=Grandma'); time.sleep(1)
        cx, cy = host.evaluate('window.__booty.menuObj.hitCenter("Create a new game")'); host.mouse.click(cx, cy)
        check('host creates a game and it is listed', wait(lambda: len(games()['games']) == 1, 8))
        g = games()['games'][0]; check('entry has host name, seats and settings', g['host'] == 'Grandma' and g['players'] == 1 and g['max'] == 2 and 'room' in g, g)
        code = g['room']
        guest = b.new_context(viewport={'width': 1280, 'height': 720}).new_page(); guest.on('pageerror', lambda e: logs.append(str(e)[:200]))
        guest.goto(base + '/?nosw=1&name=Kid')
        check('guest sees the waiting game on the start page', wait(lambda: guest.evaluate('window.__booty.menuObj.games && window.__booty.menuObj.games.length') == 1, 8))
        guest.screenshot(path='/tmp/games_list.png')
        pos = guest.evaluate('window.__booty.menuObj.hitCenter("Join")')
        check('the list shows a Join button', pos is not None)
        # the code box is empty, so the only Join button belongs to the list row: click it
        guest.mouse.click(pos[0], pos[1])
        check('clicking Join enters that lobby without typing a code', wait(lambda: guest.evaluate('window.__booty.menuObj.lobby && window.__booty.menuObj.lobby.room') == code, 8))
        check('host sees the guest arrive', wait(lambda: host.evaluate('window.__booty.menuObj.lobby.players.length') == 2, 8))
        check('a full game disappears from the list', wait(lambda: games()['games'] == [], 8))
        # privacy: host sets "private" and a new third page does not see it; also a fresh public game is listed after leaving
        host.evaluate('window.__booty.netObj.send({t: "cfg", cfg: {humans: 3}})'); time.sleep(.4)
        check('a game with free seats is listed again', wait(lambda: len(games()['games']) == 1, 5))
        host.evaluate('window.__booty.netObj.send({t: "cfg", cfg: {listed: 0}})')
        check('private game is hidden from the list', wait(lambda: games()['games'] == [], 5))
        spy = b.new_context(viewport={'width': 1280, 'height': 720}).new_page(); spy.goto(base + '/?nosw=1&name=Spy'); time.sleep(4)
        check('a private game is not on a stranger\'s start page', not spy.evaluate('(window.__booty.menuObj.games || []).length'))
        # but the code still works
        spy.fill('#menu-inputs input >> nth=1', code); time.sleep(.3)
        spy.mouse.click(*spy.evaluate('window.__booty.menuObj.hitCenter("Join")'))
        check('the private game can still be joined with its code', wait(lambda: spy.evaluate('window.__booty.menuObj.lobby && window.__booty.menuObj.lobby.room') == code, 8))
        # started games are not listed
        host.evaluate('window.__booty.netObj.send({t: "cfg", cfg: {listed: 1, humans: 3}})'); time.sleep(.3)
        host.evaluate('window.__booty.netObj.send({t: "start"})'); wait(lambda: games()['playing'] == 1, 10)
        check('a started game is not listed, and counts as in progress', games()['games'] == [] and games()['playing'] == 1, games())
        check('no page errors', not logs, logs[:3])
        b.close()
finally:
    proc.terminate()
print('\nFAILED: %s' % fails if fails else '\nALL PASSED'); sys.exit(1 if fails else 0)
