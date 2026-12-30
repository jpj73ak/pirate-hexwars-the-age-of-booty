// The minimap's position and visibility. The player can drag it by its top bar, hide it (N or the x), and bring it back; the choice is remembered.
import { WORLD_H, WORLD_W, clamp, rgb, type RGB } from './core';
import type { Ctx } from './draw';

export interface Box { x: number; y: number; w: number; h: number }
const KEY = 'booty.minimap';

/** Ship-class marker: sloop = triangle, brig = square, galleon = diamond. Readable without colour (dark outline + white rim). */
export function classGlyph(ctx: Ctx, kind: string, x: number, y: number, r: number, col: RGB, outline = true) {
  const pts: Array<[number, number]> = kind === 'sloop' ? [[x + r * 1.2, y], [x - r * .85, y + r], [x - r * .85, y - r]]
    : kind === 'galleon' ? [[x, y - r * 1.2], [x + r * 1.05, y], [x, y + r * 1.2], [x - r * 1.05, y]]
    : kind === 'boarder' ? [[x + r * 1.15, y], [x + r * .35, y - r * 1.05], [x - r * .95, y - r * .6], [x - r * .95, y + r * .6], [x + r * .35, y + r * 1.05]]
    : [[x - r * .9, y - r * .9], [x + r * .9, y - r * .9], [x + r * .9, y + r * .9], [x - r * .9, y + r * .9]];
  ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath();
  if (outline) { ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(3,8,16,0.95)'; ctx.lineWidth = Math.max(2, r * .7); ctx.stroke(); }
  ctx.fillStyle = rgb(col); ctx.fill();
  if (outline) { ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = Math.max(1, r * .2); ctx.stroke(); }
}

export class MiniMap {
  visible = true; fx = 0; fy = 1;            // fx, fy: 0..1 position across the free space (0,1 = bottom-left corner)
  vw = 800; vh = 600; compact = false; moving = false; topInset = 8;    // topInset: keeps the map below the top bar
  private grab: [number, number] = [0, 0];

  constructor() {
    try {
      const o = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { v?: boolean; x?: number; y?: number } | null;
      if (o) { this.visible = o.v !== false; if (typeof o.x === 'number') this.fx = clamp(o.x, 0, 1); if (typeof o.y === 'number') this.fy = clamp(o.y, 0, 1); }
    } catch { /* no storage */ }
  }
  private save() { try { localStorage.setItem(KEY, JSON.stringify({ v: this.visible, x: this.fx, y: this.fy })); } catch { /* private mode */ } }

  layout(vw: number, vh: number, compact?: boolean) { this.vw = vw; this.vh = vh; if (compact !== undefined) this.compact = compact; }
  private width(): number { return this.compact ? Math.min(150, Math.max(84, Math.min(this.vw * .13, this.vh * .28))) : Math.min(250, Math.max(140, this.vw * .22)); }
  private spanY(h: number) { return Math.max(1, this.vh - h - 8 - this.topInset); }
  rect(): Box { const w = this.width(), h = w * WORLD_H / WORLD_W; return { x: 8 + this.fx * (this.vw - w - 16), y: this.topInset + this.fy * this.spanY(h), w, h }; }
  /** Grab bar along the top of the map: drag it to move the map. */
  handle(): Box { const r = this.rect(); return { x: r.x, y: r.y, w: r.w - 24, h: 22 }; }
  closeBtn(): Box { const r = this.rect(); return { x: r.x + r.w - 24, y: r.y, w: 24, h: 22 }; }
  /** When hidden, a small "Map" button stays where the map was. */
  restoreBtn(): Box { const w = 64, h = 30; return { x: 8 + this.fx * (this.vw - w - 16), y: this.topInset + this.fy * this.spanY(h), w, h }; }

  toggle() { this.visible = !this.visible; this.save(); }
  beginMove(p: readonly [number, number]) { const r = this.rect(); this.grab = [p[0] - r.x, p[1] - r.y]; this.moving = true; }
  moveTo(p: readonly [number, number]) {
    if (!this.moving) return;
    const w = this.width(), h = w * WORLD_H / WORLD_W;
    this.fx = clamp((p[0] - this.grab[0] - 8) / Math.max(1, this.vw - w - 16), 0, 1); this.fy = clamp((p[1] - this.grab[1] - this.topInset) / this.spanY(h), 0, 1);
  }
  endMove() {
    if (!this.moving) return; this.moving = false;
    // stick to an edge if it was dropped close to one, so it does not end up half way across the sea by accident
    const w = this.width(), h = w * WORLD_H / WORLD_W, r = this.rect();
    if (r.x < 40) this.fx = 0; else if (this.vw - (r.x + w) < 40) this.fx = 1;
    if (r.y - this.topInset < 40) this.fy = 0; else if (this.vh - (r.y + h) < 40) this.fy = 1;
    this.save();
  }
}
