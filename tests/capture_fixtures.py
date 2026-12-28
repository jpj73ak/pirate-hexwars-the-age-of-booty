"""Record a real match from a real server into web/client/fixtures/*.json.  Run:  uv run --with websockets python tests/capture_fixtures.py"""
import os, sys, json, time, subprocess, socket, urllib.request
os.environ.setdefault('BOOTY_CUTSCENE_AT', '-1'); os.environ.setdefault('BOOTY_ANGELS_AT', '-1')
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); sys.path.insert(0, ROOT); sys.path.insert(0, os.path.join(ROOT, 'tests'))
import test_server as ts
OUT = os.path.join(ROOT, 'web', 'client', 'fixtures')
s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close()
proc = subprocess.Popen([sys.executable, os.path.join(ROOT, 'server.py'), '--port', str(port)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    for _ in range(60):
        try: urllib.request.urlopen('http://127.0.0.1:%d/health' % port, timeout=1).read(); break
        except Exception: time.sleep(.2)
    a = ts.Bot(port, 'Ann'); a.pump(.3); a.send({'t': 'create', 'cfg': {'humans': 2, 'ai': 1, 'diff': 0}}); a.pump(2, lambda m: m['t'] == 'lobby')
    code = a.last('lobby')['room']; b = ts.Bot(port, 'Bob'); b.pump(.3); b.send({'t': 'join', 'room': code}); b.pump(1, lambda m: m['t'] == 'lobby')
    a.send({'t': 'start'}); a.pump(3, lambda m: m['t'] == 'joined'); b.pump(1)
    a.pump(4)
    mine = [x['id'] for x in a.last('s')['ships'] if x['f'] == a.faction]
    a.send({'t': 'cmd', 'c': ['smart', mine, [700.0, 700.0]]}); a.pump(20)
    os.makedirs(OUT, exist_ok=True)
    msgs = a.msgs
    json.dump({'meta': {'faction': a.faction, 'note': 'recorded from a live server (Ann, 2 humans + 1 AI)'}, 'messages': msgs}, open(os.path.join(OUT, 'match.json'), 'w'), separators=(',', ':'))
    kinds = {}
    for m in msgs: kinds[m['t']] = kinds.get(m['t'], 0) + 1
    print('recorded', len(msgs), 'messages', kinds, 'bytes', os.path.getsize(os.path.join(OUT, 'match.json')))
    a.close(); b.close()
finally:
    proc.terminate()
