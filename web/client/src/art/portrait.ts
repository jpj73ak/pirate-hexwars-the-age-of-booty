// Captain portraits, drawn procedurally and cached.
import { FCOL, FDARK, NEUTRAL, mix, shade, type RGB } from '../core';
import { arc, circle, ellipse, line, makeCanvas, polygon, rect, type Canvas } from '../draw';
import { skull } from './helpers';
import data from '../captains.json';
import { CanvasLru, canvasBytes } from './cache';

export interface Look {
  skin?: RGB; hair?: RGB | null; hairstyle?: string; beard?: string; beardc?: RGB; hat?: string; hatc?: RGB; coat?: RGB;
  specs?: boolean; patch?: boolean; scar?: boolean; ear?: boolean; smile?: boolean; special?: string;
}
export interface CaptainInfo { arch: string; voice: number; look: Look; faction: number; idx: number }
export const CAPTAINS = data.captains as unknown as Record<string, CaptainInfo>;
export const ARCH = data.arch as unknown as Record<string, [string, string]>;

const cache = new CanvasLru<Canvas>(6 * 1024 * 1024, canvasBytes, 256);

/** Father Time and Baby New Year portraits (New Year computer captains). */
function specialPortrait(L: Look, size: number, faction: number, key: string): Canvas {
  const KK = 3, S = size * KK, u = S / 64;
  const { cv, ctx } = makeCanvas(S, S);
  const P = (x: number, y: number): [number, number] => [x * u, y * u];
  const fc = FCOL[faction] ?? FCOL[NEUTRAL]!, fd = FDARK[faction] ?? FDARK[NEUTRAL]!;
  circle(ctx, fd, [S / 2, S / 2], S / 2); circle(ctx, mix(fd, fc, .5), [S / 2, S * .6], S * .34);
  const lw = Math.max(1, Math.trunc(1.2 * u));
  if (L.special === 'fathertime') {
    // midnight-purple robe
    ellipse(ctx, [72, 64, 128], 6 * u, 44 * u, 52 * u, 36 * u); ellipse(ctx, [112, 98, 176], 6 * u, 44 * u, 52 * u, 36 * u, lw);
    // long white beard
    ellipse(ctx, [246, 247, 251], 17 * u, 28 * u, 30 * u, 32 * u); ellipse(ctx, [202, 208, 222], 17 * u, 28 * u, 30 * u, 32 * u, lw);
    polygon(ctx, [255, 255, 255], [P(21, 31), P(32, 45), P(43, 31), P(41, 45), P(32, 55), P(23, 45)]);
    // face + swept white hair
    ellipse(ctx, [240, 214, 186], 19 * u, 11 * u, 26 * u, 27 * u); ellipse(ctx, [200, 170, 144], 19 * u, 11 * u, 26 * u, 27 * u, lw);
    ellipse(ctx, [248, 249, 252], 13 * u, 4 * u, 38 * u, 13 * u);
    // bushy brows and eyes
    polygon(ctx, [250, 250, 252], [P(22, 23), P(29, 21), P(30, 24), P(23, 26)]);
    polygon(ctx, [250, 250, 252], [P(35, 21), P(42, 23), P(41, 26), P(34, 24)]);
    for (const ex of [25, 39]) { ellipse(ctx, [252, 252, 252], (ex - 3) * u, 25 * u, 6 * u, 4.4 * u); circle(ctx, [28, 24, 30], P(ex, 27), 1.6 * u); }
    // nose + white moustache
    ellipse(ctx, [224, 176, 150], 29 * u, 29 * u, 6 * u, 7 * u);
    ellipse(ctx, [250, 250, 252], 23 * u, 34 * u, 9 * u, 4 * u); ellipse(ctx, [250, 250, 252], 32 * u, 34 * u, 9 * u, 4 * u);
    // gold hourglass badge
    polygon(ctx, [255, 214, 90], [P(10, 50), P(16, 50), P(14.5, 55), P(16, 60), P(10, 60), P(11.5, 55)]);
    circle(ctx, [255, 242, 190], P(13, 55), 1.2 * u);
    for (const [x, y] of [[48, 12], [53, 22], [7, 18]] as Array<[number, number]>) circle(ctx, [255, 224, 120], P(x, y), Math.max(1, Math.trunc(1.3 * u)));
  } else {
    // baby swaddle and blue sash with gold star
    ellipse(ctx, [248, 244, 232], 4 * u, 45 * u, 56 * u, 36 * u); ellipse(ctx, [190, 186, 176], 4 * u, 45 * u, 56 * u, 36 * u, lw);
    polygon(ctx, [70, 110, 180], [P(18, 47), P(48, 53), P(46, 60), P(16, 54)]);
    circle(ctx, [255, 224, 120], P(47, 56), Math.max(1, Math.trunc(2.2 * u)));
    // round face, rosy cheeks
    ellipse(ctx, [250, 216, 188], 16 * u, 17 * u, 32 * u, 30 * u); ellipse(ctx, [210, 168, 140], 16 * u, 17 * u, 32 * u, 30 * u, lw);
    circle(ctx, [246, 150, 150], P(22, 37), Math.max(1, Math.trunc(2.5 * u)));
    circle(ctx, [246, 150, 150], P(42, 37), Math.max(1, Math.trunc(2.5 * u)));
    for (const ex of [25, 39]) {
      ellipse(ctx, [255, 255, 255], (ex - 3) * u, 26 * u, 6 * u, 5.4 * u);
      circle(ctx, [34, 30, 40], P(ex, 28.4), Math.max(1, Math.trunc(1.8 * u)));
      circle(ctx, [255, 255, 255], P(ex - .6, 27.8), Math.max(1, Math.trunc(.5 * u)));
    }
    arc(ctx, [160, 70, 70], 24 * u, 36 * u, 16 * u, 7 * u, Math.PI * 1.1, Math.PI * 1.9, lw);
    // gold New Year top hat with a star
    rect(ctx, [42, 52, 132], 15 * u, -4 * u, 34 * u, 7 * u, 0, Math.max(1, Math.trunc(2 * u)));
    rect(ctx, [52, 64, 150], 19 * u, -20 * u, 26 * u, 19 * u, 0, Math.max(1, Math.trunc(2 * u)));
    rect(ctx, [255, 214, 90], 19 * u, -6 * u, 26 * u, 4 * u);
    circle(ctx, [255, 224, 120], P(32, -11), Math.max(1, Math.trunc(2 * u)));
    circle(ctx, [232, 196, 120], P(32, 19), Math.max(1, Math.trunc(2.5 * u)));
  }
  const { cv: out, ctx: octx } = makeCanvas(size, size);
  octx.imageSmoothingEnabled = true; octx.imageSmoothingQuality = 'high';
  octx.save(); octx.beginPath(); octx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2); octx.clip(); octx.drawImage(cv as CanvasImageSource, 0, 0, size, size); octx.restore();
  circle(octx, fc, [size / 2, size / 2], size / 2 - 1 / KK * 1, Math.max(1, Math.max(3, Math.trunc(2.4 * KK)) / KK));
  cache.set(key, out); return out;
}

export function portrait(name: string, size: number, faction: number): Canvas {
  const key = `${name},${size},${faction}`;
  const hit = cache.get(key); if (hit) return hit;
  const info = CAPTAINS[name]; const L: Look = info ? info.look : {};
  if (L.special) return specialPortrait(L, size, faction, key);
  const KK = 3, S = size * KK, u = S / 64;
  const { cv, ctx } = makeCanvas(S, S);
  const P = (x: number, y: number): [number, number] => [x * u, y * u];
  const skin: RGB = L.skin ?? [236, 190, 150], dk = shade(skin, .8), hair = L.hair ?? null, lw = Math.max(1, Math.trunc(u * .9));
  const fc = FCOL[faction] ?? FCOL[NEUTRAL]!, fd = FDARK[faction] ?? FDARK[NEUTRAL]!;
  circle(ctx, fd, [S / 2, S / 2], S / 2);
  circle(ctx, mix(fd, fc, .5), [S / 2, S * .6], S * .34);
  const coat = L.coat ?? fc;
  ellipse(ctx, coat, 6 * u, 47 * u, 52 * u, 40 * u); ellipse(ctx, shade(coat, 1.3), 6 * u, 47 * u, 52 * u, 40 * u, lw);
  polygon(ctx, [238, 234, 222], [P(26, 49), P(38, 49), P(32, 62)]);
  for (const bx of [-1, 1]) circle(ctx, [240, 200, 80], P(32 + bx * 13, 58), Math.max(1, 1.4 * u));
  const style = L.hairstyle ?? 'short';
  if (hair) {
    ellipse(ctx, hair, 16 * u, 11 * u, 32 * u, 34 * u);
    if (style === 'long') rect(ctx, hair, 16 * u, 26 * u, 32 * u, 24 * u, 0, Math.trunc(6 * u));
    if (style === 'bun') circle(ctx, hair, P(32, 9), 6 * u);
  }
  rect(ctx, dk, 28 * u, 40 * u, 8 * u, 10 * u);
  for (const ex of [16.5, 44.5]) ellipse(ctx, skin, ex * u, 28 * u, 4 * u, 7 * u);
  if (L.ear) circle(ctx, [245, 205, 70], P(17.5, 37), 1.8 * u);
  ellipse(ctx, skin, 19 * u, 14 * u, 26 * u, 30 * u); ellipse(ctx, dk, 19 * u, 14 * u, 26 * u, 30 * u, lw);
  if (hair) polygon(ctx, hair, [P(19, 25), P(22, 15), P(32, 11), P(42, 15), P(45, 25), P(41, 19), P(32, 17), P(23, 19)]);
  const b = L.beard, bc: RGB = L.beardc ?? hair ?? [60, 40, 30];
  if (b === 'full') polygon(ctx, bc, [P(19, 31), P(24, 36), P(40, 36), P(45, 31), P(44, 42), P(38, 49), P(26, 49), P(20, 42)]);
  else if (b === 'goatee') ellipse(ctx, bc, 27 * u, 39 * u, 10 * u, 10 * u);
  else if (b === 'stubble') polygon(ctx, shade(skin, .68), [P(20, 33), P(25, 37), P(39, 37), P(44, 33), P(43, 42), P(37, 47), P(27, 47), P(21, 42)]);
  for (const ex of [26.5, 37.5]) {
    ellipse(ctx, [250, 250, 250], (ex - 3.2) * u, 25 * u, 6.4 * u, 4.6 * u); circle(ctx, [30, 24, 24], P(ex, 27.3), 1.6 * u);
    line(ctx, hair ?? [70, 50, 40], P(ex - 3.5, 23.3), P(ex + 3.5, ex < 30 ? 22.6 : 23.8), Math.max(1, Math.trunc(1.4 * u)));
  }
  if (L.specs) { for (const ex of [26.5, 37.5]) circle(ctx, [110, 84, 50], P(ex, 27.3), 4.6 * u, lw); line(ctx, [110, 84, 50], P(31, 27), P(33, 27), lw); }
  if (L.patch) { ellipse(ctx, [16, 14, 16], 22.6 * u, 23.6 * u, 8 * u, 7.4 * u); line(ctx, [16, 14, 16], P(19, 21), P(45, 29), Math.max(1, Math.trunc(1.6 * u))); }
  if (L.scar) line(ctx, [206, 96, 96], P(41, 21), P(37, 34), Math.max(1, Math.trunc(1.3 * u)));
  ellipse(ctx, dk, 30.3 * u, 29 * u, 3.4 * u, 5 * u);
  if (b === 'mustache') for (const mx of [25.5, 32]) ellipse(ctx, bc, mx * u, 34 * u, 6.5 * u, 3.6 * u);
  if (L.smile) arc(ctx, [120, 50, 50], 27 * u, 34.5 * u, 10 * u, 6.5 * u, Math.PI * 1.1, Math.PI * 1.9, Math.max(1, Math.trunc(1.5 * u)));
  else line(ctx, [110, 60, 56], P(28.5, 39), P(35.5, 39), Math.max(1, Math.trunc(1.4 * u)));
  const hat = L.hat ?? 'none', hc: RGB = L.hatc ?? [40, 40, 50], gold: RGB = [240, 200, 80];
  if (hat === 'tricorn') {
    const pts = [P(5, 23), P(32, 7), P(59, 23), P(50, 25), P(32, 19), P(14, 25)];
    polygon(ctx, hc, pts); polygon(ctx, gold, pts, lw); polygon(ctx, shade(hc, 1.3), [P(20, 20), P(32, 5), P(44, 20)]); circle(ctx, [240, 240, 240], P(32, 15), 1.6 * u);
  } else if (hat === 'captain') {
    const pts = [P(5, 25), P(29, 0), P(35, 0), P(59, 25), P(48, 25), P(32, 13), P(16, 25)];
    polygon(ctx, hc, pts); polygon(ctx, gold, pts, lw); skull(ctx, Math.trunc(32 * u), Math.trunc(11 * u), Math.max(2, Math.trunc(3 * u)));
  } else if (hat === 'bandana') {
    polygon(ctx, hc, [P(17, 20), P(32, 13), P(47, 20), P(46, 26), P(32, 21), P(18, 26)]); circle(ctx, hc, P(47, 23), 3 * u);
    line(ctx, hc, P(47, 23), P(54, 29), Math.max(1, Math.trunc(2 * u)));
    for (const dx of [-6, 0, 6]) circle(ctx, [255, 255, 255], P(32 + dx, 17.5 - Math.abs(dx) * .1), .9 * u);
  } else if (hat === 'cap') {
    ellipse(ctx, hc, 17 * u, 8 * u, 30 * u, 17 * u); polygon(ctx, shade(hc, .7), [P(17, 20), P(47, 20), P(53, 25), P(12, 25)]); circle(ctx, gold, P(32, 15), 1.6 * u);
  }
  // round portrait: clip to a circle, then ring
  const { cv: out, ctx: octx } = makeCanvas(size, size);
  octx.imageSmoothingEnabled = true; octx.imageSmoothingQuality = 'high';
  octx.save(); octx.beginPath(); octx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2); octx.clip(); octx.drawImage(cv as CanvasImageSource, 0, 0, size, size); octx.restore();
  circle(octx, fc, [size / 2, size / 2], size / 2 - 1 / KK * 1, Math.max(1, Math.max(3, Math.trunc(2.4 * KK)) / KK));
  cache.set(key, out); return out;
}

export function clearPortraitCache(): void { cache.clear(); }
