# Pirate Hexwars: The Age of Booty wire protocol (version 1)

JSON text messages over a WebSocket. The server is authoritative: clients send commands, and receive only what their team may see.
The TypeScript types are in `web/client/src/protocol.ts`; the Python side is `booty/net.py` and `server.py`. Real recorded traffic used by
the tests is in `web/client/fixtures/match.json` (re-record with `tests/capture_fixtures.py`).

## Connecting
1. Server sends `{"t":"hi","proto":1,"version":"1.2"}`.
2. Client sends `{"t":"hello","proto":1,"name":"Dad"}`. A different `proto` gets an `err` message.
3. Client sends one of `create` (with optional `cfg`), `join` (`room` = 4 letters), or `rejoin` (`room`, `token`).
4. Lobby: server sends `lobby` after every change. Host sends `cfg` (humans 1-8, ai 0-7, with humans + ai <= 8, allies, aiteam, diff) and `start`.
5. On start each player gets `welcome` (map + rules constants) then `joined` (rejoin `token`, faction), then a stream of `s` states (about 15 per second).
6. `leave` ends your part. `left` / `over` / `err` come from the server. `ping`/`pong` measure latency.

## Map and indexes
`welcome.cells` is one character per hex, in sorted (q, then r) order: `s` sea, `i` island, `r` reef, `w` wreck, `t` town site.
Lists of hexes elsewhere (`fog.vis`, `fog.add`, `lw`, `welcome.wrecks`) are indexes into that same order.
The map is 54 x 32 hexes; world coordinates are pixels (3400 x 2426); `hexCenter` / `pixelToHex` in `core.ts` convert (identical to `booty/core.py`).

## State message `s` (everything already fog-filtered)
`tm` time; `ships` (own team: extra private fields `rt md pa sp sv ar bd vn`; every ship also carries `ch` = remaining chill seconds; others only if currently visible); `towns` rows
`[id, owner, hp, tier, visibleNow, flash]` for discovered towns; `nt` newly discovered `[id,q,r,kind,name,origOwner]`; `missions`; `gifts` active New Year gifts on explored hexes as `[id,q,r,kind]` (`gold`, `wood`, `upgrade`, `festive`) - sail next to one to claim it, and midnight fireworks drop new ones during a match;
`res` (own team only); `team`; `dom` (domination timers); `sunk`; `fog` (only when it changes); `ev` events (`muzzle` may carry `firework:1` for Father Time/Baby New Year fireworks); `pend`/`out`/`pn`/`brk` parley state; `win`; `cut`: `[elapsed, duration, kind]` while a manually/test-scheduled cut scene is playing, where `kind` is `'angels'` or `'xmas'` (old servers/clients may omit it, meaning `'xmas'`). Gameplay cut scenes are OFF by default now; the protocol/`cutscene_next` remain for legacy/manual scheduling via `BOOTY_ANGELS_AT` / `BOOTY_CUTSCENE_AT` or test config. While one runs the server pauses the match and ignores ordinary commands; reconnecting clients receive `cut` too, so every human sees it.

## Commands (`{"t":"cmd","c":[...]}`), validated by the server
`smart ids [x,y]` (right-click: mission / attack / guard / sail), `move ids [q,r]`, `patrol ids [x,y]`, `stop ids`, `dock ids`,
`upgrade ids sails|cannons|hull`, `build townId|null`, `fortify townId`, `parley [factionId]`, `parley_answer true|false`, `break`, `hail shipId`, `cutscene_next` (only while `cut` is active: advances the shared cut scene to its next chapter; any human captain may send it).
The server decides the faction from your connection; you can never act for another captain.

## Safety notes
Max message 16 KB; commands are rate limited; names are cleaned. Static terrain (including which hexes are town sites) is public by design.

## Games waiting (HTTP, not WebSocket)
`GET /games` returns `{"games": [{room, host, players, max, ai, diff, allies}], "playing": N}`: lobbies that still have free seats and are not private, oldest first (max 12), plus a count of matches in progress. It is public by design and never cached. A host hides a lobby with `cfg {listed: 0}`; a private lobby can still be joined by code. The start page polls it every 3 seconds.

## One client, one protocol
The browser client (`web/client/src/world.ts`, `protocol.ts`) is the only supported client and speaks this protocol. The legacy Python desktop client has been removed.
`web/client/fixtures/match.json` is real recorded traffic; `web/client/tests/protocol.test.ts` and `tests/test_net.py` check it, so a protocol regression shows up as a failing test.
If you change a message, update `protocol.ts`, `booty/net.py`, this file, and re-record the fixture with `tests/capture_fixtures.py`.
Note: the two legacy `cut` scenes (`'angels'`, `'xmas'`) are distinct from the client-side interactive **Emmanuel** cutscene (`?cutscene=emmanuel`), which runs standalone in the browser without a new wire message. All three are now URL-only and no longer play during gameplay.
