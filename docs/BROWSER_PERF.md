# Browser client performance findings and next steps

Status: **P0 done (lazy audio), P1/P2 open** (2026-12-30). The Blood rewrite covered the server only; the browser
client (`web/client/`, TypeScript + Vite + Canvas 2D + Web Audio) is otherwise unchanged. This note records the earlier browser
cost investigation and a concrete optimisation plan.

**P0 delivered:** `AudioEngine` (`web/client/src/audio.ts`) now synthesises only the effects (~42 small buffers) on unlock and builds
each background loop lazily the first time its mode/layer is actually requested (`ensureLoop`/`applyBackground`, one `setTimeout` per
loop). Measured in headless Chromium against the Blood server: heap after unlock **~73 MB → ~8 MB**, worst frame gap while building
**~290 ms → ~34 ms**, ambience+music playing ~0.1 s after ready; `e2e_audio.py` all green. Loops never used (angels/hymn/battle/storm)
are never built unless requested. The remaining P1/P2 items below are unchanged.

## Measured costs (earlier browser profiling pass)

Measured in Chromium on the dev machine; re-measure before/after with a repeatable script (see "How to measure" below) — treat
these as relative magnitudes, not exact guarantees.

| Item | Where | Observed cost |
|---|---|---|
| Audio unlock (first gesture) | `AudioEngine.build()` in `web/client/src/audio.ts` | **~10.4 s** of main-thread synthesis and **~27 MB** of audio buffers generated all at once |
| — `synthAngels()` | `synth.ts` | ~5.9 s / ~9.1 MB |
| — `synthIntro()` | `synth.ts` | ~2.34 s / ~4.4 MB |
| — `synthHymn()` | `synth.ts` | ~0.93 s / ~5.4 MB |
| — `synthMusic()` | `synth.ts` | ~0.49 s / ~3.1 MB |
| — `synthEffects()` | `synth.ts` | ~0.42 s / ~2.3 MB |
| — plus ambience, battle, storm | `synth.ts` | remainder of the ~10.4 s / ~27 MB |
| Terrain canvas | `buildTerrain()` in `web/client/src/art/terrain.ts` | **~33 MB** for the full-size `3400×2426` canvas (`WORLD_W*scale × WORLD_H*scale`, packed RGBA), plus a same-size temporary overlay canvas during the build (`ovc`) |
| Fog-of-war canvases | `FogPainter` in `web/client/src/fogpaint.ts` | **~6.2 MB** (3 canvases at `FOG_FS=4`: `852×608` each) |
| Ship sprites | `web/client/src/art/ship.ts` (`cache`) | **~750 KB per variant** `(faction, kind, sails, cannons, hull)`; cached for the lifetime of the page, never cleared in practice |
| Town sprites | `web/client/src/art/town.ts` (`cache`) | **~173 KB per `(owner, kind, tier)`**; cached for the lifetime of the page, no clear function |
| Portrait/struct/icon caches | `art/portrait.ts`, `art/structs.ts`, `art/ship.ts`, `art/helpers.ts` | Also module-level `Map`s; `clearShipCache`, `clearStructCache`, `clearSoftCache` exist but are not called anywhere; no clear for portraits/towns |

Key code facts:
* `AudioEngine` is a singleton (`web/client/src/audio.ts`). On the first user gesture `unlock()` starts `build()`, which
  sequentially synthesises **every** effect and every background loop (`amb`, `music`, `intro`, `hymn`, `angels`, `battle`,
  `storm`) and keeps all `AudioBuffer`s in `buffers`/`bg` for the whole session — even if the player never opens the Story
  cutscenes. `synth*.ts` buffers are stored at 22,050 Hz mono/stereo.
* `startMatch()` (`web/client/src/main.ts`) creates a new `Renderer(canvas, world)` for every match. `Renderer` builds fresh
  terrain (`buildTerrain`, scale `0.6` only when `navigator.deviceMemory < 3`, else `1`), a fresh `FogPainter`, and the old
  renderer is dropped (GC-dependent); module-level sprite caches survive across matches and rooms.
* Sprite cache hits/misses: `shipSprite()` / `townSprite()` / `portrait()` / `structSprite()` draw once and `cache.set(key, cv)`.
  Their `Canvas` backing stores add up over a long session (different factions, ship classes/upgrade tiers, town tiers, captains).

## Why no Blood/WASM in the client (yet)

* A dense sin/exp loop microbenchmark on this machine: Node/V8 0.60 s vs Blood native 0.32 s (~2×). Against V8, Blood is not
  40× — the huge win was against CPython for the server.
* Client frame cost is dominated by Canvas 2D rasterisation (terrain/fog/ship/town/HUD draws), which a wasm module cannot speed up
  directly; audio synthesis and terrain generation are the only CPU-heavy pure-JS spots and are both addressable in TypeScript.
* `wasm-ld` is not installed locally, so `blood` wasm builds are blocked anyway; `pkg/ui` native linking is refused locally due to
  a Clang include-path issue. Revisit wasm only if profiling after the TS optimisations shows a real remaining hotspot (e.g.
  `synthAngels`/`synthIntro` or terrain generation), and accept it would need exact RNG/audio parity with the TS `synth` outputs.

## Recommended order (browser)

### P0 — Lazy audio synthesis (biggest quick win)
Goal: make the first tap fast and stop allocating audio the session may never use.

1. In `AudioEngine`, build **effects only** on unlock (`synthEffects()` ~0.42 s / ~2.3 MB) — or even just the handful of core
   effects; build each background loop on demand when `applyBackground()`/`setMode` first needs it:
   * `amb`/`music` only when entering the menu/normal music;
   * `battle` when a match with battle conditions starts; `storm` only when the `storm` flag/lobby weather is on;
   * `intro`, `hymn`, `angels` only when those modes/cutscenes are actually requested.
2. Show a subtle "sound loading" state (or keep silent) until a requested buffer is ready; do not block the UI thread for 10 s.
3. Free large unused loop buffers (e.g. unload `angels`/`hymn` after leaving cutscenes) and reuse `AudioBuffer`s per session.
4. Keep synthesis outputs deterministic/identical to the existing tests (`web/client/tests/synth.test.ts` asserts seeds/hashes);
   add tests that only the requested buffers are built.
Expected: first unlock ~0.4 s / ~2.3 MB instead of ~10.4 s / ~27 MB; memory scales with what the player actually uses.

### P1 — Sprite/canvas cache budgets and eviction
1. Add byte-aware LRU caps to module caches: `art/ship.ts` (~750 KB/entry!), `art/town.ts` (~173 KB/entry), `art/portrait.ts`,
   `art/structs.ts`, `art/helpers.ts` (`soft` glow cache). A budget of e.g. 16–24 MB for match sprites + small caps for icons/portraits
   would avoid growth over a long session while keeping the current match hot.
2. Add the missing `clearTownCache()`/`clearPortraitCache()` (and expose a `clearAllArtCaches()`), call eviction when leaving a
   match/session is clean; prefer LRU over clearing everything so the menu stays fast.
3. Reuse the `Renderer`'s terrain when the map is unchanged? At minimum explicitly drop the previous terrain/fog references on
   `leaveToMenu()`/`startMatch()` and null canvases' `width`/`height` on dispose (helps browsers release backing stores immediately).
4. Add a quick unit test for cache eviction (put N entries, over-budget drops oldest, no unbounded growth).

### P1 — Terrain build memory
1. `buildTerrain()` allocates a full-size `cv` plus a full-size transparent overlay `ovc` (~33 MB each at scale 1) and draws the
   shoreline halos through it. Draw the halos directly onto another scratch at lower resolution or split the build so only one
   full-size canvas exists at a time; release `ovc` (`width=height=0`) as soon as it is composited.
2. Lower the default scale (`0.75–0.85`) or extend the low-memory heuristic beyond `deviceMemory < 3` (e.g. respect a setting or
   `navigator.deviceMemory <= 4`); measure visual difference and CPU draw cost.
3. Consider building terrain lazily at first match (not on menu) and freeing it with the renderer (see P1 cache disposal).

### P2 — Fog/render reuse and per-frame allocations
1. Reuse `FogPainter`'s three canvases across a session (or resize/clear instead of reallocating per renderer); currently each
   match allocates ~6.2 MB again.
2. Profile `Renderer` frame time with Chrome Performance/DevTools on a large battle + storms. Look for per-frame array/object
   allocations (particles, floating text, minimap, HUD strings, event arrays) and cache gradients/paths where hot. The earlier
   client pass did not yet profile steady-state frame cost systematically.
3. Check the minimap render path (`render.ts` minimap + `terrain.mini` + fog canvas) and HUD text layout, which are drawn every frame.

### P3 — Optional Blood/WASM
Only if P0–P2 still leave a measurable hotspot: extract the specific kernel (e.g. audio synthesis or terrain generation) to
Blood→wasm, keeping byte-identical output with the TS implementations and a TS fallback. Requires installing `wasm-ld` and
benchmarking in the browser first.

## Other client / project items spotted (not browser perf)

* Pre-existing stale/flaky browser e2e notes in `docs/HANDOFF.md`: `e2e_input.py` minimap assertion (`abs(cx - 1160) < 260`) is
  stale after the map grew to 54×32 (`WORLD_W = 3400`, minimap centre maps to world x = 1700); `e2e_touch_pad.py` can flake on random maps when the selected ship
  spawns under a HUD region. Worth fixing when touching the client.
* The upstream Python Playwright scripts (`e2e_*.py`) were not run in the 0.15 session (no Python playwright package at the
  time); Chromium is at `$HOME/.local/chromium`.
* Mobile/touch polish and PWA offline shell remain roadmap items; audio lazy-loading needs a clear UX for "tap to load sound".

## How to measure next time (before/after)

1. Use Playwright or a small Node/Chromium script against a local server (`./booty-server --web-dir web/dist`):
   * **Audio unlock:** time from first pointer/key event to `audio.ready === true`; measure wall clock and, where available,
     `performance.memory.usedJSHeapSize` before/after, plus `performance.now()` around `AudioEngine.unlock`/`build`.
   * **Long-session memory:** open the menu, start/leave 3–5 matches with different factions/classes/tiers (or simulate cache
     fills), snapshot heap (`performance.memory` or DevTools `Memory` / `HeapProfiler`), compare against the baseline numbers above.
   * **Terrain/fog:** check canvas backing store sizes (`canvas.width*canvas.height*4` for each full-size canvas) and peak JS heap
     around `startMatch()`.
   * **Frame time:** Chrome Performance trace on an 8-fleet battle with storm+wind; report p95 frame time and long tasks.
2. Keep a small reproducible probe in `bench/` if this becomes a recurring optimisation loop (e.g. `bench/browser_perf.py` or a
   Node script), similar to `bench/blood_bench.py`.
3. After changes, run `cd web/client && npx tsc --noEmit && npx vitest run && npm run build` and the browser e2e scripts;
   rebuild `web/dist` and the zip (`scripts/build-server.sh && ./make-zip.sh`) for deployment.

## Source pointers

* `web/client/src/audio.ts` — `AudioEngine` singleton, `unlock()`, `build()`, `applyBackground()`, `play()`, `pump()`.
* `web/client/src/synth.ts` — `synthEffects`, `synthAmbience`, `synthHymn`, `synthIntro`, `synthAngels`, `synthMusic`, `synthBattle`,
  `synthStorm` (22050 Hz).
* `web/client/src/art/terrain.ts` — `buildTerrain(cells, order, seed, scale)`; full-size canvas + overlay.
* `web/client/src/fogpaint.ts` — `FogPainter` (`FOG_FS = 4`, three canvases).
* `web/client/src/render.ts` — `Renderer`, `lowMem` check (`deviceMemory < 3`), minimap/fog compositing.
* `web/client/src/art/ship.ts`, `town.ts`, `portrait.ts`, `structs.ts`, `helpers.ts` — module-level sprite caches and clear helpers.
* `web/client/src/main.ts` — `startMatch()` / `leaveToMenu()` (renderer lifecycle; module caches survive).
