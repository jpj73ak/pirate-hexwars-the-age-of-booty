// "Emmanuel: The Captain Steps Down" — a five-beat Christmas Eve cut scene for the web client.
// Fog-shrouded bay, two rival galleons, and a proud captain who steps down from his quarterdeck to kneel
// beside the lowest sailor and point everyone to Christ — the King who left a higher throne for sinners like us.
// Every beat is data-driven (camera, lighting, layers, speaker metadata, dialogue, interactive prompt) and
// rendered with the same 1280x720 Canvas 2D helpers as the other two cut scenes.
import { clamp, lerp, mix, shade, TAU, CUTSCENE_DUR, type RGB } from './core';
import { makeCanvas, type Canvas } from './draw';
import {
  CW, CH, buf, windowA, ease, poly, circle, ell, line, rrect, txt, wrap, glow, stars, snowfall, vignette,
  type Ctx2,
} from './cutscene';

const SERIF = 'Georgia, "Times New Roman", serif';
const rgb = (r: number, g: number, b: number, a = 1) => a >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${a})`;
const rgbC = (c: RGB, a = 1) => rgb(c[0], c[1], c[2], a);
const INK = 'rgb(24,16,12)';
const SERIF_FONT = SERIF;
void CUTSCENE_DUR;

// ------------------------------------------------------------------ typed storyboard data
export type EmmanuelBeatId = 'pride' | 'song' | 'step-down' | 'kneel' | 'true-king';
export type SpeakerId = 'narrator' | 'captain' | 'singer' | 'scripture';
export type DialogueStyle = 'narration' | 'speech' | 'lyric' | 'scripture';
export type CameraFocus = 'standoff' | 'hands' | 'stairs' | 'plank' | 'sky';

export interface SpeakerMeta {
  id: SpeakerId;
  name: string;
  role: string;
  color: RGB;
  italic: boolean;
}

export const EMMANUEL_SPEAKERS: Record<SpeakerId, SpeakerMeta> = {
  narrator: { id: 'narrator', name: 'Narrator', role: 'Christmas Eve', color: [244, 226, 196], italic: true },
  captain: { id: 'captain', name: 'The Captain', role: 'a broken sinner', color: [255, 222, 138], italic: false },
  singer: { id: 'singer', name: 'Voice across the water', role: 'the enemy crow’s nest', color: [178, 220, 250], italic: true },
  scripture: { id: 'scripture', name: 'Philippians 2:6–8', role: 'Scripture', color: [255, 238, 178], italic: true },
};

export interface RawDialogueLine {
  speaker: SpeakerId;
  text: string;
  style?: DialogueStyle;
  cps?: number;
  hold?: number;
  minStart?: number;
}

export interface DialogueLine extends RawDialogueLine {
  start: number;
  typingEnd: number;
  end: number;
  cps: number;
}

export interface CameraCue {
  focus: CameraFocus;
  from: [number, number];
  to: [number, number];
  zoomFrom: number;
  zoomTo: number;
  easing: 'easeInOut' | 'easeOut' | 'linear';
}

export interface VisualLayer {
  id: string;
  kind: 'sky' | 'stars' | 'clouds' | 'sea' | 'fog' | 'ships' | 'quarterdeck' | 'stairs' | 'crew' | 'captain' | 'prisoner' | 'crow-nest' | 'lantern' | 'bible' | 'cross' | 'bandage' | 'star' | 'beam' | 'fire' | 'crowd' | 'flags';
  alpha: number;
  parallax: number;
  note?: string;
}

export interface LightingState {
  warmLantern: number;
  coldMoon: number;
  starLight: number;
  fog: number;
}

export interface InteractivePrompt {
  id: 'step-down';
  label: string;
  beat: EmmanuelBeatId;
  x: number;
  y: number;
  w: number;
  h: number;
  required: boolean;
  hint: string;
}

export interface CutsceneBeat {
  id: EmmanuelBeatId;
  index: number;
  chapter: string;
  title: string;
  subtitle: string;
  camera: CameraCue;
  layers: readonly VisualLayer[];
  lighting: LightingState;
  lines: readonly DialogueLine[];
  duration: number;
  prompt?: InteractivePrompt;
  promptAt?: number;
  closingAt?: number;
  sourceLinesBeforePrompt?: readonly RawDialogueLine[];
  sourceLinesAfterPrompt?: readonly RawDialogueLine[];
}

interface BeatDef {
  id: EmmanuelBeatId;
  title: string;
  subtitle: string;
  camera: CameraCue;
  layers: readonly VisualLayer[];
  lighting: LightingState;
  lines?: readonly RawDialogueLine[];
  linesBeforePrompt?: readonly RawDialogueLine[];
  linesAfterPrompt?: readonly RawDialogueLine[];
  prompt?: InteractivePrompt;
  minDuration?: number;
  closingLineIndex?: number;
}

const lineDef = (speaker: SpeakerId, text: string, style: DialogueStyle = 'narration', extra: Partial<RawDialogueLine> = {}): RawDialogueLine => ({ speaker, text, style, ...extra });

const BEAT_DEFS: readonly BeatDef[] = [
  {
    id: 'pride',
    title: 'I. The Throne of Pride',
    subtitle: 'Christmas Eve · two rival galleons in the fog',
    camera: { focus: 'standoff', from: [640, 360], to: [610, 330], zoomFrom: 1.0, zoomTo: 1.04, easing: 'easeInOut' },
    layers: [
      { id: 'sky', kind: 'sky', alpha: 1, parallax: 0 },
      { id: 'stars', kind: 'stars', alpha: 0.55, parallax: 0.05 },
      { id: 'fog', kind: 'fog', alpha: 0.9, parallax: 0.15 },
      { id: 'ships', kind: 'ships', alpha: 1, parallax: 0.35, note: 'both galleons, cannons run out' },
      { id: 'quarterdeck', kind: 'quarterdeck', alpha: 1, parallax: 0.7 },
      { id: 'crew', kind: 'crew', alpha: 1, parallax: 0.8 },
      { id: 'prisoner', kind: 'prisoner', alpha: 1, parallax: 0.8 },
      { id: 'captain', kind: 'captain', alpha: 1, parallax: 0.82, note: 'gold-trimmed coat, feathered tricorn, high above' },
      { id: 'lantern', kind: 'lantern', alpha: 1, parallax: 0.85 },
    ],
    lighting: { warmLantern: 0.55, coldMoon: 0.7, starLight: 0.1, fog: 0.9 },
    lines: [
      lineDef('narrator', 'Christmas Eve. Two rival galleons lie locked in the fog, every cannon run out.', 'narration', { hold: 1.5 }),
      lineDef('narrator', 'High on the quarterdeck, the captain stands in his gold-trimmed coat and feathered tricorn — a throne of pride above his shivering crew.', 'narration', { hold: 1.5 }),
      lineDef('captain', 'Keep your eyes down, lads. A captain does not come down to the likes of you.', 'speech', { hold: 1.7 }),
    ],
    minDuration: 14.5,
  },
  {
    id: 'song',
    title: 'II. The Convicting Song',
    subtitle: '“O Come, O Come, Emmanuel”',
    camera: { focus: 'hands', from: [640, 340], to: [540, 350], zoomFrom: 1.02, zoomTo: 1.08, easing: 'easeInOut' },
    layers: [
      { id: 'sky', kind: 'sky', alpha: 1, parallax: 0 },
      { id: 'stars', kind: 'stars', alpha: 0.6, parallax: 0.05 },
      { id: 'fog', kind: 'fog', alpha: 0.8, parallax: 0.15 },
      { id: 'ships', kind: 'ships', alpha: 0.95, parallax: 0.3, note: 'enemy ship, crow’s nest singing' },
      { id: 'crow-nest', kind: 'crow-nest', alpha: 1, parallax: 0.4 },
      { id: 'captain', kind: 'captain', alpha: 1, parallax: 0.78, note: 'blood-stained hands, pocket Bible and cross' },
      { id: 'bible', kind: 'bible', alpha: 1, parallax: 0.8 },
      { id: 'cross', kind: 'cross', alpha: 1, parallax: 0.8 },
      { id: 'lantern', kind: 'lantern', alpha: 1, parallax: 0.85 },
    ],
    lighting: { warmLantern: 0.7, coldMoon: 0.8, starLight: 0.12, fog: 0.8 },
    lines: [
      lineDef('singer', 'O come, O come, Emmanuel…', 'lyric', { hold: 1.2, cps: 30 }),
      lineDef('narrator', 'Across the dark water, a lone trembling voice rises from the enemy crow’s nest.', 'narration', { hold: 1.4 }),
      lineDef('captain', 'Blood on my hands… and still that song.', 'speech', { hold: 1.6, cps: 34 }),
      lineDef('narrator', 'He draws a worn, salt-warped pocket Bible and a wooden cross from beneath his coat.', 'narration', { hold: 1.5 }),
      lineDef('scripture', '“And being found in human form, he humbled himself…” — Philippians 2:8', 'scripture', { hold: 1.7 }),
    ],
    minDuration: 17.5,
  },
  {
    id: 'step-down',
    title: 'III. Stepping Down',
    subtitle: 'Kenosis · he empties himself and comes down',
    camera: { focus: 'stairs', from: [430, 360], to: [650, 420], zoomFrom: 1.0, zoomTo: 1.06, easing: 'easeInOut' },
    layers: [
      { id: 'sky', kind: 'sky', alpha: 1, parallax: 0 },
      { id: 'stars', kind: 'stars', alpha: 0.5, parallax: 0.05 },
      { id: 'fog', kind: 'fog', alpha: 0.7, parallax: 0.15 },
      { id: 'quarterdeck', kind: 'quarterdeck', alpha: 1, parallax: 0.5 },
      { id: 'stairs', kind: 'stairs', alpha: 1, parallax: 0.55 },
      { id: 'lantern', kind: 'lantern', alpha: 1, parallax: 0.6 },
      { id: 'captain', kind: 'captain', alpha: 1, parallax: 0.72, note: 'hat, cutlass, coat laid aside; walks down the stairs' },
    ],
    lighting: { warmLantern: 0.8, coldMoon: 0.55, starLight: 0.14, fog: 0.7 },
    linesBeforePrompt: [
      lineDef('narrator', 'The song will not let him stay on his throne.', 'narration', { hold: 0.5 }),
    ],
    linesAfterPrompt: [
      lineDef('narrator', 'He lays aside his feathered hat, unbuckles his cutlass, and sheds his captain’s coat.', 'narration', { hold: 1.4 }),
      lineDef('scripture', '“Though he was in the form of God… he emptied himself…” — Philippians 2:6–7', 'scripture', { hold: 1.8 }),
      lineDef('captain', 'No more throne. No more fear.', 'speech', { hold: 1.4, cps: 32 }),
    ],
    prompt: {
      id: 'step-down',
      label: '[ Step Down from the Quarterdeck ]',
      beat: 'step-down',
      x: 390, y: 430, w: 500, h: 58,
      required: true,
      hint: 'Click the prompt  ·  or press Space',
    },
    minDuration: 15.0,
  },
  {
    id: 'kneel',
    title: 'IV. Kneeling in the Dirt',
    subtitle: 'With us · at eye level with the lowest',
    camera: { focus: 'plank', from: [560, 400], to: [610, 420], zoomFrom: 1.02, zoomTo: 1.07, easing: 'easeInOut' },
    layers: [
      { id: 'sky', kind: 'sky', alpha: 1, parallax: 0 },
      { id: 'fog', kind: 'fog', alpha: 0.65, parallax: 0.1 },
      { id: 'quarterdeck', kind: 'quarterdeck', alpha: 1, parallax: 0.2, note: 'wet main deck planks' },
      { id: 'crew', kind: 'crew', alpha: 1, parallax: 0.7 },
      { id: 'captain', kind: 'captain', alpha: 1, parallax: 0.75, note: 'kneeling, linen shirt, torn sleeve' },
      { id: 'bandage', kind: 'bandage', alpha: 1, parallax: 0.75 },
      { id: 'lantern', kind: 'lantern', alpha: 1, parallax: 0.8 },
    ],
    lighting: { warmLantern: 0.92, coldMoon: 0.35, starLight: 0.2, fog: 0.65 },
    lines: [
      lineDef('narrator', 'He does not give a speech. He kneels on the wet planks beside the lowest deckhands and the captured enemy sailor.', 'narration', { hold: 1.5 }),
      lineDef('narrator', 'He tears a strip from his own clean linen sleeve and binds a wounded sailor’s arm.', 'narration', { hold: 1.5 }),
      lineDef('captain', 'I am not your savior, lads. I am a beggar who found bread.', 'speech', { hold: 1.8, cps: 34 }),
      lineDef('scripture', '“Emmanuel” — God with us.', 'scripture', { hold: 1.7 }),
    ],
    minDuration: 16.0,
  },
  {
    id: 'true-king',
    title: 'V. Pointing to the True King',
    subtitle: 'He must increase · I must decrease',
    camera: { focus: 'sky', from: [640, 350], to: [640, 250], zoomFrom: 1.0, zoomTo: 1.05, easing: 'easeOut' },
    layers: [
      { id: 'sky', kind: 'sky', alpha: 1, parallax: 0 },
      { id: 'stars', kind: 'stars', alpha: 0.55, parallax: 0.05 },
      { id: 'clouds', kind: 'clouds', alpha: 1, parallax: 0.12 },
      { id: 'star', kind: 'star', alpha: 1, parallax: 0.18 },
      { id: 'beam', kind: 'beam', alpha: 1, parallax: 0.18 },
      { id: 'ships', kind: 'ships', alpha: 1, parallax: 0.35, note: 'flags lowered, gunports closed' },
      { id: 'flags', kind: 'flags', alpha: 1, parallax: 0.35 },
      { id: 'fire', kind: 'fire', alpha: 1, parallax: 0.55 },
      { id: 'crowd', kind: 'crowd', alpha: 1, parallax: 0.6 },
      { id: 'captain', kind: 'captain', alpha: 1, parallax: 0.62, note: 'points to the star, then looks up with his crew' },
    ],
    lighting: { warmLantern: 0.45, coldMoon: 0.55, starLight: 1.0, fog: 0.55 },
    lines: [
      lineDef('narrator', 'Across the bay, the rival captain lowers his spyglass and removes his hat. Both ships lower their Jolly Rogers and close their gunports.', 'narration', { hold: 1.6 }),
      lineDef('captain', 'Look at me, lads. A thief, a murderer, and a proud old fool. Tonight, I don’t need you to fear me. Tonight, we celebrate a King who left a throne higher than any ship’s mast to come down into the mud for wretches like us.', 'speech', { hold: 2.6, cps: 38 }),
      lineDef('narrator', 'Through parting clouds, a single bright star shines on a sandbar between the ships, where both crews gather around a driftwood fire.', 'narration', { hold: 1.6 }),
      lineDef('narrator', 'The captain looks up. One by one, his crew follows his gaze — eyes fixed not on him, but on the star above.', 'narration', { hold: 1.8 }),
      lineDef('scripture', '“Emmanuel — God with us.”  — Philippians 2:6–8', 'scripture', { hold: 2.2 }),
    ],
    closingLineIndex: 3,
    minDuration: 28.0,
  },
];

function computeBeatLines(def: BeatDef): { lines: DialogueLine[]; promptAt?: number; closingAt?: number; duration: number } {
  const lines: DialogueLine[] = [];
  let cursor = 0.2;
  const add = (raw: RawDialogueLine): DialogueLine => {
    const cps = raw.cps ?? (raw.style === 'lyric' ? 30 : raw.style === 'scripture' ? 34 : 38);
    const typingTime = Math.max(.55, raw.text.length / cps);
    const start = Math.max(cursor, raw.minStart ?? 0);
    const typingEnd = start + typingTime;
    const end = typingEnd + (raw.hold ?? 1.2);
    const line: DialogueLine = { ...raw, start, typingEnd, end, cps };
    lines.push(line);
    cursor = end + 0.12;
    return line;
  };
  let promptAt: number | undefined;
  if (def.prompt) {
    for (const raw of def.linesBeforePrompt ?? []) add(raw);
    promptAt = (lines.length ? lines[lines.length - 1]!.end : .2) + 0.18;
    cursor = promptAt + 0.22;
    for (const raw of def.linesAfterPrompt ?? []) add(raw);
  } else {
    for (const raw of def.lines ?? []) add(raw);
  }
  let closingAt: number | undefined;
  if (def.closingLineIndex !== undefined && lines[def.closingLineIndex]) closingAt = Math.max(0.2, lines[def.closingLineIndex]!.start - 1.2);
  const duration = Math.max(cursor + 0.65, def.minDuration ?? 0);
  return { lines, promptAt, closingAt, duration };
}

export const EMMANUEL_BEATS: readonly CutsceneBeat[] = BEAT_DEFS.map((def, index) => {
  const built = computeBeatLines(def);
  return {
    ...def, index, chapter: `Chapter ${index + 1} of ${BEAT_DEFS.length}`, lines: built.lines,
    duration: built.duration, promptAt: built.promptAt, closingAt: built.closingAt,
    sourceLinesBeforePrompt: def.linesBeforePrompt, sourceLinesAfterPrompt: def.linesAfterPrompt,
  };
});

export const EMMANUEL_DURATION = EMMANUEL_BEATS.reduce((a, b) => a + b.duration, 0);
export const EMMANUEL_CHAPTERS = (() => {
  let acc = 0; const out = [0];
  for (const b of EMMANUEL_BEATS) { acc += b.duration; out.push(Math.round(acc * 1000) / 1000); }
  return out as readonly number[];
})();

const CONT = { x: CW - 246, y: 16, w: 224, h: 48 };
const MENU = { x: 18, y: 16, w: 156, h: 44 };

// ------------------------------------------------------------------ small text / ui helpers
const T = (c: Ctx2, s: string, x: number, yTop: number, size: number, col: string, o: { bold?: boolean; italic?: boolean; align?: CanvasTextAlign; alpha?: number } = {}) =>
  txt(c, s, x, yTop + size * .82, size, col, o);

function ornament(c: Ctx2, cx: number, cy: number, r: number, alpha: number, col = 'rgb(255,214,110)') {
  if (alpha <= 0) return;
  c.save(); c.globalAlpha = clamp(alpha, 0, 1);
  poly(c, [[cx, cy - r], [cx + r, cy], [cx, cy + r], [cx - r, cy]], col, 'rgb(120,84,30)', 1);
  line(c, cx - r * 2.2, cy, cx - r * 1.1, cy, col, 1); line(c, cx + r * 1.1, cy, cx + r * 2.2, cy, col, 1);
  c.restore();
}

function drawHeading(c: Ctx2, chapter: string, title: string, subtitle: string, alpha: number) {
  if (alpha <= 0) return;
  T(c, chapter.toUpperCase(), CW / 2 + 1, 70 + 1, 13, 'rgba(12,8,18,.72)', { bold: true, align: 'center', alpha });
  T(c, chapter.toUpperCase(), CW / 2, 70, 13, 'rgb(255,224,150)', { bold: true, align: 'center', alpha });
  T(c, title, CW / 2 + 2, 86 + 2, 31, 'rgba(12,8,18,.78)', { bold: true, align: 'center', alpha });
  T(c, title, CW / 2, 86, 31, 'rgb(255,243,214)', { bold: true, align: 'center', alpha });
  T(c, subtitle, CW / 2, 120, 18, 'rgb(196,220,248)', { italic: true, align: 'center', alpha: alpha * .95 });
  const w = 160 + title.length * 4;
  ornament(c, CW / 2 - w, 104, 4, alpha * .85); ornament(c, CW / 2 + w, 104, 4, alpha * .85);
}
function beatTitle(c: Ctx2, beat: CutsceneBeat, bt: number, alpha: number) {
  const finalTitle = beat.id === 'true-king' && beat.closingAt !== undefined && bt >= beat.closingAt + .9;
  if (finalTitle) drawHeading(c, 'Emmanuel', 'Emmanuel · God with Us', '“He humbled himself…” — Philippians 2:8', alpha);
  else drawHeading(c, beat.chapter, beat.title, beat.subtitle, alpha);
}

function lyric(c: Ctx2, lines: string[], alpha: number, y = 154, size = 24) {
  if (alpha <= 0) return;
  let yy = y;
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i]!, fs = i === 0 ? size : size - 4;
    c.save(); c.font = `${i === 0 ? 'bold ' : ''}italic ${fs}px ${SERIF}`;
    const w = c.measureText(s).width;
    rrect(c, CW / 2 - w / 2 - 22, yy - 6, w + 44, fs + 16, 'rgba(4,8,20,.48)', 'rgba(232,190,96,.36)', 2, 14);
    T(c, s, CW / 2 + 1, yy - fs * .82 + 1, fs, 'rgba(18,10,4,.55)', { align: 'center', bold: i === 0, italic: true, alpha });
    T(c, s, CW / 2, yy - fs * .82, fs, i === 0 ? 'rgb(255,231,156)' : 'rgb(220,232,246)', { align: 'center', bold: i === 0, italic: true, alpha });
    c.restore();
    yy += fs + 16;
  }
}

// ------------------------------------------------------------------ atmosphere
function backdrop(c: Ctx2, t: number, o: { horizon?: number; starry?: number; fog?: number; cloudCover?: number; warm?: number; cold?: number } = {}) {
  const horizon = o.horizon ?? 420;
  const g = c.createLinearGradient(0, 0, 0, horizon);
  g.addColorStop(0, rgb(5, 10, 26)); g.addColorStop(.52, rgb(12, 24, 48)); g.addColorStop(1, rgb(26, 50, 80));
  c.fillStyle = g; c.fillRect(0, 0, CW, horizon);
  stars(c, t, o.starry ?? .55);
  glow(c, 1000, 120, 190, [180, 210, 240], .12 * (o.cold ?? 1));
  const cover = o.cloudCover ?? .8;
  if (cover > 0) {
    c.save();
    for (let i = 0; i < 7; i++) {
      const x = ((i * 241 + t * (4 + i * 1.2)) % (CW + 380)) - 190;
      const y = 80 + (i % 4) * 54 + Math.sin(t * .17 + i) * 8;
      c.globalAlpha = clamp(cover * (.30 + .08 * (i % 3)), 0, 1);
      ell(c, x, y, 330 + (i % 3) * 120, 48 + (i % 2) * 22, 'rgb(38,54,82)');
      c.globalAlpha = clamp(cover * .17, 0, 1);
      ell(c, x + 64, y - 14, 200, 24, 'rgb(72,90,118)');
    }
    c.restore();
  }
  const sg = c.createLinearGradient(0, horizon, 0, CH);
  sg.addColorStop(0, rgb(24, 54, 88)); sg.addColorStop(.48, rgb(12, 32, 58)); sg.addColorStop(1, rgb(6, 18, 38));
  c.fillStyle = sg; c.fillRect(0, horizon, CW, CH - horizon);
  line(c, 0, horizon, CW, horizon, 'rgb(66,104,138)', 1);
  for (let i = 0; i < 40; i++) {
    const yy = horizon + 8 + i * 7.1 + Math.sin(t * .6 + i * .7) * 1.5; if (yy > CH) continue;
    const sp = 8 + (i % 5) * 4, x = ((i * 173 + t * sp) % (CW + 220)) - 110, ln = 22 + (i % 4) * 16;
    c.beginPath();
    for (let j = 0; j <= 6; j++) { const px = x + j * ln / 6, py = yy + Math.sin(t * 1.2 + i * 1.7 + j * .8) * 2; j ? c.lineTo(px, py) : c.moveTo(px, py); }
    c.strokeStyle = rgbC(mix([56, 94, 132], [22, 46, 78], clamp((yy - horizon) / (CH - horizon), 0, 1)));
    c.lineWidth = i % 6 === 0 ? 2 : 1; c.stroke();
  }
  for (let i = 0; i < 14; i++) { const yy = horizon + 6 + i * 12, ww = 42 + i * 7 + 8 * Math.sin(t * 1.4 + i); ell(c, 1000 - ww, yy - 1.5, ww * 2, 3, rgbC(mix([24, 48, 80], [190, 216, 238], .15 * (1 - i / 18) * (o.cold ?? 1)))); }
  const warm = o.warm ?? 0;
  if (warm > 0) glow(c, 640, horizon + 24, 330, [255, 190, 100], .11 * warm);
  const fog = o.fog ?? .8;
  if (fog > 0) {
    c.save();
    for (let i = 0; i < 10; i++) {
      const x = ((i * 197 + t * (10 + i * 2.5)) % (CW + 520)) - 260;
      const y = horizon - 34 + (i % 5) * 34 + Math.sin(t * .4 + i) * 10;
      c.globalAlpha = clamp(fog * (.055 + (i % 3) * .025), 0, 1);
      ell(c, x, y, 440 + (i % 4) * 140, 64 + (i % 3) * 26, 'rgb(168,196,220)');
    }
    c.restore();
  }
}

function snowDust(c: Ctx2, t: number, alpha = .3, n = 26) {
  if (alpha <= 0) return;
  for (let i = 0; i < n; i++) {
    const x = ((i * 173 + t * (16 + (i % 5) * 5)) % (CW + 30)) - 15, y = ((i * 97 + t * (22 + (i % 4) * 6)) % 520);
    circle(c, x, y, Math.max(1, 1 + (i % 3) * .6), `rgba(240,246,255,${.55 * alpha})`);
  }
}

function drawStar(c: Ctx2, x: number, y: number, r: number, t: number, alpha = 1) {
  if (alpha <= 0) return;
  const pulse = .9 + .1 * Math.sin(t * 2.0);
  for (const [rr, a] of [[r * 4.4, .20], [r * 2.4, .36], [r * 1.2, .68]] as Array<[number, number]>) glow(c, x, y, rr * pulse, [255, 232, 160], a * alpha);
  for (let ang = 0; ang < 360; ang += 15) {
    const a = ang * Math.PI / 180, long = ang % 45 === 0, ln = r * (long ? 3.1 : 1.5) * (.92 + .08 * Math.sin(t * 2.1 + ang)) * pulse;
    line(c, x, y, x + Math.cos(a) * ln, y + Math.sin(a) * ln, long ? rgb(255, 240, 188, alpha) : rgb(240, 212, 148, alpha), long ? 2 : 1);
  }
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < 16; i++) { const a = i * TAU / 16 - Math.PI / 2 + t * .05, rr = (i % 2 === 0 ? r : r * .34) * pulse; pts.push([x + Math.cos(a) * rr * 1.15, y + Math.sin(a) * rr]); }
  poly(c, pts, rgb(255, 247, 205, alpha), rgb(196, 148, 64, alpha), 2);
  circle(c, x, y, Math.max(2, r * .27), rgb(255, 255, 242, alpha));
}

function drawLantern(c: Ctx2, x: number, y: number, r: number, alpha: number, t: number) {
  if (alpha <= 0) return;
  const flick = .86 + .14 * Math.sin(t * 7.3) + .05 * Math.sin(t * 13.1);
  glow(c, x, y + r * .2, r * 4.6, [255, 190, 96], .48 * alpha * flick);
  glow(c, x, y + r * .2, r * 1.8, [255, 230, 160], .7 * alpha * flick);
  line(c, x, y - r * 1.7, x, y - r * .9, 'rgb(66,48,30)', 2);
  rrect(c, x - r * .55, y - r * .9, r * 1.1, r * 1.5, 'rgb(96,74,42)', 'rgb(36,26,16)', 2, 3);
  rrect(c, x - r * .38, y - r * .7, r * .76, r * 1.1, 'rgb(255,224,140)', undefined, 1, 2);
  line(c, x - r * .55, y - r * .25, x + r * .55, y - r * .25, 'rgb(72,52,30)', 2);
  circle(c, x, y + r * .05, Math.max(1.5, r * .22), 'rgb(255,250,220)');
}

function drawCloudsOverStar(c: Ctx2, t: number, alpha: number) {
  if (alpha <= 0) return;
  c.save();
  for (let i = 0; i < 5; i++) {
    const x = ((i * 280 + t * (4 + i)) % (CW + 500)) - 250;
    const y = 182 + (i % 3) * 36;
    c.globalAlpha = clamp(alpha * (.46 + (i % 2) * .12), 0, 1);
    ell(c, x, y, 480 + (i % 3) * 120, 72, 'rgb(44,58,86)');
    c.globalAlpha = clamp(alpha * .28, 0, 1);
    ell(c, x + 80, y - 16, 280, 34, 'rgb(92,112,142)');
  }
  c.restore();
}

// ------------------------------------------------------------------ ships
interface GalleonOpts {
  coat?: RGB;
  flagLower?: number;
  cannonsOut?: number;
  gunportsClosed?: number;
  crowsNest?: boolean;
  lantern?: number;
  dark?: number;
}

function drawGalleon(c: Ctx2, x: number, y: number, scale: number, flip: boolean, t: number, o: GalleonOpts = {}) {
  const coat = o.coat ?? [54, 78, 118];
  const dark = o.dark ?? 0;
  c.save(); c.translate(x, y); c.scale(scale * (flip ? -1 : 1), scale);
  // soft water reflection / shadow under the hull
  ell(c, -160, 26, 340, 30, 'rgba(2,8,18,.35)');
  const hullCol = rgbC(mix([44, 30, 20], [22, 30, 48], dark));
  const hullDark = rgbC(mix([22, 14, 10], [10, 16, 30], dark));
  const trim = rgbC(mix([214, 170, 84], [100, 128, 158], dark * .7));
  // masts and yards
  const mast = rgbC(mix([40, 28, 18], [16, 24, 40], dark));
  line(c, 70, -22, 78, -214, mast, 8);
  line(c, -34, -22, -34, -270, mast, 11);
  line(c, -132, -22, -140, -184, mast, 7);
  line(c, 166, -26, 230, -64, mast, 6);
  line(c, -106, -206, 28, -216, mast, 4); line(c, -122, -176, -46, -184, mast, 4);
  line(c, 30, -168, 126, -160, mast, 4); line(c, -118, -132, -158, -128, mast, 3);
  // rigging
  c.save(); c.strokeStyle = rgbC(mix([130, 144, 158], [66, 84, 110], dark), .55); c.lineWidth = 1.2;
  for (const [x1, y1, x2, y2] of [[-34, -268, 70, -208], [-34, -268, -140, -182], [-34, -208, 78, -160], [78, -212, 166, -30], [-140, -182, -166, -24]] as Array<[number, number, number, number]>) { c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); }
  c.restore();
  // furled sails (layered folds)
  const sail = rgbC(mix([196, 190, 172], [84, 104, 132], dark));
  const sailShade = rgbC(mix([124, 118, 104], [46, 62, 88], dark));
  for (const [cx, cy, w, h] of [[-34, -238, 86, 22], [-34, -208, 100, 24], [-34, -176, 96, 22], [78, -186, 76, 20], [78, -152, 82, 20], [-140, -162, 54, 16], [-140, -136, 58, 16]] as Array<[number, number, number, number]>) {
    ell(c, cx - w / 2, cy - h / 2, w, h, sailShade);
    ell(c, cx - w / 2 + 4, cy - h / 2 - 2, w - 10, h - 5, sail);
    for (let k = -2; k <= 2; k++) line(c, cx + k * w * .16, cy - h * .36, cx + k * w * .16 + 4, cy + h * .28, rgbC(shade(mix([150, 142, 124], [60, 78, 102], dark), .82)), 1);
  }
  // bowsprit sail
  poly(c, [[182, -54], [230, -64], [212, -28]], sailShade, sail, 1);
  // hull
  poly(c, [[-176, -24], [-146, 36], [140, 36], [180, -24], [148, 28], [-138, 28]], hullCol, hullDark, 3);
  poly(c, [[-176, -24], [-166, -12], [168, -12], [180, -24]], trim, hullDark, 2);
  poly(c, [[-176, -24], [-166, -12], [168, -12], [180, -24]], hullCol, hullDark, 2);
  line(c, -148, 4, 146, 4, rgbC(mix([148, 108, 66], [58, 78, 106], dark)), 2);
  for (let k = -5; k <= 5; k++) line(c, k * 26, -10, k * 23, 30, rgbC(mix([104, 74, 44], [38, 54, 80], dark), .7), 1);
  // gunports and cannons
  const open = clamp((o.cannonsOut ?? 1) * (1 - (o.gunportsClosed ?? 0)), 0, 1);
  for (let i = 0; i < 5; i++) {
    const px = -116 + i * 57, py = 8;
    rrect(c, px - 10, py - 7, 20, 14, 'rgb(18,12,10)', undefined, 1, 2);
    if (open > .15) {
      const bl = 16 * open;
      line(c, px, py, px + bl, py + 1, rgbC(mix([38, 34, 36], [18, 20, 28], dark)), 7);
      circle(c, px + bl, py + 1, 4, 'rgb(10,10,12)');
      glow(c, px + bl + 2, py + 1, 12, [255, 150, 70], .18 * open);
    } else {
      rrect(c, px - 10, py - 7, 20, 14, rgbC(mix([60, 42, 26], [22, 30, 46], dark)), trim, 1, 2);
      line(c, px - 10, py, px + 10, py, rgbC(mix([30, 20, 12], [12, 18, 32], dark)), 2);
    }
  }
  // stern lantern
  const lan = o.lantern ?? .8;
  if (lan > 0) { glow(c, -166, -2, 36, [255, 196, 100], .5 * lan); circle(c, -166, -2, 4.5, 'rgb(255,224,146)'); }
  // crow's nest platform (the singer stands here in Beat II)
  if (o.crowsNest !== false) {
    rrect(c, -58, -256, 48, 12, rgbC(mix([70, 48, 28], [26, 34, 50], dark)), hullDark, 2, 3);
    line(c, -56, -246, -56, -270, mast, 2); line(c, -12, -246, -12, -270, mast, 2);
    ell(c, -28, -268, 24, 16, rgbC(mix([214, 174, 96], [110, 132, 160], dark), .85));
  }
  // Jolly Roger, hauled down as far as flagLower says
  const fl = clamp(o.flagLower ?? 0, 0, 1);
  const fy = lerp(-266, -126, fl);
  line(c, -34, -270, -34, -240, mast, 2);
  const fw = 46, fh = 30, fxx = -34, fyy = fy;
  poly(c, [[fxx, fyy], [fxx + fw, fyy + 4 + fl * 5], [fxx + fw - 5, fyy + fh], [fxx, fyy + fh - 2]], rgbC(mix([18, 16, 18], [34, 30, 34], dark)), rgbC(mix([66, 52, 38], [30, 38, 54], dark)), 2);
  circle(c, fxx + 21, fyy + 12, 6, 'rgb(236, 234, 224)');
  circle(c, fxx + 18.7, fyy + 11, 1.7, 'rgb(28,24,24)'); circle(c, fxx + 23.3, fyy + 11, 1.7, 'rgb(28,24,24)');
  line(c, fxx + 16, fyy + 20, fxx + 26, fyy + 26, 'rgb(236,234,224)', 2); line(c, fxx + 26, fyy + 20, fxx + 16, fyy + 26, 'rgb(236,234,224)', 2);
  c.restore();
  void t; void coat;
}

// ------------------------------------------------------------------ people
interface CaptainState {
  hat: boolean;
  coat: boolean;
  cutlass: boolean;
  blood?: boolean;
  pose?: 'sides' | 'hold' | 'point' | 'open';
  lookingUp?: boolean;
  hatAlpha?: number;
}

function drawCaptainStanding(c: Ctx2, x: number, footY: number, s: number, st: CaptainState) {
  c.save(); c.translate(x, footY); c.scale(s, s);
  ell(c, -34, -10, 68, 14, 'rgba(0,0,0,.32)');
  const skin = 'rgb(214,168,130)';
  const coatCol = 'rgb(76,50,28)', coatDark = 'rgb(44,28,16)', gold = 'rgb(214,170,84)';
  const linen = 'rgb(224,216,198)', linenShade = 'rgb(164,154,134)';
  // boots and legs
  line(c, -12, -8, -14, -66, 'rgb(44,32,24)', 17); line(c, 12, -8, 14, -66, 'rgb(44,32,24)', 17);
  ell(c, -26, -13, 28, 13, 'rgb(20,14,10)'); ell(c, 0, -13, 28, 13, 'rgb(20,14,10)');
  // coat / plain linen shirt
  if (st.coat) {
    poly(c, [[-36, -120], [-30, -64], [-25, -48], [25, -48], [30, -64], [36, -120], [18, -136], [-18, -136]], coatCol, coatDark, 3);
    poly(c, [[-36, -120], [-30, -64], [-25, -48], [-6, -48], [-10, -118]], coatDark);
    line(c, -30, -116, -24, -54, gold, 2); line(c, 30, -116, 24, -54, gold, 2);
    line(c, 0, -134, 0, -50, 'rgb(120,84,38)', 3);
    for (const by of [-118, -98, -78]) { circle(c, -12, by, 3.5, gold); circle(c, 12, by, 3.5, gold); }
    poly(c, [[-34, -128], [-22, -134], [-18, -122]], gold, coatDark, 1); poly(c, [[34, -128], [22, -134], [18, -122]], gold, coatDark, 1);
    // crimson sash
    line(c, -24, -110, 24, -102, 'rgb(140,34,38)', 9);
  } else {
    poly(c, [[-26, -118], [-23, -64], [-19, -50], [19, -50], [23, -64], [26, -118], [12, -132], [-12, -132]], linen, linenShade, 2);
    // salt stains and a torn edge
    ell(c, -12, -94, 18, 24, 'rgba(136,124,104,.35)'); ell(c, 9, -70, 14, 14, 'rgba(120,110,96,.28)');
    line(c, 24, -72, 26, -60, linen, 5); line(c, -25, -82, -26, -72, linenShade, 2);
    line(c, -22, -66, 22, -66, 'rgb(96,68,42)', 5); circle(c, 0, -66, 4.5, gold);
  }
  // arms and hands
  const sleeveCol = st.coat ? coatCol : linen, cuff = st.coat ? gold : linenShade;
  const arm = (sx: number, sy: number, ex: number, ey: number, hx: number, hy: number) => {
    line(c, sx, sy, ex, ey, sleeveCol, st.coat ? 13 : 10);
    if (st.coat) line(c, sx, sy, ex, ey, coatDark, 2);
    line(c, ex, ey, hx, hy, sleeveCol, st.coat ? 11 : 9);
    line(c, ex, ey, hx, hy, cuff, 2);
    circle(c, hx, hy, st.coat ? 8 : 7.5, skin, 'rgb(100,70,50)', 1.5);
    if (st.blood) { circle(c, hx - 2, hy + 2, 4, 'rgb(136,38,34)'); circle(c, hx + 3, hy - 1, 2.4, 'rgb(168,52,44)'); line(c, hx - 4, hy + 5, hx - 1, hy + 8, 'rgb(132,34,32)', 2); }
    return [hx, hy] as [number, number];
  };
  const pose = st.pose ?? 'sides';
  if (pose === 'hold') {
    arm(-29, -116, -27, -88, -12, -88); arm(29, -116, 27, -88, 12, -88);
  } else if (pose === 'point') {
    arm(-29, -116, -34, -78, -38, -64);
    const [hx, hy] = arm(29, -116, 44, -146, 42, -178);
    line(c, hx + 1, hy - 5, hx + 8, hy - 24, skin, 5); line(c, hx + 8, hy - 24, hx + 10, hy - 31, skin, 2);
  } else if (pose === 'open') {
    arm(-29, -116, -42, -82, -48, -60); arm(29, -116, 42, -82, 48, -60);
  } else {
    arm(-29, -116, -36, -80, -38, -62); arm(29, -116, 36, -80, 38, -62);
  }
  // head
  const hy0 = -150;
  circle(c, 0, hy0, 19, skin, 'rgb(96,68,46)', 2);
  // grey hair at the sides
  ell(c, -24, hy0 - 12, 13, 26, 'rgb(208,204,196)'); ell(c, 11, hy0 - 12, 13, 26, 'rgb(208,204,196)');
  // weathered face lines
  line(c, -10, hy0 - 8, -3, hy0 - 10, 'rgb(92,66,48)', 2); line(c, 3, hy0 - 10, 10, hy0 - 8, 'rgb(92,66,48)', 2);
  line(c, 0, hy0 - 4, 1, hy0 + 3, 'rgb(156,112,82)', 2);
  if (st.lookingUp) {
    circle(c, -6, hy0 - 4, 2.2, 'rgb(24,20,18)'); circle(c, 6, hy0 - 4, 2.2, 'rgb(24,20,18)');
    line(c, -12, hy0 - 14, -2, hy0 - 15, 'rgb(90,66,48)', 2); line(c, 2, hy0 - 15, 12, hy0 - 14, 'rgb(90,66,48)', 2);
  } else {
    circle(c, -6, hy0 - 1, 2.2, 'rgb(24,20,18)'); circle(c, 6, hy0 - 1, 2.2, 'rgb(24,20,18)');
    line(c, -12, hy0 - 10, -2, hy0 - 9, 'rgb(90,66,48)', 2); line(c, 2, hy0 - 9, 12, hy0 - 10, 'rgb(90,66,48)', 2);
  }
  // grey beard and moustache
  poly(c, [[-19, hy0 + 5], [-14, hy0 + 22], [-4, hy0 + 31], [0, hy0 + 35], [4, hy0 + 31], [14, hy0 + 22], [19, hy0 + 5], [10, hy0 + 10], [0, hy0 + 8], [-10, hy0 + 10]], 'rgb(226,222,214)', 'rgb(130,122,110)', 1.5);
  line(c, -5, hy0 + 12, 5, hy0 + 12, 'rgb(120,98,78)', 2);
  // feathered tricorn
  if (st.hat) {
    const ha = st.hatAlpha ?? 1; c.save(); c.globalAlpha *= ha;
    poly(c, [[-48, hy0 - 12], [-32, hy0 - 30], [0, hy0 - 39], [32, hy0 - 30], [48, hy0 - 12], [23, hy0 - 19], [0, hy0 - 12], [-23, hy0 - 19]], 'rgb(46,32,24)', 'rgb(22,14,10)', 2.5);
    line(c, -42, hy0 - 14, 0, hy0 - 22, gold, 2.5); line(c, 0, hy0 - 22, 42, hy0 - 14, gold, 2.5);
    for (const [fx, fy, dx, dy, fc] of [[-34, hy0 - 22, -20, -28, 'rgb(246,240,224)'], [-26, hy0 - 28, -10, -34, 'rgb(232,218,190)'], [-18, hy0 - 32, 4, -34, 'rgb(248,242,228)']] as Array<[number, number, number, number, string]>) {
      line(c, fx, fy, fx + dx, fy + dy, fc, 5); line(c, fx + dx, fy + dy, fx + dx + 6, fy + dy + 4, 'rgb(204,170,98)', 2);
    }
    c.restore();
  }
  // cutlass at the belt
  if (st.cutlass) {
    line(c, -24, -62, 20, -58, 'rgb(86,58,32)', 6);
    line(c, -26, -60, -43, -16, 'rgb(62,58,64)', 6); line(c, -43, -16, -47, -4, 'rgb(120,120,126)', 3);
    c.beginPath(); c.arc(-27, -57, 11, .2, Math.PI * .9); c.strokeStyle = 'rgb(228,186,92)'; c.lineWidth = 3; c.stroke();
  }
  // pocket Bible / wooden cross held against the chest
  if (pose === 'hold') {
    rrect(c, -18, -104, 36, 44, 'rgb(66,42,28)', 'rgb(28,18,12)', 2, 3);
    rrect(c, -14, -101, 28, 38, 'rgb(232,222,196)', undefined, 1, 2);
    line(c, 0, -98, 0, -68, 'rgb(170,130,60)', 3); line(c, -8, -86, 8, -86, 'rgb(170,130,60)', 3);
    line(c, -30, -88, 30, -88, skin, 9); circle(c, -31, -88, 7.5, skin, 'rgb(100,70,50)', 1.5); circle(c, 31, -88, 7.5, skin, 'rgb(100,70,50)', 1.5);
    if (st.blood) { circle(c, -31, -86, 3.8, 'rgb(136,38,34)'); circle(c, 31, -86, 3.2, 'rgb(136,38,34)'); }
  }
  c.restore();
}

function drawCrewHuddled(c: Ctx2, x: number, y: number, s: number, t: number, o: { coat?: RGB; enemy?: boolean; shiver?: number; bound?: boolean; armOut?: boolean; lookUp?: boolean } = {}) {
  c.save(); c.translate(x, y); c.scale(s, s);
  const shiver = (o.shiver ?? 1) * Math.sin(t * 8 + x * .05) * 1.4;
  ell(c, -30, -10, 60, 14, 'rgba(0,0,0,.3)');
  const coat = o.coat ?? [62, 88, 122];
  const col = rgbC(coat), dark = rgbC(shade(coat, .55));
  // hunched body
  poly(c, [[-26 + shiver, -48], [-22 + shiver, -92], [0 + shiver, -108], [22 + shiver, -92], [28 + shiver, -48], [16 + shiver, -16], [-14 + shiver, -16]], col, dark, 2.5);
  // arms wrapped around knees / out if wounded
  if (o.armOut) {
    line(c, 18, -84, 48, -72, col, 13); circle(c, 52, -70, 8, 'rgb(214,168,130)', 'rgb(100,70,50)', 1.5);
    if (o.enemy) { line(c, 52, -66, 62, -60, 'rgb(162,42,40)', 5); }
  } else {
    line(c, -18, -86, 10, -64, dark, 12); line(c, 18, -86, -8, -66, col, 11);
    circle(c, 12, -62, 7, 'rgb(214,168,130)'); circle(c, -10, -64, 7, 'rgb(200,154,120)');
  }
  // head, hair/hat, downcast face — or a face lifted toward the star
  const hy = -118 - (o.lookUp ? 2 : 0);
  circle(c, 0 + shiver, hy, 16, 'rgb(214,168,130)', 'rgb(92,64,44)', 2);
  poly(c, [[-18 + shiver, hy - 6], [-8 + shiver, hy - 22], [10 + shiver, hy - 22], [20 + shiver, hy - 6], [10 + shiver, hy - 12], [-8 + shiver, hy - 12]], o.enemy ? 'rgb(120,38,42)' : 'rgb(54,48,52)', dark, 1.5);
  if (o.lookUp) {
    for (const ex of [-6, 6]) { circle(c, ex + shiver, hy - 3, 3.1, 'rgb(252,250,240)'); circle(c, ex + shiver, hy - 4.4, 1.5, 'rgb(24,20,18)'); circle(c, ex + shiver - 1.2, hy - 5.6, .6, 'rgb(255,248,214)'); }
    line(c, -11 + shiver, hy - 10, -3 + shiver, hy - 13, 'rgb(70,52,38)', 2); line(c, 3 + shiver, hy - 13, 11 + shiver, hy - 10, 'rgb(70,52,38)', 2);
    circle(c, 0 + shiver, hy + 10, 3, 'rgb(82,44,40)');
  } else {
    line(c, -8 + shiver, hy, -3 + shiver, hy + 2, 'rgb(40,28,22)', 2); line(c, 3 + shiver, hy + 2, 8 + shiver, hy, 'rgb(40,28,22)', 2);
    line(c, -4 + shiver, hy + 10, 4 + shiver, hy + 10, 'rgb(96,62,52)', 2);
  }
  if (o.bound) { line(c, -25, -76, 16, -70, 'rgb(170,144,94)', 4); line(c, -13, -34, 18, -30, 'rgb(170,144,94)', 4); }
  // shivering arms / knees
  ell(c, -16, -28, 32, 20, dark);
  c.restore();
}

function drawKneelingCaptain(c: Ctx2, x: number, y: number, s: number, t: number, bandageProgress: number) {
  c.save(); c.translate(x, y); c.scale(s, s);
  ell(c, -58, -12, 146, 20, 'rgba(0,0,0,.34)');
  const skin = 'rgb(214,168,130)', linen = 'rgb(224,216,198)', linenShade = 'rgb(156,146,128)';
  // kneeling legs: one knee on the wet plank, one boot planted
  line(c, -18, -42, 14, -10, 'rgb(64,48,34)', 22); line(c, 14, -10, 48, -8, 'rgb(44,32,24)', 18);
  ell(c, 44, -16, 34, 16, 'rgb(20,14,10)');
  line(c, -24, -44, -40, -8, 'rgb(64,48,34)', 20); ell(c, -56, -14, 32, 15, 'rgb(20,14,10)');
  // torso leaning forward, plain salt-stained linen shirt
  poly(c, [[-46, -104], [-42, -54], [-26, -34], [20, -34], [44, -50], [48, -92], [22, -120], [-18, -122]], linen, linenShade, 2.5);
  ell(c, -16, -80, 28, 34, 'rgba(128,116,96,.32)'); ell(c, 16, -64, 18, 18, 'rgba(110,98,82,.28)');
  line(c, -32, -48, 32, -46, 'rgb(94,66,42)', 6); circle(c, 0, -47, 5, 'rgb(214,170,84)');
  // one arm braced on knee, the other reaching out with the torn sleeve strip
  line(c, -38, -100, -54, -62, linen, 15); line(c, -54, -62, -34, -42, linen, 13);
  circle(c, -31, -40, 8, skin, 'rgb(100,70,50)', 1.5);
  // stretched arm to the wounded sailor's arm (to the right)
  const reach = ease(clamp(bandageProgress, 0, 1));
  const hx = lerp(32, 70, reach), hy = lerp(-72, -68, reach) + Math.sin(t * 2) * 1.2;
  line(c, 34, -96, 56, -78, linen, 15); line(c, 56, -78, hx, hy, linen, 13);
  // torn sleeve edge and loose linen thread
  line(c, 48, -90, 54, -70, linenShade, 2);
  for (const k of [-1, 0, 1]) line(c, 58, -78 + k * 3, 63, -76 + k * 4, 'rgb(248,242,226)', 1.5);
  circle(c, hx, hy, 8.5, skin, 'rgb(100,70,50)', 1.5);
  circle(c, hx - 2, hy + 2, 4, 'rgb(136,38,34)');
  // bandage strip in hand to sailor arm
  line(c, hx, hy + 2, lerp(hx, 88, reach), hy + 6, 'rgb(246,242,230)', 5);
  // head tilted toward the sailor, grey hair/beard, gentle eyes
  ell(c, 2, -158, 32, 22, 'rgb(208,204,196)');
  circle(c, 18, -140, 20, skin, 'rgb(96,68,46)', 2);
  ell(c, 4, -158, 28, 12, 'rgb(208,204,196)');
  line(c, 8, -138, 14, -140, 'rgb(92,66,48)', 2); line(c, 20, -141, 26, -138, 'rgb(92,66,48)', 2);
  circle(c, 10, -136, 2.3, 'rgb(24,20,18)'); circle(c, 22, -136, 2.3, 'rgb(24,20,18)');
  poly(c, [[4, -130], [12, -112], [20, -106], [26, -112], [34, -130], [24, -126], [18, -128], [12, -126]], 'rgb(226,222,214)', 'rgb(130,122,110)', 1.5);
  line(c, 12, -122, 22, -122, 'rgb(120,98,78)', 2);
  c.restore();
}

function drawWoundedSailor(c: Ctx2, x: number, y: number, s: number, t: number, bandageProgress: number) {
  c.save(); c.translate(x, y); c.scale(s, s);
  const shiver = Math.sin(t * 7 + x * .05) * 1.2;
  ell(c, -46, -12, 108, 18, 'rgba(0,0,0,.3)');
  // captured enemy sailor seated on the planks, back against a crate
  rrect(c, -58, -88, 46, 76, 'rgb(70,48,32)', 'rgb(30,20,12)', 2, 5);
  line(c, -46, -84, -46, -18, 'rgb(98,68,42)', 2); line(c, -28, -84, -28, -18, 'rgb(98,68,42)', 2);
  poly(c, [[-24 + shiver, -18], [-20, -86], [4, -116], [34, -112], [52, -70], [44, -18], [8, -10]], 'rgb(124,42,44)', 'rgb(54,20,22)', 2.5);
  // white bandage already partly on the arm; enemy red coat remnant
  poly(c, [[4, -114], [24, -118], [34, -96], [18, -76], [0, -86]], 'rgb(150,50,46)', 'rgb(70,24,22)', 2);
  // extended wounded arm (toward the captain on the left)
  const armX = -6 - 34 * ease(clamp(bandageProgress, 0, 1));
  line(c, 2, -94, -28, -80, 'rgb(160,54,50)', 17); line(c, -28, -80, armX, -70, 'rgb(160,54,50)', 14);
  circle(c, armX - 4, -69, 9, 'rgb(214,168,130)', 'rgb(96,64,44)', 1.5);
  // wound and fresh bandage wrap
  line(c, -20, -80, armX, -71, 'rgb(124,34,32)', 4);
  const wraps = clamp(bandageProgress * 5, 0, 5);
  for (let i = 0; i < wraps; i++) {
    const u = (i + .5) / 5, wx = lerp(-22, armX - 2, u), wy = lerp(-79, -71, u) + (i % 2 ? 3 : -3);
    line(c, wx - 7, wy + 6, wx + 7, wy - 6, 'rgb(246,242,230)', 5);
  }
  // head bowed, dark hair
  circle(c, 10 + shiver, -136, 19, 'rgb(208,160,122)', 'rgb(92,64,44)', 2);
  ell(c, -10 + shiver, -154, 44, 26, 'rgb(46,36,34)');
  line(c, 0, -136, 4, -134, 'rgb(40,28,22)', 2); line(c, 9, -133, 14, -136, 'rgb(40,28,22)', 2);
  line(c, 2, -122, 10, -122, 'rgb(94,56,46)', 2);
  c.restore();
}

// ------------------------------------------------------------------ Beat I: The Throne of Pride
function scenePride(c: Ctx2, beat: CutsceneBeat, t: number, bt: number) {
  backdrop(c, t, { horizon: 392, starry: .55, fog: beat.lighting.fog, warm: beat.lighting.warmLantern, cold: beat.lighting.coldMoon });
  // distant rival galleon across the bow
  drawGalleon(c, 1010, 400, .96, true, t, { coat: [120, 40, 44], cannonsOut: .95, gunportsClosed: 0, flagLower: 0, lantern: .9, dark: .12 });
  // our ship's bow and raised quarterdeck in the foreground
  // hull and main deck
  poly(c, [[-40, 540], [70, 620], [820, 620], [910, 520], [760, 546], [120, 546]], 'rgb(42,28,18)', 'rgb(16,10,8)', 3);
  poly(c, [[90, 488], [780, 488], [850, 522], [70, 522]], 'rgb(108,74,42)', 'rgb(38,24,14)', 3);
  for (let i = 0; i < 12; i++) line(c, 120 + i * 58, 490, 100 + i * 61, 521, 'rgb(68,44,26)', 2);
  line(c, 70, 522, 850, 522, 'rgb(34,22,14)', 5);
  // elevated quarterdeck (the captain's "throne")
  poly(c, [[124, 280], [432, 280], [432, 336], [124, 336]], 'rgb(88,58,34)', 'rgb(30,18,10)', 3);
  poly(c, [[124, 336], [432, 336], [456, 360], [100, 360]], 'rgb(46,30,18)');
  for (let i = 0; i < 5; i++) line(c, 142 + i * 64, 282, 138 + i * 66, 334, 'rgb(64,42,24)', 2);
  line(c, 116, 260, 440, 260, 'rgb(196,154,78)', 3); line(c, 116, 260, 124, 286, 'rgb(80,52,30)', 4); line(c, 440, 260, 432, 286, 'rgb(80,52,30)', 4);
  for (let x = 140; x <= 440; x += 48) line(c, x, 260, x, 286, 'rgb(80,52,30)', 3);
  // stairs from quarterdeck to main deck
  for (let i = 0; i < 5; i++) {
    poly(c, [[432 + i * 26, 300 + i * 36], [468 + i * 26, 300 + i * 36], [468 + i * 26, 338 + i * 36], [432 + i * 26, 338 + i * 36]], 'rgb(96,64,38)', 'rgb(34,22,12)', 2);
  }
  line(c, 442, 266, 598, 446, 'rgb(196,154,78)', 3);
  for (let i = 0; i < 5; i++) { const px = 442 + i * 36, py = 266 + i * 42; line(c, px, py, px, py + 34, 'rgb(80,52,30)', 3); }
  // cannons run out on the main deck
  for (const [cx, cy] of [[560, 448], [634, 448], [708, 448]] as Array<[number, number]>) {
    circle(c, cx - 18, cy + 22, 15, 'rgb(42,30,22)', 'rgb(16,10,8)', 2); circle(c, cx + 18, cy + 22, 15, 'rgb(42,30,22)', 'rgb(16,10,8)', 2);
    line(c, cx, cy + 8, cx + 58, cy + 2, 'rgb(26,24,28)', 16); circle(c, cx + 58, cy + 2, 8, 'rgb(12,12,14)');
    rrect(c, cx - 26, cy - 3, 52, 24, 'rgb(80,54,32)', 'rgb(28,18,10)', 2, 5);
    glow(c, cx + 62, cy + 2, 16, [255, 150, 70], .26); circle(c, cx + 62, cy + 2, 3, 'rgb(255,196,110)');
  }
  // shivering crew huddled below the quarterdeck
  drawCrewHuddled(c, 446, 490, .62, t, { coat: [62, 86, 118], shiver: 1 });
  drawCrewHuddled(c, 500, 488, .58, t, { coat: [70, 78, 92], shiver: 1.2 });
  drawCrewHuddled(c, 548, 492, .56, t, { coat: [54, 70, 98], shiver: .9 });
  // captured wounded prisoner huddled by the guns
  drawCrewHuddled(c, 642, 490, .6, t, { coat: [122, 42, 44], enemy: true, bound: true, shiver: 1.1 });
  // warm lantern by the quarterdeck stairs
  line(c, 408, 240, 408, 262, 'rgb(60,42,26)', 3); drawLantern(c, 408, 276, 15, .95, t);
  // the captain on his quarterdeck, gold-trimmed coat, feathered tricorn, looking down at his crew
  drawCaptainStanding(c, 284, 280, .86, { hat: true, coat: true, cutlass: true, pose: 'sides', lookingUp: false });
  // cold fog wisps crossing the foreground
  c.save(); for (let i = 0; i < 5; i++) { const x = ((i * 290 + t * (8 + i * 2)) % (CW + 400)) - 200; c.globalAlpha = .075; ell(c, x, 430 + i * 20, 420, 76, 'rgb(178,204,226)'); } c.restore();
  snowDust(c, t, .28, 22);
  lyric(c, ['A throne of pride above the shivering crew'], windowA(bt, .4, 6.0, .6, .5), 168, 21);
}

// ------------------------------------------------------------------ Beat II: The Convicting Song
function sceneSong(c: Ctx2, beat: CutsceneBeat, t: number, bt: number) {
  backdrop(c, t, { horizon: 430, starry: .62, fog: beat.lighting.fog, warm: beat.lighting.warmLantern * .35, cold: beat.lighting.coldMoon });
  // enemy galleon across the dark water
  drawGalleon(c, 1000, 438, 1.06, true, t, { coat: [122, 42, 44], cannonsOut: .8, flagLower: .05, lantern: .7, dark: .25 });
  // the lone trembling voice in the enemy crow's nest
  const nx = 1000 + 34 * 1.06, ny = 438 - 252 * 1.06;
  // singer silhouette bundled in a watch coat, breath puffs and trembling notes
  c.save(); c.translate(nx, ny - 2); c.scale(.72, .72);
  ell(c, -22, -64, 44, 68, 'rgb(34,44,64)', 'rgb(12,18,28)', 2);
  circle(c, 0, -72, 14, 'rgb(214,170,134)', 'rgb(72,48,32)', 2);
  ell(c, -17, -84, 34, 16, 'rgb(40,50,70)'); // watch cap
  // scarf
  line(c, -12, -56, 14, -54, 'rgb(170,94,78)', 7); line(c, 12, -54, 26, -40, 'rgb(170,94,78)', 5);
  // mouth open, singing
  const sing = .6 + .4 * Math.sin(t * 4.2);
  ell(c, -3, -67, 8, 4 + 4 * sing, 'rgb(72,26,28)');
  c.restore();
  glow(c, nx, ny - 40, 72, [180, 220, 255], .16);
  // sound arcs and floating notes drifting over the water toward the captain
  c.save(); c.strokeStyle = 'rgba(190,224,255,.55)'; c.lineWidth = 2;
  for (let i = 0; i < 4; i++) {
    const ph = ((t * .45 + i * .27) % 1), rr = 30 + ph * 150, a = 1 - ph;
    c.globalAlpha = a * .55; c.beginPath(); c.arc(nx - 28, ny - 30, rr, Math.PI * .72, Math.PI * 1.34); c.stroke();
  }
  c.restore();
  for (let i = 0; i < 8; i++) {
    const ph = ((t * .13 + i * .17) % 1), x = nx - 70 - ph * 430 + Math.sin(ph * 12 + i) * 22, y = ny - 50 - ph * 150 + Math.sin(ph * 9 + i * 2) * 30;
    const a = Math.sin(ph * Math.PI) * .8; if (a <= .02) continue;
    c.save(); c.globalAlpha = a; c.translate(x, y); c.rotate(-.35 + Math.sin(t + i) * .2);
    ell(c, -7, -4, 14, 9, 'rgb(255,226,144)', 'rgb(160,112,36)', 1.5); line(c, 5, -2, 5, -24, 'rgb(255,226,144)', 2); line(c, 5, -24, 14, -18, 'rgb(255,226,144)', 3); c.restore();
  }
  // foreground ship rail and captain (upper body, large)
  poly(c, [[0, 472], [CW, 472], [CW, CH], [0, CH]], 'rgb(38,26,18)');
  poly(c, [[0, 444], [CW, 444], [CW, 478], [0, 478]], 'rgb(98,66,38)', 'rgb(30,18,10)', 3);
  for (let i = 0; i < 16; i++) line(c, i * 86, 447, i * 86 + 8, 476, 'rgb(62,40,22)', 2);
  line(c, 0, 446, CW, 446, 'rgb(196,154,78)', 3);
  drawLantern(c, 1006, 384, 18, .92, t);
  // warm/cold rim light pool around the captain
  glow(c, 330, 360, 320, [255, 194, 106], .16);
  glow(c, 300, 300, 200, [168, 204, 240], .12);
  // he looks down at his blood-stained hands, then draws out the pocket Bible and wooden cross
  const lookDown = clamp((bt - .3) / 1.2, 0, 1);
  const pull = ease(clamp((bt - 5.4) / 2.0, 0, 1));
  drawCaptainStanding(c, 330, 520, 1.54, { hat: true, coat: true, cutlass: true, blood: true, pose: pull > .15 ? 'hold' : 'sides', lookingUp: false });
  // haggard expression overlay (face close-up lines)
  // blood drops on the rail
  for (let i = 0; i < 3; i++) { const ph = ((t * .18 + i * .31) % 1); circle(c, 392 + i * 13, 450 + ph * 12, 2.2, `rgba(138,38,34,${.7 * (1 - ph)})`); }
  // the pocket Bible and wooden cross, revealed in his hands
  if (pull > .02) {
    const a = ease(clamp(pull, 0, 1));
    const bx = 312, by = 360, bw = 62, bh = 78;
    c.save(); c.globalAlpha = a;
    // soft unholy-warm glow around the worn book
    glow(c, bx, by + 6, 98, [255, 220, 138], .30 * a);
    // worn leather Bible, salt-warped corners and pages
    rrect(c, bx - bw / 2, by - bh / 2, bw, bh, 'rgb(86,52,32)', 'rgb(32,20,12)', 3, 4);
    rrect(c, bx - bw / 2 + 6, by - bh / 2 + 5, bw - 13, bh - 10, 'rgb(232,222,196)', 'rgb(170,148,110)', 1, 2);
    line(c, bx + bw / 2 - 4, by - bh / 2, bx + bw / 2 - 4, by + bh / 2, 'rgb(198,164,102)', 4);
    poly(c, [[bx - bw / 2 + 4, by + bh / 2 - 18], [bx - bw / 2 + 22, by + bh / 2 - 6], [bx - bw / 2 + 6, by + bh / 2 - 2]], 'rgb(122,84,52)');
    line(c, bx - 4, by - 20, bx - 4, by + 12, 'rgb(196,154,78)', 5); line(c, bx - 15, by - 6, bx + 8, by - 6, 'rgb(196,154,78)', 5);
    // the wooden cross held beside the book
    const cx = 388, cy = 374;
    rrect(c, cx - 5, cy - 38, 10, 70, 'rgb(146,96,54)', 'rgb(62,36,18)', 2.5, 3);
    rrect(c, cx - 22, cy - 22, 44, 10, 'rgb(146,96,54)', 'rgb(62,36,18)', 2.5, 3);
    line(c, cx - 3, cy - 34, cx - 3, cy + 28, 'rgb(200,148,88)', 2);
    // his scarred hands holding both
    circle(c, bx - 38, by + 28, 15, 'rgb(214,168,130)', 'rgb(100,70,50)', 2); circle(c, cx + 20, cy + 22, 15, 'rgb(214,168,130)', 'rgb(100,70,50)', 2);
    circle(c, bx - 43, by + 31, 7, 'rgb(136,38,34)'); circle(c, cx + 15, cy + 25, 6, 'rgb(136,38,34)'); line(c, bx - 46, by + 36, bx - 40, by + 42, 'rgb(132,34,32)', 3);
    c.restore();
  }
  // the lyric hangs in the air over the water
  lyric(c, ['“O come, O come, Emmanuel…”', 'and ransom captive Israel'], windowA(bt, 1.0, 10.5, .7, .8), 168, 23);
  snowDust(c, t, .24, 20);
  void lookDown;
}

// ------------------------------------------------------------------ Beat III: Stepping Down (Kenosis)
function sceneStepDown(c: Ctx2, beat: CutsceneBeat, t: number, bt: number, promptElapsed: number, promptTriggered: boolean) {
  backdrop(c, t, { horizon: 396, starry: .5, fog: beat.lighting.fog, warm: beat.lighting.warmLantern, cold: beat.lighting.coldMoon });
  // quarterdeck high on the left, stairs sweeping down to the wet main deck
  poly(c, [[80, 292], [402, 292], [402, 344], [80, 344]], 'rgb(88,58,34)', 'rgb(30,18,10)', 3);
  poly(c, [[80, 344], [402, 344], [432, 370], [60, 370]], 'rgb(46,30,18)');
  for (let i = 0; i < 4; i++) line(c, 104 + i * 78, 294, 98 + i * 80, 342, 'rgb(64,42,24)', 2);
  line(c, 72, 262, 410, 262, 'rgb(196,154,78)', 3); line(c, 72, 262, 80, 294, 'rgb(80,52,30)', 4); line(c, 410, 262, 402, 294, 'rgb(80,52,30)', 4);
  for (let x = 94; x <= 410; x += 44) line(c, x, 262, x, 294, 'rgb(80,52,30)', 3);
  // stairs (wide, clearly readable) from x=402,y=300 down to x=690,y=500
  const steps = 8;
  for (let i = 0; i < steps; i++) {
    const u = i / steps, x0 = 402 + u * 288, y0 = 300 + u * 200;
    poly(c, [[x0, y0], [x0 + 70, y0], [x0 + 78, y0 + 24], [x0 - 8, y0 + 24]], 'rgb(96,64,38)', 'rgb(34,22,12)', 2);
    line(c, x0 + 2, y0 + 2, x0 + 68, y0 + 2, 'rgb(162,120,70)', 2);
  }
  line(c, 408, 258, 742, 462, 'rgb(196,154,78)', 4);
  for (let i = 0; i <= 8; i++) { const u = i / 8, x0 = 402 + u * 288, y0 = 298 + u * 200; line(c, x0, y0 - 38, x0, y0, 'rgb(84,54,32)', 4); }
  // wet main deck planks on the right
  poly(c, [[600, 500], [CW, 500], [CW, 560], [640, 560]], 'rgb(74,52,34)');
  for (let i = 0; i < 10; i++) line(c, 620 + i * 68, 500, 640 + i * 72, 560, 'rgb(40,26,16)', 2);
  line(c, 590, 500, CW, 500, 'rgb(26,16,10)', 4);
  for (let i = 0; i < 8; i++) { const px = 660 + i * 72 + Math.sin(t * 1.2 + i) * 5; ell(c, px, 514 + (i % 3) * 10, 50, 5, 'rgba(255,205,120,.25)'); }
  // lanterns on the quarterdeck and at the stair foot
  line(c, 366, 232, 366, 258, 'rgb(60,42,26)', 3); drawLantern(c, 366, 278, 17, .95, t);
  drawLantern(c, 806, 458, 14, .85, t);
  // removed regalia on/near the rail: tricorn, cutlass, coat
  const pt = promptTriggered ? promptElapsed : 0;
  const hatOff = promptTriggered ? ease(clamp(pt / .9, 0, 1)) : 0;
  const cutlassOff = promptTriggered ? ease(clamp((pt - .9) / .8, 0, 1)) : 0;
  const coatOff = promptTriggered ? ease(clamp((pt - 1.8) / .9, 0, 1)) : 0;
  const walk = promptTriggered ? ease(clamp((pt - 2.6) / 2.4, 0, 1)) : 0;
  if (hatOff > .05) {
    c.save(); c.globalAlpha = hatOff * .95; c.translate(150, 276); c.scale(.74, .74);
    poly(c, [[-48, -12], [-32, -30], [0, -39], [32, -30], [48, -12], [23, -19], [0, -12], [-23, -19]], 'rgb(46,32,24)', 'rgb(22,14,10)', 2.5);
    line(c, -42, -14, 0, -22, 'rgb(214,170,84)', 2.5); line(c, 0, -22, 42, -14, 'rgb(214,170,84)', 2.5);
    for (const [fx, fy, dx, dy, fc] of [[-34, -22, -20, -28, 'rgb(246,240,224)'], [-26, -28, -10, -34, 'rgb(232,218,190)'], [-18, -32, 4, -34, 'rgb(248,242,228)']] as Array<[number, number, number, number, string]>) { line(c, fx, fy, fx + dx, fy + dy, fc, 5); }
    c.restore();
  }
  if (cutlassOff > .05) {
    c.save(); c.globalAlpha = cutlassOff * .95; c.translate(250, 284); c.rotate(-.12);
    line(c, -26, -60, 20, -52, 'rgb(86,58,32)', 6);
    line(c, -26, -58, -43, -10, 'rgb(62,58,64)', 6); line(c, -43, -10, -47, 8, 'rgb(120,120,126)', 3);
    c.beginPath(); c.arc(-27, -55, 11, .2, Math.PI * .9); c.strokeStyle = 'rgb(228,186,92)'; c.lineWidth = 3; c.stroke();
    c.restore();
  }
  if (coatOff > .05) {
    c.save(); c.globalAlpha = coatOff * .95; c.translate(322, 310); c.scale(.9, .9); c.rotate(.06);
    poly(c, [[-36, -24], [-26, -34], [0, -38], [26, -34], [36, -24], [30, 2], [22, 10], [18, 54], [6, 58], [0, 20], [-6, 58], [-18, 54], [-22, 10], [-30, 2]], 'rgb(76,50,28)', 'rgb(44,28,16)', 3);
    line(c, -30, -22, -22, 12, 'rgb(214,170,84)', 2); line(c, 30, -22, 22, 12, 'rgb(214,170,84)', 2);
    line(c, -24, -14, 24, -14, 'rgb(140,34,38)', 8);
    line(c, 0, -32, 0, 20, 'rgb(48,30,16)', 2);
    c.restore();
  }
  // the captain
  const canWalk = promptTriggered && pt > 2.6;
  let cx = 236, cy = 292;
  if (canWalk) {
    cx = lerp(236, 728, walk);
    cy = lerp(292, 500, walk) - Math.sin(walk * Math.PI * 7) * 2.5;
  }
  const s = lerp(1.0, .92, walk);
  const hat = !promptTriggered || pt < .35;
  const coat = !promptTriggered || pt < 2.15;
  const cutlass = !promptTriggered || pt < 1.2;
  const glowA = promptTriggered ? ease(clamp(pt / .5, 0, 1)) : 0;
  if (!promptTriggered || pt < 1.8) glow(c, cx, cy - 150 * s, 150, [255, 214, 130], .14);
  if (glowA > 0) glow(c, lerp(cx, 730, walk * .2), lerp(cy, 500, walk * .2) - 110, 130, [200, 224, 250], .12 * glowA);
  drawCaptainStanding(c, cx, cy, s, { hat, coat, cutlass, pose: 'sides', lookingUp: false, blood: true });
  // walking dust/fog curls
  if (canWalk && walk < 1) { for (let i = 0; i < 3; i++) ell(c, cx - 30 - i * 8, cy - 8, 28, 10, `rgba(190,210,230,${.12 * (1 - walk)})`); }
  // cold fog rolls in as he descends
  c.save(); for (let i = 0; i < 5; i++) { const x = ((i * 310 + t * (7 + i * 2)) % (CW + 400)) - 200; c.globalAlpha = .06 + .03 * Math.sin(t + i); ell(c, x, 426 + i * 18, 460, 72, 'rgb(178,204,226)'); } c.restore();
  snowDust(c, t, .24, 20);
  void bt;
}

// ------------------------------------------------------------------ Beat IV: Kneeling in the Dirt
function sceneKneel(c: Ctx2, beat: CutsceneBeat, t: number, bt: number) {
  // foggy night behind the deck
  backdrop(c, t, { horizon: 328, starry: .45, fog: beat.lighting.fog * .7, warm: beat.lighting.warmLantern, cold: beat.lighting.coldMoon });
  // wet main deck floor filling the lower scene (perspective planks)
  const g = c.createLinearGradient(0, 320, 0, 560); g.addColorStop(0, 'rgb(40,40,48)'); g.addColorStop(.25, 'rgb(72,54,38)'); g.addColorStop(1, 'rgb(48,32,20)');
  c.fillStyle = g; c.fillRect(0, 320, CW, 240);
  for (let i = 0; i < 10; i++) {
    const y = 324 + i * i * 2.3, xoff = i % 2 ? 80 : 0;
    line(c, 0, y, CW, y, 'rgb(34,24,16)', 2);
  }
  for (let i = 0; i < 14; i++) line(c, 80 + i * 96, 326, 40 + i * 106, 556, 'rgb(38,24,14)', 2);
  // puddles reflecting warm lantern light and cold sky
  for (const [px, py, pw, ph, col] of [[210, 462, 150, 22, 'rgba(255,200,112,.30)'], [580, 512, 190, 24, 'rgba(255,196,104,.24)'], [900, 480, 140, 18, 'rgba(160,198,236,.18)']] as Array<[number, number, number, number, string]>) {
    ell(c, px, py, pw, ph, col);
    for (let k = 0; k < 3; k++) line(c, px + 20 + k * 28 + Math.sin(t * 1.4 + k) * 4, py + 6 + k * 3, px + px * .3 + k * 28, py + 6 + k * 3, 'rgba(255,236,190,.22)', 1);
  }
  // a low crate and hanging lantern on the left
  rrect(c, 54, 374, 96, 86, 'rgb(76,52,32)', 'rgb(28,18,10)', 3, 6);
  line(c, 66, 382, 66, 452, 'rgb(104,72,42)', 2); line(c, 138, 382, 138, 452, 'rgb(104,72,42)', 2);
  line(c, 80, 356, 126, 356, 'rgb(62,44,28)', 4); line(c, 102, 346, 102, 356, 'rgb(62,44,28)', 3);
  drawLantern(c, 196, 344, 20, .98, t);
  glow(c, 430, 430, 430, [255, 192, 100], .20);
  // crew huddled around, at eye level with the kneeling captain
  drawCrewHuddled(c, 286, 498, .82, t, { coat: [58, 82, 114], shiver: .9 });
  drawCrewHuddled(c, 350, 506, .72, t, { coat: [70, 78, 94], shiver: 1.1 });
  drawCrewHuddled(c, 866, 500, .84, t, { coat: [56, 74, 102], shiver: .8 });
  // wounded captured enemy sailor seated right; the captain kneels at eye level and bandages his arm
  const bandageProgress = ease(clamp((bt - 4.2) / 3.4, 0, 1));
  drawWoundedSailor(c, 700, 500, 1.08, t, bandageProgress);
  // captain kneeling in the dirt, plain linen shirt, torn sleeve, bare-headed
  const lean = Math.sin(t * 1.1) * 1.2;
  drawKneelingCaptain(c, 476 + lean, 500, 1.26, t, bandageProgress);
  // the torn strip and bandage wraps catching the lantern
  if (bandageProgress > .05) glow(c, 660, 432, 72, [255, 236, 190], .20 * bandageProgress);
  // wet fog curling low over the planks
  for (let i = 0; i < 4; i++) { const x = ((i * 340 + t * (8 + i * 2)) % (CW + 360)) - 180; ell(c, x, 490 + i * 12, 360, 46, `rgba(178,204,226,${.055 + .02 * (i % 2)})`); }
  snowDust(c, t, .18, 16);
  // visual emphasis on his torn sleeve and the bandage
  if (bandageProgress < .98) { const a = Math.sin(t * 3) * .5 + .5; circle(c, 606, 428, 5 + a * 2, undefined, `rgba(255,236,170,${.35 + .3 * a})`, 2); }
  void beat;
}

// ------------------------------------------------------------------ Beat V: Pointing to the True King
function sceneTrueKingWide(c: Ctx2, beat: CutsceneBeat, t: number, bt: number, closing: number) {
  const part = ease(clamp(bt / 5.2, 0, 1));
  const starA = clamp(part, 0, 1);
  backdrop(c, t, { horizon: 382, starry: .5, fog: beat.lighting.fog, cold: .7, cloudCover: .55 + .45 * (1 - part) });
  // the single bright star, revealed as the clouds part
  if (starA > .01) drawStar(c, 640, 220, 27, t, starA);
  // beam of starlight down onto the neutral sandbar
  if (starA > .01) {
    c.save(); c.globalAlpha = clamp(.16 * starA, 0, 1);
    const grad = c.createLinearGradient(0, 230, 0, 555); grad.addColorStop(0, 'rgba(255,240,190,.85)'); grad.addColorStop(1, 'rgba(255,230,170,.05)');
    poly(c, [[614, 232], [666, 232], [790, 552], [490, 552]], grad as unknown as string);
    c.restore();
    glow(c, 640, 530, 270, [255, 226, 144], .18 * starA);
  }
  // clouds still parting around the star
  drawCloudsOverStar(c, t, clamp(1 - part, 0, 1) * .95 + .08);
  // two ships, flags lowering, gunports closing
  const flagLower = ease(clamp((bt - .8) / 3.6, 0, 1));
  const closed = ease(clamp((bt - 1.2) / 3.8, 0, 1));
  drawGalleon(c, 232, 392, .96, false, t, { coat: [56, 92, 142], cannonsOut: .9, gunportsClosed: closed, flagLower, lantern: .8, dark: .12 });
  drawGalleon(c, 1052, 392, .96, true, t, { coat: [126, 44, 46], cannonsOut: .9, gunportsClosed: closed, flagLower, lantern: .8, dark: .12 });
  // rival captain on the right ship: lowers his spyglass, removes his hat in respect
  const spyDown = ease(clamp((bt - .6) / 2.2, 0, 1));
  const hatOff = ease(clamp((bt - 2.6) / 1.9, 0, 1));
  const rx = 1102, ry = 368;
  glow(c, rx, ry - 52, 82, [255, 212, 130], .16);
  drawCaptainStanding(c, rx, ry, .60, { hat: hatOff < .45, coat: true, cutlass: true, pose: 'sides', lookingUp: false, hatAlpha: 1 - hatOff * .2 });
  // spyglass in his hand (angle lowers with progress)
  const sgy = lerp(ry - 120, ry - 78, spyDown);
  line(c, rx + 18, ry - 112, rx + 38, sgy, 'rgb(190,150,86)', 6); circle(c, rx + 40, sgy + 2, 5, 'rgb(226,192,120)', 'rgb(72,48,26)', 1.5);
  if (hatOff > .35) {
    c.save(); c.globalAlpha = clamp(hatOff, 0, 1); c.translate(rx - 26, ry - 66); c.scale(.58, .58);
    poly(c, [[-48, -12], [-32, -30], [0, -39], [32, -30], [48, -12], [23, -19], [0, -12], [-23, -19]], 'rgb(46,32,24)', 'rgb(22,14,10)', 2.5);
    line(c, -42, -14, 0, -22, 'rgb(214,170,84)', 2.5); line(c, 0, -22, 42, -14, 'rgb(214,170,84)', 2.5);
    c.restore();
  }
  // neutral sandbar with driftwood fire and both crews gathering
  const gather = ease(clamp((bt - 2.4) / 3.6, 0, 1));
  const sandAlpha = .35 + .65 * gather;
  c.save(); c.globalAlpha = sandAlpha;
  poly(c, [[404, 538], [470, 512], [810, 512], [876, 538], [826, 552], [454, 552]], 'rgb(94,78,58)', 'rgb(46,36,26)', 2);
  poly(c, [[444, 528], [490, 514], [790, 514], [836, 528], [806, 538], [474, 538]], 'rgb(126,104,74)');
  c.restore();
  // driftwood fire
  glow(c, 640, 508, 150 * (.55 + .45 * gather), [255, 190, 96], .40 * gather + .08);
  for (const [lx, ly, ang] of [[-30, 4, -.35], [28, 4, .32], [0, 8, .05]] as Array<[number, number, number]>) { c.save(); c.translate(640, 520); c.rotate(ang); rrect(c, lx - 30, ly - 4, 60, 9, 'rgb(74,48,28)', 'rgb(28,18,10)', 1.5, 3); c.restore(); }
  for (let i = 0; i < 4; i++) {
    const fl = Math.sin(t * 7 + i * 1.8) * 5, fx = 626 + i * 10, fy = 512 - i % 2 * 8, fh = 30 + (i % 2) * 14 + fl;
    poly(c, [[fx - 10, fy], [fx, fy - fh], [fx + 10, fy]], i % 2 ? 'rgb(255,170,64)' : 'rgb(255,214,98)');
  }
  for (let i = 0; i < 9; i++) { const ph = ((t * .25 + i * .17) % 1); circle(c, 626 + (i % 5) * 8 + Math.sin(t * 2 + i) * 5, 508 - ph * 86, 2.4, `rgba(255,210,120,${(1 - ph) * .8 * gather})`); }
  // gathered crews from both ships around the fire
  if (gather > .03) {
    c.save(); c.globalAlpha = gather;
    const coats: Array<[number, RGB, boolean]> = [[494, [60, 92, 140], false], [536, [122, 44, 46], true], [578, [70, 96, 138], false], [706, [126, 46, 48], true], [750, [62, 88, 132], false], [792, [118, 44, 46], true]];
    for (const [cx, col, enemy] of coats) drawCrewHuddled(c, cx, 532, .48, t, { coat: col, enemy, shiver: .2 + (enemy ? .3 : 0) });
    c.restore();
  }
  // the captain, bare-headed and plain-shirted, near the fire: he points UP to the star, not to himself
  const pointA = ease(clamp((bt - 7.2) / 2.2, 0, 1));
  if (gather > .05) {
    c.save(); c.globalAlpha = gather;
    drawCaptainStanding(c, 594, 536, .64, { hat: false, coat: false, cutlass: false, pose: pointA > .35 ? 'point' : 'sides', lookingUp: true, blood: true });
    // a tiny blood-red hand still marks him as a sinner, not a savior
    c.restore();
  }
  void closing;
}

function sceneTrueKingClose(c: Ctx2, beat: CutsceneBeat, t: number, bt: number) {
  backdrop(c, t, { horizon: 440, starry: .7, fog: .5, cloudCover: .25, cold: .55 });
  // the single star overhead, full and bright
  drawStar(c, 640, 220, 28, t, 1);
  // starlight beam falling through the clouds
  c.save(); c.globalAlpha = .18;
  const grad = c.createLinearGradient(0, 228, 0, 600); grad.addColorStop(0, 'rgba(255,242,196,.95)'); grad.addColorStop(1, 'rgba(255,230,170,0)');
  poly(c, [[608, 230], [672, 230], [880, 610], [400, 610]], grad as unknown as string);
  c.restore();
  glow(c, 640, 420, 380, [255, 224, 140], .18);
  // drifting low clouds
  for (let i = 0; i < 4; i++) { const x = ((i * 320 + t * (5 + i)) % (CW + 420)) - 210; ell(c, x, 470 + (i % 3) * 22, 430, 62, 'rgba(70,92,122,.16)'); }
  // deck silhouette at the bottom
  poly(c, [[0, 602], [CW, 602], [CW, CH], [0, CH]], 'rgb(24,20,22)');
  // the captain looks up at the star, bare-headed, linen shirt, torn sleeve; his crew around him follows his gaze
  glow(c, 640, 300, 340, [255, 230, 158], .20);
  drawCaptainStanding(c, 500, 606, 1.32, { hat: false, coat: false, cutlass: false, pose: 'open', lookingUp: true, blood: true });
  drawCrewHuddled(c, 286, 596, 1.04, t, { coat: [58, 88, 132], shiver: .18, lookUp: true });
  drawCrewHuddled(c, 368, 604, .92, t, { coat: [120, 44, 46], enemy: true, shiver: .2, lookUp: true });
  drawCrewHuddled(c, 678, 600, 1.0, t, { coat: [62, 84, 124], shiver: .2, lookUp: true });
  drawCrewHuddled(c, 772, 608, .92, t, { coat: [118, 42, 44], enemy: true, shiver: .18, lookUp: true });
  drawCrewHuddled(c, 902, 594, .98, t, { coat: [66, 80, 110], shiver: .22, lookUp: true });
  // every face lifted: tiny upward-catching eye glints on the nearest crew heads
  for (const [ex, ey] of [[276, 474], [360, 500], [668, 478], [762, 502], [892, 462], [492, 360]] as Array<[number, number]>) {
    circle(c, ex, ey, 3.2, undefined, 'rgba(255,242,190,.75)', 1.6); circle(c, ex, ey - 1, 1.4, 'rgb(255,248,214)');
  }
  // the sea and distant ships barely visible in fog
  drawGalleon(c, 160, 520, .55, false, t, { coat: [56, 92, 142], cannonsOut: .6, gunportsClosed: 1, flagLower: 1, lantern: .4, dark: .55 });
  drawGalleon(c, 1140, 526, .55, true, t, { coat: [126, 44, 46], cannonsOut: .6, gunportsClosed: 1, flagLower: 1, lantern: .4, dark: .55 });
  // soft gold dust rising toward the star
  for (let i = 0; i < 20; i++) { const ph = ((t * .18 + i * .137) % 1); circle(c, 430 + (i * 47) % 420, 560 - ph * 310, 1.8 + (i % 2), `rgba(255,238,180,${(1 - ph) * .45})`); }
  void beat; void bt;
}

function sceneTrueKing(c: Ctx2, beat: CutsceneBeat, t: number, bt: number) {
  const closingAt = beat.closingAt ?? beat.duration * .55;
  const closeA = ease(clamp((bt - closingAt) / 1.7, 0, 1));
  sceneTrueKingWide(c, beat, t, bt, closeA);
  if (closeA > .01) {
    const b = buf('emm_close'); const bc = b.c; bc.setTransform(1, 0, 0, 1, 0, 0); bc.clearRect(0, 0, CW, CH);
    sceneTrueKingClose(bc, beat, t, bt);
    c.save(); c.globalAlpha = closeA; c.drawImage(b.cv as unknown as CanvasImageSource, 0, 0); c.restore();
  }
}

// ------------------------------------------------------------------ dialogue / UI
function beatAlpha(bt: number, dur: number, fi = .65, fo = .65) { return Math.min(clamp(bt / fi, 0, 1), clamp((dur - bt) / fo, 0, 1)); }

function drawDialogue(c: Ctx2, beat: CutsceneBeat, dl: DialogueLine | null, typed: number, alpha: number) {
  if (alpha <= 0) return;
  const bx = 58, by = 550, bw = CW - 116, bh = 138;
  c.save(); c.globalAlpha = clamp(alpha, 0, 1);
  rrect(c, bx, by + 5, bw, bh, 'rgba(2,4,10,.45)', undefined, 1, 16);
  rrect(c, bx, by, bw, bh, 'rgba(4,8,20,.88)', 'rgba(232,190,96,.68)', 2, 16);
  rrect(c, bx + 8, by + 8, bw - 16, bh - 16, undefined as unknown as string, 'rgba(232,190,96,.20)', 1, 11);
  if (!dl) { c.restore(); return; }
  const speaker = EMMANUEL_SPEAKERS[dl.speaker];
  const style = dl.style ?? (dl.speaker === 'captain' ? 'speech' : dl.speaker === 'scripture' ? 'scripture' : 'narration');
  const nameCol = rgbC(speaker.color);
  T(c, speaker.name.toUpperCase(), bx + 34, by + 14, 15, nameCol, { bold: true });
  T(c, `·  ${speaker.role}`, bx + 34 + Math.max(92, speaker.name.length * 10.5), by + 15, 13, 'rgb(160,184,212)', { italic: true });
  // a thin gold rule beside the speaker
  line(c, bx + 24, by + 16, bx + 24, by + 32, nameCol, 2);
  const size = dl.text.length > 175 ? 20 : 22;
  const maxW = bw - 70;
  const wrapped = wrap(c, dl.text, size, maxW);
  const lh = Math.trunc(size * 1.34);
  let used = 0;
  let yy = by + 38;
  for (const ln of wrapped) {
    const avail = Math.max(0, typed - used);
    if (avail <= 0) break;
    const shown = ln.slice(0, avail);
    if (shown) T(c, shown, bx + 34, yy, size, style === 'scripture' ? 'rgb(255,238,186)' : 'rgb(247,242,230)', { italic: style === 'narration' || style === 'lyric' || style === 'scripture' });
    used += ln.length + 1;
    yy += lh;
  }
  // blinking caret while typing
  if (typed < dl.text.length) {
    const blink = .45 + .4 * Math.sin(performance.now() / 120);
    circle(c, bx + bw - 34, by + bh - 22, 4, `rgba(255,224,144,${blink})`);
  } else {
    T(c, 'click / Space  ▸', bx + bw - 34, by + bh - 30, 13, 'rgb(170,192,218)', { align: 'right', alpha: .9 });
  }
  c.restore();
}

function drawPrompt(c: Ctx2, prompt: InteractivePrompt, pulse: number, t: number, alpha: number) {
  if (alpha <= 0) return;
  c.save(); c.globalAlpha = clamp(alpha, 0, 1);
  const { x, y, w, h } = prompt;
  const p = .5 + .5 * Math.sin(t * 4.2);
  glow(c, x + w / 2, y + h / 2, 150, [255, 210, 110], .16 + .10 * p);
  rrect(c, x + 3, y + 4, w, h, 'rgba(20,10,2,.75)', undefined, 1, 28);
  const g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, '#ffe6a0'); g.addColorStop(.55, '#f7c85c'); g.addColorStop(1, '#e4a238');
  rrect(c, x, y, w, h, g as unknown as string, `rgba(255,248,210,${.7 + .3 * p})`, 3, 28);
  rrect(c, x + 5, y + 5, w - 10, h - 10, undefined as unknown as string, `rgba(112,68,16,${.45 + .25 * p})`, 1, 24);
  T(c, prompt.label, x + w / 2, y + (h - 26) / 2 - 1, 25, 'rgb(48,30,12)', { bold: true, align: 'center' });
  // little downward chevron inside the button
  const ax = x + w - 42, ay = y + h / 2 + Math.sin(t * 4.2) * 2;
  line(c, ax - 9, ay - 5, ax, ay + 5, 'rgb(48,30,12)', 4); line(c, ax, ay + 5, ax + 9, ay - 5, 'rgb(48,30,12)', 4);
  T(c, prompt.hint, x + w / 2, y + h + 12, 14, 'rgb(255,240,200)', { italic: true, align: 'center', alpha: .9 });
  c.restore();
}

function drawHeaderUi(c: Ctx2, beat: CutsceneBeat, standalone: boolean, awaitingPrompt: boolean, promptTriggered: boolean) {
  const g = c.createLinearGradient(0, 0, 0, 98); g.addColorStop(0, 'rgba(3,7,16,.78)'); g.addColorStop(1, 'rgba(3,7,16,0)');
  c.fillStyle = g; c.fillRect(0, 0, CW, 98);
  const total = EMMANUEL_BEATS.length, idx = beat.index;
  for (let i = 0; i < total; i++) {
    const cx = CW / 2 - (total - 1) * 14 + i * 28, active = i === idx, done = i < idx, r = active ? 6.5 : 4;
    circle(c, cx, 30, r, done || active ? 'rgb(255,214,110)' : 'rgb(104,120,145)');
    if (active) circle(c, cx, 30, r + 3.5, undefined, 'rgb(255,248,220)', 2);
  }
  // top-right gold Continue / Step Down / Finish button
  rrect(c, CONT.x, CONT.y + 4, CONT.w, CONT.h, 'rgba(60,32,6,.75)', undefined, 1, 24);
  const bg = c.createLinearGradient(0, CONT.y, 0, CONT.y + CONT.h); bg.addColorStop(0, '#ffe08a'); bg.addColorStop(1, '#f2b94a');
  c.fillStyle = bg; c.beginPath(); c.roundRect(CONT.x, CONT.y, CONT.w, CONT.h, 24); c.fill();
  c.strokeStyle = 'rgb(255,244,196)'; c.lineWidth = 2; c.stroke();
  const last = idx >= total - 1;
  const label = beat.prompt && !promptTriggered ? 'Step Down' : (last ? 'Finish' : 'Continue');
  T(c, label, CONT.x + CONT.w / 2 - 16, CONT.y + 12, 22, 'rgb(48,30,12)', { bold: true, align: 'center' });
  if (label === 'Step Down') { const ax = CONT.x + CONT.w - 40, ay = CONT.y + 24 + Math.sin(performance.now() / 180) * 2; line(c, ax - 8, ay - 5, ax, ay + 6, 'rgb(48,30,12)', 4); line(c, ax, ay + 6, ax + 8, ay - 5, 'rgb(48,30,12)', 4); }
  else if (last) { const bx = CONT.x + CONT.w - 48, by = CONT.y + 24; c.beginPath(); c.moveTo(bx, by); c.lineTo(bx + 8, by + 8); c.lineTo(bx + 22, by - 10); c.strokeStyle = 'rgb(48,30,12)'; c.lineWidth = 4; c.lineCap = 'round'; c.lineJoin = 'round'; c.stroke(); }
  else poly(c, [[CONT.x + CONT.w - 42, CONT.y + 14], [CONT.x + CONT.w - 26, CONT.y + 24], [CONT.x + CONT.w - 42, CONT.y + 34]], 'rgb(48,30,12)');
  if (standalone) {
    rrect(c, MENU.x, MENU.y, MENU.w, MENU.h, 'rgba(8,16,32,.86)', 'rgb(150,180,215)', 2, 22);
    T(c, '<  Menu  (Esc)', MENU.x + MENU.w / 2, MENU.y + 12, 18, 'rgb(235,242,252)', { bold: true, align: 'center' });
  } else {
    rrect(c, 14, 12, 354, 38, 'rgba(6,12,24,.55)', undefined, 1, 16);
    T(c, 'Emmanuel cut scene  ·  the match is paused', 26, 22, 16, 'rgb(235,242,252)', {});
  }
}

// ------------------------------------------------------------------ interactive controller
export type EmmanuelHit = 'continue' | 'prompt' | 'menu' | 'advance' | null;

function stageCoords(px: number, py: number, vw: number, vh: number): [number, number] {
  const sc = Math.min(vw / CW, vh / CH), dx = (vw - CW * sc) / 2, dy = (vh - CH * sc) / 2;
  return [(px - dx) / sc, (py - dy) / sc];
}

export class EmmanuelCutscene {
  readonly beats = EMMANUEL_BEATS;
  beatIndex = 0;
  beatTime = 0;
  elapsed = 0;
  awaitingPrompt = false;
  promptTriggered = false;
  promptElapsed = 0;
  done = false;
  readonly mode: 'standalone' | 'match';
  /** Set by main.ts for the in-match pause/teardown hook. */
  onFinish: (() => void) | null = null;

  constructor(mode: 'standalone' | 'match' = 'standalone') { this.mode = mode; }
  get beat(): CutsceneBeat { return EMMANUEL_BEATS[this.beatIndex]!; }
  get totalBeats(): number { return EMMANUEL_BEATS.length; }
  get lastBeat(): boolean { return this.beatIndex >= EMMANUEL_BEATS.length - 1; }
  get promptVisible(): boolean {
    const b = this.beat;
    return !!b.prompt && !this.promptTriggered && b.promptAt !== undefined && this.beatTime >= b.promptAt - .05;
  }
  get currentLine(): DialogueLine | null {
    const lines = this.beat.lines;
    let cur: DialogueLine | null = null;
    for (const ln of lines) { if (this.beatTime >= ln.start) cur = ln; else break; }
    return cur;
  }
  get typedChars(): number {
    const ln = this.currentLine; if (!ln) return 0;
    return clamp(Math.floor((this.beatTime - ln.start) * ln.cps), 0, ln.text.length);
  }
  /** Approximate overall progress (0..1) for stats/tests; prompt waiting does not advance it. */
  get progress(): number {
    const total = EMMANUEL_DURATION || 1;
    let done = 0; for (let i = 0; i < this.beatIndex; i++) done += EMMANUEL_BEATS[i]!.duration;
    return clamp((done + Math.min(this.beatTime, this.beat.duration)) / total, 0, 1);
  }
  get currentBeatId(): EmmanuelBeatId { return this.beat.id; }

  update(dt: number) {
    if (this.done) return;
    this.elapsed += dt;
    const b = this.beat;
    if (this.awaitingPrompt) return;                       // the story waits for the player's act
    this.beatTime += dt;
    if (this.promptTriggered) this.promptElapsed += dt;
    if (b.prompt && b.promptAt !== undefined && !this.promptTriggered && this.beatTime >= b.promptAt) {
      this.beatTime = b.promptAt; this.awaitingPrompt = true; return;
    }
    if (this.beatTime >= b.duration) {
      if (this.lastBeat) { this.beatTime = b.duration; this.done = true; }
      else this.nextBeat();
    }
  }

  private nextBeat() {
    if (this.lastBeat) { this.beatTime = this.beat.duration; this.done = true; return; }
    this.beatIndex++; this.beatTime = 0; this.awaitingPrompt = false; this.promptTriggered = false; this.promptElapsed = 0;
  }

  activatePrompt(): boolean {
    if (!this.beat.prompt || !this.promptVisible) return false;
    this.awaitingPrompt = false; this.promptTriggered = true; this.promptElapsed = 0;
    return true;
  }

  /** Click/Space does: trigger the prompt if it is waiting, complete the typing line, or move to the next line/beat. */
  advance() {
    if (this.done) return;
    if (this.awaitingPrompt) { this.activatePrompt(); return; }
    const lines = this.beat.lines;
    const curIdx = lines.reduce((acc, ln, i) => this.beatTime >= ln.start ? i : acc, -1);
    if (curIdx < 0 && lines.length > 0) { this.beatTime = lines[0]!.start; return; }
    if (curIdx >= 0) {
      const ln = lines[curIdx]!;
      if (this.beatTime < ln.typingEnd - .01) { this.beatTime = ln.typingEnd; return; }
      const nxt = lines[curIdx + 1];
      if (nxt) {
        if (this.beat.prompt && this.beat.promptAt !== undefined && nxt.start >= this.beat.promptAt && !this.promptTriggered) {
          // the prompt sits between the two dialogue blocks: stop at the prompt and wait for the player
          this.beatTime = this.beat.promptAt; this.awaitingPrompt = true; return;
        }
        this.beatTime = nxt.start; return;
      }
    }
    // if the prompt is due before this beat can end, stop there instead of skipping it
    if (this.beat.prompt && this.beat.promptAt !== undefined && !this.promptTriggered) {
      this.beatTime = this.beat.promptAt; this.awaitingPrompt = true; return;
    }
    this.nextBeat();
  }

  /** top-right gold button: step through / skip a whole chapter (but the Beat III prompt still must be stepped on). */
  skipBeat() {
    if (this.done) return;
    if (this.beat.prompt && !this.promptTriggered) {
      if (!this.promptVisible) { this.beatTime = this.beat.promptAt ?? this.beatTime; this.awaitingPrompt = true; }
      else this.activatePrompt();
      return;
    }
    this.nextBeat();
  }

  /** Test/teardown shortcut: end immediately (clean teardown is handled by the caller via onFinish). */
  finish() {
    if (this.done) return;
    this.beatIndex = EMMANUEL_BEATS.length - 1; this.beatTime = this.beat.duration; this.done = true;
  }

  hit(px: number, py: number, vw: number, vh: number, standalone = true): EmmanuelHit {
    const [x, y] = stageCoords(px, py, vw, vh);
    if (this.promptVisible) {
      const p = this.beat.prompt!;
      if (x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h) return 'prompt';
    }
    if (x >= CONT.x && x <= CONT.x + CONT.w && y >= CONT.y && y <= CONT.y + CONT.h) return 'continue';
    if (standalone && x >= MENU.x && x <= MENU.x + MENU.w && y >= MENU.y && y <= MENU.y + MENU.h) return 'menu';
    if (x >= 0 && x <= CW && y >= 0 && y <= CH) return 'advance';
    return null;
  }

  draw(main: Ctx2, vw: number, vh: number, standalone = false) {
    const beat = this.beat, bt = this.beatTime, dur = beat.duration, t = this.elapsed;
    const stage = buf('emm_stage'); const c = stage.c; c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = 'rgb(3,7,18)'; c.fillRect(0, 0, CW, CH);
    // draw the current beat
    if (beat.id === 'pride') scenePride(c, beat, t, bt);
    else if (beat.id === 'song') sceneSong(c, beat, t, bt);
    else if (beat.id === 'step-down') sceneStepDown(c, beat, t, bt, this.promptElapsed, this.promptTriggered);
    else if (beat.id === 'kneel') sceneKneel(c, beat, t, bt);
    else sceneTrueKing(c, beat, t, bt);
    // atmospheric fade in/out at beat boundaries + global fades
    const ba = beatAlpha(bt, dur, .7, .6);
    const out = buf('emm_scene'); const sc = out.c; sc.setTransform(1, 0, 0, 1, 0, 0);
    sc.fillStyle = 'rgb(3,7,18)'; sc.fillRect(0, 0, CW, CH);
    sc.save(); sc.globalAlpha = clamp(ba, 0, 1); sc.drawImage(stage.cv as unknown as CanvasImageSource, 0, 0); sc.restore();
    // persistent drifting fog / snow in front of the scene (keeps transitions alive)
    const fog = beat.lighting.fog;
    if (fog > 0) {
      sc.save();
      for (let i = 0; i < 5; i++) {
        const x = ((i * 310 + t * (9 + i * 2 + beat.index)) % (CW + 480)) - 240;
        sc.globalAlpha = clamp(.055 * fog * ba, 0, 1);
        ell(sc, x, 390 + (i % 3) * 28, 480, 70, 'rgb(184,210,232)');
      }
      sc.restore();
    }
    snowDust(sc, t, .22 * ba, 20);
    // global entry/exit fade
    const fade = Math.min(clamp(this.elapsed / .55, 0, 1), clamp((EMMANUEL_DURATION - this.progress * EMMANUEL_DURATION) / 1.0, 0, 1));
    // use actual beat fade at final beat instead of approximate progress for the exit
    const endFade = this.lastBeat ? clamp((dur - bt) / .8, 0, 1) : 1;
    const gAlpha = Math.min(clamp(this.elapsed / .55, 0, 1), endFade);
    if (gAlpha < 1) { sc.save(); sc.globalAlpha = 1 - gAlpha; sc.fillStyle = '#02040a'; sc.fillRect(0, 0, CW, CH); sc.restore(); }
    vignette(sc);
    // titles
    beatTitle(sc, beat, bt, windowA(bt, .35, dur - .55, .55, .5));
    // glowing prompt (Beat III)
    if (this.promptVisible) drawPrompt(sc, beat.prompt!, .5 + .5 * Math.sin(t * 4.2), t, 1);
    // dialogue
    const line = this.currentLine;
    drawDialogue(sc, beat, line, this.typedChars, windowA(bt, .15, dur - .35, .4, .35));
    // final instruction line / ui
    drawHeaderUi(sc, beat, standalone, this.awaitingPrompt, this.promptTriggered);
    // flutter in the very top-right under the button: "Finish" hint on last beat
    if (this.lastBeat) T(sc, 'The crew’s eyes are on the star  ·  Emmanuel', CW / 2, 690, 13, 'rgb(190,210,232)', { italic: true, align: 'center', alpha: .75 });
    void fade;
    // composite to the viewport, letterboxed and scaled like the other cut scenes
    main.save(); main.fillStyle = '#000'; main.fillRect(0, 0, vw, vh);
    const scale = Math.min(vw / CW, vh / CH), dw = CW * scale, dh = CH * scale, dx = (vw - dw) / 2, dy = (vh - dh) / 2;
    main.translate(dx, dy); main.scale(scale, scale); main.beginPath(); main.rect(0, 0, CW, CH); main.clip();
    main.drawImage(out.cv as unknown as CanvasImageSource, 0, 0); main.restore();
  }

  /** In-match teardown: clear pause and notify the owner. */
  complete() {
    if (!this.done) this.finish();
    const cb = this.onFinish; this.onFinish = null; cb?.();
  }
}

// Keep a named-font hook for future art polish (the shared `txt` helper already uses it).
void SERIF_FONT; void INK;
