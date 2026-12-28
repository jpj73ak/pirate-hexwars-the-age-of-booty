// Small drawing primitives on a Canvas 2D context, shared by the renderer and menus.
import type { RGB } from './core';

export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type Color = RGB | [number, number, number, number];          // optional 4th value is alpha 0-255
export type Pt = readonly [number, number];
export type Canvas = HTMLCanvasElement | OffscreenCanvas;

export const css = (c: Color): string =>
  c.length === 4 ? `rgba(${c[0]},${c[1]},${c[2]},${(c[3] / 255).toFixed(3)})` : `rgb(${c[0]},${c[1]},${c[2]})`;

/** Makes canvases. Replaced in unit tests, where there is no browser. */
export const canvasFactory: { make: (w: number, h: number) => Canvas } = {
  make(w, h) {
    w = Math.max(1, Math.ceil(w)); h = Math.max(1, Math.ceil(h));
    if (typeof document !== 'undefined') { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
    return new OffscreenCanvas(w, h);
  },
};
export function makeCanvas(w: number, h: number): { cv: Canvas; ctx: Ctx } {
  const cv = canvasFactory.make(w, h);
  const ctx = cv.getContext('2d') as Ctx | null;
  if (!ctx) throw new Error('Canvas 2D is not available in this browser');
  return { cv, ctx };
}

function path(ctx: Ctx, pts: readonly Pt[], close: boolean) {
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
  if (close) ctx.closePath();
}
function paint(ctx: Ctx, col: Color, width: number) {
  if (width > 0) { ctx.strokeStyle = css(col); ctx.lineWidth = width; ctx.lineJoin = 'miter'; ctx.stroke(); }
  else { ctx.fillStyle = css(col); ctx.fill(); }
}

export function polygon(ctx: Ctx, col: Color, pts: readonly Pt[], width = 0) { if (pts.length < 2) return; path(ctx, pts, true); paint(ctx, col, width); }
export function lines(ctx: Ctx, col: Color, closed: boolean, pts: readonly Pt[], width = 1) { if (pts.length < 2) return; path(ctx, pts, closed); paint(ctx, col, Math.max(1, width)); }
export function line(ctx: Ctx, col: Color, a: Pt, b: Pt, width = 1) {
  ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
  ctx.strokeStyle = css(col); ctx.lineWidth = Math.max(1, width); ctx.lineCap = 'butt'; ctx.stroke();
}
export function circle(ctx: Ctx, col: Color, c: Pt, r: number, width = 0) {
  if (r <= 0) return;
  ctx.beginPath(); ctx.arc(c[0], c[1], r, 0, Math.PI * 2); paint(ctx, col, width);
}
export function ellipse(ctx: Ctx, col: Color, x: number, y: number, w: number, h: number, width = 0) {
  if (w <= 0 || h <= 0) return;
  ctx.beginPath(); ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); paint(ctx, col, width);
}
export function rect(ctx: Ctx, col: Color, x: number, y: number, w: number, h: number, width = 0, radius = 0) {
  if (w <= 0 || h <= 0) return;
  ctx.beginPath();
  if (radius > 0) ctx.roundRect(x, y, w, h, Math.min(radius, w / 2, h / 2)); else ctx.rect(x, y, w, h);
  paint(ctx, col, width);
}
/** Elliptical arc: angles run counter-clockwise on screen. */
export function arc(ctx: Ctx, col: Color, x: number, y: number, w: number, h: number, start: number, stop: number, width = 1) {
  ctx.beginPath(); ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, -stop, -start, false);
  ctx.strokeStyle = css(col); ctx.lineWidth = Math.max(1, width); ctx.stroke();
}
/** A circle that replaces what is underneath it (clears the region, then fills). */
export function circleReplace(ctx: Ctx, col: Color, c: Pt, r: number) {
  if (r <= 0) return;
  ctx.save(); ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = '#000';
  ctx.beginPath(); ctx.arc(c[0], c[1], r, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  circle(ctx, col, c, r);
}
