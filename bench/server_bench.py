#!/usr/bin/env python3
"""Baseline/parity benchmark for the game rules + wire state builder.

Usage: python3 bench/server_bench.py [--ticks 1800] [--memory]
Runs fixed-seed rooms for each typical configuration and prints CPU per tick and state sizes.
Works against the Python implementation (booty/). The Blood server/bench should be compared to these
numbers using the same configs and seeds.
"""
import argparse, gc, json, os, resource, sys, time, tracemalloc

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
sys.path.insert(0, ROOT)
from booty.sim import World
from booty import net

CONFIGS = [
    ('2 fleets (1 human + 1 AI)', dict(humans=1, ai=1, diff=1, chat=1, shipcls=1, ammo=1, weather=1, wind=1)),
    ('4 fleets (2 humans + 2 AI)', dict(humans=2, ai=2, diff=1, chat=1, shipcls=1, ammo=1, weather=1, wind=1)),
    ('8 fleets (4 humans + 4 AI, Hard)', dict(humans=4, ai=4, diff=2, chat=1, shipcls=1, ammo=1, weather=1, wind=1)),
    ('8 fleets (1 human + 7 AI, Hard)', dict(humans=1, ai=7, diff=2, chat=1, shipcls=1, ammo=1, weather=1, wind=1)),
]

def bench(name, cfg, seed, ticks, memory=False):
    if memory:
        gc.collect(); tracemalloc.start()
    w = World(cfg, seed=seed)
    cur0 = peak0 = 0
    if memory:
        gc.collect(); cur0, peak0 = tracemalloc.get_traced_memory()
    css = {f: net.ConnState(w, f) for f in w.human_f}
    names = {f: 'P%d' % i for i, f in enumerate(w.human_f)}
    welcome_bytes = sum(len(net.dumps(net.build_welcome(w, f, names, 'ABCD'))) for f in w.human_f)
    dt = 1.0 / 30.0
    upd, st, du = [], [], []
    st_bytes = 0; st_n = 0; ev_count = 0
    t_all = time.perf_counter()
    for n in range(1, ticks + 1):
        a = time.perf_counter(); w.update(dt); upd.append(time.perf_counter() - a)
        events = w.pop_events(); ev_count += len(events)
        if n % 2 == 0:
            for f in w.human_f:
                cs = css[f]
                a = time.perf_counter(); msg = net.build_state(w, cs, events); b = time.perf_counter()
                s = net.dumps(msg); c = time.perf_counter()
                st.append(b - a); du.append(c - b); st_bytes += len(s.encode()); st_n += 1
    total = time.perf_counter() - t_all
    cur1 = peak1 = 0
    if memory:
        gc.collect(); cur1, peak1 = tracemalloc.get_traced_memory(); tracemalloc.stop()
    def ms(xs):
        xs = sorted(v * 1000 for v in xs)
        return xs
    def pct(xs, q):
        return xs[min(len(xs) - 1, int(len(xs) * q))]
    u, s, d = ms(upd), ms(st), ms(du)
    per_tick = (sum(upd) + sum(st) + sum(du)) / ticks
    print('=== %s ===' % name)
    print('cfg=%s fleets=%d humans=%d ais=%d ships=%d towns=%d' % (cfg, len(w.factions), len(w.human_f), len(w.ais), len(w.ships), len(w.towns)))
    print('sim %.0fs wall=%.2fs | update avg %.3f ms p50 %.3f p95 %.3f max %.3f' % (ticks / 30, total, sum(u) / len(u), pct(u, .5), pct(u, .95), u[-1]))
    print('build_state avg %.3f ms p95 %.3f | dumps avg %.3f ms p95 %.3f | avg state %.0f B' % (sum(s) / len(s), pct(s, .95), sum(d) / len(d), pct(d, .95), st_bytes / max(1, st_n)))
    print('welcome all humans %d B | events %d' % (welcome_bytes, ev_count))
    print('room share of one 30Hz core: %.1f%% | max rooms per core (linear): %d' % (per_tick / 0.033333 * 100, int(0.033333 / per_tick)))
    if memory:
        print('world traced memory: %.1f KiB after init, %.1f KiB after sim (peak %.1f KiB)' % (cur0 / 1024, cur1 / 1024, peak1 / 1024))
    print()

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--ticks', type=int, default=1800)
    ap.add_argument('--seed', type=int, default=12345)
    ap.add_argument('--memory', action='store_true')
    a = ap.parse_args()
    for i, (name, cfg) in enumerate(CONFIGS):
        bench(name, cfg, a.seed + i, a.ticks, a.memory)
    print('process maxrss: %.1f MiB' % (resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024.0))

if __name__ == '__main__':
    main()
