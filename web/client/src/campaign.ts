// 0.15 "Forts & Stories": the story chapter-select screen ("Story: The Age of Booty") drawn on the canvas in the
// same winter-night style as Menu, plus campaign progress helpers saved in localStorage.
import { clamp, rgb, type RGB } from './core';
import { circle, rect, polygon, type Color } from './draw';
import { shipSprites } from './art/ship';
import { drawFireworks, drawSnow, pine } from './art/festive';
import { Rng } from './rng';
import { serverUrl } from './net';

export interface ChapInfo {
  key: string; order: number; title: string; sub: string; blurb: string; brief: string;
  objectives: Array<[string, string, 0 | 1]>; epilogue?: string; unlocks?: string; ai: number; humans_max: number;
}

const FONT = "system-ui, -apple-system, 'Segoe UI', sans-serif";

// ---------------------------------------------------------------- chapter catalogue (GET /campaign, cached)
let chapterCache: ChapInfo[] | null = null;
let chapterPending: Promise<ChapInfo[]> | null = null;
const strOf = (v: unknown, d = ''): string => typeof v === 'string' ? v : d;
const numOf = (v: unknown, d: number): number => { const n = Number(v); return Number.isFinite(n) ? n : d; };

/** Base URL for plain HTTP calls to the game server (same origin, or the ?server= host used by the WebSocket). */
function apiBase(): string {
  try {
    if (typeof location === 'undefined') return '';
    const q = new URLSearchParams(location.search).get('server');
    return q ? serverUrl(q).replace(/^ws/, 'http') : '';
  } catch { return ''; }
}

/** The cached chapter catalogue (empty until loadChapters resolves). */
export function cachedChapters(): ChapInfo[] { return chapterCache ?? []; }

/** GET /campaign -> {chapters:[...]}; caches the result in a module variable; returns [] on any error. */
export async function loadChapters(): Promise<ChapInfo[]> {
  if (chapterCache && chapterCache.length > 0) return chapterCache;
  if (chapterPending) return chapterPending;
  chapterPending = (async () => {
    try {
      const res = await fetch(apiBase() + '/campaign', { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data: unknown = await res.json();
      const rows = data && typeof data === 'object' && Array.isArray((data as { chapters?: unknown }).chapters)
        ? (data as { chapters: unknown[] }).chapters : [];
      const out: ChapInfo[] = [];
      rows.forEach((raw, i) => {
        if (!raw || typeof raw !== 'object') return;
        const r = raw as Record<string, unknown>;
        const key = strOf(r.key); if (!key) return;
        const ai = Math.max(0, Math.trunc(numOf(r.ai, 1)));
        const hm = Math.trunc(numOf(r.humans_max, Math.max(1, Math.min(6, 8 - ai))));
        const objectives: Array<[string, string, 0 | 1]> = [];
        if (Array.isArray(r.objectives)) for (const o of r.objectives) {
          if (!Array.isArray(o) || o.length < 2) continue;
          const id = strOf(o[0]); if (!id) continue;
          objectives.push([id, strOf(o[1], id), o[2] ? 1 : 0]);
        }
        const unlocks = strOf(r.unlocks), epilogue = strOf(r.epilogue);
        out.push({
          key, order: Math.max(1, Math.trunc(numOf(r.order, i + 1))), title: strOf(r.title, key), sub: strOf(r.sub),
          blurb: strOf(r.blurb), brief: strOf(r.brief), objectives, ai, humans_max: clamp(hm, 1, 8),
          ...(epilogue ? { epilogue } : {}), ...(unlocks ? { unlocks } : {}),
        });
      });
      chapterCache = out;
      return out;
    } catch { return []; }
    finally { chapterPending = null; }
  })();
  return chapterPending;
}

// ---------------------------------------------------------------- progress (localStorage 'booty.campaign')
export interface Progress { cleared: string[]; best: Record<string, number>; stars: Record<string, number> }

/** Par times (seconds) for a 3-star chapter clear; 2 stars up to 1.6x par, 1 star otherwise. */
const PAR: Record<string, number> = { ch1: 300, ch2: 330, ch3: 360, ch4: 420, ch5: 450, ch6: 480, ch7: 480, ch8: 540 };
export function starsFor(key: string, time: number): number {
  if (!Number.isFinite(time) || time < 0) return 1;
  const par = PAR[key] ?? 420;
  return time <= par ? 3 : time <= par * 1.6 ? 2 : 1;
}
export function totalStars(p: Progress): number { return Object.values(p.stars).reduce((a, v) => a + (Number.isFinite(v) ? v : 0), 0); }
const PROGRESS_KEY = 'booty.campaign';
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** Saved story progress; missing or corrupt data gives an empty progress. */
export function loadProgress(): Progress {
  const cleared: string[] = [], best: Record<string, number> = {}, stars: Record<string, number> = {};
  let raw: string | null = null;
  try { if (typeof localStorage !== 'undefined') raw = localStorage.getItem(PROGRESS_KEY); } catch { /* private mode */ }
  if (!raw) return { cleared, best, stars };
  try {
    const o: unknown = JSON.parse(raw);
    if (!o || typeof o !== 'object' || Array.isArray(o)) return { cleared, best, stars };
    const rec = o as Record<string, unknown>;
    if (Array.isArray(rec.cleared)) for (const k of rec.cleared) {
      if (typeof k === 'string' && k && !cleared.includes(k)) cleared.push(k);
    }
    if (rec.best && typeof rec.best === 'object' && !Array.isArray(rec.best)) {
      for (const [k, v] of Object.entries(rec.best as Record<string, unknown>)) {
        if (!k || BAD_KEYS.has(k)) continue;
        if (typeof v !== 'number' && !(typeof v === 'string' && v.trim() !== '')) continue;
        const n = Number(v);
        if (Number.isFinite(n) && n >= 0) best[k] = n;
      }
    }
    if (rec.stars && typeof rec.stars === 'object' && !Array.isArray(rec.stars)) {
      for (const [k, v] of Object.entries(rec.stars as Record<string, unknown>)) {
        if (!k || BAD_KEYS.has(k)) continue;
        const n = Math.trunc(Number(v));
        if (Number.isFinite(n) && n >= 1 && n <= 3) stars[k] = n;
      }
    }
  } catch { /* corrupt progress: start fresh */ }
  return { cleared, best, stars };
}

/** Marks a chapter cleared (once) and keeps the best (lowest) clear time; saves to localStorage. */
export function markCleared(key: string, time: number): void {
  if (!key) return;
  const p = loadProgress();
  if (!p.cleared.includes(key)) p.cleared.push(key);
  if (typeof time === 'number' && Number.isFinite(time) && time >= 0) {
    const prev = p.best[key];
    if (prev === undefined || time < prev) p.best[key] = time;
    const st = starsFor(key, time);
    if ((p.stars[key] ?? 0) < st) p.stars[key] = st;
  }
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(PROGRESS_KEY, JSON.stringify(p)); } catch { /* private mode */ }
}

/** Next chapter in the cached catalogue order, or null after the last one. */
export function nextChapterKey(key: string): string | null {
  const list = cachedChapters(), i = list.findIndex(c => c.key === key);
  return i >= 0 && i + 1 < list.length ? list[i + 1]!.key : null;
}

// ---------------------------------------------------------------- story screen
interface Hit { x: number; y: number; w: number; h: number; fn: () => void; label: string }
interface Pill { text: string; col: RGB; w: number }
interface CardLay {
  c: ChapInfo; idx: number; unlocked: boolean; cleared: boolean; best: number | null; stars: number; lockNote: string;
  blurb: string[]; objs: Array<{ lines: string[]; opt: boolean }>; tagRows: Pill[][];
  naturalH: number; relY: number; rowH: number;
}
interface StoryActions { play(key: string, crew: boolean): void; back(): void; sound?(name: string, vol?: number): void }

const fmtTime = (t: number): string => {
  const s = Math.max(0, Math.floor(t));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number, font: string): string[] {
  ctx.font = font; const out: string[] = [];
  for (const para of String(text ?? '').split('\n')) {
    let cur = '';
    for (const word of para.split(/\s+/)) {
      if (!word) continue;
      const t = cur ? cur + ' ' + word : word;
      if (cur && ctx.measureText(t).width > maxW) { out.push(cur); cur = word; } else cur = t;
    }
    if (cur) out.push(cur);
  }
  return out;
}

/** Rule tags derived ONLY from what ChapInfo carries: computer fleets (ai) and co-op seats (humans_max). */
function chapterTags(c: ChapInfo): Array<{ text: string; col: RGB }> {
  const ai = Math.max(0, Math.trunc(Number(c.ai) || 0));
  const hm = Math.max(1, Math.trunc(Number(c.humans_max) || 1));
  return [
    { text: ai === 1 ? '1 computer fleet' : `${ai} computer fleets`, col: [160, 214, 255] },
    { text: `Co-op up to ${hm}`, col: [150, 240, 190] },
  ];
}

export class StoryScreen {
  visible = false;
  private actions: StoryActions;
  private hits: Hit[] = [];
  private t = 0;
  u = 1; lw = 0; lh = 0;
  private scroll = 0; private maxScroll = 0; private viewH = 0;
  private loading = false; private failed = false; private gen = 0;
  private prog: Progress = { cleared: [], best: {}, stars: {} };
  private ships: Array<ReturnType<typeof shipSprites>> | null = null;

  constructor(actions: { play(key: string, crew: boolean): void; back(): void; sound?(name: string): void }) {
    this.actions = actions as StoryActions;
  }

  /** Shows the screen, resets the scroll and (re)fetches the chapter list; draws 'Loading...' meanwhile. */
  open(): void {
    this.visible = true; this.scroll = 0; this.t = 0; this.hits = []; this.failed = false; this.maxScroll = 0;
    this.prog = loadProgress();
    this.loading = cachedChapters().length === 0;
    const g = ++this.gen;
    void loadChapters().then(list => {
      if (g !== this.gen) return;
      this.loading = false; this.failed = list.length === 0;
      this.prog = loadProgress();
    });
  }
  close(): void { this.visible = false; this.gen++; this.hits = []; }

  /** Centre of a button in CSS pixels, found by its label ('Back', 'Play ch1'..., 'Crew ch1'..., 'ScrollUp', 'ScrollDown'). */
  hitCenter(label: string): [number, number] | null {
    const h = this.hits.find(v => v.label === label);
    return h ? [(h.x + h.w / 2) * this.u, (h.y + h.h / 2) * this.u] : null;
  }

  /** CSS-pixel click like Menu.click; plays actions.sound?.('click', .55) on button hits. */
  click(x: number, y: number): boolean {
    if (!this.visible) return false;
    const px = x / this.u, py = y / this.u;
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const h = this.hits[i]!;
      if (px >= h.x && px <= h.x + h.w && py >= h.y && py <= h.y + h.h) {
        if (this.actions.sound) this.actions.sound('click', .55);
        h.fn(); return true;
      }
    }
    return false;
  }

  /** Escape -> back; ArrowUp/Down/PageUp/PageDown/Home/End scroll. Returns true if handled. */
  key(e: KeyboardEvent): boolean {
    if (!this.visible) return false;
    if (e.key === 'Escape') { this.actions.back(); return true; }
    if (this.maxScroll <= 0) return false;
    if (e.key === 'Home') { this.setScroll(0); this.prevent(e); return true; }
    if (e.key === 'End') { this.setScroll(this.maxScroll); this.prevent(e); return true; }
    let d = 0;
    if (e.key === 'ArrowDown') d = 96;
    else if (e.key === 'ArrowUp') d = -96;
    else if (e.key === 'PageDown') d = this.viewH * .85;
    else if (e.key === 'PageUp') d = -this.viewH * .85;
    else return false;
    this.setScroll(this.scroll + d); this.prevent(e); return true;
  }

  /** Mouse-wheel scrolling helper: dy is WheelEvent.deltaY in CSS pixels. */
  wheel(dy: number): boolean {
    if (!this.visible || this.maxScroll <= 0) return false;
    this.setScroll(this.scroll + dy / this.u); return true;
  }

  private prevent(e: KeyboardEvent) { if (typeof e.preventDefault === 'function') e.preventDefault(); }
  private setScroll(v: number) { this.scroll = clamp(v, 0, Math.max(0, this.maxScroll)); }

  draw(ctx: CanvasRenderingContext2D, vw: number, vh: number, dt: number): void {
    if (!this.visible) { this.hits = []; return; }
    this.t += dt; this.hits = [];
    const u = clamp(Math.min(vw / 900, vh / 640), .5, 1.25);
    this.u = u; const lw = vw / u, lh = vh / u; this.lw = lw; this.lh = lh;
    this.prog = loadProgress();
    const list = cachedChapters();
    this.backdrop(ctx, vw, vh);
    ctx.save();
    ctx.scale(u, u); ctx.textBaseline = 'alphabetic';
    const bh = Math.max(38, Math.ceil(44 / u));   // buttons are always >= 44 CSS px tall
    // header
    const title = 'STORY: THE AGE OF THE BOOTY';
    const sub = 'Eight voyages of survival, repentance, absolution and friendship';
    let ts = 34; const maxTitleW = Math.max(160, lw - 260);
    ctx.font = `bold ${ts}px ${FONT}`;
    while (ts > 16 && ctx.measureText(title).width > maxTitleW) { ts -= 2; ctx.font = `bold ${ts}px ${FONT}`; }
    this.txt(ctx, title, lw / 2 + 3, 51, { size: ts, bold: true, col: [6, 14, 26], align: 'center' });
    this.txt(ctx, title, lw / 2, 48, { size: ts, bold: true, col: [255, 214, 90], align: 'center' });
    let ss = 14; const maxSubW = Math.max(140, lw - 280);
    ctx.font = `${ss}px ${FONT}`;
    while (ss > 10 && ctx.measureText(sub).width > maxSubW) { ss -= 1; ctx.font = `${ss}px ${FONT}`; }
    this.txt(ctx, sub, lw / 2, 72, { size: ss, col: [190, 220, 242], align: 'center', maxW: Math.max(120, lw - 32) });
    this.btn(ctx, 14, 14, 92, bh, 'Back', () => this.actions.back());
    if (list.length && lw > 760) {
      const done = list.filter(c => this.prog.cleared.includes(c.key)).length;
      this.txt(ctx, `${done}/${list.length} cleared  -  ${totalStars(this.prog)}/${list.length * 3} stars`, lw - 16, 44, { size: 11, bold: true, col: [255, 224, 130], align: 'right', maxW: 230 });
    }
    const top = Math.max(90, 14 + bh + 12), bottom = lh - 10;
    const viewH = Math.max(40, bottom - top);
    this.viewH = viewH;
    if (this.loading) {
      this.maxScroll = 0;
      this.txt(ctx, 'Loading...', lw / 2, top + viewH * .38, { size: 22, bold: true, col: [255, 233, 160], align: 'center' });
    } else if (!list.length || this.failed) {
      this.maxScroll = 0;
      const cy = top + viewH * .36;
      const lines = wrapText(ctx, 'Could not load the story chapters. Check your connection.', Math.max(160, lw - 60), `bold 21px ${FONT}`);
      lines.forEach((l, i) => this.txt(ctx, l, lw / 2, cy + i * 28, { size: 21, bold: true, col: [255, 233, 160], align: 'center', maxW: Math.max(160, lw - 40) }));
      this.txt(ctx, 'Press Back to return to the menu.', lw / 2, cy + lines.length * 28 + 16, { size: 13, col: [150, 175, 200], align: 'center' });
    } else this.drawChapters(ctx, list, top, viewH, lw, bh);
    ctx.restore();
  }

  private drawChapters(ctx: CanvasRenderingContext2D, list: ChapInfo[], top: number, viewH: number, lw: number, bh: number) {
    const scrollW = 48, gutter = scrollW + 8;
    const mx = 16, right = lw - mx - gutter, gap = 12, pad = 14;
    const cols = right - mx >= 760 ? 2 : 1;
    const cardW = Math.max(120, (right - mx - gap * (cols - 1)) / cols);
    const innerW = cardW - pad * 2;
    const twoColBtn = innerW >= 280;
    const btnBlockH = twoColBtn ? bh : bh * 2 + 8;
    const prog = this.prog;
    const f13 = `13px ${FONT}`, fb11 = `bold 11px ${FONT}`;

    const lays: CardLay[] = list.map((c, idx) => {
      const prev = idx > 0 ? list[idx - 1] ?? null : null;
      const unlocked = idx === 0 || (prev !== null && prog.cleared.includes(prev.key));
      const cleared = prog.cleared.includes(c.key);
      const bt = prog.best[c.key];
      const best = typeof bt === 'number' && Number.isFinite(bt) ? bt : null;
      const stars = Math.max(0, Math.min(3, Math.trunc(prog.stars[c.key] ?? 0)));
      const lockNote = prev ? `Clear chapter ${prev.order || idx} to unlock` : '';
      const blurb = c.blurb ? wrapText(ctx, c.blurb, innerW, f13) : [];
      const objs = c.objectives.map(([, text, opt]) => ({
        opt: opt === 1,
        lines: wrapText(ctx, text + (opt === 1 ? '  (optional)' : ''), innerW - 18, f13),
      }));
      ctx.font = fb11;
      const tagRows: Pill[][] = []; let row: Pill[] = [], rx = 0;
      for (const tg of chapterTags(c)) {
        const w = Math.ceil(ctx.measureText(tg.text).width) + 14;
        if (row.length && rx + w > innerW) { tagRows.push(row); row = []; rx = 0; }
        row.push({ text: tg.text, col: tg.col, w }); rx += w + 5;
      }
      if (row.length) tagRows.push(row);
      let cy = 12 + 44;
      if (blurb.length) cy += blurb.length * 18 + 5;
      const objLines = objs.reduce((a, o) => a + o.lines.length, 0);
      if (objLines) cy += objLines * 17 + 5;
      cy += tagRows.length * 21 + 4;
      if (!unlocked) cy += 22;
      const naturalH = cy + 8 + btnBlockH + 12;
      return { c, idx, unlocked, cleared, best, stars, lockNote, blurb, objs, tagRows, naturalH, relY: 0, rowH: naturalH };
    });

    const rows = Math.ceil(lays.length / cols);
    let yAcc = 0;
    for (let r = 0; r < rows; r++) {
      const start = r * cols, end = Math.min(lays.length, start + cols);
      let rh = 0; for (let i = start; i < end; i++) rh = Math.max(rh, lays[i]!.naturalH);
      for (let i = start; i < end; i++) { const L = lays[i]!; L.relY = yAcc; L.rowH = rh; }
      yAcc += rh + gap;
    }
    const contentH = Math.max(1, yAcc - gap);
    this.maxScroll = Math.max(0, contentH - viewH);
    this.setScroll(this.scroll);

    ctx.save(); ctx.beginPath(); ctx.rect(0, top, lw, viewH); ctx.clip();
    for (const L of lays) {
      const x = mx + (L.idx % cols) * (cardW + gap), y = top + L.relY - this.scroll, h = L.rowH;
      if (y > top + viewH || y + h < top) continue;
      this.drawCard(ctx, L, x, y, cardW, h, innerW, pad, top, viewH, bh, twoColBtn, btnBlockH);
    }
    ctx.restore();

    // scrollbar track
    const barX = lw - mx - scrollW;
    if (this.maxScroll > 0) {
      const tx = lw - 8, ty = top + 2, th = Math.max(20, viewH - 4);
      rect(ctx, [14, 34, 60, 170], tx, ty, 4, th, 0, 2);
      const thumb = Math.max(26, th * (viewH / contentH));
      rect(ctx, [255, 214, 90, 200], tx, ty + (th - thumb) * (this.scroll / this.maxScroll), 4, thumb, 0, 2);
      // on-screen up / down arrow buttons (touch friendly, >= bh logical tall)
      const bw = scrollW, cx = barX + bw / 2, mid = top + viewH / 2;
      const step = Math.max(140, Math.min(240, viewH * .4));
      this.arrowBtn(ctx, barX, mid - bh - 6, bw, bh, 'up', this.scroll <= .01, () => this.setScroll(this.scroll - step), 'ScrollUp');
      this.arrowBtn(ctx, barX, mid + 6, bw, bh, 'down', this.scroll >= this.maxScroll - .01, () => this.setScroll(this.scroll + step), 'ScrollDown');
      void cx;
    }
  }

  private arrowBtn(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, dir: 'up' | 'down', edge: boolean, fn: () => void, label: string) {
    const c: RGB = edge ? [70, 86, 104] : [90, 150, 200];
    rect(ctx, [16, 36, 58, 235], x, y, w, h, 0, 10);
    rect(ctx, c, x, y, w, h, 2, 10);
    const cx = x + w / 2, cy = y + h / 2, s = Math.min(10, w * .26, h * .26);
    const col: RGB = edge ? [140, 152, 166] : [255, 246, 220];
    if (dir === 'up') polygon(ctx, col, [[cx, cy - s], [cx + s, cy + s * .7], [cx - s, cy + s * .7]]);
    else polygon(ctx, col, [[cx, cy + s], [cx + s, cy - s * .7], [cx - s, cy - s * .7]]);
    this.hits.push({ x, y, w, h, fn, label });
  }

  private drawCard(ctx: CanvasRenderingContext2D, L: CardLay, x: number, y: number, w: number, h: number, innerW: number, pad: number, top: number, viewH: number, bh: number, twoColBtn: boolean, btnBlockH: number) {
    const c = L.c, unlocked = L.unlocked;
    rect(ctx, [8, 22, 38, 235], x, y, w, h, 0, 12);
    rect(ctx, L.cleared ? [120, 220, 150] : unlocked ? [90, 150, 200] : [82, 98, 116], x, y, w, h, 2, 12);
    // order badge + title + subtitle
    const bx = x + pad + 16, byy = y + 29;
    circle(ctx, unlocked ? [255, 214, 90] : [110, 122, 138], [bx, byy], 16);
    circle(ctx, unlocked ? [255, 248, 214] : [176, 186, 198], [bx, byy], 15, 1.2);
    this.txt(ctx, String(c.order || L.idx + 1), bx, byy + 5, { size: 16, bold: true, col: unlocked ? [44, 28, 8] : [28, 34, 42], align: 'center' });
    const rightRes = (L.cleared || L.best !== null) ? 104 : 0;
    this.txt(ctx, c.title, x + pad + 40, y + 28, { size: 18, bold: true, col: [255, 238, 178], maxW: Math.max(50, innerW - 40 - rightRes) });
    this.txt(ctx, c.sub, x + pad + 40, y + 50, { size: 13, col: [170, 200, 225], maxW: Math.max(50, innerW - 40 - rightRes) });
    if (L.cleared) {
      const stTxt = L.stars > 0 ? ' ' + '★'.repeat(L.stars) + '☆'.repeat(3 - L.stars) : '';
      const pw = stTxt ? 96 : 64, ph = 18, px = x + w - pad - pw, py = y + 10;
      rect(ctx, [22, 70, 46, 235], px, py, pw, ph, 0, 9);
      rect(ctx, [130, 240, 160], px, py, pw, ph, 1, 9);
      this.txt(ctx, 'Cleared' + stTxt, px + pw / 2, py + 13, { size: 11, bold: true, col: stTxt ? [255, 226, 120] : [180, 255, 205], align: 'center' });
    }
    if (L.best !== null) {
      this.txt(ctx, `Best time ${fmtTime(L.best)}`, x + w - pad, L.cleared ? y + 44 : y + 26, { size: 11, bold: true, col: [255, 224, 130], align: 'right', maxW: 104 });
    }

    let cy = 12 + 44;
    if (L.blurb.length) {
      let by = y + cy + 13;
      for (const line of L.blurb) { this.txt(ctx, line, x + pad, by, { size: 13, col: [215, 230, 246], maxW: innerW }); by += 18; }
      cy += L.blurb.length * 18 + 5;
    }
    if (L.objs.length) {
      let by = y + cy + 12;
      for (const o of L.objs) {
        const col: RGB = o.opt ? [165, 190, 215] : [235, 243, 252];
        for (let i = 0; i < o.lines.length; i++) {
          if (i === 0) this.checkbox(ctx, x + pad, by - 10, o.opt);
          this.txt(ctx, o.lines[i]!, x + pad + 18, by, { size: 13, col, maxW: innerW - 18 });
          by += 17;
        }
      }
      cy += L.objs.reduce((a, o) => a + o.lines.length, 0) * 17 + 5;
    }
    let ty = y + cy + 2;
    for (const row of L.tagRows) {
      let tx = x + pad;
      for (const tg of row) {
        rect(ctx, [12, 30, 54, 225], tx, ty, tg.w, 18, 0, 9);
        rect(ctx, tg.col, tx, ty, tg.w, 18, 1, 9);
        this.txt(ctx, tg.text, tx + tg.w / 2, ty + 13, { size: 11, bold: true, col: tg.col, align: 'center' });
        tx += tg.w + 5;
      }
      ty += 21;
    }

    // buttons anchored to the bottom of the card
    const fullVis = (yy: number, hh: number) => yy >= top - .01 && yy + hh <= top + viewH + .01;
    const play = () => this.actions.play(c.key, false);
    const crew = () => this.actions.play(c.key, true);
    const crewLabel = `Crew (up to ${c.humans_max})`;
    if (twoColBtn) {
      const bw = (innerW - 10) / 2, by = y + h - 12 - bh;
      this.btn(ctx, x + pad, by, bw, bh, 'Set sail', play, { col: [255, 214, 90], off: !unlocked, hit: fullVis(by, bh), id: `Play ${c.key}` });
      this.btn(ctx, x + pad + bw + 10, by, bw, bh, crewLabel, crew, { col: [90, 150, 200], off: !unlocked, hit: fullVis(by, bh), id: `Crew ${c.key}` });
    } else {
      const by2 = y + h - 12 - bh, by1 = by2 - bh - 8;
      this.btn(ctx, x + pad, by1, innerW, bh, 'Set sail', play, { col: [255, 214, 90], off: !unlocked, hit: fullVis(by1, bh), id: `Play ${c.key}` });
      this.btn(ctx, x + pad, by2, innerW, bh, crewLabel, crew, { col: [90, 150, 200], off: !unlocked, hit: fullVis(by2, bh), id: `Crew ${c.key}` });
    }
    if (!unlocked) {
      rect(ctx, [4, 10, 22, 125], x, y, w, h, 0, 12);
      const by = y + h - 12 - btnBlockH;
      this.txt(ctx, L.lockNote, x + w / 2, by - 7, { size: 13, bold: true, col: [255, 224, 130], align: 'center', maxW: innerW });
    }
  }

  /** Small checkbox glyph for an objective line. */
  private checkbox(ctx: CanvasRenderingContext2D, x: number, y: number, optional: boolean) {
    const col: RGB = optional ? [140, 165, 195] : [255, 214, 90];
    rect(ctx, col, x, y, 11, 11, 1.4, 2.5);
    if (!optional) {
      ctx.strokeStyle = rgb(col); ctx.lineWidth = 1.8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x + 2.6, y + 5.8); ctx.lineTo(x + 4.7, y + 8); ctx.lineTo(x + 8.6, y + 3.1); ctx.stroke();
      ctx.lineCap = 'butt';
    }
  }

  private txt(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, o: { size?: number; bold?: boolean; col?: RGB; align?: CanvasTextAlign; maxW?: number } = {}) {
    ctx.font = `${o.bold ? 'bold ' : ''}${o.size ?? 15}px ${FONT}`;
    ctx.fillStyle = rgb(o.col ?? [235, 242, 250]); ctx.textAlign = o.align ?? 'left';
    if (o.maxW && o.maxW > 0) ctx.fillText(s, x, y, o.maxW); else ctx.fillText(s, x, y);
  }

  private btn(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, label: string, fn: () => void, o: { col?: RGB; off?: boolean; hit?: boolean; id?: string } = {}) {
    const gold = !!o.col && o.col[0] > 200 && o.col[1] > 165;
    const c = o.off ? [78, 90, 104] as RGB : (o.col ?? [90, 150, 200]);
    const tc: RGB = o.off ? [160, 172, 186] : (gold ? [34, 22, 6] : [255, 246, 220]);
    if (gold && !o.off) rect(ctx, [...c, 236] as Color, x, y, w, h, 0, 10);
    else rect(ctx, [16, 36, 58, 235], x, y, w, h, 0, 10);
    rect(ctx, c, x, y, w, h, 2, 10);
    this.txt(ctx, label, x + w / 2, y + h / 2 + 5.5, { size: 15, bold: true, col: tc, align: 'center', maxW: w - 12 });
    if (!o.off && o.hit !== false) this.hits.push({ x, y, w, h, fn, label: o.id ?? label });
  }

  /** Opaque winter-night sea backdrop: deep blue gradient, waves, pines, sailing ships, fireworks and snow. */
  private backdrop(ctx: CanvasRenderingContext2D, vw: number, vh: number) {
    const g = ctx.createLinearGradient(0, 0, 0, vh);
    g.addColorStop(0, '#16466e'); g.addColorStop(.55, '#0b2b4b'); g.addColorStop(1, '#05172b');
    ctx.fillStyle = g; ctx.fillRect(0, 0, vw, vh);
    ctx.save();
    ctx.globalAlpha = .1; ctx.fillStyle = '#d8eeff';
    ctx.beginPath(); ctx.arc(vw * .8, vh * .16, Math.min(vw, vh) * .26, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(190,235,245,.18)'; ctx.lineWidth = 1;
    for (let i = 0; i < 54; i++) {
      const x = ((i * 137 + this.t * (10 + i % 7)) % (vw + 60)) - 30, y = (i * 53) % vh;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 14 + i % 9, y); ctx.stroke();
    }
    // snowy pines peeking at the bottom corners
    if (vw > 520) {
      const ds = clamp(Math.min(vw / 1100, vh / 720), .45, 1.1), baseY = vh - 16;
      try {
        const rng = new Rng(7);
        pine(ctx, 36, baseY - 22 * ds, 76 * ds, rng, true);
        pine(ctx, vw - 40, baseY - 20 * ds, 66 * ds, rng, true);
      } catch { /* headless test canvas */ }
    }
    // ships sailing across the winter sea
    if (!this.ships) {
      try { this.ships = [shipSprites(0, 1, 2, 1), shipSprites(1, 2, 1, 0), shipSprites(2, 3, 3, 2), shipSprites(3, 0, 1, 3)]; }
      catch { this.ships = []; }
    }
    this.ships.forEach((sp, i) => {
      const sp2 = 22 + 8 * i, x = ((this.t * sp2 + i * 420) % (vw + 300)) - 150;
      const y = vh * (.24 + .17 * i) + Math.sin(this.t * 1.3 + i) * 6, flip = i % 2 === 1, sc = this.u * 1.25 / 3;
      ctx.save(); ctx.translate(flip ? vw - x : x, y); if (flip) ctx.scale(-1, 1); ctx.scale(sc, sc);
      ctx.drawImage(sp.sprite as CanvasImageSource, -sp.sprite.width / 2, -sp.sprite.height / 2); ctx.restore();
    });
    ctx.fillStyle = 'rgba(0,10,26,.5)'; ctx.fillRect(0, 0, vw, vh);
    drawFireworks(ctx, vw, vh, this.t);
    drawSnow(ctx, vw, vh, this.t, 55);
  }
}
