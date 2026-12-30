#!/usr/bin/env python3
"""Blood benchmark for the rules engine (`booty.sim.World`) and wire state builder (`booty.net.build_state`).

Usage (from the repo root):
    python3 bench/blood_bench.py [--ticks 3000] [--warmup 300] [--memory-ticks 1800]
                                   [--memory-counts 1,10,40] [--profile-ticks 300]
                                   [--results bench/blood_bench_results.json] [--skip-profile]

It copies `blood/core`, `blood/sim` and `blood/net` into a temporary /tmp workspace, generates a small
`booty.bench` binary package there, builds it with the same default release `blood build` flags as the
server binary (`blood build booty.bench.main -o <tmp>/booty_bench`), and runs:
  * `run` mode for the same 4 room configs and seeds as `bench/server_bench.py` (2 fleets, 4 fleets,
    8 fleets Hard, 8 fleets 1h+7a): per-tick `World.update` and (every 2nd tick, 15 Hz)
    `booty.net.build_state` timings (warmup + N measured ticks at dt=1/30).
  * `mem` mode: creates N=1/10/40 worlds in one process (each a separate room seed), optionally ticks
    them, and reports process RSS (`std.perf.rss_bytes()`, /proc/self/statm) and peak RSS
    (`std.perf.peak_rss_bytes()`, /proc/self/status VmHWM), plus cumulative heap allocation counters.
  * optional `blood profile --heap-live --json --runs 1 --warmup 0 --no-checksum` runs for N=0/1/10/40
    to get the peak live heap bytes from Blood's counting allocator.

Results are written as JSON to `bench/blood_bench_results.json`; `bench/BLOOD_BENCH.md` summarises
them against the Python numbers in `bench/BASELINE.md`. Requires `blood` on PATH:
    export PATH="$HOME/.blood/bin:$HOME/.local/bin:$PATH"
"""
import argparse
import json
import os
import platform
import shutil
import subprocess
import sys
import tempfile
import time

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))

# Same configs, names and order as bench/server_bench.py (seed = --seed + i).
CONFIGS = [
    ('2 fleets (1 human + 1 AI)', dict(humans=1, ai=1, diff=1, chat=1, shipcls=1, ammo=1, weather=1, wind=1)),
    ('4 fleets (2 humans + 2 AI)', dict(humans=2, ai=2, diff=1, chat=1, shipcls=1, ammo=1, weather=1, wind=1)),
    ('8 fleets (4 humans + 4 AI, Hard)', dict(humans=4, ai=4, diff=2, chat=1, shipcls=1, ammo=1, weather=1, wind=1)),
    ('8 fleets (1 human + 7 AI, Hard)', dict(humans=1, ai=7, diff=2, chat=1, shipcls=1, ammo=1, weather=1, wind=1)),
]

# Python numbers from bench/BASELINE.md (60 s = 1800 ticks, CPython 3.14, same machine).
PYTHON_BASELINE = [
    dict(name='2 fleets (1 human + 1 AI)', update_avg_ms=0.33, update_p95_ms=0.52, state_avg_ms=0.12,
         share_pct=1.2, rooms_per_core=84, world_init_kib=365, world_sim_kib=566),
    dict(name='4 fleets (2 humans + 2 AI)', update_avg_ms=0.84, update_p95_ms=1.21, state_avg_ms=0.15,
         share_pct=3.0, rooms_per_core=33, world_init_kib=387, world_sim_kib=749),
    dict(name='8 fleets (4 humans + 4 AI, Hard)', update_avg_ms=2.16, update_p95_ms=3.33, state_avg_ms=0.18,
         share_pct=7.5, rooms_per_core=13, world_init_kib=434, world_sim_kib=1125),
    dict(name='8 fleets (1 human + 7 AI, Hard)', update_avg_ms=2.15, update_p95_ms=3.25, state_avg_ms=0.20,
         share_pct=6.7, rooms_per_core=14, world_init_kib=None, world_sim_kib=None),
]

BLOOD_MAIN = r'''namespace booty.bench

// Generated benchmark program for bench/blood_bench.py. It is a tiny CLI:
//   booty_bench --mode run --humans H --ai A --diff D --seed S --art-seed A --warmup W --ticks T
//   booty_bench --mode mem --humans H --ai A --diff D --seed S --n N --ticks T
// and writes a single-line JSON object to stdout.
// Every timing is printed as integer nanoseconds (the Python driver converts to ms and percentiles).

priv fn arg_val(args: Vec<str>, name: str, def: str) -> str {
    let i: u64 = 0
    while i + 1 < args.len() {
        if args[i] == name { return args[i + 1].clone() }
        i += 1
    }
    def.clone()
}

priv fn parse_u64_or(s: str, def: u64) -> u64 {
    let v: u64 = 0
    let any = false
    for c in s.chars() {
        if c < 48 || c > 57 { return def }
        v = v * 10 + (c - 48).to_u64()
        any = true
    }
    if !any { return def }
    v
}

priv fn make_cfg(humans: u32, ai: u32, diff: u32) -> booty.core.Cfg {
    booty.core.Cfg { humans: humans, ai: ai, diff: diff, chat: 1, shipcls: 1, ammo: 1, weather: 1, wind: 1, ..booty.core.Cfg.new() }
}

priv fn pct(xs: Vec<u64>, q: f64) -> u64 {
    let n = xs.len()
    if n == 0 { return 0 }
    let idx = std.num.min(n - 1, (n.to_f64() * q).to_u64())
    xs[idx]
}

priv fn sum_u64(xs: Vec<u64>) -> u64 {
    let total: u64 = 0
    for x in xs { total += x }
    total
}

priv fn vec_insert_at<T>(mut v: Vec<T>, at: u64, move x: T) {
    v.push(x)
    let last = v.len() - 1
    let lim = if at > last { last } else { at }
    let j = last
    while j > lim {
        v.swap(j, j - 1)
        j -= 1
    }
}

priv fn emit_stat_pair(mut b: std.bytes.Bytes, key: str, times: Vec<u64>, sum: u64) {
    b.push_str("\"")
    b.push_str(key)
    b.push_str("\":{\"count\":")
    b.push_u64(times.len())
    b.push_str(",\"sum_ns\":")
    b.push_u64(sum)
    b.push_str(",\"min_ns\":")
    b.push_u64(if times.is_empty() { 0 } else { times[0] })
    b.push_str(",\"p50_ns\":")
    b.push_u64(pct(times, 0.5))
    b.push_str(",\"p95_ns\":")
    b.push_u64(pct(times, 0.95))
    b.push_str(",\"max_ns\":")
    b.push_u64(if times.is_empty() { 0 } else { times[times.len() - 1] })
    b.push_str("}")
}

priv fn run_bench(args: Vec<str>, mut out: std.bytes.Bytes) {
    let humans = parse_u64_or(arg_val(args, "--humans", "1"), 1).to_u32()
    let ai = parse_u64_or(arg_val(args, "--ai", "1"), 1).to_u32()
    let diff = parse_u64_or(arg_val(args, "--diff", "1"), 1).to_u32()
    let seed = parse_u64_or(arg_val(args, "--seed", "12345"), 12345)
    let art_seed = parse_u64_or(arg_val(args, "--art-seed", "0"), 0)
    let warmup = parse_u64_or(arg_val(args, "--warmup", "300"), 300)
    let ticks = parse_u64_or(arg_val(args, "--ticks", "3000"), 3000)
    let dt = 1.0 / 30.0
    let cfg = make_cfg(humans, ai, diff)
    let hb0 = std.perf.heap_bytes()
    let ha0 = std.perf.heap_allocs()
    let t0 = std.perf.now_ns()
    let w = booty.sim.World.new(cfg, seed, art_seed, .None)
    let init_ns = std.perf.now_ns() - t0
    let heap_init = std.perf.heap_bytes() - hb0
    let allocs_init = std.perf.heap_allocs() - ha0
    let fleets = w.factions.len()
    let n_humans = w.human_f.len()
    let n_ais = w.ais.len()
    let n_ships = w.ships.len()
    let n_towns = w.towns.len()
    let n_missions = w.missions.len()
    let n_gifts = w.gifts.len()
    let n_structs = w.structs.len()
    // welcome sizes, same as bench/server_bench.py
    let names: Vec<(u32, str)> = []
    let hi: u64 = 0
    while hi < n_humans {
        names.push((w.human_f[hi], "P${hi}"))
        hi += 1
    }
    let welcome_bytes: u64 = 0
    for h in w.human_f {
        welcome_bytes += booty.net.build_welcome(w, h, names.clone(), "ABCD").len()
    }
    let cs_list: Vec<booty.net.ConnState> = []
    for h in w.human_f { cs_list.push(booty.net.ConnState.new(w, h)) }
    // warmup ticks (not measured)
    let wi: u64 = 0
    while wi < warmup {
        w.update(dt)
        let _ = w.pop_events()
        wi += 1
    }
    let update_ns: Vec<u64> = []
    let state_ns: Vec<u64> = []
    let state_bytes: u64 = 0
    let events_total: u64 = 0
    let hb1 = std.perf.heap_bytes()
    let ha1 = std.perf.heap_allocs()
    let wall0 = std.perf.now_ns()
    let n: u64 = 1
    while n <= ticks {
        let a = std.perf.now_ns()
        w.update(dt)
        let b = std.perf.now_ns()
        update_ns.push(b - a)
        let events = w.pop_events()
        events_total += events.len()
        if n % 2 == 0 {
            let h: u64 = 0
            while h < cs_list.len() {
                let r = try { cs_list.remove(h)? }
                match r {
                    .Ok(cs_h) => {
                        let ev_h = events.clone()
                        let a2 = std.perf.now_ns()
                        let msg = booty.net.build_state(w, mut cs_h, ev_h)
                        let b2 = std.perf.now_ns()
                        state_ns.push(b2 - a2)
                        state_bytes += msg.len()
                        vec_insert_at(mut cs_list, h, cs_h)
                    }
                    .Err(_) => {}
                }
                h += 1
            }
        }
        n += 1
    }
    let wall_ns = std.perf.now_ns() - wall0
    let heap_ticks = std.perf.heap_bytes() - hb1
    let allocs_ticks = std.perf.heap_allocs() - ha1
    let update_sum = sum_u64(update_ns)
    let state_sum = sum_u64(state_ns)
    update_ns.sort()
    state_ns.sort()

    out.push_str("{\"mode\":\"run\"")
    out.push_str(",\"humans\":"); out.push_u64(humans.to_u64())
    out.push_str(",\"ai\":"); out.push_u64(ai.to_u64())
    out.push_str(",\"diff\":"); out.push_u64(diff.to_u64())
    out.push_str(",\"seed\":"); out.push_u64(seed)
    out.push_str(",\"art_seed\":"); out.push_u64(art_seed)
    out.push_str(",\"warmup_ticks\":"); out.push_u64(warmup)
    out.push_str(",\"ticks\":"); out.push_u64(ticks)
    out.push_str(",\"fleets\":"); out.push_u64(fleets)
    out.push_str(",\"human_fleets\":"); out.push_u64(n_humans)
    out.push_str(",\"ai_fleets\":"); out.push_u64(n_ais)
    out.push_str(",\"ships\":"); out.push_u64(n_ships)
    out.push_str(",\"towns\":"); out.push_u64(n_towns)
    out.push_str(",\"missions\":"); out.push_u64(n_missions)
    out.push_str(",\"gifts\":"); out.push_u64(n_gifts)
    out.push_str(",\"structs\":"); out.push_u64(n_structs)
    out.push_str(",\"init_ns\":"); out.push_u64(init_ns)
    out.push_str(",\"wall_ns\":"); out.push_u64(wall_ns)
    out.push_str(",\"welcome_bytes\":"); out.push_u64(welcome_bytes)
    out.push_str(",\"events_total\":"); out.push_u64(events_total)
    out.push_str(",\"state_total_bytes\":"); out.push_u64(state_bytes)
    out.push_str(",\"heap_init_bytes\":"); out.push_u64(heap_init)
    out.push_str(",\"allocs_init\":"); out.push_u64(allocs_init)
    out.push_str(",\"heap_ticks_bytes\":"); out.push_u64(heap_ticks)
    out.push_str(",\"allocs_ticks\":"); out.push_u64(allocs_ticks)
    out.push_str(",\"rss_bytes\":"); out.push_u64(std.perf.rss_bytes() ?? 0)
    out.push_str(",\"peak_rss_bytes\":"); out.push_u64(std.perf.peak_rss_bytes() ?? 0)
    out.push_str(",")
    emit_stat_pair(mut out, "update", update_ns, update_sum)
    out.push_str(",")
    emit_stat_pair(mut out, "state", state_ns, state_sum)
    out.push_str("}")
}

priv fn run_mem(args: Vec<str>, mut out: std.bytes.Bytes) {
    let humans = parse_u64_or(arg_val(args, "--humans", "4"), 4).to_u32()
    let ai = parse_u64_or(arg_val(args, "--ai", "4"), 4).to_u32()
    let diff = parse_u64_or(arg_val(args, "--diff", "2"), 2).to_u32()
    let seed = parse_u64_or(arg_val(args, "--seed", "12345"), 12345)
    let n = parse_u64_or(arg_val(args, "--n", "1"), 1)
    let ticks = parse_u64_or(arg_val(args, "--ticks", "0"), 0)
    let dt = 1.0 / 30.0
    let cfg = make_cfg(humans, ai, diff)
    let rss0 = std.perf.rss_bytes() ?? 0
    let peak0 = std.perf.peak_rss_bytes() ?? 0
    let hb0 = std.perf.heap_bytes()
    let ha0 = std.perf.heap_allocs()
    let worlds: Vec<booty.sim.World> = []
    let i: u64 = 0
    while i < n {
        let sd = seed + i
        worlds.push(booty.sim.World.new(cfg, sd, sd + 777, .None))
        i += 1
    }
    let rss_init = std.perf.rss_bytes() ?? 0
    let peak_init = std.perf.peak_rss_bytes() ?? 0
    let heap_init = std.perf.heap_bytes() - hb0
    let allocs_init = std.perf.heap_allocs() - ha0
    let t: u64 = 0
    while t < ticks {
        let j: u64 = 0
        while j < worlds.len() {
            worlds[j].update(dt)
            let _ = worlds[j].pop_events()
            j += 1
        }
        t += 1
    }
    let rss_sim = std.perf.rss_bytes() ?? 0
    let peak_sim = std.perf.peak_rss_bytes() ?? 0
    let heap_sim = std.perf.heap_bytes() - hb0
    let allocs_sim = std.perf.heap_allocs() - ha0
    let alive = worlds.len()
    out.push_str("{\"mode\":\"mem\"")
    out.push_str(",\"humans\":"); out.push_u64(humans.to_u64())
    out.push_str(",\"ai\":"); out.push_u64(ai.to_u64())
    out.push_str(",\"diff\":"); out.push_u64(diff.to_u64())
    out.push_str(",\"seed\":"); out.push_u64(seed)
    out.push_str(",\"n\":"); out.push_u64(n)
    out.push_str(",\"ticks\":"); out.push_u64(ticks)
    out.push_str(",\"alive\":"); out.push_u64(alive)
    out.push_str(",\"rss_before\":"); out.push_u64(rss0)
    out.push_str(",\"rss_after_init\":"); out.push_u64(rss_init)
    out.push_str(",\"rss_after_sim\":"); out.push_u64(rss_sim)
    out.push_str(",\"peak_before\":"); out.push_u64(peak0)
    out.push_str(",\"peak_after_init\":"); out.push_u64(peak_init)
    out.push_str(",\"peak_after_sim\":"); out.push_u64(peak_sim)
    out.push_str(",\"heap_after_init\":"); out.push_u64(heap_init)
    out.push_str(",\"heap_after_sim\":"); out.push_u64(heap_sim)
    out.push_str(",\"allocs_after_init\":"); out.push_u64(allocs_init)
    out.push_str(",\"allocs_after_sim\":"); out.push_u64(allocs_sim)
    out.push_str("}")
}

pub fn main() -> u8 needs { std.sys.Stdio, std.sys.Env } fails { std.sys.IoError } {
    let args = std.os.args()
    let mode = arg_val(args, "--mode", "run")
    let out = std.bytes.Bytes.new()
    if mode == "mem" {
        run_mem(args, mut out)
    } else {
        run_bench(args, mut out)
    }
    std.sys.Stdio.write_out(out.view_of())?
    0
}
'''

PACKAGE_BLOOD = '''Package {
    name: "booty.bench"
    entry: "booty.bench.main"
    caps: [.Stdio, .Env]
    deps: [
        Dep { name: "booty.core", source: .Path { path: "../core" } }
        Dep { name: "booty.sim", source: .Path { path: "../sim" } }
        Dep { name: "booty.net", source: .Path { path: "../net" } }
    ]
}
'''

WORKSPACE_BLOOD = '''Workspace {
    members: ["core", "sim", "net", "bench"]
}
'''


def blood_env():
    env = dict(os.environ)
    env['PATH'] = (os.path.expanduser('~/.blood/bin') + ':' + os.path.expanduser('~/.local/bin')
                    + ':' + env.get('PATH', ''))
    return env


def run_cmd(cmd, cwd=None, env=None, check=True):
    p = subprocess.run(cmd, cwd=cwd, env=env, capture_output=True, text=True)
    if check and p.returncode != 0:
        raise RuntimeError('command failed (%d): %s\n%s%s' % (p.returncode, ' '.join(cmd), p.stdout, p.stderr))
    return p


def make_workspace(tmp):
    """Copy blood/core + blood/sim + blood/net and write the generated booty.bench package."""
    for pkg, skip_tests in (('core', False), ('sim', True), ('net', True)):
        src = os.path.join(ROOT, 'blood', pkg)
        dst = os.path.join(tmp, pkg)
        os.makedirs(dst, exist_ok=True)
        for name in sorted(os.listdir(src)):
            if not name.endswith('.blood'):
                continue
            if skip_tests and name.endswith('_tests.blood'):
                continue
            shutil.copyfile(os.path.join(src, name), os.path.join(dst, name))
    os.makedirs(os.path.join(tmp, 'bench'), exist_ok=True)
    with open(os.path.join(tmp, 'bench', 'package.blood'), 'w') as fh:
        fh.write(PACKAGE_BLOOD)
    with open(os.path.join(tmp, 'bench', 'main.blood'), 'w') as fh:
        fh.write(BLOOD_MAIN)
    with open(os.path.join(tmp, 'workspace.blood'), 'w') as fh:
        fh.write(WORKSPACE_BLOOD)


def ms(ns):
    return round(ns / 1e6, 6)


def stat_json(raw):
    """Convert the integer-nanosecond stat object from the Blood binary into ms + keep ns."""
    out = dict(raw)
    n = raw['count']
    out['avg_ns'] = int(round(raw['sum_ns'] / n)) if n else 0
    for k in ('min_ns', 'avg_ns', 'p50_ns', 'p95_ns', 'max_ns'):
        out[k.replace('_ns', '_ms')] = ms(out[k])
    return out


def run_blood(args, out):
    p = run_cmd(args, env=blood_env(), check=True)
    text = p.stdout.strip()
    lines = [ln for ln in text.splitlines() if ln.strip()]
    if len(lines) != 1:
        raise RuntimeError('expected one JSON line from %s, got %r' % (' '.join(args), text))
    return json.loads(lines[0])


def main(argv=None):
    ap = argparse.ArgumentParser(description='Blood benchmark for booty.sim + booty.net')
    ap.add_argument('--ticks', type=int, default=3000, help='measured ticks at 30 Hz (default 3000 = 100 s)')
    ap.add_argument('--warmup', type=int, default=300, help='warmup ticks before measuring (default 300 = 10 s)')
    ap.add_argument('--seed', type=int, default=12345, help='base seed (config i uses seed + i, like bench/server_bench.py)')
    ap.add_argument('--repeats', type=int, default=5, help='timing repeats per config; the fastest run is reported (all kept in JSON)')
    ap.add_argument('--memory-counts', default='1,10,40', help='world counts kept alive for RSS measurements')
    ap.add_argument('--memory-ticks', type=int, default=1800, help='ticks ticked on each memory world (0 = init only)')
    ap.add_argument('--profile-ticks', type=int, default=300, help='ticks per world for blood profile --heap-live')
    ap.add_argument('--skip-profile', action='store_true', help='skip the blood profile --heap-live memory runs')
    ap.add_argument('--results', default=os.path.join(ROOT, 'bench', 'blood_bench_results.json'), help='JSON output path')
    ap.add_argument('--keep-tmp', action='store_true', help='do not delete the temporary workspace')
    a = ap.parse_args(argv)

    tmp = tempfile.mkdtemp(prefix='booty_blood_bench_')
    started = time.time()
    try:
        make_workspace(tmp)
        print('temp workspace:', tmp)
        check = run_cmd(['blood', 'check'], cwd=tmp, env=blood_env())
        print('blood check: %s' % check.stdout.strip().splitlines()[-1] if check.stdout.strip() else 'blood check ok')
        bin_path = os.path.join(tmp, 'booty_bench')
        build_cmd = ['blood', 'build', 'booty.bench.main', '-o', bin_path, '--json']
        build = run_cmd(build_cmd, cwd=tmp, env=blood_env())
        build_json = {}
        try:
            build_json = json.loads(build.stdout.strip().splitlines()[-1])
        except Exception:
            build_json = {}
        print('blood build: %s' % ('ok' if os.path.isfile(bin_path) else 'FAILED'))
        ver = run_cmd(['blood', '--version'], env=blood_env()).stdout.strip()

        configs_out = []
        for i, (name, cfg) in enumerate(CONFIGS):
            seed = a.seed + i
            art_seed = seed + 777
            repeats = []
            raws = []
            rep_i = 0
            while rep_i < max(1, a.repeats):
                raw_rep = run_blood([bin_path, '--mode', 'run', '--humans', str(cfg['humans']), '--ai', str(cfg['ai']),
                                      '--diff', str(cfg['diff']), '--seed', str(seed), '--art-seed', str(art_seed),
                                      '--warmup', str(a.warmup), '--ticks', str(a.ticks)], None)
                ru = raw_rep['update']
                rs = raw_rep['state']
                repeats.append(dict(
                    update_avg_ms=ms(ru['sum_ns'] / max(1, ru['count'])),
                    update_p95_ms=ms(ru['p95_ns']),
                    update_max_ms=ms(ru['max_ns']),
                    state_avg_ms=ms(rs['sum_ns'] / max(1, rs['count'])),
                    state_p95_ms=ms(rs['p95_ns']),
                    update_sum_ns=ru['sum_ns'],
                ))
                raws.append(raw_rep)
                rep_i += 1
            best_i = 0
            best_sum = raws[0]['update']['sum_ns']
            for ri in range(len(raws)):
                if raws[ri]['update']['sum_ns'] < best_sum:
                    best_sum = raws[ri]['update']['sum_ns']
                    best_i = ri
            raw = raws[best_i]
            upd = stat_json(raw['update'])
            stt = stat_json(raw['state'])
            st_count = max(1, stt['count'])
            avg_state_bytes = raw['state_total_bytes'] / st_count
            per_tick_ns = (upd['sum_ns'] + stt['sum_ns']) / max(1, a.ticks)
            room_share = per_tick_ns / 1e9 / (1.0 / 30.0) * 100.0
            rooms_per_core = int((1.0 / 30.0) / (per_tick_ns / 1e9)) if per_tick_ns > 0 else 0
            py = PYTHON_BASELINE[i]
            entry = dict(
                name=name, cfg=cfg, seed=seed, art_seed=art_seed,
                fleets=raw['fleets'], human_fleets=raw['human_fleets'], ai_fleets=raw['ai_fleets'],
                ships=raw['ships'], towns=raw['towns'], missions=raw['missions'], gifts=raw['gifts'],
                structs=raw['structs'], warmup_ticks=raw['warmup_ticks'], ticks=raw['ticks'],
                init_ms=ms(raw['init_ns']), wall_ms=ms(raw['wall_ns']),
                repeats=repeats, selected_repeat=best_i,
                welcome_bytes=raw['welcome_bytes'], events_total=raw['events_total'],
                heap_init_bytes=raw['heap_init_bytes'], allocs_init=raw['allocs_init'],
                heap_ticks_bytes=raw['heap_ticks_bytes'], allocs_ticks=raw['allocs_ticks'],
                heap_per_tick_bytes=int(raw['heap_ticks_bytes'] / max(1, a.ticks)),
                rss_bytes=raw['rss_bytes'], peak_rss_bytes=raw['peak_rss_bytes'],
                update=upd, state=stt,
                state_avg_bytes=round(avg_state_bytes, 1),
                room_share_pct=round(room_share, 4), rooms_per_core=rooms_per_core,
                python_baseline=dict(
                    update_avg_ms=py['update_avg_ms'], update_p95_ms=py['update_p95_ms'],
                    state_avg_ms=py['state_avg_ms'], share_pct=py['share_pct'], rooms_per_core=py['rooms_per_core'],
                    world_init_kib=py['world_init_kib'], world_sim_kib=py['world_sim_kib'],
                ),
                ratio_vs_python=dict(
                    update_avg=round(upd['avg_ms'] / py['update_avg_ms'], 4) if py['update_avg_ms'] else None,
                    update_p95=round(upd['p95_ms'] / py['update_p95_ms'], 4) if py['update_p95_ms'] else None,
                    update_speedup=round(py['update_avg_ms'] / upd['avg_ms'], 2) if upd['avg_ms'] else None,
                    p95_speedup=round(py['update_p95_ms'] / upd['p95_ms'], 2) if upd['p95_ms'] else None,
                ),
            )
            configs_out.append(entry)
            print('%-38s update avg %.3f ms p95 %.3f ms max %.3f ms | state avg %.3f ms p95 %.3f ms avg %.0f B | share %.2f%% rooms/core %d' % (
                name, upd['avg_ms'], upd['p95_ms'], upd['max_ms'], stt['avg_ms'], stt['p95_ms'],
                avg_state_bytes, room_share, rooms_per_core))

        counts = [int(x) for x in a.memory_counts.split(',') if x.strip()]
        memory_out = []
        for i, (name, cfg) in enumerate(CONFIGS):
            seed = a.seed + i
            for n in counts:
                raw = run_blood([bin_path, '--mode', 'mem', '--humans', str(cfg['humans']), '--ai', str(cfg['ai']),
                                  '--diff', str(cfg['diff']), '--seed', str(seed), '--n', str(n),
                                  '--ticks', str(a.memory_ticks)], None)
                rss_inc_init = raw['rss_after_init'] - raw['rss_before']
                rss_inc_sim = raw['rss_after_sim'] - raw['rss_before']
                entry = dict(
                    config=name, cfg=cfg, seed=seed, n=n, ticks=a.memory_ticks, alive=raw['alive'],
                    rss_before=raw['rss_before'], rss_after_init=raw['rss_after_init'], rss_after_sim=raw['rss_after_sim'],
                    rss_delta_init=max(0, rss_inc_init), rss_delta_sim=max(0, rss_inc_sim),
                    rss_per_world_init=round(rss_inc_init / n, 1) if n else None,
                    rss_per_world_sim=round(rss_inc_sim / n, 1) if n else None,
                    peak_before=raw['peak_before'], peak_after_init=raw['peak_after_init'],
                    peak_after_sim=raw['peak_after_sim'],
                    heap_after_init=raw['heap_after_init'], heap_after_sim=raw['heap_after_sim'],
                    heap_per_world_init=round(raw['heap_after_init'] / n, 1) if n else None,
                    heap_per_world_sim=round(raw['heap_after_sim'] / n, 1) if n else None,
                    allocs_after_init=raw['allocs_after_init'], allocs_after_sim=raw['allocs_after_sim'],
                )
                memory_out.append(entry)
                print('mem %-38s n=%-2d rss+init %6.1f KiB (%6.1f KiB/world) rss+sim %6.1f KiB (%6.1f KiB/world) peak %6.1f KiB' % (
                    name, n, entry['rss_delta_init'] / 1024.0, (entry['rss_per_world_init'] or 0) / 1024.0,
                    entry['rss_delta_sim'] / 1024.0, (entry['rss_per_world_sim'] or 0) / 1024.0,
                    raw['peak_after_sim'] / 1024.0))

        heap_profile_out = []
        if not a.skip_profile:
            pname, pcfg = CONFIGS[2]
            for n in [0] + counts:
                cmd = ['blood', 'profile', 'booty.bench.main', '--heap-live', '--json', '--runs', '1',
                       '--warmup', '0', '--no-checksum', '--',
                       '--mode', 'mem', '--humans', str(pcfg['humans']), '--ai', str(pcfg['ai']),
                       '--diff', str(pcfg['diff']), '--seed', str(a.seed + 2), '--n', str(n),
                       '--ticks', str(a.profile_ticks)]
                p = run_cmd(cmd, cwd=tmp, env=blood_env(), check=False)
                if p.returncode != 0:
                    print('WARNING: blood profile --heap-live failed for n=%d (exit %d): %s' % (n, p.returncode, (p.stderr or p.stdout).strip()[:500]))
                    heap_profile_out.append(dict(config=pname, n=n, ticks=a.profile_ticks, error='blood profile failed (exit %d)' % p.returncode,
                                                  peak_bytes=None, per_world_bytes=None, command=' '.join(cmd)))
                    continue
                data = json.loads(p.stdout.strip())
                hl = data.get('heap_live') or {}
                heap_profile_out.append(dict(
                    config=pname, n=n, ticks=a.profile_ticks,
                    peak_bytes=hl.get('peak_bytes', 0), live_bytes_at_exit=hl.get('live_bytes', 0),
                    live_count_at_exit=hl.get('live_count', 0),
                    build_mode=(data.get('target') or {}).get('build_mode'),
                    command=' '.join(cmd)))
                print('heap_live %-38s n=%-2d peak %8.1f KiB' % (pname, n, hl.get('peak_bytes', 0) / 1024.0))

        base_peak = None
        for hp in heap_profile_out:
            if hp['n'] == 0 and hp.get('peak_bytes') is not None:
                base_peak = hp['peak_bytes']
        for hp in heap_profile_out:
            pk = hp.get('peak_bytes')
            if hp['n'] > 0 and base_peak is not None and pk is not None and pk >= base_peak:
                hp['per_world_bytes'] = round((pk - base_peak) / hp['n'], 1)
            else:
                hp['per_world_bytes'] = None

        meta = dict(
            generated_at=time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
            blood_version=ver,
            blood_path=shutil.which('blood', path=blood_env()['PATH']) or 'blood',
            build_command=['blood', 'build', 'booty.bench.main', '-o', '<tmp>/booty_bench', '--json'],
            build_flags='default release (no --dev; no explicit --opt/--lto; overflow checks kept)',
            build_mode='release (blood build defaults to release; no --dev, default --opt; overflow checks kept)',
            build_ok=bool(build_json.get('ok', os.path.isfile(bin_path))),
            binary_bytes=os.path.getsize(bin_path) if os.path.isfile(bin_path) else 0,
            check_ok=True,
            workspace='temporary copy of blood/core, blood/sim, blood/net + generated booty.bench package',
            configs_source='bench/server_bench.py CONFIGS (same names, cfg and seed = base_seed + i)',
            python_baseline_source='bench/BASELINE.md',
            platform=platform.platform(),
            python_version=platform.python_version(),
            cpu_count=os.cpu_count(),
            loadavg_at_start=open('/proc/loadavg').read().strip() if os.path.exists('/proc/loadavg') else '',
            repeats=a.repeats,
            dt=1.0 / 30.0,
            warmup_ticks=a.warmup,
            measured_ticks=a.ticks,
            memory=dict(
                counts=counts, ticks=a.memory_ticks,
                rss_method='std.perf.rss_bytes() reads /proc/self/statm resident pages; peak is std.perf.peak_rss_bytes() (/proc/self/status VmHWM)',
                heap_method='std.perf.heap_bytes() is cumulative allocated bytes (not live); blood profile --heap-live reports peak live heap bytes from the instrumented counting allocator',
                limitations=(
                    'RSS deltas are page-granular and include allocator arena retention/overhead; '
                    'measure N=1/10/40 kept alive simultaneously and divide by N; process base and std '
                    'library overhead are not removed from RSS (peak heap profile subtracts the N=0 run)'
                )),
            script_wall_s=round(time.time() - started, 2),
        )
        results = dict(meta=meta, python_baseline=PYTHON_BASELINE, configs=configs_out,
                       memory=memory_out, heap_profile=heap_profile_out)
        with open(a.results, 'w') as fh:
            json.dump(results, fh, indent=2, sort_keys=False)
            fh.write('\n')
        print('wrote', a.results)
        return 0
    finally:
        if a.keep_tmp:
            print('kept temp workspace:', tmp)
        else:
            shutil.rmtree(tmp, ignore_errors=True)


if __name__ == '__main__':
    sys.exit(main())
