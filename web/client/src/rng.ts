// Small seeded random generator (mulberry32). Used for decoration only - the game rules never run in the browser.
export class Rng {
  private s: number;
  constructor(seed: number) { this.s = seed >>> 0; }
  random(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  uniform(a: number, b: number): number { return a + (b - a) * this.random(); }
  choice<T>(arr: readonly T[]): T { return arr[Math.floor(this.random() * arr.length)]!; }
}
