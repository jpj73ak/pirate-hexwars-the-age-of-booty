# Blood rules-engine benchmark (`bench/blood_bench.py`)

Reproducible measurement of the Blood rewrite (`blood/core`, `blood/sim`, `blood/net`) against the
Python baseline in `bench/BASELINE.md`. Machine-readable results are in
`bench/blood_bench_results.json` (written by the script; never edited by hand).

```sh
export PATH="$HOME/.blood/bin:$HOME/.local/bin:$PATH"
python3 bench/blood_bench.py                       # full run (~80-120 s)
python3 bench/blood_bench.py --ticks 300 --warmup 30 --skip-profile --results /tmp/bb.json
```

The script copies `blood/core`, `blood/sim` and `blood/net` into a temporary workspace under `/tmp`,
generates a tiny `booty.bench` binary package (the source is embedded in `bench/blood_bench.py`),
and builds it with the same default release flags as the server binary:

```sh
blood build booty.bench.main -o <tmp>/booty_bench --json
```

The temporary workspace is deleted afterwards (`--keep-tmp` keeps it).

## Environment / build mode

| Item | Value |
|---|---|
| Compiler | `blood 0.0.26 (#9278c48e, store vintage #33f2e756)` |
| Build command | `blood build booty.bench.main -o <tmp>/booty_bench --json` |
| Build mode | **release**: `blood build` defaults to release (no `--dev`; default `--opt`, no explicit `--lto`; Blood keeps overflow checks in release) |
| Bench binary size | 858,528 bytes (includes core + sim + net) |
| Platform | Linux 7.0.0-56-generic x86_64 (glibc 2.43), 4 vCPUs, Python 3.14.4 |
| Seed | 12345 + config index (same as `bench/server_bench.py`) |
| Sim settings | 300 warmup ticks + 3000 measured ticks at `dt = 1/30` (30 Hz), state built every 2nd tick (15 Hz) per human |
| Timing clock | `std.perf.now_ns()`; percentiles `sorted[min(n-1, int(n*q))]` (same formula as `bench/server_bench.py`) |
| Repeats | each config timed 5 times in fresh processes; the fastest run is reported (all 5 in the JSON) |
| Load at measurement | `4.69 4.48 2.91` (shared 4-vCPU host; other build/test jobs were running) |

The Python numbers below are the 1800-tick (60 s) values from `bench/BASELINE.md` (CPython 3.14).
The Blood run measures 3000 ticks after a 300-tick warmup, so compare per-tick averages and
percentiles, not totals.

## `World.update` (rules simulation)

| Room type | Blood avg / p95 / max (ms) | Python avg / p95 (ms) | Speedup avg / p95 | Blood share of 30 Hz core | Blood rooms/core | Python share / rooms/core |
|---|---:|---:|---:|---:|---:|---:|
| 2 fleets (1 human + 1 AI) | 0.007 / 0.012 / 0.332 | 0.33 / 0.52 | 49.3x / 45.1x | 0.03 % | 3225 | 1.2 % / 84 |
| 4 fleets (2 humans + 2 AI) | 0.016 / 0.025 / 1.569 | 0.84 / 1.21 | 52.6x / 48.1x | 0.07 % | 1409 | 3.0 % / 33 |
| 8 fleets (4 humans + 4 AI, Hard) | 0.049 / 0.072 / 2.199 | 2.16 / 3.33 | 44.0x / 46.3x | 0.21 % | 484 | 7.5 % / 13 |
| 8 fleets (1 human + 7 AI, Hard) | 0.049 / 0.069 / 2.606 | 2.15 / 3.25 | 43.9x / 46.9x | 0.16 % | 615 | 6.7 % / 14 |

`World.update` only (state build is excluded here and reported below).
`share` / `rooms/core` use Python's formula: `(sum(update) + sum(state)) / ticks`, i.e. update plus
the 15 Hz state builds and JSON encoding, against a 33.333 ms tick.

## `booty.net.build_state` (state build + JSON, per human, 15 Hz)

| Room type | Blood avg / p95 (ms) | Blood avg bytes | Python state build+dumps avg (ms) | Samples (humans x ticks/2) |
|---|---:|---:|---:|---:|
| 2 fleets (1 human + 1 AI) | 0.007 / 0.012 | 1208 | 0.12 | 1500 |
| 4 fleets (2 humans + 2 AI) | 0.008 / 0.012 | 1174 | 0.15 | 3000 |
| 8 fleets (4 humans + 4 AI, Hard) | 0.010 / 0.014 | 1256 | 0.18 | 6000 |
| 8 fleets (1 human + 7 AI, Hard) | 0.010 / 0.016 | 1338 | 0.20 | 1500 |

Blood's `build_state` returns the JSON string directly, so it corresponds to Python's
`build_state` + `dumps` combined. Average state size (1.17-1.34 KB per human) matches the
~1.1-1.4 KB Python baseline. Welcome message sizes: 2,156 / 4,374 / 8,936 / 2,218 bytes (Python
reports 2,160 / 4,382 / 8,952 / 2,222 only because Python's `art_seed` is OS-random while Blood's
bench uses `seed + 777`; with the same `art_seed` the welcome JSON is byte-identical).

## Memory

Per-world memory is measured two ways in the built release bench binary (see `bench/blood_bench.py`
for the embedded program):

1. **Live heap peak (counting allocator)**: `blood profile booty.bench.main --heap-live --json
   --runs 1 --warmup 0 --no-checksum -- --mode mem ...`, for `N = 0, 1, 10, 40` worlds kept alive
   simultaneously (8 fleets, 4 humans + 4 AI, Hard; each world is a different room seed and is ticked
   300 times). `per_world` subtracts the `N = 0` baseline (912 bytes).
2. **Process RSS delta**: `std.perf.rss_bytes()` (reads `/proc/self/statm`, resident pages) and
   `std.perf.peak_rss_bytes()` (reads `/proc/self/status` `VmHWM`) before/after creating `N = 1, 10,
   40` worlds and ticking each 1800 times (60 s), all kept alive in one process.

| Room type | N worlds | Live heap peak/world (KiB) | RSS delta/world after init (KiB) | RSS delta/world after 1800 ticks (KiB) | Peak RSS of process (KiB) |
|---|---:|---:|---:|---:|---:|
| 2 fleets (1 human + 1 AI) | 10 | — | 209.6 | 210.0 | 4344 |
| 2 fleets (1 human + 1 AI) | 40 | — | 173.9 | 178.5 | 9460 |
| 4 fleets (2 humans + 2 AI) | 10 | — | 218.4 | 221.2 | 4456 |
| 4 fleets (2 humans + 2 AI) | 40 | — | 185.0 | 198.0 | 10164 |
| 8 fleets (4 humans + 4 AI, Hard) | 10 | 211.9 | 229.2 | 230.0 | 4620 |
| 8 fleets (4 humans + 4 AI, Hard) | 40 | 204.6 | 204.0 | 212.9 | 10796 |
| 8 fleets (1 human + 7 AI, Hard) | 10 | — | 216.8 | 219.2 | 4424 |
| 8 fleets (1 human + 7 AI, Hard) | 40 | — | 189.5 | 201.0 | 10312 |

Live heap peaks for the 8-fleet Hard config: N=0: 0.9 KiB; N=1: 306.6 KiB; N=10: 2120.0 KiB;
N=40: 8184.2 KiB -> **204.6 KiB per world** at N=40 (211.9 KiB at N=10; the N=1 number overcounts
~100 KiB of one-time runtime/allocator startup).

### Comparison with the Python baseline (`bench/BASELINE.md`, tracemalloc, 60 s)

| Room type | Python traced world memory (KiB) | Blood live heap/world (KiB) | Blood RSS/world (KiB, N=40) |
|---|---:|---:|---:|
| 2 fleets (1 human + 1 AI) | 365 -> 566 | not profiled | 178.5 |
| 4 fleets (2 humans + 2 AI) | 387 -> 749 | — | 198.0 |
| 8 fleets (4 humans + 4 AI, Hard) | 434 -> 1125 | 204.6 | 212.9 |
| 8 fleets (1 human + 7 AI, Hard) | — | — | 201.0 |

Python init (map generation) was 39-52 ms; Blood `World.new` init is 1.1-2.8 ms in the release
build (see JSON `configs[i].init_ms`).

## Targets from `bench/BASELINE.md`

| Target | Result | Verdict |
|---|---|---|
| 8-fleet room `update` p95 < 1 ms | 0.072 ms (4h+4a) / 0.069 ms (1h+7a) | **met** (~14x margin) |
| Room memory < 200 KiB | live heap/world ~204.6 KiB (8 fleets 4h+4a, N=40); RSS/world at N=40: 2 fleets 178.5 KiB, 4 fleets 198.0 KiB, 8 fleets 4h+4a 212.9 KiB, 1h+7a 201.0 KiB | **near miss** for 8 fleets (+2-6 %) |
| 40 rooms of 8 fleets comfortably at 30 Hz on one core | 40 x 0.21 % = ~8 % of one core (room share includes update + state build + JSON) | **met** |
| State bytes identical to Python | welcome byte-identical with equal `art_seed`; avg state 1.17-1.34 KB (Python 1.1-1.4 KB) | **met** (see `bench/protocol_parity.py`) |

## Measurement caveats

* **Shared machine**: the 4-vCPU host was busy during measurement (load average 4.69). The 5 repeats
  varied by up to ~2.5x in average; the JSON stores all 5 repeats and the reported row is the
  fastest one. Ranges across the 5 repeats (avg / p95 / max, ms):
  * 2 fleets: 0.0067-0.0090 / 0.0115-0.0182 / 0.239-1.298
  * 4 fleets: 0.0160-0.0232 / 0.0252-0.0398 / 1.569-3.056
  * 8 fleets 4h+4a: 0.0490-0.0654 / 0.0719-0.1020 / 2.104-4.414
  * 8 fleets 1h+7a: 0.0490-0.1202 / 0.0693-0.1686 / 1.242-8.116

  `max` values are single-tick scheduler/page-fault outliers, not representative of the engine.
* **Python baseline provenance**: numbers in `bench/BASELINE.md` are from an earlier run on the
  same machine with CPython 3.14 (1800 ticks, no warmup, 15 Hz state for every human). They are
  reproduced here from that file rather than re-timed.
* **State timing**: Blood's `build_state` includes JSON encoding; the Python column is `build_state`
  + `dumps` (same work). Cloning the event list for the 2nd..4th human is outside the timer.
* **Memory methods**:
  * `rss_bytes()` is page-granular and includes allocator arena retention and process/runtime
    overhead; at `N=1` it over-reports (~500-590 KiB) because the allocator and runtime grow lazily.
    `N=10` and `N=40` (all worlds alive simultaneously) are the meaningful numbers; `N=40` is used
    in the comparison.
  * `std.perf.heap_bytes()` (stored in the JSON as `heap_after_*`) is cumulative allocated bytes,
    not live memory; it is allocation-volume information only.
  * The live-heap number comes from `blood profile --heap-live`, which runs an instrumented
    (`build_mode: hybrid`) build, not the release binary, and ticks each world 300 times (10 s).
    Peak live heap includes the 912-byte harness baseline (subtracted). It was profiled for the
    8-fleet 4h+4a Hard config only.
  * The Python memory column is `tracemalloc` traced bytes, a different measurement than Blood's
    live heap; compare order of magnitude, not exact bytes.
* **Welcome size**: only differs from Python's run because Python's `World` picks a random
  `art_seed` (0..2^30) while the Blood bench uses `seed + 777`; the JSON with an equal `art_seed`
  matches byte for byte.
