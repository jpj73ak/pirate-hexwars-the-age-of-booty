import { describe, it, expect } from 'vitest';
import { dayKey, dailySeed, loadDaily, markDailyDone } from '../src/daily';

describe('Voyage of the Day', () => {
  it('derives a stable seed in 1..2^30-1 from the local date', () => {
    const d = new Date(2026, 11, 30);
    expect(dayKey(d)).toBe('2026-12-30');
    const s = dailySeed(d);
    expect(s).toBeGreaterThanOrEqual(1);
    expect(s).toBeLessThanOrEqual(1073741823);
    expect(dailySeed(new Date(2026, 11, 30, 23, 59))).toBe(s);
    expect(dailySeed(new Date(2026, 11, 31))).not.toBe(s);
  });
  it('records the best time for today and ignores other days', () => {
    const mem = new Map<string, string>();
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); },
    } as unknown as Storage;
    expect(loadDaily()).toBeNull();
    markDailyDone(300); expect(loadDaily()!.best).toBe(300);
    markDailyDone(420); expect(loadDaily()!.best).toBe(300);
    markDailyDone(250); expect(loadDaily()!.best).toBe(250);
    mem.set('booty.daily', JSON.stringify({ day: '2000-01-01', best: 12 }));
    markDailyDone(90); expect(loadDaily()!.day).toBe(dayKey()); expect(loadDaily()!.best).toBe(90);
  });
});
