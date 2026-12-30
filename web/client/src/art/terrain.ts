// Pre-rendered sea map. Decoration comes from a seeded generator, so a given art_seed always looks the same.
import { HEX, WORLD_H, WORLD_W, SEA_DEEP, SEA_SHALLOW, clamp, hexCenter, hexPoly, mix, nbrs, pixelToHex, shade, type Hex, type RGB } from '../core';
import { Rng } from '../rng';
import { circle, line, lines, makeCanvas, polygon, rect, type Canvas, type Color, type Ctx, type Pt } from '../draw';
import { rock } from './helpers';
import { pine, midnightClock } from './festive';

export interface Terrain { art: Canvas; sparkles: Array<[number, number, number]>; mini: Canvas }
const key = (h: Hex) => `${h[0]},${h[1]}`;

function shrub(ctx: Ctx, x: number, y: number, s: number, rng: Rng) {
  circle(ctx, [22, 62, 44], [Math.trunc(x + 1), Math.trunc(y + 2)], Math.max(1, Math.trunc(s * 1.05)));
  for (let i = 0; i < 3; i++) { const dx = (i - 1) * s * .8, dy = (rng.random() - .5) * s * .7; circle(ctx, i % 2 ? [48, 124, 70] : [38, 106, 60], [Math.trunc(x + dx), Math.trunc(y + dy)], Math.max(1, Math.trunc(s * (.6 + .12 * i)))); }
  circle(ctx, [242, 250, 255], [Math.trunc(x - s * .35), Math.trunc(y - s * .42)], Math.max(1, Math.trunc(s * .42)));
  circle(ctx, [216, 234, 248], [Math.trunc(x + s * .4), Math.trunc(y - s * .2)], Math.max(1, Math.trunc(s * .24)));
}
function campfire(ctx: Ctx, x: number, y: number, s: number) {
  for (let i = 0; i < 6; i++) { const a = i * 1.05; circle(ctx, [112, 106, 100], [Math.trunc(x + Math.cos(a) * s * .9), Math.trunc(y + Math.sin(a) * s * .7)], Math.max(1, Math.trunc(s * .32))); }
  circle(ctx, [255, 140, 30, 90], [Math.trunc(x), Math.trunc(y)], Math.max(1, Math.trunc(s * 1.8)));
  circle(ctx, [255, 134, 28], [Math.trunc(x), Math.trunc(y)], Math.max(1, Math.trunc(s * .62)));
  circle(ctx, [255, 214, 90], [Math.trunc(x), Math.trunc(y)], Math.max(1, Math.trunc(s * .34)));
}
function cabin(ctx: Ctx, x: number, y: number, s: number, roof: RGB) {
  rect(ctx, [40, 30, 22, 80], Math.trunc(x - s * .65 + 1.5), Math.trunc(y - s * .3 + 2), Math.trunc(s * 1.3), Math.trunc(s * .8));
  rect(ctx, [226, 214, 190], Math.trunc(x - s * .65), Math.trunc(y - s * .3), Math.trunc(s * 1.3), Math.trunc(s * .8));
  polygon(ctx, roof, [[x - s * .88, y - s * .3], [x, y - s * .98], [x + s * .88, y - s * .3]]);
  polygon(ctx, shade(roof, .76), [[x, y - s * .98], [x + s * .88, y - s * .3], [x, y - s * .3]]);
  polygon(ctx, [250, 253, 255], [[x - s * .7, y - s * .42], [x, y - s * .98], [x + s * .1, y - s * .56], [x - s * .4, y - s * .46]]);
  rect(ctx, [255, 208, 110], Math.trunc(x - s * .14), Math.trunc(y - s * .04), Math.max(2, Math.trunc(s * .28)), Math.max(2, Math.trunc(s * .5)));
}
function barrel(ctx: Ctx, x: number, y: number, s: number) {
  circle(ctx, [18, 56, 68, 80], [Math.trunc(x + 1), Math.trunc(y + 2)], Math.max(1, Math.trunc(s * 1.15)));
  circle(ctx, [96, 62, 34], [Math.trunc(x), Math.trunc(y)], Math.max(1, Math.trunc(s)));
  circle(ctx, [136, 94, 52], [Math.trunc(x - 1), Math.trunc(y - 1)], Math.max(1, Math.trunc(s * .74)));
  circle(ctx, [172, 132, 84], [Math.trunc(x), Math.trunc(y)], Math.max(1, Math.trunc(s * .44)));
  circle(ctx, [240, 249, 255], [Math.trunc(x - s * .3), Math.trunc(y - s * .42)], Math.max(1, Math.trunc(s * .34)));
  line(ctx, [58, 38, 20], [Math.trunc(x - s), Math.trunc(y)], [Math.trunc(x + s), Math.trunc(y)], 1);
}
function crate(ctx: Ctx, x: number, y: number, s: number, ang: number) {
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const q = [[-s, -s], [s, -s], [s, s], [-s, s]].map(([dx, dy]) => [x + dx! * ca - dy! * sa, y + dx! * sa + dy! * ca] as [number, number]);
  polygon(ctx, [18, 56, 68, 80], q.map(p => [p[0] + 1.2, p[1] + 2] as [number, number]));
  polygon(ctx, [150, 108, 60], q); polygon(ctx, [100, 68, 36], q, 1);
  line(ctx, [100, 68, 36], q[0]!, q[2]!, 1); line(ctx, [100, 68, 36], q[1]!, q[3]!, 1);
  polygon(ctx, [244, 251, 255, 190], [q[0]!, q[1]!, [(q[0]![0] + q[3]![0]) / 2, (q[0]![1] + q[3]![1]) / 2], [(q[1]![0] + q[2]![0]) / 2, (q[1]![1] + q[2]![1]) / 2]]);
}
function coral(ctx: Ctx, x: number, y: number, s: number, col: RGB, rng: Rng) {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < 5; i++) { const a = i * 2 * Math.PI / 5 + rng.uniform(-.3, .3), rr = s * (i % 2 ? .58 : 1) * rng.uniform(.82, 1.15); pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]); }
  polygon(ctx, shade(col, .52), pts.map(p => [p[0] + 1.5, p[1] + 2.2] as [number, number]));
  polygon(ctx, col, pts);
  polygon(ctx, shade(col, 1.3), [pts[0]!, pts[1]!, [x, y]]);
  for (let i = 0; i < 3; i++) {
    const a = rng.random() * 6.28, ex = x + Math.cos(a) * s * 1.3, ey = y + Math.sin(a) * s * 1.05;
    line(ctx, shade(col, .68), [x, y], [ex, ey], Math.max(1, Math.trunc(s * .22)));
    circle(ctx, shade(col, 1.14), [Math.trunc(ex), Math.trunc(ey)], Math.max(1, Math.trunc(s * .32)));
  }
  circle(ctx, [240, 249, 255], [Math.trunc(x - s * .3), Math.trunc(y - s * .36)], Math.max(1, Math.trunc(s * .34)));
}
function foamArc(ctx: Ctx, cx: number, cy: number, r: number, a0: number, a1: number, w: number, alpha = 210) {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= 6; i++) { const a = a0 + (a1 - a0) * i / 6; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
  lines(ctx, [246, 255, 255, alpha], false, pts, w);
}

export function buildTerrain(cells: Map<string, string>, order: Hex[], seed: number, scale = 1): Terrain {
  const rng = new Rng(seed);
  const kindOf = (h: Hex) => cells.get(key(h));
  const land = new Set<string>(), solid: Hex[] = [], reefs: Hex[] = [];
  for (const h of order) { const v = kindOf(h)!; if (v === 'island' || v === 'town') land.add(key(h)); if (v !== 'sea') solid.push(h); if (v === 'reef') reefs.push(h); }
  // distance from solid ground (breadth-first), used to colour shallows
  const depth = new Map<string, number>(); let frontier: Hex[] = [];
  for (const h of solid) { depth.set(key(h), 0); frontier.push(h); }
  for (let qi = 0; qi < frontier.length; qi++) {
    const c = frontier[qi]!, dc = depth.get(key(c))!;
    for (const n of nbrs(c)) if (!depth.has(key(n)) && dc < 6) { depth.set(key(n), dc + 1); frontier.push(n); }
  }
  const { cv, ctx } = makeCanvas(WORLD_W * scale, WORLD_H * scale);
  ctx.scale(scale, scale);
  rect(ctx, SEA_DEEP, 0, 0, WORLD_W, WORLD_H);
  for (let y = 0; y < WORLD_H; y += 4) rect(ctx, mix([18, 76, 140], [26, 98, 160], y / WORLD_H), 0, y, WORLD_W, 4);
  for (const c of order) {
    const d = depth.get(key(c)) ?? 6;
    let base: RGB = d > 0 ? mix(SEA_SHALLOW, SEA_DEEP, clamp((d - 1) / 4.5, 0, 1)) : [50, 140, 170];
    base = shade(base, rng.uniform(.96, 1.04));
    const p = hexCenter(c);
    polygon(ctx, base, hexPoly(p, HEX)); polygon(ctx, shade(base, 1.12), hexPoly(p, HEX), 1);
    // sparse frosted crests on open water
    if (kindOf(c) === 'sea' && d > 2 && rng.random() < .06) {
      const ox = p[0] + rng.uniform(-18, 18), oy = p[1] + rng.uniform(-14, 14), len = rng.uniform(5, 10);
      lines(ctx, [204, 236, 248, 78], false, [[ox - len, oy], [ox, oy - 1.6], [ox + len, oy]], 1);
    }
  }
  // winter sea: floating ice floes (purely visual; ships still sail over them)
  for (const c of order) {
    if (kindOf(c) !== 'sea' || rng.random() >= .17) continue;
    const p = hexCenter(c), n = rng.choice([1, 2, 2]);
    for (let i = 0; i < n; i++) {
      const ox = p[0] + rng.uniform(-16, 16), oy = p[1] + rng.uniform(-13, 13), rr = rng.uniform(6, 13);
      const pts: Array<[number, number]> = [];
      for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3 + rng.uniform(-.2, .2); pts.push([ox + Math.cos(a) * rr * rng.uniform(.72, 1.1), oy + Math.sin(a) * rr * rng.uniform(.55, .95)]); }
      polygon(ctx, [160, 202, 224], pts.map(p2 => [p2[0] + 2, p2[1] + 2] as [number, number]));
      polygon(ctx, [224, 242, 252], pts); polygon(ctx, [250, 254, 255], pts, 1);
      line(ctx, [170, 212, 232], pts[0]!, [ox, oy], 1); line(ctx, [170, 212, 232], [ox, oy], pts[3]!, 1);
      line(ctx, [204, 232, 248], [ox - rr * .5, oy + rr * .18], [ox + rr * .4, oy + rr * .12], 1);
    }
  }
  // cold shallow-water halo + frosted shoreline foam around land and reefs
  const { cv: ovc, ctx: ov } = makeCanvas(WORLD_W * scale, WORLD_H * scale); ov.scale(scale, scale);
  const blobs: Array<{ land: boolean; x: number; y: number; r: number }> = [];
  for (const h of order) {
    const isLand = land.has(key(h)), isReef = kindOf(h) === 'reef';
    if (!isLand && !isReef) continue;
    const p = hexCenter(h);
    for (let i = 0; i < (isLand ? 4 : 3); i++) {
      const a = rng.random() * 6.28, rr = rng.random() * HEX * .42;
      blobs.push({ land: isLand, x: p[0] + Math.cos(a) * rr, y: p[1] + Math.sin(a) * rr, r: rng.uniform(.64, .92) * HEX * (isLand ? 1 : .54) });
    }
  }
  for (const b of blobs) circle(ov, [118, 210, 222, 34], [b.x, b.y], b.r + 24);
  for (const b of blobs) circle(ov, [150, 222, 234, 50], [b.x, b.y], b.r + 14);
  for (const b of blobs) circle(ov, [206, 242, 250, 78], [b.x, b.y], b.r + 6);
  for (const b of blobs) circle(ov, [244, 254, 255, 140], [b.x, b.y], b.r + 1.5);
  ctx.drawImage(ovc as CanvasImageSource, 0, 0, WORLD_W, WORLD_H);
  ovc.width = 0; ovc.height = 0;              // the composite is done: release the full-size temporary canvas
  // land rim: thin frosted surf ring, pale icy shore, snow interior
  for (const b of blobs) if (b.land) circle(ctx, [150, 190, 214], [b.x, b.y], b.r + 1.6);
  for (const b of blobs) if (b.land) circle(ctx, [236, 247, 255], [b.x - .5, b.y - .5], b.r);
  for (const b of blobs) if (b.land) circle(ctx, [204, 222, 234], [b.x, b.y], Math.max(2, b.r - 2.4));
  for (const b of blobs) if (b.land) circle(ctx, [242, 250, 255], [b.x - 1, b.y - 1], Math.max(1, b.r - 4.6));
  // islands: snow drifts, pines, snow rocks, shrubs, cabins / campfires, midnight clocks
  for (const h of order) {
    if (!land.has(key(h))) continue;
    const p = hexCenter(h);
    if (kindOf(h) === 'island') {
      for (let i = 0; i < 5; i++) {
        const a = rng.random() * 6.28, rr = rng.random() * HEX * .32, x = p[0] + Math.cos(a) * rr, y = p[1] + Math.sin(a) * rr, r = rng.uniform(.3, .46) * HEX;
        circle(ctx, [210, 228, 244], [x, y], r); circle(ctx, [248, 252, 255], [x - 1.5, y - 1.5], r * .9);
      }
      for (let i = 0; i < 4; i++) {
        const a = rng.random() * 6.28, rr = rng.random() * HEX * .25, x = p[0] + Math.cos(a) * rr, y = p[1] + Math.sin(a) * rr, r = rng.uniform(.24, .36) * HEX;
        circle(ctx, i % 2 ? [186, 210, 230] : [214, 232, 246], [x, y], r);
      }
      for (let i = 0; i < 3; i++) {
        const a = rng.random() * 6.28, rr = rng.random() * HEX * .22;
        circle(ctx, [250, 253, 255], [p[0] + Math.cos(a) * rr - 1, p[1] + Math.sin(a) * rr - 1], rng.uniform(2.2, 4));
      }
      const nf = rng.choice([2, 3, 3]);
      for (let i = 0; i < nf; i++) { const a0 = rng.random() * 6.28; foamArc(ctx, p[0], p[1], HEX * rng.uniform(.56, .76), a0, a0 + rng.uniform(.4, .95), rng.uniform(1.4, 2.4), 200); }
      const n = rng.choice([2, 3, 3, 4]);
      for (let i = 0; i < n; i++) {
        const a = rng.random() * 6.28, rr = rng.random() * HEX * .42, x = p[0] + Math.cos(a) * rr, y = p[1] + Math.sin(a) * rr;
        pine(ctx, x, y, rng.uniform(10, 15), rng, rng.random() < .26);
      }
      for (let i = 0; i < 3; i++) { const a = rng.random() * 6.28, rr = rng.random() * HEX * .44; shrub(ctx, p[0] + Math.cos(a) * rr, p[1] + Math.sin(a) * rr, rng.uniform(3.2, 4.8), rng); }
      if (rng.random() < .55) rock(ctx, p[0] + rng.uniform(-18, 18), p[1] + rng.uniform(-14, 14), rng.uniform(4, 7.5), rng, [116, 116, 124], true);
      if (rng.random() < .44) midnightClock(ctx, p[0] + rng.uniform(-16, 16), p[1] + rng.uniform(-4, 8), rng.uniform(8.5, 12));
      if (rng.random() < .24) cabin(ctx, p[0] + rng.uniform(-13, 13), p[1] + rng.uniform(-9, 5), rng.uniform(5.5, 7.2), rng.choice<RGB>([[176, 98, 62], [150, 112, 70], [120, 84, 54]]));
      else if (rng.random() < .26) campfire(ctx, p[0] + rng.uniform(-15, 15), p[1] + rng.uniform(-10, 9), rng.uniform(3, 4.4));
    } else {
      // town hex: snow-covered islet under the town sprite
      for (let i = 0; i < 5; i++) { const a = i * Math.PI * 2 / 5 + .3; circle(ctx, [210, 228, 242], [p[0] + Math.cos(a) * 10, p[1] + Math.sin(a) * 9], 21); }
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + .8; circle(ctx, i % 2 ? [240, 248, 254] : [224, 238, 250], [p[0] + Math.cos(a) * 7, p[1] + Math.sin(a) * 6], 16); }
      for (let i = 0; i < 2; i++) { const a0 = rng.random() * 6.28; foamArc(ctx, p[0], p[1], rng.uniform(31, 36), a0, a0 + rng.uniform(.5, 1), 2.0, 190); }
    }
  }
  // reefs (icy coral clusters + snow rocks + foam rings) and wrecks (with floating barrels & crates)
  for (const h of order) {
    const v = kindOf(h), p = hexCenter(h);
    if (v === 'reef') {
      circle(ctx, [128, 222, 232, 60], [p[0], p[1]], HEX * .56);
      for (let i = 0; i < 7; i++) { const a = i * Math.PI * 2 / 7 + rng.random() * .25; foamArc(ctx, p[0], p[1], HEX * rng.uniform(.44, .6), a, a + rng.uniform(.35, .7), rng.uniform(1.6, 2.5), 210); }
      circle(ctx, [64, 146, 160], [p[0], p[1]], HEX * .3); circle(ctx, [40, 118, 136], [p[0], p[1]], HEX * .18);
      for (let i = 0; i < 6; i++) {
        const a = rng.random() * 6.28, rr = rng.random() * HEX * .4, x = p[0] + Math.cos(a) * rr, y = p[1] + Math.sin(a) * rr;
        const col = rng.choice<RGB>([[122, 190, 216], [176, 138, 206], [94, 162, 188], [214, 148, 180], [138, 208, 218]]);
        coral(ctx, x, y, rng.uniform(4.6, 8.2), col, rng);
      }
      for (let i = 0; i < 3; i++) rock(ctx, p[0] + rng.uniform(-15, 15), p[1] + rng.uniform(-13, 13), rng.uniform(3.5, 6), rng, [96, 96, 108], true);
    } else if (v === 'wreck') drawWreck(ctx, p, rng);
  }
  // sparkle points for the animated water shimmer
  const sparkles: Array<[number, number, number]> = [];
  for (let i = 0; i < 1100; i++) {
    const s: [number, number, number] = [rng.uniform(0, WORLD_W), rng.uniform(0, WORLD_H), rng.random() * 6.28];
    if (kindOf(pixelToHex([s[0], s[1]])) === 'sea') sparkles.push(s);
  }
  const mw = 250, mh = Math.trunc(mw * WORLD_H / WORLD_W);
  const { cv: mini, ctx: mctx } = makeCanvas(mw, mh);
  mctx.imageSmoothingQuality = 'high'; mctx.drawImage(cv as CanvasImageSource, 0, 0, mw, mh);
  return { art: cv, sparkles, mini };
}

function drawWreck(ctx: Ctx, p: Pt, rng: Rng) {
  const ang = rng.uniform(-.7, .7), ca = Math.cos(ang), sa = Math.sin(ang);
  const wp = (x: number, y: number): [number, number] => [p[0] + x * ca - y * sa, p[1] + x * sa + y * ca];
  const outline: Array<[number, number]> = [[-22, -7], [10, -9], [24, 0], [10, 9], [-22, 7]];
  polygon(ctx, [20, 60, 70], outline.map(q => wp(q[0] + 3, q[1] + 4)));
  polygon(ctx, [52, 36, 24], outline.map(q => wp(q[0], q[1])));
  polygon(ctx, [98, 68, 40], ([[-19, -5], [8, -6.5], [19, 0], [8, 6.5], [-19, 5]] as Array<[number, number]>).map(q => wp(q[0], q[1])));
  for (let i = -3; i < 4; i++) line(ctx, [60, 40, 26], wp(-18, i * 1.6), wp(12 - Math.abs(i), i * 1.6), 1);
  // frost / snow on the hull and mast
  polygon(ctx, [240, 248, 255, 170], [wp(-19, -5), wp(8, -6.5), wp(14, -3.4), wp(-12, -2.4)]);
  line(ctx, [244, 251, 255], wp(0, 0), wp(10, -16), 2);
  polygon(ctx, [20, 60, 70], [wp(-2, -8), wp(8, -6), wp(6, 8), wp(-8, 4)]);
  line(ctx, [70, 48, 30], wp(0, 0), wp(10, -16), 3); line(ctx, [70, 48, 30], wp(4, -10), wp(-6, -16), 2);
  polygon(ctx, [210, 200, 180], [wp(10, -16), wp(18, -14), wp(13, -8)]);
  // floating flotsam: barrels and crates bobbing near the hull
  const fl = rng.choice([2, 3]);
  for (let i = 0; i < fl; i++) {
    const a = rng.random() * 6.28, rr = rng.uniform(15, 24), x = p[0] + Math.cos(a) * rr, y = p[1] + Math.sin(a) * rr;
    if (rng.random() < .5) barrel(ctx, x, y, rng.uniform(3.0, 4.2)); else crate(ctx, x, y, rng.uniform(2.6, 3.8), rng.uniform(-.6, .6));
  }
  for (let k = 0; k < 4; k++) circle(ctx, [200, 240, 240], wp(rng.uniform(-24, 24), rng.uniform(-10, 10)), 2, 1);
}
void ({} as Color);
