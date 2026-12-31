// Mouse and keyboard control. Every action becomes one of the server's commands (src/protocol.ts); nothing is decided here.
import { AMMO_ORDER, NEUTRAL, WORLD_H, WORLD_W, ammoInfo, clamp, hdist, pixelToHex, type Ammo, type Hex } from './core';
import type { Cmd, ShipClass, StructKind } from './protocol';
import type { Camera } from './camera';
import type { MiniMap } from './minimap';
import type { ClientWorld, ShipView } from './world';

export interface Rect { x: number; y: number; w: number; h: number }
export const inRect = (r: Rect, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

/** Closest ship of yours under a world point. */
export function pickOwnShip(w: ClientWorld, wp: [number, number], zoom: number): ShipView | undefined {
  const reach = 30 / Math.max(.6, zoom) + 8; let best: ShipView | undefined, bd = Infinity;
  for (const s of w.myShips()) { if (!s.alive) continue; const d = Math.hypot(s.x - wp[0], s.y - wp[1]); if (d < reach && d < bd) { best = s; bd = d; } }
  return best;
}
/** Your ships whose screen position is inside a dragged box. */
export function shipsInBox(w: ClientWorld, cam: Camera, a: [number, number], b: [number, number]): ShipView[] {
  const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
  return w.myShips().filter(s => { if (!s.alive) return false; const [sx, sy] = cam.w2s([s.x, s.y]); return sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1; });
}
/** L / Back: hail the nearest captain if anyone can be hailed; otherwise (already allied) arm the "leave alliance" command. */
export function parleyCommand(w: ClientWorld): Cmd {
  const others = w.humanF.filter(h => h !== w.me && !w.aiFleets.has(h));
  const hostile = others.filter(h => w.hostile(w.me, h));
  const allied = others.filter(h => w.sameTeam(w.me, h));
  return hostile.length > 0 || allied.length === 0 ? ['parley', null] : ['break'];
}

export interface InputHooks { toggleHelp(): void; message(text: string): void; escape(): boolean; menu(): void; select(): void; ammo(kind: Ammo): void; scoreboard(on: boolean): void; padMap?(): void; helpPage?(d: number): boolean; helpOpen?(): boolean }
export type InputMode = 'mouse' | 'touch' | 'pad';
interface Touch { x: number; y: number; sx: number; sy: number; t0: number; moved: boolean; ui: boolean; mini: boolean }

/** Standard gamepad buttons (the layout Xbox, PlayStation and Switch pads all report in browsers). */
const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, LS: 10, RS: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

export class Input {
  selected = new Set<number>(); selTown: number | null = null; patrolArm = false; selHex: Hex | null = null;
  drag: { a: [number, number]; b: [number, number] } | null = null; miniDrag = false; panning = false;
  pointer: [number, number] = [0, 0]; pointerInside = false; keys = new Set<string>();
  mode: InputMode = 'mouse'; cursor: [number, number] = [400, 300]; padName = '';
  /** Set while a client-side cut-scene overlay pauses local gameplay. */
  blocked = false;
  /** 0.16: quick-chat strip open (R opens it, 1-6 lines, 7-0 emotes, Esc closes). */
  quickOpen = false;
  private lastPan: [number, number] = [0, 0];
  private touches = new Map<number, Touch>(); private pinch: { d: number; cx: number; cy: number } | null = null;
  private padPrev: boolean[] = []; private padHeld = false; private padStick = 0;
  private backHeld = 0; private backFired = false;
  private groups: number[][] = [[], [], [], []];
  private tabHeld = false; private tabT = 0;
  private lastShipClick: { t: number; x: number; y: number; id: number } | null = null;

  constructor(private canvas: HTMLCanvasElement, private cam: Camera, private minimap: () => Rect, public world: ClientWorld, private hooks: InputHooks,
              private uiClick: (x: number, y: number, fire: boolean) => boolean = () => false, private mini: MiniMap | null = null) {
    const c = canvas;
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('pointerdown', this.onDown); c.addEventListener('pointermove', this.onMove); c.addEventListener('pointerup', this.onUp); c.addEventListener('pointercancel', this.onCancel);
    c.addEventListener('pointerleave', () => { this.pointerInside = false; }); c.addEventListener('pointerenter', () => { this.pointerInside = true; });
    c.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKeyDown); window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', () => { this.keys.clear(); if (this.tabHeld) { this.tabHeld = false; this.hooks.scoreboard(false); } });
    this.cursor = [cam.vw / 2, cam.vh / 2];
    // a phone or tablet (coarse primary pointer) is in touch mode from the very first frame, before anyone has touched it
    try { if (navigator.maxTouchPoints > 0 && window.matchMedia('(pointer: coarse)').matches) this.mode = 'touch'; } catch { /* old browser */ }
  }
  dispose() {
    if (this.tabHeld) { this.tabHeld = false; this.hooks.scoreboard(false); }
    const c = this.canvas;
    c.removeEventListener('pointerdown', this.onDown); c.removeEventListener('pointermove', this.onMove); c.removeEventListener('pointerup', this.onUp); c.removeEventListener('pointercancel', this.onCancel);
    c.removeEventListener('wheel', this.onWheel); window.removeEventListener('keydown', this.onKeyDown); window.removeEventListener('keyup', this.onKeyUp);
  }

  // ---- helpers
  private pos(e: PointerEvent | WheelEvent): [number, number] { const r = this.canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  private ids(): number[] { return [...this.selected]; }
  private send(c: Cmd) { this.world.send(c); }
  private mapPoint(p: [number, number]): [number, number] {
    const m = this.minimap();
    if (this.miniOn() && inRect(m, p[0], p[1])) return [clamp((p[0] - m.x) / m.w, 0, 1) * WORLD_W, clamp((p[1] - m.y) / m.h, 0, 1) * WORLD_H];
    return this.cam.s2w(p);
  }
  prune() {
    for (const id of [...this.selected]) { const s = this.world.ships.get(id); if (!s || !s.alive || s.f !== this.world.me) this.selected.delete(id); }
    if (this.selTown !== null) { const t = this.world.towns.get(this.selTown); if (!t || t.owner !== this.world.me) this.selTown = null; }
    if (this.selHex && this.world.kind(this.selHex) !== 'island') this.selHex = null;
  }
  selectAll() { this.selected = new Set(this.world.myShips().filter(s => s.alive).map(s => s.id)); this.selTown = null; this.selHex = null; this.hooks.select(); }
  cycleShip(d: number) {
    const mine = this.world.myShips().filter(s => s.alive); if (!mine.length) return;
    const cur = this.selected.size === 1 ? mine.findIndex(s => this.selected.has(s.id)) : -1;
    const nxt = mine[cur >= 0 ? (cur + d + mine.length) % mine.length : 0]!;
    this.selected = new Set([nxt.id]); this.selTown = null; this.selHex = null; this.cam.center([nxt.x, nxt.y]); this.send(['hail', nxt.id]); this.hooks.select();
  }
  /** G: cycle through own ships that have nothing to do (no order, empty route, not moving). */
  cycleIdle() {
    const mine = this.world.myShips().filter(s => s.alive && !s.mode && s.path.length === 0 && !s.moving);
    if (!mine.length) { this.hooks.message('No idle ships'); return; }
    const cur = this.selected.size === 1 ? mine.findIndex(s => this.selected.has(s.id)) : -1;
    const nxt = mine[(cur + 1) % mine.length]!;
    this.selected = new Set([nxt.id]); this.selTown = null; this.selHex = null; this.cam.center([nxt.x, nxt.y]); this.hooks.select();
  }
  /** Ctrl+1..4: remember the current selection as a control group. */
  saveGroup(n: number) {
    this.groups[n] = [...this.selected];
    this.hooks.message(this.groups[n].length ? `Group ${n + 1} saved (${this.groups[n].length})` : `Group ${n + 1} cleared`);
  }
  /** Shift+1..4: recall a control group (only ships still alive) and centre the view on them. */
  recallGroup(n: number) {
    const ships = (this.groups[n] ?? []).map(id => this.world.ships.get(id)).filter((s): s is ShipView => !!s && s.alive && s.f === this.world.me);
    if (!ships.length) { this.hooks.message(`No ships in group ${n + 1}`); return; }
    this.selected = new Set(ships.map(s => s.id)); this.selTown = null; this.selHex = null;
    this.cam.center([ships.reduce((a, s) => a + s.x, 0) / ships.length, ships.reduce((a, s) => a + s.y, 0) / ships.length]);
    this.hooks.select();
  }
  focusSelection() {
    const ss = [...this.selected].map(i => this.world.ships.get(i)).filter((s): s is ShipView => !!s);
    if (ss.length) this.cam.center([ss.reduce((a, s) => a + s.x, 0) / ss.length, ss.reduce((a, s) => a + s.y, 0) / ss.length]);
  }
  /** Tap / click on the sea with ships selected: the server decides if it is a sail, attack, guard or mission order. */
  command(wp: [number, number]) {
    if (!this.selected.size || this.world.winner !== null) return;
    if (this.patrolArm) { this.patrolArm = false; this.send(['patrol', this.ids(), wp]); return; }
    this.send(['smart', this.ids(), wp]);
  }
  upgrade(kind: 'sails' | 'cannons' | 'hull') { if (this.selected.size) this.send(['upgrade', this.ids(), kind]); }
  build(kind?: ShipClass) { const t = this.selTown !== null ? this.world.towns.get(this.selTown) : undefined; const id = t && t.owner === this.world.me ? t.id : null; this.send(kind ? ['build', id, kind] : ['build', id]); }
  /** 1-4: pick the ammo for the selected ships (only when the match has ammo types turned on). */
  setAmmo(kind: Ammo) {
    if (!this.world.ammoOn) return;
    if (!this.selected.size) { this.hooks.message('Select ships first'); return; }
    this.send(['ammo', this.ids(), kind]);
    const s = this.world.ships.get([...this.selected][0]!);
    if (!s || s.ammo !== kind) this.hooks.message(`Ammo: ${ammoInfo(kind).name}`);
  }
  fortify() { if (this.selTown !== null) this.send(['fortify', this.selTown]); }
  /** 0.15: raise a fort / watchtower / harbour on an island hex beside one of your ships. */
  buildStruct(kind: StructKind, hex: Hex) { this.send(['build_struct', kind, hex]); }
  stop() { if (this.selected.size) this.send(['stop', this.ids()]); }
  dock() { if (this.selected.size) this.send(['dock', this.ids()]); }
  armPatrol() { if (!this.selected.size) { this.hooks.message('Select ships first'); return; } this.patrolArm = !this.patrolArm; if (this.patrolArm) this.hooks.message('Patrol: pick the far end of the route'); }
  parley() { this.send(parleyCommand(this.world)); }
  answerParley(accept: boolean) { this.send(['parley_answer', accept]); }
  /** Send a quick chat line / emote by vocabulary index 0..9 (see quickchat.ts). */
  say(idx: number) { this.quickOpen = false; this.send(['say', Math.trunc(idx)] as Cmd); }
  /** Esc / B / the cancel button: close things in order, then clear the selection. */
  cancel() { if (this.hooks.escape()) return; if (this.patrolArm) this.patrolArm = false; else { this.selected.clear(); this.selTown = null; this.selHex = null; } }

  // ---- the three pointer actions, shared by mouse, touch and gamepad
  private miniOn(): boolean { return this.mini ? this.mini.visible : true; }
  private inBox(b: Rect, p: [number, number]) { return p[0] >= b.x && p[0] <= b.x + b.w && p[1] >= b.y && p[1] <= b.y + b.h; }
  /** The little map's own controls: grab bar (drag to move it), x (hide it), and the "Map" button that brings it back. Returns true if used. */
  private miniChrome(p: [number, number], button: number): boolean {
    const m = this.mini; if (!m || button !== 0) return false;
    if (!m.visible) { if (this.inBox(m.restoreBtn(), p)) { m.toggle(); return true; } return false; }
    if (this.inBox(m.closeBtn(), p)) { m.toggle(); return true; }
    if (this.inBox(m.handle(), p)) { m.beginMove(p); return true; }
    return false;
  }
  private down(p: [number, number], button: number) {
    if (this.miniChrome(p, button)) return;
    if (this.uiClick(p[0], p[1], button === 0)) return;
    if (this.quickOpen) { this.quickOpen = false; return; }
    const m = this.minimap();
    if (button === 0) {
      if (this.miniOn() && inRect(m, p[0], p[1])) { this.miniDrag = true; this.cam.center(this.mapPoint(p)); return; }
      this.drag = { a: p, b: p };
    } else if (button === 2) { if (this.world.pending) return; this.command(this.mapPoint(p)); }
  }
  private moveTo(p: [number, number]) {
    if (this.mini?.moving) { this.mini.moveTo(p); return; }
    if (this.miniDrag) { this.cam.center(this.mapPoint(p)); return; }
    if (this.drag) this.drag.b = p;
  }
  private up(p: [number, number], shift: boolean) {
    if (this.mini?.moving) { this.mini.endMove(); return; }
    this.miniDrag = false;
    const d = this.drag; this.drag = null; if (!d) return;
    if (Math.hypot(p[0] - d.a[0], p[1] - d.a[1]) < 8) this.click(p, shift);
    else { const sel = shipsInBox(this.world, this.cam, d.a, p); if (sel.length) { this.selected = new Set(sel.map(s => s.id)); this.selTown = null; this.selHex = null; this.hooks.select(); } }
  }
  private click(p: [number, number], shift: boolean) {
    const wp = this.cam.s2w(p); const w = this.world;
    if (this.patrolArm) { this.command(wp); return; }
    const ship = pickOwnShip(w, wp, this.cam.z);
    if (ship) {
      if (!shift) {
        const now = performance.now(), lc = this.lastShipClick;
        this.lastShipClick = { t: now, x: p[0], y: p[1], id: ship.id };
        if (lc && lc.id === ship.id && now - lc.t < 380 && Math.hypot(p[0] - lc.x, p[1] - lc.y) < 14) {
          const tot = ship.sails + ship.cannons + ship.hull;
          this.selected = new Set(w.myShips().filter(s => s.alive && s.sails + s.cannons + s.hull === tot).map(s => s.id));
          this.selTown = null; this.lastShipClick = null; this.hooks.select(); return;
        }
      }
      if (shift) { if (this.selected.has(ship.id)) this.selected.delete(ship.id); else this.selected.add(ship.id); } else this.selected = new Set([ship.id]);
      this.selTown = null; this.selHex = null; this.send(['hail', ship.id]); this.hooks.select(); return;
    }
    const hex = pixelToHex(wp), t = w.townAt(hex);
    if (t && t.owner === w.me && w.isExplored(t.hex)) { this.selTown = t.id; this.selected.clear(); this.selHex = null; return; }
    if (w.kind(hex) === 'island' && w.isExplored(hex)) { this.selHex = hex; this.selTown = null; return; }   // 0.15: island structure panel
    if (this.selected.size) this.command(wp);
  }

  // ---- mouse and touch (browser pointer events)
  private onDown = (e: PointerEvent) => {
    if (this.world.cutscene || this.blocked) return;
    const p = this.pos(e); this.pointer = p;
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* not all browsers allow it */ }
    if (e.pointerType === 'touch') { this.mode = 'touch'; this.touchDown(e.pointerId, p); e.preventDefault(); return; }
    this.mode = 'mouse'; this.pointerInside = true;
    if (e.button === 1) { this.panning = true; this.lastPan = p; e.preventDefault(); return; }
    this.down(p, e.button);
  };
  private onMove = (e: PointerEvent) => {
    if (this.world.cutscene || this.blocked) return;
    const p = this.pos(e);
    if (e.pointerType === 'touch') { this.touchMove(e.pointerId, p); return; }
    this.pointer = p; this.pointerInside = true;
    if (this.panning) { this.cam.x -= (p[0] - this.lastPan[0]) / this.cam.z; this.cam.y -= (p[1] - this.lastPan[1]) / this.cam.z; this.lastPan = p; this.cam.clampView(); return; }
    this.moveTo(p);
  };
  private onUp = (e: PointerEvent) => {
    if (this.world.cutscene || this.blocked) return;
    const p = this.pos(e);
    if (e.pointerType === 'touch') { this.touchUp(e.pointerId, p); return; }
    if (e.button === 1) { this.panning = false; return; }
    if (e.button !== 0) return;
    this.up(p, e.shiftKey);
  };
  private onCancel = (e: PointerEvent) => { this.touches.delete(e.pointerId); this.pinch = null; this.miniDrag = false; this.drag = null; };
  /** Wheel events. Touchpad: swipe with two fingers moves the map, pinch zooms (browsers report a pinch as Ctrl + wheel).
   *  Mouse wheel: zoom. Shift + wheel always moves the map sideways. Touchpad swipes are told apart from wheel notches by their
   *  numbers (small, fractional or sideways) and by arriving as a quick stream. */
  private lastWheel = 0; private wheelStream = false;
  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (this.world.cutscene || this.blocked) return;
    const now = performance.now(), gap = now - this.lastWheel; this.lastWheel = now;
    if (e.ctrlKey) { this.cam.zoomAt(this.pos(e), Math.exp(-e.deltaY * .01)); return; }
    const lines = e.deltaMode === 1, notch = !lines && e.deltaX === 0 && Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY);
    const touchpad = !lines && (e.deltaX !== 0 || !notch || (gap < 220 && this.wheelStream));
    this.wheelStream = touchpad;
    if (touchpad || e.shiftKey) {
      const sideways = e.shiftKey && e.deltaX === 0;
      this.cam.x += (sideways ? e.deltaY : e.deltaX) / this.cam.z; this.cam.y += (sideways ? 0 : e.deltaY) / this.cam.z; this.cam.clampView(); return;
    }
    this.cam.zoomAt(this.pos(e), Math.pow(1.12, -Math.sign(e.deltaY) * Math.min(3, Math.abs(e.deltaY) / 100 || 1)));
  };

  // ---- touch: one finger taps or pans, two fingers pan and pinch-zoom. Buttons fire on touch-down like on any phone app.
  private touchDown(id: number, p: [number, number]) {
    if (this.miniChrome(p, 0)) { this.touches.set(id, { x: p[0], y: p[1], sx: p[0], sy: p[1], t0: performance.now(), moved: true, ui: true, mini: false }); return; }
    const hitUi = this.uiClick(p[0], p[1], true);
    if (this.quickOpen && !hitUi) { this.quickOpen = false; this.touches.set(id, { x: p[0], y: p[1], sx: p[0], sy: p[1], t0: performance.now(), moved: true, ui: true, mini: false }); return; }
    const ui = hitUi, m = this.minimap(), mini = !ui && this.miniOn() && inRect(m, p[0], p[1]);
    this.touches.set(id, { x: p[0], y: p[1], sx: p[0], sy: p[1], t0: performance.now(), moved: false, ui, mini });
    if (mini) this.cam.center(this.mapPoint(p));
    if (this.touches.size === 2) { this.pinch = this.pinchState(); for (const t of this.touches.values()) t.moved = true; }
  }
  private pinchState() { const [a, b] = [...this.touches.values()] as [Touch, Touch]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; }
  private touchMove(id: number, p: [number, number]) {
    const t = this.touches.get(id); if (!t) return;
    const dx = p[0] - t.x, dy = p[1] - t.y; t.x = p[0]; t.y = p[1];
    if (this.mini?.moving) { this.mini.moveTo(p); return; }
    if (t.ui) return;
    if (this.touches.size >= 2 && this.pinch) {
      const n = this.pinchState();
      this.cam.zoomAt([n.cx, n.cy], clamp(n.d / this.pinch.d, .85, 1.18));
      this.cam.x -= (n.cx - this.pinch.cx) / this.cam.z; this.cam.y -= (n.cy - this.pinch.cy) / this.cam.z; this.cam.clampView();
      this.pinch = n; return;
    }
    if (t.mini) { this.cam.center(this.mapPoint(p)); return; }
    if (!t.moved && Math.hypot(p[0] - t.sx, p[1] - t.sy) > 10) t.moved = true;
    if (t.moved) { this.cam.x -= dx / this.cam.z; this.cam.y -= dy / this.cam.z; this.cam.clampView(); }
  }
  private touchUp(id: number, p: [number, number]) {
    const t = this.touches.get(id); this.touches.delete(id); if (this.touches.size < 2) this.pinch = null;
    if (this.mini?.moving) { this.mini.endMove(); return; }
    if (!t || t.ui || t.mini || t.moved) return;
    if (performance.now() - t.t0 < 700) this.click(p, false);       // a tap
  }

  // ---- keyboard
  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
    if (e.code === 'Tab' && this.tabHeld) {
      this.tabHeld = false; this.hooks.scoreboard(false);
      if (!e.shiftKey && performance.now() - this.tabT < 300) this.cycleShip(1);       // a quick tap still cycles ships
    }
  };
  private onKeyDown = (e: KeyboardEvent) => {
    if (this.world.cutscene || this.blocked) return;
    const target = e.target as HTMLElement | null; if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    if (this.quickOpen) {                                               // 0.16 quick chat: 1-6 lines, 7-0 emotes, R/Esc closes
      e.preventDefault();
      const kq = e.key.toLowerCase();
      if (kq === 'escape' || kq === 'r') { this.quickOpen = false; return; }
      const dq = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
      if (dq) { const d = Number(dq[1]!); this.say(d === 0 ? 9 : d - 1); }
      return;
    }
    if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey && !e.altKey && this.world.winner === null) {
      e.preventDefault(); this.quickOpen = true; return;
    }
    if (e.code === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) { this.cycleShip(-1); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (!this.tabHeld) { this.tabHeld = true; this.tabT = performance.now(); this.hooks.scoreboard(true); }
      return;
    }
    const dg = /^(?:Digit|Numpad)([1-4])$/.exec(e.code);
    if (dg) {
      const n = Number(dg[1]) - 1;
      if (e.ctrlKey || e.metaKey) { this.saveGroup(n); e.preventDefault(); return; }
      if (e.shiftKey && !e.altKey) { this.recallGroup(n); e.preventDefault(); return; }
      if (!e.altKey && this.world.ammoOn) { this.hooks.ammo(AMMO_ORDER[n]!); e.preventDefault(); return; }
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    this.keys.add(e.code); if (this.mode !== 'mouse' && e.key.length === 1) this.mode = 'mouse';
    const k = e.key.toLowerCase(), w = this.world;
    if (w.pending && (k === 'y' || k === 'n')) { this.answerParley(k === 'y'); e.preventDefault(); return; }
    let handled = true;
    switch (k) {
      case 'escape': this.cancel(); break;
      case 'q': this.selectAll(); break;
      case ' ': this.focusSelection(); break;
      case 'c': this.stop(); break;
      case 't': this.dock(); break;
      case 'p': this.armPatrol(); break;
      case 'u': this.fortify(); break;
      case 'b': this.build(); break;
      case 'l': this.parley(); break;
      case 'k': this.send(['break']); break;
      case '1': this.upgrade('sails'); break;
      case '2': this.upgrade('cannons'); break;
      case '3': this.upgrade('hull'); break;
      case 'g': this.cycleIdle(); break;
      case 'h': this.hooks.toggleHelp(); break;
      case 'n': this.mini?.toggle(); break;
      default: handled = ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k);
    }
    if (handled) e.preventDefault();
  };

  // ---- gamepad (Xbox / PlayStation / Switch pads through the browser Gamepad API).
  private pollPad(dt: number) {
    const list = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    const gp = [...list].find(g => g && g.connected);
    if (!gp) { this.padPrev = []; this.backHeld = 0; this.backFired = false; if (this.padName) this.padName = ''; return; }
    this.padName = gp.id;
    const dz = (v: number) => Math.abs(v) < .22 ? 0 : (Math.abs(v) - .22) / .78 * Math.sign(v);
    const lx = dz(gp.axes[0] ?? 0), ly = dz(gp.axes[1] ?? 0), rx = dz(gp.axes[2] ?? 0), ry = dz(gp.axes[3] ?? 0);
    const pressed = (i: number) => !!gp.buttons[i]?.pressed;
    const edge = (i: number) => pressed(i) && !this.padPrev[i];
    const any = lx || ly || rx || ry || gp.buttons.some(b => b.pressed);
    if (any && this.mode !== 'pad') { this.mode = 'pad'; this.cursor = [this.cam.vw / 2, this.cam.vh / 2]; }
    if (this.mode !== 'pad') { this.padPrev = gp.buttons.map(b => b.pressed); return; }
    const w = this.world;
    // cursor, scrolling, zoom
    this.cursor = [clamp(this.cursor[0] + lx * Math.abs(lx) * 820 * dt, 0, this.cam.vw - 1), clamp(this.cursor[1] + ly * Math.abs(ly) * 820 * dt, 0, this.cam.vh - 1)];
    this.pointer = this.cursor; this.pointerInside = true;
    this.cam.x += rx * Math.abs(rx) * 1100 / this.cam.z * dt; this.cam.y += ry * Math.abs(ry) * 1100 / this.cam.z * dt;
    const zi = (gp.buttons[PAD.RT]?.value ?? 0) - (gp.buttons[PAD.LT]?.value ?? 0);
    if (Math.abs(zi) > .15) this.cam.zoomAt([this.cam.vw / 2, this.cam.vh / 2], Math.exp(zi * dt * 1.5));
    this.cam.clampView();
    if (this.drag) this.drag.b = [...this.cursor];
    if (this.miniDrag) this.cam.center(this.mapPoint(this.cursor));
    if (this.mini?.moving) this.mini.moveTo(this.cursor);
    // buttons
    if (w.pending && w.winner === null) {
      if (edge(PAD.A)) this.answerParley(true); else if (edge(PAD.B)) this.answerParley(false);
    } else {
      const helpOpen = this.hooks.helpOpen?.() === true;
      if (edge(PAD.A)) { this.padHeld = true; this.down([...this.cursor], 0); }
      if (!pressed(PAD.A) && this.padPrev[PAD.A] && this.padHeld) { this.padHeld = false; this.up([...this.cursor], false); }
      if (edge(PAD.X) && !helpOpen) this.down([...this.cursor], 2);
      if (edge(PAD.B)) this.cancel();
      if (edge(PAD.LB)) { if (!this.hooks.helpPage?.(-1) && !helpOpen) this.cycleShip(-1); }
      if (edge(PAD.RB)) { if (!this.hooks.helpPage?.(1) && !helpOpen) this.cycleShip(1); }
      if (helpOpen) { this.backHeld = 0; this.backFired = false; }
      else {
        if (edge(PAD.Y)) this.selectAll();
        if (edge(PAD.LEFT) && this.selTown === null) this.upgrade('sails');
        if (edge(PAD.UP)) { if (this.selTown !== null) this.fortify(); else this.upgrade('cannons'); }
        if (edge(PAD.RIGHT) && this.selTown === null) this.upgrade('hull');
        if (edge(PAD.DOWN)) this.build();
        // View (Back): a tap is Parley; holding it for 0.6 s opens the controller map
        if (edge(PAD.BACK)) { this.backHeld = 0; this.backFired = false; }
        if (pressed(PAD.BACK)) {
          this.backHeld += dt;
          if (this.backHeld >= .6 && !this.backFired) { this.backFired = true; this.hooks.padMap?.(); }
        } else if (this.backHeld > 0) {
          const tap = !this.backFired && this.backHeld < .6;
          this.backHeld = 0; this.backFired = false;
          if (tap) this.parley();
        }
        if (edge(PAD.LS)) this.armPatrol();
        if (edge(PAD.RS)) this.focusSelection();
      }
    }
    if (edge(PAD.START)) this.hooks.menu();
    this.padPrev = gp.buttons.map(b => b.pressed);
    this.padStick = Math.hypot(lx, ly);
  }
  get padActive(): boolean { return this.mode === 'pad'; }

  /** Called every frame: keyboard / screen-edge scrolling, gamepad. */
  update(dt: number) {
    this.pollPad(dt);
    const k = this.keys; let vx = 0, vy = 0;
    if (k.has('KeyD') || k.has('ArrowRight')) vx++; if (k.has('KeyA') || k.has('ArrowLeft')) vx--;
    if (k.has('KeyS') || k.has('ArrowDown')) vy++; if (k.has('KeyW') || k.has('ArrowUp')) vy--;
    if (this.mode !== 'touch' && this.pointerInside && !this.drag && !this.miniDrag && !this.panning) {
      const [px, py] = this.pointer;
      if (px <= 2) vx--; if (px >= this.cam.vw - 3) vx++; if (py <= 2) vy--; if (py >= this.cam.vh - 3) vy++;
    }
    if (vx || vy) { const sp = 900 / this.cam.z; this.cam.x += vx * sp * dt; this.cam.y += vy * sp * dt; this.cam.clampView(); }
    this.prune();
  }
}
void NEUTRAL; void hdist;
