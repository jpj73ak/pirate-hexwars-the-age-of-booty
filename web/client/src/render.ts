// World renderer: terrain, towns, ships, cannonballs, particles, floating text, fog and minimap. Draws a ClientWorld; never changes it.
import { FCOL, FDARK, HEX, K, NEUTRAL, WORLD_H, WORLD_W, clamp, hexCenter, hexPoly, lerp, mix, rgb, type Hex, type RGB } from './core';
import { Camera } from './camera';
import type { ClientWorld, GiftView, ShipView, TownView } from './world';
import { townMaxHp } from './world';
import { buildTerrain, type Terrain } from './art/terrain';
import { shipSprites } from './art/ship';
import { TOWN_KK, townSprite } from './art/town';
import { portrait } from './art/portrait';
import { drawFireworks, drawSnow, giftBox } from './art/festive';
import { skull, softCircle } from './art/helpers';
import { FogPainter } from './fogpaint';
import { MiniMap } from './minimap';
import { circle, css, ellipse, line, rect, type Ctx } from './draw';
import type { GameEvent } from './protocol';

interface Particle { kind: string; x: number; y: number; h: number; vx: number; vy: number; vh: number; life: number; max: number; r: number; col: RGB }
interface Floaty { x: number; y: number; life: number; text: string; col: RGB; small: boolean }
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export class Renderer {
  readonly cam = new Camera(); readonly mini = new MiniMap();
  readonly terrain: Terrain; readonly fog = new FogPainter(); private terrainScale: number;
  particles: Particle[] = []; floaties: Floaty[] = [];
  time = 0; showGrid = false; drawMs = 0; compact = false;
  private ctx: Ctx;

  constructor(readonly canvas: HTMLCanvasElement, readonly w: ClientWorld) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    const lowMem = ((navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 4) < 3;
    this.terrainScale = lowMem ? 0.6 : 1;
    this.terrain = buildTerrain(w.cells, w.order, w.artSeed, this.terrainScale);
    const home = w.townAt([0, 0]);
    void home;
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
      else if (k === 'splash') this.splash(pos, ev['big'] !== false);
      else if (k === 'impact') this.impact(pos);
      else if (k === 'muzzle') this.muzzle(pos, ev['toward'] as [number, number] | undefined);
      else if (k === 'sunk') for (let i = 0; i < Number(ev['n'] ?? 20); i++) this.debris(pos);
      else if (k === 'capture') { const c = FCOL[Number(ev['faction'])] ?? FCOL[NEUTRAL]!; for (let i = 0; i < 40; i++) this.spark(pos, c); for (let i = 0; i < 30; i++) this.debris(pos); }
      else if (k === 'order') this.add('order', pos, 0, 0, 0, 0, .7, 0, (ev['col'] as RGB) ?? [255, 255, 160]);
      else if (k === 'mission_done') { this.add('order', pos, 0, 0, 0, 0, .7, 0, [255, 225, 120]); for (let i = 0; i < 26; i++) this.spark(pos, [255, 220, 100]); }
      else if (k === 'gift') { const c = FCOL[Number(ev['faction'])] ?? [255, 215, 90]; for (let i = 0; i < 26; i++) this.spark(pos, i % 3 ? c : [255, 225, 120]); this.add('order', pos, 0, 0, 0, 0, .7, 0, [255, 225, 140]); }
      else if (k === 'fireworks') for (let i = 0; i < Number(ev['n'] ?? 18); i++) this.spark(pos, [255, 246, 215]);
    }
    if (this.particles.length > 900) this.particles.splice(0, this.particles.length - 900);
  }
  private add(kind: string, p: readonly [number, number], vx: number, vy: number, h: number, vh: number, life: number, r: number, col: RGB) {
    this.particles.push({ kind, x: p[0], y: p[1], h, vx, vy, vh, life, max: life, r, col });
  }
  splash(p: [number, number], big: boolean) {
    this.add('ring', p, 0, 0, 0, 0, .7, big ? 26 : 18, [255, 255, 255]);
    for (let i = 0; i < (big ? 12 : 7); i++) { const a = Math.random() * 6.28, s = rnd(15, 55); this.add('drop', p, Math.cos(a) * s, Math.sin(a) * s * .5, 0, rnd(60, 130), .7, rnd(1.5, 3), [220, 245, 255]); }
  }
  impact(p: [number, number]) {
    this.splash(p, true); this.add('flash', p, 0, 0, 6, 0, .2, 13, [255, 255, 255]);
    for (let i = 0; i < 8; i++) { const a = Math.random() * 6.28, s = rnd(20, 90); this.add('fire', p, Math.cos(a) * s, Math.sin(a) * s * .6, 6, 40, rnd(.3, .6), rnd(3, 6), [255, 200, 60]); }
    for (let i = 0; i < 3; i++) this.add('smoke', p, rnd(-14, 14), rnd(-10, 4), 8, 0, rnd(.6, 1), 6, [80, 80, 85]);
  }
  muzzle(p: [number, number], toward?: [number, number]) {
    this.add('flash', p, 0, 0, 6, 0, .12, 9, [255, 255, 255]);
    const a = toward ? Math.atan2(toward[1] - p[1], toward[0] - p[0]) : 0;
    for (let i = 0; i < 5; i++) { const s = rnd(10, 40); this.add('smoke', p, Math.cos(a) * s + rnd(-8, 8), Math.sin(a) * s + rnd(-8, 8), 6, 0, rnd(.7, 1.2), 7, [225, 225, 225]); }
  }
  debris(p: [number, number]) {
    const a = Math.random() * 6.28, s = rnd(20, 100);
    this.add('wood', p, Math.cos(a) * s, Math.sin(a) * s * .6, 4, rnd(40, 120), rnd(.6, 1.3), rnd(4, 8), [110, 76, 44]);
    this.add('fire', p, Math.cos(a) * s * .3, Math.sin(a) * s * .2, 4, 30, rnd(.4, .9), rnd(4, 8), [255, 160, 50]);
  }
  spark(p: [number, number], col: RGB) { const a = Math.random() * 6.28, s = rnd(20, 70); this.add('spark', p, Math.cos(a) * s, Math.sin(a) * s * .5, 10, rnd(40, 110), rnd(.5, 1), 2.2, col); }

  update(dt: number) {
    this.time += dt;
    for (const p of this.particles) {
      p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.kind === 'drop' || p.kind === 'wood' || p.kind === 'spark') { p.vh -= 260 * dt; p.h += p.vh * dt; }
      else if (p.kind === 'bubble') p.h += 10 * dt;
      else if (p.kind === 'smoke') { p.vx *= .96; p.vy *= .96; p.h += 8 * dt; }
    }
    this.particles = this.particles.filter(p => p.life > 0);
    for (const f of this.floaties) { f.life -= dt; f.y -= 28 * dt; }
    this.floaties = this.floaties.filter(f => f.life > 0);
    // cosmetic smoke from badly damaged ships and cannonball trails
    for (const s of this.w.ships.values()) {
      if (s.alive && s.hp < s.maxHp * .35 && Math.random() < dt * 7) this.add('smoke', [s.x + rnd(-8, 8), s.y + rnd(-5, 5)], 6, -4, 10, 0, 1.1, 5, [60, 60, 64]);
      if (!s.alive && s.sinkT > 0 && Math.random() < dt * 14) this.add('bubble', [s.x + rnd(-14, 14), s.y + rnd(-8, 8)], 0, 0, 0, 0, .9, rnd(2, 4), [255, 255, 255]);
    }
    for (const sh of this.w.shots) if (Math.random() < .5) { const [x, y, h] = this.w.shotPos(sh); this.add('smoke', [x, y], 0, 0, h, 0, .4, 3, [200, 200, 205]); }
  }

  // ---- drawing
  draw(sel: ReadonlySet<number>, dpr: number) {
    const t0 = performance.now();
    const ctx = this.ctx as CanvasRenderingContext2D, cam = this.cam, z = cam.z, w = this.w;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const vw = cam.vw, vh = cam.vh;
    ctx.fillStyle = '#0e3c6e'; ctx.fillRect(0, 0, vw, vh);
    // terrain (only the part on screen)
    const sc = this.terrainScale;
    const sx0 = Math.max(0, cam.x), sy0 = Math.max(0, cam.y), sx1 = Math.min(WORLD_W, cam.x + vw / z), sy1 = Math.min(WORLD_H, cam.y + vh / z);
    if (sx1 > sx0 && sy1 > sy0) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.terrain.art as CanvasImageSource, sx0 * sc, sy0 * sc, (sx1 - sx0) * sc, (sy1 - sy0) * sc, (sx0 - cam.x) * z, (sy0 - cam.y) * z, (sx1 - sx0) * z, (sy1 - sy0) * z);
    }
    // shimmering water
    ctx.strokeStyle = 'rgb(190,235,245)'; ctx.lineWidth = 1; ctx.beginPath();
    for (const [x, y, ph] of this.terrain.sparkles) {
      if (x < cam.x - 10 || x > cam.x + vw / z || y < cam.y - 10 || y > cam.y + vh / z) continue;
      const v = Math.sin(this.time * 1.6 + ph); if (v <= .55) continue;
      const [px, py] = cam.w2s([x, y]), ww = (4 + 4 * v) * z; ctx.moveTo(px - ww, py); ctx.lineTo(px + ww, py);
    }
    ctx.stroke();
    if (this.showGrid) { ctx.strokeStyle = 'rgba(160,215,235,0.6)'; for (const h of w.order) { const c = hexCenter(h); if (c[0] < cam.x - HEX || c[0] > cam.x + vw / z + HEX || c[1] < cam.y - HEX || c[1] > cam.y + vh / z + HEX) continue; this.path(ctx, hexPoly(c)); ctx.stroke(); } }
    // wreck glints
    for (const h of w.wrecks) {
      if (w.looted.has(`${h[0]},${h[1]}`) || !w.isExplored(h)) continue;
      const [px, py] = cam.w2s(hexCenter(h)), k = .5 + .5 * Math.sin(this.time * 4 + h[0]);
      circle(ctx, [255, 225, 110], [px + 8 * z, py - 4 * z], Math.max(1, (2 + 2 * k) * z));
    }
    for (const t of w.towns.values()) this.drawTown(ctx, t);
    for (const g of w.gifts) this.drawGift(ctx, g);
    this.drawMissions(ctx, false);
    const ships = [...w.ships.values()].sort((a, b) => a.y - b.y);
    for (const s of ships) this.drawShip(ctx, s, sel.has(s.id));
    for (const s of w.shots) this.drawShot(ctx, s);
    // fog sits above the world, below effects that should stay visible only where we can see
    this.drawFog(ctx);
    this.drawMissions(ctx, true);
    for (const p of this.particles) this.drawParticle(ctx, p);
    for (const f of this.floaties) this.drawFloaty(ctx, f);
    for (const s of ships) this.drawBubble(ctx, s);
    drawFireworks(ctx, cam.vw, cam.vh, this.time);
    drawSnow(ctx, cam.vw, cam.vh, this.time, 80);
    this.drawMinimap(ctx);
    this.drawMs = performance.now() - t0;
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
    const cam = this.cam, z = cam.z, [sx, sy] = cam.w2s(hexCenter(t.hex));
    if (sx < -160 || sy < -160 || sx > cam.vw + 160 || sy > cam.vh + 160) return;
    const col = FCOL[t.owner] ?? FCOL[NEUTRAL]!;
    const r = HEX * 2 * z * 1.05;                      // visual radius ring
    ctx.fillStyle = css([col[0], col[1], col[2], 26]); ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = css([col[0], col[1], col[2], 110]); ctx.lineWidth = Math.max(1, 2 * z); ctx.stroke();
    const spr = townSprite(t.owner, t.kind, t.tier), sz = spr.width * z / TOWN_KK / 2 * 1.0;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(spr as CanvasImageSource, sx - sz, sy - sz, sz * 2, sz * 2);
    if (t.flash > 0) { ctx.globalAlpha = .45; ctx.drawImage(spr as CanvasImageSource, sx - sz, sy - sz, sz * 2, sz * 2); ctx.globalAlpha = 1; }
    const ph = 26 * z; line(ctx, [50, 40, 30], [sx, sy - 4 * z], [sx, sy - 4 * z - ph], Math.max(1, 2 * z));
    const wv = Math.sin(this.time * 5 + t.id) * 3 * z, fx = sx, fy = sy - 4 * z - ph;
    const flag: Array<[number, number]> = [[fx, fy], [fx + 16 * z, fy + 4 * z + wv], [fx, fy + 10 * z]];
    if (t.kind === 'lair') { ctx.fillStyle = 'rgb(25,25,30)'; ctx.beginPath(); flag.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.fill(); skull(ctx, fx + 6 * z, fy + 5 * z, Math.max(2, 2.5 * z)); }
    else { ctx.fillStyle = rgb(col); ctx.beginPath(); flag.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.fill(); }
    if (t.visible) {            // live health only while we can actually see the town
      const bw = 52 * z, f = clamp(t.hp / townMaxHp(t), 0, 1), by = sy + 34 * z;
      rect(ctx, [12, 18, 26], sx - bw / 2 - 1, by - 1, bw + 2, 8, 0, 3); rect(ctx, col, sx - bw / 2, by, bw * f, 6, 0, 2);
      rect(ctx, [255, 255, 255], sx - bw / 2 - 1, by - 1, bw + 2, 8, 1, 3);
      for (let i = 0; i < t.tier; i++) { circle(ctx, [250, 205, 70], [sx - bw / 2 + 5 + i * 10, by - 6 * z - 2], Math.max(2, 3 * z)); }
    }
    if (z > .55) { ctx.font = `${Math.round(12)}px system-ui, sans-serif`; ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.shadowColor = '#000'; ctx.shadowBlur = 3; ctx.fillText(t.name, sx, sy + 34 * z + 22); ctx.shadowBlur = 0; ctx.textAlign = 'start'; }
  }

  private drawShip(ctx: CanvasRenderingContext2D, s: ShipView, selected: boolean) {
    const cam = this.cam, z = cam.z, [sx, sy] = cam.w2s([s.x, s.y]);
    if (sx < -120 || sy < -120 || sx > cam.vw + 120 || sy > cam.vh + 120) return;
    const spr = shipSprites(s.f, s.sails, s.cannons, s.hull);
    const bob = Math.sin(this.time * 2.2 + s.idx * 1.7 + s.f), ang = s.heading + bob * 1.4 * Math.PI / 180;
    const W = spr.sprite.width, H = spr.sprite.height, k = z / K;
    ctx.imageSmoothingEnabled = true;
    if (!s.alive) {
      if (s.sinkT <= 0) return;
      const kk = s.sinkT / 2.0;
      ctx.save(); ctx.globalAlpha = kk; ctx.translate(sx, sy + (1 - kk) * 8 * z); ctx.rotate(ang + (1 - kk) * 35 * Math.PI / 180); ctx.scale(k * (.55 + .45 * kk), k * (.55 + .45 * kk));
      ctx.drawImage(spr.sprite as CanvasImageSource, -W / 2, -H / 2); ctx.restore(); return;
    }
    if (selected) {
      const rr = 34 * z; ctx.strokeStyle = 'rgb(255,240,130)'; ctx.lineWidth = Math.max(2, 2 * z); ctx.beginPath(); ctx.ellipse(sx, sy, rr, rr * .62, 0, 0, Math.PI * 2); ctx.stroke();
      for (let i = 0; i < 4; i++) { const a = this.time * 1.5 + i * Math.PI / 2; circle(ctx, [255, 255, 200], [sx + Math.cos(a) * rr, sy + Math.sin(a) * rr * .62], Math.max(2, 3 * z)); }
    }
    ctx.save(); ctx.translate(sx + 5 * z, sy + 8 * z); ctx.rotate(ang); ctx.scale(k, k); ctx.drawImage(spr.shadow as CanvasImageSource, -W / 2, -H / 2); ctx.restore();
    ctx.save(); ctx.translate(sx, sy + bob * z); ctx.rotate(ang); ctx.scale(k * (1 + .012 * bob), k * (1 + .012 * bob)); ctx.drawImage(spr.sprite as CanvasImageSource, -W / 2, -H / 2);
    if (s.flash > 0) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = .45; ctx.drawImage(spr.sprite as CanvasImageSource, -W / 2, -H / 2); }
    ctx.restore();
    const bw = Math.max(30, 46 * z), f = clamp(s.hp / s.maxHp, 0, 1), by = sy - 38 * z;
    rect(ctx, [12, 18, 26], sx - bw / 2 - 1, by - 1, bw + 2, 7, 0, 3);
    rect(ctx, f > .5 ? [90, 220, 100] : f > .25 ? [240, 200, 60] : [235, 70, 55], sx - bw / 2, by, bw * f, 5, 0, 2);
    rect(ctx, FCOL[s.f] ?? FCOL[NEUTRAL]!, sx - bw / 2 - 1, by - 1, bw + 2, 7, 1, 3);
    const tot = s.sails + s.cannons + s.hull; for (let i = 0; i < tot; i++) circle(ctx, [255, 215, 80], [sx - bw / 2 + 3 + i * 6, by - 6], 2);
    if (s.chill > 0) {
      ctx.save(); ctx.globalAlpha = Math.min(.75, s.chill / 2.5); ctx.strokeStyle = 'rgb(255,224,120)'; ctx.lineWidth = Math.max(1, 2 * z); ctx.beginPath(); ctx.ellipse(sx, sy, 38 * z, 24 * z, 0, 0, Math.PI * 2); ctx.stroke();
      for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + this.time * .8; circle(ctx, i % 2 ? [255, 130, 190] : [140, 230, 255], [sx + Math.cos(a) * 33 * z, sy + Math.sin(a) * 20 * z], Math.max(1, 1.7 * z)); }
      ctx.restore();
    }
    if (s.captain === 'Father Time' || s.captain === 'Baby New Year') {
      const bdg = portrait(s.captain, 24, s.f); ctx.drawImage(bdg as CanvasImageSource, sx - 12, by - 36);
      circle(ctx, [255, 226, 130], [sx, by - 24], 12, 1);
    }
  }

  private drawShot(ctx: CanvasRenderingContext2D, s: { x0: number; y0: number; x1: number; y1: number; t: number; firework?: boolean }) {
    const t = Math.min(1, s.t), z = this.cam.z, h = 26 * Math.sin(t * Math.PI);
    const [sx, sy] = this.cam.w2s([lerp(s.x0, s.x1, t), lerp(s.y0, s.y1, t)]);
    if (s.firework) {
      circle(ctx, [255, 110, 120], [sx, sy - h * z], Math.max(2, 5.5 * z));
      circle(ctx, [255, 224, 130], [sx, sy - h * z], Math.max(2, 4.0 * z));
      circle(ctx, [255, 252, 220], [sx - 1.5 * z, sy - h * z - 1.5 * z], Math.max(1, 1.6 * z));
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + this.time * 4; circle(ctx, [140, 230, 255], [sx + Math.cos(a) * 6 * z, sy - h * z + Math.sin(a) * 6 * z], Math.max(1, 1.3 * z)); }
    } else {
      ellipse(ctx, [12, 60, 100], sx - 3 * z, sy - 1.5 * z, 6 * z, 3 * z);
      circle(ctx, [18, 18, 22], [sx, sy - h * z], Math.max(2, 4.5 * z)); circle(ctx, [120, 124, 136], [sx - z, sy - h * z - z], Math.max(1, 1.6 * z));
    }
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
      case 'spark': circle(ctx, p.col, [sx, sy], Math.max(1, p.r * z * (.4 + k))); break;
      case 'wood': rect(ctx, p.col, sx, sy, Math.max(2, p.r * z), Math.max(2, p.r * z * .5)); break;
      case 'bubble': circle(ctx, [210, 240, 250], [sx, sy], Math.max(1, p.r * z), 1); break;
      case 'smoke': { const r = clamp(p.r * (1 + (1 - k) * 2.2) * z, 2, 60), g = softCircle(r, p.col); ctx.globalAlpha = .59 * k; ctx.drawImage(g as CanvasImageSource, sx - g.width / 2, sy - g.height / 2); ctx.globalAlpha = 1; break; }
      case 'fire': circle(ctx, mix([200, 40, 20], [255, 210, 70], k), [sx, sy], Math.max(1, p.r * (.3 + k) * z)); break;
      case 'flash': { const r = p.r * (1.2 - k * .6) * z; circle(ctx, [255, 240, 170], [sx, sy], r); circle(ctx, [255, 170, 60], [sx, sy], r * .6); break; }
      case 'ring': { const r = (p.r * (1 - k) + 5) * z; ctx.strokeStyle = rgb(mix([40, 120, 170], [240, 252, 255], k)); ctx.lineWidth = Math.max(1, 2 * z); ctx.beginPath(); ctx.ellipse(sx, sy, r, r * .6, 0, 0, Math.PI * 2); ctx.stroke(); break; }
      case 'order': { const r = (24 - 16 * k) * z; ctx.strokeStyle = rgb(p.col); ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(sx, sy, r, r * .6, 0, 0, Math.PI * 2); ctx.stroke(); break; }
    }
  }

  private drawFloaty(ctx: CanvasRenderingContext2D, f: Floaty) {
    const [sx, sy0] = this.cam.w2s([f.x, f.y]), sy = sy0 - 30 * this.cam.z;
    ctx.globalAlpha = Math.min(1, f.life); ctx.font = f.small ? '12px system-ui, sans-serif' : 'bold 13px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = '#000'; ctx.fillText(f.text, sx + 1, sy + 1); ctx.fillStyle = rgb(f.col); ctx.fillText(f.text, sx, sy); ctx.textAlign = 'start'; ctx.globalAlpha = 1;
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
    const r = m.rect(), w = this.w, hb = m.handle(), cb = m.closeBtn();
    rect(ctx, [8, 22, 38, 200], r.x - 4, r.y - 4, r.w + 8, r.h + 8, 0, 8);
    ctx.globalAlpha = .88; ctx.drawImage(this.terrain.mini as CanvasImageSource, r.x, r.y, r.w, r.h); ctx.drawImage(this.fog.fog as CanvasImageSource, r.x, r.y, r.w, r.h); ctx.globalAlpha = 1;
    rect(ctx, [90, 150, 200], r.x - 4, r.y - 4, r.w + 8, r.h + 8, 2, 8);
    rect(ctx, [8, 22, 38, 215], hb.x, hb.y, hb.w + 24, hb.h);                                  // grab bar
    for (let i = 0; i < 3; i++) for (let k = 0; k < 2; k++) circle(ctx, [150, 180, 210], [hb.x + hb.w / 2 - 10 + i * 10, hb.y + 7 + k * 7], 1.6);
    line(ctx, [200, 215, 230], [cb.x + 8, cb.y + 6], [cb.x + 16, cb.y + 15], 2); line(ctx, [200, 215, 230], [cb.x + 8, cb.y + 15], [cb.x + 16, cb.y + 6], 2);
    const mx = (wx: number) => r.x + wx / WORLD_W * r.w, my = (wy: number) => r.y + wy / WORLD_H * r.h;
    for (const t of w.towns.values()) { const c = hexCenter(t.hex); rect(ctx, [0, 0, 0], mx(c[0]) - 4, my(c[1]) - 4, 8, 8); rect(ctx, FCOL[t.owner] ?? FCOL[NEUTRAL]!, mx(c[0]) - 3, my(c[1]) - 3, 6, 6); }
    for (const m of w.missions) { const c = hexCenter(m.hex); const col: RGB = m.kind === 'treasure' ? [255, 70, 60] : m.kind === 'castaway' ? [255, 255, 255] : [150, 226, 206]; line(ctx, col, [mx(c[0]) - 3, my(c[1]) - 3], [mx(c[0]) + 3, my(c[1]) + 3], 2); line(ctx, col, [mx(c[0]) - 3, my(c[1]) + 3], [mx(c[0]) + 3, my(c[1]) - 3], 2); }
    for (const s of w.ships.values()) if (s.alive) { circle(ctx, FCOL[s.f] ?? FCOL[NEUTRAL]!, [mx(s.x), my(s.y)], 3); circle(ctx, [0, 0, 0], [mx(s.x), my(s.y)], 3, 1); }
    const c = this.cam; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.strokeRect(mx(c.x), my(c.y), c.vw / c.z / WORLD_W * r.w, c.vh / c.z / WORLD_H * r.h);
  }
}
void FDARK;
