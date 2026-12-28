import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { WORLD_W, WORLD_H, hexCenter, pixelToHex, hdist, angLerp, mix, shade, buildCellOrder, COLS, ROWS } from '../src/core';

const py = JSON.parse(readFileSync(new URL('../fixtures/python_values.json', import.meta.url), 'utf8'));

describe('core matches Python', () => {
  it('world size', () => { expect(WORLD_W).toBe(py.WORLD_W); expect(WORLD_H).toBe(py.WORLD_H); });
  it('hexCenter', () => { for (const [h, c] of py.hexCenter) { const r = hexCenter(h); expect(r[0]).toBeCloseTo(c[0], 9); expect(r[1]).toBeCloseTo(c[1], 9); } });
  it('pixelToHex (including exact ties)', () => { for (const [p, h] of py.pixelToHex) expect(pixelToHex(p)).toEqual(h); });
  it('hdist', () => { for (const [a, b, d] of py.hdist) expect(hdist(a, b)).toBe(d); });
  it('angLerp', () => { for (const [a, b, t, r] of py.angLerp) expect(angLerp(a, b, t)).toBeCloseTo(r, 9); });
  it('mix and shade', () => {
    for (const [a, b, t, r] of py.mix) expect(mix(a, b, t)).toEqual(r);
    for (const [c, f, r] of py.shade) expect(shade(c, f)).toEqual(r);
  });
  it('cell order has one entry per map hex', () => {
    const order = buildCellOrder(); let n = 0;
    for (let q = 0; q < COLS; q++) n += ROWS;
    expect(order.length).toBe(n);
    for (let i = 1; i < order.length; i++) { const a = order[i - 1]!, b = order[i]!; expect(a[0] < b[0] || (a[0] === b[0] && a[1] < b[1])).toBe(true); }
  });
});
