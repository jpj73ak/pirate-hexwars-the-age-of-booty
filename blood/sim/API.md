# booty.sim public API (for `booty.net` / `booty.server`)

Package `booty.sim`, namespace `booty.sim`, caps `[]`, dependency `booty.core`.
All positions are plain `(f64, f64)` tuples; `Hex { q: i32, r: i32 }`, `Rgb { r, g, b: u8 }`, enums
(`ShipClass`, `AmmoKind`, `StructKind`, `UpgradeKind`, `Terrain`, `TownKind`), constants, data tables,
`Captain`, `Cfg`, `Rng` and `Chapter` come from `booty.core`.
Files: `types.blood`, `compat.blood`, `grid.blood`, `ship.blood`, `entities.blood`, `world.blood`,
`combat.blood`, `ai.blood`, `meta.blood`, `fx.blood`, `update.blood`, `scenario.blood`, `py_set.blood`.

## Construction

```blood
World.new(cfg: booty.core.Cfg, seed: u64, art_seed: u64, scenario: Option[Scenario]) -> World
```

* `booty.sim` has `caps: []`, so it uses no OS randomness: the caller generates `seed` and `art_seed`
  (OS RNG in the server; fixed values in tests). `art_seed` is stored as `world.art_seed` and must
  differ from `seed` and never be derived invertibly from it.
* A scenario's `seed` (when `Some`) overrides `seed`; its `ai/diff/weather/wind/shipcls/ammo/chat`
  settings override `cfg`; `gold/wood/ships` are applied to the human fleets (like Python).
* `cfg` is cloned into `world.cfg`.

Runtime scenario type (owned by sim; core owns static chapter data):

```blood
Scenario.from_chapter(ch: booty.core.Chapter) -> Scenario
Scenario.from_key(key: str) -> Option[Scenario]     // booty.core.chapter(key) mapped
Scenario.new(key: str) -> Scenario                  // empty scenario for tests
```

`Scenario` fields: `key: str`, `seed: Option[u64]`, `ai/diff/weather/wind/shipcls/ammo/chat:
Option[u32]`, `gold/wood: Option[i64]`, `ships: Vec[ShipClass]`, `objectives: Vec[Objective]`,
`lose_no_towns: bool` (true = `'no_towns'`, false = `'never'`), `lines: Vec[StoryLine]`.
`Objective { id, kind: ObjectiveKind, need: i32, text, optional: bool, prog: i32, done: bool,
t: f64, said: bool }` (`ObjectiveKind = Capture | Hold | Dig | Rescue | Sink | Discover | Defend`).
`StoryLine { trigger: StoryTrigger, who, text, pos: Option[(f64,f64)], col: Option[Rgb] }`
(`StoryTrigger = At(f64) | Start | Capture(u32) | Dig(u32) | Rescue(u32) | Sink(u32) | Obj(str)`).

## World: methods

Rules engine (mirrors `booty/sim.py` 0.15.0):

* `world.update(dt: f64)` — one tick (30 Hz in the server): cutscene pause/start, timers, parley
  expiry, fog (every 0.2 s), AI ticks and ship AI, ships, towns, structures, lightning, projectiles,
  missions, gifts, then domination or scenario objectives.
* `world.apply(cmd: Cmd) -> CmdOutcome` — the only way players change the match. Returns
  `CmdOutcome.None` (smart/move/patrol/stop/dock/parley/parley_answer/break/hail/cutscene_next),
  `CmdOutcome.Bool(bool)` (build/fortify/build_struct) or `CmdOutcome.Count(u32)` (upgrade/ammo),
  matching Python's return values. Ignores commands from non-human factions and all commands except
  `CutsceneNext` while a cut scene plays.
* `world.pop_events() -> Vec[Event]` — drain the event buffer (also `world.events`).
* `world.hand_to_ai(f: u32)` — a human left: computer takes over that fleet (also refreshes the
  fleet's cached ship stats, clears pending/out/out_to for `f`).
* `world.snapshot() -> Snap` — deterministic digest used by tests (`time_c`, `winner`, `ships`,
  `towns`, `res`, `team`, `missions`, `gifts`, `structs`, `objectives`).

Rules helpers: `hostile(a, b)`, `same_team(a, b)`, `team_members(tid) -> Vec[u32]`,
`team_tally(tid) -> i64`, `win_need(tid) -> i64`, `team_name(tid) -> str`, `parley_ok(fa, fb) -> bool`,
`parley_dist(fa, fb) -> i32`, `is_human_fleet(f)`, `is_human_team(tid)`, `n_towns() -> u64`,
`counts() -> Map[u32, u32]`, `spawn_town(f) -> Option[u32]`, `town_at(h) -> Option[u32]`,
`struct_at(h) -> Option[u32]`, `town_can_upgrade(ti)`, `mission_at(tid, pt) -> Option[u32]`,
`set_team(fs)`, `set_ai_flag(f, on)`.

Event / log helpers (used by the server and tests):
`log(text: str, col: Rgb)` (public log, like Python `world.log(text, col)`),
`log_team(text, col, team: Option[u32], pos: Option[(f64,f64)])`,
`push_event(ev: Event)`, `alert_full(tid, pos, a, text, col, urgent)` (Python `alert`),
`floaty(pos, text, col, small)`, `floaty_big(pos, text, col)`,
`snd_full(name, pos: Option, vol, team: TeamFilter)`, `snd_at(name, pos)`, `snd_at_vol(name, pos, vol)`,
`snd_team(name, team: TeamFilter, vol)`, `snd_global(name, vol)`.

Simulation helpers exposed for tests/net: `ship_order(si, dest)`, `ship_docked_town(si)`,
`ship_buy(si, kind)`, `ship_take_hit(si, dmg, attacker: Option[u32], src_ship: Option[u32])`,
`ship_find_target(si, rng)`, `ship_goal(si) -> Option[(f64,f64)]` (Python net `goal`), `pick_slot(si, hex, ring)`,
`salvo(si, target)`, `town_salvo(ti, target)`, `struct_salvo(si, target)`, `capture(ti, faction)`,
`capture_struct(si, faction)`, `build_struct(f, kind, hx) -> bool`, `upgrade_town(ti) -> bool`,
`commission(f, town: Option[u32], kind) -> bool`, `give_map(faction, src) -> bool`,
`reload_time(si) -> f64`, `env_speed(si) -> f64`, `wind_factor(dx, dy) -> f64`,
`wind_angle() -> f64`, `storm_cells() -> Vec[(f64,f64,f64)]`, `in_storm(pos) -> bool`,
`make_structures()`, `make_whirls()`, `make_missions()`, `make_gifts()`,
`update_fog(silent: bool)`, `discovered(ti, tid)`, `update_gifts(dt)`, `take_gift(gi, si)`,
`drop_gift()`, `update_missions(dt)`, `complete_mission(mi, si)`,
`update_scenario(dt)`, `story_tick(tid)`, `ally(fa, fb)`, `break_alliance(f)`,
`add_struct(h, kind, owner) -> u32`, `spawn_projectile(src, target, p0, dmg, faction, spec: ShotSpec) -> u32`,
`projectile_update(pi, dt)`, `recalc_ship(si)`, `sync_team_cache()`, `is_ai(f) -> bool`,
`team_id(f) -> u32`, `make_ship(faction, idx, start_hex, captain, name, kind) -> Ship` (standalone Ship
for tests, not in `world.ships`; advances the sid counter like Python `Ship(world, ...)`).

`recalc_ship(si)` refreshes the cached derived stats (`max_hp`, `speed`, `ball_dmg`, `armor`, `vision`,
`ports`, `salvo_dmg`). The engine calls it after every upgrade/kind change/respawn/hand_to_ai; call it
yourself if a test mutates `ship.kind` or a tier directly.

## World: public fields (read by net/server)

* `cfg: booty.core.Cfg` (fields `humans, ai, allies, aiteam, diff, listed, chat, shipcls, ammo,
  weather, wind: u32`, `chapter: str`), `seed: u64`, `art_seed: u64`, `factions: Vec[u32]`,
  `human_f: Vec[u32]`, `team: Map[u32, u32]` (includes `NEUTRAL -> 99`), `diff: u32`, `dp: DiffRow`.
* `ais: std.OrderedMap[u32, EnemyAI]` (`EnemyAI { f, buy_t, build_t, built_fort, built_tower }`).
* `res: Map[u32, Res]` (`Res { gold: i64, wood: i64 }`), `stats: Stats { sunk: Map[u32, u32] }`,
  `dom: std.OrderedMap[u32, f64]`, `rescued: u32`.
* `grid: HexGrid` (`cells: Map[Hex, Terrain]`, `towns: Vec[u32]`, `looted: Set[Hex]`,
  `wreck_list: Vec[(Hex, (f64,f64))]`; methods `walkable(h)`, `flood(s)`, `flood_order(s)`,
  `astar(start, goal)`, `radius_cells(center, r)`).
* `towns: Vec[Town]`, `town_by_id: Map[u32, u32]` (town id -> index in `towns`),
  `ships: Vec[Ship]`, `by_sid: Map[u64, u32]` (sid -> index in `ships`),
  `structs: Vec[Structure]`, `struct_by_id: Map[u32, u32]` (struct id -> index in `structs`),
  `missions: Vec[Mission]`, `gifts: Vec[Gift]`, `projectiles: Vec[Projectile]`.
* `fogs: std.OrderedMap[u32, TeamFog]`, `winner: Option[u32]`, `win_fs: Vec[u32]`.
* `pending: std.OrderedMap[u32, Pending]` (`Pending { frm: u32, t: f64 }`),
  `out: std.OrderedMap[u32, f64]`, `out_to: std.OrderedMap[u32, u32]`,
  `break_t: std.OrderedMap[u32, f64]`.
* `scenario: Option[Scenario]`, `chap: str`, `objectives: Vec[Objective]`, `time: f64`,
  `whirls: Vec[Hex]`, `whirl_set: Set[Hex]`, `vis_ver: u64`, `fog_ver: u64`, `fog_t: f64`,
  `events: Vec[Event]`, `caps/dug/rescues/sunk_by: Map[u32, u32]`, `story_done: Set[u64]`.
* Cutscene legacy fields: `cutscene_t: Option[f64]`, `cutscene_dur: f64`,
  `cutscene_kind: Option[str]` (`Some("angels") | Some("xmas")`), `cutscene_done: bool`,
  `cutscene_at: f64`, `xmas_dur: f64`, `angels_at: f64`, `angels_dur: f64`, `angels_done: bool`.
  `cutscene_at`/`angels_at` default to `-1.0` (off). `Cfg` has no cutscene keys: to schedule a cut
  scene in a test, set `world.cutscene_at` / `world.xmas_dur` / `world.angels_at` / `world.angels_dur`
  after `World.new` (just like Python's test-only `cfg` keys).

`Town`: `id: u32`, `hex`, `owner: u32`, `kind: TownKind`, `orig_owner: u32`, `base_hp: i64`,
`tier: u32`, `hp: f64`, `range: i32`, `cd: f64`, `income_t: f64`, `pos: (f64,f64)`, `flash: f64`,
`under_fire: f64`, `name: str`; methods `max_hp() -> i64`, `balls() -> u32`, `ball_dmg() -> i64`,
`upgrade_cost() -> Option[(i64,i64)]`, `income() -> (i64,i64)`, `kind_name() -> view str`.

`Structure`: `id: u32`, `hex`, `kind: StructKind`, `owner: u32`, `orig_owner: u32`, `name: str`,
`pos`, `max_hp: f64`, `hp: f64`, `range: i32`, `cd: f64`, `flash: f64`, `under_fire: f64`;
`kind_name() -> view str`.

`Ship`: `sid: u64`, `faction: u32`, `idx: u32`, `hex: Hex`, `pos: (f64,f64)`, `heading: f64`,
`hp: f64`, `max_hp: i64`, `speed: f64`, `ball_dmg: f64`, `armor: f64`, `vision: i32`, `ports: u32`,
`salvo_dmg: f64`, `sails/cannons/hull: u32`, `kind: ShipClass`, `ammo: AmmoKind`, `name: str`,
`captain: booty.core.Captain`, `holiday: bool`, `alive: bool`, `sink_t: f64`, `respawn_t: f64`,
`flash: f64`, `chill_t: f64`, `cd: f64`, `moving: bool`, `path: Vec[Hex]`,
`mode: Option[OrderMode]` (`Attack | Quest | Guard | Patrol`), `atk: Option[Target]`,
`guard: Option[u32]` (town index), `quest: Option[u32]` (mission index),
`target_town: Option[u32]` (town index), `state: AiState` (`Seek | Retreat | Engage | Upgrade`),
`think: f64`, `retarget: f64`, `pts: [Hex; 2]`, `pt: u32`, `bark_t: f64`, `low_said: bool`,
`fire_t: f64`, `desired: Option[f64]`, `say_text: Option[str]`, `say_t: f64`,
`last_dmg_from: Option[u32]`, `spawn_once: Option[u32]`, `start_hex: Option[Hex]`, `seg_t: f64`,
`seg_from: (f64,f64)`. Methods: `mode_name() -> view str` (`""|"attack"|"guard"|"quest"|"patrol"`),
`cl_name() -> view str` (`"sloop"|"brig"|"galleon"`), `ammo_name() -> view str`,
`tier_of(kind: UpgradeKind) -> u32`, `cost(kind) -> Option[(i64,i64)]`.
`Target = Ship(u32) | Town(u32) | Struct(u32)` holds indices into `world.ships`/`towns`/`structs`.
`world.ship_goal(si)` returns the attack/guard/quest target's position (Python net's `goal`).

`Mission`: `id: u32`, `kind: MissionKind` (`Treasure | Castaway | Bottle`), `hex`, `name: str`,
`pos`, `prog: f64`, `done: bool`, `known: Set[u32]` (team ids), `phase: f64`, `need: f64`,
`cap: Option[Captain]`, `ship_name: Option[str]`, `big: bool`; `kind_name() -> view str`.

`Gift`: `id: u32`, `hex`, `kind: GiftKind` (`Gold | Wood | Upgrade | Festive`), `pos`, `taken: bool`,
`phase: f64`; `kind_name() -> view str`.

`TeamFog`: `expl: Set[Hex]`, `vis: Set[Hex]`, `known: Set[u32]`, `seen: OrderedMap[u32, u32]`
(town id -> last seen owner), `seen_st: OrderedMap[u32, u32]` (struct id -> last seen owner);
`duplicate()`, `merge(o)`.

`Projectile`: `src: Src` (`Ship(u32) | Town(u32) | Struct(u32)`), `target: Target`, `dmg: f64`,
`faction: u32`, `ammo: AmmoKind`, `delay: f64`, `t: f64`, `dur: f64`, `done: bool`,
`p0: (f64,f64)`, `miss: bool`, `firework: bool`, `fired: bool`, `off: (f64,f64)`,
`fixed: Option[(f64,f64)]`; methods `aim(world) -> (f64,f64)`, `arc_pos(world) -> (f64,f64,f64)`.

## Commands (`Cmd` enum; every variant carries `f: u32`)

```blood
Cmd.Smart { f, sids: Vec[u64], x: f64, y: f64 }
Cmd.Move { f, sids: Vec[u64], h: booty.core.Hex }
Cmd.Patrol { f, sids: Vec[u64], x: f64, y: f64 }
Cmd.Stop { f, sids: Vec[u64] }
Cmd.Dock { f, sids: Vec[u64] }
Cmd.Upgrade { f, sids: Vec[u64], kind: booty.core.UpgradeKind }
Cmd.Build { f, town: Option[u32], kind: booty.core.ShipClass }   // net uses .Brig when class omitted
Cmd.Ammo { f, sids: Vec[u64], kind: booty.core.AmmoKind }
Cmd.BuildStruct { f, kind: booty.core.StructKind, h: booty.core.Hex }
Cmd.Fortify { f, town: u32 }
Cmd.Parley { f, target: Option[u32] }
Cmd.ParleyAnswer { f, accept: bool }
Cmd.Break { f }
Cmd.Hail { f, sid: u64 }
Cmd.CutsceneNext { f }
```

`Cmd.faction(cmd) -> u32` returns the acting faction.

## Events (`Event` enum)

Every Python `fx(kind, ...)` shape is a variant. `event.kind() -> view str` is Python's `k`;
`event.pos_opt() -> Option[(f64,f64)]` is its position (or `None`); `event.team_ok(tid) -> bool`
applies the team scope (`TeamFilter = All | One(u32) | Many(Vec[u32])`, `bark` uses `teams`) so net
can filter with exactly Python's `filter_events` rules.

| variant | fields besides `k` |
|---|---|
| `Muzzle { pos, toward, to, dur, firework: u8, ammo: AmmoKind }` | |
| `Splash { pos, big: bool, ammo: Option[AmmoKind] }` (`ammo` None = firework splash) | |
| `Impact { pos, ammo, big: u8 }` | |
| `Shake { pos, amt: i32 }` | |
| `Sunk { pos, sid: u64, n: u32 }` | |
| `Spark { pos, n: u32, col: Rgb }` | |
| `Snd { pos: Option, n: str, vol: f64, team: TeamFilter }` | |
| `Capture { pos, faction: u32 }` | |
| `Alert { pos, a: str, text: str, col: Rgb, team: u32 }` | |
| `Log { pos: Option, text: str, col: Rgb, team: TeamFilter }` | |
| `Floaty { pos, text: str, col: Rgb, small: bool }` | |
| `Discover { pos, team: u32 }` | |
| `Bark { pos, sid: u64, text: str, teams: Vec[u32] }` | |
| `MissionDone { pos }` | |
| `Gift { pos, faction: u32 }` | |
| `Fireworks { pos, n: u32 }` | |
| `Lightning { pos }` | |
| `Order { pos, col: Rgb, team: u32 }` | |
| `Obj { id: str, prog: i32, need: i32, done: u8, team: u32 }` | |
| `Story { pos: Option, who: str, text: str, col: Rgb, team: u32 }` | |
| `Ally { new: u32, old: u32 }` | |
| `Break { old: u32, teams: Vec[u32] }` | |
| `Won { team: u32 }` | |
| `CutStart { dur: f64, ckind: str }` | |
| `CutEnd` | |

`ShotSpec { delay: f64 = 0.0, miss: bool = false, firework: bool = false, ammo: AmmoKind = .Round }`
is the parameter bundle of `world.spawn_projectile(...)`.

## Determinism (verified against Python)

* RNG is `booty.core.Rng` (exact CPython `random.Random`). All RNG call sites follow Python's order
  and argument order: map generation, town/ship/mission/gift/structure/whirlpool placement, AI
  decisions, salvos, misses, wreck salvage, gifts, weather phases, barks.
* Python `set` iteration order only matters in `HexGrid.make_gifts` (`for h in g.flood(start)`).
  `py_set.blood` reproduces CPython's set table (tuple hash, LINEAR_PROBES=9, resize rule), so the
  shuffled sea list is in the same order as CPython.
* Iteration that affects RNG or output follows Python: `grid.cells` insertion order, `fogs`/`ais`/
  `pending`/`out`/`out_to`/`break_t`/`dom`/`seen`/`seen_st` via `std.OrderedMap`, stable sorts where
  Python uses `sorted`/`min`.
* `bench/sim_golden.py --run-blood` (25 scripted cases, 219 checkpoints, including 0.14/0.15,
  campaign chapters, weather/wind, parley) matches Python's `booty.sim` exactly.
* Same seed + cfg/scenario + commands => identical `snapshot()`.

## Performance notes

* `World.hostile`/`same_team`/`team_id` read a compact `[u32; 9]` cache refilled by
  `sync_team_cache()` (called by `World.new`, `set_team`, `ally`, `break_alliance`). `is_ai(f)` reads
  a `[bool; 9]` cache updated by `hand_to_ai`/`set_ai_flag`. Do not mutate `world.team` or `world.ais`
  directly without calling `sync_team_cache()` / `set_ai_flag()`.
* `update_fog` reuses scratch buffers (`vis_scratch` + the previous `vis` set) and scans ships/towns/
  structs directly (same vision as `viewers(tid)`).
* `in_storm` computes the 3 storm cells inline without allocating; `storm_cells()` remains for net.
* Measured in a native test build: 8 fleets (4 humans + 4 AI, weather+wind) `update` avg ~0.18 ms,
  p95 well under 1 ms (~2.2 ms single worst tick on the first tick); `update_fog` ~0.2 ms every
  0.2 s. Python baseline: 2.16 ms avg / 3.33 ms p95 for the same room.

## Deviations / safety notes vs Python

* `World.new` takes `seed`/`art_seed` explicitly (no OS randomness in a `caps: []` package).
* Cutscene schedule values (`cutscene_at`, `xmas_dur`, `angels_at`, `angels_dur`) are public World
  fields instead of `cfg`/environment keys (Python reads `cfg`/`BOOTY_*` env vars; the server never
  enables them).
* `snapshot()` is a superset of Python's: it also includes `structs` and `objectives`.
* Cross-references are indices (`atk`, `guard`, `quest`, `target_town`, `town_by_id`, `struct_by_id`,
  `by_sid`) instead of Python object references; use the accessors above.
* `world.team` is kept in sync for net; mutate teams only through `set_team`, `ally`,
  `break_alliance` so the team cache stays correct.
* `Cmd.Build.kind` is always a `ShipClass` (`net` defaults to `.Brig`); Python's `None` means brig,
  and `cfg.shipcls == 0` forces brig in all cases.
* `World.apply` ignores `Smart`/`Patrol` points that are non-finite or beyond +/-1,000,000 (returns
  `None`) to avoid float->int overflow in hex math; `net` already clamps to -200..WORLD_W/H+200.
  Invalid/stale sids, town ids, hexes and factions are ignored as in Python — no traps.
* `Ship` stats are cached (`recalc_ship`) instead of Python's dynamic `@property`; the engine keeps
  them up to date on every state change, and `hand_to_ai` refreshes the fleet's ships for the AI
  difficulty multipliers.
* Python client-only cfg keys (`tv`, `sound`) are not in `booty.core.Cfg` (core's documented choice).
