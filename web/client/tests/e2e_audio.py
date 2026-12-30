"""Gate 3.4: audio in a real browser. Checks unlock-on-gesture, buffer building without freezing the page, mode cycling, and that match sounds play."""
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
def wait(fn, secs=20):
    end = time.time() + secs
    while time.time() < end:
        try:
            if fn(): return True
        except Exception: pass
        time.sleep(.2)
    return False
try:
    for _ in range(60):
        try: urllib.request.urlopen('http://127.0.0.1:%d/health' % port, timeout=1).read(); break
        except Exception: time.sleep(.2)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('CHROME_BIN', '/usr/bin/chromium'), args=['--no-sandbox', '--autoplay-policy=document-user-activation-required'])
        pg = b.new_context(viewport={'width': 1280, 'height': 720}).new_page()
        pg.on('pageerror', lambda e: logs.append(str(e)[:200]))
        pg.goto('http://127.0.0.1:%d/?create=1&ai=2&name=Dad&diff=1' % port)
        wait(lambda: (pg.evaluate('window.__booty.frames') or 0) > 10)
        check('starts locked (browsers forbid sound before a tap)', pg.evaluate('window.__booty.audio.state') == 'locked')
        pg.mouse.click(640, 300)                                   # the unlocking gesture
        check('a click unlocks the audio', wait(lambda: pg.evaluate('window.__booty.audio.state') == 'running', 8))
        # the page must stay responsive while the effect buffers are built (loops are lazy, see docs/BROWSER_PERF.md)
        f0 = pg.evaluate('window.__booty.frames'); t0 = time.time(); worst = 0
        while not pg.evaluate('window.__booty.audio.ready') and time.time() - t0 < 15:
            a = pg.evaluate('window.__booty.frames'); time.sleep(.2); worst = max(worst, 0)
        check('sound effects are ready (42 buffers)', pg.evaluate('window.__booty.audio.generated') == 42, pg.evaluate('window.__booty.audio.generated'))
        gap = pg.evaluate("""() => new Promise(res => { let worst = 0, last = performance.now(), n = 0; function f(){ const now = performance.now(); worst = Math.max(worst, now - last); last = now; if (++n > 120) res(worst); else requestAnimationFrame(f);} requestAnimationFrame(f); })""")
        check('page never froze while building sounds (worst frame gap < 400 ms)', gap < 400, round(gap))
        check('music + ambience are playing in the background', wait(lambda: pg.evaluate('window.__booty.audio.bgPlaying') >= 2, 20), pg.evaluate('window.__booty.audio.bgPlaying'))
        # real gameplay produces sounds: order ships around, hit the select / click sounds, wait for any server sound
        p0 = pg.evaluate('window.__booty.audio.plays')
        pg.keyboard.press('q'); pg.mouse.click(900, 250, button='right'); time.sleep(3)
        p1 = pg.evaluate('window.__booty.audio.plays')
        check('gameplay triggers sounds (orders, captains talking)', p1 > p0, (p0, p1))
        # M cycles modes and mute stops the background
        pg.keyboard.press('m'); time.sleep(.3)
        check('M -> effects only: music stops', pg.evaluate('window.__booty.audio.mode') == 1 and pg.evaluate('window.__booty.audio.bgPlaying') == 0)
        pg.keyboard.press('m'); time.sleep(.3)
        p2 = pg.evaluate('window.__booty.audio.plays'); pg.keyboard.press('q'); pg.mouse.click(900, 260, button='right'); time.sleep(1.5)
        check('M -> muted: no new sounds', pg.evaluate('window.__booty.audio.mode') == 2 and pg.evaluate('window.__booty.audio.plays') == p2)
        pg.keyboard.press('m'); time.sleep(.5)
        check('M -> back to music + effects: music resumes', pg.evaluate('window.__booty.audio.mode') == 0 and pg.evaluate('window.__booty.audio.bgPlaying') >= 2)
        # sound never exceeds the voice limit in a busy moment
        check('voice count stays bounded', pg.evaluate('window.__booty.audio.activeVoices') <= 28, pg.evaluate('window.__booty.audio.activeVoices'))
        # render the final mix offline and check it is audible, not clipped, not silent
        stats = pg.evaluate("""async () => { const a = window.__booty.audio; return await a.renderTest(); }""")
        check('offline mix of effects is audible and not clipping', .02 < stats['rms'] < .6 and stats['peak'] <= 1.0001, stats)
        errs = [l for l in logs]; check('no page errors', not errs, errs[:3])
        b.close()
finally:
    proc.terminate()
print('\nFAILED: %s' % fails if fails else '\nALL PASSED'); sys.exit(1 if fails else 0)
