"""Pure constants and helpers shared by every module. Imports nothing except math (no pygame, no numpy)."""
import math

TAU = 2 * math.pi
FLAGS = {'debug': False, 'no_audio': False, 'font': None, 'sync_audio': False, 'web': False}   # set by the launcher (--debug, --no-audio)
HEX = 40
COLS, ROWS = 54, 32
MARGIN = 70
SQ3 = math.sqrt(3)
WORLD_W = int(2 * MARGIN + 2 * HEX + HEX * 1.5 * (COLS - 1))
WORLD_H = int(2 * MARGIN + HEX * SQ3 * (ROWS + 1))
MAX_PLAYERS = 8
PLAYER, ENEMY, NEUTRAL = 0, 1, MAX_PLAYERS
FCOL = {0: (72, 140, 255), 1: (232, 66, 66), 2: (84, 200, 104), 3: (178, 112, 240),
        4: (242, 182, 54), 5: (54, 204, 196), 6: (244, 128, 48), 7: (240, 110, 170), 8: (165, 165, 172)}
FDARK = {0: (30, 70, 160), 1: (150, 28, 34), 2: (34, 116, 58), 3: (102, 50, 160),
         4: (150, 98, 18), 5: (20, 110, 114), 6: (150, 66, 18), 7: (142, 48, 98), 8: (95, 95, 100)}
FNAME = {0: "Blue", 1: "Red", 2: "Green", 3: "Violet", 4: "Gold", 5: "Teal", 6: "Orange", 7: "Rose", 8: "Neutral"}
FLEET = {0: "Blue Fleet", 1: "Crimson Fleet", 2: "Emerald Fleet", 3: "Violet Fleet",
         4: "Gold Fleet", 5: "Teal Fleet", 6: "Orange Fleet", 7: "Rose Fleet"}
HUM_ORDER = [0, 2, 1, 3, 4, 5, 6, 7]        # slot order for human captains (lobby colours and starting homes)
AI_ORDER = [1, 3, 0, 2, 4, 5, 6, 7]         # preferred computer fleet colours after the humans
HOMES = {2: [(.04, .5), (.96, .5)], 3: [(.05, .25), (.05, .75), (.95, .5)],
         4: [(.06, .14), (.06, .86), (.94, .14), (.94, .86)],
         5: [(.06, .14), (.06, .86), (.94, .14), (.94, .86), (.05, .50)],
         6: [(.06, .14), (.06, .86), (.94, .14), (.94, .86), (.05, .50), (.95, .50)],
         7: [(.06, .14), (.06, .86), (.94, .14), (.94, .86), (.05, .50), (.95, .50), (.50, .08)],
         8: [(.06, .14), (.06, .86), (.94, .14), (.94, .86), (.05, .50), (.95, .50), (.50, .08), (.50, .92)]}
DIRS = [(1, 0), (1, -1), (0, -1), (-1, 0), (-1, 1), (0, 1)]
WIN_TOWNS, RESPAWN, INCOME_EVERY, MAX_TIER, MAX_SHIPS = 7, 10.0, 6.0, 3, 6
WIN_SHARE = 0.55                                   # a team must hold round(WIN_SHARE * n_towns) towns (+1 per ally) to start the hold timer
ANGELS_AT = -1.0                                    # gameplay cut scenes are OFF by default; owner-only standalone ?cutscene= URLs remain
ANGELS_CHAPTERS = (0.0, 7.5, 15.0, 23.0, 31.0, 39.0, 46.5, 54.0)
ANGELS_DUR = ANGELS_CHAPTERS[-1]                    # 54 s, 7 chapters with Continue buttons
CUTSCENE_AT = -1.0                                  # manual/test scheduling only (BOOTY_CUTSCENE_AT can still enable it)
CUTSCENE_SPEED = 0.8                                # 80 % speed: story timings are stretched to a stately 97.5 s
CUTSCENE_STORY_CHAPTERS = (0.0, 7.0, 16.5, 33.0, 46.0, 55.5, 68.0, 84.5, 95.5)
CUTSCENE_CHAPTERS = tuple(round(x / CUTSCENE_SPEED, 3) for x in CUTSCENE_STORY_CHAPTERS)
CUTSCENE_DUR = CUTSCENE_CHAPTERS[-1]                # 119.4 s total, 8 slow chapters with Continue buttons
HOLD = 20.0
DIFFS = [dict(name='Easy', income=.55, dmg=.65, speed=.8, react=2.4, ships=2, buy=80, upg=120, hp=.85, maxships=4),
         dict(name='Normal', income=.8, dmg=.85, speed=.92, react=1.4, ships=3, buy=45, upg=55, hp=1.0, maxships=5),
         dict(name='Hard', income=1.1, dmg=1.05, speed=1.0, react=1.0, ships=3, buy=20, upg=20, hp=1.0, maxships=6)]
SHIP_COST = (90, 60)
# 0.14 Deep Water: ship classes and ammunition. MUST mirror web/client/src/core.ts (tests/protocol.test.ts checks).
CLASSES = {
    'sloop':   dict(name='Sloop',   hull=.72, speed=1.28, ports=-1, arm=.00, vis=1, dmg=.85, cost=(60, 30)),
    'brig':    dict(name='Brig',    hull=1.,  speed=1.,   ports=0,  arm=.00, vis=0, dmg=1.,  cost=(90, 60)),
    'galleon': dict(name='Galleon', hull=1.55, speed=.74, ports=1,  arm=.08, vis=0, dmg=1.1, cost=(160, 110)),
    'boarder': dict(name='Boarder', hull=.9,  speed=.95, ports=-1, arm=.00, vis=0, dmg=.8,  cost=(100, 70))}
CLASS_ORDER = ('sloop', 'brig', 'galleon', 'boarder')
BOARDER_GRAPPLE = 1.6        # 0.16: an adjacent enemy Boarder makes a ship reload 1.6x slower
BOARDER_TOWN = 1.35          # 0.16: a Boarder's shots hit towns and structures 1.35x harder
# 0.16 Trade convoys: one neutral merchant brig every ~75 s, escorted fleets earn 8 g/s, sinking it pays 120 gold.
CONVOY_EVERY = 75.0
CONVOY_FIRST = 45.0
CONVOY_PAY = 8.0
CONVOY_BOUNTY = 120
MAX_CONVOYS = 3
# per-ammo: reload multiplier, hex range, ship dmg x ball_dmg, town dmg x ball_dmg, slow seconds, splash multiplier + radius (hexes), may fire while moving, flight seconds
AMMO = {
    'round':  dict(name='Round shot', reload=1.,   rng=1, ship=1.,  town=1.,  slow=0., splash=0.,  splash_r=0, moving=1, dur=.55),
    'chain':  dict(name='Chain shot', reload=.95,  rng=1, ship=.6,  town=.2,  slow=6., splash=0.,  splash_r=0, moving=1, dur=.5),
    'grape':  dict(name='Grape shot', reload=.9,   rng=1, ship=.55, town=.3,  slow=0., splash=.45, splash_r=1, moving=1, dur=.45),
    'mortar': dict(name='Mortar',     reload=2.2,  rng=3, ship=.7,  town=2.,  slow=0., splash=.5,  splash_r=1, moving=0, dur=1.25)}
AMMO_ORDER = ('round', 'chain', 'grape', 'mortar')
# 0.15 Forts & Stories: island structures, whirlpools, weather and wind. MUST mirror web/client/src/core.ts.
STRUCTS = {
    'fort':  dict(name='Island fort', cost=(120, 80), hp=260, range=3, balls=2, dmg=6, reload=2.2, vision=4),
    'tower': dict(name='Watchtower',  cost=(60, 40),  hp=160, range=0, balls=0, dmg=0, reload=0.,  vision=6),
    'dock':  dict(name='Harbour',     cost=(90, 70),  hp=200, range=0, balls=0, dmg=0, reload=0.,  vision=4)}
STRUCT_ORDER = ('fort', 'tower', 'dock')
WHIRL_SLOW = .55                                   # whirlpool hexes slow ships to 55 %
STORM_N, STORM_R = 3, 210.0                        # drifting storm cells (pixels radius, ~2.6 hexes)
STORM_SLOW, STORM_RELOAD = .8, 1.2                 # inside a storm: speed x.8 and reload x1.2
WIND_BONUS, WIND_TURN = .15, .02                   # trade wind: +-15 % speed, slowly turning (rad/s)
K = 3  # sprite supersampling
# chat: 0 quiet, 1 normal, 2 chatty; shipcls/ammo: 1 = classes / all ammo, 0 = classic; weather/wind: 0 off, 1 on; chapter: '' = free play or a campaign key
DEFAULT_CFG = dict(humans=1, ai=1, allies=0, aiteam=0, diff=0, tv=0, sound=0, chat=1, shipcls=1, ammo=1, weather=0, wind=0, chapter='', seed=0, kraken=0)
KRAKEN_GRAB_SEC = 1.5      # 0.16: how long the kraken holds a ship
KRAKEN_DPS = 6.0           # 0.16: damage per second while held
KRAKEN_RESPAWN = 25.0      # 0.16: seconds until the kraken resurfaces at another wreck hex
PARLEY_RANGE = 7
HOSTILE_EV = ('attack', 'kill', 'sink', 'capture', 'hit', 'low')
SEA_DEEP, SEA_SHALLOW = (20, 84, 148), (72, 196, 196)
UPGRADES = [('sails', 'Sails', 'Speed'), ('cannons', 'Cannons', 'Damage'), ('hull', 'Hull', 'Armor')]

def clamp(v, a, b): return max(a, min(b, v))
def lerp(a, b, t): return a + (b - a) * t
def mix(c1, c2, t): return tuple(int(lerp(c1[i], c2[i], t)) for i in range(3))
def shade(c, f): return tuple(clamp(int(v * f), 0, 255) for v in c)
def ang_lerp(a, b, t):
    d = (b - a + math.pi) % (2 * math.pi) - math.pi
    return a + d * clamp(t, 0, 1)

def hdist(a, b):
    dq, dr = a[0] - b[0], a[1] - b[1]
    return (abs(dq) + abs(dr) + abs(dq + dr)) // 2
def nbrs(h): return [(h[0] + d[0], h[1] + d[1]) for d in DIRS]
def hex_center(h):
    return (MARGIN + HEX + HEX * 1.5 * h[0], MARGIN + HEX * SQ3 * (h[1] + h[0] / 2 + 0.5))
def pixel_to_hex(p):
    x = (p[0] - MARGIN - HEX) / HEX
    y = (p[1] - MARGIN) / HEX - SQ3 / 2
    q = 2 / 3 * x; r = -1 / 3 * x + SQ3 / 3 * y; s = -q - r
    rq, rr, rs = round(q), round(r), round(s)
    dq, dr, ds = abs(rq - q), abs(rr - r), abs(rs - s)
    if dq > dr and dq > ds: rq = -rr - rs
    elif dr > ds: rr = -rq - rs
    return (rq, rr)
def hex_poly(c, s=HEX):
    return [(c[0] + s * math.cos(math.radians(60 * i)), c[1] + s * math.sin(math.radians(60 * i))) for i in range(6)]


def hull_w(t, B):
    if t >= .5: return B * max(0, 1 - ((t - .5) / .5) ** 1.8) ** .7
    return B * (0.6 + 0.4 * (1 - ((.5 - t) / .5) ** 2))

class ShipDims:
    def __init__(self, hull, cannons, sails, kind='brig'):
        cl = CLASSES.get(kind, CLASSES['brig']); k = {'sloop': (.84, .86), 'galleon': (1.24, 1.24), 'boarder': (.96, .94)}.get(kind, (1., 1.))
        self.L = (44 + 4 * hull + 2 * sails) * k[0]
        self.B = (11 + 1.4 * hull) * k[1]
        self.ports = max(1, 2 + cannons + cl['ports'])
    def port_x(self, i):
        a, b = -self.L * .26, self.L * .22
        return lerp(a, b, i / max(1, self.ports - 1))
    def port_local(self, i, side):
        x = self.port_x(i); t = (x + self.L / 2) / self.L
        return (x, side * (hull_w(t, self.B) + 3))

def hull_poly(d, sx=1.0, sy=1.0, n=22):
    top = [(lerp(0, -d.L / 2 + (1 - sx) * 0, 1) * 0 + (-d.L / 2 + i / n * d.L) * sx, -hull_w(i / n, d.B) * sy) for i in range(n + 1)]
    bot = [(x, -y) for x, y in reversed(top)]
    return top + bot

