import { describe, it, expect } from 'vitest';
import { QUICK_LINES, EMOTES, sayText } from '../src/quickchat';

describe('quick chat vocabulary', () => {
  it('maps indices 0..5 to quick lines and 6..9 to emotes', () => {
    for (let i = 0; i < 6; i++) expect(sayText(i)).toBe(QUICK_LINES[i]);
    for (let i = 0; i < 4; i++) expect(sayText(6 + i)).toBe(EMOTES[i]);
  });
  it('returns an empty string for out-of-range indices', () => {
    for (const i of [-1, 10, 99, NaN]) expect(sayText(i)).toBe('');
  });
  it('has the fixed vocabulary size the servers validate (0..9)', () => {
    expect(QUICK_LINES.length + EMOTES.length).toBe(10);
  });
});
