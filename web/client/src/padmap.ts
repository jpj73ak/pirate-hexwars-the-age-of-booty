// The controller help map: one annotated Xbox-style pad plus a short legend of every button, drawn on the canvas.
// Shared by the in-game help screen (Hud.helpScreen, "Controller" tab) and the start menu's Controls overlay (Menu).
// Everything is drawn in a fixed 1000 x 505 design box; callers scale it to fit their panel.
import { circle, css, line, polygon, rect } from './draw';
import type { RGB } from './core';

export const PADMAP_W = 1000, PADMAP_H = 505;

const GOLD: RGB = [255, 214, 90], INK: RGB = [230, 241, 251], SOFT: RGB = [214, 232, 247], MUTED: RGB = [158, 190, 214];
const CHIP: RGB = [28, 56, 84];

function font(size: number, bold = false, weight?: number): string {
  return `${weight ? weight + ' ' : (bold ? 'bold ' : '')}${size}px system-ui, -apple-system, 'Segoe UI', sans-serif`;
}
/** Text in the current (already transformed) space. */
function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, o: { size?: number; bold?: boolean; weight?: number; col?: RGB; align?: CanvasTextAlign } = {}) {
  ctx.font = font(o.size ?? 13.5, o.bold, o.weight); ctx.fillStyle = css(o.col ?? INK); ctx.textAlign = o.align ?? 'left'; ctx.textBaseline = 'alphabetic'; ctx.fillText(s, x, y);
}
function wrapText(ctx: CanvasRenderingContext2D, s: string, size: number, maxW: number, bold = false): string[] {
  ctx.font = font(size, bold); const out: string[] = []; let cur = '';
  for (const word of s.split(' ')) { const t = cur ? `${cur} ${word}` : word; if (ctx.measureText(t).width > maxW && cur) { out.push(cur); cur = word; } else cur = t; }
  if (cur) out.push(cur);
  return out;
}
/** Filled + outlined rounded rect / circle / polygon (width 0 only fills). */
const pill = (ctx: CanvasRenderingContext2D, fill: RGB, stroke: RGB, x: number, y: number, w: number, h: number, r: number, lw: number) => { rect(ctx, fill, x, y, w, h, 0, r); rect(ctx, stroke, x, y, w, h, lw, r); };
const ring = (ctx: CanvasRenderingContext2D, fill: RGB, stroke: RGB, cx: number, cy: number, rad: number, lw: number) => { circle(ctx, fill, [cx, cy], rad); circle(ctx, stroke, [cx, cy], rad, lw); };

/** The controller itself, drawn in its own 1000-unit space (same shapes as the widget artwork). */
function controller(ctx: CanvasRenderingContext2D) {
  const EDGE: RGB = [127, 163, 196], LIGHT: RGB = [157, 185, 210], DARK: RGB = [16, 24, 32];
  // triggers LT / RT (behind the body)
  pill(ctx, [31, 46, 64], [107, 139, 168], 270, 60, 86, 42, 15, 3); text(ctx, 'LT', 313, 88, { size: 22, bold: true, col: INK, align: 'center' });
  pill(ctx, [31, 46, 64], [107, 139, 168], 644, 60, 86, 42, 15, 3); text(ctx, 'RT', 687, 88, { size: 22, bold: true, col: INK, align: 'center' });
  // body
  ctx.beginPath();
  ctx.moveTo(500, 118);
  ctx.bezierCurveTo(435, 118, 405, 138, 356, 143); ctx.bezierCurveTo(300, 149, 263, 175, 258, 241);
  ctx.bezierCurveTo(253, 299, 243, 375, 262, 452); ctx.bezierCurveTo(273, 497, 310, 512, 339, 493);
  ctx.bezierCurveTo(368, 473, 387, 426, 415, 396); ctx.bezierCurveTo(444, 368, 472, 356, 500, 356);
  ctx.bezierCurveTo(528, 356, 556, 368, 585, 396); ctx.bezierCurveTo(613, 426, 632, 473, 661, 493);
  ctx.bezierCurveTo(690, 512, 727, 497, 738, 452); ctx.bezierCurveTo(757, 375, 747, 299, 742, 241);
  ctx.bezierCurveTo(737, 175, 700, 149, 644, 143); ctx.bezierCurveTo(595, 138, 565, 118, 500, 118);
  ctx.closePath(); ctx.fillStyle = css([30, 46, 63]); ctx.fill();
  ctx.strokeStyle = css(EDGE); ctx.lineWidth = 3.5; ctx.lineJoin = 'round'; ctx.stroke();
  // bumpers LB / RB
  pill(ctx, [34, 53, 74], [134, 168, 198], 292, 102, 112, 36, 15, 3); text(ctx, 'LB', 348, 127, { size: 22, bold: true, col: INK, align: 'center' });
  pill(ctx, [34, 53, 74], [134, 168, 198], 596, 102, 112, 36, 15, 3); text(ctx, 'RB', 652, 127, { size: 22, bold: true, col: INK, align: 'center' });
  // guide button (not used)
  ring(ctx, [13, 27, 40], [220, 235, 247], 500, 177, 20, 3);
  circle(ctx, [220, 235, 247], [500, 177], 8, 3);
  // View (Back) and Menu (Start)
  ring(ctx, [34, 56, 75], [152, 181, 207], 447, 214, 11, 2.5);
  rect(ctx, [220, 235, 247], 443, 209, 8, 5, 0, 1); rect(ctx, [220, 235, 247], 441, 215, 8, 5, 0, 1);
  ring(ctx, [34, 56, 75], [152, 181, 207], 553, 214, 11, 2.5);
  for (const dy of [-4, 0, 4]) line(ctx, [220, 235, 247], [548, 214 + dy], [558, 214 + dy], 2.5);
  // left stick
  ring(ctx, [12, 22, 34], [93, 127, 158], 340, 225, 40, 3.5);
  ring(ctx, [27, 42, 58], LIGHT, 340, 225, 25, 3);
  circle(ctx, [38, 57, 77], [340, 225], 11);
  // right stick
  ring(ctx, [12, 22, 34], [93, 127, 158], 615, 340, 40, 3.5);
  ring(ctx, [27, 42, 58], LIGHT, 615, 340, 25, 3);
  circle(ctx, [38, 57, 77], [615, 340], 11);
  // d-pad
  pill(ctx, [34, 57, 77], LIGHT, 435, 320, 20, 60, 6, 2.5);
  pill(ctx, [34, 57, 77], LIGHT, 415, 340, 60, 20, 6, 2.5);
  for (const pts of [[[445, 323], [437, 333], [453, 333]], [[445, 377], [437, 367], [453, 367]], [[418, 350], [428, 342], [428, 358]], [[472, 350], [462, 342], [462, 358]]] as Array<Array<[number, number]>>) polygon(ctx, [230, 241, 251], pts);
  // ABXY
  const abxy: Array<[string, number, number, RGB, RGB]> = [
    ['Y', 650, 180, [242, 201, 76], [26, 26, 26]], ['X', 606, 220, [74, 144, 217], [255, 255, 255]],
    ['B', 694, 220, [224, 90, 79], [255, 255, 255]], ['A', 650, 260, [92, 201, 122], [16, 35, 26]],
  ];
  for (const [ch, cx, cy, fill, ink] of abxy) { circle(ctx, fill, [cx, cy], 19); circle(ctx, DARK, [cx, cy], 19, 2.5); text(ctx, ch, cx, cy + 9, { size: 26, weight: 800, col: ink, align: 'center' }); }
}

/** The annotated picture, drawn in the widget's 760 x 520 layout space. */
function diagram(ctx: CanvasRenderingContext2D) {
  text(ctx, 'LT / RT \u2014 zoom out / in   \u00b7   LB / RB \u2014 previous / next ship', 380, 30, { size: 19, bold: true, col: [188, 217, 238], align: 'center' });
  ctx.save(); ctx.translate(20, 23.2); ctx.scale(0.72, 0.72); controller(ctx); ctx.restore();

  // left stick callout
  line(ctx, GOLD, [204, 186], [234, 185], 2.5); circle(ctx, GOLD, [234, 185], 4);
  text(ctx, 'Left stick', 198, 180, { size: 22, bold: true, col: GOLD, align: 'right' });
  text(ctx, 'moves the cursor', 198, 201, { size: 18, col: SOFT, align: 'right' });

  // d-pad callout
  line(ctx, GOLD, [317, 275], [194, 300], 2.5); circle(ctx, GOLD, [317, 275], 4);
  text(ctx, 'D-pad', 188, 284, { size: 22, bold: true, col: GOLD, align: 'right' });
  text(ctx, '\u25b2 Cannons (Fortify)', 188, 306, { size: 18, col: SOFT, align: 'right' });
  text(ctx, '\u25bc Build ship', 188, 326, { size: 18, col: SOFT, align: 'right' });
  text(ctx, '\u25c0 Sails   \u25b6 Hull', 188, 346, { size: 18, col: SOFT, align: 'right' });

  // right stick callout
  line(ctx, GOLD, [494, 272], [558, 290], 2.5); circle(ctx, GOLD, [494, 272], 4);
  text(ctx, 'Right stick', 564, 290, { size: 22, bold: true, col: GOLD });
  text(ctx, 'moves the map', 564, 311, { size: 18, col: SOFT });

  text(ctx, 'View \u2014 Parley  \u00b7  Menu \u2014 Pause & settings', 380, 436, { size: 18, bold: true, col: [188, 217, 238], align: 'center' });
  text(ctx, 'LS click \u2014 Patrol  \u00b7  RS click \u2014 centre on selection', 380, 462, { size: 18, bold: true, col: [188, 217, 238], align: 'center' });
  text(ctx, 'Xbox button \u2014 not used', 380, 492, { size: 16, col: [127, 163, 196], align: 'center' });
}

/** The right-hand legend cards: one row per control, wrapped to the column width. */
function legend(ctx: CanvasRenderingContext2D, x0: number, x1: number, y0: number) {
  // [chip, chip colour, chip ink, text]
  const rows: Array<[string, RGB, RGB, string]> = [
    ['A', [92, 201, 122], [16, 35, 26], 'Select / Go \u2014 click a ship, a town, the sea or any button (in a parley popup: Yes)'],
    ['B', [224, 90, 79], [255, 255, 255], 'Cancel / back \u2014 clear the selection, close panels (in a parley popup: No)'],
    ['X', [74, 144, 217], [255, 255, 255], 'Command at the cursor \u2014 sail, attack, guard or go on the mission'],
    ['Y', [242, 201, 76], [26, 26, 26], 'Select your whole fleet'],
    ['LB/RB', CHIP, GOLD, 'Previous / next ship \u2014 centres the map on it'],
    ['D-pad', CHIP, GOLD, '\u25c0 Sails  \u25b6 Hull  \u25b2 Cannons (town: Fortify)  \u25bc Build'],
    ['View', CHIP, GOLD, 'Parley \u2014 team up with the nearest captain / leave the alliance'],
    ['Menu', CHIP, GOLD, 'Pause menu \u2014 volume, interface size, reduce motion, leave'],
    ['LS/RS', CHIP, GOLD, 'Stick click \u2014 Patrol / centre on the selected ships'],
  ];
  let y = y0;
  const size = 13.5, lineH = 17;
  for (const [chip, col, ink, desc] of rows) {
    const one = chip.length === 1;
    let cw = 24;
    if (one) {
      ring(ctx, col, [16, 24, 32], x0 + 12, y + 11, 11, 1.5);
      text(ctx, chip, x0 + 12, y + 16, { size: 14, weight: 800, col: ink, align: 'center' });
    } else {
      ctx.font = font(11.5, true); cw = Math.max(40, ctx.measureText(chip).width + 16);
      pill(ctx, col, [60, 110, 150], x0, y + 1, cw, 21, 6, 1.5);
      text(ctx, chip, x0 + cw / 2, y + 16, { size: 11.5, bold: true, col: ink, align: 'center' });
    }
    const tx = x0 + cw + 9;
    const lines = wrapText(ctx, desc, size, x1 - tx);
    lines.forEach((l, i) => text(ctx, l, tx, y + 15 + i * lineH, { size, col: i === 0 ? INK : SOFT }));
    y += Math.max(23, lines.length * lineH + 5) + 6;
  }
  return y;
}

/**
 * Draws the whole controller map (diagram + legend + how to open it) inside a PADMAP_W x PADMAP_H box at (x, y), scaled by `s`.
 * Callers: Hud.helpScreen (Controller tab) and Menu's Controls overlay.
 */
export function drawPadMap(ctx: CanvasRenderingContext2D, x: number, y: number, s = 1) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  ctx.save(); ctx.translate(0, 2); ctx.scale(0.78, 0.78); diagram(ctx); ctx.restore();
  legend(ctx, 612, 994, 12);
  // footer: how to reach this page
  text(ctx, 'HOW TO OPEN THIS MAP IN A MATCH', 8, 442, { size: 14.5, bold: true, col: GOLD });
  text(ctx, 'Start \u2192 Controller map (pause menu)   \u00b7   hold View (Back) for 0.6 s   \u00b7   H \u2192 Controller tab', 8, 466, { size: 13.5, col: INK });
  text(ctx, 'On the start screen: the Controls button.  LB / RB flip help pages, B or a click closes.  PlayStation pads share this layout.', 8, 489, { size: 12.5, col: MUTED });
  ctx.restore();
}

/** The gold on-screen cursor drawn while a controller is in use (start menu). */
export function drawPadCursor(ctx: CanvasRenderingContext2D, x: number, y: number) {
  circle(ctx, [0, 0, 0], [x + 1, y + 1], 15, 3); circle(ctx, [255, 255, 255], [x, y], 14, 2); circle(ctx, [255, 230, 120], [x, y], 4);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as Array<[number, number]>) line(ctx, [255, 255, 255], [x + dx * 10, y + dy * 10], [x + dx * 20, y + dy * 20], 2);
}
