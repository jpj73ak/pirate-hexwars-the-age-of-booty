// Ship sprites. Each (faction, sails, cannons, hull) combination is drawn once and cached.
import { FCOL, K, NEUTRAL, lerp, mix, shade, type RGB } from '../core';
import { Rng } from '../rng';
import { circle, ellipse, line, lines, makeCanvas, polygon, rect, type Canvas, type Pt } from '../draw';

export function hullW(t: number, B: number): number {
  if (t >= .5) return B * Math.pow(Math.max(0, 1 - Math.pow((t - .5) / .5, 1.8)), .7);
  return B * (0.6 + 0.4 * (1 - Math.pow((.5 - t) / .5, 2)));
}
export class ShipDims {
  L: number; B: number; ports: number;
  constructor(hull: number, cannons: number, sails: number) { this.L = 44 + 4 * hull + 2 * sails; this.B = 11 + 1.4 * hull; this.ports = 2 + cannons; }
  portX(i: number): number { return lerp(-this.L * .26, this.L * .22, i / Math.max(1, this.ports - 1)); }
  portLocal(i: number, side: number): [number, number] {
    const x = this.portX(i), t = (x + this.L / 2) / this.L; return [x, side * (hullW(t, this.B) + 3)];
  }
}
export function hullPoly(d: ShipDims, sx = 1.0, sy = 1.0, n = 22): Array<[number, number]> {
  const top: Array<[number, number]> = [];
  for (let i = 0; i <= n; i++) top.push([(-d.L / 2 + i / n * d.L) * sx, -hullW(i / n, d.B) * sy]);
  const bot = top.map(p => [p[0], -p[1]] as [number, number]).reverse();
  return top.concat(bot);
}

export interface ShipSprite { sprite: Canvas; shadow: Canvas }
const cache = new Map<string, ShipSprite>();

export function shipSprites(faction: number, sails: number, cannons: number, hull: number): ShipSprite {
  const key = `${faction},${sails},${cannons},${hull}`;
  const hit = cache.get(key); if (hit) return hit;
  const d = new ShipDims(hull, cannons, sails);
  const W = 100 * K, H = 64 * K, cx = W / 2, cy = H / 2;
  const { cv, ctx } = makeCanvas(W, H);
  const tf = (p: Pt): [number, number] => [cx + p[0] * K, cy + p[1] * K];
  const P = (pts: readonly Pt[]) => pts.map(tf);
  const fc = FCOL[faction] ?? FCOL[NEUTRAL]!;
  const wood: RGB = ([[150, 104, 58], [126, 84, 48], [96, 98, 108], [44, 36, 46]] as RGB[])[hull]!;
  const rail: RGB = ([[104, 68, 38], [86, 56, 34], [70, 72, 82], [30, 24, 32]] as RGB[])[hull]!;
  const deck: RGB = ([[206, 168, 110], [196, 156, 102], [178, 150, 108], [172, 136, 96]] as RGB[])[hull]!;
  const { L, B } = d;
  line(ctx, [80, 54, 30], tf([L / 2 - 4, 0]), tf([L / 2 + 10 + 2 * sails, 0]), Math.trunc(2.4 * K));
  if (hull >= 3) {
    polygon(ctx, [150, 155, 165], P([[L / 2 - 2, -2.2], [L / 2 + 9, 0], [L / 2 - 2, 2.2]]));
    polygon(ctx, [235, 190, 70], P([[L / 2 - 4, -2.6], [L / 2 - 1, -2.6], [L / 2 - 1, 2.6], [L / 2 - 4, 2.6]]));
  }
  polygon(ctx, [20, 14, 10], P(hullPoly(d, 1.03, 1.08)));
  polygon(ctx, rail, P(hullPoly(d)));
  polygon(ctx, wood, P(hullPoly(d, .98, .92)));
  for (const f of [.55, .75]) {
    const pts = hullPoly(d, .96, f).slice(0, 23);
    lines(ctx, shade(wood, .8), false, P(pts), Math.max(1, K >> 1));
    lines(ctx, shade(wood, .8), false, P(pts.map(p => [p[0], -p[1]] as [number, number])), Math.max(1, K >> 1));
  }
  if (hull >= 1) for (const bx of [-L * .22, L * .12]) {
    const t = (bx + L / 2) / L, w = hullW(t, B) * .98;
    line(ctx, [150, 154, 164], tf([bx, -w]), tf([bx, w]), Math.trunc(1.6 * K));
  }
  if (hull >= 2) for (let i = 0; i < 8; i++) {
    const x0 = -L * .4 + i * L * .1, x1 = x0 + L * .085;
    for (const sgn of [-1, 1]) {
      const t0 = (x0 + L / 2) / L, t1 = (x1 + L / 2) / L;
      const y0o = hullW(t0, B) * .97, y1o = hullW(t1, B) * .97, y0i = y0o * .72, y1i = y1o * .72;
      if (t1 > .97) continue;
      const q = P([[x0, sgn * y0i], [x1, sgn * y1i], [x1, sgn * y1o], [x0, sgn * y0o]]);
      polygon(ctx, [138, 144, 156], q); polygon(ctx, [80, 84, 94], q, 1);
      circle(ctx, [205, 208, 215], tf([x0 + L * .04, sgn * (y0o + y0i) / 2]), Math.max(1, K >> 1));
    }
  }
  polygon(ctx, shade(deck, .7), P(hullPoly(d, .92, .8)));
  polygon(ctx, deck, P(hullPoly(d, .9, .75)));
  for (let i = -3; i < 4; i++) { const yy = i * B * .19; line(ctx, shade(deck, .82), tf([-L * .4, yy]), tf([L * .38 - Math.abs(yy) * 1.6, yy]), 1); }
  for (let i = -5; i < 6; i++) { const xx = i * L * .075, w = hullW((xx + L / 2) / L, B) * .72; line(ctx, shade(deck, .9), tf([xx, -w]), tf([xx, w]), 1); }
  if (hull >= 3) {
    lines(ctx, [238, 192, 72], true, P(hullPoly(d, 1.0, 1.0)), Math.trunc(1.4 * K));
    lines(ctx, [238, 192, 72], true, P(hullPoly(d, .9, .77)), Math.max(1, K >> 1));
  }
  const cab: Array<[number, number]> = [[-L / 2 + 1, -B * .55], [-L * .24, -B * .6], [-L * .24, B * .6], [-L / 2 + 1, B * .55]];
  polygon(ctx, hull < 3 ? shade(rail, .8) : [60, 40, 52], P(cab));
  polygon(ctx, shade(wood, 1.1), P(cab.map(p => [p[0] + .8, p[1] * .82] as [number, number])));
  polygon(ctx, [30, 22, 18], P(cab), 1);
  for (const yy of [-B * .3, 0, B * .3]) { const o = tf([-L / 2 + .8, yy - .9]); rect(ctx, hull >= 1 ? [250, 214, 110] : [70, 60, 50], o[0], o[1], K * 1.3, K * 1.8); }
  if (hull >= 3) circle(ctx, [255, 224, 130], tf([-L / 2 - 1, 0]), Math.trunc(2.2 * K));
  const blen = 5 + cannons * 1.0, bw = 2.6 + cannons * .5;
  for (const side of [-1, 1]) for (let i = 0; i < d.ports; i++) {
    const [x, y] = d.portLocal(i, side), yin = y - side * 4;
    line(ctx, [30, 30, 34], tf([x, yin]), tf([x, y + side * (blen - 4)]), Math.trunc(bw * K));
    line(ctx, [70, 72, 80], tf([x - .3, yin]), tf([x - .3, y + side * (blen - 4)]), Math.max(1, Math.trunc(bw * K * .35)));
    if (cannons >= 2) line(ctx, [225, 180, 70], tf([x, y + side * (blen - 6)]), tf([x, y + side * (blen - 4.2)]), Math.trunc((bw + .6) * K));
    circle(ctx, [20, 20, 22], tf([x, y + side * (blen - 4)]), Math.trunc(bw * K * .4));
  }
  if (cannons >= 2) {
    line(ctx, [30, 30, 34], tf([L * .3, 0]), tf([L * .3 + 6 + cannons, 0]), Math.trunc(2.6 * K));
    circle(ctx, [225, 180, 70], tf([L * .3 + 4 + cannons, 0]), Math.trunc(1.6 * K));
  }
  const crng = new Rng(faction * 97 + sails * 13 + cannons * 7 + hull);      // crew on deck (decoration)
  for (let i = 0; i < 3 + cannons + hull * 2; i++) {
    const x = crng.uniform(-L * .3, L * .3), y = crng.uniform(-B * .45, B * .45) * (1 - Math.abs(x) / L);
    circle(ctx, shade(fc, .7), tf([x, y]), Math.trunc(1.7 * K)); circle(ctx, [236, 196, 152], tf([x, y]), Math.trunc(1.0 * K));
  }
  const layouts: Array<[number, number, number]> = ({ 0: [[1, 1.45, 6]], 1: [[-7, 1.35, 5.5], [8, 1.6, 6.5]], 2: [[-9, 1.5, 6], [6, 1.9, 7.5]], 3: [[-13, 1.5, 6.5], [0, 2.0, 8], [13, 1.75, 7]] } as Record<number, Array<[number, number, number]>>)[sails]!;
  if (sails >= 2) for (const sg of [1, -1]) polygon(ctx, mix(fc, [255, 255, 255], .2), P([[L / 2 - 6, 0], [L / 2 + 9 + 2 * sails, 0], [L / 2 - 1, sg * (B * .5 + 1)]]));
  for (const [mx, wf, ch] of layouts) {
    const Wd = B * wf, bil = 4 + sails * .7, N = 14;
    const front: Array<[number, number]> = [];
    for (let j = -N; j <= N; j++) front.push([mx + bil * (1 - Math.pow(j / N, 2)), Wd * j / N]);
    const back = front.map(p => [p[0] - ch, p[1]] as [number, number]).reverse();
    const poly = P(front.concat(back));
    polygon(ctx, [20, 16, 12], poly.map(p => [p[0] + 1.2 * K, p[1] + 1.6 * K] as [number, number]));
    polygon(ctx, mix(fc, [255, 255, 255], .15), poly);
    for (let j = -N + 2; j < N; j += 4) { const y = Wd * j / N, x = mx + bil * (1 - Math.pow(j / N, 2)); line(ctx, shade(fc, .75), tf([x, y]), tf([x - ch, y]), 1); }
    polygon(ctx, sails < 3 ? [245, 245, 240] : [240, 200, 80], poly, Math.max(1, K >> 1));
    if (wf >= 1.9 || sails === 0) {
      circle(ctx, [245, 245, 240], tf([mx + bil - ch / 2, 0]), Math.trunc(ch * .34 * K)); circle(ctx, fc, tf([mx + bil - ch / 2, 0]), Math.trunc(ch * .2 * K));
    }
    line(ctx, [60, 40, 24], tf([mx, -Wd - 1]), tf([mx, Wd + 1]), Math.trunc(1.2 * K));
    if (sails >= 3) {
      const tp: Array<[number, number]> = [];
      for (let j = -6; j <= 6; j++) tp.push([mx + 3 - 1.5 * Math.pow(Math.abs(j / 6), 2) + 1, Wd * .55 * j / 6]);
      polygon(ctx, [250, 250, 245], P(tp.concat(tp.map(p => [p[0] - 3, p[1]] as [number, number]).reverse())));
    }
    circle(ctx, [60, 40, 24], tf([mx, 0]), Math.trunc(2 * K));
    if (sails >= 1) circle(ctx, [130, 92, 52], tf([mx, 0]), Math.trunc(3 * K), Math.max(1, K >> 1));
    circle(ctx, [40, 28, 18], tf([mx, 0]), Math.trunc(1.2 * K));
  }
  const mx = layouts[layouts.length - 1]![0];
  polygon(ctx, fc, P([[mx, 0], [mx - 10 - sails * 2, -3], [mx - 8 - sails * 2, 0], [mx - 10 - sails * 2, 3]]));
  // New Year edition: a little gold star and party streamers on the main mast
  const [hx, hy] = tf([mx, 0]);
  line(ctx, [110, 220, 255], [hx - 1 * K, hy + 1 * K], [hx - 7 * K, hy + 6 * K], Math.max(1, Math.trunc(1.1 * K)));
  line(ctx, [255, 120, 180], [hx + 1 * K, hy + 1 * K], [hx + 7 * K, hy + 5 * K], Math.max(1, Math.trunc(1.1 * K)));
  const starPts: Array<[number, number]> = [];
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = (i % 2 ? 2.3 : 5.0) * K; starPts.push([hx + Math.cos(a) * r, hy - 3 * K + Math.sin(a) * r]); }
  polygon(ctx, [255, 214, 96], starPts);
  polygon(ctx, [255, 246, 190], starPts, Math.max(1, Math.trunc(.8 * K)));
  circle(ctx, [255, 240, 170], [hx, hy - 3 * K], 1.4 * K);
  const { cv: shv, ctx: sctx } = makeCanvas(W, H);
  polygon(sctx, [0, 20, 40, 90], P(hullPoly(d, 1.05, 1.1)));
  for (const [m, wf, ch] of layouts) line(sctx, [0, 20, 40, 60], tf([m, -B * wf]), tf([m, B * wf]), Math.trunc(ch * K));
  const out = { sprite: cv, shadow: shv }; cache.set(key, out); return out;
}
export function clearShipCache() { cache.clear(); }
void ellipse;
