import { WORLD_H, WORLD_W, clamp } from './core';

export class Camera {
  x = 0; y = 0; z = 1.0;
  /** View size in CSS pixels. */
  constructor(public vw = 800, public vh = 600) {}
  minZoom() { return Math.max(this.vw / WORLD_W, this.vh / WORLD_H); }
  clampView() {
    this.z = clamp(this.z, this.minZoom(), 2.2);
    this.x = clamp(this.x, 0, Math.max(0, WORLD_W - this.vw / this.z));
    this.y = clamp(this.y, 0, Math.max(0, WORLD_H - this.vh / this.z));
  }
  w2s(p: readonly [number, number]): [number, number] { return [(p[0] - this.x) * this.z, (p[1] - this.y) * this.z]; }
  s2w(p: readonly [number, number]): [number, number] { return [p[0] / this.z + this.x, p[1] / this.z + this.y]; }
  center(p: readonly [number, number]) { this.x = p[0] - this.vw / this.z / 2; this.y = p[1] - this.vh / this.z / 2; this.clampView(); }
  zoomAt(sp: readonly [number, number], f: number) {
    const before = this.s2w(sp); this.z *= f; this.clampView(); const after = this.s2w(sp);
    this.x += before[0] - after[0]; this.y += before[1] - after[1]; this.clampView();
  }
  resize(w: number, h: number) { this.vw = w; this.vh = h; this.clampView(); }
}
