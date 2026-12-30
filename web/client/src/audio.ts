// Web Audio playback of the synthesised sounds (src/synth.ts). Browsers keep audio locked until the player taps or presses a key,
// so the engine starts "locked" and unlocks itself on the first gesture. Buffers are built a few at a time so the page never freezes.
import { RATE, synthAmbience, synthAngels, synthBattle, synthEffects, synthHymn, synthIntro, synthMusic, synthStorm, type Clip, type Stereo } from './synth';
import { clamp } from './core';

export type SoundMode = 0 | 1 | 2;                    // 0 music + effects, 1 effects only, 2 muted
type BgLoop = 'amb' | 'music' | 'intro' | 'hymn' | 'angels' | 'battle' | 'storm';
export const MODE_NAMES = ['Sound: music + effects', 'Sound: effects only', 'Sound: muted'];
export type Volumes = { master: number; music: number; sfx: number };
const VOL_KEYS = ['master', 'music', 'sfx'] as const;

/** A soft limiter: a big battle (many loud sounds at once) is squeezed instead of distorting. */
function limiter(ctx: BaseAudioContext): DynamicsCompressorNode {
  const c = ctx.createDynamicsCompressor();
  c.threshold.value = -10; c.knee.value = 8; c.ratio.value = 12; c.attack.value = .003; c.release.value = .15;
  return c;
}

export class AudioEngine {
  state: 'locked' | 'running' | 'unsupported' = 'locked';
  mode: SoundMode = 0; ready = false; plays = 0; generated = 0; lastError = '';
  volumes: Volumes = { master: .9, music: 1, sfx: 1 };   // 0..1 per bus: master gain, background (music + ambience + battle), effects
  private ctx: AudioContext | null = null; private master: GainNode | null = null; private fxBus: GainNode | null = null; private bgBus: GainNode | null = null;
  private buffers = new Map<string, { buf: AudioBuffer; vol: number }>();
  private bg: { music?: AudioBuffer; musicVol: number; intro?: AudioBuffer; introVol: number; hymn?: AudioBuffer; hymnVol: number; angels?: AudioBuffer; angelsVol: number; amb?: AudioBuffer; ambVol: number; battle?: AudioBuffer; battleVol: number; storm?: AudioBuffer; stormVol: number } = { musicVol: .45, introVol: .52, hymnVol: .52, angelsVol: .55, ambVol: .32, battleVol: .45, stormVol: .38 };
  private musicMode: 'normal' | 'intro' | 'hymn' | 'angels' = 'normal';
  private battleOn = false; private battleNode: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private stormOn = false; private stormNode: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private bgNodes: AudioBufferSourceNode[] = []; private voices = 0; private queue: Array<{ at: number; voice: number; pos?: [number, number] }> = [];
  private gen: Promise<void> | null = null; private unlockBound = () => this.unlock();
  private pendingLoops = new Set<BgLoop>(); private loopsBuilt: BgLoop[] = [];

  constructor() {
    const AC = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
    if (!AC) { this.state = 'unsupported'; return; }
    try { const saved = localStorage.getItem('booty.sound'); if (saved === '0' || saved === '1' || saved === '2') this.mode = Number(saved) as SoundMode; } catch { /* no storage */ }
    try {
      const raw = localStorage.getItem('booty.vol'), v = raw ? JSON.parse(raw) as Record<string, unknown> : null;
      if (v && typeof v === 'object') for (const k of VOL_KEYS) { const x = v[k]; if (typeof x === 'number' && Number.isFinite(x)) this.volumes[k] = clamp(x, 0, 1); }
    } catch { /* no storage */ }
    for (const ev of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(ev, this.unlockBound, { passive: true });
  }

  /** Set one or more volume buses (0..1). Ramps in at once and is remembered in localStorage. */
  setVolumes(v: Partial<Volumes>) {
    for (const k of VOL_KEYS) { const x = v[k]; if (typeof x === 'number' && Number.isFinite(x)) this.volumes[k] = clamp(x, 0, 1); }
    try { localStorage.setItem('booty.vol', JSON.stringify(this.volumes)); } catch { /* ignore */ }
    const c = this.ctx; if (!c || !this.master || !this.fxBus || !this.bgBus) return;
    const t = c.currentTime, ramp = (g: GainNode, val: number) => { try { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(val, t, .02); } catch { g.gain.value = val; } };
    ramp(this.master, this.volumes.master); ramp(this.bgBus, this.volumes.music); ramp(this.fxBus, this.volumes.sfx);
  }

  get bgPlaying(): number { return this.bgNodes.length; }
  get hymnOn(): boolean { return this.musicMode === 'hymn'; }
  get introOn(): boolean { return this.musicMode === 'intro'; }
  get angelsOn(): boolean { return this.musicMode === 'angels'; }
  private setMode(m: 'normal' | 'intro' | 'hymn' | 'angels') { if (this.musicMode === m) return; this.musicMode = m; this.applyBackground(); }
  /** Switch the background music to the Gothic hymn while that cut scene plays (and back afterwards). */
  setHymn(on: boolean) { if (on) this.setMode('hymn'); else if (this.musicMode === 'hymn') this.setMode('normal'); }
  /** Switch the background music to the Angels' Song while that cut scene plays. */
  setAngels(on: boolean) { if (on) this.setMode('angels'); else if (this.musicMode === 'angels') this.setMode('normal'); }
  /** Play the New Year intro tune on the start/lobby screens. */
  setIntro(on: boolean) { if (on) this.setMode('intro'); else if (this.musicMode === 'intro') this.setMode('normal'); }
  /** Battle music layer (war drums + low horn) for fights: fades in over the match music, fades out afterwards. */
  setBattle(on: boolean) {
    const want = !!on; if (want === this.battleOn) return;
    this.battleOn = want;
    if (!want) { this.stopBattle(true); return; }
    if (this.musicMode !== 'normal') { this.musicMode = 'normal'; this.applyBackground(); return; }
    if (this.ctx && this.bgBus && this.mode === 0) {
      if (this.bg.battle) this.startBattle(1.2); else if (this.bg.music) this.ensureLoop('battle');
    }
    // else: muted / effects-only - applyBackground() picks the battle state up later
  }
  private startBattle(fade: number) {
    const c = this.ctx; if (!c || !this.bgBus || !this.bg.battle || this.battleNode) return;
    const src = c.createBufferSource(), g = c.createGain(), t = c.currentTime;
    src.buffer = this.bg.battle; src.loop = true;
    if (fade > 0) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(this.bg.battleVol, t + fade); } else g.gain.value = this.bg.battleVol;
    src.connect(g); g.connect(this.bgBus);
    src.onended = () => { try { src.disconnect(); g.disconnect(); } catch { /* done */ } };
    src.start(); this.battleNode = { src, gain: g };
  }
  private stopBattle(fade: boolean) {
    const b = this.battleNode; if (!b || !this.ctx) return; this.battleNode = null;
    try {
      const t = this.ctx.currentTime, g = b.gain.gain;
      if (fade) { g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t + 1.5); b.src.stop(t + 1.6); }
      else b.src.stop();
    } catch { /* already stopped */ }
  }
  /** Storm ambience layer (rain, wind, rumble) for stormy weather: fades in over the background, fades out afterwards.
   *  Only sounds in normal music mode with sound mode 0; applyBackground() restores it after mode switches. */
  setStorm(on: boolean) {
    const want = !!on; if (want === this.stormOn) return;
    this.stormOn = want;
    if (!want) { this.stopStorm(true); return; }
    if (this.musicMode === 'normal' && this.ctx && this.bgBus && this.mode === 0) {
      if (this.bg.storm) this.startStorm(1.2); else if (this.bg.music) this.ensureLoop('storm');
    }
  }
  private startStorm(fade: number) {
    const c = this.ctx; if (!c || !this.bgBus || !this.bg.storm || this.stormNode) return;
    const src = c.createBufferSource(), g = c.createGain(), t = c.currentTime;
    src.buffer = this.bg.storm; src.loop = true;
    if (fade > 0) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(this.bg.stormVol, t + fade); } else g.gain.value = this.bg.stormVol;
    src.connect(g); g.connect(this.bgBus);
    src.onended = () => { try { src.disconnect(); g.disconnect(); } catch { /* done */ } };
    src.start(); this.stormNode = { src, gain: g };
  }
  private stopStorm(fade: boolean) {
    const b = this.stormNode; if (!b || !this.ctx) return; this.stormNode = null;
    try {
      const t = this.ctx.currentTime, g = b.gain.gain;
      if (fade) { g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t + 1.2); b.src.stop(t + 1.3); }
      else b.src.stop();
    } catch { /* already stopped */ }
  }
  get activeVoices(): number { return this.voices; }

  /** Called from a user gesture. Creates the audio context and starts building the sounds. */
  unlock() {
    if (this.state === 'unsupported') return;
    try {
      if (!this.ctx) {
        const AC = (window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext);
        this.ctx = new AC({ latencyHint: 'interactive' });
        this.master = this.ctx.createGain(); this.fxBus = this.ctx.createGain(); this.bgBus = this.ctx.createGain();
        this.fxBus.connect(this.master); this.bgBus.connect(this.master);
        this.master.gain.value = this.volumes.master; this.bgBus.gain.value = this.volumes.music; this.fxBus.gain.value = this.volumes.sfx;
        this.master.connect(limiter(this.ctx)).connect(this.ctx.destination);
      }
      void this.ctx.resume().then(() => {
        if (this.ctx?.state === 'running') { this.state = 'running'; for (const ev of ['pointerdown', 'keydown', 'touchend']) window.removeEventListener(ev, this.unlockBound); if (!this.gen) this.gen = this.build(); }
      }).catch(e => { this.lastError = String(e); });
      // some browsers (older iOS) need a silent tick played inside the gesture to really unlock output
      const b = this.ctx.createBuffer(1, 1, RATE), s = this.ctx.createBufferSource(); s.buffer = b; s.connect(this.ctx.destination); s.start(0);
    } catch (e) { this.lastError = String(e); }
  }

  private async tick() { await new Promise<void>(r => setTimeout(r, 0)); }
  private toBuf(data: Float32Array): AudioBuffer { const b = this.ctx!.createBuffer(1, data.length, RATE); b.copyToChannel(data as Float32Array<ArrayBuffer>, 0); return b; }
  private toStereo(s: Stereo): AudioBuffer { const b = this.ctx!.createBuffer(2, s.l.length, RATE); b.copyToChannel(s.l as Float32Array<ArrayBuffer>, 0); b.copyToChannel(s.r as Float32Array<ArrayBuffer>, 1); return b; }

  /** Effects only: they are small (~0.4 s) and needed by every tap. Background loops are built lazily on demand. */
  private async build() {
    try {
      const fx: Map<string, Clip> = synthEffects(); await this.tick();
      for (const [name, c] of fx) { this.buffers.set(name, { buf: this.toBuf(c.data), vol: c.vol }); this.generated++; }
      this.ready = true;
      this.applyBackground();
    } catch (e) { this.lastError = String(e); }
  }

  private synthLoop(name: BgLoop): Stereo {
    switch (name) {
      case 'amb': return synthAmbience();
      case 'music': return synthMusic();
      case 'intro': return synthIntro();
      case 'hymn': return synthHymn();
      case 'angels': return synthAngels();
      case 'battle': return synthBattle();
      default: return synthStorm();
    }
  }

  /** Build one background loop the first time it is actually needed (never build music the player never hears). */
  private ensureLoop(name: BgLoop) {
    if (!this.ctx || this.pendingLoops.has(name) || this.loopsBuilt.includes(name)) return;
    this.pendingLoops.add(name);
    const run = () => {
      if (!this.ctx) { this.pendingLoops.delete(name); return; }
      try {
        this.bg[name] = this.toStereo(this.synthLoop(name));
        this.loopsBuilt.push(name);
        this.pendingLoops.delete(name);
        this.applyBackground();
      } catch (e) { this.lastError = String(e); this.pendingLoops.delete(name); }
    };
    // wait one turn so the current frame (input, menu draw) paints before a big synthesis blocks the thread
    setTimeout(run, 0);
  }

  private applyBackground() {
    if (!this.ctx || !this.bgBus) return;
    this.stopBattle(false); this.stopStorm(false);
    for (const n of this.bgNodes) { try { n.stop(); } catch { /* already stopped */ } } this.bgNodes = [];
    if (this.mode !== 0) return;
    const start = (buf: AudioBuffer | undefined, vol: number) => {
      if (!buf) return; const src = this.ctx!.createBufferSource(), g = this.ctx!.createGain(); src.buffer = buf; src.loop = true; g.gain.value = vol;
      src.connect(g); g.connect(this.bgBus!); src.start(); this.bgNodes.push(src);
    };
    if (this.musicMode === 'angels') { if (this.bg.angels) start(this.bg.angels, this.bg.angelsVol); else this.ensureLoop('angels'); }
    else if (this.musicMode === 'hymn') { if (this.bg.hymn) start(this.bg.hymn, this.bg.hymnVol); else this.ensureLoop('hymn'); }
    else if (this.musicMode === 'intro') { if (this.bg.intro) start(this.bg.intro, this.bg.introVol); else this.ensureLoop('intro'); }
    else {
      if (this.bg.amb) start(this.bg.amb, this.bg.ambVol); else this.ensureLoop('amb');
      if (this.bg.music) start(this.bg.music, this.bg.musicVol); else this.ensureLoop('music');
      if (this.battleOn) { if (this.bg.battle) this.startBattle(1.2); else this.ensureLoop('battle'); }
      if (this.stormOn) { if (this.bg.storm) this.startStorm(1.2); else this.ensureLoop('storm'); }
    }
  }

  /** Cycle music+effects -> effects only -> muted. Returns the message to show. */
  cycle(): string {
    this.mode = ((this.mode + 1) % 3) as SoundMode;
    try { localStorage.setItem('booty.sound', String(this.mode)); } catch { /* ignore */ }
    this.applyBackground(); return MODE_NAMES[this.mode]!;
  }

  /** Play a named effect. vol 0..1, pan -1 (left) .. 1 (right). Quietly does nothing while locked or muted. */
  play(name: string, vol = 1, pan = 0) {
    if (this.state !== 'running' || this.mode === 2 || !this.ctx || !this.fxBus) return;
    const e = this.buffers.get(name); if (!e) return;
    if (this.voices > 28) return;                                  // never let a big battle pile up hundreds of sounds
    const src = this.ctx.createBufferSource(), g = this.ctx.createGain(); src.buffer = e.buf; g.gain.value = clamp(vol, 0, 1) * e.vol * 2.2;
    let tail: AudioNode = g;
    if (typeof this.ctx.createStereoPanner === 'function') { const p = this.ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); g.connect(p); tail = p; }
    src.connect(g); tail.connect(this.fxBus); this.voices++; this.plays++;
    src.onended = () => { this.voices--; try { src.disconnect(); g.disconnect(); } catch { /* done */ } };
    src.start();
  }

  /** Self-test used by the browser tests: mixes a few effects offline and reports loudness. */
  async renderTest(): Promise<{ rms: number; peak: number; secs: number }> {
    const OC = (window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext);
    const oc = new OC(2, RATE * 3, RATE), g = oc.createGain(); g.gain.value = .9; g.connect(limiter(oc)).connect(oc.destination);
    const at: Array<[string, number]> = [['boom', 0], ['hit', .5], ['coin', 1], ['capture', 1.4], ['splash', 2]];
    for (const [n, t] of at) { const e = this.buffers.get(n); if (!e) continue; const src = oc.createBufferSource(), gg = oc.createGain(); src.buffer = e.buf; gg.gain.value = e.vol * 2.2; src.connect(gg); gg.connect(g); src.start(t); }
    const out = await oc.startRendering(), d = out.getChannelData(0); let sum = 0, pk = 0;
    for (let i = 0; i < d.length; i++) { const v = d[i]!; sum += v * v; pk = Math.max(pk, Math.abs(v)); }
    return { rms: Math.sqrt(sum / d.length), peak: pk, secs: out.duration };
  }

  /** A captain "talking": a short run of blips at that captain's pitch, one per three letters of the line. */
  babble(text: string, voice: number, vol = .7, pan = 0) {
    const n = clamp(Math.trunc(text.length / 3), 4, 14), v = clamp(Math.trunc(voice), 0, 11);
    for (let i = 0; i < n; i++) this.queue.push({ at: performance.now() + i * 75 + Math.random() * 20, voice: clamp(v + Math.floor(Math.random() * 4) - 1, 0, 11), pos: [vol, pan] });
    if (this.queue.length > 60) this.queue.splice(0, this.queue.length - 60);
  }
  /** Call once per frame. */
  pump() {
    if (!this.queue.length) return; const now = performance.now(), keep: typeof this.queue = [];
    for (const q of this.queue) { if (now >= q.at) this.play('v' + q.voice, q.pos?.[0] ?? .7, q.pos?.[1] ?? 0); else keep.push(q); }
    this.queue = keep;
  }
}
