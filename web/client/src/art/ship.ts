// Ship sprites. Each (faction, kind, sails, cannons, hull) combination is drawn once and cached.
import { FCOL, K, NEUTRAL, clamp, lerp, mix, shade, type RGB } from '../core';
import { Rng } from '../rng';
import { circle, line, lines, makeCanvas, polygon, rect, type Canvas, type Pt } from '../draw';
import { CanvasLru, canvasBytes } from './cache';

export function hullW(t: number, B: number): number {
  if (t >= .5) return B * Math.pow(Math.max(0, 1 - Math.pow((t - .5) / .5, 1.8)), .7);
  return B * (0.6 + 0.4 * (1 - Math.pow((.5 - t) / .5, 2)));
}
const CLS: Record<string, { l: number; b: number; p: number }> = {
  sloop: { l: .84, b: .86, p: -1 }, brig: { l: 1, b: 1, p: 0 }, galleon: { l: 1.24, b: 1.24, p: 1 }, boarder: { l: .96, b: .94, p: -1 },
};
export class ShipDims {
  L: number; B: number; ports: number; kind: string;
  constructor(hull: number, cannons: number, sails: number, kind = 'brig') {
    const c = CLS[kind] ?? CLS.brig!;
    this.kind = kind;
    this.L = (44 + 4 * hull + 2 * sails) * c.l;
    this.B = (11 + 1.4 * hull) * c.b;
    this.ports = Math.max(1, 2 + cannons + c.p);
  }
  portX(i: number): number {
    if (this.ports <= 1) return -this.L * .04;
    const g = this.kind === 'galleon' ? .3 : .26, b = this.kind === 'galleon' ? .25 : .22;
    return lerp(-this.L * g, this.L * b, i / (this.ports - 1));
  }
  portLocal(i: number, side: number): [number, number] {
    const x = this.portX(i), t = (x + this.L / 2) / this.L; return [x, side * (hullW(t, this.B) + 3)];
  }
  port_x(i: number): number { return this.portX(i); }
  port_local(i: number, side: number): [number, number] { return this.portLocal(i, side); }
}
export function hullPoly(d: ShipDims, sx = 1.0, sy = 1.0, n = 22): Array<[number, number]> {
  const top: Array<[number, number]> = [];
  for (let i = 0; i <= n; i++) top.push([(-d.L / 2 + i / n * d.L) * sx, -hullW(i / n, d.B) * sy]);
  const bot = top.map(p => [p[0], -p[1]] as [number, number]).reverse();
  return top.concat(bot);
}

const WOOD: RGB[] = [[156, 108, 60], [130, 88, 50], [98, 100, 112], [58, 46, 60]];
const RAIL: RGB[] = [[106, 70, 38], [88, 58, 34], [70, 72, 84], [38, 30, 42]];
const DECK: RGB[] = [[214, 176, 118], [202, 162, 106], [184, 156, 114], [170, 138, 98]];
const GOLD: RGB = [242, 198, 80], GOLD_D: RGB = [176, 130, 34], CRATE: RGB = [198, 158, 96];
const SW = 124 * K, SH = 84 * K;
const INK: RGB = [22, 16, 12];

export interface ShipSprite { sprite: Canvas; shadow: Canvas }
const cache = new CanvasLru<ShipSprite>(48 * 1024 * 1024, s => canvasBytes(s.sprite) + canvasBytes(s.shadow), 512);

export function shipSprites(faction: number, sails: number, cannons: number, hull: number, kindRaw = 'brig'): ShipSprite {
  const kind = kindRaw in CLS ? kindRaw : 'brig';
  const key = `${faction},${kind},${sails},${cannons},${hull}`;
  const hit = cache.get(key); if (hit) return hit;
  const d = new ShipDims(hull, cannons, sails, kind), { L, B } = d;
  const cx = SW / 2, cy = SH / 2;
  const { cv, ctx } = makeCanvas(SW, SH);
  const tf = (p: Pt): [number, number] => [cx + p[0] * K, cy + p[1] * K];
  const P = (pts: readonly Pt[]) => pts.map(tf);
  const fc = FCOL[faction] ?? FCOL[NEUTRAL]!;
  const fcD = shade(fc, .68), fcL = mix(fc, [255, 255, 255], .34);
  const hv = clamp(Math.round(hull), 0, 3);
  const wood = WOOD[hv]!, rail = RAIL[hv]!, deck = DECK[hv]!;
  const wd1 = Math.max(1, K >> 1), wd2 = Math.max(1, K >> 2);
  const cloth: RGB = sails < 3 ? [246, 246, 240] : [244, 204, 84];
  const ti = clamp(sails, 0, 3), ci = Math.max(0, cannons);
  // ---- bowsprit (under the hull)
  const bsL = kind === 'sloop' ? 7 + 1.8 * ti : kind === 'galleon' ? 9 + 2 * ti : 10 + 2 * ti;
  line(ctx, [30, 20, 12], tf([L / 2 - 5, 0]), tf([L / 2 + bsL, 0]), Math.trunc(2.6 * K));
  line(ctx, [130, 92, 54], tf([L / 2 - 5, 0]), tf([L / 2 + bsL - .6, 0]), Math.max(1, Math.trunc(1.2 * K)));
  circle(ctx, kind === 'galleon' ? GOLD : [120, 84, 48], tf([L / 2 + bsL, 0]), Math.trunc(1.3 * K));
  if (hull >= 3) {
    polygon(ctx, [150, 155, 165], P([[L / 2 - 2, -2.0], [L / 2 + 7, 0], [L / 2 - 2, 2.0]]));
    polygon(ctx, GOLD, P([[L / 2 - 4, -2.4], [L / 2 - 1, -2.4], [L / 2 - 1, 2.4], [L / 2 - 4, 2.4]]));
  }
  // ---- hull: outline, rail, planking, ribs, iron bands, armour, deck
  polygon(ctx, INK, P(hullPoly(d, 1.03, 1.08)));
  polygon(ctx, rail, P(hullPoly(d)));
  polygon(ctx, wood, P(hullPoly(d, .985, .93)));
  polygon(ctx, [255, 238, 206, 30], P(hullPoly(d, .99, .42)));
  for (const f of [.58, .78]) for (const s of [1, -1]) {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= 22; i++) { const t = i / 22; pts.push([-L / 2 + t * L, hullW(t, B) * f * s]); }
    lines(ctx, shade(wood, .8), false, P(pts), wd1);
  }
  for (let i = 1; i < 8; i++) {
    const x = -L * .42 + i * L * .105, t = (x + L / 2) / L, w = hullW(t, B) * .95;
    for (const s of [-1, 1]) line(ctx, shade(wood, .76), tf([x, s * w * .74]), tf([x, s * w]), wd1);
  }
  if (hull >= 1) for (const bx of kind === 'galleon' ? [-L * .16, L * .16] : [-L * .22, L * .12]) {
    const t = (bx + L / 2) / L, w = hullW(t, B) * .96;
    line(ctx, [146, 152, 164], tf([bx, -w]), tf([bx, w]), Math.trunc(1.7 * K));
    if (hull >= 2) for (const yy of [-w * .9, 0, w * .9]) circle(ctx, [214, 220, 230], tf([bx, yy]), Math.max(1, Math.trunc(.55 * K)));
  }
  if (hull >= 2) for (let i = 0; i < 8; i++) {
    const x0 = -L * .4 + i * L * .1, x1 = x0 + L * .085;
    const t0 = (x0 + L / 2) / L, t1 = (x1 + L / 2) / L;
    if (t1 > .97) continue;
    for (const sgn of [-1, 1]) {
      const y0o = hullW(t0, B) * .97, y1o = hullW(t1, B) * .97, y0i = y0o * .76, y1i = y1o * .76;
      const q = P([[x0, sgn * y0i], [x1, sgn * y1i], [x1, sgn * y1o], [x0, sgn * y0o]]);
      polygon(ctx, [138, 144, 156], q); polygon(ctx, [80, 84, 94], q, wd1);
      circle(ctx, [210, 214, 222], tf([x0 + L * .042, sgn * (y0o + y0i) / 2]), Math.max(1, Math.trunc(.7 * K)));
    }
  }
  polygon(ctx, shade(deck, .68), P(hullPoly(d, .92, .8)));
  polygon(ctx, deck, P(hullPoly(d, .9, .75)));
  for (let i = -3; i < 4; i++) { const yy = i * B * .19; line(ctx, shade(deck, .82), tf([-L * .4, yy]), tf([L * .38 - Math.abs(yy) * 1.6, yy]), 1); }
  for (let i = -5; i < 6; i++) { const xx = i * L * .075, w = hullW((xx + L / 2) / L, B) * .72; line(ctx, shade(deck, .9), tf([xx, -w]), tf([xx, w]), 1); }
  const hatch = P([[-L * .07, -B * .22], [L * .05, -B * .22], [L * .05, B * .22], [-L * .07, B * .22]]);
  polygon(ctx, [84, 58, 36], hatch); polygon(ctx, shade(deck, .52), hatch, wd1);
  for (let i = 1; i < 3; i++) line(ctx, [70, 48, 30], tf([-L * .07 + i * L * .04, -B * .22]), tf([-L * .07 + i * L * .04, B * .22]), 1);
  if (hull >= 3) {
    lines(ctx, GOLD, true, P(hullPoly(d, 1.0, 1.0)), Math.trunc(1.4 * K));
    lines(ctx, GOLD, true, P(hullPoly(d, .9, .77)), wd1);
  }
  // ---- winter dusting: frost along the rails, snow patches on the deck edge
  for (const sgn of [-1, 1]) {
    const sp: Array<[number, number]> = [];
    for (let i = 2; i <= 20; i++) { const t = i / 22, x = -L / 2 + t * L; sp.push([x, sgn * hullW(t, B) * .99]); }
    lines(ctx, [240, 248, 255, 95], false, P(sp), Math.max(1, Math.trunc(.9 * K)));
  }
  const srng = new Rng(faction * 53 + sails * 11 + cannons * 5 + hull + 7 + kind.length * 17);
  for (let i = 0; i < 5 + hv; i++) {
    const x = srng.uniform(-L * .36, L * .36), t = (x + L / 2) / L, w = hullW(t, B), sgn = srng.random() < .5 ? -1 : 1;
    const [px, py] = tf([x, sgn * w * srng.uniform(.8, .95)]);
    circle(ctx, [244, 251, 255, 205], [px, py], srng.uniform(.9, 1.8) * K);
  }
  // ---- class-specific stern structures
  if (kind === 'galleon') {
    const cL = L * .31, x0 = -L / 2 + .6, x1 = x0 + cL;
    const cwAt = (x: number, f: number) => hullW((x + L / 2) / L, B) * f + 1.4;
    const castle = (f: number): Array<[number, number]> => {
      const top: Array<[number, number]> = [];
      for (let i = 0; i <= 8; i++) { const x = x0 + i / 8 * cL; top.push([x, -cwAt(x, f)]); }
      return top.concat(top.map(p => [p[0], -p[1]] as [number, number]).reverse());
    };
    polygon(ctx, INK, P(castle(1.06)));
    polygon(ctx, hull >= 3 ? [70, 48, 62] : shade(rail, .96), P(castle(1.02)));
    polygon(ctx, shade(wood, 1.08), P(castle(.94)));
    polygon(ctx, shade(deck, .98), P(castle(.84)));
    line(ctx, INK, tf([x1, -cwAt(x1, 1.0)]), tf([x1, cwAt(x1, 1.0)]), Math.trunc(1.8 * K));
    for (let i = -2; i <= 2; i++) line(ctx, shade(deck, .82), tf([x0 + 1.2, i * B * .13]), tf([x1 - 1, i * B * .13]), 1);
    lines(ctx, GOLD, true, P(castle(.99)), hull >= 3 ? Math.trunc(1.5 * K) : wd1);
    lines(ctx, GOLD_D, true, P(castle(.86)), wd2);
    if (hull >= 3) lines(ctx, GOLD, true, P(castle(.78)), wd1);
    for (const yy of [-B * .34, -B * .12, B * .1, B * .32]) {
      const o = tf([x0 + 1.5, yy - 1.1]);
      rect(ctx, [40, 26, 16], o[0] - 1, o[1] - 1, K * 1.7 + 2, K * 2.2 + 2, 0, 1);
      rect(ctx, [252, 218, 124], o[0], o[1], K * 1.7, K * 2.2, 0, 1);
    }
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
      const x = x0 + 2 + i * (cL - 4) / 3;
      line(ctx, [48, 32, 18], tf([x, s * (cwAt(x, 1.0) - .3)]), tf([x, s * cwAt(x, .78)]), wd1);
    }
    for (const s of [-1, 1]) {
      const lx = x0 - .4, ly = s * (cwAt(x0, 1.02) + 1.7), [px, py] = tf([lx, ly]);
      line(ctx, [48, 32, 18], tf([x0, s * cwAt(x0, .9)]), tf([lx + .9, ly - s * .8]), wd1);
      circle(ctx, [255, 222, 110, 78], [px, py], 3.8 * K);
      circle(ctx, GOLD_D, [px, py], 2.0 * K); circle(ctx, GOLD, [px, py], 1.4 * K); circle(ctx, [255, 250, 214], [px - .2 * K, py - .2 * K], .7 * K);
    }
  } else if (kind === 'brig' || kind === 'boarder') {
    const cab: Array<[number, number]> = [[-L / 2 + 1, -B * .55], [-L * .24, -B * .6], [-L * .24, B * .6], [-L / 2 + 1, B * .55]];
    polygon(ctx, INK, P(cab));
    polygon(ctx, hull < 3 ? shade(rail, .85) : [66, 46, 58], P(cab));
    polygon(ctx, shade(wood, 1.1), P(cab.map(p => [p[0] + .8, p[1] * .82] as [number, number])));
    polygon(ctx, shade(deck, .98), P(cab.map(p => [p[0] + 1.6, p[1] * .62] as [number, number])));
    for (const yy of [-B * .28, 0, B * .28]) {
      const o = tf([-L / 2 + 1.4, yy - 1.0]);
      rect(ctx, [40, 28, 18], o[0] - 1, o[1] - 1, K * 1.6 + 2, K * 2.1 + 2, 0, 1);
      rect(ctx, hull >= 1 ? [252, 216, 118] : [104, 86, 64], o[0], o[1], K * 1.5, K * 2.0, 0, 1);
    }
    if (hull >= 2) lines(ctx, GOLD, true, P(cab), wd1);
    if (hull >= 1) for (const s of [-1, 1]) {
      const [lx, ly] = tf([-L / 2 + .8, s * B * .58]);
      circle(ctx, [255, 220, 110, 70], [lx, ly], 2.6 * K); circle(ctx, GOLD_D, [lx, ly], 1.5 * K); circle(ctx, GOLD, [lx, ly], 1.0 * K); circle(ctx, [255, 248, 200], [lx, ly], .5 * K);
    }
    if (kind === 'boarder') {                           // 0.16: boarding grapnels and a plank at the bow
      for (const s of [-1, 1]) {
        const bx = L * .42, by = s * B * .62, hx = L * .42 + 9, hy = by + s * 1.4;
        line(ctx, [60, 44, 30], tf([bx, by]), tf([hx, hy]), Math.trunc(1.3 * K));
        circle(ctx, [70, 50, 32], tf([hx, hy]), 2.1 * K); circle(ctx, [198, 204, 214], tf([hx, hy]), 1.3 * K);
        line(ctx, [210, 214, 222], tf([hx, hy]), tf([hx + 2.6, hy - s * 2.2]), Math.trunc(.9 * K));
      }
      polygon(ctx, [150, 110, 66], P([[-L * .12, -B * .16], [L * .3, -B * .12], [L * .3, B * .12], [-L * .12, B * .16]]));
      polygon(ctx, [112, 78, 44], P([[-L * .12, -B * .16], [L * .3, -B * .12], [L * .3, B * .12], [-L * .12, B * .16]]), wd1);
    }
  } else {
    const st: Array<[number, number]> = [[-L / 2 + 1, -B * .46], [-L * .26, -B * .52], [-L * .26, B * .52], [-L / 2 + 1, B * .46]];
    polygon(ctx, INK, P(st));
    polygon(ctx, shade(rail, .85), P(st));
    polygon(ctx, shade(deck, .97), P(st.map(p => [p[0] + .7, p[1] * .74] as [number, number])));
    line(ctx, [70, 46, 26], tf([-L * .34, 0]), tf([-L * .16, 0]), Math.trunc(1.3 * K));
    if (hull >= 2) lines(ctx, GOLD, true, P(st), wd1);
  }
  // ---- cargo crates
  if (hull >= 1) for (const [bx, by, bs] of [[-L * .17, B * .32, 1], [-L * .11, B * .2, .8]] as Array<[number, number, number]>) {
    const o = tf([bx, by]);
    rect(ctx, [70, 48, 28], o[0], o[1], 2.6 * bs * K, 2.6 * bs * K, 0, 1);
    rect(ctx, CRATE, o[0] + .4 * K, o[1] + .4 * K, 1.8 * bs * K, 1.8 * bs * K, 0, 1);
  }
  // ---- gun ports & cannons
  const blen = 4.4 + ci * 1.15, bw = 2.2 + ci * .42;
  for (const side of [-1, 1]) for (let i = 0; i < d.ports; i++) {
    const [x, y] = d.portLocal(i, side), yin = y - side * 4.6, yout = y + side * (blen - 4);
    const [px, py] = tf([x, y]);
    rect(ctx, [34, 24, 18], px - 2.5 * K, py - 2.5 * K, 5 * K, 5 * K, 0, 1);
    rect(ctx, hull >= 2 ? GOLD_D : [116, 76, 40], px - 2.5 * K, py - 2.5 * K, 5 * K, 5 * K, wd1, 1);
    rect(ctx, [24, 18, 14], px - 1.7 * K, py - 1.7 * K, 3.4 * K, 3.4 * K, 0, 1);
    line(ctx, [26, 26, 30], tf([x, yin]), tf([x, yout]), Math.trunc(bw * K));
    line(ctx, [82, 84, 94], tf([x - .35, yin]), tf([x - .35, yout]), Math.max(1, Math.trunc(bw * K * .38)));
    if (cannons >= 2) line(ctx, GOLD, tf([x, yout - side * 1.3]), tf([x, yout - side * .2]), Math.trunc((bw + .7) * K));
    circle(ctx, [16, 16, 18], tf([x, yout]), Math.trunc(bw * K * .42));
  }
  if (cannons >= 2) {
    const bc = L * .3;
    line(ctx, [26, 26, 30], tf([bc, 0]), tf([bc + 5.5 + ci * .8, 0]), Math.trunc(2.6 * K));
    circle(ctx, GOLD, tf([bc + 4.2 + ci * .8, 0]), Math.trunc(1.5 * K));
    circle(ctx, [16, 16, 18], tf([bc + 5.5 + ci * .8, 0]), Math.trunc(1.0 * K));
  }
  // ---- crew
  const crng = new Rng(faction * 97 + sails * 13 + cannons * 7 + hull + kind.length * 29);
  for (let i = 0; i < 2 + ci + hv * 2; i++) {
    const x = crng.uniform(-L * .3, L * .34), y = crng.uniform(-B * .42, B * .42) * (1 - Math.abs(x) / L);
    const [px, py] = tf([x, y]);
    circle(ctx, fcD, [px, py], Math.trunc(1.7 * K)); circle(ctx, [238, 198, 154], [px, py], Math.trunc(1.0 * K));
  }
  // ---- sails
  const masts: Array<{ mx: number; wd: number; ch: number }> = [];
  let mainMx = L * .02;
  const pennant = (mx: number, len: number, half: number) => {
    const pts: Array<[number, number]> = [[mx, 0], [mx - len * .5, -half], [mx - len, -half * .45], [mx - len * .78, 0], [mx - len, half * .45], [mx - len * .5, half]];
    polygon(ctx, INK, P(pts.map(p => [p[0] + .6, p[1] + .9] as [number, number])));
    polygon(ctx, fc, P(pts));
    lines(ctx, shade(fc, .62), true, P(pts), wd2);
    if (sails >= 2) circle(ctx, fcL, tf([mx - len * .45, 0]), Math.trunc(.8 * K));
  };
  const squareSail = (mx: number, Wd: number, ch: number, bil: number, wf: number) => {
    const N = 14;
    const front: Array<[number, number]> = [];
    for (let j = -N; j <= N; j++) front.push([mx + bil * (1 - Math.pow(j / N, 2)), Wd * j / N]);
    const back = front.map(p => [p[0] - ch, p[1]] as [number, number]).reverse();
    const poly = P(front.concat(back));
    polygon(ctx, [20, 16, 12], poly.map(p => [p[0] + 1.2 * K, p[1] + 1.6 * K] as [number, number]));
    polygon(ctx, mix(fc, [255, 255, 255], .16), poly);
    lines(ctx, [242, 249, 255, 150], false, P(front.map(p => [p[0] - ch * .93, p[1]] as [number, number])), Math.max(1, Math.trunc(.95 * K)));
    const hi = front.map(p => [p[0] - ch * .26, p[1]] as [number, number]).reverse();
    polygon(ctx, [255, 255, 255, 40], P(front.concat(hi)));
    for (let j = -N + 2; j < N; j += 4) { const y = Wd * j / N, x = mx + bil * (1 - Math.pow(j / N, 2)); line(ctx, shade(fc, .74), tf([x, y]), tf([x - ch, y]), 1); }
    lines(ctx, shade(fc, .84), false, P(front.map(p => [p[0] - ch * .62, p[1]] as [number, number])), wd2);
    if (wf >= 1.9 || sails === 0) {
      const ex = mx + bil - ch / 2;
      circle(ctx, mix(fc, [255, 255, 255], .62), tf([ex, 0]), Math.trunc(ch * .34 * K));
      circle(ctx, fc, tf([ex, 0]), Math.trunc(ch * .2 * K));
    }
    polygon(ctx, cloth, poly, wd1);
    line(ctx, [60, 40, 24], tf([mx, -Wd - 1]), tf([mx, Wd + 1]), Math.trunc(1.2 * K));
    circle(ctx, [246, 252, 255], tf([mx, -Wd - 1]), Math.trunc(1.0 * K)); circle(ctx, [246, 252, 255], tf([mx, Wd + 1]), Math.trunc(1.0 * K));
    if (sails >= 3) {
      const tp: Array<[number, number]> = [];
      for (let j = -6; j <= 6; j++) tp.push([mx + 3.4 - 1.5 * Math.pow(Math.abs(j / 6), 2), Wd * .55 * j / 6]);
      const tpp = P(tp.concat(tp.map(p => [p[0] - 3, p[1]] as [number, number]).reverse()));
      polygon(ctx, [250, 250, 245], tpp);
      lines(ctx, cloth, true, tpp, wd2);
    }
    circle(ctx, [60, 40, 24], tf([mx, 0]), Math.trunc(2 * K));
    if (sails >= 1) circle(ctx, [130, 92, 52], tf([mx, 0]), Math.trunc(3 * K), wd1);
    circle(ctx, [40, 28, 18], tf([mx, 0]), Math.trunc(1.2 * K));
  };
  if (kind === 'sloop') {
    // sleek single-master: big lateen main sail, jib from the bowsprit, pale top sail at max tier
    const mx = L * .04, wd = Math.min(B * (1.7 + ti * .22), 25), ch = L * (.44 + ti * .05), bil = 3 + ti * 1.1;
    const A: [number, number] = [mx - ch, -wd], Bp: [number, number] = [mx + bil, -wd * .04], C: [number, number] = [mx - ch * .22, wd];
    const pts: Array<[number, number]> = [];
    const edge = (a: [number, number], b: [number, number], bxo: number, byo: number) => {
      for (let i = 0; i < 8; i++) { const t = i / 8, sn = Math.sin(t * Math.PI); pts.push([lerp(a[0], b[0], t) + bxo * sn, lerp(a[1], b[1], t) + byo * sn]); }
    };
    edge(A, Bp, -ch * .08, -wd * .14); edge(Bp, C, ch * .32, wd * .08); edge(C, A, -ch * .1, 0);
    const poly = P(pts);
    polygon(ctx, [20, 16, 12], poly.map(p => [p[0] + 1.2 * K, p[1] + 1.6 * K] as [number, number]));
    polygon(ctx, mix(fc, [255, 255, 255], .22), poly);
    for (const k of [.34, .64]) {
      const s0: [number, number] = [lerp(C[0], A[0], k), lerp(C[1], A[1], k)], s1: [number, number] = [lerp(C[0], Bp[0], k), lerp(C[1], Bp[1], k)];
      const mid: [number, number] = [(s0[0] + s1[0]) / 2 + ch * .1, (s0[1] + s1[1]) / 2];
      lines(ctx, shade(fc, .74), false, P([s0, mid, s1]), wd2);
    }
    lines(ctx, [255, 255, 255, 60], false, P(pts.slice(0, 6)), wd1);
    const emblem: [number, number] = [(A[0] + Bp[0] + C[0]) / 3, 0];
    circle(ctx, mix(fc, [255, 255, 255], .62), tf(emblem), ch * .28 * K); circle(ctx, fc, tf(emblem), ch * .15 * K);
    polygon(ctx, cloth, poly, wd1);
    lines(ctx, [242, 249, 255, 150], false, P(pts.slice(16)), wd1);
    if (ti >= 1) {
      const bx = L / 2 + bsL * .82;
      const j1: [number, number] = [mx + 2, 0], j2: [number, number] = [bx, 0], j3: [number, number] = [mx + L * .17, -wd * (.5 + .05 * ti)];
      const jp: Array<[number, number]> = [j1, j2];
      for (let i = 1; i <= 6; i++) { const t = i / 6; jp.push([j2[0] + (j3[0] - j2[0]) * t + Math.sin(t * Math.PI) * ch * .14, j2[1] + (j3[1] - j2[1]) * t]); }
      jp.push(j3);
      for (let i = 5; i >= 0; i--) { const t = i / 6; jp.push([j3[0] + (j1[0] - j3[0]) * t, j3[1] + (j1[1] - j3[1]) * t + Math.sin(t * Math.PI) * wd * .1]); }
      polygon(ctx, [20, 16, 12], P(jp.map(p => [p[0] + 1.0, p[1] + 1.4] as [number, number])));
      polygon(ctx, mix(fc, [255, 255, 255], .4), P(jp));
      lines(ctx, shade(fc, .78), false, P([j1, j3]), wd2);
      polygon(ctx, cloth, P(jp), wd1);
    }
    line(ctx, [64, 42, 24], tf(A), tf(Bp), Math.trunc(1.6 * K));
    line(ctx, [152, 108, 62], tf(A), tf(Bp), Math.max(1, Math.trunc(.6 * K)));
    line(ctx, [64, 42, 24], tf([mx, -wd - 1]), tf([mx, wd + 1]), Math.trunc(1.2 * K));
    circle(ctx, [64, 42, 24], tf([mx, 0]), Math.trunc(2.1 * K));
    circle(ctx, [136, 96, 54], tf([mx, 0]), Math.trunc(3.0 * K), wd1);
    circle(ctx, [40, 28, 18], tf([mx, 0]), Math.trunc(1.2 * K));
    if (ti >= 3) {
      const ta: [number, number] = [mx - ch * .55, -wd * .62], tb: [number, number] = [mx + bil * .8, -wd * .08], tc: [number, number] = [mx - ch * .1, wd * .58];
      polygon(ctx, [250, 250, 245], P([ta, tb, tc])); polygon(ctx, cloth, P([ta, tb, tc]), wd1);
    }
    pennant(mx, 8 + ti * 1.8, 2.6);
    mainMx = mx;
    masts.push({ mx, wd, ch });
  } else if (kind === 'brig' || kind === 'boarder') {
    const layouts: Array<Array<[number, number, number]>> = [
      [[1, 1.45, 6]], [[-7, 1.35, 5.5], [8, 1.6, 6.5]], [[-9, 1.5, 6], [6, 1.9, 7.5]], [[-13, 1.5, 6.5], [0, 2.0, 8], [13, 1.75, 7]],
    ];
    const lay = layouts[ti]!;
    if (ti >= 2) for (const sg of [1, -1]) {
      const j0: [number, number] = [L / 2 - 7, sg * 1.2], j1: [number, number] = [L / 2 + bsL * .76, 0], j2: [number, number] = [L / 2 + 1, sg * (B * .36 + 1)];
      const jp: Array<[number, number]> = [j0, [lerp(j0[0], j2[0], .5) + 1.2, lerp(j0[1], j2[1], .5) + sg * 1.1], j2, [lerp(j2[0], j1[0], .5) + 1.0, lerp(j2[1], j1[1], .5)]];
      polygon(ctx, [20, 16, 12], P(jp.map(p => [p[0] + 1.0, p[1] + 1.3] as [number, number])));
      polygon(ctx, mix(fc, [255, 255, 255], .24), P(jp));
      lines(ctx, shade(fc, .78), false, P([j0, j2]), wd2);
      polygon(ctx, cloth, P(jp), wd1);
    }
    const bil = 4 + ti * .7;
    for (const [mx, wf, ch] of lay) { const wd = Math.min(B * wf, 33); squareSail(mx, wd, ch, bil, wf); masts.push({ mx, wd, ch }); }
    mainMx = lay[lay.length - 1]![0];
    pennant(mainMx, 10 + ti * 2, 3);
  } else {
    const tabel: Array<Array<[number, number, number]>> = [
      [[-L * .21, 1.0, 5.2], [L * .02, 1.28, 6.4], [L * .27, 1.0, 5.2]],
      [[-L * .21, 1.08, 5.6], [L * .02, 1.42, 7.0], [L * .27, 1.1, 5.6]],
      [[-L * .21, 1.16, 6.0], [L * .02, 1.55, 7.6], [L * .27, 1.2, 6.1]],
      [[-L * .21, 1.22, 6.4], [L * .02, 1.64, 8.1], [L * .27, 1.28, 6.5]],
    ];
    const bil = 4.5 + ti * .75, lay = tabel[ti]!;
    if (ti >= 2) for (const sg of [1, -1]) {
      const j0: [number, number] = [L * .34, sg * 1.3], j1: [number, number] = [L / 2 + bsL * .76, 0], j2: [number, number] = [L * .41, sg * B * .42];
      const jp: Array<[number, number]> = [j0, [lerp(j0[0], j2[0], .5) + 1.2, lerp(j0[1], j2[1], .5) + sg * 1.2], j2, [lerp(j2[0], j1[0], .5) + 1.0, lerp(j2[1], j1[1], .5)]];
      polygon(ctx, [20, 16, 12], P(jp.map(p => [p[0] + 1.0, p[1] + 1.3] as [number, number])));
      polygon(ctx, mix(fc, [255, 255, 255], .28), P(jp));
      lines(ctx, shade(fc, .78), false, P([j0, j2]), wd2);
      polygon(ctx, cloth, P(jp), wd1);
    }
    for (const [mx, wf, ch] of lay) { const wd = Math.min(B * wf, 34); squareSail(mx, wd, ch, bil, wf); masts.push({ mx, wd, ch }); }
    if (ti >= 1) for (const [mx] of [lay[0]!, lay[2]!]) pennant(mx, 6 + ti * 1.2, 1.8);
    // big stern banner trailing behind the stern castle
    const sx = -L / 2 - .5, fl = 10 + ti * 2, fw = 3.4;
    const fp: Array<[number, number]> = [[sx, -fw], [sx - fl * .5, -fw * 1.15], [sx - fl, -fw * .7], [sx - fl * .82, 0], [sx - fl, fw * .7], [sx - fl * .5, fw * 1.15], [sx, fw]];
    polygon(ctx, [20, 16, 12], P(fp.map(p => [p[0] + .7, p[1] + 1.0] as [number, number])));
    polygon(ctx, fc, P(fp));
    lines(ctx, GOLD, false, P([[sx - fl * .4, -fw * .55], [sx - fl * .55, 0], [sx - fl * .4, fw * .55]]), wd1);
    lines(ctx, shade(fc, .62), true, P(fp), wd1);
    circle(ctx, mix(fc, [255, 255, 255], .68), tf([sx - fl * .55, 0]), Math.trunc(1.1 * K));
    mainMx = L * .02;
    pennant(mainMx, 14 + ti * 2, 3.2);
  }
  // ---- winter / New Year: snow on the bowsprit, a gold star and streamers on the main mast
  circle(ctx, [246, 252, 255], tf([L / 2 + bsL, 0]), Math.trunc(1.5 * K));
  const [hx, hy] = tf([mainMx, 0]);
  line(ctx, [110, 220, 255], [hx - 1 * K, hy + 1 * K], [hx - 7 * K, hy + 6 * K], Math.max(1, Math.trunc(1.1 * K)));
  line(ctx, [255, 120, 180], [hx + 1 * K, hy + 1 * K], [hx + 7 * K, hy + 5 * K], Math.max(1, Math.trunc(1.1 * K)));
  const starPts: Array<[number, number]> = [];
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = (i % 2 ? 2.0 : 4.3) * K; starPts.push([hx + Math.cos(a) * r, hy - 3 * K + Math.sin(a) * r]); }
  circle(ctx, [255, 226, 130, 90], [hx, hy - 3 * K], 6 * K);
  polygon(ctx, [255, 214, 96], starPts);
  polygon(ctx, [255, 246, 190], starPts, Math.max(1, Math.trunc(.8 * K)));
  circle(ctx, [255, 240, 170], [hx, hy - 3 * K], 1.4 * K);
  // ---- shadow silhouette
  const { cv: shv, ctx: sctx } = makeCanvas(SW, SH);
  polygon(sctx, [0, 20, 40, 90], P(hullPoly(d, 1.05, 1.1)));
  line(sctx, [0, 20, 40, 70], tf([L / 2 - 5, 0]), tf([L / 2 + bsL, 0]), Math.trunc(2.2 * K));
  for (const m of masts) line(sctx, [0, 20, 40, 60], tf([m.mx, -m.wd]), tf([m.mx, m.wd]), Math.trunc(m.ch * K * .9));
  const out = { sprite: cv, shadow: shv }; cache.set(key, out); return out;
}
export function clearShipCache() { cache.clear(); }

// ---- HUD build icons: clean side-view silhouettes tinted with the faction colour
const icons = new CanvasLru<Canvas>(4 * 1024 * 1024, canvasBytes, 256);
export function shipIcon(kindRaw: string, col: RGB, size: number): Canvas {
  const kind = kindRaw in CLS ? kindRaw : 'brig';
  const sz = Math.max(12, Math.round(size)), key = `${kind},${col[0]},${col[1]},${col[2]},${sz}`;
  const hit = icons.get(key); if (hit) return hit;
  const { cv, ctx } = makeCanvas(sz, sz);
  ctx.scale(sz / 100, sz / 100);
  const dark = shade(col, .42), mid = col, lite = mix(col, [255, 255, 255], .42), sail = mix(col, [252, 248, 236], .62), sailL = mix(col, [255, 255, 255], .82);
  const ink: RGB = [26, 20, 16];
  const mast = (x: number, y0: number, y1: number) => { line(ctx, ink, [x, y0], [x, y1], 3.0); line(ctx, [150, 104, 60], [x, y0], [x, y1], 1.4); };
  const sq = (x: number, y0: number, y1: number, w: number, bill = 7) => {
    const xs0 = x - w * .42, xs1 = x + w * .5;
    const pts: Array<[number, number]> = [[xs0, y0], [xs1, y0], [xs1 + bill * .55, (y0 + y1) / 2], [xs1, y1], [xs0, y1], [xs0 - bill * .35, (y0 + y1) / 2]];
    polygon(ctx, [20, 16, 12], pts.map(p => [p[0] + 1.2, p[1] + 1.6] as [number, number]));
    polygon(ctx, sail, pts);
    lines(ctx, dark, false, [[xs0 + w * .3, y0], [xs0 + w * .32, y1]], 1.2);
    lines(ctx, mid, true, pts, 1.5);
  };
  const flagAt = (x: number, y: number, len = 14) => {
    polygon(ctx, ink, [[x + 1, y - 1], [x - len + 1, y + 2], [x - len + 1, y + 5], [x + 1, y + 2]]);
    polygon(ctx, mid, [[x, y], [x - len, y + 3], [x - len, y + 7], [x, y + 3]]);
  };
  if (kind === 'sloop') {
    // sleek low hull, single mast, big lateen sail
    polygon(ctx, dark, [[8, 60], [14, 72], [58, 74], [84, 66], [96, 58], [86, 58], [60, 62], [18, 60]]);
    polygon(ctx, mid, [[10, 58], [18, 67], [60, 68], [86, 62], [94, 58], [80, 56], [20, 55]]);
    line(ctx, [60, 42, 24], [80, 57], [97, 44], 2.6);
    mast(46, 58, 16);
    // lateen sail
    polygon(ctx, [20, 16, 12], ([[29, 24], [82, 17], [54, 58]] as Array<[number, number]>).map(p => [p[0] + 1.2, p[1] + 1.6] as [number, number]));
    polygon(ctx, sail, [[28, 22], [80, 15], [52, 56]]);
    lines(ctx, dark, false, [[40, 49], [72, 23]], 1.3);
    polygon(ctx, mid, [[28, 22], [80, 15], [52, 56]], 1.8);
    // jib
    polygon(ctx, sailL, [[80, 48], [95, 43], [72, 30]]);
    polygon(ctx, mid, [[80, 48], [95, 43], [72, 30]], 1.3);
    flagAt(46, 16, 13);
  } else if (kind === 'brig' || kind === 'boarder') {
    // two-mast brig with stern cabin (the boarder adds boarding hooks at the bow)
    polygon(ctx, dark, [[6, 56], [12, 72], [78, 72], [95, 59], [88, 58], [76, 63], [16, 62], [8, 50]]);
    polygon(ctx, mid, [[7, 53], [13, 53], [16, 64], [76, 64], [92, 58], [84, 57], [20, 56]]);
    rect(ctx, shade(mid, .78), 6, 44, 20, 13, 0, 2); rect(ctx, mid, 5, 42, 20, 12, 0, 2);
    rect(ctx, mix(col, [255, 236, 170], .7), 9, 48, 3.4, 3.4); rect(ctx, mix(col, [255, 236, 170], .7), 17, 48, 3.4, 3.4);
    mast(36, 58, 12); mast(64, 58, 16);
    sq(36, 15, 40, 27); sq(64, 19, 45, 29);
    polygon(ctx, sailL, [[63, 44], [79, 43], [66, 32]]); polygon(ctx, mid, [[63, 44], [79, 43], [66, 32]], 1.2);
    flagAt(64, 16, 14);
    if (kind === 'boarder') { line(ctx, ink, [88, 60], [98, 58], 2.6); line(ctx, ink, [98, 58], [96, 67], 2.2); circle(ctx, GOLD, [88, 60], 3.2); }
  } else {
    // galleon: long heavy hull, tall ornate stern castle, three masts
    polygon(ctx, dark, [[11, 60], [15, 76], [84, 76], [97, 62], [92, 60], [82, 66], [22, 66], [13, 44]]);
    polygon(ctx, mid, [[12, 57], [18, 57], [22, 67], [82, 67], [95, 61], [88, 59], [26, 60], [15, 44]]);
    rect(ctx, shade(mid, .74), 14, 40, 27, 20, 0, 2); rect(ctx, mid, 12, 37, 28, 19, 0, 2);
    rect(ctx, GOLD, 12, 37, 28, 2.4); rect(ctx, GOLD, 12, 53, 28, 2);
    for (let i = 0; i < 3; i++) rect(ctx, [255, 228, 150], 17 + i * 8, 43, 4, 5, 0, 1);
    line(ctx, [60, 42, 24], [86, 62], [98, 50], 3);
    mast(38, 62, 10); mast(58, 62, 10); mast(77, 60, 16);
    sq(38, 12, 34, 21, 5); sq(58, 10, 38, 24, 6); sq(77, 16, 45, 26, 7);
    polygon(ctx, sailL, [[84, 58], [97, 46], [78, 36]]); polygon(ctx, mid, [[84, 58], [97, 46], [78, 36]], 1.3);
    flagAt(58, 10, 16); flagAt(77, 16, 12); flagAt(38, 12, 10);
    polygon(ctx, mid, [[13, 33], [2, 31], [2, 38], [13, 39]]);
  }
  icons.set(key, cv); return cv;
}
export function clearShipIconCache() { icons.clear(); }
