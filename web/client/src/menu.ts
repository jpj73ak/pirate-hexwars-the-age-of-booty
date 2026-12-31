// Start menu, online lobby and error screens, drawn on the canvas. Text fields are real <input> elements laid over the canvas,
// so phones show their keyboard and paste works; everything else is drawn here.
import { FCOL, DIFFS, MAX_PLAYERS, SLOT_ORDER, clamp, rgb, type RGB } from './core';
import type { GameRow, Lobby, LobbyCfg } from './protocol';
import { circle, ellipse, rect } from './draw';
import { shipSprites } from './art/ship';
import { drawFireworks, drawSnow, giftBox, midnightClock, pine } from './art/festive';
import { portrait } from './art/portrait';
import { Rng } from './rng';
import { serverUrl } from './net';
import { PADMAP_H, PADMAP_W, drawPadMap } from './padmap';

export interface MenuActions {
  create(name: string): void; join(name: string, code: string): void; start(): void; setCfg(c: Partial<LobbyCfg>): void; leave(): void; uiSize(delta: number): void; sound(name: string, vol?: number): void;
  /** 0.15 story campaign screen (only drawn when provided by main.ts). */
  story?: () => void;
  /** 0.16 Voyage of the Day: a solo game on today's fixed seed. */
  daily?: (name: string) => void;
}
/** One entry of GET /campaign: the public description of a story chapter. */
export interface ChapEntry { key: string; order?: number; title: string; sub?: string; blurb?: string; brief?: string; objectives?: Array<[string, string, 0 | 1]>; unlocks?: string; ai?: number; humans_max?: number }

/** Story chapters from GET /campaign, fetched once and cached for the page's lifetime (null = not available). */
let chaps: ChapEntry[] | null = null, chapsAsked = false;
function loadChapters() {
  if (chapsAsked) return; chapsAsked = true;
  try {
    const q = new URLSearchParams(location.search).get('server');
    const base = serverUrl(q).replace(/^ws/, 'http');
    void fetch(`${base}/campaign`, { cache: 'no-store' }).then(r => r.ok ? r.json() as Promise<{ chapters?: ChapEntry[] }> : Promise.reject(new Error(String(r.status))))
      .then(d => { chaps = Array.isArray(d.chapters) ? d.chapters.filter(c => !!c && typeof c.key === 'string' && typeof c.title === 'string') : null; })
      .catch(() => { chaps = null; });
  } catch { chaps = null; }
}
const chapKey = (c: Partial<LobbyCfg> | null | undefined) => (c?.chapter ?? '') || '';
interface Hit { x: number; y: number; w: number; h: number; fn: () => void; label: string }

export class Menu {
  screen: 'main' | 'lobby' | 'connecting' = 'main';
  lobby: Lobby | null = null; status = ''; busy = false;
  private hits: Hit[] = []; private t = 0; private nameEl: HTMLInputElement; private codeEl: HTMLInputElement; private root: HTMLDivElement;
  private ships = [shipSprites(0, 1, 2, 1), shipSprites(1, 2, 1, 0), shipSprites(2, 3, 3, 2), shipSprites(3, 0, 1, 3)];
  u = 1; lw = 800; lh = 600; soundLocked = false; scale = 1;
  /** Games waiting for captains, from GET /games (null = not loaded yet / server too old). */
  games: GameRow[] | null = null; playing = 0;
  /** Controls overlay (the controller map) open over the menu; padActive is true while a controller is driving the cursor. */
  padHelp = false; padActive = false;

  constructor(private actions: MenuActions, initialName: string, initialCode: string) {
    this.root = document.createElement('div'); this.root.id = 'menu-inputs';
    Object.assign(this.root.style, { position: 'fixed', left: '0', top: '0', width: '0', height: '0' });
    const mk = (ph: string, max: number, val: string, upper: boolean) => {
      const el = document.createElement('input'); el.type = 'text'; el.placeholder = ph; el.maxLength = max; el.value = val; el.autocomplete = 'off'; el.spellcheck = false;
      el.setAttribute('autocapitalize', upper ? 'characters' : 'words'); el.setAttribute('enterkeyhint', 'go');
      Object.assign(el.style, { position: 'fixed', display: 'none', boxSizing: 'border-box', font: '600 20px system-ui, sans-serif', color: '#ffe9a0', background: '#06182a', border: '2px solid #2d6a96', borderRadius: '8px', padding: '0 12px', outline: 'none', touchAction: 'auto' });
      if (upper) { el.style.textTransform = 'uppercase'; el.style.letterSpacing = '4px'; }
      el.addEventListener('focus', () => { el.style.borderColor = '#ffd65a'; }); el.addEventListener('blur', () => { el.style.borderColor = '#2d6a96'; });
      el.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') this.submit(); });
      this.root.appendChild(el); return el;
    };
    this.nameEl = mk('Your name', 16, initialName, false); this.codeEl = mk('CODE', 4, initialCode, true);
    this.codeEl.addEventListener('input', () => { this.codeEl.value = this.codeEl.value.toUpperCase().replace(/[^A-Z]/g, ''); });
    this.nameEl.addEventListener('input', () => { this.nameEl.value = this.nameEl.value.replace(/[^A-Za-z0-9 _\-.']/g, ''); });
    document.body.appendChild(this.root);
    loadChapters();
  }
  get name(): string { return (this.nameEl.value.trim() || 'Captain').slice(0, 16); }
  get code(): string { return this.codeEl.value.trim().toUpperCase(); }
  dispose() { this.root.remove(); }
  hideInputs() { this.nameEl.style.display = this.codeEl.style.display = 'none'; }
  private submit() { if (this.screen !== 'main') return; if (this.code.length === 4) this.actions.join(this.name, this.code); else this.actions.create(this.name); }

  /** Centre of a button, in CSS pixels, found by its label (used by the browser tests). */
  hitCenter(label: string): [number, number] | null {
    const h = this.hits.find(v => v.label === label); return h ? [(h.x + h.w / 2) * this.u, (h.y + h.h / 2) * this.u] : null;
  }
  click(x: number, y: number): boolean {
    if (this.padHelp) { this.actions.sound('click', .45); this.padHelp = false; return true; }
    const px = x / this.u, py = y / this.u;
    for (let i = this.hits.length - 1; i >= 0; i--) { const h = this.hits[i]!; if (px >= h.x && px <= h.x + h.w && py >= h.y && py <= h.y + h.h) { this.actions.sound('click', .55); h.fn(); return true; } }
    return false;
  }
  /** B on a controller (or Esc): close the Controls overlay if it is open. True when it did something. */
  back(): boolean {
    if (this.padHelp) { this.actions.sound('click', .45); this.padHelp = false; return true; }
    return false;
  }
  private btn(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, label: string, fn: () => void, o: { col?: RGB; big?: boolean; off?: boolean } = {}) {
    const c = o.off ? [90, 100, 110] as RGB : (o.col ?? [90, 150, 200]);
    rect(ctx, [16, 36, 58, 235], x, y, w, h, 0, 10); rect(ctx, c, x, y, w, h, 2, 10);
    this.txt(ctx, label, x + w / 2, y + h / 2 + (o.big ? 8 : 6), { size: o.big ? 22 : 17, bold: true, col: o.off ? [150, 160, 170] : (o.col ? [255, 240, 190] : [235, 242, 250]), align: 'center' });
    if (!o.off) this.hits.push({ x, y, w, h, fn, label });
  }
  private txt(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, o: { size?: number; bold?: boolean; col?: RGB; align?: CanvasTextAlign } = {}) {
    ctx.font = `${o.bold ? 'bold ' : ''}${o.size ?? 15}px system-ui, -apple-system, 'Segoe UI', sans-serif`; ctx.fillStyle = rgb(o.col ?? [235, 242, 250]); ctx.textAlign = o.align ?? 'left'; ctx.fillText(s, x, y);
  }

  draw(ctx: CanvasRenderingContext2D, vw: number, vh: number, dt: number) {
    this.t += dt; this.hits = [];
    const storyDy = (this.actions.story ? 54 : 0) + (this.actions.daily ? 54 : 0);
    const need = this.screen === 'lobby' ? (this.lobby ? this.lobbyNeed() : 520) : 490 + storyDy + this.listH();
    const u = clamp(clamp(Math.min(vw / 760, vh / need), .5, 1.15) * this.scale, .4, 2); this.u = u; const lw = vw / u, lh = vh / u; this.lw = lw; this.lh = lh;
    // animated sea backdrop with sailing ships
    const g = ctx.createLinearGradient(0, 0, 0, vh); g.addColorStop(0, '#1b5e8c'); g.addColorStop(1, '#082a4a'); ctx.fillStyle = g; ctx.fillRect(0, 0, vw, vh);
    ctx.strokeStyle = 'rgba(190,235,245,.25)'; ctx.lineWidth = 1;
    for (let i = 0; i < 60; i++) { const x = ((i * 137 + this.t * (10 + i % 7)) % (vw + 60)) - 30, y = (i * 53) % vh; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 14 + i % 9, y); ctx.stroke(); }
    this.ships.forEach((sp, i) => {
      const sp2 = 26 + 9 * i, x = ((this.t * sp2 + i * 400) % (vw + 300)) - 150, y = vh * (.2 + .18 * i) + Math.sin(this.t * 1.3 + i) * 6, flip = i % 2 === 1, sc = u * 1.3 / 3;
      ctx.save(); ctx.translate(flip ? vw - x : x, y); if (flip) ctx.scale(-1, 1); ctx.scale(sc, sc); ctx.drawImage(sp.sprite as CanvasImageSource, -sp.sprite.width / 2, -sp.sprite.height / 2); ctx.restore();
    });
    ctx.fillStyle = 'rgba(0,12,30,.45)'; ctx.fillRect(0, 0, vw, vh);
    ctx.save(); ctx.scale(u, u);
    // Winter / New Year Edition corner decorations (behind the menu panels)
    if (lw > 680) {
      const ds = clamp(Math.min(lw / 950, lh / 640), .45, 1.1), baseY = lh - 34, rngM = new Rng(7);
      const drawCluster = (cx: number, flip: number) => {
        ellipse(ctx, [226, 240, 250], cx - 86 * ds, baseY - 30 * ds, 175 * ds, 54 * ds);
        ellipse(ctx, [250, 253, 255], cx - 66 * ds, baseY - 28 * ds, 136 * ds, 38 * ds);
        pine(ctx, cx - 8 * flip * ds, baseY - 16 * ds, 106 * ds, rngM, true);
        midnightClock(ctx, cx + 62 * flip * ds, baseY - 2 * ds, 27 * ds);
        giftBox(ctx, cx + 24 * flip * ds, baseY + 4 * ds, 25 * ds, flip > 0 ? 'gold' : 'upgrade');
        giftBox(ctx, cx - 42 * flip * ds, baseY + 7 * ds, 20 * ds, flip > 0 ? 'wood' : 'festive');
      };
      drawCluster(88, 1); drawCluster(lw - 88, -1);
      const ps = Math.max(32, Math.trunc(50 * ds)), px2 = lw - 42 * ds - ps, px1 = px2 - ps - 20, py = baseY - 142 * ds;
      ctx.drawImage(portrait('Father Time', ps, 5) as CanvasImageSource, px1, py);
      ctx.drawImage(portrait('Baby New Year', ps, 0) as CanvasImageSource, px2, py);
      this.txt(ctx, 'FATHER TIME', px1 + ps / 2, py + ps + 13, { size: 8, bold: true, col: [190, 232, 255], align: 'center' });
      this.txt(ctx, 'BABY NEW YEAR', px2 + ps / 2, py + ps + 13, { size: 8, bold: true, col: [190, 232, 255], align: 'center' });
    }
    drawFireworks(ctx, lw, lh, this.t);
    drawSnow(ctx, lw, lh, this.t, 65);
    this.txt(ctx, 'PIRATE HEXWARS', lw / 2 + 4, 84, { size: 62, bold: true, col: [20, 10, 0], align: 'center' }); this.txt(ctx, 'PIRATE HEXWARS', lw / 2, 80, { size: 62, bold: true, col: [255, 214, 90], align: 'center' });
    this.txt(ctx, 'T H E   A G E   O F   B O O T Y', lw / 2, 114, { size: 19, bold: true, col: [200, 225, 245], align: 'center' });
    this.txt(ctx, '★  W I N T E R   /   N E W   Y E A R   E D I T I O N  ★', lw / 2, 134, { size: 12, bold: true, col: [255, 224, 130], align: 'center' });
    if (this.screen === 'main') this.drawMain(ctx); else if (this.screen === 'lobby') this.drawLobby(ctx); else this.drawConnecting(ctx);
    if (this.padHelp) { this.hits = []; this.drawPadHelp(ctx, lw, lh); }
    ctx.restore();
    this.placeInputs();
  }

  private placeInputs() {
    const show = this.screen === 'main' && !this.padHelp; this.nameEl.style.display = this.codeEl.style.display = show ? 'block' : 'none';
    if (!show) return;
    const u = this.u, lw = this.lw, px = (lw / 2 - 220) * u, py = this.rowY * u, dy = (this.actions.story ? 54 : 0) + (this.actions.daily ? 54 : 0);
    Object.assign(this.nameEl.style, { left: `${px}px`, top: `${py}px`, width: `${440 * u}px`, height: `${44 * u}px`, fontSize: `${Math.max(15, 20 * u)}px` });
    Object.assign(this.codeEl.style, { left: `${(lw / 2 - 112) * u}px`, top: `${(332 + dy) * u}px`, width: `${124 * u}px`, height: `${44 * u}px`, fontSize: `${Math.max(15, 22 * u)}px`, textAlign: 'center' });
  }
  private rowY = 150;
  private drawMain(ctx: CanvasRenderingContext2D) {
    const lw = this.lw, x = lw / 2 - 230, w = 460, story = this.actions.story, daily = this.actions.daily, dy = (story ? 54 : 0) + (daily ? 54 : 0);
    const ph = 322 + dy + this.listH();
    rect(ctx, [8, 22, 38, 225], x - 20, 140, w + 40, ph, 0, 16); rect(ctx, [90, 150, 200], x - 20, 140, w + 40, ph, 2, 16);
    this.rowY = 178; this.txt(ctx, 'Your captain name', lw / 2 - 220, 170, { size: 14, col: [190, 210, 230] });
    this.btn(ctx, x, 242, w, 52, this.busy ? 'Connecting...' : 'Create a new game', () => this.actions.create(this.name), { col: [120, 230, 140], big: true, off: this.busy });
    if (story) this.btn(ctx, x, 300, w, 46, 'Story: The Age of Booty', () => this.actions.story?.(), { col: [255, 190, 90], big: true });
    if (daily) this.btn(ctx, x, story ? 354 : 300, w, 46, 'Voyage of the Day', () => this.actions.daily?.(this.name), { col: [130, 200, 255], big: true });
    this.txt(ctx, 'or join a friend:', lw / 2, 326 + dy, { size: 14, col: [190, 210, 230], align: 'center' });
    this.txt(ctx, 'Game code', lw / 2 - 220, 360 + dy, { size: 17, bold: true });
    const codeOk = this.code.length === 4;
    this.btn(ctx, x + 250, 328 + dy, 210, 52, 'Join', () => this.actions.join(this.name, this.code), { col: [255, 214, 90], off: this.busy || !codeOk });
    if (this.status) { const lines = wrap(ctx, this.status, w); lines.forEach((l, i) => this.txt(ctx, l, lw / 2, 420 + dy + i * 20, { size: 15, col: [255, 200, 140], align: 'center' })); }
    else if (!this.games || this.games.length === 0) this.txt(ctx, this.games === null ? 'Ask the host for their 4-letter game code.' : 'No games waiting right now. Create one, or type a friend\'s code.', lw / 2, 424 + dy, { size: 14, col: [150, 175, 200], align: 'center' });
    // Cut scenes are private to the owner: no menu buttons or share links here, and they no longer play in a match.
    // Standalone access is only via the direct ?cutscene=angels / ?cutscene=1 / ?cutscene=emmanuel URLs.
    this.drawGames(ctx, x, w, 448 + dy);
    this.btn(ctx, lw - 214, this.lh - 52, 96, 34, 'Smaller', () => this.actions.uiSize(-.1)); this.btn(ctx, lw - 110, this.lh - 52, 96, 34, 'Larger', () => this.actions.uiSize(.1));
    this.btn(ctx, 16, this.lh - 52, 108, 34, 'Controls', () => { this.padHelp = true; }, { col: [255, 214, 90] });
    const padHint = this.padActive ? '   |   Controller: stick = cursor, A = click, B = back' : '';
    this.txt(ctx, (this.soundLocked ? 'Tap or press any key to turn the sound on   |   H in a game = controls   |   M = sound' : 'Press H in a game for the controls   |   M = sound on / off') + padHint, lw / 2, this.lh - 20, { size: 13, col: this.soundLocked ? [255, 224, 130] : [130, 160, 190], align: 'center' });
  }

  /** The Controls overlay: the same controller map the in-game help shows (padmap.ts). Click anywhere or B / Esc closes it. */
  private drawPadHelp(ctx: CanvasRenderingContext2D, lw: number, lh: number) {
    rect(ctx, [0, 8, 16, 205], 0, 0, lw, lh);
    const pw = Math.min(lw - 24, 1030), ph = Math.min(lh - 24, 620), r = { x: lw / 2 - pw / 2, y: Math.max(6, lh / 2 - ph / 2), w: pw, h: ph };
    rect(ctx, [8, 22, 38, 245], r.x, r.y, r.w, r.h, 0, 16); rect(ctx, [90, 150, 200], r.x, r.y, r.w, r.h, 2, 16);
    this.txt(ctx, 'CONTROLLER MAP', r.x + 24, r.y + 34, { size: 22, bold: true, col: [255, 214, 90] });
    const cw = r.w - 28, ch = r.h - 52 - 28;
    const sc = Math.min(cw / PADMAP_W, ch / PADMAP_H, 1.5);
    drawPadMap(ctx, r.x + (r.w - PADMAP_W * sc) / 2, r.y + 48 + (ch - PADMAP_H * sc) / 2, sc);
    this.txt(ctx, 'Click anywhere or press B / Esc to close', r.x + r.w / 2, r.y + r.h - 12, { size: 14, col: [150, 170, 190], align: 'center' });
  }
  /** Height the games list adds to the main panel (0 when there is nothing to show). */
  listH(): number { const n = this.games ? Math.min(this.games.length, 5) : 0; return n === 0 ? 0 : 28 + n * 50 + 8; }

  /** "Games waiting for captains": one row per open lobby, each with its own Join button. */
  private drawGames(ctx: CanvasRenderingContext2D, x: number, w: number, y0 = 448) {
    const g = this.games; if (!g || g.length === 0) return;
    const shown = g.slice(0, 5); let y = y0;
    this.txt(ctx, `GAMES WAITING FOR CAPTAINS${g.length > shown.length ? `  (${g.length} open)` : ''}`, x, y, { size: 13, bold: true, col: [130, 210, 255] });
    y += 12;
    for (const r of shown) {
      rect(ctx, [16, 36, 58, 235], x, y, w, 44, 0, 10); rect(ctx, [60, 110, 150], x, y, w, 44, 1, 10);
      this.txt(ctx, `${r.host}'s game`.slice(0, 26), x + 12, y + 19, { size: 15, bold: true });
      const diff = DIFFS[r.diff] ?? 'Easy', bits = [`${r.players}/${r.max} captains`, r.ai ? `${r.ai} computer` : 'no computer', r.max > 1 ? (r.allies ? 'co-op' : 'rivals') : '', diff].filter(Boolean);
      this.txt(ctx, bits.join('  -  '), x + 12, y + 36, { size: 12, col: [170, 195, 220] });
      this.btn(ctx, x + w - 108, y + 6, 98, 32, 'Join', () => this.actions.join(this.name, r.room), { col: [255, 214, 90], off: this.busy });
      y += 50;
    }
    if (this.playing > 0) this.txt(ctx, `${this.playing} game${this.playing === 1 ? '' : 's'} in progress`, x, y + 10, { size: 12, col: [130, 160, 190] });
  }

  private drawConnecting(ctx: CanvasRenderingContext2D) {
    this.txt(ctx, this.status || 'Connecting...', this.lw / 2, 280, { size: 24, bold: true, col: [255, 233, 160], align: 'center' });
    this.btn(ctx, this.lw / 2 - 110, 320, 220, 48, 'Cancel', () => this.actions.leave());
  }
  private chapList(): ChapEntry[] | null { loadChapters(); return chaps && chaps.length ? chaps : null; }
  /** Rows the lobby list draws (for panel height / auto-scale). */
  private lobbyRowCount(cfg: LobbyCfg, host: boolean): number {
    const chapOn = !!chapKey(cfg);
    let n = host && this.chapList() ? 1 : 0;                       // Voyage row (host, chapters loaded)
    if (chapOn) n += 4;                                              // Captains, chapter line, Chatter, Shown
    else n += 10 + (cfg.humans >= 2 ? 1 : 0);                        // Captains, Computer, (Captains are), Shown, Difficulty, Chatter, Ships, Ammo, Weather, Wind, Kraken
    return n;
  }
  private lobbyNeed(): number {
    const lb = this.lobby; if (!lb) return 520;
    return 422 + lb.cfg.humans * 34 + this.lobbyRowCount(lb.cfg, lb.host === lb.you) * 38;
  }
  private drawLobby(ctx: CanvasRenderingContext2D) {
    const lb = this.lobby, lw = this.lw; if (!lb) return;
    const x = lw / 2 - 260, w = 520, host = lb.host === lb.you, cfg = lb.cfg;
    const rows = this.lobbyRowCount(cfg, host), panelH = 224 + cfg.humans * 34 + rows * 38;
    rect(ctx, [8, 22, 38, 225], x - 20, 128, w + 40, panelH, 0, 16); rect(ctx, [90, 150, 200], x - 20, 128, w + 40, panelH, 2, 16);
    this.txt(ctx, 'GAME CODE', lw / 2, 160, { size: 14, col: [190, 210, 230], align: 'center' });
    this.txt(ctx, lb.room.split('').join(' '), lw / 2, 214, { size: 56, bold: true, col: [255, 224, 130], align: 'center' });
    this.txt(ctx, 'Tell your family this code', lw / 2, 238, { size: 13, col: [150, 175, 200], align: 'center' });
    for (let i = 0; i < cfg.humans; i++) {
      const nm = lb.players[i], y = 256 + i * 34; rect(ctx, [16, 36, 58, 220], x, y, w, 30, 0, 8);
      circle(ctx, FCOL[SLOT_ORDER[i]!]!, [x + 18, y + 15], 8);
      this.txt(ctx, nm ? `${nm}${i === lb.host ? '  (host)' : ''}${i === lb.you ? '  (you)' : ''}` : 'waiting for a captain...', x + 36, y + 21, { size: 15, col: nm ? [255, 255, 255] : [130, 150, 170] });
    }
    let y = 256 + cfg.humans * 34 + 10;
    const row = (label: string, value: string, minus: () => void, plus: () => void) => {
      this.txt(ctx, label, x, y + 22, { size: 15, col: [200, 215, 230] });
      if (host) { this.btn(ctx, x + w - 250, y, 36, 32, '<', minus); this.btn(ctx, x + w - 36, y, 36, 32, '>', plus); }
      this.txt(ctx, fit(ctx, value, 15, 170, true), x + w - (host ? 125 : 0), y + 22, { size: 15, bold: true, col: [255, 224, 130], align: host ? 'center' : 'right' }); y += 38;
    };
    const list = this.chapList(), chap = chapKey(cfg), chapRow = chap && list ? list.find(c => c.key === chap) ?? null : null, chapOn = !!chap;
    if (host && list) {
      const idx = list.findIndex(c => c.key === chap), cur = idx >= 0 ? idx + 1 : 0;
      const pick = (i: number) => { const n = ((i % (list.length + 1)) + (list.length + 1)) % (list.length + 1); this.actions.setCfg({ chapter: n === 0 ? '' : list[n - 1]!.key }); };
      row('Voyage', cur > 0 ? `Chapter ${cur} of ${list.length}` : (chap || 'Free play'), () => pick(cur - 1), () => pick(cur + 1));
    }
    const hmax = chapOn ? Math.max(1, Math.min(6, chapRow?.humans_max ?? Math.min(6, 8 - (chapRow?.ai ?? cfg.ai)))) : MAX_PLAYERS;
    row('Captains (max)', `${cfg.humans}`, () => this.actions.setCfg({ humans: Math.max(1, cfg.humans - 1) }), () => this.actions.setCfg({ humans: Math.min(hmax, cfg.humans + 1) }));
    const chat = cfg.chat ?? 1, chatName = chat === 0 ? 'Quiet' : chat === 2 ? 'Chatty' : 'Normal', chatRow = () => row('Chatter', `Captains: ${chatName}`, () => this.actions.setCfg({ chat: (chat + 2) % 3 }), () => this.actions.setCfg({ chat: (chat + 1) % 3 }));
    const shownRow = () => row('Shown on the start page', cfg.listed === 0 ? 'private' : 'listed', () => this.actions.setCfg({ listed: cfg.listed === 0 ? 1 : 0 }), () => this.actions.setCfg({ listed: cfg.listed === 0 ? 1 : 0 }));
    if (chapOn) {
      // the chapter fixes fleets, difficulty, ships, ammo and weather: show its title/sub line instead of those rows
      const title = chapRow?.title ?? chap, sub = chapRow?.sub ?? '';
      this.txt(ctx, fit(ctx, title, 15, w, true), x, y + 16, { size: 15, bold: true, col: [255, 224, 130] });
      if (sub) this.txt(ctx, fit(ctx, sub, 12, w), x, y + 32, { size: 12, col: [170, 195, 220] }); y += 38;
      chatRow(); shownRow();
    } else {
      const minAi = cfg.humans === 1 ? 1 : 0, maxAi = MAX_PLAYERS - cfg.humans;
      row('Computer fleets', cfg.ai === 0 ? 'none' : `${cfg.ai}`, () => this.actions.setCfg({ ai: Math.max(minAi, cfg.ai - 1) }), () => this.actions.setCfg({ ai: Math.min(maxAi, cfg.ai + 1) }));
      if (cfg.humans >= 2) row('Captains are', cfg.allies ? 'allied (co-op)' : 'rivals', () => this.actions.setCfg({ allies: cfg.allies ? 0 : 1 }), () => this.actions.setCfg({ allies: cfg.allies ? 0 : 1 }));
      shownRow();
      row('Difficulty', DIFFS[cfg.diff] ?? 'Easy', () => this.actions.setCfg({ diff: (cfg.diff + 2) % 3 }), () => this.actions.setCfg({ diff: (cfg.diff + 1) % 3 }));
      chatRow();
      const shipcls = (cfg.shipcls ?? 1) === 0 ? 0 : 1, ammo = (cfg.ammo ?? 1) === 0 ? 0 : 1;
      row('Ships', shipcls ? 'classes' : 'classic', () => this.actions.setCfg({ shipcls: shipcls ? 0 : 1 }), () => this.actions.setCfg({ shipcls: shipcls ? 0 : 1 }));
      row('Ammo', ammo ? 'all types' : 'round only', () => this.actions.setCfg({ ammo: ammo ? 0 : 1 }), () => this.actions.setCfg({ ammo: ammo ? 0 : 1 }));
      const wea = (cfg.weather ?? 0) ? 1 : 0, wnd = (cfg.wind ?? 0) ? 1 : 0;
      row('Weather', wea ? 'on' : 'off', () => this.actions.setCfg({ weather: wea ? 0 : 1 }), () => this.actions.setCfg({ weather: wea ? 0 : 1 }));
      row('Wind', wnd ? 'on' : 'off', () => this.actions.setCfg({ wind: wnd ? 0 : 1 }), () => this.actions.setCfg({ wind: wnd ? 0 : 1 }));
      const krk = (cfg.kraken ?? 0) ? 1 : 0;
      row('Kraken', krk ? 'on' : 'off', () => this.actions.setCfg({ kraken: krk ? 0 : 1 }), () => this.actions.setCfg({ kraken: krk ? 0 : 1 }));
    }
    if (host) this.btn(ctx, x, y + 6, w - 190, 50, 'Start the game!', () => this.actions.start(), { col: [120, 230, 140], big: true });
    else this.txt(ctx, 'Waiting for the host to start...', x + (w - 190) / 2, y + 38, { size: 17, bold: true, col: [255, 224, 130], align: 'center' });
    this.btn(ctx, x + w - 170, y + 6, 170, 50, 'Leave', () => this.actions.leave());
    if (this.status) this.txt(ctx, this.status, lw / 2, 128 + panelH + 46, { size: 14, col: [255, 200, 140], align: 'center' });
    this.txt(ctx, chapOn ? `The chapter sets the fleets, rules and weather (${cfg.ai} computer fleet${cfg.ai === 1 ? '' : 's'}).` : `${cfg.ai} computer fleet${cfg.ai === 1 ? '' : 's'} will join; empty captain seats become computer fleets.`, lw / 2, 128 + panelH + 24, { size: 13, col: [130, 160, 190], align: 'center' });
  }
}

function fit(ctx: CanvasRenderingContext2D, s: string, size: number, maxW: number, bold = false): string {
  ctx.font = `${bold ? 'bold ' : ''}${size}px system-ui, -apple-system, 'Segoe UI', sans-serif`;
  if (ctx.measureText(s).width <= maxW) return s;
  let t = s; while (t.length > 2 && ctx.measureText(`${t}..`).width > maxW) t = t.slice(0, -1);
  return `${t}..`;
}

function wrap(ctx: CanvasRenderingContext2D, s: string, maxW: number): string[] {
  ctx.font = '15px system-ui, sans-serif'; const out: string[] = []; let cur = '';
  for (const word of s.split(' ')) { const t = cur ? cur + ' ' + word : word; if (ctx.measureText(t).width > maxW && cur) { out.push(cur); cur = word; } else cur = t; }
  if (cur) out.push(cur); return out;
}
