# Pirate Hexwars: The Age of Booty — handoff for the next session

Read this first. It says what exists, how it fits together, how to check it still works, and what is known to be untested.
All paths are relative to the repository root. Last updated at version **0.15.0** (“Forts & Stories”) after:
- the **Blood server is deployed in production** (2026-12-29): the production site and the Tailscale dev/test copy both run `booty-server` 0.15.0 in rootless Podman (healthy, ~2.9 MiB RSS; `/health` and `/status` verified live). Server findings/runbook: `docs/BLOOD_SERVER.md`; browser performance findings and the next-session plan: `docs/BROWSER_PERF.md`.
- the **Blood server rewrite** (`blood/`, `bench/`): the authoritative/default game server is now the Blood binary built by `scripts/build-server.sh` to `./booty-server` (API-compatible PROTO 1, same rules; 8-fleet `update` ~44–47× faster and ~5× less memory than Python). The Python server (`server.py` + `booty/`) stays as the reference implementation and parity oracle. Read `blood/README.md` and `blood/SECURITY.md`; verify with `(cd blood && blood check && blood test && blood lint)`, `python3 bench/sim_golden.py --check`, `python3 bench/protocol_parity.py`, `python3 blood/server/integration_tests.py`, `python3 bench/blood_bench.py`. The rest of this file describes the Python reference of 0.15.0;
- the **0.15 Forts & Stories** update (quick map directly below): island structures (fort / watchtower / harbour) both neutral and buildable, whirlpools, weather (storm cells + lightning) and trade wind as lobby toggles (on in some chapters), and the 8-chapter story campaign *The Age of Booty* (solo or co-op up to 6, fixed-seed scenarios, objectives, story dialogue, briefing card, objective tracker, chapter-complete card, browser progress);
- the earlier **0.14 Deep Water** and **0.13** passes (kept below).

### What's new in 0.15 “Forts & Stories” (quick map)
- Rules (`booty/core.py` `STRUCTS`{fort,tower,dock} / `STRUCT_ORDER` / `WHIRL_SLOW` / `STORM_N,STORM_R,STORM_SLOW,STORM_RELOAD` / `WIND_BONUS,WIND_TURN`, mirrored in `core.ts`; `DEFAULT_CFG` adds `weather=0, wind=0, chapter=''`): island forts (2 guns, 6 dmg, range 3, reload 2.2 s, sight 4, cost 120g/80w, hp 260), watchtowers (sight 6, no guns, 60g/40w, hp 160), harbours (repair adjacent anchored friendly ships 8 hp/s, sight 4, 90g/70w, hp 200); 2 neutral forts, 2 towers and 1 dock per map; 10 whirlpool sea hexes (ships there move at 55 %). Storm cells: 3 drifting deterministic discs (radius 210 px) — inside: speed 80 %, reload 1.2x, harmless lightning fx (`lightning` + `snd thunder`) every ~3.2 s. Trade wind: turning angle, speed factor 1 +- 15 % by heading vs wind.
- Server (`booty/sim.py`): class `Structure`, `World.structs/struct_at/add_struct/make_structures/make_whirls/storm_cells/in_storm/wind_angle/wind_factor/env_speed/build_struct/capture_struct/struct_alert/struct_salvo`; `Ship.find_target(rng)` includes structures after towns, `Ship.orders` attack supports Structure targets, movement multiplies `env_speed * wind_factor`, `reload_time` includes `STORM_RELOAD`, harbours repair, fort loop in `World.update`, lightning; commands `('build_struct', f, kind, hex)` / `cmd_build_struct`; counters `caps/dug/rescues/sunk_by`; scenario engine `World(cfg, seed, scenario)` (`World.chap`, `World.objectives`, `update_scenario`, `story_tick`, objective types capture/hold/dig/rescue/sink/discover/defend, lose `no_towns`/`never`, story/obj events team-filtered, domination win disabled in scenario); `EnemyAI.maybe_build` (one fort + one tower per fleet, site within 4 hexes of an own town and beside a ship) and structure attack candidates.
- Campaign (`booty/campaign.py`): `CHAPTERS` (ch1..ch8: The First Watch, Bearing One Another's Burdens, Where Your Treasure Is, The Least of These, A Strong Tower, Blessed Are the Peacemakers, The Old Has Gone, Grace Abounds), `CHAPTER_ORDER`, `chapter_meta()`, `catalog()`; schema documented at the top of the file; `tests/test_campaign.py`.
- Wire (`booty/net.py`, `server.py`, `docs/PROTOCOL.md`, `protocol.ts`, `world.ts`): `build_struct` command; `welcome.whirls`, `welcome.chap`, cfg `weather/wind/chapter`; state `st` (structure rows on explored hexes), `wx` (storm cells + wind angle when on), `obj` (objective progress in a chapter); events `story`, `obj`, `lightning`; sounds `thunder`, `chime`; `GET /campaign`; chapter lobbies force ai/diff/weather/wind/shipcls/ammo and clamp humans to min(6, 8-ai).
- Desktop bottom card is compact: **600×118** base (+36 ammo row, +42 build row; was 690×264 max) with low upgrade cards whose next-tier details moved to hover tooltips, small order buttons and tighter gaps for the hint bar / tutorial strip / story ribbon; the lobby Voyage row shows `Chapter N of 8` between the arrows (the chapter title is on the line below) so it never collides with the arrow buttons.
- Client: `art/structs.ts` (winter fort/tower/dock sprites + icons); `render.ts` (whirls, structures with owner/hp rings + stale dimming + fort range ring in highContrast, storm discs + rain + cloud shadows, lightning bolts + flash, wind-aligned streaks, minimap structures/whirls/storms); `synth.ts` effects `thunder`, `chime` + `synthStorm()` loop + `AudioEngine.setStorm(on)`; `hud.ts/input.ts/main.ts/menu.ts` (island click -> structure/build panel, tooltips, wind compass, objective tracker, story dialogue ribbon, briefing card, chapter win screen with Next chapter, lobby `Voyage` row + Weather/Wind rows, Story button wired via `storyHooks`); `campaign.ts` (StoryScreen chapter select, `loadChapters`/`cachedChapters`/`loadProgress`/`markCleared`/`nextChapterKey`, localStorage `booty.campaign`).

### What was new in 0.14 “Deep Water” (quick map)
- the **0.14 Deep Water** update (quick map directly below): three ship classes, four ammunition types, lobby toggles for classic rules, big art/renderer/audio pass, and the two fixes found in the 0.13 playtest (no respawn/buy from a captured town; every gun port now flashes and booms);
- the earlier **0.13** polish pass (kept below).

### What's new in 0.14 "Deep Water" (quick map)
- Rules (`booty/core.py` `CLASSES`/`AMMO`/`CLASS_ORDER`/`AMMO_ORDER`, mirrored in `web/client/src/core.ts`): Sloop (60g/30w, hull x.72, speed x1.28, 1 port, +1 vision, dmg x.85) / Brig (classic 90g/60w) / Galleon (160g/110w, hull x1.55, speed x.74, 3+/n ports, +.08 armour, dmg x1.10). Father Time = galleon, Baby New Year = sloop. Ammo: round (reload x1.0, rng 1); chain (x.95, ship .6, town .2, slow 6 s via `chill_t` which also x1.3 reload); grape (x.9, ship .55, town .3, splash .45 within 1 hex); mortar (x2.2, rng 3 hexes, cannot fire while moving, ship .7, town 2.0, splash .5 within 1 hex, impact fixed at launch).
- Server (`booty/sim.py`): `Ship.kind`, `Ship.ammo`, `Ship.reload_time()`, class-scaled stats, `find_target(rng)`, `pick_slot(..., ring)` (mortar stand-off at 3 hexes vs towns), `Projectile(..., ammo)` with per-ammo flight time/speed, splash, slow, fixed mortar aim and per-ammo muzzle/impact fx (`ammo` field, mortar impact `big:1`); `commission(f, town, kind)`, `cmd_build(..., kind)`, `cmd_ammo(f, sids, kind)`; `EnemyAI.pick_kind` / `pick_ammo` / `slot_ring` (AI buys sloops when poor, galleons when rich; mortar vs towns from range, grape into clusters, chain on fast runners); AI town attacks use `mode='attack'`; `cfg.shipcls` / `cfg.ammo` (1 default, 0 = classic).
- Wire (`booty/net.py`, `server.py`, `docs/PROTOCOL.md`, `protocol.ts`, `world.ts`): every ship row carries `cl`; own ships carry `am`; `build` takes an optional class; new `ammo` command; `welcome.cfg` echoes `shipcls`/`ammo`; `muzzle`/`impact`/`splash` events carry `ammo` (mortar impact `big:1`). Client `ShipView.kind/.ammo/.ports/.reloadMax`, `ClientWorld.cfg/.classesOn/.ammoOn`, `ShotView.ammo`, per-ammo `shotPos` arc height.
- Art (`art/ship.ts`, `town.ts`, `terrain.ts`): distinct class silhouettes (sloop single lateen mast, brig two masts, galleon stern castle + 3 masts), `shipIcon(kind, col, size)` for HUD buttons; Winter / New Year theme kept (snow islands, pines, ice floes, clocks, snow-dusted ships with gold star); towns grow tier 0 palisade -> stone wall -> towers -> gold-trimmed keep with faction roofs/banners; snowy islets, icy reefs, wrecks with barrels.
- Renderer (`render.ts`, `minimap.ts`): per-ammo muzzle/shot/impact effects (mortar shockwave + fireball + smoke column + scorch decal, chain sail shreds, grape pellets), fire per gun port, ships bob/heel, frost glints + chain links when slowed, one ammo reach ring per distinct ammo among selected ships (3-hex dashed gold for mortar), facing arrow / reload arc on selected ships, town hp/capture ring, fires/smoke on damaged towns, capture burst + flag pulse, cloud shadows + wind streaks, outlined damage numbers, class glyphs on ships/minimap, `renderer.highContrast` (localStorage `booty.contrast`), `classGlyph()` export in `minimap.ts`.
- HUD/input/menu (`hud.ts`, `input.ts`, `main.ts`, `menu.ts`): ship card with captain portrait, class, tier pips, reload bar (`s.reloadMax`), Slowed line, ammo row (4 coloured buttons, hidden when `!ammoOn`); Build class row with icons/prices (single Build button in classic mode); hold `Tab` scoreboard; keys 1-4 ammo (or 1/2/3 upgrades when `!ammoOn`), Ctrl/Shift+1-4 groups kept; pause-menu "High contrast" toggle; lobby rows `Ships: classes / classic` and `Ammo: all types / round only`. The ship-preview sprite was removed from the card (it collided with text).
- Sound (`synth.ts`, `tests/synth.test.ts`): appended `chain`, `grape`, `mortar`, `blast` (own `Rng(seed + 59/61/67/71)` streams; existing effects byte-identical); 54 Vitest tests.
- Fixes: `Ship.reset()` returns `False` with no friendly port (AI ships stay sunk; `commission`/`tick`/`safe_town`/retreat handle `None`; marooned humans regroup off their old home hex); `Projectile.fired` flag so a delay-0 shot emits its muzzle fx/sound (port 0 used to be silent) without changing impact timing.

### What was new in 0.13 (quick map)
- the **0.13 polish pass** (see “What's new in 0.13” below): alerts, order/reload visuals, hover tooltips, mission tracker, screen shake, wakes / sinking / fog polish, volume buses + battle music layer + new effects, chatty-captain lobby option, smarter AI, map-size-scaled win rule, first-match hints, post-match summary + Rematch, pause-menu settings, control groups and idle-ship key;
- **dependencies & tooling:** npm lockfile refreshed (typescript 7.1.2, vite 8.4.6, vitest 5.1.2, @types/node 26.6.12; `npm audit` clean), **Ruff** configured in `pyproject.toml` + pre-commit hook, Docker images bumped to `node:26-slim` / `python:3.14-slim` / `caddy:2.11` with `websockets==17.1` (see `deploy/`, local-only).

### What's new in 0.13 (quick map)
- Server (`booty/sim.py`): `alert` events (`town`/`low`/`sunk`/`map`, rate limited, team-only); `bark()` honours `cfg['chat']` (0 quiet / 1 normal = old behaviour / 2 chatty = every written line incl. holiday bosses); `EnemyAI` defends threatened towns, collects nearby gifts/wrecks, avoids hopeless fights, retreats to the nearest own town, coordinates by difficulty; win need scales with map size; own-ship state carries `cd` (reload) and `goal` (target point).
- Client renderer (`render.ts`, `fogpaint.ts`): screen shake (`addShake`, `reduceMotion`), dotted routes + goal reticles + reload crescent, `ping()` minimap/world pings, wake foam, town fire puffs, capture bursts, ships sink into the water, drifting water highlights, feathered fog, HP-bar declutter when zoomed out, adaptive quality via drawMs.
- Client HUD/flows (`hud.ts`, `input.ts`, `menu.ts`, `main.ts`): alert banners + edge arrows, hover tooltips, mission tracker chip, reload readout, tutorial hints (`booty.tut`), post-match stats + Rematch, pause-menu volume sliders / reduce-motion / hints toggles, lobby “Chatter” row, control groups (Ctrl+1..4 / Shift+1..4), `G` next idle ship, double-click select class, UI + event sounds, combat music detection.
- Sound (`synth.ts`, `audio.ts`): `volumes`/`setVolumes` (localStorage `booty.vol`), `setBattle()`, `synthBattle()` loop, new effects `alert`, `whistle`, `crackle`, `creak`, `dig`, `unwrap` (appended, existing waveforms unchanged).

The shareable bundle is built beside this folder (`../Pirate-Hexwars.zip`) by `bash make-zip.sh`.

---

## 1. What this project is

A family-friendly pirate strategy game in the spirit of the 2008 RTS **Age of Booty**: flat-top hex sea map (54 x 32 hexes), up to 8 factions, towns and lairs with cannons,
Gold/Wood income, Tier 1-3 upgrades (Sails / Cannons / Hull), fog of war, captains with personalities, treasure/bottle/castaway missions,
alliances (“Right of Parley”), and victory by holding ~55 % of the map's towns for 20 seconds (`floor((n_towns*55+50)/100) + team_members - 1`, i.e. 6 of 11 in 1 v 1, 7 of 13 at four fleets, 9 of 17 at eight). Winter / New Year edition: snowy terrain, floating sea ice, falling snow,
gold-star ships, coloured town lights and midnight clocks, collectable New Year gifts, midnight fireworks fly-bys, a decorated intro screen, procedural celebration music (Auld Lang Syne intro), and computer
holiday bosses Father Time and Baby New Year. Everything is drawn and synthesised procedurally in the browser (no art or audio files).

The game is played in a **browser** on a laptop, phone or tablet. The authoritative server is the **Blood server** (`blood/`, built to `./booty-server` by `scripts/build-server.sh`): it runs the rules and serves the built web page from the same address. The Python server (`server.py` + `booty/`) stays in the repo as the reference implementation and parity oracle.

## 2. Architecture in one picture

```
 Browser client (TypeScript, Vite, Canvas 2D)  ──WebSocket JSON──►  booty-server (Blood) ──►  blood/sim World
 (web/client/src → web/dist)                                        │                          (the only place rules run)
                                                                    ├── serves web/dist, /health, /status, /games, /campaign
                                                                    └── Python reference: server.py → booty/sim.py (same PROTO 1)
```

* **The server is authoritative.** `blood/sim` is a pure rules engine (caps `[]`, seeded RNG); the Python `booty/sim.py` is the reference/specification. `World.apply(cmd)` is the only way to change the world.
* **Clients only send commands.** `booty/net.py:sanitize` validates every field and injects the sender's faction.
* **Fog is enforced on the server.** `build_state`/`filter_events` send each team only what it can see. Unseen ships, rival resources, undiscovered ports and unknown treasure maps are never sent.
* **Rooms** use 4-letter codes, up to 8 fleets total (1-8 humans + 0-7 computer fleets, humans + ai <= 8). A dropped player keeps a seat for 90 s; rejoin uses a token saved in localStorage.
* **Ticks:** world at 30 Hz; fog-filtered state pushed to each player at 15 Hz.
* **No desktop client.** The old Python/pygame client, its launchers, `booty/game.py`, `booty/art.py`, `booty/audio.py`, `booty/config.py`, `booty/netclient.py`, `booty/cutscene*.py`, the old `web/pygbag/` spike and the desktop-only tests were removed. The remaining Python package is server-only.

## 3. Repository map

| Path | What it is |
|---|---|
| `blood/` | **Default Blood server** (`core`, `sim`, `net`, `server` packages) + 147 unit tests + black-box `server/integration_tests.py`; see `blood/README.md`, `blood/SECURITY.md`, per-package `API.md`. |
| `bench/` | Python performance baseline + Blood benchmark (`BLOOD_BENCH.md`), `protocol_parity.py` + golden chapters, `sim_golden.py` + 28-case sim/event parity oracle. |
| `scripts/build-server.sh` | Builds the Blood server to `./booty-server` (the default server binary; gitignored). |
| `server.py` | Python **reference** game server (same protocol/rules): rooms, lobby, static web serving (`safe_static`), security headers, `/health`, `/games`, rate limits, WebSocket protocol. |
| `booty/core.py` | Server constants, hex math, colours, cutscene schedule constants, 0.14 `CLASSES` / `AMMO` tables (mirrored in `web/client/src/core.ts`). No pygame/numpy. |
| `booty/sim.py` | **Rules engine:** `World`, `Ship`, `Town`, `HexGrid`, AI, missions, New Year gifts/fireworks, legacy manual cut-scene scheduling. |
| `booty/data.py` | Captains, ship names, speech lines, holiday captains (shared data used by server + tests). |
| `booty/net.py` | Wire layer: `sanitize`, `encode_cmd`, `build_welcome`, `build_state`, `filter_events`, `ConnState`. |
| `booty/__init__.py` | Package version (`0.15.0`). |
| `web/client/` | **The web client** (TypeScript + Vite + Vitest). See `web/client/README.md`. |
| `web/dist/` | Built web client, served by `booty-server --web-dir web/dist` (or the Python reference). Rebuild with `npm run build`. |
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
| `make-zip.sh` | Builds `../Pirate-Hexwars.zip` from the server/web bundle (includes built `web/dist`, `booty-server` and `deploy/` templates, no `.env`/private notes). |
| `README.md`, `START HERE - Read Me.html` | Player/host guides; keep both in sync. |

**Important:** `deploy/` (Dockerfile, compose, Caddy, systemd, install scripts, local `.env`, private deployment notes) is **local-only and git-ignored**. It is not part of the public repository and must never be committed.

## 4. Protocol summary

Full detail in `docs/PROTOCOL.md`; TypeScript types in `web/client/src/protocol.ts`.
* Server → client: `hi`, `err`, `left`, `over`, `pong`, `lobby`, `joined`, `welcome`, `s` (state).
* Client → server: `hello`, `create`, `join`, `rejoin`, `cfg`, `start`, `leave`, `ping`, `cmd`.
* Commands: `smart`, `move`, `patrol`, `stop`, `dock`, `upgrade`, `build`, `fortify`, `parley`, `parley_answer`, `break`, `hail`, `cutscene_next`.
* New in 0.13: own-ship fields `cd` (seconds to next salvo) and `goal: [x, y]` (attack/guard/quest target); `alert` events `{k:'alert', a:'town'|'low'|'sunk'|'map', text, col, pos}` filtered to the affected team; lobby/welcome `cfg.chat` (0/1/2); win need = `floor((n_towns*55+50)/100) + team_members - 1` (mirrored in `ClientWorld.winNeed`).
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
| `src/render.ts`, `src/art/*` | Map, ships, towns, particles, fog, minimap, festive decorations; sprite caching. 0.14: class silhouettes (`shipSprites(..., kind)`, `shipIcon`), per-ammo projectiles/impacts/muzzles, `highContrast`, capture rings, cloud shadows, bob/heel, single per-ammo reach ring (`classGlyph` in `minimap.ts`). 0.13: screen shake (`addShake`/`reduceMotion`), order routes + goal reticles + reload crescent, `ping()`, wakes, town fires, capture bursts, sinking, water highlights, adaptive quality (`drawMs` EMA). |
| `src/hud.ts` | In-game panels (desktop and compact phone layout with thumb-sized buttons). 0.13: alert banners + edge arrows, hover tooltips, mission tracker, reload readout, tutorial hints, post-match stats + Rematch, pause-menu volume sliders / toggles. Controller map: How to play has two tabs (`helpTab` keys/pad, `openHelp`/`helpPage`), pause menu has a **Controller map** button. |
| `src/menu.ts` | Start screen, games-waiting list, lobby, **Controls** button + controller-map overlay (`padHelp`), pad cursor flag (`padActive`) and `back()`. |
| `src/input.ts` | Mouse, keyboard, touch, touchpad/wheel heuristics, gamepad; `blocked` pauses input during a local overlay. Controller map: holding View (Back) 0.6 s opens it (`padMap` hook; a tap is still Parley), LB/RB flip help pages while it is open (`helpPage`/`helpOpen` hooks).
| `src/padmap.ts` | The controller help map drawn on the canvas (annotated pad, legend cards, how to open it) plus `drawPadCursor()` for the start menu; shared by the help screen's Controller tab and the menu's Controls overlay. |
| `src/minimap.ts` | Movable/hideable minimap (position saved in localStorage `booty.minimap`). |
| `src/core.ts`, `camera.ts`, `draw.ts`, `rng.ts`, `fogpaint.ts` | Constants/hex math, camera, Canvas helpers, seeded RNG, fog painting. 0.14: `CLASSES`, `AMMO`, `CLASS_ORDER`, `AMMO_ORDER`, `classInfo()`, `ammoInfo()` (must match `booty/core.py`). |
| `src/cutscene.ts`, `cutsceneAngels.ts`, `cutsceneEmmanuel.ts` | The three full-screen cut scenes current in the browser. |
| `src/synth.ts`, `audio.ts` | Pure-number synthesis + Web Audio engine, limiter, unlock-on-first-gesture, music modes. 0.14: effects `chain`, `grape`, `mortar`, `blast` appended with own Rng streams. 0.13: volume buses (`volumes`/`setVolumes`, `booty.vol`), battle layer (`synthBattle`/`setBattle`), effects `alert`, `whistle`, `crackle`, `creak`, `dig`, `unwrap`. |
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
# Blood server (default): check, unit tests, lint, build
(cd blood && blood check && blood test && blood lint)
scripts/build-server.sh

# Parity + benchmarks + black-box integration (needs websockets, e.g. PYTHONPATH=/tmp/wslib)
python3 bench/sim_golden.py --check
PYTHONPATH=/tmp/wslib python3 bench/protocol_parity.py --check bench/golden/ch1.json --server-cmd "./booty-server --port {port}"
PYTHONPATH=/tmp/wslib python3 blood/server/integration_tests.py
python3 bench/blood_bench.py

# Python reference server: lint + backend tests (rules, protocol, server, static safety)
ruff check booty server.py tests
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

Run the site locally: `./booty-server --web-dir web/dist` then open `http://127.0.0.1:8770` (`/health` gives JSON, `/status` is the human-readable health page). The Python reference runs the same way: `uv run server.py --web-dir web/dist`.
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
* **0.14 rules:** ship classes and ammo are on by default; `cfg.shipcls=0` / `cfg.ammo=0` restore the classic game exactly (always Brig / Round shot; digits 1-3 upgrade again). Mortar's balance: slower than round shot vs towns (2.0x dmg at 2.2x reload) in exchange for 3-hex range beyond town guns (town range is 2) and a fixed, dodgeable landing point. The Winter / New Year theme stays in 0.14 art (snow, pines, ice floes, clocks, festive ship touches) — do not switch the look to tropical.
* **Screen shake exists** since 0.13 (draw-time camera offset only; `renderer.reduceMotion` — the pause-menu “Reduce motion” toggle, localStorage `booty.motion` — turns it off).
* The user wants to be asked questions and makes go/no-go calls at phase gates.
* Keep `README.md` and `START HERE - Read Me.html` in sync.
* AI is tuned family-friendly (Easy stays beatable); **win = hold `floor((n_towns*55+50)/100)` towns (+1 per ally) for 20 s**; map 54×32; up to 8 fleets.
* Winter / New Year edition: snowy terrain, New Year gifts, Father Time & Baby New Year bosses/fireworks, midnight fireworks fly-bys, celebration music; intro/lobby plays Auld Lang Syne arrangement; matches play the 6/8 chime tune.
* Cut scenes: **no longer play during gameplay** (server schedule defaults off, no in-match Emmanuel trigger/overlay). All three remain owner-private standalone URL viewers (`?cutscene=angels`, `?cutscene=1`, `?cutscene=emmanuel`), behind the Play-with-Sound gate.
* **Emmanuel cut scene:** client-side interactive 5-beat story, O Come O Come Emmanuel hymn, Beat III prompt required, URL-only at `?cutscene=emmanuel`. The narrative explicitly makes the captain a broken sinner pointing to Christ, not a Christ figure.
* Captains have three chatter levels via lobby `cfg.chat`: 0 quiet, **1 normal (default — exactly the old rationed behaviour)**, 2 chatty (all written lines, shorter gaps). No accounts/chat/database — all state lives in server memory.
* **No saved games:** restarting the server ends rooms; backups are just the source/zip and `.env`.
* **Public repo policy:** no personal info, tokens, `.env` files, virtual environments, dependency folders or container/deploy files on GitHub; TruffleHog gates commits and pushes.

## 8b. 0.16 "Living Seas" status

M1–M8 are implemented locally (see `docs/0.16_LIVING_SEAS.md`): bounded art caches + renderer disposal, CI + `scripts/verify-all.sh`,
victory/defeat stingers + chapter epilogues + 3-star ratings, quick chat/emotes, daily seed (`cfg.seed`, "Voyage of the Day"),
Boarder ship class, Kraken hazard (`cfg.kraken`, state `kr`), and trade convoys/escort (`cv`, 8 g/s escort pay, 120 g bounty).
Both Python and Blood servers mirror every rule; `bench/golden_sim/*.json` (29 cases) and `bench/golden/ch*.json` (8 chapters ×
10 messages) were re-recorded; Blood tests 152/152, lint 0, integration 31/31, Python tests 97+ (skipping websockets-dependent),
client tsc/vitest 73/build green. Rebuild the server binary (`bash scripts/build-server.sh`) and `web/dist` (`cd web/client && npm run build`)
when deploying; the prebuilt container must be rebuilt with `./make-zip.sh` (owner's deploy flow) to pick up 0.16.

## 9. Current verified status

Verified on the dev machine (Linux, Node 22.24 / npm, Python 3.14, websockets 17.1 pure-python wheel on PYTHONPATH or `/tmp/wslib`):
* Python (0.15): `ruff check booty server.py tests` clean; **91 tests pass** (incl. `tests/test_campaign.py` 7, 0.15 structure/weather/wind/scenario/AI tests in `test_sim.py` and net tests).
* Web (0.15): `tsc --noEmit` clean; **63 Vitest tests pass** (core, protocol, emmanuel, synth 42); `npm run build` OK; real headless Chromium checks by the lead: Story screen -> ch1 briefing -> dialogue ribbon -> objective tracker -> chapter-complete + Next chapter (lobby ch2 forced rules); free play with Weather+Wind (3 storms, compass, storm ambience); island click -> build panel -> Fort built (structure panel + log); zero page errors.
* Python (0.14 baseline): `ruff check booty server.py tests` clean; **61 tests pass** (`test_sim` 32 incl. the 0.14 class/ammo/AI tests, `test_net`, `test_server`, `test_static`) — websockets-dependent tests need websockets importable (otherwise they skip).
* Web: `tsc --noEmit` clean; **54 Vitest tests pass** (core 7, protocol 8, emmanuel 6, synth 33); `npm run build` succeeds (writes `web/dist`).
* Real headless Chromium in 0.14 (Playwright-core + headless-shell with libs/fonts extracted to `/tmp`, driven by throwaway node scripts): menu -> lobby (Ships/Ammo rows toggle to classic) -> match with real mouse clicks; HUD class button bought a Sloop; keys 1-4 changed ammo; mortar fired; scoreboard, high-contrast toggle and classic mode verified; **zero page errors**. The Python Playwright e2e scripts were still not run (no python playwright package).
* **TruffleHog:** full git-history scan and working-tree scan clean (0 findings); pre-commit hooks: ruff + trufflehog pre-commit, trufflehog pre-push.
* **Blood server verified:** workspace `blood check` ok, `blood test` **147/147**, `blood lint` 0 findings; `sim_golden.py --check` 28/28 (snapshots + ordered events, all 25 event kinds, captures/objectives/wins/respawns/cutscenes); protocol parity on **all 8 chapters** ch1..ch8 (`--chapter chX --states 6`); black-box `integration_tests.py` 31/31 (static/traversal/headers, WS frames/handshake, per-IP cap, rate limits, trust-proxy, lobby/tokens, /status, graceful shutdown, Python parity); benchmarks: 8-fleet `update` avg 0.049 ms / p95 0.072 ms vs Python 2.16/3.33 ms (~44-47x), ~205-213 KiB per 8-fleet room vs ~1.1 MiB (`bench/BLOOD_BENCH.md`). Container image built and deployed (prebuilt Blood binary in `debian:bookworm-slim`, Node builds the web client): healthy and serving `/health` and `/status` (~2.9 MiB RSS). Generic deployment notes are in `docs/BLOOD_SERVER.md`; host-specific notes stay in gitignored `deploy/`.
* **Not verified in 0.15:** the Python Playwright e2e scripts, real phones/Safari/Firefox, real audio output (synthesis tested numerically only). Browser look/feel was verified with the lead's ad-hoc headless Chromium scripts, not the committed e2e suite. The ch1..ch8 stories were validated by engine tests, not played start-to-finish in a browser.

## 10. Next ideas

0. **Browser performance pass** — see `docs/BROWSER_PERF.md` for measured findings and the prioritized plan: lazy audio synthesis (first unlock currently synthesises all loops: ~10.4 s / ~27 MB measured), sprite/canvas cache budgets + disposal (`ship.ts` ~750 KB/variant, `town.ts` ~173 KB), terrain build memory (~33 MB canvas + full-size overlay), fog canvas reuse (~6.2 MB), then profile per-frame renderer allocations. Blood→wasm for audio/terrain is a later option only if needed (V8 is ~2× faster than CPython is not the case here; wasm-ld is missing locally).
1. ~~Run the Playwright e2e scripts~~ **Done 2026-12-30:** all nine `e2e_*.py` pass against the **Blood** server (Chromium 159 via
   `CHROME_BIN` / `BOOTY_SERVER` env overrides now supported in every script); stale assertions fixed (audio buffer count 42,
   minimap centre 1700, touch test stops the fleet before tapping a ship, HUD-aware ship picking). Still open: a `deploy/` container
   build and testing on real phones/Safari/Firefox.
2. Test on real phones/tablets, Safari/iPhone audio unlock and add-to-home-screen.
3. Fix the two stale `e2e_input.py` / `e2e_touch_pad.py` test issues noted above.
4. If the owner ever wants a cut scene back in matches, re-enable it explicitly via `World` config / `BOOTY_*_AT` env and add a deliberate client trigger (do not restore the old automatic schedule by accident).
5. Polish opportunities for the older Angels/Nicaea scenes are in `docs/ANGELS_CUTSCENE.md`.
