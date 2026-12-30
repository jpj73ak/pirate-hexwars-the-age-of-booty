#!/usr/bin/env python3
"""Deterministic rules-engine parity oracle for the Blood sim rewrite (bench/, not shipped).

It mirrors `booty.sim.World.snapshot()` (blood/sim/update.blood) in Python, runs a set of
fixed configs / seeds / campaign chapters with a fixed scripted command list, and writes
the expected snapshots and digests to bench/golden_sim/*.json.

Usage (from the repo root):
  python3 bench/sim_golden.py                    # regenerate bench/golden_sim/*.json
  python3 bench/sim_golden.py --check            # regenerate in memory and compare with the files
  python3 bench/sim_golden.py --emit-blood DIR   # write a Blood harness package (package.blood +
                                                   # parity_tests.blood) that replays the same cases
  python3 bench/sim_golden.py --run-blood        # copy blood/core + blood/sim + the harness into a
                                                   # temp workspace under /tmp and run blood check/test/lint
  python3 bench/sim_golden.py --dump CASE[:TICK]        # print one golden checkpoint (canonical + snapshot)
  python3 bench/sim_golden.py --dump-events CASE[:TICK] # print the canonical event stream

The snapshot format is exactly booty.sim.World.snapshot():
  time_c, winner, ships[sid, faction, hex, hp_c, sails, cannons, hull, alive],
  towns[id, owner, hp_c, tier], res[f, gold, wood], team[f, team], missions[id, done],
  gifts[id, hex, kind, taken], structs[id, kind, owner, hex, hp_c],
  objectives[id, prog, done]
with hp_c = py_round_int(hp * 100) and time_c = py_round_int(time * 100) (round half to even).
The canonical text and its FNV-1a 64-bit digest are produced identically by the Blood harness.

The ordered event stream (World.pop_events(), drained after every applied command and after every
World.update) is canonicalized the same way: one line per event, "<tick>|<k>|field=value|...",
and hashed with the same FNV-1a.  See EVENT FIELDS below and bench/golden_sim/README.md.
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)
os.environ.setdefault('BOOTY_CUTSCENE_AT', '-1')
os.environ.setdefault('BOOTY_ANGELS_AT', '-1')

from booty.campaign import CHAPTERS          # noqa: E402
from booty.core import hdist, nbrs           # noqa: E402
from booty.sim import World                  # noqa: E402

GOLDEN_DIR = os.path.join(ROOT, 'bench', 'golden_sim')
ART_SEED = 424242
DT = 1.0 / 30.0
FNV_OFFSET = 14695981039346656037
FNV_PRIME = 1099511628211

# ------------------------------------------------------------------ configs / cases
CONFIGS = {
    'free_1h1a': {'humans': 1, 'ai': 1, 'diff': 1, 'weather': 1, 'wind': 1, 'shipcls': 1, 'ammo': 1},
    'free_2h2a': {'humans': 2, 'ai': 2, 'diff': 1, 'weather': 1, 'wind': 1, 'shipcls': 1, 'ammo': 1},
    'free_4h4a': {'humans': 4, 'ai': 4, 'diff': 2, 'weather': 1, 'wind': 1, 'shipcls': 1, 'ammo': 1},
    'free_1h7a': {'humans': 1, 'ai': 7, 'diff': 2, 'weather': 1, 'wind': 1, 'shipcls': 1, 'ammo': 1},
    'classic_1h1a': {'humans': 1, 'ai': 1, 'diff': 0, 'weather': 0, 'wind': 0, 'shipcls': 0, 'ammo': 0},
    'teams_2h2a': {'humans': 2, 'ai': 2, 'diff': 1, 'allies': 1, 'aiteam': 1, 'chat': 2, 'weather': 1, 'wind': 0, 'shipcls': 1, 'ammo': 1},
    'parley_2h1a': {'humans': 2, 'ai': 1, 'diff': 0, 'weather': 1, 'wind': 1, 'shipcls': 1, 'ammo': 1},
    'free_8h0a': {'humans': 8, 'ai': 0, 'diff': 0, 'weather': 1, 'wind': 1, 'shipcls': 1, 'ammo': 1},
    'quiet_1h1a': {'humans': 1, 'ai': 1, 'diff': 1, 'chat': 0, 'weather': 1, 'wind': 1, 'shipcls': 1, 'ammo': 1},
    'capture_2h0a': {'humans': 2, 'ai': 0, 'diff': 0, 'weather': 1, 'wind': 1, 'shipcls': 1, 'ammo': 1},
    'ch1_coop': {'humans': 2, 'ai': 1, 'diff': 0, 'weather': 0, 'wind': 0, 'shipcls': 0, 'ammo': 0},
    'kraken_1h1a': {'humans': 1, 'ai': 1, 'diff': 1, 'weather': 1, 'wind': 1, 'shipcls': 1, 'ammo': 1, 'kraken': 1},
}

# scripted command variants: 'default' (roaming orders), 'structures' (sail to an island and build),
# 'parley' (sail two human fleets together, ally, then break the alliance)
CASES = [
    {'name': 'free_1h1a_s12345', 'cfg': 'free_1h1a', 'seed': 12345, 'scenario': None, 'ticks': 600, 'variant': 'default'},
    {'name': 'free_1h1a_s1502', 'cfg': 'free_1h1a', 'seed': 1502, 'scenario': None, 'ticks': 450, 'variant': 'default'},
    {'name': 'free_2h2a_s12345', 'cfg': 'free_2h2a', 'seed': 12345, 'scenario': None, 'ticks': 450, 'variant': 'default'},
    {'name': 'free_2h2a_s1503', 'cfg': 'free_2h2a', 'seed': 1503, 'scenario': None, 'ticks': 600, 'variant': 'default'},
    {'name': 'free_2h2a_s1506', 'cfg': 'free_2h2a', 'seed': 1506, 'scenario': None, 'ticks': 450, 'variant': 'default'},
    {'name': 'free_4h4a_s12345', 'cfg': 'free_4h4a', 'seed': 12345, 'scenario': None, 'ticks': 450, 'variant': 'default'},
    {'name': 'free_4h4a_s1504', 'cfg': 'free_4h4a', 'seed': 1504, 'scenario': None, 'ticks': 600, 'variant': 'default'},
    {'name': 'free_4h4a_s1507', 'cfg': 'free_4h4a', 'seed': 1507, 'scenario': None, 'ticks': 600, 'variant': 'default'},
    {'name': 'free_1h7a_s12345', 'cfg': 'free_1h7a', 'seed': 12345, 'scenario': None, 'ticks': 450, 'variant': 'default'},
    {'name': 'free_1h7a_s1508', 'cfg': 'free_1h7a', 'seed': 1508, 'scenario': None, 'ticks': 600, 'variant': 'default'},
    {'name': 'classic_1h1a_s1503', 'cfg': 'classic_1h1a', 'seed': 1503, 'scenario': None, 'ticks': 450, 'variant': 'default'},
    {'name': 'quiet_1h1a_s1507', 'cfg': 'quiet_1h1a', 'seed': 1507, 'scenario': None, 'ticks': 450, 'variant': 'default'},
    {'name': 'free_8h0a_s1504', 'cfg': 'free_8h0a', 'seed': 1504, 'scenario': None, 'ticks': 450, 'variant': 'default'},
    {'name': 'teams_2h2a_s1502', 'cfg': 'teams_2h2a', 'seed': 1502, 'scenario': None, 'ticks': 450, 'variant': 'default'},
    {'name': 'parley_2h1a_s1502', 'cfg': 'parley_2h1a', 'seed': 1502, 'scenario': None, 'ticks': 600, 'variant': 'parley'},
    {'name': 'missions_1h1a_s12345', 'cfg': 'free_1h1a', 'seed': 12345, 'scenario': None, 'ticks': 1800, 'variant': 'missions'},
    {'name': 'missions_classic_s1502', 'cfg': 'classic_1h1a', 'seed': 1502, 'scenario': None, 'ticks': 1200, 'variant': 'missions'},
    {'name': 'missions_ch2_s1502', 'cfg': 'free_1h1a', 'seed': 1502, 'scenario': 'ch2', 'ticks': 1200, 'variant': 'missions'},
    {'name': 'ch1_1h1a_s1501', 'cfg': 'free_1h1a', 'seed': 1501, 'scenario': 'ch1', 'ticks': 600, 'variant': 'default'},
    {'name': 'ch2_1h1a_s1502', 'cfg': 'free_1h1a', 'seed': 1502, 'scenario': 'ch2', 'ticks': 600, 'variant': 'default'},
    {'name': 'ch5_2h2a_s1505', 'cfg': 'free_2h2a', 'seed': 1505, 'scenario': 'ch5', 'ticks': 600, 'variant': 'structures'},
    {'name': 'ch8_4h4a_s1508', 'cfg': 'free_4h4a', 'seed': 1508, 'scenario': 'ch8', 'ticks': 600, 'variant': 'default'},
    {'name': 'ch8_1h7a_s1508', 'cfg': 'free_1h7a', 'seed': 1508, 'scenario': 'ch8', 'ticks': 600, 'variant': 'default'},
    {'name': 'ch1_classic_s1503', 'cfg': 'classic_1h1a', 'seed': 1503, 'scenario': 'ch1', 'ticks': 450, 'variant': 'default'},
    {'name': 'structures_classic_s1503', 'cfg': 'classic_1h1a', 'seed': 1503, 'scenario': None, 'ticks': 600, 'variant': 'structures'},
    {'name': 'capture_2h0a_s1504', 'cfg': 'capture_2h0a', 'seed': 1504, 'scenario': None, 'ticks': 3600, 'variant': 'capture'},
    {'name': 'ch1_2h_capture_s1501', 'cfg': 'ch1_coop', 'seed': 1501, 'scenario': 'ch1', 'ticks': 9000, 'variant': 'capture'},
    {'name': 'cutscene_1h1a_s1508', 'cfg': 'free_1h1a', 'seed': 1508, 'scenario': None, 'ticks': 300, 'variant': 'cutscene', 'setup': 'cutscene'},
    {'name': 'kraken_1h1a_s12345', 'cfg': 'kraken_1h1a', 'seed': 12345, 'scenario': None, 'ticks': 1200, 'variant': 'default'},
]

CHECKPOINTS = [1, 30, 90, 150, 240, 330, 420, 510, 600, 750, 900, 1050, 1200, 1500, 1800, 2400, 3000, 3600, 4500, 6000, 7500, 9000]


def checkpoints_for(ticks):
    return [t for t in CHECKPOINTS if t <= ticks]


# ------------------------------------------------------------------ snapshot mirror of World.snapshot()
def py_round_int(x):
    """Python round() as int: round half to even (std.f64.round_ties_even in Blood)."""
    return int(round(x))


def hex_list(h):
    return [int(h[0]), int(h[1])]


def snapshot(world):
    """Exact mirror of blood/sim/update.blood World.snapshot()."""
    ships = [{
        'sid': int(s.sid), 'faction': int(s.faction), 'hex': hex_list(s.hex),
        'hp_c': py_round_int(s.hp * 100.0), 'sails': int(s.sails), 'cannons': int(s.cannons),
        'hull': int(s.hull), 'alive': bool(s.alive),
    } for s in world.ships]
    ships.sort(key=lambda x: x['sid'])
    towns = [{
        'id': int(t.id), 'owner': int(t.owner), 'hp_c': py_round_int(t.hp * 100.0), 'tier': int(t.tier),
    } for t in world.towns]
    res = sorted([[int(f), int(r['gold']), int(r['wood'])] for f, r in world.res.items()], key=lambda x: x[0])
    team = sorted([[int(f), int(t)] for f, t in world.team.items()], key=lambda x: x[0])
    missions = sorted([[int(m.id), bool(m.done)] for m in world.missions], key=lambda x: x[0])
    gifts = [{
        'id': int(g.id), 'hex': hex_list(g.hex), 'kind': str(g.kind), 'taken': bool(g.taken),
    } for g in world.gifts]
    structs = [{
        'id': int(st.id), 'kind': str(st.kind), 'owner': int(st.owner), 'hex': hex_list(st.hex),
        'hp_c': py_round_int(st.hp * 100.0),
    } for st in world.structs]
    objectives = [{
        'id': str(o['id']), 'prog': int(o.get('prog', 0)), 'done': bool(o.get('done', False)),
    } for o in world.objectives]
    return {
        'time_c': py_round_int(world.time * 100.0),
        'winner': None if world.winner is None else int(world.winner),
        'ships': ships,
        'towns': towns,
        'res': res,
        'team': team,
        'missions': missions,
        'gifts': gifts,
        'structs': structs,
        'objectives': objectives,
    }


# ------------------------------------------------------------------ canonical text + FNV-1a digest
# The format is built section by section and also implemented verbatim in the generated Blood harness:
#   header    "t=<time_c>;w=<-|winner>"
#   ships     "ships=[<sid>:<faction>:<q>,<r>:<hp_c>:<sails>,<cannons>,<hull>:<0|1>;...]"
#   towns     "towns=[<id>:<owner>:<hp_c>:<tier>;...]"            (world.towns order)
#   res       "res=[<faction>:<gold>:<wood>;...]"                   (sorted by faction)
#   team      "team=[<faction>:<team>;...]"                         (sorted by faction)
#   missions  "missions=[<id>:<0|1>;...]"                           (sorted by id)
#   gifts     "gifts=[<id>:<q>,<r>:<kind>:<0|1>;...]"               (world.gifts order)
#   structs   "structs=[<id>:<kind>:<owner>:<q>,<r>:<hp_c>;...]"    (world.structs order)
#   obj       "obj=[<id>:<prog>:<0|1>;...]"                         (world.objectives order)
#   out       "out=[<outcome>;...]"                                  (accumulated command outcomes)
# Sections are joined with "|". Outcome strings: "none", "bool(true)", "bool(false)", "count(N)".
def join_items(items):
    out = []
    for it in items:
        out.append(it)
    return ';'.join(out)


def sections(snap, out_log):
    ships = join_items('%d:%d:%d,%d:%d:%d,%d,%d:%d' % (
        s['sid'], s['faction'], s['hex'][0], s['hex'][1], s['hp_c'], s['sails'], s['cannons'], s['hull'],
        1 if s['alive'] else 0) for s in snap['ships'])
    towns = join_items('%d:%d:%d:%d' % (t['id'], t['owner'], t['hp_c'], t['tier']) for t in snap['towns'])
    res = join_items('%d:%d:%d' % (r[0], r[1], r[2]) for r in snap['res'])
    team = join_items('%d:%d' % (t[0], t[1]) for t in snap['team'])
    missions = join_items('%d:%d' % (m[0], 1 if m[1] else 0) for m in snap['missions'])
    gifts = join_items('%d:%d,%d:%s:%d' % (g['id'], g['hex'][0], g['hex'][1], g['kind'], 1 if g['taken'] else 0) for g in snap['gifts'])
    structs = join_items('%d:%s:%d:%d,%d:%d' % (st['id'], st['kind'], st['owner'], st['hex'][0], st['hex'][1], st['hp_c']) for st in snap['structs'])
    obj = join_items('%s:%d:%d' % (o['id'], o['prog'], 1 if o['done'] else 0) for o in snap['objectives'])
    header = 't=%d;w=%s' % (snap['time_c'], '-' if snap['winner'] is None else str(snap['winner']))
    return {
        'time': header,
        'ships': 'ships=[' + ships + ']',
        'towns': 'towns=[' + towns + ']',
        'res': 'res=[' + res + ']',
        'team': 'team=[' + team + ']',
        'missions': 'missions=[' + missions + ']',
        'gifts': 'gifts=[' + gifts + ']',
        'structs': 'structs=[' + structs + ']',
        'obj': 'obj=[' + obj + ']',
        'out': 'out=[' + out_log + ']',
    }


SECTION_ORDER = ['time', 'ships', 'towns', 'res', 'team', 'missions', 'gifts', 'structs', 'obj', 'out']


def canonical_from_sections(secs):
    return '|'.join(secs[k] for k in SECTION_ORDER)


def fnv1a(text):
    h = FNV_OFFSET
    for ch in text:
        h = ((h ^ ord(ch)) * FNV_PRIME) & 0xFFFFFFFFFFFFFFFF
    return h


def digest_hex(h):
    return '%016x' % h


def outcome_str(r):
    if r is None:
        return 'none'
    if r is True:
        return 'bool(true)'
    if r is False:
        return 'bool(false)'
    return 'count(%d)' % r


# ------------------------------------------------------------------ event stream canonicalization
# One line per event: "<tick>|<k>|field=value|..." with fields in the fixed order below.
#   positions    "x,y" as round(v * 1e6) integers, or "-" for None
#   durations/volumes  round(v * 1e6) integers
#   colours      "r,g,b"
#   booleans     1 / 0 ; counts and ids decimal
#   team filter "all" | "one:<team>" | "many:<t1>,<t2>" (Snd/Log)
#   lists        comma separated (Bark.teams, Break.teams)
# Kinds and fields (identical to booty.sim.Event in blood/sim/types.blood):
#   muzzle: pos,toward,to,dur,firework,ammo
#   splash: pos,big,ammo
#   impact: pos,ammo,big
#   shake: pos,amt
#   sunk: pos,sid,n
#   spark: pos,n,col
#   snd: pos,n,vol,team
#   capture: pos,faction
#   alert: pos,a,text,col,team
#   log: pos,text,col,team
#   floaty: pos,text,col,small
#   discover: pos,team
#   bark: pos,sid,text,teams
#   mission_done: pos
#   gift: pos,faction
#   fireworks: pos,n
#   lightning: pos
#   order: pos,col,team
#   obj: id,prog,need,done,team
#   story: pos,who,text,col,team
#   ally: new,old
#   break: old,teams
#   won: team
#   cut_start: dur,ckind
#   cut_end: (no fields)
#   say: f,idx
#   kraken: pos,a
def ev_f(x):
    return '%d' % py_round_int(x * 1000000.0)


def ev_pos(p):
    if p is None:
        return '-'
    return '%d,%d' % (py_round_int(p[0] * 1000000.0), py_round_int(p[1] * 1000000.0))


def ev_col(c):
    return '%d,%d,%d' % (c[0], c[1], c[2])


def ev_bool(b):
    return '1' if b else '0'


def ev_team_filter(t):
    if t is None:
        return 'all'
    if isinstance(t, (list, tuple)):
        return 'many:' + ','.join(str(x) for x in t)
    return 'one:%d' % t


def ev_id_list(xs):
    return ','.join(str(x) for x in xs)


def ev_canon(e):
    k = e['k']
    parts = ['k=' + k]
    if k == 'muzzle':
        parts += ['pos=' + ev_pos(e['pos']), 'toward=' + ev_pos(e['toward']), 'to=' + ev_pos(e['to']),
                  'dur=' + ev_f(e['dur']), 'firework=' + str(e['firework']), 'ammo=' + e['ammo']]
    elif k == 'splash':
        parts += ['pos=' + ev_pos(e['pos']), 'big=' + ev_bool(e['big']),
                  'ammo=' + (e['ammo'] if e.get('ammo') is not None else '-')]
    elif k == 'impact':
        parts += ['pos=' + ev_pos(e['pos']), 'ammo=' + e['ammo'], 'big=' + str(e['big'])]
    elif k == 'shake':
        parts += ['pos=' + ev_pos(e['pos']), 'amt=' + str(e['amt'])]
    elif k == 'sunk':
        parts += ['pos=' + ev_pos(e['pos']), 'sid=' + str(e['sid']), 'n=' + str(e['n'])]
    elif k == 'spark':
        parts += ['pos=' + ev_pos(e['pos']), 'n=' + str(e['n']), 'col=' + ev_col(e['col'])]
    elif k == 'snd':
        parts += ['pos=' + ev_pos(e['pos']), 'n=' + e['n'], 'vol=' + ev_f(e['vol']), 'team=' + ev_team_filter(e['team'])]
    elif k == 'capture':
        parts += ['pos=' + ev_pos(e['pos']), 'faction=' + str(e['faction'])]
    elif k == 'alert':
        parts += ['pos=' + ev_pos(e['pos']), 'a=' + e['a'], 'text=' + e['text'], 'col=' + ev_col(e['col']), 'team=' + str(e['team'])]
    elif k == 'log':
        parts += ['pos=' + ev_pos(e['pos']), 'text=' + e['text'], 'col=' + ev_col(e['col']), 'team=' + ev_team_filter(e['team'])]
    elif k == 'floaty':
        parts += ['pos=' + ev_pos(e['pos']), 'text=' + e['text'], 'col=' + ev_col(e['col']), 'small=' + ev_bool(e['small'])]
    elif k == 'discover':
        parts += ['pos=' + ev_pos(e['pos']), 'team=' + str(e['team'])]
    elif k == 'bark':
        parts += ['pos=' + ev_pos(e['pos']), 'sid=' + str(e['sid']), 'text=' + e['text'], 'teams=' + ev_id_list(e['teams'])]
    elif k == 'mission_done':
        parts += ['pos=' + ev_pos(e['pos'])]
    elif k == 'gift':
        parts += ['pos=' + ev_pos(e['pos']), 'faction=' + str(e['faction'])]
    elif k == 'fireworks':
        parts += ['pos=' + ev_pos(e['pos']), 'n=' + str(e['n'])]
    elif k == 'lightning':
        parts += ['pos=' + ev_pos(e['pos'])]
    elif k == 'order':
        parts += ['pos=' + ev_pos(e['pos']), 'col=' + ev_col(e['col']), 'team=' + str(e['team'])]
    elif k == 'obj':
        parts += ['id=' + e['id'], 'prog=' + str(e['prog']), 'need=' + str(e['need']), 'done=' + str(e['done']), 'team=' + str(e['team'])]
    elif k == 'story':
        parts += ['pos=' + ev_pos(e['pos']), 'who=' + e['who'], 'text=' + e['text'], 'col=' + ev_col(e['col']), 'team=' + str(e['team'])]
    elif k == 'ally':
        parts += ['new=' + str(e['new']), 'old=' + str(e['old'])]
    elif k == 'break':
        parts += ['old=' + str(e['old']), 'teams=' + ev_id_list(e['teams'])]
    elif k == 'won':
        parts += ['team=' + str(e['team'])]
    elif k == 'cut_start':
        parts += ['dur=' + ev_f(e['dur']), 'ckind=' + e['ckind']]
    elif k == 'say':
        parts += ['f=' + str(e['f']), 'idx=' + str(e['idx'])]
    elif k == 'kraken':
        parts += ['pos=' + ev_pos(e['pos']), 'a=' + e['a']]
    return '|'.join(parts)


def events_text(events):
    return ''.join(line + '\n' for line in events)


# ------------------------------------------------------------------ scripted command planner
def island_spot(world, f):
    """Nearest walkable sea hex next to an island (no structure yet) for fleet f."""
    ships = [s.hex for s in world.ships if s.faction == f and s.alive]
    if not ships:
        return None
    isl = sorted(h for h, v in world.grid.cells.items() if v == 'island' and world.struct_at(h) is None)
    best_key = None
    best_n = None
    for ih in isl:
        for n in nbrs(ih):
            if world.grid.cells.get(n) == 'sea':
                d = min(hdist(n, sh) for sh in ships)
                key = (d, ih[0], ih[1], n[0], n[1])
                if best_key is None or key < best_key:
                    best_key = key
                    best_n = n
    if best_n is None:
        return None
    return [int(best_n[0]), int(best_n[1])]


def island_near(world, f):
    """First island hex (sorted) with no structure and a ship of fleet f within 1 hex."""
    ships = [s.hex for s in world.ships if s.faction == f and s.alive]
    isl = sorted(h for h, v in world.grid.cells.items() if v == 'island' and world.struct_at(h) is None)
    for h in isl:
        for sh in ships:
            if hdist(h, sh) <= 1:
                return [int(h[0]), int(h[1])]
    return None


def plan_commands(world, tick, variant='default'):
    """Deterministic scripted commands for a tick, decided from the current world state.
    Every command is recorded in the golden JSON and replayed verbatim by the Blood harness."""
    cmds = []
    humans = list(world.human_f)
    f0 = humans[0]

    def sids_of(f):
        return [int(s.sid) for s in world.ships if s.faction == f]

    def own_town(f):
        for t in world.towns:
            if t.owner == f:
                return t.id
        return world.towns[0].id

    def town_pos(i):
        t = world.towns[i % len(world.towns)]
        return [round(t.pos[0], 3), round(t.pos[1], 3)]

    def sea_hex(ref, dmin, dmax):
        cands = sorted(h for h, v in world.grid.cells.items() if v == 'sea' and dmin <= hdist(h, ref) <= dmax)
        if not cands:
            cands = sorted(h for h, v in world.grid.cells.items() if v == 'sea')
        h = cands[len(cands) // 2]
        return [int(h[0]), int(h[1])]

    sids0 = sids_of(f0)
    first_sid = sids0[0] if sids0 else 0

    if variant == 'structures':
        return plan_structures(world, tick, f0, sids0)
    if variant == 'parley':
        return plan_parley(world, tick, humans, sids_of, town_pos)
    if variant == 'missions':
        return plan_missions(world, tick, humans, sids_of)
    if variant == 'capture':
        return plan_capture(world, tick, humans, sids_of)
    if variant == 'cutscene':
        return plan_cutscene(world, tick, humans, sids_of)

    # --- 'default': roaming orders across the whole command surface ---
    if tick == 1:
        cmds.append({'cmd': 'fortify', 'f': f0, 'town': own_town(f0)})
    if tick == 3:
        cmds.append({'cmd': 'say', 'f': f0, 'idx': 0})
    if tick == 4:
        cmds.append({'cmd': 'say', 'f': f0, 'idx': 7})
    if tick == 2:
        cmds.append({'cmd': 'upgrade', 'f': f0, 'sids': [first_sid], 'kind': 'cannons'})
    if tick == 4:
        cmds.append({'cmd': 'ammo', 'f': f0, 'sids': sids0, 'kind': 'chain'})
    if tick == 6 and world.ships:
        cmds.append({'cmd': 'move', 'f': f0, 'sids': sids0, 'hex': sea_hex(world.ships[0].hex, 6, 9)})
    if tick == 8 and len(humans) >= 2:
        cmds.append({'cmd': 'smart', 'f': humans[1], 'sids': sids_of(humans[1]), 'pt': town_pos(1)})
    if tick == 12:
        cmds.append({'cmd': 'smart', 'f': f0, 'sids': sids0, 'pt': town_pos(2)})
    if tick == 20:
        cmds.append({'cmd': 'stop', 'f': f0, 'sids': sids0})
    if tick == 24:
        cmds.append({'cmd': 'patrol', 'f': f0, 'sids': sids0, 'pt': town_pos(3)})
    if tick == 30:
        cmds.append({'cmd': 'dock', 'f': f0, 'sids': sids0})
    if tick == 36:
        cmds.append({'cmd': 'upgrade', 'f': f0, 'sids': sids0, 'kind': 'sails'})
    if tick == 38:
        cmds.append({'cmd': 'ammo', 'f': f0, 'sids': sids0, 'kind': 'grape'})
    if tick == 42:
        cmds.append({'cmd': 'fortify', 'f': f0, 'town': own_town(f0)})
    if tick == 48:
        cmds.append({'cmd': 'build', 'f': f0, 'town': None, 'kind': 'brig'})
    if tick == 54:
        cmds.append({'cmd': 'build', 'f': f0, 'town': own_town(f0), 'kind': 'sloop'})
    if tick == 60:
        cmds.append({'cmd': 'smart', 'f': f0, 'sids': sids0, 'pt': town_pos(4)})
        cmds.append({'cmd': 'hail', 'f': f0, 'sid': first_sid})
    if tick == 66:
        cmds.append({'cmd': 'build_struct', 'f': f0, 'kind': 'fort', 'hex': island_near(world, f0) or [0, 0]})
    if tick == 72:
        cmds.append({'cmd': 'build_struct', 'f': f0, 'kind': 'tower', 'hex': island_near(world, f0) or [0, 0]})
    if tick == 78:
        cmds.append({'cmd': 'build_struct', 'f': f0, 'kind': 'dock', 'hex': island_near(world, f0) or [0, 0]})
    if tick == 84:
        cmds.append({'cmd': 'upgrade', 'f': f0, 'sids': sids0, 'kind': 'hull'})
    if tick == 86:
        cmds.append({'cmd': 'ammo', 'f': f0, 'sids': sids0, 'kind': 'mortar'})
    if tick == 90 and len(humans) >= 2:
        cmds.append({'cmd': 'parley', 'f': humans[0], 'target': None})
    if tick == 92 and len(humans) >= 2:
        cmds.append({'cmd': 'parley_answer', 'f': humans[1], 'accept': False})
    if tick == 96 and len(humans) >= 2:
        cmds.append({'cmd': 'parley', 'f': humans[0], 'target': None})
    if tick == 98 and len(humans) >= 2:
        cmds.append({'cmd': 'parley_answer', 'f': humans[1], 'accept': True})
    if tick == 100 and len(humans) >= 2:
        cmds.append({'cmd': 'break', 'f': humans[0]})
    if tick == 104 and len(humans) >= 2:
        cmds.append({'cmd': 'break', 'f': humans[0]})
    if tick == 108 and len(humans) >= 2:
        cmds.append({'cmd': 'break', 'f': humans[0]})
    if tick == 112 and len(humans) >= 2:
        cmds.append({'cmd': 'break', 'f': humans[0]})
    if tick == 120 and world.ships:
        cmds.append({'cmd': 'move', 'f': f0, 'sids': sids0, 'hex': sea_hex(world.ships[0].hex, 9, 14)})
    if tick == 130:
        cmds.append({'cmd': 'smart', 'f': f0, 'sids': sids0, 'pt': town_pos(5)})
    if tick == 140:
        cmds.append({'cmd': 'upgrade', 'f': f0, 'sids': sids0, 'kind': 'cannons'})
    if tick == 142:
        cmds.append({'cmd': 'ammo', 'f': f0, 'sids': sids0, 'kind': 'round'})
    if tick == 150:
        cmds.append({'cmd': 'build', 'f': f0, 'town': own_town(f0), 'kind': 'galleon'})
    if tick == 160:
        cmds.append({'cmd': 'patrol', 'f': f0, 'sids': sids0, 'pt': town_pos(6)})
    if tick == 170:
        cmds.append({'cmd': 'dock', 'f': f0, 'sids': sids0})
    if tick == 180:
        cmds.append({'cmd': 'smart', 'f': f0, 'sids': sids0, 'pt': town_pos(7)})
    if tick == 190 and len(humans) >= 2:
        cmds.append({'cmd': 'smart', 'f': humans[1], 'sids': sids_of(humans[1]), 'pt': town_pos(0)})
    if tick == 210:
        cmds.append({'cmd': 'move', 'f': f0, 'sids': sids0, 'hex': sea_hex(world.towns[0].hex, 8, 14)})
    if tick == 220:
        cmds.append({'cmd': 'build_struct', 'f': f0, 'kind': 'fort', 'hex': island_near(world, f0) or [0, 0]})
    if tick == 240:
        cmds.append({'cmd': 'ammo', 'f': f0, 'sids': sids0, 'kind': 'chain'})
    if tick == 250:
        cmds.append({'cmd': 'stop', 'f': f0, 'sids': sids0})
        cmds.append({'cmd': 'cutscene_next', 'f': f0})
    if tick == 270:
        cmds.append({'cmd': 'smart', 'f': f0, 'sids': sids0, 'pt': town_pos(8)})
    if tick == 300:
        cmds.append({'cmd': 'upgrade', 'f': f0, 'sids': sids0, 'kind': 'sails'})
    if tick == 320:
        cmds.append({'cmd': 'dock', 'f': f0, 'sids': sids0})
    if tick == 340:
        cmds.append({'cmd': 'fortify', 'f': f0, 'town': own_town(f0)})
    if tick == 360:
        cmds.append({'cmd': 'smart', 'f': f0, 'sids': sids0, 'pt': town_pos(9)})
    if tick == 380:
        cmds.append({'cmd': 'patrol', 'f': f0, 'sids': sids0, 'pt': town_pos(10)})
    if tick == 390:
        cmds.append({'cmd': 'build', 'f': f0, 'town': None, 'kind': 'brig'})
    if tick == 400:
        cmds.append({'cmd': 'hail', 'f': f0, 'sid': first_sid})
    if tick == 410:
        cmds.append({'cmd': 'upgrade', 'f': f0, 'sids': sids0, 'kind': 'hull'})
    if tick == 412:
        cmds.append({'cmd': 'ammo', 'f': f0, 'sids': sids0, 'kind': 'grape'})
    if tick == 430 and world.ships:
        cmds.append({'cmd': 'move', 'f': f0, 'sids': sids0, 'hex': sea_hex(world.ships[0].hex, 5, 7)})
    if tick == 450:
        cmds.append({'cmd': 'smart', 'f': f0, 'sids': sids0, 'pt': town_pos(11)})
    if tick == 470:
        cmds.append({'cmd': 'stop', 'f': f0, 'sids': sids0})
    if tick == 480:
        cmds.append({'cmd': 'dock', 'f': f0, 'sids': sids0})
    if tick == 500:
        cmds.append({'cmd': 'build_struct', 'f': f0, 'kind': 'tower', 'hex': island_near(world, f0) or [0, 0]})
    if tick == 510 and world.ships:
        cmds.append({'cmd': 'move', 'f': f0, 'sids': sids0, 'hex': sea_hex(world.towns[1].hex, 8, 12)})
    if tick == 520:
        cmds.append({'cmd': 'build', 'f': f0, 'town': own_town(f0), 'kind': 'sloop'})
    if tick == 540:
        cmds.append({'cmd': 'fortify', 'f': f0, 'town': own_town(f0)})
    if tick == 560:
        cmds.append({'cmd': 'smart', 'f': f0, 'sids': sids0, 'pt': town_pos(12)})
    if tick == 580:
        cmds.append({'cmd': 'ammo', 'f': f0, 'sids': sids0, 'kind': 'mortar'})
    return cmds


def plan_structures(world, tick, f0, sids0):
    """Sail next to a free island, build structures there, fortify and fight."""
    cmds = []
    if tick in (2, 22, 42):
        sp = island_spot(world, f0)
        if sp is not None:
            cmds.append({'cmd': 'move', 'f': f0, 'sids': sids0, 'hex': sp})
    for bt, kind in [(100, 'fort'), (120, 'tower'), (140, 'dock'), (200, 'fort'), (260, 'tower'),
                      (320, 'dock'), (400, 'fort'), (460, 'tower'), (540, 'dock')]:
        if tick == bt:
            ih = island_near(world, f0)
            if ih is not None:
                cmds.append({'cmd': 'build_struct', 'f': f0, 'kind': kind, 'hex': ih})
    if tick in (180, 360, 540):
        cmds.append({'cmd': 'fortify', 'f': f0, 'town': world.towns[0].id})
    if tick == 210:
        cmds.append({'cmd': 'upgrade', 'f': f0, 'sids': sids0, 'kind': 'cannons'})
        cmds.append({'cmd': 'ammo', 'f': f0, 'sids': sids0, 'kind': 'grape'})
    if tick == 240:
        cmds.append({'cmd': 'smart', 'f': f0, 'sids': sids0, 'pt': [round(world.towns[2].pos[0], 3), round(world.towns[2].pos[1], 3)]})
    if tick == 300:
        cmds.append({'cmd': 'build', 'f': f0, 'town': None, 'kind': 'brig'})
    if tick == 330:
        cmds.append({'cmd': 'dock', 'f': f0, 'sids': sids0})
        cmds.append({'cmd': 'upgrade', 'f': f0, 'sids': sids0, 'kind': 'hull'})
    if tick == 420:
        cmds.append({'cmd': 'smart', 'f': f0, 'sids': sids0, 'pt': [round(world.towns[4].pos[0], 3), round(world.towns[4].pos[1], 3)]})
        cmds.append({'cmd': 'ammo', 'f': f0, 'sids': sids0, 'kind': 'mortar'})
    if tick == 480:
        cmds.append({'cmd': 'stop', 'f': f0, 'sids': sids0})
        cmds.append({'cmd': 'dock', 'f': f0, 'sids': sids0})
    if tick == 510:
        cmds.append({'cmd': 'smart', 'f': f0, 'sids': sids0, 'pt': [round(world.towns[5].pos[0], 3), round(world.towns[5].pos[1], 3)]})
    if tick == 560:
        cmds.append({'cmd': 'upgrade', 'f': f0, 'sids': sids0, 'kind': 'sails'})
        cmds.append({'cmd': 'ammo', 'f': f0, 'sids': sids0, 'kind': 'chain'})
    if tick == 590:
        cmds.append({'cmd': 'smart', 'f': f0, 'sids': sids0, 'pt': [round(world.towns[6].pos[0], 3), round(world.towns[6].pos[1], 3)]})
    return cmds


def plan_parley(world, tick, humans, sids_of, town_pos):
    """Sail the second human fleet to the first one, ally, then break the alliance."""
    cmds = []
    if len(humans) < 2:
        return cmds
    h0, h1 = humans[0], humans[1]
    home0 = next((t for t in world.towns if t.owner == h0), world.towns[0])
    if tick % 30 == 5 and tick < 390:
        cmds.append({'cmd': 'move', 'f': h1, 'sids': sids_of(h1), 'hex': [int(home0.hex[0]), int(home0.hex[1])]})
    if tick == 5:
        cmds.append({'cmd': 'stop', 'f': h0, 'sids': sids_of(h0)})
    if tick == 385:
        cmds.append({'cmd': 'parley', 'f': h0, 'target': None})
    if tick == 388:
        cmds.append({'cmd': 'parley_answer', 'f': h1, 'accept': True})
    if tick == 440:
        cmds.append({'cmd': 'smart', 'f': h0, 'sids': sids_of(h0), 'pt': town_pos(3)})
    if tick == 500:
        cmds.append({'cmd': 'break', 'f': h0})
    if tick == 504:
        cmds.append({'cmd': 'break', 'f': h0})
    if tick == 540:
        cmds.append({'cmd': 'hail', 'f': h0, 'sid': sids_of(h0)[0] if sids_of(h0) else 0})
        cmds.append({'cmd': 'patrol', 'f': h0, 'sids': sids_of(h0), 'pt': town_pos(4)})
    if tick == 580:
        cmds.append({'cmd': 'stop', 'f': h0, 'sids': sids_of(h0)})
    return cmds


def plan_missions(world, tick, humans, sids_of):
    """Sail the human ships to the nearest mission (castaway, bottle, or a known treasure) every 30 ticks."""
    cmds = []
    f0 = humans[0]
    if tick % 30 != 6:
        return cmds
    ships = [s for s in world.ships if s.faction == f0 and s.alive]
    if not ships:
        return cmds
    tid = world.team[f0]
    ref = ships[0].hex
    cands = [m for m in world.missions if not m.done and (
        m.kind in ('castaway', 'bottle') or (m.kind == 'treasure' and tid in m.known))]
    if not cands:
        return cmds
    m = min(cands, key=lambda mm: (hdist(mm.hex, ref), mm.id))
    cmds.append({'cmd': 'smart', 'f': f0, 'sids': sids_of(f0), 'pt': [round(m.pos[0], 3), round(m.pos[1], 3)]})
    # occasional secondary orders keep the rest of the command surface exercised
    if tick == 186:
        cmds.append({'cmd': 'upgrade', 'f': f0, 'sids': sids_of(f0), 'kind': 'cannons'})
    if tick == 426:
        cmds.append({'cmd': 'ammo', 'f': f0, 'sids': sids_of(f0), 'kind': 'grape'})
    if tick == 666:
        cmds.append({'cmd': 'fortify', 'f': f0, 'town': world.towns[0].id})
    if tick == 906:
        cmds.append({'cmd': 'hail', 'f': f0, 'sid': ships[0].sid})
    if tick == 1146:
        cmds.append({'cmd': 'dock', 'f': f0, 'sids': sids_of(f0)})
    if tick == 1446:
        cmds.append({'cmd': 'ammo', 'f': f0, 'sids': sids_of(f0), 'kind': 'chain'})
    if tick == 1686:
        cmds.append({'cmd': 'stop', 'f': f0, 'sids': sids_of(f0)})
    return cmds


def plan_capture(world, tick, humans, sids_of):
    """Every 30 ticks, send every human fleet at the nearest neutral town (captures, objectives, winner)."""
    cmds = []
    if tick % 30 != 0:
        return cmds
    for f in humans:
        ships = [s for s in world.ships if s.faction == f and s.alive]
        if not ships:
            continue
        ref = ships[0].hex
        cands = [t for t in world.towns if t.owner == 8]
        if not cands:
            continue
        t = min(cands, key=lambda tt: (hdist(tt.hex, ref), tt.id))
        cmds.append({'cmd': 'smart', 'f': f, 'sids': sids_of(f), 'pt': [round(t.pos[0], 3), round(t.pos[1], 3)]})
    if tick == 600:
        f0 = humans[0]
        cmds.append({'cmd': 'upgrade', 'f': f0, 'sids': sids_of(f0), 'kind': 'cannons'})
    if tick == 1800:
        f0 = humans[0]
        cmds.append({'cmd': 'ammo', 'f': f0, 'sids': sids_of(f0), 'kind': 'grape'})
    if tick == 3600:
        f0 = humans[0]
        cmds.append({'cmd': 'fortify', 'f': f0, 'town': world.towns[0].id})
    return cmds


def plan_cutscene(world, tick, humans, sids_of):
    """Cut scenes are scheduled by the 'cutscene' setup; exercise pausing, cutscene_next and resuming."""
    cmds = []
    f0 = humans[0]
    if tick in (2, 4, 6):
        # commands during an active cut scene must be ignored (except cutscene_next)
        cmds.append({'cmd': 'move', 'f': f0, 'sids': sids_of(f0), 'hex': [10, 5]})
    if tick == 8:
        cmds.append({'cmd': 'cutscene_next', 'f': f0})
    if tick == 12:
        cmds.append({'cmd': 'upgrade', 'f': f0, 'sids': sids_of(f0), 'kind': 'cannons'})
    if tick == 45:
        cmds.append({'cmd': 'cutscene_next', 'f': f0})
    if tick == 60:
        cmds.append({'cmd': 'move', 'f': f0, 'sids': sids_of(f0), 'hex': [10, 5]})
    if tick == 120:
        cmds.append({'cmd': 'smart', 'f': f0, 'sids': sids_of(f0), 'pt': [300.0, 300.0]})
    if tick == 180:
        cmds.append({'cmd': 'ammo', 'f': f0, 'sids': sids_of(f0), 'kind': 'chain'})
    if tick == 240:
        cmds.append({'cmd': 'stop', 'f': f0, 'sids': sids_of(f0)})
    return cmds


def to_py_cmd(c):
    """Turn a recorded command dict into the tuple booty.sim.World.apply() takes."""
    n = c['cmd']
    f = c['f']
    if n in ('upgrade', 'ammo'):
        return (n, f, list(c['sids']), c['kind'])
    if n == 'build':
        return (n, f, c['town'], c['kind'])
    if n in ('move', 'build_struct'):
        return (n, f, c['kind'], tuple(c['hex'])) if n == 'build_struct' else (n, f, list(c['sids']), tuple(c['hex']))
    if n in ('smart', 'patrol'):
        return (n, f, list(c['sids']), tuple(c['pt']))
    if n in ('stop', 'dock'):
        return (n, f, list(c['sids']))
    if n == 'fortify':
        return (n, f, c['town'])
    if n == 'parley':
        return (n, f, c['target'])
    if n == 'parley_answer':
        return (n, f, c['accept'])
    if n == 'break':
        return (n, f)
    if n == 'hail':
        return (n, f, c['sid'])
    if n == 'say':
        return (n, f, c['idx'])
    if n == 'cutscene_next':
        return (n, f)
    raise ValueError('unknown command %r' % (n,))


# ------------------------------------------------------------------ run one case in Python
def run_case(name, cfg_key, seed, scenario_key, ticks, variant='default', setup=None):
    cfg = dict(CONFIGS[cfg_key])
    scenario = CHAPTERS[scenario_key] if scenario_key else None
    w = World(cfg, seed, scenario=scenario)
    if setup == 'cutscene':
        w.angels_at = 0.0
        w.angels_dur = 1.0
        w.cutscene_at = 0.6
        w.xmas_dur = 1.0
        w.cutscene_dur = 1.0
    out_log = ''
    events = []
    checkpoints = checkpoints_for(ticks)
    records = []
    commands = []
    tick = 0
    while tick < ticks:
        for c in plan_commands(w, tick, variant):
            r = w.apply(to_py_cmd(c))
            o = outcome_str(r)
            commands.append({'tick': tick, 'cmd': c, 'outcome': o})
            if out_log:
                out_log += ';'
            out_log += o
            for ev in w.pop_events():
                events.append('%d|%s' % (tick, ev_canon(ev)))
        w.update(DT)
        for ev in w.pop_events():
            events.append('%d|%s' % (tick, ev_canon(ev)))
        tick += 1
        if tick in checkpoints:
            snap = snapshot(w)
            secs = sections(snap, out_log)
            canon = canonical_from_sections(secs)
            ev_text = events_text(events)
            records.append({
                'tick': tick,
                'snapshot': snap,
                'canonical': canon,
                'digest': digest_hex(fnv1a(canon)),
                'section_digests': {k: digest_hex(fnv1a(secs[k])) for k in SECTION_ORDER},
                'event_count': len(events),
                'event_digest': digest_hex(fnv1a(ev_text)),
            })
    kinds = {}
    for line in events:
        k = line.split('|', 2)[1][2:]
        kinds[k] = kinds.get(k, 0) + 1
    return {
        'name': name,
        'cfg_key': cfg_key,
        'cfg': cfg,
        'seed': seed,
        'art_seed': ART_SEED,
        'scenario': scenario_key,
        'ticks': ticks,
        'variant': variant,
        'setup': setup,
        'dt': DT,
        'command_count': len(commands),
        'commands': commands,
        'event_count': len(events),
        'event_kinds': kinds,
        'events': events,
        'checkpoints': records,
        'summary': summarize(w),
    }


def summarize(w):
    counts = {}
    for t in w.towns:
        counts[str(t.owner)] = counts.get(str(t.owner), 0) + 1
    alive = sum(1 for s in w.ships if s.alive)
    return {
        'time': round(w.time, 4),
        'winner': w.winner,
        'towns_by_owner': counts,
        'ships': len(w.ships),
        'ships_alive': alive,
        'structs': len(w.structs),
        'gifts': len(w.gifts),
        'missions': len(w.missions),
        'objectives': [{'id': o['id'], 'prog': o.get('prog', 0), 'done': o.get('done', False)} for o in w.objectives],
    }


def build_all():
    out = []
    for case in CASES:
        out.append(run_case(case['name'], case['cfg'], case['seed'], case['scenario'], case['ticks'], case['variant'], case.get('setup')))
    return out


# ------------------------------------------------------------------ golden files
def write_golden(goldens):
    os.makedirs(GOLDEN_DIR, exist_ok=True)
    for g in goldens:
        path = os.path.join(GOLDEN_DIR, g['name'] + '.json')
        with open(path, 'w') as fh:
            json.dump(g, fh, indent=1, sort_keys=False)
            fh.write('\n')
    index = {
        'generator': 'bench/sim_golden.py',
        'python': sys.version.split()[0],
        'art_seed': ART_SEED,
        'dt': DT,
        'checkpoints': CHECKPOINTS,
        'cases': [g['name'] for g in goldens],
        'cases_meta': [{
            'name': g['name'], 'cfg_key': g['cfg_key'], 'seed': g['seed'], 'scenario': g['scenario'],
            'ticks': g['ticks'], 'variant': g['variant'], 'setup': g['setup'],
            'checkpoints': [c['tick'] for c in g['checkpoints']],
            'final_digest': g['checkpoints'][-1]['digest'],
            'event_count': g['event_count'],
            'final_event_digest': g['checkpoints'][-1]['event_digest'],
        } for g in goldens],
    }
    with open(os.path.join(GOLDEN_DIR, 'index.json'), 'w') as fh:
        json.dump(index, fh, indent=1)
        fh.write('\n')
    return index


def load_golden():
    with open(os.path.join(GOLDEN_DIR, 'index.json')) as fh:
        index = json.load(fh)
    out = []
    for name in index['cases']:
        with open(os.path.join(GOLDEN_DIR, name + '.json')) as fh:
            out.append(json.load(fh))
    return out


# ------------------------------------------------------------------ Blood harness generation
def blood_hex(h):
    return 'booty.core.Hex { q: %d, r: %d }' % (h[0], h[1])


def blood_opt_u32(v):
    return '.None' if v is None else '.Some(%du32)' % v


def blood_cmd_line(c):
    n = c['cmd']
    f = c['f']
    if n in ('upgrade', 'ammo'):
        sids = ', '.join('%du64' % s for s in c['sids'])
        variant = 'Upgrade' if n == 'upgrade' else 'Ammo'
        ekind = 'UpgradeKind' if n == 'upgrade' else 'AmmoKind'
        kind = {'cannons': 'Cannons', 'sails': 'Sails', 'hull': 'Hull',
                'round': 'Round', 'chain': 'Chain', 'grape': 'Grape', 'mortar': 'Mortar'}[c['kind']]
        return 'booty.sim.Cmd.%s { f: %du32, sids: [%s], kind: booty.core.%s.%s }' % (variant, f, sids, ekind, kind)
    if n == 'build':
        kind = {'brig': 'Brig', 'sloop': 'Sloop', 'galleon': 'Galleon'}[c['kind']]
        return 'booty.sim.Cmd.Build { f: %du32, town: %s, kind: booty.core.ShipClass.%s }' % (f, blood_opt_u32(c['town']), kind)
    if n == 'move':
        sids = ', '.join('%du64' % s for s in c['sids'])
        return 'booty.sim.Cmd.Move { f: %du32, sids: [%s], h: %s }' % (f, sids, blood_hex(c['hex']))
    if n in ('smart', 'patrol'):
        sids = ', '.join('%du64' % s for s in c['sids'])
        variant = 'Smart' if n == 'smart' else 'Patrol'
        return 'booty.sim.Cmd.%s { f: %du32, sids: [%s], x: %r, y: %r }' % (variant, f, sids, c['pt'][0], c['pt'][1])
    if n in ('stop', 'dock'):
        sids = ', '.join('%du64' % s for s in c['sids'])
        variant = 'Stop' if n == 'stop' else 'Dock'
        return 'booty.sim.Cmd.%s { f: %du32, sids: [%s] }' % (variant, f, sids)
    if n == 'fortify':
        return 'booty.sim.Cmd.Fortify { f: %du32, town: %du32 }' % (f, c['town'])
    if n == 'build_struct':
        kind = {'fort': 'Fort', 'tower': 'Tower', 'dock': 'Dock'}[c['kind']]
        return 'booty.sim.Cmd.BuildStruct { f: %du32, kind: booty.core.StructKind.%s, h: %s }' % (f, kind, blood_hex(c['hex']))
    if n == 'parley':
        return 'booty.sim.Cmd.Parley { f: %du32, target: %s }' % (f, blood_opt_u32(c['target']))
    if n == 'parley_answer':
        return 'booty.sim.Cmd.ParleyAnswer { f: %du32, accept: %s }' % (f, 'true' if c['accept'] else 'false')
    if n == 'break':
        return 'booty.sim.Cmd.Break { f: %du32 }' % f
    if n == 'hail':
        return 'booty.sim.Cmd.Hail { f: %du32, sid: %du64 }' % (f, c['sid'])
    if n == 'say':
        return 'booty.sim.Cmd.Say { f: %du32, idx: %du32 }' % (f, c['idx'])
    if n == 'cutscene_next':
        return 'booty.sim.Cmd.CutsceneNext { f: %du32 }' % f
    raise ValueError('unknown command %r' % (n,))


BLOOD_PRELUDE = r'''namespace booty.harness

// GENERATED by bench/sim_golden.py - do not edit by hand.
// Replays the same cfg/seed/scenario/commands as bench/sim_golden.py against booty.sim and
// compares World.snapshot() digests with the Python golden values in bench/golden_sim/.
// Canonical text format (one string per section, joined by "|"):
//   time      "t=<time_c>;w=<-|winner>"
//   ships     "ships=[<sid>:<faction>:<q>,<r>:<hp_c>:<sails>,<cannons>,<hull>:<0|1>;...]"
//   towns     "towns=[<id>:<owner>:<hp_c>:<tier>;...]"
//   res       "res=[<faction>:<gold>:<wood>;...]"
//   team      "team=[<faction>:<team>;...]"
//   missions  "missions=[<id>:<0|1>;...]"
//   gifts     "gifts=[<id>:<q>,<r>:<kind>:<0|1>;...]"
//   structs   "structs=[<id>:<kind>:<owner>:<q>,<r>:<hp_c>;...]"
//   obj       "obj=[<id>:<prog>:<0|1>;...]"
//   out       "out=[<outcome>;...]"
// Digest = FNV-1a 64-bit over the canonical text (offset 14695981039346656037, prime 1099511628211).

@overflow(wrap)
priv fn fnv1a(s: str) -> u64 {
    let h: u64 = 14695981039346656037
    for c in s.chars() {
        h = (h ^ c.to_u64()) * 1099511628211
    }
    h
}

priv fn gift_key(k: booty.sim.GiftKind) -> str {
    match k {
        .Gold => "gold",
        .Wood => "wood",
        .Upgrade => "upgrade",
        .Festive => "festive"
    }
}

priv fn outcome_str(o: booty.sim.CmdOutcome) -> str {
    match o {
        .None => "none",
        .Bool(true) => "bool(true)",
        .Bool(false) => "bool(false)",
        .Count(n) => "count(${n})"
    }
}

priv fn push_hex(mut s: str, h: booty.core.Hex) {
    s.push_i64(h.q.to_i64())
    s.push(",")
    s.push_i64(h.r.to_i64())
}

pub fn sec_time(sn: booty.sim.Snap) -> str {
    let s = "t="
    s.push_i64(sn.time_c)
    s.push(";w=")
    match sn.winner {
        .Some(v) => { s.push_u64(v.to_u64()) }
        .None => { s.push("-") }
    }
    s
}

pub fn sec_ships(sn: booty.sim.Snap) -> str {
    let s = "ships=["
    let i: u64 = 0
    while i < sn.ships.len() {
        let x = sn.ships[i]
        if i > 0 { s.push(";") }
        s.push_u64(x.sid)
        s.push(":")
        s.push_u64(x.faction.to_u64())
        s.push(":")
        push_hex(mut s, x.hex)
        s.push(":")
        s.push_i64(x.hp_c)
        s.push(":")
        s.push_u64(x.sails.to_u64())
        s.push(",")
        s.push_u64(x.cannons.to_u64())
        s.push(",")
        s.push_u64(x.hull.to_u64())
        s.push(":")
        s.push(if x.alive { "1" } else { "0" })
        i += 1
    }
    s.push("]")
    s
}

pub fn sec_towns(sn: booty.sim.Snap) -> str {
    let s = "towns=["
    let i: u64 = 0
    while i < sn.towns.len() {
        let x = sn.towns[i]
        if i > 0 { s.push(";") }
        s.push_u64(x.id.to_u64())
        s.push(":")
        s.push_u64(x.owner.to_u64())
        s.push(":")
        s.push_i64(x.hp_c)
        s.push(":")
        s.push_u64(x.tier.to_u64())
        i += 1
    }
    s.push("]")
    s
}

pub fn sec_res(sn: booty.sim.Snap) -> str {
    let s = "res=["
    let i: u64 = 0
    while i < sn.res.len() {
        let x = sn.res[i]
        if i > 0 { s.push(";") }
        s.push_u64(x.0.to_u64())
        s.push(":")
        s.push_i64(x.1)
        s.push(":")
        s.push_i64(x.2)
        i += 1
    }
    s.push("]")
    s
}

pub fn sec_team(sn: booty.sim.Snap) -> str {
    let s = "team=["
    let i: u64 = 0
    while i < sn.team.len() {
        let x = sn.team[i]
        if i > 0 { s.push(";") }
        s.push_u64(x.0.to_u64())
        s.push(":")
        s.push_u64(x.1.to_u64())
        i += 1
    }
    s.push("]")
    s
}

pub fn sec_missions(sn: booty.sim.Snap) -> str {
    let s = "missions=["
    let i: u64 = 0
    while i < sn.missions.len() {
        let x = sn.missions[i]
        if i > 0 { s.push(";") }
        s.push_u64(x.0.to_u64())
        s.push(":")
        s.push(if x.1 { "1" } else { "0" })
        i += 1
    }
    s.push("]")
    s
}

pub fn sec_gifts(sn: booty.sim.Snap) -> str {
    let s = "gifts=["
    let i: u64 = 0
    while i < sn.gifts.len() {
        let x = sn.gifts[i]
        if i > 0 { s.push(";") }
        s.push_u64(x.id.to_u64())
        s.push(":")
        push_hex(mut s, x.hex)
        s.push(":")
        s.push(gift_key(x.kind))
        s.push(":")
        s.push(if x.taken { "1" } else { "0" })
        i += 1
    }
    s.push("]")
    s
}

pub fn sec_structs(sn: booty.sim.Snap) -> str {
    let s = "structs=["
    let i: u64 = 0
    while i < sn.structs.len() {
        let x = sn.structs[i]
        if i > 0 { s.push(";") }
        s.push_u64(x.id.to_u64())
        s.push(":")
        s.push(booty.core.struct_key(x.kind))
        s.push(":")
        s.push_u64(x.owner.to_u64())
        s.push(":")
        push_hex(mut s, x.hex)
        s.push(":")
        s.push_i64(x.hp_c)
        i += 1
    }
    s.push("]")
    s
}

pub fn sec_obj(sn: booty.sim.Snap) -> str {
    let s = "obj=["
    let i: u64 = 0
    while i < sn.objectives.len() {
        let x = sn.objectives[i]
        if i > 0 { s.push(";") }
        s.push(x.id)
        s.push(":")
        s.push_i64(x.prog.to_i64())
        s.push(":")
        s.push(if x.done { "1" } else { "0" })
        i += 1
    }
    s.push("]")
    s
}

pub fn sec_out(out_log: str) -> str {
    let s = "out=["
    s.push(out_log)
    s.push("]")
    s
}

priv fn canon(sn: booty.sim.Snap, out_log: str) -> str {
    let s = sec_time(sn)
    s.push("|")
    s.push(sec_ships(sn))
    s.push("|")
    s.push(sec_towns(sn))
    s.push("|")
    s.push(sec_res(sn))
    s.push("|")
    s.push(sec_team(sn))
    s.push("|")
    s.push(sec_missions(sn))
    s.push("|")
    s.push(sec_gifts(sn))
    s.push("|")
    s.push(sec_structs(sn))
    s.push("|")
    s.push(sec_obj(sn))
    s.push("|")
    s.push(sec_out(out_log))
    s
}

priv fn apply_recorded(mut w: booty.sim.World, cmd: booty.sim.Cmd, mut out_log: str) {
    let r = w.apply(cmd)
    if out_log.len() > 0 { out_log.push(";") }
    out_log.push(outcome_str(r))
}

// ------------------------------------------------------------------ event stream canonical form
// Identical to bench/sim_golden.py ev_canon + events_text: one line per event,
// "<tick>|<k>|field=value|...", each line followed by "\n". Positions, durations and volumes
// are round(v * 1e6) integers; positions of None are "-".
priv fn ev_q(x: f64) -> i64 {
    (x * 1000000.0).round_ties_even().to_i64()
}

priv fn ev_pos(p: (f64, f64)) -> str {
    let s = ""
    s.push_i64(ev_q(p.0))
    s.push(",")
    s.push_i64(ev_q(p.1))
    s
}

priv fn ev_opt_pos(p: Option<(f64, f64)>) -> str {
    match p {
        .Some(v) => ev_pos(v),
        .None => "-"
    }
}

priv fn ev_col(c: booty.core.Rgb) -> str {
    let s = ""
    s.push_u64(c.r.to_u64())
    s.push(",")
    s.push_u64(c.g.to_u64())
    s.push(",")
    s.push_u64(c.b.to_u64())
    s
}

priv fn ev_bool(b: bool) -> str {
    if b { "1" } else { "0" }
}

priv fn ev_tf(t: booty.sim.TeamFilter) -> str {
    match t {
        .All => "all",
        .One(x) => "one:${x}",
        .Many(xs) => {
            let s = "many:"
            let i: u64 = 0
            while i < xs.len() {
                if i > 0 { s.push(",") }
                s.push_u64(xs[i].to_u64())
                i += 1
            }
            s
        }
    }
}

priv fn ev_ids(xs: Vec<u32>) -> str {
    let s = ""
    let i: u64 = 0
    while i < xs.len() {
        if i > 0 { s.push(",") }
        s.push_u64(xs[i].to_u64())
        i += 1
    }
    s
}

priv fn ev_ammo_opt(a: Option<booty.core.AmmoKind>) -> str {
    match a {
        .Some(v) => booty.core.ammo_key(v),
        .None => "-"
    }
}

pub fn ev_canon(e: booty.sim.Event) -> str {
    match e {
        .Muzzle { pos, toward, to, dur, firework, ammo } =>
            "k=muzzle|pos=${ev_pos(pos)}|toward=${ev_pos(toward)}|to=${ev_pos(to)}|dur=${ev_q(dur)}|firework=${firework}|ammo=${booty.core.ammo_key(ammo)}",
        .Splash { pos, big, ammo } =>
            "k=splash|pos=${ev_pos(pos)}|big=${ev_bool(big)}|ammo=${ev_ammo_opt(ammo)}",
        .Impact { pos, ammo, big } =>
            "k=impact|pos=${ev_pos(pos)}|ammo=${booty.core.ammo_key(ammo)}|big=${big}",
        .Shake { pos, amt } =>
            "k=shake|pos=${ev_pos(pos)}|amt=${amt}",
        .Sunk { pos, sid, n } =>
            "k=sunk|pos=${ev_pos(pos)}|sid=${sid}|n=${n}",
        .Spark { pos, n, col } =>
            "k=spark|pos=${ev_pos(pos)}|n=${n}|col=${ev_col(col)}",
        .Snd { pos, n, vol, team } =>
            "k=snd|pos=${ev_opt_pos(pos)}|n=${n}|vol=${ev_q(vol)}|team=${ev_tf(team)}",
        .Capture { pos, faction } =>
            "k=capture|pos=${ev_pos(pos)}|faction=${faction}",
        .Alert { pos, a, text, col, team } =>
            "k=alert|pos=${ev_pos(pos)}|a=${a}|text=${text}|col=${ev_col(col)}|team=${team}",
        .Log { pos, text, col, team } =>
            "k=log|pos=${ev_opt_pos(pos)}|text=${text}|col=${ev_col(col)}|team=${ev_tf(team)}",
        .Floaty { pos, text, col, small } =>
            "k=floaty|pos=${ev_pos(pos)}|text=${text}|col=${ev_col(col)}|small=${ev_bool(small)}",
        .Discover { pos, team } =>
            "k=discover|pos=${ev_pos(pos)}|team=${team}",
        .Bark { pos, sid, text, teams } =>
            "k=bark|pos=${ev_pos(pos)}|sid=${sid}|text=${text}|teams=${ev_ids(teams)}",
        .MissionDone { pos } =>
            "k=mission_done|pos=${ev_pos(pos)}",
        .Gift { pos, faction } =>
            "k=gift|pos=${ev_pos(pos)}|faction=${faction}",
        .Fireworks { pos, n } =>
            "k=fireworks|pos=${ev_pos(pos)}|n=${n}",
        .Lightning { pos } =>
            "k=lightning|pos=${ev_pos(pos)}",
        .Order { pos, col, team } =>
            "k=order|pos=${ev_pos(pos)}|col=${ev_col(col)}|team=${team}",
        .Obj { id, prog, need, done, team } =>
            "k=obj|id=${id}|prog=${prog}|need=${need}|done=${done}|team=${team}",
        .Story { pos, who, text, col, team } =>
            "k=story|pos=${ev_opt_pos(pos)}|who=${who}|text=${text}|col=${ev_col(col)}|team=${team}",
        .Ally { new, old } =>
            "k=ally|new=${new}|old=${old}",
        .Break { old, teams } =>
            "k=break|old=${old}|teams=${ev_ids(teams)}",
        .Won { team } =>
            "k=won|team=${team}",
        .CutStart { dur, ckind } =>
            "k=cut_start|dur=${ev_q(dur)}|ckind=${ckind}",
        .CutEnd =>
            "k=cut_end",
        .Say { f, idx } =>
            "k=say|f=${f}|idx=${idx}",
        .Kraken { pos, a } =>
            "k=kraken|pos=${ev_pos(pos)}|a=${a}"
    }
}

priv fn drain_events(mut w: booty.sim.World, mut log: str, tick: u64) -> u64 {
    let evs = w.pop_events()
    for e in evs {
        log.push_u64(tick)
        log.push("|")
        log.push(ev_canon(e))
        log.push("\n")
    }
    evs.len()
}

'''


def emit_blood(dirpath, goldens):
    """Write the harness package (package.blood + parity_tests.blood) into dirpath."""
    os.makedirs(dirpath, exist_ok=True)
    with open(os.path.join(dirpath, 'package.blood'), 'w') as fh:
        fh.write('Package {\n    name: "booty.harness"\n    caps: []\n    deps: [\n'
                 '        Dep { name: "booty.core", source: .Path { path: "../core" } }\n'
                 '        Dep { name: "booty.sim", source: .Path { path: "../sim" } }\n'
                 '    ]\n}\n')

    L = [BLOOD_PRELUDE]

    for gi, g in enumerate(goldens):
        cfg = g['cfg']
        cfg_parts = []
        for k in ('humans', 'ai', 'allies', 'aiteam', 'diff', 'listed', 'chat', 'shipcls', 'ammo', 'weather', 'wind', 'kraken'):
            if k in cfg:
                cfg_parts.append('%s: %du32' % (k, cfg[k]))
        cfg_parts.append('chapter: ""')
        L.append('test "parity %02d %s" {' % (gi, g['name']))
        L.append('    let cfg = booty.core.Cfg { %s }' % ', '.join(cfg_parts))
        if g['scenario']:
            L.append('    let sc = booty.sim.Scenario.from_key("%s")' % g['scenario'])
        else:
            L.append('    let sc: Option<booty.sim.Scenario> = .None')
        L.append('    let w = booty.sim.World.new(cfg, %du64, %du64, sc)' % (g['seed'], g['art_seed']))
        if g.get('setup') == 'cutscene':
            L.append('    // scheduled cut scenes (the same setup as bench/sim_golden.py)')
            L.append('    w.angels_at = 0.0')
            L.append('    w.angels_dur = 1.0')
            L.append('    w.cutscene_at = 0.6')
            L.append('    w.xmas_dur = 1.0')
            L.append('    w.cutscene_dur = 1.0')
        L.append('    let out_log: str = ""')
        L.append('    let ev_log: str = ""')
        L.append('    let ev_count: u64 = 0')
        L.append('    let tick: u64 = 0')
        L.append('    while tick < %du64 {' % g['ticks'])
        # commands by tick
        by_tick = {}
        for c in g['commands']:
            by_tick.setdefault(c['tick'], []).append(c)
        for t in sorted(by_tick):
            L.append('        if tick == %d {' % t)
            for c in by_tick[t]:
                L.append('            apply_recorded(mut w, %s, mut out_log)' % blood_cmd_line(c['cmd']))
                L.append('            ev_count += drain_events(mut w, mut ev_log, tick)')
            L.append('        }')
        L.append('        w.update(1.0 / 30.0)')
        L.append('        ev_count += drain_events(mut w, mut ev_log, tick)')
        L.append('        tick += 1')
        for cp in g['checkpoints']:
            t = cp['tick']
            secs = cp['section_digests']
            full = int(cp['digest'], 16)
            L.append('        if tick == %d {' % t)
            L.append('            let sn = w.snapshot()')
            L.append('            let full = fnv1a(canon(sn, out_log))')
            L.append('            if full != %du64 {' % full)
            for k in SECTION_ORDER:
                L.append('                assert fnv1a(%s) == %du64 // %s@%d %s' % (
                    'sec_time(sn)' if k == 'time' else
                    'sec_ships(sn)' if k == 'ships' else
                    'sec_towns(sn)' if k == 'towns' else
                    'sec_res(sn)' if k == 'res' else
                    'sec_team(sn)' if k == 'team' else
                    'sec_missions(sn)' if k == 'missions' else
                    'sec_gifts(sn)' if k == 'gifts' else
                    'sec_structs(sn)' if k == 'structs' else
                    'sec_obj(sn)' if k == 'obj' else
                    'sec_out(out_log)',
                    int(secs[k], 16), g['name'], t, k))
            L.append('            }')
            L.append('            assert full == %du64 // %s@%d full digest' % (full, g['name'], t))
            L.append('            assert ev_count == %du64 // %s@%d event count' % (cp['event_count'], g['name'], t))
            L.append('            let evd = fnv1a(ev_log)')
            L.append('            if evd != %du64 {' % (int(cp['event_digest'], 16)))
            L.append('                let _ = dbg(ev_log.clone())')
            L.append('            }')
            L.append('            assert evd == %du64 // %s@%d event digest' % (int(cp['event_digest'], 16), g['name'], t))
            L.append('        }')
        L.append('    }')
        L.append('    assert tick == %du64' % g['ticks'])
        L.append('}')
        L.append('')

    path = os.path.join(dirpath, 'parity_tests.blood')
    with open(path, 'w') as fh:
        fh.write('\n'.join(L))
    return path


def make_temp_workspace(dirpath):
    """Copy blood/core + blood/sim into dirpath and emit the harness package there.
    sim's own *_tests.blood files are skipped so the harness does not depend on them."""
    core_src = os.path.join(ROOT, 'blood', 'core')
    sim_src = os.path.join(ROOT, 'blood', 'sim')
    for pkg, src, skip_tests in (('core', core_src, False), ('sim', sim_src, True)):
        dst = os.path.join(dirpath, pkg)
        os.makedirs(dst, exist_ok=True)
        for name in os.listdir(src):
            if not name.endswith('.blood'):
                continue
            if skip_tests and name.endswith('_tests.blood'):
                continue
            shutil.copyfile(os.path.join(src, name), os.path.join(dst, name))
    with open(os.path.join(dirpath, 'workspace.blood'), 'w') as fh:
        fh.write('Workspace {\n    members: ["core", "sim", "harness"]\n}\n')
    goldens = load_golden()
    emit_blood(os.path.join(dirpath, 'harness'), goldens)
    return goldens


def run_blood_in_tmp():
    ws = tempfile.mkdtemp(prefix='booty_sim_parity_')
    make_temp_workspace(ws)
    env = dict(os.environ)
    env['PATH'] = os.path.expanduser('~/.blood/bin') + ':' + os.path.expanduser('~/.local/bin') + ':' + env.get('PATH', '')
    print('temp workspace:', ws)
    rc = 0
    for args in (['check'], ['test', 'booty.harness.'], ['lint', 'harness']):
        cmd = ['blood'] + args
        p = subprocess.run(cmd, cwd=ws, env=env, capture_output=True, text=True)
        print('$ blood ' + ' '.join(args) + '  (exit %d)' % p.returncode)
        sys.stdout.write(p.stdout[-6000:])
        if p.stderr.strip():
            sys.stdout.write(p.stderr[-3000:])
        if p.returncode != 0 and args[0] in ('check', 'test'):
            rc = p.returncode
    return rc


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--check', action='store_true', help='regenerate in memory and compare with bench/golden_sim')
    ap.add_argument('--emit-blood', metavar='DIR', help='write a Blood harness package into DIR')
    ap.add_argument('--run-blood', action='store_true', help='run the generated Blood harness in a temp workspace under /tmp')
    ap.add_argument('--dump', metavar='CASE[:TICK]', help='print one golden checkpoint (snapshot canonical + snapshot)')
    ap.add_argument('--dump-events', metavar='CASE[:TICK]', help='print the canonical event stream of a case up to TICK (default: all)')
    ap.add_argument('--quiet', action='store_true')
    a = ap.parse_args(argv)

    if a.dump:
        name, _, tick_s = a.dump.partition(':')
        gold = {g['name']: g for g in load_golden()}[name]
        cps = gold['checkpoints'] if not tick_s else [c for c in gold['checkpoints'] if c['tick'] == int(tick_s)]
        for cp in cps:
            print('== %s @ tick %d digest=%s events=%d event_digest=%s' % (
                name, cp['tick'], cp['digest'], cp['event_count'], cp['event_digest']))
            print(cp['canonical'])
            print(json.dumps(cp['snapshot'], indent=1))
        return 0

    if a.dump_events:
        name, _, tick_s = a.dump_events.partition(':')
        gold = {g['name']: g for g in load_golden()}[name]
        limit = int(tick_s) if tick_s else 10**9
        for line in gold['events']:
            t = int(line.split('|', 1)[0])
            if t < limit:
                print(line)
        return 0

    if a.run_blood:
        return run_blood_in_tmp()

    goldens = build_all()
    if a.check:
        old = {g['name']: g for g in load_golden()}
        bad = 0
        if sorted(old.keys()) != sorted(g['name'] for g in goldens):
            print('MISMATCH in the set of golden files')
            bad += 1
        for g in goldens:
            if json.loads(json.dumps(old.get(g['name']))) != json.loads(json.dumps(g)):
                print('MISMATCH with golden file:', g['name'])
                bad += 1
        print('checked %d cases, %d mismatches' % (len(goldens), bad))
        return 1 if bad else 0

    if a.emit_blood:
        path = emit_blood(a.emit_blood, goldens)
        print('wrote', path)
        return 0

    index = write_golden(goldens)
    if not a.quiet:
        for g in goldens:
            last = g['checkpoints'][-1]
            print('%-22s ticks=%d cmds=%d cps=%d final=%s %s' % (
                g['name'], g['ticks'], g['command_count'], len(g['checkpoints']), last['digest'], json.dumps(g['summary'])))
        print('wrote %d golden files + index.json to %s' % (len(goldens), GOLDEN_DIR))
    _ = index
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
