// In-game HUD drawn on the canvas: top bar, event log, captain banner, ship / town panels, parley prompt, win screen, help.
// All sizes are in "logical" units; the whole HUD is scaled by `u` so it fits any window. Buttons are collected each frame for hit-testing.
import { FCOL, FDARK, FNAME, HOLD, MAX_TIER, NEUTRAL, PARLEY_RANGE, SHIP_COST, UPGRADES, clamp, mix, rgb, type RGB } from './core';
import type { ClientWorld, ShipView, TownView } from './world';
import { townBallDmg, townBalls, townIncome, townMaxHp, townUpgradeCost } from './world';
import type { Input, Rect } from './input';
import { shipSprites } from './art/ship';
import { townSprite } from './art/town';
import { ARCH, CAPTAINS, portrait } from './art/portrait';
import { circle, line, polygon, rect } from './draw';
import { skull } from './art/helpers';

export interface LogLine { text: string; col: RGB; t: number }
export interface Comm { name: string; ship: string; faction: number; text: string; t: number }
export interface Btn { r: Rect; fn: () => void }
const CLASS = ['Sloop', 'Brigantine', 'Brigantine', 'Frigate', 'Frigate', 'Galleon', 'Galleon', "Man-o'-War", "Man-o'-War", 'Dreadnought'];

export class Hud {
  log: LogLine[] = []; comm: Comm | null = null; showHelp = false; notes: Array<{ text: string; t: number }> = [];
  buttons: Btn[] = []; blockers: Rect[] = []; u = 1; lw = 1100; lh = 640; time = 0;
  netRtt: number | null = null; reconnecting = false; paused = false; soundLocked = false; compact = false;
  /** Height of the top bar; things that sit under it are placed from here. Slimmer on phones. */
  get top(): number { return this.compact ? 40 : 58; }

  constructor(readonly w: ClientWorld, readonly input: Input, readonly actions: { leave(): void; resume(): void; uiSize(delta: number): void }) {}

  addLog(text: string, col: RGB) { this.log.push({ text, col, t: 7 }); if (this.log.length > 7) this.log.shift(); }
  note(text: string) { this.notes.push({ text, t: 3 }); if (this.notes.length > 3) this.notes.shift(); }
  setComm(c: Comm) { this.comm = c; }
  update(dt: number) {
    this.time += dt;
    for (const l of this.log) l.t -= dt; this.log = this.log.filter(l => l.t > 0);
    for (const n of this.notes) n.t -= dt; this.notes = this.notes.filter(n => n.t > 0);
    if (this.comm) { this.comm.t -= dt; if (this.comm.t <= 0) this.comm = null; }
  }

  /** CSS-pixel click -> true if it hit a button or a panel (so the map must ignore it). Runs the button's action. */
  click(x: number, y: number, fire = true): boolean {
    const px = x / this.u, py = y / this.u;
    for (let i = this.buttons.length - 1; i >= 0; i--) { const b = this.buttons[i]!; if (px >= b.r.x && px <= b.r.x + b.r.w && py >= b.r.y && py <= b.r.y + b.r.h) { if (fire) b.fn(); return true; } }
    for (const r of this.blockers) if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) return true;
    return false;
  }

  // ---- drawing helpers
  private panel(ctx: CanvasRenderingContext2D, r: Rect, alpha = .86, border: RGB = [90, 150, 200], radius = 10) {
    rect(ctx, [8, 22, 38, Math.round(alpha * 255)], r.x, r.y, r.w, r.h, 0, radius); rect(ctx, border, r.x, r.y, r.w, r.h, 2, radius);
  }
  private text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, o: { size?: number; bold?: boolean; col?: RGB; align?: CanvasTextAlign } = {}) {
    ctx.font = `${o.bold ? 'bold ' : ''}${o.size ?? 14}px system-ui, -apple-system, 'Segoe UI', sans-serif`; ctx.fillStyle = rgb(o.col ?? [240, 240, 240]); ctx.textAlign = o.align ?? 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(s, x, y);
  }
  private tw(ctx: CanvasRenderingContext2D, s: string, size = 14, bold = false): number { ctx.font = `${bold ? 'bold ' : ''}${size}px system-ui, -apple-system, 'Segoe UI', sans-serif`; return ctx.measureText(s).width; }
  private coin(ctx: CanvasRenderingContext2D, x: number, y: number, r = 9) {
    circle(ctx, [150, 105, 20], [x, y], r); circle(ctx, [250, 200, 50], [x, y], r - 1); circle(ctx, [255, 235, 130], [x - 1, y - 1], r - 4); circle(ctx, [225, 170, 30], [x, y], r - 4, 1);
  }
  private wood(ctx: CanvasRenderingContext2D, x: number, y: number, r = 9) {
    for (const [dy, c] of [[-4, [150, 98, 50]], [2, [120, 76, 38]], [7, [140, 90, 46]]] as Array<[number, RGB]>) { rect(ctx, c, x - r, y + dy - 3, 2 * r, 6, 0, 3); circle(ctx, [212, 170, 110], [x + r - 2, y + dy], 3); }
  }
  private icon(ctx: CanvasRenderingContext2D, kind: string, x: number, y: number, col: RGB) {
    if (kind === 'sails') { line(ctx, col, [x, y - 14], [x, y + 13], 2); polygon(ctx, col, [[x + 2, y - 13], [x + 14, y + 4], [x + 2, y + 4]]); polygon(ctx, col, [[x - 2, y - 8], [x - 11, y + 4], [x - 2, y + 4]], 2); polygon(ctx, col, [[x - 13, y + 8], [x + 15, y + 8], [x + 9, y + 14], [x - 8, y + 14]]); }
    else if (kind === 'cannons') { polygon(ctx, col, [[x - 13, y + 1], [x + 10, y - 7], [x + 13, y - 3], [x - 10, y + 9]]); circle(ctx, col, [x - 10, y + 6], 6); circle(ctx, [20, 30, 40], [x - 10, y + 6], 2); circle(ctx, col, [x + 13, y - 11], 3); }
    else polygon(ctx, col, [[x - 12, y - 11], [x + 12, y - 11], [x + 12, y], [x, y + 13], [x - 12, y]]);
  }
  private button(ctx: CanvasRenderingContext2D, r: Rect, label: string, fn: () => void, o: { border?: RGB; col?: RGB; size?: number; pulse?: boolean; dim?: boolean } = {}) {
    const k = o.pulse ? .5 + .5 * Math.sin(this.time * 6) : 0;
    this.panel(ctx, r, .9, o.border ? (o.pulse ? mix([80, 160, 100], [140, 255, 150], k) : o.border) : [90, 150, 200], 6);
    this.text(ctx, label, r.x + r.w / 2, r.y + r.h / 2 + 5, { size: o.size ?? 14, bold: true, col: o.dim ? [150, 160, 170] : (o.col ?? [255, 255, 255]), align: 'center' });
    this.buttons.push({ r, fn });
  }

  // ---- main entry
  draw(ctx: CanvasRenderingContext2D, vw: number, vh: number, u: number, minimap: Rect) {
    this.u = u; this.lw = vw / u; this.lh = vh / u; this.buttons = []; this.blockers = [];
    ctx.save(); ctx.scale(u, u);
    const w = this.w, lw = this.lw, lh = this.lh;
    this.topBar(ctx);
    this.eventLog(ctx);
    this.dominationBars(ctx);
    this.respawnList(ctx);
    const mm: Rect = { x: minimap.x / u, y: minimap.y / u, w: minimap.w / u, h: minimap.h / u };
    const panelTop = this.bottomPanel(ctx, mm);
    this.hintBar(ctx, panelTop);
    this.commBanner(ctx);
    this.parleyPrompt(ctx);
    this.netBanner(ctx);
    if (this.soundLocked) { const m = 'Tap or press a key for sound', ww = this.tw(ctx, m, 14, true) + 24, sy = this.compact ? this.top + 12 : mm.y - 40, sx = this.compact ? 8 : mm.x; this.panel(ctx, { x: sx, y: sy, w: ww, h: 28 }, .9, [255, 224, 130], 8); this.text(ctx, m, sx + 12, sy + 19, { size: 14, bold: true, col: [255, 224, 130] }); }
    if (this.notes.length) this.notes.forEach((n, i) => this.text(ctx, n.text, lw / 2, this.top + 34 + i * 20, { size: 14, bold: true, col: [255, 233, 160], align: 'center' }));
    if (this.input.drag && Math.hypot(this.input.drag.b[0] - this.input.drag.a[0], this.input.drag.b[1] - this.input.drag.a[1]) > 8) {
      const d = this.input.drag, x = Math.min(d.a[0], d.b[0]) / u, y = Math.min(d.a[1], d.b[1]) / u, ww = Math.abs(d.b[0] - d.a[0]) / u, hh = Math.abs(d.b[1] - d.a[1]) / u;
      rect(ctx, [120, 200, 255, 40], x, y, ww, hh); rect(ctx, [150, 220, 255], x, y, ww, hh, 2);
    }
    this.drawPad(ctx);
    if (w.winner !== null) this.winScreen(ctx);
    if (this.showHelp) this.helpScreen(ctx);
    if (this.paused) this.pauseScreen(ctx);
    ctx.restore(); void lh;
  }

  private topBar(ctx: CanvasRenderingContext2D) {
    const w = this.w, f = w.me, tid = w.myTeam, c = FCOL[f]!, lw = this.lw;
    if (this.compact) return this.topBarCompact(ctx);
    this.panel(ctx, { x: 8, y: 8, w: lw - 16, h: 58 }, .85, [90, 150, 200], 12); this.blockers.push({ x: 8, y: 8, w: lw - 16, h: 58 });
    let x = 24;
    circle(ctx, FDARK[f]!, [x + 14, 37], 15); circle(ctx, c, [x + 14, 37], 12); skull(ctx, x + 14, 37, 7);
    const allies = w.teamMembers(tid).length > 1;
    this.text(ctx, (FNAME[f] ?? '').toUpperCase() + (allies ? ' + ALLY' : ''), x + 36, 28, { size: 17, bold: true, col: c });
    const [g, wd] = w.myRes();
    this.coin(ctx, x + 44, 50, 7); this.text(ctx, String(g), x + 56, 56, { size: 17, bold: true, col: [255, 235, 150] });
    this.wood(ctx, x + 120, 49, 7); this.text(ctx, String(wd), x + 135, 56, { size: 17, bold: true, col: [225, 190, 140] });
    const need = w.winNeed(tid), n = w.teamTownCount(tid), pw = need <= 6 ? 24 : 20;
    for (let i = 0; i < need; i++) {
      const px = x + 200 + i * pw; rect(ctx, [20, 34, 50], px, 22, pw - 2, 28, 0, 4);
      if (i < n) { rect(ctx, c, px + 2, 24, pw - 6, 24, 0, 3); polygon(ctx, [255, 255, 255], [[px + 5, 42], [px + 10, 28], [px + pw - 7, 42]]); }
      rect(ctx, c, px, 22, pw - 2, 28, 2, 4);
    }
    this.text(ctx, `${n} / ${need} towns`, x + 200, 19, { size: 12, col: [200, 215, 230] });
    x += 200 + need * pw + 26;
    for (const g2 of w.factions) {
      if (g2 === f || x + 120 > lw - 250) continue;
      const ally = w.sameTeam(g2, f);
      circle(ctx, FDARK[g2]!, [x + 12, 37], 13); circle(ctx, FCOL[g2]!, [x + 12, 37], 10); skull(ctx, x + 12, 37, 6);
      this.text(ctx, w.label(g2).slice(0, 18) + (ally ? ' (ally)' : ''), x + 30, 31, { size: 13, col: FCOL[g2]! });
      const r = w.res.get(g2);
      this.text(ctx, ally && r ? `allied  ${r[0]}g` : (w.aiFleets.has(g2) ? 'computer fleet' : 'rival captain'), x + 30, 49, { size: 12, col: [200, 215, 230] });
      x += 150;
    }
    const known = [...w.towns.values()].length;
    this.text(ctx, `Ports discovered: ${known} / ${w.nTowns}`, lw - 24, 28, { size: 14, col: [255, 235, 150], align: 'right' });
    const t = Math.trunc(w.time), kills = [...w.sunk.entries()].filter(([k]) => w.hostile(k, f)).reduce((a, [, v]) => a + v, 0);
    this.text(ctx, `${Math.trunc(t / 60)}:${String(t % 60).padStart(2, '0')}   sunk ${kills}`, lw - 24, 50, { size: 14, col: [170, 190, 210], align: 'right' });
  }

  /** One slim row for phones: your colour, gold, wood, towns (as a number), time. Rival details are in the Menu. */
  private topBarCompact(ctx: CanvasRenderingContext2D) {
    const w = this.w, f = w.me, tid = w.myTeam, c = FCOL[f]!, lw = this.lw, h = 40;
    this.panel(ctx, { x: 6, y: 6, w: lw - 12, h }, .85, [90, 150, 200], 10); this.blockers.push({ x: 6, y: 6, w: lw - 12, h });
    circle(ctx, FDARK[f]!, [26, 26], 12); circle(ctx, c, [26, 26], 9); skull(ctx, 26, 26, 5);
    const [g, wd] = w.myRes(); let x = 46;
    this.coin(ctx, x + 6, 26, 7); this.text(ctx, String(g), x + 18, 32, { size: 16, bold: true, col: [255, 235, 150] }); x += 18 + this.tw(ctx, String(g), 16, true) + 14;
    this.wood(ctx, x + 6, 25, 7); this.text(ctx, String(wd), x + 20, 32, { size: 16, bold: true, col: [225, 190, 140] }); x += 20 + this.tw(ctx, String(wd), 16, true) + 18;
    const need = w.winNeed(tid), n = w.teamTownCount(tid);
    this.text(ctx, `Towns ${n}/${need}`, x, 32, { size: 15, bold: true, col: n >= need ? [255, 215, 90] : [220, 232, 245] });
    const t = Math.trunc(w.time);
    this.text(ctx, `${Math.trunc(t / 60)}:${String(t % 60).padStart(2, '0')}`, lw - 16, 32, { size: 14, col: [170, 190, 210], align: 'right' });
    for (const g2 of w.factions) { if (g2 === f) continue; }
  }

  private eventLog(ctx: CanvasRenderingContext2D) {
    if (this.compact) { const l = this.log[this.log.length - 1]; if (l) { const w2 = this.tw(ctx, l.text, 13) + 16; ctx.globalAlpha = clamp(l.t / 1.5, 0, 1); rect(ctx, [8, 22, 38, 190], this.lw - w2 - 8, this.top + 12, w2, 22, 0, 8); this.text(ctx, l.text, this.lw - w2, this.top + 28, { size: 13, col: l.col }); ctx.globalAlpha = 1; } return; }
    let y = this.lw < 900 ? 150 : 76;
    for (const l of this.log) {
      const w2 = this.tw(ctx, l.text, 14) + 20, a = clamp(l.t / 1.5, 0, 1);
      ctx.globalAlpha = a; rect(ctx, [8, 22, 38, 180], this.lw - w2 - 14, y, w2, 24, 0, 8); this.text(ctx, l.text, this.lw - w2 - 4, y + 17, { size: 14, col: l.col }); ctx.globalAlpha = 1; y += 28;
    }
  }
  private dominationBars(ctx: CanvasRenderingContext2D) {
    let y = this.top + 18; const w = this.w;
    for (const [tid, [val]] of w.dom) {
      const mem = w.teamMembers(tid), msg = `${mem.length > 1 ? mem.map(m => FNAME[m]).join(' & ') + ' Alliance' : w.label(mem[0]!)} holds ${w.teamTownCount(tid)} towns - domination in ${Math.ceil(HOLD - val)}s!`;
      const ww = this.tw(ctx, msg, 17, true) + 24; this.panel(ctx, { x: 14, y, w: ww, h: 42 }, .88, FCOL[tid] ?? [90, 150, 200], 8);
      this.text(ctx, msg, 26, y + 20, { size: 17, bold: true, col: [255, 255, 255] }); rect(ctx, [20, 30, 40], 26, y + 29, ww - 24, 7); rect(ctx, FCOL[tid] ?? [90, 150, 200], 26, y + 29, (ww - 24) * clamp(val / HOLD, 0, 1), 7); y += 48;
    }
  }
  private respawnList(ctx: CanvasRenderingContext2D) {
    let y = this.top + 18 + this.w.dom.size * 48;
    for (const s of this.w.myShips()) if (!s.alive) { this.text(ctx, `${s.name} respawns in ${s.respawnT.toFixed(1)}s`, 16, y + 14, { size: 14, col: [255, 150, 130] }); y += 20; }
  }
  private commBanner(ctx: CanvasRenderingContext2D) {
    const c = this.comm; if (!c) return;
    const tw = Math.max(this.tw(ctx, c.text, 17, true), this.tw(ctx, `${c.name}  -  ${c.ship}`, 12)) + 92, r = { x: this.lw / 2 - tw / 2, y: this.top + 18, w: tw, h: 62 };
    this.panel(ctx, r, .92, FCOL[c.faction] ?? [90, 150, 200], 10);
    ctx.drawImage(portrait(c.name, 46, c.faction) as CanvasImageSource, r.x + 9, r.y + 8, 46, 46);
    this.text(ctx, `${c.name}  -  ${c.ship}`, r.x + 66, r.y + 22, { size: 12, col: mix(FCOL[c.faction] ?? [200, 200, 200], [255, 255, 255], .45) });
    this.text(ctx, c.text, r.x + 66, r.y + 46, { size: 17, bold: true });
  }
  private netBanner(ctx: CanvasRenderingContext2D) {
    const msg = this.reconnecting ? 'Connection lost - reconnecting...' : (this.netRtt && this.netRtt > 400 ? `Slow connection (${Math.round(this.netRtt)} ms)` : '');
    if (!msg) return;
    const ww = this.tw(ctx, msg, 17, true) + 30; this.panel(ctx, { x: this.lw / 2 - ww / 2, y: this.top + 12, w: ww, h: 34 }, .92, [255, 190, 90], 8); this.text(ctx, msg, this.lw / 2, this.top + 35, { size: 17, bold: true, col: [255, 230, 160], align: 'center' });
  }

  private hintText(): string {
    const w = this.w, inp = this.input, sel = [...inp.selected].map(i => w.ships.get(i)).filter((s): s is ShipView => !!s && s.alive), [g, wd] = w.myRes();
    if (sel.some(s => w.dockedTown(s) && (['sails', 'cannons', 'hull'] as const).some(k => w.canBuy(s, k)))) return 'Docked & ready!  Press 1 / 2 / 3 (or click a green card) to upgrade';
    if (sel.some(s => (['sails', 'cannons', 'hull'] as const).some(k => w.canAfford(s, k)))) return 'You can afford upgrades - sail next to one of your towns  (T = nearest port)';
    if (inp.selTown !== null) { const t = w.towns.get(inp.selTown), c = t ? townUpgradeCost(t) : null; if (c && g >= c[0] && wd >= c[1]) return 'Press U to fortify this town: more cannons, HP and income'; }
    if (w.myShips().length < 6 && g >= SHIP_COST[0] && wd >= SHIP_COST[1]) return 'You can afford a new ship - press B (built at the selected town, else your home port)';
    if (w.missions.some(m => m.kind === 'treasure' && m.known)) return 'Treasure map! Right-click the red X to send ships there and dig it up';
    if (inp.patrolArm) return 'PATROL: click the far end of the patrol route (Esc cancels)';
    if (w.time < 90) return 'Right-click: sea = sail, enemy = ATTACK, your town = GUARD.   P = patrol   - explore to clear the fog!';
    return '';
  }
  private hintBar(ctx: CanvasRenderingContext2D, top: number) {
    if (this.compact) return;                          // small screens: the glowing buttons already say it, and the sea needs the space
    const m = this.hintText(); if (!m) return;
    const ww = this.tw(ctx, m, 14) + 24, x = clamp(this.lw / 2 - ww / 2 + 100, 8, this.lw - ww - 8), r = { x, y: top - 76, w: ww, h: 28 };
    this.panel(ctx, r, .85, [255, 215, 110], 8); this.text(ctx, m, r.x + 12, r.y + 19, { size: 14, col: [255, 245, 200] });
  }

  /** Bottom panel (ships or town). Returns its top edge so other things can sit above it. */
  private bottomPanel(ctx: CanvasRenderingContext2D, mm: Rect): number {
    if (this.input.mode === 'touch') return this.touchPanel(ctx, mm);
    const w = this.w, inp = this.input, pw = 690, ph = 184;
    let x = Math.max(this.lw / 2 - pw / 2 + 120, mm.x + mm.w + 21); x = Math.min(x, this.lw - pw - 8);
    const r = { x, y: this.lh - ph - 14, w: pw, h: ph }; this.panel(ctx, r, .86, [90, 150, 200], 12); this.blockers.push(r);
    const mine = w.myShips();
    mine.forEach((s, i) => {
      const br = { x: r.x + i * 108, y: r.y - 34, w: 104, h: 28 }; const on = inp.selected.has(s.id);
      this.panel(ctx, br, s.alive ? .82 : .45, on ? [255, 240, 130] : FCOL[w.me]!, 6); this.buttons.push({ r: br, fn: () => { if (s.alive) { inp.selected = new Set([s.id]); inp.selTown = null; w.send(['hail', s.id]); } } });
      this.text(ctx, s.alive ? `${i + 1} ${s.name.split(' ')[0]}` : `sunk ${Math.ceil(s.respawnT)}s`, br.x + 8, br.y + 14, { size: 12, col: s.alive ? [255, 255, 255] : [255, 130, 120] });
      if (s.alive) { rect(ctx, [20, 30, 40], br.x + 8, br.y + 19, 88, 5); rect(ctx, s.hp / s.maxHp > .4 ? [90, 220, 100] : [235, 70, 55], br.x + 8, br.y + 19, 88 * clamp(s.hp / s.maxHp, 0, 1), 5); }
    });
    const [g, wd] = w.myRes(), afford = g >= SHIP_COST[0] && wd >= SHIP_COST[1] && mine.length < 6;
    const bb = { x: r.x + r.w - 190, y: r.y - 36, w: 190, h: 32 };
    this.button(ctx, bb, '', () => inp.build(), { border: afford ? [120, 255, 140] : [90, 100, 110], pulse: afford });
    this.text(ctx, 'B  BUILD SHIP', bb.x + 8, bb.y + 21, { size: 14, bold: true, col: afford ? [255, 255, 255] : [150, 160, 170] });
    this.coin(ctx, bb.x + 118, bb.y + 16, 6); this.text(ctx, String(SHIP_COST[0]), bb.x + 127, bb.y + 20, { size: 12, col: [255, 235, 150] });
    this.wood(ctx, bb.x + 160, bb.y + 16, 5); this.text(ctx, String(SHIP_COST[1]), bb.x + 168, bb.y + 20, { size: 12, col: [225, 190, 140] });
    if (w.humanF.filter(h => h !== w.me && !w.aiFleets.has(h)).length > 0) {
      const others = w.humanF.filter(h => h !== w.me && !w.aiFleets.has(h)), ally = others.some(h => w.sameTeam(h, w.me)), ok = w.canParley();
      const pb = { x: bb.x - 168, y: bb.y, w: 160, h: 32 };
      this.button(ctx, pb, ok ? 'L  PARLEY' : (ally ? 'L  ALLIED' : 'L  PARLEY'), () => inp.parley(), { border: ok ? [255, 215, 110] : (ally ? [120, 230, 160] : [90, 100, 110]), dim: !(ok || ally) });
    }
    if (inp.selTown !== null) { const t = w.towns.get(inp.selTown); if (t) this.townPanel(ctx, r, t, afford); return r.y; }
    const sel = [...inp.selected].map(i => w.ships.get(i)).filter((s): s is ShipView => !!s && s.alive);
    if (!sel.length) {
      this.text(ctx, 'No ship selected', r.x + r.w / 2, r.y + 62, { size: 24, bold: true, col: [150, 170, 190], align: 'center' });
      this.text(ctx, 'Click a ship or drag a box  |  Q = whole fleet  |  click your town for town actions', r.x + r.w / 2, r.y + 100, { size: 14, col: [150, 170, 190], align: 'center' });
      return r.y;
    }
    this.shipPanel(ctx, r, sel);
    return r.y;
  }

  /** Phone / tablet layout: big thumb-sized buttons along the bottom. Returns the top edge of the lowest row. */
  private touchPanel(ctx: CanvasRenderingContext2D, mm: Rect): number {
    const w = this.w, inp = this.input, lw = this.lw, lh = this.lh, bh = Math.max(46, Math.ceil(42 / this.u)), gap = 6;      // always at least 42 real pixels tall
    const sel = [...inp.selected].map(i => w.ships.get(i)).filter((s): s is ShipView => !!s && s.alive);
    const town = inp.selTown !== null ? w.towns.get(inp.selTown) : undefined, [g, wd] = w.myRes();
    const left = mm.x + mm.w + 12, right = lw - 8;
    let y = lh - bh - 8;
    const cmds: Array<[string, () => void, boolean, boolean]> = [
      ['Fleet', () => inp.selectAll(), false, false], ['Next', () => inp.cycleShip(1), false, false], ['Patrol', () => inp.armPatrol(), inp.patrolArm, false],
      ['Port', () => inp.dock(), false, false], ['Stop', () => inp.stop(), false, false],
    ];
    const others = w.humanF.filter(h => h !== w.me && !w.aiFleets.has(h));
    if (others.length) cmds.push([w.canParley() ? 'Parley!' : (others.some(h => w.sameTeam(h, w.me)) ? 'Allied' : 'Parley'), () => inp.parley(), false, w.canParley()]);
    cmds.push(['Menu', () => { this.paused = true; }, false, false]);
    const bw = Math.min(96, (right - left - gap * (cmds.length - 1)) / cmds.length);
    cmds.forEach(([lab, fn, on, glow], i) => this.button(ctx, { x: left + i * (bw + gap), y, w: bw, h: bh }, lab, fn, { border: on ? [255, 240, 130] : (glow ? [255, 215, 110] : [90, 150, 200]), size: 15, pulse: false }));
    const top0 = y;
    // second row only when there is something useful to do with the selection or the town
    const can = sel.length > 0 && (['sails', 'cannons', 'hull'] as const).some(k => sel.some(x => w.canAfford(x, k)));
    if (town && town.owner === w.me) {
      y -= bh + gap;
      const uc = townUpgradeCost(town), canF = !!uc && g >= uc[0] && wd >= uc[1], afford = g >= SHIP_COST[0] && wd >= SHIP_COST[1];
      this.button(ctx, { x: left, y, w: 180, h: bh }, uc ? `Fortify ${uc[0]}g ${uc[1]}w` : 'Fortified (max)', () => inp.fortify(), { border: canF ? [120, 255, 140] : [90, 100, 110], pulse: canF, size: 14, dim: !canF });
      this.button(ctx, { x: left + 186, y, w: 180, h: bh }, `Build ship ${SHIP_COST[0]}g ${SHIP_COST[1]}w`, () => inp.build(), { border: afford ? [120, 255, 140] : [90, 100, 110], pulse: afford, size: 14, dim: !afford });
      this.text(ctx, `${town.name} ${town.tier}/3`, left + 376, y + 29, { size: 14, bold: true });
    } else if (sel.length && (can || sel.some(x => w.dockedTown(x)))) {
      y -= bh + gap;
      const uw = Math.min(170, (right - left - gap * 2) / 3);
      UPGRADES.forEach(([k, nm], i) => {
        const tier = sel[0]![k], c = sel[0]!.cost(k), ok = sel.some(x => w.canBuy(x, k)), aff = sel.some(x => w.canAfford(x, k));
        this.button(ctx, { x: left + i * (uw + gap), y, w: uw, h: bh }, c ? `${nm} ${c[0]}g ${c[1]}w` : `${nm} MAX`, () => inp.upgrade(k), { border: ok ? [120, 255, 140] : (tier >= 3 ? [255, 215, 90] : (aff ? [255, 215, 110] : [90, 100, 110])), pulse: ok, size: 13, dim: !ok && tier < 3 });
      });
    } else if (!sel.length) {
      const afford = g >= SHIP_COST[0] && wd >= SHIP_COST[1] && w.myShips().length < 6;
      y -= 34 + gap; this.text(ctx, 'Tap a ship, then tap the sea to sail.', left, y + 22, { size: 14, col: [190, 210, 230] });
      if (afford) this.button(ctx, { x: right - 190, y: y - 6, w: 190, h: Math.max(40, Math.ceil(40 / this.u)) }, `Build ship ${SHIP_COST[0]}g`, () => inp.build(), { border: [120, 255, 140], pulse: true, size: 14 });
    }
    const first = sel[0];
    if (first) { y -= 22; this.text(ctx, `${first.name}  HP ${Math.trunc(first.hp)}/${first.maxHp}${sel.length > 1 ? `  (+${sel.length - 1})` : ''}`, left, y + 14, { size: 13, bold: true }); }
    this.blockers.push({ x: left - 4, y: y - 2, w: right - left + 8, h: lh - y + 2 });
    void top0; return y;
  }

  /** On-screen cursor and a button legend while a game controller is in use. */
  drawPad(ctx: CanvasRenderingContext2D) {
    const inp = this.input; if (inp.mode !== 'pad') return;
    const [cx, cy] = inp.cursor, x = cx / this.u, y = cy / this.u;
    circle(ctx, [0, 0, 0], [x + 1, y + 1], 15, 3); circle(ctx, [255, 255, 255], [x, y], 14, 2); circle(ctx, [255, 230, 120], [x, y], 4);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as Array<[number, number]>) line(ctx, [255, 255, 255], [x + dx * 10, y + dy * 10], [x + dx * 20, y + dy * 20], 2);
    const w = this.w, wp = this.input['cam' as keyof Input] as unknown; void wp; void w;
    const all: Array<[string, RGB, string]> = [['A', [80, 190, 100], 'Select / Go'], ['X', [80, 140, 250], 'Command'], ['B', [230, 80, 70], 'Cancel'], ['R-stick', [140, 150, 168], 'Move map'], ['LT RT', [140, 150, 168], 'Zoom'], ['Y', [245, 195, 50], 'Fleet'], ['LB RB', [140, 150, 168], 'Cycle'], ['D-pad', [140, 150, 168], 'Upgrade / Build'], ['Start', [140, 150, 168], 'Menu']];
    const wd = (it: [string, RGB, string]) => this.tw(ctx, it[2], 14) + (it[0].length === 1 ? 26 : 14 + it[0].length * 8) + 28;
    let fit = all; while (fit.length > 4 && fit.reduce((a, it) => a + wd(it), 0) + 24 > this.lw - 16) fit = fit.slice(0, -1);
    const wid = fit.map(wd), tot2 = wid.reduce((a, b) => a + b, 0);
    const r = { x: this.lw / 2 - tot2 / 2 - 12, y: this.lh - 34, w: tot2 + 24, h: 28 }; this.panel(ctx, r, .88, [90, 150, 200], 8);
    let px = r.x + 12;
    fit.forEach(([g, c, l], i) => {
      if (g.length === 1) { circle(ctx, c, [px + 12, r.y + 14], 11); circle(ctx, [255, 255, 255], [px + 12, r.y + 14], 11, 1); this.text(ctx, g, px + 12, r.y + 19, { size: 12, bold: true, align: 'center' }); }
      else { const gw = 12 + g.length * 8; rect(ctx, c, px, r.y + 4, gw, 20, 0, 6); this.text(ctx, g, px + gw / 2, r.y + 19, { size: 12, bold: true, align: 'center' }); }
      const gw2 = g.length === 1 ? 26 : 12 + g.length * 8; this.text(ctx, l, px + gw2 + 6, r.y + 19, { size: 14, col: [235, 240, 250] }); px += wid[i]!;
    });
  }

  private shipPanel(ctx: CanvasRenderingContext2D, r: Rect, sel: ShipView[]) {
    const w = this.w, inp = this.input, s = sel[0]!, spr = shipSprites(s.f, s.sails, s.cannons, s.hull).sprite;
    ctx.save(); ctx.translate(r.x + 98, r.y + 114); ctx.scale(.42, .42); ctx.drawImage(spr as CanvasImageSource, -spr.width / 2, -spr.height / 2); ctx.restore();
    const info = CAPTAINS[s.captain];
    ctx.drawImage(portrait(s.captain, 46, s.f) as CanvasImageSource, r.x + 146, r.y + 8, 46, 46);
    this.text(ctx, sel.length === 1 ? s.name : `${sel.length} ships selected`, r.x + 14, r.y + 22, { size: 17, bold: true });
    this.text(ctx, CLASS[Math.min(9, s.sails + s.cannons + s.hull)]!, r.x + 14, r.y + 38, { size: 12, col: [255, 215, 110] });
    if (sel.length === 1 && info) {
      this.text(ctx, s.captain, r.x + 14, r.y + 52, { size: 12 }); this.text(ctx, ARCH[info.arch]?.[0] ?? '', r.x + 14, r.y + 66, { size: 12, col: [130, 210, 255] }); this.text(ctx, ARCH[info.arch]?.[1] ?? '', r.x + 14, r.y + 80, { size: 12, col: [170, 200, 225] });
    }
    const od: Record<string, string> = { '': 'idle', attack: 'attacking', guard: 'guarding', patrol: 'patrolling', quest: 'on a mission' };
    this.text(ctx, 'Orders: ' + (od[s.mode] ?? s.mode), r.x + 14, r.y + 95, { size: 12, col: [170, 210, 240] });
    const f = clamp(s.hp / s.maxHp, 0, 1); rect(ctx, [20, 30, 40], r.x + 14, r.y + 142, 170, 12, 0, 4); rect(ctx, f > .4 ? [90, 220, 100] : [235, 70, 55], r.x + 14, r.y + 142, 170 * f, 12, 0, 4);
    this.text(ctx, `HP ${Math.trunc(s.hp)}/${s.maxHp}`, r.x + 14, r.y + 166, { size: 12 }); this.text(ctx, `Dmg ${Math.trunc(s.salvo)}  Spd ${s.speed.toFixed(1)}  Arm ${Math.round(s.armor * 100)}%`, r.x + 14, r.y + 179, { size: 12, col: [170, 190, 210] });
    const docked = sel.some(x => w.dockedTown(x)), [g, wd] = w.myRes();
    UPGRADES.forEach(([k, nm, eff], i) => {
      const cr = { x: r.x + 200 + i * 126, y: r.y + 12, w: 118, h: 160 }, tier = s[k], cst = s.cost(k), can = sel.some(x => w.canBuy(x, k));
      const pulse = can ? .5 + .5 * Math.sin(this.time * 6) : 0;
      this.panel(ctx, cr, .8, can ? mix([80, 160, 100], [140, 255, 150], pulse) : (tier < MAX_TIER ? [80, 100, 120] : [255, 215, 90]), 8); this.buttons.push({ r: cr, fn: () => inp.upgrade(k) });
      this.icon(ctx, k, cr.x + 22, cr.y + 26, tier < MAX_TIER ? [255, 215, 110] : [255, 235, 150]);
      this.text(ctx, `${i + 1}  ${nm}`, cr.x + 42, cr.y + 22, { size: 14 }); this.text(ctx, eff, cr.x + 42, cr.y + 38, { size: 12, col: [150, 175, 200] });
      for (let t = 0; t < MAX_TIER; t++) { rect(ctx, t < tier ? [255, 200, 60] : [30, 44, 60], cr.x + 8 + t * 34, cr.y + 52, 30, 10, 0, 3); rect(ctx, [120, 140, 160], cr.x + 8 + t * 34, cr.y + 52, 30, 10, 1, 3); }
      if (cst) {
        this.coin(ctx, cr.x + 16, cr.y + 80, 7); this.text(ctx, String(cst[0]), cr.x + 27, cr.y + 85, { size: 14, col: g >= cst[0] ? [255, 235, 150] : [255, 110, 100] });
        this.wood(ctx, cr.x + 66, cr.y + 80, 6); this.text(ctx, String(cst[1]), cr.x + 78, cr.y + 85, { size: 14, col: wd >= cst[1] ? [225, 190, 140] : [255, 110, 100] });
        this.text(ctx, can ? 'READY - click!' : (!docked ? 'go to a port (T)' : 'need resources'), cr.x + 8, cr.y + 108, { size: 12, col: can ? [130, 240, 140] : [200, 170, 120] });
        const nx = ({ sails: () => `Speed ${s.speed.toFixed(1)} > ${(s.speed * (.85 + .3 * (tier + 1)) / (.85 + .3 * tier)).toFixed(1)}`, cannons: () => `Salvo ${Math.trunc(s.salvo)} > ${Math.trunc((s.ports + 1) * s.ball * (5 + tier) / (4 + tier))}`, hull: () => `HP ${s.maxHp} > ${s.maxHp + 40}` } as Record<string, () => string>)[k]!();
        this.text(ctx, nx, cr.x + 8, cr.y + 132, { size: 12, col: [170, 215, 255] });
      } else this.text(ctx, 'MAX TIER', cr.x + 8, cr.y + 92, { size: 17, bold: true, col: [255, 215, 90] });
    });
    ([['P  Patrol', () => inp.armPatrol(), inp.patrolArm], ['T  To port', () => inp.dock(), false], ['C  Stop', () => inp.stop(), false]] as Array<[string, () => void, boolean]>).forEach(([lab, fn, on], i) => {
      this.button(ctx, { x: r.x + 584, y: r.y + 12 + i * 34, w: 98, h: 28 }, lab, fn, { border: on ? [255, 240, 130] : [90, 150, 200] });
    });
    this.text(ctx, 'Right-click:', r.x + 586, r.y + 128, { size: 12, col: [200, 210, 225] }); this.text(ctx, 'enemy = attack', r.x + 586, r.y + 143, { size: 12, col: [255, 150, 130] }); this.text(ctx, 'town = guard', r.x + 586, r.y + 158, { size: 12, col: [130, 210, 255] });
  }

  private townPanel(ctx: CanvasRenderingContext2D, r: Rect, t: TownView, afford: boolean) {
    const w = this.w, inp = this.input, kind = { home: 'Home Port', port: 'Trading Port', lair: 'Pirate Lair' }[t.kind];
    this.text(ctx, t.name, r.x + 14, r.y + 22, { size: 17, bold: true }); this.text(ctx, `${kind}   Tier ${t.tier}/3`, r.x + 14, r.y + 38, { size: 12, col: [255, 215, 110] });
    const spr = townSprite(t.owner, t.kind, t.tier); ctx.save(); ctx.translate(r.x + 92, r.y + 84); ctx.scale(.42, .42); ctx.drawImage(spr as CanvasImageSource, -spr.width / 2, -spr.height / 2); ctx.restore();
    const mh = townMaxHp(t), f = clamp(t.hp / mh, 0, 1); rect(ctx, [20, 30, 40], r.x + 14, r.y + 140, 156, 10, 0, 4); rect(ctx, FCOL[w.me]!, r.x + 14, r.y + 140, 156 * f, 10, 0, 4);
    const [gg, ww] = townIncome(t);
    this.text(ctx, `HP ${Math.trunc(t.hp)}/${mh}   Guns ${townBalls(t)}x${townBallDmg(t)}`, r.x + 14, r.y + 163, { size: 12 }); this.text(ctx, `Income +${gg}g +${ww}w / 6s`, r.x + 14, r.y + 177, { size: 12, col: [255, 235, 150] });
    const [g, wd] = w.myRes(), uc = townUpgradeCost(t);
    ([['U  FORTIFY', '+cannons, HP, income', uc, !!uc && g >= uc[0] && wd >= uc[1], () => inp.fortify()], ['B  BUILD SHIP', 'launched from here', SHIP_COST as [number, number], afford, () => inp.build()]] as Array<[string, string, [number, number] | null, boolean, () => void]>).forEach(([ttl, sub, cst, can, fn], i) => {
      const cr = { x: r.x + 190 + i * 176, y: r.y + 12, w: 168, h: 126 }, pulse = can ? .5 + .5 * Math.sin(this.time * 6) : 0;
      this.panel(ctx, cr, .8, can ? mix([80, 160, 100], [140, 255, 150], pulse) : [80, 100, 120], 8); this.buttons.push({ r: cr, fn });
      this.text(ctx, ttl, cr.x + 12, cr.y + 24, { size: 14, bold: true }); this.text(ctx, sub, cr.x + 12, cr.y + 42, { size: 12, col: [150, 175, 200] });
      if (cst) { this.coin(ctx, cr.x + 22, cr.y + 68, 7); this.text(ctx, String(cst[0]), cr.x + 34, cr.y + 73, { size: 14, col: g >= cst[0] ? [255, 235, 150] : [255, 110, 100] }); this.wood(ctx, cr.x + 92, cr.y + 68, 6); this.text(ctx, String(cst[1]), cr.x + 104, cr.y + 73, { size: 14, col: wd >= cst[1] ? [225, 190, 140] : [255, 110, 100] }); this.text(ctx, can ? 'READY - click!' : 'need resources', cr.x + 12, cr.y + 106, { size: 12, col: can ? [130, 240, 140] : [200, 170, 120] }); }
      else this.text(ctx, 'MAX TIER', cr.x + 12, cr.y + 84, { size: 17, bold: true, col: [255, 215, 90] });
    });
    ['Ships docked', 'beside this town', 'repair and can', 'buy upgrades', '(keys 1/2/3)'].forEach((l, i) => this.text(ctx, l, r.x + 552, r.y + 30 + i * 18, { size: 12, col: [170, 195, 215] }));
  }

  private parleyPrompt(ctx: CanvasRenderingContext2D) {
    const w = this.w;
    if (w.hailing && !w.pending) this.text(ctx, `Hailing ${w.label(w.hailing.to)}... (${Math.ceil(w.hailing.t)}s)`, this.lw / 2, this.top + 102, { size: 17, bold: true, col: [200, 230, 255], align: 'center' });
    if (!w.pending) return;
    const frm = w.pending.from, r = { x: this.lw / 2 - 280, y: this.lh / 2 - 145, w: 560, h: 190 };
    this.panel(ctx, r, .97, FCOL[frm] ?? [90, 150, 200], 14); this.blockers.push(r);
    this.text(ctx, 'THE RIGHT OF PARLEY', r.x + r.w / 2, r.y + 38, { size: 24, bold: true, col: [255, 215, 110], align: 'center' });
    this.text(ctx, `${w.label(frm)} hails you from across the water!`, r.x + r.w / 2, r.y + 72, { size: 17, bold: true, align: 'center' });
    this.text(ctx, 'Become a team: shared sight, shared victory, no friendly fire.', r.x + r.w / 2, r.y + 100, { size: 14, col: [200, 215, 230], align: 'center' });
    this.button(ctx, { x: r.x + 40, y: r.y + 122, w: 230, h: 44 }, 'Accept  (Y)', () => this.input.answerParley(true), { border: [90, 200, 110], size: 17 });
    this.button(ctx, { x: r.x + 290, y: r.y + 122, w: 230, h: 44 }, 'Decline  (N)', () => this.input.answerParley(false), { border: [220, 90, 80], size: 17 });
  }

  private winScreen(ctx: CanvasRenderingContext2D) {
    const w = this.w, mine = w.winner === w.myTeam, mem = w.winFs.length ? w.winFs : w.teamMembers(w.winner!);
    rect(ctx, [0, 10, 25, 170], 0, 0, this.lw, this.lh);
    const r = { x: this.lw / 2 - 360, y: this.lh / 2 - 170, w: 720, h: 340 }; this.panel(ctx, r, .96, FCOL[mem[0] ?? NEUTRAL] ?? [90, 150, 200], 18); this.blockers.push({ x: 0, y: 0, w: this.lw, h: this.lh });
    const word = mine ? (mem.length > 1 ? 'TEAM VICTORY!' : 'VICTORY!') : 'DEFEAT', col: RGB = mine ? [255, 215, 90] : [240, 90, 90];
    this.text(ctx, word, r.x + r.w / 2 + 4, r.y + 104, { size: 72, bold: true, col: [0, 0, 0], align: 'center' }); this.text(ctx, word, r.x + r.w / 2, r.y + 100, { size: 72, bold: true, col, align: 'center' });
    skull(ctx, r.x + r.w / 2, r.y + 150, 26);
    this.text(ctx, mine ? 'Your fleet rules the seas!' : `${mem.map(m => w.label(m)).join(' & ')} rules the seas...`, r.x + r.w / 2, r.y + 215, { size: 24, bold: true, col: [235, 235, 240], align: 'center' });
    const t = Math.trunc(w.time), kills = [...w.sunk.entries()].filter(([k]) => w.hostile(k, w.me)).reduce((a, [, v]) => a + v, 0);
    this.text(ctx, `Time ${Math.trunc(t / 60)}:${String(t % 60).padStart(2, '0')}   |   Enemy ships sunk ${kills}   |   Rescued ${w.rescued}`, r.x + r.w / 2, r.y + 255, { size: 14, col: [170, 190, 210], align: 'center' });
    this.button(ctx, { x: r.x + r.w / 2 - 130, y: r.y + 278, w: 260, h: 44 }, 'Back to the menu', () => this.actions.leave(), { border: [120, 230, 140], size: 17 });
  }

  private pauseScreen(ctx: CanvasRenderingContext2D) {
    rect(ctx, [0, 8, 20, 175], 0, 0, this.lw, this.lh); this.blockers.push({ x: 0, y: 0, w: this.lw, h: this.lh });
    const r = { x: this.lw / 2 - 190, y: this.lh / 2 - 180, w: 380, h: 360 }; this.panel(ctx, r, .97, [90, 150, 200], 16);
    this.text(ctx, 'MENU', r.x + r.w / 2, r.y + 46, { size: 24, bold: true, col: [255, 214, 90], align: 'center' });
    this.button(ctx, { x: r.x + 40, y: r.y + 70, w: 300, h: 44 }, 'Resume', () => this.actions.resume(), { border: [120, 230, 140], size: 17 });
    this.button(ctx, { x: r.x + 40, y: r.y + 124, w: 300, h: 44 }, 'How to play', () => { this.paused = false; this.showHelp = true; }, { size: 17 });
    this.text(ctx, 'Interface size', r.x + 40, r.y + 204, { size: 14, col: [190, 210, 230] });
    this.button(ctx, { x: r.x + 40, y: r.y + 212, w: 145, h: 40 }, 'Smaller', () => this.actions.uiSize(-.1), { size: 16 });
    this.button(ctx, { x: r.x + 195, y: r.y + 212, w: 145, h: 40 }, 'Larger', () => this.actions.uiSize(.1), { size: 16 });
    this.button(ctx, { x: r.x + 40, y: r.y + 264, w: 300, h: 44 }, 'Leave the game', () => this.actions.leave(), { border: [220, 90, 80], size: 17 });
    this.text(ctx, 'The match keeps running for the others.', r.x + r.w / 2, r.y + 338, { size: 12, col: [150, 175, 200], align: 'center' });
  }

  private helpScreen(ctx: CanvasRenderingContext2D) {
    rect(ctx, [0, 8, 20, 150], 0, 0, this.lw, this.lh);
    const r = { x: this.lw / 2 - 500, y: Math.max(10, this.lh / 2 - 260), w: 1000, h: 520 }; this.panel(ctx, r, .97, [90, 150, 200], 14); this.blockers.push({ x: 0, y: 0, w: this.lw, h: this.lh });
    this.buttons.push({ r: { x: 0, y: 0, w: this.lw, h: this.lh }, fn: () => { this.showHelp = false; } });
    this.text(ctx, 'HOW TO PLAY', r.x + 24, r.y + 36, { size: 24, bold: true, col: [255, 215, 110] });
    const left = ['MOUSE & KEYBOARD', 'Click ship / drag box ..... select  (Q = whole fleet)', 'Right-click sea ........... sail there', 'Right-click enemy ......... ATTACK (group converges)', 'Right-click own town ...... GUARD it',
      'Right-click X / bottle / raft: go on a MISSION', 'P + click ................ PATROL   C stop   T to port', '1 / 2 / 3 ................ upgrade Sails / Cannons / Hull', 'Click own town ........... U fortify, B build ship', 'L ........................ Right of Parley (ally)  K leave alliance', 'Esc menu    N show / hide the minimap'];
    const right = ['GOAL', `Hold ${5} towns for ${HOLD} seconds to win (allies need one more each).`, '', 'Explore to reveal the map. Bottles and wrecks give', 'TREASURE MAPS: sail beside the red X for a few seconds.', 'Rescue CASTAWAYS (stay near the raft) for a free ship.', '', 'Sail next to your own town to repair and buy upgrades.', 'A gold coin over a ship = you can afford an upgrade.', 'Green arrow = docked and ready: press 1 / 2 / 3.', 'MOVING THE VIEW', 'Arrow keys / WASD, or push the mouse to a screen edge.', 'Touchpad: two-finger swipe moves, pinch zooms.', 'Mouse wheel zooms; hold Shift + wheel to move sideways.', 'Controller: right stick moves, LT / RT zoom.', 'Phone: drag with one finger, pinch with two.', 'Drag the minimap by its top bar. [ and ] resize the interface.'];
    left.forEach((l, i) => this.text(ctx, l, r.x + 24, r.y + 74 + i * 27, { size: i === 0 ? 17 : 14, bold: i === 0, col: i === 0 ? [130, 210, 255] : [225, 235, 245] }));
    right.forEach((l, i) => this.text(ctx, l, r.x + 520, r.y + 74 + i * 27, { size: i === 0 ? 17 : 14, bold: i === 0, col: i === 0 ? [130, 210, 255] : [225, 235, 245] }));
    this.text(ctx, 'Click anywhere or press H to close', r.x + r.w / 2, r.y + r.h - 22, { size: 14, col: [150, 170, 190], align: 'center' });
  }
}
void PARLEY_RANGE;
