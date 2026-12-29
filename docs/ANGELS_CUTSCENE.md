# Cut scenes in the web client (TypeScript)

The legacy Python desktop storyboards (`booty/cutscene.py`, `booty/cutscene_angels.py`) and the desktop client were retired — the **TypeScript web client is the sole client**. This file keeps the visual/audio notes for the two legacy cut scenes; the interactive Emmanuel scene is documented in `docs/HANDOFF.md` section 6. All three are now standalone URL-only viewers — they no longer play automatically during matches.

## 1. Where everything lives (web only)

| Concern | File |
|---|---|
| Storyboard, Nicaea / true-Gift (119.4 s, 8 chapters) | `web/client/src/cutscene.ts` (`drawCutscene`, `drawCutsceneGate`, `cutsceneHit`, `nextChapter`) |
| Storyboard, The Angels' Song (54 s, 7 chapters) | `web/client/src/cutsceneAngels.ts` (`drawAngels`, `angelsNextChapter`, `angelsHit`) |
| Storyboard, Emmanuel: The Captain Steps Down (5 beats, interactive) | `web/client/src/cutsceneEmmanuel.ts` (`EmmanuelCutscene`, `EMMANUEL_BEATS`) |
| Shared Canvas helpers / 1280×720 stage | `cutscene.ts`: `CW`, `CH`, `buf`, `windowA`, `ease`, `poly`, `circle`, `ell`, `line`, `rrect`, `txt`, `wrap`, `glow`, `sky`, `blit`, `stars`, `snowfall`, `caption`, `vignette` |
| Timings / constants | `web/client/src/core.ts`: `ANGELS_AT`, `ANGELS_CHAPTERS`, `ANGELS_DUR`, `CUTSCENE_AT`, `CUTSCENE_SPEED`, `CUTSCENE_CHAPTERS`, `CUTSCENE_DUR` |
| Music synthesis | `web/client/src/synth.ts`: `synthAmbience`, `synthMusic`, `synthIntro` (Auld Lang Syne, New Year intro), `synthHymn` (O Come, O Come Emmanuel, 32 s loop), `synthAngels` (Hark! The Herald Angels Sing, 54 s) |
| Playback / modes | `web/client/src/audio.ts`: modes `normal` (match chime tune), `intro` (Auld Lang Syne), `hymn` (Nicaea + Emmanuel), `angels` (Hark!) |
| Server scheduling | `booty/core.py` constants + `booty/sim.py` (`update`, `cmd_cutscene_next`, `end_cutscene`) + `booty/net.py` (`build_state` sends `cut: [t, dur, kind]`) |
| Client wiring | `web/client/src/main.ts` (`watchingCut`, `watchingEmmanuel`, `cutGate`, `cutsceneHit`, `drawCutsceneGate`), `world.ts` (`cutscene`) |
| Tests | `web/client/tests/core.test.ts`, `synth.test.ts`, `protocol.test.ts`, `emmanuel.test.ts`, `e2e_*.py`; server side `tests/test_sim.py` |

**Gameplay scheduling is OFF by default** (`ANGELS_AT`/`CUTSCENE_AT` defaults are `-1`) — the old 8 s / ~70 s automatic plays no longer happen. The server code remains for manual/test scheduling with `BOOTY_ANGELS_AT` / `BOOTY_CUTSCENE_AT` or explicit test config.

## 2. Timings

`ANGELS_CHAPTERS = (0.0, 7.5, 15.0, 23.0, 31.0, 39.0, 46.5, 54.0)`

| Chapter | Beat | Scene window (cross-fade ~0.5 s) | Draw function |
|---:|---|---|---|
| 1 | Silent night, two rival ships, lone voice begins | 0.00 – 7.55 | `sceneWide` |
| 2 | Lone rough voice in the crow's nest | 7.25 – 15.05 | `sceneCrowsNest` |
| 3 | Rival crew joins in harmony | 14.75 – 23.05 | `sceneHarmony` |
| 4 | Cannons hauled back (camera pan) | 22.75 – 31.05 | `sceneCannons` |
| 5 | Fuses doused with seawater | 30.75 – 39.05 | `sceneDouse` |
| 6 | Heavenly host / Glory to God | 38.75 – 46.55 | `sceneHost` |
| 7 | Peace on earth — handshake, dove, flags | 46.25 – 54.0 | `scenePeace` |

`CUTSCENE_STORY_CHAPTERS = (0.0, 7.0, 16.5, 33.0, 46.0, 55.5, 68.0, 84.5, 95.5)` divided by `CUTSCENE_SPEED = 0.8` gives the 8 Nicaea chapter times.

Music: `synthAngels()` is a 54 s arrangement of **“Hark! The Herald Angels Sing” (Mendelssohn)** in G major (lone rough solo → second voice → rival crew harmony → full choir + organ → Amen); sea wash + two bucket splashes at ≈32.05 s and ≈35.25 s. `synthHymn()` is a 32 s seamless D-minor **“O Come, O Come Emmanuel” (Veni Emmanuel)** organ/choir/bell loop used for both the Nicaea scene and Emmanuel.

## 3. Previewing quickly

```bash
cd web/client && npm run build && cd ../..
./booty-server --web-dir web/dist   # or: uv run server.py --web-dir web/dist (Python reference)
# open http://127.0.0.1:8770/
#   ?cutscene=angels  (The Angels' Song, Play-with-Sound gate)
#   ?cutscene=1       (Nicaea / true Gift, Play-with-Sound gate)
#   ?cutscene=emmanuel  (Emmanuel: The Captain Steps Down, Play-with-Sound gate)
```
It is URL-only now: no in-match key, query trigger, dev hook or Dec 24–25 auto-play.

Useful `window.__booty` hooks during checks: `frames`, `fpsAvg`, `drawMs`, `watchingCut`, `cutsceneT`, `cutsceneKind`, `cutGate`, `emmanuel` (controller fields: `beatIndex`, `beatTime`, `awaitingPrompt`, `promptTriggered`, `promptElapsed`, `done`, `currentLine`, `typedChars`), `audio` (`state`, `ready`, `generated`, `plays`, `hymnOn`, `angelsOn`, `introOn`, `bgPlaying`), `menuObj`.

## 4. Editing gotchas

* **Canvas 2D:** `buf(name)` caches offscreen canvases and clears them. Use unique names per scene (`emm_stage`, `emm_scene`, `emm_close` in Emmanuel; `p`, `tmp`, `tmp2`, `scene` in `cutscene.ts`). Many helper fills accept CSS `rgb()/rgba()` strings; canvas gradients are assigned via the shared `poly`/`rrect` fill parameter (typed as `string`, cast when passing a gradient).
* **Stage:** all three cut scenes render a fixed **1280×720** virtual stage with `Math.min(vw/CW, vh/CH)` letterboxing; hit-testing converts CSS pixels back to stage coords (`cutsceneHit` for the old two, `EmmanuelCutscene.hit` for Emmanuel).
* **No screen shake.**
* **Typography:** Georgia/Times serif for cut-scene text; dialogue boxes dark navy with gold borders; title block sits at y≈70–138 so it does not collide with pips (y=30), top-right Continue (x=CW-246..CW-22, y=16..64), top-left Menu (x=18..174, y=16..60).
* **Audio/gates:** browsers block audio until a gesture; standalone `?cutscene=…` shows the gold **Play with Sound** gate (`drawCutsceneGate(ctx,vw,vh,'xmas'|'angels'|'emmanuel')`). When active, `main.ts` calls `audio.setHymn/setAngels/setIntro` according to `wantBg`; on teardown it returns to intro/menu or normal match music.
* **Emmanuel interactive Beat III:** the story freezes at `promptAt` (`awaitingPrompt = true`); the gold prompt rect is `{x:390,y:430,w:500,h:58}` on the stage. `advance()` / Space only triggers the prompt; after `promptTriggered`, `promptElapsed` drives hat → cutlass → coat → stair walk in `sceneStepDown`. Keep that sequence intact when polishing art.
* **No in-match cut scenes:** neither the server-scheduled scenes nor Emmanuel run during matches anymore; all three are standalone URL viewers with the Play-with-Sound gate.

## 5. Polish ideas (optional)

* Older Angels/Nicaea scenes: more varied angel silhouettes, richer ship/sea detail, perspective gun deck, stronger dousing/steam, a pull-back on the finale; keep 54 s / 119.4 s timings and splash cues aligned with the synths.
* Emmanuel: add subtle snow/sleet particles on the quarterdeck, reflections of the star in wet planks, gentle breathing/beard sway, richer coat drape over the rail, and extra crew faces catching starlight in the closing shot. Keep the clear gospel contrast: the captain is a bloodstained sinner pointing to Christ, never a Christ-figure.
* Music polish: more realism in the solo/choir formants, reverb and organ registration without changing the loop lengths (54 s / 32 s).

## 6. Checks before handing back

```bash
uv run --with websockets python -m unittest discover -s tests
cd web/client && npx tsc --noEmit && npx vitest run && npm run build
cd ../.. && uv run --with websockets --with playwright python -W ignore web/client/tests/e2e_emmanuel.py
```
