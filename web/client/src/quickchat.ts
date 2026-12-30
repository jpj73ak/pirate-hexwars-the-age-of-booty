// 0.16 quick chat & emotes: a fixed, family-friendly vocabulary shared with the servers (the wire only carries an index 0..9,
// never free text). 0..5 = quick lines, 6..9 = emotes.
export const QUICK_LINES = [
  'Well sailed!',
  'Help me!',
  'Enemy sighted!',
  'Good work, crew!',
  'Guard the harbor!',
  'To the treasure!',
] as const;

export const EMOTES = ['👍', '🏴‍☠️', '😱', '🎉'] as const;

/** The text/glyph for index 0..9, or '' for an unknown index. */
export function sayText(idx: number): string {
  const i = Math.trunc(idx);
  if (i >= 0 && i < QUICK_LINES.length) return QUICK_LINES[i]!;
  if (i >= 6 && i < 6 + EMOTES.length) return EMOTES[i - 6]!;
  return '';
}
