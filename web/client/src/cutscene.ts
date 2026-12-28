// The Christmas cut scene: Saint Nicholas of Myra, Arius, and the First Council of Nicaea (A.D. 325),
// ending with Martin Luther's Christmas word and the pirate captains kneeling in thanks.
// Played for every human player during a match, and standalone via ?cutscene=1.
import { clamp, lerp, TAU, mix, shade, CUTSCENE_CHAPTERS, CUTSCENE_DUR, CUTSCENE_SPEED, type RGB } from './core';
import { makeCanvas, type Canvas } from './draw';
import { Rng } from './rng';

export const CW = 1280, CH = 720;
const SERIF = 'Georgia, "Times New Roman", serif';
const rgb = (r: number, g: number, b: number, a = 1) => a >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${a})`;
const rgbC = (c: RGB, a = 1) => rgb(c[0], c[1], c[2], a);
const INK = 'rgb(26,18,14)';   // shared cartoon ink (outline weight language shared with cutsceneAngels.ts)

export type Ctx2 = CanvasRenderingContext2D;
export type Buf = { cv: Canvas; c: Ctx2 };
const bufs = new Map<string, Buf>();
let skyCv: Canvas | null = null;
const STARS = Array.from({ length: 130 }, (_, i) => {
  const x = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1 * CW;
  const y = ((Math.sin(i * 78.233) * 12543.21) % 1 + 1) % 1 * 380;
  return [x, y, 1 + (i % 3) * .6, i * 1.7, .3 + (i % 5) * .12] as [number, number, number, number, number];
});

export function buf(name: string): Buf {
  let b = bufs.get(name);
  if (!b) { const { cv, ctx } = makeCanvas(CW, CH); b = { cv, c: ctx as Ctx2 }; bufs.set(name, b); }
  b.c.setTransform(1, 0, 0, 1, 0, 0); b.c.clearRect(0, 0, CW, CH); return b;
}
export function windowA(t: number, a: number, b: number, fi = .5, fo = .5): number {
  if (t < a || t > b) return 0;
  return Math.max(0, Math.min(1, fi ? (t - a) / fi : 1, fo ? (b - t) / fo : 1));
}
export const ease = (x: number) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };

export function poly(c: Ctx2, pts: ReadonlyArray<readonly number[]>, fill: string, stroke?: string, lw = 1) {
  c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p[0]!, p[1]!) : c.moveTo(p[0]!, p[1]!)); c.closePath();
  if (fill) { c.fillStyle = fill; c.fill(); }
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.lineJoin = 'round'; c.stroke(); }
}
export function circle(c: Ctx2, x: number, y: number, r: number, fill?: string, stroke?: string, lw = 1) {
  if (r <= 0) return; c.beginPath(); c.arc(x, y, r, 0, TAU);
  if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); }
}
export function ell(c: Ctx2, x: number, y: number, w: number, h: number, fill?: string, stroke?: string, lw = 1) {
  if (w <= 0 || h <= 0) return; c.beginPath(); c.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, TAU);
  if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); }
}
export function line(c: Ctx2, x1: number, y1: number, x2: number, y2: number, col: string, lw = 1) {
  c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.strokeStyle = col; c.lineWidth = Math.max(1, lw); c.stroke();
}
export function rrect(c: Ctx2, x: number, y: number, w: number, h: number, fill: string, stroke?: string, lw = 1, r = 12) {
  c.beginPath(); c.roundRect(x, y, w, h, r); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); }
}
export function txt(c: Ctx2, s: string, x: number, y: number, size: number, col: string, o: { bold?: boolean; italic?: boolean; align?: CanvasTextAlign; alpha?: number } = {}) {
  c.save(); c.globalAlpha = clamp(o.alpha ?? 1, 0, 1); c.font = `${o.italic ? 'italic ' : ''}${o.bold ? 'bold ' : ''}${size}px ${SERIF}`;
  c.fillStyle = col; c.textAlign = o.align ?? 'left'; c.textBaseline = 'alphabetic'; c.fillText(s, x, y); c.restore();
}
export function wrap(c: Ctx2, text: string, size: number, maxW: number, bold = false, italic = false): string[] {
  c.save(); c.font = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${size}px ${SERIF}`;
  const out: string[] = []; let cur = '';
  for (const w of text.split(' ')) { const t = (cur ? cur + ' ' : '') + w; if (c.measureText(t).width > maxW && cur) { out.push(cur); cur = w; } else cur = t; }
  if (cur) out.push(cur); c.restore(); return out;
}
export function glow(c: Ctx2, x: number, y: number, r: number, col: RGB, alpha: number) {
  if (alpha <= 0 || r <= 0) return;
  c.save(); c.globalAlpha = clamp(alpha, 0, 1);
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgbC(col, .62)); g.addColorStop(.45, rgbC(col, .30)); g.addColorStop(1, rgbC(col, 0));
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); c.restore();
}
export function sky(): Canvas {
  if (skyCv) return skyCv;
  const { cv, ctx } = makeCanvas(CW, CH); const c = ctx as Ctx2;
  const g = c.createLinearGradient(0, 0, 0, CH); g.addColorStop(0, rgb(4, 9, 24)); g.addColorStop(1, rgb(20, 34, 68));
  c.fillStyle = g; c.fillRect(0, 0, CW, CH); skyCv = cv; return cv;
}
export function blit(dst: Ctx2, src: Canvas, alpha: number) { if (alpha <= 0) return; dst.save(); dst.globalAlpha = clamp(alpha, 0, 1); dst.drawImage(src as unknown as CanvasImageSource, 0, 0); dst.restore(); }
export function vignette(c: Ctx2) {
  const g = c.createRadialGradient(CW / 2, CH / 2, 380, CW / 2, CH / 2, 760);
  g.addColorStop(0, 'rgba(3,6,14,0)'); g.addColorStop(1, 'rgba(3,6,14,.45)');
  c.fillStyle = g; c.fillRect(0, 0, CW, CH);
}
export function snowfall(c: Ctx2, t: number, alpha = 1, n = 42, y0 = 0, y1 = 560) {
  if (alpha <= 0) return;
  const spanY = Math.max(1, y1 - y0);
  for (let i = 0; i < n; i++) {
    const x = (((i * 173 + t * (26 + (i % 5) * 7) + Math.sin(t * .9 + i) * 8) % (CW + 30)) + CW + 30) % (CW + 30) - 15;
    const y = y0 + (((i * 97 + t * (34 + (i % 4) * 9)) % spanY) + spanY) % spanY;
    circle(c, x, y, Math.max(1, Math.trunc(1.4 + (i % 3) * .8)), `rgba(240,246,255,${.8 * alpha * (.6 + .4 * ((i * 37) % 10) / 9)})`);
  }
}
export function stars(c: Ctx2, t: number, alpha = 1) {
  STARS.forEach(([x, y, r, ph, sp], i) => {
    const k = .55 + .45 * Math.sin(t * (1.2 + sp) + ph), a = clamp(alpha * k, 0, 1) * .92; if (a <= .02) return;
    c.fillStyle = rgb(235, 240, 255, a); c.beginPath(); c.arc(x, y, Math.max(1, r * (.7 + .3 * k)), 0, TAU); c.fill();
    if (i % 17 === 0 && a > .16) {
      const L = r * 4.5;
      line(c, x - L, y, x + L, y, `rgba(255,252,235,${a})`, 1);
      line(c, x, y - L, x, y + L, `rgba(255,252,235,${a})`, 1);
    }
  });
}
export function caption(c: Ctx2, lines: string[], alpha: number, size = 22, y = 672, maxW = 1080) {
  if (alpha <= 0) return;
  const wrapped: string[] = []; for (const ln of lines) wrapped.push(...wrap(c, ln, size, maxW));
  const lh = Math.trunc(size * 1.38), bh = wrapped.length * lh + 24, top = Math.trunc(y - bh / 2);
  rrect(c, 76, top + 4, CW - 140, bh, 'rgba(2,4,10,.47)', undefined, 1, 14);
  rrect(c, 70, top, CW - 140, bh, rgb(4, 8, 20, .835), rgb(232, 190, 96, .65), 1, 14);
  line(c, 92, top + bh - 7, CW - 92, top + bh - 7, 'rgba(232,190,96,.35)', 1);
  for (const [cx, cy] of [[84, top + 14], [CW - 84, top + 14], [84, top + bh - 14], [CW - 84, top + bh - 14]] as Array<[number, number]>) {
    poly(c, [[cx, cy - 5], [cx + 5, cy], [cx, cy + 5], [cx - 5, cy]], `rgba(232,190,96,${.78 * alpha})`);
  }
  let yy = top + 10;
  for (const ln of wrapped) { txt(c, ln, CW / 2, yy + size - 2, size, rgb(248, 244, 232), { align: 'center', alpha }); yy += lh; }
}
function bubble(c: Ctx2, x: number, y: number, w: number, h: number, lines: string[], sub: string, tailX: number, tailDown: boolean, alpha: number) {
  if (alpha <= 0) return;
  c.save(); c.globalAlpha = clamp(alpha, 0, 1);
  rrect(c, x + 5, y + 6, w, h, 'rgba(10,8,6,.43)', undefined, 1, 16);
  rrect(c, x, y, w, h, 'rgba(247,241,226,.95)', 'rgb(110,80,44)', 3, 16);
  poly(c, tailDown ? [[tailX - 20, y + h - 2], [tailX + 20, y + h - 2], [tailX, y + h + 30]] : [[tailX - 20, y + 2], [tailX + 20, y + 2], [tailX, y - 30]], 'rgb(247,241,226)');
  if (tailDown) { line(c, tailX - 20, y + h - 2, tailX, y + h + 30, 'rgb(110,80,44)', 2); line(c, tailX, y + h + 30, tailX + 20, y + h - 2, 'rgb(110,80,44)', 2); }
  else { line(c, tailX - 20, y + 2, tailX, y - 30, 'rgb(110,80,44)', 2); line(c, tailX, y - 30, tailX + 20, y + 2, 'rgb(110,80,44)', 2); }
  let yy = y + 26;
  for (const ln of lines) { txt(c, ln, x + w / 2, yy, 19, rgb(56, 38, 30), { italic: true, align: 'center' }); yy += 25; }
  if (sub) txt(c, sub, x + w / 2, y + h - 12, 14, rgb(126, 86, 62), { align: 'center' }); c.restore();
}

// ------------------------------------------------------------------ Scene 1: Star over Bethlehem
function sceneNativity(dst: Ctx2, t: number, alpha: number) {
  if (alpha <= 0) return;
  const P = buf('p'), c = P.c, T = buf('tmp'), tc = T.c;
  c.drawImage(sky() as unknown as CanvasImageSource, 0, 0); stars(c, t, .9);
  const sx = 640, sy = 214, pulse = .86 + .14 * Math.sin(t * 2.1);
  for (const [rr, a] of [[190, .10], [130, .18], [78, .31]] as Array<[number, number]>) glow(c, sx, sy, rr * pulse, [255, 228, 140], a);
  for (let ang = 0; ang < 360; ang += 30) {
    const a = ang * Math.PI / 180, len = (ang % 60 === 0 ? 175 : 105) * pulse;
    line(c, sx, sy, sx + Math.cos(a) * len, sy + Math.sin(a) * len, 'rgb(255,232,150)', ang % 60 === 0 ? 2 : 1);
  }
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < 16; i++) { const a = i * TAU / 16 + t * .12, rr = (i % 2 === 0 ? 38 : 14) * pulse; pts.push([sx + Math.cos(a) * rr * 1.25, sy + Math.sin(a) * rr]); }
  poly(c, pts, 'rgb(255,247,205)', 'rgb(196,148,64)', 2); circle(c, sx, sy, 12 * pulse, 'rgb(255,255,240)');
  // silhouettes on tmp
  poly(tc, [[0, 520], [160, 475], [330, 505], [520, 460], [700, 492], [900, 452], [1100, 488], [1280, 455], [1280, 720], [0, 720]], 'rgb(12,20,44)');
  c.save(); c.strokeStyle = 'rgb(90,120,170)'; c.lineWidth = 2; c.beginPath();
  ([[0, 520], [160, 475], [330, 505], [520, 460], [700, 492], [900, 452], [1100, 488], [1280, 455]] as Array<[number, number]>).forEach(([px, py], ii) => ii ? c.lineTo(px, py) : c.moveTo(px, py)); c.stroke(); c.restore();
  poly(tc, [[0, 555], [230, 520], [430, 542], [640, 515], [860, 540], [1080, 512], [1280, 536], [1280, 720], [0, 720]], 'rgb(7,13,32)');
  c.save(); c.strokeStyle = 'rgb(66,92,138)'; c.lineWidth = 2; c.beginPath();
  ([[0, 555], [230, 520], [430, 542], [640, 515], [860, 540], [1080, 512], [1280, 536]] as Array<[number, number]>).forEach(([px, py], ii) => ii ? c.lineTo(px, py) : c.moveTo(px, py)); c.stroke(); c.restore();
  for (const [bx, bw, bh, br] of [[250, 30, 20, 12], [292, 22, 28, 10], [330, 46, 26, 16], [386, 26, 18, 10], [820, 34, 24, 12], [864, 28, 30, 12], [906, 42, 22, 14]]) {
    const by = 512 - (bx! - 250) * .045;
    c.fillStyle = 'rgb(18,26,48)'; c.fillRect(bx!, by - bh!, bw!, bh!);
    poly(tc, [[bx! - 3, by - bh!], [bx! + bw! / 2, by - bh! - br!], [bx! + bw! + 3, by - bh!]], 'rgb(15,22,44)');
    for (let k = 0; k < Math.max(1, bw! / 16); k++) { tc.fillStyle = rgb(255, 214, 120, .8); tc.fillRect(bx! + 7 + k * 12, by - bh! + 7, 4, 5); }
    line(tc, bx! - 3, by - bh!, bx! + bw! / 2, by - bh! - br!, 'rgb(150,175,215)', 2);
    for (let k = 0; k < 3; k++) {
      const ph2 = ((t * .3 + k * .33 + bx! * .01) % 1 + 1) % 1;
      circle(tc, bx! + bw! - 6 + Math.sin(t + k) * 3 + ph2 * 12, by - bh! - br! - 2 - ph2 * 24, Math.max(1, 3 + ph2 * 6), 'rgb(96,112,140)');
    }
  }
  const bx = 500, by = 600;
  tc.fillStyle = 'rgb(14,20,38)'; tc.fillRect(bx - 78, by - 74, 156, 74);
  poly(tc, [[bx - 96, by - 74], [bx, by - 128], [bx + 96, by - 74]], 'rgb(11,16,32)');
  line(tc, bx - 94, by - 76, bx, by - 126, 'rgb(170,195,225)', 3); line(tc, bx, by - 126, bx + 94, by - 76, 'rgb(170,195,225)', 3);
  for (const x of [-82, 82]) { tc.fillStyle = 'rgb(10,14,28)'; tc.fillRect(bx + x - 4, by - 74, 8, 74); }
  glow(tc, bx, by - 42, 92, [255, 210, 112], .55); tc.fillStyle = 'rgb(16,22,42)'; tc.fillRect(bx - 62, by - 56, 124, 56);
  rrect(tc, bx - 62, by - 56, 124, 56, '', 'rgb(60,80,110)', 2, 0);
  rrect(tc, bx - 26, by - 26, 52, 11, 'rgb(84,54,30)', undefined, 1, 3); line(tc, bx - 26, by - 15, bx + 26, by - 15, 'rgb(116,78,44)', 3);
  glow(tc, bx, by - 35, 34, [255, 236, 168], .9); ell(tc, bx - 15, by - 42, 30, 16, 'rgb(250,236,206)'); circle(tc, bx - 2, by - 38, 7, 'rgb(246,206,170)'); circle(tc, bx - 2, by - 39, 10, undefined, 'rgb(255,246,190)', 2);
  const figure = (px: number, py: number, sc: number, lean: number, col: string) => {
    poly(tc, [[px - 18 * sc, py], [px - 11 * sc, py - 62 * sc], [px + lean * 8, py - 88 * sc], [px + 16 * sc, py - 58 * sc], [px + 22 * sc, py]], col);
    line(tc, px - 15 * sc, py - 12 * sc, px - 8 * sc, py - 64 * sc, 'rgb(120,150,200)', 2);
    circle(tc, px + lean * 10, py - 98 * sc, 9 * sc, col); ell(tc, px + lean * 10 - 17 * sc, py - 94 * sc, 20 * sc, 28 * sc, col);
    ell(tc, px + lean * 10 - 14 * sc, py - 100 * sc, 16 * sc, 8 * sc, 'rgb(150,175,215)');
  };
  figure(bx - 58, by, 1, .4, 'rgb(18,26,48)'); figure(bx + 62, by, 1.06, -.4, 'rgb(14,20,40)');
  for (const fx of [980, 1012]) glow(tc, fx, 542, 16, [255, 170, 70], .4);
  const T2 = buf('tmp2').c; poly(T2, [[sx - 16, sy + 20], [sx + 16, sy + 20], [bx + 30, by - 22], [bx - 30, by - 22]], 'rgba(255,236,170,.10)'); tc.drawImage(T2.canvas, 0, 0);
  c.drawImage(T.cv as unknown as CanvasImageSource, 0, 0);
  snowfall(c, t, .8, 40, 0, 620);
  txt(c, 'AND THE WORD BECAME FLESH', CW / 2, 82, 19, 'rgb(255,226,144)', { bold: true, align: 'center', alpha: windowA(t, .35, 6.8, .55, .45) });
  txt(c, 'NICAEA  ·  A.D. 325', CW / 2, 150, 54, 'rgb(255,240,205)', { bold: true, align: 'center', alpha: windowA(t, .7, 6.8, .55, .45) });
  txt(c, 'The First Ecumenical Council', CW / 2, 180, 21, 'rgb(205,222,248)', { italic: true, align: 'center', alpha: windowA(t, 1.1, 6.8, .55, .45) });
  caption(c, ["Three centuries after Bethlehem's angels sang, the Church gathered at Nicaea to defend who Jesus is."], windowA(t, 1.55, 6.7, .5, .4), 22);
  blit(dst, P.cv, alpha);
}

// ------------------------------------------------------------------ Scene 2: Council of Nicaea
interface BishopOpt { mitre?: RGB; scale?: number; eye?: number; lean?: number; raised?: number; point?: boolean; beard?: boolean; t?: number; mouth?: number }
function bishop(c: Ctx2, x: number, y: number, robe: RGB, o: BishopOpt = {}) {
  const s = o.scale ?? 1, mitre = o.mitre ?? [212, 180, 100], w = 38 * s, h = 112 * s, lean = o.lean ?? 0;
  const pt = o.t ?? 0, mouth = o.mouth ?? 0, eye = o.eye ?? 0;
  const sway = pt ? Math.sin(pt * 1.8 + x * .05 - .6) * 1.6 * s : 0;
  const blink = pt ? (((pt + x * .02) % 4.3) + 4.3) % 4.3 < .13 : false;
  const rx = Math.trunc(x), ry = Math.trunc(y);
  const robeD = shade(robe, .45);
  const robePts: Array<[number, number]> = [[rx - w * .5, ry], [rx - w * .36 + lean * 8, ry - h * .72], [rx + lean * 12, ry - h], [rx + w * .36 + lean * 8, ry - h * .72], [rx + w * .5, ry]];
  poly(c, robePts, rgbC(robe), rgbC(robeD), Math.max(2, 3 * s));
  poly(c, [[rx - w * .36 + lean * 8, ry - h * .72], [rx + lean * 12, ry - h], [rx + lean * 6, ry - h * .45]], rgbC(mix(robe, [255, 255, 255], .18)));
  poly(c, [[rx + lean * 8 + w * .16, ry - h * .72], [rx + w * .5, ry], [rx + w * .13, ry], [rx + lean * 10, ry - h * .38]], rgbC(shade(robe, .72)));
  line(c, rx + lean * 8, ry - h * .76, rx + lean * 2, ry - h * .1, rgbC(robeD), Math.max(3, 5 * s));
  line(c, rx + lean * 8, ry - h * .76, rx + lean * 2, ry - h * .1, 'rgb(238,206,116)', 3);
  for (const [fr, jc] of [[.3, 'rgb(200,44,48)'], [.55, 'rgb(70,110,200)'], [.8, 'rgb(200,44,48)']] as Array<[number, string]>) {
    circle(c, lerp(rx + lean * 8, rx + lean * 2, fr), lerp(ry - h * .76, ry - h * .1, fr), Math.max(1, 1.9 * s), jc);
  }
  const hx = rx + Math.trunc(lean * 18), hy = ry - Math.trunc(h * 1.04);
  const skin: RGB = [228, 182, 140];
  circle(c, hx, hy, 13 * s, rgbC(skin), 'rgb(120,84,58)', Math.max(2, 2.5 * s));
  circle(c, hx - 12 * s, hy + 2 * s, Math.max(2, 3.5 * s), rgbC(shade(skin, .85)));
  poly(c, [[hx - 2 * s, hy - 2 * s], [hx + 3 * s, hy + 1 * s], [hx - 1 * s, hy + 5 * s]], rgbC(shade(skin, .82)));
  if (o.beard !== false) {
    const bpts: Array<[number, number]> = [[hx - 13 * s, hy + 4 * s], [hx + 13 * s, hy + 4 * s], [hx + 7 * s + sway, hy + 27 * s], [hx, hy + 32 * s + sway * .4], [hx - 7 * s + sway, hy + 27 * s]];
    poly(c, bpts, 'rgb(244,244,248)', 'rgb(150,142,130)', Math.max(1, 2 * s));
    for (const dx of [-7, 0, 7]) line(c, hx + dx * s, hy + 12 * s, hx + dx * s + sway * .7, hy + 24 * s, 'rgb(190,184,172)', Math.max(1, 1.6 * s));
  }
  c.beginPath(); c.arc(hx, hy, 14 * s, .15, Math.PI - .15); c.strokeStyle = 'rgb(230,230,236)'; c.lineWidth = Math.max(2, 4 * s); c.stroke();
  if (mouth > 0) {
    ell(c, hx - 4.5 * s, hy + 6 * s, 9 * s, 6.5 * s * mouth, 'rgb(80,28,28)');
    c.fillStyle = 'rgb(248,244,232)'; c.fillRect(hx - 3 * s, hy + 6.8 * s, 6 * s, Math.max(1, 2 * s));
  } else if (eye === 2) ell(c, hx - 3 * s, hy + 5.5 * s, 6 * s, 7 * s, 'rgb(80,28,28)');
  const brow = 'rgb(70,50,36)';
  if (eye === 2) for (const ex of [-5, 5]) line(c, hx + ex * s - 4 * s, hy - 11 * s, hx + ex * s + 4 * s, hy - 12 * s, brow, Math.max(2, 2 * s));
  else if (eye === 1 || o.point) {
    line(c, hx - 11 * s, hy - 11 * s, hx - 1 * s, hy - 8 * s, brow, Math.max(2, 2.2 * s));
    line(c, hx + 1 * s, hy - 8 * s, hx + 11 * s, hy - 11 * s, brow, Math.max(2, 2.2 * s));
  } else {
    line(c, hx - 11 * s, hy - 10 * s, hx - 1 * s, hy - 11 * s, brow, Math.max(2, 2 * s));
    line(c, hx + 1 * s, hy - 11 * s, hx + 11 * s, hy - 10 * s, brow, Math.max(2, 2 * s));
  }
  if (eye === 2) for (const ex of [-5, 5]) { circle(c, hx + ex * s, hy - 2 * s, 4.2 * s, 'rgb(255,255,255)'); circle(c, hx + ex * s, hy - 3 * s, 1.3 * s, 'rgb(20,20,26)'); }
  else if (eye === 1) {
    const po = o.point ? 1.6 * s : .8 * s;
    for (const ex of [-5, 5]) { circle(c, hx + ex * s, hy - 2 * s, 3 * s, 'rgb(255,255,255)'); circle(c, hx + ex * s + po, hy - 2 * s, 1.2 * s, 'rgb(20,20,26)'); }
  } else if (blink) for (const ex of [-5, 5]) line(c, hx + ex * s - 3 * s, hy - 2 * s, hx + ex * s + 3 * s, hy - 2 * s, 'rgb(40,30,28)', 2);
  else {
    const po = .8 * s * (x < 640 ? 1 : -1);
    for (const ex of [-5, 5]) { circle(c, hx + ex * s, hy - 2 * s, 2.6 * s, 'rgb(255,255,255)'); circle(c, hx + ex * s + po, hy - 2 * s, Math.max(1, 1.1 * s), 'rgb(20,20,26)'); }
  }
  const mp: Array<[number, number]> = [[hx - 14 * s, hy - 12 * s], [hx, hy - 43 * s], [hx + 14 * s, hy - 12 * s]];
  poly(c, mp, rgbC(mitre), 'rgb(248,238,210)', 2); poly(c, mp, undefined as unknown as string, 'rgb(90,70,30)', Math.max(2, 2.5 * s));
  line(c, hx, hy - 35 * s, hx, hy - 16 * s, 'rgb(200,44,48)', Math.max(2, 2.5 * s)); line(c, hx - 5 * s, hy - 28 * s, hx + 5 * s, hy - 28 * s, 'rgb(200,44,48)', Math.max(2, 2.5 * s));
  circle(c, hx, hy - 22 * s, Math.max(1, 1.9 * s), 'rgb(70,110,200)');
  for (const sd of [-1, 1]) {
    const lp: Array<[number, number]> = [[hx + sd * 13 * s, hy - 13 * s], [hx + sd * 8 * s, hy - 13 * s], [hx + sd * 9 * s + sway, hy + 11 * s], [hx + sd * 14 * s, hy + 10 * s]];
    poly(c, lp, rgbC(shade(mitre, .85)), 'rgb(90,70,30)', Math.max(1, 1.5 * s));
  }
  const ax = rx + Math.trunc(lean * 12), ay = ry - Math.trunc(h * .68), skinC = rgbC(skin);
  const sleeve = (sx: number, sy: number, ex: number, ey: number) => {
    line(c, sx, sy, ex, ey, rgbC(robeD), Math.max(5, 9 * s) + Math.max(2, 3 * s));
    line(c, sx, sy, ex, ey, rgbC(robe), Math.max(5, 9 * s));
    circle(c, ex, ey, Math.max(2, 6 * s), skinC, 'rgb(120,84,58)', Math.max(1, 1.5 * s));
  };
  if (o.point) {
    sleeve(ax + 16 * s, ay, ax + 42 * s, ay - 36 * s);
    line(c, ax + 42 * s, ay - 36 * s, ax + 52 * s, ay - 40 * s, skinC, Math.max(3, 5 * s));
    sleeve(ax - 18 * s, ay, ax - 30 * s, ay + 24 * s);
  } else if (o.raised) { sleeve(ax, ay, ax - 30 * s, ay - o.raised * 60 * s); sleeve(ax + 18 * s, ay, ax + 30 * s, ay + 24 * s); }
  else { sleeve(ax - 18 * s, ay, ax - 32 * s, ay + 24 * s); sleeve(ax + 18 * s, ay, ax + 30 * s, ay + 24 * s); }
}

function punchCloseup(c: Ctx2, t: number) {
  if (!(t >= 35.68 && t < 38.85)) return;
  const pop = ease(clamp((t - 35.68) / .22, 0, 1)) * ease(clamp((38.85 - t) / .5, 0, 1));
  if (pop <= .02) return;
  const R = Math.trunc(142 * (.72 + .28 * pop)), cx = 1005, cy = 282;
  circle(c, cx + 6, cy + 8, R + 8, 'rgba(0,0,0,.5)');
  c.save(); c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.clip();
  for (let i = 0; i < 24; i++) { const a = i * TAU / 24, r2 = R * (i % 2 === 0 ? 1.5 : 1.15); poly(c, [[cx, cy], [cx + Math.cos(a - .1) * r2, cy + Math.sin(a - .1) * r2], [cx + Math.cos(a + .1) * r2, cy + Math.sin(a + .1) * r2]], 'rgb(255,204,86)'); }
  circle(c, cx, cy, R, 'rgb(255,232,156)'); circle(c, cx, cy, R * .93, 'rgb(246,214,120)');
  // Arius close-up face
  const hx = cx + 34, hy = cy + 4;
  poly(c, [[hx - 36, hy + 26], [hx - 12, hy + 14], [hx + 26, hy + 18], [hx + 46, hy + 40], [hx + 30, hy + 92], [hx - 16, hy + 96], [hx - 42, hy + 66]], 'rgb(62,44,38)');
  ell(c, hx - 64, hy - 76, 128, 146, 'rgb(232,184,140)', 'rgb(52,34,22)', 4); ell(c, hx - 64, hy - 82, 128, 44, 'rgb(54,38,34)'); ell(c, hx - 58, hy - 68, 116, 66, 'rgb(232,184,140)');
  for (const [hx0, hy0] of [[-40, -48], [-14, -56], [16, -54], [40, -44]] as Array<[number, number]>) line(c, hx + hx0, hy + hy0, hx + hx0 + 14, hy + hy0 - 8, 'rgb(92,64,48)', 3);
  for (const [sx2, sy2] of [[-86, -34], [92, -22], [78, 44]] as Array<[number, number]>) {
    circle(c, hx + sx2, hy + sy2, 6, 'rgb(140,200,240)');
    poly(c, [[hx + sx2 - 4, hy + sy2 - 4], [hx + sx2 + 4, hy + sy2 - 4], [hx + sx2, hy + sy2 - 12]], 'rgb(140,200,240)');
  }
  line(c, hx - 8, hy - 43, hx + 28, hy - 53, 'rgb(54,36,28)', 5); line(c, hx + 42, hy - 52, hx + 66, hy - 40, 'rgb(54,36,28)', 5);
  for (const [ex, ey, rr] of [[hx + 14, hy - 28, 15], [hx + 50, hy - 25, 12]] as Array<[number, number, number]>) { circle(c, ex, ey, rr, 'rgb(255,255,255)'); circle(c, ex - 3, ey + 1, Math.max(2, rr / 4), 'rgb(34,26,24)'); circle(c, ex - 5, ey - 4, 2, 'rgb(255,255,255)'); }
  ell(c, hx + 4, hy + 34, 56, 38, 'rgb(80,28,28)'); ell(c, hx + 10, hy + 36, 42, 11, 'rgb(244,242,232)'); ell(c, hx + 20, hy + 55, 26, 12, 'rgb(196,78,78)');
  const nx = hx - 22, ny = hy - 2; ell(c, nx - 38, ny - 30, 72, 62, 'rgb(206,44,42)'); ell(c, nx - 32, ny - 26, 60, 48, 'rgb(240,70,62)'); ell(c, nx - 20, ny - 20, 20, 12, 'rgb(255,184,166)');
  { const shx = nx - 22, shy = ny - 22; poly(c, [[shx, shy - 9], [shx + 2, shy - 2], [shx + 9, shy], [shx + 2, shy + 2], [shx, shy + 9], [shx - 2, shy + 2], [shx - 9, shy], [shx - 2, shy - 2]], 'rgb(255,255,240)'); }
  // sleeve, fur, fist
  poly(c, [[cx - R - 30, cy - 66], [cx - 52, cy - 42], [cx - 52, cy + 60], [cx - R - 30, cy + 96]], 'rgb(176,42,48)');
  ell(c, cx - R * .56, cy - 76, 48, 150, 'rgb(250,248,242)', 'rgb(206,206,208)', 2);
  const fx = cx - 52, fy = cy - 2; ell(c, fx - 42, fy - 46, 108, 102, 'rgb(228,178,136)', 'rgb(120,80,50)', 3);
  for (const [kx, ky, kr] of [[fx - 18, fy - 28, 15], [fx + 8, fy - 33, 15], [fx + 30, fy - 24, 13]] as Array<[number, number, number]>) { circle(c, kx, ky, kr, 'rgb(238,194,154)'); c.beginPath(); c.arc(kx, ky, kr, .2, 2.8); c.strokeStyle = 'rgb(172,120,86)'; c.lineWidth = 2; c.stroke(); }
  ell(c, fx - 46, fy + 2, 40, 26, 'rgb(222,170,128)');
  // impact star
  const ix = nx - 22, iy = ny - 2, ip: Array<[number, number]> = [];
  for (let i = 0; i < 14; i++) { const a = i * TAU / 14 + .2, rr = i % 2 === 0 ? 30 : 12; ip.push([ix + Math.cos(a) * rr, iy + Math.sin(a) * rr]); }
  poly(c, ip, 'rgb(255,252,224)', 'rgb(255,190,70)', 2);
  c.restore();
  circle(c, cx, cy, R + 4, undefined, 'rgb(255,228,140)', 5); circle(c, cx, cy, R + 8, undefined, 'rgb(26,18,14)', 2);
  line(c, cx - R - 4, cy + R / 2, 860, 420, 'rgb(255,236,160)', 2);
  txt(c, 'THE PUNCH AT NICAEA', cx, cy + R + 32, 18, 'rgb(255,232,164)', { bold: true, align: 'center', alpha: pop });
  txt(c, 'POW!', cx - R * .55, cy - R * .96, 46, 'rgb(210,42,38)', { bold: true, align: 'center', alpha: pop });
}

function sceneCouncil(dst: Ctx2, t: number, alpha: number) {
  if (alpha <= 0) return;
  const P = buf('p'), c = P.c, T = buf('tmp'), tc = T.c;
  const g = c.createLinearGradient(0, 0, 0, CH); g.addColorStop(0, rgb(8, 14, 32)); g.addColorStop(.55, rgb(35, 28, 34)); g.addColorStop(1, rgb(54, 40, 34));
  c.fillStyle = g; c.fillRect(0, 0, CW, CH);
  for (let i = 0; i < 5; i++) {
    const ax = 190 + i * 225, aw = 170;
    c.fillStyle = 'rgb(44,34,38)'; c.fillRect(ax, 140, aw, 320);
    c.beginPath(); c.ellipse(ax + aw / 2, 240, aw / 2, 200, 0, Math.PI, TAU); c.strokeStyle = 'rgb(74,58,50)'; c.lineWidth = 6; c.stroke();
    c.fillStyle = 'rgb(22,18,30)'; c.fillRect(ax + 18, 170, aw - 36, 290);
    for (let k = 0; k < 3; k++) { const wx = ax + 48 + k * 54, wy = 195; rrect(c, wx, wy, 22, 84, 'rgb(60,80,122)', undefined, 1, 10); rrect(c, wx + 3, wy + 3, 16, 78, 'rgb(110,136,176)', undefined, 1, 8); }
  }
  for (const cx of [120, 350, 580, 700, 930, 1160]) {
    c.fillStyle = 'rgb(134,112,92)'; c.fillRect(cx - 16, 70, 32, 480); c.fillStyle = 'rgb(172,146,116)'; c.fillRect(cx - 12, 74, 9, 472);
    rrect(c, cx - 16, 70, 32, 480, '', 'rgb(52,40,32)', 2, 0);
    rrect(c, cx - 26, 54, 52, 22, 'rgb(86,70,62)', undefined, 1, 4); rrect(c, cx - 24, 538, 48, 20, 'rgb(86,70,62)', undefined, 1, 4);
  }
  poly(c, [[0, 558], [CW, 558], [CW, CH], [0, CH]], 'rgb(92,70,54)');
  for (let row = 0; row < 4; row++) {
    const yy = 568 + row * 40, off = row % 2 === 0 ? 0 : 48;
    for (let x = -96; x < CW + 96; x += 96) {
      const col = ((x / 96 + row) | 0) % 2 === 0 ? 'rgb(122,92,68)' : 'rgb(78,58,50)';
      poly(c, [[x + off, yy], [x + off + 44, yy + 20], [x + off, yy + 40], [x + off - 44, yy + 20]], col);
      poly(c, [[x + off, yy + 10], [x + off + 16, yy + 20], [x + off, yy + 30], [x + off - 16, yy + 20]], 'rgb(148,112,78)');
    }
  }
  for (let i = 0; i < 3; i++) { const sx = 240 + i * 365; tc.clearRect(0, 0, CW, CH); poly(tc, [[sx, 180], [sx + 80, 180], [sx + 260, 730], [sx - 60, 730]], 'rgba(255,226,160,.08)'); c.drawImage(T.cv as unknown as CanvasImageSource, 0, 0); tc.clearRect(0, 0, CW, CH); }
  // Chi-Rho banner
  const bx = 640, by = 242;
  poly(c, [[bx - 86, by - 120], [bx + 86, by - 120], [bx + 86, by + 52], [bx, by + 86], [bx - 86, by + 52]], 'rgb(110,26,38)', 'rgb(230,192,96)', 4);
  const chi = 'rgb(246,220,138)'; line(c, bx - 26, by - 84, bx + 28, by - 14, chi, 8); line(c, bx + 28, by - 84, bx - 26, by - 14, chi, 8); line(c, bx, by - 76, bx, by + 40, chi, 8);
  c.beginPath(); c.arc(bx + 2, by - 61, 21, -Math.PI / 2, Math.PI / 2); c.strokeStyle = chi; c.lineWidth = 8; c.stroke();
  for (let i = 0; i < 7; i++) poly(c, [[bx - 72 + i * 24, by + 52], [bx - 60 + i * 24, by + 52], [bx - 66 + i * 24, by + 68]], 'rgb(214,170,74)');
  // dais + Constantine
  rrect(c, 510, 420, 260, 55, 'rgb(70,52,44)', undefined, 1, 6); rrect(c, 520, 410, 240, 16, 'rgb(100,76,58)', undefined, 1, 5);
  const cx = 640, cy = 414;
  poly(c, [[cx - 54, cy], [cx - 40, cy - 106], [cx, cy - 140], [cx + 40, cy - 106], [cx + 54, cy]], 'rgb(92,44,124)');
  poly(c, [[cx - 40, cy - 104], [cx - 26, cy - 150], [cx, cy - 158], [cx + 26, cy - 150], [cx + 40, cy - 104]], 'rgb(212,170,80)', 'rgb(240,214,130)', 4);
  line(c, cx, cy - 140, cx, cy - 20, 'rgb(240,214,130)', 4); circle(c, cx, cy - 138, 15, 'rgb(222,174,132)', 'rgb(120,84,58)', 2);
  const po = ((t >= 17.35 && t < 22.6) || (t >= 27.55 && t < 32.65)) ? -2 : (((t >= 11.65 && t < 16.25) || (t >= 22.95 && t < 27.35)) ? 2 : 0);
  for (const ex of [-5, 5]) { circle(c, cx + ex + po, cy - 140, 2, 'rgb(30,24,20)'); line(c, cx + ex - 4, cy - 146, cx + ex + 4, cy - 147, 'rgb(70,50,36)', 2); }
  for (const [jx, jc] of [[-12, 'rgb(200,44,48)'], [0, 'rgb(70,110,200)'], [12, 'rgb(200,44,48)']] as Array<[number, string]>) circle(c, cx + jx, cy - 152, 3, jc);
  poly(c, [[cx - 12, cy - 132], [cx + 12, cy - 132], [cx + 5, cy - 106], [cx, cy - 102], [cx - 5, cy - 106]], 'rgb(236,232,220)');
  poly(c, [[cx - 17, cy - 150], [cx, cy - 172], [cx + 17, cy - 150]], 'rgb(235,196,78)'); glow(c, cx, cy - 148, 40, [255, 222, 140], .22);
  // bishops
  const robes: RGB[] = [[82, 64, 118], [118, 74, 54], [54, 94, 78], [94, 86, 132], [130, 100, 48], [60, 78, 118], [104, 62, 92], [70, 100, 94], [110, 86, 60]];
  const seats: Array<[number, number]> = [[150, 520], [215, 520], [280, 512], [350, 512], [960, 520], [1025, 520], [1090, 512], [1155, 512], [900, 512]];
  const shock = t >= 35.58 && t <= 41.4;
  seats.forEach(([sx, sy], i) => bishop(c, sx + (shock ? Math.sin(t * 13 + i) * 4 : 0), sy, robes[i]!, { scale: .82, eye: shock && i % 2 === 0 ? 2 : (shock ? 1 : 0), raised: shock && i % 2 === 0 ? .1 : 0, t }));
  // Arius
  let ax = 820, ay = 588;
  if (t >= 35.74) { const k = ease(clamp((t - 35.74) / .9, 0, 1)); ax += Math.trunc(108 * k); ay += Math.trunc(42 * k); }
  const tilt = ease(clamp((t - 35.62) / .38, 0, 1));
  poly(c, [[ax - 26, ay], [ax - 18, ay - 136], [ax, ay - 160], [ax + 18, ay - 136], [ax + 26, ay]], 'rgb(54,76,72)', rgbC(shade([54, 76, 72], .45)), 3);
  poly(c, [[ax - 9, ay - 154], [ax + 9, ay - 154], [ax + 5, ay - 80], [ax, ay - 62], [ax - 5, ay - 80]], 'rgb(150,44,48)');
  const hx = ax + Math.trunc(26 * tilt), hy = ay - 176 - Math.trunc(9 * tilt);
  circle(c, hx, hy, 16, 'rgb(224,176,132)', 'rgb(110,76,52)', 2); c.beginPath(); c.arc(hx, hy, 16, .2, Math.PI - .2); c.strokeStyle = 'rgb(48,34,30)'; c.lineWidth = 5; c.stroke();
  poly(c, [[hx - 10, hy + 6], [hx + 10, hy + 6], [hx + 4, hy + 34], [hx - 4, hy + 34]], 'rgb(48,34,30)');
  line(c, hx - 5, hy + 12, hx - 2, hy + 28, 'rgb(92,74,62)', 2); line(c, hx + 4, hy + 12, hx + 2, hy + 28, 'rgb(92,74,62)', 2);
  if (tilt > .2) {
    for (const ex of [-6, 6]) { circle(c, hx + ex, hy - 4, 4, 'rgb(255,255,255)'); circle(c, hx + ex - 2, hy - 5, 1.5, 'rgb(24,20,22)'); }
    line(c, hx - 10, hy - 12, hx - 2, hy - 13, 'rgb(48,34,30)', 2); line(c, hx + 2, hy - 13, hx + 10, hy - 12, 'rgb(48,34,30)', 2);
    ell(c, hx - 7, hy + 9, 14, 8, 'rgb(80,28,28)'); c.fillStyle = 'rgb(244,242,232)'; c.fillRect(hx - 5, hy + 10, 10, 3);
  } else {
    const speakA = (t >= 11.65 && t < 16.25) || (t >= 22.95 && t < 27.25);
    for (const ex of [-6, 6]) line(c, hx + ex - 4, hy - 5, hx + ex + 4, hy - 3, 'rgb(40,28,26)', 2);
    line(c, hx - 11, hy - 11, hx - 2, hy - 8, 'rgb(48,34,30)', 3); line(c, hx + 2, hy - 8, hx + 11, hy - 11, 'rgb(48,34,30)', 3);
    if (speakA) { ell(c, hx - 6, hy + 9, 12, 9, 'rgb(80,28,28)'); c.fillStyle = 'rgb(244,242,232)'; c.fillRect(hx - 4, hy + 10, 8, 3); }
    else line(c, hx - 5, hy + 13, hx + 7, hy + 14, 'rgb(108,56,50)', 2);
  }
  if (t >= 35.62) { const nr = 5 + 10 * ease(clamp((t - 35.62) / .45, 0, 1)); circle(c, hx - 12, hy - 1, nr, 'rgb(238,48,46)'); circle(c, hx - 14, hy - 4, Math.max(2, nr * .32), 'rgb(255,170,156)'); }
  else circle(c, hx - 6, hy - 2, 3, 'rgb(214,150,112)');
  if (t < 35.62) {
    line(c, ax - 14, ay - 118, ax - 44, ay - 146 - 7 * Math.sin(t * 2.4), 'rgb(54,76,72)', 8); line(c, ax + 14, ay - 118, ax + 44, ay - 150, 'rgb(54,76,72)', 8); circle(c, ax + 47, ay - 152, 6, 'rgb(226,178,136)');
    rrect(c, ax + 36, ay - 158, 22, 28, 'rgb(238,222,182)', undefined, 1, 2); line(c, ax + 36, ay - 144, ax + 58, ay - 144, 'rgb(128,90,52)', 2);
  } else {
    line(c, ax - 12, ay - 118, ax - 48, ay - 158, 'rgb(54,76,72)', 8); line(c, ax + 12, ay - 116, ax + 52, ay - 148, 'rgb(54,76,72)', 8);
    circle(c, ax - 50, ay - 160, 6, 'rgb(226,178,136)'); circle(c, ax + 54, ay - 150, 6, 'rgb(226,178,136)'); rrect(c, 930, 654, 40, 11, 'rgb(238,222,182)', undefined, 1, 2);
    circle(c, 930, 659, 6, undefined, 'rgb(150,120,80)', 2); circle(c, 970, 659, 6, undefined, 'rgb(150,120,80)', 2);
    line(c, 942, 656, 958, 663, 'rgb(180,44,48)', 3);
  }
  if (t < 16.45) txt(c, 'ARIUS OF ALEXANDRIA', ax, Math.min(ay + 14, 596) + 14, 17, 'rgb(255,214,204)', { bold: true, align: 'center' });
  if (t >= 35.74) for (let i = 0; i < 3; i++) { const a = t * 4.4 + i * TAU / 3; circle(c, ax + 6 + Math.cos(a) * 30, hy - 36 + Math.sin(a) * 10, 4, 'rgb(255,232,120)'); }
  // Nicholas
  const speaking = (t >= 17.35 && t < 22.55) || (t >= 27.55 && t < 32.55);
  let nx = 276, ny = 566;
  if (t < 16.5) bishop(c, 276, 566, [178, 42, 46], { mitre: [232, 196, 92], scale: 1.05, t });
  else {
    let bob = 0, punch = 0, recoil = 0;
    if (t < 33) {
      const rise = ease(clamp((t - 16.5) / .9, 0, 1)), stride = ease(clamp((t - 16.5) / 2.1, 0, 1));
      nx = lerp(276, 560, stride); ny = lerp(566, 592, rise) - Math.sin(stride * Math.PI * 2) * 3;
    } else {
      const stride = ease(clamp((t - 33) / 2.35, 0, 1)); nx = lerp(560, 688, stride); ny = 592 - Math.sin(stride * Math.PI * 2) * 4;
      bob = t >= 33 && t < 35.62 ? Math.sin(t * 10) * 3 * stride : 0;
      punch = ease(clamp((t - 35.6) / .26, 0, 1)); recoil = ease(clamp((t - 36.05) / .8, 0, 1)); nx -= recoil * 14;
    }
    bishop(c, nx, ny + bob, [178, 42, 46], { mitre: [232, 196, 92], scale: 1.05, point: t < 35.58 && speaking, eye: t >= 35.58 ? 1 : 0, lean: speaking ? .08 : 0, t, mouth: speaking ? 1 : 0 });
    line(c, nx - 21, ny - 56 + bob, nx + 6, ny - 30 + bob, 'rgb(250,248,244)', 7); line(c, nx - 18, ny - 26 + bob, nx + 22, ny - 4 + bob, 'rgb(250,248,244)', 7);
    for (const [fx2, fy2] of [[-14, -46], [-4, -36], [6, -26]] as Array<[number, number]>) line(c, nx + fx2, ny + fy2 + bob - 4, nx + fx2 + 5, ny + fy2 + bob + 3, 'rgb(200,196,190)', 2);
    if (t >= 35.58) {
      const px0 = nx + 20, py0 = ny - 86 + bob, tx = lerp(nx + 52, 788, punch) - recoil * 20, ty = lerp(ny - 96, 407, punch);
      line(c, px0, py0, tx, ty, 'rgb(178,42,46)', 14); circle(c, tx, ty, 11, 'rgb(244,244,248)'); circle(c, tx + 7, ty - 1, 12, 'rgb(232,184,142)');
      c.beginPath(); c.arc(tx + 7, ty - 1, 9, -.6, .9); c.strokeStyle = 'rgb(172,120,86)'; c.lineWidth = 2; c.stroke();
    }
  }
  glow(c, nx, ny - 86, 54, [255, 230, 160], .14);
  if (t < 16.45) txt(c, 'ST. NICHOLAS  ·  BISHOP OF MYRA', nx, Math.min(ny + 30, 598) + 16, 17, 'rgb(255,230,176)', { bold: true, align: 'center' });
  // impact burst
  if (t >= 35.55 && t < 37.9) {
    const k = 1 - clamp((t - 35.55) / 2.35, 0, 1), ix = 796, iy = 401;
    glow(c, ix, iy, 124 * k + 38, [255, 240, 180], .6 * k);
    const st: Array<[number, number]> = [];
    for (let i = 0; i < 16; i++) { const a = i * TAU / 16 + .15, rr = (i % 2 === 0 ? 78 : 28) * (.75 + .25 * k); st.push([ix + Math.cos(a) * rr, iy + Math.sin(a) * rr * .8]); }
    poly(c, st, 'rgb(255,210,86)', 'rgb(255,250,220)', 3);
    txt(c, 'POW!', ix, iy - 2, 42, 'rgb(198,38,38)', { bold: true, align: 'center', alpha: clamp(k * 1.8, 0, 1) });
    for (let i = 0; i < 5; i++) { const a = -2.6 + i * .28, r1 = 88 + 12 * k, r2 = 136 + 22 * k + i * 5; line(c, ix + Math.cos(a) * r1, iy + Math.sin(a) * r1 * .8, ix + Math.cos(a) * r2, iy + Math.sin(a) * r2 * .8, 'rgb(255,240,196)', 4); }
  }
  punchCloseup(c, t);
  // argument bubbles (slow, one speaker at a time)
  if (t >= 11.65 && t < 16.25) bubble(c, 872, 258, 344, 78, ['“There was a time when He was not.”'], '— Arius of Alexandria', 980, true, windowA(t, 11.65, 16.25, .4, .3));
  else if (t >= 17.35 && t < 22.6) bubble(c, 48, 258, 430, 84, ['“Blasphemy! He is begotten, not made —', 'true God from true God!”'], '— Bishop Nicholas of Myra', 480, true, windowA(t, 17.35, 22.6, .4, .3));
  else if (t >= 22.95 && t < 27.25) bubble(c, 858, 258, 360, 78, ['“The Father alone is God.', 'The Son is a creature.”'], '— Arius of Alexandria', 980, true, windowA(t, 22.95, 27.25, .35, .3));
  else if (t >= 27.55 && t < 32.55) bubble(c, 48, 258, 444, 84, ['“You dishonour the Lord of Christmas!', 'He is begotten, not made — true God!”'], '— Bishop Nicholas of Myra', 520, true, windowA(t, 27.55, 32.55, .4, .3));
  if (t >= 7.35 && t < 11.55) caption(c, ['A.D. 325 — the First Council of Nicaea gathers to defend the truth about Jesus Christ.'], windowA(t, 7.35, 11.55, .4, .3));
  else if (t >= 11.75 && t < 16.25) caption(c, ['Arius, a priest from Alexandria, denies that the Son is eternal and one with the Father.'], windowA(t, 11.75, 16.25, .35, .3));
  else if (t >= 17.15 && t < 22.6) caption(c, ['Bishop Nicholas of Myra — remembered at Christmas as Saint Nicholas — cannot stay silent.'], windowA(t, 17.15, 22.6, .35, .3));
  else if (t >= 22.9 && t < 27.35) caption(c, ['Arius insists that the Son is created; Nicholas will not let it stand.'], windowA(t, 22.9, 27.35, .35, .3));
  else if (t >= 27.55 && t < 32.65) caption(c, ['Nicholas defends the eternal divinity of Jesus Christ against Arius.'], windowA(t, 27.55, 32.65, .35, .3));
  else if (t >= 33.15 && t < 35.55) caption(c, ['Nicholas crosses the council floor toward Arius.'], windowA(t, 33.15, 35.55, .3, .25));
  else if (t >= 35.65 && t < 41.35) caption(c, ['As the old Christmas tradition tells it, Nicholas strikes Arius in the nose for his blasphemy against the Son of God.'], windowA(t, 35.65, 41.35, .3, .35));
  else if (t >= 41.5 && t < 45.85) caption(c, ['The council gasps. Arius reels back, nose bright red; Nicholas stands firm for Christ.'], windowA(t, 41.5, 45.85, .35, .35));
  blit(dst, P.cv, alpha);
}

// ------------------------------------------------------------------ Scene 3: Creed
function sceneCreed(dst: Ctx2, t: number, alpha: number) {
  if (alpha <= 0) return;
  const P = buf('p'), c = P.c, T = buf('tmp'), tc = T.c;
  const g = c.createLinearGradient(0, 0, 0, CH); g.addColorStop(0, rgb(6, 10, 26)); g.addColorStop(1, rgb(26, 28, 52)); c.fillStyle = g; c.fillRect(0, 0, CW, CH);
  stars(c, t, .55);
  const cx = 640, cy = 262;
  tc.clearRect(0, 0, CW, CH);
  for (let i = 0; i < 24; i++) { const a = i * TAU / 24 + t * .04, r2 = 170 + (i % 2) * 46 + 10 * Math.sin(t * 2 + i); line(tc, cx, cy, cx + Math.cos(a) * r2 * 1.5, cy + Math.sin(a) * r2 * .9, 'rgba(255,224,140,.23)', i % 2 === 0 ? 4 : 2); }
  c.drawImage(T.cv as unknown as CanvasImageSource, 0, 0); tc.clearRect(0, 0, CW, CH);
  glow(c, cx, cy, 150, [255, 226, 140], .55);
  const chi = 'rgb(255,238,176)'; line(c, cx - 46, cy - 66, cx + 50, cy + 44, chi, 11); line(c, cx + 50, cy - 66, cx - 46, cy + 44, chi, 11); line(c, cx, cy - 58, cx, cy + 76, chi, 11);
  c.beginPath(); c.arc(cx + 3, cy - 35, 32, -Math.PI / 2, Math.PI / 2); c.strokeStyle = chi; c.lineWidth = 11; c.stroke();
  line(c, cx, 64, cx, 486, 'rgb(255,234,176)', 4); line(c, cx - 92, 206, cx + 92, 206, 'rgb(255,234,176)', 4); glow(c, cx, 206, 48, [255, 240, 180], .55);
  const px = 300, py = 366, pw = 680, ph = 246;
  rrect(c, px, py, pw, ph, 'rgb(244,234,208)', 'rgb(110,80,40)', 5, 12); rrect(c, px + 8, py + 8, pw - 16, ph - 16, undefined as unknown as string, 'rgb(204,168,102)', 1, 8);
  for (const ry of [py - 16, py + ph - 4]) {
    rrect(c, px - 14, ry, pw + 28, 18, 'rgb(140,100,52)', 'rgb(52,36,18)', 2, 9);
    for (const fx of [px - 14, px + pw + 14]) { circle(c, fx, ry + 9, 8, 'rgb(200,160,80)', 'rgb(52,36,18)', 2); }
  }
  for (const [cx0, flip] of [[px, 1], [px + pw, -1]] as Array<[number, number]>) {
    poly(c, [[cx0, py + ph], [cx0 + flip * 34, py + ph], [cx0, py + ph - 26]], 'rgb(220,200,160)', 'rgb(110,80,40)', 2);
  }
  circle(c, px + pw - 54, py + ph - 42, 14, 'rgb(180,50,44)', 'rgb(90,26,24)', 2);
  line(c, px + pw - 60, py + ph - 48, px + pw - 48, py + ph - 36, 'rgb(248,220,196)', 3);
  line(c, px + pw - 48, py + ph - 48, px + pw - 60, py + ph - 36, 'rgb(248,220,196)', 3);
  for (let i = 0; i < 18; i++) circle(c, 200 + ((i * 197 + t * 18) % 880), 120 + ((i * 131 + t * 11) % 380), 1, 'rgb(200,180,120)');
  txt(c, 'THE NICENE CREED  ·  A.D. 325', cx, py + 33, 20, 'rgb(136,38,38)', { bold: true, align: 'center', alpha: windowA(t, 45.95, 55.4, .45, .35) });
  const lines = ['We believe in one Lord Jesus Christ,', 'the only Son of God,', 'begotten, not made,', 'of one being with the Father.'];
  lines.forEach((ln, i) => txt(c, ln, cx, py + 76 + i * 35, 25, 'rgb(44,30,24)', { italic: i > 0, align: 'center', alpha: windowA(t, 46.5 + i * .85, 55.4, .4, .35) }));
  txt(c, '“And the Word became flesh and dwelt among us.”  — John 1:14', cx, 330, 21, 'rgb(255,236,176)', { italic: true, align: 'center', alpha: windowA(t, 50.35, 55.4, .5, .35) });
  caption(c, ['The Council confesses Jesus Christ: true God from true God, fully God and fully man, born for us at Christmas.'], windowA(t, 47.6, 55.3, .45, .4));
  blit(dst, P.cv, alpha);
}

// ------------------------------------------------------------------ Scene 4: Martin Luther quote
function sceneQuote(dst: Ctx2, t: number, alpha: number) {
  if (alpha <= 0) return;
  const P = buf('p'), c = P.c;
  c.drawImage(sky() as unknown as CanvasImageSource, 0, 0); stars(c, t, .5); glow(c, 640, 220, 250, [255, 226, 150], .22);
  const px = 150, py = 74, pw = 980, ph = 594;
  rrect(c, px - 3, py - 3, pw + 6, ph + 6, 'rgb(90,64,32)', undefined, 1, 20);
  ell(c, px + 6, py + 8, pw, ph, 'rgb(226,214,190)');
  rrect(c, px, py, pw, ph, 'rgb(243,233,206)', 'rgb(178,132,62)', 5, 18); rrect(c, px + 14, py + 14, pw - 28, ph - 28, undefined as unknown as string, 'rgb(208,170,100)', 2, 12);
  line(c, px + 18, py + 18, px + pw - 18, py + 18, 'rgb(255,246,220)', 2); line(c, px + pw - 18, py + 18, px + pw - 18, py + 34, 'rgb(255,246,220)', 2);
  for (const [sx, sy, dx, dy] of [[px + 38, py + 38, 1, 1], [px + pw - 38, py + 38, -1, 1], [px + 38, py + ph - 38, 1, -1], [px + pw - 38, py + ph - 38, -1, -1]] as Array<[number, number, number, number]>) {
    c.beginPath(); c.arc(sx - 26 * dx, sy - 26 * dy, 26, 0, Math.PI / 2); c.strokeStyle = 'rgb(186,142,70)'; c.lineWidth = 3; c.stroke();
    for (let k = 0; k < 3; k++) { const ang = Math.atan2(dy, dx) + (k - 1) * .62, lx = sx + Math.cos(ang) * 30 * dx, ly = sy + Math.sin(ang) * 30 * dy; line(c, sx, sy, lx, ly, 'rgb(44,112,66)', 4); ell(c, lx - 8, ly - 5, 16, 10, 'rgb(54,132,76)'); circle(c, lx, ly, 4, 'rgb(196,40,44)'); circle(c, lx - 1, ly - 1, 1, 'rgb(255,210,200)'); }
  }
  glow(c, 640, 98, 52, [255, 226, 140], .55);
  const sp: Array<[number, number]> = []; for (let i = 0; i < 16; i++) { const a = i * TAU / 16 - Math.PI / 2, rr = i % 2 === 0 ? 28 : 11; sp.push([640 + Math.cos(a) * rr, 98 + Math.sin(a) * rr]); }
  poly(c, sp, 'rgb(238,192,82)', 'rgb(120,88,30)', 2);
  txt(c, 'CHRISTMAS IS ABOUT JESUS CHRIST', 640, 152, 18, 'rgb(142,44,42)', { bold: true, align: 'center', alpha: windowA(t, 55.8, 68.0, .45, .35) });
  const quote = ['For in Christ all is ours;', 'His birth is our birth,', 'His life is our life,', 'His death is our death;', 'His resurrection is our resurrection.'];
  quote[3] = 'His death is our death,';
  quote.forEach((ln, i) => {
    const a = ease(clamp((t - (56.65 + i * 1.35)) / .75, 0, 1)), yy = 222 + i * 52 + (1 - a) * 10;
    txt(c, ln, 642, yy + 2, i === 0 ? 39 : 36, 'rgb(176,156,120)', { bold: i === 0, italic: i > 0, align: 'center', alpha: a * .55 });
    txt(c, ln, 640, yy, i === 0 ? 39 : 36, 'rgb(54,34,24)', { bold: i === 0, italic: i > 0, align: 'center', alpha: a });
  });
  line(c, 480, 484, 800, 484, 'rgb(178,132,62)', 2);
  txt(c, '—  Martin Luther  —', 640, 520, 27, 'rgb(126,36,36)', { bold: true, align: 'center', alpha: ease(clamp((t - 63.35) / .7, 0, 1)) });
  txt(c, 'Merry Christmas  ·  Christ is born!', 640, 586, 23, 'rgb(40,92,62)', { italic: true, align: 'center', alpha: ease(clamp((t - 64.9) / .8, 0, 1)) });
  txt(c, 'Glory to God in the highest  ·  Luke 2:14', 640, 618, 17, 'rgb(120,96,64)', { align: 'center', alpha: ease(clamp((t - 65.9) / .8, 0, 1)) });
  blit(dst, P.cv, alpha);
}

// ------------------------------------------------------------------ Scene 5: the true gift (gifts ≠ the Gift)
function sceneGiftsNot(dst: Ctx2, t: number, alpha: number) {
  if (alpha <= 0) return;
  const P = buf('p'), c = P.c, g = c.createLinearGradient(0, 0, 0, CH);
  g.addColorStop(0, rgb(8, 12, 26)); g.addColorStop(1, rgb(38, 24, 16)); c.fillStyle = g; c.fillRect(0, 0, CW, CH);
  glow(c, 640, 200, 280, [255, 220, 140], .18 + .1 * Math.sin(t * 1.5));
  c.fillStyle = 'rgb(44,28,18)'; c.fillRect(0, 500, CW, 220);
  rrect(c, 120, 456, 1040, 26, 'rgb(78,50,28)', undefined, 1, 8); rrect(c, 124, 458, 1032, 5, 'rgb(150,104,58)', undefined, 1, 4);
  // pirate chest
  const cx = 250, cy = 360;
  poly(c, [[cx - 108, cy + 12], [cx - 84, cy - 54], [cx + 84, cy - 54], [cx + 108, cy + 12]], 'rgb(50,32,18)');
  poly(c, [[cx - 100, cy + 4], [cx - 78, cy - 46], [cx + 78, cy - 46], [cx + 100, cy + 4]], 'rgb(112,72,36)');
  poly(c, [[cx - 108, cy + 12], [cx - 84, cy - 54], [cx + 84, cy - 54], [cx + 108, cy + 12]], undefined as unknown as string, 'rgb(28,18,10)', 3);
  for (const [kx, ky] of [[-106, 8], [98, 8], [-106, 104], [98, 104]] as Array<[number, number]>) rrect(c, cx + kx, cy + ky, 12, 10, '', 'rgb(214,170,74)', 2, 0);
  for (const bx of [-70, 0, 70]) rrect(c, cx + bx - 7, cy - 48, 14, 62, 'rgb(214,170,74)', undefined, 1, 3);
  rrect(c, cx - 110, cy + 6, 220, 104, 'rgb(118,76,38)', 'rgb(214,170,74)', 3, 8);
  circle(c, cx, cy + 62, 25, 'rgb(245,205,96)', 'rgb(150,106,40)', 3);
  // small skull
  circle(c, cx, cy + 56, 11, 'rgb(250,236,190)'); c.fillStyle = 'rgb(250,236,190)'; c.fillRect(cx - 5, cy + 61, 10, 8);
  circle(c, cx - 4, cy + 55, 2.5, 'rgb(25,25,30)'); circle(c, cx + 4, cy + 55, 2.5, 'rgb(25,25,30)'); poly(c, [[cx, cy + 61], [cx - 2, cy + 65], [cx + 2, cy + 65]], 'rgb(25,25,30)');
  const rng = new Rng(5);
  for (let k = 0; k < 28; k++) {
    const ox = rng.uniform(-96, 96), oy = cy - 48 - rng.uniform(0, 26) * (1 - Math.abs(ox) / 130);
    ell(c, cx + ox - 12, oy - 6, 24, 13, 'rgb(250,206,74)'); ell(c, cx + ox - 8, oy - 4, 10, 5, 'rgb(255,232,140)');
  }
  for (let k = 0; k < 18; k++) { const ox = cx + rng.uniform(70, 180), oy = 452 - rng.uniform(0, 10); ell(c, ox - 12, oy - 5, 24, 11, 'rgb(238,192,70)'); ell(c, ox - 8, oy - 3, 10, 4, 'rgb(255,228,130)'); }
  // wrapped presents
  const box = (x: number, y: number, w: number, h: number, col: RGB, rib: RGB) => {
    rrect(c, x + 4, y + 5, w, h, rgbC(shade(col, .7)), undefined, 1, 7); rrect(c, x, y, w, h, rgbC(col), rgbC(shade(col, .5)), 3, 7);
    c.fillStyle = rgbC(rib); c.fillRect(x + w * .42, y, w * .16, h); c.fillRect(x, y + h * .38, w, h * .16);
    rrect(c, x + w * .42, y, w * .16, h, '', rgbC(shade(rib, .72)), 1, 0);
    ell(c, x + w * .18, y - 12, w * .26, 18, rgbC(rib), rgbC(shade(rib, .62)), 2);
    ell(c, x + w * .56, y - 12, w * .26, 18, rgbC(rib), rgbC(shade(rib, .62)), 2);
    circle(c, x + w * .5, y - 4, 6, rgbC(shade(rib, .85)), rgbC(shade(rib, .55)), 2);
    line(c, x + 5, y + 5, x + w * .45, y + 5, rgbC(mix(col, [255, 255, 255], .35)), 2);
  };
  box(430, 380, 96, 74, [186, 44, 48], [250, 214, 110]); box(540, 396, 82, 58, [44, 128, 84], [248, 238, 218]);
  box(646, 368, 106, 86, [92, 64, 158], [250, 214, 110]); box(478, 324, 70, 54, [212, 156, 54], [196, 44, 48]);
  // gold stack
  const gx = 840;
  for (let k = 0; k < 5; k++) { ell(c, gx - 38, 456 - k * 13, 76, 22, 'rgb(182,132,42)'); ell(c, gx - 38, 450 - k * 13, 76, 22, 'rgb(250,206,78)', 'rgb(155,118,40)', 2); ell(c, gx - 24, 455 - k * 13, 32, 9, 'rgb(255,234,140)'); }
  circle(c, gx, 370, 30, 'rgb(250,208,80)', 'rgb(196,146,46)', 3); circle(c, gx - 8, 362, 10, 'rgb(255,234,150)');
  // frankincense censer + smoke
  const fx = 990;
  poly(c, [[fx - 38, 430], [fx + 38, 430], [fx + 24, 462], [fx - 24, 462]], 'rgb(156,110,50)', 'rgb(52,36,18)', 3);
  for (const lx of [-20, 0, 20]) line(c, fx + lx, 458, fx + lx + (lx / 20) * 8, 480, 'rgb(90,64,34)', 3);
  ell(c, fx - 44, 414, 88, 24, 'rgb(224,182,92)'); ell(c, fx - 34, 418, 52, 9, 'rgb(250,224,146)'); circle(c, fx, 408, 8, 'rgb(232,190,96)');
  for (let k = 0; k < 3; k++) { const pts: Array<[number, number]> = []; for (let j = 0; j < 6; j++) pts.push([fx - 14 + k * 14 + Math.sin(t * 1.6 + k + j * .7) * (4 + j * 2.5), 402 - j * 24]); c.beginPath(); pts.forEach((p, ii) => ii ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.strokeStyle = 'rgb(238,232,222)'; c.lineWidth = 2; c.stroke(); }
  // myrrh jar
  const mx = 1120;
  ell(c, mx - 32, 392, 64, 78, 'rgb(50,38,82)', 'rgb(26,20,48)', 3);
  c.fillStyle = 'rgb(212,170,86)'; c.fillRect(mx - 30, 404, 60, 6);
  ell(c, mx - 24, 398, 34, 60, 'rgb(92,72,146)'); rrect(c, mx - 18, 370, 36, 26, 'rgb(64,48,106)', undefined, 1, 5);
  ell(c, mx - 22, 364, 44, 14, 'rgb(212,170,86)'); circle(c, mx, 356, 8, 'rgb(238,200,110)');
  for (const [sx2, sy2, ph] of [[268, 322, 0], [566, 352, 2], [844, 356, 4], [1086, 392, 1.2]] as Array<[number, number, number]>) {
    const ll = 5 + 4 * Math.sin(t * 2.5 + ph);
    if (ll > 3) { line(c, sx2 - ll, sy2, sx2 + ll, sy2, 'rgb(255,244,190)', 2); line(c, sx2, sy2 - ll, sx2, sy2 + ll, 'rgb(255,244,190)', 2); }
  }
  txt(c, 'THE TRUE GIFT', 640, 84, 18, 'rgb(255,226,144)', { bold: true, align: 'center', alpha: windowA(t, 68.15, 73.0, .35, .35) });
  txt(c, 'NOT THE GIFTS', 640, 148, 40, 'rgb(255,240,205)', { bold: true, align: 'center', alpha: windowA(t, 68.3, 73.0, .4, .35) });
  for (const [label, lx, st, col] of [['PIRATE BOOTY', 250, 69.35, 'rgb(255,214,110)'], ['GIFTS', 575, 68.55, 'rgb(255,220,160)'], ['GOLD', 840, 68.85, 'rgb(255,224,110)'], ['FRANKINCENSE', 990, 69.05, 'rgb(245,228,190)'], ['MYRRH', 1120, 69.25, 'rgb(214,190,250)']] as Array<[string, number, number, string]>) {
    const a = windowA(t, st, 72.9, .3, .35); if (a <= 0) continue;
    line(c, lx, 478, lx, 514, 'rgb(196,160,92)', 2); txt(c, label, lx, 552, 17, col, { bold: true, align: 'center', alpha: a });
  }
  caption(c, ['Christmas is not first about gifts, gold, frankincense or myrrh — and not about pirate booty.'], windowA(t, 68.55, 72.8, .4, .4), 22);
  blit(dst, P.cv, alpha);
}

function sceneChristLife(dst: Ctx2, t: number, alpha: number) {
  if (alpha <= 0) return;
  const P = buf('p'), c = P.c; c.drawImage(sky() as unknown as CanvasImageSource, 0, 0); stars(c, t, .85);
  const sx = 640, sy = 205, pulse = .88 + .12 * Math.sin(t * 2.0);
  for (const [rr, a] of [[190, .10], [126, .18], [74, .30]] as Array<[number, number]>) glow(c, sx, sy, rr * pulse, [255, 228, 140], a);
  for (let ang = 0; ang < 360; ang += 30) { const a = ang * Math.PI / 180, ln = (ang % 60 === 0 ? 108 : 64) * pulse; line(c, sx, sy, sx + Math.cos(a) * ln, sy + Math.sin(a) * ln, 'rgb(255,232,150)', ang % 60 === 0 ? 2 : 1); }
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < 16; i++) { const a = i * TAU / 16 + t * .1, rr = (i % 2 === 0 ? 34 : 12) * pulse; pts.push([sx + Math.cos(a) * rr * 1.25, sy + Math.sin(a) * rr]); }
  poly(c, pts, 'rgb(255,247,205)', 'rgb(196,148,64)', 2); circle(c, sx, sy, 11 * pulse, 'rgb(255,255,240)');
  poly(c, [[0, 520], [180, 486], [360, 508], [520, 478], [760, 490], [960, 474], [1280, 500], [1280, 720], [0, 720]], 'rgb(12,20,44)');
  const T = buf('tmp').c; poly(T, [[sx - 18, sy + 18], [sx + 18, sy + 18], [748, 610], [532, 610]], 'rgba(255,236,170,.13)'); c.drawImage(T.canvas, 0, 0);
  const bx = 640, by = 552;
  glow(c, bx, by + 20, 230, [255, 214, 120], .42);
  c.fillStyle = 'rgb(15,22,42)'; c.fillRect(bx - 132, by - 70, 264, 120); poly(c, [[bx - 164, by - 70], [bx, by - 158], [bx + 164, by - 70]], 'rgb(12,18,36)');
  line(c, bx - 158, by - 72, bx, by - 154, 'rgb(170,195,225)', 3); line(c, bx, by - 154, bx + 158, by - 72, 'rgb(170,195,225)', 3);
  for (const x of [-138, 138]) { c.fillStyle = 'rgb(10,14,28)'; c.fillRect(bx + x - 6, by - 70, 12, 120); }
  glow(c, bx, by + 18, 126, [255, 214, 120], .78); c.fillStyle = 'rgb(17,24,44)'; c.fillRect(bx - 106, by - 24, 212, 74);
  rrect(c, bx - 106, by - 24, 212, 74, '', 'rgb(60,80,110)', 2, 0);
  rrect(c, bx - 46, by + 22, 92, 20, 'rgb(96,62,34)', 'rgb(52,34,18)', 2, 4);
  line(c, bx - 34, by + 18, bx - 10, by + 30, 'rgb(196,160,96)', 2); line(c, bx + 8, by + 18, bx + 30, by + 30, 'rgb(196,160,96)', 2);
  line(c, bx - 46, by + 42, bx + 46, by + 42, 'rgb(132,88,48)', 4);
  glow(c, bx, by + 4, 64, [255, 240, 180], .95); ell(c, bx - 28, by - 4, 56, 26, 'rgb(252,238,210)'); circle(c, bx - 2, by + 2, 11, 'rgb(248,210,176)'); circle(c, bx - 2, by + 1, 17, undefined, 'rgb(255,250,200)', 2);
  for (const [dx, sc, lean] of [[-110, 1.0, .4], [112, 1.06, -.4]] as Array<[number, number, number]>) {
    const px = bx + dx, py = by + 44;
    poly(c, [[px - 22 * sc, py], [px - 14 * sc, py - 76 * sc], [px + lean * 10, py - 108 * sc], [px + 20 * sc, py - 70 * sc], [px + 26 * sc, py]], 'rgb(18,26,48)');
    line(c, px - 18 * sc, py - 14 * sc, px - 10 * sc, py - 74 * sc, 'rgb(120,150,200)', 2);
    circle(c, px + lean * 12, py - 120 * sc, 11 * sc, 'rgb(18,26,48)'); ell(c, px + lean * 12 - 20 * sc, py - 114 * sc, 24 * sc, 34 * sc, 'rgb(18,26,48)');
    ell(c, px + lean * 12 - 17 * sc, py - 122 * sc, 20 * sc, 9 * sc, 'rgb(150,175,215)');
  }
  line(c, bx + 168, by + 44, bx + 178, by - 92, 'rgb(96,70,44)', 4);
  c.beginPath(); c.arc(bx + 178, by - 104, 14, 2.6, 6.0); c.strokeStyle = 'rgb(96,70,44)'; c.lineWidth = 4; c.stroke();
  snowfall(c, t, .8, 38, 0, 600);
  txt(c, 'THE TRUE GIFT', 640, 84, 18, 'rgb(255,226,144)', { bold: true, align: 'center' });
  txt(c, 'CHRIST COME TO LIFE', 640, 132, 40, 'rgb(255,240,205)', { bold: true, align: 'center' });
  txt(c, 'The eternal Son born in Bethlehem', 640, 164, 21, 'rgb(205,222,248)', { italic: true, align: 'center' });
  caption(c, ['It is about Christ coming to life: the eternal Son born in Bethlehem, living the sinless life we could not live.'], windowA(t, 73.1, 78.45, .45, .45), 22);
  blit(dst, P.cv, alpha);
}

function sceneChristCross(dst: Ctx2, t: number, alpha: number) {
  if (alpha <= 0) return;
  const P = buf('p'), c = P.c, g = c.createLinearGradient(0, 0, 0, CH); g.addColorStop(0, rgb(8, 11, 28)); g.addColorStop(1, rgb(44, 34, 58)); c.fillStyle = g; c.fillRect(0, 0, CW, CH);
  for (const [rr, a] of [[360, .26], [250, .32], [150, .46]] as Array<[number, number]>) glow(c, 1010, 470, rr, [255, 214, 130], a);
  for (let i = 0; i < 18; i++) { const a = -2.85 + i * .17, ln = 260 + (i % 3) * 40; line(c, 1010, 500, 1010 + Math.cos(a) * ln, 500 + Math.sin(a) * ln, 'rgba(255,232,160,.5)', i % 2 === 0 ? 3 : 2); }
  stars(c, t, .45);
  poly(c, [[0, 536], [220, 498], [440, 470], [610, 520], [720, 560], [720, 720], [0, 720]], 'rgb(14,18,34)');
  for (const [cx, top, w, base] of [[270, 360, 10, 548], [430, 296, 14, 532], [590, 366, 10, 548]] as Array<[number, number, number, number]>) {
    line(c, cx, base, cx, top, 'rgb(38,26,20)', w * 2); line(c, cx - 54, top + 46, cx + 54, top + 46, 'rgb(38,26,20)', w * 2); line(c, cx - w, base, cx - w, top, 'rgb(92,64,40)', Math.max(1, w >> 1));
    line(c, cx + w * .6, base - 20, cx + w * .6, top + 30, 'rgb(16,10,8)', Math.max(1, w / 3));
    circle(c, cx - w / 2, top + (base - top) * .55, Math.max(2, w / 3), 'rgb(110,80,52)');
  }
  rrect(c, 430 - 34, 292, 68, 26, 'rgb(238,222,182)', 'rgb(90,64,36)', 2, 3); txt(c, 'INRI', 430, 311, 19, 'rgb(76,44,30)', { bold: true, align: 'center' });
  c.beginPath(); c.ellipse(430, 346, 30, 8, 0, 0, TAU); c.strokeStyle = 'rgb(96,70,44)'; c.lineWidth = 4; c.stroke();
  const tx = 1000, ty = 560;
  ell(c, tx - 150, ty - 120, 300, 170, 'rgb(22,24,38)'); ell(c, tx - 118, ty - 94, 200, 150, 'rgb(64,58,64)');
  glow(c, tx - 26, ty + 4, 160, [255, 242, 190], .85); ell(c, tx - 74, ty - 46, 96, 126, 'rgb(255,252,224)'); ell(c, tx - 48, ty - 18, 44, 80, 'rgb(255,232,150)');
  ell(c, tx + 24, ty - 76, 118, 124, 'rgb(78,70,76)'); ell(c, tx + 34, ty - 66, 98, 104, 'rgb(112,102,104)');
  c.save(); c.strokeStyle = 'rgb(58,52,58)'; c.lineWidth = 3;
  c.beginPath(); c.ellipse(tx + 83, ty - 14, 39, 42, 0, .4, 2.4); c.stroke();
  c.lineWidth = 2; c.beginPath(); c.ellipse(tx + 84, ty - 2, 26, 28, 0, 3.2, 5.6); c.stroke(); c.restore();
  line(c, tx + 70, ty - 40, tx + 92, ty - 8, 'rgb(58,52,58)', 2);
  for (const lx of [884, 912, 968]) {
    line(c, lx, 602, lx + 3, 568, 'rgb(70,120,70)', 2);
    for (const [ox, oy] of [[-7, -4], [7, -4], [0, -12]] as Array<[number, number]>) ell(c, lx + ox - 5, 556 + oy, 10, 14, 'rgb(250,248,238)');
    circle(c, lx, 560, 3, 'rgb(238,190,84)');
  }
  rrect(c, tx - 42, ty + 58, 58, 12, 'rgb(248,244,232)', undefined, 1, 3); line(c, tx - 38, ty + 62, tx + 12, ty + 62, 'rgb(196,190,176)', 2);
  const rxx = 880, ryy = 444; glow(c, rxx, ryy, 150, [255, 246, 205], .75);
  circle(c, rxx, ryy - 74, 19 * .9, 'rgb(255,248,214)', 'rgb(230,190,90)', 3); circle(c, rxx, ryy - 72, 12, 'rgb(255,250,232)');
  c.save(); c.strokeStyle = 'rgb(180,150,110)'; c.lineWidth = 3; c.beginPath(); c.ellipse(rxx, ryy - 75, 12, 9, 0, .1, Math.PI - .1); c.stroke();
  c.strokeStyle = 'rgb(110,86,64)'; c.lineWidth = 2;
  c.beginPath(); c.ellipse(rxx - 5, ryy - 73.5, 3, 2.5, 0, 3.4, 6.0); c.stroke();
  c.beginPath(); c.ellipse(rxx + 5, ryy - 73.5, 3, 2.5, 0, 3.4, 6.0); c.stroke();
  c.strokeStyle = 'rgb(150,104,80)'; c.beginPath(); c.ellipse(rxx, ryy - 66, 5, 4, 0, .15, Math.PI - .15); c.stroke(); c.restore();
  poly(c, [[rxx - 28, ryy - 58], [rxx, ryy - 66], [rxx + 28, ryy - 58], [rxx + 36, ryy + 64], [rxx - 36, ryy + 64]], 'rgb(255,253,242)');
  line(c, rxx - 22, ryy - 46, rxx - 70, ryy - 22, 'rgb(255,253,242)', 13); line(c, rxx + 22, ryy - 46, rxx + 70, ryy - 22, 'rgb(255,253,242)', 13);
  circle(c, rxx - 72, ryy - 22, 8, 'rgb(255,250,232)'); circle(c, rxx + 72, ryy - 22, 8, 'rgb(255,250,232)');
  for (const fx of [-18, -6, 8, 20]) line(c, rxx + fx, ryy - 20, rxx + fx * 1.2, ryy + 56, 'rgb(205,195,175)', 2);
  line(c, rxx - 32, ryy - 28, rxx + 32, ryy - 28, 'rgb(210,56,48)', 9); poly(c, [[rxx + 10, ryy - 26], [rxx + 36, ryy - 20], [rxx + 22, ryy + 40]], 'rgb(210,56,48)');
  line(c, rxx - 30, ryy - 24, rxx + 30, ryy - 24, 'rgb(150,34,32)', 2);
  const T = buf('tmp2').c; poly(T, [[430, 470], [690, 590], [860, 420]], 'rgba(255,236,170,.11)'); c.drawImage(T.canvas, 0, 0);
  txt(c, 'THE TRUE GIFT', 640, 84, 18, 'rgb(255,226,144)', { bold: true, align: 'center' });
  txt(c, 'CHRIST CRUCIFIED AND RISEN', 640, 134, 38, 'rgb(255,240,205)', { bold: true, align: 'center' });
  txt(c, '“He was delivered up for our trespasses and raised for our justification.”  — Romans 4:25', 640, 164, 19, 'rgb(255,236,180)', { italic: true, align: 'center' });
  caption(c, ['And it is about Christ paying our debt in death: bearing our sin on the cross — then rising again in victory!'], windowA(t, 78.95, 84.45, .45, .45), 22);
  blit(dst, P.cv, alpha);
}

// ------------------------------------------------------------------ Scene 5: the pirate captains kneel
function sceneEpilogue(dst: Ctx2, t: number, alpha: number, dur: number) {
  if (alpha <= 0) return;
  const P = buf('p'), c = P.c, T = buf('tmp'), tc = T.c, T2 = buf('tmp2').c;
  c.drawImage(sky() as unknown as CanvasImageSource, 0, 0); stars(c, t, .85);
  const sx = 640, sy = 150, pulse = .86 + .14 * Math.sin(t * 2.0);
  for (const [rr, a] of [[200, .09], [132, .17], [78, .3]] as Array<[number, number]>) glow(c, sx, sy, rr * pulse, [255, 230, 144], a);
  const sp: Array<[number, number]> = [];
  for (let i = 0; i < 16; i++) { const a = i * TAU / 16 + t * .12, rr = (i % 2 === 0 ? 44 : 16) * pulse; sp.push([sx + Math.cos(a) * rr * 1.25, sy + Math.sin(a) * rr]); }
  poly(c, sp, 'rgb(255,247,205)'); circle(c, sx, sy, 12 * pulse, 'rgb(255,255,240)');
  const seaTop = 452, sg = c.createLinearGradient(0, seaTop, 0, CH); sg.addColorStop(0, rgb(24, 58, 92)); sg.addColorStop(1, rgb(8, 24, 52)); c.fillStyle = sg; c.fillRect(0, seaTop, CW, CH - seaTop);
  line(c, 0, seaTop, CW, seaTop, 'rgb(56,96,132)', 2);
  for (let i = 0; i < 22; i++) { const yy = seaTop + 8 + i * 11, ww = (38 + 7 * Math.sin(t * 1.6 + i * 1.1) + i * 5) * (1 + i * .02); tc.clearRect(0, 0, CW, CH); ell(tc, 640 - ww, yy - 2, ww * 2, 4 + i * .2, rgb(255, 224, 138, Math.max(.05, .345 - i * .012))); c.drawImage(T.cv as unknown as CanvasImageSource, 0, 0); tc.clearRect(0, 0, CW, CH); }
  T2.clearRect(0, 0, CW, CH); poly(T2, [[sx - 22, sy + 24], [sx + 22, sy + 24], [780, 690], [500, 690]], 'rgba(255,226,150,.12)'); c.drawImage(T2.canvas, 0, 0);
  const bob = Math.sin(t * 1.25);
  const ship = (cx: number, cy: number, sc: number) => {
    const y = cy + bob * 4 * sc, w = (px: number) => px * sc;
    tc.clearRect(0, 0, CW, CH);
    poly(tc, [[cx + w(-150), y], [cx + w(-110), y + w(42)], [cx + w(104), y + w(42)], [cx + w(152), y - w(2)], [cx + w(120), y + w(12)], [cx + w(-124), y + w(12)]], 'rgb(46,30,20)', 'rgb(20,12,8)', Math.max(2, Math.trunc(w(3))));
    poly(tc, [[cx + w(-136), y + w(2)], [cx + w(-104), y + w(34)], [cx + w(98), y + w(34)], [cx + w(136), y + w(2)]], 'rgb(96,62,34)');
    for (let i = -5; i <= 5; i++) line(tc, cx + w(i * 22), y + w(6), cx + w(i * 20), y + w(32), 'rgb(66,42,24)', 2);
    line(tc, cx + w(-24), y + w(2), cx + w(-24), y - w(168), 'rgb(58,38,24)', Math.max(1, Math.trunc(w(8) + 2)));
    line(tc, cx + w(-24), y - w(152), cx + w(76), y - w(122), 'rgb(58,38,24)', Math.max(1, Math.trunc(w(4))));
    poly(tc, [[cx + w(-20), y - w(148)], [cx + w(68), y - w(122)], [cx + w(46), y - w(74)], [cx + w(-20), y - w(86)]], 'rgb(238,228,200)');
    poly(tc, [[cx + w(-20), y - w(104)], [cx + w(56), y - w(92)], [cx + w(46), y - w(74)], [cx + w(-20), y - w(86)]], 'rgb(186,172,142)');
    { const fd = Math.sin(t * 1.8 - 1.2) * 3 * sc;
      poly(tc, [[cx + w(-24), y - w(170)], [cx + w(8), y - w(162) + fd], [cx + w(-24), y - w(154)]], 'rgb(200,60,54)'); }
    line(tc, cx + w(-20), y - w(126), cx + w(60), y - w(104), 'rgb(130,96,52)', 3);
    glow(tc, cx + w(118), y - w(22), w(34), [255, 202, 100], .55); circle(tc, cx + w(118), y - w(20), w(7), 'rgb(255,220,120)');
    c.drawImage(T.cv as unknown as CanvasImageSource, 0, 0); tc.clearRect(0, 0, CW, CH);
  };
  ship(178, 512, .82); ship(1100, 506, .8); ship(640, 566, 1.12);
  const captain = (px: number, py: number, sc: number, coat: RGB, hat: RGB, beard: RGB, holdHat = false, raised = false) => {
    const x = px, y = py + bob * 3 * sc, s = sc, cc = rgbC(coat), hc = rgbC(hat), bc = rgbC(beard), skin = 'rgb(232,184,140)';
    poly(c, [[x - 28 * s, y], [x - 22 * s, y - 44 * s], [x, y - 58 * s], [x + 24 * s, y - 44 * s], [x + 30 * s, y]], cc, rgbC(shade(coat, .5)), Math.max(2, 3 * s));
    poly(c, [[x - 4 * s, y - 58 * s], [x + 12 * s, y - 50 * s], [x + 6 * s, y - 8 * s], [x - 10 * s, y - 16 * s]], rgbC(mix(coat, [255, 255, 255], .22)));
    for (const byy of [-40, -26]) circle(c, x - 2 * s, y + byy * s, Math.max(1, 2 * s), 'rgb(240,205,110)');
    const hx = x - 2 * s + Math.sin(t * 1.2 + px * .045) * 1.5, hy = y - 72 * s;
    circle(c, hx, hy, 13 * s, skin, 'rgb(90,62,40)', Math.max(1, 2 * s));
    c.save(); c.strokeStyle = 'rgb(100,70,50)'; c.lineWidth = 2;
    c.beginPath(); c.ellipse(hx - 7 * s, hy - 5 * s, 4 * s, 3 * s, 0, 3.4, 6.0); c.stroke();
    c.beginPath(); c.ellipse(hx + 7 * s, hy - 5 * s, 4 * s, 3 * s, 0, 3.4, 6.0); c.stroke(); c.restore();
    line(c, hx - 3 * s, hy + 9 * s, hx + 3 * s, hy + 9 * s, 'rgb(120,80,60)', 2);
    poly(c, [[hx - 12 * s, hy + 4 * s], [hx + 12 * s, hy + 4 * s], [hx + 5 * s, hy + 25 * s], [hx - 2 * s, hy + 27 * s], [hx - 8 * s, hy + 22 * s]], bc, rgbC(shade(beard, .62)), Math.max(1, 2 * s));
    line(c, hx - 4 * s, hy + 10 * s, hx - 2 * s, hy + 22 * s, rgbC(shade(beard, .8)), Math.max(1, 1.5 * s));
    if (!holdHat) {
      poly(c, [[hx - 24 * s, hy - 10 * s], [hx, hy - 34 * s], [hx + 24 * s, hy - 10 * s]], hc, rgbC(shade(hat, .45)), Math.max(1, 2.5 * s));
      line(c, hx - 24 * s, hy - 10 * s, hx + 24 * s, hy - 10 * s, rgbC(mix(hat, [255, 215, 120], .5)), 2);
    }
    if (raised) {
      line(c, x - 16 * s, y - 44 * s, x - 34 * s, y - 82 * s, cc, Math.max(5, 9 * s)); line(c, x + 18 * s, y - 44 * s, x + 34 * s, y - 82 * s, cc, Math.max(5, 9 * s));
      circle(c, x - 34 * s, y - 84 * s, 7 * s, skin); circle(c, x + 34 * s, y - 84 * s, 7 * s, skin);
    } else {
      line(c, x - 18 * s, y - 42 * s, x, y - 40 * s, cc, Math.max(6, 10 * s)); line(c, x + 20 * s, y - 42 * s, x, y - 40 * s, cc, Math.max(6, 10 * s));
      poly(c, [[x - 7 * s, y - 52 * s], [x, y - 64 * s], [x + 7 * s, y - 52 * s], [x + 5 * s, y - 32 * s], [x - 5 * s, y - 32 * s]], skin);
      line(c, x, y - 62 * s, x, y - 34 * s, rgbC(shade([232, 184, 140], .78)), 2);
    }
    if (holdHat) { poly(c, [[x - 26 * s, y - 40 * s], [x, y - 62 * s], [x + 26 * s, y - 40 * s]], hc, rgbC(shade(hat, .45)), Math.max(1, 2.5 * s)); line(c, x - 24 * s, y - 40 * s, x + 24 * s, y - 40 * s, rgbC(mix(hat, [255, 215, 120], .5)), 3); }
  };
  captain(470, 616, 1.02, [62, 110, 170], [30, 44, 86], [236, 232, 224]);
  captain(556, 628, 1.12, [150, 42, 44], [54, 30, 28], [120, 80, 50], true);
  captain(650, 634, 1.2, [54, 116, 82], [34, 54, 42], [230, 226, 216], false, true);
  captain(744, 628, 1.12, [120, 84, 164], [48, 32, 72], [210, 200, 188], true);
  captain(828, 616, 1.02, [168, 126, 44], [64, 44, 24], [90, 62, 42]);
  glow(c, 640, 560, 330, [255, 220, 140], .10);
  for (let i = 0; i < 26; i++) { const px = 140 + ((i * 197 + t * (22 + (i % 5) * 5)) % 1000), py = 120 + ((i * 131 + t * 45) % 520); circle(c, px, py, i % 3 ? 2 : 3, 'rgb(255,244,204)'); }
  snowfall(c, t, .55, 26, 80, 640);
  txt(c, 'NOW THEY UNDERSTOOD — AND KNELT', 640, 82, 24, 'rgb(255,232,164)', { bold: true, align: 'center', alpha: windowA(t, 84.8, dur - .8, .45, .45) });
  txt(c, '“Thanks be to God for his inexpressible gift!”  — 2 Corinthians 9:15', 640, 118, 20, 'rgb(255,238,190)', { italic: true, align: 'center', alpha: windowA(t, 85.35, dur - .8, .5, .45) });
  caption(c, ['Now they understood: Christmas was never about gold or booty, but about Christ — come to life, dying in their place, risen again. Repentant and thankful, the pirate captains bowed their heads and prayed.'], windowA(t, 85.85, dur - .35, .55, .5), 22, 672);
  blit(dst, P.cv, alpha);
}

const CHAPTERS = CUTSCENE_CHAPTERS as readonly number[];
const CONT = { x: CW - 246, y: 16, w: 224, h: 48 };
const MENU = { x: 18, y: 16, w: 156, h: 44 };

export function chapterIndex(t: number): number {
  for (let i = 0; i < CHAPTERS.length - 1; i++) if (t < CHAPTERS[i + 1]!) return i;
  return CHAPTERS.length - 2;
}
export function nextChapter(t: number): number {
  for (let i = 1; i < CHAPTERS.length; i++) if (t < CHAPTERS[i]! - .05) return CHAPTERS[i]!;
  return CHAPTERS[CHAPTERS.length - 1]!;
}
/** Hit-test a click in CSS pixels: 'continue', 'menu' (standalone only) or null. */
export function cutsceneHit(px: number, py: number, vw: number, vh: number, standalone = false): 'continue' | 'menu' | null {
  const sc = Math.min(vw / CW, vh / CH), dx = (vw - CW * sc) / 2, dy = (vh - CH * sc) / 2;
  const x = (px - dx) / sc, y = (py - dy) / sc;
  if (x >= CONT.x && x <= CONT.x + CONT.w && y >= CONT.y && y <= CONT.y + CONT.h) return 'continue';
  if (standalone && x >= MENU.x && x <= MENU.x + MENU.w && y >= MENU.y && y <= MENU.y + MENU.h) return 'menu';
  return null;
}

function drawUi(c: Ctx2, t: number, standalone: boolean) {
  const idx = chapterIndex(t), total = CHAPTERS.length - 1, last = idx >= total - 1;
  const g = c.createLinearGradient(0, 0, 0, 96); g.addColorStop(0, 'rgba(3,7,16,.72)'); g.addColorStop(1, 'rgba(3,7,16,0)');
  c.fillStyle = g; c.fillRect(0, 0, CW, 96);
  for (let i = 0; i < total; i++) {
    const cx = CW / 2 - (total - 1) * 13 + i * 26, active = i === idx, done = i < idx, r = active ? 6 : 4;
    circle(c, cx, 30, r, done || active ? 'rgb(255,214,110)' : 'rgb(110,122,145)');
    if (active) circle(c, cx, 30, r + 3, undefined, 'rgb(255,248,220)', 2);
  }
  // continue / finish button
  rrect(c, CONT.x, CONT.y + 4, CONT.w, CONT.h, 'rgba(60,32,6,.75)', undefined, 1, 24);
  const bg = c.createLinearGradient(0, CONT.y, 0, CONT.y + CONT.h); bg.addColorStop(0, '#ffe08a'); bg.addColorStop(1, '#f2b94a');
  c.fillStyle = bg; c.beginPath(); c.roundRect(CONT.x, CONT.y, CONT.w, CONT.h, 24); c.fill();
  c.strokeStyle = 'rgb(255,244,196)'; c.lineWidth = 2; c.stroke();
  txt(c, last ? 'Finish' : 'Continue', CONT.x + CONT.w / 2 - 16, CONT.y + 32, 22, 'rgb(48,30,12)', { bold: true, align: 'center' });
  if (last) { const bx = CONT.x + CONT.w - 48, by = CONT.y + 24; c.beginPath(); c.moveTo(bx, by); c.lineTo(bx + 8, by + 8); c.lineTo(bx + 22, by - 10); c.strokeStyle = 'rgb(48,30,12)'; c.lineWidth = 4; c.lineCap = 'round'; c.lineJoin = 'round'; c.stroke(); }
  else { const tx = CONT.x + CONT.w - 42, ty = CONT.y + 24; poly(c, [[tx, ty - 10], [tx + 16, ty], [tx, ty + 10]], 'rgb(48,30,12)'); }
  if (standalone) {
    rrect(c, MENU.x, MENU.y, MENU.w, MENU.h, 'rgba(8,16,32,.86)', 'rgb(150,180,215)', 2, 22);
    txt(c, '<  Menu  (Esc)', MENU.x + MENU.w / 2, MENU.y + 29, 18, 'rgb(235,242,252)', { bold: true, align: 'center' });
  } else {
    rrect(c, 14, 12, 330, 38, 'rgba(6,12,24,.55)', undefined, 1, 16);
    txt(c, 'Christmas cut scene  ·  the match is paused', 26, 37, 16, 'rgb(235,242,252)', {});
  }
}

/** Draw the Christmas cut scene at elapsed seconds t (total dur) over the whole viewport. */
export function drawCutscene(main: Ctx2, vw: number, vh: number, t: number, dur: number, standalone = false) {
  t = Math.max(0, t); dur = Math.max(1, dur || CUTSCENE_DUR);
  const st = t * CUTSCENE_SPEED, sd = dur * CUTSCENE_SPEED;
  const scene = buf('scene'), c = scene.c; c.fillStyle = 'rgb(2,5,14)'; c.fillRect(0, 0, CW, CH);
  sceneNativity(c, st, windowA(st, 0, 7.05, .45, .45));
  sceneCouncil(c, st, windowA(st, 6.75, 46.15, .45, .45));
  sceneCreed(c, st, windowA(st, 45.65, 55.75, .45, .45));
  sceneQuote(c, st, windowA(st, 55.25, 68.05, .45, .4));
  sceneGiftsNot(c, st, windowA(st, 67.8, 73.15, .45, .4));
  sceneChristLife(c, st, windowA(st, 72.75, 78.85, .45, .4));
  sceneChristCross(c, st, windowA(st, 78.45, 84.75, .45, .45));
  sceneEpilogue(c, st, windowA(st, 84.3, sd - .02, .45, .55), sd);
  const fade = Math.min(clamp(t / .5, 0, 1), clamp((dur - t) / .5, 0, 1));
  if (fade < 1) { c.save(); c.globalAlpha = 1 - fade; c.fillStyle = '#000'; c.fillRect(0, 0, CW, CH); c.restore(); }
  vignette(c);
  drawUi(c, t, standalone);
  main.save(); main.fillStyle = '#000'; main.fillRect(0, 0, vw, vh);
  const sc = Math.min(vw / CW, vh / CH), dw = CW * sc, dh = CH * sc, dx = (vw - dw) / 2, dy = (vh - dh) / 2;
  main.translate(dx, dy); main.scale(sc, sc); main.beginPath(); main.rect(0, 0, CW, CH); main.clip();
  main.drawImage(scene.cv as unknown as CanvasImageSource, 0, 0); main.restore();
}

/** The sound gate shown when a cut scene is opened directly from a link (browsers need a tap before audio plays). */
export function drawCutsceneGate(main: Ctx2, vw: number, vh: number, kind: 'xmas' | 'angels' | 'emmanuel' = 'xmas') {
  main.save(); main.fillStyle = 'rgba(3,7,18,.68)'; main.fillRect(0, 0, vw, vh);
  const sc = Math.min(vw / CW, vh / CH), dw = CW * sc, dh = CH * sc, dx = (vw - dw) / 2, dy = (vh - dh) / 2;
  main.translate(dx, dy); main.scale(sc, sc); main.beginPath(); main.rect(0, 0, CW, CH); main.clip();
  glow(main, 640, 196, 170, [255, 226, 140], .55);
  for (let i = 0; i < 16; i++) { const a = i * TAU / 16 - Math.PI / 2, rr = i % 2 === 0 ? 52 : 20; const p: [number, number] = [640 + Math.cos(a) * rr, 196 + Math.sin(a) * rr]; if (i === 0) { main.beginPath(); main.moveTo(p[0], p[1]); } else main.lineTo(p[0], p[1]); }
  main.closePath(); main.fillStyle = 'rgb(255,247,205)'; main.fill();
  const ag = kind === 'angels', em = kind === 'emmanuel';
  txt(main, em ? 'EMMANUEL' : ag ? "THE ANGELS' SONG" : 'THE CHRISTMAS CUT SCENE', 640, 314, 48, 'rgb(255,236,170)', { bold: true, align: 'center' });
  txt(main, em ? 'The Captain Steps Down  ·  God with us' : ag ? 'Peace on Earth, Goodwill to Men' : 'Saint Nicholas at Nicaea  ·  A.D. 325', 640, 356, 24, 'rgb(215,228,248)', { italic: true, align: 'center' });
  rrect(main, 640 - 235, 416, 470, 76, 'rgba(50,26,4,.8)', undefined, 1, 38);
  const g = main.createLinearGradient(0, 416, 0, 492); g.addColorStop(0, '#ffe08a'); g.addColorStop(1, '#f2b94a');
  main.fillStyle = g; main.beginPath(); main.roundRect(640 - 235, 412, 470, 76, 38); main.fill();
  main.strokeStyle = 'rgb(255,244,196)'; main.lineWidth = 3; main.stroke();
  poly(main, [[526, 434], [552, 450], [526, 466]], 'rgb(48,30,12)');
  txt(main, 'Play with Sound', 668, 463, 32, 'rgb(48,30,12)', { bold: true, align: 'center' });
  txt(main, em ? 'Tap here, click or press Enter to begin  ·  O come, O come, Emmanuel' : ag ? 'Tap here, click or press Enter to begin  ·  a lone sailor sings, then the choir joins' : 'Tap here, click or press Enter to begin  ·  Hymn, organ and chimes will play', 640, 530, 19, 'rgb(205,222,245)', { align: 'center' });
  txt(main, em ? 'Set to music: O Come, O Come Emmanuel — organ, choir and tolling bells' : ag ? "Set to music: Hark! The Herald Angels Sing — one rough voice, then the heavenly host" : 'Set to music: a slow Gothic hymn for the Nativity and Nicaea', 640, 560, 16, 'rgb(160,180,210)', { italic: true, align: 'center' });
  main.restore();
}
