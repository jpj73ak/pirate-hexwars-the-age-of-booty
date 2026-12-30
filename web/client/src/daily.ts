// 0.16 "Voyage of the Day": a daily fixed map seed (local calendar date) and the player's best time for today, in localStorage.
const KEY = 'booty.daily';
const RANGE = 1073741823;                       // 2^30 - 1; the server accepts cfg.seed in 0..RANGE (0 = random)

export function dayKey(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Stable FNV-1a hash of the date, mapped to 1..RANGE (never 0, so the server never falls back to a random map). */
export function dailySeed(d: Date = new Date()): number {
  let h = 2166136261;
  for (const ch of dayKey(d)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return (h % RANGE) + 1;
}

export interface DailyBest { day: string; best: number }

export function loadDaily(): DailyBest | null {
  try {
    const raw = localStorage.getItem(KEY); if (!raw) return null;
    const o = JSON.parse(raw) as { day?: unknown; best?: unknown };
    if (!o || typeof o.day !== 'string' || typeof o.best !== 'number' || !Number.isFinite(o.best) || o.best < 0) return null;
    return { day: o.day, best: o.best };
  } catch { return null; }
}

/** Record a finished Voyage of the Day; keeps the best (lowest) time for today only. */
export function markDailyDone(time: number): DailyBest | null {
  if (!Number.isFinite(time) || time < 0) return null;
  const day = dayKey(), prev = loadDaily();
  const best = prev && prev.day === day ? Math.min(prev.best, time) : time;
  const out = { day, best };
  try { localStorage.setItem(KEY, JSON.stringify(out)); } catch { /* private mode */ }
  return out;
}
