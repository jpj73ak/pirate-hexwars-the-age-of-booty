// World renderer: terrain, towns, ships, cannonballs, particles, floating text, fog and minimap. Draws a ClientWorld; never changes it.
import { FCOL, FDARK, HEX, K, NEUTRAL, SQ3, WORLD_H, WORLD_W, ammoInfo, clamp, hexCenter, hexPoly, mix, pixelToHex, rgb, type Hex, type RGB } from './core';
import { Camera } from './camera';
import type { ClientWorld, GiftView, ShipView, ShotView, StructView, TownView } from './world';
import { townMaxHp } from './world';
import { buildTerrain, type Terrain } from './art/terrain';
import { shipSprites } from './art/ship';
import { TOWN_KK, townSprite } from './art/town';
import { STRUCT_KK, structSprite } from './art/structs';
import { portrait } from './art/portrait';
import { drawFireworks, drawSnow, giftBox } from './art/festive';
import { skull, softCircle } from './art/helpers';
import { FogPainter } from './fogpaint';
import { MiniMap, classGlyph } from './minimap';
import { circle, css, ellipse, line, rect, type Ctx } from './draw';
import type { GameEvent } from './protocol';

interface Particle { kind: string; x: number; y: number; h: number; vx: number; vy: number; vh: number; life: number; max: number; r: number; col: RGB; rot: number; vr: number }
interface Floaty { x: number; y: number; life: number; text: string; col: RGB; small: boolean }
const GIFT_DOT: Record<string, RGB> = { gold: [255, 215, 90], wood: [250, 236, 180], upgrade: [110, 170, 255], festive: [255, 130, 210] };
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const hsh = (n: number) => { const s = Math.sin(n * 127.1 + 31.7) * 43758.5453; return s - Math.floor(s); };   // deterministic 0..1 hash for world-anchored fx

export class Renderer {
  readonly cam = new Camera(); readonly mini = new MiniMap();
  readonly terrain: Terrain; readonly fog = new FogPainter(); private terrainScale: number;
  particles: Particle[] = []; floaties: Floaty[] = [];
  time = 0; showGrid = false; drawMs = 0; compact = false; reduceMotion = false;
  highContrast = false;                                           // accessibility: bolder outlines + ship-class glyphs (set by the HUD / pause menu)
  private ctx: Ctx;
  private emaMs = 16; private lowQ = false;                       // adaptive quality: smoothed frame cost, lowered effects when slow
  private shAmp = 0; private shT = 0; private shDur = .38; private shX = 0; private shY = 0;
  private pings: Array<{ x: number; y: number; col: RGB; t: number }> = [];
  private heel = new Map<number, { h: number; k: number }>();    // per-ship heading memory -> roll into turns
  private capT = new Map<number, number>();                      // capture celebration pulse per town id
  private lightnings: Array<{ x: number; y: number; t: number; s: number }> = [];   // 0.15: brief bolts (~.22 s)
  private vig: { h: number; g: CanvasGradient } | null = null;

  constructor(readonly canvas: HTMLCanvasElement, readonly w: ClientWorld) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    const lowMem = ((navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 4) < 3;
    this.terrainScale = lowMem ? 0.6 : 1;
    this.terrain = buildTerrain(w.cells, w.order, w.artSeed, this.terrainScale);
    const home = w.townAt([0, 0]);
    void home;
  }

  /** Free the per-match canvases. Safe to call once when the renderer is dropped (leave / reconnect). */
  dispose() {
    this.fog.dispose();
    this.terrain.art.width = 0; this.terrain.art.height = 0;
    this.terrain.mini.width = 0; this.terrain.mini.height = 0;
  }

  // ---- screen shake (draw-time offset only; the camera is never moved)
  /** pos: world point of the hit; hits far from the screen centre shake less. */
  addShake(amt: number, pos?: [number, number]) {
    if (this.reduceMotion || !(amt > 0)) return;
    let k = 1;
    if (pos) {
      const cam = this.cam, [sx, sy] = cam.w2s(pos);
      const d = Math.hypot(sx - cam.vw / 2, sy - cam.vh / 2) / Math.max(1, Math.hypot(cam.vw / 2, cam.vh / 2));
      k = clamp(1.05 - d * .85, .12, 1);
    }
    const a = clamp(amt * k, 0, 16), rest = this.shDur > 0 ? this.shAmp * this.shT / this.shDur : 0;
    this.shAmp = Math.min(20, Math.max(rest, a)); this.shT = this.shDur = .38;
  }

  /** Alert ping at a world point: pulsing ring above the fog plus an expanding ring on the minimap (~3 s). */
  ping(x: number, y: number, col: RGB) {
    this.pings.push({ x, y, col, t: 3 });
    if (this.pings.length > 12) this.pings.shift();
  }

  // ---- fog
  refreshFog() {
    const w = this.w, order = w.order;
    const vis: Hex[] = []; for (const i of w.vis) { const h = order[i]; if (h) vis.push(h); }
    const added: Hex[] = []; for (const i of w.fogAdd) { const h = order[i]; if (h) added.push(h); }
    w.fogAdd = []; w.fogDirty = false;
    this.fog.refresh(vis, [], added);
  }

  // ---- events from the server -> particles, floating text
  handleEvents(events: GameEvent[]) {
    for (const ev of events) {
      const pos = ev.pos ?? undefined; const k = ev.k;
      if (!pos) continue;
      if (k === 'floaty') this.floaties.push({ x: pos[0], y: pos[1], life: 1.4, text: String(ev['text']), col: (ev['col'] as RGB) ?? [255, 255, 255], small: !!ev['small'] });
      else if (k === 'spark') for (let i = 0; i < Number(ev['n'] ?? 8); i++) this.spark(pos, (ev['col'] as RGB) ?? [255, 220, 100]);
      else if (k === 'splash') this.splash(pos, ev['big'] !== false, typeof ev['ammo'] === 'string' ? ev['ammo'] : 'round');
      else if (k === 'impact') this.impact(pos, typeof ev['ammo'] === 'string' ? ev['ammo'] : 'round', ev['big'] === true);
      else if (k === 'muzzle') {
        const ammo = typeof ev['ammo'] === 'string' ? ev['ammo'] : 'round', fw = !!ev['firework'];
        this.muzzle(pos, ev['toward'] as [number, number] | undefined, ammo, fw);
        if (!fw) this.addShake(ammo === 'mortar' ? 2.5 : 1.2, pos);                 // recoil
      }
      else if (k === 'sunk') { this.splash(pos, true, 'round'); for (let i = 0; i < Number(ev['n'] ?? 20); i++) this.debris(pos); }
      else if (k === 'kraken') { const a = String(ev['a'] ?? ''); this.splash(pos, a !== 'grab', 'round'); if (a === 'grab') for (let i = 0; i < 12; i++) this.spark(pos, [150, 240, 180]); }
      else if (k === 'capture') {
        const c = FCOL[Number(ev['faction'])] ?? FCOL[NEUTRAL]!;
        for (let i = 0; i < 40; i++) this.spark(pos, c); for (let i = 0; i < 30; i++) this.debris(pos);
        this.add('burst', pos, 0, 0, 0, 0, 1.05, 72, c); this.add('burst', pos, 0, 0, 0, 0, .7, 46, mix(c, [255, 255, 255], .45));
        this.add('burst', pos, 0, 0, 0, 0, .95, 98, [255, 216, 96]);                // gold flash
        this.add('flash', pos, 0, 0, 10, 0, .5, 48, [255, 232, 140]);
        for (let i = 0; i < 18; i++) this.spark(pos, [255, 224, 120]);
        let best: TownView | undefined, bd = 90;                                    // flag pulse on the captured town
        for (const t of this.w.towns.values()) { const [cx, cy] = hexCenter(t.hex), d = Math.hypot(cx - pos[0], cy - pos[1]); if (d < bd) { bd = d; best = t; } }
        if (best) this.capT.set(best.id, 1.5);
      }
      else if (k === 'order') this.add('order', pos, 0, 0, 0, 0, .7, 0, (ev['col'] as RGB) ?? [255, 255, 160]);
      else if (k === 'mission_done') { this.add('order', pos, 0, 0, 0, 0, .7, 0, [255, 225, 120]); for (let i = 0; i < 26; i++) this.spark(pos, [255, 220, 100]); }
      else if (k === 'gift') { const c = FCOL[Number(ev['faction'])] ?? [255, 215, 90]; for (let i = 0; i < 26; i++) this.spark(pos, i % 3 ? c : [255, 225, 120]); this.add('order', pos, 0, 0, 0, 0, .7, 0, [255, 225, 140]); }
      else if (k === 'fireworks') for (let i = 0; i < Number(ev['n'] ?? 18); i++) this.spark(pos, [255, 246, 215]);
      else if (k === 'lightning') {
        this.lightnings.push({ x: pos[0], y: pos[1], t: .22, s: Math.random() * 97 });
        if (this.lightnings.length > 6) this.lightnings.shift();
        this.addShake(1.1, pos);
      }
      else if (k === 'shake') this.addShake(Number(ev['amt'] ?? 8), pos);
    }
    if (this.particles.length > 900) this.particles.splice(0, this.particles.length - 900);
  }
  private add(kind: string, p: readonly [number, number], vx: number, vy: number, h: number, vh: number, life: number, r: number, col: RGB, rot = 0, vr = 0) {
    this.particles.push({ kind, x: p[0], y: p[1], h, vx, vy, vh, life, max: life, r, col, rot, vr });
  }
  splash(p: [number, number], big: boolean, ammo = 'round') {
    const mortar = ammo === 'mortar', smallK = ammo === 'grape' ? .75 : 1;
    this.add('ring', p, 0, 0, 0, 0, mortar ? .9 : .7, (big ? 26 : 18) * smallK, [255, 255, 255]);
    const n = mortar ? (big ? 16 : 11) : ammo === 'grape' ? 5 : (big ? 12 : 7);
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.3, s = rnd(15, 55) * (mortar ? 1.3 : 1); this.add('drop', p, Math.cos(a) * s, Math.sin(a) * s * .5, 0, rnd(60, 130) * (mortar ? 1.15 : 1), .7, rnd(1.5, 3), [220, 245, 255]); }
    if (ammo === 'chain') for (let i = 0; i < 3; i++) { const a = Math.random() * 6.3, s = rnd(10, 34); this.add('drop', p, Math.cos(a) * s, Math.sin(a) * s * .5, 0, rnd(40, 90), .6, rnd(1.4, 2.2), [186, 196, 212]); }
  }
  impact(p: [number, number], ammo = 'round', big = false) {
    const lowQ = this.lowQ;
    if (ammo === 'chain') {                                     // slashed rigging: pale sail shreds + light splinters
      this.splash(p, false, 'chain'); this.add('flash', p, 0, 0, 6, 0, .16, 9, [235, 244, 255]);
      for (let i = 0; i < (lowQ ? 5 : 11); i++) { const a = Math.random() * 6.3, s = rnd(24, 86); this.add('shred', p, Math.cos(a) * s, Math.sin(a) * s * .6, 8, rnd(30, 100), rnd(.55, 1.05), rnd(2.6, 4.6), i % 3 ? [240, 238, 228] : [206, 202, 186], a, rnd(-10, 10)); }
      for (let i = 0; i < 4; i++) { const a = Math.random() * 6.3, s = rnd(20, 70); this.add('wood', p, Math.cos(a) * s, Math.sin(a) * s * .6, 5, rnd(40, 100), rnd(.4, .9), rnd(3, 5.2), [150, 120, 84], a, rnd(-9, 9)); }
      return;
    }
    if (ammo === 'grape' && !big) {                             // hail of small balls across the 1-hex splash zone
      this.add('flash', p, 0, 0, 6, 0, .15, 11, [255, 222, 164]);
      for (let i = 0; i < (lowQ ? 3 : 5); i++) {
        const o: [number, number] = [p[0] + rnd(-HEX * .8, HEX * .8), p[1] + rnd(-HEX * .5, HEX * .5)];
        this.splash(o, false, 'grape');
        for (let j = 0; j < 2; j++) { const a = Math.random() * 6.3, s = rnd(20, 60); this.add('spark', o, Math.cos(a) * s, Math.sin(a) * s * .5, 8, rnd(30, 80), rnd(.3, .55), 2, [255, 196, 110]); }
      }
      for (let i = 0; i < 9; i++) { const a = Math.random() * 6.3, s = rnd(30, 110); this.add('pellet', p, Math.cos(a) * s, Math.sin(a) * s * .6, 8, rnd(40, 100), rnd(.35, .6), rnd(1.4, 2.3), [255, 180, 90]); }
      return;
    }
    if (ammo === 'mortar' || big) {                             // heavy shell: shockwave, fireball, smoke column, debris, scorch decal
      const m = ammo === 'mortar';
      this.splash(p, true, m ? 'mortar' : 'round');
      this.add('shock', p, 0, 0, 0, 0, .55, m ? 86 : 58, m ? [255, 210, 130] : [222, 240, 255]);
      this.add('flash', p, 0, 0, 8, 0, .3, m ? 30 : 18, [255, 255, 255]);
      for (let i = 0; i < (m ? 16 : 8); i++) { const a = Math.random() * 6.3, s = rnd(20, 120); this.add('fire', p, Math.cos(a) * s, Math.sin(a) * s * .6, 4, rnd(40, 110), rnd(.35, .8), rnd(4, 9), [255, 190, 60]); }
      if (!lowQ) for (let i = 0; i < (m ? 9 : 4); i++) this.add('smoke', [p[0] + rnd(-14, 14), p[1] + rnd(-10, 6)], rnd(-10, 10), rnd(-16, -2), rnd(4, 18), rnd(14, 34), rnd(.8, 1.5), rnd(12, 22), [52, 50, 54]);
      for (let i = 0; i < (m ? 14 : 6); i++) this.debris(p);
      this.add('scorch', p, 0, 0, 0, 0, 1.5, m ? 46 : 32, [6, 14, 26]);
      return;
    }
    // round shot: flash + sparks + wood splinters
    this.splash(p, false, 'round'); this.add('flash', p, 0, 0, 6, 0, .2, 14, [255, 255, 255]);
    for (let i = 0; i < (lowQ ? 5 : 10); i++) { const a = Math.random() * 6.3, s = rnd(20, 100); this.add('fire', p, Math.cos(a) * s, Math.sin(a) * s * .6, 6, rnd(40, 100), rnd(.3, .65), rnd(3, 6), [255, 200, 60]); }
    for (let i = 0; i < (lowQ ? 3 : 6); i++) { const a = Math.random() * 6.3, s = rnd(30, 110); this.add('wood', p, Math.cos(a) * s, Math.sin(a) * s * .6, 6, rnd(50, 130), rnd(.5, 1), rnd(3, 6.5), i % 2 ? [150, 104, 60] : [176, 132, 84], a, rnd(-11, 11)); }
    if (!lowQ) for (let i = 0; i < 3; i++) this.add('smoke', p, rnd(-14, 14), rnd(-10, 4), 8, 0, rnd(.6, 1), 6, [80, 80, 85]);
  }
  muzzle(p: [number, number], toward?: [number, number], ammo = 'round', firework = false) {
    const a = toward ? Math.atan2(toward[1] - p[1], toward[0] - p[0]) : 0, cs = Math.cos(a), sn = Math.sin(a);
    if (firework) {
      this.add('flash', p, 0, 0, 6, 0, .12, 9, [255, 255, 255]);
      for (let i = 0; i < 4; i++) { const s = rnd(10, 34); this.add('smoke', p, cs * s + rnd(-8, 8), sn * s + rnd(-8, 8), 6, 0, rnd(.6, 1), 6, [235, 226, 222]); }
      return;
    }
    const lowQ = this.lowQ;
    if (ammo === 'chain') {                                     // quick grey puff + thin streak
      this.add('flash', p, 0, 0, 6, 0, .1, 6, [235, 242, 255]);
      for (let i = 0; i < 3; i++) { const s = rnd(8, 28), d = a + rnd(-.2, .2); this.add('smoke', p, Math.cos(d) * s, Math.sin(d) * s * .8, 6, 0, rnd(.35, .6), 5, [176, 180, 188]); }
      this.add('streak', p, cs * 70, sn * 70, 6, 0, .15, 30, [214, 224, 238], a);
      return;
    }
    if (ammo === 'grape') {                                     // fan of small tan/orange pellets
      this.add('flash', p, 0, 0, 6, 0, .12, 8, [255, 240, 200]);
      for (let i = 0; i < 14; i++) { const d = a + rnd(-.46, .46), s = rnd(30, 95); this.add('pellet', p, Math.cos(d) * s, Math.sin(d) * s * .7, 6, rnd(-10, 20), rnd(.18, .36), rnd(1.3, 2.3), i % 3 ? [255, 176, 84] : [238, 214, 160]); }
      if (!lowQ) for (let i = 0; i < 3; i++) { const d = a + rnd(-.35, .35), s = rnd(10, 30); this.add('smoke', p, Math.cos(d) * s, Math.sin(d) * s * .8, 6, 0, rnd(.5, .8), 5, [222, 214, 200]); }
      return;
    }
    if (ammo === 'mortar') {                                    // big dense dark-grey plume + bright flash
      this.add('flash', p, 0, 0, 8, 0, .24, 22, [255, 250, 220]);
      this.add('flash', p, 0, 0, 6, 0, .34, 13, [255, 170, 60]);
      for (let i = 0; i < (lowQ ? 5 : 14); i++) { const d = a + rnd(-.62, .62), s = rnd(16, 72); this.add('smoke', p, Math.cos(d) * s, Math.sin(d) * s * .8, 6, rnd(6, 20), rnd(1, 1.8), rnd(10, 19), [54, 52, 56]); }
      for (let i = 0; i < 5; i++) { const s = rnd(20, 80); this.add('ember', p, cs * s + rnd(-12, 12), sn * s + rnd(-12, 12), 6, rnd(30, 80), rnd(.3, .6), rnd(1.2, 2), [255, 180, 70]); }
      return;
    }
    // round shot: orange flash + white smoke jet along the muzzle direction
    this.add('flash', p, 0, 0, 6, 0, .14, 12, [255, 240, 190]);
    this.add('flash', p, 0, 0, 6, 0, .12, 7, [255, 210, 90]);
    for (let i = 0; i < (lowQ ? 4 : 7); i++) { const d = a + rnd(-.22, .22), s = rnd(18, 62); this.add('smoke', p, Math.cos(d) * s, Math.sin(d) * s * .8, 6, 0, rnd(.55, 1.05), rnd(6, 10), i % 2 ? [245, 245, 245] : [225, 230, 235]); }
  }
  debris(p: [number, number]) {
    const a = Math.random() * 6.3, s = rnd(20, 100);
    this.add('wood', p, Math.cos(a) * s, Math.sin(a) * s * .6, 4, rnd(40, 120), rnd(.6, 1.3), rnd(4, 8), [110, 76, 44], a, rnd(-12, 12));
    this.add('fire', p, Math.cos(a) * s * .3, Math.sin(a) * s * .2, 4, 30, rnd(.4, .9), rnd(4, 8), [255, 160, 50]);
  }
  spark(p: [number, number], col: RGB) { const a = Math.random() * 6.3, s = rnd(20, 70); this.add('spark', p, Math.cos(a) * s, Math.sin(a) * s * .5, 10, rnd(40, 110), rnd(.5, 1), 2.2, col); }

  update(dt: number) {
    this.time += dt;
    if (this.reduceMotion || this.shT <= 0) { this.shT = 0; this.shAmp = 0; this.shX = 0; this.shY = 0; }
    else {
      this.shT = Math.max(0, this.shT - dt);
      const k = this.shT / this.shDur, a = this.shAmp * k * k, t = this.time;
      this.shX = Math.sin(t * 47.3) * a * .6; this.shY = Math.cos(t * 54.7) * a * .45;
      if (this.shT <= 0) { this.shAmp = 0; this.shX = 0; this.shY = 0; }
    }
    for (const p of this.pings) p.t -= dt;
    if (this.pings.length) this.pings = this.pings.filter(p => p.t > 0);
    for (const l of this.lightnings) l.t -= dt;
    if (this.lightnings.length) this.lightnings = this.lightnings.filter(l => l.t > 0);
    for (const [id, v] of this.capT) { if (v - dt <= 0) this.capT.delete(id); else this.capT.set(id, v - dt); }
    for (const p of this.particles) {
      p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      if (p.kind === 'drop' || p.kind === 'wood' || p.kind === 'spark' || p.kind === 'pellet') { p.vh -= 260 * dt; p.h += p.vh * dt; }
      else if (p.kind === 'ember') { p.vh -= 200 * dt; p.h += p.vh * dt; if (p.h <= 0) p.life = 0; }
      else if (p.kind === 'shred') { p.vh -= 130 * dt; p.h += p.vh * dt; if (p.h < 0) { p.h = 0; p.vh = 0; p.life = Math.min(p.life, .18); } }
      else if (p.kind === 'bubble') p.h += 10 * dt;
      else if (p.kind === 'smoke') { p.vx *= .96; p.vy *= .96; p.h += 8 * dt; }
    }
    this.particles = this.particles.filter(p => p.life > 0);
    for (const f of this.floaties) { f.life -= dt; f.y -= 28 * dt; }
    this.floaties = this.floaties.filter(f => f.life > 0);
    // roll into turns: smoothed heading rate per ship
    const rmK = this.reduceMotion ? .3 : 1;
    for (const s of this.w.ships.values()) {
      const st = this.heel.get(s.id); let target = 0;
      if (st && s.alive) { const d = Math.atan2(Math.sin(s.heading - st.h), Math.cos(s.heading - st.h)); target = clamp(d / Math.max(dt, .001) * .16 * s.speed, -.3, .3); }
      const cur = st ? st.k : 0, nk = cur + (target - cur) * (1 - Math.exp(-dt * 9));
      this.heel.set(s.id, { h: s.heading, k: (s.alive ? nk : cur) * rmK });
    }
    if (this.heel.size > 80) for (const id of this.heel.keys()) if (!this.w.ships.has(id)) this.heel.delete(id);
    // cosmetic smoke from badly damaged ships, wakes, town fires and cannonball trails
    const lowQ = this.lowQ;
    for (const s of this.w.ships.values()) {
      if (s.alive && s.moving && !lowQ) {
        const c = Math.cos(s.heading), sn = Math.sin(s.heading);
        if (Math.random() < dt * 14) this.add('foam', [s.x - c * 20 + rnd(-3, 3), s.y - sn * 20 + rnd(-2, 2)], -c * rnd(4, 12), -sn * rnd(4, 12) * .6, 0, 0, rnd(.4, .75), rnd(2.4, 4.4), [228, 248, 255]);
        if (Math.random() < dt * 6) { const side = Math.random() < .5 ? -1 : 1; this.add('foam', [s.x + c * 15 - sn * side * 5, s.y + sn * 15 + c * side * 5], -sn * side * rnd(8, 18), c * side * rnd(6, 14), 0, 0, rnd(.22, .4), rnd(1.5, 2.6), [244, 253, 255]); }
      }
      if (s.alive && s.hp < s.maxHp * .35 && Math.random() < dt * 7) this.add('smoke', [s.x + rnd(-8, 8), s.y + rnd(-5, 5)], 6, -4, 10, 0, 1.1, 5, [60, 60, 64]);
      if (s.alive && s.hp < s.maxHp * .15) {                     // burning wreck of a ship: embers + small flames
        if (Math.random() < dt * 9) this.add('ember', [s.x + rnd(-8, 8), s.y + rnd(-5, 5)], rnd(-14, 14), rnd(-10, 4), 10, rnd(40, 90), rnd(.35, .7), rnd(1.2, 2.4), [255, 170, 60]);
        if (!lowQ && Math.random() < dt * 6) this.add('fire', [s.x + rnd(-7, 7), s.y + rnd(-5, 5)], rnd(-8, 8), rnd(-8, 2), 10, rnd(20, 50), rnd(.3, .55), rnd(3, 5.5), [255, 190, 70]);
      }
      if (s.alive && s.chill > 0 && !lowQ && Math.random() < dt * 5) this.spark([s.x + rnd(-14, 14), s.y + rnd(-10, 10)], [150, 226, 255]);
      if (!s.alive && s.sinkT > 0 && Math.random() < dt * 14) this.add('bubble', [s.x + rnd(-14, 14), s.y + rnd(-8, 8)], 0, 0, 0, 0, .9, rnd(2, 4), [255, 255, 255]);
    }
    for (const tw of this.w.towns.values()) {
      if (!tw.visible) continue;
      const [cx, cy] = hexCenter(tw.hex), fr = clamp(tw.hp / townMaxHp(tw), 0, 1);
      if (!lowQ && (tw.flash > 0 || fr < .5) && Math.random() < dt * (fr < .25 ? 34 : fr < .5 ? 18 : 28)) this.add('smoke', [cx + rnd(-20, 20), cy + rnd(-14, 8)], rnd(-9, 9), rnd(-14, -2), 12, 0, rnd(.7, 1.2), rnd(5, 8), [72, 68, 70]);
      if (fr < .25 && Math.random() < dt * 26) {
        this.add('fire', [cx + rnd(-16, 16), cy + rnd(-10, 6)], rnd(-25, 25), rnd(-30, -8), 10, rnd(30, 70), rnd(.3, .55), rnd(2.5, 4.5), [255, 190, 70]);
        if (Math.random() < .4) this.add('ember', [cx + rnd(-14, 14), cy + rnd(-10, 6)], rnd(-18, 18), rnd(-24, -6), 12, rnd(40, 80), rnd(.5, .9), rnd(1.2, 2.2), [255, 180, 70]);
      }
    }
    for (const sh of this.w.shots) {
      const am = sh.ammo ?? 'round', p = am === 'mortar' ? (lowQ ? .35 : .85) : lowQ ? .18 : am === 'chain' ? .28 : .45;
      if (Math.random() >= p) continue;
      const [x, y, h] = this.w.shotPos(sh);
      if (am === 'mortar') this.add('smoke', [x + rnd(-2, 2), y], 0, 0, h, 0, rnd(.5, .85), rnd(6, 10), [58, 56, 60]);
      else if (am === 'chain') this.add('smoke', [x, y], 0, 0, h, 0, .35, 2.5, [190, 196, 206]);
      else if (am === 'grape') { if (Math.random() < .45) this.add('smoke', [x + rnd(-4, 4), y + rnd(-2, 2)], 0, 0, h, 0, .3, 2, [212, 212, 216]); }
      else this.add('smoke', [x, y], 0, 0, h, 0, .4, 3, [200, 200, 205]);
    }
    const cap = lowQ ? 450 : 900; if (this.particles.length > cap) this.particles.splice(0, this.particles.length - cap);
  }

  // ---- drawing
  draw(sel: ReadonlySet<number>, dpr: number) {
    const t0 = performance.now();
    const ctx = this.ctx as CanvasRenderingContext2D, cam = this.cam, z = cam.z, w = this.w;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const vw = cam.vw, vh = cam.vh, lowQ = this.lowQ;
    ctx.fillStyle = '#0e3c6e'; ctx.fillRect(0, 0, vw, vh);
    const shake = this.shX !== 0 || this.shY !== 0;
    if (shake) { ctx.save(); ctx.translate(this.shX, this.shY); }
    // terrain (only the part on screen)
    const sc = this.terrainScale;
    const sx0 = Math.max(0, cam.x), sy0 = Math.max(0, cam.y), sx1 = Math.min(WORLD_W, cam.x + vw / z), sy1 = Math.min(WORLD_H, cam.y + vh / z);
    if (sx1 > sx0 && sy1 > sy0) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.terrain.art as CanvasImageSource, sx0 * sc, sy0 * sc, (sx1 - sx0) * sc, (sy1 - sy0) * sc, (sx0 - cam.x) * z, (sy0 - cam.y) * z, (sx1 - sx0) * z, (sy1 - sy0) * z);
    }
    // gentle drifting light bands and sparse world-anchored glints over the sea
    const span = vh / z;
    ctx.fillStyle = 'rgba(190,235,245,0.045)';
    for (let i = 0; i < (lowQ ? 2 : 4); i++) {
      const by = ((((i * 173.7 + this.time * (6 + i * 1.3) - cam.y) % (span + 60)) + span + 60) % (span + 60)) - 30;
      ctx.fillRect(0, by * z, vw, Math.max(4, 9 * z));
    }
    const G = 170, gx0 = Math.floor(cam.x / G), gx1 = Math.floor((cam.x + vw / z) / G), gy0 = Math.floor(cam.y / G), gy1 = Math.floor((cam.y + vh / z) / G);
    ctx.strokeStyle = 'rgba(225,250,255,0.55)'; ctx.lineWidth = 1; ctx.beginPath();
    let gl = 0;
    for (let gy = gy0; gy <= gy1 && gl < 30; gy++) for (let gx = gx0; gx <= gx1; gx++) {
      if (lowQ && ((gx + gy) & 1)) continue;
      const h1 = Math.sin(gx * 127.1 + gy * 311.7) * 43758.5453, a = h1 - Math.floor(h1);
      const h2 = Math.sin(gx * 269.5 + gy * 183.3) * 43758.5453, b = h2 - Math.floor(h2);
      const ph = Math.sin(this.time * 1.9 + (gx * 13 + gy * 7) * 1.3); if (ph <= .55) continue;
      const wx = (gx + a) * G + Math.sin(this.time * .5 + gy) * 14, wy = (gy + b) * G;
      if (w.kind(pixelToHex([wx, wy])) !== 'sea') continue;
      const [px, py] = cam.w2s([wx, wy]), ww = (4 + 6 * ph) * z;
      ctx.moveTo(px - ww, py); ctx.lineTo(px + ww, py);
      if (++gl >= 30) break;
    }
    ctx.stroke();
    // shimmering water
    ctx.strokeStyle = 'rgb(190,235,245)'; ctx.lineWidth = 1; ctx.beginPath();
    for (const [x, y, ph] of this.terrain.sparkles) {
      if (x < cam.x - 10 || x > cam.x + vw / z || y < cam.y - 10 || y > cam.y + vh / z) continue;
      const v = Math.sin(this.time * 1.6 + ph); if (v <= .55) continue;
      const [px, py] = cam.w2s([x, y]), ww = (4 + 4 * v) * z; ctx.moveTo(px - ww, py); ctx.lineTo(px + ww, py);
    }
    ctx.stroke();
    // drifting cloud shadows (world-anchored, slow) — skipped when the frame budget is tight
    if (!lowQ) {
      ctx.fillStyle = 'rgba(5,18,40,0.085)';
      for (let i = 0; i < 4; i++) {
        const rx = 230 + i * 45, ry = rx * .5, wx = ((i * 1310 + this.time * (6 + i * 1.7)) % (WORLD_W + 1000)) - 500, wy = ((i * 733 + 120) % WORLD_H) + Math.sin(this.time * .05 + i) * 40;
        if (wx + rx < cam.x || wx - rx > cam.x + vw / z || wy + ry < cam.y || wy - ry > cam.y + vh / z) continue;
        const [px, py] = cam.w2s([wx, wy]);
        ctx.beginPath(); ctx.ellipse(px, py, rx * z, ry * z, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(px + rx * z * .55, py + ry * z * .25, rx * z * .6, ry * z * .68, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
    // wind: streaks drifting along the trade wind when enabled, else occasional thin diagonal streaks on open sea
    if (w.wind !== null) this.drawWind(ctx);
    else if (!lowQ) {
      const W2 = 230, wx0 = Math.floor(cam.x / W2), wx1 = Math.floor((cam.x + vw / z) / W2), wy0 = Math.floor(cam.y / W2), wy1 = Math.floor((cam.y + vh / z) / W2);
      ctx.lineWidth = Math.max(1, 1.3 * z);
      let ws = 0;
      for (let gy = wy0; gy <= wy1 && ws < 10; gy++) for (let gx = wx0; gx <= wx1; gx++) {
        const h1 = Math.sin(gx * 91.7 + gy * 157.3) * 43758.5453, a = h1 - Math.floor(h1); if (a > .45) continue;
        const ph = (this.time * .22 + a) % 1; if (ph > .28) continue;
        const wx = (gx + a) * W2 + (ph - .14) * 130, wy = (gy + (h1 * 7.13 - Math.floor(h1 * 7.13))) * W2;
        if (w.kind(pixelToHex([wx, wy])) !== 'sea') continue;
        const [px, py] = cam.w2s([wx, wy]), len = (18 + 18 * a) * z, al = Math.sin(ph / .28 * Math.PI);
        ctx.strokeStyle = `rgba(235,250,255,${(.24 * al).toFixed(2)})`;
        ctx.beginPath(); ctx.moveTo(px - len * .5, py + len * .2); ctx.lineTo(px + len * .5, py - len * .2); ctx.stroke();
        if (++ws >= 10) break;
      }
    }
    if (this.showGrid) { ctx.strokeStyle = 'rgba(160,215,235,0.6)'; for (const h of w.order) { const c = hexCenter(h); if (c[0] < cam.x - HEX || c[0] > cam.x + vw / z + HEX || c[1] < cam.y - HEX || c[1] > cam.y + vh / z + HEX) continue; this.path(ctx, hexPoly(c)); ctx.stroke(); } }
    // wreck glints
    for (const h of w.wrecks) {
      if (w.looted.has(`${h[0]},${h[1]}`) || !w.isExplored(h)) continue;
      const [px, py] = cam.w2s(hexCenter(h)), k = .5 + .5 * Math.sin(this.time * 4 + h[0]);
      circle(ctx, [255, 225, 110], [px + 8 * z, py - 4 * z], Math.max(1, (2 + 2 * k) * z));
    }
    this.drawWhirls(ctx);
    this.drawKrakens(ctx);
    for (const t of w.towns.values()) this.drawTown(ctx, t);
    for (const s of w.structs.values()) this.drawStruct(ctx, s);
    for (const g of w.gifts) this.drawGift(ctx, g);
    this.drawMissions(ctx, false);
    const ships = [...w.ships.values()].sort((a, b) => a.y - b.y);
    this.drawConvoys(ctx);
    for (const s of ships) this.drawShip(ctx, s, sel.has(s.id));
    for (const s of w.shots) this.drawShot(ctx, s);
    // fog sits above the world, below effects that should stay visible only where we can see
    this.drawFog(ctx);
    this.drawMissions(ctx, true);
    this.drawOrders(ctx, sel, ships);
    this.drawPings(ctx);
    for (const p of this.particles) this.drawParticle(ctx, p);
    for (const f of this.floaties) this.drawFloaty(ctx, f);
    for (const s of ships) this.drawBubble(ctx, s);
    this.drawWeather(ctx);
    this.vignette(ctx, vw, vh);
    if (shake) ctx.restore();
    this.drawFlash(ctx, vw, vh);
    drawFireworks(ctx, cam.vw, cam.vh, this.time);
    drawSnow(ctx, cam.vw, cam.vh, this.time, lowQ ? 40 : 80);
    this.drawMinimap(ctx);
    const ms = performance.now() - t0;
    this.drawMs = ms; this.emaMs = this.emaMs * .9 + ms * .1;
    if (this.emaMs > 22) this.lowQ = true; else if (this.emaMs < 14) this.lowQ = false;
  }

  /** Soft dark edges top and bottom: deepens the sea and lifts the HUD text. Gradient cached per viewport height. */
  private vignette(ctx: CanvasRenderingContext2D, vw: number, vh: number) {
    if (!this.vig || this.vig.h !== vh) {
      const g = ctx.createLinearGradient(0, 0, 0, vh);
      g.addColorStop(0, 'rgba(3,14,34,0.30)'); g.addColorStop(.16, 'rgba(3,14,34,0.04)'); g.addColorStop(.84, 'rgba(3,14,34,0.04)'); g.addColorStop(1, 'rgba(3,14,34,0.32)');
      this.vig = { h: vh, g };
    }
    ctx.fillStyle = this.vig.g; ctx.fillRect(0, 0, vw, vh);
  }

  // ---- order visuals: ammo reach ring, dotted route, destination ring and attack/guard/quest goal reticle for selected own ships
  private drawOrders(ctx: CanvasRenderingContext2D, sel: ReadonlySet<number>, ships: ShipView[]) {
    const cam = this.cam, z = cam.z, t = this.time, hc = this.highContrast, lowQ = this.lowQ;
    const ringed = new Set<string>();                               // one reach ring per ammo kind, so a whole fleet does not wallpaper the screen
    for (const s of ships) {
      if (!s.alive || !s.own || !sel.has(s.id)) continue;
      // reach ring of the selected ammo: 1 hex for round / chain / grape, a dashed gold 3-hex ring for the mortar
      const ai = ammoInfo(s.ammo), mortar = ai.rng > 1, rx = HEX * SQ3 * Math.max(1, ai.rng) * z, ry = rx * .62, [sx0, sy0] = cam.w2s([s.x, s.y]);
      const showRing = !ringed.has(s.ammo) && sx0 > -rx && sx0 < cam.vw + rx && sy0 > -ry && sy0 < cam.vh + ry;
      if (showRing) {
        ringed.add(s.ammo);
        const rc: RGB = mortar ? [255, 214, 96] : [196, 230, 250];
        ctx.save();
        if (mortar || !lowQ) { ctx.setLineDash([7 * z, 6 * z]); ctx.lineDashOffset = (mortar ? -t * 16 : t * 10) * z; }
        if (hc) { ctx.strokeStyle = 'rgba(4,10,20,0.55)'; ctx.lineWidth = Math.max(2, (mortar ? 4.4 : 3) * z); ctx.beginPath(); ctx.ellipse(sx0, sy0, rx, ry, 0, 0, Math.PI * 2); ctx.stroke(); }
        ctx.strokeStyle = rgb(rc, mortar ? (hc ? .95 : .8) : (hc ? .6 : .34)); ctx.lineWidth = Math.max(1, (mortar ? (hc ? 2.6 : 1.9) : 1.2) * z);
        ctx.beginPath(); ctx.ellipse(sx0, sy0, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]); ctx.lineDashOffset = 0;
        if (mortar && !lowQ) { ctx.strokeStyle = rgb(rc, .2); ctx.lineWidth = Math.max(1, z); ctx.beginPath(); ctx.ellipse(sx0, sy0, rx / 3, ry / 3, 0, 0, Math.PI * 2); ctx.stroke(); }
        ctx.restore();
      }
      if (s.path.length) {
        const pts: Array<[number, number]> = [[s.x, s.y]]; for (const h of s.path) pts.push(hexCenter(h));
        let total = 0; const segs: number[] = [];
        for (let i = 1; i < pts.length; i++) { const a = pts[i - 1]!, b = pts[i]!; const d = Math.hypot(b[0] - a[0], b[1] - a[1]); segs.push(d); total += d; }
        if (total > 1) {
          const step = 14, phase = (t * 16) % step;
          let acc = 0;
          for (let i = 1; i < pts.length; i++) {
            const a = pts[i - 1]!, b = pts[i]!, d = segs[i - 1]!; if (d < .01) continue;
            const ux = (b[0] - a[0]) / d, uy = (b[1] - a[1]) / d, kk = (acc + d * .5) / total;
            ctx.fillStyle = `rgba(255,246,165,${(.85 - .6 * kk).toFixed(2)})`; ctx.beginPath();
            for (let dist = phase; dist < d; dist += step) {
              const [px, py] = cam.w2s([a[0] + ux * dist, a[1] + uy * dist]), rr = Math.max(1, (3.1 - 1.4 * kk) * z);
              ctx.moveTo(px + rr, py); ctx.arc(px, py, rr, 0, Math.PI * 2);
            }
            ctx.fill(); acc += d;
          }
        }
        const [ex, ey] = cam.w2s(pts[pts.length - 1]!), rr = (11 + Math.sin(t * 4) * 1.6) * z;
        ctx.fillStyle = 'rgba(255,246,165,0.3)'; ctx.beginPath(); ctx.ellipse(ex, ey, rr * .55, rr * .34, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgb(255,242,150)'; ctx.lineWidth = Math.max(1, 1.7 * z); ctx.beginPath(); ctx.ellipse(ex, ey, rr, rr * .62, 0, 0, Math.PI * 2); ctx.stroke();
      }
      if (s.goal) this.drawGoal(ctx, s);
    }
  }

  private drawGoal(ctx: CanvasRenderingContext2D, s: ShipView) {
    const g = s.goal; if (!g) return;
    const cam = this.cam, z = cam.z, t = this.time, [sx, sy] = cam.w2s(g);
    if (sx < -70 || sy < -70 || sx > cam.vw + 70 || sy > cam.vh + 70) return;
    const pulse = .5 + .5 * Math.sin(t * 3.2 + s.id), r = (17 + 3 * pulse) * z, mode = s.mode;
    const col: RGB = mode === 'attack' ? [255, 72, 60] : mode === 'guard' ? [92, 176, 255] : [255, 214, 80];
    ctx.lineWidth = Math.max(1.5, 2.1 * z); ctx.strokeStyle = rgb(col, .55 + .35 * pulse);
    if (mode === 'attack') {
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(sx, sy, r * .4, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + t * .7, c = Math.cos(a), sn = Math.sin(a); ctx.moveTo(sx + c * r * .72, sy + sn * r * .72); ctx.lineTo(sx + c * r * 1.5, sy + sn * r * 1.5); }
      ctx.stroke();
    } else if (mode === 'guard') {
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = rgb(col, .35 + .3 * pulse); ctx.beginPath(); ctx.arc(sx, sy, r * .58, 0, Math.PI * 2); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.arc(sx, sy, r * 1.15, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = rgb(col, .45 + .35 * pulse); ctx.beginPath();
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * .45 : r, px = sx + Math.cos(a) * rr, py = sy + Math.sin(a) * rr; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
      ctx.closePath(); ctx.fill();
    }
  }

  private drawPings(ctx: CanvasRenderingContext2D) {
    if (!this.pings.length) return;
    const cam = this.cam, z = cam.z, t = this.time;
    for (const p of this.pings) {
      const [sx, sy] = cam.w2s([p.x, p.y]);
      if (sx < -90 || sy < -90 || sx > cam.vw + 90 || sy > cam.vh + 90) continue;
      const k = clamp(p.t / 3, 0, 1), rr = (17 + 4 * Math.sin(t * 5) + (3 - p.t) * 5) * z;
      ctx.strokeStyle = rgb(p.col, .35 + .5 * k); ctx.lineWidth = Math.max(2, 2.6 * z);
      ctx.beginPath(); ctx.ellipse(sx, sy, rr, rr * .66, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = rgb(p.col, k); ctx.lineWidth = Math.max(1.2, 1.6 * z);
      ctx.beginPath(); ctx.ellipse(sx, sy, rr * .55, rr * .36, 0, 0, Math.PI * 2); ctx.stroke();
      circle(ctx, [p.col[0], p.col[1], p.col[2], Math.round(200 * k)], [sx, sy], Math.max(2, 3.2 * z));
    }
  }

  private drawGift(ctx: CanvasRenderingContext2D, g: GiftView) {
    const cam = this.cam, z = cam.z, [gx, gy] = hexCenter(g.hex), [sx, sy] = cam.w2s([gx, gy]);
    if (sx < -60 || sy < -60 || sx > cam.vw + 60 || sy > cam.vh + 60) return;
    const bob = Math.sin(this.time * 2.4 + g.phase), k = .5 + .5 * Math.sin(this.time * 5 + g.phase);
    giftBox(ctx, sx, sy + bob * 2 * z, 21 * z, g.kind);
    const gx2 = sx + 13 * z, gy2 = sy - 13 * z + bob * 2 * z;
    line(ctx, [255, 250, 200], [gx2 - 4 * k * z, gy2], [gx2 + 4 * k * z, gy2], Math.max(1, 1.5 * z));
    line(ctx, [255, 250, 200], [gx2, gy2 - 4 * k * z], [gx2, gy2 + 4 * k * z], Math.max(1, 1.5 * z));
  }

  private path(ctx: CanvasRenderingContext2D, pts: ReadonlyArray<readonly [number, number]>) {
    ctx.beginPath(); pts.forEach((p, i) => { const [x, y] = this.cam.w2s(p); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }); ctx.closePath();
  }

  private drawFog(ctx: CanvasRenderingContext2D) {
    const cam = this.cam, z = cam.z, FS = 4, f = this.fog;
    const rx = Math.max(0, Math.floor(cam.x / FS)), ry = Math.max(0, Math.floor(cam.y / FS));
    const rw = Math.min(f.w - rx, Math.ceil(cam.vw / z / FS) + 3), rh = Math.min(f.h - ry, Math.ceil(cam.vh / z / FS) + 3);
    if (rw < 1 || rh < 1) return;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(f.fog as CanvasImageSource, rx, ry, rw, rh, (rx * FS - cam.x) * z, (ry * FS - cam.y) * z, rw * FS * z, rh * FS * z);
  }

  private drawTown(ctx: CanvasRenderingContext2D, t: TownView) {
    const cam = this.cam, z = cam.z, tnow = this.time, [sx, sy] = cam.w2s(hexCenter(t.hex));
    if (sx < -160 || sy < -160 || sx > cam.vw + 160 || sy > cam.vh + 160) return;
    const hc = this.highContrast;
    const col = FCOL[t.owner] ?? FCOL[NEUTRAL]!;
    const r = HEX * 2 * z * 1.05;                      // visual radius ring
    const hf = clamp(t.hp / townMaxHp(t), 0, 1), damaged = t.visible && hf < .999, flipped = t.owner !== t.orig;
    ctx.fillStyle = css([col[0], col[1], col[2], 26]); ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = css([col[0], col[1], col[2], hc ? 210 : 110]); ctx.lineWidth = Math.max(1, (hc ? 3 : 2) * z); ctx.stroke();
    if (hc) { ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = Math.max(1, 1.4 * z); ctx.beginPath(); ctx.arc(sx, sy, r + Math.max(1, 2 * z), 0, Math.PI * 2); ctx.stroke(); }
    const spr = townSprite(t.owner, t.kind, t.tier), sz = spr.width * z / TOWN_KK / 2 * 1.0;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(spr as CanvasImageSource, sx - sz, sy - sz, sz * 2, sz * 2);
    if (t.flash > 0) { ctx.globalAlpha = .45; ctx.drawImage(spr as CanvasImageSource, sx - sz, sy - sz, sz * 2, sz * 2); ctx.globalAlpha = 1; }
    // health ring around the town while it is hurt or has changed hands (hp / maxHp)
    if (damaged || (t.visible && flipped)) {
      const rr = r * 1.12 + 3 * z, a0 = -Math.PI / 2;
      ctx.strokeStyle = 'rgba(8,16,28,0.7)'; ctx.lineWidth = Math.max(3, 5.4 * z); ctx.beginPath(); ctx.arc(sx, sy, rr, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = flipped ? 'rgb(255,214,90)' : rgb(hf > .5 ? col : [245, 96, 80]); ctx.lineWidth = Math.max(2, 3.2 * z);
      ctx.beginPath(); ctx.arc(sx, sy, rr, a0, a0 + Math.PI * 2 * Math.max(hf, .012)); ctx.stroke();
      if (flipped) { ctx.setLineDash([5 * z, 4 * z]); ctx.lineDashOffset = -tnow * 12 * z; ctx.strokeStyle = 'rgba(255,232,150,0.85)'; ctx.lineWidth = Math.max(1.4, 2 * z); ctx.beginPath(); ctx.arc(sx, sy, rr + Math.max(3, 5 * z), 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0; }
    }
    // capture celebration: gold ring burst + bigger, brighter owner flag pulse
    const cap = this.capT.get(t.id) ?? 0, ck = clamp(cap / 1.5, 0, 1);
    if (cap > 0) {
      ctx.strokeStyle = rgb([255, 220, 110], ck); ctx.lineWidth = Math.max(2, 3.6 * z * ck); ctx.beginPath(); ctx.arc(sx, sy, (18 + (1 - ck) * 78) * z, 0, Math.PI * 2); ctx.stroke();
    }
    const ph = 26 * z; line(ctx, [50, 40, 30], [sx, sy - 4 * z], [sx, sy - 4 * z - ph], Math.max(1, 2 * z));
    const wv = Math.sin(tnow * 5 + t.id) * 3 * z, fk = 1 + .38 * ck, fx = sx, fy = sy - 4 * z - ph;
    const flag: Array<[number, number]> = [[fx, fy], [fx + 16 * z * fk, fy + 4 * z + wv * fk], [fx, fy + 10 * z * fk]];
    if (t.kind === 'lair') { ctx.fillStyle = 'rgb(25,25,30)'; ctx.beginPath(); flag.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.fill(); skull(ctx, fx + 6 * z, fy + 5 * z, Math.max(2, 2.5 * z)); }
    else { ctx.fillStyle = cap > 0 ? rgb(mix(col, [255, 240, 180], .5 * ck)) : rgb(col); ctx.beginPath(); flag.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.fill(); }
    if (t.visible) {            // live health only while we can actually see the town
      const bw = 52 * z, by = sy + 34 * z;
      rect(ctx, [12, 18, 26], sx - bw / 2 - 1, by - 1, bw + 2, 8, 0, 3); rect(ctx, hf > .5 ? col : hf > .25 ? [240, 200, 60] : [235, 70, 55], sx - bw / 2, by, bw * hf, 6, 0, 2);
      rect(ctx, [255, 255, 255], sx - bw / 2 - 1, by - 1, bw + 2, 8, hc ? 2 : 1, 3);
      for (let i = 0; i < t.tier; i++) { circle(ctx, [250, 205, 70], [sx - bw / 2 + 5 + i * 10, by - 6 * z - 2], Math.max(2, 3 * z)); }
    }
    if (z > .55) { ctx.font = `${Math.round(12)}px system-ui, sans-serif`; ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.shadowColor = '#000'; ctx.shadowBlur = 3; ctx.fillText(t.name, sx, sy + 34 * z + 22); ctx.shadowBlur = 0; ctx.textAlign = 'start'; }
  }

  /** 0.16 krakens: only on explored hexes. Surfaced krakens wave tentacles and reach for the ship they hold; sunken ones leave a ripple. */
  private drawKrakens(ctx: CanvasRenderingContext2D) {
    const cam = this.cam, z = cam.z, w = this.w, t = this.time, hc = this.highContrast, anim = !this.reduceMotion;
    for (const k of w.krakens) {
      if (!w.isExplored(k.hex)) continue;
      const [cx, cy] = hexCenter(k.hex), [sx, sy] = cam.w2s([cx, cy]), R = HEX * 1.12 * z;
      if (sx < -R * 2.4 || sy < -R * 2.4 || sx > cam.vw + R * 2.4 || sy > cam.vh + R * 2.4) continue;
      if (!k.active) {                                    // lurking: fading ripple on the water
        const ph = anim ? (t * .5 + k.id * .37) % 1 : .45, rr = R * (.35 + .35 * ph);
        ctx.strokeStyle = `rgba(150,240,180,${(0.32 * (1 - ph)).toFixed(2)})`; ctx.lineWidth = Math.max(1, 1.6 * z);
        ctx.beginPath(); ctx.ellipse(sx, sy, rr, rr * .62, 0, 0, Math.PI * 2); ctx.stroke();
        continue;
      }
      const pulse = anim ? .5 + .5 * Math.sin(t * 3 + k.id * 2.1) : .5, sq = .66;
      ctx.save(); ctx.translate(sx, sy); ctx.scale(1, sq);
      const g = ctx.createRadialGradient(0, 0, R * .05, 0, 0, R * 1.05);
      g.addColorStop(0, 'rgba(6,34,30,0.62)'); g.addColorStop(.6, 'rgba(10,52,44,0.34)'); g.addColorStop(1, 'rgba(16,74,62,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R * 1.05, 0, Math.PI * 2); ctx.fill();
      ctx.lineCap = 'round';                                         // five swaying arms
      for (let i = 0; i < 5; i++) {
        const a0 = i * Math.PI * 2 / 5 + k.id * .8, sway = anim ? Math.sin(t * 1.7 + i * 1.3 + k.id) * .3 : 0;
        const a1 = a0 + sway, len = R * (.72 + .16 * pulse + .06 * i % .1);
        ctx.strokeStyle = hc ? 'rgba(150,245,185,0.95)' : 'rgba(64,150,118,0.92)'; ctx.lineWidth = Math.max(1.4, 3.2 * z);
        ctx.beginPath(); ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(Math.cos(a0 - .45) * len * .6, Math.sin(a0 - .45) * len * .6, Math.cos(a1) * len, Math.sin(a1) * len);
        ctx.stroke();
        circle(ctx, hc ? [190, 255, 210] : [108, 200, 158], [Math.cos(a1) * len, Math.sin(a1) * len], Math.max(1, 1.9 * z));
      }
      circle(ctx, [24, 72, 62], [0, 0], R * .44);                    // head mound
      circle(ctx, [48, 122, 100], [0, -R * .05], R * .32);
      circle(ctx, [250, 226, 120], [-R * .13, -R * .02], Math.max(1.2, 2.2 * z + pulse * z));   // eyes
      circle(ctx, [250, 226, 120], [R * .13, -R * .02], Math.max(1.2, 2.2 * z + pulse * z));
      ctx.restore();
      const gs = k.grab >= 0 ? w.ships.get(k.grab) : undefined;
      if (gs) {                                                       // tendrils reaching the grabbed hull
        const [gx, gy] = cam.w2s([gs.x, gs.y]);
        ctx.strokeStyle = hc ? 'rgba(170,250,200,0.95)' : 'rgba(80,170,132,0.9)'; ctx.lineWidth = Math.max(1.2, 2.3 * z); ctx.lineCap = 'round';
        for (let i = -1; i <= 1; i++) {
          const bend = (anim ? Math.sin(t * 6 + i * 2) : 0) * 12 * z;
          ctx.beginPath(); ctx.moveTo(sx, sy);
          ctx.quadraticCurveTo((sx + gx) / 2 + bend + i * 10 * z, (sy + gy) / 2 - 10 * z + i * bend, gx + i * 5 * z, gy + i * 4 * z);
          ctx.stroke();
        }
      }
    }
  }

  /** 0.15 whirlpools: slow rotating spiral on the water (static swirl when lowQ / reduceMotion). */
  private drawWhirls(ctx: CanvasRenderingContext2D) {
    const cam = this.cam, z = cam.z, w = this.w, hc = this.highContrast, t = this.time;
    const anim = !this.lowQ && !this.reduceMotion, spin = anim ? t * 2.4 : .7, sq = .62;
    for (const h of w.whirls) {
      if (!w.isExplored(h)) continue;
      const [cx, cy] = hexCenter(h), [sx, sy] = cam.w2s([cx, cy]), R = HEX * 1.25 * z;
      if (sx < -R * 1.5 || sy < -R * 1.5 || sx > cam.vw + R * 1.5 || sy > cam.vh + R * 1.5) continue;
      const seed = hsh(h[0] * 41.3 + h[1] * 17.9);
      ctx.save(); ctx.translate(sx, sy); ctx.scale(1, sq);
      const g = ctx.createRadialGradient(0, 0, R * .08, 0, 0, R);
      g.addColorStop(0, 'rgba(5,24,44,0.52)'); g.addColorStop(.55, 'rgba(8,40,68,0.26)'); g.addColorStop(1, 'rgba(14,70,110,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
      ctx.lineCap = 'round'; ctx.lineWidth = Math.max(1.2, (hc ? 2.6 : 1.9) * z);   // three spiral arms winding inward
      for (let a = 0; a < 3; a++) {
        const a0 = spin + a * Math.PI * 2 / 3 + seed * 6;
        ctx.strokeStyle = `rgba(198,240,255,${(hc ? .72 : .5).toFixed(2)})`; ctx.beginPath();
        for (let i = 0; i <= 12; i++) { const k = i / 12, ang = a0 + k * 2.1, rr = R * (.94 - .78 * k), px = Math.cos(ang) * rr, py = Math.sin(ang) * rr; if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
        ctx.stroke();
      }
      circle(ctx, [6, 26, 48], [0, 0], R * .17);                                  // dark eye with a bright fleck
      circle(ctx, [214, 246, 255], [0, 0], R * .09);
      ctx.restore();
      if (anim) for (let j = 0; j < 5; j++) {                                      // foam flecks spiralling in
        const k = (t * .42 + hsh(h[0] * 7.1 + h[1] * 3.3 + j * 9.7) + j * .2) % 1, ang = seed * 6 + j * 1.3 + k * 5.2, rr = R * (.92 - .76 * k);
        ctx.globalAlpha = Math.sin(k * Math.PI) * .7;
        circle(ctx, [236, 252, 255], [sx + Math.cos(ang) * rr, sy + Math.sin(ang) * rr * sq], Math.max(1, (2.6 - 1.3 * k) * z));
        ctx.globalAlpha = 1;
      }
    }
  }

  /** 0.15 trade wind: sparse world-anchored streaks drifting along the wind angle over open sea. */
  private drawWind(ctx: CanvasRenderingContext2D) {
    const wind = this.w.wind; if (wind === null) return;
    const cam = this.cam, z = cam.z, w = this.w, lowQ = this.lowQ, t = this.time;
    const dx = Math.cos(wind), dy = Math.sin(wind), G = 240, L = 300, max = lowQ ? 22 : 60;
    const gx0 = Math.floor(cam.x / G) - 1, gx1 = Math.floor((cam.x + cam.vw / z) / G) + 1, gy0 = Math.floor(cam.y / G) - 1, gy1 = Math.floor((cam.y + cam.vh / z) / G) + 1;
    ctx.lineWidth = Math.max(1, 1.4 * z); ctx.lineCap = 'round';
    let n = 0;
    for (let gy = gy0; gy <= gy1 && n < max; gy++) for (let gx = gx0; gx <= gx1 && n < max; gx++) {
      const a = hsh(gx * 91.7 + gy * 157.3), b = hsh(gx * 37.1 + gy * 211.9);
      if (a > (lowQ ? .3 : .62)) continue;
      const ph = (((t * 45 + a * L * 2) % (L * 2)) + L * 2) % (L * 2) / (L * 2), off = (ph - .5) * L * 1.5;
      const wx = (gx + b) * G + dx * off, wy = (gy + a) * G + dy * off;
      if (wx < cam.x - 30 || wx > cam.x + cam.vw / z + 30 || wy < cam.y - 30 || wy > cam.y + cam.vh / z + 30) continue;
      if (w.kind(pixelToHex([wx, wy])) !== 'sea') continue;
      const [px, py] = cam.w2s([wx, wy]), len = (12 + 14 * b) * z, al = Math.sin(ph * Math.PI) * (.12 + .18 * b);
      ctx.strokeStyle = `rgba(232,248,255,${al.toFixed(3)})`;
      ctx.beginPath(); ctx.moveTo(px - dx * len * .5, py - dy * len * .5); ctx.lineTo(px + dx * len * .5, py + dy * len * .5); ctx.stroke();
      n++;
    }
    ctx.lineCap = 'butt';
  }

  /** 0.15 weather overlay: storm cells with drifting rain and lightning bolts, on top of the world (fog-independent). */
  private drawWeather(ctx: CanvasRenderingContext2D) {
    const cam = this.cam, z = cam.z, w = this.w, t = this.time, lowQ = this.lowQ, rm = this.reduceMotion, hc = this.highContrast;
    for (let i = 0; i < w.storms.length; i++) {
      const c = w.storms[i]!, x = c[0], y = c[1], r = c[2], [sx, sy] = cam.w2s([x, y]), R = r * z;
      if (sx < -R * 1.05 || sy < -R * 1.05 || sx > cam.vw + R * 1.05 || sy > cam.vh + R * 1.05) continue;
      ctx.save(); ctx.translate(sx, sy); ctx.scale(1, .62);                                  // soft dark disc (squashed sea plane)
      const g = ctx.createRadialGradient(0, 0, R * .12, 0, 0, R);
      g.addColorStop(0, 'rgba(24,42,66,0.28)'); g.addColorStop(.66, 'rgba(28,48,76,0.22)'); g.addColorStop(1, 'rgba(30,52,82,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
      ctx.rotate((rm ? .3 : t * .07) + i * 1.3);                                            // slowly turning cloud shadow
      ctx.fillStyle = `rgba(8,18,34,${(hc ? .2 : .15).toFixed(2)})`;
      for (let j = 0; j < 3; j++) { const a = j * Math.PI * 2 / 3; ctx.beginPath(); ctx.ellipse(Math.cos(a) * R * .3, Math.sin(a) * R * .3, R * .46, R * .36, a, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
      if (!lowQ) {                                                                           // slanted rain drifting with the cell
        const drift = w.wind ?? (i * 1.7 + .6), ddx = Math.cos(drift), ddy = Math.sin(drift), n = 22;
        ctx.lineWidth = Math.max(1, 1.2 * z); ctx.lineCap = 'round';
        for (let j = 0; j < n; j++) {
          const u = hsh(i * 131.7 + j * 17.3), v = hsh(i * 57.1 + j * 91.9), u2 = hsh(i * 7.3 + j * 311.1);
          const rr = Math.sqrt(u) * r * .9, th = v * Math.PI * 2, prog = ((t * 55 + u2 * 130) % 130) - 65;
          const [px, py] = cam.w2s([x + Math.cos(th) * rr + ddx * prog, y + Math.sin(th) * rr * .62 + ddy * prog * .62]);
          if (px < -20 || py < -20 || px > cam.vw + 20 || py > cam.vh + 20) continue;
          const len = (10 + 9 * u2) * Math.max(.6, z), sl = .32 + .22 * ddx;
          ctx.strokeStyle = `rgba(208,234,255,${(.16 + .2 * u2).toFixed(3)})`;
          ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + sl * len, py + len); ctx.stroke();
        }
        ctx.lineCap = 'butt';
      }
    }
    for (const l of this.lightnings) {
      const k = clamp(l.t / .22, 0, 1), [sx, sy] = cam.w2s([l.x, l.y]);
      if (sx < -200 || sy < -400 || sx > cam.vw + 200 || sy > cam.vh + 300) continue;
      const glow = softCircle(Math.max(8, Math.min(90, Math.round((rm ? 80 : 46) * Math.max(.6, z)))), [210, 236, 255]);
      ctx.globalAlpha = (rm ? .3 : .55) * k; ctx.drawImage(glow as CanvasImageSource, sx - glow.width / 2, sy - glow.height / 2); ctx.globalAlpha = 1;
      if (rm) continue;                                                                       // reduced motion: soft glow only
      const topY = sy - 320 * z, n = 7, pts: Array<[number, number]> = [];
      for (let j = 0; j <= n; j++) {
        const f = j / n, yy = topY + (sy - topY) * f, jit = j === 0 || j === n ? 0 : (hsh(l.s * 13.7 + j * 31.3) - .5) * 46 * z;
        pts.push([sx + jit + (f < .5 ? (hsh(l.s) - .5) * 22 * z : 0), yy]);
      }
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.strokeStyle = `rgba(120,182,255,${(.32 * k).toFixed(3)})`; ctx.lineWidth = Math.max(3, 8 * z);
      ctx.beginPath(); pts.forEach((p, j) => j ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.stroke();
      ctx.strokeStyle = `rgba(236,250,255,${k.toFixed(3)})`; ctx.lineWidth = Math.max(1.4, 2.4 * z); ctx.stroke();
      const b0 = pts[3]!;
      ctx.strokeStyle = `rgba(200,232,255,${(.6 * k).toFixed(3)})`; ctx.lineWidth = Math.max(1, 1.4 * z);
      ctx.beginPath(); ctx.moveTo(b0[0], b0[1]); ctx.lineTo(b0[0] + 26 * z, b0[1] + 34 * z); ctx.lineTo(b0[0] + 14 * z, b0[1] + 62 * z); ctx.stroke();
      ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
    }
  }

  /** Brief white-blue screen flash while a bolt is alive (softer in reduceMotion). */
  private drawFlash(ctx: CanvasRenderingContext2D, vw: number, vh: number) {
    let a = 0;
    for (const l of this.lightnings) { const k = clamp(l.t / .22, 0, 1); a = Math.max(a, k * k); }
    if (a <= .01) return;
    ctx.fillStyle = `rgba(212,234,255,${(a * (this.reduceMotion ? .09 : .16)).toFixed(3)})`; ctx.fillRect(0, 0, vw, vh);
  }

  /** 0.15 island structures: fort / watchtower / harbour with an owner ring and a hp ring like towns. */
  private drawStruct(ctx: CanvasRenderingContext2D, s: StructView) {
    if (!this.w.isExplored(s.hex)) return;
    const cam = this.cam, z = cam.z, tnow = this.time, hc = this.highContrast;
    const [sx, sy] = cam.w2s(hexCenter(s.hex));
    if (sx < -140 || sy < -140 || sx > cam.vw + 140 || sy > cam.vh + 140) return;
    const col = FCOL[s.owner] ?? FCOL[NEUTRAL]!;
    const r = HEX * (s.kind === 'fort' ? 1.5 : s.kind === 'dock' ? 1.3 : 1.1) * z;
    const hf = clamp(s.hp / Math.max(1, s.maxHp), 0, 1), flipped = s.owner !== s.orig;
    if (hc && s.visible && s.kind === 'fort') {                     // gun range ring (3 hexes), muted red
      const rx = HEX * SQ3 * 3 * z, ry = rx * .62;
      ctx.save(); ctx.setLineDash([8 * z, 7 * z]); ctx.strokeStyle = 'rgba(226,96,80,0.42)'; ctx.lineWidth = Math.max(1.2, 2 * z);
      ctx.beginPath(); ctx.ellipse(sx, sy, rx, ry, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }
    if (s.visible) {
      ctx.fillStyle = css([col[0], col[1], col[2], 24]); ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = css([col[0], col[1], col[2], hc ? 210 : 110]); ctx.lineWidth = Math.max(1, (hc ? 3 : 2) * z); ctx.stroke();
      if (hc) { ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = Math.max(1, 1.4 * z); ctx.beginPath(); ctx.arc(sx, sy, r + Math.max(1, 2 * z), 0, Math.PI * 2); ctx.stroke(); }
    } else {                                                        // stale last-seen: dashed ring only
      ctx.strokeStyle = css([col[0], col[1], col[2], 70]); ctx.lineWidth = Math.max(1, 1.4 * z); ctx.setLineDash([4 * z, 4 * z]);
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }
    const spr = structSprite(s.kind, s.owner), sz = spr.width * z / STRUCT_KK / 2;
    ctx.imageSmoothingEnabled = true;
    if (!s.visible) {                                               // stale: dimmed + grey veil
      ctx.globalAlpha = .55; ctx.drawImage(spr as CanvasImageSource, sx - sz, sy - sz, sz * 2, sz * 2);
      const g = softCircle(Math.max(6, Math.min(80, Math.round(sz * .9))), [150, 158, 168]);
      ctx.globalAlpha = .34; ctx.drawImage(g as CanvasImageSource, sx - g.width / 2, sy - g.height / 2); ctx.globalAlpha = 1;
    } else {
      ctx.drawImage(spr as CanvasImageSource, sx - sz, sy - sz, sz * 2, sz * 2);
      if (s.flash > 0) {                                            // hit / captured pulse
        const pk = clamp(s.flash / .15, 0, 1), pulse = this.reduceMotion ? .7 : .55 + .45 * Math.sin(tnow * 34);
        ctx.globalAlpha = clamp(.5 * pk * pulse, 0, .6); ctx.drawImage(spr as CanvasImageSource, sx - sz, sy - sz, sz * 2, sz * 2); ctx.globalAlpha = 1;
      }
    }
    if (s.visible && (hf < .999 || flipped)) {                      // hp ring while hurt or captured
      const rr = r * 1.12 + 3 * z, a0 = -Math.PI / 2;
      ctx.strokeStyle = 'rgba(8,16,28,0.7)'; ctx.lineWidth = Math.max(3, 4.6 * z); ctx.beginPath(); ctx.arc(sx, sy, rr, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = flipped ? 'rgb(255,214,90)' : rgb(hf > .5 ? col : [245, 96, 80]); ctx.lineWidth = Math.max(2, 2.8 * z);
      ctx.beginPath(); ctx.arc(sx, sy, rr, a0, a0 + Math.PI * 2 * Math.max(hf, .012)); ctx.stroke();
      if (flipped) { ctx.setLineDash([4 * z, 4 * z]); ctx.lineDashOffset = -tnow * 10 * z; ctx.strokeStyle = 'rgba(255,232,150,0.85)'; ctx.lineWidth = Math.max(1.2, 1.8 * z); ctx.beginPath(); ctx.arc(sx, sy, rr + Math.max(2, 4 * z), 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0; }
    }
  }

  /** 0.16 trade convoys: neutral merchant brigs flying their escort's colours (grey when unclaimed); hp ring when hurt. */
  private drawConvoys(ctx: CanvasRenderingContext2D) {
    const cam = this.cam, z = cam.z, w = this.w, tnow = this.time, hc = this.highContrast;
    for (const c of w.convoys.values()) {
      const [sx, sy] = cam.w2s([c.x, c.y]);
      if (sx < -140 || sy < -140 || sx > cam.vw + 140 || sy > cam.vh + 140) continue;
      const spr = shipSprites(c.escort, 0, 0, 0, 'brig');
      const bob = Math.sin(tnow * 1.7 + c.id * .7) * 1.2, ang = c.heading + bob * 1.1 * Math.PI / 180;
      const W = spr.sprite.width, H = spr.sprite.height, k = z / K;
      ctx.imageSmoothingEnabled = true;
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(ang); ctx.scale(k, k);
      ctx.drawImage(spr.sprite as CanvasImageSource, -W / 2, -H / 2); ctx.restore();
      const fcol = FCOL[c.escort] ?? FCOL[NEUTRAL]!, hf = clamp(c.hp / Math.max(1, c.maxHp), 0, 1);
      if (hf < .999) {                                             // hp bar like towns
        const bw = 34 * z, by = sy - 30 * z, hcCol: RGB = hf > .5 ? fcol : [245, 96, 80];
        rect(ctx, [12, 18, 26], sx - bw / 2 - 1, by - 1, bw + 2, 7, 0, 3); rect(ctx, hcCol, sx - bw / 2, by, bw * hf, 5, 0, 2);
        if (hc) rect(ctx, [255, 255, 255], sx - bw / 2 - 1, by - 1, bw + 2, 7, 1, 3);
      }
      // small gold pennant: escorted convoys are worth protecting, unclaimed ones a prize
      const pen: RGB = hc ? [255, 236, 150] : [245, 214, 96];
      circle(ctx, pen, [sx, sy - 24 * z], Math.max(2, 3 * z));
      if (c.escort === NEUTRAL) {                                  // neutral: dotted halo hint that nobody escorts it
        ctx.setLineDash([4 * z, 4 * z]); ctx.strokeStyle = 'rgba(235,235,240,0.55)'; ctx.lineWidth = Math.max(1, 1.6 * z);
        ctx.beginPath(); ctx.ellipse(sx, sy, 26 * z, 17 * z, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      }
    }
  }

  private drawShip(ctx: CanvasRenderingContext2D, s: ShipView, selected: boolean) {
    const cam = this.cam, z = cam.z, [sx, sy] = cam.w2s([s.x, s.y]);
    if (sx < -140 || sy < -140 || sx > cam.vw + 140 || sy > cam.vh + 140) return;
    const spr = shipSprites(s.f, s.sails, s.cannons, s.hull, s.kind);
    const hc = this.highContrast, tnow = this.time;
    const bob = Math.sin(tnow * 1.7 + s.id) * 1.2;                        // heave, world px
    const heel = this.heel.get(s.id)?.k ?? 0;                            // roll into turns
    const ang = s.heading + bob * 1.1 * Math.PI / 180;
    const W = spr.sprite.width, H = spr.sprite.height, k = z / K, fcol = FCOL[s.f] ?? FCOL[NEUTRAL]!;
    ctx.imageSmoothingEnabled = true;
    if (!s.alive) {
      if (s.sinkT <= 0) return;
      const kk = clamp(s.sinkT / 2.0, 0, 1), dip = (1 - kk) * 26 * z;
      ctx.save(); ctx.beginPath(); ctx.rect(sx - 400, sy - 400, 800, 400 + 10 * z); ctx.clip();
      ctx.globalAlpha = clamp(kk * 4, 0, 1);
      ctx.translate(sx, sy + dip); ctx.rotate(ang + (1 - kk) * .55); ctx.scale(k * (.7 + .3 * kk), k * (.7 + .3 * kk));
      ctx.drawImage(spr.sprite as CanvasImageSource, -W / 2, -H / 2); ctx.restore();
      ctx.strokeStyle = `rgba(230,248,255,${(.55 * kk).toFixed(2)})`; ctx.lineWidth = Math.max(1, 2 * z);
      ctx.beginPath(); ctx.ellipse(sx, sy + 2 * z, (26 + (1 - kk) * 8) * z, (15 + (1 - kk) * 5) * z, 0, 0, Math.PI * 2); ctx.stroke();
      return;
    }
    if (selected) {
      const rr = 34 * z, rrO = rr + Math.max(2, 3 * z);
      if (hc) { ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = Math.max(4, 5.4 * z); ctx.beginPath(); ctx.ellipse(sx, sy, rrO, rrO * .62, 0, 0, Math.PI * 2); ctx.stroke(); }
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = 'rgba(255,224,110,0.32)'; ctx.lineWidth = Math.max(3, 6 * z); ctx.beginPath(); ctx.ellipse(sx, sy, rr, rr * .62, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
      ctx.strokeStyle = hc ? 'rgb(255,252,205)' : 'rgb(255,240,130)'; ctx.lineWidth = Math.max(2, (hc ? 3.4 : 2.2) * z); ctx.beginPath(); ctx.ellipse(sx, sy, rr, rr * .62, 0, 0, Math.PI * 2); ctx.stroke();
      for (let i = 0; i < 4; i++) { const a = tnow * 1.5 + i * Math.PI / 2; circle(ctx, [255, 255, 200], [sx + Math.cos(a) * rr, sy + Math.sin(a) * rr * .62], Math.max(2, 3 * z)); }
      {                                                    // facing arrow just ahead of the bow
        const ax = Math.cos(s.heading), ay = Math.sin(s.heading), bx = sx + ax * 42 * z, by = sy + ay * 42 * z, as = Math.max(3, (hc ? 6.5 : 5.5) * z);
        ctx.beginPath(); ctx.moveTo(bx + ax * as * 1.5, by + ay * as * 1.5); ctx.lineTo(bx - ay * as * .85, by + ax * as * .85); ctx.lineTo(bx + ay * as * .85, by - ax * as * .85); ctx.closePath();
        ctx.fillStyle = 'rgb(255,246,170)'; ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,0.72)'; ctx.lineWidth = Math.max(1, 1.2 * z); ctx.stroke();
      }
      if (s.cd > 0) {                                              // reload arc fills as the next salvo nears
        const fr = clamp(1 - s.cd / Math.max(.2, s.reloadMax || 1.8), 0, 1), ar = 28 * z;
        ctx.strokeStyle = 'rgba(255,240,160,0.22)'; ctx.lineWidth = Math.max(1.5, 2.4 * z); ctx.beginPath(); ctx.arc(sx, sy, ar, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = fr > .85 ? 'rgb(255,250,200)' : 'rgb(255,222,120)'; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(sx, sy, ar, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(fr, .05)); ctx.stroke(); ctx.lineCap = 'butt';
      }
    }
    ctx.save(); ctx.translate(sx + 5 * z, sy + 8 * z); ctx.rotate(ang); ctx.scale(k * (1 - Math.abs(heel) * .1), k * (1 - Math.abs(heel) * .1)); ctx.drawImage(spr.shadow as CanvasImageSource, -W / 2, -H / 2); ctx.restore();
    ctx.save(); ctx.translate(sx, sy + bob * z); ctx.rotate(ang + heel * .12); ctx.scale(k * (1 + .012 * bob), k * (1 + .012 * bob) * (1 - Math.abs(heel) * .16)); ctx.drawImage(spr.sprite as CanvasImageSource, -W / 2, -H / 2);
    if (s.flash > 0) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = .45; ctx.drawImage(spr.sprite as CanvasImageSource, -W / 2, -H / 2); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; }
    const hpr = clamp(s.hp / s.maxHp, 0, 1);
    if (hpr < .35) { ctx.globalAlpha = clamp((.35 - hpr) / .35, 0, 1) * .55; ctx.drawImage(spr.shadow as CanvasImageSource, -W / 2, -H / 2); ctx.globalAlpha = 1; }   // battered: soot-darkened hull
    ctx.restore();
    const showBar = !this.w.sameTeam(s.f, this.w.me) || selected || s.hp < s.maxHp || z >= .8;     // declutter: hide full own bars when zoomed out
    const bw = Math.max(30, 46 * z), by = sy - 38 * z;
    if (showBar) {
      rect(ctx, [12, 18, 26], sx - bw / 2 - 1, by - 1, bw + 2, 7, 0, 3);
      rect(ctx, hpr > .5 ? [90, 220, 100] : hpr > .25 ? [240, 200, 60] : [235, 70, 55], sx - bw / 2, by, bw * hpr, 5, 0, 2);
      rect(ctx, fcol, sx - bw / 2 - 1, by - 1, bw + 2, 7, hc ? 2 : 1, 3);
      if (hc) rect(ctx, [255, 255, 255], sx - bw / 2 - 1, by - 1, bw + 2, 7, 1, 3);
      const tot = s.sails + s.cannons + s.hull; for (let i = 0; i < tot; i++) circle(ctx, [255, 215, 80], [sx - bw / 2 + 3 + i * 6, by - 6], 2);
    }
    if (hc) classGlyph(ctx, s.kind, sx + bw / 2 + Math.max(9, 12 * z), by + 3, Math.max(4.5, 5.4 * z), fcol, true);   // class tag, readable without colour
    if (s.chill > 0) {                                                                // slowed by chain shot: frost glints + trailing chain links
      ctx.save(); ctx.globalAlpha = Math.min(.9, .3 + s.chill / 3);
      ctx.strokeStyle = 'rgb(176,232,255)'; ctx.lineWidth = Math.max(1.2, (hc ? 2.8 : 1.8) * z); ctx.beginPath(); ctx.ellipse(sx, sy, 38 * z, 24 * z, 0, 0, Math.PI * 2); ctx.stroke();
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3 + tnow * .8, gx = sx + Math.cos(a) * 33 * z, gy = sy + Math.sin(a) * 20 * z, gs = Math.max(1.5, 2.6 * z);
        line(ctx, [232, 248, 255], [gx - gs * 1.6, gy], [gx + gs * 1.6, gy], 1); line(ctx, [232, 248, 255], [gx, gy - gs * 1.6], [gx, gy + gs * 1.6], 1);
      }
      const bx = -Math.cos(s.heading), byy = -Math.sin(s.heading), px = -byy, py = bx;
      for (let i = 0; i < 3; i++) {
        const d = (22 + i * 9 + Math.sin(tnow * 6 + i) * 2) * z, sway = Math.sin(tnow * 3 + i * 1.7 + s.id) * 5 * z, lx = sx + bx * d + px * sway, ly = sy + byy * d + py * sway;
        circle(ctx, [198, 220, 242], [lx, ly], Math.max(1.6, 3 * z * (1 - i * .12)), Math.max(1, 1.2 * z * (1 - i * .12)));
      }
      ctx.restore();
    }
    if (s.captain === 'Father Time' || s.captain === 'Baby New Year') {
      const bdg = portrait(s.captain, 24, s.f); ctx.drawImage(bdg as CanvasImageSource, sx - 12, by - 36);
      circle(ctx, [255, 226, 130], [sx, by - 24], 12, 1);
    }
  }

  private drawShot(ctx: CanvasRenderingContext2D, s: ShotView) {
    const z = this.cam.z;
    const [wx, wy, h] = this.w.shotPos(s);
    const [sx, sy] = this.cam.w2s([wx, wy]), hy = sy - h * z;
    if (sx < -60 || sy < -60 || sx > this.cam.vw + 60 || sy > this.cam.vh + 60) return;
    if (s.firework) {                                            // New Year firework shell
      circle(ctx, [255, 110, 120], [sx, hy], Math.max(2, 5.5 * z));
      circle(ctx, [255, 224, 130], [sx, hy], Math.max(2, 4.0 * z));
      circle(ctx, [255, 252, 220], [sx - 1.5 * z, hy - 1.5 * z], Math.max(1, 1.6 * z));
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + this.time * 4; circle(ctx, [140, 230, 255], [sx + Math.cos(a) * 6 * z, hy + Math.sin(a) * 6 * z], Math.max(1, 1.3 * z)); }
      return;
    }
    const am = s.ammo ?? 'round';
    if (am === 'chain') {                                        // two grey balls joined by a spinning line
      ellipse(ctx, [12, 60, 100], sx - 3 * z, sy - 1.5 * z, 7 * z, 3.2 * z);
      const a = this.time * 16, dx = Math.cos(a) * 5 * z, dy = Math.sin(a) * 3 * z;
      line(ctx, [206, 214, 226], [sx - dx, hy - dy], [sx + dx, hy + dy], Math.max(1, 1.6 * z));
      for (const sg of [-1, 1]) { circle(ctx, [40, 44, 52], [sx + sg * dx, hy + sg * dy], Math.max(1.6, 2.8 * z)); circle(ctx, [196, 202, 214], [sx + sg * dx - .8 * z, hy + sg * dy - .8 * z], Math.max(1, 1.2 * z)); }
      return;
    }
    if (am === 'grape') {                                        // cluster of small pellets
      ellipse(ctx, [12, 60, 100], sx - 2 * z, sy - 1.2 * z, 5 * z, 2.4 * z);
      for (let i = 0; i < 6; i++) { const a = i * 1.047 + this.time * 7, rr = (2.2 + (i % 3) * 1.1) * z; circle(ctx, [255, 176, 84], [sx + Math.cos(a) * rr, hy + Math.sin(a) * rr * .8], Math.max(1.2, 1.9 * z)); }
      return;
    }
    if (am === 'mortar') {                                       // heavy dark shell with a glowing fuse
      ellipse(ctx, [10, 52, 92], sx - 5 * z, sy - 2.5 * z, 11 * z, 5 * z);
      const fk = .6 + .4 * Math.sin(this.time * 40);
      circle(ctx, [255, 150, 50], [sx + 5 * z, hy - 4 * z], Math.max(1.2, 2.8 * z * fk)); circle(ctx, [255, 236, 170], [sx + 5 * z, hy - 4 * z], Math.max(1, 1.4 * z * fk));
      circle(ctx, [22, 20, 24], [sx, hy], Math.max(2.4, 6.2 * z)); circle(ctx, [104, 100, 108], [sx - 1.4 * z, hy - 1.6 * z], Math.max(1, 2.2 * z));
      return;
    }
    ellipse(ctx, [12, 60, 100], sx - 3 * z, sy - 1.5 * z, 6 * z, 3 * z);       // round shot: iron ball
    circle(ctx, [18, 18, 22], [sx, hy], Math.max(2, 4.5 * z)); circle(ctx, [120, 124, 136], [sx - z, hy - z], Math.max(1, 1.6 * z));
  }

  private drawMissions(ctx: CanvasRenderingContext2D, post: boolean) {
    const cam = this.cam, z = cam.z, t = this.time;
    for (const m of this.w.missions) {
      const [sx, sy] = cam.w2s(hexCenter(m.hex));
      if (sx < -80 || sy < -80 || sx > cam.vw + 80 || sy > cam.vh + 80) continue;
      const bob = Math.sin(t * 2 + m.phase);
      if (m.kind === 'treasure') {
        if (!post || !m.known) continue;
        const k = .5 + .5 * Math.sin(t * 4 + m.phase), r = (17 + 4 * k) * z;
        ctx.globalAlpha = .65; const g = softCircle(Math.max(4, Math.min(80, r * 1.7)), [255, 210, 70]); ctx.drawImage(g as CanvasImageSource, sx - g.width / 2, sy - g.height / 2); ctx.globalAlpha = 1;
        const a = 11 * z, ww = Math.max(2, 5 * z);
        for (const [col, off, w2] of [[[50, 6, 6], 2, ww + 2], [[240, 52, 52], 0, ww]] as Array<[RGB, number, number]>) {
          line(ctx, col, [sx - a + off, sy - a + off], [sx + a + off, sy + a + off], w2); line(ctx, col, [sx - a + off, sy + a + off], [sx + a + off, sy - a + off], w2);
        }
        circle(ctx, [255, 225, 110], [sx, sy], r, Math.max(1, 2 * z));
        if (z > .45) { ctx.font = '12px system-ui, sans-serif'; ctx.fillStyle = 'rgb(255,235,160)'; ctx.textAlign = 'center'; ctx.fillText('Buried treasure', sx, sy + 22 * z + 12); ctx.textAlign = 'start'; }
      } else if (!post && this.w.isVisible(m.hex)) {
        if (m.kind === 'bottle') {
          const ang = bob * .35, cs = Math.cos(ang), sn = Math.sin(ang);
          const rp = (x: number, y: number): [number, number] => [sx + (x * cs - y * sn) * z * 1.5, sy + bob * 2 * z + (x * sn + y * cs) * z * 1.5];
          const body = [rp(-9, -3), rp(3, -3), rp(6, -1.6), rp(9, -1.6), rp(9, 1.6), rp(6, 1.6), rp(3, 3), rp(-9, 3)];
          ctx.fillStyle = 'rgb(150,226,206)'; ctx.strokeStyle = 'rgb(60,120,110)'; ctx.beginPath(); body.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = 'rgb(238,214,160)'; ctx.beginPath(); [rp(-7, -1.5), rp(1, -1.5), rp(1, 1.5), rp(-7, 1.5)].forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.fill();
          circle(ctx, [150, 100, 56], rp(10, 0), Math.max(2, 1.9 * z));
        } else {
          const by = sy + bob * 2 * z;
          for (let i = 0; i < 3; i++) rect(ctx, i % 2 ? [138, 96, 54] : [116, 78, 44], sx - 13 * z + i * 9 * z, by - 2 * z, 8.4 * z, 11 * z, 0, 2);
          circle(ctx, [236, 190, 152], [sx, by - 11 * z], 3.4 * z); rect(ctx, [220, 90, 70], sx - 3.6 * z, by - 8 * z, 7.2 * z, 7 * z, 0, 2);
          const wv = Math.sin(t * 8 + m.phase); line(ctx, [236, 190, 152], [sx + 3 * z, by - 7 * z], [sx + (8 + 3 * wv) * z, by - 15 * z + 2 * wv * z], Math.max(2, 2 * z));
          if (Math.floor(t / 1.4 + m.phase) % 2 === 0) {
            ctx.font = 'bold 13px system-ui, sans-serif'; const tw = ctx.measureText('HELP!').width + 12; rect(ctx, [200, 40, 40], sx - tw / 2, by - 28 * z - 10, tw, 20, 0, 6);
            ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText('HELP!', sx, by - 28 * z + 4); ctx.textAlign = 'start';
          }
        }
      }
      if (m.prog > 0 && m.need > 0 && post === (m.kind === 'treasure')) {
        const fr = clamp(m.prog / m.need, 0, 1), rr = 22 * z;
        ctx.strokeStyle = 'rgb(20,40,50)'; ctx.lineWidth = Math.max(2, 5 * z); ctx.beginPath(); ctx.arc(sx, sy, rr, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = 'rgb(130,255,150)'; ctx.beginPath(); ctx.arc(sx, sy, rr, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(fr, .02)); ctx.stroke();
      }
    }
  }

  private drawParticle(ctx: CanvasRenderingContext2D, p: Particle) {
    const cam = this.cam, z = cam.z; let [sx, sy] = cam.w2s([p.x, p.y]); sy -= p.h * z;
    if (sx < -60 || sy < -60 || sx > cam.vw + 60 || sy > cam.vh + 60) return;
    const k = Math.max(0, p.life / p.max);
    switch (p.kind) {
      case 'drop': circle(ctx, p.col, [sx, sy], Math.max(1, p.r * z)); break;
      case 'pellet': circle(ctx, p.col, [sx, sy], Math.max(1, p.r * z * (.5 + k * .6))); break;
      case 'spark': circle(ctx, p.col, [sx, sy], Math.max(1, p.r * z * (.4 + k))); break;
      case 'ember': circle(ctx, mix([255, 90, 20], [255, 220, 120], k), [sx, sy], Math.max(1, p.r * z * (.5 + k * .6))); break;
      case 'wood': rect(ctx, p.col, sx, sy, Math.max(2, p.r * z), Math.max(2, p.r * z * .5)); break;
      case 'bubble': circle(ctx, [210, 240, 250], [sx, sy], Math.max(1, p.r * z), 1); break;
      case 'shred': {                                              // torn sail cloth: spinning pale triangle
        const r = Math.max(1.4, p.r * z); ctx.save(); ctx.translate(sx, sy); ctx.rotate(p.rot); ctx.fillStyle = rgb(p.col, clamp(k * 1.5, 0, 1));
        ctx.beginPath(); ctx.moveTo(r, 0); ctx.lineTo(-r * .7, r * .55); ctx.lineTo(-r * .5, -r * .6); ctx.closePath(); ctx.fill(); ctx.restore(); break;
      }
      case 'smoke': { const r = clamp(p.r * (1 + (1 - k) * 2.2) * z, 2, 60), g = softCircle(r, p.col); ctx.globalAlpha = .59 * k; ctx.drawImage(g as CanvasImageSource, sx - g.width / 2, sy - g.height / 2); ctx.globalAlpha = 1; break; }
      case 'fire': circle(ctx, mix([200, 40, 20], [255, 210, 70], k), [sx, sy], Math.max(1, p.r * (.3 + k) * z)); break;
      case 'flash': { const r = p.r * (1.2 - k * .6) * z; circle(ctx, [255, 240, 170], [sx, sy], r); circle(ctx, [255, 170, 60], [sx, sy], r * .6); break; }
      case 'ring': { const r = (p.r * (1 - k) + 5) * z; ctx.strokeStyle = rgb(mix([40, 120, 170], [240, 252, 255], k)); ctx.lineWidth = Math.max(1, 2 * z); ctx.beginPath(); ctx.ellipse(sx, sy, r, r * .6, 0, 0, Math.PI * 2); ctx.stroke(); break; }
      case 'shock': { const r = (p.r * (1 - k * k) + 6) * z; ctx.strokeStyle = rgb(p.col, clamp(k * 1.25, 0, 1) * .85); ctx.lineWidth = Math.max(1.2, (1.5 + 4 * k) * z); ctx.beginPath(); ctx.ellipse(sx, sy, r, r * .62, 0, 0, Math.PI * 2); ctx.stroke(); break; }
      case 'scorch': {                                             // scorch decal on the sea
        const r = p.r * z * (1.05 - .12 * k), a = (.5 * clamp(k * 1.5, 0, 1)).toFixed(3);
        ctx.fillStyle = `rgba(4,12,26,${a})`; ctx.beginPath(); ctx.ellipse(sx, sy, r, r * .6, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(sx + r * .2, sy - r * .1, r * .58, r * .4, 0, 0, Math.PI * 2); ctx.fill(); break;
      }
      case 'streak': { const len = p.r * z * (1 - k * .6); ctx.strokeStyle = rgb(p.col, clamp(k * 1.6, 0, 1)); ctx.lineWidth = Math.max(1, 1.4 * z); ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + Math.cos(p.rot) * len, sy + Math.sin(p.rot) * len); ctx.stroke(); break; }
      case 'order': { const r = (24 - 16 * k) * z; ctx.strokeStyle = rgb(p.col); ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(sx, sy, r, r * .6, 0, 0, Math.PI * 2); ctx.stroke(); break; }
      case 'foam': { const r = Math.max(1, p.r * z * (.45 + .65 * k)); ctx.globalAlpha = .75 * k; circle(ctx, p.col, [sx, sy], r); ctx.globalAlpha = 1; break; }
      case 'burst': { const r = (p.r * (1 - k) + 8) * z; ctx.strokeStyle = rgb(p.col, clamp(k * 1.3, 0, 1)); ctx.lineWidth = Math.max(2, (2 + 4 * k) * z); ctx.beginPath(); ctx.ellipse(sx, sy, r, r * .62, 0, 0, Math.PI * 2); ctx.stroke(); break; }
    }
  }

  private drawFloaty(ctx: CanvasRenderingContext2D, f: Floaty) {
    const z = this.cam.z, [sx, sy0] = this.cam.w2s([f.x, f.y]);
    if (sx < -80 || sx > this.cam.vw + 80 || sy0 < -80 || sy0 > this.cam.vh + 80) return;
    const sy = sy0 - 30 * z, pop = 1 + .35 * clamp(1 - (1.4 - f.life) / .18, 0, 1);
    ctx.save(); ctx.globalAlpha = Math.min(1, f.life / .35); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = f.small ? 'bold 11px system-ui, sans-serif' : 'bold 14px system-ui, sans-serif';
    ctx.translate(sx, sy); ctx.scale(pop, pop);
    ctx.lineJoin = 'round'; ctx.lineWidth = f.small ? 3 : 3.6; ctx.strokeStyle = 'rgba(8,12,22,0.9)'; ctx.strokeText(f.text, 0, 0);
    ctx.fillStyle = rgb(f.col); ctx.fillText(f.text, 0, 0);
    ctx.restore(); ctx.textBaseline = 'alphabetic';
  }

  private drawBubble(ctx: CanvasRenderingContext2D, s: ShipView) {
    if (!s.say || !s.alive) return;
    const z = this.cam.z, [sx, sy] = this.cam.w2s([s.x, s.y]);
    ctx.font = '12px system-ui, sans-serif'; const tw = ctx.measureText(s.say.text).width, bw = tw + 18, bh = 22, x = sx - bw / 2, y = sy - 38 * z - 16 - bh;
    ctx.globalAlpha = clamp(s.say.t / .4, 0, 1);
    rect(ctx, [250, 246, 232], x, y, bw, bh, 0, 8); rect(ctx, FCOL[s.f] ?? FCOL[NEUTRAL]!, x, y, bw, bh, 2, 8);
    ctx.fillStyle = 'rgb(250,246,232)'; ctx.beginPath(); ctx.moveTo(sx - 5, y + bh - 1); ctx.lineTo(sx + 5, y + bh - 1); ctx.lineTo(sx, y + bh + 7); ctx.fill();
    ctx.fillStyle = 'rgb(30,24,20)'; ctx.fillText(s.say.text, x + 9, y + 15); ctx.globalAlpha = 1;
  }

  /** Where the minimap (or, when hidden, its "Map" button) is, in CSS pixels. */
  minimapRect(): { x: number; y: number; w: number; h: number } {
    this.mini.layout(this.cam.vw, this.cam.vh, this.compact);
    return this.mini.visible ? this.mini.rect() : this.mini.restoreBtn();      // hidden: the little "Map" button still reserves its corner
  }
  private drawMinimap(ctx: CanvasRenderingContext2D) {
    const m = this.mini; m.layout(this.cam.vw, this.cam.vh, this.compact);
    if (!m.visible) {
      const b = m.restoreBtn(); rect(ctx, [8, 22, 38, 215], b.x, b.y, b.w, b.h, 0, 8); rect(ctx, [90, 150, 200], b.x, b.y, b.w, b.h, 2, 8);
      ctx.font = 'bold 14px system-ui, sans-serif'; ctx.fillStyle = '#e8f1f8'; ctx.textAlign = 'center'; ctx.fillText('Map', b.x + b.w / 2, b.y + 20); ctx.textAlign = 'start'; return;
    }
    const r = m.rect(), w = this.w, hb = m.handle(), cb = m.closeBtn(), hc = this.highContrast;
    rect(ctx, [8, 22, 38, 200], r.x - 4, r.y - 4, r.w + 8, r.h + 8, 0, 8);
    ctx.globalAlpha = .88; ctx.drawImage(this.terrain.mini as CanvasImageSource, r.x, r.y, r.w, r.h); ctx.drawImage(this.fog.fog as CanvasImageSource, r.x, r.y, r.w, r.h); ctx.globalAlpha = 1;
    rect(ctx, [90, 150, 200], r.x - 4, r.y - 4, r.w + 8, r.h + 8, 2, 8);
    rect(ctx, [8, 22, 38, 215], hb.x, hb.y, hb.w + 24, hb.h);                                  // grab bar
    for (let i = 0; i < 3; i++) for (let k = 0; k < 2; k++) circle(ctx, [150, 180, 210], [hb.x + hb.w / 2 - 10 + i * 10, hb.y + 7 + k * 7], 1.6);
    line(ctx, [200, 215, 230], [cb.x + 8, cb.y + 6], [cb.x + 16, cb.y + 15], 2); line(ctx, [200, 215, 230], [cb.x + 8, cb.y + 15], [cb.x + 16, cb.y + 6], 2);
    const mx = (wx: number) => r.x + wx / WORLD_W * r.w, my = (wy: number) => r.y + wy / WORLD_H * r.h;
    for (const [wx, wy, wr] of w.storms) {                  // 0.15 weather: translucent storm discs
      const px = mx(wx), py = my(wy), rx = wr / WORLD_W * r.w, ry = wr / WORLD_H * r.h;
      if (px + rx < r.x || px - rx > r.x + r.w || py + ry < r.y || py - ry > r.y + r.h) continue;
      ctx.fillStyle = 'rgba(12,26,48,0.42)'; ctx.beginPath(); ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(150,190,230,0.26)'; ctx.lineWidth = 1; ctx.stroke();
    }
    for (const k of w.krakens) {                            // 0.16 krakens: green ring (hollow while lurking) on explored hexes
      if (!w.isExplored(k.hex)) continue;
      const c = hexCenter(k.hex), px = mx(c[0]), py = my(c[1]);
      circle(ctx, [4, 20, 16], [px, py], 3.4);
      if (k.active) circle(ctx, [110, 232, 160], [px, py], 2.4);
      else { ctx.strokeStyle = 'rgba(110,232,160,0.8)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(px, py, 2.2, 0, Math.PI * 2); ctx.stroke(); }
    }
    for (const h of w.whirls) {                             // whirlpools: tiny cyan swirl dots on explored hexes
      if (!w.isExplored(h)) continue;
      const c = hexCenter(h), px = mx(c[0]), py = my(c[1]);
      circle(ctx, [8, 26, 46], [px, py], 2.6); circle(ctx, [142, 232, 248], [px, py], 1.6);
    }
    for (const c of w.convoys.values()) {                   // 0.16 convoys: gold square rimmed by the escort's colour
      const px = mx(c.x), py = my(c.y), col = FCOL[c.escort] ?? FCOL[NEUTRAL]!;
      rect(ctx, [0, 0, 0], px - 3.4, py - 3.4, 6.8, 6.8, 1.4, 2);
      rect(ctx, [245, 214, 96], px - 2, py - 2, 4, 4);
      if (c.escort !== NEUTRAL) rect(ctx, col, px - 3.4, py - 3.4, 6.8, 6.8, 1.4, 2);
    }
    for (const t of w.towns.values()) {                     // towns: square markers sized by tier (bigger for home ports)
      const c = hexCenter(t.hex), tx = mx(c[0]), ty = my(c[1]), q = 3 + t.tier * 1.15 + (t.kind === 'home' ? .9 : 0);
      rect(ctx, [0, 0, 0], tx - q - 1.5, ty - q - 1.5, (q + 1.5) * 2, (q + 1.5) * 2);
      rect(ctx, FCOL[t.owner] ?? FCOL[NEUTRAL]!, tx - q, ty - q, q * 2, q * 2);
      if (hc) rect(ctx, [255, 255, 255], tx - q - 1.5, ty - q - 1.5, (q + 1.5) * 2, (q + 1.5) * 2, 1);
    }
    for (const s of w.structs.values()) {                   // 0.15 structures: squares sized by kind; hollow when stale
      if (!w.isExplored(s.hex)) continue;
      const c = hexCenter(s.hex), px = mx(c[0]), py = my(c[1]), q = s.kind === 'fort' ? 3.4 : s.kind === 'dock' ? 2.5 : 1.9;
      const col = FCOL[s.owner] ?? FCOL[NEUTRAL]!;
      if (s.visible) {
        rect(ctx, [0, 0, 0], px - q - 1.4, py - q - 1.4, (q + 1.4) * 2, (q + 1.4) * 2);
        rect(ctx, col, px - q, py - q, q * 2, q * 2);
        if (hc) rect(ctx, [255, 255, 255], px - q - 1.4, py - q - 1.4, (q + 1.4) * 2, (q + 1.4) * 2, 1);
      } else {
        rect(ctx, [0, 0, 0], px - q - 1.2, py - q - 1.2, (q + 1.2) * 2, (q + 1.2) * 2, 1.4);
        rect(ctx, [col[0], col[1], col[2], 150], px - q, py - q, q * 2, q * 2, 1.4);
      }
    }
    for (const ms of w.missions) {                          // mission markers with a dark halo for readability
      const c = hexCenter(ms.hex), gx = mx(c[0]), gy = my(c[1]), q = ms.big ? 4.2 : 3.2;
      const col: RGB = ms.kind === 'treasure' ? [255, 70, 60] : ms.kind === 'castaway' ? [255, 255, 255] : [150, 226, 206];
      circle(ctx, [6, 10, 18], [gx, gy], q + 1.8);
      line(ctx, col, [gx - q, gy - q], [gx + q, gy + q], 2); line(ctx, col, [gx - q, gy + q], [gx + q, gy - q], 2);
    }
    for (const g of w.gifts) { const c = hexCenter(g.hex), gx = mx(c[0]), gy = my(c[1]); circle(ctx, [20, 16, 40], [gx, gy], 3.2); circle(ctx, GIFT_DOT[g.kind] ?? GIFT_DOT['gold']!, [gx, gy], 2.2); }
    for (const p of this.pings) {
      const k = clamp(p.t / 3, 0, 1), px = mx(p.x), py = my(p.y), rr = 2.5 + (1 - k) * 9;
      ctx.strokeStyle = rgb(p.col, Math.min(1, k * 1.5)); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(px, py, rr, 0, Math.PI * 2); ctx.stroke();
      circle(ctx, p.col, [px, py], 2.5);
    }
    for (const s of w.ships.values()) if (s.alive && s.own) {   // our own ships' orders: route line + destination / goal markers
      const ox = mx(s.x), oy = my(s.y);
      if (s.path.length) { const c = hexCenter(s.path[s.path.length - 1]!); line(ctx, [255, 246, 165], [ox, oy], [mx(c[0]), my(c[1])], 1); if (!s.goal) circle(ctx, [255, 242, 150], [mx(c[0]), my(c[1])], 2.2); }
      if (s.goal) {
        const gx = mx(s.goal[0]), gy = my(s.goal[1]), col: RGB = s.mode === 'attack' ? [255, 80, 66] : s.mode === 'guard' ? [110, 190, 255] : [255, 214, 80];
        circle(ctx, [6, 10, 18], [gx, gy], 4.4); circle(ctx, col, [gx, gy], 3.2, 1.6);
      }
    }
    for (const s of w.ships.values()) if (s.alive) {            // ship-class glyphs (sloop triangle, brig square, galleon diamond)
      const gx = mx(s.x), gy = my(s.y), r0 = s.kind === 'galleon' ? 4.6 : s.kind === 'sloop' ? 3.1 : 3.7;
      classGlyph(ctx, s.kind, gx, gy, r0 * (hc ? 1.22 : 1), FCOL[s.f] ?? FCOL[NEUTRAL]!);
      if (s.f === w.me) circle(ctx, [255, 255, 255], [gx, gy], r0 + 3, 1);
    }
    const c = this.cam; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.strokeRect(mx(c.x), my(c.y), c.vw / c.z / WORLD_W * r.w, c.vh / c.z / WORLD_H * r.h);
  }
}
void FDARK;
