// 0.15 island structure sprites: forts, watchtowers and harbour docks. Winter / New Year styling, cached per (kind, owner).
import { FDARK, FCOL, NEUTRAL, clamp, lerp, mix, shade, type RGB } from '../core';
import { Rng } from '../rng';
import { circle, ellipse, line, lines, makeCanvas, polygon, rect, type Canvas, type Color, type Pt } from '../draw';
import { rock } from './helpers';
import { NEW_YEAR_LIGHTS, pine } from './festive';
import { CanvasLru, canvasBytes } from './cache';

const cache = new CanvasLru<Canvas>(8 * 1024 * 1024, canvasBytes, 128);
export const STRUCT_KK = 2, STRUCT_SIZE = 88 * STRUCT_KK;

const KINDS = ['fort', 'tower', 'dock'] as const;
const normKind = (k: string): string => ((KINDS as readonly string[]).includes(k) ? k : 'fort');

export function structSprite(kindRaw: string, owner: number): Canvas {
  const kind = normKind(kindRaw);
  const own = clamp(Math.trunc(owner), 0, NEUTRAL);
  const key = `${kind},${own}`;
  const hit = cache.get(key); if (hit) return hit;
  const KK = STRUCT_KK, S = STRUCT_SIZE, c = S >> 1;
  const { cv, ctx } = makeCanvas(S, S);
  const neutral = own === NEUTRAL;
  const fc: RGB | null = neutral ? null : (FCOL[own] ?? null);
  const accent: RGB = fc ?? [36, 34, 38];                       // black pennant for unclaimed structures
  const accentD: RGB = neutral ? [18, 16, 20] : (FDARK[own] ?? shade(accent, .62));
  const accentL: RGB = neutral ? [76, 74, 80] : mix(accent, [255, 255, 255], .4);
  const stone: RGB = neutral ? [150, 150, 156] : [176, 172, 164];
  const stoneD: RGB = neutral ? [92, 94, 102] : [112, 108, 110];
  const stoneL: RGB = neutral ? [196, 198, 204] : [220, 218, 212];
  const wood: RGB = neutral ? [118, 110, 100] : [146, 104, 60];
  const woodD: RGB = neutral ? [74, 70, 64] : [92, 64, 36];
  const woodL: RGB = neutral ? [164, 156, 146] : [190, 146, 90];
  const roofC: RGB = neutral ? [84, 88, 100] : mix(fc ?? accent, [206, 96, 62], .14);
  const roofD = shade(roofC, .58), roofL = mix(roofC, [255, 255, 255], .42);
  const gold: RGB = [246, 202, 82], goldD: RGB = [182, 134, 38];
  const snow: RGB = [246, 251, 255], snowS: RGB = [206, 226, 242];
  const iron: RGB = [70, 74, 86], ironL: RGB = [132, 138, 152];
  const ink: RGB = [26, 20, 18];
  const lw = Math.max(1, KK >> 1);
  const rng = new Rng(own * 197 + (kind === 'fort' ? 11 : kind === 'tower' ? 23 : 37) + 7);

  const T = (x: number, y: number): [number, number] => [c + x * KK, c + y * KK];
  const cc = (cl: Color, p: Pt, r: number, w = 0) => circle(ctx, cl, p, r * KK, w);
  const rr = (cl: Color, x: number, y: number, w: number, h: number, border = 0, rad = 0) => { const [px, py] = T(x, y); rect(ctx, cl, px, py, w * KK, h * KK, border, rad); };
  const ln = (cl: Color, a: Pt, b: Pt, w = 1) => line(ctx, cl, T(a[0], a[1]), T(b[0], b[1]), w);
  const pg = (cl: Color, pts: readonly Pt[], w = 0) => polygon(ctx, cl, pts.map(p => T(p[0], p[1])), w);
  const pgs = (pts: readonly Pt[], dx = 1.2, dy = 1.6, cl: Color = [16, 14, 20, 80]) => polygon(ctx, cl, pts.map(p => T(p[0] + dx, p[1] + dy)));
  const glow = (x: number, y: number, r: number, colr: RGB = [255, 214, 110]) => {
    const [px, py] = T(x, y);
    circle(ctx, [colr[0], colr[1], colr[2], 64], [px, py], r * 2.1 * KK);
    circle(ctx, colr, [px, py], r * KK); circle(ctx, [255, 248, 214], [px, py], r * .5 * KK);
  };
  const tree = (x: number, y: number, px: number, lights = false) => { const [tx, ty] = T(x, y); pine(ctx, tx, ty, px, rng, lights); };

  // snowy rocky islet base shared by all three structures
  const islet = (ix: number, iy: number, R: number) => {
    const [px, py] = T(ix, iy), rad = R * KK, k = R / 29;
    circle(ctx, [16, 20, 26, 80], [px + 2 * KK, py + 3 * KK], rad + 2.5 * KK);
    circle(ctx, [110, 146, 174], [px, py], rad + 1.5 * KK);                 // frozen rim
    circle(ctx, [170, 202, 222], [px, py], rad);                            // icy shore
    circle(ctx, [204, 224, 240], [px - KK, py - KK], rad - 2 * KK);
    circle(ctx, [238, 246, 253], [px, py], rad - 4 * KK);                   // snow blanket
    const n = Math.round(R * .5);
    for (let i = 0; i < n; i++) {
      const a = rng.random() * 6.28, rd = rng.random() * (R - 5) * KK;
      circle(ctx, i % 2 ? snowS : [251, 253, 255], [px + Math.cos(a) * rd, py + Math.sin(a) * rd], rng.uniform(2.0, 4.2) * KK * k);
    }
    for (let i = 0; i < 9; i++) {
      const a = i * Math.PI / 4.5 + rng.uniform(-.16, .16) + .3, rd = (R - .4 + rng.uniform(-1.2, 1.0)) * KK;
      rock(ctx, px + Math.cos(a) * rd, py + Math.sin(a) * rd, rng.uniform(2.6, 3.8) * KK * k, rng, neutral ? [104, 106, 116] : [100, 98, 110], i % 2 === 0);
    }
  };

  // faction pennant on a pole (plain dark flag for neutral)
  const pennant = (x: number, y: number, h: number, len: number, dir = 1) => {
    const [px, py] = T(x, y), top = py - h * KK;
    line(ctx, [34, 26, 20], [px, py], [px, top], Math.max(2, Math.round(1.2 * KK)));
    if (!neutral) { circle(ctx, [255, 216, 120, 60], [px, top], 4.2 * KK); circle(ctx, gold, [px, top], 1.25 * KK); circle(ctx, [255, 248, 210], [px, top], .55 * KK); }
    else { circle(ctx, shade(stone, .9), [px, top], 1.1 * KK); }
    const wv = 1.2 * KK, dx = dir * len * KK;
    const pts: Array<[number, number]> = [[px, top + 1.2 * KK], [px + dx * .5, top + .7 * KK + wv], [px + dx, top + 1.8 * KK + wv * .4], [px + dx * .5, top + 3.7 * KK + wv], [px, top + 4.6 * KK]];
    polygon(ctx, ink, pts.map(p => [p[0] + 1, p[1] + 1.4] as [number, number]));
    polygon(ctx, accent, pts);
    lines(ctx, accentD, true, pts, lw);
    if (!neutral) {
      circle(ctx, accentL, [px + dx * .42, top + 2.5 * KK], Math.max(1, .85 * KK));
      line(ctx, snow, [px + 1, top + 1.5 * KK], [px + dx * .48, top + 1.9 * KK], lw);
    } else line(ctx, [96, 94, 100], [px + 1, top + 1.6 * KK], [px + dx * .5, top + 2.1 * KK], lw);
  };

  // heavy iron cannon on a timber carriage, pointing along angle a (radians) from local (x, y)
  const gun = (x: number, y: number, a: number, len: number) => {
    const dx = Math.cos(a), dy = Math.sin(a), nx = -dy, ny = dx;
    const c0 = T(x, y), c1 = T(x + dx * len, y + dy * len);
    // carriage + snow drift underneath
    const [bx, by] = T(x - dx * 1.6, y - dy * 1.6);
    ellipse(ctx, [16, 18, 22, 80], bx + 1.5 * KK, by + 2.0 * KK, 7 * KK, 5.4 * KK);
    circle(ctx, woodD, [bx, by], 3.4 * KK, lw);
    circle(ctx, wood, [bx, by], 2.4 * KK);
    circle(ctx, snow, [bx - .5 * KK, by - 1.0 * KK], 1.1 * KK);
    // tapered barrel
    const w0 = 2.3 * KK, w1 = 1.55 * KK;
    const bp: Array<[number, number]> = [[c0[0] + nx * w0, c0[1] + ny * w0], [c0[0] - nx * w0, c0[1] - ny * w0], [c1[0] - nx * w1, c1[1] - ny * w1], [c1[0] + nx * w1, c1[1] + ny * w1]];
    polygon(ctx, ink, bp.map(p => [p[0] + 1, p[1] + 1.5] as [number, number]));
    polygon(ctx, [38, 42, 52], bp);
    line(ctx, ironL, [c0[0] - nx * w0 * .4, c0[1] - ny * w0 * .4], [c1[0] - nx * w1 * .4, c1[1] - ny * w1 * .4], Math.max(1, Math.round(.9 * KK)));
    for (const k of [.34, .76]) {
      const mx = lerp(c0[0], c1[0], k), my = lerp(c0[1], c1[1], k), w = lerp(w0, w1, k) + .5 * KK;
      line(ctx, ink, [mx + nx * w, my + ny * w], [mx - nx * w, my - ny * w], Math.max(2, Math.round(1.5 * KK)));
      line(ctx, iron, [mx + nx * w, my + ny * w], [mx - nx * w, my - ny * w], Math.max(1, Math.round(.8 * KK)));
    }
    // muzzle rim and dark bore
    const [mx0, my0] = T(x + dx * len, y + dy * len);
    circle(ctx, ink, [mx0, my0], 1.9 * KK); circle(ctx, iron, [mx0, my0], 1.3 * KK); circle(ctx, [14, 12, 14], [mx0, my0], .8 * KK);
    // snow dusting on the breech
    const [sx, sy] = T(x + dx * .8 - nx * 1.1, y + dy * .8 - ny * 1.1);
    circle(ctx, snow, [sx, sy], .85 * KK);
  };

  if (kind === 'fort') {
    // ---- squat stone gun battery
    islet(0, 1, 29.5);
    tree(-19, -15, 27, !neutral);
    // stone foundation apron
    const [ax, ay] = T(0, 1);
    ellipse(ctx, [16, 20, 28, 80], ax + 2 * KK, ay + 3 * KK, 54 * KK, 46 * KK);
    circle(ctx, stoneD, [ax, ay], 24.5 * KK);
    const [bx0, by0] = T(0, 0);
    circle(ctx, stone, [bx0, by0], 23 * KK);
    circle(ctx, stoneL, [bx0 - .8 * KK, by0 - .8 * KK], 19 * KK);
    for (let i = 0; i < 10; i++) {
      const a = i * Math.PI / 5 + .2;
      const [qx, qy] = T(Math.cos(a) * 22.2, 1 + Math.sin(a) * 22.2);
      circle(ctx, i % 2 ? snow : snowS, [qx, qy], rng.uniform(1.4, 2.4) * KK);
    }
    for (let i = 0; i < 9; i++) {
      const a = i * Math.PI / 4.5 + .55;
      const [qx, qy] = T(Math.cos(a) * 20.0, 1 + Math.sin(a) * 20.0);
      circle(ctx, snowS, [qx, qy], rng.uniform(1.8, 2.8) * KK);
      circle(ctx, snow, [qx - .4 * KK, qy - .4 * KK], rng.uniform(1.1, 1.8) * KK);
    }
    // bastion wall drum + packed-snow courtyard
    circle(ctx, stoneD, [bx0, by0], 18.5 * KK);
    const [cx1, cy1] = T(0, -.6);
    circle(ctx, stone, [cx1, cy1], 17 * KK);
    const [yx0, yy0] = T(0, 0);
    circle(ctx, [92, 98, 108], [yx0, yy0], 12.6 * KK);
    const [yx1, yy1] = T(0, -.6);
    circle(ctx, [222, 234, 246], [yx1, yy1], 11.6 * KK);
    for (let i = 0; i < 6; i++) {
      const a = i * 1.05 + .3;
      ln([196, 214, 232], [Math.cos(a) * 2, -.6 + Math.sin(a) * 2], [Math.cos(a) * 10.5, -.6 + Math.sin(a) * 10.5], lw);
    }
    // snow-capped merlons around the rim, with New Year lights for owned forts
    const nm = 12;
    for (let i = 0; i < nm; i++) {
      const a = i * Math.PI * 2 / nm + .26, mx = Math.cos(a) * 16.6, my = Math.sin(a) * 16.6;
      const [px, py] = T(mx, my);
      rect(ctx, [20, 24, 32, 80], px - 2.5 * KK + 1, py - 2.7 * KK + 1.5, 5.0 * KK, 5.4 * KK, 0, 0);
      rect(ctx, stoneD, px - 2.5 * KK, py - 2.7 * KK, 5.0 * KK, 5.4 * KK, lw, 0);
      rect(ctx, stoneL, px - 1.7 * KK, py - 2.1 * KK, 3.4 * KK, 4.2 * KK, 0, 0);
      rect(ctx, snow, px - 2.2 * KK, py - 2.7 * KK, 4.4 * KK, 2.0 * KK, 0, 0);
      if (!neutral && i % 2 === 0) {
        const lc = NEW_YEAR_LIGHTS[i % NEW_YEAR_LIGHTS.length]!;
        circle(ctx, [lc[0], lc[1], lc[2], 70], [px, py - 3.0 * KK], 2.3 * KK);
        circle(ctx, lc, [px, py - 3.0 * KK], 1.05 * KK);
        circle(ctx, [255, 248, 214], [px, py - 3.1 * KK], .45 * KK);
      }
    }
    // central gun house with an owner-coloured snow-capped hip roof
    const kx = 0, ky = -1, kw = 14, kh = 11;
    rr([20, 24, 34, 80], kx - kw / 2 + 1, ky - kh / 2 + 1.6, kw, kh, 0, 2);
    rr(stoneD, kx - kw / 2, ky - kh / 2, kw, kh, 0, 2);
    rr(stone, kx - kw / 2 + 1.1, ky - kh / 2 + 1.1, kw - 2.2, kh - 2.2, 0, 2);
    for (let i = 1; i < 4; i++) ln(stoneD, [kx - kw / 2 + 1.4, ky - kh / 2 + i * kh / 4], [kx + kw / 2 - 1.4, ky - kh / 2 + i * kh / 4], lw);
    // merlons along the back edge of the gun house
    for (let i = 0; i < 4; i++) {
      const mx = kx - kw / 2 + (i * 2 + .35) * kw / 8;
      rr(stoneL, mx, ky - kh / 2 - 1.0, kw * .13, 1.9, lw, 0);
      rr(snow, mx - .1, ky - kh / 2 - 1.0, kw * .13 + .2, .9, 0, 0);
    }
    const rw = kw * .94, rh = kh * .9, ex = kx - rw / 2, ey = ky - rh / 2;
    const q: Array<[number, number]> = [[ex, ey], [ex + rw, ey], [ex + rw, ey + rh], [ex, ey + rh]];
    const apex: [number, number] = [kx, ky];
    const qp = q.map(p => T(p[0], p[1])), ap = T(kx, ky);
    polygon(ctx, ink, qp.map(p => [p[0] + 1.2, p[1] + 1.6] as [number, number]));
    polygon(ctx, roofL, [qp[0]!, qp[1]!, ap]);
    polygon(ctx, roofC, [qp[1]!, qp[2]!, ap]);
    polygon(ctx, shade(roofC, .76), [qp[2]!, qp[3]!, ap]);
    polygon(ctx, roofD, [qp[3]!, qp[0]!, ap]);
    for (const k of [.4, .68]) lines(ctx, shade(roofC, .72), true, q.map(p => T(lerp(apex[0], p[0], k), lerp(apex[1], p[1], k))), lw);
    for (const p of q) line(ctx, shade(roofC, .72), ap, T(p[0], p[1]), lw);
    // snow dusted over the roof faces
    polygon(ctx, [250, 253, 255], [qp[0]!, qp[1]!, T(lerp(q[0]![0], apex[0], .52), lerp(q[0]![1], apex[1], .52)), T(q[0]![0] + .3, lerp(q[0]![1], q[3]![1], .28))]);
    polygon(ctx, [246, 251, 255, 150], [qp[1]!, T(lerp(q[1]![0], apex[0], .44), lerp(q[1]![1], apex[1], .44)), ap]);
    for (const p of q) cc(snow, T(lerp(p[0], apex[0], .1), lerp(p[1], apex[1], .1)), 1.25);
    polygon(ctx, ink, qp, lw);
    if (!neutral) { cc(goldD, ap, 2.2); cc(gold, ap, 1.4); cc([255, 246, 196], [ap[0] - .4 * KK, ap[1] - .4 * KK], .55); }
    else { cc(stoneD, ap, 1.9); cc(stoneL, [ap[0] - .3 * KK, ap[1] - .3 * KK], 1.0); }
    // three dark cannon barrels pointing out over the sea
    for (const a of [0.32, 1.36, 2.72]) gun(Math.cos(a) * 15.2, Math.sin(a) * 15.2 + .2, a, 11.5);
    // faction banner on the apron, snow drifts by the wall
    pennant(15.5, -12, 14, 8.5, 1);
    for (const [sx2, sy2] of [[-14, 12], [13, 14], [-2, -18]] as Array<[number, number]>) { const [px, py] = T(sx2, sy2); circle(ctx, snowS, [px, py], 2.6 * KK); circle(ctx, snow, [px - .4 * KK, py - .4 * KK], 1.7 * KK); }
  } else if (kind === 'tower') {
    // ---- tall slender watchtower
    islet(0, 1, 29);
    tree(-19, 15, 28, !neutral);
    // stepped circular stone plinth at the foot
    const bx = 4, by = 12, tx = 0, ty0 = 11, ty1 = -2, ty2 = -10;
    const [px0, py0] = T(bx, by);
    ellipse(ctx, [16, 20, 28, 70], px0 + 3 * KK, py0 + 4 * KK, 30 * KK, 22 * KK);
    circle(ctx, stoneD, [px0 + 1.4 * KK, py0 + 1.8 * KK], 13.6 * KK);
    circle(ctx, stoneD, [px0, py0], 13 * KK);
    circle(ctx, stone, [px0 - .5 * KK, py0 - .5 * KK], 11.8 * KK);
    circle(ctx, stoneL, [px0 - 1.2 * KK, py0 - 1.2 * KK], 7.2 * KK);
    for (let i = 0; i < 10; i++) {
      const a = i * Math.PI / 5;
      line(ctx, stoneD, [px0 + Math.cos(a) * 7.5 * KK, py0 + Math.sin(a) * 7.5 * KK], [px0 + Math.cos(a) * 11.4 * KK, py0 + Math.sin(a) * 11.4 * KK], lw);
    }
    for (let i = 0; i < 9; i++) { const a = i * Math.PI / 4.5 + .3; circle(ctx, snow, [px0 + Math.cos(a) * 10.2 * KK, py0 + Math.sin(a) * 10.2 * KK], 1.5 * KK); }
    // tapered shaft geometry (foot -> stone/wood joint -> gallery)
    const xc = (y: number) => lerp(bx, tx, clamp((by - y) / (by - ty2), 0, 1));
    const hwAt = (y: number) => y >= ty1 ? lerp(7.8, 6.2, clamp((ty0 - y) / (ty0 - ty1), 0, 1)) : lerp(6.2, 5.2, clamp((ty1 - y) / (ty1 - ty2), 0, 1));
    const qpts = (y0: number, y1: number, shrink = 0): Array<[number, number]> => [
      [xc(y0) - hwAt(y0) + shrink, y0], [xc(y0) + hwAt(y0) - shrink, y0],
      [xc(y1) + hwAt(y1) - shrink, y1], [xc(y1) - hwAt(y1) + shrink, y1]];
    // shaft shadow + stone lower stage
    pgs(qpts(ty0, ty2), 1.5, 1.6, [16, 20, 28, 62]);
    pg(stoneD, qpts(ty0, ty1)); pg(stone, qpts(ty0, ty1, 1.0));
    pg(stoneL, [[xc(ty0) - hwAt(ty0) + 1.2, ty0], [xc(ty0) - hwAt(ty0) + 3.6, ty0], [xc(ty1) - hwAt(ty1) + 3.2, ty1], [xc(ty1) - hwAt(ty1) + 1.2, ty1]]);
    for (const yy of [8.4, 5.2, 2.1]) ln(stoneD, [xc(yy) - hwAt(yy) + 1.6, yy], [xc(yy) + hwAt(yy) - 1.6, yy], lw);
    // lit arrow-slit window in the stone
    rr([64, 46, 28], xc(5.4) - 1.1, 4.0, 2.2, 3.2, 0, 1);
    rr([255, 214, 118], xc(5.4) - .6, 4.5, 1.2, 2.2, 0, 0);
    // wooden upper stage
    pg(woodD, qpts(ty1, ty2)); pg(wood, qpts(ty1, ty2, .9));
    pg(woodL, [[xc(ty1) - hwAt(ty1) + 1.1, ty1], [xc(ty1) - hwAt(ty1) + 3.1, ty1], [xc(ty2) - hwAt(ty2) + 2.6, ty2], [xc(ty2) - hwAt(ty2) + 1.1, ty2]]);
    for (const k of [-.55, -.05, .45]) ln(woodD, [xc(ty1) + k * hwAt(ty1), ty1], [xc(ty2) + k * hwAt(ty2), ty2], lw);
    // painted band in the owner colour (weathered wood when neutral)
    const bandPts: Array<[number, number]> = [[xc(-8.2) - hwAt(-8.2) + .3, -8.2], [xc(-8.2) + hwAt(-8.2) - .3, -8.2], [xc(-7.0) + hwAt(-7.0) - .3, -7.0], [xc(-7.0) - hwAt(-7.0) + .3, -7.0]];
    pg(neutral ? woodD : accent, bandPts); lines(ctx, neutral ? ink : accentD, true, bandPts.map(p => T(p[0], p[1])), lw);
    if (!neutral) ln(accentL, [xc(-8.0) - hwAt(-8.0) + .8, -8.0], [xc(-8.0) + hwAt(-8.0) - .8, -8.0], lw);
    // beam + snow ledge at the stone/wood joint and a mid beam
    ln(woodD, [xc(-4.4) - hwAt(-4.4) + .4, -4.4], [xc(-4.4) + hwAt(-4.4) - .4, -4.4], Math.max(2, Math.round(1.0 * KK)));
    ln(snow, [xc(ty1) - hwAt(ty1) - .3, ty1], [xc(ty1) + hwAt(ty1) + .3, ty1], Math.max(2, Math.round(1.3 * KK)));
    // warm lit window in the wooden stage
    const wx = xc(-3.3);
    rr([64, 46, 28], wx - 1.3, -4.7, 2.6, 3.2, 0, 1);
    rr([255, 214, 118], wx - .8, -4.2, 1.6, 2.2, 0, 0);
    glow(wx, -3.1, .9);
    // shaft side outlines
    ln(ink, [xc(ty0) - hwAt(ty0), ty0], [xc(ty2) - hwAt(ty2), ty2], lw);
    ln(ink, [xc(ty0) + hwAt(ty0), ty0], [xc(ty2) + hwAt(ty2), ty2], lw);
    // gallery deck with railing posts
    rr(ink, tx - 7.4, ty2 - 2.4, 14.8, 5.6, 0, 1.5);
    rr(woodD, tx - 6.8, ty2 - 1.9, 13.6, 4.4, 0, 1.5);
    rr(wood, tx - 6.0, ty2 - 1.4, 12.0, 3.2, 0, 1.2);
    ln(woodD, [tx - 5.8, ty2 - .2], [tx + 5.8, ty2 - .2], lw);
    for (const sx2 of [-6.4, 6.4]) {
      const [rx2, ry2] = T(tx + sx2, ty2 - .8);
      circle(ctx, [16, 18, 24, 70], [rx2 + 1, ry2 + 1.4 * KK], 2.0 * KK);
      circle(ctx, woodD, [rx2, ry2], 1.9 * KK); circle(ctx, woodL, [rx2 - .3 * KK, ry2 - .3 * KK], 1.1 * KK);
      circle(ctx, snow, [rx2 - .2 * KK, ry2 - .8 * KK], .95 * KK);
    }
    ln(snow, [tx - 6.6, ty2 + 2.1], [tx + 6.6, ty2 + 2.1], Math.max(1, lw));
    if (!neutral) {
      for (const lx of [-4.4, -1.5, 1.5, 4.4]) {
        const lc = NEW_YEAR_LIGHTS[(Math.abs(Math.round(lx * 10)) + own) % NEW_YEAR_LIGHTS.length]!;
        const [px, py] = T(tx + lx, ty2 + 2.6);
        circle(ctx, [lc[0], lc[1], lc[2], 70], [px, py], 2.2 * KK);
        circle(ctx, lc, [px, py], .95 * KK);
      }
    }
    // glowing lantern room
    const ly0 = -17.4, ly1 = ty2 - 1.2;
    const [gx, gy] = T(tx, (ly0 + ly1) / 2);
    circle(ctx, [255, 214, 110, 46], [gx, gy], 9.0 * KK);
    circle(ctx, [255, 214, 110, 72], [gx, gy], 5.6 * KK);
    rr(ink, tx - 4.2, ly0, 8.4, ly1 - ly0, 0, 1);
    rr([64, 46, 28], tx - 3.4, ly0 + .7, 6.8, ly1 - ly0 - 1.4, 0, 1);
    rr([255, 214, 118], tx - 2.7, ly0 + 1.2, 5.4, ly1 - ly0 - 2.4, 0, 1);
    rr([255, 244, 190], tx - 1.5, ly0 + 2.0, 3.0, ly1 - ly0 - 4.0, 0, 1);
    for (const sx2 of [-3.5, 0, 3.5]) ln([48, 34, 22], [tx + sx2, ly0 + .6], [tx + sx2, ly1 - .6], lw);
    ln([48, 34, 22], [tx - 3.6, (ly0 + ly1) / 2], [tx + 3.6, (ly0 + ly1) / 2], lw);
    rr(snow, tx - 4.4, ly1 - .7, 8.8, 1.3, 0, .6);
    // snow-capped conical roof
    const ey = ly0 - .2, ex0 = tx - 7.0, ex1 = tx + 7.0, py2 = -27.0;
    const roofPts: Array<[number, number]> = [[ex0, ey], [tx, py2], [ex1, ey]];
    pgs(roofPts, 1.0, 1.3, [16, 16, 22, 70]);
    pg(roofD, [[tx + 2.2, ey], [tx, py2], [ex1, ey]]);
    pg(roofL, [[ex0, ey], [tx, py2], [tx - .6, ey]]);
    pg(roofC, [[tx - .6, ey], [tx, py2], [tx + 2.2, ey]]);
    for (const [x1, k] of [[-4.2, .36], [-2.0, .62], [3.8, .4], [5.4, .2]] as Array<[number, number]>) ln(shade(roofC, .74), [tx, py2 + (ey - py2) * (1 - k)], [tx + x1, ey], lw);
    // snow cap on the left facet + bright ridge dusting
    pg(snow, [[ex0 + 1.0, ey - .4], [tx, py2 + .4], [tx - 1.0, ey - .4], [ex0 + 2.8, ey - 1.5]]);
    polygon(ctx, [244, 250, 255, 185], ([[tx - 1.2, ey - .3], [tx, py2 + 1.0], [tx + 1.3, ey - .7]] as Array<[number, number]>).map(p => T(p[0], p[1])));
    lines(ctx, ink, true, roofPts.map(p => T(p[0], p[1])), lw);
    ln(snow, [ex0 - .3, ey + .1], [ex1 + .3, ey + .1], Math.max(2, Math.round(1.3 * KK)));
    // finial and faction pennant from the peak
    const [fx2, fy2] = T(tx, py2);
    if (!neutral) { circle(ctx, goldD, [fx2, fy2], 2.4 * KK); circle(ctx, gold, [fx2, fy2], 1.5 * KK); circle(ctx, [255, 246, 196], [fx2 - .4 * KK, fy2 - .4 * KK], .6 * KK); }
    else { circle(ctx, stoneD, [fx2, fy2], 2.1 * KK); circle(ctx, stoneL, [fx2 - .3 * KK, fy2 - .3 * KK], 1.0 * KK); }
    pennant(tx, py2 + .5, 7.5, 8.0, 1);
    // snow drifts around the plinth
    for (const [sx2, sy2] of [[16, 16], [-14, 20], [-22, 4]] as Array<[number, number]>) { const [px, py] = T(sx2, sy2); circle(ctx, snowS, [px, py], 2.4 * KK); circle(ctx, snow, [px - .4 * KK, py - .4 * KK], 1.6 * KK); }
  } else {
    // ---- wooden harbour pier, boathouse and crane
    islet(-1, -8, 21.5);
    tree(-16.5, 4, 24, !neutral);
    // stone quay at the shoreline
    rr([16, 20, 28, 70], -5.2, 3.4, 17.6, 7.6, 0, 1.5);
    rr(stoneD, -5.5, 2.6, 18, 7.4, 0, 1.5);
    rr(stone, -4.6, 3.4, 16.2, 5.6, 0, 1.5);
    for (let i = 0; i < 4; i++) ln(stoneD, [-3.6 + i * 4, 3.4], [-3.6 + i * 4, 9.0], lw);
    rr(snow, -4.4, 3.4, 15.8, 1.5, 0, 1);
    // boathouse shed: timber walls, wide boat door, warm window, snowy owner-coloured gable roof
    const sx = -8.5, sy = -12.5, bw = 17, bh = 12;
    const [bpx, bpy] = T(sx, sy), wpx = bw * KK, hpx = bh * KK;
    rect(ctx, [14, 20, 28, 70], bpx - wpx / 2 + 2 * KK, bpy - hpx / 2 + 2.5 * KK, wpx, hpx, 0, 2);
    rect(ctx, woodD, bpx - wpx / 2, bpy - hpx / 2, wpx, hpx, 0, 2);
    rect(ctx, wood, bpx - wpx / 2 + 1.2 * KK, bpy - hpx / 2 + 1.2 * KK, wpx - 2.4 * KK, hpx - 2.4 * KK, 0, 2);
    for (let i = 1; i < 4; i++) line(ctx, woodD, [bpx - wpx / 2 + 1.6 * KK, bpy - hpx / 2 + i * hpx / 4], [bpx + wpx / 2 - 1.6 * KK, bpy - hpx / 2 + i * hpx / 4], lw);
    // wide boat door + warm lit side window
    rect(ctx, [52, 36, 22], bpx - wpx * .4, bpy + hpx * .02, wpx * .42, hpx * .42, lw, 1);
    line(ctx, woodD, [bpx - wpx * .19, bpy + hpx * .04], [bpx - wpx * .19, bpy + hpx * .42], lw);
    const [wlx, wly] = T(sx + 4.6, sy - .4);
    rect(ctx, [255, 208, 110, 80], wlx - 1.6 * KK, wly - 1.8 * KK, 5.2 * KK, 5.6 * KK, 0, 1);
    rect(ctx, [255, 214, 118], wlx, wly, 2.2 * KK, 2.4 * KK, 0, 1);
    glow(sx + 5.7, sy + .8, .85);
    // gable roof
    const g0: [number, number] = [bpx - wpx * .68, bpy - hpx * .3], g1: [number, number] = [bpx + wpx * .68, bpy - hpx * .3], g2: [number, number] = [bpx, bpy - hpx * 1.15];
    polygon(ctx, [16, 14, 20, 80], [g0, g2, g1].map(p => [p[0] + 1.5, p[1] + 1.8] as [number, number]));
    polygon(ctx, roofC, [g0, g2, g1]);
    polygon(ctx, roofL, [g0, g2, [bpx, g1[1]]]);
    polygon(ctx, roofD, [g2, g1, [bpx + wpx * .06, g1[1]]]);
    for (let i = 1; i < 4; i++) {
      const k = i / 4;
      line(ctx, shade(roofC, .82), [lerp(g0[0], g2[0], k), lerp(g0[1], g2[1], k)], [lerp(g1[0], g2[0], k), lerp(g1[1], g2[1], k)], lw);
    }
    polygon(ctx, [246, 252, 255, 210], [[g0[0] + wpx * .08, g0[1] - .4 * KK], g2, [g2[0] - wpx * .08, g0[1] - .4 * KK], [g0[0] + wpx * .22, g0[1] - 1.2 * KK]]);
    line(ctx, snow, [g0[0], g0[1] - .5 * KK], [g1[0], g1[1] - .5 * KK], Math.max(2, Math.round(1.4 * KK)));
    polygon(ctx, ink, [g0, g2, g1], lw);
    // roof-ridge flagpole with the owner pennant (plain dark for neutral)
    pennant(sx, sy - bh * 1.08, 8.0, 8.5, 1);
    // timber hoist crane beside the pier root
    const cxr = 11.5;
    line(ctx, [14, 24, 30, 70], T(cxr + .9, 3.2), T(cxr + .9, -16.5), Math.max(3, Math.round(2.0 * KK)));
    line(ctx, ink, T(cxr, 3), T(cxr, -17), Math.max(3, Math.round(2.0 * KK)));
    line(ctx, wood, T(cxr, 3), T(cxr, -17), Math.max(2, Math.round(1.1 * KK)));
    ln(woodD, [cxr, -8.5], [cxr - 4.4, 1.5], Math.max(2, Math.round(1.0 * KK)));
    line(ctx, ink, T(cxr, -16.2), T(cxr - 8.2, -12.8), Math.max(3, Math.round(1.8 * KK)));
    line(ctx, wood, T(cxr, -16.2), T(cxr - 8.2, -12.8), Math.max(2, Math.round(1.0 * KK)));
    ln(snow, [cxr - 1.2, -16.6], [cxr - 7.6, -13.6], Math.max(1, lw));
    { const [cnx, cny] = T(cxr, -17.2); circle(ctx, snow, [cnx - .3 * KK, cny], 1.2 * KK); }
    // rope + hanging cargo crate
    ln([188, 162, 112], [cxr - 7.6, -12.6], [cxr - 7.6, -6.0], lw);
    rr(woodD, cxr - 9.6, -6.0, 4.2, 4.2, lw, 0); rr(wood, cxr - 8.8, -5.2, 2.6, 2.6, 0, 0);
    rr(snow, cxr - 9.2, -6.0, 3.4, 1.3, 0, 0);
    // pier deck running out to sea
    const px0 = 1, px1 = 10, py0 = 6.5, py1 = 36;
    rr([14, 24, 40, 60], px0 + 1.6, py0 + 2.2, px1 - px0, py1 - py0, 0, 1);
    rr(ink, px0 - .6, py0, px1 - px0 + 1.2, py1 - py0, 0, 1);
    rr(woodD, px0, py0, px1 - px0, py1 - py0, 0, 1);
    rr(wood, px0 + 1.0, py0, px1 - px0 - 2.0, py1 - py0, 0, 1);
    for (let y = py0 + 2.2; y < py1 - 1; y += 2.4) ln(woodD, [px0 + .6, y], [px1 - .6, y], lw);
    for (let y = py0 + 1.6; y < py1 - 1; y += 5.2) ln([242, 249, 255], [px0 + 1.6, y], [px1 - 1.8, y], Math.max(1, Math.round(1.1 * KK)));
    ln(woodD, [px0 + .9, py0], [px0 + .9, py1], lw);
    ln(woodD, [px1 - .9, py0], [px1 - .9, py1], lw);
    // mooring posts with snow caps
    for (const y of [8, 16, 24, 32]) for (const x of [px0 + .2, px1 - .2]) {
      const [qx, qy] = T(x, y);
      circle(ctx, [16, 20, 28, 70], [qx + 1, qy + 1.6 * KK], 2.2 * KK);
      circle(ctx, woodD, [qx, qy], 2.0 * KK); circle(ctx, woodL, [qx - .3 * KK, qy - .3 * KK], 1.25 * KK);
      circle(ctx, snow, [qx - .3 * KK, qy - .9 * KK], .95 * KK);
    }
    // cargo crates on the quay
    rr(woodD, -4.6, 3.4, 4.2, 3.8, lw, 0); rr(wood, -3.9, 4.1, 2.8, 2.4, 0, 0); rr(snow, -4.2, 3.4, 3.4, 1.2, 0, 0);
    rr(woodD, -1.2, 5.4, 3.2, 2.8, lw, 0); rr(wood, -.6, 6.0, 2.0, 1.6, 0, 0); rr(snow, -.9, 5.4, 2.6, 1.0, 0, 0);
    // tiny moored rowboat beside the pier, with a rope to the nearest post
    const rx0 = T(px1 + 2.2, 17.6)[0], ry0 = T(px1 + 2.2, 17.6)[1];
    ellipse(ctx, [14, 24, 40, 70], rx0 + 1.2 * KK, ry0 + 1.6 * KK, 10.4 * KK, 5.4 * KK);
    ellipse(ctx, woodD, rx0, ry0, 10.2 * KK, 5.0 * KK);
    ellipse(ctx, wood, rx0 + .5 * KK, ry0 + .3 * KK, 9.2 * KK, 4.2 * KK);
    ellipse(ctx, [40, 28, 18], rx0 + 1.2 * KK, ry0 + 1.0 * KK, 7.0 * KK, 2.4 * KK);
    ellipse(ctx, woodL, rx0 + .3 * KK, ry0 - .1 * KK, 8.4 * KK, 1.6 * KK, lw);
    ellipse(ctx, snow, rx0 + .7 * KK, ry0 - .2 * KK, 7.0 * KK, 1.2 * KK);
    ln([188, 162, 112], [px1, 16.2], [px1 + 3.4, 18.4], lw);
    // snow drift on the shore edge
    for (const [sx2, sy2] of [[-17, -24], [13, -16], [-4, 10]] as Array<[number, number]>) { const [px, py] = T(sx2, sy2); circle(ctx, snowS, [px, py], 2.2 * KK); circle(ctx, snow, [px - .4 * KK, py - .4 * KK], 1.5 * KK); }
  }
  cache.set(key, cv); return cv;
}

// ---- HUD build-button icons: clean silhouettes tinted with the faction colour
const icons = new CanvasLru<Canvas>(2 * 1024 * 1024, canvasBytes, 128);
export function structIcon(kindRaw: string, col: RGB, size: number): Canvas {
  const kind = normKind(kindRaw);
  const sz = Math.max(12, Math.round(size));
  const key = `${kind},${col[0]},${col[1]},${col[2]},${sz}`;
  const hit = icons.get(key); if (hit) return hit;
  const { cv, ctx } = makeCanvas(sz, sz);
  ctx.scale(sz / 100, sz / 100);
  const ink: RGB = [26, 20, 16];
  const stone: RGB = [176, 172, 164], stoneD: RGB = [112, 108, 110], stoneL: RGB = [220, 218, 212];
  const wood: RGB = [146, 104, 60], woodD: RGB = [92, 64, 36], woodL: RGB = [190, 146, 90];
  const snow: RGB = [246, 251, 255];
  const gold: RGB = [246, 202, 82], goldD: RGB = [182, 134, 38];
  const dark = shade(col, .42), lite = mix(col, [255, 255, 255], .42);
  const roofC = mix(col, [212, 104, 70], .22), roofD = shade(roofC, .6), roofL = mix(roofC, [255, 255, 255], .42);
  const snowBase = (x: number, y: number, w: number, h: number) => {
    ellipse(ctx, [170, 202, 222], x, y, w, h);
    ellipse(ctx, [238, 246, 253], x + 3, y + 1.5, w - 6, h - 3);
  };
  const flag = (x: number, y: number, len: number, fh: number) => {
    polygon(ctx, ink, [[x + 1, y + 1], [x + len + 1, y + 2.5], [x + len * .6 + 1, y + fh * .5 + 1], [x + len + 1, y + fh + 1], [x + 1, y + fh + 1]]);
    polygon(ctx, col, [[x, y], [x + len, y + 1.5], [x + len * .6, y + fh * .5], [x + len, y + fh], [x, y + fh]]);
    lines(ctx, dark, true, [[x, y], [x + len, y + 1.5], [x + len * .6, y + fh * .5], [x + len, y + fh], [x, y + fh]], 1.2);
    line(ctx, snow, [x + 1, y + 1.6], [x + len * .7, y + 2.6], 1.4);
  };
  const barrel = (x0: number, y0: number, x1: number, y1: number) => {
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
    const p: Array<[number, number]> = [[x0 + nx * 4, y0 + ny * 4], [x0 - nx * 4, y0 - ny * 4], [x1 - nx * 2.8, y1 - ny * 2.8], [x1 + nx * 2.8, y1 + ny * 2.8]];
    polygon(ctx, ink, p.map(q => [q[0] + 1.2, q[1] + 1.6] as [number, number]));
    polygon(ctx, [46, 50, 60], p);
    line(ctx, [128, 134, 148], [x0 - nx * 1.4, y0 - ny * 1.4], [x1 - nx * 1.0, y1 - ny * 1.0], 1.6);
    circle(ctx, ink, [x1, y1], 3.2); circle(ctx, [70, 74, 86], [x1, y1], 2.2); circle(ctx, [14, 12, 14], [x1, y1], 1.2);
  };
  if (kind === 'fort') {
    snowBase(8, 70, 84, 18);
    // squat stone battery
    rect(ctx, ink, 17, 46, 68, 36, 0, 3);
    rect(ctx, stoneD, 20, 47, 64, 32, 0, 3);
    rect(ctx, stone, 23, 50, 58, 26, 0, 3);
    rect(ctx, stoneL, 25, 52, 12, 20, 0, 2);
    for (const y of [58, 66, 73]) line(ctx, stoneD, [24, y], [80, y], 2);
    // snow-capped merlons
    for (let i = 0; i < 5; i++) {
      const x = 20 + i * 12.4;
      rect(ctx, ink, x - 1, 37, 12, 12, 0, 1);
      rect(ctx, stone, x + 1, 39, 8.4, 9, 0, 1);
      rect(ctx, snow, x - 1, 36, 12, 5, 0, 2);
    }
    // gun ports with dark barrels pointing out over the sea
    rect(ctx, [40, 32, 22], 37, 60, 14, 18, 0, 2);
    line(ctx, woodD, [44, 61], [44, 77], 2);
    const wx = 64, wy = 55;
    circle(ctx, [255, 208, 110, 90], [wx, wy], 9);
    rect(ctx, [255, 214, 118], wx - 4, wy - 5, 8, 10, 0, 1);
    barrel(20, 64, 1, 68);
    barrel(82, 64, 99, 68);
    // owner-coloured trim band + banner
    rect(ctx, ink, 22, 78, 62, 2, 0, 0);
    rect(ctx, col, 22, 80, 60, 4, 0, 1);
    rect(ctx, dark, 22, 83, 60, 1.6, 0, 0);
    line(ctx, ink, [14, 72], [14, 16], 3.4); line(ctx, [60, 44, 26], [14, 72], [14, 16], 1.6);
    flag(14, 17, 22, 11);
    circle(ctx, goldD, [14, 16], 3.4); circle(ctx, gold, [14, 16], 2.2);
    polygon(ctx, ink, [[20, 47], [84, 47], [84, 49], [20, 49]]);
  } else if (kind === 'tower') {
    snowBase(20, 76, 60, 17);
    // stone drum base
    rect(ctx, ink, 27, 64, 46, 20, 0, 3);
    rect(ctx, stoneD, 29, 65, 42, 18, 0, 3);
    rect(ctx, stone, 32, 68, 36, 13, 0, 2);
    rect(ctx, stoneL, 34, 70, 10, 9, 0, 1);
    rect(ctx, snow, 28, 63, 44, 5, 0, 2);
    // stone lower shaft
    polygon(ctx, ink, [[34, 66], [66, 66], [60, 47], [40, 47]]);
    polygon(ctx, stoneD, [[35, 65], [65, 65], [59, 48], [41, 48]]);
    polygon(ctx, stone, [[37, 64], [63, 64], [58, 50], [42, 50]]);
    polygon(ctx, stoneL, [[37, 64], [44, 64], [45, 50], [42, 50]]);
    line(ctx, stoneD, [38, 58], [62, 58], 1.8); line(ctx, stoneD, [40, 53], [60, 53], 1.8);
    // wooden upper shaft with owner-colour band
    polygon(ctx, ink, [[40, 48], [60, 48], [57, 33], [43, 33]]);
    polygon(ctx, woodD, [[41, 47], [59, 47], [56, 34], [44, 34]]);
    polygon(ctx, wood, [[43, 46], [57, 46], [55, 36], [45, 36]]);
    polygon(ctx, woodL, [[43, 46], [47, 46], [47, 36], [45, 36]]);
    line(ctx, woodD, [50, 46], [50, 36], 1.6);
    polygon(ctx, dark, [[41.6, 45], [58.4, 45], [57.8, 40], [42.2, 40]]);
    polygon(ctx, col, [[41.2, 44], [58.8, 44], [58.2, 40.6], [41.8, 40.6]]);
    // lit window
    circle(ctx, [255, 208, 110, 90], [50, 56], 8);
    rect(ctx, ink, 47, 52, 6, 9, 0, 1);
    rect(ctx, [255, 214, 118], 48, 53, 4, 7, 0, 0);
    // gallery deck
    rect(ctx, ink, 35, 29, 30, 9, 0, 1.5);
    rect(ctx, woodD, 37, 30, 26, 7, 0, 1);
    rect(ctx, wood, 39, 31, 22, 4, 0, 1);
    rect(ctx, snow, 36, 28, 28, 3, 0, 1.5);
    for (const x of [36, 63]) { rect(ctx, ink, x - 1.5, 24, 5, 7, 0, 1); rect(ctx, woodL, x - .5, 25, 3, 5, 0, 1); rect(ctx, snow, x - 1.5, 23, 5, 2.6, 0, 1); }
    // glowing lantern room
    circle(ctx, [255, 214, 110, 80], [50, 20], 17);
    rect(ctx, ink, 41, 15, 18, 14, 0, 1.5);
    rect(ctx, [64, 46, 28], 43, 16, 14, 12, 0, 1);
    rect(ctx, [255, 214, 118], 45, 17, 10, 10, 0, 1);
    rect(ctx, [255, 246, 196], 47, 19, 6, 6, 0, 1);
    for (const x of [45, 50, 55]) line(ctx, [48, 34, 22], [x, 16], [x, 28], 1.6);
    // snow-capped roof
    polygon(ctx, ink, [[34, 15], [50, 2], [66, 15], [66, 17], [34, 17]]);
    polygon(ctx, roofD, [[52, 15], [50, 3], [64, 15]]);
    polygon(ctx, roofL, [[36, 15], [50, 3], [49, 15]]);
    polygon(ctx, roofC, [[49, 15], [50, 3], [52, 15]]);
    polygon(ctx, snow, [[37.5, 14], [50, 3.6], [47.5, 14], [40, 14]]);
    lines(ctx, ink, true, [[36, 15], [50, 2.5], [64, 15]], 2);
    rect(ctx, snow, 34, 14, 32, 3.4, 0, 1.6);
    circle(ctx, goldD, [50, 3], 3.2); circle(ctx, gold, [50, 3], 2.1);
    flag(50, 5, 21, 10);
  } else {
    // harbour dock: snowy shore, boathouse, pier, moored rowboat
    snowBase(4, 70, 52, 19);
    ellipse(ctx, [170, 202, 222], 42, 86, 58, 11); ellipse(ctx, [214, 234, 248], 46, 88, 50, 8);
    // boathouse
    rect(ctx, ink, 8, 42, 38, 32, 0, 2);
    rect(ctx, woodD, 10, 43, 34, 29, 0, 2);
    rect(ctx, wood, 12, 45, 30, 25, 0, 2);
    rect(ctx, woodL, 13, 46, 7, 23, 0, 1);
    for (const y of [52, 59, 66]) line(ctx, woodD, [13, y], [41, y], 1.8);
    rect(ctx, ink, 13, 56, 14, 18, 0, 1.5);
    rect(ctx, [48, 34, 22], 14.5, 57, 11, 16, 0, 1);
    line(ctx, woodD, [20, 58], [20, 72], 1.6);
    circle(ctx, [255, 208, 110, 80], [34, 55], 7);
    rect(ctx, [255, 214, 118], 31, 51, 7, 8, 0, 1);
    // gable roof, snow covered
    polygon(ctx, ink, [[4, 43], [27, 22], [50, 43], [50, 46], [4, 46]]);
    polygon(ctx, roofC, [[5, 43], [27, 23], [49, 43]]);
    polygon(ctx, roofL, [[5, 43], [27, 23], [27, 43]]);
    polygon(ctx, roofD, [[27, 23], [49, 43], [27, 43]]);
    polygon(ctx, snow, [[9, 41.5], [27, 24.5], [27, 33], [12, 40.5]]);
    line(ctx, snow, [4.5, 42.5], [49.5, 42.5], 3);
    lines(ctx, ink, true, [[5, 43], [27, 23], [49, 43]], 2);
    // flagpole from the roof peak
    line(ctx, ink, [27, 24], [27, 6], 2.6); line(ctx, [60, 44, 26], [27, 24], [27, 6], 1.3);
    flag(27, 7, 20, 10);
    circle(ctx, goldD, [27, 6], 2.6); circle(ctx, gold, [27, 6], 1.6);
    // pier deck
    rect(ctx, ink, 44, 60, 52, 20, 0, 2);
    rect(ctx, woodD, 45.5, 61.5, 49, 17, 0, 2);
    rect(ctx, wood, 47.5, 63, 45, 14, 0, 1.5);
    for (const x of [57, 67, 77, 87]) line(ctx, woodD, [x, 63.5], [x, 76.5], 2);
    line(ctx, snow, [48, 64.5], [91, 64.5], 2);
    line(ctx, snow, [48, 72], [91, 72], 1.6);
    for (const x of [47, 62, 77, 93]) {
      rect(ctx, ink, x - 3.5, 58, 7, 10, 0, 1.5); rect(ctx, woodL, x - 2.3, 59.5, 4.6, 7, 0, 1); rect(ctx, snow, x - 3.5, 56.5, 7, 3, 0, 1.5);
      rect(ctx, ink, x - 3.5, 76, 7, 8, 0, 1.5); rect(ctx, woodD, x - 2.3, 77, 4.6, 6, 0, 1); rect(ctx, snow, x - 3.5, 75, 7, 2.6, 0, 1.5);
    }
    // tiny moored rowboat beside the pier
    polygon(ctx, ink, [[55, 86], [59, 95], [83, 95], [89, 86]]);
    polygon(ctx, woodD, [[57, 84], [61, 93], [81, 93], [87, 84]]);
    polygon(ctx, wood, [[60, 85], [63, 91.5], [79, 91.5], [84, 85]]);
    polygon(ctx, [40, 28, 18], [[63, 86.5], [65, 90], [77, 90], [80, 86.5]]);
    line(ctx, snow, [57, 85], [86, 85], 2.6);
    line(ctx, [188, 162, 112], [61, 82], [68, 85], 1.8);
  }
  icons.set(key, cv); return cv;
}

export function clearStructCache(): void { cache.clear(); icons.clear(); }
