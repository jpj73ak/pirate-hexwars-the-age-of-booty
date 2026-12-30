"""Headless game rules for Pirate Hexwars: The Age of Booty.

Imports no pygame, numpy or display code, so it can run on a server, in tests, or behind any renderer.
  * World          - the whole match: map, towns, ships, AI, missions, teams, fog sets, win rules.
  * World.apply()  - the ONE entry point for player actions (command tuples), used by local input and (later) the network.
  * World.events   - everything the view needs to react to (shots, hits, sounds, log lines...). The view drains it each frame.
  * Seeded         - World(cfg, seed) is fully deterministic: same seed + same commands = same match.
"""
import math, random, heapq, os
from .core import *
from .data import *


# ------------------------------------------------------------------ towns & map
class Town:
    def __init__(self, h, owner, kind, tid, rng=None):
        self.hex, self.owner, self.kind, self.id = h, owner, kind, tid
        self.orig_owner = owner
        self.base_hp = {'home': 700, 'port': 450, 'lair': 560}[kind]
        self.tier = 0
        self.hp = self.base_hp
        self.range = 2
        self.cd = rng.random() * 2 if rng else 0.0
        self.income_t = rng.random() * 2 if rng else 0.0
        self.pos = hex_center(h)
        self.flash = 0.0; self.under_fire = 0.0; self.name = ""
    @property
    def max_hp(self): return int(self.base_hp * (1 + .25 * self.tier))
    @property
    def balls(self): return (3 if self.kind == 'home' else 2) + self.tier
    @property
    def ball_dmg(self): return {'home': 6, 'port': 5, 'lair': 7}[self.kind] + 2 * self.tier
    def upgrade_cost(self): return None if self.tier >= 3 else (70 * (self.tier + 1), 45 * (self.tier + 1))
    def income(self):
        g, w = {'home': (12, 8), 'port': (10, 6), 'lair': (26, 3)}[self.kind]; m = 1 + .35 * self.tier
        return (int(g * m), int(w * m))


class Structure:
    """0.15: an island structure (fort / watchtower / harbour) captured by bombardment or built by a fleet."""
    def __init__(self, g, sid, hx, kind, owner=NEUTRAL):
        st = STRUCTS[kind]
        self.g, self.id, self.hex, self.kind, self.owner = g, sid, hx, kind, owner
        self.orig_owner = owner; self.name = st['name']; self.pos = hex_center(hx)
        self.max_hp = float(st['hp']); self.hp = float(st['hp']); self.range = st['range']
        self.cd = 1.0; self.flash = 0.0; self.under_fire = 0.0


class HexGrid:
    def __init__(self):
        self.cells = {}
        for q in range(COLS):
            for r in range(-(q // 2), ROWS - (q // 2)): self.cells[(q, r)] = 'sea'
        self.towns = []; self.looted = set(); self.wreck_list = []

    def walkable(self, h): return self.cells.get(h) == 'sea'

    def generate(self, rng, factions=(0, 1)):
        names = ["Port Royale", "Tortuga Bay", "Cutlass Cove", "Barnacle Bay", "Dead Man's Rest", "Sandy Haven", "Skull Rock", "Kraken's Maw",
                 "Rum Reef", "Gull Harbor", "Dubloon Dock", "Anchor's Rest", "Marauder's Mole", "Plunder Point", "Siren Sound", "Corsair's Cove",
                 "Smuggler's Rest", "Pelican Point", "Blackwater Bay", "Treasure Trove", "Mermaid's Tears", "Windward Watch", "Salty Sanctuary", "Foggy Hollow"]
        rng.shuffle(names)
        while True:
            for c in self.cells: self.cells[c] = 'sea'
            self.looted = set(); self.towns = []
            spots = [(fx, fy, f, 'home') for f, (fx, fy) in zip(factions, HOMES[len(factions)])] + [
                     (.24, .20, NEUTRAL, 'port'), (.24, .80, NEUTRAL, 'port'), (.76, .20, NEUTRAL, 'port'),
                     (.76, .80, NEUTRAL, 'port'), (.38, .50, NEUTRAL, 'port'), (.62, .50, NEUTRAL, 'port'),
                     (.50, .50, NEUTRAL, 'lair'), (.34, .28, NEUTRAL, 'lair'), (.66, .72, NEUTRAL, 'lair')]
            for i, (fx, fy, owner, kind) in enumerate(spots):
                q = int(fx * (COLS - 1)); r = int(fy * ROWS) - q // 2
                t = Town((q, r), owner, kind, i, rng); t.name = names[i % len(names)]
                self.towns.append(t)
            keep = set()
            for t in self.towns:
                keep.add(t.hex)
                for n in nbrs(t.hex):
                    keep.add(n)
                    for m in nbrs(n): keep.add(m)
            cells = list(self.cells)
            for _ in range(34):  # island clusters
                s = rng.choice(cells); size = rng.choice([1, 2, 2, 3, 4, 5]); cur = s
                for _ in range(size):
                    if cur in keep or cur not in self.cells: break
                    self.cells[cur] = 'island'; cur = rng.choice(nbrs(cur))
            for _ in range(26):  # reefs
                s = rng.choice(cells); cur = s
                for _ in range(rng.choice([1, 2, 3])):
                    if cur in keep or self.cells.get(cur) != 'sea': break
                    self.cells[cur] = 'reef'; cur = rng.choice(nbrs(cur))
            for _ in range(16):
                s = rng.choice(cells)
                if s not in keep and self.cells[s] == 'sea': self.cells[s] = 'wreck'
            for t in self.towns: self.cells[t.hex] = 'town'
            start = next(n for n in nbrs(self.towns[0].hex) if self.walkable(n))
            seen = self.flood(start)
            if all(any(n in seen for n in nbrs(t.hex)) for t in self.towns):
                self.wreck_list = [(c, hex_center(c)) for c, v in self.cells.items() if v == 'wreck']
                return

    def flood(self, s):
        seen, st = {s}, [s]
        while st:
            c = st.pop()
            for n in nbrs(c):
                if n not in seen and self.walkable(n): seen.add(n); st.append(n)
        return seen

    def astar(self, start, goal):
        if goal not in self.cells: return []
        if not self.walkable(goal):
            opts = [n for n in nbrs(goal) if self.walkable(n)]
            if not opts: return []
            goal = min(opts, key=lambda n: hdist(n, start))
        if start == goal: return []
        openq = [(0, 0, start)]; came = {start: None}; g = {start: 0}; cnt = 0
        while openq:
            _, _, cur = heapq.heappop(openq)
            if cur == goal: break
            for n in nbrs(cur):
                if not self.walkable(n): continue
                ng = g[cur] + 1
                if ng < g.get(n, 1e9):
                    g[n] = ng; came[n] = cur; cnt += 1
                    heapq.heappush(openq, (ng + hdist(n, goal), cnt, n))
        if goal not in came: return []
        path = []; c = goal
        while c != start: path.append(c); c = came[c]
        return path[::-1]

    def radius_cells(self, center, r):
        out = []
        for dq in range(-r, r + 1):
            for dr in range(max(-r, -dq - r), min(r, -dq + r) + 1):
                h = (center[0] + dq, center[1] + dr)
                if h in self.cells: out.append(h)
        return out


# ------------------------------------------------------------------ ships
class Ship:
    def __init__(self, world, faction, idx, spawn=None, start_hex=None, captain=None, name=None, kind='brig', convoy=False):
        self.g, self.faction, self.idx = world, faction, idx
        self.convoy = convoy; self.escort = None; self.cv_dest = -1; self.cv_pay = 0.0
        self.sid = world.new_sid()
        self.spawn_once = spawn; self.start_hex = start_hex
        if captain is None:
            captain = CAPTAINS[faction][idx % 6]
            if faction in world.ais and getattr(world, '_holiday_next', 0) < len(HOLIDAY):
                captain = HOLIDAY[world._holiday_next]; world._holiday_next += 1   # Father Time and Baby New Year lead the first computer ships
        self.captain = captain
        if name is None and captain.name in HOLIDAY_SHIPS: name = HOLIDAY_SHIPS[captain.name]
        self.name = name or SHIP_NAMES[faction][idx % 6]
        if captain.name == 'Father Time': kind = 'galleon'                                                   # the old year sails a heavy galleon
        elif captain.name == 'Baby New Year': kind = 'sloop'                                                 # the new year skips ahead in a sloop
        if kind not in CLASSES or (kind != 'brig' and not world.cfg.get('shipcls', 1)): kind = 'brig'
        self.kind = kind; self.ammo = 'round'
        self.say = None; self.bark_t = world.rng.uniform(3, 8); self.low_said = False
        self.sails = self.cannons = self.hull = 0
        self.state = 'seek'; self.target_town = None; self.think = world.rng.random()
        self.reset(first=True)

    @property
    def holiday(self): return self.captain.name in HOLIDAY_NAMES
    def cls(self, k): return CLASSES[self.kind][k]
    @property
    def max_hp(self): return int((120 + 40 * self.hull) * self.cls('hull') * (self.g.dp['hp'] if self.faction in self.g.ais else 1) * (1.25 if self.captain.name == 'Father Time' else 1))
    @property
    def speed(self):
        c = self.captain; dp = self.g.dp['speed'] if self.faction in self.g.ais else 1
        return (.85 + 0.3 * self.sails) * self.cls('speed') * dp * (1.12 if c.arch == 'charmer' else 1) * (1.12 if c.name == 'Baby New Year' else 1)
    @property
    def ports(self): return max(1, 2 + self.cannons + self.cls('ports'))
    @property
    def ball_dmg(self): return (4 + self.cannons) * self.cls('dmg') * (self.g.dp['dmg'] if self.faction in self.g.ais else 1) * (1.1 if self.captain.arch == 'bold' else 1)
    @property
    def vision(self): return 3 + self.cls('vis') + (1 if self.captain.arch == 'scholar' else 0) + (1 if self.sails >= 2 else 0)
    @property
    def armor(self): return 0.1 * self.hull + self.cls('arm') + (0.12 if self.captain.arch == 'salt' else 0) + (0.08 if self.captain.name == 'Father Time' else 0)
    @property
    def salvo_dmg(self): return self.ports * self.ball_dmg
    def dim(self): return ShipDims(self.hull, self.cannons, self.sails, self.kind)
    def orphan_reload_mult(self):
        """0.16 Boarder grapple: an adjacent living enemy Boarder makes this ship reload 1.6x slower."""
        g = self.g
        if any(s.alive and s is not self and s.kind == 'boarder' and g.hostile(s.faction, self.faction) and hdist(s.hex, self.hex) <= 1 for s in g.ships):
            return BOARDER_GRAPPLE
        return 1.0
    def reload_time(self):
        g = self.g; k = (1.45 if self.captain.arch == 'stoic' else 1.8) * AMMO[self.ammo]['reload'] * (1.3 if self.chill_t > 0 else 1.0)
        return k * (STORM_RELOAD if (g.cfg.get('weather', 0) and g.in_storm(self.pos)) else 1.0) * self.orphan_reload_mult()

    def reset(self, first=False):
        g = self.g; sp = self.spawn_once; self.spawn_once = None
        if self.convoy:
            hx = self.start_hex if self.start_hex is not None else (0, 0)
            self.start_hex = None
            self.hex = hx; self.pos = hex_center(hx); self.hp = self.max_hp
            self.path = []; self.moving = False; self.seg_t = 0.0; self.seg_from = self.pos
            self.heading = 0.0
            self.alive = True; self.sink_t = 0.0; self.respawn_t = 0.0; self.hold_t = 0.0
            self.cd = 999.0; self.flash = 0.0; self.state = 'seek'; self.target_town = None
            self.chill_t = 0.0; self.fire_t = 999.0
            self.desired = None; self.last_dmg_from = None
            self.mode = None; self.atk = None; self.guard = None; self.pts = [self.hex, self.hex]; self.pt = 1; self.retarget = 0.0; self.say = None; self.low_said = False; self.quest = None
            return True
        home = sp if sp and (sp.owner == self.faction or (sp.owner != NEUTRAL and g.same_team(sp.owner, self.faction))) else g.spawn_town(self.faction)
        if home is None:                                              # no friendly port left: never spawn from a captured town
            if self.faction in g.ais: return False                    # computer fleets stay sunk until they take a port
            home = next(t for t in g.towns if t.kind == 'home' and t.orig_owner == self.faction)   # marooned humans regroup off their old home
        if not first: self.sails, self.cannons, self.hull = max(0, self.sails - 1), max(0, self.cannons - 1), max(0, self.hull - 1)
        ring = [h for r in (1, 2, 3) for h in g.grid.radius_cells(home.hex, r) if hdist(h, home.hex) == r and g.grid.walkable(h)]
        free = [h for h in ring if not any(s is not self and s.alive and s.hex == h for s in g.ships)]
        self.hex = self.start_hex if self.start_hex is not None else g.rng.choice(free[:4] if free else ring)
        self.start_hex = None
        self.pos = hex_center(self.hex); self.hp = self.max_hp
        self.path = []; self.moving = False; self.seg_t = 0.0; self.seg_from = self.pos
        self.heading = 0.0 if self.faction % 2 == 0 else math.pi
        self.alive = True; self.sink_t = 0.0; self.respawn_t = 0.0; self.hold_t = 0.0
        self.cd = g.rng.random(); self.flash = 0.0; self.state = 'seek'; self.target_town = None
        self.chill_t = 0.0; self.fire_t = g.rng.uniform(1.2, 3.0)
        self.desired = None; self.last_dmg_from = None
        self.mode = None; self.atk = None; self.guard = None; self.pts = [self.hex, self.hex]; self.pt = 1; self.retarget = 0.0; self.say = None; self.low_said = False; self.quest = None
        return True

    def order(self, dest):
        self.path = self.g.grid.astar(self.hex, dest); self.moving = False; self.seg_t = 0

    def docked_town(self):
        for t in self.g.towns:
            if t.owner != NEUTRAL and self.g.same_team(t.owner, self.faction) and hdist(t.hex, self.hex) <= 1: return t
        return None

    def cost(self, kind):
        tier = getattr(self, kind)
        return None if tier >= MAX_TIER else (int(40 * (tier + 1) * (.9 if self.captain.arch == 'merchant' else 1)), 25 * (tier + 1))
    def affordable(self, kind):
        c = self.cost(kind); p = self.g.res[self.faction]
        return bool(c and self.alive and p['gold'] >= c[0] and p['wood'] >= c[1])
    def can_buy(self, kind):
        c = self.cost(kind); p = self.g.res[self.faction]
        return bool(c and self.alive and self.docked_town() and p['gold'] >= c[0] and p['wood'] >= c[1])
    def buy(self, kind):
        if not self.can_buy(kind): return False
        g = self.g; c = self.cost(kind); p = g.res[self.faction]
        p['gold'] -= c[0]; p['wood'] -= c[1]
        setattr(self, kind, getattr(self, kind) + 1)
        if kind == 'hull': self.hp += 40
        g.floaty(self.pos, "%s UP!" % kind.upper(), (255, 230, 120))
        g.snd('upgrade', self.pos); g.bark(self, 'upgrade')
        g.fx('spark', self.pos, n=14, col=(255, 220, 100))
        if self.faction not in g.ais: g.log("%s upgraded %s to tier %d" % (self.name, kind, getattr(self, kind)), (255, 225, 120), team=g.team[self.faction])
        return True

    def take_hit(self, dmg, attacker, src=None):
        g = self.g
        dmg = max(1.0, dmg * (1 - self.armor))
        self.hp -= dmg; self.flash = .12; self.last_dmg_from = attacker
        g.floaty(self.pos, str(int(round(dmg))), (255, 255, 255), True)
        if self.hp <= 0 and self.alive:
            self.hp = 0; self.alive = False; self.sink_t = 2.0; self.respawn_t = RESPAWN; self.path = []; self.moving = False
            g.snd('sink', self.pos); g.fx('shake', self.pos, amt=14); g.fx('sunk', self.pos, sid=self.sid, n=26)
            if self.convoy:
                if attacker is not None and attacker != NEUTRAL and attacker in g.res:
                    g.res[attacker]['gold'] += CONVOY_BOUNTY
                g.log("%s sunk!" % self.name, FCOL[self.faction], pos=self.pos)
                return
            g.stats['sunk'][self.faction] += 1
            if attacker is not None and attacker != NEUTRAL and g.hostile(attacker, self.faction):
                g.res[attacker]['gold'] += 20
                tk = g.team.get(attacker)
                if tk is not None: g.sunk_by[tk] = g.sunk_by.get(tk, 0) + 1
            g.log("%s sunk!" % self.name, FCOL[self.faction], pos=self.pos)
            if g.is_human_fleet(self.faction): g.alert(g.team[self.faction], self.pos, 'sunk', "%s was sunk!" % self.name, FCOL[self.faction], True)
            g.bark(self, 'sink', True)
            if isinstance(src, Ship): g.bark(src, 'kill', True)
        elif self.alive and not self.convoy:
            if self.hp < self.max_hp * .3 and not self.low_said:
                self.low_said = True; g.bark(self, 'low', True)
                if g.is_human_fleet(self.faction): g.alert(g.team[self.faction], self.pos, 'low', "%s is taking on water!" % self.name, FCOL[self.faction])
            elif g.rng.random() < .12: g.bark(self, 'hit')

    def update(self, dt):
        g = self.g
        if not self.alive:
            self.sink_t = max(0, self.sink_t - dt); self.respawn_t -= dt
            if not self.convoy and self.respawn_t <= 0 and self.reset(): g.floaty(self.pos, "Respawned", FCOL[self.faction])
            return
        if self.convoy:
            self.flash = max(0, self.flash - dt)
            if self.path:
                nxt = self.path[0]
                if not g.grid.walkable(nxt): self.path = []; self.moving = False
                else:
                    if not self.moving: self.moving = True; self.seg_t = 0.0; self.seg_from = self.pos
                    b = hex_center(nxt); dx, dy = b[0] - self.seg_from[0], b[1] - self.seg_from[1]
                    self.seg_t += self.speed * g.env_speed(self) * g.wind_factor(dx, dy) * dt
                    t = min(1, self.seg_t)
                    self.pos = (lerp(self.seg_from[0], b[0], t), lerp(self.seg_from[1], b[1], t))
                    if abs(dx) + abs(dy) > 1: self.desired = math.atan2(dy, dx)
                    if t >= .5: self.hex = nxt
                    if self.seg_t >= 1: self.hex = nxt; self.pos = b; self.path.pop(0); self.moving = False
            if self.desired is not None: self.heading = ang_lerp(self.heading, self.desired, dt * 4)
            return
        self.flash = max(0, self.flash - dt)
        if self.low_said and self.hp >= self.max_hp * .5: self.low_said = False          # healed back up: the low-hull alarm can fire again
        if self.chill_t > 0: self.chill_t = max(0.0, self.chill_t - dt)
        if self.hold_t > 0: self.hold_t = max(0.0, self.hold_t - dt)
        self.orders(dt)
        if self.say:
            self.say[1] -= dt
            if self.say[1] <= 0: self.say = None
        if self.faction not in g.ais and not self.path and not self.moving and g.rng.random() < dt / 45: g.bark(self, 'idle')
        moving_now = False
        if self.path and self.hold_t <= 0.0:
            nxt = self.path[0]
            if not g.grid.walkable(nxt): self.path = []; self.moving = False
            else:
                if not self.moving: self.moving = True; self.seg_t = 0.0; self.seg_from = self.pos
                b = hex_center(nxt); dx, dy = b[0] - self.seg_from[0], b[1] - self.seg_from[1]
                self.seg_t += self.speed * (.62 if self.chill_t > 0 else 1.0) * g.env_speed(self) * g.wind_factor(dx, dy) * dt
                t = min(1, self.seg_t)
                self.pos = (lerp(self.seg_from[0], b[0], t), lerp(self.seg_from[1], b[1], t))
                if abs(dx) + abs(dy) > 1: self.desired = math.atan2(dy, dx)
                if t >= .5: self.hex = nxt
                moving_now = True
                if self.seg_t >= 1: self.hex = nxt; self.pos = b; self.path.pop(0); self.moving = False
        am = AMMO[self.ammo]
        tgt = None if moving_now else self.find_target(am['rng'])
        if tgt is not None and not moving_now:  # present the broadside
            a = math.atan2(tgt.pos[1] - self.pos[1], tgt.pos[0] - self.pos[0])
            cands = (a + math.pi / 2, a - math.pi / 2)
            self.desired = min(cands, key=lambda c: abs((c - self.heading + math.pi) % (2 * math.pi) - math.pi))
        if self.desired is not None: self.heading = ang_lerp(self.heading, self.desired, dt * 4)
        if not self.path:
            if self.docked_town(): self.hp = min(self.max_hp, self.hp + 10 * dt)
            elif any(st.kind == 'dock' and st.owner != NEUTRAL and g.same_team(st.owner, self.faction) and hdist(st.hex, self.hex) <= 1 for st in g.structs):
                self.hp = min(self.max_hp, self.hp + 8 * dt)          # 0.15: a friendly harbour repairs ships anchored beside it
        if self.holiday and self.faction in g.ais:
            self.fire_t -= dt
            if self.fire_t <= 0:
                foes = [x for x in g.ships if x.alive and x is not self and not x.convoy and g.hostile(x.faction, self.faction) and hdist(x.hex, self.hex) <= 2]
                if foes:
                    tgt = min(foes, key=lambda x: (hdist(x.hex, self.hex), x.hp))
                    self.fire_t = 2.6; a = math.atan2(tgt.pos[1] - self.pos[1], tgt.pos[0] - self.pos[0])
                    g.projectiles.append(Projectile(g, self, (self.pos[0] + math.cos(a) * 12, self.pos[1] + math.sin(a) * 12), tgt, 4, self.faction, 0, g.rng.random() < .12, firework=True))
                    self.desired = a
                else: self.fire_t = .5
        self.cd -= dt
        if self.cd <= 0 and (am['moving'] or not moving_now):
            t2 = self.find_target(am['rng'])
            if t2 is not None:
                self.cd = self.reload_time(); g.salvo(self, t2)
        for c, p in g.grid.wreck_list:  # loot wrecks
            if c not in g.grid.looted and hdist(c, self.hex) <= 1:
                g.grid.looted.add(c); amt = int(g.rng.randint(25, 60) * (1.6 if self.captain.arch == 'merchant' else 1))
                g.res[self.faction]['gold'] += amt; g.res[self.faction]['wood'] += 10
                g.floaty(p, "+%dg salvage" % amt, (255, 225, 110)); g.snd('coin', p); g.bark(self, 'loot')
                if self.faction not in g.ais and g.rng.random() < .4: g.give_map(self.faction, 'a sunken wreck'); g.bark(self, 'map', True)
                g.fx('spark', p, n=16, col=(255, 220, 100))

    def orders(self, dt):
        g = self.g
        if self.holiday: return
        self.retarget -= dt
        if self.retarget > 0 or self.mode is None: return
        self.retarget = .6
        if self.mode == 'convoy':
            t = self.atk
            if not isinstance(t, Ship) or not t.alive or not t.convoy or not g.ship_foe(self.faction, t): self.mode = None; self.atk = None; return
            if hdist(self.hex, t.hex) <= 1:
                if not self.moving: self.path = []
            elif not self.path or hdist(self.path[-1], t.hex) > 1:
                self.order(g.pick_slot(self, t.hex))
            return
        if self.mode == 'attack':
            t = self.atk
            gone = t is None or (isinstance(t, Ship) and (not t.alive or not g.ship_foe(self.faction, t))) or (isinstance(t, (Town, Structure)) and not g.hostile(t.owner, self.faction))
            if gone: self.mode = None; self.atk = None; return
            stop = AMMO[self.ammo]['rng'] if (self.ammo == 'mortar' and isinstance(t, Town)) else 1
            if hdist(self.hex, t.hex) <= stop:
                if not self.moving: self.path = []
            elif not self.path or hdist(self.path[-1], t.hex) > stop:
                self.order(g.pick_slot(self, t.hex, stop))
            return
        if self.mode == 'quest':
            m = self.quest
            if m is None or m.done: self.mode = None; self.quest = None; return
            if hdist(self.hex, m.hex) <= 1:
                if not self.moving: self.path = []
            elif not self.path: self.order(g.pick_slot(self, m.hex))
            return
        gt = None
        if self.mode == 'guard':
            gt = self.guard
            if gt is None or gt.owner == NEUTRAL or not g.same_team(gt.owner, self.faction): self.mode = None; return
            anchor = gt.hex
        else:
            anchor = self.hex
        foes = [s for s in g.ships if s.alive and not s.convoy and g.hostile(s.faction, self.faction) and hdist(s.hex, anchor) <= 3]
        if foes:
            f = min(foes, key=lambda s: hdist(s.hex, self.hex))
            if hdist(self.hex, f.hex) <= 1:
                if not self.moving: self.path = []
            elif not self.path or hdist(self.path[-1], f.hex) > 1:
                self.order(g.pick_slot(self, f.hex))
            return
        if not self.path and not self.moving:
            if self.mode == 'guard':
                ring = [h for h in g.grid.radius_cells(gt.hex, 2) if hdist(h, gt.hex) == 2 and g.grid.walkable(h) and h != self.hex]
                if ring: self.order(g.rng.choice(ring))
            else:
                self.pt ^= 1; self.order(self.pts[self.pt])

    def find_target(self, rng=1):
        g = self.g
        foes = [s for s in g.ships if s.alive and g.ship_foe(self.faction, s) and hdist(s.hex, self.hex) <= rng]
        if foes: return min(foes, key=lambda s: (s.hp, hdist(s.hex, self.hex)))
        towns = [t for t in g.towns if g.hostile(t.owner, self.faction) and hdist(t.hex, self.hex) <= rng]
        for t in sorted(towns, key=lambda t: t.hp):
            if not any(s.alive and t.owner != NEUTRAL and g.same_team(s.faction, t.owner) and hdist(s.hex, t.hex) <= 1 for s in g.ships): return t
        sts = [s for s in g.structs if g.hostile(s.owner, self.faction) and hdist(s.hex, self.hex) <= rng]
        if sts: return min(sts, key=lambda s: (s.hp, hdist(s.hex, self.hex)))
        return None


class Projectile:
    """A cannonball in flight. The simulation decides where/when it hits; the view just draws its arc."""
    def __init__(self, g, src, port_world, target, dmg, faction, delay, miss, firework=False, ammo='round'):
        rng = g.rng
        self.src, self.target, self.dmg, self.faction = src, target, dmg, faction
        self.ammo = ammo if ammo in AMMO else 'round'; am = AMMO[self.ammo]
        self.delay = delay; self.t = 0; self.dur = am['dur']; self.done = False
        self.p0 = port_world; self.miss = miss; self.firework = firework; self.fired = False
        sp = 26 if miss else (14 if self.ammo == 'grape' else 22 if self.ammo == 'mortar' else 6)
        self.off = (rng.uniform(-sp, sp), rng.uniform(-sp, sp))
        self.fixed = (target.pos[0] + self.off[0], target.pos[1] + self.off[1]) if self.ammo == 'mortar' else None   # mortar shells land where the target WAS
    def aim(self): return self.fixed if self.fixed is not None else (self.target.pos[0] + self.off[0], self.target.pos[1] + self.off[1])
    def pos(self):
        a = self.aim(); x = lerp(self.p0[0], a[0], self.t); y = lerp(self.p0[1], a[1], self.t)
        return (x, y, (64 if self.ammo == 'mortar' else 26) * math.sin(self.t * math.pi))
    def update(self, dt, g):
        am = AMMO[self.ammo]
        if not self.fired:                                            # the muzzle fires once (delay 0 included, so every gun port flashes)
            self.delay -= dt
            if self.delay > 0: return
            self.fired = True
            g.fx('muzzle', self.p0, toward=self.target.pos, to=self.aim(), dur=self.dur, firework=1 if self.firework else 0, ammo=self.ammo)
            g.snd('splash' if self.firework else self.ammo if self.ammo in ('chain', 'grape', 'mortar') else 'boom', self.p0)
            if self.delay > -dt: return                               # fired part-way through this tick: the ball starts flying next tick
        self.t += dt / self.dur
        if self.t >= 1:
            self.done = True; a = self.aim(); tgt = self.target
            if not g.ship_foe(self.faction, tgt): g.fx('splash', a, big=False, ammo=self.ammo); return
            if self.miss or (isinstance(tgt, Ship) and not tgt.alive):
                g.fx('splash', a, big=False, ammo=self.ammo); g.snd('splash', a); return
            big = self.ammo == 'mortar'
            if self.firework:
                g.snd('splash', a); g.fx('splash', a, big=False)
            else:
                g.snd('blast' if big else 'hit', a); g.fx('shake', a, amt=15 if big else 7); g.fx('impact', a, ammo=self.ammo, big=1 if big else 0)
            if isinstance(tgt, (Town, Structure)):
                tgt.flash = .15; tgt.under_fire = 1.0; tgt.hp -= self.dmg * am['town'] * (.5 if isinstance(self.src, Ship) else 1) * (BOARDER_TOWN if isinstance(self.src, Ship) and self.src.kind == 'boarder' else 1)
                if isinstance(tgt, Town):
                    g.town_alert(tgt)
                    if tgt.hp <= 0: g.capture(tgt, self.faction)
                else:
                    g.struct_alert(tgt)
                    if tgt.hp <= 0: g.capture_struct(tgt, self.faction)
            else:
                tgt.take_hit(self.dmg * am['ship'], self.faction, self.src)
                if am['slow'] and tgt.alive: tgt.chill_t = max(tgt.chill_t, am['slow'])
                if self.firework and tgt.alive: tgt.chill_t = max(tgt.chill_t, 2.5)
            if am['splash_r'] > 0 and not self.firework:              # grape / mortar splash hurts other hostile ships nearby
                th = pixel_to_hex(a)
                for s in g.ships:
                    if s is tgt or not s.alive or not g.ship_foe(self.faction, s): continue
                    if hdist(s.hex, th) <= am['splash_r']: s.take_hit(self.dmg * am['splash'], self.faction, self.src)


# ------------------------------------------------------------------ AI
class EnemyAI:
    def __init__(self, world, f): self.g = world; self.f = f; self.buy_t = 20.0; self.build_t = 10.0; self.built = {}
    def pick_kind(self, mine):
        """Deterministic ship class choice for the next commission (Deep Water; classic cfg always buys brigs)."""
        g = self.g; p = g.res[self.f]
        if not g.cfg.get('shipcls', 1): return 'brig'
        gal = sum(1 for s in mine if s.kind == 'galleon')
        brd = sum(1 for s in mine if s.kind == 'boarder')
        if p['gold'] >= CLASSES['boarder']['cost'][0] + 70 and p['wood'] >= CLASSES['boarder']['cost'][1] + 40 and brd < 1 and g.time > 60: return 'boarder'
        if p['gold'] >= CLASSES['galleon']['cost'][0] + 70 and p['wood'] >= CLASSES['galleon']['cost'][1] + 40 and gal < 2 and g.time > 45: return 'galleon'
        if p['gold'] < 135 or len(mine) <= 1: return 'sloop'
        return 'brig'
    def tick(self, dt):
        g = self.g; f = self.f; self.buy_t -= dt
        if self.buy_t <= 0:
            self.buy_t = 12 * g.dp['react'] / 1.4
            mine = [s for s in g.ships if s.faction == f]; p = g.res[f]
            kind = self.pick_kind(mine); c = CLASSES[kind]['cost']
            if len(mine) < g.dp['maxships'] and p['gold'] >= c[0] + 60 and p['wood'] >= c[1] + 30 and any(t.owner == f for t in g.towns): g.commission(f, None, kind)
            elif g.time > g.dp['upg']:
                ts = [t for t in g.towns if t.owner == f and t.tier < 2 and g.town_can_upgrade(t) and p['gold'] >= t.upgrade_cost()[0] + 60]
                if ts: g.upgrade_town(g.rng.choice(ts))
        self.build_t -= dt
        if self.build_t <= 0:
            self.build_t = 8.0; self.maybe_build()
    def maybe_build(self):
        """0.15: rare, deterministic island construction: at most one fort and one watchtower per fleet."""
        g = self.g; f = self.f; p = g.res[f]
        if g.time <= 30: return False
        own_st = [st for st in g.structs if st.owner == f]
        has_fort = any(st.kind == 'fort' for st in own_st)
        kind = None
        if not has_fort and not self.built.get('fort'):
            c = STRUCTS['fort']['cost']
            if p['gold'] >= c[0] + 60 and p['wood'] >= c[1] + 50: kind = 'fort'
        elif has_fort and not self.built.get('tower') and not any(st.kind == 'tower' for st in own_st):
            c = STRUCTS['tower']['cost']
            if p['gold'] >= c[0] + 80 and p['wood'] >= c[1] + 60: kind = 'tower'
        if kind is None: return False
        hx = self.build_spot()
        if hx is None or not g.build_struct(f, kind, hx): return False
        self.built[kind] = self.built.get(kind, 0) + 1
        return True
    def build_spot(self):
        """Deterministic empty island within 4 hexes of one of our towns, beside one of our ships, clear of hostile ports."""
        g = self.g; f = self.f
        towns = [t for t in g.towns if t.owner == f]
        ships = [s for s in g.ships if s.alive and s.faction == f]
        if not towns or not ships: return None
        cands = []
        for hx, cell in g.grid.cells.items():
            if cell != 'island' or g.struct_at(hx) is not None: continue
            if any(g.hostile(t.owner, f) and hdist(hx, t.hex) <= 2 for t in g.towns): continue
            d = min(hdist(hx, t.hex) for t in towns)
            if d <= 4 and any(hdist(s.hex, hx) <= 1 for s in ships): cands.append((d, hx))
        return min(cands)[1] if cands else None
    def slot_ring(self, ship, tgt): return 3 if (ship.ammo == 'mortar' and isinstance(tgt, Town) and self.g.cfg.get('ammo', 1)) else 1
    def pick_ammo(self, ship):
        """Deterministic ammo choice for an AI ship: grape into clusters, chain on fast runners, mortar vs towns from stand-off range."""
        g = self.g; f = self.f
        if ship.holiday or not g.cfg.get('ammo', 1): ship.ammo = 'round'; return
        foes = [s for s in g.ships if s.alive and s is not ship and not s.convoy and g.hostile(s.faction, f)]
        near2 = [s for s in foes if hdist(s.hex, ship.hex) <= 2]
        near1 = [s for s in foes if hdist(s.hex, ship.hex) <= 1]
        kind = 'round'
        if len(near2) >= 2: kind = 'grape'
        elif near1 and g.diff >= 1:
            e = min(near1, key=lambda s: (s.hp, hdist(s.hex, ship.hex), s.sid))
            if e.speed > ship.speed and e.hp > ship.salvo_dmg * 1.5: kind = 'chain'
        elif g.diff >= 1 and ship.mode == 'attack' and isinstance(ship.atk, Town) and g.hostile(ship.atk.owner, f):
            t = ship.atk
            if hdist(ship.hex, t.hex) >= 2 and not any(s.alive and t.owner != NEUTRAL and g.same_team(s.faction, t.owner) and hdist(s.hex, t.hex) <= 1 for s in g.ships): kind = 'mortar'
        ship.ammo = kind
    def strength(self, s): return s.hp * (1 + .12 * s.hull) + 22 * s.salvo_dmg
    def safe_town(self, ship):
        g = self.g; mine = [t for t in g.towns if t.owner != NEUTRAL and g.same_team(t.owner, self.f)]
        return min(mine, key=lambda t: (hdist(t.hex, ship.hex), t.id)) if mine else None
    def respond(self, ship):
        """Answer a call for help: intercept a hostile ship attacking one of our towns (difficulty scales the chance)."""
        g = self.g; f = self.f; diff = g.diff
        threats = []
        for t in g.towns:
            if t.owner == NEUTRAL or not g.same_team(t.owner, f): continue
            foes = [s for s in g.ships if s.alive and not s.convoy and g.hostile(s.faction, f) and hdist(s.hex, t.hex) <= t.range]
            if foes: threats.append((t, min(foes, key=lambda s: (hdist(s.hex, t.hex), s.sid))))
        if not threats: return False
        t, foe = min(threats, key=lambda p: (hdist(p[0].hex, ship.hex), p[0].id))
        if hdist(t.hex, ship.hex) > 12 + 4 * diff: return False
        helpers = [x for x in g.ships if x.alive and x.faction == f and x is not ship and (x.atk is foe or x.guard is t)]
        if len(helpers) > (1 if diff >= 2 else 0): return False
        if g.rng.random() > (.4, .75, 1.0)[diff]: return False
        ship.state = 'seek'; ship.mode = 'attack'; ship.atk = foe; ship.guard = None; ship.target_town = None; ship.retarget = 0
        ship.order(g.pick_slot(ship, foe.hex, self.slot_ring(ship, foe))); g.bark(ship, 'hold')
        return True
    def update(self, ship, dt):
        g = self.g; f = self.f; diff = g.diff
        if not ship.alive: return
        self.pick_ammo(ship)
        if ship.captain.name in HOLIDAY_NAMES:                        # Father Time & Baby New Year hunt the human captains across the map
            ship.retarget -= dt
            if ship.retarget > 0: return
            ship.retarget = .6
            ships = [s for s in g.ships if s.alive and s is not ship and s.faction in g.human_f and g.hostile(s.faction, f)]
            tgts = ships or [t for t in g.towns if t.owner in g.human_f and g.hostile(t.owner, f)]
            if not tgts: return
            tgt = min(tgts, key=lambda x: (hdist(x.hex, ship.hex), x.hp))
            if hdist(ship.hex, tgt.hex) <= 1:
                if not ship.moving: ship.path = []
            elif not ship.path or hdist(ship.path[-1], tgt.hex) > 1:
                ship.mode = None; ship.atk = None; ship.order(g.pick_slot(ship, tgt.hex))
            return
        ship.think -= dt
        frac = ship.hp / ship.max_hp
        if frac < (.35, .25, .2)[diff] and ship.state != 'retreat':
            st = self.safe_town(ship)
            if st: ship.state = 'retreat'; ship.mode = None; ship.atk = None; ship.order(st.hex)
        if ship.state == 'retreat':                                   # STATE 3: retreat to the NEAREST own town
            st = self.safe_town(ship)
            if st is None: ship.state = 'seek'                        # no port left to run to: fight on
            elif ship.docked_town():
                ship.path = []
                if frac > .7: ship.state = 'seek'
            elif not ship.path: ship.order(st.hex)
            if ship.state == 'retreat': return
        if ship.mode == 'attack' and ship.atk is not None: return   # Ship.orders drives the attack (incl. mortar stand-off ring)
        if ship.mode is None and ship.state in ('seek', 'upgrade') and ship.think <= 0 and ship.find_target() is None:
            if self.respond(ship): ship.think = 1.2 * g.dp['react']; return
        pool = g.res[f]; want = None
        if g.time >= g.dp['upg']:
          for k in sorted(('cannons', 'hull', 'sails'), key=lambda k: getattr(ship, k)):   # STATE 4: spend on upgrades
            c = ship.cost(k)
            if c and pool['gold'] >= c[0] and pool['wood'] >= c[1]: want = k; break
        if want:
            if ship.docked_town():
                ship.buy(want); ship.path = []; return
            if ship.state != 'upgrade' and ship.think <= 0 and ship.find_target() is None:
                mine = [t for t in g.towns if t.owner == f]
                if mine:
                    t = min(mine, key=lambda t: (hdist(t.hex, ship.hex), t.id)); ship.state = 'upgrade'; ship.order(t.hex); ship.think = 1
                    return
        if ship.state == 'upgrade':
            if ship.path and want: return
            ship.state = 'seek'
        if ship.find_target() is not None:                            # STATE 2: engage
            ship.state = 'engage'; ship.path = []; return
        if ship.state == 'engage': ship.state = 'seek'; ship.think = 0
        if ship.mode is None and ship.state == 'seek' and (ship.think <= 0 or not ship.path):   # STATE 1: scavenge / seek
            if ship.kind == 'sloop' or not g.cfg.get('shipcls', 1):      # 0.16: a sloop goes to claim or raid a nearby convoy
                cvs = [c for c in g.ships if c.convoy and c.alive and hdist(c.hex, ship.hex) <= 10 and g.ship_foe(f, c)
                       and not any(x.faction == f and x is not ship and x.alive and x.mode == 'convoy' and x.atk is c for x in g.ships)]
                if cvs:
                    c = min(cvs, key=lambda c: (hdist(c.hex, ship.hex), c.sid))
                    ship.mode = 'convoy'; ship.atk = c; ship.retarget = 0; ship.target_town = None
                    ship.order(g.pick_slot(ship, c.hex, 1)); return
            ship.think = 1.6 * g.dp['react']
            gp = (.45, .7, .9)[diff]
            gs = [x for x in g.gifts if not x.taken and hdist(x.hex, ship.hex) <= 6]
            if gs and g.rng.random() < gp:
                x = min(gs, key=lambda x: (hdist(x.hex, ship.hex), x.id)); ship.target_town = None; ship.order(g.pick_slot(ship, x.hex)); return
            wr = [c for c, _ in g.grid.wreck_list if c not in g.grid.looted and hdist(c, ship.hex) <= 5]
            if wr and g.rng.random() < gp * .8:
                c = min(wr, key=lambda c: (hdist(c, ship.hex), c)); ship.target_town = None; ship.order(g.pick_slot(ship, c)); return
            ms = [m for m in g.missions if not m.done and m.kind in ('castaway', 'bottle') and hdist(m.hex, ship.hex) <= 8]
            if ms and g.rng.random() < (.45, .55, .7)[diff]:
                m = min(ms, key=lambda m: (hdist(m.hex, ship.hex), m.id)); ship.order(g.pick_slot(ship, m.hex)); ship.target_town = None; return
            claimed = {s.target_town for s in g.ships if s.faction == f and s is not ship and s.alive}
            cands = [t for t in g.towns if g.hostile(t.owner, f)]
            sts = [st for st in g.structs if g.hostile(st.owner, f) and not (st.kind == 'fort' and ship.max_hp < 90)]
            sup = sum(self.strength(x) for x in g.ships if x.alive and x.faction == f and x is not ship and hdist(x.hex, ship.hex) <= 3) * .5
            near = [s for s in g.ships if s.alive and not s.convoy and g.hostile(s.faction, f) and hdist(s.hex, ship.hex) <= 3 and self.strength(ship) + sup + 10 > self.strength(s)]
            if near and g.rng.random() < (.35, .5, .75)[diff]:
                e = min(near, key=lambda s: (s.hp, hdist(s.hex, ship.hex), s.sid))
                ship.order(e.hex); ship.target_town = None; return
            if cands or sts:
                cw = (10, 7, -2)[diff]                                # Easy spreads out, Hard concentrates fire
                def score(t):
                    if isinstance(t, Structure):                      # 0.15: forts / towers / harbours are fair game too
                        return hdist(t.hex, ship.hex) + t.hp / 60 + (-1 if t.owner == NEUTRAL else 1)
                    sc = hdist(t.hex, ship.hex) + t.hp / 70 + (0 if t.owner == NEUTRAL else 1)
                    if t in claimed: sc += cw
                    if t.kind == 'lair' and ship.cannons < 1: sc += 5
                    return sc
                tg = min(cands + sts, key=lambda t: (score(t), 0 if isinstance(t, Town) else 1, t.id))
                if ship.atk is not tg or not ship.path:
                    ship.target_town = tg if isinstance(tg, Town) else None
                    ship.mode = 'attack'; ship.atk = tg; ship.retarget = 0
                    ship.order(g.pick_slot(ship, tg.hex, 1 if isinstance(tg, Structure) else self.slot_ring(ship, tg))); g.bark(ship, 'move')


# ------------------------------------------------------------------ missions & fog
class Mission:
    def __init__(self, mid, kind, hx, rng=None, name=""):
        self.id = mid
        self.kind, self.hex, self.name = kind, hx, name
        self.pos = hex_center(hx); self.prog = 0.0; self.done = False
        self.known = set(); self.phase = rng.random() * 6.28 if rng else (mid * 1.7) % 6.28
        self.need = {'castaway': 3.5, 'bottle': 0.0, 'treasure': 4.5}[kind]
        self.cap = None; self.ship_name = None; self.big = False


GIFT_KINDS = ('gold', 'wood', 'upgrade', 'festive')
class Gift:
    def __init__(self, gid, hx, kind):
        self.id = gid; self.hex = hx; self.kind = kind; self.pos = hex_center(hx); self.taken = False; self.phase = (gid * 1.9) % 6.283

class TeamFog:
    """What one team knows: hexes it has explored, currently sees, ports it found, last-seen owners."""
    def __init__(self):
        self.expl = set(); self.vis = set(); self.known = set(); self.seen = {}; self.seen_st = {}
    def copy(self):
        f = TeamFog(); f.expl = set(self.expl); f.vis = set(self.vis); f.known = set(self.known); f.seen = dict(self.seen); f.seen_st = dict(self.seen_st); return f
    def merge(self, o):
        self.expl |= o.expl; self.known |= o.known; self.vis |= o.vis; self.seen.update(o.seen); self.seen_st.update(o.seen_st)


# ------------------------------------------------------------------ the world
class WorldBase:
    """Read-only rules helpers shared by the real World (server / local game) and the online ClientWorld mirror."""
    def hostile(self, a, b): return self.team.get(a, a) != self.team.get(b, b)
    def ship_foe(self, a, tgt):
        """0.16: can faction a's guns harm tgt? An escorted merchant convoy is immune to its escort's team."""
        if isinstance(tgt, Ship):
            if tgt.convoy: return tgt.escort is None or not self.same_team(tgt.escort, a)
            return self.hostile(a, tgt.faction)
        if isinstance(tgt, (Town, Structure)): return self.hostile(a, tgt.owner)
        return self.hostile(a, tgt)
    def same_team(self, a, b): return self.team.get(a, a) == self.team.get(b, b)
    def team_members(self, tid): return [f for f in self.factions if self.team[f] == tid]
    def win_need(self, tid): return (int(len(self.towns) * 100 * WIN_SHARE + 50) // 100) + len(self.team_members(tid)) - 1
    def team_name(self, tid):
        mem = self.team_members(tid)
        return FLEET[mem[0]] if len(mem) == 1 else " & ".join(FNAME[f] for f in mem) + " Alliance"
    def counts(self):
        c = {f: 0 for f in self.factions}; c[NEUTRAL] = 0
        for t in self.towns: c[t.owner] = c.get(t.owner, 0) + 1
        return c
    def team_tally(self, tid):
        c = self.counts(); return sum(c[f] for f in self.team_members(tid))
    def spawn_town(self, f):
        mine = [t for t in self.towns if t.owner == f] or [t for t in self.towns if t.owner != NEUTRAL and self.same_team(t.owner, f)]
        if not mine: return None                                      # no friendly harbour: callers must cope (no spawn from captured towns)
        orig = next(t for t in self.towns if t.kind == 'home' and t.orig_owner == f)
        return orig if orig.owner == f else min(mine, key=lambda t: hdist(t.hex, orig.hex))
    def town_at(self, h): return next((t for t in self.towns if t.hex == h), None)
    def town_can_upgrade(self, t):
        c = t.upgrade_cost(); p = self.res.get(t.owner)
        return bool(c and p and p['gold'] >= c[0] and p['wood'] >= c[1])
    def viewers(self, tid):
        fs = self.team_members(tid)
        vw = [(s.pos, s.hex, s.vision) for s in self.ships if s.faction in fs and s.alive]
        vw += [(t.pos, t.hex, 4 + (1 if t.tier >= 2 else 0)) for t in self.towns if t.owner in fs]
        vw += [(s.pos, s.hex, STRUCTS[s.kind]['vision']) for s in self.structs if s.owner in fs and STRUCTS[s.kind]['vision'] > 0]
        return vw
    def parley_dist(self, fa, fb):
        A = [x.hex for x in self.ships if x.alive and x.faction == fa] + [t.hex for t in self.towns if t.owner == fa]
        B = [x.hex for x in self.ships if x.alive and x.faction == fb] + [t.hex for t in self.towns if t.owner == fb]
        return min((hdist(a, b) for a in A for b in B), default=999)
    def parley_ok(self, fa, fb): return self.parley_dist(fa, fb) <= PARLEY_RANGE
    def mission_at(self, tid, w):
        fog = self.fogs.get(tid)
        for m in self.missions:
            if m.done or math.dist(m.pos, w) > 34: continue
            if m.kind == 'treasure':
                if tid in m.known: return m
            elif fog is not None and m.hex in fog.vis: return m
        return None


class World(WorldBase):
    def __init__(self, cfg, seed=None, scenario=None):
        c = dict(DEFAULT_CFG); c.update(cfg or {})
        self.scenario = scenario or None; self.chap = (scenario or {}).get('key', '')
        if scenario:
            for k in ('ai', 'diff', 'weather', 'wind', 'shipcls', 'ammo', 'chat', 'kraken'):
                if scenario.get(k) is not None: c[k] = scenario[k]
            if scenario.get('seed') is not None: seed = scenario['seed']
        self.cfg = c
        self.seed = seed if seed is not None else random.SystemRandom().randrange(1 << 30)
        self.rng = random.Random(self.seed)
        self.crng = random.Random(self.seed ^ 0x5f3a2b1c); self.convoy_t = CONVOY_FIRST
        nh = max(1, min(MAX_PLAYERS, c['humans'])); na = min(c['ai'], MAX_PLAYERS - nh)
        if nh == 1: na = max(1, na)
        na = max(0, na)
        self.diff = c['diff']; self.dp = DIFFS[self.diff]
        hum = HUM_ORDER[:nh]; pool = [f for f in AI_ORDER if f not in hum]; ais = pool[:na]
        self.factions = hum + ais; self.human_f = hum
        self.events = []; self._sid = 0; self._mid = 0
        self.art_seed = random.SystemRandom().randrange(1 << 30)   # terrain art only; never reveals the rules seed
        self.grid = HexGrid(); self.grid.generate(self.rng, self.factions); self.towns = self.grid.towns
        self.town_by_id = {t.id: t for t in self.towns}
        self.team = {f: f for f in self.factions}; self.team[NEUTRAL] = 99
        if nh >= 2 and c['allies']: self.set_team(hum)
        if na >= 2 and c['aiteam']: self.set_team(ais)
        easy = self.diff == 0
        self.res = {f: ({'gold': 120 if easy else 80, 'wood': 80 if easy else 50} if f in hum else {'gold': 80, 'wood': 50}) for f in self.factions}
        self.ais = {f: EnemyAI(self, f) for f in ais}
        for a in self.ais.values(): a.buy_t = self.dp['buy']
        self.stats = {'sunk': {f: 0 for f in self.factions}}
        self.ships = []; self.by_sid = {}; self._holiday_next = 0
        for f in self.factions:
            if f in hum and scenario and scenario.get('ships'):
                for i, kd in enumerate(list(scenario['ships'])): self.add_ship(Ship(self, f, i, kind=kd))
            else:
                for i in range(3 if f in hum else self.dp['ships']): self.add_ship(Ship(self, f, i))
        if scenario:
            for f in hum:
                if 'gold' in scenario: self.res[f]['gold'] = scenario['gold']
                if 'wood' in scenario: self.res[f]['wood'] = scenario['wood']
        self.storm_phase = self.rng.random() * TAU; self.wind_phase = self.rng.random() * TAU; self._light_k = -1
        self.structs = []; self.struct_by_id = {}; self._stid = 0; self.whirls = []; self.whirl_set = set()
        self.make_structures(); self.make_whirls()
        self._kraken_cands = []; self.krakens = []; self.make_krakens()
        self.caps = {}; self.dug = {}; self.rescues = {}; self.sunk_by = {}
        self.objectives = [dict(o, prog=0, done=False) for o in (scenario or {}).get('objectives', [])]
        self.story_done = set()
        self.projectiles = []; self.dom = {}; self.win_fs = []; self.rescued = 0
        self.time = 0.0; self.winner = None; self.fog_t = 0.0; self.fog_ver = 0; self.vis_ver = 0
        self.cutscene_at = float(c.get('cutscene_at', os.environ.get('BOOTY_CUTSCENE_AT', -1.0)))
        self.xmas_dur = float(c.get('cutscene_dur', os.environ.get('BOOTY_CUTSCENE_DUR', CUTSCENE_DUR)))
        self.cutscene_dur = self.xmas_dur; self.cutscene_t = None; self.cutscene_done = False; self.cutscene_kind = None
        self.angels_at = float(c.get('angels_at', os.environ.get('BOOTY_ANGELS_AT', -1.0)))
        self.angels_dur = float(c.get('angels_dur', os.environ.get('BOOTY_ANGELS_DUR', ANGELS_DUR)))
        self.angels_done = False
        self.pending = {}; self.out = {}; self.out_to = {}; self.break_t = {}; self.bark_cd = {}
        self.alert_cd = {}; self.alert_town = {}
        self.missions = []; self.make_missions()
        self.gifts = []; self._gid = 0; self.gift_t = 35.0; self.make_gifts()
        self.fogs = {}
        for f in self.human_f: self.fogs.setdefault(self.team[f], TeamFog())
        self.update_fog(silent=True)

    # ---- small helpers
    def new_sid(self): self._sid += 1; return self._sid
    def add_ship(self, s): self.ships.append(s); self.by_sid[s.sid] = s; return s

    # ---- 0.15: island structures, whirlpools, weather, wind
    def add_struct(self, hx, kind, owner=NEUTRAL):
        self._stid += 1; st = Structure(self, self._stid, hx, kind, owner); self.structs.append(st); self.struct_by_id[st.id] = st; return st
    def struct_at(self, h): return next((s for s in self.structs if s.hex == h), None)
    def make_structures(self):
        rng = self.rng
        isl = [h for h, v in self.grid.cells.items() if v == 'island' and any(self.grid.walkable(n) for n in nbrs(h)) and all(hdist(h, t.hex) >= 3 for t in self.towns)]
        rng.shuffle(isl); picked = []
        for kind, n in (('fort', 2), ('tower', 2), ('dock', 1)):
            for _ in range(n):
                gap = 5 if kind == 'fort' else 3; far = 4 if kind == 'fort' else 3
                h = next((x for x in isl if all(hdist(x, p) >= gap for p in picked) and (kind != 'fort' or all(hdist(x, t.hex) >= far for t in self.towns))), None)
                if h is not None: picked.append(h); self.add_struct(h, kind, NEUTRAL)
    def make_krakens(self):
        """0.16: when cfg['kraken'] is on, two krakens lurk in the sea hexes beside wrecks (deterministic, no RNG)."""
        self._kraken_cands = []; self.krakens = []
        if not self.cfg.get('kraken', 0): return
        cands = set()
        for c, _p in self.grid.wreck_list:
            for r in (1, 2):
                for h in self.grid.radius_cells(c, r):
                    if hdist(h, c) == r and self.grid.walkable(h): cands.add(h)
        self._kraken_cands = sorted(cands)
        n = len(self._kraken_cands)
        if not n: return
        for i in range(2):
            ci = (i * max(1, n // 2)) % n
            self.krakens.append({'id': i, 'hex': self._kraken_cands[ci], 'ci': ci, 'grab': None, 't': 0.0, 'cd': 0.0, 'active': True})
    def spawn_convoy(self):
        """0.16: every ~75 s a neutral merchant brig sails from one random town to another (own rng stream, deterministic)."""
        if sum(1 for s in self.ships if s.convoy and s.alive) >= MAX_CONVOYS: return
        towns = self.towns; n = len(towns)
        if n < 2: return
        a = int(self.crng.random() * n) % n
        b0 = int(self.crng.random() * (n - 1)) % (n - 1)
        b = b0 + 1 if b0 >= a else b0
        A = towns[a]; B = towns[b]
        starts = sorted(h for h in self.grid.radius_cells(A.hex, 1) if hdist(h, A.hex) == 1 and self.grid.walkable(h))
        if not starts: return
        sx = starts[int(self.crng.random() * len(starts)) % len(starts)]
        path = self.grid.astar(sx, B.hex)
        if not path: return
        s = Ship(self, NEUTRAL, 0, start_hex=sx, captain=CAPTAINS[0][0], name='Merchantman', kind='brig', convoy=True)
        s.path = path; s.moving = False; s.seg_t = 0.0; s.seg_from = s.pos
        s.escort = None; s.cv_dest = b; s.cv_pay = 0.0
        self.add_ship(s)
    def update_convoys(self, dt):
        self.convoy_t -= dt
        if self.convoy_t <= 0:
            self.convoy_t = CONVOY_EVERY
            self.spawn_convoy()
        for s in list(self.ships):
            if not s.convoy or not s.alive: continue
            if s.escort is None:
                for o in self.ships:
                    if o.alive and not o.convoy and hdist(o.hex, s.hex) <= 1:
                        s.escort = o.faction; break
            if s.escort is not None:
                pay = s.cv_pay + CONVOY_PAY * dt
                whole = int(pay)
                if whole > 0:
                    s.cv_pay = pay - whole
                    if s.escort in self.res: self.res[s.escort]['gold'] += whole
                else: s.cv_pay = pay
            if not s.path and 0 <= s.cv_dest < len(self.towns) and hdist(s.hex, self.towns[s.cv_dest].hex) <= 1:
                s.alive = False; s.sink_t = 0.0; s.respawn_t = 999.0

    def update_krakens(self, dt):
        if not self.cfg.get('kraken', 0): return
        for k in self.krakens:
            if not k['active']:
                k['cd'] -= dt
                if k['cd'] <= 0.0:
                    if self._kraken_cands:
                        k['ci'] = (k['ci'] + 1) % len(self._kraken_cands); k['hex'] = self._kraken_cands[k['ci']]
                    k['active'] = True; k['grab'] = None; k['t'] = 0.0
                    pos = hex_center(k['hex']); self.fx('kraken', pos, a='spawn'); self.snd('splash', pos, vol=.7)
                continue
            if k['grab'] is not None:
                ship = self.by_sid.get(k['grab'])
                if ship is None or not ship.alive:
                    k['grab'] = None; k['t'] = 0.0; continue
                k['t'] -= dt
                dmg = KRAKEN_DPS * dt
                if ship.hp - dmg <= 0.0: ship.take_hit(ship.hp * 2.0 + 5.0, None, None)
                else: ship.hp -= dmg
                if k['t'] <= 0.0 or not ship.alive:
                    if ship.alive: ship.hold_t = 0.0
                    k['grab'] = None; k['active'] = False; k['cd'] = KRAKEN_RESPAWN; k['t'] = 0.0
                    pos = hex_center(k['hex']); self.fx('kraken', pos, a='release'); self.snd('splash', pos, vol=.6)
                continue
            for s in self.ships:
                if s.alive and not s.convoy and s.hold_t <= 0.0 and hdist(s.hex, k['hex']) <= 1:
                    k['grab'] = s.sid; k['t'] = KRAKEN_GRAB_SEC; s.hold_t = KRAKEN_GRAB_SEC
                    pos = hex_center(k['hex']); self.fx('kraken', pos, a='grab'); self.snd('creak', pos, vol=.7)
                    self.log("%s is caught in a kraken's grip!" % s.name, (150, 240, 180), team=self.team[s.faction])
                    break
    def make_whirls(self):
        rng = self.rng
        sea = [h for h, v in self.grid.cells.items() if v == 'sea' and all(hdist(h, t.hex) >= 3 for t in self.towns)]
        rng.shuffle(sea); self.whirls = []
        for h in sea:
            if len(self.whirls) >= 10: break
            if all(hdist(h, p) >= 6 for p in self.whirls): self.whirls.append(h)
        self.whirl_set = set(self.whirls)
    def storm_cells(self):
        if not self.cfg.get('weather', 0): return []
        out = []; sx = WORLD_W + 2 * STORM_R; sy = WORLD_H + 2 * STORM_R
        for i in range(STORM_N):
            vx = (22 + 5 * i) * (1 if i % 2 == 0 else -1); vy = 10 + 4 * i
            x = ((self.storm_phase * 53 + i * sx / STORM_N + self.time * vx + STORM_R) % sx) - STORM_R
            y = ((self.storm_phase * 37 + i * sy / (STORM_N + 1) + self.time * vy + STORM_R) % sy) - STORM_R
            out.append((x, y, STORM_R))
        return out
    def in_storm(self, pos):
        if not self.cfg.get('weather', 0): return False
        for x, y, r in self.storm_cells():
            if (pos[0] - x) ** 2 + (pos[1] - y) ** 2 < r * r: return True
        return False
    def wind_angle(self): return (self.wind_phase + self.time * WIND_TURN) % TAU
    def wind_factor(self, dx, dy):
        """1 +- WIND_BONUS depending on how a ship's movement (dx, dy) aligns with the trade wind."""
        if not self.cfg.get('wind', 0): return 1.0
        d = math.hypot(dx, dy)
        if d < 1e-9: return 1.0
        a = self.wind_angle(); c = (dx * math.cos(a) + dy * math.sin(a)) / d
        return 1.0 + WIND_BONUS * clamp(c * 1.6, -1.0, 1.0)
    def env_speed(self, ship):
        k = WHIRL_SLOW if ship.hex in self.whirl_set else 1.0
        if self.cfg.get('weather', 0) and self.in_storm(ship.pos): k *= STORM_SLOW
        return k
    def build_struct(self, f, kind, hx):
        if kind not in STRUCTS or hx not in self.grid.cells or self.grid.cells[hx] != 'island': return False
        if self.struct_at(hx) is not None: return False
        if not any(s.alive and s.faction == f and hdist(s.hex, hx) <= 1 for s in self.ships): return False
        cost = STRUCTS[kind]['cost']; p = self.res[f]
        if p['gold'] < cost[0] or p['wood'] < cost[1]: return False
        p['gold'] -= cost[0]; p['wood'] -= cost[1]
        st = self.add_struct(hx, kind, f)
        self.snd('hammer', st.pos); self.snd('capture', st.pos, vol=.6); self.fx('capture', st.pos, faction=f)
        self.floaty(st.pos, "%s BUILT!" % st.name.upper(), FCOL[f])
        self.log("%s built the %s" % (self.team_name(self.team[f]), st.name), FCOL[f], team=self.team[f], pos=st.pos)
        return True
    def capture_struct(self, st, faction):
        st.owner = faction; st.hp = st.max_hp * .5; st.cd = 1.0
        self.snd('capture', st.pos); self.fx('shake', st.pos, amt=14); self.fx('capture', st.pos, faction=faction)
        self.floaty(st.pos, "CAPTURED!", FCOL[faction])
        self.log("%s captured the %s" % (FNAME[faction], st.name.lower()), FCOL[faction], pos=st.pos)
        near = [s for s in self.ships if s.alive and s.faction == faction and hdist(s.hex, st.hex) <= 2]
        if near: self.bark(self.rng.choice(near), 'capture', True)
    def struct_alert(self, st):
        if st.owner == NEUTRAL: return
        tid = self.team.get(st.owner); key = 1000 + st.id
        if self.time < self.alert_town.get(key, 0.0): return
        if self.time < self.alert_cd.get(tid, 0.0): return
        self.alert_town[key] = self.time + 8.0
        self.alert(tid, st.pos, 'town', "Your %s is under attack!" % st.name.lower(), FCOL[st.owner])
    def struct_salvo(self, st, target):
        cfg = STRUCTS[st.kind]
        for i in range(cfg['balls']):
            off = (self.rng.uniform(-12, 12), self.rng.uniform(-12, 12))
            self.projectiles.append(Projectile(self, st, (st.pos[0] + off[0], st.pos[1] + off[1]), target, cfg['dmg'], st.owner, i * .12, self.rng.random() < .22))
    def fx(self, kind, pos=None, **kw):
        kw['k'] = kind; kw['pos'] = pos; self.events.append(kw)
        if len(self.events) > 6000: del self.events[:3000]
    def snd(self, name, pos=None, vol=1.0, team=None): self.fx('snd', pos, n=name, vol=vol, team=team)
    def is_human_fleet(self, f): return f in self.human_f and f not in self.ais
    def is_human_team(self, tid): return any(self.is_human_fleet(f) for f in self.team_members(tid))
    def alert(self, tid, pos, a, text, col, urgent=False):
        """A UI alert for one human team. Rate limited to one per second per team; sunk/map bypass the limit."""
        if tid not in self.fogs: return
        if not urgent and self.time < self.alert_cd.get(tid, 0.0): return
        self.alert_cd[tid] = self.time + 1.0
        self.fx('alert', pos, a=a, text=text, col=col, team=tid)
    def town_alert(self, t):
        if t.owner == NEUTRAL: return
        tid = self.team.get(t.owner, t.owner)
        if not self.is_human_team(tid): return
        if self.time < self.alert_town.get(t.id, 0.0): return
        if self.time < self.alert_cd.get(tid, 0.0): return
        self.alert_town[t.id] = self.time + 8.0
        self.alert(tid, t.pos, 'town', "%s is under attack!" % t.name, FCOL[t.owner])
    def log(self, text, col=(255, 255, 255), team=None, pos=None): self.fx('log', pos, text=text, col=col, team=team)
    @property
    def n_towns(self): return len(self.towns)
    def floaty(self, pos, text, col, small=False): self.fx('floaty', pos, text=text, col=col, small=small)
    def pop_events(self):
        ev = self.events; self.events = []; return ev

    def set_team(self, fs):
        t = min(self.team[f] for f in fs)
        for f in fs: self.team[f] = t
    def ships_of(self, f, sids):
        return [self.by_sid[i] for i in sids if i in self.by_sid and self.by_sid[i].faction == f]

    def pick_slot(self, ship, target_hex, ring=1):
        if ring > 1: opts = [h for h in self.grid.radius_cells(target_hex, ring) if 2 <= hdist(h, target_hex) <= ring and self.grid.walkable(h)]
        else: opts = [h for h in nbrs(target_hex) if self.grid.walkable(h)]
        if not opts and ring > 1: opts = [h for h in nbrs(target_hex) if self.grid.walkable(h)]
        if not opts: return target_hex
        def cost(h):
            c = hdist(ship.hex, h) + (max(0, ring - hdist(h, target_hex)) if ring > 1 else 0)
            for s in self.ships:
                if s is not ship and s.alive and s.faction == ship.faction and (s.hex == h or (s.path and s.path[-1] == h)): c += 3
            return c
        return min(opts, key=cost)

    # ---- combat helpers
    def salvo(self, ship, target):
        if self.rng.random() < (.1 if ship.faction in self.ais else .07): self.bark(ship, 'attack')
        d = ship.dim()
        a = math.atan2(target.pos[1] - ship.pos[1], target.pos[0] - ship.pos[0])
        side = 1 if math.sin(a - ship.heading) > 0 else -1
        ca, sa = math.cos(ship.heading), math.sin(ship.heading)
        firework = ship.holiday
        ammo = 'round' if (firework or not self.cfg.get('ammo', 1) or ship.ammo not in AMMO) else ship.ammo
        for i in range(d.ports):
            lx, ly = d.port_local(i, side)
            pw = (ship.pos[0] + lx * ca - ly * sa, ship.pos[1] + lx * sa + ly * ca)
            delay = i * (.22 if ammo == 'mortar' else .06 if ammo == 'grape' else .09)
            miss = self.rng.random() < (.05 if ammo == 'grape' else .1 if ammo == 'mortar' else .14)
            self.projectiles.append(Projectile(self, ship, pw, target, ship.ball_dmg, ship.faction, delay, miss, firework=firework, ammo=ammo))
    def town_salvo(self, town, target):
        for i in range(town.balls):
            off = (self.rng.uniform(-12, 12), self.rng.uniform(-12, 12))
            self.projectiles.append(Projectile(self, town, (town.pos[0] + off[0], town.pos[1] + off[1]), target, town.ball_dmg, town.owner, i * .12, self.rng.random() < .22))

    def capture(self, town, faction):
        town.owner = faction; town.tier = 0; town.hp = town.max_hp * .5
        self.snd('capture', town.pos); self.fx('shake', town.pos, amt=16)
        near = [s for s in self.ships if s.alive and s.faction == faction and hdist(s.hex, town.hex) <= 2]
        if near: self.bark(self.rng.choice(near), 'capture', True)
        self.floaty(town.pos, "CAPTURED!", FCOL[faction])
        self.fx('capture', town.pos, faction=faction)
        self.log("%s captured %s" % (FNAME[faction], town.name), FCOL[faction], pos=town.pos)
        tk = self.team.get(faction)
        if tk is not None: self.caps[tk] = self.caps.get(tk, 0) + 1

    def commission(self, f, town=None, kind='brig'):
        if kind not in CLASSES or not self.cfg.get('shipcls', 1): kind = 'brig'
        mine = [s for s in self.ships if s.faction == f]
        if len(mine) >= (self.dp['maxships'] if f in self.ais else MAX_SHIPS): return False
        if town is None and self.spawn_town(f) is None: return False  # no friendly port to launch from
        p = self.res[f]; cost = CLASSES[kind]['cost']
        if p['gold'] < cost[0] or p['wood'] < cost[1]: return False
        p['gold'] -= cost[0]; p['wood'] -= cost[1]
        used = {s.idx for s in mine}; idx = next(i for i in range(MAX_SHIPS) if i not in used)
        s = self.add_ship(Ship(self, f, idx, town, kind=kind)); self.snd('hammer', s.pos)
        self.floaty(s.pos, "New %s!" % CLASSES[kind]['name'], FCOL[f])
        if f not in self.ais: self.log("%s (%s) joins the %s fleet" % (s.name, CLASSES[kind]['name'], FNAME[f]), FCOL[f], team=self.team[f])
        return True

    def upgrade_town(self, t):
        if not self.town_can_upgrade(t): return False
        c = t.upgrade_cost(); p = self.res[t.owner]; p['gold'] -= c[0]; p['wood'] -= c[1]
        t.tier += 1; t.hp = min(t.max_hp, t.hp + t.base_hp * .35)
        self.snd('upgrade', t.pos); self.floaty(t.pos, "FORTIFIED! T%d" % t.tier, (255, 230, 120))
        self.fx('spark', t.pos, n=24, col=(255, 220, 100))
        if t.owner not in self.ais: self.log("%s fortified to tier %d" % (t.name, t.tier), (255, 225, 120), team=self.team[t.owner])
        return True

    # ---- captains speak
    # Captains only speak up for the big moments. Everything else (orders, selecting a ship, small hits, upgrades, loot...) stays quiet.
    BARK_OWN = ('sink', 'kill', 'low', 'capture', 'treasure', 'rescue', 'map', 'discover')
    BARK_RIVAL = ('sink', 'kill', 'capture')
    BARK_URGENT = ('sink', 'low', 'capture', 'treasure', 'rescue')
    BARK_QUIET = ('sink', 'low', 'capture', 'treasure', 'rescue', 'kill')            # chat=0: urgent lines only
    BARK_CHAT = ('move', 'attack', 'hold', 'hit', 'low', 'upgrade', 'loot', 'discover', 'sink', 'kill', 'idle', 'capture', 'map', 'treasure', 'rescue')
    def bark(self, ship, ev, prio=False):
        """A captain says a line. Rationed: event filter by chat cfg, one voice at a time per team, gaps between lines."""
        cap = ship.captain; chat = self.cfg.get('chat', 1)
        allowed = self.BARK_QUIET if chat == 0 else (self.BARK_CHAT if chat >= 2 else (self.BARK_RIVAL if ship.faction in self.ais else self.BARK_OWN))
        if ev not in allowed: return
        teams = sorted({self.team[f] for f in self.human_f if ship.hex in self.fogs[self.team[f]].vis or self.same_team(f, ship.faction)})
        teams = [t for t in teams if self.time >= self.bark_cd.get(t, 0.0)]            # nobody is already being spoken to
        if not teams: return
        if ev != 'sink' and self.time < ship.bark_t: return                            # this captain spoke recently
        lines = HOLIDAY_LINES.get(cap.name, {}).get(ev) or LINES[cap.arch].get(ev)
        if not lines: return
        text = self.rng.choice(lines)
        ship.bark_t = self.time + (12 if chat >= 2 else 30); ship.say = [text, 3.4]
        for t in teams: self.bark_cd[t] = self.time + ((4.0 if ev in self.BARK_URGENT else 8.0) if chat >= 2 else (8.0 if ev in self.BARK_URGENT else 18.0))
        self.fx('bark', ship.pos, sid=ship.sid, text=text, teams=teams)

    # ---- fog of war (one TeamFog per human team; allies share sight)
    def update_fog(self, silent=False):
        changed = False
        for tid, fog in self.fogs.items():
            vis = set()
            for pos, hx, r in self.viewers(tid): vis.update(self.grid.radius_cells(hx, r))
            if vis != fog.vis: changed = True
            fog.vis = vis; fog.expl |= vis
            for t in self.towns:
                if t.hex in vis:
                    if fog.seen.get(t.id) != t.owner: changed = True
                    fog.seen[t.id] = t.owner
                    if t.id not in fog.known:
                        fog.known.add(t.id); changed = True
                        if not silent: self.discovered(t, tid)
            for st in self.structs:
                if st.hex in vis and fog.seen_st.get(st.id) != st.owner: fog.seen_st[st.id] = st.owner; changed = True
        self.fog_ver += 1
        if changed: self.vis_ver += 1
    def discovered(self, t, tid):
        mine = self.team.get(t.orig_owner) == tid
        kind = {'home': 'Home port' if mine else 'Rival stronghold', 'port': 'Trading port', 'lair': 'Pirate lair'}[t.kind]
        self.log("Discovered %s: %s" % (kind, t.name), (255, 235, 150), team=tid); self.floaty(t.pos, "DISCOVERED!", (255, 235, 150))
        self.fx('discover', t.pos, team=tid)
        near = sorted([x for x in self.ships if x.alive and self.team[x.faction] == tid], key=lambda x: hdist(x.hex, t.hex))
        if near: self.bark(near[0], 'discover', True)

    # ---- Right of Parley (alliances between human captains; any number of humans)
    def cmd_parley(self, f, target=None):
        if self.winner is not None: return
        tid = self.team[f]
        cands = [h for h in self.human_f if h != f and h not in self.ais and self.hostile(f, h)]
        if not cands:
            self.log("There is no other human captain to parley with" if len([h for h in self.human_f if h not in self.ais]) < 2 else "You are already allied with every other captain", (255, 200, 140), team=tid); return
        if target not in cands:
            near = [h for h in cands if self.parley_ok(f, h)]
            if not near:
                self.snd('error', team=tid); self.log("Sail within %d hexes of another human captain to parley" % PARLEY_RANGE, (255, 180, 120), team=tid); return
            target = min(near, key=lambda h: self.parley_dist(f, h))
        if target in self.pending or self.out.get(f, 0) > 0: self.log("Already hailing...", (255, 200, 140), team=tid); return
        if not self.parley_ok(f, target):
            self.snd('error', team=tid); self.log("Sail within %d hexes of the %s captain to parley" % (PARLEY_RANGE, FNAME[target]), (255, 180, 120), team=tid); return
        self.pending[target] = {'frm': f, 't': 20.0}; self.out[f] = 20.0; self.out_to[f] = target
        both = [tid, self.team[target]]
        self.snd('horn', team=both)
        self.log("Hailing the %s captain: Right of Parley!" % FNAME[target], (200, 230, 255), team=tid)
        self.log("The %s captain hails you: Right of Parley!" % FNAME[f], (200, 230, 255), team=self.team[target])
    def cmd_parley_answer(self, f, accept):
        p = self.pending.pop(f, None)
        if not p: return
        frm = p['frm']; self.out.pop(frm, None); self.out_to.pop(frm, None)
        if accept: self.ally(frm, f)
        else:
            self.snd('error', team=[self.team[frm], self.team[f]])
            self.log("The %s captain declined the parley" % FNAME[f], (255, 180, 120), team=self.team[frm])
            self.log("You declined the parley", (200, 200, 210), team=self.team[f])
    def cmd_break(self, f):
        if not any(h != f and self.same_team(f, h) for h in self.human_f): return
        if self.break_t.get(f, 0) > 0: self.break_alliance(f)
        else: self.break_t[f] = 3.0; self.log("Press again to LEAVE the alliance", (255, 200, 140), team=self.team[f]); self.snd('error', team=self.team[f])
    def ally(self, fa, fb):
        ta, tb = self.team[fa], self.team[fb]
        if ta == tb: return
        new, old = min(ta, tb), max(ta, tb)
        for f in self.factions:
            if self.team[f] in (ta, tb): self.team[f] = new
        self.fogs[new].merge(self.fogs.pop(old))
        for m in self.missions:
            if ta in m.known or tb in m.known: m.known.discard(old); m.known.add(new)
        self.dom = {}
        self.fx('ally', None, new=new, old=old)
        self.snd('capture'); self.snd('horn')
        self.log("%s and %s are now ALLIES - shared sight and shared victory!" % (FNAME[fa], FNAME[fb]), (170, 255, 190))
        self.update_fog(); self.fog_t = 0
    def break_alliance(self, f):
        """Captain f leaves its alliance; everyone else stays allied."""
        old = self.team[f]; rest = [m for m in self.team_members(old) if m != f]
        if not rest: return
        new_rest = min(rest); base = self.fogs.pop(old)
        for m_ in rest: self.team[m_] = new_rest
        self.team[f] = f
        self.fogs[new_rest] = base; self.fogs[f] = base.copy()
        for m in self.missions:
            if old in m.known: m.known.discard(old); m.known.update((new_rest, f))
        self.dom = {}; self.break_t.pop(f, None)
        self.fx('break', None, old=old, teams=[new_rest, f])
        self.snd('horn'); self.log("The %s captain left the alliance!" % FNAME[f], (255, 150, 130))
        self.update_fog(); self.fog_t = 0

    # ---- missions: messages in bottles, treasure maps, castaways
    def make_missions(self):
        self.missions = []; g = self.grid; rng = self.rng
        homes = [t.hex for t in self.towns if t.kind == 'home']; used = [t.hex for t in self.towns]
        sea = [h for h, v in g.cells.items() if v == 'sea']
        isl = [h for h, v in g.cells.items() if v == 'island' and any(g.walkable(n) for n in nbrs(h))]
        def pick(pool, d):
            rng.shuffle(pool)
            for h in pool:
                if all(hdist(h, x) >= d for x in used) and all(hdist(h, x) >= 8 for x in homes): used.append(h); return h
            return None
        def mk(kind, h, name=""):
            self._mid += 1; m = Mission(self._mid, kind, h, rng, name); return m
        names = ["Captain Flint's Hoard", "The Drowned Chest", "Siren's Gold", "Forgotten Vault", "The Gilded Skull", "Corsair's Cache"]
        for i in range(6):
            h = pick(isl, 5)
            if h: m = mk('treasure', h, names[i]); m.big = (i == 0); self.missions.append(m)
        for i in range(4):
            h = pick(sea, 6)
            if h: m = mk('castaway', h, "Castaways"); m.cap = RESCUED[(i + rng.randint(0, 5)) % 6]; m.ship_name = RESCUED_SHIPS[i % 6]; self.missions.append(m)
        for i in range(8):
            h = pick(sea, 4)
            if h: self.missions.append(mk('bottle', h, "Message in a bottle"))
    # ---- New Year gifts (collect by sailing next to them; midnight fireworks drop new ones during the match)
    def make_gifts(self):
        g = self.grid; rng = self.rng
        start = next(n for n in nbrs(self.towns[0].hex) if g.walkable(n))
        sea = [h for h in g.flood(start) if g.walkable(h)]
        used = [t.hex for t in self.towns] + [m.hex for m in self.missions] + [c for c, _ in g.wreck_list] + [s.hex for s in self.ships]
        rng.shuffle(sea)
        target = min(14, 6 + len(self.factions))
        for h in sea:
            if len(self.gifts) >= target: break
            if all(hdist(h, x) >= 4 for x in used) and all(hdist(h, t.hex) >= 3 for t in self.towns):
                self.gifts.append(Gift(self._gid, h, GIFT_KINDS[self._gid % len(GIFT_KINDS)])); self._gid += 1; used.append(h)

    def update_gifts(self, dt):
        for g in self.gifts:
            if g.taken: continue
            near = [x for x in self.ships if x.alive and not x.convoy and hdist(x.hex, g.hex) <= 1]
            if near: self.take_gift(g, min(near, key=lambda x: (hdist(x.hex, g.hex), x.hp)))
        self.gift_t -= dt
        if self.gift_t <= 0: self.gift_t = 45.0; self.drop_gift()

    def take_gift(self, g, ship):
        g.taken = True; f = ship.faction; tid = self.team[f]; p = self.res[f]
        if g.kind == 'gold':
            amt = self.rng.randint(130, 200); p['gold'] += amt; msg = "New Year gift! +%dg" % amt; col = (255, 225, 120)
        elif g.kind == 'wood':
            amt = self.rng.randint(80, 120); p['wood'] += amt; msg = "New Year gift! +%dw" % amt; col = (225, 200, 140)
        elif g.kind == 'upgrade':
            tracks = [k for k in ('sails', 'cannons', 'hull') if getattr(ship, k) < MAX_TIER]
            if tracks:
                k = self.rng.choice(tracks); setattr(ship, k, getattr(ship, k) + 1)
                if k == 'hull': ship.hp += 40
                msg = "New Year gift! Free %s upgrade" % k; col = (190, 230, 255)
            else:
                p['gold'] += 100; msg = "New Year gift! +100g"; col = (255, 225, 120)
        else:
            for x in self.ships:
                if x.faction == f and x.alive: x.hp = min(x.max_hp, x.hp + x.max_hp * .5)
            p['gold'] += 40; p['wood'] += 40; msg = "New Year gift! Fleet patched up, +40g +40w"; col = (170, 255, 190)
        self.snd('jingle', g.pos); self.fx('gift', g.pos, faction=f); self.floaty(g.pos, "PRESENT!", col)
        if f not in self.ais: self.log("%s opened a present: %s" % (ship.name, msg), col, team=tid)

    def drop_gift(self):
        live = [g for g in self.gifts if not g.taken]
        if len(live) >= 24: return
        ships = [s for s in self.ships if s.alive and not s.convoy]; rng = self.rng; g = self.grid
        for _ in range(40):
            if not ships: return
            s = rng.choice(ships)
            cands = [h for h in g.radius_cells(s.hex, 6) if g.walkable(h) and 2 <= hdist(h, s.hex) <= 6
                     and not any(x.hex == h for x in live) and not any(m.hex == h and not m.done for m in self.missions)
                     and not any(t.hex == h for t in self.towns)]
            if not cands: continue
            gift = Gift(self._gid, rng.choice(cands), GIFT_KINDS[self._gid % len(GIFT_KINDS)]); self._gid += 1
            self.gifts.append(gift); live.append(gift)
            self.snd('jingle', gift.pos); self.fx('fireworks', gift.pos, n=22); self.floaty(gift.pos, "Happy New Year!", (255, 235, 150))
            if s.faction not in self.ais: self.log("Midnight fireworks dropped a New Year gift near the %s!" % s.name, (255, 235, 150), team=self.team[s.faction])
            return

    def give_map(self, faction, src):
        tid = self.team[faction]
        cand = [m for m in self.missions if m.kind == 'treasure' and not m.done and tid not in m.known]
        if not cand:
            self.res[faction]['gold'] += 40; self.log("A faded map - but you already know every hoard. +40 gold", (255, 225, 120), team=tid); return False
        m = self.rng.choice(cand); m.known.add(tid)
        self.alert(tid, m.pos, 'map', "Treasure map: %s" % m.name, (255, 225, 120), True)
        self.log("Treasure map from %s! Right-click the red X to dig it up" % src, (255, 225, 120), team=tid)
        self.floaty(m.pos, "TREASURE!", (255, 225, 120)); self.snd('discover'); return True
    def update_missions(self, dt):
        for m in self.missions:
            if m.done: continue
            near = [x for x in self.ships if x.alive and not x.convoy and hdist(x.hex, m.hex) <= 1]
            if not near: m.prog = max(0.0, m.prog - dt); continue
            teams = {self.team[x.faction] for x in near}
            if len(teams) > 1: continue
            tid = next(iter(teams))
            if m.kind == 'treasure' and tid not in m.known: continue
            m.prog += dt
            if m.prog >= m.need: self.complete_mission(m, min(near, key=lambda x: hdist(x.hex, m.hex)))
    def complete_mission(self, m, ship):
        m.done = True; f = ship.faction; tid = self.team[f]; p = self.res[f]; human = f not in self.ais; rng = self.rng
        self.fx('mission_done', m.pos)
        if m.kind == 'bottle':
            self.snd('coin', m.pos); p['gold'] += 15
            if human: self.give_map(f, "a message in a bottle"); self.bark(ship, 'map', True)
            else: p['gold'] += 25
        elif m.kind == 'treasure':
            self.dug[tid] = self.dug.get(tid, 0) + 1
            g = 260 if m.big else rng.randint(120, 200); w = 120 if m.big else rng.randint(60, 100)
            p['gold'] += g; p['wood'] += w; self.fx('shake', m.pos, amt=10); self.snd('upgrade', m.pos)
            msg = "%s unearthed %s: +%dg +%dw" % (ship.name, m.name, g, w)
            if m.big:
                tracks = [k for k in ('sails', 'cannons', 'hull') if getattr(ship, k) < MAX_TIER]
                if tracks: k = rng.choice(tracks); setattr(ship, k, getattr(ship, k) + 1); msg += "  and a free %s upgrade!" % k
            self.log(msg, (255, 225, 120), team=tid); self.floaty(m.pos, "+%dg" % g, (255, 225, 120)); self.bark(ship, 'treasure', True)
        elif m.kind == 'castaway':
            mine = [x for x in self.ships if x.faction == f]
            cap_lim = self.dp['maxships'] + 1 if f in self.ais else MAX_SHIPS
            if len(mine) >= cap_lim:
                p['gold'] += 80; self.log("Castaways paid 80 gold for passage (your fleet is full)", (255, 225, 120), team=tid)
            else:
                used_i = {x.idx for x in mine}; idx = next((i for i in range(MAX_SHIPS + 1) if i not in used_i), len(mine))
                ns = self.add_ship(Ship(self, f, idx, None, start_hex=m.hex, captain=m.cap, name=m.ship_name))
                tr = rng.choice(('sails', 'cannons', 'hull')); setattr(ns, tr, 1); ns.hp = ns.max_hp
                self.rescued += 1; self.rescues[tid] = self.rescues.get(tid, 0) + 1; self.snd('hammer', m.pos); self.snd('capture', m.pos)
                self.log("Rescued! Captain %s and the %s join your fleet" % (m.cap.name, m.ship_name), FCOL[f], team=tid)
                self.floaty(m.pos, "RESCUED!", FCOL[f]); self.bark(ship, 'rescue', True); ns.bark_t = 0; self.bark(ns, 'idle', True)

    # ---- the tick
    def update(self, dt):
        if self.cutscene_t is not None:                               # a cut scene: pause the match for everyone
            self.cutscene_t += dt
            if self.cutscene_t >= self.cutscene_dur: self.end_cutscene()
            return
        self.time += dt
        if not self.angels_done and self.angels_at >= 0 and self.angels_dur > 0 and self.time >= self.angels_at and self.winner is None:
            self.angels_done = True; self.cutscene_kind = 'angels'; self.cutscene_dur = self.angels_dur; self.cutscene_t = 0.0
            self.snd('jingle', vol=.9); self.fx('cut_start', dur=self.cutscene_dur, ckind='angels')
            return
        if not self.cutscene_done and self.cutscene_at >= 0 and self.xmas_dur > 0 and self.time >= self.cutscene_at and self.winner is None:
            self.cutscene_done = True; self.cutscene_kind = 'xmas'; self.cutscene_dur = self.xmas_dur; self.cutscene_t = 0.0
            self.snd('jingle', vol=.9); self.fx('cut_start', dur=self.cutscene_dur, ckind='xmas')
            return
        for k in list(self.pending):
            self.pending[k]['t'] -= dt
            if self.pending[k]['t'] <= 0: self.cmd_parley_answer(k, False)
        for d in (self.out, self.break_t):
            for k in list(d):
                d[k] -= dt
                if d[k] <= 0: del d[k]
        for k in list(self.out_to):
            if k not in self.out: del self.out_to[k]
        if self.winner is not None: return
        self.fog_t -= dt
        if self.fog_t <= 0: self.fog_t = .2; self.update_fog()
        for a in self.ais.values(): a.tick(dt)
        self.update_convoys(dt)
        for x in list(self.ships):
            if x.faction in self.ais: self.ais[x.faction].update(x, dt)
            x.update(dt)
        self.update_krakens(dt)
        for t in self.towns:
            t.flash = max(0, t.flash - dt); t.under_fire = max(0, t.under_fire - dt)
            t.cd -= dt
            foes = [x for x in self.ships if x.alive and not x.convoy and self.hostile(x.faction, t.owner) and hdist(x.hex, t.hex) <= t.range]
            if t.cd <= 0 and foes:
                t.cd = 2.0; self.town_salvo(t, min(foes, key=lambda x: (hdist(x.hex, t.hex), x.hp)))
            if t.under_fire <= 0 and t.hp < t.max_hp: t.hp = min(t.max_hp, t.hp + (4 if t.owner != NEUTRAL else 2) * dt)
            if t.owner != NEUTRAL:
                t.income_t += dt
                if t.income_t >= INCOME_EVERY:
                    t.income_t = 0; g, w = t.income()
                    if t.owner in self.ais: g, w = int(g * self.dp['income']), int(w * self.dp['income'])
                    self.res[t.owner]['gold'] += g; self.res[t.owner]['wood'] += w
                    if t.owner in self.human_f: self.floaty(t.pos, "+%dg +%dw" % (g, w), (255, 228, 120))
        for st in self.structs:
            st.flash = max(0, st.flash - dt); st.under_fire = max(0, st.under_fire - dt)
            if st.hp < st.max_hp and st.under_fire <= 0: st.hp = min(st.max_hp, st.hp + 2 * dt)
            if st.range <= 0: continue
            st.cd -= dt
            if st.cd <= 0:
                foes = [x for x in self.ships if x.alive and not x.convoy and self.hostile(x.faction, st.owner) and hdist(x.hex, st.hex) <= st.range]
                if foes: st.cd = STRUCTS[st.kind]['reload']; self.struct_salvo(st, min(foes, key=lambda x: (hdist(x.hex, st.hex), x.hp)))
        if self.cfg.get('weather', 0):                                # deterministic lightning somewhere in a storm cell every ~3.2 s
            lk = int(self.time / 3.2)
            if lk != self._light_k:
                self._light_k = lk; cells_ = self.storm_cells()
                if cells_:
                    cx, cy, rr = cells_[lk % len(cells_)]
                    la = (lk * 2.399) % TAU; ld = rr * (.2 + .5 * ((lk * .618) % 1))
                    lp = (cx + math.cos(la) * ld, cy + math.sin(la) * ld)
                    self.fx('lightning', lp); self.snd('thunder', lp, vol=.75)
        for p in self.projectiles: p.update(dt, self)
        self.projectiles = [p for p in self.projectiles if not p.done]
        self.update_missions(dt)
        self.update_gifts(dt)
        if self.scenario is not None:
            self.update_scenario(dt); return
        c = self.counts()
        for tid in sorted({self.team[f] for f in self.factions}):
            mem = self.team_members(tid); n = sum(c[f] for f in mem)
            if n >= self.win_need(tid):
                if tid not in self.dom:
                    self.dom[tid] = 0.0; self.log("%s holds %d towns - %ds to domination!" % (self.team_name(tid), n, HOLD), FCOL[tid]); self.snd('horn')
                self.dom[tid] += dt
                if self.dom[tid] >= HOLD:
                    self.winner = tid; self.win_fs = mem
                    self.snd('victory' if any(f in self.human_f for f in mem) else 'defeat'); self.fx('won', None, team=tid)
            elif tid in self.dom:
                self.log("%s lost its grip - domination broken!" % self.team_name(tid), FCOL[tid]); del self.dom[tid]

    # ---- 0.15 scenario / campaign engine (objectives + story lines + victory / defeat)
    def update_scenario(self, dt):
        tid = self.team[self.human_f[0]]; sc = self.scenario
        fog = self.fogs.get(tid); mem = self.team_members(tid)
        homes = [t for t in self.towns if t.kind == 'home' and t.orig_owner in self.human_f]
        all_ok = True
        for o in self.objectives:
            typ = o['type']; need = o.get('need', 1); prog = o.get('prog', 0)
            if typ == 'capture': prog = self.caps.get(tid, 0)
            elif typ == 'hold': prog = int(self.team_tally(tid))
            elif typ == 'dig': prog = self.dug.get(tid, 0)
            elif typ == 'rescue': prog = self.rescues.get(tid, 0)
            elif typ == 'sink': prog = self.sunk_by.get(tid, 0)
            elif typ == 'discover': prog = len(fog.known) if fog else 0
            elif typ == 'defend':
                held = all(t.owner in mem for t in homes)
                o['_t'] = (o.get('_t', 0.0) + dt) if held else 0.0
                prog = int(o['_t'])
            done = prog >= need
            if prog != o.get('prog', -1) or done != o.get('done', False):
                o['prog'] = prog; o['done'] = done
                self.fx('obj', None, id=o['id'], prog=min(prog, need), need=need, done=1 if done else 0, team=tid)
                if done and not o.get('_said'):
                    o['_said'] = True; self.log("Objective complete: %s" % o.get('text', o['id']), (170, 240, 170), team=tid)
                    self.snd('chime', team=tid, vol=.7)
            if not done and not o.get('optional'): all_ok = False
        self.story_tick(tid)
        if self.winner is None and self.objectives and all_ok:
            self.winner = tid; self.win_fs = mem; self.snd('victory'); self.fx('won', None, team=tid)
            self.log("Chapter complete!", (255, 235, 170)); return
        if self.winner is None and sc.get('lose', 'no_towns') == 'no_towns' and self.time > 3.0 and self.team_tally(tid) == 0:
            foe = next((f for f in sorted(self.ais) if any(t.owner in self.team_members(self.team[f]) for t in self.towns)), None)
            if foe is None: foe = min(self.ais) if self.ais else self.factions[-1]
            self.winner = self.team[foe]; self.win_fs = self.team_members(self.winner); self.snd('defeat'); self.fx('won', None, team=self.winner)

    def story_tick(self, tid):
        for i, ln in enumerate(self.scenario.get('lines') or []):
            if i in self.story_done: continue
            ok = False
            if 'at' in ln: ok = self.time >= float(ln['at'])
            elif ln.get('on') == 'start': ok = self.time >= .3
            elif ln.get('on') == 'capture': ok = self.caps.get(tid, 0) >= ln.get('n', 1)
            elif ln.get('on') == 'dig': ok = self.dug.get(tid, 0) >= ln.get('n', 1)
            elif ln.get('on') == 'rescue': ok = self.rescues.get(tid, 0) >= ln.get('n', 1)
            elif ln.get('on') == 'sink': ok = self.sunk_by.get(tid, 0) >= ln.get('n', 1)
            elif ln.get('on') == 'obj': ok = any(o['id'] == ln.get('id') and o.get('done') for o in self.objectives)
            if not ok: continue
            self.story_done.add(i)
            self.fx('story', ln.get('pos'), who=ln.get('who', ''), text=ln.get('text', ''), col=ln.get('col') or (255, 236, 170), team=tid)
            self.snd('chime', team=tid, vol=.6)

    # ---- COMMANDS: the only way players change the world --------------------------------
    # A command is a tuple: (name, faction, ...args). Ships are referred to by sid (int), towns by town id.
    def apply(self, cmd):
        if self.cutscene_t is not None and cmd[0] != 'cutscene_next': return None
        name, f = cmd[0], cmd[1]
        fn = getattr(self, 'cmd_' + name, None)
        if fn is None or f not in self.human_f: return None
        return fn(f, *cmd[2:])

    def cmd_cutscene_next(self, f):
        """Advance the active cut scene to its next chapter (any human captain can continue it)."""
        if self.cutscene_t is None: return
        chapters = ANGELS_CHAPTERS if self.cutscene_kind == 'angels' else CUTSCENE_CHAPTERS
        nxt = next((b for b in chapters[1:] if b > self.cutscene_t + .05), self.cutscene_dur)
        if nxt >= self.cutscene_dur: self.end_cutscene()
        else: self.cutscene_t = float(nxt)

    def end_cutscene(self):
        kind = self.cutscene_kind; self.cutscene_t = None; self.cutscene_kind = None; self.fx('cut_end')
        if kind == 'angels': self.log("Peace on earth, goodwill to men! The cannons fell silent and the rival crews sang together. (Luke 2:14)", (255, 235, 170))
        else: self.log("Merry Christmas! Christ is born in Bethlehem! (John 1:14)", (255, 235, 170))

    def cmd_smart(self, f, sids, w):
        """Right-click: mission, attack a foe, guard a friendly town, or simply sail."""
        ships = [s for s in self.ships_of(f, sids) if s.alive]
        if not ships or self.winner is not None: return
        tid = self.team[f]; fog = self.fogs.get(tid)
        if fog is None: return
        mi = self.mission_at(tid, w)
        if mi is not None:
            for x in ships: x.mode = 'quest'; x.quest = mi; x.retarget = 0; x.order(self.pick_slot(x, mi.hex))
            self.fx('order', mi.pos, col=(255, 225, 120), team=tid)
            self.log("%d ship(s) sailing to %s" % (len(ships), mi.name), (255, 225, 120), team=tid)
            self.snd('order', team=tid); self.bark(self.rng.choice(ships), 'move', True); return
        h = pixel_to_hex(w)
        foes = [s for s in self.ships if s.alive and self.ship_foe(f, s) and s.hex in fog.vis and math.dist(s.pos, w) < 36]
        tn = self.town_at(h); tn = tn if tn and tn.hex in fog.expl else None
        stn = self.struct_at(h); stn = stn if stn and stn.hex in fog.expl else None
        if foes or (tn and self.hostile(tn.owner, f)) or (stn and self.hostile(stn.owner, f)):
            tgt = min(foes, key=lambda s: math.dist(s.pos, w)) if foes else (tn if tn and self.hostile(tn.owner, f) else stn)
            for s in ships: s.mode = 'attack'; s.atk = tgt; s.retarget = 0; s.order(self.pick_slot(s, tgt.hex, 3 if (s.ammo == 'mortar' and isinstance(tgt, Town)) else 1))
            self.fx('order', tgt.pos, col=(255, 110, 100), team=tid)
            self.log("%d ship(s) attacking %s" % (len(ships), tgt.name), (255, 150, 130), team=tid)
            self.snd('order', team=tid); self.bark(self.rng.choice(ships), 'attack', True)
        elif tn and tn.owner != NEUTRAL and self.same_team(tn.owner, f):
            for s in ships: s.mode = 'guard'; s.guard = tn; s.retarget = 0; s.path = []
            self.fx('order', tn.pos, col=(130, 210, 255), team=tid)
            self.log("%d ship(s) guarding %s" % (len(ships), tn.name), (150, 215, 255), team=tid)
            self.snd('order', team=tid); self.bark(self.rng.choice(ships), 'hold', True)
        else: self.cmd_move(f, sids, h)

    def cmd_move(self, f, sids, hexdest):
        ships = [s for s in self.ships_of(f, sids) if s.alive]
        if not ships or hexdest not in self.grid.cells: return
        cands = [h for h in self.grid.radius_cells(hexdest, 3) if self.grid.walkable(h)]
        cands.sort(key=lambda h: hdist(h, hexdest))
        used = set()
        for s in sorted(ships, key=lambda s: hdist(s.hex, hexdest)):
            s.mode = None; s.atk = None
            for c in cands:
                if c not in used: used.add(c); s.order(c); break
        self.fx('order', hex_center(hexdest), col=(255, 255, 160), team=self.team[f])
        self.snd('order', team=self.team[f]); self.bark(self.rng.choice(ships), 'move', True)

    def cmd_patrol(self, f, sids, w):
        h = pixel_to_hex(w)
        if h not in self.grid.cells: return
        ships = [s for s in self.ships_of(f, sids) if s.alive]
        for s in ships: s.mode = 'patrol'; s.pts = [s.hex, h]; s.pt = 1; s.retarget = 0; s.order(h)
        if ships:
            self.fx('order', hex_center(h), col=(160, 240, 150), team=self.team[f])
            self.log("%d ship(s) patrolling" % len(ships), (170, 240, 160), team=self.team[f]); self.snd('order', team=self.team[f]); self.bark(self.rng.choice(ships), 'hold', True)

    def cmd_stop(self, f, sids):
        for s in self.ships_of(f, sids):
            s.mode = None; s.atk = None
            s.path = s.path[:1] if s.moving else []

    def cmd_dock(self, f, sids):
        mine = [t for t in self.towns if t.owner != NEUTRAL and self.same_team(t.owner, f)]
        for s in self.ships_of(f, sids):
            if not s.alive or not mine: continue
            t = min(mine, key=lambda t: hdist(t.hex, s.hex)); s.mode = None; s.order(self.pick_slot(s, t.hex))

    def cmd_build(self, f, town_id=None, kind=None):
        town = self.town_by_id.get(town_id)
        town = town if town is not None and town.owner == f else None
        if kind not in CLASSES or not self.cfg.get('shipcls', 1): kind = 'brig'
        if not self.commission(f, town, kind):
            c = CLASSES[kind]['cost']
            self.snd('error', team=self.team[f]); self.log("Need %dg %dw and fewer than %d ships" % (c[0], c[1], MAX_SHIPS), (255, 180, 120), team=self.team[f]); return False
        return True

    def cmd_ammo(self, f, sids, kind):
        if not self.cfg.get('ammo', 1) or kind not in AMMO: return 0
        n = 0
        for s in self.ships_of(f, sids):
            if s.alive and s.ammo != kind: s.ammo = kind; n += 1
        if n: self.snd('select', team=self.team[f], vol=.6)
        return n

    def cmd_upgrade(self, f, sids, kind):
        n = sum(1 for s in self.ships_of(f, sids) if s.buy(kind))
        if n == 0: self.snd('error', team=self.team[f]); self.log("Dock at a friendly town with enough Gold & Wood (or already max tier)", (255, 180, 120), team=self.team[f])
        return n

    def cmd_fortify(self, f, town_id):
        t = self.town_by_id.get(town_id)
        if not t or t.owner != f: return False
        if not self.upgrade_town(t):
            self.snd('error', team=self.team[f]); self.log('Cannot fortify (max tier or not enough Gold/Wood)', (255, 180, 120), team=self.team[f]); return False
        return True

    def cmd_build_struct(self, f, kind, hx):
        if not self.build_struct(f, kind, hx):
            cost = STRUCTS.get(kind, STRUCTS['fort'])['cost']
            self.snd('error', team=self.team[f]); self.log("Need %dg %dw and an empty island next to one of your ships" % (cost[0], cost[1]), (255, 180, 120), team=self.team[f]); return False
        return True

    def cmd_hail(self, f, sid):
        """Formerly made a captain greet you when selected. Now a deliberate no-op."""
        return None            # selecting a ship no longer makes the captain talk (kept so older clients can still send it)

    def cmd_say(self, f, idx):
        """Quick chat / emote: a fixed-vocabulary line (0..5) or emote (6..9) shown to every fleet. No free text."""
        if self.winner is not None: return
        self.fx('say', None, f=f, idx=int(idx))

    def hand_to_ai(self, f):
        """A human captain left for good: the computer takes over that fleet so the match can go on."""
        if f in self.ais or f not in self.factions: return
        self.ais[f] = EnemyAI(self, f); self.ais[f].buy_t = self.dp['buy']
        self.pending.pop(f, None); self.out.pop(f, None); self.out_to.pop(f, None)
        self.log("The %s captain has left - the fleet sails on under computer command" % FNAME[f], (255, 200, 140))

    # ---- testing aids
    def snapshot(self):
        """A compact, order-independent description of the match state (used to prove determinism)."""
        ships = tuple(sorted((s.sid, s.faction, s.hex, round(s.hp, 2), s.sails, s.cannons, s.hull, s.alive) for s in self.ships))
        towns = tuple((t.id, t.owner, round(t.hp, 2), t.tier) for t in self.towns)
        res = tuple(sorted((f, r['gold'], r['wood']) for f, r in self.res.items()))
        gifts = tuple((g.id, g.hex, g.kind, g.taken) for g in self.gifts)
        return (round(self.time, 2), self.winner, ships, towns, res, tuple(sorted(self.team.items())), tuple(sorted((m.id, m.done) for m in self.missions)), gifts)
