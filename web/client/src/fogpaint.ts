// Paints the smooth fog-of-war picture from the hexes the server says we see / have explored.
// The server only sends WHICH hexes; this turns them into soft-edged darkness.
import { HEX, WORLD_H, WORLD_W, hexCenter, type Hex } from './core';
import { circle, makeCanvas, type Canvas, type Ctx } from './draw';

export const FOG_FS = 4;
export class FogPainter {
  readonly w = Math.trunc(WORLD_W / FOG_FS) + 2; readonly h = Math.trunc(WORLD_H / FOG_FS) + 2;
  fog: Canvas; private fctx: Ctx; private explored: Canvas; private ectx: Ctx; private layer: Canvas; private lctx: Ctx;
  constructor() {
    ({ cv: this.fog, ctx: this.fctx } = makeCanvas(this.w, this.h));
    ({ cv: this.explored, ctx: this.ectx } = makeCanvas(this.w, this.h));
    ({ cv: this.layer, ctx: this.lctx } = makeCanvas(this.w, this.h));
  }
  /** vis: hexes visible right now. expl: every hex ever explored. Both as lists of hexes. */
  refresh(vis: Hex[], expl: Hex[], addedExplored: Hex[]) {
    const FS = FOG_FS;
    // remember newly explored hexes at 55% strength so old ground stays dimly visible
    if (addedExplored.length) {
      this.ectx.fillStyle = 'rgba(0,0,0,0.55)';
      for (const h of addedExplored) { const c = hexCenter(h); this.ectx.beginPath(); this.ectx.arc(c[0] / FS, c[1] / FS, HEX * 1.05 / FS, 0, Math.PI * 2); this.ectx.fill(); }
    }
    // current sight: soft edge made of 3 growing discs around every visible hex
    const l = this.lctx; l.clearRect(0, 0, this.w, this.h);
    for (const [dx, a] of [[1.0, 60], [.55, 150], [0, 255]] as Array<[number, number]>)
      for (const h of vis) { const c = hexCenter(h); circle(l, [0, 0, 0, a], [c[0] / FS, c[1] / FS], (HEX * 1.0 + dx * HEX * .55) / FS); }
    const f = this.fctx;
    f.globalCompositeOperation = 'source-over'; f.fillStyle = 'rgb(5,14,30)'; f.fillRect(0, 0, this.w, this.h);
    f.globalCompositeOperation = 'destination-out';
    f.drawImage(this.explored as CanvasImageSource, 0, 0);
    f.drawImage(this.layer as CanvasImageSource, 0, 0);
    f.globalCompositeOperation = 'source-over';
    void expl;
  }
}
