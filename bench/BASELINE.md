# Server performance baseline (Python 0.15.0)

Measured on the dev machine (CPython 3.14, Linux x86-64), 60 s game time = 1800 ticks at 30 Hz,
15 Hz `build_state` + JSON per human. Reproduce with `python3 bench/server_bench.py`.

| Room type | `update()` avg / p95 | state build+dumps avg | Share of one 30 Hz core | Max rooms per core | World memory (traced) |
|---|---:|---:|---:|---:|---:|
| 2 fleets (1 human + 1 AI) | 0.33 / 0.52 ms | 0.12 ms | 1.2 % | 84 | 365 KiB → 566 KiB |
| 4 fleets (2 humans + 2 AI) | 0.84 / 1.21 ms | 0.15 ms | 3.0 % | 33 | 387 KiB → 749 KiB |
| 8 fleets (4 humans + 4 AI, Hard) | 2.16 / 3.33 ms | 0.18 ms | 7.5 % | 13 | 434 KiB → 1,125 KiB |
| 8 fleets (1 human + 7 AI, Hard) | 2.15 / 3.25 ms | 0.20 ms | 6.7 % | 14 | — |

* Process baseline RSS: ~32 MiB. World init (map gen): 39–52 ms. State ~1.1–1.4 KB per human per send.
* cProfile (8-fleet Hard): ~95 % of sim time is AI scanning — 6.1M `hdist()` + 4.5M `hostile()` calls/60 s
  (`find_target`, `pick_ammo`). Algorithmic caching (re-target ~4×/s) + typed Blood should cut this hugely.
* Memory: Python hex grid alone is ~192 KiB (1,728 tuple keys in a dict); rest is object dicts, fog sets,
  paths, events.

Blood microbenchmarks on the same machine:
* 5.3M hex-distance + team checks (AI scan shape): Python 2.80 s; Blood release 0.02–0.03 s (~100×);
  Blood peak RSS 1.9 MiB.
* Dense sin/exp loop (audio shape, for client): Node/V8 0.60 s; Blood 0.32 s (~2×) — V8 JIT is good;
  Blood's big advantage is against CPython, not V8.

Targets for the Blood server: 8-fleet room `update` p95 < 1 ms, room memory < 200 KiB, 40 rooms of
8 fleets comfortably at 30 Hz on one core, state bytes identical.

See `bench/BLOOD_BENCH.md` for the measured Blood results (`python3 bench/blood_bench.py`):
8-fleet `update` avg 0.049 ms / p95 0.072 ms (~44–46× faster), `build_state` incl. JSON ~0.01 ms,
~205–213 KiB per 8-fleet room (~5–5.5× smaller), ~10.5 MiB process RSS for 40 rooms.
