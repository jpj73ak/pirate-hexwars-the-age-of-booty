// The Angels' Song cut scene ("Peace on Earth, Goodwill to Men"): a lone rough voice in a pirate crow's nest sings
// "Hark! The Herald Angels Sing"; the rival crew joins in harmony, the cannons are hauled back, the fuses are doused
// with seawater, and above the silent ships the heavenly host sings of peace.
import { clamp, lerp, mix, shade, TAU, ANGELS_CHAPTERS, ANGELS_DUR, type RGB } from './core';
import { makeCanvas, type Canvas } from './draw';
import {
  CW, CH, buf, windowA, ease, poly, circle, ell, line, rrect, txt, glow, sky, blit, stars, caption, cutsceneHit, vignette,
  type Ctx2, type Buf,
} from './cutscene';

const SERIF = 'Georgia, "Times New Roman", serif';
const rgb = (r: number, g: number, b: number, a = 1) => a >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${a})`;
const rgbC = (c: RGB, a = 1) => rgb(c[0]!, c[1]!, c[2]!, a);
const T = (c: Ctx2, s: string, x: number, y: number, size: number, col: string, o: { bold?: boolean; italic?: boolean; align?: CanvasTextAlign; alpha?: number } = {}) => txt(c, s, x, y + size * .82, size, col, o);

// ------------------------------------------------------------------ shared little drawing helpers
interface ShipArt { cv: Canvas }
const SPR = new Map<string, Canvas>();
function layer(alpha: number, fn: () => void) { if (alpha <= 0) return; ctxS!.save(); ctxS!.globalAlpha *= clamp(alpha, 0, 1); fn(); ctxS!.restore(); }
let ctxS: Ctx2 | null = null;
function onBuf(name: string, fn: (c: Ctx2) => void, alpha = 1) {
  const b = buf(name); const prev = ctxS; ctxS = b.c; layer(alpha, () => fn(b.c)); ctxS = prev;
}

function lyric(c: Ctx2, lines: string[], alpha: number, y = 604, size = 25) {
  if (alpha <= 0) return;
  c.save(); c.globalAlpha = clamp(alpha, 0, 1); let yy = y;
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i]!, fs = i === 0 ? size : size - 4; c.font = `${i === 0 ? 'bold ' : ''}italic ${fs}px ${SERIF}`;
    const w = c.measureText(s).width;
    rrect(c, CW / 2 - w / 2 - 26, yy - fs * .72 - 8, w + 52, fs + 18, 'rgba(4,8,20,.53)', 'rgba(232,190,96,.43)', 2, 16);
    T(c, s, CW / 2 + 2, yy - fs * .72 + 2, fs, 'rgba(24,14,6,.55)', { align: 'center', bold: i === 0, italic: true });
    T(c, s, CW / 2, yy - fs * .72, fs, i === 0 ? 'rgb(255,231,156)' : 'rgb(244,226,196)', { align: 'center', bold: i === 0, italic: true });
    yy += fs + 14;
  }
  c.restore();
}
function title(c: Ctx2, text: string, sub: string, alpha: number, y = 68, size = 44) {
  if (alpha <= 0) return;
  T(c, text, CW / 2 + 2, y - size * .82 + 2, size, 'rgba(16,12,24,.7)', { bold: true, align: 'center', alpha });
  T(c, text, CW / 2, y - size * .82, size, 'rgb(255,240,205)', { bold: true, align: 'center', alpha });
  c.save(); c.font = `bold ${size}px ${SERIF}`; const tw = c.measureText(text).width; c.restore();
  for (const dx of [-1, 1]) {
    const cx = CW / 2 + dx * (tw / 2 + 26), cy = y - 16, r = 7;
    poly(c, [[cx, cy - r], [cx + r, cy], [cx, cy + r], [cx - r, cy]], rgb(255, 214, 110, .9 * alpha), rgb(120, 84, 30, .9 * alpha), 1);
  }
  if (sub) {
    T(c, sub, CW / 2 + 1, y + 34 - 16 + 1, 20, 'rgba(16,12,24,.6)', { italic: true, align: 'center', alpha });
    T(c, sub, CW / 2, y + 34 - 16, 20, 'rgb(210,226,248)', { italic: true, align: 'center', alpha });
  }
}

// ------------------------------------------------------------------ night sea, star, notes
function star(c: Ctx2, sx: number, sy: number, r: number, t: number, alpha = 1) {
  if (alpha <= 0) return;
  const pulse = .9 + .1 * Math.sin(t * 1.8);
  for (const [rr, a] of [[r * 3.8, .22], [r * 2.1, .40], [r * 1.1, .72]] as Array<[number, number]>) glow(c, sx, sy, rr * pulse, [255, 232, 160], a * alpha);
  for (let ang = 0; ang < 360; ang += 15) {
    const a = ang * Math.PI / 180, long = ang % 45 === 0, ln = r * (long ? 3.0 : 1.5) * (.92 + .08 * Math.sin(t * 2.1 + ang)) * pulse;
    line(c, sx, sy, sx + Math.cos(a) * ln, sy + Math.sin(a) * ln, long ? 'rgb(255,240,188)' : 'rgb(240,212,148)', long ? 2 : 1);
  }
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < 16; i++) { const a = i * TAU / 16 - Math.PI / 2 + t * .05, rr = (i % 2 === 0 ? r * .95 : r * .32) * pulse; pts.push([sx + Math.cos(a) * rr * 1.15, sy + Math.sin(a) * rr]); }
  poly(c, pts, 'rgb(255,247,205)', 'rgb(196,148,64)', 2); circle(c, sx, sy, Math.max(2, r * .26), 'rgb(255,255,242)');
  circle(c, sx - r * .1, sy - r * .12, Math.max(1, r * .09), 'rgb(255,255,255)');
}
function nightSea(c: Ctx2, t: number, horizon = 430, starPos: [number, number] | null = null, starR = 30, starAlpha = 1, glintX: number | null = null, warm = 0) {
  c.drawImage(sky() as unknown as CanvasImageSource, 0, 0); stars(c, t, .92);
  for (let i = 0; i < 5; i++) {
    const cx = (((i * 317 + t * (5 + i * 1.8)) % (CW + 420)) + CW + 420) % (CW + 420) - 210, cy = 62 + (i % 3) * 52 + Math.sin(t * .3 + i * 1.7) * 6;
    glow(c, cx, cy, 150, [48, 68, 106], .10); glow(c, cx + 44, cy + 12, 86, [24, 38, 68], .15);
  }
  if (warm > 0) glow(c, 640, horizon - 20, 460, [70, 98, 148], .22 * warm);
  if (starPos) star(c, starPos[0], starPos[1], starR, t, starAlpha);
  for (let y = Math.trunc(horizon); y < CH; y++) { const u = (y - horizon) / Math.max(1, CH - horizon); c.fillStyle = rgbC(mix([22, 52, 86], [6, 16, 36], u ** .8)); c.fillRect(0, y, CW, 1); }
  line(c, 0, horizon, CW, horizon, 'rgb(68,106,140)', 1);
  for (let i = 0; i < 44; i++) {
    const yy = horizon + 8 + i * 6.4 + Math.sin(t * .8 + i * .7) * 2.2; if (yy >= CH - 2) continue;
    const sp = 8 + (i % 5) * 4, x = ((i * 173 + t * sp) % (CW + 220)) - 110, ln = 18 + (i % 4) * 15;
    c.beginPath();
    for (let j = 0; j <= 6; j++) { const px = x + j * ln / 6, py = yy + Math.sin(t * 1.1 + i * 1.9 + j * .9) * 2.2; j ? c.lineTo(px, py) : c.moveTo(px, py); }
    c.strokeStyle = rgbC(mix([58, 96, 138], [24, 50, 84], clamp((yy - horizon) / (CH - horizon), 0, 1))); c.lineWidth = i % 6 === 0 ? 2 : 1; c.stroke();
    if (i % 7 === 3) { const x2 = ((x + 610) % (CW + 180)) - 90; line(c, x2, yy + 3, x2 + ln * .6, yy + 3, rgbC(mix([86, 126, 162], [30, 56, 88], clamp((yy - horizon) / (CH - horizon), 0, 1))), 1); }
    if (i % 6 === 0) line(c, x + ln * .38, yy - 1, x + ln * .62, yy - 1, rgbC(mix([150, 190, 222], [70, 110, 150], clamp((yy - horizon) / (CH - horizon), 0, 1))), 1);
  }
  const gx = glintX ?? (starPos ? starPos[0] : null);
  if (gx !== null) for (let i = 0; i < 24; i++) {
    const yy = horizon + 5 + i * (CH - horizon) / 26, ww = 22 + i * 5 + 10 * Math.sin(t * 1.7 + i * 1.15), a = Math.max(0, 1 - i / 26);
    ell(c, gx - ww, yy - 1.5, ww * 2, 3 + i * .08, rgbC(mix([30, 56, 88], [255, 222, 142], a * .85 * starAlpha)));
  }
  if (warm > 0) glow(c, 640, horizon - 4, 300, [255, 204, 118], .14 * warm);
  for (const [band, baseY, amp, col, ph] of [[0, CH - 30, 7, 'rgb(10,26,48)', 0], [1, CH - 12, 5, 'rgb(6,16,34)', 2.1]] as Array<[number, number, number, string, number]>) {
    c.beginPath();
    for (let x = -10; x <= CW + 10; x += 32) {
      const px = x, py = baseY + Math.sin(x * .012 + t * (1.1 + band * .4) + ph) * amp + Math.sin(x * .031 - t * 1.7 + ph) * amp * .4;
      x <= -10 ? c.moveTo(px, py) : c.lineTo(px, py);
    }
    c.lineTo(CW + 10, CH); c.lineTo(-10, CH); c.closePath(); c.fillStyle = col; c.fill();
  }
}
function note(c: Ctx2, x: number, y: number, s: number, col = 'rgb(255,226,144)', double = true, angle = -.28, alpha = 1) {
  if (alpha <= 0) return; c.save(); c.globalAlpha = clamp(alpha, 0, 1); const dx = Math.cos(angle), dy = Math.sin(angle);
  const one = (ox: number, oy: number) => {
    c.fillStyle = 'rgb(42,28,12)'; c.beginPath(); c.ellipse(ox + 2, oy + 2, s * .62, s * .38, angle, 0, TAU); c.fill();
    const tx = ox + s * .46, ty = oy - s * .1;
    line(c, tx + 2, ty + 2, tx + dx * s * 2.5 + 2, ty + dy * s * 2.5 + 2, 'rgb(42,28,12)', Math.max(2, s * .22));
    c.fillStyle = col; c.beginPath(); c.ellipse(ox, oy, s * .62, s * .38, angle, 0, TAU); c.fill();
    ell(c, ox - s * .34, oy - s * .26, s * .34, s * .18, 'rgba(255,252,230,.85)');
    line(c, tx, ty, tx + dx * s * 2.5, ty + dy * s * 2.5, col, Math.max(2, s * .22));
    const fx = tx + dx * s * 2.5, fy = ty + dy * s * 2.5; poly(c, [[fx, fy], [fx + s * 1.05, fy + s * .42], [fx + s * .76, fy + s * .98], [fx + s * .56, fy + s * .68]], col);
  };
  if (double) one(x - s * .85, y + s * .18); one(x, y); c.restore();
}
function noteFloat(c: Ctx2, t: number, x0: number, y0: number, n = 7, spread = 140, rise = 260, size = 16, alpha = 1, col = 'rgb(255,228,150)') {
  for (let i = 0; i < n; i++) {
    const ph = ((i * .173 + t * (.12 + (i % 3) * .025) + i * .31) % 1 + 1) % 1;
    const x = x0 + Math.sin(ph * TAU + i * 1.7) * spread * (.35 + ph * .65) + (i - n / 2) * 22, y = y0 - ph * rise;
    note(c, x, y, size * (.7 + .5 * Math.sin(ph * Math.PI)), col, i % 2 === 0, -.25 + Math.sin(t + i) * .18, alpha * Math.sin(ph * Math.PI) * 1.25);
  }
}
function soundArcs(c: Ctx2, cx: number, cy: number, t: number, n = 5, side = 1, col: RGB = [255, 222, 144], maxr = 210, alpha = 1) {
  if (alpha <= 0) return; c.save(); c.strokeStyle = rgbC(col, .7 * alpha); c.lineWidth = 3;
  for (let i = 0; i < n; i++) {
    const rr = 28 + ((t * 34 + i * 36) % maxr), a = clamp(1 - rr / maxr, 0, 1) * alpha; if (a < .05) continue;
    c.globalAlpha = a;
    if (side >= 0) { c.beginPath(); c.arc(cx, cy, rr, -.55, .55); c.stroke(); }
    if (side <= 0) { c.beginPath(); c.arc(cx, cy, rr, Math.PI - .55, Math.PI + .55); c.stroke(); }
  }
  c.restore();
}

// ------------------------------------------------------------------ ship sprite & tiny crew
function shipSprite(coat: RGB): Canvas {
  const key = 'ship:' + coat.join(','); let art = SPR.get(key); if (art) return art;
  const { cv, ctx } = makeCanvas(600, 560), s = ctx as Ctx2;
  const dark = 'rgb(28,18,12)', hull = 'rgb(62,40,24)', hi = 'rgb(162,112,62)', trim = rgbC(shade(coat, .72)), cloth = 'rgb(232,220,192)', clothD = 'rgb(176,158,126)';
  line(s, 454, 402, 588, 352, dark, 9); line(s, 468, 398, 588, 354, hi, 2);
  poly(s, [[56, 392], [76, 344], [150, 344], [168, 384]], dark, 'rgb(20,12,8)', 3); poly(s, [[74, 350], [150, 350], [156, 372], [68, 372]], 'rgb(40,26,18)');
  circle(s, 0, 0, 0);
  for (const wx of [88, 116, 142]) { s.fillStyle = 'rgb(255,202,110)'; s.fillRect(wx, 356, 12, 16); rrect(s, wx - 2, 354, 16, 20, '', 'rgb(146,92,42)', 2, 3); }
  poly(s, [[58, 392], [112, 434], [134, 482], [420, 490], [502, 448], [548, 414], [506, 416], [442, 398], [164, 384]], hull, 'rgb(20,12,8)', 4);
  for (const [py, px0, px1] of [[418, 96, 492], [440, 120, 488], [462, 142, 470]] as Array<[number, number, number]>) line(s, px0, py, px1, py + 6, 'rgb(38,24,16)', 2);
  for (const fx of [150, 230, 320, 410, 470]) ell(s, fx, 486, 34, 7, 'rgb(158,192,216)');
  poly(s, [[104, 432], [136, 480], [418, 488], [498, 448], [462, 444], [420, 468], [160, 462]], 'rgb(42,28,18)');
  poly(s, [[64, 396], [112, 436], [134, 468], [424, 474], [504, 438], [500, 430], [420, 462], [140, 456], [112, 428], [70, 386]], trim, rgbC(shade(coat, .45)), 2);
  line(s, 86, 410, 500, 428, hi, 2); line(s, 96, 452, 470, 464, hi, 2);
  for (let i = 0; i < 5; i++) { const gx = 176 + i * 61, gy = 430 + Math.trunc(i * 1.4); rrect(s, gx - 4, gy - 4, 24, 21, 'rgb(18,11,8)', undefined, 1, 3); rrect(s, gx, gy, 16, 13, 'rgb(240,146,62)', undefined, 1, 2); rrect(s, gx + 4, gy + 3, 8, 7, 'rgb(255,222,142)', undefined, 1, 2); line(s, gx - 5, gy - 5, gx + 21, gy - 5, 'rgb(214,170,96)', 2); }
  line(s, 176, 392, 176, 232, dark, 9); line(s, 300, 410, 300, 64, dark, 12); line(s, 432, 406, 432, 172, dark, 9);
  line(s, 296, 404, 296, 74, hi, 2); line(s, 428, 400, 428, 184, hi, 2);
  for (const [mx, my, half, thick] of [[300, 128, 94, 14], [300, 226, 112, 17], [432, 204, 72, 12], [432, 262, 80, 13], [176, 262, 56, 10], [176, 300, 62, 11]]) {
    line(s, mx! - half!, my!, mx! + half!, my!, dark, 5);
    ell(s, mx! - half! + 6, my! - thick! * .5 + 3, half! * 2 - 12, thick!, clothD);
    ell(s, mx! - half! + 6, my! - thick! * .5, half! * 2 - 12, thick!, cloth);
    s.beginPath(); s.ellipse(mx!, my!, half! - 6, thick! * .5, 0, 0, TAU); s.strokeStyle = 'rgb(110,92,62)'; s.lineWidth = 2; s.stroke();
    s.beginPath(); s.ellipse(mx!, my! - thick! * .12, half! - 12, thick! * .28, 0, Math.PI + .4, TAU - .4); s.strokeStyle = 'rgba(255,250,232,.9)'; s.lineWidth = 2; s.stroke();
    for (let k = 0; k < 5; k++) { const bx = mx! - half! + 24 + k * (half! * 2 - 48) / 4; line(s, bx, my! - thick! * .4, bx, my! + thick! * .42, 'rgb(154,132,96)', 2); }
  }
  rrect(s, 266, 78, 68, 18, 'rgb(38,24,15)', undefined, 1, 4); rrect(s, 266, 78, 68, 18, '', 'rgb(16,10,6)', 2, 4); rrect(s, 266, 78, 68, 4, 'rgb(124,82,44)', undefined, 1, 2);
  for (const bx of [274, 288, 302, 316, 326]) line(s, bx, 96, bx + (bx - 300) * .08, 108, 'rgb(74,48,28)', 3);
  line(s, 268, 96, 332, 96, 'rgb(74,48,28)', 3);
  const rigging: Array<[number[], number[]]> = [[[300, 70], [96, 380]], [[300, 70], [506, 410]], [[432, 176], [548, 414]], [[176, 236], [70, 388]], [[176, 236], [300, 410]]];
  for (const [a, b] of rigging) line(s, a[0]!, a[1]!, b[0]!, b[1]!, 'rgb(76,62,50)', 1);
  poly(s, [[300, 64], [348, 72], [322, 86], [300, 82]], rgbC(coat), 'rgb(24,16,12)', 2);
  poly(s, [[432, 172], [468, 178], [450, 190], [432, 186]], rgbC(shade(coat, .8)));
  for (const [lx, ly] of [[112, 360], [516, 416]] as Array<[number, number]>) { circle(s, lx, ly, 5, 'rgb(255,224,128)'); circle(s, lx, ly, 7, undefined, 'rgb(80,54,28)', 2); }
  SPR.set(key, cv); return cv;
}
function ship(c: Ctx2, cx: number, cy: number, sc: number, flip: boolean, coat: RGB, t = 0, bob = 3) {
  const art = shipSprite(coat), yy = cy + Math.sin(t * 1.25 + (flip ? 1.7 : 0)) * bob * sc;
  glow(c, cx, yy + 56 * sc, 190 * sc, [8, 18, 38], .32);
  c.save(); c.translate(cx, yy); c.scale(flip ? -sc : sc, sc); c.drawImage(art as unknown as CanvasImageSource, -300, -430); c.restore();
  const d = flip ? -1 : 1;
  line(c, cx + 196 * sc * d, yy + 44 * sc, cx + 252 * sc * d, yy + 40 * sc, 'rgb(150,190,220)', Math.max(1, 2 * sc));
  line(c, cx - 210 * sc * d, yy + 48 * sc, cx - 158 * sc * d, yy + 50 * sc, 'rgb(120,166,198)', Math.max(1, 2 * sc));
  glow(c, cx - 188 * sc * d, yy - 70 * sc, 40 * sc, [255, 190, 92], .48);
  glow(c, cx + 216 * sc * d, yy - 14 * sc, 30 * sc, [255, 190, 92], .40);
  glow(c, cx - 300 * sc * d, yy - 350 * sc, 26 * sc, [255, 218, 146], .26);
  return yy;
}
function crow(c: Ctx2, sx: number, sy: number, sc: number) {
  const x = sx, y = sy, s = sc;
  rrect(c, x - 20 * s, y - 6 * s, 40 * s, 11 * s, 'rgb(38,24,15)', undefined, 1, 3);
  rrect(c, x - 20 * s, y - 6 * s, 40 * s, 11 * s, '', 'rgb(14,9,6)', 2, 3);
  line(c, x - 20 * s, y - 6 * s, x + 20 * s, y - 6 * s, 'rgb(124,82,44)', 2);
  poly(c, [[x - 8 * s, y - 4 * s], [x - 7 * s, y - 24 * s], [x + 6 * s, y - 24 * s], [x + 9 * s, y - 4 * s]], 'rgb(48,62,86)');
  circle(c, x, y - 29 * s, Math.max(2, 7 * s), 'rgb(228,178,130)');
  circle(c, x, y - 29 * s, Math.max(2, 7 * s), undefined, 'rgb(52,34,22)', Math.max(1, 1.6 * s));
  circle(c, x + 3 * s, y - 35 * s, Math.max(1, 2.6 * s), 'rgb(176,44,48)');
  poly(c, [[x - 10 * s, y - 33 * s], [x, y - 43 * s], [x + 10 * s, y - 33 * s]], 'rgb(44,32,28)');
  if (s >= .7) line(c, x + 5 * s, y - 20 * s, x + 18 * s, y - 26 * s, 'rgb(58,76,104)', Math.max(2, 3 * s));
}

// ------------------------------------------------------------------ pirates
type Arm = 'none' | 'up' | 'pull' | 'hat' | 'shake' | 'point' | 'bucket';
function pirate(c: Ctx2, x: number, y: number, sc: number, coat: RGB, hat: RGB = [52, 34, 24], o: { skin?: RGB; beard?: boolean; singing?: boolean; arm?: Arm; flip?: number; t?: number; hatOn?: boolean } = {}) {
  const s = sc, f = o.flip ?? 1, t = o.t ?? 0, skin = o.skin ?? [230, 180, 132], beard = o.beard ?? true, singing = o.singing ?? false, arm = o.arm ?? 'none', hatOn = o.hatOn ?? true;
  const cd = shade(coat, .68), cl = mix(coat, [255, 255, 255], .22), INK = 'rgb(24,16,12)';
  const breathe = Math.sin(t * 1.7 + x * .045) * 1.7 * s;
  const sway = Math.sin(t * 1.5 + x * .03 - .7) * 1.8 * s;
  const blink = ((t + x * .017) % 3.9 + 3.9) % 3.9 < .14;
  const coatPts: Array<[number, number]> = [[x - 26 * s, y], [x - 21 * s, y - 58 * s], [x - 9 * s, y - 78 * s], [x + 10 * s, y - 78 * s], [x + 23 * s, y - 58 * s], [x + 28 * s, y]];
  poly(c, coatPts, rgbC(coat), INK, Math.max(2, 3 * s));
  poly(c, [[x + 4 * s * f, y - 78 * s], [x + 23 * s * f, y - 58 * s], [x + 27 * s * f, y], [x + 8 * s * f, y]], rgbC(cd));
  poly(c, [[x - 10 * s, y - 76 * s], [x + 3 * s, y - 76 * s], [x + 6 * s, y - 22 * s], [x - 8 * s, y - 30 * s]], rgbC(cl));
  line(c, x - 19 * s, y - 58 * s, x - 24 * s, y - 10 * s, rgbC(mix(coat, [255, 255, 255], .45)), Math.max(1, 2 * s));
  rrect(c, x - 17 * s, y - 60 * s, 34 * s, 6 * s, 'rgb(232,204,140)', undefined, 1, 2);
  rrect(c, x - 6 * s, y - 54 * s, 12 * s, 10 * s, 'rgb(86,56,28)', INK, Math.max(1, 1.5 * s), 2);
  if (s >= .55) for (const byy of [-68, -48]) { circle(c, x - 3 * s, y + byy * s, Math.max(1, 1.9 * s), 'rgb(240,205,110)', INK, Math.max(1, 1.2 * s)); }
  const hx = x, hy = y - 98 * s + breathe;
  c.fillStyle = rgbC(skin); c.fillRect(hx - 7 * s, hy + 10 * s, 14 * s, 16 * s);
  ell(c, hx - 9 * s, hy + 12 * s, 18 * s, 8 * s, rgbC(shade(skin, .82)));
  circle(c, hx, hy, 14 * s, rgbC(skin), 'rgb(52,34,22)', Math.max(2, 2.5 * s));
  circle(c, hx + 7 * s * f, hy - 2 * s, 4 * s, rgbC(shade(skin, .86)));
  c.beginPath(); c.arc(hx + 7 * s * f, hy - 2 * s, 3 * s, 0, 3.2); c.strokeStyle = 'rgb(120,84,58)'; c.lineWidth = Math.max(1, 1.5 * s); c.stroke();
  const effort = arm === 'pull', awe = arm === 'up' || arm === 'hat' || arm === 'bucket', brow = 'rgb(56,38,30)';
  if (singing || awe) {
    line(c, hx - 10 * s, hy - 11 * s, hx - 1 * s, hy - 13.5 * s, brow, Math.max(2, 2.6 * s));
    line(c, hx + 1 * s, hy - 13.5 * s, hx + 10 * s, hy - 11 * s, brow, Math.max(2, 2.6 * s));
  } else if (effort) {
    line(c, hx - 10 * s, hy - 12.5 * s, hx - 1 * s, hy - 9.5 * s, brow, Math.max(2, 2.6 * s));
    line(c, hx + 1 * s, hy - 9.5 * s, hx + 10 * s, hy - 12.5 * s, brow, Math.max(2, 2.6 * s));
  } else {
    line(c, hx - 10 * s, hy - 11.5 * s, hx - 1 * s, hy - 12.5 * s, brow, Math.max(2, 2.2 * s));
    line(c, hx + 1 * s, hy - 12.5 * s, hx + 10 * s, hy - 11.5 * s, brow, Math.max(2, 2.2 * s));
  }
  if (singing) {
    for (const ex of [-5, 5]) {
      c.beginPath(); c.arc(hx + ex * s, hy - 4 * s, 4 * s, Math.PI, TAU); c.strokeStyle = 'rgb(40,28,24)'; c.lineWidth = 2; c.stroke();
      line(c, hx + ex * s - 6 * s, hy - 6 * s, hx + ex * s - 8 * s, hy - 8 * s, 'rgb(40,28,24)', Math.max(1, 1.5 * s));
    }
    const ph = Math.sin(t * 5.2), mw = 6 + 2.2 * ph;
    if (ph > .25) {
      const mh = 7 + 2.6 * ph;
      ell(c, hx - mw * s, hy + 3 * s, mw * 2 * s, mh * s, 'rgb(74,26,26)');
      ell(c, hx - mw * .7 * s, hy + 3.4 * s, mw * 1.4 * s, 2.4 * s, 'rgb(248,238,226)');
      ell(c, hx - mw * .4 * s, hy + 3 * s + mh * .55 * s, mw * .8 * s, 2.2 * s, 'rgb(196,84,84)');
    } else if (ph < -.35) {
      c.beginPath(); c.arc(hx, hy + 5.5 * s, 6 * s, .15, Math.PI - .15); c.strokeStyle = 'rgb(88,44,36)'; c.lineWidth = Math.max(1, 2 * s); c.stroke();
    } else ell(c, hx - mw * s, hy + 4 * s, mw * 2 * s, 4.5 * s, 'rgb(74,26,26)');
  } else if (blink) {
    for (const ex of [-5, 5]) line(c, hx + ex * s - 3 * s, hy - 3 * s, hx + ex * s + 3 * s, hy - 3 * s, 'rgb(26,20,18)', Math.max(1, 2 * s));
    if (effort) line(c, hx - 5 * s, hy + 6 * s, hx + 5 * s, hy + 6 * s, 'rgb(88,44,36)', Math.max(1, 2.2 * s));
    else if (awe) { c.beginPath(); c.arc(hx, hy + 6 * s, 5 * s, .15, Math.PI - .15); c.strokeStyle = 'rgb(88,44,36)'; c.lineWidth = Math.max(1, 2 * s); c.stroke(); }
    else line(c, hx - 5 * s, hy + 6 * s, hx + 5 * s, hy + 6 * s, 'rgb(88,44,36)', Math.max(1, 2 * s));
  } else {
    const po = (arm === 'point' || arm === 'shake') ? 1.3 * s * f : effort ? -1 * s : .5 * s * f;
    for (const ex of [-5, 5]) {
      circle(c, hx + ex * s + po, hy - 3 * s, Math.max(1, 1.9 * s), 'rgb(26,20,18)');
      if (s >= .8) circle(c, hx + ex * s + po - .7 * s, hy - 4 * s, Math.max(1, .7 * s), 'rgb(255,255,255)');
    }
    if (effort) line(c, hx - 5 * s, hy + 6 * s, hx + 5 * s, hy + 6 * s, 'rgb(88,44,36)', Math.max(1, 2.2 * s));
    else if (awe) { c.beginPath(); c.arc(hx, hy + 6 * s, 5 * s, .15, Math.PI - .15); c.strokeStyle = 'rgb(88,44,36)'; c.lineWidth = Math.max(1, 2 * s); c.stroke(); }
    else line(c, hx - 5 * s, hy + 6 * s, hx + 5 * s, hy + 6 * s, 'rgb(88,44,36)', Math.max(1, 2 * s));
  }
  if (beard) {
    const bpts: Array<[number, number]> = [[hx - 13 * s, hy + 2 * s], [hx + 13 * s, hy + 2 * s], [hx + 9 * s + sway, hy + 21 * s], [hx + 1 * s + sway, hy + 28 * s], [hx - 8 * s + sway, hy + 22 * s]];
    poly(c, bpts, s >= .8 ? 'rgb(226,220,208)' : 'rgb(196,188,174)', 'rgb(104,92,78)', Math.max(1, 2 * s));
    if (s >= .55) for (const dx of [-7, 0, 7]) line(c, hx + dx * s, hy + 12 * s, hx + dx * s + sway * .7, hy + 21 * s, 'rgb(168,158,144)', Math.max(1, 1.6 * s));
  }
  if (hatOn) {
    const hpts: Array<[number, number]> = [[hx - 25 * s, hy - 8 * s], [hx - 15 * s, hy - 22 * s], [hx + sway * .7, hy - 29 * s], [hx + 15 * s, hy - 22 * s], [hx + 25 * s, hy - 8 * s], [hx, hy - 14 * s]];
    poly(c, hpts, rgbC(hat), INK, Math.max(2, 2.5 * s));
    line(c, hx - 23 * s, hy - 9 * s, hx + 23 * s, hy - 9 * s, rgbC(mix(hat, [255, 214, 120], .55)), Math.max(2, 2.5 * s));
  } else {
    c.beginPath(); c.arc(hx, hy - 14 * s, 14 * s, .15, Math.PI - .15); c.strokeStyle = 'rgb(66,48,38)'; c.lineWidth = Math.max(2, 4 * s); c.stroke();
    for (const dx of [-7, 0, 7]) line(c, hx + dx * s, hy - 22 * s, hx + dx * s + sway * .5, hy - 14 * s, 'rgb(110,88,66)', Math.max(1, 1.6 * s));
  }
  const limb = (ax: number, ay: number, bx: number, by: number, w = 10) => {
    line(c, ax, ay, bx, by, INK, Math.max(3, w * s + Math.max(2, 2.5 * s)));
    line(c, ax, ay, bx, by, rgbC(coat), Math.max(3, w * s));
    line(c, ax, ay - 1.5 * s, bx, by - 1.5 * s, rgbC(mix(coat, [255, 255, 255], .3)), Math.max(1, 2 * s));
    circle(c, bx, by, Math.max(2, 6 * s), rgbC(skin), 'rgb(70,46,32)', Math.max(1, 1.5 * s));
  };
  const ay = y - 62 * s;
  if (arm === 'up') { limb(x - 18 * s, ay, x - 34 * s, y - 122 * s); limb(x + 18 * s, ay, x + 34 * s, y - 122 * s); }
  else if (arm === 'point') { limb(x + 18 * s * f, ay, x + 54 * s * f, y - 94 * s); limb(x - 18 * s * f, ay, x - 26 * s * f, y - 28 * s); }
  else if (arm === 'hat') {
    limb(x + 18 * s * f, ay, x + 28 * s * f, hy - 42 * s); limb(x - 18 * s * f, ay, x - 26 * s * f, y - 28 * s);
    const hpts2: Array<[number, number]> = [[x + 16 * s * f, hy - 48 * s], [x + 28 * s * f, hy - 62 * s], [x + 44 * s * f, hy - 46 * s], [x + 28 * s * f, hy - 42 * s]];
    poly(c, hpts2, 'rgb(52,34,24)', INK, Math.max(1, 2 * s));
    line(c, x + 18 * s * f, hy - 47 * s, x + 42 * s * f, hy - 46 * s, 'rgb(255,214,120)', Math.max(2, 2.5 * s));
  } else if (arm === 'pull') {
    const tug = Math.sin(t * 4.2) * 5 * s; limb(x - 18 * s, ay, x - 56 * s + tug, ay - 14 * s); limb(x + 18 * s, ay, x - 48 * s + tug, ay - 30 * s);
  } else if (arm === 'shake') { limb(x + 18 * s * f, ay - 6 * s, x + 48 * s * f, ay - 18 * s); limb(x - 18 * s * f, ay, x - 30 * s * f, y - 26 * s); }
  else if (arm === 'bucket') { const bob2 = Math.sin(t * 1.8) * 3 * s; limb(x - 12 * s, ay, x - 36 * s, y - 122 * s + bob2); limb(x + 12 * s, ay, x - 8 * s, y - 130 * s + bob2); }
  else { limb(x - 18 * s, ay, x - 29 * s, y - 26 * s); limb(x + 18 * s, ay, x + 30 * s, y - 26 * s); }
}

function bucket(c: Ctx2, cx: number, cy: number, sc: number, angle = 0, water = true, alpha = 1) {
  c.save(); c.globalAlpha *= alpha; c.translate(cx, cy); c.rotate(angle); c.scale(sc, sc);
  const body: Array<[number, number]> = [[-34, -34], [34, -34], [24, 36], [-24, 36]];
  poly(c, body, 'rgb(112,72,36)', 'rgb(24,16,12)', 3);
  poly(c, [[-34, -34], [-20, -34], [-14, 36], [-24, 36]], 'rgb(156,106,54)');
  for (const lx of [-20, -7, 7, 20]) line(c, lx, -32, lx * .72, 34, 'rgb(74,48,26)', 3);
  line(c, -28, -6, 28, -6, 'rgb(64,42,22)', 4); line(c, -28, -9, 28, -9, 'rgb(176,142,98)', 2);
  line(c, -25, 18, 25, 18, 'rgb(64,42,22)', 4); line(c, -25, 15, 25, 15, 'rgb(176,142,98)', 2);
  line(c, -34, -34, 34, -34, 'rgb(208,170,96)', 3);
  c.beginPath(); c.arc(0, -34, 38, Math.PI + .15, TAU - .15); c.strokeStyle = 'rgb(56,40,28)'; c.lineWidth = 4; c.stroke();
  c.beginPath(); c.arc(0, -36, 38, Math.PI + .3, TAU - .3); c.strokeStyle = 'rgb(150,128,96)'; c.lineWidth = 1.5; c.stroke();
  if (water) {
    const ww = Math.max(.4, Math.abs(Math.cos(angle)));
    ell(c, -30 * ww - Math.sin(angle) * -4, -42, 60 * ww, 16, 'rgb(118,184,216)');
    ell(c, -18 * ww - Math.sin(angle) * -4, -38, 36 * ww, 6, 'rgb(180,232,246)');
  }
  c.restore();
}

function waterArc(c: Ctx2, x0: number, y0: number, x1: number, y1: number, u: number, alpha = 1) {
  if (alpha <= 0 || u < 0) return; c.save(); c.globalAlpha *= clamp(alpha, 0, 1);
  const midx = (x0 + x1) / 2 + 40, midy = Math.min(y0, y1) - 60;
  const pt = (t: number): [number, number] => [(1 - t) ** 2 * x0 + 2 * (1 - t) * t * midx + t * t * x1, (1 - t) ** 2 * y0 + 2 * (1 - t) * t * midy + t * t * y1];
  const reach = clamp(u / .45, 0, 1);
  for (let seg = 0; seg < 10; seg++) {
    const t0 = .10 + seg * .088 * reach, t1 = t0 + .075 * reach; if (t1 > 1) break;
    const wdt = Math.max(2, Math.trunc(14 * (1 - t0) + 4));
    const [ax, ay] = pt(t0), [bx, by] = pt(t1);
    line(c, ax, ay, bx, by, 'rgba(126,194,226,.75)', wdt);
    line(c, ax, ay, bx, by, 'rgba(226,246,255,.59)', Math.max(1, wdt >> 2));
  }
  for (let i = 0; i < 22; i++) {
    const ph = ((i * .097 + u * 1.9) % 1 + 1) % 1; if (ph > Math.min(1, u / .45)) continue;
    const [x, y] = pt(ph), r = (2 + (i % 4) * 1.3) * (.6 + ph * .8);
    circle(c, x, y, r, rgb(150, 214, 242));
    if (i % 3 === 0) line(c, x - r, y - r * .3, x + r * .4, y - r * .5, 'rgba(226,246,255,.8)', 2);
  }
  if (u < 1) {
    const k = 1 - u;
    for (let i = 0; i < 5; i++) {
      const ang = -Math.PI * (.18 + .64 * i / 4), ln = (16 + (i % 3) * 9) * k + 6;
      const tx = x1 + Math.cos(ang) * ln, ty = y1 + Math.sin(ang) * ln;
      line(c, x1, y1, tx, ty, `rgba(210,242,252,${.82 * k})`, 3);
      circle(c, tx, ty, Math.max(1, 2 + (i % 2)), `rgba(226,248,255,${.86 * k})`);
    }
  }
  c.restore();
}

function steam(c: Ctx2, x: number, y: number, u: number, alpha: number, t: number, height = 170, spread = 70, n = 14) {
  if (alpha <= 0 || u < 0) return;
  for (let i = 0; i < n; i++) {
    const ph = ((i * .173 + u * (.20 + (i % 3) * .03)) % 1 + 1) % 1;
    const sx = x + Math.sin(i * 2.1 + u * 1.4 + ph * 3.0) * spread * (.25 + ph * .9), sy = y - ph * height - (i % 4) * 6;
    const r = 9 + ph * 26 + (i % 5) * 3, a = (1 - ph) * .34 * alpha * Math.min(1, u * 1.4);
    glow(c, sx, sy, r, [226, 238, 248], a); glow(c, sx + Math.sin(i + t) * 6, sy - r * .2, r * .55, [248, 252, 255], a * .8);
    if (ph < .72) {
      c.save(); c.strokeStyle = `rgba(248,252,255,${a * .47})`; c.lineWidth = 2;
      c.beginPath(); c.ellipse(sx, sy - r * .35, r * .7, r * .6, 0, 3.5 + .3 * Math.sin(i + t), 6.1); c.stroke(); c.restore();
    }
  }
}

function fuse(c: Ctx2, x: number, y: number, t: number, lit = 1, sc = 1) {
  c.beginPath(); c.arc(x, y, 43 * sc, .2, 2.7); c.strokeStyle = 'rgb(34,28,24)'; c.lineWidth = Math.max(2, 6 * sc); c.stroke();
  c.beginPath(); c.arc(x - 2 * sc, y - 2 * sc, 41 * sc, .5, 2.0); c.strokeStyle = 'rgb(118,112,104)'; c.lineWidth = Math.max(1, 2 * sc); c.stroke();
  circle(c, x - 38 * sc, y - 4 * sc, 7 * sc, 'rgb(74,58,40)');
  const cord = rgbC(mix([28, 24, 22], [126, 84, 42], lit)); line(c, x + 18 * sc, y - 14 * sc, x + 38 * sc, y + 2 * sc, cord, Math.max(3, 8 * sc)); circle(c, x + 38 * sc, y + 2 * sc, 7 * sc, cord);
  if (lit > .02) {
    const fl = .8 + .2 * Math.sin(t * 17) * Math.sin(t * 7.3);
    glow(c, x + 38 * sc, y + 2 * sc, 46 * sc * fl, [255, 150, 54], .72 * lit); glow(c, x + 38 * sc, y + 2 * sc, 20 * sc * fl, [255, 232, 150], .95 * lit);
    circle(c, x + 38 * sc, y + 2 * sc, Math.max(2, 4 * sc * fl), 'rgb(255,246,206)');
    for (let i = 0; i < 4; i++) { const px = x + 44 * sc + Math.sin(t * 2 + i) * 8 * sc, py = y - 8 * sc - i * 16 * sc; circle(c, px, py, Math.max(2, (7 - i) * sc), rgbC(mix([180, 120, 70], [30, 30, 36], i / 4))); }
    c.save(); c.strokeStyle = 'rgb(150,140,128)'; c.lineWidth = 2; c.beginPath(); c.ellipse(x + 43 * sc, y - 33 * sc, 13 * sc, 15 * sc, 0, .4, 4.2); c.stroke(); c.restore();
    for (let i = 0; i < 3; i++) {
      const px = x + 40 * sc + Math.sin(t * 3 + i * 2.1) * 9 * sc, py = y + 6 * sc + ((t * 34 + i * 17) % 36) * sc;
      circle(c, px, py, Math.max(1, (2.2 - i * .4) * sc), 'rgb(255,186,92)');
    }
  } else {
    glow(c, x + 38 * sc, y + 2 * sc, 16 * sc, [150, 190, 214], .22);
    line(c, x + 20 * sc, y - 12 * sc, x + 36 * sc, y, 'rgb(170,210,232)', Math.max(1, 2 * sc));
  }
}

// ------------------------------------------------------------------ Scene 1: two ships in the silent night
function sceneWide(c: Ctx2, t: number, alpha: number) {
  if (alpha <= 0) return; c.save(); c.globalAlpha = clamp(alpha, 0, 1);
  nightSea(c, t, 438, [1010, 110], 24, 1, 1010);
  ship(c, 322, 548, 1.02, false, [58, 110, 176], t); ship(c, 962, 544, 1.02, true, [176, 54, 54], t);
  crow(c, 322, 548 - 352 * 1.02 + 2, .95); crow(c, 962, 544 - 352 * 1.02 + 2, .95);
  for (const [lx, col] of [[150, [255, 190, 92]], [1130, [255, 150, 100]]] as Array<[number, RGB]>) {
    glow(c, lx, 512, 80, col, .16);
    for (let i = 0; i < 7; i++) { const yy = 498 + i * 13, ww = 10 + i * 6 + 4 * Math.sin(t * 2 + i); ell(c, lx - ww, yy, ww * 2, 3, rgbC(mix([22, 50, 84], col, .45 - i * .045))); }
  }
  if (t > 4.7) { const a = ease(clamp((t - 4.7) / 1.1, 0, 1)); soundArcs(c, 322, 200, t, 4, 1, [255, 222, 144], 190, a * .9); noteFloat(c, t, 330, 190, 5, 95, 170, 15, a * .95); }
  title(c, "THE ANGELS' SONG", 'Peace on Earth, Goodwill to Men', windowA(t, .25, 7.2, .5, .45), 68, 44);
  T(c, 'Christmas night  ·  two rival crews closed for battle', CW / 2, 130, 20, 'rgb(206,224,246)', { italic: true, align: 'center', alpha: windowA(t, 1.0, 7.0, .5, .45) });
  lyric(c, ['“Hark! the herald angels sing...”'], windowA(t, 4.8, 7.3, .5, .5), 590, 26);
  caption(c, ["Christmas night. Two rival crews closed for battle, every cannon run out and every match-cord lit — and then a single rough voice broke the silence from the crow's nest."], windowA(t, 1.45, 7.1, .5, .45));
  c.restore();
}

// ------------------------------------------------------------------ Scene 2: the lone voice in the crow's nest
function feather(c: Ctx2, bx: number, by: number, ang: number, ln: number, th: number, col: string, edge?: string) {
  const dx = Math.cos(ang), dy = Math.sin(ang), nx = -dy, ny = dx, tipx = bx + dx * ln, tipy = by + dy * ln;
  const p1: [number, number] = [bx + nx * th * .45, by + ny * th * .45];
  const p2: [number, number] = [bx - nx * th * .45, by - ny * th * .45];
  const m1: [number, number] = [bx + dx * ln * .52 + nx * th * .58, by + dy * ln * .52 + ny * th * .58];
  const m2: [number, number] = [bx + dx * ln * .52 - nx * th * .58, by + dy * ln * .52 - ny * th * .58];
  const p3: [number, number] = [tipx - nx * th * .14, tipy - ny * th * .14];
  const p4: [number, number] = [tipx + nx * th * .14, tipy + ny * th * .14];
  const ptip: [number, number] = [tipx + dx * th * .8, tipy + dy * th * .8];
  poly(c, [p1, m1, p3, ptip, p4, m2, p2], col);
  if (edge) {
    line(c, bx + dx * ln * .2, by + dy * ln * .2, tipx, tipy, edge, 2);
    line(c, p1[0], p1[1], m1[0], m1[1], edge, 1);
    line(c, p2[0], p2[1], m2[0], m2[1], edge, 1);
  }
}

function faintAngels(c: Ctx2, t: number, alpha: number) {
  if (alpha <= 0) return; c.save(); c.globalAlpha *= alpha;
  const host: Array<[number, number, number, number]> = [[455, 196, .62, 0], [610, 150, .78, 1.2], [788, 184, .66, 2.4]];
  const rows: Array<[number, number, number, number]> = [[168, -.10, 46, .42], [160, -.36, 42, .54], [142, -.60, 36, .64], [114, -.84, 30, .72]];
  for (const [ax, ay, sc, ph] of host) {
    const bob = Math.sin(t * 1.15 + ph) * 7; glow(c, ax, ay + bob, 96 * sc, [255, 232, 170], .20);
    for (const f of [-1, 1]) for (const [ln, ang, th, a] of rows) {
      const dx = Math.cos(ang) * f, dy = Math.sin(ang), nx = -dy * f, ny = dx * f;
      const bx = ax + f * 18 * sc, by = ay + 6 + bob;
      const tip: [number, number] = [bx + dx * ln * sc, by + dy * ln * sc];
      const m1: [number, number] = [bx + dx * ln * sc * .5 + nx * th * sc * .62, by + dy * ln * sc * .5 + ny * th * sc * .62];
      const m2: [number, number] = [bx + dx * ln * sc * .5 - nx * th * sc * .62, by + dy * ln * sc * .5 - ny * th * sc * .62];
      const b1: [number, number] = [bx + nx * th * sc * .3, by + ny * th * sc * .3];
      const b2: [number, number] = [bx - nx * th * sc * .3, by - ny * th * sc * .3];
      poly(c, [b1, m1, tip, m2, b2], `rgba(255,236,176,${a})`);
      line(c, bx + dx * ln * sc * .18, by + dy * ln * sc * .18, tip[0], tip[1], `rgba(255,250,226,${a * .75})`, Math.max(1, 2 * sc));
      const tip2: [number, number] = [bx + dx * ln * sc * .55, by + dy * ln * sc * .55 - 4 * sc];
      poly(c, [b1, [bx + dx * ln * sc * .3 + nx * th * sc * .3, by + dy * ln * sc * .3 + ny * th * sc * .3], tip2, [bx + dx * ln * sc * .3 - nx * th * sc * .3, by + dy * ln * sc * .3 - ny * th * sc * .3], b2], `rgba(255,250,226,${a * .55})`);
    }
    poly(c, [[ax - 16 * sc, ay + 96 * sc + bob], [ax - 10 * sc, ay + 14 * sc + bob], [ax, ay - 4 * sc + bob], [ax + 12 * sc, ay + 16 * sc + bob], [ax + 20 * sc, ay + 96 * sc + bob]], 'rgba(255,244,208,.68)', 'rgba(196,162,92,.8)', Math.max(1, 2 * sc));
    circle(c, ax, ay - 20 * sc + bob, 10 * sc, 'rgba(255,244,208,.72)');
    circle(c, ax, ay - 24 * sc + bob, 17 * sc, undefined, 'rgba(255,226,142,.85)', Math.max(1, 2 * sc));
    ell(c, ax - 19 * sc, ay - 33 * sc + bob, 38 * sc, 14 * sc, undefined, 'rgba(255,232,160,.6)', Math.max(1, 2 * sc));
    for (const ex of [-4.5, 4.5]) {
      c.beginPath(); c.ellipse(ax + ex * sc, ay - 22 * sc + bob, 2.6 * sc, 2 * sc, 0, 3.4, 6.0);
      c.strokeStyle = 'rgba(140,104,62,.85)'; c.lineWidth = Math.max(1, 1.4 * sc); c.stroke();
    }
    line(c, ax - 10 * sc, ay + 12 * sc + bob, ax - 34 * sc, ay - 18 * sc + bob, 'rgba(255,244,208,.62)', Math.max(2, 4 * sc));
    line(c, ax + 10 * sc, ay + 12 * sc + bob, ax + 34 * sc, ay - 18 * sc + bob, 'rgba(255,244,208,.62)', Math.max(2, 4 * sc));
  }
  c.restore();
}

function sceneCrowsNest(c: Ctx2, t: number, alpha: number) {
  if (alpha <= 0) return; c.save(); c.globalAlpha = clamp(alpha, 0, 1);
  nightSea(c, t, 626, [1040, 118], 28, 1, 1040); faintAngels(c, t, windowA(t, 8.7, 15.2, 1.1, 1.0) * .85);
  for (let i = 0; i < 7; i++) glow(c, 100 + i * 185 + Math.sin(t * .5 + i) * 22, 300 + (i % 3) * 90 + Math.sin(t * .7 + i * 1.3) * 8, 130 + (i % 2) * 40, [62, 82, 118], .13);
  ship(c, 190, 630, .35, false, [58, 110, 176], t);
  const mx = 640;
  c.fillStyle = 'rgb(44,28,17)'; c.fillRect(mx - 22, 440, 44, 300); c.fillStyle = 'rgb(86,56,32)'; c.fillRect(mx - 15, 446, 10, 292); c.fillStyle = 'rgb(30,20,13)'; c.fillRect(mx + 14, 446, 8, 292);
  for (let yy = 474; yy < 720; yy += 54) line(c, mx - 20, yy, mx + 20, yy, 'rgb(30,20,13)', 3);
  for (const [rx, ry] of [[mx - 285, 720], [mx + 310, 720], [mx - 370, 626], [mx + 366, 626]] as Array<[number, number]>) { line(c, mx - 20, 470, rx, ry, 'rgb(78,64,48)', 3); line(c, mx - 20, 470, rx + 2, ry, 'rgb(118,102,80)', 1); }
  glow(c, mx, 480, 180, [255, 196, 104], .16);
  ell(c, mx - 160, 428, 320, 56, 'rgb(26,16,10)'); ell(c, mx - 160, 420, 320, 52, 'rgb(88,56,30)');
  const sx = mx - 4, sy = 500;
  const breathe = Math.sin(t * 1.5) * 2.0, sway = Math.sin(t * 1.5 - .8) * 3.0;
  const hx = sx, hy = sy - 116 + breathe;
  poly(c, [[sx - 104, sy + 42], [sx - 94, sy - 46], [sx - 38, sy - 82], [sx + 44, sy - 82], [sx + 98, sy - 44], [sx + 112, sy + 42]], 'rgb(52,74,102)', 'rgb(24,36,58)', 4);
  poly(c, [[sx - 26, sy - 78 + breathe], [sx, sy - 48 + breathe], [sx + 26, sy - 78 + breathe], [sx + 12, sy - 83 + breathe], [sx, sy - 64 + breathe], [sx - 12, sy - 83 + breathe]], 'rgb(28,42,68)');
  line(c, sx - 84, sy - 38, sx - 52, sy - 72, 'rgb(150,175,210)', 3);
  for (const byy of [-34, -12, 10]) { circle(c, sx - 4, sy + byy, 4, 'rgb(240,205,110)', 'rgb(24,36,58)', 2); }
  c.fillStyle = 'rgb(84,102,132)'; c.fillRect(sx - 78, sy - 16, 36, 30);
  rrect(c, sx - 78, sy - 16, 36, 30, '', 'rgb(220,200,150)', 2, 0);
  for (let i = 0; i < 4; i++) { line(c, sx - 74 + i * 9, sy - 13, sx - 70 + i * 9, sy - 13, 'rgb(220,200,150)', 2); line(c, sx - 74 + i * 9, sy + 11, sx - 70 + i * 9, sy + 11, 'rgb(220,200,150)', 2); }
  poly(c, [[sx + 12, sy - 80], [sx + 44, sy - 82], [sx + 98, sy - 44], [sx + 112, sy + 42], [sx + 52, sy + 42]], 'rgb(40,58,84)');
  poly(c, [[sx - 88, sy - 44], [sx - 38, sy - 80], [sx - 22, sy - 76], [sx - 64, sy - 22], [sx - 70, sy + 36], [sx - 96, sy + 36]], 'rgb(68,92,122)');
  rrect(c, hx - 22, hy + 22, 44, 40, 'rgb(196,146,104)', undefined, 1, 10);
  circle(c, hx, hy + 34, 40, 'rgb(196,146,104)');
  circle(c, hx, hy, 54, 'rgb(226,174,126)'); circle(c, hx + 34, hy + 4, 18, 'rgb(204,150,104)'); ell(c, hx - 42, hy - 20, 42, 34, 'rgb(236,186,138)');
  ell(c, hx - 40, hy + 2, 27, 17, 'rgb(240,172,128)');
  circle(c, hx - 52, hy + 8, 10, 'rgb(206,150,104)');
  c.beginPath(); c.arc(hx - 52, hy + 8, 6, 3.4, 5.8); c.strokeStyle = 'rgb(120,84,58)'; c.lineWidth = 3; c.stroke();
  circle(c, hx, hy, 54, undefined, 'rgb(52,34,22)', 3);
  line(c, hx - 34, hy - 24, hx - 8, hy - 31, 'rgb(88,62,44)', 6); line(c, hx + 8, hy - 31, hx + 34, hy - 24, 'rgb(88,62,44)', 6);
  for (const [ex, a1, a2] of [[hx - 34, 3.4, 6.0], [hx + 8, 3.4, 6.0]] as Array<[number, number, number]>) { c.beginPath(); c.ellipse(ex + 13, hy - 19, 13, 9, 0, a1, a2); c.strokeStyle = 'rgb(66,46,34)'; c.lineWidth = 4; c.stroke(); }
  line(c, hx - 30, hy - 20, hx - 38, hy - 26, 'rgb(66,46,34)', 3); line(c, hx + 30, hy - 20, hx + 38, hy - 26, 'rgb(66,46,34)', 3);
  c.beginPath(); c.ellipse(hx - 43, hy, 13, 48, 0, 1.7, 4.6); c.strokeStyle = 'rgb(110,150,190)'; c.lineWidth = 2; c.stroke();
  poly(c, [[hx - 4, hy - 12], [hx + 12, hy - 12], [hx + 18, hy + 8], [hx + 2, hy + 16], [hx - 10, hy + 6]], 'rgb(206,150,102)');
  line(c, hx - 6, hy - 12, hx - 12, hy + 6, 'rgb(150,104,70)', 3);
  const bpts: Array<[number, number]> = [[hx - 50, hy + 12], [hx - 38, hy + 46], [hx - 12 + sway * .4, hy + 62], [hx + 14 + sway, hy + 62], [hx + 42 + sway, hy + 46], [hx + 54, hy + 10], [hx + 34, hy + 26], [hx + 10, hy + 32], [hx - 12, hy + 32], [hx - 34, hy + 24]];
  poly(c, bpts, 'rgb(222,216,204)', 'rgb(110,100,88)', 3);
  poly(c, [[hx - 42, hy + 26], [hx - 24, hy + 44], [hx - 8 + sway * .5, hy + 54], [hx - 16, hy + 32]], 'rgb(192,184,170)');
  for (const dx of [-28, -12, 4, 20, 34]) line(c, hx + dx, hy + 30, hx + dx + sway * .8, hy + 52, 'rgb(202,196,184)', 3);
  const mw = 19 + 7 * Math.sin(t * 5.6), mh = 16 + 8 * Math.sin(t * 5.6);
  ell(c, hx - mw, hy + 18, mw * 2, mh, 'rgb(66,24,24)'); ell(c, hx - mw * .72, hy + 19, mw * 1.44, 5, 'rgb(248,238,224)'); ell(c, hx - mw * .42, hy + 18 + mh - 7, mw * .84, 6, 'rgb(184,76,76)'); ell(c, hx - mw, hy + 18, mw * 2, mh, undefined, 'rgb(52,20,20)', 3);
  const band: Array<[number, number]> = [[hx - 56, hy - 26], [hx - 34, hy - 58], [hx, hy - 68], [hx + 34, hy - 58], [hx + 56, hy - 26], [hx + 28, hy - 36], [hx, hy - 40], [hx - 28, hy - 36]];
  poly(c, band, 'rgb(176,44,48)', 'rgb(90,20,24)', 3);
  poly(c, [[hx - 54, hy - 26], [hx - 34, hy - 56], [hx, hy - 66], [hx + 10, hy - 62], [hx - 22, hy - 50], [hx - 40, hy - 24]], 'rgb(212,62,62)');
  for (const [fx, fy] of [[-40, -48], [-14, -56], [14, -54], [38, -44]] as Array<[number, number]>) circle(c, hx + fx, hy + fy, 3, 'rgb(250,190,170)');
  line(c, hx - 42, hy - 36, hx - 18, hy - 52, 'rgb(120,28,34)', 3);
  line(c, hx + 2, hy - 56, hx + 24, hy - 42, 'rgb(120,28,34)', 3);
  poly(c, [[hx + 48, hy - 34], [hx + 82 + sway, hy - 22], [hx + 58 + sway, hy - 6], [hx + 66 + sway, hy + 16], [hx + 44, hy - 12]], 'rgb(146,34,40)');
  circle(c, hx + 52, hy - 16, 10, 'rgb(146,34,40)', 'rgb(90,20,24)', 3);
  poly(c, [[hx - 92, sy - 30], [hx - 134, sy + 8], [hx - 152, sy + 40], [hx - 132, sy + 58], [hx - 100, sy + 34], [hx - 74, sy + 8]], 'rgb(52,74,102)', 'rgb(24,36,58)', 3);
  circle(c, hx - 142, sy + 52, 20, 'rgb(226,174,126)', 'rgb(70,46,32)', 3);
  for (const dx of [-11, 0, 11]) line(c, hx - 142 + dx, sy + 62, hx - 146 + dx, sy + 78, 'rgb(186,134,94)', 3);
  poly(c, [[mx - 156, 468], [mx - 142, 574], [mx - 108, 602], [mx + 104, 602], [mx + 142, 574], [mx + 158, 468]], 'rgb(78,48,26)');
  for (let k = -4; k <= 4; k++) {
    const xt = mx + k * 34, xb = mx + k * 28; poly(c, [[xt - 17, 470], [xt + 17, 470], [xb + 14, 598], [xb - 14, 598]], k % 2 === 0 ? 'rgb(112,72,38)' : 'rgb(94,58,30)');
    line(c, xt + 17, 472, xb + 14, 596, 'rgb(58,36,20)', 3);
  }
  for (const [ry, th] of [[512, 9], [558, 9]] as Array<[number, number]>) {
    c.beginPath(); for (let i = 0; i <= 20; i++) { const px = mx - 158 + i * 16, py = ry + Math.sin(i * .35) * 4; i ? c.lineTo(px, py) : c.moveTo(px, py); }
    c.strokeStyle = 'rgb(48,30,18)'; c.lineWidth = th; c.stroke(); c.strokeStyle = 'rgb(136,92,48)'; c.lineWidth = 3; c.stroke();
  }
  rrect(c, mx - 168, 452, 336, 32, 'rgb(46,28,16)', undefined, 1, 12); rrect(c, mx - 162, 456, 324, 9, 'rgb(130,86,44)', undefined, 1, 6);
  const lx = mx + 196 + Math.sin(t * 1.15) * 5, ly = 386; line(c, mx + 40, 330, lx, ly - 28, 'rgb(38,28,22)', 3);
  glow(c, lx, ly, 104, [255, 202, 104], .48); glow(c, lx, ly, 46, [255, 236, 176], .75); circle(c, lx, ly, 17, 'rgb(255,230,148)');
  ell(c, lx - 4, ly - 10, 8, 14, 'rgb(255,252,220)');
  for (const dx of [-9, 9]) line(c, lx + dx, ly - 18, lx + dx, ly + 18, 'rgb(56,40,26)', 2);
  circle(c, lx, ly, 24, undefined, 'rgb(56,40,26)', 4); line(c, lx - 16, ly - 22, lx + 16, ly - 22, 'rgb(56,40,26)', 4); line(c, lx - 14, ly + 22, lx + 14, ly + 22, 'rgb(56,40,26)', 4);
  glow(c, hx + 60, hy + 6, 120, [255, 206, 120], .12);
  const bph = (t * .55) % 1;
  if (bph < .65) glow(c, hx + 34 + bph * 66, hy + 26 - bph * 16, 6 + bph * 15, [230, 242, 255], (1 - bph) * .30);
  soundArcs(c, hx + 80, hy - 10, t, 6, 1, [255, 222, 144], 260, .85); noteFloat(c, t, hx + 120, hy - 20, 9, 190, 320, 19, 1);
  title(c, "A LONE VOICE IN THE CROW'S NEST", 'high above the sleeping ships — like an angel over the sea', windowA(t, 7.65, 15.1, .6, .5), 64, 34);
  lyric(c, ['“Hark! the herald angels sing,', "‘Glory to the new-born King!’”"], windowA(t, 8.1, 15.1, .5, .5), 574, 25);
  caption(c, ["High in the rigging, one rough old sailor sang. His voice was cracked and salt-worn, yet it rose through the dark like the angels the carol tells of."], windowA(t, 8.6, 14.9, .5, .45));
  c.restore();
}

// ------------------------------------------------------------------ Scene 3: the rival crew joins in harmony
function sceneHarmony(c: Ctx2, t: number, alpha: number) {
  if (alpha <= 0) return; c.save(); c.globalAlpha = clamp(alpha, 0, 1);
  nightSea(c, t, 452, [640, 114], 22, 1, 640, .3);
  const bob = Math.sin(t * 1.25) * 3, cyL = 548, cyR = 548;
  ship(c, 286, cyL, 1.12, false, [58, 110, 176], t); ship(c, 994, cyR, 1.12, true, [176, 54, 54], t);
  const deckL = cyL - 38 * 1.12 + bob, deckR = cyR - 38 * 1.12 - bob;
  pirate(c, 178, deckL + 4, .62, [58, 110, 176], [32, 46, 72], { beard: true, singing: true, arm: 'hat', flip: 1, t });
  pirate(c, 262, deckL + 8, .68, [74, 128, 194], [46, 54, 70], { beard: false, singing: true, arm: 'up', flip: 1, t });
  pirate(c, 340, deckL + 2, .58, [48, 94, 156], [38, 40, 48], { beard: true, singing: true, arm: 'none', flip: 1, t });
  pirate(c, 872, deckR + 2, .62, [176, 54, 54], [54, 30, 28], { beard: true, singing: true, arm: 'none', flip: -1, t });
  pirate(c, 952, deckR + 8, .70, [194, 72, 68], [64, 36, 32], { beard: false, singing: true, arm: 'hat', flip: -1, t });
  pirate(c, 1046, deckR + 8, .62, [154, 44, 46], [44, 28, 28], { beard: true, singing: true, arm: 'up', flip: -1, t });
  for (const [lx, ly] of [[162, deckL - 44], [386, deckL - 14], [1106, deckR - 14], [814, deckR - 44]] as Array<[number, number]>) {
    glow(c, lx, ly, 46, [255, 200, 100], .55); circle(c, lx, ly, 7, 'rgb(255,228,150)');
    rrect(c, lx - 8, ly - 10, 16, 20, '', 'rgb(60,42,24)', 2, 3);
    line(c, lx, ly - 9, lx, ly + 9, 'rgb(80,54,28)', 2); line(c, lx - 7, ly, lx + 7, ly, 'rgb(80,54,28)', 2);
  }
  crow(c, 286, cyL - 352 * 1.12 + 2, 1.0); crow(c, 994, cyR - 352 * 1.12 + 2, 1.0);
  soundArcs(c, 286, cyL - 392, t, 5, 1, [255, 222, 144], 250, .95); soundArcs(c, 994, cyR - 392, t, 5, -1, [255, 222, 144], 250, .95);
  c.save(); c.lineWidth = 3;
  for (let k = 0; k < 3; k++) {
    const off = (k - 1) * 26; c.beginPath();
    for (let i = 0; i <= 40; i++) { const u = i / 40, x = 286 + u * (994 - 286), y = 196 + off * Math.sin(u * Math.PI) + Math.sin(u * Math.PI * 3 + t * 1.4 + k) * 10 - 74 * Math.sin(u * Math.PI); i ? c.lineTo(x, y) : c.moveTo(x, y); }
    c.strokeStyle = k === 1 ? 'rgba(255,224,144,.32)' : 'rgba(255,224,144,.20)'; c.lineWidth = k === 1 ? 3 : 2; c.stroke();
  }
  c.restore();
  for (let i = 0; i < 9; i++) {
    const u = (t * .11 + i * .117) % 1, x = 286 + u * (994 - 286), y = 196 - 72 * Math.sin(u * Math.PI) + Math.sin(u * 9 + t * 1.6 + i) * 22;
    note(c, x, y, 16 + (i % 3) * 3, 'rgb(255,230,156)', i % 2 === 0, -.24 + Math.sin(t + i) * .18, Math.sin(u * Math.PI) * 1.15);
  }
  glow(c, 640, 180, 190, [255, 226, 150], .12 + .04 * Math.sin(t * 1.7));
  for (let i = 0; i < 8; i++) { const ang = i * TAU / 8 + t * .1, ln = 66 + 12 * Math.sin(t * 1.5 + i); line(c, 640, 180, 640 + Math.cos(ang) * ln, 180 + Math.sin(ang) * ln, 'rgb(255,232,164)', 1); }
  title(c, 'THE RIVAL CREW JOINS IN HARMONY', 'one by one, the guns are forgotten', windowA(t, 15.1, 23.05, .55, .5), 64, 33);
  lyric(c, ['“Peace on earth, and mercy mild —', 'God and sinners reconciled!”'], windowA(t, 15.45, 23.05, .5, .5), 572, 26);
  caption(c, ['Across the water the rival crew heard him. One by one they lowered their pistols, lifted their lanterns, and added their voices to the song.'], windowA(t, 16.2, 22.7, .5, .45));
  c.restore();
}

// ------------------------------------------------------------------ cannon & deck props
function cannon(c: Ctx2, x: number, y: number, sc: number, recoil = 0, lit = 0, t = 0) {
  const s = sc, rx = x - recoil * 120 * s, by = y - 72 * s;
  poly(c, [[rx - 112 * s, y], [rx - 88 * s, y - 62 * s], [rx + 58 * s, y - 54 * s], [rx + 92 * s, y]], 'rgb(104,66,34)', 'rgb(24,16,12)', Math.max(2, 3 * s));
  poly(c, [[rx - 102 * s, y], [rx - 80 * s, y - 46 * s], [rx - 20 * s, y - 42 * s], [rx - 10 * s, y]], 'rgb(74,46,24)');
  poly(c, [[rx - 84 * s, y - 54 * s], [rx + 56 * s, y - 48 * s], [rx + 58 * s, y - 38 * s], [rx - 88 * s, y - 44 * s]], 'rgb(134,88,46)');
  for (let k = 0; k < 5; k++) line(c, rx - 70 * s + k * 30 * s, y - 40 * s, rx - 66 * s + k * 30 * s, y - 4 * s, 'rgb(62,38,20)', Math.max(2, 3 * s));
  for (const wx of [rx - 68 * s, rx + 46 * s]) {
    const wy = y - 24 * s; circle(c, wx, wy, 29 * s, 'rgb(42,28,18)'); circle(c, wx, wy, 22 * s, 'rgb(96,62,32)'); circle(c, wx, wy, 8 * s, 'rgb(34,22,14)');
    circle(c, wx, wy, 29 * s, undefined, 'rgb(14,10,8)', Math.max(1, 2.5 * s));
    circle(c, wx - 6 * s, wy - 8 * s, Math.max(2, 2.4 * s), 'rgb(206,170,108)');
    for (let a = 0; a < 360; a += 45) { const aa = (a + recoil * 140 + t * 36) * Math.PI / 180; line(c, wx + Math.cos(aa) * 8 * s, wy + Math.sin(aa) * 8 * s, wx + Math.cos(aa) * 25 * s, wy + Math.sin(aa) * 25 * s, 'rgb(54,36,22)', Math.max(2, 4 * s)); }
  }
  poly(c, [[rx - 116 * s, by - 30 * s], [rx + 82 * s, by - 24 * s], [rx + 82 * s, by + 24 * s], [rx - 116 * s, by + 30 * s]], 'rgb(34,36,42)', 'rgb(8,10,12)', Math.max(2, 3 * s));
  line(c, rx - 110 * s, by - 22 * s, rx + 80 * s, by - 17 * s, 'rgb(96,102,112)', Math.max(2, 6 * s));
  line(c, rx - 104 * s, by - 16 * s, rx + 74 * s, by - 12 * s, 'rgb(168,178,192)', Math.max(1, 2 * s));
  line(c, rx - 108 * s, by + 14 * s, rx + 78 * s, by + 12 * s, 'rgb(20,22,26)', Math.max(2, 7 * s));
  for (const xx of [rx - 92 * s, rx - 36 * s, rx + 26 * s, rx + 70 * s]) { line(c, xx, by - 31 * s, xx, by + 31 * s, 'rgb(16,18,22)', Math.max(3, 7 * s)); line(c, xx - 2 * s, by - 26 * s, xx - 2 * s, by - 12 * s, 'rgb(118,126,138)', Math.max(1, 2 * s)); }
  ell(c, rx + 74 * s, by - 31 * s, 18 * s, 62 * s, 'rgb(24,26,30)'); ell(c, rx + 78 * s, by - 22 * s, 10 * s, 44 * s, 'rgb(70,74,82)');
  circle(c, rx - 122 * s, by, 14 * s, 'rgb(42,44,50)'); circle(c, rx - 125 * s, by - 3 * s, 5 * s, 'rgb(102,108,118)');
  line(c, rx - 98 * s, y - 18 * s, x - 300 * s, y - 48 * s, 'rgb(176,142,98)', Math.max(2, 4 * s)); line(c, rx - 98 * s, y - 8 * s, x - 300 * s, y - 38 * s, 'rgb(118,90,58)', Math.max(2, 3 * s));
  if (lit > .02) glow(c, rx - 62 * s, by - 4 * s, 26 * s, [255, 190, 90], .3 * lit);
}
function deckBg(c: Ctx2, t: number, pan = 0) {
  for (let y = 0; y < 520; y++) { c.fillStyle = rgbC(mix([16, 12, 14], [46, 30, 20], (y / 520) ** .6)); c.fillRect(0, y, CW, 1); }
  for (let yy = 34; yy < 520; yy += 46) { line(c, 0, yy, CW, yy, 'rgb(26,18,14)', 3); for (let k = 0; k < 8; k++) { const gx = ((k * 197 - pan * .6) % (CW + 240) + (CW + 240)) % (CW + 240) - 120; line(c, gx, yy + 14, gx + 80, yy + 18, 'rgb(36,24,16)', 2); } }
  c.fillStyle = 'rgb(24,16,12)'; c.fillRect(0, 466, CW, 54); line(c, 0, 466, CW, 466, 'rgb(70,50,32)', 2);
  for (let k = 0; k < 5; k++) { const bx = ((k * 360 - pan) % (CW + 240) + (CW + 240)) % (CW + 240) - 120; rrect(c, bx, 0, 42, 520, 'rgb(30,20,14)', undefined, 1, 0); rrect(c, bx + 6, 0, 10, 520, 'rgb(58,38,22)', undefined, 1, 0); poly(c, [[bx + 42, 120], [bx + 92, 180], [bx + 42, 180]], 'rgb(26,18,12)'); poly(c, [[bx, 120], [bx - 50, 180], [bx, 180]], 'rgb(26,18,12)'); }
  for (let k = 0; k < 5; k++) {
    const px = ((k * 520 - pan * 1.25) % (CW + 600) + (CW + 600)) % (CW + 600) - 220, r = { x: px, y: 150, w: 210, h: 250 };
    rrect(c, r.x - 14, r.y - 14, r.w + 28, r.h + 28, 'rgb(8,10,16)', undefined, 1, 14);
    c.save(); c.beginPath(); c.roundRect(r.x, r.y, r.w, r.h, 4); c.clip();
    const g = c.createLinearGradient(0, r.y, 0, r.y + r.h); g.addColorStop(0, 'rgb(10,20,46)'); g.addColorStop(1, 'rgb(26,58,96)'); c.fillStyle = g; c.fillRect(r.x, r.y, r.w, r.h);
    for (let i = 0; i < 16; i++) { const sx = r.x + (i * 53 + k * 31) % r.w, sy = r.y + (i * 37 + 13) % (r.h * .62); if (i % 3) circle(c, sx, sy, 1 + i % 2, 'rgb(192,212,242)'); }
    for (let yy = r.y + 8; yy < r.y + r.h; yy += 16) { const x0 = r.x + (Math.trunc(t * 10) + yy * 3) % 40; line(c, x0, yy, Math.min(r.x + r.w, x0 + 46), yy, 'rgb(48,84,122)', 2); }
    c.restore();
    rrect(c, r.x - 14, r.y - 14, r.w + 28, r.h + 28, '', 'rgb(74,48,26)', 8, 14); rrect(c, r.x - 9, r.y - 9, r.w + 18, r.h + 18, '', 'rgb(168,114,58)', 3, 10);
    glow(c, r.x + r.w / 2, r.y + r.h / 2, 190, [108, 146, 198], .16);
  }
  for (let k = 0; k < 3; k++) {
    const bx = ((k * 430 - pan * .45) % (CW + 200) + (CW + 200)) % (CW + 200) - 100;
    c.fillStyle = 'rgb(18,12,9)'; c.fillRect(bx, -6, 56, 70);
    c.fillStyle = 'rgb(52,36,22)'; c.fillRect(bx + 5, -6, 9, 64);
    line(c, bx, 62, bx + 56, 62, 'rgb(70,50,32)', 3);
    rrect(c, bx, -6, 56, 70, '', 'rgb(10,7,5)', 2, 0);
  }
  for (let y = 520; y < CH; y++) { c.fillStyle = rgbC(mix([58, 38, 22], [26, 16, 10], (y - 520) / (CH - 520))); c.fillRect(0, y, CW, 1); }
  for (let k = 0; k < 9; k++) { const gx = ((k * 173 - pan * 1.7) % (CW + 200) + (CW + 200)) % (CW + 200) - 100; line(c, gx, 522, gx - 40, CH, 'rgb(30,20,12)', 3); line(c, gx + 5, 522, gx - 35, CH, 'rgb(86,58,34)', 2); }
  for (const yy of [566, 616, 672]) { line(c, 0, yy, CW, yy, 'rgb(24,16,10)', 3); line(c, 0, yy + 3, CW, yy + 3, 'rgb(66,46,28)', 1); }
  for (let i = 0; i < 30; i++) {
    const mx = (((i * 173 - pan * .8 + t * (6 + i % 4 * 3)) % (CW + 40)) + CW + 40) % (CW + 40) - 20, my = 64 + (i * 97) % 420;
    circle(c, mx, my, 1 + i % 2, 'rgb(190,168,124)');
  }
}

// ------------------------------------------------------------------ Scene 4: panning over the cannons pulled back
function sceneCannons(c: Ctx2, t: number, alpha: number) {
  if (alpha <= 0) return; c.save(); c.globalAlpha = clamp(alpha, 0, 1);
  const u = t - 23, pan = 40 + ease(clamp(u / 8, 0, 1)) * 430; deckBg(c, t, pan);
  for (let k = 0; k < 3; k++) {
    const x = [230, 790, 1350][k]! - pan; if (x < -260 || x > CW + 320) continue;
    const rec = .55 + .35 * ease(clamp((u - k * .6) / 4.2, 0, 1)), tug = Math.sin(t * 4.2 + k) * 7;
    pirate(c, x - 252 - rec * 100 + tug, 560, .92, k !== 1 ? [58, 110, 176] : [176, 54, 54], [40, 34, 30], { beard: k !== 1, arm: 'pull', t });
    pirate(c, x - 164 - rec * 100 - tug, 572, .86, k !== 1 ? [70, 124, 190] : [190, 70, 66], [52, 42, 32], { beard: true, arm: 'pull', t });
    const ptug = Math.sin(t * 4.2) * 5;
    const h1: [number, number] = [x - 252 - rec * 100 + tug - 48 * .92 + ptug * .92, 560 - 92 * .92];
    const h2: [number, number] = [x - 164 - rec * 100 - tug - 48 * .86 + ptug * .86, 572 - 92 * .86];
    const rt: [number, number] = [x - 300 * 1.18, 548 - 48 * 1.18];
    for (const hh of [h1, h2]) { line(c, hh[0], hh[1], rt[0], rt[1], 'rgb(74,56,36)', 5); line(c, hh[0], hh[1], rt[0], rt[1], 'rgb(190,156,106)', 2); }
    cannon(c, x, 548 - Math.sin(t * 4.2 + k * 1.3) * 2 * rec, 1.18, rec, .55, t);
    if (k === 0) { pirate(c, x + 164, 566, .8, [74, 128, 194], [44, 36, 30], { beard: false, arm: 'none', flip: -1, t }); rrect(c, x + 182, 548, 48, 44, 'rgb(106,68,34)', undefined, 1, 8); ell(c, x + 182, 540, 48, 14, undefined, 'rgb(60,40,22)', 3); }
    for (let i = 0; i < 5; i++) { const ph = ((i * .21 + u * .55 + k * .3) % 1 + 1) % 1; glow(c, x - 150 - ph * 95, 548 - ph * 24, 18 + ph * 28, [140, 118, 92], (1 - ph) * .13); }
  }
  const lx = 1080 + Math.sin(t * 1.2) * 14; line(c, 1070, 0, lx, 112, 'rgb(34,26,20)', 3); glow(c, lx, 126, 120, [255, 198, 102], .34);
  circle(c, lx, 126, 13, 'rgb(255,228,150)'); circle(c, lx, 126, 20, undefined, 'rgb(58,40,24)', 4);
  title(c, 'THE CANNONS ARE HAULED BACK', 'the song spreads down the decks', windowA(t, 23.1, 31.05, .55, .5), 64, 34);
  lyric(c, ['“Peace on earth, and mercy mild...”'], windowA(t, 23.5, 31.05, .5, .5), 584, 26);
  caption(c, ['As the rival crew joined in harmony, the song spread down the decks. One by one the cannons were hauled back from the ports, their thunder dying to a whisper.'], windowA(t, 24.1, 30.8, .5, .45));
  c.restore();
}

// ------------------------------------------------------------------ Scene 5: fuses doused with seawater
function sceneDouse(c: Ctx2, t: number, alpha: number) {
  if (alpha <= 0) return; c.save(); c.globalAlpha = clamp(alpha, 0, 1);
  const u = t - 31, cy = 388;
  for (let y = 0; y < CH; y++) { c.fillStyle = rgbC(mix([16, 12, 14], [42, 28, 18], (y / CH) ** .7)); c.fillRect(0, y, CW, 1); }
  for (let yy = 52; yy < CH; yy += 58) { line(c, 0, yy, CW, yy, 'rgb(26,18,14)', 3); for (let k = 0; k < 5; k++) { const gx = (k * 277 + yy * 1.3) % CW; line(c, gx, yy + 16, gx + 100, yy + 20, 'rgb(36,24,16)', 2); } }
  const r = { x: 886, y: 132, w: 330, h: 360 };
  rrect(c, r.x - 16, r.y - 16, r.w + 32, r.h + 32, 'rgb(8,10,16)', undefined, 1, 18);
  c.save(); c.beginPath(); c.roundRect(r.x, r.y, r.w, r.h, 6); c.clip();
  const g = c.createLinearGradient(0, r.y, 0, r.y + r.h); g.addColorStop(0, 'rgb(8,16,40)'); g.addColorStop(1, 'rgb(24,56,96)'); c.fillStyle = g; c.fillRect(r.x, r.y, r.w, r.h);
  for (let i = 0; i < 28; i++) { const sx = r.x + (i * 47) % r.w, sy = r.y + (i * 31 + 7) % 170; if (i % 3) circle(c, sx, sy, 1 + i % 2, 'rgb(200,220,248)'); }
  star(c, 1110, 198, 15, t, 1);
  for (let yy = r.y + 170; yy < r.y + r.h; yy += 18) { const x0 = r.x + (Math.trunc(t * 9 + yy * 2) % 50); line(c, x0, yy, Math.min(r.x + r.w, x0 + 54), yy, 'rgb(52,92,130)', 2); }
  c.restore();
  rrect(c, r.x - 16, r.y - 16, r.w + 32, r.h + 32, '', 'rgb(82,52,26)', 9, 18); rrect(c, r.x - 10, r.y - 10, r.w + 20, r.h + 20, '', 'rgb(176,120,60)', 3, 12);
  glow(c, 1050, 310, 250, [108, 144, 198], .14);
  for (let y = 560; y < CH; y++) { c.fillStyle = rgbC(mix([58, 38, 22], [24, 15, 10], (y - 560) / (CH - 560))); c.fillRect(0, y, CW, 1); }
  // big cannon close-up
  poly(c, [[90, cy - 86], [850, cy - 70], [850, cy + 70], [90, cy + 86]], 'rgb(34,36,42)');
  line(c, 100, cy - 68, 846, cy - 56, 'rgb(106,112,122)', 10); line(c, 102, cy + 56, 846, cy + 48, 'rgb(20,22,26)', 14); line(c, 100, cy - 10, 846, cy - 6, 'rgb(62,66,74)', 5);
  for (const xx of [140, 250, 390, 560, 700, 810]) { line(c, xx, cy - 86, xx, cy + 86, 'rgb(16,18,22)', 15); line(c, xx - 4, cy - 78, xx - 4, cy - 30, 'rgb(126,134,146)', 3); }
  ell(c, 826, cy - 84, 62, 168, 'rgb(24,26,30)'); ell(c, 840, cy - 58, 34, 116, 'rgb(76,80,88)');
  circle(c, 72, cy, 46, 'rgb(42,44,50)'); circle(c, 64, cy - 10, 14, 'rgb(104,110,120)');
  poly(c, [[120, 592], [168, 486], [710, 502], [786, 610]], 'rgb(106,68,36)'); poly(c, [[160, 600], [196, 512], [430, 520], [456, 620]], 'rgb(72,46,24)'); poly(c, [[168, 488], [706, 504], [714, 520], [174, 504]], 'rgb(142,94,50)');
  for (let k = 0; k < 6; k++) line(c, 244 + k * 74, 512, 252 + k * 74, 608, 'rgb(58,36,20)', 5);
  const fuse1: [number, number] = [300, cy - 88], fuse2: [number, number] = [664, cy - 86];
  const lit1 = u < 4 ? clamp(1 - Math.max(0, u - 1.05) / 1.7, 0, 1) : 0, lit2 = u < 7.2 ? clamp(1 - Math.max(0, u - 4.2) / 1.6, 0, 1) : 0;
  rrect(c, fuse1[0] - 16, fuse1[1] + 4, 74, 15, 'rgb(26,24,26)', undefined, 1, 4); rrect(c, fuse2[0] + 12, fuse2[1] + 4, 74, 15, 'rgb(26,24,26)', undefined, 1, 4);
  fuse(c, fuse1[0] + 6, fuse1[1] + 14, t, lit1, 1.15); fuse(c, fuse2[0] + 12, fuse2[1] + 14, t, lit2, 1.15);
  // sailors first (behind the gun), then buckets & water in front
  const b1in = ease(clamp((u - .15) / .5, 0, 1)), b1out = 1 - ease(clamp((u - 3.25) / .55, 0, 1)), b1 = u < 4 ? b1in * b1out : 0;
  const tilt1 = ease(clamp((u - .55) / .62, 0, 1)), bx1 = 340 - 26 * ease(clamp((u - .75) / .5, 0, 1)), by1 = 266 - 10 * Math.sin(clamp((u - .15) / .8, 0, 1) * Math.PI);
  const b2in = ease(clamp((u - 3.3) / .5, 0, 1)), b2out = 1 - ease(clamp((u - 7.0) / .55, 0, 1)), b2 = u < 7.8 ? b2in * b2out : 0;
  const tilt2 = ease(clamp((u - 3.7) / .65, 0, 1)), bx2 = 836 + 24 * ease(clamp((u - 3.9) / .5, 0, 1)), by2 = 270 - 10 * Math.sin(clamp((u - 3.3) / .8, 0, 1) * Math.PI);
  if (b1 > .02) pirate(c, 448, 436, 1.12, [58, 110, 176], [38, 30, 26], { beard: true, arm: 'bucket', flip: -1, t });
  if (b2 > .02) pirate(c, 814, 442, 1.08, [176, 54, 54], [52, 32, 26], { beard: true, arm: 'bucket', flip: 1, t });
  // redraw the gun over the sailors' lower bodies, then fuses again, then buckets/water/steam
  poly(c, [[90, cy - 86], [850, cy - 70], [850, cy + 70], [90, cy + 86]], 'rgb(34,36,42)');
  line(c, 100, cy - 68, 846, cy - 56, 'rgb(106,112,122)', 10); line(c, 102, cy + 56, 846, cy + 48, 'rgb(20,22,26)', 14); line(c, 100, cy - 10, 846, cy - 6, 'rgb(62,66,74)', 5);
  for (const xx of [140, 250, 390, 560, 700, 810]) { line(c, xx, cy - 86, xx, cy + 86, 'rgb(16,18,22)', 15); line(c, xx - 4, cy - 78, xx - 4, cy - 30, 'rgb(126,134,146)', 3); }
  ell(c, 826, cy - 84, 62, 168, 'rgb(24,26,30)'); ell(c, 840, cy - 58, 34, 116, 'rgb(76,80,88)'); circle(c, 72, cy, 46, 'rgb(42,44,50)'); circle(c, 64, cy - 10, 14, 'rgb(104,110,120)');
  rrect(c, fuse1[0] - 16, fuse1[1] + 4, 74, 15, 'rgb(26,24,26)', undefined, 1, 4); rrect(c, fuse2[0] + 12, fuse2[1] + 4, 74, 15, 'rgb(26,24,26)', undefined, 1, 4);
  fuse(c, fuse1[0] + 6, fuse1[1] + 14, t, lit1, 1.15); fuse(c, fuse2[0] + 12, fuse2[1] + 14, t, lit2, 1.15);
  const grip1 = (lx: number, ly: number): [number, number] => { const a = -.18 + 1.02 * tilt1, ca = Math.cos(a), sa = Math.sin(a); return [bx1 + (lx * ca - ly * sa) * 1.14, by1 + (lx * sa + ly * ca) * 1.14]; };
  const grip2 = (lx: number, ly: number): [number, number] => { const a = .18 - 1.02 * tilt2, ca = Math.cos(a), sa = Math.sin(a); return [bx2 + (lx * ca - ly * sa) * 1.10, by2 + (lx * sa + ly * ca) * 1.10]; };
  if (b1 > .02) {
    bucket(c, bx1, by1, 1.14, -.18 + 1.02 * tilt1, lit1 > .02, b1);
    const bob1 = Math.sin(t * 1.8) * 3 * 1.12;
    const hands1: Array<[[number, number], [number, number]]> = [[[448 - 36 * 1.12, 436 - 122 * 1.12 + bob1], grip1(-6, -66)], [[448 - 8 * 1.12, 436 - 130 * 1.12 + bob1], grip1(30, -44)]];
    for (const [hh, gg] of hands1) { line(c, hh[0], hh[1], gg[0], gg[1], 'rgb(58,110,176)', 8); circle(c, gg[0], gg[1], 6, 'rgb(230,180,132)', 'rgb(70,46,32)', 2); }
    if (u >= 1 && u < 3.7) { const lip = grip1(26, -30); waterArc(c, lip[0], lip[1], fuse1[0] + 44, fuse1[1] + 16, u - 1, clamp(1 - (u - 3.1) / .55, 0, 1) * b1); }
  }
  if (b2 > .02) {
    bucket(c, bx2, by2, 1.10, -(-.18 + 1.02 * tilt2), lit2 > .02, b2);
    const bob2 = Math.sin(t * 1.8) * 3 * 1.08;
    const hands2: Array<[[number, number], [number, number]]> = [[[814 - 36 * 1.08, 442 - 122 * 1.08 + bob2], grip2(6, -66)], [[814 - 8 * 1.08, 442 - 130 * 1.08 + bob2], grip2(-30, -44)]];
    for (const [hh, gg] of hands2) { line(c, hh[0], hh[1], gg[0], gg[1], 'rgb(176,54,54)', 8); circle(c, gg[0], gg[1], 6, 'rgb(230,180,132)', 'rgb(70,46,32)', 2); }
    if (u >= 4.15 && u < 7.4) { const lip = grip2(-26, -30); waterArc(c, lip[0], lip[1], fuse2[0] + 54, fuse2[1] + 16, u - 4.15, clamp(1 - (u - 6.8) / .55, 0, 1) * b2); }
  }
  if (u >= 1.0 && u < 4.8) { const hit = u - 1.05; if (hit >= 0) { for (let i = 0; i < 18; i++) { const ang = -Math.PI * (.15 + .7 * (i / 18)), sp = 80 + (i % 5) * 34, ph = clamp(hit / 1.1, 0, 1); circle(c, fuse1[0] + 38 + Math.cos(ang) * sp * ph, fuse1[1] + 18 + Math.sin(ang) * sp * ph + 110 * ph * ph, Math.max(1, 4 - Math.trunc(ph * 3)), 'rgb(186,232,248)'); } steam(c, fuse1[0] + 38, fuse1[1] + 8, hit, clamp(1 - (hit - 2.6) / 1.2, 0, 1), t, 240, 86, 16); } }
  if (u >= 4.15 && u < 7.7) { const hit = u - 4.2; if (hit >= 0) { for (let i = 0; i < 16; i++) { const ang = -Math.PI * (.15 + .7 * (i / 16)), sp = 70 + (i % 4) * 32, ph = clamp(hit / 1.1, 0, 1); circle(c, fuse2[0] + 48 + Math.cos(ang) * sp * ph, fuse2[1] + 18 + Math.sin(ang) * sp * ph + 100 * ph * ph, Math.max(1, 4 - Math.trunc(ph * 3)), 'rgb(186,232,248)'); } steam(c, fuse2[0] + 48, fuse2[1] + 8, hit, clamp(1 - (hit - 2.3) / 1.1, 0, 1), t, 190, 72, 13); } }
  if (u > 1.05) {
    const wp = 18 + 48 * ease(clamp((u - 1.2) / 2.2, 0, 1));
    ell(c, fuse1[0] + 52 - wp, 608, wp * 2, 13, 'rgb(26,48,72)', 'rgb(96,150,186)', 2);
    line(c, fuse1[0] + 30, 613, fuse1[0] + 72, 612, 'rgb(170,214,236)', 2);
  }
  if (u > 4.25) {
    const wp = 16 + 44 * ease(clamp((u - 4.4) / 2.0, 0, 1));
    ell(c, fuse2[0] + 62 - wp, 612, wp * 2, 12, 'rgb(26,48,72)', 'rgb(96,150,186)', 2);
  }
  if (u > 2.2) for (const [gx, gy, gph] of [[238, cy - 42, 0], [520, cy + 30, 2.1], [700, cy - 52, 4.2], [420, cy - 62, 1.2]] as Array<[number, number, number]>) {
    const ll = 5 + 4 * Math.sin(t * 3 + gph);
    if (ll > 3) { line(c, gx - ll, gy, gx + ll, gy, 'rgb(220,240,252)', 2); line(c, gx, gy - ll, gx, gy + ll, 'rgb(220,240,252)', 2); }
  }
  const cool = ease(clamp((u - 5.6) / 1.8, 0, 1));
  if (cool > 0) glow(c, 1040, 300, 330, [140, 180, 230], .20 * cool);
  for (const [bx_, by_, sc_, show_] of [[bx1, by1, 1.14, b1], [bx2, by2, 1.10, b2]] as Array<[number, number, number, number]>) {
    if (show_ > .02) for (let i = 0; i < 6; i++) {
      const ph = ((i * .17 + u * .45) % 1 + 1) % 1;
      circle(c, bx_ - 24 * sc_ + i * 9 * sc_, by_ + 40 * sc_ + ph * 110, 2, 'rgb(158,214,240)');
    }
  }
  glow(c, 640, 640, 460, [10, 16, 32], .18);
  title(c, 'THE FUSES ARE DOUSED', 'seawater hisses over the touch-holes', windowA(t, 31.1, 39.05, .55, .5), 64, 33);
  lyric(c, ['“God and sinners reconciled!”'], windowA(t, 31.5, 39.05, .5, .5), 584, 26);
  caption(c, ['A bucket of seawater hissed over the touch-hole. One by one, every fuse went out — and the sea itself seemed to sing peace over the guns.'], windowA(t, 32.2, 38.8, .5, .45));
  c.restore();
}

// ------------------------------------------------------------------ Scene 6: the heavenly host
function angelSprite(): Canvas {
  let art = SPR.get('angel'); if (art) return art;
  const { cv, ctx } = makeCanvas(260, 300), s = ctx as Ctx2, cx = 130, cy = 150;
  for (const f of [-1, 1]) {
    const wing: Array<[number, number, number, number]> = [[-6, 152, 28, .69], [-20, 150, 28, .76], [-34, 136, 26, .82], [-48, 114, 24, .84], [-63, 90, 22, .82], [-78, 66, 20, .77]];
    wing.forEach(([deg, ln, th, a], k) => {
      const ang = f > 0 ? deg * Math.PI / 180 : Math.PI - deg * Math.PI / 180;
      feather(s, cx + f * 12 + f * k * 2, cy + 2 + k * 4, ang, ln, th, rgb(255, 226, 146, a), rgb(216, 172, 92, Math.min(1, a + .14)));
    });
  }
  for (const f of [-1, 1]) for (let k = 0; k < 3; k++) { const deg = -26 - k * 16, ang = f > 0 ? deg * Math.PI / 180 : Math.PI - deg * Math.PI / 180; feather(s, cx + f * 10, cy + 4, ang, 48 + k * 5, 19, 'rgba(255,247,218,.78)', 'rgba(216,172,92,.75)'); }
  poly(s, [[cx - 34, cy + 128], [cx - 24, cy + 56], [cx - 22, cy + 6], [cx, cy - 24], [cx + 22, cy + 6], [cx + 24, cy + 56], [cx + 38, cy + 128]], 'rgba(255,247,218,.93)');
  poly(s, [[cx + 2, cy - 20], [cx + 22, cy + 6], [cx + 24, cy + 56], [cx + 38, cy + 128], [cx + 8, cy + 128]], 'rgba(244,212,140,.76)');
  poly(s, [[cx - 23, cy + 2], [cx, cy - 20], [cx + 23, cy + 2], [cx + 14, cy + 26], [cx, cy + 13], [cx - 14, cy + 26]], 'rgba(255,226,146,.88)');
  line(s, cx - 31, cy + 106, cx + 35, cy + 106, 'rgb(216,172,92)', 4); line(s, cx, cy + 16, cx, cy + 122, 'rgb(255,247,218)', 3);
  for (const fx of [-17, -6, 6, 17]) line(s, cx + fx, cy + 34, cx + fx * 1.35, cy + 118, 'rgba(216,172,92,.65)', 2);
  for (let i = 0; i < 4; i++) { s.beginPath(); s.ellipse(cx - 22 + i * 15, cy + 119, 7.5, 8.5, 0, 0, Math.PI); s.strokeStyle = 'rgba(216,172,92,.78)'; s.lineWidth = 2; s.stroke(); }
  poly(s, [[cx - 20, cy + 6], [cx + 23, cy + 42], [cx + 17, cy + 55], [cx - 25, cy + 19]], 'rgba(255,226,146,.8)');
  for (const f of [-1, 1]) {
    line(s, cx + f * 16, cy + 6, cx + f * 62, cy - 56, 'rgb(255,247,218)', 11);
    poly(s, [[cx + f * 40, cy - 26], [cx + f * 64, cy - 62], [cx + f * 54, cy - 60], [cx + f * 30, cy - 26]], 'rgba(255,226,146,.82)');
    circle(s, cx + f * 64, cy - 60, 7, 'rgb(255,247,218)', 'rgba(216,172,92,.9)', 2);
    for (const dx of [-3, 0, 3]) circle(s, cx + f * 64 + dx, cy - 67, 2, 'rgba(255,247,218,.94)');
  }
  rrect(s, cx - 7, cy - 38, 14, 20, 'rgb(255,247,218)', undefined, 1, 4); circle(s, cx, cy - 50, 17, 'rgb(255,247,218)', 'rgb(216,172,92)', 2);
  s.beginPath(); s.arc(cx, cy - 52, 16, Math.PI + .05, TAU - .05); s.strokeStyle = 'rgb(216,172,92)'; s.lineWidth = 8; s.stroke();
  for (const ad of [195, 228, 262, 296, 328]) { const aa = ad * Math.PI / 180; circle(s, cx + Math.cos(aa) * 12.5, cy - 50 + Math.sin(aa) * 12.5, 3, 'rgba(216,172,92,.92)'); }
  ell(s, cx - 14, cy - 45, 9, 6, 'rgba(255,178,150,.49)'); ell(s, cx + 5, cy - 45, 9, 6, 'rgba(255,178,150,.49)');
  ell(s, cx - 36, cy - 76, 72, 20, undefined, 'rgba(255,226,146,.92)', 5);
  s.beginPath(); s.ellipse(cx, cy - 66, 36, 10, 0, 3.4, 5.7); s.strokeStyle = 'rgb(255,252,230)'; s.lineWidth = 2; s.stroke();
  ell(s, cx - 43, cy - 81, 86, 30, undefined, 'rgba(255,247,218,.59)', 2);
  ell(s, cx - 4, cy - 45, 8, 10, 'rgba(118,54,48,.92)');
  s.strokeStyle = 'rgba(216,172,92,.9)'; s.lineWidth = 2; s.beginPath(); s.arc(cx - 8, cy - 54, 5, Math.PI + .3, TAU - .3); s.stroke(); s.beginPath(); s.arc(cx + 8, cy - 54, 5, Math.PI + .3, TAU - .3); s.stroke();
  SPR.set('angel', cv); return cv;
}
function angel(c: Ctx2, x: number, y: number, sc: number, flip: boolean, phase: number, t: number) {
  const art = angelSprite(), bob = Math.sin(t * 1.3 + phase) * 9 * sc;
  c.save(); c.translate(x + Math.sin(t * .9 + phase) * 5 * sc, y + bob); c.scale(flip ? -sc : sc, sc); c.drawImage(art as unknown as CanvasImageSource, -130, -150); c.restore();
}
function sceneHost(c: Ctx2, t: number, alpha: number) {
  if (alpha <= 0) return; c.save(); c.globalAlpha = clamp(alpha, 0, 1);
  const horizon = 566; nightSea(c, t, horizon, [640, 142], 34, 1, 640, .7);
  for (const [i, cx, cy, rr] of [[0, 80, 190, 230], [1, 1210, 200, 230], [2, 210, 110, 180], [3, 1080, 100, 190], [4, 120, 380, 220], [5, 1180, 370, 210]] as Array<[number, number, number, number]>) {
    glow(c, cx + Math.sin(t * .4 + i) * 18, cy, rr, [34, 50, 84], .35); glow(c, cx + 30, cy + 24, rr * .7, [20, 30, 58], .5);
  }
  const drift = ease(clamp((t - 39.2) / 6.5, 0, 1)) * 52;
  for (const [side, bx0] of [[-1, 6], [1, CW - 6]] as Array<[number, number]>) for (const [ox, oy, rr] of [[0, 252, 66], [52, 284, 50], [-34, 298, 54], [78, 238, 42]] as Array<[number, number, number]>) {
    const cx = bx0 + ox * side + drift * side, cy = oy + Math.sin(t * .6 + ox) * 4;
    ell(c, cx - rr, cy - rr * .45, rr * 2, rr * .9, 'rgb(26,40,68)');
    c.save(); c.strokeStyle = 'rgb(110,140,180)'; c.lineWidth = 3; c.beginPath(); c.ellipse(cx, cy, rr, rr * .45, 0, Math.PI, TAU); c.stroke(); c.restore();
  }
  // soft golden canopy behind the host
  c.save(); c.globalAlpha = .35; c.beginPath(); c.ellipse(640, 370, 430, 130, 0, 0, TAU);
  const rg = c.createRadialGradient(640, 330, 30, 640, 360, 440); rg.addColorStop(0, 'rgba(255,238,180,.45)'); rg.addColorStop(1, 'rgba(255,220,140,0)'); c.fillStyle = rg; c.fill(); c.restore();
  const host: Array<[number, number, number, number, number]> = [[232, 408, .62, -1, 0], [350, 366, .74, -1, .7], [470, 334, .82, -1, 1.4], [568, 318, .86, -1, 2.1], [640, 312, .92, 1, 2.6], [712, 318, .86, 1, 3.1], [810, 334, .82, 1, 3.8], [930, 366, .74, 1, 4.5], [1048, 408, .62, 1, 5.2]];
  for (const [ax, ay, sc, fl, ph] of host) { glow(c, ax, ay - 16 * sc, 128 * sc, [255, 232, 168], .30 + .06 * Math.sin(t * 1.6 + ph)); angel(c, ax, ay, sc, fl < 0, ph, t); }
  c.save();
  for (let i = 0; i < 11; i++) {
    const ang = -Math.PI * (.12 + .76 * i / 10) + Math.PI / 2, spread = .035 + (i % 3) * .012;
    const xa = 640 + Math.cos(ang - spread) * 680, ya = 142 + Math.sin(ang - spread) * 680, xb = 640 + Math.cos(ang + spread) * 680, yb = 142 + Math.sin(ang + spread) * 680;
    poly(c, [[640, 142], [xa, ya], [xb, yb]], rgb(255, 230, 156, .11 + (i % 3) * .025));
    const fl = .82 + .18 * Math.sin(t * 2 + i * 1.7);
    const xa2 = 640 + Math.cos(ang - spread * .45) * 680, ya2 = 142 + Math.sin(ang - spread * .45) * 680;
    const xb2 = 640 + Math.cos(ang + spread * .45) * 680, yb2 = 142 + Math.sin(ang + spread * .45) * 680;
    poly(c, [[640, 142], [xa2, ya2], [xb2, yb2]], rgb(255, 242, 196, ((44 + (i % 3) * 10) / 255) * fl));
  }
  c.restore();
  ship(c, 392, 594, .52, false, [58, 110, 176], t); ship(c, 888, 594, .52, true, [176, 54, 54], t);
  crow(c, 392, 594 - 352 * .52 + 2, .56); crow(c, 888, 594 - 352 * .52 + 2, .56);
  soundArcs(c, 389, 594 - 198, t, 5, 1, [255, 222, 144], 150, .9); soundArcs(c, 891, 594 - 198, t, 5, -1, [255, 222, 144], 150, .9);
  for (let i = 0; i < 24; i++) { const ph = ((i * .137 + t * .18) % 1 + 1) % 1, sx = 250 + (i * 71) % 780 + Math.sin(ph * 8 + i) * 26, sy = 520 - ph * 460; glow(c, sx, sy, 5 + (i % 3) * 2, [255, 238, 176], Math.sin(ph * Math.PI) * .7); }
  noteFloat(c, t, 640, 360, 10, 280, 230, 17, .9);
  title(c, 'GLORY TO GOD IN THE HIGHEST', 'and on earth peace, goodwill toward men', windowA(t, 39.1, 46.55, .55, .5), 64, 38);
  lyric(c, ['“Glory to God in the highest,', 'and on earth peace, goodwill toward men!”  — Luke 2:14'], windowA(t, 39.6, 46.5, .5, .5), 572, 25);
  caption(c, ["Above the silent guns the clouds rolled back. The old sailors' song had become the angels' song: glory to God in the highest, and on earth peace, goodwill toward men!"], windowA(t, 40.3, 46.3, .5, .45));
  c.restore();
}

// ------------------------------------------------------------------ Scene 7: peace on the water — the truce
function dove(c: Ctx2, x: number, y: number, s: number, t: number) {
  const flap = Math.sin(t * 5.2) * .45, lag = Math.sin(t * 5.2 - .8) * .18;
  const col = 'rgb(250,250,244)', sh = 'rgb(208,214,222)', ink = 'rgb(96,104,120)';
  for (const f of [-1, 1]) {
    const tipx = x + f * s * (1.15 + .25 * Math.cos(flap)), tipy = y - s * (.52 * Math.sin(flap) + .15);
    const midx = x + f * s * .55, midy = y - s * (.48 * Math.sin(flap) + .12);
    const wing: Array<[number, number]> = [[x, y - s * .1], [midx, midy], [tipx, tipy], [x + f * s * .5, y + s * .14], [x + f * s * .1, y + s * .16]];
    poly(c, wing, col, ink, Math.max(1, s * .05));
    line(c, x + f * s * .15, y + s * .06, tipx, tipy, sh, Math.max(1, s * .08));
    line(c, x + f * s * .2, y + s * .1, x + f * s * .95, tipy + s * .12, sh, Math.max(1, s * .06));
    line(c, x + f * s * .18, y, x + f * s * .8, y - s * (.4 * Math.sin(flap + lag) + .1), 'rgb(196,204,216)', Math.max(1, s * .09));
  }
  ell(c, x - s * .48, y - s * .02, s * 1.1, s * .3, sh);
  ell(c, x - s * .55, y - s * .18, s * 1.25, s * .42, col, ink, Math.max(1, s * .05));
  circle(c, x - s * .5, y - s * .19, Math.max(2, s * .22), col, ink, Math.max(1, s * .04));
  const tb = Math.sin(t * 2.6) * s * .05;
  const tail: Array<[number, number]> = [[x + s * .55, y - s * .06], [x + s * 1.18, y - s * .34 + tb], [x + s * .98, y + s * .04 + tb], [x + s * 1.16, y + s * .22 + tb]];
  poly(c, tail, col, ink, Math.max(1, s * .05));
  line(c, x + s * .6, y + s * .02, x + s * 1.1, y - s * .16 + tb, sh, Math.max(1, s * .05));
  line(c, x + s * .62, y + s * .06, x + s * 1.08, y + s * .14 + tb, sh, Math.max(1, s * .05));
  poly(c, [[x - s * .68, y - s * .21], [x - s * .86, y - s * .14], [x - s * .66, y - s * .09]], 'rgb(238,158,60)');
  circle(c, x - s * .58, y - s * .23, Math.max(1, s * .05), 'rgb(30,26,24)');
  circle(c, x - s * .6, y - s * .25, Math.max(1, s * .02), 'rgb(255,255,255)');
  line(c, x - s * .8, y - s * .14, x - s * 1.08, y + s * .04, 'rgb(68,118,62)', Math.max(1, s * .07));
  for (let k = 0; k < 3; k++) {
    const lx = x - s * (.9 + k * .09), ly = y - s * (.08 + k * .05);
    ell(c, lx, ly, Math.max(2, s * .22), Math.max(2, s * .12), 'rgb(86,148,76)', 'rgb(44,84,40)', Math.max(1, s * .03));
  }
  circle(c, x - s * .94, y - s * .02, Math.max(1, s * .07), 'rgb(52,96,48)');
  circle(c, x - s * 1.0, y + s * .03, Math.max(1, s * .06), 'rgb(52,96,48)');
}

function stand(c: Ctx2, x: number, y: number, sc: number, coat: RGB, hat: RGB, flip: number, arm: string, t: number) {
  const s = sc, f = flip, INK = 'rgb(24,16,12)';
  const body: Array<[number, number]> = [[x - 17 * s, y], [x - 13 * s, y - 64 * s], [x - 7 * s, y - 96 * s], [x + 9 * s, y - 96 * s], [x + 15 * s, y - 64 * s], [x + 21 * s, y]];
  poly(c, body, rgbC(coat), INK, Math.max(2, 3 * s));
  poly(c, [[x + 2 * s * f, y - 96 * s], [x + 9 * s, y - 96 * s], [x + 15 * s, y - 64 * s], [x + 21 * s, y], [x + 4 * s * f, y]], rgbC(shade(coat, .68)));
  line(c, x - 12 * s, y - 62 * s, x - 15 * s, y - 8 * s, rgbC(mix(coat, [255, 255, 255], .4)), Math.max(1, 2 * s));
  rrect(c, x - 13 * s, y - 80 * s, 26 * s, 5 * s, 'rgb(238,208,146)', undefined, 1, 2);
  for (const byy of [-64, -48]) circle(c, x - 4 * s, y + byy * s, Math.max(1, 2 * s), 'rgb(240,205,110)');
  const hx = x, hy = y - 120 * s;
  circle(c, hx, hy, 14 * s, 'rgb(230,180,132)', 'rgb(52,34,22)', Math.max(2, 2.5 * s));
  const bpts: Array<[number, number]> = [[hx - 12 * s, hy + 2 * s], [hx + 12 * s, hy + 2 * s], [hx + 8 * s, hy + 18 * s], [hx, hy + 23 * s], [hx - 8 * s, hy + 18 * s]];
  poly(c, bpts, 'rgb(226,220,208)', 'rgb(114,102,88)', Math.max(1, 2 * s));
  for (const dx of [-5, 4]) line(c, hx + dx * s - 3 * s, hy - 8 * s, hx + dx * s + 3 * s, hy - 9.5 * s, 'rgb(40,30,24)', Math.max(1, 2 * s));
  for (const ex of [-5, 5]) circle(c, hx + (ex + 2.5 * f) * s, hy - 3 * s, Math.max(1, 1.9 * s), 'rgb(26,20,18)');
  c.beginPath(); c.arc(hx, hy + 7.5 * s, 6 * s, .15, Math.PI - .15); c.strokeStyle = 'rgb(88,44,36)'; c.lineWidth = Math.max(1, 2 * s); c.stroke();
  line(c, hx + f * 2 * s, hy - 2 * s, hx + f * 4 * s, hy + 2 * s, 'rgb(150,104,70)', Math.max(1, 1.6 * s));
  const hatPts: Array<[number, number]> = [[hx - 26 * s, hy - 8 * s], [hx - 16 * s, hy - 24 * s], [hx, hy - 30 * s], [hx + 16 * s, hy - 24 * s], [hx + 26 * s, hy - 8 * s], [hx, hy - 15 * s]];
  poly(c, hatPts, rgbC(hat), INK, Math.max(2, 2.5 * s));
  line(c, hx - 23 * s, hy - 9 * s, hx + 23 * s, hy - 9 * s, 'rgb(255,214,120)', Math.max(2, 2 * s));
  ell(c, hx - 20 * s * f, hy - 27 * s, 11 * s, 4 * s, 'rgb(232,190,90)');
  line(c, x - 8 * s, y, x - 9 * s, y + 30 * s, 'rgb(34,28,28)', Math.max(4, 8 * s));
  line(c, x + 9 * s, y, x + 10 * s, y + 30 * s, 'rgb(34,28,28)', Math.max(4, 8 * s));
  ell(c, x - 13 * s, y + 28 * s, 11 * s, 5 * s, 'rgb(20,16,14)');
  ell(c, x + 3 * s, y + 28 * s, 11 * s, 5 * s, 'rgb(20,16,14)');
  const sleeve = (ax: number, ay: number, bx: number, by: number) => {
    line(c, ax, ay, bx, by, INK, Math.max(5, 9 * s) + 3);
    line(c, ax, ay, bx, by, rgbC(coat), Math.max(5, 9 * s));
    circle(c, bx, by, Math.max(3, 7 * s), 'rgb(230,180,132)', 'rgb(70,46,32)', Math.max(1, 1.5 * s));
  };
  if (arm === 'shake') sleeve(x + 12 * s * f, y - 88 * s, x + 46 * s * f, y - 80 * s + Math.sin(t * 2) * 2);
  else sleeve(x - 12 * s * f, y - 88 * s, x - 25 * s * f, y - 52 * s);
}

function scenePeace(c: Ctx2, t: number, alpha: number) {
  if (alpha <= 0) return; c.save(); c.globalAlpha = clamp(alpha, 0, 1);
  nightSea(c, t, 436, [640, 132], 34, 1, 640, .9); glow(c, 640, 430, 360, [255, 206, 126], .18);
  const bob = Math.sin(t * 1.25) * 3, cyL = 566, cyR = 560;
  ship(c, 322, cyL, 1.18, false, [58, 110, 176], t); ship(c, 958, cyR, 1.18, true, [176, 54, 54], t);
  const deckL = cyL - 38 * 1.18 + bob, deckR = cyR - 38 * 1.18 - bob;
  pirate(c, 196, deckL + 6, .66, [58, 110, 176], [32, 46, 72], { beard: true, singing: true, arm: 'hat', flip: 1, t });
  pirate(c, 390, deckL + 4, .62, [72, 126, 192], [40, 44, 54], { beard: false, singing: true, arm: 'up', flip: 1, t });
  pirate(c, 858, deckR + 4, .62, [188, 66, 62], [54, 34, 30], { beard: false, singing: true, arm: 'up', flip: -1, t });
  pirate(c, 1072, deckR + 6, .66, [176, 54, 54], [54, 30, 28], { beard: true, singing: true, arm: 'hat', flip: -1, t });
  const dm = 500;
  for (const [rx0, rx1] of [[528, 438], [752, 842]] as Array<[number, number]>) {
    for (const [col, lw, dy] of [['rgb(60,44,28)', 3, 0], ['rgb(150,120,82)', 1, -1]] as Array<[string, number, number]>) {
      c.beginPath();
      for (let i = 0; i <= 8; i++) { const u = i / 8, px = rx0 + (rx1 - rx0) * u, py = dm - 6 - 26 * u + Math.sin(u * Math.PI) * 13 + dy; i ? c.lineTo(px, py) : c.moveTo(px, py); }
      c.strokeStyle = col; c.lineWidth = lw; c.stroke();
    }
  }
  poly(c, [[520, dm - 4], [760, dm - 4], [772, dm + 16], [508, dm + 16]], 'rgb(92,60,32)', 'rgb(30,20,12)', 3);
  for (let k = 0; k < 8; k++) line(c, 536 + k * 30, dm, 532 + k * 31, dm + 15, 'rgb(58,38,20)', 2);
  poly(c, [[520, dm - 4], [760, dm - 4], [762, dm + 2], [518, dm + 2]], 'rgb(138,96,52)');
  for (const px of [516, 756]) {
    rrect(c, px, dm - 22, 8, 38, 'rgb(46,30,18)', undefined, 1, 2);
    glow(c, px + 4, dm + 30, 34, [255, 200, 100], .5);
    circle(c, px + 4, dm + 30, 5, 'rgb(255,228,150)');
    rrect(c, px - 4, dm + 21, 16, 18, '', 'rgb(60,42,24)', 2, 3);
  }
  glow(c, 640, dm - 88, 120, [255, 224, 144], .22);
  stand(c, 588, dm - 16, 1.02, [58, 110, 176], [32, 46, 72], 1, 'shake', t); stand(c, 692, dm - 16, 1.02, [176, 54, 54], [54, 30, 28], -1, 'shake', t);
  glow(c, 640, dm - 98, 34, [255, 232, 164], .45); circle(c, 640, dm - 98, 10, 'rgb(232,184,136)'); circle(c, 636, dm - 98, 10, undefined, 'rgb(232,184,136)', 2);
  for (const dy of [-4, 0, 4]) line(c, 633, dm - 98 + dy, 647, dm - 96 + dy, 'rgb(150,100,70)', 2);
  for (const [fx, fy, fl] of [[322, cyL - 352 * 1.18 + 2, 1], [958, cyR - 352 * 1.18 + 2, -1]] as Array<[number, number, number]>) {
    crow(c, fx, fy + 108 * 1.18, 1.05); const fyy = fy + 6;
    const fpts: Array<[number, number]> = [[fx, fyy], [fx + 22 * fl, fyy + 4], [fx + 42 * fl, fyy + 10], [fx + 30 * fl, fyy + 16], [fx + 38 * fl, fyy + 22], [fx + 16 * fl, fyy + 20], [fx, fyy + 17]];
    poly(c, fpts, 'rgb(250,248,238)', 'rgb(140,116,64)', 2);
    const scx = fx + 17 * fl, scy = fyy + 11, spp: Array<[number, number]> = [];
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 === 0 ? 7 : 3; spp.push([scx + Math.cos(a) * rr * fl, scy + Math.sin(a) * rr]); }
    poly(c, spp, 'rgb(238,190,84)', 'rgb(120,90,30)', 1);
  }
  const dx = 640 + Math.sin(t * .7) * 56, dy = 224 + Math.sin(t * 1.4) * 12; glow(c, dx, dy, 88, [255, 250, 224], .22); dove(c, dx, dy, 32, t);
  noteFloat(c, t, 420, 360, 8, 160, 190, 16, .9); noteFloat(c, t, 860, 360, 8, 160, 190, 16, .9);
  glow(c, 640, 600, 360, [255, 214, 130], .12);
  title(c, 'PEACE ON EARTH · GOODWILL TO MEN', "The Angels' Song  ·  Luke 2:14", windowA(t, 46.55, 54.0, .6, .5), 68, 42);
  lyric(c, ['“Glory to God in the highest, and on earth peace, goodwill toward men!”'], windowA(t, 46.9, 53.8, .55, .5), 588, 25);
  caption(c, ['No shot was fired that Christmas night. Two rival crews had gone to war with cannons — and come away with a song.'], windowA(t, 47.6, 53.55, .55, .5));
  c.restore();
}

// ------------------------------------------------------------------ chapter UI and entry points
export const ANGELS_CHAPTER_LIST = ANGELS_CHAPTERS as readonly number[];
export function angelsChapterIndex(t: number): number {
  for (let i = 0; i < ANGELS_CHAPTER_LIST.length - 1; i++) if (t < ANGELS_CHAPTER_LIST[i + 1]!) return i;
  return ANGELS_CHAPTER_LIST.length - 2;
}
export function angelsNextChapter(t: number): number {
  for (let i = 1; i < ANGELS_CHAPTER_LIST.length; i++) if (t < ANGELS_CHAPTER_LIST[i]! - .05) return ANGELS_CHAPTER_LIST[i]!;
  return ANGELS_CHAPTER_LIST[ANGELS_CHAPTER_LIST.length - 1]!;
}
export function angelsHit(px: number, py: number, vw: number, vh: number, standalone = false): 'continue' | 'menu' | null {
  return cutsceneHit(px, py, vw, vh, standalone);
}
const CONT = { x: CW - 246, y: 16, w: 224, h: 48 }, MENU = { x: 18, y: 16, w: 156, h: 44 };
function drawUi(c: Ctx2, t: number, standalone: boolean) {
  const idx = angelsChapterIndex(t), total = ANGELS_CHAPTER_LIST.length - 1, last = idx >= total - 1;
  const g = c.createLinearGradient(0, 0, 0, 96); g.addColorStop(0, 'rgba(3,7,16,.72)'); g.addColorStop(1, 'rgba(3,7,16,0)'); c.fillStyle = g; c.fillRect(0, 0, CW, 96);
  for (let i = 0; i < total; i++) {
    const cx = CW / 2 - (total - 1) * 13 + i * 26, active = i === idx, done = i < idx, r = active ? 6 : 4;
    circle(c, cx, 30, r, done || active ? 'rgb(255,214,110)' : 'rgb(110,122,145)'); if (active) circle(c, cx, 30, r + 3, undefined, 'rgb(255,248,220)', 2);
  }
  rrect(c, CONT.x, CONT.y + 4, CONT.w, CONT.h, 'rgba(60,32,6,.75)', undefined, 1, 24);
  const bg = c.createLinearGradient(0, CONT.y, 0, CONT.y + CONT.h); bg.addColorStop(0, '#ffe08a'); bg.addColorStop(1, '#f2b94a'); c.fillStyle = bg; c.beginPath(); c.roundRect(CONT.x, CONT.y, CONT.w, CONT.h, 24); c.fill();
  c.strokeStyle = 'rgb(255,244,196)'; c.lineWidth = 2; c.stroke();
  line(c, CONT.x + 18, CONT.y + 5, CONT.x + CONT.w - 18, CONT.y + 5, 'rgb(255,248,210)', 2);
  T(c, last ? 'Finish' : 'Continue', CONT.x + CONT.w / 2 - 16, CONT.y + 12, 22, 'rgb(48,30,12)', { bold: true, align: 'center' });
  if (last) { c.beginPath(); c.moveTo(CONT.x + CONT.w - 48, CONT.y + 24); c.lineTo(CONT.x + CONT.w - 40, CONT.y + 32); c.lineTo(CONT.x + CONT.w - 26, CONT.y + 14); c.strokeStyle = 'rgb(48,30,12)'; c.lineWidth = 4; c.lineCap = 'round'; c.lineJoin = 'round'; c.stroke(); }
  else poly(c, [[CONT.x + CONT.w - 42, CONT.y + 14], [CONT.x + CONT.w - 26, CONT.y + 24], [CONT.x + CONT.w - 42, CONT.y + 34]], 'rgb(48,30,12)');
  if (standalone) { rrect(c, MENU.x, MENU.y, MENU.w, MENU.h, 'rgba(8,16,32,.86)', 'rgb(150,180,215)', 2, 22); T(c, '<  Menu  (Esc)', MENU.x + MENU.w / 2, MENU.y + 12, 18, 'rgb(235,242,252)', { bold: true, align: 'center' }); }
  else { rrect(c, 14, 12, 372, 38, 'rgba(6,12,24,.55)', undefined, 1, 16); T(c, "The Angels' Song cut scene  ·  the match is paused", 26, 22, 16, 'rgb(235,242,252)'); }
}
export function drawAngels(main: Ctx2, vw: number, vh: number, t: number, dur: number, standalone = false) {
  t = Math.max(0, t); dur = Math.max(1, dur || ANGELS_DUR);
  const scene = buf('ang_scene'), c = scene.c; c.fillStyle = 'rgb(2,5,14)'; c.fillRect(0, 0, CW, CH);
  sceneWide(c, t, windowA(t, 0, 7.55, .5, .45));
  sceneCrowsNest(c, t, windowA(t, 7.25, 15.05, .5, .45));
  sceneHarmony(c, t, windowA(t, 14.75, 23.05, .5, .45));
  sceneCannons(c, t, windowA(t, 22.75, 31.05, .5, .45));
  sceneDouse(c, t, windowA(t, 30.75, 39.05, .5, .45));
  sceneHost(c, t, windowA(t, 38.75, 46.55, .5, .5));
  scenePeace(c, t, windowA(t, 46.25, dur, .55, .55));
  const fade = Math.min(clamp(t / .55, 0, 1), clamp((dur - t) / .55, 0, 1));
  if (fade < 1) { c.save(); c.globalAlpha = 1 - fade; c.fillStyle = '#000'; c.fillRect(0, 0, CW, CH); c.restore(); }
  vignette(c);
  drawUi(c, t, standalone);
  main.save(); main.fillStyle = '#000'; main.fillRect(0, 0, vw, vh);
  const sc = Math.min(vw / CW, vh / CH), dw = CW * sc, dh = CH * sc, dx = (vw - dw) / 2, dy = (vh - dh) / 2;
  main.translate(dx, dy); main.scale(sc, sc); main.beginPath(); main.rect(0, 0, CW, CH); main.clip();
  main.drawImage(scene.cv as unknown as CanvasImageSource, 0, 0); main.restore();
}
