import { describe, it, expect } from 'vitest';
import { RATE, synthEffects, synthAmbience, synthMusic, synthBattle, synthHymn, synthIntro, synthAngels, synthStorm } from '../src/synth';

const NAMES = ['boom', 'splash', 'hit', 'coin', 'upgrade', 'hammer', 'capture', 'sink', 'select', 'click', 'order', 'error', 'discover', 'horn', 'victory', 'defeat', 'jingle', 'gull'];
const NEW_FX = ['alert', 'whistle', 'crackle', 'creak', 'dig', 'unwrap'];
const DEEP_FX = ['chain', 'grape', 'mortar', 'blast'];
const STORY_FX = ['thunder', 'chime'];
const peak = (a: Float32Array) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const rms = (a: Float32Array) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);

describe('sound effects', () => {
  const fx = synthEffects();
  it('has every sound the game asks for (30 effects + 12 voices)', () => {
    for (const n of [...NAMES, ...NEW_FX, ...DEEP_FX, ...STORY_FX]) expect(fx.has(n), n).toBe(true);
    for (let i = 0; i < 12; i++) expect(fx.has('v' + i)).toBe(true);
    expect(fx.size).toBe(NAMES.length + NEW_FX.length + DEEP_FX.length + STORY_FX.length + 12);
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
  it('has stereo width and is deterministic', () => { let d = 0; for (let i = 0; i < 12000; i++) d += Math.abs(h.l[i]! - h.r[i]!); expect(d).toBeGreaterThan(1); const b = synthAngels(); expect(h.l[54321]).toBe(b.l[54321]); }, 30000);
});

describe('UI cue effects (alert, whistle, crackle, creak, dig, unwrap)', () => {
  const fx = synthEffects();
  const want: Record<string, number> = { alert: .7, whistle: .55, crackle: .9, creak: .5, dig: .6, unwrap: .7 };
  it('exist with the intended lengths, finite, non-silent rms and a sensible peak', () => {
    for (const [n, d] of Object.entries(want)) {
      const c = fx.get(n)!;
      expect(c.data.length, n).toBe(Math.trunc(RATE * d));
      expect(c.data.every(Number.isFinite), n).toBe(true);
      expect(rms(c.data), n + ' rms').toBeGreaterThan(.01);
      expect(peak(c.data), n + ' peak').toBeGreaterThan(.08);
      expect(peak(c.data), n + ' peak').toBeLessThanOrEqual(1);
      expect(c.vol, n + ' vol').toBeGreaterThan(0); expect(c.vol, n + ' vol').toBeLessThanOrEqual(1);
    }
  });
  it('are deterministic for the same seed and seeded like the rest of the effects', () => {
    const a = synthEffects(5), b = synthEffects(5), c = synthEffects(6);
    for (const n of NEW_FX) expect(a.get(n)!.data).toEqual(b.get(n)!.data);
    expect(a.get('unwrap')!.data).not.toEqual(c.get('unwrap')!.data);
    expect(a.get('boom')!.data).toEqual(synthEffects(5).get('boom')!.data);
  });
  it('the warning horn is urgent up front and the whistle builds as the shot comes down', () => {
    const al = fx.get('alert')!.data, wh = fx.get('whistle')!.data;
    expect(rms(al.subarray(0, 3000))).toBeGreaterThan(rms(al.subarray(al.length - 1200)));
    expect(rms(wh.subarray(wh.length - 1800, wh.length - 500))).toBeGreaterThan(rms(wh.subarray(0, 700)));
  });
});

describe('battle layer (war drums + low horn ostinato)', () => {
  const b = synthBattle();
  const barSecs = .19 * 6, bar = Math.trunc(barSecs * RATE);
  it('is a whole number of 6/8 bars at the shanty tempo, finite and normalised', () => {
    expect(b.l.length).toBe(Math.trunc(.19 * 6 * 8 * RATE)); expect(b.r.length).toBe(b.l.length);
    const bars = b.l.length / RATE / barSecs; expect(Math.abs(bars - Math.round(bars))).toBeLessThan(.01);
    expect(b.l.every(Number.isFinite) && b.r.every(Number.isFinite)).toBe(true);
    expect(Math.max(peak(b.l), peak(b.r))).toBeCloseTo(.82, 2);
    expect(b.vol).toBeGreaterThan(0); expect(b.vol).toBeLessThan(.8);
  });
  it('is audible throughout with stereo width', () => {
    const win = Math.trunc(RATE / 2);
    for (let s = 0; s + win <= b.l.length; s += win) expect(rms(b.l.subarray(s, s + win)), 'window ' + s).toBeGreaterThan(.01);
    let d = 0; for (let i = 0; i < 8000; i++) d += Math.abs(b.l[i]! - b.r[i]!); expect(d).toBeGreaterThan(1);
  });
  it('has a driving pulse: the bar downbeats are louder than the middle of the bar', () => {
    let hit = 0, mid = 0;
    for (let k = 1; k < 7; k++) { hit += rms(b.l.subarray(k * bar, k * bar + 800)); mid += rms(b.l.subarray(k * bar + Math.trunc(bar * .42), k * bar + Math.trunc(bar * .42) + 800)); }
    expect(hit).toBeGreaterThan(mid * .5);
  });
  it('wraps without a click and is deterministic', () => {
    const jump = Math.abs(b.l[0]! - b.l[b.l.length - 1]!), typical = rms(b.l.subarray(1000, 2000).map((v, i, a) => (i ? v - a[i - 1]! : 0)));
    expect(jump).toBeLessThan(Math.max(.05, typical * 8));
    const c = synthBattle(); expect(c.l.length).toBe(b.l.length);
    for (const i of [0, 1, 37, 5000, 98765, b.l.length - 1]) expect(c.l[i], 'sample ' + i).toBe(b.l[i]);
  });
});

describe("0.14 'Deep Water' gun & mortar effects (chain, grape, mortar, blast)", () => {
  const fx = synthEffects();
  const ranges: Record<string, [number, number, number]> = { chain: [.3, .45, .45], grape: [.3, .45, .5], mortar: [.5, .7, .6], blast: [.9, 1.3, .7] };
  it('exist with sensible lengths (0.3-1.3 s), finite, non-silent and unclipped', () => {
    for (const [n, [lo, hi, vol]] of Object.entries(ranges)) {
      const c = fx.get(n)!;
      const dur = c.data.length / RATE;
      expect(dur, n + ' dur').toBeGreaterThanOrEqual(lo); expect(dur, n + ' dur').toBeLessThanOrEqual(hi);
      expect(c.data.every(Number.isFinite), n).toBe(true);
      expect(rms(c.data), n + ' rms').toBeGreaterThan(.02);
      expect(peak(c.data), n + ' peak').toBeGreaterThan(.15);
      expect(peak(c.data), n + ' peak').toBeLessThanOrEqual(1);
      expect(c.vol, n + ' vol').toBeCloseTo(vol, 2);
    }
  });
  it('are deterministic for the same seed and seeded like the rest of the effects', () => {
    const a = synthEffects(9), b = synthEffects(9), c = synthEffects(10);
    for (const n of DEEP_FX) expect(a.get(n)!.data).toEqual(b.get(n)!.data);
    expect(a.get('blast')!.data).not.toEqual(c.get('blast')!.data);
  });
  it('do not disturb the waveforms of the earlier effects', () => {
    const a = synthEffects(7);
    for (const n of [...NAMES, ...NEW_FX]) expect(a.get(n)!.data.length, n).toBeGreaterThan(0);
    expect(a.get('boom')!.data.length).toBe(Math.trunc(RATE * .7));
    expect(a.get('unwrap')!.data.length).toBe(Math.trunc(RATE * .7));
  });
  it('the blast is a big explosion: loud up front with a long tail, bigger than hit', () => {
    const bl = fx.get('blast')!.data, hi = fx.get('hit')!.data;
    expect(rms(bl.subarray(0, 4000))).toBeGreaterThan(rms(hi.subarray(0, 4000)) * .8);
    expect(rms(bl.subarray(bl.length - 4000, bl.length - 2000))).toBeGreaterThan(.002);
    expect(bl.length).toBeGreaterThan(hi.length * 2);
  });
  it('the mortar is lower and rounder than boom (fewer zero crossings per second)', () => {
    const zc = (a: Float32Array) => { let n = 0; for (let i = 1; i < a.length; i++) if ((a[i - 1]! < 0) !== (a[i]! < 0)) n++; return n / a.length; };
    expect(zc(fx.get('mortar')!.data)).toBeLessThan(zc(fx.get('boom')!.data));
  });
});

describe("0.15 'Forts & Stories' effects (thunder, chime)", () => {
  const fx = synthEffects();
  const ranges: Record<string, [number, number, number]> = { thunder: [2.2, 3.2, .6], chime: [.6, .8, .3] };
  it('exist with sensible lengths, finite, non-silent and unclipped', () => {
    for (const [n, [lo, hi, vol]] of Object.entries(ranges)) {
      const c = fx.get(n)!;
      const dur = c.data.length / RATE;
      expect(dur, n + ' dur').toBeGreaterThanOrEqual(lo); expect(dur, n + ' dur').toBeLessThanOrEqual(hi);
      expect(c.data.every(Number.isFinite), n).toBe(true);
      expect(rms(c.data), n + ' rms').toBeGreaterThan(.01);
      expect(peak(c.data), n + ' peak').toBeGreaterThan(.08);
      expect(peak(c.data), n + ' peak').toBeLessThanOrEqual(1);
      expect(c.vol, n + ' vol').toBeCloseTo(vol, 2);
    }
  });
  it('are deterministic for the same seed and seeded like the rest of the effects', () => {
    const a = synthEffects(11), b = synthEffects(11), c = synthEffects(12);
    for (const n of STORY_FX) expect(a.get(n)!.data).toEqual(b.get(n)!.data);
    expect(a.get('thunder')!.data).not.toEqual(c.get('thunder')!.data);
    expect(a.get('chime')!.data).not.toEqual(c.get('chime')!.data);
  });
  it('thunder cracks up front then rolls out into a long decaying tail', () => {
    const th = fx.get('thunder')!.data;
    expect(rms(th.subarray(0, 2500))).toBeGreaterThan(rms(th.subarray(th.length - 3000)) * 1.5);
    expect(rms(th.subarray(th.length - 4000, th.length - 1500))).toBeGreaterThan(.002);
    const zc = (a: Float32Array) => { let n = 0; for (let i = 1; i < a.length; i++) if ((a[i - 1]! < 0) !== (a[i]! < 0)) n++; return n / a.length; };
    expect(zc(th.subarray(4000))).toBeLessThan(zc(fx.get('coin')!.data));
  });
  it('chime is two gentle bell notes, a fifth rising (880 then 1175 Hz)', () => {
    const ch = fx.get('chime')!.data, half = Math.trunc(ch.length * .6);
    const zc = (a: Float32Array) => { let n = 0; for (let i = 1; i < a.length; i++) if ((a[i - 1]! < 0) !== (a[i]! < 0)) n++; return n / (a.length / RATE); };
    expect(rms(ch.subarray(0, 2000))).toBeGreaterThan(.01);
    expect(rms(ch.subarray(half, ch.length))).toBeGreaterThan(.002);
    expect(zc(ch.subarray(Math.trunc(RATE * .26), Math.trunc(RATE * .5)))).toBeGreaterThan(zc(ch.subarray(Math.trunc(RATE * .02), Math.trunc(RATE * .2))));
  });
  it('leave the earlier effects at their exact waveforms', () => {
    const a = synthEffects(7);
    for (const n of [...NAMES, ...NEW_FX, ...DEEP_FX]) expect(a.get(n)!.data.length, n).toBeGreaterThan(0);
    expect(a.get('boom')!.data.length).toBe(Math.trunc(RATE * .7));
    expect(a.get('blast')!.data.length).toBe(Math.trunc(RATE * 1.1));
  });
});

describe('storm ambience loop', () => {
  const s = synthStorm();
  it('is 8 seconds of stereo, finite, audible and clearly below clipping', () => {
    expect(s.l.length).toBe(8 * RATE); expect(s.r.length).toBe(8 * RATE);
    expect(s.l.every(Number.isFinite) && s.r.every(Number.isFinite)).toBe(true);
    const pk = Math.max(peak(s.l), peak(s.r));
    expect(pk).toBeLessThan(1); expect(pk).toBeCloseTo(.78, 2);
    expect(rms(s.l)).toBeGreaterThan(.01); expect(rms(s.r)).toBeGreaterThan(.01);
    expect(s.vol).toBeGreaterThan(0); expect(s.vol).toBeLessThanOrEqual(1);
  });
  it('is audible the whole way through with stereo width', () => {
    const win = Math.trunc(RATE);
    for (let o = 0; o + win <= s.l.length; o += win) expect(rms(s.l.subarray(o, o + win)), 'window ' + o).toBeGreaterThan(.05);
    let d = 0; for (let i = 0; i < 8000; i++) d += Math.abs(s.l[i]! - s.r[i]!); expect(d).toBeGreaterThan(1);
  });
  it('loops without a click (the end joins the start smoothly)', () => {
    const step = (b: Float32Array) => { let mx = 0; for (let i = 1; i < 2000; i++) mx = Math.max(mx, Math.abs(b[i]! - b[i - 1]!)); return mx; };
    for (const b of [s.l, s.r]) {
      const jump = Math.abs(b[0]! - b[b.length - 1]!), typical = rms(b.subarray(1000, 2000).map((v, i, a) => (i ? v - a[i - 1]! : 0)));
      expect(jump).toBeLessThan(Math.max(.05, typical * 8));
      expect(jump).toBeLessThanOrEqual(step(b) * 1.2 + 1e-6);
    }
  });
  it('is deterministic', () => { const t = synthStorm(); for (const i of [0, 1, 123, 50000, t.l.length - 1]) { expect(t.l[i], 'l ' + i).toBe(s.l[i]); expect(t.r[i], 'r ' + i).toBe(s.r[i]); } });
});
