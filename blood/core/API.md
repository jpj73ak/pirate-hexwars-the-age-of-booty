# booty.core — public API

Namespace `booty.core`, package `booty.core`, `caps: []` (pure). A typed port of `booty/core.py`,
`booty/data.py` and the static data of `booty/campaign.py`. Positions are plain `(f64, f64)` tuples;
factions and counts are `u32` unless noted.

Files: `rng.blood`, `core.blood`, `data.blood`, `campaign.blood` (+ `*_tests.blood`).

## RNG (`rng.blood`)

Exact clone of CPython 3.14 `random.Random(seed)` (MT19937 `init_by_array`, two-word `random()`
53-bit, `getrandbits`, `_randbelow` rejection sampling, `randrange`, `randint`, `uniform`, `choice`,
`shuffle`). Verified against CPython goldens for seeds 12345, 1502..1508, 0, 1, 2^31, 2^32-1, 2^32,
2^40+123, 2^63+5, 2^64-1 and `getrandbits` widths 1..64.

```blood
pub struct Rng { priv mt: [u32; 624], priv idx: u64 }   // not Copy; keep as a field and call methods
pub fn Rng.new(seed: u64) -> Rng
pub fn Rng.random(rng) -> f64
pub fn Rng.getrandbits(rng, k: u32) -> u64            // k <= 64
pub fn Rng.randbelow(rng, n: u64) -> u64              // [0, n), consumes bits like CPython
pub fn Rng.randrange(rng, n: u64) -> u64              // [0, n)
pub fn Rng.randrange_from(rng, a: u64, b: u64) -> u64 // [a, b)
pub fn Rng.randint(rng, a: u64, b: u64) -> u64        // [a, b] inclusive, like Python
pub fn Rng.uniform(rng, a: f64, b: f64) -> f64        // a + (b - a) * random()
pub fn Rng.choice<T: Copy>(rng, xs: [T]) -> T         // xs non-empty; Hex/u64/... (not str)
pub fn Rng.shuffle<T>(rng, mut xs: Vec<T>)            // call: rng.shuffle(mut v)
pub fn bit_length(n: u64) -> u64
```

`choice` needs `T: Copy`, so for captain lines use `bark_line_count` + `bark_line_at` (below):
`let n = bark_line_count(cap.name, cap.arch, ev); if n > 0 { let text = bark_line_at(..., rng.randrange(n)) }`.

## Types and enums (`core.blood`)

```blood
@derive(Copy, Eq, Hash, Show) pub struct Hex { pub q: i32, pub r: i32 }
@derive(Copy, Eq, Show)       pub struct Rgb { pub r: u8, pub g: u8, pub b: u8 }
@derive(Copy, Show)           pub struct Pt  { pub x: f64, pub y: f64 }

pub enum ShipClass   { Sloop, Brig, Galleon }           // 'sloop', 'brig', 'galleon'
pub enum AmmoKind    { Round, Chain, Grape, Mortar }    // 'round', 'chain', 'grape', 'mortar'
pub enum StructKind  { Fort, Tower, Dock }              // 'fort', 'tower', 'dock'
pub enum UpgradeKind { Sails, Cannons, Hull }           // 'sails', 'cannons', 'hull'
pub enum Terrain     { Sea, Island, Reef, Wreck, Town } // 'sea', 'island', 'reef', 'wreck', 'town'
pub enum TownKind    { Home, Port, Lair }               // 'home', 'port', 'lair'
```

## Constants (`core.blood`)

| name | type | value |
|---|---|---|
| `TAU` | f64 | 6.283185307179586 |
| `HEX` | f64 | 40.0 |
| `COLS`, `ROWS` | i32 | 54, 32 |
| `MARGIN` | f64 | 70.0 |
| `SQ3` | f64 | sqrt(3) |
| `WORLD_W`, `WORLD_H` | f64 | 3400.0, 2426.0 |
| `MAX_PLAYERS` | u32 | 8 |
| `PLAYER`, `ENEMY`, `NEUTRAL` | u32 | 0, 1, 8 |
| `HUM_ORDER`, `AI_ORDER` | [u32; 8] | Python order |
| `DIRS` | [Hex; 6] | Python order |
| `WIN_TOWNS` | u32 | 7 |
| `RESPAWN`, `INCOME_EVERY`, `HOLD` | f64 | 10.0, 6.0, 20.0 |
| `MAX_TIER` | u32 | 3 |
| `MAX_SHIPS` | u64 | 6 |
| `WIN_SHARE` | f64 | 0.55 |
| `ANGELS_AT`, `ANGELS_DUR` | f64 | -1.0, 54.0 |
| `ANGELS_CHAPTERS` | [f64; 8] | Python tuple |
| `CUTSCENE_AT`, `CUTSCENE_SPEED`, `CUTSCENE_DUR` | f64 | -1.0, 0.8, 119.375 |
| `CUTSCENE_STORY_CHAPTERS`, `CUTSCENE_CHAPTERS` | [f64; 9] | Python tuples |
| `SHIP_COST` | (u32, u32) | (90, 60) |
| `PARLEY_RANGE` | i32 | 7 |
| `HOSTILE_EV` | [str; 6] | attack, kill, sink, capture, hit, low |
| `SEA_DEEP`, `SEA_SHALLOW` | Rgb | (20,84,148), (72,196,196) |
| `WHIRL_SLOW`, `STORM_R`, `STORM_SLOW`, `STORM_RELOAD` | f64 | 0.55, 210.0, 0.8, 1.2 |
| `STORM_N` | u32 | 3 |
| `WIND_BONUS`, `WIND_TURN` | f64 | 0.15, 0.02 |
| `K` | u32 | 3 |
| `FCOL`, `FDARK` | [Rgb; 9] | fleets 0..7 + neutral 8 |
| `FNAME` | [str; 9] | Blue..Rose, Neutral |
| `FLEET` | [str; 8] | Blue Fleet..Rose Fleet |
| `CLASS_ORDER`, `AMMO_ORDER`, `STRUCT_ORDER`, `UPGRADE_ORDER` | arrays | Python order |
| `DIFF_COUNT` | u32 | 3 |
| `DEFAULT_CFG` | Cfg | Python defaults |
| `CHAPTER_ORDER` | [str; 8] | ch1..ch8 |

## Cfg

```blood
@derive(Eq, Show)
pub struct Cfg {
    pub humans: u32 = 1, pub ai: u32 = 1, pub allies: u32 = 0, pub aiteam: u32 = 0,
    pub diff: u32 = 0, pub listed: u32 = 0, pub chat: u32 = 1, pub shipcls: u32 = 1,
    pub ammo: u32 = 1, pub weather: u32 = 0, pub wind: u32 = 0, pub chapter: str = "",
}
pub fn Cfg.new() -> Cfg
```

Construct: `Cfg.new()` (== `DEFAULT_CFG`) or `Cfg { humans: 3, ai: 2, chapter: "ch2", ..Cfg.new() }`.
`chapter` is `""` (free play) or `ch1`..`ch8`.

## Hex / math helpers

```blood
pub fn clamp(v: f64, a: f64, b: f64) -> f64
pub fn lerp(a: f64, b: f64, t: f64) -> f64
pub fn mix(c1: Rgb, c2: Rgb, t: f64) -> Rgb              // int(lerp) per channel
pub fn shade(c: Rgb, f: f64) -> Rgb                      // clamp(int(v * f), 0, 255)
pub fn ang_lerp(a: f64, b: f64, t: f64) -> f64
pub fn py_round(x: f64) -> i32                           // Python round(), half to even
pub fn hdist(a: Hex, b: Hex) -> i32
pub fn nbrs(h: Hex) -> [Hex; 6]
pub fn hex_center(h: Hex) -> (f64, f64)
pub fn pixel_to_hex(p: (f64, f64)) -> Hex
pub fn hex_poly(c: (f64, f64), s: f64) -> [(f64, f64); 6]
pub fn hex_poly_default(c: (f64, f64)) -> [(f64, f64); 6]
pub fn hull_w(t: f64, b: f64) -> f64

@derive(Copy, Eq, Show) pub struct ShipDims { pub L: f64, pub B: f64, pub ports: i32 }
pub fn ShipDims.new(hull: i32, cannons: i32, sails: i32, kind: ShipClass) -> ShipDims
pub fn ShipDims.port_x(d: ShipDims, i: i32) -> f64
pub fn ShipDims.port_local(d: ShipDims, i: i32, side: f64) -> (f64, f64)
pub fn hull_poly(d: ShipDims, sx: f64, sy: f64, n: u64) -> Vec<(f64, f64)>
pub fn homes(count: u64) -> Vec<(f64, f64)>               // count = number of fleets, clamped 2..8
pub fn home_count(count: u64) -> u64
pub fn home_at(count: u64, i: u64) -> (f64, f64)
```

## Table lookups

```blood
pub fn fcol(f: u32) -> Rgb            pub fn fdark(f: u32) -> Rgb
pub fn fname(f: u32) -> str           pub fn fleet_name(f: u32) -> str   // "Neutral Fleet" >= 8
pub fn is_hostile_ev(ev: str) -> bool

@derive(Eq, Show) pub struct ClassInfo { pub name: str, pub hull: f64, pub speed: f64, pub ports: i32, pub arm: f64, pub vis: i32, pub dmg: f64, pub cost: (u32, u32) }
pub fn class_info(k: ShipClass) -> ClassInfo
pub fn class_key(k: ShipClass) -> str
pub fn class_from_key(s: str) -> Option<ShipClass>

@derive(Eq, Show) pub struct AmmoInfo { pub name: str, pub reload: f64, pub rng: i32, pub ship: f64, pub town: f64, pub slow: f64, pub splash: f64, pub splash_r: i32, pub moving: bool, pub dur: f64 }
pub fn ammo_info(k: AmmoKind) -> AmmoInfo
pub fn ammo_key(k: AmmoKind) -> str
pub fn ammo_from_key(s: str) -> Option<AmmoKind>

@derive(Eq, Show) pub struct StructInfo { pub name: str, pub cost: (u32, u32), pub hp: i32, pub range: i32, pub balls: i32, pub dmg: i32, pub reload: f64, pub vision: i32 }
pub fn struct_info(k: StructKind) -> StructInfo
pub fn struct_key(k: StructKind) -> str
pub fn struct_from_key(s: str) -> Option<StructKind>

pub fn terrain_key(t: Terrain) -> str        pub fn terrain_from_key(s: str) -> Option<Terrain>
pub fn town_kind_key(k: TownKind) -> str     pub fn town_kind_from_key(s: str) -> Option<TownKind>

@derive(Eq, Show) pub struct UpgradeInfo { pub key: str, pub name: str, pub desc: str }
pub fn upgrade_info(k: UpgradeKind) -> UpgradeInfo
pub fn upgrade_key(k: UpgradeKind) -> str    pub fn upgrade_name(k: UpgradeKind) -> str
pub fn upgrade_desc(k: UpgradeKind) -> str   pub fn upgrade_from_key(s: str) -> Option<UpgradeKind>

@derive(Eq, Show) pub struct Diff { pub name: str, pub income: f64, pub dmg: f64, pub speed: f64, pub react: f64, pub ships: u32, pub buy: f64, pub upg: f64, pub hp: f64, pub maxships: u32 }
pub fn diff_info(d: u32) -> Diff      // clamps d to 0..2 instead of trapping
pub fn diff_at(d: u64) -> Diff
pub fn diff_name(d: u32) -> str
```

## Captains and speech (`data.blood`)

Tables hold `str` owners, so accessors return owned clones; every name and look key fits the 23-byte
inline string, so clones never allocate.

```blood
@derive(Eq, Show) pub struct Look { pub skin: Rgb, pub hair: Option<Rgb> = .None, pub hairstyle: str = "",
    pub beard: str = "", pub beardc: Option<Rgb> = .None, pub hat: str = "none", pub hatc: Option<Rgb> = .None,
    pub coat: Option<Rgb> = .None, pub special: str = "", pub specs: bool = false, pub smile: bool = false,
    pub ear: bool = false, pub scar: bool = false, pub patch: bool = false }
@derive(Eq, Show) pub struct Captain { pub name: str, pub arch: str, pub voice: u32, pub look: Look }

pub const ARCH_KEYS: [str; 6]          // bold, salt, scholar, merchant, charmer, stoic
pub fn arch_title(arch: str) -> str    // "Swashbuckler", ... ("" unknown)
pub fn arch_desc(arch: str) -> str     // "+10% cannon damage", ...

pub fn captain(f: u32, idx: u64) -> Captain    // CAPTAINS[f][idx % 6], f clamped 0..7
pub fn captains(f: u32) -> Vec<Captain>
pub fn captain_by_name(name: str) -> Option<Captain>   // CAPTAINS + RESCUED + HOLIDAY (net.py)
pub fn ship_name(f: u32, idx: u64) -> str      // SHIP_NAMES[f][idx % 6]
pub fn ship_names(f: u32) -> Vec<str>
pub const RESCUED_SHIPS: [str; 6]
pub fn rescued_ship_name(i: u64) -> str        // RESCUED_SHIPS[i % 6]
pub fn rescued(i: u64) -> Captain              // RESCUED[i % 6]
pub fn rescued_all() -> Vec<Captain>
pub fn holiday(i: u64) -> Captain              // 0 Father Time, 1 Baby New Year
pub fn holiday_count() -> u64                  // 2
pub fn is_holiday_name(name: str) -> bool      // HOLIDAY_NAMES
pub fn holiday_ship(name: str) -> Option<str>  // HOLIDAY_SHIPS
pub fn class_name(total: (i32, i32, i32)) -> str  // class_name((sails, cannons, hull))

// bark lines: HOLIDAY_LINES[name][ev] when present, else LINES[arch][ev]
pub fn arch_line_count(arch: str, ev: str) -> u64
pub fn arch_line_at(arch: str, ev: str, i: u64) -> str      // "" when unknown/out of range
pub fn arch_lines(arch: str, ev: str) -> Vec<str>
pub fn holiday_line_count(name: str, ev: str) -> u64
pub fn holiday_line_at(name: str, ev: str, i: u64) -> str
pub fn holiday_lines(name: str, ev: str) -> Vec<str>
pub fn bark_line_count(name: str, arch: str, ev: str) -> u64
pub fn bark_line_at(name: str, arch: str, ev: str, i: u64) -> str
pub fn bark_lines(name: str, arch: str, ev: str) -> Vec<str>
```

Event keys: `move, attack, hold, hit, low, upgrade, loot, discover, sink, kill, idle, capture, map,
treasure, rescue`. Unknown arch/event/name gives count 0, `""`, or an empty `Vec`.

## Campaign (`campaign.blood`)

Static chapter data only (sim owns runtime Scenario/Objective progress).

```blood
@derive(Eq, Show) pub struct ChapterObjective { pub id: str, pub kind: str, pub need: u32, pub text: str, pub optional: bool }
// kind: "capture", "hold", "dig", "rescue", "sink", "discover", "defend"

@derive(Eq, Show) pub struct ChapterLine { pub at: Option<f64>, pub on: Option<str>, pub n: Option<u32>,
    pub id: Option<str>, pub who: str, pub text: str }
// exactly one of at / on is set; on: "start", "capture", "dig", "rescue", "sink", "obj";
// n for capture/dig/rescue/sink; id for on == "obj"

@derive(Eq, Show) pub struct Chapter {
    pub key: str, pub title: str, pub sub: str, pub blurb: str, pub brief: str,
    pub seed: u64, pub ai: u32, pub diff: u32, pub weather: u32, pub wind: u32,
    pub shipcls: u32, pub ammo: u32, pub gold: u32, pub wood: u32,
    pub ships: Vec<ShipClass>, pub objectives: Vec<ChapterObjective>, pub lose: str,
    pub lines: Vec<ChapterLine>, pub unlocks: str,
}

@derive(Eq, Show) pub struct MetaObjective { pub id: str, pub text: str, pub optional: u32 }  // 0 or 1
@derive(Eq, Show) pub struct ChapterMeta { pub key: str, pub title: str, pub sub: str, pub blurb: str, pub brief: str,
    pub objectives: Vec<MetaObjective>, pub unlocks: str, pub ai: u32, pub humans_max: u32, pub order: Option<u32> }

pub fn chapter(key: str) -> Option<Chapter>        // None for unknown / ""
pub fn chapter_meta(key: str) -> Option<ChapterMeta>   // order = None; no seed, no lines
pub fn catalog() -> Vec<ChapterMeta>               // play order, order = Some(1..8)
pub fn chapter_key_at(i: u64) -> str               // "" past the end
pub fn chapter_exists(key: str) -> bool
```

## Notable types vs Python

* `HEX`, `MARGIN`, `SQ3`, `WORLD_W`, `WORLD_H`, `RESPAWN`, `INCOME_EVERY`, `HOLD` are `f64`;
  `COLS`/`ROWS`/`PARLEY_RANGE` are `i32`; `MAX_SHIPS` is `u64`; faction ids and counts are `u32`.
* `CLASSES`/`AMMO`/`STRUCTS` field names are kept (`reload`, `rng`, `ship`, `town`, `slow`, `splash`,
  `splash_r`, `moving`, `dur`, `cost`, `hp`, `range`, `balls`, `dmg`, `vision`, ...) with `cost` as a
  `(gold, wood)` tuple. `AMMO[...]['moving']` is a `bool`.
* `DIFFS[d]['ships']` / `maxships` are `u32`; the rest are `f64`.
* `homes(count)` takes the number of fleets (2..8) and clamps safely outside that range.
* `data`/`campaign` accessors clone (short strings are inline; `chapter()`/`catalog()` allocate their
  small `Vec`s on each call, so call them at room start or on `/campaign`, not per tick).
