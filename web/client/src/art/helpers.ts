import { clamp, type RGB } from '../core';
import { Rng } from '../rng';
import { circle, ellipse, polygon, rect, makeCanvas, css, type Canvas, type Ctx, type Color } from '../draw';
import { CanvasLru, canvasBytes } from './cache';

export function palm(ctx: Ctx, x: number, y: number, s: number, rng: Rng) {
  ellipse(ctx, [205, 178, 112], x - s * .6 + 3, y - s * .3 + 4, s * 1.3, s * .8);
  const n = 8;
  for (let i = 0; i < n; i++) {
    const a = rng.random() * .35 + i * 2 * Math.PI / n;
    const ex = x + Math.cos(a) * s, ey = y + Math.sin(a) * s * .85;
    const mx = (x + ex) / 2, my = (y + ey) / 2, nx = -Math.sin(a) * s * .24, ny = Math.cos(a) * s * .24;
    const col: RGB = i % 2 ? [34, 140, 66] : [24, 116, 54];
    polygon(ctx, col, [[x, y], [mx + nx, my + ny], [ex, ey], [mx - nx, my - ny]]);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); ctx.strokeStyle = css([18, 92, 44]); ctx.lineWidth = 1; ctx.stroke();
  }
  circle(ctx, [120, 82, 42], [Math.trunc(x), Math.trunc(y)], Math.max(2, Math.trunc(s * .18)));
  circle(ctx, [86, 56, 28], [Math.trunc(x) + 1, Math.trunc(y) + 1], Math.max(1, Math.trunc(s * .08)));
}

export function rock(ctx: Ctx, x: number, y: number, r: number, rng: Rng, col: RGB = [118, 116, 120], snow = false) {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + .3; pts.push([x + Math.cos(a) * r * rng.uniform(.75, 1.1), y + Math.sin(a) * r * rng.uniform(.6, 1)]); }
  const sh = (c: RGB, f: number): RGB => c.map(v => clamp(Math.trunc(v * f), 0, 255)) as RGB;
  polygon(ctx, sh(col, .65), pts.map(p => [p[0] + 1.5, p[1] + 2] as [number, number]));
  polygon(ctx, col, pts);
  polygon(ctx, sh(col, 1.25), [pts[0]!, pts[1]!, pts[2]!, [x, y]]);
  if (snow) polygon(ctx, [246, 251, 255], [[x - r * .55, y - r * .05], [x - r * .2, y - r * .7], [x + r * .25, y - r * .5], [x + r * .05, y - r * .08], [x - r * .25, y - r * .12]]);
}

export function skull(ctx: Ctx, x: number, y: number, r: number, col: Color = [240, 240, 235]) {
  circle(ctx, col, [x, y - r * .15], r);
  rect(ctx, col, x - r * .5, y + r * .3, r, r * .7);
  for (const dx of [-.4, .4]) circle(ctx, [25, 25, 30], [x + dx * r, y - r * .15], Math.max(1, r * .28));
  polygon(ctx, [25, 25, 30], [[x, y + r * .1], [x - r * .12, y + r * .3], [x + r * .12, y + r * .3]]);
}

const soft = new CanvasLru<Canvas>(2 * 1024 * 1024, canvasBytes, 128);
/** A soft round glow (4 stacked translucent discs), cached. Used for smoke, glows and clouds. */
export function softCircle(r: number, col: RGB): Canvas {
  const rr = Math.max(1, Math.trunc(r)), key = `${rr},${col.join(',')}`;
  let c = soft.get(key);
  if (!c) {
    const { cv, ctx } = makeCanvas(rr * 2 + 2, rr * 2 + 2);
    for (let i = 4; i >= 1; i--) circle(ctx, [col[0], col[1], col[2], 70 + 40 * (4 - i)], [rr + 1, rr + 1], Math.max(1, Math.trunc(rr * i / 4)));
    soft.set(key, cv); c = cv;
  }
  return c;
}
export function clearSoftCache() { soft.clear(); }
