// A small byte-budgeted LRU for the procedural canvas caches (ship/town/struct/portrait sprites, soft glows).
// Eviction only drops the map entry — never zeroes the canvas — because callers like the menu and the campaign
// screen keep a strong reference to the sprites they drew; the browser reclaims a canvas once nothing uses it.
export function canvasBytes(c: { width: number; height: number }): number { return c.width * c.height * 4; }

export class CanvasLru<V> {
  private m = new Map<string, { v: V; bytes: number }>(); private total = 0;
  constructor(private budget: number, private weigh: (v: V) => number, private maxEntries = 1024) {}
  get(key: string): V | undefined { const e = this.m.get(key); if (!e) return undefined; this.m.delete(key); this.m.set(key, e); return e.v; }
  set(key: string, v: V) {
    const old = this.m.get(key); if (old) { this.total -= old.bytes; this.m.delete(key); }
    const bytes = this.weigh(v); this.m.set(key, { v, bytes }); this.total += bytes;
    while (this.m.size > 1 && (this.total > this.budget || this.m.size > this.maxEntries)) {
      const k = this.m.keys().next().value as string; const e = this.m.get(k)!; this.m.delete(k); this.total -= e.bytes;
    }
  }
  clear() { this.m.clear(); this.total = 0; }
  get size(): number { return this.m.size; }
  get bytes(): number { return this.total; }
}
