# Pirate Hexwars: The Age of Booty

A pirate strategy game for the whole family, played in the **web browser** on a laptop, phone or tablet. Explore the fog, raid ports, rescue castaways, find treasure, and hold most of the towns for 20 seconds to win. Now with a **Winter / New Year edition**: snowy seas, New Year gifts, Father Time and Baby New Year, firework battles, celebration music and midnight fireworks.

Version **0.15.0** — **“Forts & Stories”**: island forts, watchtowers and harbours you can build or capture, whirlpools, storms and a trade wind, and an 8-chapter story campaign (*The Age of Booty*) for 1–6 captains.

The browser client (TypeScript, Canvas 2D, no install) is the **only supported client**. The authoritative game server is the **Blood server** (`blood/`, built to `./booty-server` by `scripts/build-server.sh`): it runs the game rules and serves the built web page from the same address. The Python server (`server.py` + `booty/`) remains in the repo as the reference implementation and parity oracle. Desktop Python/pygame clients and launchers have been retired.

> Not comfortable with Markdown? Open **START HERE - Read Me.html** in any browser. It has the same player-facing information.

## How to play (web browser)

Open the address the host gives you (for example `https://play.example.com`, or `http://localhost:8770` locally) in Chrome, Safari, Firefox or Edge.

1. Type your captain name.
2. Press **Create a new game** (or type a friend's 4-letter game code and press **Join**). The start page also lists games waiting for captains — press **Join** next to one, no code needed.
3. The host chooses captains, computer fleets, difficulty, captain chatter, whether ships and ammunition are *classes / all types* or *classic*, **Weather** (storms) and **Wind** (trade wind) — or picks a **Voyage** story chapter — then presses **Start the game!**
   For the story, press **Story: The Age of Booty** on the start screen: pick a chapter, then **Set sail** (solo) or **Crew** (co-op for up to 6 captains; friends join with the game code).
4. On a phone or tablet, hold it **sideways**. Tap a ship to select it; tap the sea to sail; tap your own town for its menu. Two fingers drag the map and pinch to zoom. The big buttons along the bottom do the rest.
5. Tap the screen (or press any key) once to turn sound on — browsers keep sound off until you do. **M** cycles music + effects / effects only / muted; the pause menu (**Esc**) has Master / Music / SFX volume sliders, **Reduce motion**, **Hints** and **High contrast** toggles.
6. To keep it on your home screen: Safari → Share → **Add to Home Screen**; Chrome → menu → **Install app**.
7. An Xbox or PlayStation controller works in the browser: left stick = cursor, **A** select, **X** command, **Start** menu. **Start → Controller map** opens the full controller map; **hold View (Back)** for half a second opens it straight from the sea (a tap is still Parley). **H** then the **Controller** tab shows it with a keyboard, and the start screen has a **Controls** button. On the start screen a controller can also drive the gold cursor (stick moves, **A** clicks, **B** goes back).

If your connection drops, or you close the page, open the same address again within about a minute and you rejoin automatically.

## Running it locally (developer / host)

Build the web client once (Node 20+), then start the server:

```bash
cd web/client
npm ci
npm run build               # writes ../dist
cd ../..
scripts/build-server.sh     # builds the Blood server to ./booty-server (needs the Blood toolchain)
./booty-server --web-dir web/dist
```

Open **http://127.0.0.1:8770** (health check: `http://127.0.0.1:8770/health`, human-readable status page: `http://127.0.0.1:8770/status`). This is the TypeScript web client, served by the Blood game server. For a live-reload frontend during development, run `npm run dev` in `web/client` and open the Vite address with `?server=127.0.0.1:8770`. To accept connections from other machines, pass `--host 0.0.0.0` (put a TLS reverse proxy in front for the internet). Server options and environment variables (`BOOTY_HOST`, `BOOTY_PORT`, `BOOTY_WEB_DIR`, `BOOTY_ALLOW_ORIGIN`, `BOOTY_MAX_PER_IP`, `BOOTY_TRUST_PROXY`) are listed in `blood/README.md`.

The Python reference server still runs the same protocol: `uv run server.py --web-dir web/dist` (used by the parity tests in `bench/`).

## How to play controls

| Mouse / keyboard | What it does |
|---|---|
| Click a ship (drag a box for several) | Select |
| Right-click the sea | Sail there |
| Right-click an enemy ship or town | Attack it |
| Right-click your own town | Guard it |
| Right-click a red **X**, a bottle or a raft | Go on a mission: dig up treasure or rescue castaways for a free ship |
| Sail next to your own town, then click the green cards | Upgrade Sails, Cannons or Hull (with ammo on, keys `1`–`4` pick ammunition; with *Ammo: round only* they still upgrade) |
| `B` / the Build row | Build a Brig (`B`) — or click **Sloop / Brig / Galleon** in the Build row |
| `1` `2` `3` `4` (or the Ammo row) | Ammunition for the selected ships: Round / Chain / Grape / Mortar |
| Hold `Tab` | Scoreboard: every team's towns held, towns needed, ships and losses |
| Click an island next to one of your ships | Build a **Fort** (120g/80w), **Watchtower** (60g/40w) or **Harbour** (90g/70w) — or inspect an existing structure |
| Mouse wheel / `W` `A` `S` `D` | Zoom / scroll the map |
| `Esc` | Menu |
| `Q` / `Tab` / `Space` | Select whole fleet / cycle ships / focus selection |
| `C` / `T` / `P` / `U` / `L` / `K` / `N` / `H` | Stop / dock / patrol / fortify / parley / break alliance / minimap / help |
| `G` | Jump to the next idle ship |
| Ctrl+`1`–`4` / Shift+`1`–`4` | Save a control group / recall it |
| Double-click a ship | Select all your ships of the same class |
| Hover the sea, a ship or a town | Tooltip: name, captain, class, HP, owner |

Your selected ships show their **dotted route**, a **destination ring**, a **facing arrow**, the **attack / guard / mission reticle** on the target, a **reload ring** that fills as the next broadside is ready, and a **reach ring** for the chosen ammunition (one hex for round / chain / grape, a wide dashed gold ring for the mortar).

## What's new in 0.15 — “Forts & Stories”

* **Island structures** (both neutral ones on every map — 2 forts, 2 watchtowers, 1 harbour — and ones you build):
  * **Island fort** (120 gold, 80 wood) — gun battery: fires at hostile ships within 3 hexes (2 guns, 6 damage, 2.2 s reload), gives sight 4. Captured by bombarding it with ships beside it (like a town).
  * **Watchtower** (60 gold, 40 wood) — no guns, reveals a wide area (sight 6) around it for your team.
  * **Harbour** (90 gold, 70 wood) — repairs your ships anchored beside it (8 HP/s) and gives sight 4.
  * Click an empty island hex while one of your ships is beside it to build (costs are paid from your gold and wood); click any explored structure to inspect it. Structures slowly repair themselves when not under fire.
  * Neutral forts fire at every ship that comes close — sail around them or take them!
* **Whirlpools** — ten swirling whirlpools on every map: ships on them sail at 55 % speed. Hover one for a reminder.
* **Weather and trade wind (lobby options; on in some story chapters):**
  * **Weather: on** — three drifting storm cells: inside a storm ships sail at 80 % and reload 1.2× slower; rain, cloud shadows and harmless lightning with rolling thunder.
  * **Wind: on** — a slowly turning trade wind: +15 % speed sailing with it, −15 % against it; a compass arrow in the top-right shows its direction, wind streaks cross the sea.
* **Story campaign — *The Age of Booty*** (8 chapters, solo or co-op for up to 6 captains, progress saved in your browser):
  1. **The First Watch** — learn the ropes with Old Maggie Flint (capture 2 towns).
  2. **Bearing One Another's Burdens** — hold the home harbour through a storm (Galatians 6:2).
  3. **Where Your Treasure Is** — a treasure race on the turning wind (Matthew 6:21).
  4. **The Least of These** — rescue storm castaways and shelter them (Matthew 25:40).
  5. **A Strong Tower** — raise a fort beside your island (Proverbs 18:10).
  6. **Blessed Are the Peacemakers** — hold three towns while two rival fleets quarrel (Matthew 5:9).
  7. **The Old Has Gone** — outlast Father Time and Baby New Year in the winter storm (2 Corinthians 5:17).
  8. **Grace Abounds** — the final free-for-all and an epilogue of repentance, absolution and friendship (1 Timothy 1:15; John 8:11).
  Each chapter is a fixed map with its own objectives (capture, hold, dig, rescue, sink, discover, defend), briefing card, scripted captain dialogue with portraits, an objective tracker and a chapter-complete card. The lobby's **Voyage** row lets the host play any chapter together with friends (the story's rules are used, captains 1–6).
* **HUD:** objective tracker (top-left), dialogue ribbon with captain portraits and typewriter text, wind compass, structure panels with build buttons and tooltips for islands, structures and whirlpools, storm ambience.

## What's new in 0.14 — “Deep Water”

* **Three ship classes** at the shipyard (Build row with class icons and prices):
  * **Sloop** — 60 gold, 30 wood · fast and cheap scout, 1 gun port, +1 sight range; fragile.
  * **Brig** — 90 gold, 60 wood · the classic all-rounder (what every fleet starts with).
  * **Galleon** — 160 gold, 110 wood · slow heavy siege ship: 3 gun ports, 1.55× hull, +armour, heavier balls.
  * The Winter bosses follow suit: **Father Time** sails a galleon, **Baby New Year** a sloop. Each class has its own art silhouette (masts, sails, stern castle) that still grows with the Sails / Cannons / Hull upgrades.
* **Four kinds of ammunition**, chosen per ship with `1`–`4` or the coloured Ammo row (each has its own reload, reach and effect; the AI uses them too):
  * **Round shot** — reliable iron ball, balanced against ships and towns.
  * **Chain shot** — slashes rigging: slows the struck ship for 6 seconds (slower sailing and slower reload) and shreds sails, but is weak against towns and stone.
  * **Grape shot** — a hail of small balls: hits the target and every enemy ship beside it.
  * **Mortar** — lobs a shell 3 hexes (out-ranging town guns) that smashes towns; it cannot fire while moving and lands where the target *was*, so moving ships can dodge it.
* **Classic rules, one click away:** the lobby has **Ships: classes / classic** and **Ammo: all types / round only** so anyone who prefers the 0.13 game can play it exactly.
* **Visual detail pass** — per-ammo muzzle flashes, shells and impact bursts (mortar shockwave, fireball, dark smoke column and a scorch mark on the water), every gun port now flashes and booms, ships bob and heel into turns, sail shreds for chain shot, frost glints on slowed ships, town rows grow from palisade to towers to a gold-trimmed keep with faction banners, capture progress ring around a town, town fires and smoke when damaged, shells arc, drifting cloud shadows and wind streaks on the sea, outlined damage numbers, class shapes on the minimap, and a **High contrast** mode (glyph shapes for each class, thicker outlines — readable without colour).
* **HUD:** the ship card shows the captain's portrait, class, upgrade pips, reload bar and a **Slowed** readout; the Build row has class buttons with icons and prices; hold **Tab** for the scoreboard; pause menu has the **High contrast** toggle.
* **Sound:** four new effects — chain shot whirr, grape-shot rattle, mortar thump and a big mortar blast.
* **Smarter AI:** computer fleets buy sloops when poor, galleons when rich, pick ammo to suit the fight (grape into clusters, chain against fast runners, mortar against towns from stand-off range).
* **Fixed:** the first gun port on every ship used to fire silently (no flash or sound) — every port now fires with full effects. And a fleet that lost all its towns can no longer respawn or buy ships at the town you just captured from it.

## What's new in 0.13

* **Alerts that find you:** when one of your towns is under attack, a ship is taking on water or is sunk, or you gain a treasure map, a banner appears at the top of the screen, a pulsing arrow points to it from the screen edge, the minimap pings and a warning horn sounds.
* **Clearer orders:** route lines, destination rings, red attack / blue guard / gold mission reticles, a reload crescent on selected ships and a `Reload 1.2s` readout in the ship panel.
* **Hover tooltips** for ships, towns, missions and gifts, and a **mission tracker** chip (top right) showing the nearest maps, castaways and bottles with direction and distance.
* **Screen shake** on heavy hits, sinkings, captures and treasure digs (switch it off with **Reduce motion** in the pause menu).
* **Livelier seas:** wake foam behind moving ships, bow spray, town fires and capture bursts, ships that visibly sink into the water, drifting highlights on the waves, softer fog edges and decluttered health bars when zoomed out. An adaptive quality mode lowers effects automatically on slow devices.
* **Richer sound:** Master / Music / SFX volume sliders, a **battle layer** (war drums and low horn) that fades in during fights, and new effects for alarms, incoming fireworks, sinking ships, treasure digs and gift opening; menu and HUD buttons click.
* **Chatty captains (lobby option):** the host can set **Captains: Quiet / Normal / Chatty**. Normal keeps the old rationed chatter; Chatty unlocks all the written lines (orders, attacks, hits, loot, upgrades, idle banter and every Father Time / Baby New Year line).
* **Smarter computer fleets:** they now defend threatened towns, collect gifts and wrecks, avoid hopeless fights, retreat to the nearest friendly port and coordinate better on Hard — difficulty changes behaviour, not just numbers.
* **Fair win rule for any fleet count:** you must hold about **55 % of the map's towns** (rounded, +1 for each ally in your alliance) for 20 seconds. 1 v 1 = 6 of 11, four fleets = 7 of 13, eight fleets = 9 of 17.
* **First-match hints:** a short, skippable tutorial strip (select and sail → upgrade or fortify → attack and capture → hold towns to win).
* **Post-match summary and Rematch:** the end screen shows time, castaways rescued, enemy ships sunk vs your losses and every team's towns held / needed, with a **Rematch** button that repeats the same settings.
* **Fixed:** the How-to-play screen said “hold 5 towns” — it now shows the real number for your game.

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

One person runs the small game server (`booty-server`, built from `blood/`), then everyone opens the address in a browser. Up to 8 people can play. In the lobby the host sets captains, computer fleets, difficulty, captain chatter (Quiet / Normal / Chatty), Ships (classes / classic), Ammo (all types / round only) and whether the room is listed on the start page. You can be rivals, or sail close to another captain and press **L** (or **Back** on a controller) to use the **Right of Parley** and become a team; press **K** to leave an alliance. If your internet drops, the game tries to reconnect for a minute; reopening the page within that window rejoins your match automatically.

## For developers

* **`docs/HANDOFF.md`** — architecture, repo map, how to run everything, verified status and decisions. Start here when picking the project up again.
* **`docs/ANGELS_CUTSCENE.md`** — notes for the cut scenes in the TypeScript web client.
* **`docs/PROTOCOL.md`** — wire protocol (WebSocket messages, commands, fog rules, `/health`, `/status`, `/games`).
* **`docs/BLOOD_SERVER.md`** — Blood server rewrite results, verification, deployment/runbook, known limitations and server follow-ups.
* **`docs/BROWSER_PERF.md`** — browser client performance findings (audio unlock, terrain/fog/sprite memory) and the prioritized client optimization plan.
* **`web/client/README.md`** — web client source map and build commands.

### Tests

```bash
# Blood server (default): check, unit tests, lint, build, parity and benchmarks
export PATH="$HOME/.blood/bin:$HOME/.local/bin:$PATH"
(cd blood && blood check && blood test && blood lint)
scripts/build-server.sh
python3 bench/sim_golden.py --check
PYTHONPATH=/tmp/wslib python3 bench/protocol_parity.py --check bench/golden/ch1.json --server-cmd "./booty-server --port {port}"
PYTHONPATH=/tmp/wslib python3 blood/server/integration_tests.py   # after scripts/build-server.sh (uses ./booty-server; needs websockets)
python3 bench/blood_bench.py

# Python reference server: lint and tests (the specification / parity oracle)
ruff check booty server.py tests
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

This repository uses **TruffleHog** to block secrets before they reach GitHub and **Ruff** to lint the Python code. The hooks are configured in `.pre-commit-config.yaml` (Ruff runs `ruff check booty server.py tests`):

```bash
pre-commit install --install-hooks
pre-commit install --hook-type pre-push
# manual scans:
scripts/trufflehog-scan.sh pre-commit   # changes since HEAD
scripts/trufflehog-scan.sh all          # entire git history
```

The pre-commit hook scans what is about to be committed; the pre-push hook scans the full history. TruffleHog must be installed (`trufflehog --version`). Never commit `.env` files, credentials, private keys, virtual environments or local deployment/container files; `.gitignore` already excludes them.

The game saves nothing on disk: restarting the server ends running rooms. All graphics and sounds are drawn and synthesised procedurally in the TypeScript client; the server (Blood by default, with the Python reference kept for parity) is rules + WebSocket/HTTP.

## Sharing / packaging

* Build the web client (`cd web/client && npm run build`) so `web/dist` is current.
* `make-zip.sh` builds `../Pirate-Hexwars.zip`: the web client build (`web/dist`), the prebuilt Blood server binary (`booty-server`), the `deploy/` templates (Dockerfile, compose, Caddyfile, systemd units, install script) and the sources/tests. It never includes `.env`, `deploy/DEPLOY_VPS.md`, caches, `node_modules` or virtual environments. Build both first (`scripts/build-server.sh` and the web client build).
