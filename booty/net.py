"""Online play: wire protocol, command sanitiser, and fog-of-war-safe state filtering.  No pygame, no sockets.

Design (server-authoritative):
  * The server runs the real `sim.World`.  Clients only ever send COMMANDS and only ever receive what their team may see.
  * Client -> server commands are JSON lists; `sanitize()` validates every field and injects the sender's faction itself
    (a client can never act for another captain, never command AI fleets, never send huge or malformed input).
  * Server -> client: a one-off `welcome` (map terrain + rules constants) and a stream of `s` state messages that contain
    ONLY: the team's own ships/resources, enemy ships currently inside the team's vision, towns the team has discovered
    (live data only while visible), missions the team can see or holds a map for, and events filtered the same way.
    Unseen enemy ships, resources, unexplored town identities and unknown treasure spots are never put on the wire.
  * Known limitation (documented): the static terrain, including which hex cells hold a town, is sent up front because the
    client pre-renders the map; who owns those towns, and everything else dynamic, is not.
"""
import math, json
from .core import *
from .data import CAPTAINS, RESCUED, HOLIDAY
from .campaign import chapter_meta

PROTO = 1
MAX_MSG = 16384                 # bytes a client may send in one message
MAX_SIDS = 16
KINDS = ('sails', 'cannons', 'hull')
TERRAIN_CODE = {'sea': 's', 'island': 'i', 'reef': 'r', 'wreck': 'w', 'town': 't'}
CODE_TERRAIN = {v: k for k, v in TERRAIN_CODE.items()}
CAPTAIN_BY_NAME = {c.name: c for lst in CAPTAINS.values() for c in lst}
CAPTAIN_BY_NAME.update({c.name: c for c in RESCUED})
CAPTAIN_BY_NAME.update({c.name: c for c in HOLIDAY})


# ------------------------------------------------------------------ command sanitiser
def _num(x, lo, hi):
    if isinstance(x, bool) or not isinstance(x, (int, float)) or not math.isfinite(x): return None
    return float(x) if lo <= x <= hi else None

def _int(x, lo, hi):
    if isinstance(x, bool) or not isinstance(x, int): return None
    return x if lo <= x <= hi else None

def _sids(x):
    if not isinstance(x, list) or len(x) > MAX_SIDS: return None
    out = []
    for v in x:
        i = _int(v, 0, 1 << 30)
        if i is None: return None
        out.append(i)
    return out

def _pt(x):
    if not isinstance(x, list) or len(x) != 2: return None
    a, b = _num(x[0], -200, WORLD_W + 200), _num(x[1], -200, WORLD_H + 200)
    return None if a is None or b is None else (a, b)

def _hexc(x):
    if not isinstance(x, list) or len(x) != 2: return None
    a, b = _int(x[0], -5, COLS + 5), _int(x[1], -ROWS - 5, ROWS + 5)
    return None if a is None or b is None else (a, b)

def sanitize(faction, raw):
    """Turn an untrusted JSON command into a World.apply() tuple, or None if anything about it is wrong."""
    if not isinstance(raw, list) or not raw or not isinstance(raw[0], str) or len(raw) > 4: return None
    n = raw[0]; a = raw[1:]
    try:
        if n in ('smart', 'patrol') and len(a) == 2:
            s, p = _sids(a[0]), _pt(a[1]); return None if s is None or p is None else (n, faction, s, p)
        if n == 'move' and len(a) == 2:
            s, h = _sids(a[0]), _hexc(a[1]); return None if s is None or h is None else (n, faction, s, h)
        if n in ('stop', 'dock') and len(a) == 1:
            s = _sids(a[0]); return None if s is None else (n, faction, s)
        if n == 'upgrade' and len(a) == 2:
            s = _sids(a[0]); return None if s is None or a[1] not in KINDS else (n, faction, s, a[1])
        if n == 'build' and len(a) in (1, 2):
            t = None if a[0] is None else _int(a[0], 0, 64)
            if a[0] is not None and t is None: return None
            if len(a) == 2:
                k = a[1]; return None if k not in CLASSES else (n, faction, t, k)
            return (n, faction, t)
        if n == 'ammo' and len(a) == 2:
            s = _sids(a[0]); return None if s is None or a[1] not in AMMO else (n, faction, s, a[1])
        if n == 'build_struct' and len(a) == 2:
            h = _hexc(a[1]); return None if a[0] not in STRUCTS or h is None else (n, faction, a[0], h)
        if n == 'fortify' and len(a) == 1:
            t = _int(a[0], 0, 64); return None if t is None else (n, faction, t)
        if n == 'parley' and len(a) <= 1:
            if not a or a[0] is None: return (n, faction, None)
            t = _int(a[0], 0, NEUTRAL - 1); return None if t is None else (n, faction, t)
        if n == 'parley_answer' and len(a) == 1:
            return (n, faction, True) if a[0] is True else (n, faction, False) if a[0] is False else None
        if n == 'break' and not a: return (n, faction)
        if n == 'hail' and len(a) == 1:
            s = _int(a[0], 0, 1 << 30); return None if s is None else (n, faction, s)
        if n == 'say' and len(a) == 1:
            i = _int(a[0], 0, 9); return None if i is None else (n, faction, i)
        if n == 'cutscene_next' and not a: return (n, faction)
    except Exception:
        return None
    return None

def encode_cmd(cmd):
    """Client side: turn an internal World.apply() tuple into the JSON list the server expects (faction is dropped)."""
    n, rest = cmd[0], list(cmd[2:])
    out = [n]
    for v in rest:
        if isinstance(v, tuple): v = list(v)
        out.append(v)
    return out


# ------------------------------------------------------------------ hex <-> index
def cell_order(cells):
    return sorted(cells)

class Indexer:
    def __init__(self, cells):
        self.order = cell_order(cells); self.idx = {h: i for i, h in enumerate(self.order)}


# ------------------------------------------------------------------ welcome + state builders (server side)
def build_welcome(world, faction, names, room):
    ix = Indexer(world.grid.cells)
    return {'t': 'welcome', 'proto': PROTO, 'room': room,
            'cells': ''.join(TERRAIN_CODE[world.grid.cells[h]] for h in ix.order),
            'art_seed': world.art_seed, 'you': faction, 'factions': world.factions, 'human_f': world.human_f,
            'team': world.team, 'diff': world.diff, 'n_towns': len(world.towns), 'names': names,
            'cfg': {k: world.cfg.get(k, ('' if k == 'chapter' else 0)) for k in ('humans', 'ai', 'allies', 'aiteam', 'diff', 'chat', 'shipcls', 'ammo', 'weather', 'wind', 'chapter', 'seed', 'kraken')},
            'wrecks': [ix.idx[c] for c, _ in world.grid.wreck_list], 'whirls': [ix.idx[h] for h in world.whirls if h in ix.idx],
            'chap': chapter_meta(world.chap) if world.scenario else None}


class ConnState:
    """What this particular client has already been told (so each message only carries what changed)."""
    def __init__(self, world, faction):
        self.faction = faction; self.ix = Indexer(world.grid.cells)
        self.sent_known = set(); self.sent_expl = set(); self.vis_ver = -1; self.last_team = None


def _r1(v): return round(v, 1)

def _hexes(ix, hs): return [ix.idx[h] for h in hs if h in ix.idx]

def _team_ok(tm, tid):
    if tm is None: return True
    return tid in tm if isinstance(tm, (list, tuple, set)) else tm == tid

def filter_events(world, events, faction):
    tid = world.team[faction]; fog = world.fogs.get(tid)
    vis = fog.vis if fog else set(); out = []
    for ev in events:
        k = ev['k']
        if k in ('ally', 'break', 'won'): continue          # the client derives these from state
        if k == 'bark':
            if tid in ev['teams']: out.append({'k': 'bark', 'sid': ev['sid'], 'text': ev['text']})
            continue
        if 'team' in ev and ev['team'] is not None and not _team_ok(ev['team'], tid): continue
        pos = ev.get('pos')
        if pos is not None and k != 'order' and 'team' not in ev or (pos is not None and ev.get('team') is None and k != 'order'):
            ok = pixel_to_hex(pos) in vis
            if not ok and k == 'muzzle' and ev.get('to') is not None: ok = pixel_to_hex(ev['to']) in vis
            if not ok: continue
        e = {}
        for kk, v in ev.items():
            if kk == 'teams' or kk == 'team': continue
            e[kk] = [_r1(v[0]), _r1(v[1])] if kk in ('pos', 'toward', 'to') and v is not None else (list(v) if isinstance(v, tuple) else v)
        out.append(e)
    return out

def build_state(world, cs, events):
    """The one message a client receives each network tick. Everything here is already fog-filtered."""
    f = cs.faction; tid = world.team[f]; fog = world.fogs.get(tid); mates = set(world.team_members(tid)); ix = cs.ix
    vis = fog.vis if fog else set()
    ships = []
    for s in world.ships:
        if s.convoy: continue
        own = s.faction in mates
        if not own and (not s.alive or s.hex not in vis) and not (not s.alive and s.sink_t > 0 and s.hex in vis): continue
        d = {'id': s.sid, 'f': s.faction, 'i': s.idx, 'x': _r1(s.pos[0]), 'y': _r1(s.pos[1]), 'h': round(s.heading, 2), 'hp': round(s.hp, 1), 'mh': s.max_hp,
             'sa': s.sails, 'ca': s.cannons, 'hu': s.hull, 'al': 1 if s.alive else 0, 'st': round(s.sink_t, 2), 'fl': 1 if s.flash > 0 else 0,
             'mv': 1 if s.moving else 0, 'nm': s.name, 'cp': s.captain.name, 'ch': round(s.chill_t, 1), 'cl': s.kind}
        if own:
            d['am'] = s.ammo
            d['rt'] = round(s.respawn_t, 1); d['md'] = s.mode or ''
            d['pa'] = [list(h) for h in s.path[:40]]
            d['sp'] = round(s.speed, 2); d['sv'] = round(s.salvo_dmg, 1); d['ar'] = round(s.armor, 3); d['bd'] = round(s.ball_dmg, 2); d['vn'] = s.vision
            d['cd'] = round(max(0.0, s.cd), 2)
            tgt = s.atk if s.mode == 'attack' else (s.guard if s.mode == 'guard' else (s.quest if s.mode == 'quest' else None))
            if tgt is not None and getattr(tgt, 'pos', None) is not None: d['goal'] = [_r1(tgt.pos[0]), _r1(tgt.pos[1])]
        ships.append(d)
    known = set(fog.known) if fog else set()
    newtowns = []; towns = []
    for t in world.towns:
        if t.id not in known: continue
        if t.id not in cs.sent_known:
            newtowns.append([t.id, t.hex[0], t.hex[1], t.kind, t.name, t.orig_owner]); cs.sent_known.add(t.id)
        if t.hex in vis: towns.append([t.id, t.owner, round(t.hp, 1), t.tier, 1, 1 if t.flash > 0 else 0])
        else: towns.append([t.id, fog.seen.get(t.id, t.owner), 0, 0, 0, 0])
    gifts = [[g.id, g.hex[0], g.hex[1], g.kind] for g in getattr(world, 'gifts', []) if not g.taken and fog and g.hex in fog.expl]
    missions = []
    for m in world.missions:
        if m.done: continue
        k = tid in m.known
        if m.kind == 'treasure' and not k: continue
        if m.kind != 'treasure' and m.hex not in vis: continue
        missions.append([m.id, m.kind, m.hex[0], m.hex[1], m.name, round(m.prog, 1), 1 if m.big else 0, m.need, 1 if k else 0])
    strows = []
    if world.structs and fog:
        for st in world.structs:
            if st.hex not in fog.expl: continue
            vok = st.hex in vis
            strows.append([st.id, st.hex[0], st.hex[1], st.kind, st.owner if vok else fog.seen_st.get(st.id, NEUTRAL), round(st.hp, 1) if vok else 0, 1 if vok else 0])
    res = {str(m): [int(world.res[m]['gold']), int(world.res[m]['wood'])] for m in mates if m in world.res}
    msg = {'t': 's', 'tm': round(world.time, 2), 'ships': ships, 'towns': towns, 'nt': newtowns, 'missions': missions, 'gifts': gifts, 'res': res,
           'team': world.team, 'dom': {str(k): [round(v, 1), world.team_tally(k)] for k, v in world.dom.items()},
           'sunk': world.stats['sunk'], 'rescued': world.rescued, 'ais': list(world.ais),
           'lw': [ix.idx[c] for c in world.grid.looted if fog and c in vis and c in ix.idx]}
    if strows: msg['st'] = strows
    if fog:
        cv = [[s.sid, _r1(s.pos[0]), _r1(s.pos[1]), round(s.heading, 2), round(s.hp, 1), s.max_hp,
               s.escort if s.escort is not None else NEUTRAL] for s in world.ships
              if s.convoy and s.alive and s.hex in vis]
        if cv: msg['cv'] = cv
    if world.cfg.get('kraken', 0) and fog:
        kr = [[k['id'], k['hex'][0], k['hex'][1], 1 if k['active'] else 0, -1 if k['grab'] is None else k['grab']] for k in getattr(world, 'krakens', []) if k['hex'] in fog.expl]
        if kr: msg['kr'] = kr
    if world.cfg.get('weather', 0) or world.cfg.get('wind', 0):
        wx = {}
        if world.cfg.get('weather', 0): wx['storm'] = [[round(x), round(y), round(r)] for x, y, r in world.storm_cells()]
        if world.cfg.get('wind', 0): wx['wind'] = round(world.wind_angle(), 3)
        msg['wx'] = wx
    if world.scenario is not None:
        msg['obj'] = [[o['id'], min(int(o.get('prog', 0)), o.get('need', 1)), o.get('need', 1), 1 if o.get('done') else 0] for o in world.objectives]
    p = world.pending.get(f)
    if p: msg['pend'] = [p['frm'], round(p['t'], 1)]
    if world.out.get(f, 0) > 0: msg['out'] = [world.out_to.get(f), round(world.out[f], 1)]
    near = [h for h in world.human_f if h != f and world.hostile(f, h) and world.parley_ok(f, h)]
    if near: msg['pn'] = near
    if world.break_t.get(f, 0) > 0: msg['brk'] = 1
    if world.winner is not None: msg['win'] = [world.winner, world.win_fs]
    if getattr(world, 'cutscene_t', None) is not None: msg['cut'] = [round(world.cutscene_t, 2), round(world.cutscene_dur, 2), getattr(world, 'cutscene_kind', None) or 'xmas']
    if fog and (cs.vis_ver != world.vis_ver or cs.last_team != tid):
        cs.vis_ver = world.vis_ver; cs.last_team = tid
        add = fog.expl - cs.sent_expl; cs.sent_expl |= fog.expl
        msg['fog'] = {'vis': _hexes(ix, vis), 'add': _hexes(ix, add), 'seen': {str(k): v for k, v in fog.seen.items()}}
    ev = filter_events(world, events, f)
    if ev: msg['ev'] = ev
    return msg


def dumps(obj): return json.dumps(obj, separators=(',', ':'))
