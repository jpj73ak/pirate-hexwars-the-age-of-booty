// Town sprites. One sprite per (owner, kind, tier), cached.
import { FCOL, FDARK, NEUTRAL, lerp, mix, shade, type RGB } from '../core';
import { circle, line, makeCanvas, polygon, rect, type Canvas, type Pt } from '../draw';
import { skull } from './helpers';
import { NEW_YEAR_LIGHTS } from './festive';

const cache = new Map<string, Canvas>();
export const TOWN_KK = 2, TOWN_SIZE = 104 * TOWN_KK;

export function townSprite(owner: number, kind: string, tier = 0): Canvas {
  const key = `${owner},${kind},${tier}`;
  const hit = cache.get(key); if (hit) return hit;
  const KK = TOWN_KK, S = TOWN_SIZE, c = S >> 1;
  const { cv, ctx } = makeCanvas(S, S);
  const col = FCOL[owner] ?? FCOL[NEUTRAL]!, dk = FDARK[owner] ?? FDARK[NEUTRAL]!;
  const T = (x: number, y: number): [number, number] => [c + x * KK, c + y * KK];
  const stone: RGB = [170, 164, 150], stoneD: RGB = [112, 106, 96];
  rect(ctx, [110, 76, 44], ...T(24, -3), 26 * KK, 6 * KK);
  for (let i = 0; i < 6; i++) line(ctx, [80, 54, 30], T(26 + i * 4, -3), T(26 + i * 4, 3), 1);
  for (const y of [-3.5, 3.5]) for (let i = 0; i < 6; i++) circle(ctx, [60, 40, 24], T(27 + i * 4.5, y), Math.trunc(1 * KK));
  let wall: Array<[number, number]> = [];
  let ctr: [number, number] = [c, c];
  if (kind === 'lair') {
    circle(ctx, [90, 62, 38], [c, c], 30 * KK);
    for (let i = 0; i < 36; i++) {
      const a = i * Math.PI / 18, x = c + Math.cos(a) * 31 * KK, y = c + Math.sin(a) * 31 * KK;
      circle(ctx, [60, 40, 24], [x, y], Math.trunc(3.4 * KK)); circle(ctx, [138, 98, 58], [x - 1, y - 1], Math.trunc(2.6 * KK));
      if (i % 6 === 0) circle(ctx, [225, 215, 195], [x, y], Math.trunc(1.0 * KK));
    }
    circle(ctx, [70, 52, 38], [c, c], 27 * KK);
    for (const [hx, hy, r] of [[-14, -10, 7], [13, -12, 6], [-12, 13, 6.5], [14, 12, 7]] as Array<[number, number, number]>) {
      polygon(ctx, [40, 30, 34], [T(hx - r, hy + r), T(hx, hy - r), T(hx + r, hy + r)]);
      polygon(ctx, mix(dk, [0, 0, 0], .2), [T(hx, hy - r), T(hx + r, hy + r), T(hx, hy + r)]);
      line(ctx, [200, 190, 170], T(hx, hy - r), T(hx, hy + r), 1);
    }
    circle(ctx, [100, 98, 100], [c, c], 10 * KK); circle(ctx, [130, 128, 130], [c - 2, c - 2], Math.trunc(8 * KK));
    skull(ctx, c, c, Math.trunc(5 * KK));
    for (const a of [.4, 2.0, 3.6, 5.2]) {
      const tx = c + Math.cos(a) * 24 * KK, ty = c + Math.sin(a) * 24 * KK;
      circle(ctx, [255, 120, 30], [tx, ty], Math.trunc(3 * KK)); circle(ctx, [255, 220, 90], [tx, ty], Math.trunc(1.5 * KK));
    }
    for (const [bx, by] of [[-4, 18], [3, 19], [-20, 2]] as Array<[number, number]>) {
      circle(ctx, [100, 66, 36], T(bx, by), Math.trunc(3 * KK)); circle(ctx, [60, 40, 24], T(bx, by), Math.trunc(3 * KK), 1);
    }
  } else {
    const n = kind === 'home' ? 6 : 4, R = kind === 'home' ? 29 : 27;
    for (let i = 0; i < n; i++) wall.push(T(Math.cos(Math.PI / n * (2 * i + 1)) * R, Math.sin(Math.PI / n * (2 * i + 1)) * R));
    if (n === 4) wall = [0, 1, 2, 3].map(i => T(Math.cos(Math.PI / 4 + i * Math.PI / 2) * R * 1.05, Math.sin(Math.PI / 4 + i * Math.PI / 2) * R * 1.05));
    polygon(ctx, [90, 84, 74], wall.map(p => [p[0] + 2, p[1] + 3] as [number, number]));
    polygon(ctx, stone, wall); polygon(ctx, stoneD, wall, Math.trunc(2 * KK));
    const inner = wall.map(p => [c + (p[0] - c) * .82, c + (p[1] - c) * .82] as [number, number]);
    polygon(ctx, [190, 170, 120], inner);
    for (let i = -3; i < 4; i++) line(ctx, [176, 156, 108], [inner[0]![0] - 30 * KK, c + i * 4 * KK], [inner[0]![0] + 60 * KK, c + i * 4 * KK], 1);
    for (let i = 0; i < n; i++) {
      const a = wall[i]!, b = wall[(i + 1) % n]!;
      for (let k = 1; k < 7; k++) rect(ctx, shade(stone, 1.15), lerp(a[0], b[0], k / 7) - KK, lerp(a[1], b[1], k / 7) - KK, 2 * KK, 2 * KK);
    }
    const hs: Array<[number, number]> = kind !== 'home' ? [[-12, 12], [-2, 15], [11, 11]] : [[-14, 14], [-3, 17], [12, 14], [-16, -14]];
    for (const [hx, hy] of hs) {
      rect(ctx, [226, 214, 184], ...T(hx - 4, hy - 3), 8 * KK, 6 * KK);
      const roof = mix([196, 96, 60], col, .25);
      polygon(ctx, roof, [T(hx - 5, hy - 3), T(hx, hy - 7), T(hx + 5, hy - 3)]);
      polygon(ctx, shade(roof, .7), [T(hx, hy - 7), T(hx + 5, hy - 3), T(hx + 5, hy + 3)]);
    }
    const kr = kind === 'home' ? 10 : 8;
    rect(ctx, stoneD, ...T(-kr - 1, -kr - 1 - 4), (2 * kr + 2) * KK, (2 * kr + 2) * KK);
    rect(ctx, stone, ...T(-kr, -kr - 4), 2 * kr * KK, 2 * kr * KK);
    const roof = [T(-kr - 1, -kr - 4), T(kr + 1, -kr - 4), T(kr + 1, kr - 3), T(-kr - 1, kr - 3)];
    ctr = T(0, -4);
    const facets = [1.15, .95, .75, .9];
    for (let i = 0; i < 4; i++) polygon(ctx, shade(col, facets[i]!), [roof[i]!, roof[(i + 1) % 4]!, ctr]);
    polygon(ctx, [20, 20, 20], roof, 1);
    if (kind === 'home') { circle(ctx, [240, 196, 76], ctr, Math.trunc(3 * KK)); circle(ctx, [255, 235, 150], ctr, Math.trunc(1.5 * KK)); }
    for (const [x, y] of wall) {
      const a = Math.atan2(y - c, x - c);
      for (const da of [-.35, .35]) {
        line(ctx, [25, 25, 30], [x, y], [x + Math.cos(a + da) * 11 * KK, y + Math.sin(a + da) * 11 * KK], Math.trunc(2.2 * KK));
        circle(ctx, [225, 180, 70], [x + Math.cos(a + da) * 10 * KK, y + Math.sin(a + da) * 10 * KK], Math.trunc(1.4 * KK));
      }
      circle(ctx, stoneD, [x, y], Math.trunc(7 * KK)); circle(ctx, stone, [x, y], Math.trunc(6 * KK));
      circle(ctx, col, [x, y], Math.trunc(4 * KK)); circle(ctx, shade(col, 1.4), [x - 1, y - 1], Math.trunc(2 * KK));
    }
  }
  if (tier && kind !== 'lair') {
    for (const [x, y] of wall) { circle(ctx, [240, 200, 80], [x, y], Math.trunc(2.6 * KK)); circle(ctx, [255, 240, 170], [x - 1, y - 1], Math.trunc(1.2 * KK)); }
    if (tier >= 2) {
      const outer = wall.map(p => [c + (p[0] - c) * 1.2, c + (p[1] - c) * 1.2] as [number, number]);
      polygon(ctx, stoneD, outer, Math.trunc(2.5 * KK)); polygon(ctx, stone, outer, Math.trunc(1.2 * KK));
      for (const [x, y] of outer) {
        const a = Math.atan2(y - c, x - c);
        line(ctx, [25, 25, 30], [x, y], [x + Math.cos(a) * 6 * KK, y + Math.sin(a) * 6 * KK], Math.trunc(2.4 * KK));
        circle(ctx, [225, 180, 70], [x + Math.cos(a) * 6 * KK, y + Math.sin(a) * 6 * KK], Math.trunc(1.4 * KK));
      }
    }
    if (tier >= 3) {
      polygon(ctx, [240, 196, 76], wall, Math.trunc(1.6 * KK));
      circle(ctx, [240, 196, 76], ctr, Math.trunc(6 * KK)); circle(ctx, [255, 235, 150], [ctr[0] - 2, ctr[1] - 2], Math.trunc(3 * KK));
    }
  } else if (tier && kind === 'lair') {
    for (let i = 0; i < 12 * tier; i++) { const a = i * 2 * Math.PI / (12 * tier); circle(ctx, [240, 200, 80], [c + Math.cos(a) * 35 * KK, c + Math.sin(a) * 35 * KK], Math.trunc(1.6 * KK)); }
  }
  // ---- New Year edition: snow caps, party lights and a gold midnight star-clock
  if (kind !== 'lair') {
    const nn = kind === 'home' ? 6 : 4;
    for (const [x, y] of wall) {
      circle(ctx, [244, 250, 255], [x, y - 2 * KK], 4.2 * KK);
      circle(ctx, [252, 254, 255], [x - KK, y - 3 * KK], 2.2 * KK);
    }
    for (let i = 0; i < nn; i++) {
      const a = wall[i]!, b = wall[(i + 1) % nn]!;
      for (let k = 1; k < 7; k += 2) {
        const lx = lerp(a[0], b[0], k / 7), ly = lerp(a[1], b[1], k / 7);
        circle(ctx, NEW_YEAR_LIGHTS[(i * 2 + k) % NEW_YEAR_LIGHTS.length]!, [Math.trunc(lx), Math.trunc(ly)], 1.8 * KK);
      }
    }
    circle(ctx, [244, 250, 255], [Math.trunc(ctr[0]), Math.trunc(ctr[1] - 2 * KK)], 4 * KK);
    const mx = c, my = c + 14 * KK;
    circle(ctx, [255, 218, 110], [mx, my], 5 * KK);
    circle(ctx, [30, 44, 88], [mx, my], Math.trunc(3.5 * KK));
    line(ctx, [255, 242, 196], [mx, my], [mx, my - Math.trunc(2.5 * KK)], Math.max(1, KK));
    line(ctx, [255, 242, 196], [mx, my], [mx + Math.trunc(1.8 * KK), my - Math.trunc(1.4 * KK)], Math.max(1, KK));
    circle(ctx, [255, 222, 110], [mx, my], Math.max(1, Math.trunc(1.1 * KK)));
    for (const [dx, cc] of [[-7, [255, 110, 180]], [7, [110, 220, 255]]] as Array<[number, RGB]>) {
      circle(ctx, cc, [c + dx * KK, c + 19 * KK], Math.max(1, Math.trunc(1.4 * KK)));
    }
    if (kind === 'home') polygon(ctx, [244, 250, 255], [[c, c - 21 * KK], [c + 8 * KK, c - 10 * KK], [c, c - 13 * KK], [c - 8 * KK, c - 10 * KK]]);
  } else {
    for (let i = 0; i < 36; i += 4) {
      const a = i * Math.PI / 18, x = c + Math.cos(a) * 31 * KK, y = c + Math.sin(a) * 31 * KK;
      circle(ctx, NEW_YEAR_LIGHTS[(i / 4) % NEW_YEAR_LIGHTS.length]!, [Math.trunc(x), Math.trunc(y)], 2.2 * KK);
      circle(ctx, [246, 251, 255], [Math.trunc(x + 1.5 * KK), Math.trunc(y - 1.5 * KK)], 1.4 * KK);
    }
  }
  cache.set(key, cv); return cv;
}
void ({} as Pt);
