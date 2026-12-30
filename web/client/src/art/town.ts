// Town sprites. One sprite per (owner, kind, tier), cached.
import { FCOL, FDARK, NEUTRAL, clamp, lerp, mix, shade, type RGB } from '../core';
import { Rng } from '../rng';
import { circle, ellipse, line, lines, makeCanvas, polygon, rect, type Canvas, type Color, type Pt } from '../draw';
import { rock, skull } from './helpers';
import { NEW_YEAR_LIGHTS, pine } from './festive';
import { CanvasLru, canvasBytes } from './cache';

const cache = new CanvasLru<Canvas>(12 * 1024 * 1024, canvasBytes, 256);
export const TOWN_KK = 2, TOWN_SIZE = 104 * TOWN_KK;

export function townSprite(owner: number, kind: string, tier = 0): Canvas {
  const key = `${owner},${kind},${tier}`;
  const hit = cache.get(key); if (hit) return hit;
  const KK = TOWN_KK, S = TOWN_SIZE, c = S >> 1;
  const { cv, ctx } = makeCanvas(S, S);
  const col = FCOL[owner] ?? FCOL[NEUTRAL]!, dk = FDARK[owner] ?? FDARK[NEUTRAL]!;
  const T = (x: number, y: number): [number, number] => [c + x * KK, c + y * KK];
  const t = clamp(Math.round(tier), 0, 3);
  const isLair = kind === 'lair', isHome = kind === 'home';
  const rng = new Rng(owner * 131 + t * 17 + (isHome ? 7 : isLair ? 13 : 3) + 5);
  const stone: RGB = [176, 172, 164], stoneD: RGB = [112, 108, 110], stoneL: RGB = [220, 218, 212];
  const wood: RGB = [146, 104, 60], woodD: RGB = [92, 64, 36], woodL: RGB = [190, 146, 90];
  const roofC = mix(col, [206, 96, 62], .12), roofD = shade(roofC, .64), roofL = mix(roofC, [255, 255, 255], .34);
  const gold: RGB = [246, 202, 82], goldD: RGB = [182, 134, 38];
  const snow: RGB = [246, 251, 255], snowS: RGB = [206, 226, 242], ice: RGB = [176, 208, 228];
  const ink: RGB = [26, 20, 18];
  const lw = Math.max(1, KK >> 1);
  const cc = (cl: Color, p: Pt, r: number, w = 0) => circle(ctx, cl, p, r * KK, w);
  const rr = (cl: Color, x: number, y: number, w: number, h: number, border = 0, rad = 0) => { const [px, py] = T(x, y); rect(ctx, cl, px, py, w * KK, h * KK, border, rad); };
  const ln = (cl: Color, a: Pt, b: Pt, w = 1) => line(ctx, cl, T(a[0], a[1]), T(b[0], b[1]), w);
  const pg = (cl: Color, pts: readonly Pt[], w = 0) => polygon(ctx, cl, pts.map(p => T(p[0], p[1])), w);
  const glow = (x: number, y: number, r: number, colr: RGB = [255, 214, 110]) => {
    const [px, py] = T(x, y);
    circle(ctx, [colr[0], colr[1], colr[2], 64], [px, py], r * 2.1 * KK);
    circle(ctx, colr, [px, py], r * KK); circle(ctx, [255, 248, 214], [px, py], r * .5 * KK);
  };

  const cannon = (x: number, y: number, a: number, len: number) => {
    const c0 = T(x, y), c1 = T(x + Math.cos(a) * len, y + Math.sin(a) * len);
    cc(ink, [x + .5, y + .7], 3.2); cc(woodD, [x, y], 2.9); cc(wood, [x, y], 2.1);
    line(ctx, ink, c0, c1, Math.max(2, Math.trunc(2.6 * KK)));
    line(ctx, [78, 82, 94], c0, c1, Math.max(1, Math.trunc(1.0 * KK)));
    cc(snow, [x - Math.cos(a) * len * .35, y - Math.sin(a) * len * .35 + .4], .9);
    cc(gold, [x + Math.cos(a) * len, y + Math.sin(a) * len], 1.5);
    cc([20, 18, 18], [x + Math.cos(a) * len, y + Math.sin(a) * len], .8);
  };
  const banner = (x: number, y: number, h: number, len: number, colr: RGB = col) => {
    const [px, py] = T(x, y), top = py - h * KK;
    line(ctx, [60, 42, 26], [px, py], [px, top], Math.max(2, Math.round(1.1 * KK)));
    circle(ctx, [255, 216, 120, 60], [px, top], 4.4 * KK);
    circle(ctx, gold, [px, top], 1.2 * KK); circle(ctx, [255, 248, 210], [px, top], .6 * KK);
    const wv = 1.4 * KK;
    const pts: Array<[number, number]> = [[px, top + 1.5], [px + len * .5 * KK, top + .8 + wv], [px + len * KK, top + 2 + wv * .4], [px + len * .5 * KK, top + 4.2 + wv], [px, top + 4.8]];
    polygon(ctx, ink, pts.map(p => [p[0] + 1, p[1] + 1] as [number, number]));
    polygon(ctx, colr, pts);
    lines(ctx, shade(colr, .68), true, pts, lw);
    circle(ctx, mix(colr, [255, 255, 255], .7), [px + len * .45 * KK, top + 2.6 * KK], Math.max(1, .9 * KK));
    // snow on the top edge of the cloth
    line(ctx, snow, [px + 1, top + 1.6], [px + len * .5 * KK, top + 2], Math.max(1, lw));
  };
  const hut = (x: number, y: number, w: number, h: number, roof: RGB = roofC) => {
    const [px, py] = T(x, y), bw = w * KK, bh = h * KK;
    rect(ctx, [20, 24, 26, 70], px - bw / 2 + 2 * KK, py - bh / 2 + 2 * KK, bw, bh, 0, 2);
    rect(ctx, [232, 220, 194], px - bw / 2, py - bh / 2, bw, bh, 0, 2);
    rect(ctx, shade([232, 220, 194], .78), px - bw / 2, py + bh * .08, bw, bh * .42, 0, 1);
    // warm lit window + door
    const wx = px + bw * .2, wy = py - bh * .06;
    rect(ctx, [255, 208, 110, 90], wx - 2.4 * KK, wy - 2.4 * KK, bw * .3 + 3 * KK, bh * .34 + 3 * KK, 0, 1);
    rect(ctx, [255, 214, 118], wx, wy, bw * .22, bh * .26, 0, 1);
    rect(ctx, [92, 62, 36], px - bw * .32, py + bh * .12, bw * .28, bh * .38, lw, 1);
    const rx0 = px - bw * .66, rx1 = px + bw * .66, ry = py - bh * .26, rz = py - bh * 1.04;
    const rp: Array<[number, number]> = [[rx0, ry], [px, rz], [rx1, ry]];
    polygon(ctx, [20, 16, 12], rp.map(p => [p[0] + 1.5, p[1] + 1.8] as [number, number]));
    polygon(ctx, roof, rp);
    polygon(ctx, shade(roof, .7), [[px, rz], [rx1, ry], [px + bw * .06, ry]]);
    polygon(ctx, roofL, [[rx0, ry], [px, rz], [px, ry]]);
    for (let i = 1; i < 4; i++) {
      const k = i / 4;
      line(ctx, shade(roof, .82), [lerp(rx0, px, k), lerp(ry, rz, k)], [lerp(px, rx1, k), lerp(ry, rz, k)], lw);
    }
    // snow cap on the roof and a snowy eave
    polygon(ctx, [246, 252, 255, 210], [[rx0 + bw * .06, ry - .4 * KK], [px, rz], [px - bw * .06, ry - .4 * KK], [rx0 + bw * .22, ry - 1.1 * KK]]);
    line(ctx, snow, [rx0, ry - .5 * KK], [rx1, ry - .5 * KK], Math.max(1, Math.round(1.3 * KK)));
    polygon(ctx, ink, rp, lw);
  };
  const tower = (x: number, y: number, tr: number, style: number) => {
    const [px, py] = T(x, y), rad = tr * KK;
    circle(ctx, [20, 24, 30, 80], [px + 2 * KK, py + 2.5 * KK], rad + 1.2 * KK);
    if (style === 0) {
      circle(ctx, woodD, [px, py], rad); circle(ctx, wood, [px, py], rad - 1.1 * KK);
      for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; line(ctx, woodD, [px + Math.cos(a) * rad * .5, py + Math.sin(a) * rad * .5], [px + Math.cos(a) * (rad - .7 * KK), py + Math.sin(a) * (rad - .7 * KK)], lw); }
      circle(ctx, woodL, [px, py], rad * .42); circle(ctx, snow, [px - .7 * KK, py - .7 * KK], rad * .3); circle(ctx, roofC, [px, py], rad * .16);
      return;
    }
    circle(ctx, stoneD, [px, py], rad);
    circle(ctx, stone, [px, py], rad - 1.0 * KK);
    circle(ctx, stoneL, [px - .7 * KK, py - .7 * KK], rad - 1.8 * KK);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4, mx = px + Math.cos(a) * (rad - 1.2 * KK), my = py + Math.sin(a) * (rad - 1.2 * KK);
      rect(ctx, stoneL, mx - 1.1 * KK, my - 1.1 * KK, 2.2 * KK, 2.2 * KK, lw);
      circle(ctx, snow, [mx, my - .5 * KK], .85 * KK);
    }
    if (style >= 1) {
      const r2 = rad * (style >= 2 ? .84 : .68);
      circle(ctx, ink, [px + KK, py + KK], r2);
      circle(ctx, roofD, [px, py], r2);
      circle(ctx, roofC, [px, py], r2 * .84);
      circle(ctx, roofL, [px - r2 * .24, py - r2 * .24], r2 * .4);
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; line(ctx, roofD, [px, py], [px + Math.cos(a) * r2 * .86, py + Math.sin(a) * r2 * .86], lw); }
      // snow cap on the roof cone
      circle(ctx, snow, [px - r2 * .22, py - r2 * .26], r2 * .36);
      circle(ctx, [226, 240, 252], [px - r2 * .1, py - r2 * .14], r2 * .15);
      circle(ctx, goldD, [px, py], (style >= 3 ? 1.8 : 1.4) * KK); circle(ctx, gold, [px, py], (style >= 3 ? 1.1 : .85) * KK);
      if (style >= 3) { circle(ctx, [255, 246, 196], [px - .4 * KK, py - .4 * KK], .55 * KK); circle(ctx, [255, 220, 120, 90], [px, py], 3.4 * KK); }
      if (style >= 2) {
        // small faction pennant from the roof peak
        const fl = (7.5 + t) * KK;
        polygon(ctx, ink, [[px + KK, py - .8 * KK], [px + fl + KK, py + 1.4 * KK], [px + KK, py + 2.4 * KK]]);
        polygon(ctx, col, [[px, py - 1.4 * KK], [px + fl, py + .8 * KK], [px, py + 1.8 * KK]]);
      }
    } else {
      circle(ctx, stoneD, [px, py], rad * .46); circle(ctx, roofC, [px, py], rad * .32); circle(ctx, snow, [px - .6 * KK, py - .7 * KK], rad * .2);
    }
  };
  const keep = (x: number, y: number) => {
    const kw = 13 + t * 1.8 + (isHome ? 1.5 : 0), kh = 11 + t * 1.5 + (isHome ? 1.2 : 0);
    const [px, py] = T(x, y), w = kw * KK, h = kh * KK;
    rect(ctx, [20, 24, 30, 80], px - w / 2 + 2 * KK, py - h / 2 + 2.5 * KK, w, h, 0, 3);
    rect(ctx, stoneD, px - w / 2, py - h / 2, w, h, 0, 3);
    rect(ctx, stone, px - w / 2 + 1.2 * KK, py - h / 2 + 1.2 * KK, w - 2.4 * KK, h - 2.4 * KK, 0, 3);
    for (let i = 0; i < 4; i++) line(ctx, stoneD, [px - w / 2 + 1.5 * KK, py - h / 2 + (i + 1) * h / 5], [px + w / 2 - 1.5 * KK, py - h / 2 + (i + 1) * h / 5], lw);
    for (let i = 0; i < 5; i++) { rect(ctx, stoneL, px - w / 2 + (i * 2 + .35) * w / 10, py - h / 2 - .8 * KK, w * .13, 1.8 * KK, 0, 0); rect(ctx, snow, px - w / 2 + (i * 2 + .35) * w / 10, py - h / 2 - .8 * KK, w * .13, .9 * KK, 0, 0); }
    // warm glowing windows on the stone face
    for (const sx2 of [-1, 1]) {
      const gx = px + sx2 * w * .3, gy = py + h * .26;
      circle(ctx, [255, 208, 110, 80], [gx, gy], 3.6 * KK);
      rect(ctx, [255, 214, 118], gx - 1.1 * KK, gy - 1.4 * KK, 2.2 * KK, 2.8 * KK, 0, 1);
    }
    // hip roof in the owner colour with tile rings
    const rw = w * .88, rh = h * .82, rx = px - rw / 2, ry = py - rh / 2;
    const q: Array<[number, number]> = [[rx, ry], [rx + rw, ry], [rx + rw, ry + rh], [rx, ry + rh]];
    polygon(ctx, ink, q.map(p => [p[0] + 1.4, p[1] + 1.6] as [number, number]));
    const apex: [number, number] = [px, py];
    polygon(ctx, roofL, [q[0]!, q[1]!, apex]);
    polygon(ctx, roofC, [q[1]!, q[2]!, apex]);
    polygon(ctx, shade(roofC, .82), [q[2]!, q[3]!, apex]);
    polygon(ctx, roofD, [q[3]!, q[0]!, apex]);
    for (const k of [.38, .66]) {
      const ring = q.map(p => [lerp(apex[0], p[0], k), lerp(apex[1], p[1], k)] as [number, number]);
      lines(ctx, shade(roofC, .72), true, ring, lw);
    }
    for (const p of q) line(ctx, shade(roofC, .72), apex, p, lw);
    // snow dusted across the roof
    polygon(ctx, [246, 252, 255, 120], [q[0]!, q[1]!, [lerp(q[1]![0], apex[0], .55), lerp(q[1]![1], apex[1], .55)], [lerp(q[0]![0], apex[0], .55), lerp(q[0]![1], apex[1], .55)]]);
    polygon(ctx, [250, 253, 255], [q[0]!, [lerp(q[0]![0], q[1]![0], .32), q[0]![1]], [lerp(q[0]![0], apex[0], .42), lerp(q[0]![1], apex[1], .42)], [q[0]![0] + 2, lerp(q[0]![1], q[3]![1], .3)]]);
    for (const p of q) circle(ctx, snow, [lerp(p[0], apex[0], .12), lerp(p[1], apex[1], .12)], 1.5 * KK);
    polygon(ctx, t >= 3 ? gold : ink, q, t >= 3 ? Math.max(1, Math.round(1.2 * KK)) : lw);
    if (t >= 3) { cc(goldD, [x, y], 3.4); cc(gold, [x, y], 2.3); cc([255, 246, 196], [x - .4, y - .4], 1.0); }
    else { cc(goldD, [x, y], 2.2); cc(gold, [x, y], 1.4); }
  };
  const tree = (x: number, y: number, s: number, lights = false) => {
    const [px, py] = T(x, y);
    pine(ctx, px, py, s, rng, lights);
  };

  if (isLair) {
    // ---- pirate / neutral snowy hideout
    circle(ctx, [16, 20, 26, 80], [c + 2 * KK, c + 3 * KK], 36 * KK);
    circle(ctx, [98, 132, 158], [c, c], 35 * KK);                 // frozen dark rim
    circle(ctx, [132, 164, 188], [c - KK, c - KK], 32.5 * KK);
    circle(ctx, [76, 74, 82], [c, c], 31 * KK);
    circle(ctx, [98, 96, 102], [c - KK, c - KK], 28 * KK);
    // snow drifts on the rock shelf
    for (let i = 0; i < 10; i++) { const a = rng.random() * 6.28, rad = rng.uniform(.45, .88) * 29 * KK; circle(ctx, i % 2 ? [214, 232, 246] : [238, 247, 253], [c + Math.cos(a) * rad, c + Math.sin(a) * rad], rng.uniform(3, 6.5) * KK); }
    for (let i = 0; i < 16; i++) {
      const a = i * Math.PI / 8 + rng.uniform(-.12, .12), rad = (30 + rng.uniform(-2, 2)) * KK;
      rock(ctx, c + Math.cos(a) * rad, c + Math.sin(a) * rad, rng.uniform(4.2, 6.2) * KK, rng, [88, 86, 98], i % 2 === 0);
    }
    circle(ctx, [62, 60, 62], [c, c], 26 * KK);
    circle(ctx, [80, 76, 80], [c - KK, c - KK], 22 * KK);
    for (let i = 0; i < 14; i++) { const a = rng.random() * 6.28, rad = rng.uniform(0, 22) * KK; circle(ctx, i % 2 ? [130, 158, 180] : [226, 240, 250], [c + Math.cos(a) * rad, c + Math.sin(a) * rad], rng.uniform(2, 4.4) * KK); }
    for (let i = 0; i < 22; i++) {
      const a = i * Math.PI / 11, x = c + Math.cos(a) * 23 * KK, y = c + Math.sin(a) * 23 * KK;
      line(ctx, [30, 22, 18], [x, y], [x + Math.cos(a) * 4.5 * KK, y + Math.sin(a) * 4.5 * KK], Math.max(2, Math.round(2.6 * KK)));
      circle(ctx, [96, 72, 48], [x, y], 2.4 * KK); circle(ctx, [136, 106, 72], [x - 1, y - 1], 1.6 * KK); circle(ctx, snow, [x - .4, y - 1.1 * KK], .9 * KK);
    }
    const tents: Array<[number, number, number]> = [[-13, -9, 9], [13, -11, 8], [-13, 12, 8.5], [14, 12, 9], [0, -17, 7]];
    for (const [tx, ty, s] of tents) {
      const [px, py] = T(tx, ty), sz = s * KK;
      polygon(ctx, [16, 14, 16, 80], [[px - sz * .7 + 2, py + sz * .45 + 2], [px + 2, py - sz * .85 + 2], [px + sz * .7 + 2, py + sz * .45 + 2]]);
      polygon(ctx, [88, 34, 30], [[px - sz * .7, py + sz * .45], [px, py - sz * .85], [px + sz * .7, py + sz * .45]]);
      polygon(ctx, [58, 26, 24], [[px, py - sz * .85], [px + sz * .7, py + sz * .45], [px, py + sz * .45]]);
      line(ctx, [30, 22, 18], [px, py - sz * .85], [px, py + sz * .45], lw);
      // snow on the tent ridge
      polygon(ctx, [244, 251, 255], [[px - sz * .5, py - sz * .24], [px, py - sz * .85], [px + sz * .26, py - sz * .48], [px - sz * .1, py - sz * .4]]);
      circle(ctx, [246, 196, 80], [px, py + sz * .08], 1.2 * KK);
    }
    // skull totem / looted cave at the centre
    circle(ctx, [40, 34, 38], [c, c], 13 * KK);
    circle(ctx, [104, 98, 98], [c, c], 10.5 * KK);
    circle(ctx, [58, 52, 54], [c, c], 7.5 * KK);
    circle(ctx, [18, 16, 20], [c, c], 5.4 * KK);
    skull(ctx, c, c, Math.trunc(4.2 * KK));
    // campfire with warm glow
    const [fx, fy] = T(10, 5);
    circle(ctx, [255, 150, 40, 80], [fx, fy], 6.5 * KK);
    circle(ctx, [255, 142, 32], [fx, fy], 2.6 * KK); circle(ctx, [255, 220, 96], [fx, fy], 1.4 * KK); circle(ctx, [255, 248, 200], [fx, fy], .6 * KK);
    for (let i = 0; i < 5; i++) { const a = i * 1.26; line(ctx, [60, 44, 30], [fx + Math.cos(a) * 2.2 * KK, fy + Math.sin(a) * 2.2 * KK], [fx + Math.cos(a) * 4 * KK, fy + Math.sin(a) * 4 * KK], lw); }
    for (const [bx, by] of [[-4, 17], [4, 18], [-19, 3]] as Array<[number, number]>) { circle(ctx, [104, 70, 38], T(bx, by), 3 * KK); circle(ctx, [60, 40, 24], T(bx, by), 3 * KK, lw); circle(ctx, snow, T(bx, by - .4), 2.2 * KK); }
    // torches around the ring
    for (const a of [.4, 2.0, 3.6, 5.2]) {
      const [tx, ty] = T(Math.cos(a) * 27, Math.sin(a) * 27);
      circle(ctx, [255, 140, 30, 72], [tx, ty], 4.4 * KK); circle(ctx, [255, 130, 30], [tx, ty], 2.4 * KK); circle(ctx, [255, 222, 96], [tx, ty], 1.2 * KK);
    }
    // snowy pines
    tree(-19, -3, 17, false); tree(19, -4, 15, t >= 2);
    // black pirate flag dusted with snow on a short pole beside the totem
    const [fpx, fpy] = T(-1, -9), ftop = fpy - 15 * KK;
    line(ctx, [36, 28, 20], [fpx, fpy], [fpx, ftop], Math.max(2, Math.round(1.3 * KK)));
    const bw = 12 * KK, bh = 7.5 * KK;
    const fp: Array<[number, number]> = [[fpx, ftop], [fpx + bw, ftop + 1.4 * KK], [fpx + bw * .86, ftop + bh * .5], [fpx + bw, ftop + bh], [fpx, ftop + bh]];
    polygon(ctx, [18, 16, 18, 90], fp.map(p => [p[0] + 1.5, p[1] + 1.8] as [number, number]));
    polygon(ctx, [30, 26, 30], fp); lines(ctx, [92, 86, 94], true, fp, lw);
    line(ctx, snow, [fpx, ftop + .8], [fpx + bw * .9, ftop + 1.8], lw);
    skull(ctx, fpx + bw * .42, ftop + bh * .5, Math.trunc(2.2 * KK));
    if (t >= 1) tower(-14, -11, 5.0 + t * .5, t >= 2 ? 3 : 2);
    if (t >= 2) tower(14, -9, 5.0, 2);
    if (t >= 3) { for (let i = 0; i < 7; i++) { const [tx, ty] = T(-3 + i * 1.1, 12 + (i % 2 ? 1 : 0)); cc(goldD, [tx, ty], 2.0); cc(gold, [tx - .4, ty - .4], 1.3); } }
    const nguns = 2 + t * 2;
    for (let k = 0; k < nguns; k++) { const a = k * Math.PI * 2 / nguns + .35; cannon(Math.cos(a) * 23, Math.sin(a) * 23, a, 7 + t * 1.2); }
    if (t >= 2) for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; circle(ctx, [244, 210, 108], [c + Math.cos(a) * 34 * KK, c + Math.sin(a) * 34 * KK], Math.trunc(1.5 * KK)); }
  } else {
    // ---- player port / home port, winter-dressed
    // snowy islet: frozen rim, icy shore, snow blanket with soft blue drifts
    circle(ctx, [110, 146, 174], [c + 1.5 * KK, c + 2 * KK], 37 * KK);
    circle(ctx, [170, 202, 222], [c, c], 36 * KK);
    circle(ctx, [204, 224, 240], [c - KK, c - KK], 33.5 * KK);
    circle(ctx, [238, 246, 253], [c, c], 31 * KK);
    for (let i = 0; i < 16; i++) {
      const a = rng.random() * 6.28, rad = rng.random() * 26 * KK;
      circle(ctx, i % 2 ? [212, 230, 246] : [251, 253, 255], [c + Math.cos(a) * rad, c + Math.sin(a) * rad], rng.uniform(2.2, 4.8) * KK);
    }
    for (let i = 0; i < 7; i++) { const a = rng.random() * 6.28, rad = rng.uniform(20, 33) * KK; circle(ctx, [200, 224, 242], [c + Math.cos(a) * rad, c + Math.sin(a) * rad], rng.uniform(2, 3.6) * KK); }
    const n = isHome ? 6 : 4, R = isHome ? 26 : 23;
    const ang0 = isHome ? Math.PI / 6 : Math.PI / 4;
    const wall: Array<[number, number]> = [];
    for (let i = 0; i < n; i++) { const a = ang0 + i * Math.PI * 2 / n; wall.push([Math.cos(a) * R, Math.sin(a) * R]); }
    const wp = wall.map(p => T(p[0], p[1]));
    // outer rampart (tier 2+), snow on the battlements
    if (t >= 2) {
      const OR = R + (t >= 3 ? 10 : 7.5);
      const outerW: Array<[number, number]> = [];
      for (let i = 0; i < n; i++) { const a = ang0 + (i + .5) * Math.PI * 2 / n; outerW.push([Math.cos(a) * OR, Math.sin(a) * OR]); }
      const op = outerW.map(p => T(p[0], p[1]));
      polygon(ctx, [20, 26, 34, 70], op.map(p => [p[0] + 2.5, p[1] + 3] as [number, number]));
      polygon(ctx, stoneD, op); polygon(ctx, stone, op, 1.6 * KK);
      for (let i = 0; i < n; i++) {
        const a = op[i]!, b = op[(i + 1) % n]!;
        for (let k = 0; k < 6; k++) {
          const mx = lerp(a[0], b[0], (k + .5) / 6), my = lerp(a[1], b[1], (k + .5) / 6);
          rect(ctx, stoneL, mx - 1.7 * KK, my - 1.7 * KK, 3.4 * KK, 3.4 * KK, lw);
          rect(ctx, snow, mx - 1.5 * KK, my - 1.7 * KK, 3.0 * KK, 1.5 * KK, 0, 0);
        }
      }
      if (t >= 3) lines(ctx, gold, true, op, lw);
      else lines(ctx, [244, 251, 255], true, op.map(p => [p[0] - 1, p[1] - 1] as [number, number]), lw);
    }
    // courtyard: packed snow with icy paving
    pg([222, 234, 246], wall.map(p => [p[0] * .82, p[1] * .82] as [number, number]));
    for (let i = 0; i < n; i++) {
      const a = wall[i]!, b = wall[(i + 1) % n]!;
      ln([182, 204, 224], [a[0] * .82, a[1] * .82], [b[0] * .82, b[1] * .82], lw);
      for (let k = 1; k < 3; k++) ln([200, 218, 236], [lerp(a[0], b[0], k / 3) * .82, lerp(a[1], b[1], k / 3) * .82], [0, 0], 1);
    }
    pg([244, 250, 255, 170], [[-10, -6], [8, -8], [12, 4], [-8, 8]]);
    // huts inside the walls (warm windows, snowy roofs, owner-coloured tiles)
    const spots: Array<[number, number]> = isHome ? [[-14, 11], [13.5, 12], [-15, -9], [14, -9.5], [0, 18]] : [[-12.5, 10], [12.5, 10], [-11, -10], [11.5, -9.5], [0, 13.5]];
    const nh = Math.min(spots.length, 2 + t + (isHome ? 1 : 0));
    for (let i = 0; i < nh; i++) {
      const [hx, hy] = spots[i]!;
      hut(hx, hy, 8.4 + (i % 2 ? .8 : 0), 6.2, i % 3 === 2 ? mix(roofC, [244, 224, 186], .28) : roofC);
    }
    // central keep
    keep(0, -3);
    // snowy pines in the courtyard
    tree(-17.5, 4, 20, t >= 2); tree(17, 5, 18, false);
    if (!isHome) tree(-2, 16, 15, t >= 3);
    // wall: snow-capped palisade at tier 0, snowy stone wall from tier 1
    if (t === 0) {
      lines(ctx, [24, 26, 30, 70], true, wp.map(p => [p[0] + 2 * KK, p[1] + 2.5 * KK] as [number, number]), 5.2 * KK);
      lines(ctx, [64, 44, 26], true, wp, 5.2 * KK);
      lines(ctx, wood, true, wp, 3.2 * KK);
      for (let i = 0; i < n; i++) {
        const a = wall[i]!, b = wall[(i + 1) % n]!;
        for (let k = 0; k < 6; k++) {
          const [px, py] = T(lerp(a[0], b[0], (k + .5) / 6), lerp(a[1], b[1], (k + .5) / 6));
          circle(ctx, woodD, [px, py], 1.9 * KK); circle(ctx, woodL, [px - .3 * KK, py - .3 * KK], 1.25 * KK);
          circle(ctx, snow, [px - .3 * KK, py - .9 * KK], .95 * KK); circle(ctx, shade(wood, .82), [px, py + .2 * KK], .5 * KK);
        }
      }
      // snow bank along the inside of the palisade
      lines(ctx, [244, 251, 255], true, wp.map(p => [p[0] - 1.5 * KK, p[1] - 1.5 * KK] as [number, number]), lw);
    } else {
      lines(ctx, [20, 26, 34, 70], true, wp.map(p => [p[0] + 2 * KK, p[1] + 2.5 * KK] as [number, number]), 6.4 * KK);
      lines(ctx, stoneD, true, wp, 6.2 * KK);
      lines(ctx, stone, true, wp, 4.2 * KK);
      lines(ctx, [244, 251, 255], true, wp.map(p => [p[0] - 1.2 * KK, p[1] - 1.2 * KK] as [number, number]), Math.max(1, Math.round(1.2 * KK)));
      for (let i = 0; i < n; i++) {
        const a = wp[i]!, b = wp[(i + 1) % n]!;
        for (let k = 0; k < 8; k++) {
          const mx = lerp(a[0], b[0], (k + .5) / 8), my = lerp(a[1], b[1], (k + .5) / 8);
          rect(ctx, stoneL, mx - 1.7 * KK, my - 1.7 * KK, 3.4 * KK, 3.4 * KK, lw);
          rect(ctx, snow, mx - 1.5 * KK, my - 1.7 * KK, 3.0 * KK, 1.5 * KK, 0, 0);
        }
        // New Year lights strung along the wall
        for (let k = 1; k < 6; k += 2) {
          const lx = lerp(a[0], b[0], k / 6), ly = lerp(a[1], b[1], k / 6);
          circle(ctx, NEW_YEAR_LIGHTS[(i * 3 + k) % NEW_YEAR_LIGHTS.length]!, [Math.trunc(lx), Math.trunc(ly)], Math.max(1, Math.round(1.1 * KK)));
          circle(ctx, [255, 248, 214], [Math.trunc(lx), Math.trunc(ly)], Math.max(1, Math.round(.45 * KK)));
        }
      }
      if (t >= 3) lines(ctx, gold, true, wp, lw);
    }
    // towers on the wall vertices
    for (let i = 0; i < n; i++) {
      const [x, y] = wall[i]!;
      if (isHome && i === 1) {                      // snowy gatehouse where the pier meets the wall
        rr(stoneD, -7.2, R - 3.6, 14.4, 7.2, 0, 2); rr(stone, -6.3, R - 2.7, 12.6, 5.4, 0, 2);
        rr([64, 46, 28], -3.1, R - 2.3, 6.2, 5.4, 0, 1); rr(ink, -3.1, R - 2.3, 6.2, 5.4, lw, 1);
        for (let k = 0; k < 4; k++) { rr(stoneL, -6.4 + k * 3.4, R - 4.4, 2.2, 1.9, lw); rr(snow, -6.4 + k * 3.4, R - 4.4, 2.2, .9, 0, 0); }
        circle(ctx, col, T(0, R - 2.6), 1.7 * KK); circle(ctx, gold, T(0, R - 2.6), .9 * KK);
        continue;
      }
      tower(x, y, t === 0 ? 4.6 : t === 1 ? 5.4 : t === 2 ? 6.2 : 6.6, t === 0 ? 0 : t === 1 ? 1 : t === 2 ? 2 : 3);
    }
    // outer rampart towers (tier 2+)
    if (t >= 2) {
      const OR = R + (t >= 3 ? 10 : 7.5);
      for (let i = 0; i < n; i++) { const a = ang0 + (i + .5) * Math.PI * 2 / n; tower(Math.cos(a) * OR, Math.sin(a) * OR, t >= 3 ? 5.2 : 4.6, t >= 3 ? 2 : 1); }
    }
    // cannons watching the approaches
    const nguns = ([1, 2, 4, 6][t] ?? 1) + (isHome ? 1 : 0);
    for (let k = 0; k < nguns; k++) {
      const a = ang0 + (k + .5) * Math.PI * 2 / nguns, rad = t === 0 ? R * .6 : R - 2.4;
      cannon(Math.cos(a) * rad, Math.sin(a) * rad, a, 7 + t * 1.6);
    }
    // banners in the owner's colour
    if (t >= 1) {
      banner(-15, -3, 8 + t * 1.5, 7 + t, col);
      banner(14.5, -2, 8 + t * 1.5, 7 + t, col);
      if (t >= 3) { banner(-10, 16, 7, 6, col); banner(11, 17, 7, 6, col); }
    } else {
      // tier 0: palisade pennants so the owner colour still reads clearly
      banner(-15, 2, 8, 6.5, col);
      banner(12, -10, 7, 6, col);
    }
    // warm lanterns by the keep door for the festive feel
    glow(-6.5, 3.5, 1.1); glow(6.5, 3.5, 1.1);
    if (t >= 2) glow(0, -16, 1.2, [255, 120, 150]);
    // home port: snowy wooden pier with a frosted moored rowboat
    if (isHome) {
      const dy0 = R + 1.5, dy1 = R + 14, dw = 3.0;
      const [x0, y0] = T(-dw, dy0), [x1, y1] = T(dw, dy1);
      rect(ctx, [24, 28, 34, 70], x0 + 2 * KK, y0 + 2 * KK, x1 - x0, y1 - y0, 0, 1);
      rect(ctx, woodD, x0, y0, x1 - x0, y1 - y0, 0, 1);
      rect(ctx, wood, x0 + KK, y0, x1 - x0 - 2 * KK, y1 - y0, 0, 1);
      for (let y = dy0 + 2; y < dy1; y += 2.4) ln(woodD, [-dw + .5, y], [dw - .5, y], lw);
      // snow stripes on the planks
      for (let y = dy0 + 1.4; y < dy1; y += 4.6) ln([242, 249, 255], [-dw + .8, y], [dw - .8, y], Math.max(1, Math.round(1.1 * KK)));
      for (const sx of [-dw, dw]) { const [p1, p2] = T(sx, dy1); circle(ctx, [40, 28, 18], [p1, p2], 1.8 * KK); circle(ctx, woodL, [p1, p2], 1.1 * KK); circle(ctx, snow, [p1 - .3 * KK, p2 - .6 * KK], .8 * KK); }
      const [bx, by] = T(dw + 4.4, dy0 + (dy1 - dy0) * .62);
      ellipse(ctx, [20, 24, 28, 70], bx + 1 * KK, by + 1.2 * KK, 6.6 * KK, 3.2 * KK);
      ellipse(ctx, wood, bx, by, 6.2 * KK, 2.8 * KK);
      ellipse(ctx, [40, 28, 18], bx + .8 * KK, by + .6 * KK, 4.2 * KK, 1.4 * KK);
      ellipse(ctx, woodL, bx - .2 * KK, by - .3 * KK, 5.2 * KK, 1.3 * KK, lw);
      ellipse(ctx, snow, bx + .2 * KK, by - .4 * KK, 4.4 * KK, 1.0 * KK);
    }
  }
  void dk;
  cache.set(key, cv); return cv;
}

export function clearTownCache(): void { cache.clear(); }
