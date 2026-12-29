// Sound synthesis as plain numbers (no browser APIs). Every effect, the ocean ambience and the sea-shanty
// music are made from maths at start-up, so the game ships no audio files. audio.ts turns these Float32Arrays into Web Audio buffers.
import { Rng } from './rng';

export const RATE = 22050;
const TAU = Math.PI * 2, ex = Math.exp, sn = Math.sin;
const clip = (v: number) => (v > 1 ? 1 : v < -1 ? -1 : v);

export interface Clip { data: Float32Array; vol: number }
export interface Stereo { l: Float32Array; r: Float32Array; vol: number }

function make(dur: number, fn: (t: number) => number, vol: number): Clip {
  const n = Math.trunc(RATE * dur), a = new Float32Array(n);
  for (let i = 0; i < n; i++) { const v = fn(i / RATE); a[i] = clip(Number.isFinite(v) ? v : 0); }
  return { data: a, vol };
}
/** One-pole low-pass noise, like nlp() in Python. */
function nlp(rng: Rng, a: number): () => number { let st = 0; return () => (st += a * (rng.uniform(-1, 1) - st)); }

export function synthEffects(seed = 7): Map<string, Clip> {
  const rng = new Rng(seed), rnd = (a: number, b: number) => rng.uniform(a, b), out = new Map<string, Clip>();
  { const n = nlp(rng, .14); out.set('boom', make(.7, t => n() * 2.2 * ex(-t * 6) + sn(TAU * (58 - 28 * Math.min(t, .5)) * t) * 1.1 * ex(-t * 7) + rnd(-1, 1) * .7 * ex(-t * 45), .55)); }
  { const n = nlp(rng, .4); out.set('splash', make(.45, t => n() * 1.8 * ex(-t * 8) * (.7 + .3 * sn(t * 60)) + sn(TAU * (700 + 900 * t) * t) * .12 * ex(-t * 20), .3)); }
  { const n = nlp(rng, .3); out.set('hit', make(.4, t => n() * 1.4 * ex(-t * 14) + sn(TAU * 150 * t) * .8 * ex(-t * 16) + rnd(-1, 1) * .4 * ex(-t * 60), .5)); }
  out.set('coin', make(.5, t => sn(TAU * 988 * t) * ex(-t * 14) * .6 + (t > .07 ? 1 : 0) * sn(TAU * 1568 * (t - .07)) * ex(-(t - .07) * 9) * .7, .3));
  const arp = (notes: number[], gap: number, dec: number, harm = .3) => (t: number) => {
    let v = 0; notes.forEach((fr, i) => { const tt = t - i * gap; if (tt >= 0) v += (sn(TAU * fr * tt) + harm * sn(TAU * 2 * fr * tt)) * ex(-tt * dec) * .4; }); return v;
  };
  out.set('upgrade', make(1.0, arp([523, 659, 784, 1047], .09, 5), .35));
  out.set('hammer', make(.5, t => { let v = 0; for (const t0 of [0, .17]) { const tt = t - t0; if (tt >= 0) v += sn(TAU * 260 * tt) * ex(-tt * 26) * .8 + rnd(-1, 1) * ex(-tt * 55) * .7; } return v; }, .45));
  const chord = (fs: number[], t: number, dec: number) => fs.reduce((a, f) => a + [1, 2, 3, 4].reduce((b, k) => b + sn(TAU * f * k * t) / k, 0), 0) / fs.length * Math.min(1, t * 40) * ex(-t * dec);
  out.set('capture', make(1.4, t => t < .35 ? chord([392, 494, 587], t, 2.6) * .7 : chord([523, 659, 784], t - .35, 2.2) * .8, .35));
  { const n = nlp(rng, .05); out.set('sink', make(2.2, t => n() * 2.5 * Math.min(1, t * 6) * ex(-t * 1.5) + sn(TAU * (55 - 20 * t) * t) * ex(-t * 1.3) * .9 + (rnd(0, 1) < .012 ? 1 : 0) * rnd(-1, 1) * .5, .5)); }
  out.set('select', make(.08, t => sn(TAU * 880 * t) * ex(-t * 45), .22));
  out.set('click', make(.05, t => sn(TAU * 1250 * t) * ex(-t * 80), .2));
  out.set('order', make(.18, t => sn(TAU * (t < .07 ? 660 : 880) * t) * ex(-(t % .07) * 30), .22));
  out.set('error', make(.2, t => (sn(TAU * 110 * t) > 0 ? 1 : -1) * .5 * ex(-t * 10), .22));
  const bell = (fr: number, tt: number) => (sn(TAU * fr * tt) + .5 * sn(TAU * fr * 2.76 * tt)) * ex(-tt * 5);
  out.set('discover', make(1.3, t => { let v = 0; [659, 784, 880, 1175, 1319].forEach((fr, i) => { const tt = t - i * .07; if (tt >= 0) v += bell(fr, tt) * .35; }); return v; }, .3));
  out.set('horn', make(1.6, t => { const fr = t < .55 ? 147 : 196, tt = t < .55 ? t : t - .55; let s = 0; for (let k = 1; k < 8; k++) s += sn(TAU * fr * k * t) / k; return s * Math.min(1, tt * 12) * (t < .5 ? 1 : ex(-(t - .5) * 2.2)) * .45; }, .35));
  const fan = (notes: Array<[number, number, number]>, dec: number) => (t: number) => {
    let v = 0; for (const [fr, st, ln] of notes) { const tt = t - st; if (tt >= 0 && tt < ln) v += ([1, 2, 3].reduce((b, k) => b + sn(TAU * fr * k * tt) / k, 0)) * Math.min(1, tt * 30) * ex(-tt * dec) * .35; } return v;
  };
  out.set('victory', make(2.2, fan([[392, 0, .3], [523, .22, .3], [659, .44, .3], [784, .66, .4], [1047, 1.0, 1.1], [784, 1.0, 1.1], [659, 1.0, 1.1]], 2.0), .4));
  out.set('defeat', make(2.4, fan([[392, 0, .5], [349, .5, .5], [311, 1.0, .5], [262, 1.5, .9], [196, 1.5, .9]], 1.6), .4));
  out.set('jingle', make(.8, t => { let v = 0; [1319, 1568, 1319, 1760, 1568, 2093].forEach((fr, i) => { const tt = t - i * .085; if (tt >= 0) v += (sn(TAU * fr * tt) + .5 * sn(TAU * fr * 2.76 * tt)) * ex(-tt * 6) * .3; }); return v + rnd(-1, 1) * ex(-t * 4) * .05; }, .35));
  out.set('gull', make(.55, t => { let v = 0; for (const [t0, f0] of [[0, 1900], [.27, 1600]] as Array<[number, number]>) { const tt = t - t0; if (tt >= 0 && tt < .22) v += sn(TAU * (f0 - 900 * tt + 140 * sn(tt * 70)) * tt) * sn(Math.PI * tt / .22) * .5; } return v; }, .16));
  for (let i = 0; i < 12; i++) {                                     // the captains' "talking" blips, 12 pitches
    const fr = 92 * Math.pow(1.105, i);
    out.set('v' + i, make(.075, t => (sn(TAU * fr * t) + .45 * sn(TAU * fr * 2 * t) + .25 * sn(TAU * fr * 3.1 * t)) * Math.pow(Math.max(0, sn(Math.PI * t / .075)), .7) * (1 + .25 * sn(TAU * 34 * t)) * .5, .3));
  }
  // UI cues added later: each uses its own Rng stream so the effects above keep their exact waveforms.
  out.set('alert', make(.7, t => {                                     // alert: urgent two-tone brass warning horn
    const seg = Math.floor(t / .175), fr = seg % 2 === 0 ? 466.16 : 349.23, tt = t - seg * .175; let s = 0;
    for (let k = 1; k <= 6; k++) s += sn(TAU * fr * k * t) / k * (k <= 3 ? 1 : .55);
    return s * Math.min(1, tt * 45) * ex(-tt * 2.6) * .5 * (t > .62 ? Math.max(0, 1 - (t - .62) / .08) : 1);
  }, .4));
  { const r = new Rng(seed + 29), nz = nlp(r, .35), a = Math.log(4) / .55;  // whistle: incoming cannonball, pitch falling
    out.set('whistle', make(.55, t => {
      const u = t / .55, ph = TAU * 1500 * (1 - ex(-a * t)) / a + .25 * sn(TAU * 11 * t);
      const env = Math.min(1, t * 6) * (.3 + .7 * u * u) * Math.min(1, (.55 - t) / .04);
      return sn(ph) * env * .8 + nz() * env * .3;
    }, .34)); }
  { const r = new Rng(seed + 37), nz = nlp(r, .5); let crack = 0;        // crackle: firework pop, fizz and sparkle tail
    out.set('crackle', make(.9, t => {
      if (r.random() < .006) crack = r.uniform(.3, .9);
      crack *= .8;
      const pop = sn(TAU * (150 - 70 * Math.min(t, .12)) * t) * ex(-t * 42) * .95;
      const body = nz() * ex(-t * 4.5) * .85 * (.6 + .4 * sn(TAU * 70 * t));
      const tail = (1 - ex(-t * 6)) * ex(-t * 2.2) * .32 * (sn(TAU * 2093 * t) + .6 * sn(TAU * 2793 * t));
      const spark = crack * sn(TAU * r.uniform(1600, 3400) * t);
      return pop + body + tail + spark * .5;
    }, .42)); }
  { const r = new Rng(seed + 43); let ph = 0;                           // creak: slow wooden hull / plank groan
    out.set('creak', make(.5, t => {
      const u = Math.min(1, t / .5), f = 150 - 45 * u + 22 * sn(TAU * 3.5 * t); ph += TAU * f / RATE;
      const env = Math.pow(Math.max(0, sn(Math.PI * u)), 1.4) * (.55 + .45 * sn(TAU * 21 * t));
      return (sn(ph) + .5 * sn(ph * 2.3) + .28 * sn(ph * 3.7) + r.uniform(-1, 1) * .3 * Math.abs(sn(TAU * 15 * t))) * env * .55;
    }, .26)); }
  { const r = new Rng(seed + 47), nz = nlp(r, .6), nz2 = nlp(r, .18);   // dig: shovel scrape, thud, then a coin chime
    out.set('dig', make(.6, t => {
      const scrape = t < .2 ? nz() * Math.min(1, t * 30) * ex(-t * 6) * .8 : 0;
      const tt = t - .19, thud = tt >= 0 ? sn(TAU * (72 - 26 * Math.min(tt, .2)) * tt) * ex(-tt * 16) + nz2() * ex(-tt * 24) * .5 : 0;
      const tc = t - .38, chime = tc >= 0 ? (sn(TAU * 1568 * tc) + .5 * sn(TAU * 1568 * 2.76 * tc)) * ex(-tc * 7) * .3 * Math.min(1, tc * 200) : 0;
      return scrape + thud + chime;
    }, .4)); }
  { const r = new Rng(seed + 53); let h1 = 0, h2 = 0;                   // unwrap: wrapping-paper rustle + bright gift chime
    out.set('unwrap', make(.7, t => {
      const x = r.uniform(-1, 1); h1 += .7 * (x - h1); h2 += .06 * (x - h2);
      const rust = t < .42 ? (h1 - h2) * Math.min(1, t * 25) * (1 - t / .42) * (.62 + .38 * Math.abs(sn(TAU * 17 * t))) * 1.1 : 0;
      const tc = t - .3, chime = tc >= 0 ? (sn(TAU * 1760 * tc) + .55 * sn(TAU * 2637 * tc) + .3 * sn(TAU * 3520 * tc)) * ex(-tc * 6) * .55 * Math.min(1, tc * 120) : 0;
      return rust + chime;
    }, .42)); }
  // 0.14 'Deep Water' gun & mortar effects, appended at the end with their own Rng streams so every effect above keeps its waveform.
  { const r = new Rng(seed + 59), nz = nlp(r, .7); let lp = 0;     // chain: sharp metallic whirr/whizz + brief chain-link rattle
    out.set('chain', make(.38, t => {
      const u = t / .38, env = Math.min(1, t * 45) * (t > .3 ? Math.max(0, 1 - (t - .3) / .08) : 1);
      const whirr = (sn(TAU * (1900 + 1500 * u) * t + 3 * sn(TAU * 42 * t)) + .5 * sn(TAU * (2850 + 2200 * u) * t)) * env * .38;
      const ph = t % .042, link = t < .25 ? Math.max(0, 1 - ph / .022) : 0;
      const x = r.uniform(-1, 1); lp += .55 * (x - lp);
      const rattle = link * ((x - lp) * 1.05 + sn(TAU * r.uniform(1800, 3400) * ph) * .45) * Math.max(0, 1 - t / .27) * .62;
      return whirr + rattle;
    }, .45)); }
  { const r = new Rng(seed + 61), nz = nlp(r, .6); const pops: Array<[number, number]> = [];  // grape: burst of many small crisp cannon pops
    for (let i = 0; i < 12; i++) pops.push([i * .023 + r.uniform(0, .015), r.uniform(.55, 1)]);
    out.set('grape', make(.42, t => {
      const x = nz(); let v = 0;
      for (const [t0, amp] of pops) { const tt = t - t0; if (tt >= 0 && tt < .1) v += amp * (sn(TAU * (190 - 110 * tt) * tt) * ex(-tt * 40) * .85 + x * ex(-tt * 52) * .6); }
      return v * .52 + x * ex(-t * 7) * .22 * Math.min(1, t * 30);
    }, .5)); }
  { const r = new Rng(seed + 67), nz = nlp(r, .1), air = nlp(r, .45);   // mortar: heavy deep thump + airy launch whoosh (lower and rounder than boom)
    out.set('mortar', make(.58, t => {
      const f = 46 - 22 * Math.min(t, .5);
      const thump = sn(TAU * f * t) * .74 * (1 - ex(-t * 120)) * ex(-t * 4.2);
      const rumble = nz() * 1.3 * (1 - ex(-t * 80)) * ex(-t * 5.4);
      const whoosh = air() * Math.min(1, t * 9) * (t < .12 ? t / .12 : ex(-(t - .12) * 7)) * (.55 + .45 * sn(TAU * 18 * t)) * .8;
      return thump + rumble + whoosh;
    }, .6)); }
  { const r = new Rng(seed + 71), nz = nlp(r, .12), air = nlp(r, .5); let crack = 0;  // blast: mortar shell impact, big deep explosion with noise tail and crackle
    out.set('blast', make(1.1, t => {
      if (r.random() < .004) crack = r.uniform(.22, .62);
      crack *= .92;
      const sub = sn(TAU * (52 - 26 * Math.min(t, .6)) * t) * .7 * ex(-t * 3.4);
      const body = nz() * 1.2 * ex(-t * 4.0);
      const tail = air() * .85 * (1 - ex(-t * 5)) * ex(-t * 2.6) * (.7 + .3 * sn(TAU * 9 * t));
      const instant = r.uniform(-1, 1) * .45 * ex(-t * 30);
      const flick = crack * r.uniform(-1, 1) * (sn(TAU * r.uniform(700, 2200) * t) * .5 + .5);
      return (sub + body + tail + instant + flick) * .92;
    }, .7)); }
  // 0.15 'Forts & Stories' effects, appended at the end with their own Rng streams so every effect above keeps its waveform.
  { const r = new Rng(seed + 73), bed = nlp(r, .03), mid = nlp(r, .11);       // thunder: sharp crack then rolling low rumble swells and a long tail
    const swells: Array<[number, number, number]> = [[.3, .36, 1], [1.02, .52, .74], [1.78, .6, .5]];
    out.set('thunder', make(2.9, t => {
      let roll = 0; for (const [t0, w, a] of swells) { const u = (t - t0) / w; if (u > -3 && u < 3) roll += a * ex(-u * u); }
      const crack = r.uniform(-1, 1) * ex(-t * 42) * 1.25 + sn(TAU * (98 - 52 * Math.min(t, .25)) * t) * ex(-t * 15) * .85;
      const gather = Math.min(1, t * 30 + .02), tail = ex(-t * 1.05);
      return crack + (bed() * 4.4 * roll + mid() * 1.3 * roll * (.6 + .4 * sn(TAU * 13 * t)) + bed() * 2.6 * tail * (.5 + .5 * roll)) * gather;
    }, .6)); }
  { const r = new Rng(seed + 79);                                         // chime: gentle two-note story bell (880 Hz then 1175 Hz)
    const note = (fr: number, tt: number) => (sn(TAU * fr * tt) + .42 * sn(TAU * fr * 2 * tt) * ex(-tt * 1.5) + .22 * sn(TAU * fr * 2.76 * tt) * ex(-tt * 3)) * ex(-tt * 4.6) * Math.min(1, tt * 80);
    out.set('chime', make(.74, t => (note(880, t) * .52 + (t >= .24 ? note(1175, t - .24) * .66 : 0) + r.uniform(-1, 1) * .012 * ex(-t * 16)), .3)); }
  return out;
}

function gauss(rng: Rng): number { const u = Math.max(1e-9, rng.random()), v = rng.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v); }

/** Ocean wash: smoothed noise whose ends wrap around, so the 8-second loop has no seam. */
export function synthAmbience(seed = 11): Stereo {
  const T = 8, N = Math.trunc(T * RATE), k = 140, half = k >> 1;
  const wave = (sd: number): Float32Array => {
    const r = new Rng(sd), n = new Float32Array(N); for (let i = 0; i < N; i++) n[i] = gauss(r);
    const get = (i: number) => n[((i % N) + N) % N]!;
    const o = new Float32Array(N); let acc = 0;
    for (let j = -half; j < k - half; j++) acc += get(j);                // window [i-half, i-half+k)
    for (let i = 0; i < N; i++) {
      const t = i / RATE, env = .55 + .45 * sn(TAU * t / T + sd) + .25 * sn(TAU * 2 * t / T + sd * 2);
      o[i] = acc / k * env; acc += get(i + k - half) - get(i - half);
    }
    return o;
  };
  const l = wave(1), r = wave(2); let pk = 1e-9; for (let i = 0; i < N; i++) pk = Math.max(pk, Math.abs(l[i]!), Math.abs(r[i]!));
  for (let i = 0; i < N; i++) { l[i] = l[i]! / pk * .7; r[i] = r[i]! / pk * .7; }
  void seed; return { l, r, vol: .32 };
}


/** 'O Come, O Come Emmanuel' (Veni Emmanuel) as a slow Gothic organ + choir hymn: 32 s seamless loop in D minor. */
export function synthHymn(): Stereo {
  const H = 32, SR = RATE >> 1, N2 = Math.trunc(H * SR), Ls = new Float32Array(N2), Rs = new Float32Array(N2);
  const brng = new Rng(77);   // choir breath (separate stream so the wind below keeps its own sequence)
  const addh = (buf: Float32Array, sig: Float32Array, start: number) => {
    const st = ((Math.trunc(start * SR) % N2) + N2) % N2, n = sig.length;
    for (let i = 0; i < n; i++) buf[(st + i) % N2]! += sig[i]!;
  };
  const mf = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
  const organ = (m: number, dur: number, amp: number, att = .7, rel = 1.2): Float32Array => {
    const n = Math.trunc(dur * SR), w = new Float32Array(n), rr = Math.min(Math.trunc(rel * SR), n), f = mf(m), dm = dur * 1.6, w1 = TAU * f / SR;
    for (let i = 0; i < n; i++) {
      const t = i / SR, ph = w1 * i;
      const s = sn(ph) + .42 * sn(ph * 2) + .2 * sn(ph * 3) + .09 * sn(ph * 4) + .07 * sn(ph * 5) + .12 * sn(ph * .5);
      let env = Math.min(1, t / att) * ex(-t / dm); if (i >= n - rr) env *= (n - 1 - i) / Math.max(1, rr - 1);
      w[i] = s * env * (amp / 2.2);
    }
    return w;
  };
  const choir = (m: number, dur: number, amp: number): Float32Array => {
    const n = Math.trunc(dur * SR), w = new Float32Array(n), f = mf(m); let phi = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR, vib = 1 + .0045 * sn(TAU * 4.6 * t) + .002 * sn(TAU * 5.1 * t); phi += TAU * f * vib / SR;
      const env = Math.min(1, t / 1.4) * Math.min(1, (dur - t) / 1.5);
      const br = brng.uniform(-1, 1) * .05;
      const swell = .9 + .1 * Math.sin(Math.PI * Math.min(1, t / dur));
      w[i] = (sn(phi) + .35 * sn(phi * 2) + .15 * sn(phi * 3) + br) * env * swell * amp;
    }
    return w;
  };
  const bell = (m: number, start: number, amp: number) => {
    const n = Math.trunc(4.2 * SR), w = new Float32Array(n), f = mf(m), parts: Array<[number, number, number]> = [[.5, .55, 2.4], [1, 1, 1.7], [1.2, .45, 1.2], [1.5, .3, .9], [2, .25, .7], [2.6, .16, .5], [3, .1, .4]];
    for (let i = 0; i < n; i++) {
      const t = i / SR; let v = 0;
      for (const [k, a, dc] of parts) v += a * sn(TAU * f * k * t) * ex(-t / dc);
      w[i] = v * Math.min(1, t / .012) * amp;
    }
    addh(Ls, w, start); addh(Rs, w, start + .006);
  };
  const chords: Array<[number, number[]]> = [[38, [50, 53, 57]], [46, [58, 62, 65]], [43, [55, 58, 62]], [48, [52, 55, 60]], [38, [50, 53, 57]], [46, [58, 62, 65]], [41, [53, 57, 60]], [38, [50, 53, 57]]];
  chords.forEach(([bass, notes], i) => {
    const t0 = i * 4.0;
    const bo = organ(bass, 4.4, .5, .35, .9); addh(Ls, bo, t0); addh(Rs, bo, t0 + .012);
    notes.forEach((m, j) => {
      const sig = organ(m, 4.4, .34, .75, 1.1); addh(Ls, sig, t0 + j * .02); addh(Rs, sig, t0 + j * .03 + .01);
      const c2 = choir(m + 12, 4.2, .05); addh(Ls, c2, t0 + .05); addh(Rs, c2, t0 + .07);
    });
  });
  // Veni Emmanuel ("O come, O come, Emmanuel") in D minor: verse (4 bars) + refrain (4 bars)
  const barNotes: Array<[number, number[]]> = [
    [0, [62, 64, 65, 64, 62, 60, 62]], [4, [62, 65, 64, 62, 60, 62, 62]],
    [8, [65, 67, 69, 67, 65, 64, 62]], [12, [62, 65, 64, 62, 60, 62, 62]],
    [16, [69, 67, 69, 70, 69, 67, 65]], [20, [65, 67, 69, 67, 65, 64, 62]],
    [24, [62, 64, 65, 64, 62, 60, 62]], [28, [62, 64, 65, 67, 65, 64, 62]]];
  const offs = [0, .55, 1.1, 1.65, 2.2, 2.75, 3.25], durs = [.8, .62, .72, .62, .72, .62, 1.7];
  for (const [b0, ns] of barNotes) ns.forEach((m, i) => {
    const st = b0 + offs[i]!, ln = durs[i]!;
    const ampF = st >= 28 ? 1.06 : (st >= 16 && st < 28 ? 1.14 : 1);
    const sig = choir(m, ln + .35, .135 * ampF); addh(Ls, sig, st); addh(Rs, sig, st + .02);
    const o2 = organ(m - 12, ln + .35, .13, .22, .5); addh(Ls, o2, st); addh(Rs, o2, st + .015);
  });
  for (const [tm, m, amp] of [[0, 50, .42], [8, 55, .3], [16, 50, .42], [24, 55, .3], [28, 57, .25]] as Array<[number, number, number]>) bell(m, tm, amp);
  const rng = new Rng(31); let lp = 0;
  for (let i = 0; i < N2; i++) { lp += .02 * (rng.uniform(-1, 1) - lp); Ls[i]! += lp * .02; Rs[i]! += lp * .016; }
  for (const [buf, dl] of [[Ls, .37], [Rs, .45]] as Array<[Float32Array, number]>) {
    const d = Math.trunc(dl * SR), src = Float32Array.from(buf);
    for (let i = 0; i < N2; i++) buf[i]! += .3 * src[(i - d + N2) % N2]!;
  }
  for (const [buf, dl] of [[Ls, .11], [Rs, .13]] as Array<[Float32Array, number]>) {
    const d = Math.trunc(dl * SR), src = Float32Array.from(buf);
    for (let i = 0; i < N2; i++) buf[i]! += .11 * src[(i - d + N2) % N2]!;
  }
  let pk = 1e-9; for (let i = 0; i < N2; i++) pk = Math.max(pk, Math.abs(Ls[i]!), Math.abs(Rs[i]!));
  for (let i = 0; i < N2; i++) { Ls[i] = Ls[i]! / pk * .82; Rs[i] = Rs[i]! / pk * .82; }
  // linear upsample to RATE
  const N = H * RATE, L = new Float32Array(N), R = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const j = i >> 1, frac = (i & 1) ? .5 : 0, k = j + 1 < N2 ? j + 1 : j;
    L[i] = (Ls[j]! + (Ls[k]! - Ls[j]!) * frac); R[i] = (Rs[j]! + (Rs[k]! - Rs[j]!) * frac);
  }
  return { l: L, r: R, vol: .5 };
}

// ------------------------------------------------------------------ New Year intro tune & Angels' Song
function upsample(Ls: Float32Array, Rs: Float32Array): Stereo {
  const N2 = Ls.length, N = N2 * 2, L = new Float32Array(N), R = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const j = i >> 1, frac = (i & 1) ? .5 : 0, k = j + 1 < N2 ? j + 1 : j;
    L[i] = Ls[j]! + (Ls[k]! - Ls[j]!) * frac; R[i] = Rs[j]! + (Rs[k]! - Rs[j]!) * frac;
  }
  return { l: L, r: R, vol: .5 };
}

/** 'Auld Lang Syne' (traditional Scots, public domain) as a warm celesta + strings + chimes New Year intro loop (~26 s).
 *  No shanty drums: meant for the start/lobby screens of the New Year edition. */
export function synthIntro(): Stereo {
  const SR = RATE >> 1, beat = .4, bars = 16, pre = 1, totalBeats = pre + bars * 4, N2 = Math.trunc(totalBeats * beat * SR);
  const Ls = new Float32Array(N2), Rs = new Float32Array(N2);
  const addi = (buf: Float32Array, sig: Float32Array, start: number) => {
    const st = ((Math.trunc(start * SR) % N2) + N2) % N2;
    for (let i = 0; i < sig.length; i++) buf[(st + i) % N2]! += sig[i]!;
  };
  const mf = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
  const celesta = (m: number, dur: number, amp: number): Float32Array => {
    const n = Math.trunc(dur * SR), w = new Float32Array(n), f0 = mf(m);
    const parts: Array<[number, number, number]> = [[1, 1, 1.35], [2, .34, 1.8], [3, .16, 2.4], [4, .08, 3.2], [6, .035, 4.2]];
    for (let i = 0; i < n; i++) {
      const t = i / SR; let v = 0;
      for (const [k, a, dc] of parts) v += a * Math.sin(TAU * f0 * k * t) * ex(-t / (dur * dc + .08));
      w[i] = v * Math.min(1, t / .006) * Math.min(1, (dur - t) / .04) * amp;
    }
    return w;
  };
  const strings = (m: number, dur: number, amp: number, att = .22, rel = .35): Float32Array => {
    const n = Math.trunc(dur * SR), w = new Float32Array(n), f0 = mf(m);
    for (let i = 0; i < n; i++) {
      const t = i / SR; let v = 0;
      for (const [det, g] of [[0, 1], [.004, .55], [-.003, .45]] as Array<[number, number]>) {
        const ph = TAU * f0 * (1 + det) * t + .004 * Math.sin(TAU * 4.8 * t + det * 800);
        v += g * (Math.sin(ph) + .42 * Math.sin(2 * ph) + .22 * Math.sin(3 * ph) + .10 * Math.sin(4 * ph) + .05 * Math.sin(5 * ph));
      }
      w[i] = v * Math.min(1, t / att) * Math.min(1, (dur - t) / rel) * amp / 2.6;
    }
    return w;
  };
  const chime = (fr: number, dur: number, amp: number): Float32Array => {
    const n = Math.trunc(dur * SR), w = new Float32Array(n);
    for (let i = 0; i < n; i++) { const t = i / SR; w[i] = (Math.sin(TAU * fr * t) + .5 * Math.sin(TAU * fr * 2.76 * t)) * ex(-t / (dur * .35)) * Math.min(1, t / .003) * amp; }
    return w;
  };
  const chordF: [number, number[]] = [41, [53, 57, 60]], chordBb: [number, number[]] = [46, [58, 62, 65]], chordC: [number, number[]] = [48, [55, 60, 64]];
  const chordbars = [chordF, chordF, chordF, chordBb, chordF, chordC, chordF, chordF, chordF, chordC, chordF, chordBb, chordF, chordC, chordF, chordF];
  const barLen = 4 * beat, bar0 = pre * beat;
  chordbars.forEach(([bass, notes], b) => {
    const t0 = bar0 + b * barLen;
    notes.forEach((cm, j) => { const sig = strings(cm + 12, barLen + .18, j ? .17 : .19, .16, .28); addi(Ls, sig, t0 + j * .012); addi(Rs, sig, t0 + j * .02 + .01); });
    addi(Ls, strings(bass + 12, barLen + .1, .34, .05, .2), t0); addi(Rs, strings(bass + 12, barLen + .1, .34, .05, .2), t0 + .008);
    for (const e of [2, 3, 6, 7]) { addi(Ls, chime(e === 2 || e === 6 ? 2093 : 2637, .09, .022), t0 + e * beat / 2); addi(Rs, chime(e === 2 || e === 6 ? 2637 : 2093, .09, .020), t0 + e * beat / 2 + .006); }
  });
  // Auld Lang Syne melody in F major (C4..D5), one-beat pick-up then 16 bars
  const C4 = 60, D4 = 62, F4 = 65, G4 = 67, A4 = 69, C5 = 72, D5 = 74;
  const barsMel: Array<Array<[number, number]>> = [
    [[F4, 1], [F4, 1], [F4, 1], [A4, 1]], [[G4, 1], [F4, 1], [G4, 1], [A4, 1]],
    [[F4, 1], [F4, 1], [A4, 1], [C5, 1]], [[D5, 2], [D5, 2]],
    [[C5, 1], [A4, 1], [A4, 1], [F4, 1]], [[G4, 1], [F4, 1], [G4, 1], [A4, 1]],
    [[F4, 1], [D4, 1], [D4, 1], [C4, 1]], [[F4, 2], [D4, 2]],
    [[C5, 1], [A4, 1], [A4, 1], [F4, 1]], [[G4, 1], [F4, 1], [G4, 1], [D5, 1]],
    [[C5, 1], [A4, 1], [A4, 1], [C5, 1]], [[D5, 2], [D5, 2]],
    [[C5, 1], [A4, 1], [A4, 1], [F4, 1]], [[G4, 1], [F4, 1], [G4, 1], [A4, 1]],
    [[F4, 1], [D4, 1], [D4, 1], [C4, 1]], [[F4, 4]],
  ];
  const pickup: Array<[number, number]> = [[C4, 1]];
  const playNote = (m: number, dBeats: number, startBeat: number) => {
    const st = startBeat * beat, dur = Math.max(.18, dBeats * beat);
    addi(Ls, celesta(m, dur + .28, .34), st); addi(Rs, celesta(m, dur + .28, .33), st + .007);
    addi(Ls, celesta(m + 12, dur + .2, .11), st); addi(Rs, celesta(m + 12, dur + .2, .10), st + .011);
    addi(Ls, strings(m - 12, dur + .18, .10, .06, .16), st); addi(Rs, strings(m - 12, dur + .18, .10, .06, .16), st + .012);
  };
  let cursor = 0;
  for (const [m, d] of pickup) { playNote(m, d, cursor); cursor += d; }
  barsMel.forEach(bar => { for (const [m, d] of bar) { playNote(m, d, cursor); cursor += d; } });
  for (const b of [0, 4, 8, 12]) { const st = (pre + b * 4) * beat; addi(Ls, chime(mf(86), 1.6, .05), st); addi(Rs, chime(mf(86), 1.6, .05), st + .01); }
  let pk = 1e-9; for (let i = 0; i < N2; i++) pk = Math.max(pk, Math.abs(Ls[i]!), Math.abs(Rs[i]!));
  for (let i = 0; i < N2; i++) { Ls[i] = Ls[i]! / pk * .82; Rs[i] = Rs[i]! / pk * .82; }
  const out = upsample(Ls, Rs); out.vol = .48; return out;
}

/** 'Hark! The Herald Angels Sing' (Mendelssohn, public domain) for the Angels' Song cut scene: 54 s.
 *  Starts with a lone, rough sailor's voice (bars 0-7), a second crew joins quietly, then the rival crew, then
 *  a full choir and organ take up the song; a soft sea wash and two bucket splashes sit at the fuse-dousing beat. */
export function synthAngels(): Stereo {
  const H = 54, SR = RATE >> 1, N2 = H * SR, Ls = new Float32Array(N2), Rs = new Float32Array(N2), rng = new Rng(1977);
  const addb = (buf: Float32Array, sig: Float32Array, start: number) => {
    const st = ((Math.trunc(start * SR) % N2) + N2) % N2;
    for (let i = 0; i < sig.length; i++) buf[(st + i) % N2]! += sig[i]!;
  };
  const mf = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
  const solo = (m: number, dur: number, amp: number): Float32Array => {
    const n = Math.trunc(dur * SR), w = new Float32Array(n), f0 = mf(m); let phi = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR, vib = 1 + .006 * Math.sin(TAU * 5.1 * t) * (1 - ex(-t * 3.5)) + .0025 * Math.sin(TAU * 6.9 * t);
      phi += TAU * f0 * vib / SR; let v = 0;
      for (let k = 1; k <= 14; k++) {
        const fh = k * f0, u1 = (fh - 560) / 250, u2 = (fh - 1120) / 340, u3 = (fh - 2550) / 620;
        const a = .95 * ex(-u1 * u1) + .62 * ex(-u2 * u2) + .30 * ex(-u3 * u3) + .34 / k;
        v += a * Math.sin(k * phi + .17 * k);
      }
      v *= 1 + .11 * Math.sin(TAU * 29 * t) + .07 * Math.sin(TAU * 41 * t);
      v += rng.uniform(-1, 1) * .022 * (.45 + 1.3 * ex(-t * 28) + .5 * ex(-(dur - t) * 28));
      w[i] = v * Math.min(1, t / .055) * Math.min(1, (dur - t) / .11) * amp;
    }
    return w;
  };
  const choirv = (m: number, dur: number, amp: number, seed = 0): Float32Array => {
    const n = Math.trunc(dur * SR), w = new Float32Array(n), f0 = mf(m), c = .004 + seed * .0004;
    for (let i = 0; i < n; i++) {
      const t = i / SR; let v = 0;
      for (const [det, phs] of [[-.004, 0], [.003, 1.1], [.008, 2.3]] as Array<[number, number]>) {
        // phase integral of (1 + c*sin(4.7 Hz vibrato)): (1+det)*t + c*(1 - cos(...))/(TAU*4.7)
        const ph = TAU * f0 * (1 + det) * t + f0 * c * (1 - Math.cos(TAU * 4.7 * t + phs)) / 4.7 + phs;
        v += Math.sin(ph) + .32 * Math.sin(2 * ph) + .13 * Math.sin(3 * ph) + .05 * Math.sin(4 * ph);
      }
      v += rng.uniform(-1, 1) * .18;
      w[i] = v * Math.min(1, t / .22) * Math.min(1, (dur - t) / .3) * amp / 3.0;
    }
    return w;
  };
  const organa = (m: number, dur: number, amp: number, att = .5, rel = .9): Float32Array => {
    const n = Math.trunc(dur * SR), w = new Float32Array(n), f0 = mf(m);
    for (let i = 0; i < n; i++) {
      const t = i / SR; let v = 0;
      for (const [det, g] of [[0, 1], [.006, .55], [-.005, .45]] as Array<[number, number]>) {
        const ph = TAU * f0 * (1 + det) * t;
        v += g * (Math.sin(ph) + .48 * Math.sin(2 * ph) + .25 * Math.sin(3 * ph) + .12 * Math.sin(4 * ph) + .06 * Math.sin(6 * ph));
      }
      v += rng.uniform(-1, 1) * .06 * ex(-t * 40);
      w[i] = v * Math.min(1, t / att) * Math.min(1, (dur - t) / rel) * amp / 2.8;
    }
    return w;
  };
  const beat = .74, t0 = 1.2, bar = 4 * beat;
  const D = 62, G = 67, Fs = 66, B = 71, A = 69, d = 74, c = 72, e = 76;
  type Bar = Array<[number, number, number]>;
  const lines: Bar[][] = [
    [[[0, D, 1], [1, G, 1], [2, G, 1.5], [3.5, Fs, .5]], [[0, G, 1], [1, B, 1], [2, B, 1], [3, A, 1]], [[0, d, 1], [1, d, 1], [2, d, 1.5], [3.5, c, .5]], [[0, B, 1], [1, A, 1], [2, B, 2]]],
    [[[0, D, 1], [1, G, 1], [2, G, 1.5], [3.5, Fs, .5]], [[0, G, 1], [1, B, 1], [2, B, 1], [3, A, 1]], [[0, d, 1], [1, A, 1], [2, A, 1.5], [3.5, Fs, .5]], [[0, Fs, 1], [1, 64, 1], [2, D, 2]]],
    [[[0, d, 1], [1, d, 1], [2, d, 1], [3, G, 1]], [[0, c, 1], [1, B, 1], [2, B, 1], [3, A, 1]], [[0, d, 1], [1, d, 1], [2, d, 1], [3, G, 1]], [[0, c, 1], [1, B, 1], [2, B, 1], [3, A, 1]]],
    [[[0, e, 1], [1, e, 1], [2, e, 1], [3, d, 1]], [[0, c, 1], [1, B, 1], [2, c, 2]], [[0, A, 1], [1, B, .5], [2, c, .5], [3, d, 1.5], [3.5, G, .5]], [[0, G, 1], [1, A, 1], [2, B, 2]]],
  ];
  const chords: Array<[number, number, number[]]> = [
    [67, 43, [67, 71, 74]], [67, 43, [67, 71, 74]], [60, 48, [60, 64, 67]], [67, 43, [67, 71, 74]],
    [67, 43, [67, 71, 74]], [62, 50, [62, 66, 69]], [62, 50, [62, 66, 69]], [67, 43, [67, 71, 74]],
    [67, 43, [67, 71, 74]], [67, 43, [67, 71, 74]], [60, 48, [60, 64, 67]], [67, 43, [67, 71, 74]],
    [60, 48, [60, 64, 67]], [67, 43, [67, 71, 74]], [62, 50, [62, 66, 69]], [67, 43, [67, 71, 74]]];
  const thirdBelow = (m: number, notes: number[]) => {
    const below: number[] = [];
    for (const n of notes) for (const x of [n - 12, n, n + 12]) if (x < m && m - x <= 9) below.push(x);
    return below.length ? Math.max(...below) : m - 4;
  };
  lines.forEach((line, li) => line.forEach((bar_, bi) => bar_.forEach(([bo, m, db]) => {
    const bidx = li * 4 + bi, st = t0 + bidx * bar + bo * beat, dur = db * beat, chord = chords[bidx]!;
    if (bidx < 8) { addb(Ls, solo(m, dur + .06, bidx < 4 ? .32 : .29), st); addb(Rs, solo(m, dur + .06, bidx < 4 ? .27 : .24), st + .008); }
    if (bidx >= 4 && bidx < 8) { const hm = thirdBelow(m, chord[2]); addb(Ls, solo(hm, dur + .08, .105), st + .02); addb(Rs, solo(hm, dur + .08, .09), st + .03); }
    if (bidx >= 8 && bidx < 12) {
      const hm = thirdBelow(m, chord[2]);
      addb(Ls, solo(m, dur + .06, .27), st); addb(Rs, solo(m, dur + .06, .23), st + .008);
      addb(Ls, choirv(hm, dur + .22, .19, 1), st + .015); addb(Rs, choirv(hm, dur + .22, .20, 2), st + .03);
      addb(Ls, choirv(hm - 12, dur + .22, .11, 3), st + .02); addb(Rs, choirv(hm - 12, dur + .22, .11, 4), st + .025);
    }
    if (bidx >= 12) {
      const hm = thirdBelow(m, chord[2]), amp = bidx < 16 ? .25 : .28;
      addb(Ls, choirv(m, dur + .22, amp, 5), st); addb(Rs, choirv(m, dur + .22, amp, 6), st + .018);
      addb(Ls, choirv(hm, dur + .22, amp * .72, 1), st + .012); addb(Rs, choirv(hm, dur + .22, amp * .72, 2), st + .03);
      addb(Ls, choirv(chord[2][0]! - 12, dur + .24, amp * .50, 3), st + .02); addb(Rs, choirv(chord[2][0]! - 12, dur + .24, amp * .50, 4), st + .03);
      addb(Ls, organa(chord[1], dur + .18, .13, .12, .3), st); addb(Rs, organa(chord[1], dur + .18, .13, .12, .3), st + .012);
    }
  })));
  chords.forEach(([root, bass, notes], bidx) => {
    const t0b = t0 + bidx * bar; void root;
    if (bidx >= 8) {
      const g_ = bidx < 12 ? .11 : .17;
      notes.forEach((cm, j) => { addb(Ls, organa(cm, bar + .25, g_ * (bidx < 12 ? .7 : 1), .35, .6), t0b + j * .025); addb(Rs, organa(cm, bar + .25, g_ * (bidx < 12 ? .7 : 1), .35, .6), t0b + j * .025 + .015); });
      addb(Ls, organa(bass, bar + .25, g_ * 1.2, .2, .5), t0b); addb(Rs, organa(bass, bar + .25, g_ * 1.2, .2, .5), t0b + .01);
    } else if (bidx >= 4) { addb(Ls, organa(bass, bar + .2, .055, .6, .7), t0b); addb(Rs, organa(bass, bar + .2, .055, .6, .7), t0b + .012); }
  });
  const ft = t0 + 16 * bar;
  [43, 55, 62, 67, 71, 74, 79].forEach((fm, j) => {
    addb(Ls, choirv(fm, 4.4, j >= 2 ? .22 : .15, j), ft + j * .03); addb(Rs, choirv(fm, 4.4, j >= 2 ? .22 : .15, j + 2), ft + j * .03 + .02);
    addb(Ls, organa(fm, 4.8, j >= 2 ? .15 : .18, .25, 1.1), ft + j * .02); addb(Rs, organa(fm, 4.8, j >= 2 ? .15 : .18, .25, 1.1), ft + j * .02 + .014);
  });
  // soft sea wash + two little bucket splashes during the fuse-dousing beat
  let wl = 0, wr = 0;
  for (let i = 0; i < N2; i++) {
    const t = i / SR, seam = .5 + .5 * Math.sin(TAU * t / 9) * Math.sin(TAU * t / 14);
    wl += .015 * (rng.uniform(-1, 1) - wl); wr += .015 * (rng.uniform(-1, 1) - wr);
    Ls[i]! += wl * (.12 + .22 * seam); Rs[i]! += wr * (.12 + .22 * seam);
  }
  const splash = (st_: number, amp_: number, pan: number) => {
    const n = Math.trunc(1.5 * SR), w = new Float32Array(n);
    for (let i = 0; i < n; i++) { const t = i / SR; w[i] = rng.uniform(-1, 1) * Math.min(1, t * 30) * ex(-t * 2.8) * amp_; }
    addb(Ls, w, st_); addb(Rs, w, st_ + (pan >= 0 ? .01 : 0));
  };
  splash(32.05, .05, -.2); splash(35.25, .045, .2);   // timed to the two bucket-dousing beats (chapters 31-39 s)
  for (const [buf, dl] of [[Ls, .31], [Rs, .41]] as Array<[Float32Array, number]>) { const d = Math.trunc(dl * SR), src = Float32Array.from(buf); for (let i = 0; i < N2; i++) buf[i]! += .17 * src[(i - d + N2) % N2]!; }
  for (const [buf, dl] of [[Ls, .12], [Rs, .15]] as Array<[Float32Array, number]>) { const d = Math.trunc(dl * SR), src = Float32Array.from(buf); for (let i = 0; i < N2; i++) buf[i]! += .07 * src[(i - d + N2) % N2]!; }
  const aT = [0, 1.2, 13, 24.9, 36.7, 48.6, 54], aG = [1, 1, 1.03, 1.07, 1.12, 1.14, .92];
  const swell = (tt: number) => {
    for (let k = 1; k < aT.length; k++) if (tt <= aT[k]!) { const u = (tt - aT[k - 1]!) / Math.max(1e-9, aT[k]! - aT[k - 1]!); return aG[k - 1]! + (aG[k]! - aG[k - 1]!) * u; }
    return aG[aG.length - 1]!;
  };
  for (let i = 0; i < N2; i++) { const g = swell(i / SR); Ls[i]! *= g; Rs[i]! *= g; }
  let pk = 1e-9; for (let i = 0; i < N2; i++) pk = Math.max(pk, Math.abs(Ls[i]!), Math.abs(Rs[i]!));
  for (let i = 0; i < N2; i++) { Ls[i] = Ls[i]! / pk * .82; Rs[i] = Rs[i]! / pk * .82; }
  const out = upsample(Ls, Rs); out.vol = .52; return out;
}

/** A 16-bar, six-eight sea shanty in D minor, built from simple additive tones (original tune). */
export function synthMusic(seed = 11): Stereo {
  const rng = new Rng(seed), e8 = .19, bar = 6, nb = 16, N = Math.trunc(e8 * bar * nb * RATE);
  const L = new Float32Array(N), R = new Float32Array(N);
  const add = (buf: Float32Array, sig: Float32Array, start: number, gain = 1) => {
    const st = Math.trunc(start * RATE) % N;
    for (let i = 0; i < sig.length; i++) { const j = (st + i) % N; buf[j]! += sig[i]! * gain; }
  };
  const mf = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
  const tone = (f: number, dur: number, harm: number[], o: { decay?: number; att?: number; rel?: number; vib?: number } = {}): Float32Array => {
    const att = o.att ?? .01, rel = o.rel ?? .06, n = Math.trunc(dur * RATE), w = new Float32Array(n), rr = Math.min(Math.trunc(rel * RATE), n);
    for (let i = 0; i < n; i++) {
      const t = i / RATE, ph = TAU * f * t + (o.vib ? o.vib * sn(TAU * 5.2 * t) : 0); let s = 0;
      for (let h = 0; h < harm.length; h++) s += harm[h]! * sn(ph * (h + 1));
      let env = Math.min(1, t / att); if (o.decay) env *= ex(-t / o.decay); if (i >= n - rr) env *= (n - 1 - i) / Math.max(1, rr - 1);
      w[i] = s * env;
    }
    return w;
  };
  // New Year medley: a bright 6/8 celebration tune in G major with jingling chimes
  const prog: Array<[number, 'm' | 'M']> = [[55, 'M'], [55, 'M'], [48, 'M'], [50, 'M'], [55, 'M'], [52, 'm'], [48, 'M'], [50, 'M'], [55, 'M'], [48, 'M'], [55, 'M'], [50, 'M'], [55, 'M'], [48, 'M'], [50, 'M'], [55, 'M']];
  const ints = { m: [0, 3, 7], M: [0, 4, 7] };
  prog.forEach(([root, q], b) => {
    const t0 = b * bar * e8;
    for (const [off, semi, g] of [[0, 0, .55], [3 * e8, 7, .42]] as Array<[number, number, number]>) { const sig = tone(mf(root - 12 + semi), e8 * 2.6, [1, .5, .25], { decay: .3, att: .008 }); add(L, sig, t0 + off, g); add(R, sig, t0 + off, g); }
    for (const i of ints[q]) { const sig = tone(mf(root + 12 + i), bar * e8 + .05, [1, .4, .25, .15], { att: .09, rel: .15, vib: .4 }); add(L, sig, t0, .05); add(R, sig, t0 + .004, .05); }
    for (const ei of [2, 5]) for (const i of ints[q]) { const sig = tone(mf(root + i), .22, [1, .5, .3], { decay: .08, att: .004 }); add(L, sig, t0 + ei * e8, .07); add(R, sig, t0 + ei * e8 + .003, .07); }
    for (const [ej, jf] of [[0, 2093], [3, 2637]] as Array<[number, number]>) { const sig = tone(jf, .1, [1, .35, .2], { decay: .035, att: .002 }); add(L, sig, t0 + ej * e8, .035); add(R, sig, t0 + ej * e8 + .004, .035); }
  });
  const mel: Array<Array<[number, number, number]>> = [
    [[0, 71, 2], [2, 74, 1], [3, 79, 3]], [[0, 78, 1], [1, 76, 1], [2, 74, 2], [4, 79, 1]], [[0, 76, 2], [2, 72, 1], [3, 76, 3]], [[0, 74, 2], [2, 69, 1], [3, 74, 2], [5, 78, 1]],
    [[0, 79, 2], [2, 74, 1], [3, 71, 2], [5, 74, 1]], [[0, 76, 2], [2, 71, 1], [3, 67, 3]], [[0, 72, 2], [2, 76, 1], [3, 79, 3]], [[0, 78, 1], [1, 76, 1], [2, 74, 3], [5, 74, 1]],
    [[0, 79, 2], [2, 71, 1], [3, 74, 3]], [[0, 76, 2], [2, 72, 1], [3, 76, 2], [5, 79, 1]], [[0, 74, 2], [2, 71, 1], [3, 67, 3]], [[0, 69, 1], [1, 71, 1], [2, 72, 1], [3, 74, 3]],
    [[0, 71, 2], [2, 74, 1], [3, 79, 2], [5, 76, 1]], [[0, 72, 2], [2, 76, 1], [3, 79, 3]], [[0, 78, 2], [2, 81, 1], [3, 74, 3]], [[0, 79, 3], [3, 79, 3]]];
  mel.forEach((notes, b) => { for (const [st, m, ln] of notes) { const sig = tone(mf(m), ln * e8 + .14, [1, .45, .2, .1], { decay: ln * e8 * 1.1 + .05, att: .012, rel: .1, vib: .05 }); add(L, sig, b * bar * e8 + st * e8, .16); add(R, sig, b * bar * e8 + st * e8 + .006, .128); } });
  const kn = Math.trunc(.22 * RATE), kick = new Float32Array(kn);
  for (let i = 0; i < kn; i++) { const t = i / RATE; kick[i] = sn(TAU * (48 * t + 70 * (1 - ex(-t * 28)) / 28)) * ex(-t * 12) * .4; }
  for (let b = 0; b < nb; b++) {
    const t0 = b * bar * e8;
    add(L, kick, t0); add(R, kick, t0); add(L, kick, t0 + 3 * e8, .6); add(R, kick, t0 + 3 * e8, .6);
    for (let e = 0; e < 6; e++) {                                   // shaker
      const sn2 = Math.trunc(.05 * RATE), sh = new Float32Array(sn2), amp = (e === 0 || e === 3) ? .042 : .022;
      for (let i = 0; i < sn2; i++) sh[i] = rng.uniform(-1, 1) * ex(-(i / RATE) / .012) * amp;
      add(L, sh, t0 + e * e8); add(R, sh, t0 + e * e8 + .003, .9);
      if (e % 2 === 1) {                                             // little jingling bell on the off-beats
        const nn = Math.trunc(.05 * RATE), bf = e === 1 ? 3136 : 3520, jb = new Float32Array(nn);
        for (let i = 0; i < nn; i++) jb[i] = sn(TAU * bf * (i / RATE)) * ex(-(i / RATE) / .015) * .018;
        add(L, jb, t0 + e * e8); add(R, jb, t0 + e * e8 + .002);
      }
    }
  }
  const echo = (buf: Float32Array, d: number) => { const src = Float32Array.from(buf); for (let i = 0; i < N; i++) buf[i]! += .28 * src[(i - d + N) % N]!; };
  echo(L, Math.trunc(.38 * RATE)); echo(R, Math.trunc(.47 * RATE));
  let pk = 1e-9; for (let i = 0; i < N; i++) pk = Math.max(pk, Math.abs(L[i]!), Math.abs(R[i]!));
  for (let i = 0; i < N; i++) { L[i] = L[i]! / pk * .85; R[i] = R[i]! / pk * .85; }
  return { l: L, r: R, vol: .45 };
}

/** Battle layer: war drums and a low-horn ostinato in D minor, 8 bars of 6/8 (9.12 s) at synthMusic's tempo.
 *  Meant to loop on top of synthMusic() during a fight; every event wraps, so the loop has no seam. */
export function synthBattle(seed = 23): Stereo {
  const rng = new Rng(seed), e8 = .19, bar = 6, nb = 8, N = Math.trunc(e8 * bar * nb * RATE);
  const L = new Float32Array(N), R = new Float32Array(N);
  const add = (buf: Float32Array, sig: Float32Array, start: number, gain = 1) => {
    const st = ((Math.trunc(start * RATE) % N) + N) % N;
    for (let i = 0; i < sig.length; i++) buf[(st + i) % N]! += sig[i]! * gain;
  };
  const mf = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
  const drum = (f0: number, f1: number, dur: number, dec: number, noise: number): Float32Array => {
    const n = Math.trunc(dur * RATE), w = new Float32Array(n); let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / RATE; ph += TAU * (f1 + (f0 - f1) * ex(-t * 30)) / RATE;
      w[i] = (sn(ph) + noise * rng.uniform(-1, 1) * ex(-t * dec * 1.3)) * Math.min(1, t / .0025) * ex(-t * dec);
    }
    return w;
  };
  const horn = (m: number, dur: number, amp: number, det: number): Float32Array => {
    const n = Math.trunc(dur * RATE), w = new Float32Array(n), f = mf(m) * (1 + det), rr = Math.min(Math.trunc(.04 * RATE), n);
    for (let i = 0; i < n; i++) {
      const t = i / RATE, ph = TAU * f * t + .15 * sn(TAU * 5.4 * t); let s = 0;
      for (let k = 1; k <= 8; k++) s += sn(ph * k) / k * (k <= 4 ? 1 : .5);
      let env = Math.min(1, t / .022) * ex(-t * 2.2); if (i >= n - rr) env *= (n - 1 - i) / Math.max(1, rr - 1);
      w[i] = s * env * amp;
    }
    return w;
  };
  const tick = (amp: number): Float32Array => {                          // bright shaker tick (noise difference)
    const n = Math.trunc(.05 * RATE), w = new Float32Array(n); let prev = 0;
    for (let i = 0; i < n; i++) { const x = rng.uniform(-1, 1); w[i] = (x - prev) * ex(-(i / RATE) / .009) * amp; prev = x; }
    return w;
  };
  const big = drum(120, 46, .38, 11, .25), mid = drum(190, 84, .26, 16, .35), snr = drum(300, 170, .16, 26, 1.1), hat = tick(.05);
  const ost: number[][] = [                                             // low horn ostinato, one row per bar (6 eighths)
    [38, 38, 41, 38, 45, 43], [38, 38, 41, 38, 45, 43], [38, 38, 41, 38, 48, 45], [38, 38, 41, 38, 45, 43],
    [38, 38, 41, 38, 45, 43], [38, 38, 41, 38, 48, 45], [41, 41, 43, 45, 48, 45], [50, 48, 45, 43, 41, 45]];
  const acc = [1, .5, .74, .88, .5, .72];
  for (let b = 0; b < nb; b++) {
    const t0 = b * bar * e8;
    for (let e = 0; e < bar; e++) {
      const m = ost[b]![e]!, g = .34 * acc[e]!, st = t0 + e * e8, d = e8 * 1.15;
      add(L, horn(m, d, g, 0), st); add(R, horn(m, d, g, .0035), st + .006, .95);
      if (e === 1 || e === 2 || e === 4 || e === 5) { add(L, hat, st, .9); add(R, hat, st + .004, .55); }
    }
    add(L, big, t0); add(R, big, t0, .92); add(L, big, t0 + 3 * e8, .85); add(R, big, t0 + 3 * e8, .8);
    add(L, mid, t0 + 2 * e8, .45); add(R, mid, t0 + 2 * e8 + .004, .55); add(L, mid, t0 + 5 * e8, .5); add(R, mid, t0 + 5 * e8 + .003, .38);
    if (b % 2 === 1) for (const [e, g] of [[4, .3], [4.5, .34], [5, .38], [5.5, .5]] as Array<[number, number]>) { add(L, snr, t0 + e * e8, g); add(R, snr, t0 + e * e8 + .005, g * .75); }
    if (b >= 6) for (const [e, g] of [[0, .22], [2, .26], [3, .28]] as Array<[number, number]>) add(R, snr, t0 + e * e8 + .004, g);
  }
  let pk = 1e-9; for (let i = 0; i < N; i++) pk = Math.max(pk, Math.abs(L[i]!), Math.abs(R[i]!));
  for (let i = 0; i < N; i++) { L[i] = L[i]! / pk * .82; R[i] = R[i]! / pk * .82; }
  return { l: L, r: R, vol: .45 };
}

/** Storm ambience: rain hiss, gusting wind and a deep low rumble. 8-second stereo loop; every filter and
 *  envelope wraps around, so the end joins the start with no seam. */
export function synthStorm(seed = 41): Stereo {
  const T = 8, N = Math.trunc(T * RATE), L = new Float32Array(N), R = new Float32Array(N);
  const circ = (src: Float32Array, a: number): Float32Array => {
    const o = new Float32Array(N); let st = 0;
    for (let i = 0; i < N * 2; i++) { st += a * (src[i % N]! - st); if (i >= N) o[i - N] = st; }
    return o;
  };
  const ch = (buf: Float32Array, sd: number, ph: number) => {
    const r = new Rng(sd), w1 = new Float32Array(N), w2 = new Float32Array(N), w3 = new Float32Array(N);
    for (let i = 0; i < N; i++) { w1[i] = r.uniform(-1, 1); w2[i] = r.uniform(-1, 1); w3[i] = r.uniform(-1, 1); }
    const hissBase = circ(w1, .55), w2a = circ(w2, .035), w2b = circ(w2, .11), deep = circ(w3, .012);
    for (let i = 0; i < N; i++) {
      const t = i / RATE, u = TAU * t / T;
      const rainEnv = .74 + .18 * Math.sin(3 * u + ph) + .08 * Math.sin(7 * u + ph * 2);
      const rain = (w1[i]! - hissBase[i]!) * rainEnv * .2;
      const g1 = Math.max(0, Math.sin(u + ph)), g2 = Math.max(0, Math.sin(2 * u + ph * 1.7 + 1.2));
      const gust = g1 * g1 * .85 + g2 * g2 * g2 * .55;
      const wind = (w2a[i]! - w2b[i]!) * (.22 + gust * 1.55) * 1.15;
      const rumble = deep[i]! * (.72 + .28 * Math.sin(2 * u + ph * .5 + 2)) * 5.6;
      buf[i] = rain + wind + rumble;
    }
  };
  ch(L, seed, 0); ch(R, seed + 101, 1.37);
  let pk = 1e-9; for (let i = 0; i < N; i++) pk = Math.max(pk, Math.abs(L[i]!), Math.abs(R[i]!));
  for (let i = 0; i < N; i++) { L[i] = L[i]! / pk * .78; R[i] = R[i]! / pk * .78; }
  return { l: L, r: R, vol: .38 };
}
