import { describe, it, expect } from 'vitest';
import { RATE, synthEffects, synthAmbience, synthMusic, synthHymn, synthIntro, synthAngels } from '../src/synth';

const NAMES = ['boom', 'splash', 'hit', 'coin', 'upgrade', 'hammer', 'capture', 'sink', 'select', 'click', 'order', 'error', 'discover', 'horn', 'victory', 'defeat', 'jingle', 'gull'];
const peak = (a: Float32Array) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const rms = (a: Float32Array) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);

describe('sound effects', () => {
  const fx = synthEffects();
  it('has every sound the game asks for (18 effects + 12 voices)', () => {
    for (const n of NAMES) expect(fx.has(n), n).toBe(true);
    for (let i = 0; i < 12; i++) expect(fx.has('v' + i)).toBe(true);
    expect(fx.size).toBe(NAMES.length + 12);
  });
  it('all samples are finite and within -1..1, none silent, none constantly clipped', () => {
    for (const [name, c] of fx) {
      expect(c.data.every(Number.isFinite), name).toBe(true);
      expect(peak(c.data), name + ' peak').toBeLessThanOrEqual(1);
      expect(peak(c.data), name + ' not silent').toBeGreaterThan(.05);
      expect(c.vol).toBeGreaterThan(0); expect(c.vol).toBeLessThanOrEqual(1);
    }
  });
  it('lengths match the Python recipes', () => {
    const want: Record<string, number> = { boom: .7, splash: .45, hit: .4, coin: .5, upgrade: 1, hammer: .5, capture: 1.4, sink: 2.2, select: .08, click: .05, order: .18, error: .2, discover: 1.3, horn: 1.6, victory: 2.2, defeat: 2.4, jingle: .8, gull: .55, v0: .075, v11: .075 };
    for (const [n, d] of Object.entries(want)) expect(fx.get(n)!.data.length, n).toBe(Math.trunc(RATE * d));
  });
  it('explosions are loud at the start and fade out', () => {
    const b = fx.get('boom')!.data, head = rms(b.subarray(0, 2000)), tail = rms(b.subarray(b.length - 2000));
    expect(head).toBeGreaterThan(tail * 10);
  });
  it('captain voices rise in pitch (more zero crossings for higher voices)', () => {
    const zc = (a: Float32Array) => { let n = 0; for (let i = 1; i < a.length; i++) if ((a[i - 1]! < 0) !== (a[i]! < 0)) n++; return n; };
    expect(zc(fx.get('v11')!.data)).toBeGreaterThan(zc(fx.get('v0')!.data));
  });
  it('is deterministic for the same seed', () => { const a = synthEffects(3), b = synthEffects(3); expect(a.get('boom')!.data).toEqual(b.get('boom')!.data); });
});

describe('ambience', () => {
  const amb = synthAmbience();
  it('is 8 seconds of stereo, at the intended level', () => {
    expect(amb.l.length).toBe(8 * RATE); expect(amb.r.length).toBe(8 * RATE);
    expect(peak(amb.l)).toBeCloseTo(.7, 1); expect(rms(amb.l)).toBeGreaterThan(.05);
    expect(amb.l.every(Number.isFinite)).toBe(true);
  });
  it('loops without a click (the end joins the start smoothly)', () => {
    const jump = Math.abs(amb.l[0]! - amb.l[amb.l.length - 1]!), typical = rms(amb.l.subarray(1000, 2000).map((v, i, a) => (i ? v - a[i - 1]! : 0)));
    expect(jump).toBeLessThan(Math.max(.05, typical * 8));
  });
  it('left and right differ (stereo width)', () => { let d = 0; for (let i = 0; i < 4000; i++) d += Math.abs(amb.l[i]! - amb.r[i]!); expect(d).toBeGreaterThan(1); });
});

describe('music', () => {
  const m = synthMusic();
  it('is the 16-bar loop (18.24 s), normalised, finite', () => {
    expect(m.l.length).toBe(Math.trunc(.19 * 6 * 16 * RATE)); expect(m.r.length).toBe(m.l.length);
    expect(peak(m.l)).toBeLessThanOrEqual(.85 + 1e-6); expect(Math.max(peak(m.l), peak(m.r))).toBeCloseTo(.85, 2);
    expect(m.l.every(Number.isFinite) && m.r.every(Number.isFinite)).toBe(true);
  });
  it('is audible all the way through (no silent stretches over half a second)', () => {
    const win = Math.trunc(RATE / 2);
    for (let s = 0; s + win <= m.l.length; s += win) expect(rms(m.l.subarray(s, s + win)), 'window ' + s).toBeGreaterThan(.005);
  });
  it('has a steady pulse: the first beat of each bar is louder than the gaps', () => {
    const bar = Math.trunc(.19 * 6 * RATE); let hit = 0, gap = 0;
    for (let b = 1; b < 15; b++) { hit += rms(m.l.subarray(b * bar, b * bar + 800)); gap += rms(m.l.subarray(b * bar + Math.trunc(bar * .42), b * bar + Math.trunc(bar * .42) + 800)); }
    expect(hit).toBeGreaterThan(gap * .5);
  });
});

describe('O Come, O Come Emmanuel gothic hymn (cut scene)', () => {
  const h = synthHymn();
  it('is a 32 second stereo loop, finite and at a solemn level', () => {
    expect(h.l.length).toBe(32 * RATE); expect(h.r.length).toBe(32 * RATE);
    expect(h.l.every(Number.isFinite) && h.r.every(Number.isFinite)).toBe(true);
    expect(Math.max(peak(h.l), peak(h.r))).toBeCloseTo(.82, 2);
    expect(rms(h.l)).toBeGreaterThan(.03); expect(h.vol).toBe(.5);
  });
  it('is audible the whole way through and has stereo (organ + choir) width', () => {
    const win = Math.trunc(RATE * 1.0);
    for (let s = 0; s + win <= h.l.length; s += win) expect(rms(h.l.subarray(s, s + win)), 'window ' + s).toBeGreaterThan(.008);
    let d = 0; for (let i = 0; i < 8000; i++) d += Math.abs(h.l[i]! - h.r[i]!); expect(d).toBeGreaterThan(1);
  });
  it('wraps without a seam', () => {
    const jump = Math.abs(h.l[0]! - h.l[h.l.length - 1]!), typical = rms(h.l.subarray(1000, 2000).map((v, i, a) => (i ? v - a[i - 1]! : 0)));
    expect(jump).toBeLessThan(Math.max(.05, typical * 10));
  });
  it('is deterministic', () => { const a = synthHymn(), b = synthHymn(); expect(a.l[12345]).toBe(b.l[12345]); });
});

describe('New Year intro tune (Auld Lang Syne arrangement)', () => {
  const h = synthIntro();
  it('is a ~22 s stereo loop, normalised, finite and audible throughout', () => {
    expect(h.l.length).toBe(573300); expect(h.r.length).toBe(h.l.length);
    expect(h.l.every(Number.isFinite) && h.r.every(Number.isFinite)).toBe(true);
    expect(Math.max(peak(h.l), peak(h.r))).toBeCloseTo(.82, 2); expect(rms(h.l)).toBeGreaterThan(.04); expect(h.vol).toBe(.48);
    const win = Math.trunc(RATE * 2);
    for (let s = 0; s + win <= h.l.length; s += win) expect(rms(h.l.subarray(s, s + win)), 'window ' + s).toBeGreaterThan(.01);
  });
  it('has stereo width and is deterministic', () => { let d = 0; for (let i = 0; i < 8000; i++) d += Math.abs(h.l[i]! - h.r[i]!); expect(d).toBeGreaterThan(1); const b = synthIntro(); expect(h.l[9999]).toBe(b.l[9999]); });
});

describe("Hark! The Herald Angels Sing (Angels' Song cut scene)", () => {
  const h = synthAngels();
  it('is 54 s of stereo, finite and normalised', () => {
    expect(h.l.length).toBe(54 * RATE); expect(h.r.length).toBe(54 * RATE);
    expect(h.l.every(Number.isFinite) && h.r.every(Number.isFinite)).toBe(true);
    expect(Math.max(peak(h.l), peak(h.r))).toBeCloseTo(.82, 2); expect(h.vol).toBe(.52);
  });
  it('is audible from the lone voice through the choir and into the final cadence', () => {
    const win = Math.trunc(RATE * 2);
    for (let s = 0; s + win <= h.l.length; s += win) expect(rms(h.l.subarray(s, s + win)), 'window ' + s).toBeGreaterThan(.008);
  });
  it('has stereo width and is deterministic', () => { let d = 0; for (let i = 0; i < 12000; i++) d += Math.abs(h.l[i]! - h.r[i]!); expect(d).toBeGreaterThan(1); const b = synthAngels(); expect(h.l[54321]).toBe(b.l[54321]); });
});
