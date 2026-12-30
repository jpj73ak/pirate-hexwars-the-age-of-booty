#!/usr/bin/env python3
# /// script
# requires-python = ">=3.9"
# dependencies = ["websockets>=13"]
# ///
"""Pirate Hexwars: The Age of Booty game server.  Authoritative: it runs the real rules (booty/sim.py) and sends each player only what their team can see.

    uv run server.py                          # listens on 127.0.0.1:8770 (put a TLS proxy such as Caddy in front for the internet)
    uv run server.py --host 0.0.0.0 --port 8770
    uv run server.py --debug                  # verbose log

Needs no pygame, no display. Health check:  GET /health  ->  {"ok": true, "rooms": N, "players": M}
"""
import asyncio, signal, argparse, json, logging, os, random, re, secrets, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from websockets.asyncio.server import serve
from websockets.datastructures import Headers
from websockets.http11 import Response
from websockets.exceptions import ConnectionClosed
from booty.core import DEFAULT_CFG, MAX_PLAYERS
from booty.sim import World
from booty.campaign import CHAPTERS, catalog as campaign_catalog
from booty import net, __version__
LOBBY_CFG_KEYS = ('humans', 'ai', 'allies', 'aiteam', 'diff', 'listed', 'chat', 'shipcls', 'ammo', 'weather', 'wind', 'chapter', 'seed', 'kraken')

log = logging.getLogger('booty.server')
SIM_HZ = 30
SEND_EVERY = 2                  # send a state to each player every 2nd sim tick (15 Hz)
MAX_ROOMS = 40
MAX_CONN_PER_IP = int(os.environ.get('BOOTY_MAX_PER_IP', '8'))     # connections allowed per visitor address (raise it if a proxy hides the real addresses)
CMD_RATE = 60                   # commands per second per connection (burst 2x)
RECONNECT_GRACE = 90.0          # seconds a dropped player's seat is held before the computer takes over
EMPTY_ROOM_TTL = 120.0
IDLE_LOBBY_TTL = 1800.0
ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'   # no I/O to avoid confusion when read aloud
NAME_OK = set('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 _-.\'')


def clean_name(n, fallback):
    if not isinstance(n, str): return fallback
    n = ''.join(ch for ch in n if ch in NAME_OK).strip()[:16]
    return n or fallback

def clean_cfg(c):
    """Lobby settings from an untrusted client: only known keys, only valid ranges."""
    out = {}
    if not isinstance(c, dict): return out
    def iv(k, lo, hi):
        v = c.get(k)
        if isinstance(v, int) and not isinstance(v, bool) and lo <= v <= hi: out[k] = v
    iv('humans', 1, MAX_PLAYERS); iv('ai', 0, MAX_PLAYERS - 1); iv('allies', 0, 1); iv('aiteam', 0, 1); iv('diff', 0, 2); iv('listed', 0, 1); iv('chat', 0, 2); iv('shipcls', 0, 1); iv('ammo', 0, 1)
    iv('weather', 0, 1); iv('wind', 0, 1); iv('seed', 0, (1 << 30) - 1); iv('kraken', 0, 1)
    ch = c.get('chapter')
    if isinstance(ch, str) and (ch == '' or ch in CHAPTERS): out['chapter'] = ch
    return out


MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
        '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
        '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json', '.wasm': 'application/wasm'}
MAX_STATIC = 8 * 1024 * 1024
HASHED = re.compile(r'-[A-Za-z0-9_-]{8,}\.(js|css|woff2|png|svg)$')     # Vite names built files like index-AbC123xyz.js
# Content-Security-Policy: scripts only from this site; connections only to this site (+ its websocket); no framing; no plugins.
CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; "
       "connect-src 'self' ws: wss:; font-src 'self'; worker-src 'self' blob:; manifest-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
SEC_HEADERS = [('Content-Security-Policy', CSP), ('X-Content-Type-Options', 'nosniff'), ('Referrer-Policy', 'no-referrer'),
               ('X-Frame-Options', 'DENY'), ('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()'), ('Cross-Origin-Opener-Policy', 'same-origin')]

def safe_static(root, url_path):
    """Map a request path to a file INSIDE root, or return None. Rejects traversal, encoded tricks, dotfiles, symlink escapes, odd names."""
    from urllib.parse import unquote, urlsplit
    if root is None: return None
    try: raw = urlsplit(url_path).path
    except ValueError: return None
    if '\x00' in raw or '\\' in raw: return None
    try: path = unquote(raw, errors='strict')
    except UnicodeDecodeError: return None
    if '\x00' in path or '\\' in path or not path.startswith('/'): return None
    parts = [p for p in path.split('/') if p != '']
    if any(p in ('.', '..') or p.startswith('.') or len(p) > 120 or not all(31 < ord(c) < 127 for c in p) for p in parts): return None
    rel = os.path.join(*parts) if parts else 'index.html'
    full = os.path.realpath(os.path.join(root, rel))
    root_real = os.path.realpath(root)
    if full != root_real and not full.startswith(root_real + os.sep): return None          # symlink or any other escape
    if os.path.isdir(full): full = os.path.join(full, 'index.html')
    if not os.path.isfile(full) or not (os.path.realpath(full) + os.sep).startswith(root_real + os.sep): return None
    return full


class Player:
    def __init__(self, ws, name, ip):
        self.ws, self.name, self.ip = ws, name, ip
        self.token = secrets.token_urlsafe(12)
        self.room = None; self.slot = None; self.faction = None; self.cs = None
        self.tokens = CMD_RATE * 2.0; self.tok_t = time.monotonic()
        self.dropped_at = None; self.last_seen = time.monotonic(); self.closed = False
        self.out = asyncio.Queue(maxsize=64)

    def allow(self):
        now = time.monotonic(); self.tokens = min(CMD_RATE * 2.0, self.tokens + (now - self.tok_t) * CMD_RATE); self.tok_t = now
        if self.tokens < 1: return False
        self.tokens -= 1; return True

    def send(self, obj):
        """Queue a message. If a client is too slow to keep up we drop its oldest state updates, never block the game."""
        if self.closed: return
        try:
            self.out.put_nowait(net.dumps(obj))
        except asyncio.QueueFull:
            try: self.out.get_nowait()
            except asyncio.QueueEmpty: pass
            try: self.out.put_nowait(net.dumps(obj))
            except asyncio.QueueFull: pass


class Room:
    def __init__(self, code, host):
        self.code = code; self.players = [host]; self.host = host
        self.cfg = dict(DEFAULT_CFG); self.cfg.update(humans=2, ai=1, allies=0, diff=0, listed=1)      # listed: shown on the start page's "games waiting" list
        self.world = None; self.state = 'lobby'; self.task = None
        self.created = time.monotonic(); self.empty_since = None; self.tick_n = 0
        self.stat = {'ticks': 0, 'slow': 0, 'max_ms': 0.0}

    def lobby_msg(self, p):
        return {'t': 'lobby', 'room': self.code, 'cfg': {k: self.cfg.get(k, ('' if k == 'chapter' else 0)) for k in LOBBY_CFG_KEYS},
                'players': [pl.name for pl in self.players], 'host': self.players.index(self.host) if self.host in self.players else 0,
                'you': self.players.index(p) if p in self.players else -1, 'state': self.state, 'need': self.cfg['humans']}

    def broadcast_lobby(self):
        for p in self.players: p.send(self.lobby_msg(p))


class Server:
    def __init__(self, web_dir=None, origins=None):
        self.rooms = {}; self.conns = {}; self.ip_count = {}; self.t0 = time.monotonic(); self.games_started = 0
        self.web_dir = web_dir; self.origins = [o.rstrip('/').lower() for o in (origins or [])]
        self.file_cache = {}

    # ---------------------------------------------------------------- housekeeping
    def new_code(self):
        for _ in range(200):
            c = ''.join(random.SystemRandom().choice(ALPHABET) for _ in range(4))
            if c not in self.rooms: return c
        raise RuntimeError('no free room codes')

    def health(self):
        return {'ok': True, 'version': __version__, 'rooms': len(self.rooms), 'players': sum(len(r.players) for r in self.rooms.values()),
                'playing': sum(1 for r in self.rooms.values() if r.state == 'play'), 'uptime_s': int(time.monotonic() - self.t0), 'games_started': self.games_started}

    def games(self):
        """Games that are waiting for captains and are not private. Public by design: it is what the start page shows."""
        out = []
        for r in sorted(self.rooms.values(), key=lambda r: r.created):
            if r.state == 'lobby' and r.players and r.cfg.get('listed', 1) and len(r.players) < r.cfg['humans']:
                out.append({'room': r.code, 'host': r.host.name, 'players': len(r.players), 'max': r.cfg['humans'], 'ai': r.cfg['ai'], 'diff': r.cfg['diff'], 'allies': r.cfg['allies']})
        return {'games': out[:12], 'playing': sum(1 for r in self.rooms.values() if r.state == 'play')}

    def reply(self, status, reason, body, ctype, extra=None, head=False):
        hdr = [('Content-Type', ctype), ('Content-Length', str(len(body)))] + SEC_HEADERS + (extra or [])
        return Response(status, reason, Headers(hdr), b'' if head else body)

    def origin_ok(self, request):
        """WebSocket handshakes from a web page carry an Origin header. If the owner listed allowed origins, only those may connect.
        Non-browser clients send no Origin and are allowed (a browser always sends one, so this blocks other websites, not scripts)."""
        origin = request.headers.get('Origin')
        if not self.origins or origin is None: return True
        return origin.rstrip('/').lower() in self.origins

    def http(self, conn, request):
        """Plain HTTP: /health for monitors, the web client's files if --web-dir is set, and a friendly note otherwise."""
        path = request.path
        is_ws = request.headers.get('Upgrade', '').lower() == 'websocket'
        if is_ws:
            if not self.origin_ok(request):
                log.warning('refused websocket from origin %s', request.headers.get('Origin'))
                return self.reply(403, 'Forbidden', b'Origin not allowed\n', 'text/plain')
            return None
        route = path.split('?', 1)[0]
        if route == '/health':
            return self.reply(200, 'OK', json.dumps(self.health()).encode(), 'application/json', [('Cache-Control', 'no-store')])
        method = getattr(request, 'method', 'GET')
        if route == '/campaign':
            if method not in ('GET', 'HEAD'): return self.reply(405, 'Method Not Allowed', b'Method not allowed\n', 'text/plain', [('Allow', 'GET, HEAD')])
            return self.reply(200, 'OK', json.dumps({'chapters': campaign_catalog()}).encode(), 'application/json', [('Cache-Control', 'no-store')], head=(method == 'HEAD'))
        if route == '/games':
            if method not in ('GET', 'HEAD'): return self.reply(405, 'Method Not Allowed', b'Method not allowed\n', 'text/plain', [('Allow', 'GET, HEAD')])
            return self.reply(200, 'OK', json.dumps(self.games()).encode(), 'application/json', [('Cache-Control', 'no-store')], head=(method == 'HEAD'))
        if self.web_dir:
            if method not in ('GET', 'HEAD'):
                return self.reply(405, 'Method Not Allowed', b'Method not allowed\n', 'text/plain', [('Allow', 'GET, HEAD')])
            full = safe_static(self.web_dir, route)
            if full is None:
                return self.reply(404, 'Not Found', b'Not found\n', 'text/plain')
            try:
                st = os.stat(full)
                if st.st_size > MAX_STATIC: return self.reply(404, 'Not Found', b'Not found\n', 'text/plain')
                key = (full, st.st_mtime_ns, st.st_size); data = self.file_cache.get(key)
                if data is None:
                    with open(full, 'rb') as fh: data = fh.read()
                    if len(self.file_cache) > 64: self.file_cache.clear()
                    self.file_cache[key] = data
            except OSError:
                return self.reply(404, 'Not Found', b'Not found\n', 'text/plain')
            ctype = MIME.get(os.path.splitext(full)[1].lower()) or 'application/octet-stream'
            cache = 'public, max-age=31536000, immutable' if HASHED.search(os.path.basename(full)) else 'no-cache'
            return self.reply(200, 'OK', data, ctype, [('Cache-Control', cache)], head=(method == 'HEAD'))
        body = b'Pirate Hexwars: The Age of Booty game server is running. Use the game client to connect.\n'
        return self.reply(200, 'OK', body, 'text/plain; charset=utf-8')

    # ---------------------------------------------------------------- connection lifecycle
    async def handler(self, ws):
        ip = 'unknown'
        try:
            ip = (ws.request.headers.get('X-Forwarded-For') or ws.remote_address[0]).split(',')[0].strip()
        except Exception: pass
        if self.ip_count.get(ip, 0) >= MAX_CONN_PER_IP:
            await ws.close(1013, 'too many connections'); return
        self.ip_count[ip] = self.ip_count.get(ip, 0) + 1
        p = Player(ws, 'Captain', ip); self.conns[id(ws)] = p
        writer = asyncio.create_task(self.writer(p))
        try:
            p.send({'t': 'hi', 'proto': net.PROTO, 'version': __version__})
            async for raw in ws:
                p.last_seen = time.monotonic()
                if isinstance(raw, bytes) or len(raw) > net.MAX_MSG: await ws.close(1009, 'bad message'); break
                try: msg = json.loads(raw)
                except ValueError: continue
                if not isinstance(msg, dict): continue
                await self.on_message(p, msg)
        except ConnectionClosed:
            pass
        except Exception:
            log.exception('handler error for %s', ip)
        finally:
            p.closed = True; writer.cancel()
            self.conns.pop(id(ws), None); self.ip_count[ip] = max(0, self.ip_count.get(ip, 1) - 1)
            self.on_disconnect(p)

    async def writer(self, p):
        try:
            while True:
                data = await p.out.get()
                await p.ws.send(data)
        except (asyncio.CancelledError, ConnectionClosed):
            pass
        except Exception:
            log.debug('writer ended', exc_info=True)

    def on_disconnect(self, p):
        r = p.room
        if r is None: return
        if r.state == 'lobby':
            self.remove_from_room(p)
        elif r.state == 'play' and p.faction is not None:
            p.dropped_at = time.monotonic()
            log.info('room %s: %s dropped (seat held %ds)', r.code, p.name, RECONNECT_GRACE)
            if r.world: r.world.log('%s lost connection - the fleet will wait a moment' % p.name, (255, 200, 140))

    def remove_from_room(self, p):
        r = p.room
        if r is None: return
        if p in r.players: r.players.remove(p)
        p.room = None
        if not r.players:
            if r.state != 'play': self.rooms.pop(r.code, None)
            return
        if r.host is p: r.host = r.players[0]
        if r.state == 'lobby': r.broadcast_lobby()

    # ---------------------------------------------------------------- messages
    async def on_message(self, p, m):
        t = m.get('t')
        if t == 'ping':
            p.send({'t': 'pong', 'c': m.get('c')}); return
        if t == 'cmd':
            r = p.room
            if r is None or r.state != 'play' or r.world is None or p.faction is None: return
            if not p.allow(): return
            cmd = net.sanitize(p.faction, m.get('c'))
            if cmd is not None: r.world.apply(cmd)
            return
        if not p.allow(): return
        if t == 'hello':
            if m.get('proto') != net.PROTO:
                p.send({'t': 'err', 'msg': 'Your game version is different from the server. Please update the game.'}); return
            p.name = clean_name(m.get('name'), 'Captain'); return
        if t == 'create':
            if p.room: self.remove_from_room(p)
            if len(self.rooms) >= MAX_ROOMS: p.send({'t': 'err', 'msg': 'The server is full right now. Try again in a few minutes.'}); return
            r = Room(self.new_code(), p); self.rooms[r.code] = r; p.room = r
            r.cfg.update(clean_cfg(m.get('cfg'))); self.fix_cfg(r); r.broadcast_lobby()
            log.info('room %s created by %s', r.code, p.name); return
        if t == 'join':
            code = str(m.get('room', '')).upper().strip()[:4]; r = self.rooms.get(code)
            if r is None: p.send({'t': 'err', 'msg': 'No game with code %s. Check the code and try again.' % code}); return
            if r.state != 'lobby': p.send({'t': 'err', 'msg': 'That game has already started.'}); return
            if len(r.players) >= r.cfg['humans']: p.send({'t': 'err', 'msg': 'That game is full.'}); return
            if p.room: self.remove_from_room(p)
            r.players.append(p); p.room = r; r.broadcast_lobby(); log.info('room %s: %s joined', r.code, p.name); return
        if t == 'rejoin':
            code = str(m.get('room', '')).upper().strip()[:4]; r = self.rooms.get(code)
            tok = m.get('token')
            old = next((x for x in (r.players if r else []) if x.token == tok and x.dropped_at is not None), None)
            if old is None: p.send({'t': 'err', 'msg': 'Could not rejoin that game (too long ago?).'}); return
            self.adopt(old, p); return
        if t == 'cfg':
            r = p.room
            if r and r.host is p and r.state == 'lobby':
                r.cfg.update(clean_cfg(m.get('cfg'))); self.fix_cfg(r)
                while len(r.players) > r.cfg['humans']:
                    x = r.players.pop(); x.room = None; x.send({'t': 'err', 'msg': 'The host reduced the number of captains.'}); x.send({'t': 'left'})
                r.broadcast_lobby()
            return
        if t == 'start':
            r = p.room
            if r and r.host is p and r.state == 'lobby':
                if len(r.players) < 1: return
                r.cfg['humans'] = len(r.players)                     # start with whoever is here; the rest of the seats become computer fleets
                self.fix_cfg(r); self.start(r)
            return
        if t == 'leave':
            if p.room:
                if p.room.state == 'play': self.drop_seat(p)
                else: self.remove_from_room(p)
            p.send({'t': 'left'}); return

    def fix_cfg(self, r):
        c = r.cfg; ch = CHAPTERS.get(c.get('chapter') or '')
        if ch:
            # campaign chapter: rules come from the story (co-op up to 6 captains; the rest of the seats are computer fleets)
            c['ai'] = ch.get('ai', 1); c['diff'] = ch.get('diff', 1); c['weather'] = ch.get('weather', 0); c['wind'] = ch.get('wind', 0)
            c['shipcls'] = ch.get('shipcls', 1); c['ammo'] = ch.get('ammo', 1); c['kraken'] = ch.get('kraken', 0)
            c['allies'] = 0; c['aiteam'] = 0; c['humans'] = max(1, min(c['humans'], 6, MAX_PLAYERS - c['ai'])); c['seed'] = 0
            return
        c['humans'] = max(1, min(MAX_PLAYERS, c['humans'])); c['ai'] = max(1 if c['humans'] == 1 else 0, min(c['ai'], MAX_PLAYERS - c['humans']))
        if c['humans'] + c['ai'] < 2: c['ai'] = 1

    def adopt(self, old, p):
        """A returning player takes over a held seat."""
        r = old.room; p.name = old.name; p.token = old.token; p.room = r; p.slot = old.slot; p.faction = old.faction
        r.players[r.players.index(old)] = p
        if r.host is old: r.host = p
        p.cs = net.ConnState(r.world, p.faction); old.dropped_at = None; old.room = None
        p.send(net.build_welcome(r.world, p.faction, {i: q.name for i, q in enumerate(r.players)}, r.code))
        p.send({'t': 'joined', 'token': p.token, 'room': r.code, 'slot': p.slot, 'faction': p.faction})
        r.world.log('%s is back' % p.name, (170, 240, 160)); log.info('room %s: %s rejoined', r.code, p.name)

    def drop_seat(self, p):
        r = p.room
        if r and r.world and p.faction is not None:
            r.world.hand_to_ai(p.faction)
        if r and p in r.players: p.room = None; p.faction = None

    # ---------------------------------------------------------------- games
    def start(self, r):
        chap = CHAPTERS.get(r.cfg.get('chapter') or '')
        seed = None if chap else (r.cfg.get('seed') or random.SystemRandom().randrange(1 << 30))
        r.world = World(r.cfg, seed=seed, scenario=chap); r.state = 'play'; self.games_started += 1
        names = {}
        for i, pl in enumerate(r.players):
            pl.slot = i; pl.faction = r.world.human_f[i]; names[pl.faction] = pl.name
        for pl in r.players:
            pl.cs = net.ConnState(r.world, pl.faction)
            pl.send(net.build_welcome(r.world, pl.faction, names, r.code))
            pl.send({'t': 'joined', 'token': pl.token, 'room': r.code, 'slot': pl.slot, 'faction': pl.faction})
        for f in r.world.human_f[len(r.players):]: r.world.hand_to_ai(f)
        r.task = asyncio.create_task(self.run_room(r)); log.info('room %s: game started (%s) seed=%d', r.code, r.cfg, r.world.seed)

    async def run_room(self, r):
        w = r.world; dt = 1.0 / SIM_HZ; nxt = time.monotonic(); n = 0; carry = []
        try:
            while True:
                t0 = time.monotonic()
                w.update(dt); n += 1; r.stat['ticks'] += 1
                now = time.monotonic()
                for p in list(r.players):                                   # seats of players that never came back
                    if p.dropped_at is not None and now - p.dropped_at > RECONNECT_GRACE:
                        w.hand_to_ai(p.faction); p.dropped_at = None; r.players.remove(p); p.room = None
                carry.extend(w.pop_events())
                if n % SEND_EVERY == 0:
                    events, carry = carry, []
                    for p in r.players:
                        if p.dropped_at is None and not p.closed and p.cs is not None:
                            try: p.send(net.build_state(w, p.cs, events))
                            except Exception: log.exception('build_state failed')
                    if w.winner is not None:
                        if not hasattr(r, 'over_at'): r.over_at = now
                        if now - r.over_at > 45: break
                elif w.winner is not None and not hasattr(r, 'over_at'): r.over_at = now
                humans_here = any(p.dropped_at is None and not p.closed for p in r.players)
                if not humans_here:
                    r.empty_since = r.empty_since or now
                    if now - r.empty_since > EMPTY_ROOM_TTL: break
                else: r.empty_since = None
                took = (time.monotonic() - t0) * 1000.0; r.stat['max_ms'] = max(r.stat['max_ms'], took)
                if took > 1000.0 / SIM_HZ: r.stat['slow'] += 1
                nxt += dt; delay = nxt - time.monotonic()
                if delay < -0.5: nxt = time.monotonic()                      # fell far behind: don't try to catch up in a burst
                await asyncio.sleep(max(0.0, delay))
        except asyncio.CancelledError:
            pass
        except Exception:
            log.exception('room %s crashed', r.code)
        finally:
            for p in list(r.players):
                p.send({'t': 'over', 'reason': 'finished'}); p.room = None
            self.rooms.pop(r.code, None); log.info('room %s closed (ticks=%d slow=%d max=%.1fms)', r.code, r.stat['ticks'], r.stat['slow'], r.stat['max_ms'])

    async def janitor(self):
        while True:
            await asyncio.sleep(30)
            now = time.monotonic()
            for code, r in list(self.rooms.items()):
                if r.state == 'lobby' and now - r.created > IDLE_LOBBY_TTL:
                    for p in list(r.players): p.send({'t': 'err', 'msg': 'This lobby timed out.'}); p.send({'t': 'left'}); p.room = None
                    self.rooms.pop(code, None)


async def main_async(host, port, web_dir=None, origins=None):
    srv = Server(web_dir, origins)
    async with serve(srv.handler, host, port, max_size=net.MAX_MSG, process_request=srv.http, ping_interval=20, ping_timeout=25, max_queue=8):
        log.info('Pirate Hexwars: The Age of Booty server %s listening on ws://%s:%d  (health: http://%s:%d/health)%s', __version__, host, port, host, port, ('  web client: %s' % web_dir) if web_dir else '')
        asyncio.create_task(srv.janitor())
        stop = asyncio.Event(); loop = asyncio.get_running_loop()
        for sig in (signal.SIGTERM, signal.SIGINT):                      # as PID 1 in a container Python ignores SIGTERM unless told otherwise
            try: loop.add_signal_handler(sig, stop.set)
            except (NotImplementedError, RuntimeError): pass             # Windows
        await stop.wait()
        log.info('shutting down')


def main(argv=None):
    ap = argparse.ArgumentParser(description='Pirate Hexwars: The Age of Booty game server')
    ap.add_argument('--host', default=os.environ.get('BOOTY_HOST', '127.0.0.1'), help='address to listen on (default 127.0.0.1; use 0.0.0.0 behind a reverse proxy)')
    ap.add_argument('--port', type=int, default=int(os.environ.get('BOOTY_PORT', '8770')))
    ap.add_argument('--web-dir', default=os.environ.get('BOOTY_WEB_DIR'), help='serve the browser version of the game from this folder (the built web/dist)')
    ap.add_argument('--allow-origin', action='append', default=[], metavar='URL',
                    help='only accept browser WebSocket connections from this page origin, e.g. https://play.example.com '
                         '(repeatable; non-browser clients are unaffected)')
    ap.add_argument('--max-per-ip', type=int, default=None, metavar='N',
                    help='connections allowed per visitor address (default 8, env BOOTY_MAX_PER_IP). Reverse proxies may hide real visitor addresses, '
                         'so a family server behind one may need a higher number, e.g. 40')
    ap.add_argument('--debug', action='store_true')
    a = ap.parse_args(argv)
    logging.basicConfig(level=logging.DEBUG if a.debug else logging.INFO, format='%(asctime)s %(levelname)s %(message)s')
    global MAX_CONN_PER_IP
    if a.max_per_ip is not None: MAX_CONN_PER_IP = max(1, min(a.max_per_ip, 1000))
    web = os.path.abspath(a.web_dir) if a.web_dir else None
    if web and not os.path.isfile(os.path.join(web, 'index.html')):
        log.warning('--web-dir %s has no index.html (did you build the web client?) - serving the game protocol only', web); web = None
    origins = a.allow_origin or [o for o in os.environ.get('BOOTY_ALLOW_ORIGIN', '').split(',') if o.strip()]
    try: asyncio.run(main_async(a.host, a.port, web, origins))
    except KeyboardInterrupt: log.info('stopped')

if __name__ == '__main__':
    main()
