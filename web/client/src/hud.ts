// In-game HUD drawn on the canvas: top bar, event log, captain banner, ship / town panels, parley prompt, win screen, help.
// All sizes are in "logical" units; the whole HUD is scaled by `u` so it fits any window. Buttons are collected each frame for hit-testing.
import { AMMO_ORDER, CLASSES, CLASS_ORDER, FCOL, FDARK, FNAME, HOLD, MAX_TIER, NEUTRAL, PARLEY_RANGE, SHIP_COST, STRUCT_ORDER, UPGRADES, WHIRL_SLOW, WIND_BONUS, ammoInfo, clamp, classInfo, hexCenter, hdist, mix, pixelToHex, rgb, structInfo, type Ammo, type Hex, type RGB, type ShipClass, type StructKind } from './core';
import type { ClientWorld, ShipView, TownView } from './world';
import { townBallDmg, townBalls, townIncome, townMaxHp, townUpgradeCost } from './world';
import type { Input, Rect } from './input';
import type { Camera } from './camera';
import { shipIcon } from './art/ship';
import { townSprite } from './art/town';
import { ARCH, CAPTAINS, portrait } from './art/portrait';
import { circle, line, polygon, rect } from './draw';
import { skull } from './art/helpers';
import { structIcon } from './art/structs';
import { starsFor } from './campaign';
import { EMOTES, QUICK_LINES } from './quickchat';
import { PADMAP_H, PADMAP_W, drawPadMap } from './padmap';

export interface LogLine { text: string; col: RGB; t: number }
export interface Comm { name: string; ship: string; faction: number; text: string; t: number }
export interface Btn { r: Rect; fn: () => void }
export interface Alert { pos: [number, number]; text: string; col: RGB; t: number }
export interface HudActions {
  leave(): void; resume(): void; uiSize(delta: number): void; rematch(): void;
  sound(name: string, vol?: number, pan?: number): void;
  volumes(): { master: number; music: number; sfx: number };
  setVolume(bus: 'master' | 'music' | 'sfx', v: number): void;
  reduceMotion(): boolean; setReduceMotion(on: boolean): void;
  hintsOn(): boolean; setHints(on: boolean): void;
  ammo(kind: Ammo): void;
  highContrast(): boolean; setHighContrast(on: boolean): void;
  /** 0.15 story: go to the next chapter after the win screen (optional - the button only shows when provided). */
  nextChapter?(): void;
  /** 0.15 story: called once when the win screen first appears. */
  storyDone?(key: string, won: boolean, time: number): void;
}
const MAX_SHIPS = 6;
const STORY_CPS = 45, STORY_HOLD = 6.5, STORY_PER_CHAR = .025;
const face = (size: number, bold = false) => `${bold ? 'bold ' : ''}${size}px system-ui, -apple-system, 'Segoe UI', sans-serif`;
/** Word-wrap `text` to `maxW` pixels at `size` px; clamps to `maxLines` with an ellipsis. */
function wrapLines(ctx: CanvasRenderingContext2D, text: string, size: number, maxW: number, bold = false, maxLines = 99): string[] {
  ctx.font = face(size, bold); const out: string[] = [];
  for (const para of String(text ?? '').split('\n')) {
    let cur = '';
    for (const word of para.split(' ')) {
      if (!word) continue;
      const t = cur ? `${cur} ${word}` : word;
      if (ctx.measureText(t).width > maxW && cur) { out.push(cur); cur = word; } else cur = t;
    }
    if (cur || !para) out.push(cur);
  }
  if (out.length > maxLines) {
    const cut = out.slice(0, maxLines); let last = cut[maxLines - 1]!;
    while (last.length > 2 && ctx.measureText(`${last}..`).width > maxW) last = last.slice(0, -1);
    cut[maxLines - 1] = `${last}..`; return cut;
  }
  return out;
}
/** Shorten `text` with trailing dots so it fits `maxW`. */
function fitText(ctx: CanvasRenderingContext2D, text: string, size: number, maxW: number, bold = false): string {
  ctx.font = face(size, bold); if (ctx.measureText(text).width <= maxW) return text;
  let t = text; while (t.length > 2 && ctx.measureText(`${t}..`).width > maxW) t = t.slice(0, -1);
  return `${t}..`;
}

export class Hud {
  log: LogLine[] = []; comm: Comm | null = null; showHelp = false; notes: Array<{ text: string; t: number }> = []; alerts: Alert[] = [];
  /** Which page the help screen shows: mouse & keyboard, or the controller map. */
  helpTab: 'keys' | 'pad' = 'keys';
  buttons: Btn[] = []; blockers: Rect[] = []; u = 1; lw = 1100; lh = 640; time = 0;
  netRtt: number | null = null; reconnecting = false; paused = false; soundLocked = false; compact = false;
  scoreboard = false;
  /** 0.15: chapter briefing card shown once at match start (dismissed with 'Set sail!' / Enter / Space). */
  briefOpen = false;
  private objBottom = 0;
  private storyQ: Array<{ who: string; text: string; col: RGB }> = []; private storyCur: { who: string; text: string; col: RGB; t: number } | null = null;
  private cam: Camera | null = null; private sliders: Array<{ r: Rect; tx: number; tw: number; bus: 'master' | 'music' | 'sfx' }> = [];
  private tutHits: Array<{ r: Rect; fn: () => void }> = [];
  private tutStage = 0; private tutHold = 0; private tutTownT = 0;
  /** Height of the top bar; things that sit under it are placed from here. Slimmer on phones. */
  get top(): number { return this.compact ? 40 : 58; }

  constructor(readonly w: ClientWorld, readonly input: Input, readonly actions: HudActions) {
    try { if (localStorage.getItem('booty.tut') === '1') this.tutStage = 5; } catch { /* private mode */ }
    if (w.chap) this.briefOpen = true;
  }

  // ---- 0.15 story dialogue ribbon: queued lines with a typewriter (click / Space / Enter advances)
  get storyActive(): boolean { return this.storyCur !== null; }
  addStory(who: string, text: string, col: RGB) {
    if (!text) return;
    this.storyQ.push({ who, text, col });
    if (!this.briefOpen && !this.storyCur) this.nextStory();
  }
  private nextStory() { const l = this.storyQ.shift(); this.storyCur = l ? { ...l, t: 0 } : null; }
  /** Finish the typewriter line, or move to the next one. */
  advanceStory() {
    const c = this.storyCur; if (!c) return;
    if (c.t * STORY_CPS < c.text.length) c.t = c.text.length / STORY_CPS;
    else this.nextStory();
  }
  dismissBrief() {
    if (!this.briefOpen) return;
    this.briefOpen = false;
    if (!this.storyCur && this.storyQ.length) this.nextStory();
  }

  addLog(text: string, col: RGB) { this.log.push({ text, col, t: 7 }); if (this.log.length > 7) this.log.shift(); }
  note(text: string) { this.notes.push({ text, t: 3 }); if (this.notes.length > 3) this.notes.shift(); }
  setComm(c: Comm) { this.comm = c; }
  addAlert(pos: [number, number], text: string, col: RGB) {
    const e = this.alerts.find(a => a.text === text && a.pos[0] === pos[0] && a.pos[1] === pos[1]);
    if (e) e.t = 4;
    else { this.alerts.push({ pos, text, col, t: 4 }); if (this.alerts.length > 3) this.alerts.shift(); }
  }
  update(dt: number) {
    this.time += dt;
    for (const l of this.log) l.t -= dt; this.log = this.log.filter(l => l.t > 0);
    for (const n of this.notes) n.t -= dt; this.notes = this.notes.filter(n => n.t > 0);
    for (const a of this.alerts) a.t -= dt; this.alerts = this.alerts.filter(a => a.t > 0);
    if (this.comm) { this.comm.t -= dt; if (this.comm.t <= 0) this.comm = null; }
    if (!this.briefOpen && !this.paused && !this.showHelp) {
      if (!this.storyCur && this.storyQ.length) this.nextStory();
      const c = this.storyCur;
      if (c) { c.t += dt; if (c.t >= STORY_HOLD + STORY_PER_CHAR * c.text.length) this.nextStory(); }
    }
    this.updateTutorial(dt);
  }

  /** CSS-pixel click -> true if it hit a button or a panel (so the map must ignore it). Runs the button's action. */
  click(x: number, y: number, fire = true): boolean {
    const px = x / this.u, py = y / this.u, inR = (r: Rect) => px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
    for (let i = this.tutHits.length - 1; i >= 0; i--) { const h = this.tutHits[i]!; if (inR(h.r)) { if (fire) { this.actions.sound('click', .55); h.fn(); } return true; } }
    for (let i = this.buttons.length - 1; i >= 0; i--) { const b = this.buttons[i]!; if (inR(b.r)) { if (fire) { this.actions.sound('click', .55); b.fn(); } return true; } }
    for (const s of this.sliders) if (inR(s.r)) { if (fire) { this.actions.sound('click', .35); this.actions.setVolume(s.bus, Math.round(clamp((px - s.tx) / s.tw, 0, 1) * 100) / 100); } return true; }
    for (const r of this.blockers) if (inR(r)) return true;
    return false;
  }

  /** Open the help screen on a page (default: the controller map while a pad is in use, else mouse & keyboard). */
  openHelp(tab?: 'keys' | 'pad') {
    this.helpTab = tab ?? (this.input.mode === 'pad' ? 'pad' : 'keys');
    this.showHelp = true; this.paused = false;
  }
  /** Flip the help page (mouse & keyboard <-> controller map). */
  helpPage(_d = 1) { this.helpTab = this.helpTab === 'keys' ? 'pad' : 'keys'; }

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
  /** True when the mouse pointer is resting on this logical rect (no hover on touch or gamepad). */
  private hover(r: Rect): boolean {
    const inp = this.input; if (inp.mode !== 'mouse' || !inp.pointerInside) return false;
    const px = inp.pointer[0] / this.u, py = inp.pointer[1] / this.u; return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
  }
  /** Hover tooltip for a button rect: above it by default (anchorY overrides), flips below when there is no room; clamped inside `container` (or the screen). */
  private tip(ctx: CanvasRenderingContext2D, r: Rect, lines: Array<{ t: string; col?: RGB; bold?: boolean }>, border: RGB, o: { container?: Rect; anchorY?: number } = {}) {
    const pad = 8, rowH = 16; let ww = 0;
    for (const l of lines) ww = Math.max(ww, this.tw(ctx, l.t, l.bold ? 13 : 12, l.bold ?? false));
    ww += pad * 2; const hh = lines.length * rowH + pad * 2 - 4;
    const box = o.container ?? { x: 0, y: 0, w: this.lw, h: this.lh };
    const minX = box.x + 6, maxX = box.x + box.w - ww - 6;
    const px = maxX >= minX ? clamp(r.x, minX, maxX) : box.x + Math.max(0, (box.w - ww) / 2);
    const top = box.y + 6, bottom = box.y + box.h - 6, above = (o.anchorY ?? (r.y - 6)) - hh, below = r.y + r.h + 6;
    const py = above >= top ? above : (below + hh <= bottom ? below : Math.max(top, Math.min(bottom - hh, above)));
    this.panel(ctx, { x: px, y: py, w: ww, h: hh }, .95, border, 8);
    lines.forEach((l, i) => this.text(ctx, l.t, px + pad, py + pad + 11 + i * rowH, { size: l.bold ? 13 : 12, bold: l.bold, col: l.col ?? [225, 235, 245] }));
  }
  /** Draw a ship icon scaled to fit a w x h box, centred vertically at top. */
  private shipPic(ctx: CanvasRenderingContext2D, kind: ShipClass, col: RGB, x: number, y: number, w: number, h: number) {
    const ic = shipIcon(kind, col, Math.max(16, Math.round(h))); if (!ic || !ic.width || !ic.height) return;
    const sc = Math.min(w / ic.width, h / ic.height), iw = ic.width * sc, ih = ic.height * sc;
    ctx.drawImage(ic as CanvasImageSource, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
  }
  /** Desktop build row: Sloop / Brig / Galleon class buttons (only when world.classesOn). */
  private buildRow(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, tipY?: number) {
    const W = this.w, inp = this.input, [g, wd] = W.myRes(), full = W.myShips().length >= MAX_SHIPS, col = FCOL[W.me] ?? FCOL[NEUTRAL]!;
    this.text(ctx, 'Build', x + 2, y + h / 2 + 5, { size: 12, col: [190, 210, 230] });
    const nC = CLASS_ORDER.length, bx0 = x + 44, gap = 6, bw = Math.min(178, Math.max(104, (w - 44 - gap * (nC - 1) - 104) / nC));
    CLASS_ORDER.forEach((kind, i) => {
      const ci = CLASSES[kind], cost = ci.cost, canAfford = g >= cost[0] && wd >= cost[1], ok = canAfford && !full, r: Rect = { x: bx0 + i * (bw + gap), y, w: bw, h }, hov = this.hover(r);
      const pulse = ok ? .5 + .5 * Math.sin(this.time * 6) : 0;
      this.panel(ctx, r, .9, ok ? mix([80, 160, 100], [140, 255, 150], pulse) : (hov ? [110, 140, 170] : [80, 100, 120]), 6);
      this.shipPic(ctx, kind, col, r.x + 5, r.y + 3, 32, h - 6);
      this.text(ctx, ci.name, r.x + 42, r.y + 14, { size: 12, bold: true, col: ok ? [255, 255, 255] : [160, 170, 180] });
      this.coin(ctx, r.x + 48, r.y + 25, 5); this.text(ctx, String(cost[0]), r.x + 56, r.y + 29, { size: 11, col: g >= cost[0] ? [255, 235, 150] : [255, 110, 100] });
      this.wood(ctx, r.x + 84, r.y + 25, 4); this.text(ctx, String(cost[1]), r.x + 92, r.y + 29, { size: 11, col: wd >= cost[1] ? [225, 190, 140] : [255, 110, 100] });
      if (hov) this.tip(ctx, r, [{ t: ci.name, bold: true, col: [255, 255, 255] }, { t: ci.blurb }, { t: full ? `Fleet full (${MAX_SHIPS} ships)` : (canAfford ? 'Click to build' : `Need ${cost[0]}g ${cost[1]}w`), col: ok ? [130, 240, 140] : [255, 170, 130] }], ok ? [120, 230, 140] : [110, 130, 150], { anchorY: tipY });
      this.buttons.push({ r, fn: () => { if (ok) inp.build(kind); else this.note(full ? `Fleet full (${MAX_SHIPS} ships)` : `Need ${cost[0]}g ${cost[1]}w for a ${ci.name}`); } });
    });
    const hint = full ? 'Fleet full' : 'Click a class to build';
    const endX = bx0 + nC * bw + (nC - 1) * gap;
    if (x + w - endX > this.tw(ctx, hint, 11) + 8) this.text(ctx, hint, endX + 2, y + h / 2 + 4, { size: 11, col: full ? [255, 170, 130] : [150, 175, 200] });
  }
  /** 0.15 island panel: an existing fort / watchtower / harbour (info only), or build buttons on an empty island. */
  private structPanel(ctx: CanvasRenderingContext2D, r: Rect, hex: Hex) {
    const w = this.w, inp = this.input, st = w.structAt(hex);
    if (st) {
      const info = structInfo(st.kind), oc = FCOL[st.owner] ?? FCOL[NEUTRAL]!, mh = Math.max(1, st.maxHp);
      this.text(ctx, info.name, r.x + 12, r.y + 19, { size: 15, bold: true });
      this.text(ctx, st.owner === NEUTRAL ? 'Neutral' : w.label(st.owner), r.x + 12, r.y + 34, { size: 11, col: oc });
      const ic = structIcon(st.kind, oc, 58); if (ic) ctx.drawImage(ic as CanvasImageSource, r.x + 12, r.y + 40, 58, 58);
      const bl = wrapLines(ctx, info.blurb, 11, r.w - 100, false, 2);
      bl.forEach((l, i) => this.text(ctx, l, r.x + 82, r.y + 50 + i * 14, { size: 11, col: [200, 220, 235] }));
      const stat = st.kind === 'fort' ? `Range ${info.range} hexes  -  ${info.balls} guns x ${info.dmg} dmg  -  reload ${info.reload}s` : st.kind === 'tower' ? `Vision ${info.vision} hexes  -  no guns` : 'Repairs friendly ships anchored beside it';
      this.text(ctx, fitText(ctx, stat, 11, r.w - 96), r.x + 82, r.y + 80, { size: 11, col: [255, 215, 110] });
      if (st.visible) {
        const f = clamp(st.hp / mh, 0, 1);
        rect(ctx, [20, 30, 40], r.x + 82, r.y + 88, 180, 11, 0, 4); rect(ctx, oc, r.x + 82, r.y + 88, 180 * f, 11, 0, 4); rect(ctx, [160, 180, 200], r.x + 82, r.y + 88, 180, 11, 1, 4);
        this.text(ctx, `HP ${Math.trunc(st.hp)}/${mh}`, r.x + 270, r.y + 98, { size: 11 });
      } else this.text(ctx, 'HP unknown - sail closer to see it', r.x + 82, r.y + 98, { size: 11, col: [160, 180, 200] });
      this.text(ctx, fitText(ctx, 'Captured by holding ships beside it. Sail a ship next to a hostile structure to attack.', 10, r.w - 24), r.x + 12, r.y + 112, { size: 10, col: [150, 175, 200] });
      return;
    }
    this.text(ctx, 'Build on this island', r.x + 12, r.y + 18, { size: 15, bold: true });
    const [g, wd] = w.myRes(), near = w.myShips().some(s => s.alive && hdist(s.hex, hex) <= 1), col = FCOL[w.me] ?? FCOL[NEUTRAL]!;
    this.text(ctx, near ? 'Pick a structure to raise here' : 'Sail one of your ships beside this island to build', r.x + 12, r.y + 34, { size: 11, col: near ? [150, 220, 170] : [255, 190, 130] });
    const gap = 8, cw = Math.min(214, (r.w - 24 - gap * 2) / 3), ch = 74, cy = r.y + 40;
    STRUCT_ORDER.forEach((kind, i) => {
      const info = structInfo(kind), cost = info.cost, afford = g >= cost[0] && wd >= cost[1], ok = near && afford;
      const cr: Rect = { x: r.x + 12 + i * (cw + gap), y: cy, w: cw, h: ch }, hov = this.hover(cr);
      const pulse = ok ? .5 + .5 * Math.sin(this.time * 6) : 0;
      this.panel(ctx, cr, .9, ok ? mix([80, 160, 100], [140, 255, 150], pulse) : (hov ? [130, 150, 175] : [80, 100, 120]), 8);
      const ic = structIcon(kind, ok ? col : mix(col, [120, 130, 140], .65), 40);
      if (ic) ctx.drawImage(ic as CanvasImageSource, cr.x + 4, cr.y + 5, 40, 40);
      this.text(ctx, info.name, cr.x + 48, cr.y + 19, { size: 12, bold: true, col: ok ? [255, 255, 255] : [175, 185, 195] });
      this.coin(ctx, cr.x + 53, cr.y + 31, 5); this.text(ctx, String(cost[0]), cr.x + 61, cr.y + 35, { size: 11, col: g >= cost[0] ? [255, 235, 150] : [255, 110, 100] });
      this.wood(ctx, cr.x + 85, cr.y + 30, 4); this.text(ctx, String(cost[1]), cr.x + 93, cr.y + 35, { size: 11, col: wd >= cost[1] ? [225, 190, 140] : [255, 110, 100] });
      this.text(ctx, fitText(ctx, info.blurb, 10, cw - 12), cr.x + 6, cr.y + 54, { size: 10, col: [170, 195, 220] });
      const why = !near ? 'need a ship beside the island' : (!afford ? `need ${cost[0]}g ${cost[1]}w` : 'READY - click!');
      this.text(ctx, fitText(ctx, why, 11, cw - 12, ok), cr.x + 6, cr.y + 68, { size: 11, bold: ok, col: ok ? [130, 240, 140] : [230, 180, 130] });
      const stTip = kind === 'fort' ? `Range ${info.range} hexes, ${info.balls} guns x ${info.dmg} dmg, reload ${info.reload}s` : kind === 'tower' ? `Vision ${info.vision} hexes, no guns` : 'Repairs friendly ships anchored beside it';
      if (hov) this.tip(ctx, cr, [{ t: info.name, bold: true, col: [255, 255, 255] }, { t: info.blurb }, { t: stTip, col: [255, 215, 110] }, { t: !near ? 'Need a ship beside the island' : (!afford ? `Need ${cost[0]}g ${cost[1]}w` : 'Click to build'), col: ok ? [130, 240, 140] : [255, 170, 130] }], ok ? [120, 230, 140] : [110, 130, 150], { anchorY: r.y - 8 });
      this.buttons.push({ r: cr, fn: () => { if (ok) inp.buildStruct(kind as StructKind, hex); else this.note(`Need ${!near ? 'a ship beside the island' : `${cost[0]}g ${cost[1]}w for a ${info.name.toLowerCase()}`}`); } });
    });
  }

  /** Desktop ammo row (only when world.ammoOn and ships are selected). */
  private ammoRow(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, sel: ShipView[], panel: Rect) {
    const active = sel[0]!.ammo;
    this.text(ctx, 'Ammo', x + 2, y + h / 2 + 5, { size: 12, col: [190, 210, 230] });
    const bx0 = x + 44, gap = 6, bw = Math.min(128, Math.max(96, (w - 44 - gap * 3) / 4));
    AMMO_ORDER.forEach((k, i) => {
      const ai = ammoInfo(k), r: Rect = { x: bx0 + i * (bw + gap), y, w: bw, h }, on = active === k, hov = this.hover(r), col = mix(ai.col, [255, 255, 255], .28);
      this.panel(ctx, r, on ? .96 : .82, on ? mix(col, [255, 240, 130], .4) : (hov ? [120, 150, 180] : [75, 95, 115]), 6);
      circle(ctx, ai.col, [r.x + 13, r.y + h / 2], 6); circle(ctx, [255, 255, 255], [r.x + 13, r.y + h / 2], 6, 1);
      this.text(ctx, ai.name.replace(' shot', ''), r.x + 24, r.y + h / 2 + 4, { size: 12, bold: on, col: on ? [255, 255, 255] : [210, 222, 235] });
      this.text(ctx, String(i + 1), r.x + r.w - 8, r.y + h / 2 + 4, { size: 10, col: [150, 170, 190], align: 'right' });
      if (hov) this.tip(ctx, r, [{ t: `${ai.name}  (key ${i + 1})`, bold: true, col: [255, 255, 255] }, { t: ai.blurb }, { t: `Reload x${ai.reload}${ai.rng > 1 ? `  Range ${ai.rng} hexes` : ''}${ai.moving ? '' : '  Cannot fire while moving'}`, col: [170, 195, 215] }], col, { container: panel });
      this.buttons.push({ r, fn: () => this.actions.ammo(k) });
    });
  }

  // ---- main entry
  draw(ctx: CanvasRenderingContext2D, vw: number, vh: number, u: number, minimap: Rect, cam?: Camera, opts?: { scoreboard?: boolean }) {
    this.u = u; this.lw = vw / u; this.lh = vh / u; this.buttons = []; this.blockers = []; this.sliders = []; this.tutHits = []; this.cam = cam ?? null; this.scoreboard = !!opts?.scoreboard;
    ctx.save(); ctx.scale(u, u);
    const w = this.w, lw = this.lw, lh = this.lh;
    this.topBar(ctx);
    this.objBottom = this.objectivesPanel(ctx);
    const mtBottom = this.missionTracker(ctx);
    const windBottom = this.windCompass(ctx, mtBottom);
    this.eventLog(ctx, Math.max(mtBottom, windBottom));
    this.dominationBars(ctx);
    this.respawnList(ctx);
    const mm: Rect = { x: minimap.x / u, y: minimap.y / u, w: minimap.w / u, h: minimap.h / u };
    const tut = this.tutorialText() !== '';
    if (this.input.mode === 'touch') {
      const pt = this.bottomPanel(ctx, mm);
      this.hintBar(ctx, pt - (tut ? this.tutH() + 46 : 0));
      this.tutorialStrip(ctx, pt);
      this.storyRibbon(ctx, pt - 68 - (tut ? this.tutH() + 50 : 0));
    } else {
      // desktop: bars above the card first, then the card (so its hover tooltips draw on top of them)
      const pt = this.lh - (118 + (w.ammoOn ? 36 : 0) + (w.classesOn ? 42 : 0)) - 14;
      this.hintBar(ctx, pt - (tut ? this.tutH() + 46 : 0));
      this.tutorialStrip(ctx, pt);
      this.storyRibbon(ctx, pt - 68 - (tut ? this.tutH() + 50 : 0));
      this.bottomPanel(ctx, mm);
    }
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
    if (this.input.quickOpen && !this.paused && !this.showHelp && !this.briefOpen && w.winner === null) this.quickChatPanel(ctx);
    this.drawAlerts(ctx);
    this.tooltip(ctx, mm);
    if (this.briefOpen && !this.paused && !this.showHelp && w.winner === null) this.briefScreen(ctx);
    if (this.scoreboard && !this.paused && !this.showHelp && w.winner === null) this.scoreboardPanel(ctx);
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

  private eventLog(ctx: CanvasRenderingContext2D, below = 0) {
    if (this.compact) { const l = this.log[this.log.length - 1]; if (l) { const w2 = this.tw(ctx, l.text, 13) + 16, ly = Math.max(this.top + 12, below ? below + 8 : 0); ctx.globalAlpha = clamp(l.t / 1.5, 0, 1); rect(ctx, [8, 22, 38, 190], this.lw - w2 - 8, ly, w2, 22, 0, 8); this.text(ctx, l.text, this.lw - w2, ly + 16, { size: 13, col: l.col }); ctx.globalAlpha = 1; } return; }
    let y = Math.max(this.lw < 900 ? 150 : 76, below ? below + 8 : 0);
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
    let y = Math.max(this.top + 18 + this.w.dom.size * 48, this.objBottom ? this.objBottom + 8 : 0);
    for (const s of this.w.myShips()) if (!s.alive) { this.text(ctx, `${s.name} respawns in ${s.respawnT.toFixed(1)}s`, 16, y + 14, { size: 14, col: [255, 150, 130] }); y += 20; }
  }
  /** Top-right chip: up to 3 missions worth sailing to, with a direction arrow and hex distance from the nearest own ship. */
  private missionTracker(ctx: CanvasRenderingContext2D): number {
    const w = this.w, max = this.compact ? 2 : 3, mine = w.myShips().filter(s => s.alive);
    const list = w.missions.filter(m => m.kind === 'treasure' ? m.known : (w.isExplored(m.hex) || w.isVisible(m.hex)));
    const rows = list.map(m => {
      let best: ShipView | undefined, bd = Infinity;
      for (const s of mine) { const d = hdist(s.hex, m.hex); if (d < bd) { bd = d; best = s; } }
      const c = hexCenter(m.hex), ang = best ? Math.atan2(c[1] - best.y, c[0] - best.x) : 0;
      const label = m.kind === 'treasure' ? 'Buried treasure' : m.kind === 'castaway' ? 'Castaways' : 'Message in a bottle';
      const col: RGB = m.kind === 'treasure' ? [255, 210, 80] : m.kind === 'castaway' ? [255, 255, 255] : [150, 226, 206];
      return { label, col, ang, dist: best ? bd : null };
    }).sort((a, b) => (a.dist ?? 999) - (b.dist ?? 999)).slice(0, max);
    if (!rows.length) return 0;
    const size = this.compact ? 11 : 12, rowH = this.compact ? 20 : 22, padX = 9, arrowW = 16, gap = 8;
    const dt = (r: { dist: number | null }) => r.dist === null ? '' : (this.compact ? `${r.dist}` : `${r.dist} hex`);
    const itemW = (r: { label: string; dist: number | null }) => arrowW + this.tw(ctx, r.label, size) + (r.dist !== null ? gap + this.tw(ctx, dt(r), size, true) : 0);
    const ww = rows.reduce((a, r) => Math.max(a, itemW(r)), 0) + padX * 2, x = this.lw - ww - 10, y = this.top + 8, hh = rows.length * rowH + 12;
    this.panel(ctx, { x, y, w: ww, h: hh }, .82, [90, 150, 200], 8);
    rows.forEach((r, i) => {
      const cy = y + 6 + i * rowH + rowH / 2;
      ctx.save(); ctx.translate(x + padX + 7, cy); ctx.rotate(r.ang); polygon(ctx, r.col, [[6, 0], [-3, -4], [-3, 4]]); ctx.restore();
      this.text(ctx, r.label, x + padX + arrowW + 1, cy + 4, { size, col: r.col });
      if (r.dist !== null) this.text(ctx, dt(r), x + ww - padX, cy + 4, { size, bold: true, col: [220, 232, 245], align: 'right' });
    });
    return y + hh;
  }

  // ---- 0.15 story UI: objective tracker, wind compass, dialogue ribbon, chapter briefing and win screen
  private checkBox(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, done: boolean, col: RGB = [130, 235, 150]) {
    rect(ctx, [16, 34, 52], x, y, s, s, 0, 3); rect(ctx, done ? col : [120, 145, 170], x, y, s, s, 1.5, 3);
    if (done) { line(ctx, col, [x + s * .2, y + s * .52], [x + s * .44, y + s * .78], 2.2); line(ctx, col, [x + s * .44, y + s * .78], [x + s * .82, y + s * .22], 2.2); }
  }
  private checkRow(ctx: CanvasRenderingContext2D, x: number, baseY: number, text: string, done: boolean, size: number, maxW: number, col?: RGB) {
    const s = Math.max(9, size - 1);
    this.checkBox(ctx, x, baseY - s, s, done);
    this.text(ctx, fitText(ctx, text, size, maxW - s - 8, done), x + s + 8, baseY, { size, bold: done, col: done ? [150, 235, 160] : (col ?? [235, 242, 250]) });
  }
  /** Story objectives panel: top-left under the team bar. Returns its bottom edge (0 when there is no chapter). */
  private objectivesPanel(ctx: CanvasRenderingContext2D): number {
    const w = this.w, chap = w.chap; if (!chap || !chap.objectives || !chap.objectives.length) return 0;
    const compact = this.compact, size = compact ? 11 : 12, rowH = compact ? 16 : 18, pad = 8, titleS = size + 2;
    const rows = chap.objectives.map(([id, text, opt]) => {
      const o = w.objectives.find(v => v.id === id), need = o ? o.need : 1, prog = o ? Math.min(o.prog, need) : 0, done = !!o?.done;
      return { text: `${text}${need > 1 ? `  ${prog}/${need}` : ''}${opt === 1 ? '  (optional)' : ''}`, done, opt: opt === 1 };
    });
    const maxW = Math.min(compact ? this.lw * .46 : 250, 250);
    let inner = Math.min(this.tw(ctx, chap.title || 'Story', titleS, true) + 2, maxW);
    for (const rw of rows) inner = Math.max(inner, Math.min(this.tw(ctx, rw.text, size, rw.done) + 18, maxW));
    const ww = Math.ceil(inner + pad * 2), hh = pad * 2 + titleS + 4 + rows.length * rowH;
    const r: Rect = { x: compact ? 6 : 10, y: this.top + 8, w: ww, h: hh };
    this.panel(ctx, r, .82, [150, 175, 205], 8); this.blockers.push(r);
    this.text(ctx, fitText(ctx, chap.title || 'Story', titleS, ww - pad * 2, true), r.x + pad, r.y + pad + titleS - 2, { size: titleS, bold: true, col: [255, 224, 130] });
    rows.forEach((rw, i) => this.checkRow(ctx, r.x + pad, r.y + pad + titleS + 4 + i * rowH + rowH - 5, rw.text, rw.done, size, ww - pad * 2, rw.opt ? [170, 195, 220] : undefined));
    return r.y + r.h;
  }
  /** Trade wind compass + tiny Storm note, top-right under the mission tracker. Returns its bottom edge (0 if nothing shown). */
  private windCompass(ctx: CanvasRenderingContext2D, below: number): number {
    const w = this.w, wind = w.wind, wth = w.weatherOn;
    if (wind === null && !wth) return 0;
    const compact = this.compact, y = Math.max(this.top + 8, below ? below + 6 : 0);
    if (wind === null) {
      const ww2 = this.tw(ctx, 'Storm', 12, true) + 22, r: Rect = { x: this.lw - ww2 - 10, y, w: ww2, h: 24 };
      this.panel(ctx, r, .82, [230, 150, 90], 8); this.blockers.push(r);
      this.text(ctx, 'Storm', r.x + 11, r.y + 17, { size: 12, bold: true, col: [255, 195, 125] });
      if (this.hover(r)) this.tip(ctx, r, [{ t: 'Storms slow ships and reloads', col: [255, 210, 160] }], [230, 170, 110], { anchorY: r.y + r.h + 52 });
      return y + r.h;
    }
    const ww = compact ? 94 : 106, hh = compact ? 42 : 48, r: Rect = { x: this.lw - ww - 10, y, w: ww, h: hh };
    this.panel(ctx, r, .84, [110, 180, 220], 8); this.blockers.push(r);
    const cx = r.x + 24, cy = y + hh / 2, rad = compact ? 15 : 17;
    circle(ctx, [12, 36, 58], [cx, cy], rad); circle(ctx, [130, 190, 225], [cx, cy], rad, 1.5);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; line(ctx, [150, 200, 230], [cx + Math.cos(a) * (rad - 4), cy + Math.sin(a) * (rad - 4)], [cx + Math.cos(a) * rad, cy + Math.sin(a) * rad], 1); }
    const dx = Math.cos(wind), dy = Math.sin(wind);                       // world +x = right, +y = down
    line(ctx, [255, 220, 110], [cx - dx * rad * .5, cy - dy * rad * .5], [cx + dx * rad * .62, cy + dy * rad * .62], 3);
    const hx = cx + dx * rad * .8, hy = cy + dy * rad * .8, px = -dy, py = dx;
    polygon(ctx, [255, 228, 130], [[hx + dx * 4.5, hy + dy * 4.5], [hx - dx * 3.5 + px * 5, hy - dy * 3.5 + py * 5], [hx - dx * 3.5 - px * 5, hy - dy * 3.5 - py * 5]]);
    this.text(ctx, 'Wind', r.x + 46, y + hh / 2 + (wth ? -2 : 5), { size: compact ? 12 : 13, bold: true, col: [235, 245, 255] });
    if (wth) this.text(ctx, 'Storm', r.x + 46, y + hh / 2 + 13, { size: 10, bold: true, col: [255, 190, 120] });
    const pct = Math.round(WIND_BONUS * 100);
    if (this.hover(r)) {
      const lines: Array<{ t: string; col?: RGB }> = [{ t: `Trade wind: +${pct}% speed with it, -${pct}% against`, col: [225, 240, 252] }];
      if (wth) lines.push({ t: 'Storms: ships slow, reloads take longer', col: [255, 205, 150] });
      this.tip(ctx, r, lines, [120, 200, 240], { anchorY: r.y + r.h + 52 });
    }
    return y + hh;
  }
  /** Story dialogue ribbon above the ship card. Returns its top edge (or `bottom` when no line is showing). */
  private storyRibbon(ctx: CanvasRenderingContext2D, bottom: number): number {
    const c = this.storyCur; if (!c || this.paused || this.showHelp || this.w.winner !== null) return bottom;
    const lw = this.lw, compact = this.compact || this.input.mode === 'touch', col = c.col ?? [255, 236, 170];
    const known = !!CAPTAINS[c.who], pad = compact ? 8 : 10, port = known ? (compact ? 38 : 46) : 0;
    const ww = Math.min(lw - 16, compact ? 560 : 660), hh = compact ? 60 : 68;
    const r: Rect = { x: lw / 2 - ww / 2, y: bottom - hh, w: ww, h: hh };
    this.panel(ctx, r, .94, mix(col, [90, 150, 200], .4), 12);
    let tx = r.x + pad;
    if (known) { ctx.drawImage(portrait(c.who, port, 0) as CanvasImageSource, r.x + pad, r.y + (hh - port) / 2, port, port); tx = r.x + pad + port + 10; }
    const nameS = compact ? 12 : 13, textS = compact ? 13 : 15, rowH = compact ? 15 : 17;
    if (c.who) this.text(ctx, fitText(ctx, c.who, nameS, r.x + r.w - pad - tx, true), tx, r.y + 19, { size: nameS, bold: true, col: mix(col, [255, 255, 255], .4) });
    const lines = wrapLines(ctx, c.text, textS, r.x + r.w - pad - tx - 22, false, 2);
    let rem = Math.floor(c.t * STORY_CPS), ty = r.y + (c.who ? (compact ? 35 : 38) : (compact ? 24 : 27));
    for (const ln of lines) { if (rem <= 0) break; this.text(ctx, ln.slice(0, rem), tx, ty, { size: textS, col: [250, 248, 240] }); rem -= ln.length; ty += rowH; }
    if (rem > 0) polygon(ctx, mix(col, [255, 255, 255], .35), [[r.x + r.w - 22, r.y + hh - 13], [r.x + r.w - 12, r.y + hh - 13], [r.x + r.w - 17, r.y + hh - 6]]);
    else this.text(ctx, compact ? 'Tap to continue' : 'Click or Space', r.x + r.w - pad, r.y + hh - 7, { size: 10, col: [160, 180, 200], align: 'right' });
    this.buttons.push({ r, fn: () => this.advanceStory() });
    return r.y;
  }
  /** Chapter briefing card shown once at match start. Match runs underneath; dismissed with 'Set sail!' / Enter / Space. */
  private briefScreen(ctx: CanvasRenderingContext2D) {
    const w = this.w, chap = w.chap; if (!chap) { this.briefOpen = false; return; }
    const lw = this.lw, lh = this.lh, compact = this.compact || this.input.mode === 'touch', pad = compact ? 14 : 20;
    rect(ctx, [6, 16, 34, 120], 0, 0, lw, lh);
    const ww = Math.min(lw - 16, compact ? 540 : 640), intW = ww - pad * 2;
    const titleS = compact ? 20 : 26, subS = compact ? 12 : 14, bodyS = compact ? 12 : 14, rowH = compact ? 16 : 18, objH = compact ? 18 : 21, pct = Math.round(WIND_BONUS * 100);
    const brief = wrapLines(ctx, chap.brief || '', bodyS, intW, false, compact ? 5 : 6);
    const wx: Array<{ t: string; col: RGB }> = [];
    if (w.weatherOn) wrapLines(ctx, 'Storms: drifting weather cells slow ships and reloads.', bodyS, intW, false, 2).forEach(t => wx.push({ t, col: [255, 205, 140] }));
    if (w.windOn) wrapLines(ctx, `Trade wind: +${pct}% speed sailing with it, -${pct}% against.`, bodyS, intW, false, 2).forEach(t => wx.push({ t, col: [170, 220, 250] }));
    const objs = chap.objectives ?? [];
    const hh = pad + titleS + 6 + (chap.sub ? subS + 8 : 0) + brief.length * rowH + 10 + objs.length * objH + (wx.length ? 10 + wx.length * rowH : 0) + 16 + 44 + pad;
    const r: Rect = { x: lw / 2 - ww / 2, y: Math.max(6, lh / 2 - hh / 2), w: ww, h: hh };
    this.panel(ctx, r, .96, [255, 215, 110], 16); this.blockers.push(r);
    let y = r.y + pad + titleS - 4;
    this.text(ctx, fitText(ctx, chap.title || 'Story chapter', titleS, intW, true), r.x + pad, y, { size: titleS, bold: true, col: [255, 224, 130] });
    y += 6;
    if (chap.sub) { y += subS; this.text(ctx, fitText(ctx, chap.sub, subS, intW), r.x + pad, y, { size: subS, col: [200, 220, 240] }); y += 8; }
    brief.forEach(l => { y += rowH; this.text(ctx, l, r.x + pad, y, { size: bodyS, col: [232, 240, 248] }); });
    y += 10;
    objs.forEach(([id, text, opt]) => {
      const o = w.objectives.find(v => v.id === id), need = o ? o.need : 1, prog = o ? Math.min(o.prog, need) : 0, done = !!o?.done;
      y += objH;
      this.checkRow(ctx, r.x + pad + 2, y - 2, `${text}${need > 1 ? `  ${prog}/${need}` : ''}${opt === 1 ? '  (optional)' : ''}`, done, bodyS, intW - 4, opt === 1 ? [170, 195, 220] : [255, 235, 160]);
    });
    if (wx.length) { y += 10; wx.forEach(l => { y += rowH; this.text(ctx, l.t, r.x + pad, y, { size: bodyS, col: l.col }); }); }
    const by = r.y + r.h - pad - 44;
    this.button(ctx, { x: r.x + pad, y: by, w: ww - pad * 2, h: 44 }, 'Set sail!', () => this.dismissBrief(), { border: [120, 230, 140], size: compact ? 16 : 18, pulse: true });
    this.text(ctx, compact ? 'Tap Set sail! to begin' : 'Enter or Space to begin', r.x + r.w / 2, by - 8, { size: 11, col: [150, 175, 200], align: 'center' });
  }
  /** 0.15 story win screen: 'Chapter complete!' / 'Chapter failed' + objectives, time, unlocks and Next chapter. */
  private chapterWinScreen(ctx: CanvasRenderingContext2D) {
    const w = this.w, chap = w.chap!, lw = this.lw, lh = this.lh, compact = this.compact || this.input.mode === 'touch', mine = w.winner === w.myTeam;
    rect(ctx, [0, 10, 25, 170], 0, 0, lw, lh); this.blockers.push({ x: 0, y: 0, w: lw, h: lh });
    const ww = Math.min(lw - 16, compact ? 620 : 720), pad = compact ? 16 : 22, intW = ww - pad * 2;
    const titleS = compact ? 28 : 42, subS = compact ? 14 : 17, objS = compact ? 12 : 14, rowH = compact ? 18 : 21, ulS = compact ? 12 : 13;
    const rows = (chap.objectives ?? []).map(([id, text, opt]) => {
      const o = w.objectives.find(v => v.id === id), need = o ? o.need : 1, prog = o ? Math.min(o.prog, need) : 0, done = !!o?.done;
      return { text: `${text}${need > 1 ? `  ${prog}/${need}` : ''}${opt === 1 ? '  (optional)' : ''}`, done };
    });
    const ulTxt = chap.unlocks ? (/^unlocks\b/i.test(chap.unlocks) ? chap.unlocks : `Unlocks: ${chap.unlocks}`) : '';
    const unlockLines = ulTxt ? wrapLines(ctx, ulTxt, ulS, intW, false, 3) : [];
    const t = Math.trunc(w.time), mmss = `${Math.trunc(t / 60)}:${String(t % 60).padStart(2, '0')}`;
    const stars = mine ? starsFor(chap.key ?? '', w.time) : 0;
    const epS = compact ? 12 : 14, epRowH = compact ? 16 : 19;
    const epilogue = mine && chap.epilogue ? wrapLines(ctx, chap.epilogue, epS, intW, false, 3) : [];
    const subTop = pad + titleS + 8;
    let cy = subTop + subS + 10;
    const starTop = cy, starH = stars > 0 ? (compact ? 24 : 30) : 0; cy += starH;
    const epiTop = cy; cy += epilogue.length * epRowH + (epilogue.length ? 8 : 0);
    const objTop = cy; cy += rows.length * rowH + 12;
    const timeTop = cy; cy += 14;
    const ulTop = cy + 4; cy += unlockLines.length ? unlockLines.length * 17 + 8 : 0;
    const btnTop = cy + 8;
    const hh = btnTop + 44 + pad, r: Rect = { x: lw / 2 - ww / 2, y: Math.max(6, Math.min(lh - hh - 6, lh / 2 - hh / 2)), w: ww, h: hh };
    const col: RGB = mine ? [255, 215, 90] : [240, 90, 90], mem = w.winFs.length ? w.winFs : w.teamMembers(w.winner!);
    this.panel(ctx, r, .96, FCOL[mem[0] ?? NEUTRAL] ?? [90, 150, 200], 18);
    const word = mine ? 'Chapter complete!' : 'Chapter failed';
    this.text(ctx, word, r.x + r.w / 2 + 3, r.y + pad + titleS, { size: titleS, bold: true, col: [0, 0, 0], align: 'center' });
    this.text(ctx, word, r.x + r.w / 2, r.y + pad + titleS - 2, { size: titleS, bold: true, col, align: 'center' });
    this.text(ctx, fitText(ctx, chap.title || '', subS, intW, true), r.x + r.w / 2, r.y + subTop + subS, { size: subS, bold: true, col: [235, 240, 250], align: 'center' });
    if (stars > 0) {
      const ss = compact ? 19 : 24, gapS = compact ? 28 : 34, cx0 = r.x + r.w / 2;
      for (let i = 0; i < 3; i++) {
        const on = i < stars, sx = cx0 + (i - 1) * gapS, sy = r.y + starTop + ss - 4;
        this.text(ctx, on ? '★' : '☆', sx + 2, sy + 2, { size: ss, bold: true, col: [10, 20, 34], align: 'center' });
        this.text(ctx, on ? '★' : '☆', sx, sy, { size: ss, bold: true, col: on ? [255, 215, 90] : [92, 110, 132], align: 'center' });
      }
    }
    epilogue.forEach((l, i) => this.text(ctx, l, r.x + r.w / 2, r.y + epiTop + (i + 1) * epRowH - 2, { size: epS, col: [214, 240, 222], align: 'center' }));
    rows.forEach((rw, i) => this.checkRow(ctx, r.x + pad + 8, r.y + objTop + i * rowH + rowH - 5, rw.text, rw.done, objS, intW - 16));
    this.text(ctx, `Time ${mmss}   -   Castaways rescued ${w.rescued}`, r.x + r.w / 2, r.y + timeTop, { size: compact ? 12 : 13, col: [190, 208, 228], align: 'center' });
    unlockLines.forEach((l, i) => this.text(ctx, l, r.x + pad, r.y + ulTop + (i + 1) * 17, { size: ulS, col: [170, 235, 190] }));
    const btns: Array<[string, () => void, RGB]> = [['Rematch', () => this.actions.rematch(), [255, 215, 110]]];
    if (this.actions.nextChapter) btns.push(['Next chapter', () => this.actions.nextChapter?.(), [120, 230, 140]]);
    btns.push(['Back to the menu', () => this.actions.leave(), [120, 160, 210]]);
    const gap = 12, bw = Math.min(220, (r.w - pad * 2 - gap * (btns.length - 1)) / btns.length), tot = btns.length * bw + (btns.length - 1) * gap, bx = r.x + (r.w - tot) / 2, by = r.y + btnTop;
    btns.forEach(([lab, fn, bc], i) => this.button(ctx, { x: bx + i * (bw + gap), y: by, w: bw, h: 44 }, lab, fn, { border: bc, size: compact ? 14 : 16, pulse: lab === 'Next chapter' }));
  }

  /** Alerts from the server: up to 3 stacked top-centre banners plus pulsing edge arrows pointing at off-screen ones. */
  private drawAlerts(ctx: CanvasRenderingContext2D) {
    if (!this.alerts.length) return;
    const lw = this.lw, lh = this.lh, cam = this.cam, base = this.compact ? 14 : 16;
    let y = this.top + 88;
    this.alerts.forEach((a, i) => {
      const alpha = clamp(Math.min((4 - a.t) / .3, a.t / .55), 0, 1); if (alpha <= 0) return;
      let size = base, tw = this.tw(ctx, a.text, size, true);
      const maxW = lw - 40;
      while (size > 10 && tw > maxW - 26) { size--; tw = this.tw(ctx, a.text, size, true); }
      const h = this.compact ? 32 : 38, ww = Math.min(maxW, tw + 46), x = lw / 2 - ww / 2;
      ctx.globalAlpha = alpha;
      this.panel(ctx, { x, y, w: ww, h }, .93, a.col, 9);
      circle(ctx, a.col, [x + 17, y + h / 2], 5 + Math.sin(this.time * 6 + i) * 1.2);
      this.text(ctx, a.text, x + 30, y + h / 2 + size * .36, { size, bold: true, col: [255, 255, 255] });
      ctx.globalAlpha = 1; y += h + 6;
    });
    if (!cam) return;
    const left = 26, right = lw - 26, top = this.top + 22, bottom = lh - 26;
    this.alerts.forEach((a, i) => {
      const [sx, sy] = cam.w2s(a.pos), ax = sx / this.u, ay = sy / this.u;
      if (ax >= left && ax <= right && ay >= top && ay <= bottom) return;
      const qx = clamp(ax, left, right), qy = clamp(ay, top, bottom), ang = Math.atan2(ay - lh / 2, ax - lw / 2);
      const alpha = clamp(a.t / .55, 0, 1) * clamp((4 - a.t) / .25, 0, 1); if (alpha <= 0) return;
      const pulse = .72 + .28 * Math.sin(this.time * 7 + i);
      ctx.save(); ctx.globalAlpha = alpha; ctx.translate(qx, qy); ctx.rotate(ang);
      circle(ctx, [8, 22, 38, 230], [0, 0], 15 * pulse); circle(ctx, a.col, [0, 0], 15 * pulse, 2);
      polygon(ctx, a.col, [[10 * pulse, 0], [-6 * pulse, -7 * pulse], [-6 * pulse, 7 * pulse]]);
      ctx.restore(); ctx.globalAlpha = 1;
    });
  }

  /** Hover tooltip over the map: ship / town / mission / gift under the pointer. */
  private tooltip(ctx: CanvasRenderingContext2D, mm: Rect) {
    const w = this.w, inp = this.input, cam = this.cam;
    if (!cam || this.paused || this.showHelp || w.winner !== null || w.pending || w.cutscene) return;
    if (inp.mode !== 'mouse' || !inp.pointerInside || inp.drag || inp.miniDrag || inp.panning) return;
    const [cx, cy] = inp.pointer, px = cx / this.u, py = cy / this.u;
    const inR = (r: Rect) => px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
    if (inR(mm) || this.buttons.some(b => inR(b.r)) || this.blockers.some(inR)) return;
    const wp = cam.s2w(inp.pointer), hex = pixelToHex(wp);
    let border: RGB = [90, 150, 200];
    const lines: Array<{ t: string; col?: RGB; size?: number; bold?: boolean; bar?: [number, RGB] }> = [];
    let ship: ShipView | undefined, bd = Infinity;
    const reach = 30 / Math.max(.6, cam.z) + 8;
    for (const s of w.ships.values()) { if (!s.alive) continue; const d = Math.hypot(s.x - wp[0], s.y - wp[1]); if (d < reach && d < bd) { ship = s; bd = d; } }
    if (ship) {
      const s = ship, info = CAPTAINS[s.captain], arch = info ? ARCH[info.arch]?.[0] : '';
      border = FCOL[s.f] ?? [90, 150, 200];
      const cls = classInfo(s.kind).name;
      lines.push({ t: s.name, bold: true, size: 14, col: [255, 255, 255] });
      lines.push({ t: `${s.captain}${arch ? '  -  ' + arch : ''}`, size: 12, col: [190, 215, 235] });
      lines.push({ t: s.f === w.me ? cls : `${cls}  -  ${w.sameTeam(s.f, w.me) ? 'ally' : w.label(s.f)}`, size: 12, col: s.f === w.me ? [255, 215, 110] : (FCOL[s.f] ?? [200, 200, 200]) });
      if (s.f === w.me && w.ammoOn) lines.push({ t: `Ammo: ${ammoInfo(s.ammo).name}${s.chill > 0 ? `  -  slowed ${s.chill.toFixed(1)}s` : ''}`, size: 12, col: [200, 225, 250] });
      else if (s.chill > 0) lines.push({ t: `Slowed ${s.chill.toFixed(1)}s`, size: 12, col: [150, 210, 255] });
      lines.push({ t: `HP ${Math.trunc(s.hp)}/${s.maxHp}`, size: 12, bar: [clamp(s.hp / s.maxHp, 0, 1), s.hp / s.maxHp > .4 ? [90, 220, 100] : [235, 70, 55]] });
      if (s.f === w.me) lines.push({ t: 'Click to select', size: 11, col: [150, 200, 235] });
    } else {
      const t = w.townAt(hex);
      if (t && w.isExplored(t.hex)) {
        border = FCOL[t.owner] ?? FCOL[NEUTRAL] ?? [90, 150, 200];
        const kind = ({ home: 'Home Port', port: 'Trading Port', lair: 'Pirate Lair' } as Record<string, string>)[t.kind] ?? 'Town';
        lines.push({ t: t.name, bold: true, size: 14, col: [255, 255, 255] });
        lines.push({ t: t.owner === NEUTRAL ? 'Neutral' : w.label(t.owner), size: 12, col: FCOL[t.owner] ?? [200, 200, 200] });
        lines.push({ t: `${kind}  -  Tier ${t.tier}/3`, size: 12, col: [255, 215, 110] });
        if (t.visible) { const mh = townMaxHp(t), f = clamp(t.hp / mh, 0, 1); lines.push({ t: `HP ${Math.trunc(t.hp)}/${mh}`, size: 12, bar: [f, border] }); }
      } else if (w.kind(hex) === 'island' && w.isExplored(hex)) {
        const st = w.structAt(hex);
        if (st) {
          const info = structInfo(st.kind); border = FCOL[st.owner] ?? FCOL[NEUTRAL] ?? [90, 150, 200];
          lines.push({ t: info.name, bold: true, size: 14, col: [255, 255, 255] });
          lines.push({ t: st.owner === NEUTRAL ? 'Neutral' : w.label(st.owner), size: 12, col: FCOL[st.owner] ?? [200, 200, 200] });
          if (st.visible) { const f = clamp(st.hp / Math.max(1, st.maxHp), 0, 1); lines.push({ t: `HP ${Math.trunc(st.hp)}/${st.maxHp}`, size: 12, bar: [f, border] }); }
          lines.push({ t: info.blurb, size: 11, col: [170, 195, 220] });
        } else {
          border = [130, 190, 150];
          lines.push({ t: 'Island', bold: true, size: 14, col: [255, 255, 255] });
          lines.push({ t: 'Sail a ship next to it to build a fort, watchtower or harbour', size: 11, col: [200, 220, 235] });
        }
      } else if (w.isWhirl(hex) && w.isExplored(hex)) {
        border = [110, 190, 255];
        lines.push({ t: 'Whirlpool', bold: true, size: 14, col: [255, 255, 255] });
        lines.push({ t: `Ships here sail at ${Math.round(WHIRL_SLOW * 100)}% speed`, size: 11, col: [190, 220, 245] });
      } else {
        const m = w.missionAt(wp);
        if (m && (m.kind === 'treasure' ? m.known : (w.isVisible(m.hex) || w.isExplored(m.hex)))) {
          const label = m.kind === 'treasure' ? 'Buried treasure' : m.kind === 'castaway' ? 'Castaways' : 'Message in a bottle';
          border = m.kind === 'treasure' ? [255, 210, 80] : m.kind === 'castaway' ? [240, 235, 220] : [150, 226, 206];
          lines.push({ t: label, bold: true, size: 14, col: [255, 255, 255] });
          if (m.name && m.name !== label) lines.push({ t: m.name, size: 11, col: [190, 215, 235] });
        } else {
          const g = w.gifts.find(g => g.hex[0] === hex[0] && g.hex[1] === hex[1] && w.isExplored(g.hex));
          if (g) {
            border = [255, 215, 90];
            const k = ({ gold: 'Gold', wood: 'Wood', upgrade: 'Upgrade', festive: 'Festive' } as Record<string, string>)[g.kind] ?? '';
            lines.push({ t: 'New Year gift', bold: true, size: 14, col: [255, 255, 255] });
            if (k) lines.push({ t: k, size: 11, col: [255, 230, 150] });
          }
        }
      }
    }
    if (!lines.length) return;
    const pad = 9, rowH = 18, barW = 64;
    let innerW = 0;
    for (const l of lines) { const tw = this.tw(ctx, l.t, l.size ?? 12, l.bold ?? false) + (l.bar ? barW + 8 : 0); if (tw > innerW) innerW = tw; }
    const ww = innerW + pad * 2, hh = lines.length * rowH + pad * 2 - 3;
    const x = clamp(px + 16, 6, Math.max(6, this.lw - ww - 6)), y = clamp(py + 18, 6, Math.max(6, this.lh - hh - 6));
    this.panel(ctx, { x, y, w: ww, h: hh }, .93, border, 8);
    lines.forEach((l, i) => {
      const ly = y + pad + 12 + i * rowH;
      this.text(ctx, l.t, x + pad, ly, { size: l.size ?? 12, bold: l.bold, col: l.col ?? [225, 235, 245] });
      if (l.bar) {
        const bx = x + pad + this.tw(ctx, l.t, l.size ?? 12, l.bold ?? false) + 8, by = ly - 7;
        rect(ctx, [20, 30, 40], bx, by, barW, 7, 0, 3); rect(ctx, l.bar[1], bx, by, barW * clamp(l.bar[0], 0, 1), 7, 0, 3);
        rect(ctx, [160, 180, 200], bx, by, barW, 7, 1, 3);
      }
    });
  }

  // ---- first-match tutorial hints (localStorage 'booty.tut' = '1' once done/skipped; pause menu toggles 'booty.hints')
  private tutH(): number { return this.compact || this.input.mode === 'touch' ? Math.max(34, Math.ceil(38 / this.u)) : 34; }
  private finishTut() { this.tutStage = 5; try { localStorage.setItem('booty.tut', '1'); } catch { /* private mode */ } }
  private tutDismiss(skipAll: boolean) {
    if (skipAll || this.tutStage >= 4) { this.finishTut(); return; }
    this.tutStage++; this.tutHold = .9; this.tutTownT = 0;
  }
  private updateTutorial(dt: number) {
    if (this.tutStage >= 5 || !this.actions.hintsOn() || this.paused || this.showHelp) return;
    if (this.tutHold > 0) { this.tutHold -= dt; return; }
    const w = this.w;
    if (this.tutStage === 0) {
      if (w.myShips().some(s => s.alive && (s.path.length > 0 || s.mode !== '' || s.moving))) { this.tutStage = 1; this.tutHold = 1.2; }
      return;
    }
    if (this.tutStage === 1) {
      let near = this.input.selTown !== null;
      if (!near) for (const t of w.towns.values()) if (t.owner !== NEUTRAL && w.sameTeam(t.owner, w.me)) for (const s of w.myShips()) if (s.alive && hdist(t.hex, s.hex) <= 1) { near = true; break; }
      if (near) { this.tutStage = 2; this.tutHold = 1.2; }
      return;
    }
    if (this.tutStage === 2) {
      let near = false;
      for (const t of w.towns.values()) if (t.visible && !w.sameTeam(t.owner, w.me)) for (const s of w.myShips()) if (s.alive && hdist(t.hex, s.hex) <= 4) { near = true; break; }
      if (near) { this.tutStage = 3; this.tutHold = 1.2; }
      return;
    }
    if (this.tutStage === 3) {
      if (w.teamTownCount(w.myTeam) >= 1) { this.tutTownT += dt; if (this.tutTownT >= 2.5) { this.tutStage = 4; this.tutTownT = 0; } } else this.tutTownT = 0;
    }
  }
  private tutorialText(): string {
    if (this.tutStage >= 5 || !this.actions.hintsOn() || this.paused || this.showHelp || this.w.winner !== null) return '';
    const touch = this.input.mode === 'touch', w = this.w;
    switch (this.tutStage) {
      case 0: return touch ? 'Tap one of your ships, then tap the sea to sail' : 'Click one of your ships, then right-click the sea to sail';
      case 1: return touch ? 'Sail next to your own town to repair and upgrade with the green buttons - or tap the town to fortify and build ships'
        : (w.ammoOn ? 'Sail next to your own town to repair and upgrade (click a green card) - or click the town to fortify and build ships' : 'Sail next to your own town to repair and buy upgrades with 1 / 2 / 3 — or click the town to fortify and build ships');
      case 2: return touch ? 'Tap an enemy town to attack; stay beside it to capture it' : 'Right-click an enemy town to attack; hold your ships beside it to capture it';
      default: return `Hold ${w.winNeed(w.myTeam)} towns for ${HOLD} seconds to win`;
    }
  }
  private tutorialStrip(ctx: CanvasRenderingContext2D, panelTop: number) {
    const text = this.tutorialText(); if (!text) return;
    const compact = this.compact || this.input.mode === 'touch', bh = this.tutH(), fs = compact ? 12 : 14;
    const gotW = Math.max(56, this.tw(ctx, 'Got it', 13, true) + 20), skipW = Math.max(compact ? 44 : 70, this.tw(ctx, compact ? 'Skip' : 'Skip hints', 12) + 16);
    const avail = this.lw - 16 - gotW - skipW - 34;
    let size = fs, tw = this.tw(ctx, text, size);
    while (size > 9 && tw > avail) { size--; tw = this.tw(ctx, text, size); }
    const ww = Math.min(this.lw - 16, Math.min(tw, avail) + gotW + skipW + 34), x = clamp(this.lw / 2 - ww / 2, 8, Math.max(8, this.lw - ww - 8)), y = panelTop - 74 - bh;
    this.panel(ctx, { x, y, w: ww, h: bh }, .88, [255, 215, 110], 8);
    this.text(ctx, text, x + 12, y + bh / 2 + size * .36, { size, col: [255, 245, 205] });
    const bH = bh - 8, skipR = { x: x + ww - skipW - 8, y: y + 4, w: skipW, h: bH }, gotR = { x: skipR.x - gotW - 6, y: y + 4, w: gotW, h: bH };
    this.panel(ctx, skipR, .85, [120, 140, 160], 6); this.text(ctx, compact ? 'Skip' : 'Skip hints', skipR.x + skipR.w / 2, skipR.y + bH / 2 + 4, { size: compact ? 11 : 12, bold: true, col: [210, 220, 232], align: 'center' });
    this.panel(ctx, gotR, .9, [120, 230, 140], 6); this.text(ctx, 'Got it', gotR.x + gotR.w / 2, gotR.y + bH / 2 + 4, { size: compact ? 12 : 13, bold: true, col: [230, 255, 230], align: 'center' });
    this.tutHits.push({ r: gotR, fn: () => this.tutDismiss(false) }, { r: skipR, fn: () => this.tutDismiss(true) });
  }

  private commBanner(ctx: CanvasRenderingContext2D) {
    const c = this.comm; if (!c) return;
    const head = c.ship ? `${c.name}  -  ${c.ship}` : c.name;
    const tw = Math.max(this.tw(ctx, c.text, 17, true), this.tw(ctx, head, 12)) + 92, r = { x: this.lw / 2 - tw / 2, y: this.top + 18, w: tw, h: 62 };
    this.panel(ctx, r, .92, FCOL[c.faction] ?? [90, 150, 200], 10);
    ctx.drawImage(portrait(c.name, 46, c.faction) as CanvasImageSource, r.x + 9, r.y + 8, 46, 46);
    this.text(ctx, head, r.x + 66, r.y + 22, { size: 12, col: mix(FCOL[c.faction] ?? [200, 200, 200], [255, 255, 255], .45) });
    this.text(ctx, c.text, r.x + 66, r.y + 46, { size: 17, bold: true });
  }
  /** 0.16 quick-chat strip: 6 canned lines + 4 emotes, fixed vocabulary (no free text). */
  private quickChatPanel(ctx: CanvasRenderingContext2D) {
    const lw = this.lw, lh = this.lh, compact = this.compact || this.input.mode === 'touch';
    const ww = Math.min(lw - 16, compact ? 520 : 600), pad = 10, intW = ww - pad * 2;
    const colW = (intW - 8) / 2, bh = compact ? 26 : 30, emoteH = compact ? 34 : 38;
    const hh = pad + 22 + 3 * (bh + 6) + 8 + emoteH + pad;
    const r: Rect = { x: lw / 2 - ww / 2, y: Math.max(this.top + 8, lh - hh - 12), w: ww, h: hh };
    this.panel(ctx, r, .95, [120, 190, 240], 12); this.blockers.push(r);
    this.text(ctx, fitText(ctx, 'Quick chat  -  tap a line, or press 1-6 / 7-0 (R or Esc closes)', compact ? 11 : 12, intW, true), r.x + pad, r.y + pad + 13, { size: compact ? 11 : 12, bold: true, col: [190, 225, 250] });
    const y0 = r.y + pad + 24;
    for (let i = 0; i < 6; i++) {
      const rr: Rect = { x: r.x + pad + (i % 2) * (colW + 8), y: y0 + Math.floor(i / 2) * (bh + 6), w: colW, h: bh };
      rect(ctx, [18, 40, 64], rr.x, rr.y, rr.w, rr.h, 0, 8); rect(ctx, [90, 150, 200], rr.x, rr.y, rr.w, rr.h, 1.5, 8);
      this.text(ctx, fitText(ctx, `${i + 1}. ${QUICK_LINES[i]}`, compact ? 11 : 12, rr.w - 16), rr.x + 8, rr.y + rr.h / 2 + 4.5, { size: compact ? 11 : 12, col: [235, 244, 252] });
      this.buttons.push({ r: rr, fn: () => this.input.say(i) });
    }
    const ey = y0 + 3 * (bh + 6) + 2, ew = (intW - 3 * 6) / 4, keys = ['7', '8', '9', '0'];
    for (let i = 0; i < 4; i++) {
      const rr: Rect = { x: r.x + pad + i * (ew + 6), y: ey, w: ew, h: emoteH };
      rect(ctx, [26, 44, 70], rr.x, rr.y, rr.w, rr.h, 0, 8); rect(ctx, [130, 170, 210], rr.x, rr.y, rr.w, rr.h, 1.5, 8);
      this.text(ctx, `${keys[i]}  ${EMOTES[i]}`, rr.x + rr.w / 2, rr.y + rr.h / 2 + 5, { size: compact ? 14 : 16, col: [240, 248, 255], align: 'center' });
      this.buttons.push({ r: rr, fn: () => this.input.say(6 + i) });
    }
  }
  private netBanner(ctx: CanvasRenderingContext2D) {
    const msg = this.reconnecting ? 'Connection lost - reconnecting...' : (this.netRtt && this.netRtt > 400 ? `Slow connection (${Math.round(this.netRtt)} ms)` : '');
    if (!msg) return;
    const ww = this.tw(ctx, msg, 17, true) + 30; this.panel(ctx, { x: this.lw / 2 - ww / 2, y: this.top + 12, w: ww, h: 34 }, .92, [255, 190, 90], 8); this.text(ctx, msg, this.lw / 2, this.top + 35, { size: 17, bold: true, col: [255, 230, 160], align: 'center' });
  }

  private hintText(): string {
    const w = this.w, inp = this.input, sel = [...inp.selected].map(i => w.ships.get(i)).filter((s): s is ShipView => !!s && s.alive), [g, wd] = w.myRes();
    if (sel.some(s => w.dockedTown(s) && (['sails', 'cannons', 'hull'] as const).some(k => w.canBuy(s, k)))) return w.ammoOn ? 'Docked & ready!  Click a green card to upgrade' : 'Docked & ready!  Press 1 / 2 / 3 (or click a green card) to upgrade';
    if (sel.some(s => (['sails', 'cannons', 'hull'] as const).some(k => w.canAfford(s, k)))) return 'You can afford upgrades - sail next to one of your towns  (T = nearest port)';
    if (inp.selTown !== null) { const t = w.towns.get(inp.selTown), c = t ? townUpgradeCost(t) : null; if (c && g >= c[0] && wd >= c[1]) return 'Press U to fortify this town: more cannons, HP and income'; }
    const shipCost = w.classesOn ? CLASSES.sloop.cost : SHIP_COST;
    if (w.myShips().length < MAX_SHIPS && g >= shipCost[0] && wd >= shipCost[1]) return w.classesOn ? 'You can afford a new ship - pick a class in the Build row (B = Brig)' : 'You can afford a new ship - press B (built at the selected town, else your home port)';
    if (w.missions.some(m => m.kind === 'treasure' && m.known)) return 'Treasure map! Right-click the red X to send ships there and dig it up';
    if (inp.patrolArm) return 'PATROL: click the far end of the patrol route (Esc cancels)';
    if (w.time < 90) return 'Right-click: sea = sail, enemy = ATTACK, your town = GUARD.   P = patrol   - explore to clear the fog!';
    return '';
  }
  private hintBar(ctx: CanvasRenderingContext2D, top: number) {
    if (this.compact) return;                          // small screens: the glowing buttons already say it, and the sea needs the space
    const m = this.hintText(); if (!m) return;
    const ww = this.tw(ctx, m, 14) + 24, x = clamp(this.lw / 2 - ww / 2 + 100, 8, this.lw - ww - 8), r = { x, y: top - 64, w: ww, h: 26 };
    this.panel(ctx, r, .85, [255, 215, 110], 8); this.text(ctx, m, r.x + 12, r.y + 18, { size: 14, col: [255, 245, 200] });
  }

  /** Bottom panel (ships or town). Returns its top edge so other things can sit above it. */
  private bottomPanel(ctx: CanvasRenderingContext2D, mm: Rect): number {
    if (this.input.mode === 'touch') return this.touchPanel(ctx, mm);
    const w = this.w, inp = this.input, pw = 600, classesOn = w.classesOn, ammoOn = w.ammoOn;
    const ph = 118 + (ammoOn ? 36 : 0) + (classesOn ? 42 : 0);      // compact desktop card: 118 base + ammo + build rows
    let x = Math.max(this.lw / 2 - pw / 2 + 120, mm.x + mm.w + 21); x = Math.min(x, this.lw - pw - 8);
    const r = { x, y: this.lh - ph - 14, w: pw, h: ph }; this.panel(ctx, r, .86, [90, 150, 200], 12); this.blockers.push(r);
    const mine = w.myShips();
    mine.forEach((s, i) => {
      const br = { x: r.x + i * 104, y: r.y - 32, w: 100, h: 26 }; const on = inp.selected.has(s.id);
      this.panel(ctx, br, s.alive ? .82 : .45, on ? [255, 240, 130] : FCOL[w.me]!, 6); this.buttons.push({ r: br, fn: () => { if (s.alive) { inp.selected = new Set([s.id]); inp.selTown = null; inp.selHex = null; w.send(['hail', s.id]); } } });
      this.text(ctx, s.alive ? `${i + 1} ${s.name.split(' ')[0]}` : `sunk ${Math.ceil(s.respawnT)}s`, br.x + 8, br.y + 13, { size: 11, col: s.alive ? [255, 255, 255] : [255, 130, 120] });
      if (s.alive) { rect(ctx, [20, 30, 40], br.x + 8, br.y + 17, 84, 5); rect(ctx, s.hp / s.maxHp > .4 ? [90, 220, 100] : [235, 70, 55], br.x + 8, br.y + 17, 84 * clamp(s.hp / s.maxHp, 0, 1), 5); }
    });
    const [g, wd] = w.myRes(), full = mine.length >= MAX_SHIPS, afford = g >= SHIP_COST[0] && wd >= SHIP_COST[1] && !full;
    const bb = { x: r.x + r.w - 190, y: r.y - 32, w: 190, h: 26 };
    if (!classesOn) {
      this.button(ctx, bb, '', () => inp.build(), { border: afford ? [120, 255, 140] : [90, 100, 110], pulse: afford });
      this.text(ctx, 'B  BUILD SHIP', bb.x + 8, bb.y + 18, { size: 13, bold: true, col: afford ? [255, 255, 255] : [150, 160, 170] });
      this.coin(ctx, bb.x + 124, bb.y + 13, 5); this.text(ctx, String(SHIP_COST[0]), bb.x + 131, bb.y + 17, { size: 11, col: [255, 235, 150] });
      this.wood(ctx, bb.x + 156, bb.y + 12, 4); this.text(ctx, String(SHIP_COST[1]), bb.x + 163, bb.y + 17, { size: 11, col: [225, 190, 140] });
    }
    if (w.humanF.filter(h => h !== w.me && !w.aiFleets.has(h)).length > 0) {
      const others = w.humanF.filter(h => h !== w.me && !w.aiFleets.has(h)), ally = others.some(h => w.sameTeam(h, w.me)), ok = w.canParley();
      const pb = { x: bb.x - 160, y: bb.y, w: 152, h: 26 };
      this.button(ctx, pb, ok ? 'L  PARLEY' : (ally ? 'L  ALLIED' : 'L  PARLEY'), () => inp.parley(), { border: ok ? [255, 215, 110] : (ally ? [120, 230, 160] : [90, 100, 110]), dim: !(ok || ally), size: 12 });
    }
    const sel = [...inp.selected].map(i => w.ships.get(i)).filter((s): s is ShipView => !!s && s.alive);
    const town = inp.selTown !== null ? w.towns.get(inp.selTown) : undefined;
    const sHex = inp.selHex && w.kind(inp.selHex) === 'island' && w.isExplored(inp.selHex) ? inp.selHex : null;
    if (sHex) this.structPanel(ctx, r, sHex);
    else if (town) this.townPanel(ctx, r, town, afford, classesOn);
    else if (!sel.length) {
      this.text(ctx, 'No ship selected', r.x + r.w / 2, r.y + 52, { size: 22, bold: true, col: [150, 170, 190], align: 'center' });
      this.text(ctx, 'Click a ship or drag a box  |  Q = whole fleet  |  click your town for town actions', r.x + r.w / 2, r.y + 82, { size: 13, col: [150, 170, 190], align: 'center' });
    } else this.shipPanel(ctx, r, sel);
    let fy = r.y + r.h - 6;
    if (classesOn) { fy -= 36; this.buildRow(ctx, r.x + 12, fy, r.w - 24, 34, r.y - 8); fy -= 6; }
    if (ammoOn && sel.length) { fy -= 28; this.ammoRow(ctx, r.x + 12, fy, r.w - 24, 28, sel, r); }
    else if (ammoOn) this.text(ctx, 'Select a ship to choose ammo (keys 1-4)', r.x + 12, r.y + 134, { size: 11, col: [150, 175, 200] });
    return r.y;
  }

  /** Phone / tablet layout: big thumb-sized buttons along the bottom. Returns the top edge of the lowest row. */
  private touchPanel(ctx: CanvasRenderingContext2D, mm: Rect): number {
    const w = this.w, inp = this.input, lw = this.lw, lh = this.lh, bh = Math.max(46, Math.ceil(42 / this.u)), gap = 6;      // always at least 42 real pixels tall
    const sel = [...inp.selected].map(i => w.ships.get(i)).filter((s): s is ShipView => !!s && s.alive);
    const town = inp.selTown !== null ? w.towns.get(inp.selTown) : undefined, [g, wd] = w.myRes();
    const sHex = inp.selHex && w.kind(inp.selHex) === 'island' && w.isExplored(inp.selHex) ? inp.selHex : null;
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
    const full = w.myShips().length >= MAX_SHIPS, shipCol = FCOL[w.me] ?? FCOL[NEUTRAL]!, shipOk = g >= SHIP_COST[0] && wd >= SHIP_COST[1] && !full;
    const classBtn = (kind: ShipClass, bx: number, by: number, cw: number) => {
      const ci = CLASSES[kind], cost = ci.cost, ok = !full && g >= cost[0] && wd >= cost[1];
      const r = { x: bx, y: by, w: cw, h: bh };
      this.panel(ctx, r, .9, ok ? [120, 200, 140] : [80, 100, 120], 8);
      this.shipPic(ctx, kind, shipCol, r.x + 4, r.y + 4, Math.min(34, cw * .3), bh - 8);
      this.text(ctx, ci.name, r.x + 40, r.y + bh / 2 + 1, { size: 14, bold: true, col: ok ? [255, 255, 255] : [160, 170, 180] });
      this.text(ctx, `${cost[0]}g ${cost[1]}w`, r.x + 40, r.y + bh / 2 + 16, { size: 11, col: ok ? [255, 235, 150] : [200, 170, 120] });
      this.buttons.push({ r, fn: () => { if (ok) inp.build(kind); else this.note(full ? `Fleet full (${MAX_SHIPS} ships)` : `Need ${cost[0]}g ${cost[1]}w for a ${ci.name}`); } });
    };
    if (sHex) {
      const st = w.structAt(sHex), col = FCOL[w.me] ?? FCOL[NEUTRAL]!, near = w.myShips().some(s => s.alive && hdist(s.hex, sHex) <= 1);
      if (st) {
        const info = structInfo(st.kind), oc = FCOL[st.owner] ?? FCOL[NEUTRAL]!, mh = Math.max(1, st.maxHp), hh2 = bh + 22, bw2 = Math.min(430, right - left);
        y -= hh2 + gap;
        const r2 = { x: left, y, w: bw2, h: hh2 };
        this.panel(ctx, r2, .9, oc, 8); this.blockers.push(r2);
        const ic = structIcon(st.kind, oc, bh - 10); if (ic) ctx.drawImage(ic as CanvasImageSource, r2.x + 5, r2.y + 5, bh - 10, bh - 10);
        this.text(ctx, info.name, r2.x + bh + 6, r2.y + 20, { size: 15, bold: true });
        this.text(ctx, `${st.owner === NEUTRAL ? 'Neutral' : w.label(st.owner)}${st.visible ? `   HP ${Math.trunc(st.hp)}/${mh}` : ''}`, r2.x + bh + 6, r2.y + 37, { size: 12, col: oc });
        if (st.visible) { const f = clamp(st.hp / mh, 0, 1), bw3 = bw2 - bh - 18; rect(ctx, [20, 30, 40], r2.x + bh + 6, r2.y + 42, bw3, 6, 0, 3); rect(ctx, oc, r2.x + bh + 6, r2.y + 42, bw3 * f, 6, 0, 3); }
        this.text(ctx, fitText(ctx, info.blurb, 11, bw2 - 16), r2.x + 8, r2.y + bh + 15, { size: 11, col: [180, 205, 228] });
      } else {
        y -= 24; this.text(ctx, 'Build on this island', left, y + 16, { size: 14, bold: true });
        y -= 2; y -= bh + gap;
        const cw = Math.min(170, (right - left - gap * 2) / 3);
        STRUCT_ORDER.forEach((kind, i) => {
          const info = structInfo(kind), cost = info.cost, afford2 = g >= cost[0] && wd >= cost[1], ok = near && afford2, r2 = { x: left + i * (cw + gap), y, w: cw, h: bh };
          this.panel(ctx, r2, .9, ok ? [120, 200, 140] : [80, 100, 120], 8);
          const ic = structIcon(kind, ok ? col : mix(col, [120, 130, 140], .6), bh - 10); if (ic) ctx.drawImage(ic as CanvasImageSource, r2.x + 4, r2.y + 5, bh - 10, bh - 10);
          this.text(ctx, info.name, r2.x + bh + 2, r2.y + bh / 2 - 2, { size: 13, bold: true, col: ok ? [255, 255, 255] : [165, 175, 185] });
          this.text(ctx, `${cost[0]}g ${cost[1]}w`, r2.x + bh + 2, r2.y + bh / 2 + 13, { size: 11, col: ok ? [255, 235, 150] : [210, 170, 120] });
          this.buttons.push({ r: r2, fn: () => { if (ok) inp.buildStruct(kind as StructKind, sHex); else this.note(!near ? 'Sail a ship beside the island first' : `Need ${cost[0]}g ${cost[1]}w for a ${info.name.toLowerCase()}`); } });
        });
        if (!near) { y -= 18; this.text(ctx, 'Sail a ship beside the island to build', left, y + 12, { size: 12, col: [255, 190, 130] }); }
      }
    } else if (town && town.owner === w.me) {
      y -= bh + gap;
      const uc = townUpgradeCost(town), canF = !!uc && g >= uc[0] && wd >= uc[1];
      if (w.classesOn) {
        const fw = Math.min(160, (right - left) * .3);
        this.button(ctx, { x: left, y, w: fw, h: bh }, uc ? `Fortify ${uc[0]}g ${uc[1]}w` : 'Fortified (max)', () => inp.fortify(), { border: canF ? [120, 255, 140] : [90, 100, 110], pulse: canF, size: 13, dim: !canF });
        const bx = left + fw + gap, cw = Math.min(150, (right - bx - gap * (CLASS_ORDER.length - 1)) / CLASS_ORDER.length);
        CLASS_ORDER.forEach((kind, i) => classBtn(kind, bx + i * (cw + gap), y, cw));
        this.text(ctx, `${town.name} ${town.tier}/3`, left, y - 8, { size: 13, bold: true });
      } else {
        this.button(ctx, { x: left, y, w: 180, h: bh }, uc ? `Fortify ${uc[0]}g ${uc[1]}w` : 'Fortified (max)', () => inp.fortify(), { border: canF ? [120, 255, 140] : [90, 100, 110], pulse: canF, size: 14, dim: !canF });
        this.button(ctx, { x: left + 186, y, w: 180, h: bh }, `Build ship ${SHIP_COST[0]}g ${SHIP_COST[1]}w`, () => inp.build(), { border: shipOk ? [120, 255, 140] : [90, 100, 110], pulse: shipOk, size: 14, dim: !shipOk });
        this.text(ctx, `${town.name} ${town.tier}/3`, left + 376, y + 29, { size: 14, bold: true });
      }
    } else if (sel.length && (can || sel.some(x => w.dockedTown(x)))) {
      y -= bh + gap;
      const uw = Math.min(170, (right - left - gap * 2) / 3);
      UPGRADES.forEach(([k, nm], i) => {
        const tier = sel[0]![k], c = sel[0]!.cost(k), ok = sel.some(x => w.canBuy(x, k)), aff = sel.some(x => w.canAfford(x, k));
        this.button(ctx, { x: left + i * (uw + gap), y, w: uw, h: bh }, c ? `${nm} ${c[0]}g ${c[1]}w` : `${nm} MAX`, () => inp.upgrade(k), { border: ok ? [120, 255, 140] : (tier >= 3 ? [255, 215, 90] : (aff ? [255, 215, 110] : [90, 100, 110])), pulse: ok, size: 13, dim: !ok && tier < 3 });
      });
    } else if (!sel.length) {
      y -= 34 + gap; this.text(ctx, 'Tap a ship, then tap the sea to sail.', left, y + 22, { size: 14, col: [190, 210, 230] });
      if (w.classesOn) {
        const cw = Math.min(150, (right - left - gap * (CLASS_ORDER.length - 1)) / CLASS_ORDER.length);
        if (g >= CLASSES.sloop.cost[0] && wd >= CLASSES.sloop.cost[1] && !full) { y -= bh + gap; CLASS_ORDER.forEach((kind, i) => classBtn(kind, left + i * (cw + gap), y, cw)); }
      } else if (g >= SHIP_COST[0] && wd >= SHIP_COST[1] && !full) {
        y -= bh + gap; this.button(ctx, { x: right - 190, y, w: 190, h: bh }, `Build ship ${SHIP_COST[0]}g ${SHIP_COST[1]}w`, () => inp.build(), { border: [120, 255, 140], pulse: true, size: 14 });
      }
    }
    if (w.ammoOn && sel.length) {
      y -= bh + gap;
      const aw = Math.min(128, (right - left - gap * 3) / 4);
      AMMO_ORDER.forEach((k, i) => {
        const ai = ammoInfo(k), on = sel[0]!.ammo === k, col = mix(ai.col, [255, 255, 255], .3);
        this.button(ctx, { x: left + i * (aw + gap), y, w: aw, h: bh }, ai.name.replace(' shot', ''), () => this.actions.ammo(k), { border: on ? mix(col, [255, 240, 130], .4) : [80, 100, 120], col: on ? [255, 255, 255] : [210, 222, 235], size: 14 });
      });
    }
    const first = sel[0];
    if (first) { y -= 22; this.text(ctx, `${classInfo(first.kind).name}  HP ${Math.trunc(first.hp)}/${first.maxHp}${sel.length > 1 ? `  (+${sel.length - 1})` : ''}${first.chill > 0 ? `  Slowed ${first.chill.toFixed(1)}s` : ''}${first.cd > 0 ? `  ${ammoInfo(first.ammo).name.replace(' shot', '')} reload ${first.cd.toFixed(1)}s` : ''}`, left, y + 14, { size: 13, bold: true }); }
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
    const w = this.w, inp = this.input, s = sel[0]!;
    // compact desktop card: a narrow info column, three low upgrade cards (details on hover), and three small order buttons
    const info = CAPTAINS[s.captain];
    ctx.drawImage(portrait(s.captain, 38, s.f) as CanvasImageSource, r.x + 118, r.y + 6, 38, 38);
    this.text(ctx, fitText(ctx, sel.length === 1 ? s.name : `${sel.length} ships`, 14, 106, true), r.x + 10, r.y + 16, { size: 14, bold: true });
    this.text(ctx, classInfo(s.kind).name, r.x + 10, r.y + 30, { size: 11, col: [255, 215, 110] });
    (['sails', 'cannons', 'hull'] as const).forEach((k, gi) => { const px = r.x + 50 + gi * 20; for (let t = 0; t < MAX_TIER; t++) { rect(ctx, t < s[k] ? [255, 200, 60] : [30, 44, 60], px + t * 6, r.y + 23, 5, 5, 0, 2); rect(ctx, [110, 130, 150], px + t * 6, r.y + 23, 5, 5, 1, 2); } });
    if (sel.length === 1 && info) {
      this.text(ctx, fitText(ctx, s.captain, 11, 146), r.x + 10, r.y + 44, { size: 11 });
      this.text(ctx, fitText(ctx, `${ARCH[info.arch]?.[0] ?? ''} - ${ARCH[info.arch]?.[1] ?? ''}`, 10, 146), r.x + 10, r.y + 56, { size: 10, col: [130, 200, 250] });
    }
    const od: Record<string, string> = { '': 'idle', attack: 'attacking', guard: 'guarding', patrol: 'patrolling', quest: 'on a mission' };
    this.text(ctx, 'Orders: ' + (od[s.mode] ?? s.mode), r.x + 10, r.y + 70, { size: 11, col: [170, 210, 240] });
    const an = ammoInfo(s.ammo).name.replace(' shot', '');
    if (s.cd > 0) {
      const rm = Math.max(.1, s.reloadMax), fr = clamp(1 - s.cd / rm, 0, 1);
      this.text(ctx, `${an} reload ${s.cd.toFixed(1)}s`, r.x + 10, r.y + 83, { size: 11, col: [255, 220, 130] });
      rect(ctx, [20, 30, 40], r.x + 10, r.y + 86, 144, 4, 0, 2); rect(ctx, [255, 205, 90], r.x + 10, r.y + 86, 144 * fr, 4, 0, 2);
    } else this.text(ctx, `${an} ready`, r.x + 10, r.y + 83, { size: 11, col: [150, 220, 170] });
    if (s.chill > 0) this.text(ctx, `Slowed ${s.chill.toFixed(1)}s`, r.x + 154, r.y + 83, { size: 11, col: [150, 210, 255], align: 'right' });
    const f = clamp(s.hp / s.maxHp, 0, 1);
    rect(ctx, [20, 30, 40], r.x + 10, r.y + 92, 146, 12, 0, 4); rect(ctx, f > .4 ? [90, 220, 100] : [235, 70, 55], r.x + 10, r.y + 92, 146 * f, 12, 0, 4); rect(ctx, [120, 150, 180], r.x + 10, r.y + 92, 146, 12, 1, 4);
    this.text(ctx, `HP ${Math.trunc(s.hp)}/${s.maxHp}`, r.x + 83, r.y + 102, { size: 10, bold: true, align: 'center' });
    this.text(ctx, fitText(ctx, `Dmg ${Math.trunc(s.salvo)}  Spd ${s.speed.toFixed(1)}  Arm ${Math.round(s.armor * 100)}%`, 11, 148), r.x + 10, r.y + 113, { size: 11, col: [170, 190, 210] });
    const docked = sel.some(x => w.dockedTown(x)), [g, wd] = w.myRes();
    UPGRADES.forEach(([k, nm, eff], i) => {
      const cr: Rect = { x: r.x + 164 + i * 118, y: r.y + 10, w: 112, h: 98 }, tier = s[k], cst = s.cost(k), can = sel.some(x => w.canBuy(x, k)), hov = this.hover(cr);
      const pulse = can ? .5 + .5 * Math.sin(this.time * 6) : 0;
      this.panel(ctx, cr, .8, can ? mix([80, 160, 100], [140, 255, 150], pulse) : (tier < MAX_TIER ? (hov ? [120, 150, 180] : [80, 100, 120]) : [255, 215, 90]), 8); this.buttons.push({ r: cr, fn: () => inp.upgrade(k) });
      this.icon(ctx, k, cr.x + 19, cr.y + 18, tier < MAX_TIER ? [255, 215, 110] : [255, 235, 150]);
      this.text(ctx, `${i + 1} ${nm}`, cr.x + 34, cr.y + 15, { size: 12, bold: true }); this.text(ctx, eff, cr.x + 34, cr.y + 29, { size: 11, col: [150, 175, 200] });
      for (let t = 0; t < MAX_TIER; t++) { rect(ctx, t < tier ? [255, 200, 60] : [30, 44, 60], cr.x + 8 + t * 30, cr.y + 39, 26, 8, 0, 3); rect(ctx, [120, 140, 160], cr.x + 8 + t * 30, cr.y + 39, 26, 8, 1, 3); }
      const tipLines: Array<{ t: string; col?: RGB; bold?: boolean }> = [{ t: `${nm}  (key ${i + 1})`, bold: true, col: [255, 255, 255] }];
      if (cst) {
        this.coin(ctx, cr.x + 14, cr.y + 62, 6); this.text(ctx, String(cst[0]), cr.x + 24, cr.y + 66, { size: 13, col: g >= cst[0] ? [255, 235, 150] : [255, 110, 100] });
        this.wood(ctx, cr.x + 54, cr.y + 61, 5); this.text(ctx, String(cst[1]), cr.x + 63, cr.y + 66, { size: 13, col: wd >= cst[1] ? [225, 190, 140] : [255, 110, 100] });
        this.text(ctx, can ? 'READY - click!' : (!docked ? 'at a port (T)' : 'need resources'), cr.x + 8, cr.y + 86, { size: 11, col: can ? [130, 240, 140] : [200, 170, 120] });
        const nx = ({ sails: () => `Speed ${s.speed.toFixed(1)} > ${(s.speed * (.85 + .3 * (tier + 1)) / (.85 + .3 * tier)).toFixed(1)}`, cannons: () => `Salvo ${Math.trunc(s.salvo)} > ${Math.trunc((s.ports + 1) * s.ball * (5 + tier) / (4 + tier))}`, hull: () => `HP ${s.maxHp} > ${s.maxHp + 40}` } as Record<string, () => string>)[k]!();
        tipLines.push({ t: `Tier ${tier}/${MAX_TIER} -> ${nx}`, col: [170, 215, 255] }, { t: can ? 'Click to upgrade' : (!docked ? 'Sail beside one of your towns (T)' : `Need ${cst[0]}g ${cst[1]}w`), col: can ? [130, 240, 140] : [255, 170, 130] });
      } else { this.text(ctx, 'MAX TIER', cr.x + 8, cr.y + 72, { size: 14, bold: true, col: [255, 215, 90] }); tipLines.push({ t: 'Fully upgraded', col: [255, 215, 90] }); }
      if (hov) this.tip(ctx, cr, tipLines, can ? [120, 230, 140] : [110, 130, 150], { anchorY: r.y - 38 });
    });
    ([['P Patrol', () => inp.armPatrol(), inp.patrolArm], ['T To port', () => inp.dock(), false], ['C Stop', () => inp.stop(), false]] as Array<[string, () => void, boolean]>).forEach(([lab, fn, on], i) => {
      this.button(ctx, { x: r.x + 520, y: r.y + 10 + i * 32, w: 70, h: 28 }, lab, fn, { border: on ? [255, 240, 130] : [90, 150, 200], size: 12 });
    });
  }

  private townPanel(ctx: CanvasRenderingContext2D, r: Rect, t: TownView, afford: boolean, classesOn = false) {
    const w = this.w, inp = this.input, kind = { home: 'Home Port', port: 'Trading Port', lair: 'Pirate Lair' }[t.kind];
    this.text(ctx, fitText(ctx, t.name, 15, 152, true), r.x + 12, r.y + 19, { size: 15, bold: true });
    this.text(ctx, `${kind}  -  Tier ${t.tier}/3`, r.x + 12, r.y + 34, { size: 11, col: [255, 215, 110] });
    const spr = townSprite(t.owner, t.kind, t.tier); ctx.save(); ctx.translate(r.x + 96, r.y + 59); ctx.scale(.24, .24); ctx.drawImage(spr as CanvasImageSource, -spr.width / 2, -spr.height / 2); ctx.restore();
    const mh = townMaxHp(t), f = clamp(t.hp / mh, 0, 1);
    rect(ctx, [20, 30, 40], r.x + 12, r.y + 78, 154, 11, 0, 4); rect(ctx, FCOL[w.me]!, r.x + 12, r.y + 78, 154 * f, 11, 0, 4); rect(ctx, [130, 150, 170], r.x + 12, r.y + 78, 154, 11, 1, 4);
    this.text(ctx, `HP ${Math.trunc(t.hp)}/${mh}`, r.x + 89, r.y + 88, { size: 10, bold: true, align: 'center' });
    const [gg, ww] = townIncome(t);
    this.text(ctx, fitText(ctx, `Guns ${townBalls(t)}x${townBallDmg(t)}   +${gg}g +${ww}w / 6s`, 10, 158), r.x + 12, r.y + 108, { size: 10, col: [255, 235, 150] });
    const [g, wd] = w.myRes(), uc = townUpgradeCost(t);
    const cards: Array<[string, string, [number, number] | null, boolean, () => void]> = [['U  FORTIFY', '+cannons, HP, income', uc, !!uc && g >= uc[0] && wd >= uc[1], () => inp.fortify()]];
    if (!classesOn) cards.push(['B  BUILD SHIP', 'launched from here', SHIP_COST as [number, number], afford, () => inp.build()]);
    cards.forEach(([ttl, sub, cst, can, fn], i) => {
      const cr: Rect = { x: r.x + 178 + i * 160, y: r.y + 10, w: 152, h: 98 }, hov = this.hover(cr), pulse = can ? .5 + .5 * Math.sin(this.time * 6) : 0;
      this.panel(ctx, cr, .8, can ? mix([80, 160, 100], [140, 255, 150], pulse) : (hov ? [120, 150, 180] : [80, 100, 120]), 8); this.buttons.push({ r: cr, fn });
      this.text(ctx, ttl, cr.x + 12, cr.y + 20, { size: 13, bold: true }); this.text(ctx, sub, cr.x + 12, cr.y + 35, { size: 11, col: [150, 175, 200] });
      if (cst) {
        this.coin(ctx, cr.x + 20, cr.y + 62, 6); this.text(ctx, String(cst[0]), cr.x + 30, cr.y + 66, { size: 13, col: g >= cst[0] ? [255, 235, 150] : [255, 110, 100] });
        this.wood(ctx, cr.x + 82, cr.y + 61, 5); this.text(ctx, String(cst[1]), cr.x + 92, cr.y + 66, { size: 13, col: wd >= cst[1] ? [225, 190, 140] : [255, 110, 100] });
        this.text(ctx, can ? 'READY - click!' : 'need resources', cr.x + 12, cr.y + 86, { size: 11, col: can ? [130, 240, 140] : [200, 170, 120] });
      } else this.text(ctx, 'MAX TIER', cr.x + 12, cr.y + 60, { size: 15, bold: true, col: [255, 215, 90] });
    });
    const hint = classesOn ? ['Pick a class', 'in the Build row', 'below', '(launched here)'] : ['Docked ships', 'repair; click a', 'card to', 'upgrade'];
    hint.forEach((l, i) => this.text(ctx, l, r.x + 500, r.y + 28 + i * 15, { size: 11, col: [170, 195, 215] }));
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
    if (this.w.chap) { this.chapterWinScreen(ctx); return; }
    const w = this.w, mine = w.winner === w.myTeam, mem = w.winFs.length ? w.winFs : w.teamMembers(w.winner!);
    rect(ctx, [0, 10, 25, 170], 0, 0, this.lw, this.lh);
    const tids = [...new Set(w.factions.map(f => w.team.get(f) ?? f))], rows = Math.max(1, Math.ceil(tids.length / 2));
    const rh = 342 + rows * 20, r = { x: this.lw / 2 - 380, y: this.lh / 2 - rh / 2, w: 760, h: rh };
    this.panel(ctx, r, .96, FCOL[mem[0] ?? NEUTRAL] ?? [90, 150, 200], 18); this.blockers.push({ x: 0, y: 0, w: this.lw, h: this.lh });
    const word = mine ? (mem.length > 1 ? 'TEAM VICTORY!' : 'VICTORY!') : 'DEFEAT', col: RGB = mine ? [255, 215, 90] : [240, 90, 90];
    this.text(ctx, word, r.x + r.w / 2 + 4, r.y + 88, { size: 64, bold: true, col: [0, 0, 0], align: 'center' }); this.text(ctx, word, r.x + r.w / 2, r.y + 84, { size: 64, bold: true, col, align: 'center' });
    skull(ctx, r.x + r.w / 2, r.y + 130, 24);
    this.text(ctx, mine ? 'Your fleet rules the seas!' : `${mem.map(m => w.label(m)).join(' & ')} rules the seas...`, r.x + r.w / 2, r.y + 184, { size: 22, bold: true, col: [235, 235, 240], align: 'center' });
    const t = Math.trunc(w.time), mmss = `${Math.trunc(t / 60)}:${String(t % 60).padStart(2, '0')}`;
    const kills = [...w.sunk.entries()].filter(([k]) => w.hostile(k, w.me)).reduce((a, [, v]) => a + v, 0), lost = w.sunk.get(w.me) ?? 0;
    this.text(ctx, `Time ${mmss}   -   Castaways rescued ${w.rescued}`, r.x + r.w / 2, r.y + 216, { size: 14, col: [190, 208, 228], align: 'center' });
    this.text(ctx, `Enemy ships sunk ${kills}   -   Ships lost ${lost}`, r.x + r.w / 2, r.y + 238, { size: 14, col: [190, 208, 228], align: 'center' });
    tids.forEach((tid, i) => {
      const mem2 = w.teamMembers(tid), me2 = tid === w.myTeam, x = r.x + 40 + (i % 2) * 360, y = r.y + 266 + Math.floor(i / 2) * 20;
      const nm = (mem2.length ? mem2.map(m => w.label(m)).join(' & ') : w.label(tid)).slice(0, 26);
      this.text(ctx, `${nm}: ${w.teamTownCount(tid)} / ${w.winNeed(tid)} towns`, x, y, { size: 13, bold: me2, col: me2 ? [255, 235, 160] : (FCOL[mem2[0] ?? tid] ?? [200, 215, 230]) });
    });
    const by = r.y + 266 + rows * 20 + 12;
    this.button(ctx, { x: r.x + r.w / 2 - 270, y: by, w: 250, h: 46 }, 'Rematch', () => this.actions.rematch(), { border: [255, 215, 110], size: 17 });
    this.button(ctx, { x: r.x + r.w / 2 + 20, y: by, w: 250, h: 46 }, 'Back to the menu', () => this.actions.leave(), { border: [120, 230, 140], size: 17 });
  }

  private pauseScreen(ctx: CanvasRenderingContext2D) {
    rect(ctx, [0, 8, 20, 175], 0, 0, this.lw, this.lh); this.blockers.push({ x: 0, y: 0, w: this.lw, h: this.lh });
    const r = { x: this.lw / 2 - 220, y: Math.max(6, this.lh / 2 - 238), w: 440, h: 476 }; this.panel(ctx, r, .97, [90, 150, 200], 16);
    this.text(ctx, 'MENU', r.x + r.w / 2, r.y + 36, { size: 24, bold: true, col: [255, 214, 90], align: 'center' });
    this.button(ctx, { x: r.x + 40, y: r.y + 48, w: 360, h: 40 }, 'Resume', () => this.actions.resume(), { border: [120, 230, 140], size: 17 });
    this.button(ctx, { x: r.x + 40, y: r.y + 92, w: 175, h: 36 }, 'How to play', () => { this.paused = false; this.openHelp(this.input.mode === 'pad' ? 'pad' : 'keys'); }, { size: 15 });
    this.button(ctx, { x: r.x + 225, y: r.y + 92, w: 175, h: 36 }, 'Controller map', () => this.openHelp('pad'), { size: 15, border: [255, 215, 110] });
    this.text(ctx, 'Interface size', r.x + 40, r.y + 150, { size: 14, col: [190, 210, 230] });
    this.button(ctx, { x: r.x + 40, y: r.y + 156, w: 175, h: 32 }, 'Smaller', () => this.actions.uiSize(-.1), { size: 15 });
    this.button(ctx, { x: r.x + 225, y: r.y + 156, w: 175, h: 32 }, 'Larger', () => this.actions.uiSize(.1), { size: 15 });
    this.text(ctx, 'Volume', r.x + 40, r.y + 208, { size: 14, col: [190, 210, 230] });
    const vols = this.actions.volumes(), tx = r.x + 104, tw = 176;
    ([['master', 'Master'], ['music', 'Music'], ['sfx', 'SFX']] as Array<['master' | 'music' | 'sfx', string]>).forEach(([bus, nm], i) => {
      const ry = r.y + 216 + i * 36, cy = ry + 15, v = clamp(vols[bus], 0, 1);
      this.text(ctx, nm, r.x + 40, cy + 5, { size: 13, col: [220, 232, 245] });
      rect(ctx, [18, 32, 52], tx, cy - 5, tw, 10, 0, 5);
      rect(ctx, [255, 205, 90], tx, cy - 5, Math.max(0, tw * v), 10, 0, 5);
      circle(ctx, [255, 240, 180], [tx + tw * v, cy], 8); circle(ctx, [120, 96, 40], [tx + tw * v, cy], 8, 1);
      this.sliders.push({ r: { x: tx - 6, y: cy - 14, w: tw + 12, h: 28 }, tx, tw, bus });
      this.text(ctx, `${Math.round(v * 100)}%`, r.x + 326, cy + 5, { size: 13, bold: true, col: [255, 235, 170], align: 'right' });
      this.button(ctx, { x: r.x + 334, y: ry, w: 28, h: 30 }, '-', () => this.actions.setVolume(bus, Math.round(clamp(v - .1, 0, 1) * 10) / 10), { size: 17 });
      this.button(ctx, { x: r.x + 368, y: ry, w: 28, h: 30 }, '+', () => this.actions.setVolume(bus, Math.round(clamp(v + .1, 0, 1) * 10) / 10), { size: 17 });
    });
    const rm = this.actions.reduceMotion(), hints = this.actions.hintsOn(), hc = this.actions.highContrast();
    this.button(ctx, { x: r.x + 40, y: r.y + 326, w: 175, h: 30 }, `Reduce motion: ${rm ? 'on' : 'off'}`, () => this.actions.setReduceMotion(!rm), { size: 13 });
    this.button(ctx, { x: r.x + 225, y: r.y + 326, w: 175, h: 30 }, `Hints: ${hints ? 'on' : 'off'}`, () => this.actions.setHints(!hints), { size: 13 });
    this.button(ctx, { x: r.x + 40, y: r.y + 360, w: 360, h: 32 }, `High contrast: ${hc ? 'on' : 'off'}`, () => this.actions.setHighContrast(!hc), { size: 14 });
    this.button(ctx, { x: r.x + 40, y: r.y + 400, w: 360, h: 42 }, 'Leave the game', () => this.actions.leave(), { border: [220, 90, 80], size: 17 });
    this.text(ctx, 'The match keeps running for the others.', r.x + r.w / 2, r.y + 462, { size: 12, col: [150, 175, 200], align: 'center' });
  }

  private helpScreen(ctx: CanvasRenderingContext2D) {
    rect(ctx, [0, 8, 20, 150], 0, 0, this.lw, this.lh);
    const w = this.w, ammoOn = w.ammoOn, clsOn = w.classesOn, step = 22;
    const left = ['MOUSE & KEYBOARD', 'Click ship / drag box ..... select  (Q = whole fleet)', 'Right-click sea ........... sail there', 'Right-click enemy ......... ATTACK (group converges)', 'Right-click own town ...... GUARD it',
      'Right-click X / bottle / raft: go on a MISSION', 'P + click ................ PATROL   C stop   T to port',
      ...(ammoOn ? ['1 / 2 / 3 / 4 ............ ammo: Round / Chain / Grape / Mortar', 'Chain slows, Grape splashes, Mortar lobs 3 hexes', 'Mortar cannot fire while moving'] : ['1 / 2 / 3 ................ upgrade Sails / Cannons / Hull']),
      'Click upgrade cards ....... Sails / Cannons / Hull',
      ...(clsOn ? ['Click own town / Build ... Sloop, Brig, Galleon or Boarder'] : ['Click own town ........... U fortify, B build ship']),
      'R ........................ quick chat (1-6 lines, 7-0 emotes)',
      'Kraken (when on) ......... keep clear of the tentacles near wrecks',
      'Trade convoys ............ escort one (8 g/s) or sink it: 120 gold',
      'Click an island + ship .... build Fort / Watchtower / Harbour', 'Fort fires 3 hexes, Watchtower sees far, Harbour repairs',
      'Hold Tab .................. scoreboard (teams, towns, ships)', 'G ......................... next idle ship', 'L ........................ Right of Parley (ally)  K leave alliance', 'Esc menu    N show / hide the minimap'];
    if (w.weatherOn) left.push('Storms .................... ships sluggish, reloads slower');
    if (w.windOn) left.push(`Trade wind ................ +${Math.round(WIND_BONUS * 100)}% speed with it, -${Math.round(WIND_BONUS * 100)}% against`);
    if (w.chap) left.push('Story ..................... finish the objectives to win');
    const right = ['GOAL', w.chap ? 'Complete the chapter objectives shown top-left.' : `Hold ${w.winNeed(w.myTeam)} towns for ${HOLD} seconds to win (allies need one more each).`, '', 'Explore to reveal the map. Bottles and wrecks give', 'TREASURE MAPS: sail beside the red X for a few seconds.', 'Rescue CASTAWAYS (stay near the raft) for a free ship.', '', 'Whirlpools slow passing ships to 55% speed.', 'Sail next to your own town to repair and buy upgrades.', 'A gold coin over a ship = you can afford an upgrade.', ammoOn ? 'Green card = docked and ready: click it to upgrade.' : 'Green arrow = docked and ready: press 1 / 2 / 3.', 'MOVING THE VIEW', 'Arrow keys / WASD, or push the mouse to a screen edge.', 'Touchpad: two-finger swipe moves, pinch zooms.', 'Mouse wheel zooms; hold Shift + wheel to move sideways.', 'Controller: right stick moves, LT / RT zoom.', 'Phone: drag with one finger, pinch with two.', 'Drag the minimap by its top bar. [ and ] resize the interface.'];
    const padTabOn = this.helpTab === 'pad';
    const lines = Math.max(left.length, right.length);
    const h = padTabOn ? Math.min(this.lh - 8, 590) : Math.min(this.lh - 8, 78 + lines * step + 28);
    const pw = padTabOn ? Math.min(this.lw - 12, 1024) : 1000;
    const r = { x: this.lw / 2 - pw / 2, y: Math.max(4, this.lh / 2 - h / 2), w: pw, h }; this.panel(ctx, r, .97, [90, 150, 200], 14); this.blockers.push({ x: 0, y: 0, w: this.lw, h: this.lh });
    this.buttons.push({ r: { x: 0, y: 0, w: this.lw, h: this.lh }, fn: () => { this.showHelp = false; } });
    this.text(ctx, 'HOW TO PLAY', r.x + 24, r.y + 34, { size: 24, bold: true, col: [255, 215, 110] });
    // page tabs: mouse & keyboard | controller map
    const padW = 116, keysW = 178, tabH = 30, padR: Rect = { x: r.x + r.w - 22 - padW, y: r.y + 12, w: padW, h: tabH };
    const keysR: Rect = { x: padR.x - 8 - keysW, y: r.y + 12, w: keysW, h: tabH };
    this.button(ctx, keysR, 'Mouse & keyboard', () => { this.helpTab = 'keys'; }, { size: 13, border: !padTabOn ? [255, 215, 110] : [80, 110, 140], col: !padTabOn ? [255, 235, 170] : [200, 215, 230] });
    this.button(ctx, padR, 'Controller', () => { this.helpTab = 'pad'; }, { size: 13, border: padTabOn ? [255, 215, 110] : [80, 110, 140], col: padTabOn ? [255, 235, 170] : [200, 215, 230] });
    if (padTabOn) {
      const cw = r.w - 28, ch = r.h - 50 - 30;
      const sc = Math.min(cw / PADMAP_W, ch / PADMAP_H, 1.5);
      const ox = r.x + (r.w - PADMAP_W * sc) / 2, oy = r.y + 48 + (ch - PADMAP_H * sc) / 2;
      drawPadMap(ctx, ox, oy, sc);
      this.text(ctx, 'LB / RB or \u2190 \u2192 flip pages  \u00b7  B, H or a click closes', r.x + r.w / 2, r.y + r.h - 12, { size: 14, col: [150, 170, 190], align: 'center' });
    } else {
      left.forEach((l, i) => this.text(ctx, l, r.x + 24, r.y + 68 + i * step, { size: i === 0 ? 17 : 14, bold: i === 0, col: i === 0 ? [130, 210, 255] : [225, 235, 245] }));
      right.forEach((l, i) => this.text(ctx, l, r.x + 520, r.y + 68 + i * step, { size: i === 0 ? 17 : 14, bold: i === 0, col: i === 0 ? [130, 210, 255] : [225, 235, 245] }));
      this.text(ctx, '\u2190 \u2192 or LB / RB: Controller map  \u00b7  click anywhere or press H to close', r.x + r.w / 2, r.y + r.h - 14, { size: 14, col: [150, 170, 190], align: 'center' });
    }
  }

  /** Hold Tab: every team sorted by towns held, with towns, ships and losses. */
  private scoreboardPanel(ctx: CanvasRenderingContext2D) {
    const w = this.w;
    const teamOf = (f: number) => w.team?.get(f) ?? f;
    let tids: number[] = [];
    try { tids = [...new Set((w.factions ?? []).map(teamOf))]; } catch { tids = []; }
    const memOf = (tid: number): number[] => { try { const m = w.teamMembers(tid); if (m && m.length) return m; } catch { /* no data yet */ } return [tid]; };
    const rows = tids.map(tid => {
      const mem = memOf(tid); let alive = 0, sunk = 0;
      for (const s of w.ships.values()) if (s.alive && mem.includes(s.f)) alive++;
      for (const f of mem) sunk += w.sunk.get(f) ?? 0;
      const towns = Number(w.teamTownCount(tid)) || 0, need = Number(w.winNeed(tid)) || 1;
      return { tid, mem, towns, need, alive, sunk, mine: tid === w.myTeam };
    }).sort((a, b) => b.towns - a.towns || b.alive - a.alive || a.tid - b.tid);
    const compact = this.compact || this.input.mode === 'touch';
    const size = compact ? 12 : 14, rowH = compact ? 26 : 30, pad = compact ? 12 : 18;
    const ww = Math.min(Math.max(240, this.lw - 24), compact ? 520 : 620);
    const bodyH = rows.reduce((a, r) => a + rowH + (r.mine ? 16 : 0) + 6, 0);
    const hh = pad * 2 + 30 + bodyH + 4, x = this.lw / 2 - ww / 2, y = clamp(this.lh / 2 - hh / 2, this.top + 8, Math.max(this.top + 8, this.lh - hh - 8));
    this.panel(ctx, { x, y, w: ww, h: hh }, .94, [90, 150, 200], 14);
    this.text(ctx, 'SCOREBOARD', x + pad, y + pad + 15, { size: compact ? 16 : 20, bold: true, col: [255, 215, 110] });
    this.text(ctx, 'Hold Tab', x + ww - pad, y + pad + 15, { size: 12, col: [150, 175, 200], align: 'right' });
    if (!rows.length) { this.text(ctx, 'Waiting for the fleets...', x + ww / 2, y + pad + 56, { size: 14, col: [170, 190, 210], align: 'center' }); return; }
    let ry = y + pad + 30;
    for (const row of rows) {
      const col = FCOL[row.mem[0] ?? row.tid] ?? [90, 150, 200], rh = rowH - 4 + (row.mine ? 16 : 0), cy = ry + (rowH - 4) / 2 + 5;
      rect(ctx, [14, 30, 52, row.mine ? 150 : 90], x + pad - 4, ry, ww - pad * 2 + 8, rh, 0, 8);
      circle(ctx, col, [x + pad + 12, ry + (rowH - 4) / 2], compact ? 8 : 10);
      const stats = `${row.towns}/${row.need} towns   ${row.alive} ships   ${row.sunk} sunk`;
      const statsW = this.tw(ctx, stats, compact ? 11 : 13, false), maxName = ww - pad * 2 - (compact ? 34 : 38) - statsW - 10;
      let nm = row.mem.map(f => { try { return w.label(f); } catch { return `Fleet ${f}`; } }).join(' & ');
      while (nm.length > 4 && this.tw(ctx, nm, size, row.mine) > maxName) nm = nm.slice(0, -2);
      if (nm !== row.mem.map(f => w.label(f)).join(' & ')) nm += '..';
      this.text(ctx, nm, x + pad + (compact ? 26 : 30), cy, { size, bold: row.mine, col: row.mine ? [255, 255, 255] : col });
      this.text(ctx, stats, x + ww - pad, cy, { size: compact ? 11 : 13, bold: row.towns >= row.need, col: row.towns >= row.need ? [255, 215, 90] : [225, 235, 245], align: 'right' });
      if (row.mine) { const [g, wd] = w.myRes(); this.text(ctx, `Your team: ${g} gold, ${wd} wood`, x + pad + (compact ? 26 : 30), ry + rowH + 7, { size: 12, col: [255, 235, 150] }); }
      ry += rh + 6;
    }
  }
}
void PARLEY_RANGE;
