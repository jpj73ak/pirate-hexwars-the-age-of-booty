# Pirate Hexwars server — Blood rewrite (default server)

**Status: complete.** The Blood implementation in `blood/` is the default game server; `scripts/build-server.sh`
builds it to `./booty-server` at the repo root. The Python server (`server.py` + `booty/`) remains in the
repo as the reference implementation and parity oracle (see `bench/`). The browser client (TypeScript)
is untouched.

It is **wire-compatible (PROTO 1)** with the browser client, has the **same rules**, and is faster and much
smaller in memory: 8-fleet `update` ~44–47× faster than Python, ~205–213 KiB per 8-fleet room vs ~1.1 MiB
(`bench/BLOOD_BENCH.md`). Sim parity (snapshots + ordered events) and black-box protocol parity are
exact apart from documented wire-equivalences (unordered fog/lw sets, `120` vs `120.0` JSON numbers).

The Python code is the specification. Where this README and the Python disagree, Python wins unless a
difference is listed under "Deliberate security changes" in `SECURITY.md`.

## Workspace layout

```
blood/
  workspace.blood        members: core, sim, net, server
  core/   package booty.core    caps: []   (pure: constants, hex math, RNG, data tables, campaign)
  sim/    package booty.sim     caps: []   depends on booty.core (World, ships, towns, AI, rules)
  net/    package booty.net     caps: []   depends on core + sim (command validation, welcome/state JSON)
  server/ package booty.server  binary entry booty.server.main; depends on core, sim, net + pkg/http
```

Run from `blood/`:

```sh
export PATH="$HOME/.blood/bin:$HOME/.local/bin:$PATH"
blood check
blood test
blood lint
blood build booty.server.main -o /tmp/booty-server
```

Build and run the default server from the repo root:

```sh
scripts/build-server.sh                       # -> ./booty-server
./booty-server --web-dir web/dist --host 127.0.0.1 --port 8770
```

Options: `--host` (`BOOTY_HOST`), `--port` (`BOOTY_PORT`), `--web-dir` (`BOOTY_WEB_DIR`), `--allow-origin`
(repeatable; `BOOTY_ALLOW_ORIGIN` comma-separated), `--max-per-ip` (`BOOTY_MAX_PER_IP`, default 8),
`--trust-proxy` (`BOOTY_TRUST_PROXY=1`, default off), `--debug`. `GET /health` returns JSON status;
`GET /status` is a human-readable auto-refreshing page (uptime, rooms, connections, RSS/peak RSS, per-room
tick stats; no room codes, names, tokens or IPs).

Verification (repo root): `python3 bench/sim_golden.py --check` (28 sim/event cases),
`PYTHONPATH=/tmp/wslib python3 bench/protocol_parity.py --check bench/golden/ch1.json --server-cmd "./booty-server --port {port}"`,
`PYTHONPATH=/tmp/wslib python3 blood/server/integration_tests.py` (black-box tests), `python3 bench/blood_bench.py`.

## Before writing Blood (read first)

* Read `skills/blood/SKILL.md` in the Blood repository (https://github.com/anomalyco/blood) before writing
  Blood; the same directory contains `examples/` and `references/`.
* A local copy of the skill is at `~/.config/pi/skills/blood/SKILL.md` (if installed) (with `references/`).
* `blood guide` explains the syntax and core rules; `blood guide std` lists the standard library
  (`blood guide language`, `blood guide ownership`, `blood guide effects`, `blood guide packages`,
  `blood guide ui`, `blood guide testing` go deeper).
* After every edit, run `blood check` and `blood test` (and `blood lint` before reporting).

## Ownership while the work is split

| Area | Owner | Files |
|---|---|---|
| `blood/core/` | core subagent | `core/*.blood` |
| `blood/sim/` | sim subagent | `sim/*.blood` |
| `blood/net/`, `blood/server/` | net/server subagent | `net/*.blood`, `server/*.blood` |
| integration, bench, docs, review | lead | `blood/README.md`, `blood/SECURITY.md`, `bench/`, `blood/workspace.blood` |

Do not edit files outside your package unless the lead asks. Do not commit or push; the lead commits
locally and **nothing is pushed to GitHub without the owner's explicit approval**.

## Shared API contract

Keep Python's names (snake_case) wherever practical so the three packages line up. Where Python uses
ad-hoc dicts/tuples, use typed Blood equivalents:

* `Hex` = `@derive(Copy, Eq, Hash, Show) pub struct Hex { pub q: i32, pub r: i32 }`
* `Rgb` = `@derive(Copy, Eq, Show) pub struct Rgb { pub r: u8, pub g: u8, pub b: u8 }`
* `Cfg`: fields `humans, ai, allies, aiteam, diff, listed, chat, shipcls, ammo, weather, wind: u32` and
  `chapter: str` (empty = free play; otherwise `ch1`..`ch8`), defaults from `DEFAULT_CFG`.
* Enums: `ShipClass` (Sloop, Brig, Galleon), `AmmoKind` (Round, Chain, Grape, Mortar),
  `StructKind` (Fort, Tower, Dock), `UpgradeKind` (Sails, Cannons, Hull),
  `Terrain` (Sea, Island, Reef, Wreck, Town), `TownKind` (Home, Port, Lair).
* `booty.core` exports: all constants from `booty/core.py`; positions are plain tuples `(f64, f64)`
  (no separate point struct required); `hdist(a: Hex, b: Hex) -> i32`; `nbrs(h: Hex) -> [Hex; 6]`
  (works with `rng.choice(nbrs(h))`); `hex_center(h: Hex) -> (f64, f64)`; `pixel_to_hex(p: (f64, f64)) -> Hex`;
  `hex_poly(c: (f64, f64), s: f64) -> Vec<(f64, f64)>`; `clamp`, `lerp`, `mix`, `shade`, `ang_lerp`;
  class/ammo/structure/difficulty lookup functions; colour/name lookup functions (`fcol(f) -> Rgb`,
  `fdark(f)`, `fname(f)`, `fleet_name(f)`); `Rng` (exact Python `random.Random` clone — see below);
  `Captain` + `CAPTAINS`/`RESCUED`/`HOLIDAY`/`HOLIDAY_NAMES`/`HOLIDAY_SHIPS`/`HOLIDAY_LINES`/
  `RESCUED_SHIPS`/`SHIP_NAMES`/`LINES`; `CHAPTERS`/`CHAPTER_ORDER`/`chapter_meta`/`catalog`;
  `Cfg` (struct with defaults matching `DEFAULT_CFG`; construct with `Cfg.new()` or `Cfg { .. }`).
* `booty.sim` exports `World`, `Ship`, `Town`, `Structure`, `Projectile`, `Mission`, `Gift`,
  `TeamFog`, `EnemyAI`, `Scenario`, `Cmd` (typed command enum), `Event` (typed event enum).
  `World` fields used by `net.py` must be `pub` (read net.py for the exact list).
  Methods: `World.new(cfg: Cfg, seed: u64, art_seed: u64, scenario: Option<Scenario>) -> World`
  (`booty.sim` has `caps: []` so it cannot use OS randomness: the server generates the free-play seed
  and `art_seed` with OS RNG and passes both; a scenario's fixed seed overrides `seed`; tests pass
  fixed values, `art_seed` must differ from `seed` and never reveal it);
  `world.update(dt: f64)`; `world.apply(cmd: Cmd)`; `world.pop_events() -> Vec<Event>`;
  `world.hand_to_ai(f: u32)`; `world.hostile`, `world.team_members`, `world.team_tally`, `world.parley_ok`,
  `world.log`. `booty.sim` writes `blood/sim/API.md` with the final public API for `net`/`server`.
* `booty.net` exports `PROTO`, `MAX_MSG`, `MAX_SIDS`, `sanitize(faction: u32, cmd_json: ...) -> Option<Cmd>`,
  `encode_cmd`, `build_welcome`, `ConnState`, `build_state`, `filter_events`, `dumps`, protocol limits.
  All JSON shapes must stay identical to Python `booty/net.py` + `docs/PROTOCOL.md`.
* `booty.server` is the binary: HTTP (`/health`, `/status`, `/games`, `/campaign`, static web client) + WebSocket
  game protocol + rooms/lobby + 30 Hz tick / 15 Hz state push + rate limits and security headers.

### Determinism / RNG

Campaign chapters use fixed seeds and existing Python tests assert behaviour with them. `booty.core`
must contain an **exact clone of Python's Mersenne Twister `random.Random(seed)`** (init_by_array,
`getrandbits()`, `random()`, and the helpers sim.py calls: `uniform(a,b)`, `randint(a,b)` (inclusive),
`randrange(n)`, `choice(xs)`, `shuffle(mut xs)`). Verify with golden values generated from Python.
Free-play rooms use a random seed from the OS (server generates and passes it).

### Protocol parity

Keep every field name/tuple position exactly as Python's `net.py` produces (e.g. `t`, `tm`, `ships`,
`towns`, `nt`, `st`, `wx`, `obj`, `pend`, `out`, `pn`, `brk`, `win`, `cut`, `fog`, `ev`, `res`,
`lobby`, `welcome`, `joined`, `hi`, `err`, `left`, `over`, `pong`). Rounding: Python `round(x, 1)`/2/3
(`_r1`, `round(v,2)`, `round(v,3)`); match it (banker's rounding is not required if values match within
protocol tests, but keep the same fields and types). Check against `web/client/fixtures/match.json` and
`web/client/tests/protocol.test.ts`.

## Security (mandatory — this server is exposed to the internet)

Read `blood/SECURITY.md` before writing server/network code. Summary:
* Pure packages (`core`, `sim`, `net`) use `caps: []`; no `std.Unsafe`, no FFI, no host access.
* Treat every byte from a client as hostile: bounded sizes, validated ranges, no trapping on bad input
  (use Option/Result and `.get_view`/`.get_cloned`, never untrusted indexing), no unbounded allocations
  or loops from client numbers.
* Server: connection caps, command rate limits, bounded outbound queues, Origin allow-list, strict static
  file path safety, security headers, CSP, timeouts, no secrets/tokens in logs.
* Follow `blood guide traps`, `blood guide ownership`; run `blood check`, `blood test`, `blood lint`.

## Performance baseline (Python, measured on this machine)

See `bench/BASELINE.md`. Targets for the Blood server:
* steam room 8 fleets: `update` p95 well under 1 ms (Python 3.33 ms), room memory well under 200 KiB
  (Python ~1 MiB), 40 rooms of 8 fleets comfortably meeting 30 Hz on one core.
* Avoid needless cloning in the 30 Hz loop; reuse buffers (e.g. event Vec, state Bytes) and use
  `@budget` tests where useful. Benchmarks are in `bench/`.

## Reporting

Subagents: finish with a concise report of what is done, what passes (`blood check`/`test`/`lint`),
open issues/blockers, and files changed. Message the lead early if you need a contract change or another
package is missing something.
