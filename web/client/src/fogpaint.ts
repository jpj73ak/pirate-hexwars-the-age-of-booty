// Paints the smooth fog-of-war picture from the hexes the server says we see / have explored.
// The server only sends WHICH hexes; this turns them into soft-edged darkness.
import { HEX, WORLD_H, WORLD_W, hexCenter, type Hex } from './core';
import { circle, makeCanvas, type Canvas, type Ctx } from './draw';

export const FOG_FS = 4;
type FogSet = { fog: Canvas; fctx: Ctx; explored: Canvas; ectx: Ctx; layer: Canvas; lctx: Ctx };
let spare: FogSet | null = null;                 // reuse the three canvases (~6 MB) across matches
export class FogPainter {
  readonly w = Math.trunc(WORLD_W / FOG_FS) + 2; readonly h = Math.trunc(WORLD_H / FOG_FS) + 2;
  fog: Canvas; private fctx: Ctx; private explored: Canvas; private ectx: Ctx; private layer: Canvas; private lctx: Ctx;
  constructor() {
    if (spare) {
      const s = spare; spare = null;
      this.fog = s.fog; this.fctx = s.fctx; this.explored = s.explored; this.ectx = s.ectx; this.layer = s.layer; this.lctx = s.lctx;
      // a fresh match starts with no explored ground and no sight (the previous match's fog must not leak)
      this.ectx.clearRect(0, 0, this.w, this.h); this.lctx.clearRect(0, 0, this.w, this.h);
    } else {
      ({ cv: this.fog, ctx: this.fctx } = makeCanvas(this.w, this.h));
      ({ cv: this.explored, ctx: this.ectx } = makeCanvas(this.w, this.h));
      ({ cv: this.layer, ctx: this.lctx } = makeCanvas(this.w, this.h));
    }
  }
  /** Hand the canvases back to the reuse pool (or release them when the pool is full). */
  dispose() {
    if (!spare) spare = { fog: this.fog, fctx: this.fctx, explored: this.explored, ectx: this.ectx, layer: this.layer, lctx: this.lctx };
    else { this.fog.width = 0; this.fog.height = 0; this.explored.width = 0; this.explored.height = 0; this.layer.width = 0; this.layer.height = 0; }
  }
  /** vis: hexes visible right now. expl: every hex ever explored. Both as lists of hexes. */
  refresh(vis: Hex[], expl: Hex[], addedExplored: Hex[]) {
    const FS = FOG_FS;
    // remember newly explored hexes at 55% strength so old ground stays dimly visible (soft halo, so the edge is feathered)
    if (addedExplored.length) {
      const e = this.ectx; e.save(); e.fillStyle = 'rgba(0,0,0,0.55)'; e.shadowColor = 'rgba(0,0,0,0.55)'; e.shadowBlur = 4;
      for (const h of addedExplored) { const c = hexCenter(h); e.beginPath(); e.arc(c[0] / FS, c[1] / FS, HEX * 1.05 / FS, 0, Math.PI * 2); e.fill(); }
      e.restore();
    }
    // current sight: soft edge from a stack of growing discs around every visible hex (centres computed once)
    const l = this.lctx; l.clearRect(0, 0, this.w, this.h);
    const cs: Array<[number, number]> = vis.map(hexCenter);
    const rings: Array<[number, number]> = [[1.9, 20], [1.45, 38], [1.0, 66], [.55, 140], [0, 255]];
    for (const [dx, a] of rings) for (const c of cs) circle(l, [0, 0, 0, a], [c[0] / FS, c[1] / FS], (HEX * 1.0 + dx * HEX * .55) / FS);
    const f = this.fctx;
    f.globalCompositeOperation = 'source-over'; f.fillStyle = 'rgb(5,14,30)'; f.fillRect(0, 0, this.w, this.h);
    f.globalCompositeOperation = 'destination-out';
    f.drawImage(this.explored as CanvasImageSource, 0, 0);
    f.drawImage(this.layer as CanvasImageSource, 0, 0);
    f.globalCompositeOperation = 'source-over';
    void expl;
  }
}
