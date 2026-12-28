// New Year edition decoration: snowy pines, midnight clocks, New Year gifts, falling snow and fireworks.
import { type RGB } from '../core';
import { type Rng } from '../rng';
import { circle, ellipse, line, polygon, rect, type Ctx } from '../draw';

export const NEW_YEAR_LIGHTS: RGB[] = [[255, 214, 90], [255, 110, 180], [96, 210, 220], [164, 128, 255], [255, 156, 80]];
export const NEW_YEAR_COLS: RGB[] = [[255, 214, 90], [255, 110, 180], [110, 220, 255], [176, 144, 255], [255, 156, 80], [130, 240, 170]];

export function pine(ctx: Ctx, x: number, y: number, s: number, rng: Rng, lights = false) {
  ellipse(ctx, [195, 210, 220], x - s * .5 + 4, y + s * .22 + 4, s * 1.05, s * .38);
  rect(ctx, [96, 64, 38], Math.trunc(x - s * .09), Math.trunc(y + s * .15), Math.max(2, Math.trunc(s * .18)), Math.max(2, Math.trunc(s * .35)));
  for (let i = 0; i < 3; i++) {
    const w = s * (.76 - i * .17), cy = y + s * .18 - i * s * .34, top = cy - s * .58;
    const col: RGB = i % 2 === 0 ? [32, 128, 72] : [24, 108, 60];
    polygon(ctx, col, [[x, top], [x + w, cy], [x - w, cy]]);
    const sw = w * .6, sy = top + s * .30;
    polygon(ctx, [244, 250, 255], [[x, top], [x + sw, sy], [x + sw * .45, sy - s * .05], [x, sy + s * .04], [x - sw * .45, sy - s * .05], [x - sw, sy]]);
    if (lights) for (const [k, cc] of [[-.5, NEW_YEAR_LIGHTS[1]], [0, NEW_YEAR_LIGHTS[0]], [.5, NEW_YEAR_LIGHTS[2]]] as Array<[number, RGB]>) {
      circle(ctx, cc, [Math.trunc(x + k * w * 1.1), Math.trunc(cy - s * .1 + (i % 2) * s * .04)], Math.max(1, Math.trunc(s * .075)));
    }
  }
  if (lights) {
    circle(ctx, [255, 228, 100], [Math.trunc(x), Math.trunc(y - s * 1.02)], Math.max(2, Math.trunc(s * .12)));
    circle(ctx, [255, 250, 190], [Math.trunc(x), Math.trunc(y - s * 1.02)], Math.max(1, Math.trunc(s * .06)));
  }
  void rng;
}

/** A little midnight clock on a post, with gold star and streamers — the New Year island decoration. */
export function midnightClock(ctx: Ctx, x: number, y: number, s: number) {
  ellipse(ctx, [190, 208, 220], Math.trunc(x - s * .55), Math.trunc(y + s * .68), Math.trunc(s * 1.15), Math.trunc(s * .32));
  rect(ctx, [112, 78, 50], Math.trunc(x - s * .08), Math.trunc(y + s * .08), Math.max(2, Math.trunc(s * .16)), Math.max(3, Math.trunc(s * .66)));
  rect(ctx, [255, 214, 90], Math.trunc(x - s * .5), Math.trunc(y + s * .62), Math.max(3, Math.trunc(s * 1.0)), Math.max(2, Math.trunc(s * .1)), 0, 2);
  const cx = Math.trunc(x), cy = Math.trunc(y - s * .38), rr = Math.max(4, Math.trunc(s * .46));
  circle(ctx, [255, 214, 90], [cx, cy], rr);
  circle(ctx, [255, 246, 200], [cx, cy], rr, Math.max(1, Math.trunc(s * .05)));
  circle(ctx, [26, 40, 84], [cx, cy], Math.max(2, Math.trunc(rr * .78)));
  const lw = Math.max(1, Math.trunc(s * .07));
  line(ctx, [255, 242, 196], [cx, cy], [cx, cy - Math.trunc(rr * .55)], lw);
  line(ctx, [255, 242, 196], [cx, cy], [cx + Math.trunc(rr * .36), cy - Math.trunc(rr * .34)], lw);
  circle(ctx, [255, 220, 110], [cx, cy], Math.max(1, Math.trunc(s * .07)));
  for (const [dx, col] of [[-.62, [255, 110, 180]], [-.32, [110, 220, 255]], [.32, [176, 144, 255]], [.62, [130, 240, 170]]] as Array<[number, RGB]>) {
    line(ctx, col, [cx + Math.trunc(dx * rr), cy], [cx + Math.trunc(dx * rr * 1.6), cy + Math.trunc(s * .38)], Math.max(1, Math.trunc(s * .05)));
  }
  // tiny gold star above the clock
  const sy = y - s * .98, pts: Array<[number, number]> = [];
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = (i % 2 ? s * .09 : s * .2); pts.push([x + Math.cos(a) * r, sy + Math.sin(a) * r]); }
  polygon(ctx, [255, 224, 110], pts);
}

const GIFT_COLS: Record<string, [RGB, RGB]> = {
  gold: [[92, 72, 178], [255, 215, 90]], wood: [[34, 142, 120], [250, 236, 180]],
  upgrade: [[56, 112, 210], [255, 215, 90]], festive: [[122, 72, 170], [255, 224, 128]],
};
const shadeRGB = (c: RGB, f: number): RGB => [Math.min(255, Math.trunc(c[0] * f)), Math.min(255, Math.trunc(c[1] * f)), Math.min(255, Math.trunc(c[2] * f))];

export function giftBox(ctx: Ctx, x: number, y: number, s: number, kind: string) {
  const [box, rib] = GIFT_COLS[kind] ?? GIFT_COLS.gold!;
  const bx = x - s * .5, by = y - s * .32;
  rect(ctx, shadeRGB(box, .65), Math.trunc(bx + 2), Math.trunc(by + 3), Math.trunc(s), Math.trunc(s * .75), 0, Math.max(1, Math.trunc(s * .1)));
  rect(ctx, box, Math.trunc(bx), Math.trunc(by), Math.trunc(s), Math.trunc(s * .75), 0, Math.max(1, Math.trunc(s * .1)));
  rect(ctx, rib, Math.trunc(x - s * .1), Math.trunc(by), Math.max(2, Math.trunc(s * .2)), Math.trunc(s * .75));
  rect(ctx, rib, Math.trunc(bx), Math.trunc(y - s * .08), Math.trunc(s), Math.max(2, Math.trunc(s * .16)));
  ellipse(ctx, rib, Math.trunc(x - s * .34), Math.trunc(y - s * .34), Math.trunc(s * .3), Math.trunc(s * .2));
  ellipse(ctx, rib, Math.trunc(x + s * .04), Math.trunc(y - s * .34), Math.trunc(s * .3), Math.trunc(s * .2));
  circle(ctx, shadeRGB(rib, .8), [Math.trunc(x), Math.trunc(y - s * .24)], Math.max(1, Math.trunc(s * .09)));
  // a tiny New Year star on the box
  circle(ctx, [255, 246, 190], [Math.trunc(x - s * .3), Math.trunc(y + s * .08)], Math.max(1, Math.trunc(s * .07)));
}

export interface Firework { x: number; y: number; age: number; col: RGB; seed: number; }

/** Where the midnight fireworks are bursting in a view w x h at time t (empty between shows). */
export function fireworksAt(t: number, w: number, h: number, period = 52, dur = 12): Firework[] {
  const ph = ((t % period) + period) % period;
  if (ph >= dur) return [];
  const round = Math.floor(t / period);
  const out: Firework[] = [];
  for (let i = 0; i < 5; i++) {
    const age = ph - i * 2.15;
    if (age < -.45 || age > 2.5) continue;
    const hsh = (i * 37 + round * 53) % 11;
    const x = w * (.14 + .72 * (hsh / 10));
    const y = h * (.14 + .20 * (((i * 3 + round) % 5) / 4));
    out.push({ x, y, age, col: NEW_YEAR_COLS[(i + round) % NEW_YEAR_COLS.length]!, seed: i * 1.7 + round * .9 });
  }
  return out;
}

export function drawFireworks(ctx: Ctx, w: number, h: number, t: number) {
  for (const fw of fireworksAt(t, w, h)) {
    if (fw.age < 0) {
      const k = (fw.age + .45) / .45, x = fw.x + Math.sin(fw.age * 26) * 3, y = h - (h - fw.y) * k;
      for (let j = 1; j <= 6; j++) {
        const ky = Math.max(0, k - j * .07), yy = h - (h - fw.y) * ky;
        ctx.globalAlpha = .32 * (1 - j / 7);
        circle(ctx, fw.col, [x, yy], Math.max(1, 2.6 - j * .28));
      }
      ctx.globalAlpha = 1; circle(ctx, [255, 248, 210], [x, y], Math.max(1.5, 2.4));
      continue;
    }
    const k = Math.min(1, fw.age / 2.5), fade = Math.max(0, 1 - k);
    const grow = 1 - Math.pow(1 - Math.min(1, fw.age / .6), 2);
    const R = 7 + 44 * grow, n = 18;
    if (fw.age < .32) {
      ctx.globalAlpha = (1 - fw.age / .32) * .75;
      circle(ctx, [255, 248, 214], [fw.x, fw.y], 6 + 22 * fw.age);
    }
    for (let j = 0; j < n; j++) {
      const a = j * Math.PI * 2 / n + fw.seed, dist = R * (j % 2 ? .82 : 1);
      const px = fw.x + Math.cos(a) * dist, py = fw.y + Math.sin(a) * dist * .78 + k * k * 12;
      ctx.globalAlpha = fade * (j % 3 === 0 ? .6 : .9);
      circle(ctx, fw.col, [px, py], Math.max(1.2, 2.9 * fade + .8));
      if (j % 3 === 0) circle(ctx, [255, 252, 230], [px, py], Math.max(1, 1.3 * fade + .4));
    }
  }
  ctx.globalAlpha = 1;
}

/** Animated falling snow in screen coordinates. */
export function drawSnow(ctx: Ctx, w: number, h: number, t: number, n = 70) {
  for (let i = 0; i < n; i++) {
    const sp = 18 + (i % 9) * 5;
    const x = ((i * 149.3 + t * (6 + i % 5) * 3) % (w + 24)) - 12;
    const y = ((i * 97.7 + t * sp) % (h + 16)) - 8;
    const sway = Math.sin(t * 1.2 + i * 1.7) * 6;
    const r = i % 7 === 0 ? 2.4 : i % 3 === 0 ? 1.8 : 1.2;
    ctx.globalAlpha = i % 5 === 0 ? .55 : .85;
    circle(ctx, [240, 248, 255], [x + sway, y], r);
  }
  ctx.globalAlpha = 1;
}
