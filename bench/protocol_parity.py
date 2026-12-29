#!/usr/bin/env python3
"""Black-box protocol parity harness: plays a short deterministic session against a game server and
records/normalizes the transcript so the Python server and the Blood server can be compared.

Usage:
  PYTHONPATH=/tmp/wslib python3 bench/protocol_parity.py --record bench/golden/ch1.json
  PYTHONPATH=/tmp/wslib python3 bench/protocol_parity.py --check bench/golden/ch1.json --server-cmd "/tmp/booty-server --port {port}"
  PYTHONPATH=/tmp/wslib python3 bench/protocol_parity.py --server-cmd "..." --chapter ch5 --states 6

The server command must contain {port} (or the port is appended as --port N). The server is started
with cwd = repo root by default; wait for GET /health, then play:
  hello -> create (humans=1, ai=1, chapter) -> start -> collect hi, lobby, welcome, joined and N states.
Normalization: room code, rejoin token and art_seed are replaced with constants.
Wire-equivalence normalizations (both sides follow the JSON data model / protocol semantics):
  - fog.vis / fog.add / lw are sets of cell indexes on the wire (the client builds Sets from them): sorted.
  - JSON numbers are compared numerically (120 and 120.0 are the same JSON number; Python round() emits
    floats where Blood emits integer-valued f64s).
Everything else (key sets, array order of ships/towns/events/objectives, strings, booleans) is exact.
Exit code 0 on match, 1 on mismatch/error.
"""
import argparse, copy, json, os, signal, socket, subprocess, sys, tempfile, time, urllib.request

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
try:
    from websockets.sync.client import connect
except Exception as e:
    print('needs the websockets package (PYTHONPATH=/tmp/wslib):', e, file=sys.stderr); sys.exit(2)

def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p

def start_server(cmd_tpl, port, cwd, env):
    cmd = cmd_tpl.replace('{port}', str(port))
    if '{port}' not in cmd_tpl: cmd += ' --port %d' % port
    return subprocess.Popen(cmd, shell=True, cwd=cwd, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, start_new_session=True)

def wait_health(port, proc, timeout=15):
    t0 = time.time()
    while time.time() - t0 < timeout:
        if proc.poll() is not None:
            out = proc.stdout.read() if proc.stdout else ''
            raise RuntimeError('server exited early (%s): %s' % (proc.returncode, out[-2000:]))
        try:
            with urllib.request.urlopen('http://127.0.0.1:%d/health' % port, timeout=1) as r:
                if json.loads(r.read()).get('ok'): return
        except Exception: time.sleep(.1)
    raise RuntimeError('server did not become healthy')

def recv_json(ws, timeout=4):
    raw = ws.recv(timeout=timeout)
    return json.loads(raw)

def play(port, chapter, states_n, name='Parity'):
    url = 'ws://127.0.0.1:%d/' % port
    out = []
    with connect(url, open_timeout=5, additional_headers={'Origin': 'http://127.0.0.1:%d' % port}) as ws:
        out.append(('hi', recv_json(ws)))
        ws.send(json.dumps({'t': 'hello', 'proto': 1, 'name': name}))
        ws.send(json.dumps({'t': 'create', 'cfg': {'humans': 1, 'ai': 1, 'listed': 1, 'chapter': chapter}}))
        # expect a lobby
        for _ in range(4):
            m = recv_json(ws)
            out.append(('pre-start:' + str(m.get('t')), m))
            if m.get('t') == 'lobby': break
        ws.send(json.dumps({'t': 'start'}))
        got_welcome = got_joined = False; states = 0
        deadline = time.time() + 10
        while time.time() < deadline and not (got_welcome and got_joined and states >= states_n):
            try: m = recv_json(ws, timeout=3)
            except TimeoutError: break
            t = m.get('t')
            if t == 'welcome': got_welcome = True; out.append(('welcome', m))
            elif t == 'joined': got_joined = True; out.append(('joined', m))
            elif t == 's': out.append(('s', m)); states += 1
            elif t in ('over', 'err', 'left'): out.append((t, m))
            # ignore pong / others for determinism
    return out

def normalize(msgs):
    room = None; token = None
    # find room code / token from lobby/joined
    for tag, m in msgs:
        if isinstance(m, dict):
            if m.get('t') == 'lobby' and room is None: room = m.get('room')
            if m.get('t') == 'joined' and token is None: token = m.get('token')
    def norm_obj(o, key=None):
        if isinstance(o, dict):
            r = {}
            for k, v in o.items():
                if k == 'art_seed': r[k] = 0
                elif k == 'token': r[k] = 'TOKEN'
                elif k == 'room': r[k] = 'ROOM'
                elif k == 'seed': r[k] = 0
                elif k == 'ts': r[k] = 0
                elif k in ('vis', 'add') and key == 'fog' and isinstance(v, list): r[k] = sorted(v)
                elif k == 'lw' and isinstance(v, list): r[k] = sorted(v)
                else: r[k] = norm_obj(v, k)
            return r
        if isinstance(o, list): return [norm_obj(x) for x in o]
        if isinstance(o, str):
            if room and len(room) == 4 and o == room: return 'ROOM'
            if token and o == token: return 'TOKEN'
            return o
        return o
    norm = []
    for tag, m in msgs:
        tag = 'pre-start:lobby' if tag.startswith('pre-start:lobby') else tag
        norm.append([tag, norm_obj(m)])
    # keep only the meaningful sequence: hi, create-lobby, welcome, joined, s... (drop possibly repeated lobby)
    keep = []; seen_lobby = False
    for tag, m in norm:
        if tag == 'pre-start:lobby':
            if seen_lobby: continue
            seen_lobby = True
        keep.append([tag, m])
    return keep

def _num(x): return isinstance(x, (int, float)) and not isinstance(x, bool)

def diff(a, b, path=''):
    # JSON numbers: 120 and 120.0 are the same value on the wire (JS JSON.parse / Python json both yield one number type in JS).
    if _num(a) and _num(b):
        return [] if abs(a - b) <= 1e-9 else ['%s: %r != %r' % (path, a, b)]
    if type(a) is not type(b): return ['%s: type %s != %s (%r vs %r)' % (path, type(a).__name__, type(b).__name__, a, b)]
    if isinstance(a, dict):
        out = []
        for k in sorted(set(a) | set(b)):
            if k not in a: out.append('%s.%s: missing in first' % (path, k))
            elif k not in b: out.append('%s.%s: missing in second' % (path, k))
            else: out.extend(diff(a[k], b[k], '%s.%s' % (path, k)))
            if len(out) > 40: break
        return out
    if isinstance(a, list):
        out = []
        if len(a) != len(b): out.append('%s: len %d != %d' % (path, len(a), len(b)))
        for i in range(min(len(a), len(b))):
            out.extend(diff(a[i], b[i], '%s[%d]' % (path, i)))
            if len(out) > 40: break
        return out
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        if abs(a - b) > 1e-9: return ['%s: %r != %r' % (path, a, b)]
        return []
    return [] if a == b else ['%s: %r != %r' % (path, a, b)]

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--server-cmd', default=sys.executable + ' ' + os.path.join(ROOT, 'server.py') + ' --port {port}')
    ap.add_argument('--cwd', default=ROOT)
    ap.add_argument('--chapter', default='ch1')
    ap.add_argument('--states', type=int, default=4)
    ap.add_argument('--record', default=None)
    ap.add_argument('--check', default=None)
    ap.add_argument('--port', type=int, default=0)
    a = ap.parse_args()
    port = a.port or free_port()
    env = dict(os.environ); env.setdefault('PYTHONPATH', '/tmp/wslib')
    proc = start_server(a.server_cmd, port, a.cwd, env)
    try:
        wait_health(port, proc)
        msgs = normalize(play(port, a.chapter, a.states))
    finally:
        try:
            os.killpg(proc.pid, signal.SIGTERM); proc.wait(5)
        except Exception:
            try: os.killpg(proc.pid, signal.SIGKILL)
            except Exception: pass
            try: proc.wait(2)
            except Exception: pass
        try:
            if proc.stdout: proc.stdout.close()
        except Exception: pass
    if a.record:
        os.makedirs(os.path.dirname(os.path.abspath(a.record)), exist_ok=True)
        with open(a.record, 'w') as fh: json.dump(msgs, fh, indent=1, sort_keys=True); fh.write('\n')
        print('recorded %d messages -> %s' % (len(msgs), a.record))
    if a.check:
        with open(a.check) as fh: expected = json.load(fh)
        d = diff(expected, msgs)
        if d:
            print('MISMATCH (%d differences, first %d):' % (len(d), min(len(d), 25)))
            for line in d[:25]: print(' ', line)
            sys.exit(1)
        print('MATCH (%d messages, chapter %s)' % (len(msgs), a.chapter))
    if not a.record and not a.check:
        print(json.dumps(msgs, sort_keys=True)[:2000])

if __name__ == '__main__':
    main()
