import { describe, it, expect } from 'vitest';
import { CanvasLru, canvasBytes } from '../src/art/cache';

const box = (w: number, h: number) => ({ width: w, height: h });

describe('CanvasLru', () => {
  it('weighs canvases by RGBA bytes', () => {
    expect(canvasBytes(box(10, 10))).toBe(400);
  });
  it('keeps recently used entries and evicts the oldest when over budget', () => {
    const c = new CanvasLru<{ width: number; height: number }>(1000, canvasBytes);
    c.set('a', box(10, 10));            // 400
    c.set('b', box(10, 10));            // 800
    expect(c.get('a')).toBeDefined();   // 'a' becomes most recent
    c.set('c', box(10, 10));            // 1200 > 1000 → evicts 'b'
    expect(c.size).toBe(2);
    expect(c.get('a')).toBeDefined();
    expect(c.get('c')).toBeDefined();
    expect(c.get('b')).toBeUndefined();
    expect(c.bytes).toBeLessThanOrEqual(1000);
  });
  it('always keeps the newest entry even if it alone exceeds the budget', () => {
    const c = new CanvasLru<{ width: number; height: number }>(100, canvasBytes);
    c.set('huge', box(100, 100));
    expect(c.get('huge')).toBeDefined();
    expect(c.size).toBe(1);
  });
  it('replaces an entry under the same key without double counting', () => {
    const c = new CanvasLru<{ width: number; height: number }>(1000, canvasBytes);
    c.set('a', box(10, 10));
    c.set('a', box(5, 5));
    expect(c.size).toBe(1);
    expect(c.bytes).toBe(100);
    expect(c.get('a')!.width).toBe(5);
  });
  it('clear() empties the cache and the byte counter', () => {
    const c = new CanvasLru<{ width: number; height: number }>(10000, canvasBytes);
    c.set('a', box(10, 10)); c.set('b', box(10, 10));
    c.clear();
    expect(c.size).toBe(0); expect(c.bytes).toBe(0); expect(c.get('a')).toBeUndefined();
  });
});
