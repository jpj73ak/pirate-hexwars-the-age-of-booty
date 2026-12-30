// Constants and hex math. These MUST equal booty/core.py (tests/core.test.ts checks them against values computed in Python).
export const HEX = 40;
export const COLS = 54, ROWS = 32, MARGIN = 70;
export const SQ3 = Math.sqrt(3);
export const WORLD_W = Math.trunc(2 * MARGIN + 2 * HEX + HEX * 1.5 * (COLS - 1));
export const WORLD_H = Math.trunc(2 * MARGIN + HEX * SQ3 * (ROWS + 1));
export const MAX_PLAYERS = 8;
export const NEUTRAL = MAX_PLAYERS;
export const SLOT_ORDER = [0, 2, 1, 3, 4, 5, 6, 7] as const;   // human slot order, same as booty/core.py HUM_ORDER
export const WIN_TOWNS = 7, HOLD = 20, MAX_TIER = 3, SHIP_COST: [number, number] = [90, 60], PARLEY_RANGE = 7;
export const ANGELS_AT = -1;   // gameplay cut scenes are OFF by default; standalone ?cutscene= URLs remain
export const ANGELS_CHAPTERS = [0, 7.5, 15, 23, 31, 39, 46.5, 54] as const;
export const ANGELS_DUR = ANGELS_CHAPTERS[ANGELS_CHAPTERS.length - 1]!;
export const CUTSCENE_AT = -1;   // manual/test scheduling only; the Nicaea / true-Gift scene is URL-only
export const CUTSCENE_SPEED = 0.8;                  // story timings stretched to 119.4 s (stately hymn pace, 8 chapters)
export const CUTSCENE_STORY_CHAPTERS = [0, 7, 16.5, 33, 46, 55.5, 68, 84.5, 95.5] as const;
export const CUTSCENE_CHAPTERS = CUTSCENE_STORY_CHAPTERS.map(x => Math.round(x / CUTSCENE_SPEED * 1000) / 1000);
export const CUTSCENE_DUR = CUTSCENE_CHAPTERS[CUTSCENE_CHAPTERS.length - 1]!;
export const TAU = Math.PI * 2;

export type Hex = [number, number];
export type RGB = [number, number, number];

export const FCOL: Record<number, RGB> = { 0: [72, 140, 255], 1: [232, 66, 66], 2: [84, 200, 104], 3: [178, 112, 240],
  4: [242, 182, 54], 5: [54, 204, 196], 6: [244, 128, 48], 7: [240, 110, 170], 8: [165, 165, 172] };
export const FDARK: Record<number, RGB> = { 0: [30, 70, 160], 1: [150, 28, 34], 2: [34, 116, 58], 3: [102, 50, 160],
  4: [150, 98, 18], 5: [20, 110, 114], 6: [150, 66, 18], 7: [142, 48, 98], 8: [95, 95, 100] };
export const FNAME: Record<number, string> = { 0: 'Blue', 1: 'Red', 2: 'Green', 3: 'Violet', 4: 'Gold', 5: 'Teal', 6: 'Orange', 7: 'Rose', 8: 'Neutral' };
export const SEA_DEEP: RGB = [20, 84, 148], SEA_SHALLOW: RGB = [72, 196, 196];
export const DIRS: Hex[] = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
export const UPGRADES: ReadonlyArray<['sails' | 'cannons' | 'hull', string, string]> = [['sails', 'Sails', 'Speed'], ['cannons', 'Cannons', 'Damage'], ['hull', 'Hull', 'Armor']];
export const DIFFS = ['Easy', 'Normal', 'Hard'] as const;

// 0.14 Deep Water: ship classes and ammunition. MUST equal booty/core.py (tests/protocol.test.ts checks).
export type ShipClass = 'sloop' | 'brig' | 'galleon' | 'boarder';
export type Ammo = 'round' | 'chain' | 'grape' | 'mortar';
export interface ClassInfo { name: string; hull: number; speed: number; ports: number; arm: number; vis: number; dmg: number; cost: [number, number]; blurb: string }
export const CLASSES: Record<ShipClass, ClassInfo> = {
  sloop: { name: 'Sloop', hull: .72, speed: 1.28, ports: -1, arm: 0, vis: 1, dmg: .85, cost: [60, 30], blurb: 'Fast, cheap scout · 1 gun port' },
  brig: { name: 'Brig', hull: 1, speed: 1, ports: 0, arm: 0, vis: 0, dmg: 1, cost: [90, 60], blurb: 'All-rounder · 2 gun ports' },
  galleon: { name: 'Galleon', hull: 1.55, speed: .74, ports: 1, arm: .08, vis: 0, dmg: 1.1, cost: [160, 110], blurb: 'Heavy siege ship · 3 gun ports, slower' },
  boarder: { name: 'Boarder', hull: .9, speed: .95, ports: -1, arm: 0, vis: 0, dmg: .8, cost: [100, 70], blurb: 'Grapples adjacent foes (their reload x1.6) · shots hit towns +35%' },
};
export const CLASS_ORDER: ShipClass[] = ['sloop', 'brig', 'galleon', 'boarder'];
export interface AmmoInfo { name: string; reload: number; rng: number; ship: number; town: number; slow: number; splash: number; splash_r: number; moving: 0 | 1; dur: number; col: RGB; blurb: string }
export const AMMO: Record<Ammo, AmmoInfo> = {
  round:  { name: 'Round shot', reload: 1, rng: 1, ship: 1, town: 1, slow: 0, splash: 0, splash_r: 0, moving: 1, dur: .55, col: [60, 60, 66], blurb: 'Reliable iron ball · balanced vs ships and towns' },
  chain:  { name: 'Chain shot', reload: .95, rng: 1, ship: .6, town: .2, slow: 6, splash: 0, splash_r: 0, moving: 1, dur: .5, col: [176, 186, 200], blurb: 'Slashes rigging: slows the target for 6 s · weak vs towns' },
  grape:  { name: 'Grape shot', reload: .9, rng: 1, ship: .55, town: .3, slow: 0, splash: .45, splash_r: 1, moving: 1, dur: .45, col: [255, 170, 70], blurb: 'A hail of small balls: hits every enemy ship beside the target' },
  mortar: { name: 'Mortar', reload: 2.2, rng: 3, ship: .7, town: 2, slow: 0, splash: .5, splash_r: 1, moving: 0, dur: 1.25, col: [90, 84, 80], blurb: 'Long lob (3 hexes) · cannot fire while moving · smashes towns, dodged by ships' },
};
export const AMMO_ORDER: Ammo[] = ['round', 'chain', 'grape', 'mortar'];
// 0.15 Forts & Stories: island structures, weather and wind. MUST equal booty/core.py.
export type StructKind = 'fort' | 'tower' | 'dock';
export interface StructInfo { name: string; cost: [number, number]; hp: number; range: number; balls: number; dmg: number; reload: number; vision: number; blurb: string }
export const STRUCTS: Record<StructKind, StructInfo> = {
  fort: { name: 'Island fort', cost: [120, 80], hp: 260, range: 3, balls: 2, dmg: 6, reload: 2.2, vision: 4, blurb: 'Gun battery: fires at hostile ships within 3 hexes' },
  tower: { name: 'Watchtower', cost: [60, 40], hp: 160, range: 0, balls: 0, dmg: 0, reload: 0, vision: 6, blurb: 'No guns: reveals a wide area around it' },
  dock: { name: 'Harbour', cost: [90, 70], hp: 200, range: 0, balls: 0, dmg: 0, reload: 0, vision: 4, blurb: 'Repairs your ships anchored beside it' },
};
export const STRUCT_ORDER: StructKind[] = ['fort', 'tower', 'dock'];
export const structInfo = (k: string): StructInfo => STRUCTS[k as StructKind] ?? STRUCTS.fort;
export const WHIRL_SLOW = .55, STORM_SLOW = .8, STORM_RELOAD = 1.2, WIND_BONUS = .15;
export const classInfo = (k: string): ClassInfo => CLASSES[k as ShipClass] ?? CLASSES.brig;
export const ammoInfo = (k: string): AmmoInfo => AMMO[k as Ammo] ?? AMMO.round;

export const K = 3;   // sprite supersampling (same as booty/core.py)
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export function angLerp(a: number, b: number, t: number): number {
  const d = (((b - a + Math.PI) % TAU) + TAU) % TAU - Math.PI;   // same result as Python's float modulo
  return a + d * clamp(t, 0, 1);
}
export const mix = (c1: RGB, c2: RGB, t: number): RGB => [0, 1, 2].map(i => Math.trunc(lerp(c1[i]!, c2[i]!, t))) as RGB;
export const shade = (c: RGB, f: number): RGB => c.map(v => clamp(Math.trunc(v * f), 0, 255)) as RGB;
export const rgb = (c: RGB, a = 1) => a >= 1 ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${a})`;

export function hdist(a: Hex, b: Hex): number {
  const dq = a[0] - b[0], dr = a[1] - b[1];
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) >> 1;
}
export const nbrs = (h: Hex): Hex[] => DIRS.map(d => [h[0] + d[0], h[1] + d[1]] as Hex);
export const hexCenter = (h: Hex): [number, number] => [MARGIN + HEX + HEX * 1.5 * h[0], MARGIN + HEX * SQ3 * (h[1] + h[0] / 2 + 0.5)];
// Python's round() is banker's rounding; JavaScript's is half-up. This matches Python so both clients pick the same hex.
function pyRound(x: number): number {
  const f = Math.floor(x), d = x - f;
  if (d < 0.5) return f;
  if (d > 0.5) return f + 1;
  return f % 2 === 0 ? f : f + 1;
}
export function pixelToHex(p: [number, number]): Hex {
  const x = (p[0] - MARGIN - HEX) / HEX, y = (p[1] - MARGIN) / HEX - SQ3 / 2;
  const q = 2 / 3 * x, r = -1 / 3 * x + SQ3 / 3 * y, s = -q - r;
  let rq = pyRound(q), rr = pyRound(r); const rs = pyRound(s);
  const dq = Math.abs(rq - q), dr = Math.abs(rr - r), ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs; else if (dr > ds) rr = -rq - rs;
  return [rq + 0, rr + 0];                                       // "+ 0" turns -0 into 0
}
export const hexPoly = (c: [number, number], s = HEX): Array<[number, number]> =>
  [0, 1, 2, 3, 4, 5].map(i => [c[0] + s * Math.cos(i * Math.PI / 3), c[1] + s * Math.sin(i * Math.PI / 3)] as [number, number]);
export const hexKey = (h: Hex) => h[0] * 1000 + h[1] + 500;

/** All map cells in the order the server numbers them (sorted by q then r). Indexes in fog / wreck lists refer to this order. */
export function buildCellOrder(): Hex[] {
  const out: Hex[] = [];
  for (let q = 0; q < COLS; q++) for (let r = -Math.floor(q / 2); r < ROWS - Math.floor(q / 2); r++) out.push([q, r]);
  return out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}
