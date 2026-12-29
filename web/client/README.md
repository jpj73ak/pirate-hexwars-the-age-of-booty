# Pirate Hexwars: The Age of Booty web client (TypeScript + Vite + Canvas 2D)

The browser version of the game. It never runs game rules: it connects to the game server (the Blood server `blood/` built to `./booty-server` by default; the Python `server.py` is the reference), sends commands and draws what the server tells it.

    cd web/client
    npm ci                  # once
    npm run dev             # live-reload at http://localhost:5173 (use ?server=127.0.0.1:8770 to point at a game server)
    npm run build           # type-check + build into ../dist   (booty-server --web-dir web/dist serves it)
    npm test                # unit tests (vitest)

Source map: `src/protocol.ts` message types - `world.ts` mirror of the match - `render.ts` map drawing - `cutscene.ts` the Christmas cut scene (`?cutscene=1` opens it alone) - `cutsceneAngels.ts` The Angels' Song (`?cutscene=angels` opens it alone) - `cutsceneEmmanuel.ts` **Emmanuel: The Captain Steps Down** (`?cutscene=emmanuel` opens it alone; interactive Beat III prompt) - `art/` ships, towns, portraits, terrain, `festive.ts` (snow, New Year gifts, midnight clocks, fireworks) -
`hud.ts` panels - `menu.ts` start screen and lobby - `input.ts` mouse, touch and controller - `synth.ts` + `audio.ts` sound - `main.ts` wiring.

All cut scenes are standalone URL-only viewers (`?cutscene=angels`, `?cutscene=1`, `?cutscene=emmanuel`) and no longer play during matches. Cut-scene notes: `../../docs/ANGELS_CUTSCENE.md`. Emmanuel architecture: `../../docs/HANDOFF.md` section 6.
Project overview and how to pick the work up again: `../../docs/HANDOFF.md`.

Browser end-to-end tests live in `tests/*.py` (Playwright + Chromium against a real server), for example:
`uv run --with websockets --with playwright python web/client/tests/e2e_flow.py`
