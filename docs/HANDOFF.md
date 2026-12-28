# Pirate Hexwars: The Age of Booty — handoff for the next session

Read this first. It says what exists, how it fits together, how to check it still works, and what is known to be untested.
All paths are relative to the repository root. Last updated at version **0.12.28** after:
- retiring the legacy Python desktop client (the TypeScript web client is the sole client),
- adding **“Emmanuel: The Captain Steps Down”** (`web/client/src/cutsceneEmmanuel.ts`),
- turning the Christmas edition into the **Winter / New Year edition** and making all cut scenes URL-only,
- renaming the game to **Pirate Hexwars: The Age of Booty**, and
- adding TruffleHog pre-commit/pre-push secret scanning and the public GitHub repository.

The shareable bundle is built beside this folder (`../Pirate-Hexwars.zip`) by `bash make-zip.sh`.

---

## 1. What this project is

A family-friendly pirate strategy game in the spirit of the 2008 RTS **Age of Booty**: flat-top hex sea map (54 x 32 hexes), up to 8 factions, towns and lairs with cannons,
Gold/Wood income, Tier 1-3 upgrades (Sails / Cannons / Hull), fog of war, captains with personalities, treasure/bottle/castaway missions,
alliances (“Right of Parley”), and victory by holding 7 towns for 20 seconds. Winter / New Year edition: snowy terrain, floating sea ice, falling snow,
gold-star ships, coloured town lights and midnight clocks, collectable New Year gifts, midnight fireworks fly-bys, a decorated intro screen, procedural celebration music (Auld Lang Syne intro), and computer
holiday bosses Father Time and Baby New Year. Everything is drawn and synthesised procedurally in the browser (no art or audio files).

The game is played in a **browser** on a laptop, phone or tablet. A small Python server runs the authoritative rules and serves the built web page.

## 2. Architecture in one picture

```
 Browser client (TypeScript, Vite, Canvas 2D)  ──WebSocket JSON──►  server.py (asyncio)  ──►  booty/sim.py  World
 (web/client/src → web/dist)                                        │                          (the only place rules run)
                                                                    └── also serves web/dist, /health, /games
```

* **The server is authoritative.** `booty/sim.py` is a pure rules engine (no pygame/numpy, seeded RNG). `World.apply(cmd_tuple)` is the only way to change the world.
* **Clients only send commands.** `booty/net.py:sanitize` validates every field and injects the sender's faction.
* **Fog is enforced on the server.** `build_state`/`filter_events` send each team only what it can see. Unseen ships, rival resources, undiscovered ports and unknown treasure maps are never sent.
* **Rooms** use 4-letter codes, up to 8 fleets total (1-8 humans + 0-7 computer fleets, humans + ai <= 8). A dropped player keeps a seat for 90 s; rejoin uses a token saved in localStorage.
* **Ticks:** world at 30 Hz; fog-filtered state pushed to each player at 15 Hz.
* **No desktop client.** The old Python/pygame client, its launchers, `booty/game.py`, `booty/art.py`, `booty/audio.py`, `booty/config.py`, `booty/netclient.py`, `booty/cutscene*.py`, the old `web/pygbag/` spike and the desktop-only tests were removed. The remaining Python package is server-only.

## 3. Repository map

| Path | What it is |
|---|---|
| `server.py` | Game server: rooms, lobby, static web serving (`safe_static`), security headers, `/health`, `/games`, rate limits, WebSocket protocol. |
| `booty/core.py` | Server constants, hex math, colours, cutscene schedule constants. No pygame/numpy. |
| `booty/sim.py` | **Rules engine:** `World`, `Ship`, `Town`, `HexGrid`, AI, missions, New Year gifts/fireworks, legacy manual cut-scene scheduling. |
| `booty/data.py` | Captains, ship names, speech lines, holiday captains (shared data used by server + tests). |
| `booty/net.py` | Wire layer: `sanitize`, `encode_cmd`, `build_welcome`, `build_state`, `filter_events`, `ConnState`. |
| `booty/__init__.py` | Package version (`0.12.28`). |
| `web/client/` | **The web client** (TypeScript + Vite + Vitest). See `web/client/README.md`. |
| `web/dist/` | Built web client, served by `server.py --web-dir web/dist`. Rebuild with `npm run build`. |
| `web/client/src/cutscene.ts` | The Nicaea / true-Gift Christmas cut scene (`?cutscene=1`, URL-only) + shared Canvas helpers and sound-gate drawing. |
| `web/client/src/cutsceneAngels.ts` | The Angels' Song cut scene (`?cutscene=angels`, URL-only). |
| `web/client/src/cutsceneEmmanuel.ts` | **Emmanuel: The Captain Steps Down** (`?cutscene=emmanuel`, URL-only; typed 5-beat storyboard, typewriter, interactive Beat III prompt, monochrome fog/lantern/star art). |
| `web/client/src/main.ts` | Wiring: menu -> lobby -> match, reconnect, cut-scene viewer/gates, `window.__booty` test hooks. |
| `web/client/src/audio.ts`, `synth.ts` | Procedural sound: effects, ambience, match music, Auld Lang Syne intro, `synthHymn` (O Come, O Come Emmanuel), `synthAngels` (Hark!). Modes: normal / intro / hymn / angels. |
| `web/client/src/art/` | Procedural ship, town, terrain, portrait and New Year festive art (cached). |
| `docs/PROTOCOL.md` | Wire protocol. |
| `docs/ANGELS_CUTSCENE.md` | Notes for the existing Angels/Nicaea/Emmanuel cut scenes. |
| `tests/` | Python server/backend tests (`unittest`) + fixture recorder. |
| `web/client/tests/` | Vitest unit tests + Playwright browser end-to-end scripts. |
| `scripts/trufflehog-scan.sh` | TruffleHog pre-commit / pre-push / full-history scanner. |
| `.pre-commit-config.yaml` | Local pre-commit and pre-push TruffleHog hooks. |
| `make-zip.sh` | Builds `../Pirate-Hexwars.zip` from the server/web bundle. |
| `README.md`, `START HERE - Read Me.html` | Player/host guides; keep both in sync. |

**Important:** `deploy/` (Dockerfile, compose, Caddy, systemd, install scripts, local `.env`, private deployment notes) is **local-only and git-ignored**. It is not part of the public repository and must never be committed.

## 4. Protocol summary

Full detail in `docs/PROTOCOL.md`; TypeScript types in `web/client/src/protocol.ts`.
* Server → client: `hi`, `err`, `left`, `over`, `pong`, `lobby`, `joined`, `welcome`, `s` (state).
* Client → server: `hello`, `create`, `join`, `rejoin`, `cfg`, `start`, `leave`, `ping`, `cmd`.
* Commands: `smart`, `move`, `patrol`, `stop`, `dock`, `upgrade`, `build`, `fortify`, `parley`, `parley_answer`, `break`, `hail`, `cutscene_next`.
* State `cut: [elapsed, dur, kind]` is legacy/manual-only: gameplay scheduling is off by default (`ANGELS_AT`/`CUTSCENE_AT = -1`).
* `welcome.cells` is one char per hex in sorted `(q, r)` order; `buildCellOrder()` in `core.ts` matches the server. Static terrain is public by design.
* HTTP: `GET /health`, `GET /games` (open, non-listed-hidden lobbies). Hosts can mark a lobby private with `cfg {listed: 0}`.
* If you change a message: update `booty/net.py`, `web/client/src/protocol.ts`, `docs/PROTOCOL.md`, `tests/`, `web/client/tests/protocol.test.ts`, and re-record `web/client/fixtures/match.json` with `tests/capture_fixtures.py`.

## 5. Web client source map

| File | Role |
|---|---|
| `src/main.ts` | Wiring: menu → lobby → match, reconnect, saved ticket, service worker, wake lock, rotate hint, `/games` polling, UI size, cut-scene viewers, `window.__booty` hooks. |
| `src/net.ts` | WebSocket wrapper + `serverUrl()` (same host as page; `?server=host:port` override). |
| `src/world.ts` | `ClientWorld` mirror + ship smoothing; ingests snapshots/events/cut state. |
| `src/render.ts`, `src/art/*` | Map, ships, towns, particles, fog, minimap, festive decorations; sprite caching. |
| `src/hud.ts` | In-game panels (desktop and compact phone layout with thumb-sized buttons). |
| `src/menu.ts` | Start screen, games-waiting list, lobby. |
| `src/input.ts` | Mouse, keyboard, touch, touchpad/wheel heuristics, gamepad; `blocked` pauses input during a local overlay. |
| `src/minimap.ts` | Movable/hideable minimap (position saved in localStorage `booty.minimap`). |
| `src/core.ts`, `camera.ts`, `draw.ts`, `rng.ts`, `fogpaint.ts` | Constants/hex math, camera, Canvas helpers, seeded RNG, fog painting. |
| `src/cutscene.ts`, `cutsceneAngels.ts`, `cutsceneEmmanuel.ts` | The three full-screen cut scenes current in the browser. |
| `src/synth.ts`, `audio.ts` | Pure-number synthesis + Web Audio engine, limiter, unlock-on-first-gesture, music modes. |
| `public/` | PWA manifest, service worker (`pirate-hexwars-sw-1`), icons. |

## 6. Cut scenes in the web client

All three cut scenes are **owner-only standalone URL viewers** and no longer play during matches (the server's legacy
schedule defaults to `-1`, `main.ts` has no in-match overlay/triggers, and tests assert gameplay is uninterrupted). Each opens
behind a **Play with Sound** gate:

* `/?cutscene=angels` (alias `?cutscene=2`) — **The Angels' Song**, 54 s, 7 chapters. File: `cutsceneAngels.ts`; Hark! music via `synthAngels()`.
* `/?cutscene=1` — **The Christmas Cut Scene (Nicaea / true Gift)**, 119.4 s, 8 chapters at 0.8 speed. File: `cutscene.ts`; O Come, O Come Emmanuel hymn via `synthHymn()`.
* `/?cutscene=emmanuel` (alias `?cutscene=3`) — **Emmanuel: The Captain Steps Down**, 5 interactive beats. File: `cutsceneEmmanuel.ts`; also uses `synthHymn()`. Beat III waits for the `[ Step Down from the Quarterdeck ]` prompt.

Legacy manual/test scheduling constants remain in `booty/core.py` (`ANGELS_CHAPTERS`/`ANGELS_DUR`, `CUTSCENE_CHAPTERS`/`CUTSCENE_DUR`) and
`sim.py` (`BOOTY_ANGELS_AT` / `BOOTY_CUTSCENE_AT` env or `World(cfg)` overrides); leave them off in normal gameplay.

### Emmanuel: The Captain Steps Down (client-side, interactive)
* File: `web/client/src/cutsceneEmmanuel.ts`. Five typed beats:
  1. **I. The Throne of Pride** — foggy bay, two galleons, captain high on quarterdeck in gold-trimmed coat/feathered tricorn, shivering crew, bound prisoner, cannons run out.
  2. **II. The Convicting Song** — lone rough voice in the enemy crow's nest sings “O come, O come, Emmanuel”; captain looks at blood-stained hands and draws out a salt-warped pocket Bible and wooden cross.
  3. **III. Stepping Down** — interactive prompt **`[ Step Down from the Quarterdeck ]`**. The story is frozen at `promptAt` until clicked/Space: hat off, cutlass unbuckled, coat shed to linen shirt, then he walks down the stairs.
  4. **IV. Kneeling in the Dirt** — he kneels at eye level on wet planks, tears a strip from his clean linen sleeve and bandages the wounded captured sailor's arm; “I am not your savior, lads. I am a beggar who found bread.”
  5. **V. Pointing to the True King** — rival captain lowers spyglass/removes hat, Jolly Rogers lowered, gunports closed, clouds part to a single star over the sandbar, both crews around a driftwood fire. Key line: *“Look at me, lads. A thief, a murderer, and a proud old fool. Tonight, I don't need you to fear me. Tonight, we celebrate a King who left a throne higher than any ship's mast to come down into the mud for wretches like us.”* Closing shot: every eye lifts to the star; final heading “Emmanuel · God with Us” with Philippians 2:8.
* **Data model:** `CutsceneBeat`/`DialogueLine`/`CameraCue`/`VisualLayer`/`LightingState`/`InteractivePrompt`; `EMMANUEL_SPEAKERS`; exported `EMMANUEL_BEATS`, `EMMANUEL_DURATION`, `EmmanuelCutscene`, `EmmanuelHit`. `computeBeatLines()` builds per-line `start`/`typingEnd`/`end` from text length and cps/hold; `promptAt` sits between the before/after prompt line blocks; `closingAt` is the Beat V close-up crossfade point.
* **Controller:** `update(dt)`, `advance()`, `skipBeat()`, `activatePrompt()`, `hit(px,py,vw,vh,standalone)`, `finish()`, `complete()`. `draw()` renders into cached `emm_stage`/`emm_scene`/`emm_close` buffers with typewriter dialogue and header UI.
* **Audio:** while standalone Emmanuel is active, `main.ts` switches `AudioEngine` to `'hymn'`; it returns to the New Year intro or match music on teardown.
* **Tests:** `web/client/tests/emmanuel.test.ts` (storyboard data, key line, prompt gating, controller, teardown) and `web/client/tests/e2e_emmanuel.py` (URL gate, hymn mode, typewriter, prompt, Finish, and confirmation that `?emmanuel=1` / F8 / hooks do not trigger anything in a match).

## 7. How to run and check everything

```bash
# Python backend tests (rules, protocol, server, static safety)
uv run --with websockets python -m unittest discover -s tests

# Web client
cd web/client
npm ci
npx tsc --noEmit
npx vitest run                  # unit tests incl. synth tracks + emmanuel storyboard/controller
npm run build                   # tsc --noEmit + Vite -> ../dist

# Browser gates (system Chromium at /usr/bin/chromium; Playwright)
cd ../..
uv run --with websockets --with playwright python -W ignore web/client/tests/e2e_emmanuel.py
uv run --with websockets --with playwright python -W ignore web/client/tests/e2e_flow.py
uv run --with websockets --with playwright python -W ignore web/client/tests/e2e_audio.py
uv run --with websockets --with playwright python -W ignore web/client/tests/e2e_view.py
uv run --with websockets --with playwright python -W ignore web/client/tests/e2e_polish.py
uv run --with websockets --with playwright python -W ignore web/client/tests/e2e_render.py
uv run --with websockets --with playwright python -W ignore web/client/tests/e2e_games.py
```

Run the site locally: `uv run server.py --web-dir web/dist` then open `http://127.0.0.1:8770` (`/health` gives JSON).
Standalone cut scenes (URL-only): `/?cutscene=emmanuel`, `/?cutscene=angels`, `/?cutscene=1`.

### Secret scanning and GitHub hygiene
* Hooks: `.pre-commit-config.yaml` runs `scripts/trufflehog-scan.sh` at `pre-commit` (changes since HEAD) and `pre-push` (full history).
* Install locally: `pre-commit install --install-hooks` and `pre-commit install --hook-type pre-push`.
* Manual scan: `scripts/trufflehog-scan.sh pre-commit` or `scripts/trufflehog-scan.sh all`.
* Git-ignored: `deploy/`, Docker/Podman/Caddy/systemd files, `.dockerignore`, `.env` / `.env.*`, private keys, `.venv/`, `node_modules/`, caches, logs and zips.
* Never commit personal domains, IP addresses, private deployment guides or credentials. The public repository uses the commit identity `jpj73ak <jpj73ak@users.noreply.github.com>`.

**Known pre-existing browser-test notes:**
* `e2e_input.py` still asserts `abs(cx - 1160) < 260` after clicking the minimap centre; since the map expanded to 54×32 (`WORLD_W = 3400`) the minimap centre maps to world x = 1700, so that assertion is stale (test-only; the minimap works).
* `e2e_touch_pad.py` can fail the first phone tap if the random map/home places the selected ship near a HUD region; it is flaky across random server seeds.

## 8. Decisions / preferences (do not relitigate without asking)

* Web browser client only (TypeScript + Vite + Canvas 2D); the server also serves the page. **Python desktop client is deprecated/removed.**
* **No screen shake.**
* The user wants to be asked questions and makes go/no-go calls at phase gates.
* Keep `README.md` and `START HERE - Read Me.html` in sync.
* Easier AI; win = hold 7 towns 20 s (allies need +1 each); map 54×32; up to 8 fleets.
* Winter / New Year edition: snowy terrain, New Year gifts, Father Time & Baby New Year bosses/fireworks, midnight fireworks fly-bys, celebration music; intro/lobby plays Auld Lang Syne arrangement; matches play the 6/8 chime tune.
* Cut scenes: **no longer play during gameplay** (server schedule defaults off, no in-match Emmanuel trigger/overlay). All three remain owner-private standalone URL viewers (`?cutscene=angels`, `?cutscene=1`, `?cutscene=emmanuel`), behind the Play-with-Sound gate.
* **Emmanuel cut scene:** client-side interactive 5-beat story, O Come O Come Emmanuel hymn, Beat III prompt required, URL-only at `?cutscene=emmanuel`. The narrative explicitly makes the captain a broken sinner pointing to Christ, not a Christ figure.
* Captains are quiet (speech rationed; tests cover); no accounts/chat/database — all state lives in server memory.
* **No saved games:** restarting the server ends rooms; backups are just the source/zip and `.env`.
* **Public repo policy:** no personal info, tokens, `.env` files, virtual environments, dependency folders or container/deploy files on GitHub; TruffleHog gates commits and pushes.

## 9. Current verified status

Verified on the dev machine (Linux, Node 26, Python 3.15 / venv websockets 17, headless Chromium via Playwright):
* Python backend suite: **43 tests pass** (`test_sim`, `test_net`, `test_server`, `test_static`); `pyproject.toml`/`uv.lock` pruned to `websockets>=13`.
* Web: `tsc --noEmit` clean; **42 Vitest tests pass** (synth tracks + core + protocol + emmanuel); Vite production build succeeds.
* Browser: `e2e_emmanuel.py` all pass (standalone gate/hymn, typewriter, prompt-vs-pause, Finish teardown, and gameplay no longer triggering any cut scene); `e2e_flow`, `e2e_audio`, `e2e_view`, `e2e_polish`, `e2e_render`, `e2e_games` pass. (See pre-existing notes above for `e2e_input` stale minimap assertion and `e2e_touch_pad` flake.)
* **TruffleHog:** full git-history scan clean (0 findings); pre-commit and pre-push hooks configured; commit/push performed after fresh single-commit history.
* **Not verified here:** real phones/Safari/Firefox, real audio output.

## 10. Next ideas

1. Test on real phones/tablets, Safari/iPhone audio unlock and add-to-home-screen.
2. Fix the two stale `e2e_input.py` / `e2e_touch_pad.py` test issues noted above.
3. If the owner ever wants a cut scene back in matches, re-enable it explicitly via `World` config / `BOOTY_*_AT` env and add a deliberate client trigger (do not restore the old automatic schedule by accident).
4. Polish opportunities for the older Angels/Nicaea scenes are in `docs/ANGELS_CUTSCENE.md`.
