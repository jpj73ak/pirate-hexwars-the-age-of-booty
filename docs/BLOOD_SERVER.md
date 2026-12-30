# Blood server rewrite — results, deployment and follow-ups

Status: **complete and deployed** (2026-12-29). Branch `feature/blood-rewrite`, local commits only (not pushed to GitHub).

The Python game server (`server.py` + `booty/`) was rewritten in **Blood 0.0.26** (`blood/`) and made the default server
(`./booty-server`, built by `scripts/build-server.sh`). The browser client (TypeScript) and wire protocol (PROTO 1) are unchanged.
The Python server stays in the repo as the reference implementation and parity oracle.

## Why the server only

The server holds all game rules, validation and fog filtering; the browser client is ~10k lines of Canvas 2D art, Web Audio and PWA
code. Blood gives a very large win against CPython (see below); against V8 in the browser a dense sin/exp microbenchmark was only ~2×,
and Canvas rasterisation/runtime dominates there. So the first step was the server; browser work is now client-side optimisation
first (see `docs/BROWSER_PERF.md`).

## Results (release build, 3000 measured ticks after warm-up, 30 Hz)

Measured by `python3 bench/blood_bench.py`; Python baseline from `bench/BASELINE.md`. Full tables: `bench/BLOOD_BENCH.md`,
raw JSON: `bench/blood_bench_results.json`.

| Room type | Blood `update` avg / p95 / max ms | Python avg / p95 ms | Speedup avg / p95 | Blood share of 30 Hz core | Rooms/core | Memory/world |
|---|---:|---:|---:|---:|---:|---:|
| 2 fleets (1h+1a) | 0.007 / 0.012 / 0.332 | 0.33 / 0.52 | ~49× / ~45× | 0.03 % | ~3225 | 178.5 KiB RSS |
| 4 fleets (2h+2a) | 0.016 / 0.025 / 1.569 | 0.84 / 1.21 | ~53× / ~48× | 0.07 % | ~1409 | 198.0 KiB RSS |
| 8 fleets (4h+4a, Hard) | 0.049 / 0.072 / 2.199 | 2.16 / 3.33 | ~44× / ~46× | 0.21 % | ~484 | 204.6 KiB heap / 212.9 KiB RSS |
| 8 fleets (1h+7a, Hard) | 0.049 / 0.069 / 2.606 | 2.15 / 3.25 | ~44× / ~47× | 0.16 % | ~615 | 201.0 KiB RSS |

* Python world memory was 566 / 749 / 1,125 KiB (2 / 4 / 8 fleets) → **~5–5.5× smaller** in Blood; process RSS for 40 live 8-fleet
  rooms is ~10.1–10.8 MiB. `World.new` init 1.1–2.8 ms (Python 39–52 ms).
* `booty.net.build_state` including JSON: ~0.007–0.010 ms avg (p95 0.012–0.016 ms) vs Python `build_state`+`dumps` 0.12–0.20 ms.
* 40 rooms of 8 fleets ≈ **~8 % of one core** (target met). `update` p95 < 1 ms target met with ~14× margin.
* Room memory target < 200 KiB is met for 2/4 fleets; 8-fleet rooms are ~205–213 KiB (a ~2–6 % near miss; Python was 1,125 KiB).
* Caveats: measurements ran on a shared 4-vCPU host (loadavg ~4.7); single-tick max values are scheduler outliers; Python numbers
  are transcribed from the 1800-tick baseline, not re-timed side by side.

## Verification (all on the final tree)

* `cd blood && blood check && blood test && blood lint` → ok, **147/147 tests**, **0 lint findings**.
* Sim/event parity oracle (`bench/sim_golden.py --check`): **28 fixed-seed cases**, 264 checkpoints, 32,524 events, all 25 event kinds
  and all 15 commands; snapshots, command outcomes and the ordered event stream match Python byte-for-byte. Covers captures,
  objective completion, a full win, ship respawns and both cutscenes. (`--run-blood` runs the generated harness in a temp workspace; 28/28.)
* End-to-end protocol parity (`bench/protocol_parity.py`): **all 8 chapters** ch1..ch8 match Python (recorded with `--chapter chX --states 6`; golden files `bench/golden/ch1..ch8.json`) (hello → create → start →
  welcome/joined/states). Documented wire-equivalences only: `fog.vis`/`fog.add`/`lw` are sets on the wire (sorted for comparison)
  and JSON numbers `120` vs `120.0` are the same value.
* Black-box integration suite (`blood/server/integration_tests.py`, against the built binary): **31/31 OK** — static files/CSP headers
  on every response, traversal/dotfiles/symlink escapes, WS handshake/frame validation, origin allow-list, per-IP cap, rate limit,
  trust-proxy XFF, lobby rules, rejoin + token rotation, `/status`, logging hygiene, graceful SIGTERM, Python parity.
* Security review findings fixed: unbounded IP counter table (now pruned at zero, bounded 1024), leaked expired-seat connections,
  fatal read errors now disconnect, real 16-byte base64 `Sec-WebSocket-Key` validation, hardened `clean_xff` charset.
* Determinism details: `booty.core.Rng` is an exact clone of CPython `random.Random` MT19937; Python set-iteration order needed by
  `make_gifts` is replicated in `blood/sim/py_set.blood`; order-sensitive maps use `std.OrderedMap`; RNG call order/args match Python.

## Layout and API notes

```
blood/
  workspace.blood          members core, sim, net, server (grants only in root)
  core/    booty.core      caps []: Rng, constants, hex math, tables, captains/lines, campaign
  sim/     booty.sim       caps []: World/Ship/Town/Structure/Projectile/Mission/Gift/TeamFog/EnemyAI/Scenario/Cmd/Event
  net/     booty.net       caps []: strict JSON, protocol v1 sanitise/encode, welcome/state builders, ConnState
  server/  booty.server    binary booty.server.main: HTTP/static/CSP, WebSocket pump, rooms/lobby, ticks, limits
  ../bench/                Python baseline, Blood benchmark, protocol parity goldens, sim/event oracle
```

* Positions are `(f64, f64)` tuples; `World.new(cfg, seed, art_seed, scenario)` takes OS-generated seeds from the server;
  `Cmd` has 15 variants each carrying `f: u32`; `Event` has 25 variants with `kind()/pos_opt()/team_ok()`.
* Per-package API notes: `blood/core/API.md`, `blood/sim/API.md`, `blood/server` functions documented inline.
* `blood/SECURITY.md` is the 15-point hardening checklist (internet-exposed server) and approved deviations.

### Deliberate differences from the Python server

* `--trust-proxy` / `BOOTY_TRUST_PROXY` defaults **off** (Python always trusted XFF). The compose stack sets it to `1` because
  Caddy is the only ingress; direct runs leave it off. Peer address comes from `std.os.peer_addr` via one approved FFI symbol
  (`getpeername`) in `server`.
* Rejoin tokens are rotated on rejoin and compared with constant time (`std.crypto.ct_eq`); fixed-text errors (never echo raw input).
* Global connection cap 512 (excess gets 101 then close 1013); outbound queue bounded (64 msgs / 256 KiB, drops oldest state first);
  static cache bounded 32 MiB / 512 entries; idle/finished/empty room TTLs (45 s finished, 120 s empty, 1800 s lobby).
* Non-GET/HEAD on `/health` returns 405; `/status` is new (no secrets: no room codes, names, tokens or IPs).
* `leave` in play removes the seat and hands the fleet to AI; `create`/`join` from a playing connection also releases the old seat.

## Known limitations / server follow-ups

* `pkg/http` emits parser-level refusals (malformed head, 414/431, 501) itself; those responses cannot carry our CSP/security header
  set. Everything our handler writes does.
* `safe_static` is path-based (`resolve`/`stat`/`read`) and assumes a trusted web root (no protection against a concurrent swap of
  an intermediate directory by another local writer).
* No TLS in the server binary (terminate in Caddy / reverse proxy).
* 8-fleet room memory is slightly above the < 200 KiB target (205–213 KiB); trimming `World`/fog/path allocations would be the next
  micro-optimisation if it matters.
* Integration/parity harnesses are Python and need the `websockets` package (available at `/tmp/wslib` on this machine); they are not
  part of `blood test`.
* Blood is 0.0.26 pre-alpha; its crypto/TLS are unaudited. We use its CSPRNG (`std.sys.Random`), constant-time compare and keep TLS in
  Caddy; do not treat the Blood runtime itself as audited.
* `wasm-ld` is not installed locally (wasm builds blocked); `pkg/ui` native linking is refused due to a local Clang include-path issue.
  Neither affects the native server.
* Dockerfile `HEALTHCHECK` triggers a harmless Podman warning when building OCI format (`HEALTHCHECK is not supported for OCI image
  format`); `docker-compose.yml` defines the active health check. Rootless Podman may print `StopSignal SIGTERM failed` /
  `rootless netns: kill network process: permission denied` while replacing a container; the recreate succeeds.

## Deployment status and runbook (2026-12-29)

* The Blood server is deployed in production and on a private Tailscale development/test copy; both were verified live on
  `/health` and `/status` (server process ~2.9 MiB RSS). The container image is built from the zip: `deploy/Dockerfile` uses
  `node:26-slim` to compile the web client and `debian:bookworm-slim` for the prebuilt `booty-server` (no Python at runtime);
  `docker-compose.yml` runs it behind Caddy with `BOOTY_TRUST_PROXY=1` (Caddy is the only ingress) and a `curl` healthcheck.
* The development/test copy is rebuilt from the working tree with a small start/stop helper on a private interface (not part of
  the repo).
* **Zip:** `../Pirate-Hexwars.zip` is built by `./make-zip.sh` (after `scripts/build-server.sh` and the web client build). It
  contains the prebuilt `booty-server`, built `web/dist`, sources/tests and `deploy/` templates; it excludes `deploy/.env`,
  private deployment notes, git, caches and `node_modules`. On the server it unpacks to a single top-level folder ending in
  `/deploy`.
* **Update procedure (generic):** stage the new zip into the game user's home, `unzip -o` it, keep the server's existing
  `deploy/.env` (the zip has none), then `podman-compose up -d --build` in the new `deploy/` folder. If a systemd user unit
  starts the stack at boot, copy the new `deploy/age-of-booty-stack.service` (its `WorkingDirectory` names the new folder) and
  run `systemctl --user daemon-reload`; in a shell without a user bus set `XDG_RUNTIME_DIR=/run/user/$(id -u)` and
  `DBUS_SESSION_BUS_ADDRESS=unix:path=$XDG_RUNTIME_DIR/bus` first.
* **Rollback:** the previous Python deployment folder can be left untouched; do not run both stacks at once (both bind Caddy
  ports 80/443).
* Local deployment notes (domain, host, user and copy commands) are intentionally kept out of this public repository in the
  gitignored `deploy/` folder.

## Where to pick up (server)

1. Optional micro-trim of 8-fleet room memory below 200 KiB; then re-run `python3 bench/blood_bench.py` and update `bench/BLOOD_BENCH.md`.
2. Optional server niceties: a `/status` link from a docs page? Already linked in README/SECURITY; `/metrics` Prometheus endpoint not built.
3. If `pkg/http` gains server-side WS sessions or peer address, drop the custom WS pump / `getpeername` FFI exception and simplify
   `blood/server/state.blood`; re-run the integration suite.
4. Keep the Python reference and the parity oracles in sync with any protocol/rules change:
   `cd blood && blood check && blood test && blood lint`, `python3 bench/sim_golden.py --check`,
   `PYTHONPATH=/tmp/wslib python3 bench/protocol_parity.py --check bench/golden/ch1.json --server-cmd "./booty-server --port {port}"`,
   `PYTHONPATH=/tmp/wslib python3 blood/server/integration_tests.py`, `python3 bench/blood_bench.py`.
5. Before pushing to GitHub: get owner approval (nothing has been pushed); the branch is `feature/blood-rewrite`.
