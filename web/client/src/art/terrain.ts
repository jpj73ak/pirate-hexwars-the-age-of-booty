// Pre-rendered sea map. Decoration comes from a seeded generator, so a given art_seed always looks the same.
import { HEX, WORLD_H, WORLD_W, SEA_DEEP, SEA_SHALLOW, clamp, hexCenter, hexPoly, mix, nbrs, pixelToHex, shade, type Hex, type RGB } from '../core';
import { Rng } from '../rng';
import { circle, line, makeCanvas, polygon, rect, type Canvas, type Color, type Ctx, type Pt } from '../draw';
import { rock } from './helpers';
import { pine, midnightClock } from './festive';

export interface Terrain { art: Canvas; sparkles: Array<[number, number, number]>; mini: Canvas }
const key = (h: Hex) => `${h[0]},${h[1]}`;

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
    }
  }
  // shoreline foam: three growing translucent rings under the sand
  const { cv: ovc, ctx: ov } = makeCanvas(WORLD_W * scale, WORLD_H * scale); ov.scale(scale, scale);
  const blobs: Array<{ land: boolean; x: number; y: number; r: number }> = [];
  for (const h of order) {
    const isLand = land.has(key(h)), isReef = kindOf(h) === 'reef';
    if (!isLand && !isReef) continue;
    const p = hexCenter(h);
    for (let i = 0; i < (isLand ? 6 : 4); i++) {
      const a = rng.random() * 6.28, rr = rng.random() * HEX * .45;
      blobs.push({ land: isLand, x: p[0] + Math.cos(a) * rr, y: p[1] + Math.sin(a) * rr, r: rng.uniform(.55, .8) * HEX * (isLand ? 1 : .55) });
    }
  }
  for (const b of blobs) circle(ov, [120, 230, 220, 34], [b.x, b.y], b.r + 16);
  for (const b of blobs) circle(ov, [200, 250, 250, 70], [b.x, b.y], b.r + 6);
  for (const b of blobs) circle(ov, [245, 255, 255, 150], [b.x, b.y], b.r + 2);
  ctx.drawImage(ovc as CanvasImageSource, 0, 0, WORLD_W, WORLD_H);
  for (const b of blobs) if (b.land) circle(ctx, [204, 214, 216], [b.x, b.y], b.r);
  for (const b of blobs) if (b.land) circle(ctx, [248, 252, 255], [b.x - 1, b.y - 1], b.r * .92);
  for (const h of order) {
    if (!land.has(key(h))) continue;
    const p = hexCenter(h);
    if (kindOf(h) === 'island') {
      for (let i = 0; i < 4; i++) {
        const a = rng.random() * 6.28, rr = rng.random() * HEX * .35, x = p[0] + Math.cos(a) * rr, y = p[1] + Math.sin(a) * rr, r = rng.uniform(.3, .5) * HEX;
        circle(ctx, [232, 242, 250], [x, y], r); circle(ctx, [255, 255, 255], [x - 2, y - 2], r * .8);
      }
      for (let i = 0; i < 2; i++) {
        const a = rng.random() * 6.28, rr = rng.random() * HEX * .3, x = p[0] + Math.cos(a) * rr, y = p[1] + Math.sin(a) * rr;
        circle(ctx, [176, 206, 218], [x, y], HEX * .2); circle(ctx, [252, 255, 255], [x - 2, y - 2], HEX * .12);
      }
      const n = rng.choice([2, 3, 3, 4]);
      for (let i = 0; i < n; i++) { const a = rng.random() * 6.28, rr = rng.random() * HEX * .5; pine(ctx, p[0] + Math.cos(a) * rr, p[1] + Math.sin(a) * rr, rng.uniform(11, 16), rng, rng.random() < .28); }
      if (rng.random() < .45) midnightClock(ctx, p[0] + rng.uniform(-16, 16), p[1] + rng.uniform(-4, 8), rng.uniform(9, 13));
      if (rng.random() < .6) rock(ctx, p[0] + rng.uniform(-18, 18), p[1] + rng.uniform(-14, 14), rng.uniform(4, 8), rng, [118, 116, 120], true);
    } else circle(ctx, [242, 249, 255], p, HEX * .6);
  }
  for (const h of order) {
    const v = kindOf(h), p = hexCenter(h);
    if (v === 'reef') {
      for (let i = 0; i < 9; i++) {
        const a = rng.random() * 6.28, rr = rng.random() * HEX * .55, x = p[0] + Math.cos(a) * rr, y = p[1] + Math.sin(a) * rr;
        const col = rng.choice<RGB>([[222, 110, 120], [236, 150, 110], [170, 100, 170], [120, 120, 140]]);
        circle(ctx, shade(col, .6), [x + 1, y + 2], rng.uniform(4, 8)); circle(ctx, col, [x, y], rng.uniform(3, 7));
        for (let k = 0; k < 5; k++) { const bb = k * 1.26 + rng.random(); line(ctx, shade(col, 1.2), [x, y], [x + Math.cos(bb) * 7, y + Math.sin(bb) * 7], 2); }
      }
      for (let i = 0; i < 3; i++) rock(ctx, p[0] + rng.uniform(-16, 16), p[1] + rng.uniform(-14, 14), rng.uniform(4, 7), rng, [86, 82, 96], true);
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
  polygon(ctx, [20, 60, 70], [wp(-2, -8), wp(8, -6), wp(6, 8), wp(-8, 4)]);
  line(ctx, [70, 48, 30], wp(0, 0), wp(10, -16), 3); line(ctx, [70, 48, 30], wp(4, -10), wp(-6, -16), 2);
  polygon(ctx, [210, 200, 180], [wp(10, -16), wp(18, -14), wp(13, -8)]);
  for (let k = 0; k < 4; k++) circle(ctx, [200, 240, 240], wp(rng.uniform(-24, 24), rng.uniform(-10, 10)), 2, 1);
}
void ({} as Color);
