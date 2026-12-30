# Pirate Hexwars: The Age of Booty wire protocol (version 1)

JSON text messages over a WebSocket. The server is authoritative: clients send commands, and receive only what their team may see.
The TypeScript types are in `web/client/src/protocol.ts`; the server side is the Blood implementation (`blood/net/net.blood`, `blood/server/state.blood`; default `booty-server`) and the Python reference (`booty/net.py`, `server.py`). Real recorded traffic used by
the tests is in `web/client/fixtures/match.json` (re-record with `tests/capture_fixtures.py`).

## Connecting
1. Server sends `{"t":"hi","proto":1,"version":"1.2"}`.
2. Client sends `{"t":"hello","proto":1,"name":"Dad"}`. A different `proto` gets an `err` message.
3. Client sends one of `create` (with optional `cfg`), `join` (`room` = 4 letters), or `rejoin` (`room`, `token`).
4. Lobby: server sends `lobby` after every change. Host sends `cfg` (humans 1-8, ai 0-7, with humans + ai <= 8, allies, aiteam, diff, chat, shipcls 0/1, ammo 0/1) and `start`.
   `shipcls` and `ammo` are the 0.14 "Deep Water" rules toggles: `1` (default) = buildable ship classes (Sloop / Brig / Galleon) and all four ammunition types; `0` = classic single-class Brig with Round shot only. Both are echoed in `welcome.cfg`.
   `weather` and `wind` are the 0.15 "Forts & Stories" toggles (`0` off by default, `1` on): drifting storm cells and a slowly turning trade wind. `chapter` is `''` for free play or a campaign chapter key (`ch1`..`ch8`, see `GET /campaign` / `booty/campaign.py`); a chapter lobby forces `ai`, `diff`, `weather`, `wind`, `shipcls`, `ammo`, `kraken` from the story and allows 1-6 human captains (co-op; `humans + ai <= 8`), so the host only changes captain seats and chatter.
   `seed` (0.16, 0..2^30-1, `0` = random) fixes the rules seed used by "Voyage of the Day"; `kraken` (0.16, `0`/`1`, default `0`) enables the kraken hazard (chapter 8 forces it on). Both are echoed in `welcome.cfg`.
   `chat` is the captain-chatter level: `0` quiet (urgent lines only), `1` normal (default: own sink/low/capture/treasure/rescue/map/discover, rival sink/kill/capture), `2` chatty (also order/attack/guard/hit/loot/upgrade/idle lines and every holiday-boss line, shorter gaps). It is echoed in `welcome.cfg`.
5. On start each player gets `welcome` (map + rules constants) then `joined` (rejoin `token`, faction), then a stream of `s` states (about 15 per second).
6. `leave` ends your part. `left` / `over` / `err` come from the server. `ping`/`pong` measure latency.

## Map and indexes
`welcome.cells` is one character per hex, in sorted (q, then r) order: `s` sea, `i` island, `r` reef, `w` wreck, `t` town site.
Lists of hexes elsewhere (`fog.vis`, `fog.add`, `lw`, `welcome.wrecks`, `welcome.whirls`) are indexes into that same order. `welcome.whirls` are the whirlpool sea hexes (ships there sail at 55 % speed). `welcome.chap` is `null` in free play, or a chapter description `{key, title, sub, blurb, brief, objectives: [[id, text, optional]], unlocks}` used for the briefing card.
The map is 54 x 32 hexes; world coordinates are pixels (3400 x 2426); `hexCenter` / `pixelToHex` in `core.ts` convert (identical to `booty/core.py`).

## State message `s` (everything already fog-filtered)
`tm` time; `ships` (own team: extra private fields `rt md pa sp sv ar bd vn cd goal am`; every ship also carries `ch` = remaining chill (slowed) seconds and `cl` = ship class `sloop|brig|galleon|boarder`; others only if currently visible; trade convoys are NOT in `ships`, they come in `cv`); `towns` rows
`[id, owner, hp, tier, visibleNow, flash]` for discovered towns; `nt` newly discovered `[id,q,r,kind,name,origOwner]`; `missions`; `gifts` active New Year gifts on explored hexes as `[id,q,r,kind]` (`gold`, `wood`, `upgrade`, `festive`) - sail next to one to claim it, and midnight fireworks drop new ones during a match;
`res` (own team only); `team`; `dom` (domination timers); `sunk`; `fog` (only when it changes); `ev` events;
`st` (0.15) rows `[id, q, r, kind, owner, hp, visibleNow]` for island structures (`fort`, `tower`, `dock`) on explored hexes (hp is 0 and owner is the last-seen owner while not visible); `wx` (0.15, only when weather or wind is on): `{storm?: [[x, y, r], ...], wind?: radians}` (storm radius 210 px; inside a storm ships sail at 80 % and reload 1.2x slower; the trade wind gives +-15 % speed with/against it); `obj` (0.15, only in a campaign chapter): `[[id, prog, need, done], ...]` objective progress (text comes from `welcome.chap.objectives`);
`kr` (0.16, only with `cfg.kraken` on): explored krakens as `[id, q, r, active, grabbedShipId|-1]`; `cv` (0.16): visible trade convoys as `[id, x, y, heading, hp, maxHp, escortFaction|8]` (escort faction 8 = unclaimed/neutral; convoy rules: first fleet within 1 hex claims it, escort team earns 8 g/s and cannot harm it, rivals sinking it earn 120 g); event `kraken` `{k:'kraken', pos, a}` with `a` = `grab`/`release`/`spawn`; (`muzzle` may carry `firework:1` for Father Time/Baby New Year fireworks); `pend`/`out`/`pn`/`brk` parley state; `win`; `cut`: `[elapsed, duration, kind]` while a manually/test-scheduled cut scene is playing, where `kind` is `'angels'` or `'xmas'` (old servers/clients may omit it, meaning `'xmas'`). Gameplay cut scenes are OFF by default now; the protocol/`cutscene_next` remain for legacy/manual scheduling via `BOOTY_ANGELS_AT` / `BOOTY_CUTSCENE_AT` or test config. While one runs the server pauses the match and ignores ordinary commands; reconnecting clients receive `cut` too, so every human sees it.

Own-ship private fields: `rt` respawn timer, `md` order mode (`attack`, `guard`, `quest`, `patrol`, `convoy`, or empty), `pa` path hexes, `sp` speed, `sv` salvo damage, `ar` armour, `bd` ball damage, `vn` vision,
`cd` seconds until the next salvo, `goal` the `[x, y]` world point of the current attack/guard/quest target (present only when such a target exists), and `am` the ship's selected ammunition (`round`, `chain`, `grape`, `mortar`).

Ship classes and ammunition (0.14; the tables live in `booty/core.py` `CLASSES` / `AMMO`, mirrored in `web/client/src/core.ts`):
* Sloop: hull x0.72, speed x1.28, 1 gun port (2 + cannons - 1), +1 vision, ball damage x0.85, costs 60g/30w. Brig: the classic ship, 90g/60w. Galleon: hull x1.55, speed x0.74, 3 gun ports, +0.08 armour, ball damage x1.10, costs 160g/110w. Boarder (0.16): hull x0.9, speed x0.95, 1 gun port, ball damage x0.8, costs 100g/70w; an adjacent enemy Boarder makes a ship reload 1.6x slower (grapple) and its shots hit towns and structures 1.35x harder. Father Time sails a galleon, Baby New Year a sloop.
* Ammo (per ship, changed by the `ammo` command): `round` (balanced, reload x1.0); `chain` (reload x0.95, ship damage x0.6, town x0.2, slows the struck ship for 6 s - `ch` - which cuts speed and lengthens reload); `grape` (reload x0.9, ship x0.55, town x0.3, splash x0.45 to every other hostile ship within 1 hex of the impact); `mortar` (reload x2.2, range 3 hexes, cannot fire while moving, ship x0.7, town x2.0, splash x0.5 within 1 hex, impact point fixed at launch so moving ships can dodge).
* `muzzle`, `impact` and `splash` events carry `ammo` (`round|chain|grape|mortar`); a mortar impact's `impact` event also carries `big:1` and its `muzzle` event's `dur` is 1.25 s.

Victory need: a team must hold `floor((n_towns * 55 + 50) / 100) + team_members - 1` towns (about 55 % of the map's towns, +1 for each ally) for 20 s;
`dom` tracks each team's hold timer and `win` is `[winnerTeamId, [factions...]]` once a team wins.

### Events (`ev`)
Events are filtered per team. `bark` carries `sid` + `text` and goes only to the teams that can hear that captain or share its team.
`alert` is a banner/arrow/minimap/sound hint sent only to the affected human team:
`{"k":"alert", "a":"town|low|sunk|map", "text":"Port Royale is under attack!", "col":[r,g,b], "pos":[x,y]}`.
* `a: "town"` - a town owned by the team is hit by hostile fire (at most once per town per 8 s), `col` = owner colour.
* `a: "low"` - a ship of the team drops below 30 % hull (re-arms once healed above 50 %).
* `a: "sunk"` - a ship of the team was sunk.
* `a: "map"` - the team gained a treasure map, `pos` is the treasure's world position.
Alerts are rate limited to one per second per team, except `sunk` and `map` which bypass the limit. The client renders `text` itself.
0.15 events:
* `story` (team only): `{"k":"story", "who":"Captain name", "text":"...", "col":[r,g,b]}` - a campaign dialogue line (the client shows a portrait ribbon).
* `obj` (team only): `{"k":"obj", "id":"cap2", "prog":1, "need":2, "done":0}` - objective progress changed.
* `lightning` (0.15, weather on): `{"k":"lightning", "pos":[x,y]}` with a `snd` event `thunder` (visual/sound only; no damage).
* New sounds: `thunder`, `chime` (campaign dialogue/objective cues).

## Commands (`{"t":"cmd","c":[...]}`), validated by the server
`smart ids [x,y]` (right-click: mission / attack / guard / sail), `move ids [q,r]`, `patrol ids [x,y]`, `stop ids`, `dock ids`,
`upgrade ids sails|cannons|hull`, `build townId|null [sloop|brig|galleon]` (class optional, default `brig`; ignored when `cfg.shipcls` is 0), `ammo ids round|chain|grape|mortar` (no-op when `cfg.ammo` is 0), `build_struct fort|tower|dock [q,r]` (0.15: build a structure on an empty island hex next to one of your ships, paying its cost), `fortify townId`, `parley [factionId]`, `parley_answer true|false`, `break`, `hail shipId`, `say idx` (0.16 quick chat/emotes: fixed vocabulary only, integer idx 0..9 - 0..5 quick lines, 6..9 emotes; anything else is rejected), `cutscene_next` (only while `cut` is active: advances the shared cut scene to its next chapter; any human captain may send it).
0.16 quick chat: the server broadcasts event `{k:'say', f, idx, pos:null}` to every fleet in the room when a captain sends `say idx` (fixed vocabulary, no free text; no team/fog filter).
The server decides the faction from your connection; you can never act for another captain.

## Safety notes
Max message 16 KB; commands are rate limited; names are cleaned. Static terrain (including which hexes are town sites) is public by design.

## Health and status (HTTP)
`GET /health` returns JSON: `{"ok": true, "version": "0.15.0", "rooms": N, "players": N, "playing": N, "uptime_s": N, "games_started": N}` (also `HEAD`). `GET /status` returns an auto-refreshing HTML status page (CSP-safe, no scripts, never cached) with uptime, room/connection counts, process RSS/peak RSS, slow-tick totals and per-room tick stats without room codes, names, tokens or IPs. Both are `Cache-Control: no-store` and `405` for non-GET/HEAD methods.

## Campaign catalogue (HTTP)
`GET /campaign` returns `{"chapters": [{key, order, title, sub, blurb, brief, objectives, unlocks, ai, humans_max}, ...]}`: every story chapter in play order (no story lines or seeds). Used by the client's chapter-select screen.

## Games waiting (HTTP, not WebSocket)
`GET /games` returns `{"games": [{room, host, players, max, ai, diff, allies}], "playing": N}`: lobbies that still have free seats and are not private, oldest first (max 12), plus a count of matches in progress. It is public by design and never cached. A host hides a lobby with `cfg {listed: 0}`; a private lobby can still be joined by code. The start page polls it every 3 seconds.

## One client, one protocol
The browser client (`web/client/src/world.ts`, `protocol.ts`) is the only supported client and speaks this protocol. The legacy Python desktop client has been removed.
`web/client/fixtures/match.json` is real recorded traffic; `web/client/tests/protocol.test.ts` and `tests/test_net.py` check it, so a protocol regression shows up as a failing test.
If you change a message, update `protocol.ts`, `blood/net/net.blood` + `blood/server/state.blood`, the Python reference `booty/net.py` + `server.py`, this file, and re-record the fixture with `tests/capture_fixtures.py`.
Note: the two legacy `cut` scenes (`'angels'`, `'xmas'`) are distinct from the client-side interactive **Emmanuel** cutscene (`?cutscene=emmanuel`), which runs standalone in the browser without a new wire message. All three are now URL-only and no longer play during gameplay.
