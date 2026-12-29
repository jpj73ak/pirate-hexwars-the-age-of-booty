# Security requirements for the Blood game server

The server is reachable from the internet. It must be safe to expose behind a TLS reverse proxy (Caddy)
and defensive even if exposed directly. Python's `server.py` is the behavioural baseline; the
"Deliberate security changes" section lists intentional improvements.

## Threat model (assume this traffic)
* Unauthenticated clients can connect to the WebSocket endpoint, create/join rooms, send arbitrary
  strings/binary data at high rate, open many connections, probe HTTP paths and headers.
* No accounts, no database, all state in memory. Nothing secret lives on the server except rejoin
  tokens and room state.
* Reverse proxy (Caddy) terminates TLS and forwards HTTP/WS to 127.0.0.1.

## Hard rules
1. **Bounded input.** Enforce `MAX_MSG = 16384` bytes at the HTTP/WS layer and in message handling.
   Reject binary WebSocket frames. Reject unmasked client frames, invalid UTF-8, fragmented messages
   whose assembled size exceeds the limit, and unknown/reserved RSV bits. Never negotiate
   compression/extensions (avoid decompression bombs). Cap JSON nesting depth and document size.
2. **Never trap on untrusted input.** Every parse/validation path returns Option/Result (or ignores
   with `?`/catch); no slice/indexing traps, no integer overflow in range checks (widen before
   arithmetic), no `to_u8()` truncation used to validate (check range first). A malformed message is
   ignored or closes that connection cleanly—never the whole server.
3. **Validate every field** like `booty/net.py:sanitize`: message object shape, command array length
   ≤ 4, command name known, sids list ≤ `MAX_SIDS=16` of ints in `0..=1<<30`, finite floats within
   bounds, hex ints within map bounds, enums only known values, bools strictly bools (not 0/1), no
   extra fields accepted. The sender's faction always comes from the connection, never the message.
4. **Names and codes.** Captain names: whitelist `[A-Za-z0-9 _-.'']`, trim, max 16 chars, fallback
   "Captain". Room codes: 4 chars from `ABCDEFGHJKLMNPQRSTUVWXYZ`; reject unknown/shape-bad codes rather
   than echoing raw input. Reason strings sent to clients are fixed text (no reflection of raw input).
5. **Lobby config.** Only known keys, integer ranges and chapter keys in `CHAPTERS`; chapter lobbies
   force their rules like Python `fix_cfg`; `humans + ai <= 8`; clamp humans `1..=8` (chapter `1..=6`).
6. **Rooms and seats.** Max rooms `40`; max players per room `8`; room codes from OS RNG; rejoin tokens
   from OS CSPRNG (≥16 bytes url-safe), never logged, never sent to other players, compared in constant
   time, valid only for a held dropped seat within `RECONNECT_GRACE`; rotate a token on rejoin.
7. **Rate limits and resources.** Per-connection token bucket like Python `CMD_RATE=60`/s burst 2× for
   every message; per-IP connection cap `8` (configurable `--max-per-ip`/`BOOTY_MAX_PER_IP`, clamped
   `1..=1000`); global connection cap (e.g. 512) and bounded accept behaviour; bounded per-player
   outbound queue (64) dropping the oldest state (never block the tick); janitor removes empty/expired
   rooms (empty 120 s, idle lobby 1800 s, finished room 45 s); cancel writers on close.
8. **WebSocket handshake.** Only HTTP GET with `Upgrade: websocket`, `Connection` containing upgrade,
   `Sec-WebSocket-Version: 13`, valid 16-byte base64 `Sec-WebSocket-Key`. Check `Origin` against the
   configured allow-list (case-insensitive, exact host/scheme origin, trailing slash ignored): if the
   allow-list is non-empty and an Origin header is present, it must match; non-browser clients with no
   Origin are allowed (same as Python). Reject before the 101 with 403. Never echo `Sec-WebSocket-Key`
   blindly: compute `http.websocket_accept_key` and reply with a fixed header set.
9. **Trusted proxy.** `X-Forwarded-For` is untrusted unless explicitly enabled. Default to the socket
   peer address for per-IP limits. Provide `--trust-proxy` / `BOOTY_TRUST_PROXY=1` (default **off**) to
   take the client address from `X-Forwarded-For` when behind Caddy; document that deployment must set
   it. Never trust other headers for identity.
10. **Static files (strict `safe_static` parity, tested like `tests/test_static.py`).** Only GET/HEAD
    (405 + `Allow: GET, HEAD` otherwise). Percent-decode strictly; reject NUL, backslash, control chars,
    `.`/`..` segments, dotfiles, segments >120 bytes, non-printable bytes; resolve real path and
    require it stays inside the web root (symlink escapes refused); directories map to `index.html` only;
    regular files only; max 8 MiB; 404 for missing/escape/too-large; MIME map identical to Python;
    immutable cache only for Vite-hashed names `-[A-Za-z0-9_-]{8,}\.(js|css|woff2|png|svg)$`, else
    `no-cache`. Never list directories. Bounded file cache (cap total bytes ~32 MiB).
11. **HTTP endpoints.** `GET/HEAD /health`, `/status`, `/games`, `/campaign` with `Cache-Control: no-store`;
    405 for other methods; `/games` only lists public waiting lobbies (`listed` and open seats, max 12);
    `/status` is a read-only HTML page (meta-refresh, no scripts, no inline JS) showing health, uptime,
    process RSS/peak RSS and per-room tick stats without room codes, player names, tokens or IPs;
    do not expose room tokens, player IPs, seeds, or story lines. Long query strings on `/` are fine;
    header/request-line limits come from `pkg/http` config (set sensible caps).
12. **Security headers on every response** (including errors): the exact CSP and headers from
    `server.py` (`Content-Security-Policy`, `X-Content-Type-Options: nosniff`,
    `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Permissions-Policy`,
    `Cross-Origin-Opener-Policy: same-origin`). No CORS headers, no `Access-Control-Allow-Origin`.
13. **Ping/pong and timeouts.** Server ping every ~20 s; drop connection if no pong/activity within
    ~25-30 s (client sends `ping` every 3 s; respond `pong` with same `c`). Close cleanly on
    `leave`; hold dropped seats for `RECONNECT_GRACE=90` s then hand fleet to AI.
14. **Logging.** Log lifecycle events and errors without tokens, cookies, raw message bodies or
    personal data. Avoid letting untrusted names/codes inject newlines into logs (clean before log).
15. **No unsafe.** No `std.Unsafe`, no FFI, no `@export` needed. Caps: `core`/`sim`/`net` = `[]`;
    `server` limited to what it needs. Do not add dependencies beyond `pkg/http` (which brings
    `schedule`, `tls`, `tls.io`) without lead approval.
    **Approved exception:** `server` may declare `ffi: Ffi { symbols: ["getpeername"] }` and use
    `std.os.peer_addr` on the detached socket fd purely to derive the IPv4 address for the per-IP
    connection cap (lead-approved; keep it to that single symbol and that use). When the peer address
    is unknown (IPv6 / error), fall back to the global connection cap; `--trust-proxy` may supply the
    client IP from `X-Forwarded-For`.

## Deliberate security changes vs Python (approved by lead, document in README/deploy)
* `X-Forwarded-For` trusted only with `--trust-proxy` / `BOOTY_TRUST_PROXY=1` (Python trusts it
  unconditionally, which lets a direct client spoof its IP and bypass per-IP limits).
* Rejoin tokens are rotated on rejoin and compared in constant time (client already saves the `joined`
  token).
* Room codes and names are strictly validated/fixed text in errors (Python echoes truncated input).
* Global connection cap and bounded static file cache total size.

## Security test checklist
* Port `tests/test_static.py` cases (traversal list incl. `%2e%2e`, `%00`, backslash, `..;`, overlong
  UTF-8, dotfiles, symlink escapes, methods, HEAD, long paths, origin check).
* Port `tests/test_net.py` sanitize garbage cases (NaN/inf, bools as ints, huge lists, extra args,
  unknown commands, faction injection, deep water/structures commands).
* API endpoints: 405, no-store, security headers on 200/404/405.
* WS: over-size message closes that client only; binary frame rejected; invalid JSON ignored;
  rate limit drops excess commands without crashing; origin allow-list; reconnect token flow.
* Fuzz-ish unit tests for JSON parsing/sanitize with truncated/random bytes.
