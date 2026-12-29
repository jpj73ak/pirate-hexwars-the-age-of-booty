# Pirate Hexwars: The Age of Booty — roadmap ideas after 0.13

Written after the 0.13 playtest (which also found and fixed the "enemy ship spawns from my captured town" bug).
Everything below is a proposal: pick what you want and we scope it into a version.

> **STATUS (server rewrite — delivered and deployed):** the Python game server has been rewritten in **Blood** (`blood/`, default binary `./booty-server`): protocol v1 parity, 28-case sim/event parity oracle, 147 unit tests, 31 integration tests, ~44-47x faster sim and ~5x less memory (`bench/BLOOD_BENCH.md`). The Python server (`server.py` + `booty/`) remains as the reference/oracle. Production and the Tailscale test copy run the Blood server (~2.9 MiB RSS). Details: `docs/BLOOD_SERVER.md`, `blood/README.md`, `docs/HANDOFF.md`. Browser-client performance findings and plan: `docs/BROWSER_PERF.md`.
>
> **STATUS (0.15 “Forts & Stories” — delivered):** sections **C** (land bases: neutral-to-capture AND player-buildable forts/watchtowers/harbours + whirlpools + storms and trade wind as lobby toggles) and **D** (8-chapter story campaign *The Age of Booty*, family-friendly Christian (Lutheran/Orthodox) tone of survival, repentance, absolution and friendship; co-op up to 6 captains; chapter select, briefing, dialogue ribbon, objective tracker, progress) are implemented in 0.15.0. Earlier: **A + B** in 0.14.0. Remaining: **E** (living world & extras: sea monsters, escort/trade missions, parley offers & truces, spectate/drop-in, quick chat/emotes, daily seed, achievements, deterministic replays, i18n, CI e2e + container build check).

---

## 0. Fixed after the playtest (in 0.13 tree, uncommitted)

**Bug:** an enemy fleet that had lost *all* its towns kept respawning sunk ships at its *original home town* — even after the player captured it (`spawn_town()` fell back to the original home when the fleet owned no towns). The same fallback let such a fleet `commission()` new ships at the player's port and treat the player's town as its `safe_town()` retreat.

**Fix (`booty/sim.py`):**
- `spawn_town(f)` now returns a town owned by the fleet or an ally, or `None` — never an enemy/neutral town.
- `Ship.reset()` returns `False` when no friendly port exists. Computer ships stay sunk until their fleet takes a port again (no repeated downgrade while waiting); a marooned *human* crew still regroups off its old home hex so a player is never locked out.
- `commission()` and `EnemyAI.tick()` refuse to build ships with no friendly port; `EnemyAI.safe_town()` returns `None` and a port-less AI ship fights on instead of "retreating" to nowhere.
- New test `tests/test_sim.py::test_no_spawn_from_captured_town`; full suite 50/50 + ruff clean.

---

## What I'd do next, in order

| # | Theme | Player value | Effort | Risk |
|---|-------|--------------|--------|------|
| A | Sea & battle detail pass (graphics/UX polish) | high | 1–2 days | low |
| B | Ship classes + gun/ammo types | very high | 3–4 days | medium (balance, AI, protocol) |
| C | Land bases & island structures | high | 2–3 days | medium–high |
| D | Story campaign ("The Age of Booty" chapters) | very high | 3–5 days | medium (new mode, content) |
| E | Living world & extras (weather, events, meta) | medium–high | ongoing | low–medium |

A is pure gravy and safe. B is the biggest *gameplay* upgrade and is the foundation C and D build on (campaign missions want new ships, guns and forts to play with). D is what makes it feel like a real game with a soul rather than a skirmish sandbox.

---

## A. Sea & battle detail pass (1–2 days, low risk)

No new rules — just make what exists look and feel richer.

**Battle feedback**
- Proper cannon fire visuals: muzzle flash + smoke puff at each port, cannonball arc with a faint tracer, splash ring or wood-splinter burst on impact, floating debris on a sinking ship.
- Broadside camera "kick" (reuse `addShake`) and a short white flash on the firing ship.
- Floating damage numbers as an option (pause menu toggle; default off to keep the sea clean).
- Capture progress shown on the town itself (ring/fill) + flag change animation; `CAPTURED!` banner with faction colour.
- `sunk` effect: a few surviving crew/bottles in the water where a ship went down.

**Ships & sea**
- Ships bob and tilt with their heading/turn; sails visibly billow faster at higher `sails` tier; a wake curl at the bow (we have foam, add a curl).
- Town sprites grow visibly with tier: 0 palisade → 1 stone wall → 2–3 towers and more gun ports; a small flag in the owner's colour (with a shake on capture).
- Island variety: palm clusters, rocks, sandbar edges, palm shadows; shoreline foam ring animated by the same wave clock as the water bands.
- Small "wind streaks" / glints on open sea to give speed without noise; optional cloud shadows drifting over the map.
- Minimap: town tier dots, mission markers for *your* team, trade-wind/alert pulse (ping exists).

**HUD / UX**
- Selected-ship card: captain portrait (`art/portrait.ts` already draws them) + name + class + tier pips + reload bar.
- Hold **Tab**: compact scoreboard (every fleet's towns, ships, gold).
- Kill feed (top-right, 4 lines, fades): "Capt. Flint sank the Sea Wolf".
- Build/upgrade buttons show what you get ("+1 gun port, +4 dmg"); disabled state explains why on hover.
- **Colour-blind help**: ship/town markers get a shape glyph option; "High-contrast" toggle.
- Sound: a short victory fanfare and a gentle defeat cadence (we only have music loops), plus a quiet ambient sea loop under the music.

---

## B. More ships & more guns (3–4 days, the flagship feature)

### B1. Ship classes (pick at the shipyard)
Right now every ship is the same hull with 3 upgrade tracks. Add **3 base classes** with real trade-offs, chosen when buying a ship in a town (HUD row: Sloop / Brig / Galleon):

| Class | Hull | Gun ports | Speed | Cost | Role |
|-------|------|-----------|-------|------|------|
| **Sloop** | light (×0.75 HP) | 1 | fast (×1.25) | cheap (60g/30w) | scout, harasser, captures empty towns, hunts castaways |
| **Brig** (today's ship) | standard | 2 | standard | 100g/60w (today's price) | all-rounder |
| **Galleon** | heavy (×1.6 HP, +armour) | 3–4 | slow (×0.75) | expensive (160g/110w) | siege: pounds towns, soaks fire |

- Each class keeps the existing Sails/Cannons/Hull tiers; a Sloop with 3 cannons is still fragile, a Galleon is still slow.
- Rescue missions unlock a **fourth** class as a gift: **Fire Ship** (cheap, explodes in a big fire burst near enemies — one-shot, great fun) or **Boarder** (grapple: while adjacent, halves enemy reload and doubles capture rate).
- Protocol: additive `kind` on ships (default `'brig'`), so old clients see current behaviour.
- AI: picks class by need (sloop if poor/behind, galleon if rich and attacking a town). Art: one new draw routine per class (hull silhouette changes, sail count), plus a HUD icon.

### B2. Gun / ammunition types (counter-play)
Each ship chooses an **ammo** (default Round shot) in the HUD or with a hotkey; each has its own reload and range. Only add **4 types** — enough for rock-paper-scissors without bloating a family game:

| Ammo | Effect | Counter / use |
|------|--------|----------------|
| **Round shot** (default) | today's damage vs ships and towns | the baseline |
| **Chain shot** | hits rigging: 40 % less hull damage but slows the target's speed & reload for 6 s; short range | catch runners, stop a raider reaching your town |
| **Grape shot** | very short range, fires many small balls: hurts *all* enemy ships and defenders in the cone; weak against towns | brawls, defending a port, clearing a screen of sloops |
| **Mortar** | long-range indirect lob (auto-arcs over islets), big splash, slow reload (2×), cannot fire while moving; poor vs ships that keep moving | cracking a fortified town or a fort from outside its gun range |

- Upgrades: Cannon tier still adds one port/damage to all ammo; optional "Magazine" town upgrade unlocks Mortar or makes reloads 15 % faster.
- AI: uses ammo intelligently (chain vs fast targets, mortar vs town, grape in melee). Difficulty gates the cleverness.
- Deterministic from the same RNG stream; visuals per ammo (ball, chain, grape cloud, mortar arc + explosion ring); sounds per ammo (we already have `crackle`, `whistle`); tests per ammo.

### B3. Balance & UI cost
- Full balance test pass: existing `test_sim` + a headless tournament script (AI vs AI on several seeds, patch by patch) to make sure no class/ammo dominates.
- Controls: keep it simple — `1/2/3/4` ammo for the selected ships, shown as a small row in the ship card; no extra commands needed to move/fire.

---

## C. Land bases & islands (2–3 days)

Right now land is decoration + loot caches. Give it a role.

- **Island Fort** — a neutral (or `lair`-owned) stone tower built on an island hex. It fires at hostile ships within range 3; **cannot be captured by sailing past** — you must bombard it from adjacent sea (treat it as a town-like structure with HP, tier 0–2, no income). Capturing it gives a permanent gun battery + vision 6 around it.
- **Watchtower** — cheap neutral structure on a small island: no guns, but reveals a wide area to its owner and pings when enemies pass. Great for fog maps.
- **Harbour / Shipyard** — an island dock that lets you **repair** (anchored ships regain HP) and buy Sloops, but not upgrade towns.
- **Hazards**: reefs (impassable to ships, cannonballs pass over), whirlpool (pulls a ship one hex per few seconds), shallows (slow).
- **Pirate Haven** (neutral port, already `lair` kind): sells a random "black-market" perk for gold once per match (extra reload, free ammo type, a treasure map).
- Implementation sketch: new `Structure` objects alongside towns (id, hex, kind, owner, hp, tier, range) stored in `World`, serialised additively; AI treats forts/towers as high-value targets when rich; client draws them in `art/town.ts` + HUD target panel works the same as for towns. Missions/quests can point at them.

---

## D. Story campaign — "The Age of Booty" (3–5 days, high value)

A single-player story mode alongside the existing skirmish and online rooms. Built on what already exists: fixed-seed maps, the cutscene engine, barks/alerts, missions, winter bosses.

**Shape:** 8 chapters, ~10–15 minutes each, each a *scenario* — a fixed seed + modified rules + custom objectives + scripted dialogue. Progress saved in `localStorage` (no accounts; optional export code if you want to carry it between devices).

**Chapter sketches**
1. **Welcome Aboard** — 1 sloop vs a sleepy pirate, tutorial hints, capture 2 neutral ports. Unlocks: Sloop class.
2. **The Blockade** — a rival fleet blockades your ally's port. Hold 2 towns for 60 s; first time you meet alerts/defences. Unlocks: Chain shot.
3. **Siren's Gold** — treasure-hunt race: the rival is digging Siren's Gold too. First to dig 2 hoards. Unlocks: Mortar.
4. **Castaways** — a storm (weather system) scatters castaways; rescue 4 before the rival does. Unlocks: rescue ship class (Fire Ship/Boarder).
5. **The Island Fort** — land bases appear; take the fort guarding the strait, then the town behind it. Unlocks: Galleon.
6. **Right of Parley** — two AI fleets fight each other; you must ally with the weaker one, or watch them turn on you. Unlocks: Grape shot.
7. **The Snow Fleet** — winter: Father Time and Baby New Year raid your home. Defend and break their fleet. Unlocks: winter ship skin / "Admiral" title.
8. **The Age of Booty** — free-for-all finale on a big map with every class, ammo, fort and weather in play; hold 55 % of the towns. Ends with a short narrated epilogue (reuse the cutscene viewer engine).

**How it works technically**
- `booty/campaign.py`: chapter definitions (seed, map tweaks, starting fleets, objectives, triggers, dialogue lines, unlocks).
- In `sim.py`: a small `Scenario` layer — objective list, a `trigger(event)` hook evaluated on capture/sink/mission/flag events, win/lose override, and a `story` event stream to clients (`t:'story', id, line, speaker, portrait, mood`) so the client can show dialogue boxes (speaker portrait + typewriter line at the bottom, with "Continue").
- Client: `campaign.ts` — chapter select screen (map card, objectives, best time, stars), briefing card, in-game dialogue ribbon, results screen with unlocks; reuses `cutscene.ts` presentation for intro/outro.
- Deterministic: same seed → same map; all dialogue triggers server-side so co-op works too (up to 4 players can play the same chapter together, which would be a lovely family option).

**Alternate lighter option:** if a full campaign is too much, do **"Voyages"**: 6 single-mission puzzle-ish scenarios (same Scenario layer, no chapter-select polish, no unlocks) — 60 % of the charm at 40 % of the work.

---

## E. Other ideas worth considering

**Living world (server rules)**
- **Weather**: moving storm cells (slower ships, longer reloads, occasional lightning strike), fog banks that hide ships, rain/snow on the client — announced by a new `weather` event. Deterministic per seed; lobby toggle ("Calm seas" default? or "Weather: on").
- **Wind / trade winds** (the one thing we left out of 0.13): a drifting wind arrow: sailing *with* it gives +15 % speed, against −15 %. Adds real tactical movement; behind a lobby toggle so it never hurts casual games.
- **Sea monsters & hazards**: a Kraken arm near wrecks that grabs a careless ship; whirlpools; reefs. Neutral, deterministic, dramatic with the new visuals.
- **Trade & escort**: merchant convoys to escort for gold, rum/cargo picked up and sold at a specific port.
- **Diplomacy**: send a parley *offer* to a fleet (accept/decline popup), truces for 60 s, AI evaluates strength before accepting.

**Multiplayer & meta**
- **Spectate / drop-in**: eliminated players keep watching; a new player can take over an AI fleet mid-match.
- **Quick chat + emotes**: 6 canned messages + 4 emotes (👍, 🏴‍☠️, 😱, 🎉) — family-friendly communication without typing.
- **Daily seed**: "Voyage of the Day" — same map & rivals for everyone, local best time.
- **Achievements & stats** in localStorage: first capture, sink 3 in one salvo, win without losing a ship, etc.
- **Replays**: the sim is deterministic — record seed + command list (tiny), replay with pause, scrub; great for "how did they beat me?" and for testing.
- **Lobby extras**: map preview thumbnail (generated from seed), team colours, starting gold/wood sliders.

**Quality & infra**
- **Browser e2e in CI** (Playwright + Chromium, the existing `web/client/tests/e2e_*.py` plus new ones for alerts, tooltips, hints, pause settings) and a `docker compose build` smoke in CI — both are the gaps flagged in `docs/HANDOFF.md`.
- **i18n**: pull all strings from one table (`en.json`) so another language is a data file.
- **Mobile**: portrait-layout pass, bigger touch targets for the new controls, PWA offline shell.
- **Performance**: with 8 fleets × 3 classes × 4 ammo types the Blood sim takes ~0.05 ms per 30 Hz tick (~0.2% of a core) and ~205-213 KiB per room; the old Python sim was ~2.16 ms (~7.5%). Watch snapshot size (state ~1.2 KB per human); add a binary/columnar snapshot only if ever needed.
- **Browser performance (next client work):** measured cost is dominated by audio synthesis at first gesture (~10.4 s / ~27 MB — all loops built eagerly), terrain/fog canvases (~33 MB + ~6.2 MB), and unbounded sprite caches (~750 KB/variant ships, ~173 KB towns). Plan: lazy per-need audio synthesis, byte-budgeted LRU sprite caches + disposal, lower-memory terrain build, canvas reuse, then frame profiling; Blood→wasm only if a hotspot remains. Details and source pointers: `docs/BROWSER_PERF.md`.
- **Docs**: this roadmap + chapter design notes live in `docs/`.

---

## Suggested editions

- ~~**0.14 “Deep Water”** — A (detail pass) + B (classes + ammo).~~ Delivered.
- **0.15 “Forts & Stories”** — C (land bases & hazards: neutral-to-capture AND player-buildable) + D (campaign chapters built on them; family-friendly, Christian (Lutheran/Orthodox) tone — survival, repentance, absolution, friendship; co-op up to 6 captains).
- **0.16 “Living Seas”** — weather (lobby toggle), trade winds (lobby toggle), sea monsters, spectate/quick chat, daily seed, replays, i18n.

Rough total: 2–3 weeks of focused work; each edition is shippable on its own and testable on the Tailscale dev server.

## Questions to steer it
1. Which edition first — **0.14 Deep Water** (ships/guns/detail) or **0.15 campaign/story**?
2. Ship classes + ammo: OK to add `Sloop / Brig / Galleon` and `Round / Chain / Grape / Mortar` to the default game (with lobby toggles "Classic ships" / "Classic guns" for people who want today's rules)? Simpler for 4-year-olds would be auto-ammo by target — your call.
3. Story tone: keep the family/faith-friendly warm tone of the winter edition (captains with names and personalities, no gore)? Should the campaign have cutscene voice-over style text boxes, and roughly how long should each chapter be?
4. Land bases: should forts be neutral to capture (as above), or buildable by players on islands they control?
5. Weather/wind: on by default in campaign chapters and off (or lobby-toggle) in casual multiplayer?
6. Do you want the campaign playable co-op (2–4 family members in one chapter) — it's nearly free with server-authoritative triggers?
