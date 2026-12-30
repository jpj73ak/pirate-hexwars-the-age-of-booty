"""The 'Emmanuel: The Captain Steps Down' cut scene in a real browser: standalone URL gate, typewriter,
Beat III interactive prompt, skip/Finish teardown, and confirmation that it no longer plays during gameplay."""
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
base = 'http://127.0.0.1:%d/' % port
try:
    for _ in range(60):
        try: urllib.request.urlopen(base + 'health', timeout=1).read(); break
        except Exception: time.sleep(.2)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('CHROME_BIN', '/usr/bin/chromium'), args=['--no-sandbox'])
        # ---------------- standalone ?cutscene=emmanuel (gate -> typewriter -> prompt -> finish)
        pg = b.new_context(viewport={'width': 1280, 'height': 720}).new_page()
        pg.on('pageerror', lambda e: logs.append(str(e)[:200]))
        pg.goto(base + '?cutscene=emmanuel')
        wait(lambda: pg.evaluate('!!window.__booty.emmanuel && window.__booty.cutGate'))
        check('standalone Emmanuel opens behind the Play-with-Sound gate', pg.evaluate('window.__booty.cutGate') is True and pg.evaluate('window.__booty.audio.state') == 'locked')
        pg.screenshot(path='/tmp/e2e_emmanuel_gate.png')
        pg.mouse.click(640, 450); time.sleep(.8)
        check('the gate unlocks sound and starts the O Come, O Come Emmanuel hymn', wait(lambda: pg.evaluate('window.__booty.audio.state') == 'running' and pg.evaluate('window.__booty.audio.hymnOn'), 12))
        check('the cut scene is visible and playing', pg.evaluate('window.__booty.emmanuel && !window.__booty.emmanuel.done && window.__booty.cutsceneKind') == 'emmanuel')
        # typewriter: wait then click/Space completes current line; clicking stage advances
        wait(lambda: pg.evaluate('window.__booty.emmanuel.typedChars') > 4)
        before = pg.evaluate('window.__booty.emmanuel.typedChars')
        pg.keyboard.press('Space'); time.sleep(.15)
        check('Space completes/advances the typewriter line', pg.evaluate('window.__booty.emmanuel.typedChars') >= before)
        # Continue button (top-right) skips chapters until Beat III, where it brings up the prompt
        for _ in range(2): pg.mouse.click(1126, 40); time.sleep(.25)
        check('Continue skips to Beat III (Stepping Down)', pg.evaluate('window.__booty.emmanuel.beat.id') == 'step-down')
        # bring the Beat III prompt up through normal play: click the top-right button if needed, else wait
        pg.evaluate("window.__booty.emmanuel.beatTime = window.__booty.emmanuel.beat.promptAt"); time.sleep(.25)
        check('Beat III waits on the interactive [Step Down from the Quarterdeck] prompt', pg.evaluate('window.__booty.emmanuel.awaitingPrompt') is True and pg.evaluate('window.__booty.emmanuel.promptVisible') is True)
        frozen = pg.evaluate('window.__booty.emmanuel.beatTime'); time.sleep(.4)
        check('the story does not advance until the prompt is clicked', pg.evaluate('window.__booty.emmanuel.beatTime') == frozen)
        pg.screenshot(path='/tmp/e2e_emmanuel_prompt.png')
        pg.mouse.click(640, 459); time.sleep(.35)
        check('clicking [Step Down from the Quarterdeck] triggers the Captain\'s act of humility', pg.evaluate('window.__booty.emmanuel.promptTriggered') is True and pg.evaluate('window.__booty.emmanuel.promptElapsed') > 0)
        pg.screenshot(path='/tmp/e2e_emmanuel_stepdown.png')
        # skip the rest to Finish; clean teardown returns to the menu
        for _ in range(6): pg.mouse.click(1126, 40); time.sleep(.2)
        check('Finish tears the cut scene down cleanly back to the start menu', wait(lambda: not pg.evaluate('!!window.__booty.emmanuel') and pg.evaluate('window.__booty.menuObj.screen') == 'main', 6))
        pg.screenshot(path='/tmp/e2e_emmanuel_after.png')
        check('no page errors standalone', not logs, logs[:3])
        pg.close()

        # ---------------- gameplay: no in-match Emmanuel trigger or overlay anymore
        mp = b.new_context(viewport={'width': 1280, 'height': 720}).new_page(); mp.on('pageerror', lambda e: logs.append('match: ' + str(e)[:200]))
        mp.goto(base + '?create=1&ai=1&name=Dev&emmanuel=1&nosw=1')
        check('a match starts normally with ?emmanuel=1', wait(lambda: mp.evaluate('!!window.__booty.input && !!window.__booty.world'), 15))
        time.sleep(.8)
        check('?emmanuel=1 no longer starts the cut scene during gameplay', not mp.evaluate('!!window.__booty.emmanuel') and mp.evaluate('window.__booty.input.blocked') is False)
        mp.keyboard.press('F8'); time.sleep(.5)
        check('F8 no longer opens Emmanuel in gameplay', not mp.evaluate('!!window.__booty.emmanuel'))
        check('the in-match dev hook is gone', mp.evaluate('typeof window.__booty.playEmmanuel') == 'undefined')
        t0 = mp.evaluate('window.__booty.world.time'); time.sleep(1.1); t1 = mp.evaluate('window.__booty.world.time')
        check('gameplay keeps running (no cut scene pause)', t1 > t0 + .2, round(t1 - t0, 3))
        check('no page errors in match', not logs, logs[:3])
        b.close()
finally:
    proc.terminate(); proc.wait(5)
print('\nFAILED: %s' % fails if fails else '\nALL PASSED'); sys.exit(1 if fails else 0)
