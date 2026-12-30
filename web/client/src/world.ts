// ClientWorld: the browser's picture of the match, built ONLY from server messages (already fog-filtered).
// The browser never runs game rules.
import { DIRS, FNAME, MAX_TIER, NEUTRAL, PARLEY_RANGE, WIN_TOWNS, ammoInfo, buildCellOrder, classInfo, structInfo, hdist, hexKey, lerp, angLerp, pixelToHex, hexCenter, type Hex } from './core';
import type { ChapMeta, Cmd, LobbyCfg, MissionRow, ShipMsg, State, Welcome, GameEvent } from './protocol';
import { CAPTAINS } from './art/portrait';

export const CODE_KIND: Record<string, string> = { s: 'sea', i: 'island', r: 'reef', w: 'wreck', t: 'town' };

export class ShipView {
  id: number; f: number; idx: number; name: string; captain: string;
  x: number; y: number; tx: number; ty: number; heading: number; theading: number;
  hp = 0; maxHp = 1; sails = 0; cannons = 0; hull = 0; alive = true; sinkT = 0; flash = 0; moving = false; chill = 0;
  own = false; respawnT = 0; mode = ''; path: Hex[] = []; speed = 1; salvo = 0; armor = 0; ball = 0; vision = 3; cd = 0; goal: [number, number] | null = null;
  kind = 'brig'; ammo = 'round';
  say: { text: string; t: number } | null = null; bornAt = 0;
  constructor(d: ShipMsg) {
    this.id = d.id; this.f = d.f; this.idx = d.i; this.name = d.nm; this.captain = d.cp;
    this.x = this.tx = d.x; this.y = this.ty = d.y; this.heading = this.theading = d.h; this.set(d, true);
  }
  set(d: ShipMsg, snap = false) {
    this.tx = d.x; this.ty = d.y; this.theading = d.h; this.hp = d.hp; this.maxHp = d.mh;
    this.sails = d.sa; this.cannons = d.ca; this.hull = d.hu; this.alive = d.al === 1; this.sinkT = d.st; this.moving = d.mv === 1; this.chill = d.ch ?? 0;
    this.kind = d.cl ?? 'brig';
    if (d.fl) this.flash = 0.12;
    this.own = d.rt !== undefined;
    if (this.own) {
      this.respawnT = d.rt ?? 0; this.mode = d.md ?? ''; this.path = (d.pa ?? []) as Hex[];
      this.speed = d.sp ?? 1; this.salvo = d.sv ?? 0; this.armor = d.ar ?? 0; this.ball = d.bd ?? 0; this.vision = d.vn ?? 3;
      this.cd = d.cd ?? 0; this.goal = d.goal ?? null; this.ammo = d.am ?? 'round';
    } else { this.mode = ''; this.path = []; this.cd = 0; this.goal = null; this.ammo = 'round'; }
    if (snap || Math.hypot(this.x - this.tx, this.y - this.ty) > 150) { this.x = this.tx; this.y = this.ty; this.heading = this.theading; }
  }
  update(dt: number) {
    if (this.say) { this.say.t -= dt; if (this.say.t <= 0) this.say = null; }
    this.flash = Math.max(0, this.flash - dt);
    if (!this.alive) { this.sinkT = Math.max(0, this.sinkT - dt); this.respawnT = Math.max(0, this.respawnT - dt); }
    const k = 1 - Math.exp(-dt * 14);
    this.x += (this.tx - this.x) * k; this.y += (this.ty - this.y) * k;
    this.heading = angLerp(this.heading, this.theading, 1 - Math.exp(-dt * 8));
  }
  get hex(): Hex { return pixelToHex([this.x, this.y]); }
  get ports() { return Math.max(1, 2 + this.cannons + classInfo(this.kind).ports); }
  get captainArch(): string { return CAPTAINS[this.captain]?.arch ?? 'stoic'; }
  /** Seconds between salvos for the current ammo / captain / slow effect (mirrors Ship.reload_time in booty/sim.py). */
  get reloadMax(): number { return (this.captainArch === 'stoic' ? 1.45 : 1.8) * ammoInfo(this.ammo).reload * (this.chill > 0 ? 1.3 : 1); }
  cost(kind: 'sails' | 'cannons' | 'hull'): [number, number] | null {
    const tier = this[kind]; if (tier >= MAX_TIER) return null;
    return [Math.trunc(40 * (tier + 1) * (this.captainArch === 'merchant' ? .9 : 1)), 25 * (tier + 1)];
  }
}

export interface TownView { id: number; hex: Hex; kind: 'home' | 'port' | 'lair'; name: string; orig: number; owner: number; hp: number; tier: number; visible: boolean; flash: number }
export interface MissionView { id: number; kind: string; hex: Hex; name: string; prog: number; big: boolean; need: number; known: boolean; phase: number }
export interface GiftView { id: number; hex: Hex; kind: string; phase: number }
export interface ShotView { x0: number; y0: number; x1: number; y1: number; dur: number; t: number; firework?: boolean; ammo?: string }
/** 0.15: an island structure (fort / watchtower / harbour). */
/** 0.16 Kraken hazard: hex it lurks on, whether it is surfaced, and the sid it is holding (-1 = none). */
export interface KrakenView { id: number; hex: Hex; active: boolean; grab: number }
/** 0.16 Trade convoy: neutral merchant ship; escort is the fleet whose flag it flies (NEUTRAL = 8 when unclaimed). */
export interface ConvoyView { id: number; x: number; y: number; heading: number; hp: number; maxHp: number; escort: number }
export interface StructView { id: number; hex: Hex; kind: string; owner: number; hp: number; maxHp: number; visible: boolean; flash: number; orig: number }
export interface ObjectiveView { id: string; prog: number; need: number; done: boolean }

const MAX_HP_TOWN: Record<string, number> = { home: 700, port: 450, lair: 560 };
const BALLS: Record<string, [number, number]> = { home: [3, 6], port: [2, 5], lair: [2, 7] };
export const townMaxHp = (t: TownView) => Math.trunc(MAX_HP_TOWN[t.kind]! * (1 + .25 * t.tier));
export const townBalls = (t: TownView) => BALLS[t.kind]![0] + t.tier;
export const townBallDmg = (t: TownView) => BALLS[t.kind]![1] + 2 * t.tier;
export const townUpgradeCost = (t: TownView): [number, number] | null => t.tier >= 3 ? null : [70 * (t.tier + 1), 45 * (t.tier + 1)];
export const townIncome = (t: TownView): [number, number] => {
  const [g, w] = ({ home: [12, 8], port: [10, 6], lair: [26, 3] } as Record<string, [number, number]>)[t.kind]!; const m = 1 + .35 * t.tier;
  return [Math.trunc(g * m), Math.trunc(w * m)];
};

export class ClientWorld {
  readonly me: number; readonly room: string; readonly artSeed: number; readonly diff: number; readonly cfg: LobbyCfg;
  factions: number[]; humanF: number[]; names = new Map<number, string>(); team = new Map<number, number>(); nTowns: number;
  order: Hex[] = buildCellOrder(); cells = new Map<string, string>(); wrecks: Hex[] = [];
  ships = new Map<number, ShipView>(); towns = new Map<number, TownView>(); missions: MissionView[] = []; gifts: GiftView[] = [];
  res = new Map<number, [number, number]>(); dom = new Map<number, [number, number]>(); sunk = new Map<number, number>(); rescued = 0; aiFleets = new Set<number>();
  expl = new Set<number>(); fogAdd: number[] = []; vis = new Set<number>(); seen = new Map<number, number>(); looted = new Set<string>(); fogDirty = true; fogVersion = 0;
  shots: ShotView[] = []; events: GameEvent[] = []; time = 0; winner: number | null = null; winFs: number[] = [];
  structs = new Map<number, StructView>(); whirls: Hex[] = []; whirlSet = new Set<string>();
  krakens: KrakenView[] = [];
  convoys = new Map<number, ConvoyView>();
  storms: Array<[number, number, number]> = []; wind: number | null = null; objectives: ObjectiveView[] = []; chap: ChapMeta | null = null;
  cutscene: { t: number; dur: number; kind: 'xmas' | 'angels' } | null = null;
  pending: { from: number; t: number } | null = null; hailing: { to: number; t: number } | null = null; breakArmed = false; nearHumans: number[] = [];
  send: (c: Cmd) => void;
  private cellIndex = new Map<string, number>();

  constructor(w: Welcome, first: State, send: (c: Cmd) => void) {
    this.me = w.you; this.room = w.room; this.artSeed = w.art_seed; this.diff = w.diff; this.factions = w.factions; this.humanF = w.human_f; this.nTowns = w.n_towns; this.send = send; this.cfg = w.cfg ?? ({} as LobbyCfg);
    for (const [k, v] of Object.entries(w.names)) this.names.set(Number(k), v);
    for (const [k, v] of Object.entries(w.team)) this.team.set(Number(k), v);
    if (w.cells.length !== this.order.length) throw new Error('map size mismatch');
    this.order.forEach((h, i) => { this.cells.set(`${h[0]},${h[1]}`, CODE_KIND[w.cells[i]!] ?? 'sea'); this.cellIndex.set(`${h[0]},${h[1]}`, i); });
    this.wrecks = w.wrecks.map(i => this.order[i]!);
    this.chap = w.chap ?? null; this.whirls = (w.whirls ?? []).map(i => this.order[i]!);
    for (const h of this.whirls) this.whirlSet.add(`${h[0]},${h[1]}`);
    this.ingest(first);
  }

  // ---- queries
  get myTeam(): number { return this.team.get(this.me)!; }
  get classesOn(): boolean { return (this.cfg.shipcls ?? 1) !== 0; }   // false = classic single-class ships
  get ammoOn(): boolean { return (this.cfg.ammo ?? 1) !== 0; }         // false = round shot only
  get weatherOn(): boolean { return (this.cfg.weather ?? 0) !== 0; }
  get windOn(): boolean { return (this.cfg.wind ?? 0) !== 0; }
  get krakenOn(): boolean { return (this.cfg.kraken ?? 0) !== 0; }
  structAt(h: Hex): StructView | undefined { for (const s of this.structs.values()) if (s.hex[0] === h[0] && s.hex[1] === h[1]) return s; return undefined; }
  isWhirl(h: Hex): boolean { return this.whirlSet.has(`${h[0]},${h[1]}`); }
  inStorm(p: [number, number]): boolean { for (const [x, y, r] of this.storms) if ((p[0] - x) ** 2 + (p[1] - y) ** 2 < r * r) return true; return false; }
  sameTeam(a: number, b: number): boolean { return (this.team.get(a) ?? a) === (this.team.get(b) ?? b); }
  hostile(a: number, b: number): boolean { return !this.sameTeam(a, b); }
  teamMembers(tid: number): number[] { return this.factions.filter(f => this.team.get(f) === tid); }
  winNeed(tid: number): number { return Math.floor((this.nTowns * 55 + 50) / 100) + this.teamMembers(tid).length - 1; }
  kind(h: Hex): string | undefined { return this.cells.get(`${h[0]},${h[1]}`); }
  walkable(h: Hex): boolean { return this.kind(h) === 'sea'; }
  isVisible(h: Hex): boolean { const i = this.cellIndex.get(`${h[0]},${h[1]}`); return i !== undefined && this.vis.has(i); }
  isExplored(h: Hex): boolean { const i = this.cellIndex.get(`${h[0]},${h[1]}`); return i !== undefined && this.expl.has(i); }
  myShips(): ShipView[] { return [...this.ships.values()].filter(s => this.sameTeam(s.f, this.me) && s.f === this.me); }
  townAt(h: Hex): TownView | undefined { for (const t of this.towns.values()) if (t.hex[0] === h[0] && t.hex[1] === h[1]) return t; return undefined; }
  townCount(f: number): number { let n = 0; for (const t of this.towns.values()) if (t.owner === f) n++; return n; }
  teamTownCount(tid: number): number { const d = this.dom.get(tid); if (d) return d[1]; return this.teamMembers(tid).reduce((a, f) => a + this.townCount(f), 0); }
  myRes(): [number, number] { return this.res.get(this.me) ?? [0, 0]; }
  label(f: number): string { const n = this.names.get(f); return n ? `${n} (${FNAME[f] ?? '?'})` : (FNAME[f] ?? '?'); }
  dockedTown(s: ShipView): TownView | undefined {
    const h = s.hex;
    for (const t of this.towns.values()) if (t.owner !== NEUTRAL && this.sameTeam(t.owner, s.f) && hdist(t.hex, h) <= 1) return t;
    return undefined;
  }
  canAfford(s: ShipView, kind: 'sails' | 'cannons' | 'hull'): boolean { const c = s.cost(kind), r = this.myRes(); return !!c && s.alive && r[0] >= c[0] && r[1] >= c[1]; }
  canBuy(s: ShipView, kind: 'sails' | 'cannons' | 'hull'): boolean { return this.canAfford(s, kind) && !!this.dockedTown(s); }
  canParley(): boolean { return this.nearHumans.length > 0; }
  missionAt(p: [number, number]): MissionView | undefined {
    for (const m of this.missions) { const c = hexCenter(m.hex); if (Math.hypot(c[0] - p[0], c[1] - p[1]) <= 34 && (m.kind === 'treasure' ? m.known : this.isVisible(m.hex))) return m; }
    return undefined;
  }
  hexNeighbors(h: Hex): Hex[] { return DIRS.map(d => [h[0] + d[0], h[1] + d[1]] as Hex); }

  // ---- per frame
  update(dt: number) {
    this.time += dt;
    if (this.cutscene) this.cutscene.t = Math.min(this.cutscene.dur, this.cutscene.t + dt);
    for (const s of this.ships.values()) s.update(dt);
    for (const s of this.shots) s.t += dt / s.dur;
    this.shots = this.shots.filter(s => s.t < 1);
    for (const t of this.towns.values()) t.flash = Math.max(0, t.flash - dt);
    for (const s of this.structs.values()) s.flash = Math.max(0, s.flash - dt);
    if (this.pending) this.pending.t = Math.max(0, this.pending.t - dt);
    if (this.hailing) this.hailing.t = Math.max(0, this.hailing.t - dt);
  }
  popEvents(): GameEvent[] { const e = this.events; this.events = []; return e; }

  // ---- apply a server snapshot
  ingest(m: State) {
    this.time = m.tm;
    this.team.clear(); for (const [k, v] of Object.entries(m.team)) this.team.set(Number(k), v);
    this.res.clear(); for (const [k, v] of Object.entries(m.res)) this.res.set(Number(k), v);
    this.dom.clear(); for (const [k, v] of Object.entries(m.dom)) this.dom.set(Number(k), v);
    this.sunk.clear(); for (const [k, v] of Object.entries(m.sunk)) this.sunk.set(Number(k), v);
    this.rescued = m.rescued; this.aiFleets = new Set(m.ais);
    const seen = new Set<number>();
    for (const d of m.ships) {
      seen.add(d.id); const s = this.ships.get(d.id);
      if (s) s.set(d); else { const n = new ShipView(d); n.bornAt = this.time; this.ships.set(d.id, n); }
    }
    for (const id of [...this.ships.keys()]) if (!seen.has(id)) this.ships.delete(id);
    for (const [id, q, r, kind, name, orig] of m.nt)
      if (!this.towns.has(id)) this.towns.set(id, { id, hex: [q, r], kind, name, orig, owner: orig, hp: 0, tier: 0, visible: false, flash: 0 });
    for (const [id, owner, hp, tier, vis, fl] of m.towns) {
      const t = this.towns.get(id); if (!t) continue;
      t.owner = owner; t.visible = vis === 1;
      if (vis) { t.hp = hp; t.tier = tier; if (fl) t.flash = 0.15; }
    }
    for (const [id, q, r, kind, owner, hp, vis] of m.st ?? []) {
      let s = this.structs.get(id);
      if (!s) { const def = structInfo(kind); s = { id, hex: [q, r], kind, owner, hp: def.hp, maxHp: def.hp, visible: false, flash: 0, orig: owner }; this.structs.set(id, s); }
      const prevOwner = s.owner;
      s.owner = owner; s.visible = vis === 1;
      if (vis === 1) { if (hp < s.hp - 0.5) s.flash = 0.15; if (prevOwner !== owner) s.flash = 0.2; s.hp = hp; }
    }
    if (m.wx) { this.storms = m.wx.storm ?? []; this.wind = m.wx.wind ?? null; } else { this.storms = []; this.wind = null; }
    this.krakens = (m.kr ?? []).map(([id, q, r, act, grab]) => ({ id, hex: [q, r] as Hex, active: act === 1, grab }));
    this.convoys.clear();
    for (const [id, x, y, h, hp, mh, esc] of m.cv ?? []) this.convoys.set(id, { id, x, y, heading: h, hp, maxHp: mh, escort: esc });
    if (m.obj) this.objectives = m.obj.map(([id, prog, need, done]) => ({ id, prog, need, done: done === 1 }));
    this.missions = m.missions.map((r: MissionRow, i): MissionView => ({ id: r[0], kind: r[1], hex: [r[2], r[3]], name: r[4], prog: r[5], big: r[6] === 1, need: r[7], known: r[8] === 1, phase: (r[0] * 1.7 + i) % 6.28 }));
    this.gifts = (m.gifts ?? []).map(([id, q, r, kind]): GiftView => ({ id, hex: [q, r], kind, phase: (id * 1.9) % 6.283 }));
    if (m.fog) {
      this.vis = new Set(m.fog.vis); for (const i of m.fog.add) { this.expl.add(i); this.fogAdd.push(i); } for (const i of m.fog.vis) this.expl.add(i);
      this.seen.clear(); for (const [k, v] of Object.entries(m.fog.seen)) this.seen.set(Number(k), v);
      this.fogDirty = true; this.fogVersion++;
    }
    for (const i of m.lw) { const h = this.order[i]; if (h) this.looted.add(`${h[0]},${h[1]}`); }
    this.pending = m.pend ? { from: m.pend[0], t: m.pend[1] } : null;
    this.hailing = m.out && m.out[0] !== null ? { to: m.out[0], t: m.out[1] } : null;
    this.breakArmed = m.brk === 1; this.nearHumans = m.pn ?? [];
    if (m.win && this.winner === null) { this.winner = m.win[0]; this.winFs = m.win[1]; }
    if (m.cut) {
      const kind = m.cut[2] ?? 'xmas', t = m.cut[0], dur = m.cut[1];
      if (!this.cutscene || this.cutscene.kind !== kind) this.cutscene = { t, dur, kind }; else { this.cutscene.dur = dur; this.cutscene.t = Math.max(this.cutscene.t, t); }
    } else this.cutscene = null;
    for (const ev of m.ev ?? []) {
      if (ev.k === 'muzzle' && ev.pos && Array.isArray(ev['to'])) {
        const to = ev['to'] as [number, number];
        this.shots.push({ x0: ev.pos[0], y0: ev.pos[1], x1: to[0], y1: to[1], dur: Math.max(.2, Number(ev['dur']) || .55), t: 0, firework: !!ev['firework'], ammo: typeof ev['ammo'] === 'string' ? ev['ammo'] : undefined });
      } else if (ev.k === 'bark') {
        const s = this.ships.get(Number(ev['sid'])); if (s) s.say = { text: String(ev['text']), t: 3.4 };
      }
      this.events.push(ev);
    }
  }
  // helper for the renderer's cannonball arc
  shotPos(s: ShotView): [number, number, number] {
    const t = Math.min(1, s.t), hMax = s.ammo === 'mortar' ? 64 : s.ammo === 'grape' ? 16 : s.ammo === 'chain' ? 22 : 26;
    return [lerp(s.x0, s.x1, t), lerp(s.y0, s.y1, t), hMax * Math.sin(t * Math.PI)];
  }
  cellIdx(h: Hex): number | undefined { return this.cellIndex.get(`${h[0]},${h[1]}`); }
  hexIsSeenKey(h: Hex): number { return hexKey(h); }
}
void PARLEY_RANGE;
