# Pirate Hexwars: The Age of Booty

A pirate strategy game for the whole family, played in the **web browser** on a laptop, phone or tablet. Explore the fog, raid ports, rescue castaways, find treasure, and hold 7 towns for 20 seconds to win. Now with a **Winter / New Year edition**: snowy seas, New Year gifts, Father Time and Baby New Year, firework battles, celebration music and midnight fireworks.

Version **0.12.28**.

The browser client (TypeScript, Canvas 2D, no install) is the **only supported client**. The Python server (`server.py`) is authoritative: it runs the game rules and serves the built web page from the same address. Desktop Python/pygame clients and launchers have been retired.

> Not comfortable with Markdown? Open **START HERE - Read Me.html** in any browser. It has the same player-facing information.

## How to play (web browser)

Open the address the host gives you (for example `https://play.example.com`, or `http://localhost:8770` locally) in Chrome, Safari, Firefox or Edge.

1. Type your captain name.
2. Press **Create a new game** (or type a friend's 4-letter game code and press **Join**). The start page also lists games waiting for captains — press **Join** next to one, no code needed.
3. The host chooses captains, computer fleets and difficulty, then presses **Start the game!**
4. On a phone or tablet, hold it **sideways**. Tap a ship to select it; tap the sea to sail; tap your own town for its menu. Two fingers drag the map and pinch to zoom. The big buttons along the bottom do the rest.
5. Tap the screen (or press any key) once to turn sound on — browsers keep sound off until you do. **M** cycles music + effects / effects only / muted.
6. To keep it on your home screen: Safari → Share → **Add to Home Screen**; Chrome → menu → **Install app**.
7. An Xbox or PlayStation controller works in the browser: left stick = cursor, **A** select, **X** command, **Start** menu.

If your connection drops, or you close the page, open the same address again within about a minute and you rejoin automatically.

## Running it locally (developer / host)

Build the web client once (Node 20+), then start the server:

```bash
cd web/client
npm ci
npm run build               # writes ../dist
cd ../..
uv run server.py --web-dir web/dist
```

Open **http://127.0.0.1:8770** (health check: `http://127.0.0.1:8770/health`). This is the TypeScript web client, served by the Python game server. For a live-reload frontend during development, run `npm run dev` in `web/client` and open the Vite address with `?server=127.0.0.1:8770`. To accept connections from other machines, pass `--host 0.0.0.0` (put a TLS reverse proxy in front for the internet).

## How to play controls

| Mouse / keyboard | What it does |
|---|---|
| Click a ship (drag a box for several) | Select |
| Right-click the sea | Sail there |
| Right-click an enemy ship or town | Attack it |
| Right-click your own town | Guard it |
| Right-click a red **X**, a bottle or a raft | Go on a mission: dig up treasure or rescue castaways for a free ship |
| Sail next to your own town, then `1` `2` `3` | Upgrade Sails, Cannons or Hull |
| `B` | Build a new ship |
| Mouse wheel / `W` `A` `S` `D` | Zoom / scroll the map |
| `Esc` | Menu |
| `Q` / `Tab` / `Space` | Select whole fleet / cycle ships / focus selection |
| `C` / `T` / `P` / `U` / `L` / `K` / `N` / `H` | Stop / dock / patrol / fortify / parley / break alliance / minimap / help |

## New Year on the seas

* **Winter looks:** snow-covered islands and rooftops, snow-laden pine trees, floating sea ice and gently falling snow. Ice is decoration only — ships sail right over it.
* **New Year gifts:** gift boxes appear on the sea. Sail next to one to open it for bonus gold, wood, a free upgrade, or emergency repairs for your whole fleet. Midnight fireworks burst across the sky during a match and drop fresh gifts.
* **Holiday legends:** **Father Time** and **Baby New Year** command their own ships (`Father Time's Hourglass` and `Baby New Year's Firework`) in every match with computer fleets. They hunt human captains across the map and pelt passing ships with fireworks that dazzle and slow them. Father Time's ship is extra tough; Baby New Year's is extra fast.
* **Festive touches:** gold stars and party streamers on the ships, coloured lights and a gold midnight clock on the towns, chimes, and a Winter / New Year edition intro screen with decorated trees, gifts, midnight clocks and Father Time & Baby New Year portraits.
* **Celebration music:** a bright 6/8 chime melody plays during the match, while the start / lobby screens play a warm arrangement of **Auld Lang Syne** (celesta, strings and chimes — no shanty drums).
* **Owner cut scenes (direct links only):** the Christmas cut scenes no longer play during matches or pause the game. They are still available if you open their direct URLs, behind a **Play with Sound** gate: **`/?cutscene=angels`** (alias `?cutscene=2`), **`/?cutscene=1`**, and **`/?cutscene=emmanuel`** (alias `?cutscene=3`).

### The Angels' Song — Peace on Earth, Goodwill to Men (54 s)

A lone rough voice in a crow's nest sings **“Hark! The Herald Angels Sing”**; the rival crew joins in harmony; the cannons are hauled back and the fuses doused with seawater; above the silent ships the heavenly host sings *“Glory to God in the highest, and on earth peace, goodwill toward men!”* (Luke 2:14). Music: a 54-second arrangement of **“Hark! The Herald Angels Sing” (Mendelssohn)**. Watch standalone at **`/?cutscene=angels`** (alias `?cutscene=2`).

### The Christmas cut scene (119.4 s)

An eight-chapter scene:

1. **The Star over Bethlehem** — “And the Word became flesh.”
2. **The Council of Nicaea, A.D. 325** — Arius argues that “there was a time when He was not.”
3. **The argument** — Bishop Nicholas of Myra answers: “Blasphemy! He is begotten, not made — true God from true God!”
4. **The punch** — as the old Christmas tradition tells it, Nicholas strikes Arius in the nose; a close-up shows the fist, the swollen red nose, the flying scroll and the gasping council.
5. **The Nicene Creed** — “We believe in one Lord Jesus Christ, the only Son of God, begotten, not made, of one being with the Father,” with John 1:14.
6. **Martin Luther's Christmas word** — “For in Christ all is ours; His birth is our birth, His life is our life, His death is our death, His resurrection is our resurrection.” — Martin Luther.
7. **The true Gift — not the gifts** — wrapped presents, gold, frankincense, myrrh and pirate booty give way to Christ come to life, Christ crucified and risen (Romans 4:25).
8. **Now they understood — and knelt:** repentant pirate captains bow their heads and pray. *“Thanks be to God for his inexpressible gift!”* (2 Corinthians 9:15).

> Historical note: the punch/slap of Arius by Nicholas is a traditional Christmas legend (not recorded by contemporary historians); the Council of Nicaea itself did condemn Arius's teaching and confessed Jesus Christ as true God and true man.

**Sound & music:** a slow **Gothic hymn arrangement of “O Come, O Come Emmanuel” (Veni Emmanuel)** — cathedral organ, choir and tolling bells. Watch standalone at **`/?cutscene=1`**.

### Emmanuel: The Captain Steps Down (5 beats)

**“Emmanuel — God with Us” (Philippians 2:6–8).** Christmas Eve in a fog-shrouded bay: two rival galleons stand locked with cannons run out. A proud captain on his raised quarterdeck (his “throne”) looks down on his shivering crew and wounded prisoner. Across the dark water a lone trembling voice from the enemy crow's nest sings **“O Come, O Come, Emmanuel”**. The captain looks at his blood-stained hands and draws out a worn pocket Bible and wooden cross. He removes his feathered tricorn, unbuckles his cutlass and sheds his gold-trimmed coat; down on the wet main deck he kneels beside the lowest deckhands and the captured enemy sailor, tearing his own clean linen sleeve to bandage a wounded arm. The rival captain lowers his spyglass and removes his hat; both ships lower their Jolly Rogers and close their gunports; clouds part around a single bright star over a neutral sandbar where both crews gather around a driftwood fire. The captain points to **Christ, not himself**: *“Look at me, lads. A thief, a murderer, and a proud old fool. Tonight, I don't need you to fear me. Tonight, we celebrate a King who left a throne higher than any ship's mast to come down into the mud for wretches like us.”* The closing shot lifts every eye to the star — the captain is a broken sinner who needs the Savior, never a stand-in for Him.

**Open it:** **`/?cutscene=emmanuel`** (alias `?cutscene=3`). Click **Play with Sound** (the O Come, O Come Emmanuel hymn starts), then:

* **Click / tap** the story or press **Space / Enter** to complete the typewriter line and advance.
* Press **▶ Continue** (top right) to skip a chapter, or **ArrowRight** to skip; **Finish** on the last beat tears it down cleanly.
* At **Beat III**, click the pulsing gold prompt **`[ Step Down from the Quarterdeck ]`** (or press **Space**) — the story waits for you, then the captain lays aside hat, cutlass and coat and walks down the stairs.
* **Esc** or **< Menu** returns to the start screen.

The scene is URL-only: it no longer has an in-match key, query trigger or date-based auto-play.

## Playing with the family online

One person runs the small game server (`server.py`), then everyone opens the address in a browser. Up to 8 people can play. In the lobby the host sets captains, computer fleets, difficulty and whether the room is listed on the start page. You can be rivals, or sail close to another captain and press **L** (or **Back** on a controller) to use the **Right of Parley** and become a team; press **K** to leave an alliance. If your internet drops, the game tries to reconnect for a minute; reopening the page within that window rejoins your match automatically.

## For developers

* **`docs/HANDOFF.md`** — architecture, repo map, how to run everything, verified status and decisions. Start here when picking the project up again.
* **`docs/ANGELS_CUTSCENE.md`** — notes for the cut scenes in the TypeScript web client.
* **`docs/PROTOCOL.md`** — wire protocol (WebSocket messages, commands, fog rules, `/games`).
* **`web/client/README.md`** — web client source map and build commands.

### Tests

```bash
# Python backend/server tests (rules engine, protocol, server, static serving)
uv run --with websockets python -m unittest discover -s tests

# Web client type-check, unit tests and build
cd web/client
npx tsc --noEmit
npx vitest run
npm run build

# Browser end-to-end checks (Chromium + Playwright + real server)
uv run --with websockets --with playwright python web/client/tests/e2e_emmanuel.py
uv run --with websockets --with playwright python web/client/tests/e2e_flow.py
```

### Secret scanning / pre-commit

This repository uses **TruffleHog** to block secrets before they reach GitHub. The hooks are configured in `.pre-commit-config.yaml`:

```bash
pre-commit install --install-hooks
pre-commit install --hook-type pre-push
# manual scans:
scripts/trufflehog-scan.sh pre-commit   # changes since HEAD
scripts/trufflehog-scan.sh all          # entire git history
```

The pre-commit hook scans what is about to be committed; the pre-push hook scans the full history. TruffleHog must be installed (`trufflehog --version`). Never commit `.env` files, credentials, private keys, virtual environments or local deployment/container files; `.gitignore` already excludes them.

The game saves nothing on disk: restarting the server ends running rooms. All graphics and sounds are drawn and synthesised procedurally in the TypeScript client; the server is pure Python rules + WebSocket/HTTP.

## Sharing / packaging

* Build the web client (`cd web/client && npm run build`) so `web/dist` is current.
* `make-zip.sh` builds a shareable `../Pirate-Hexwars.zip` of the server/web bundle (excluding local container/deploy files, caches and virtual environments).
