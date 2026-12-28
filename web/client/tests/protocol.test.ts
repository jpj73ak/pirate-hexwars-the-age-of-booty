import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseServerMsg, PROTO, type State, type Welcome, type ServerMsg } from '../src/protocol';
import { buildCellOrder } from '../src/core';

const rec = JSON.parse(readFileSync(new URL('../fixtures/match.json', import.meta.url), 'utf8')) as { meta: { faction: number }; messages: ServerMsg[] };

describe('recorded real match', () => {
  const welcome = rec.messages.find(m => m.t === 'welcome') as Welcome;
  const states = rec.messages.filter(m => m.t === 's') as State[];
  it('has the expected message kinds', () => { expect(welcome).toBeTruthy(); expect(welcome.proto).toBe(PROTO); expect(states.length).toBeGreaterThan(100); });
  it('map string covers every hex and uses only known codes', () => {
    expect(welcome.cells.length).toBe(buildCellOrder().length);
    for (const ch of welcome.cells) expect('sirwt').toContain(ch);
    for (const i of welcome.wrecks) expect(welcome.cells[i]).toBe('w');
  });
  it('every state has the required fields with sane values', () => {
    for (const s of states) {
      expect(typeof s.tm).toBe('number'); expect(Array.isArray(s.ships)).toBe(true); expect(Array.isArray(s.towns)).toBe(true);
      for (const sh of s.ships) { expect(Number.isFinite(sh.x) && Number.isFinite(sh.y)).toBe(true); expect(sh.hp).toBeLessThanOrEqual(sh.mh + 1e-6); }
      for (const t of s.towns) expect(t.length).toBe(6);
      for (const m of s.missions) expect(m.length).toBe(9);
      for (const g of s.gifts ?? []) { expect(g.length).toBe(4); expect(['gold', 'wood', 'upgrade', 'festive']).toContain(g[3]); }
      if (s.cut) { expect(s.cut.length).toBeGreaterThanOrEqual(2); expect(s.cut[0]).toBeGreaterThanOrEqual(0); expect(s.cut[1]).toBeGreaterThan(0); if (s.cut.length > 2) expect(['angels', 'xmas']).toContain(s.cut[2]); }
    }
  });
  it('fog indexes point inside the map', () => {
    const n = welcome.cells.length;
    for (const s of states) if (s.fog) for (const i of [...s.fog.vis, ...s.fog.add]) { expect(i).toBeGreaterThanOrEqual(0); expect(i).toBeLessThan(n); }
  });
  it('own ships carry private fields, others never do', () => {
    const me = rec.meta.faction;
    for (const s of states) for (const sh of s.ships) { if (sh.f === me) expect(sh.rt).not.toBeUndefined(); else { expect(sh.rt).toBeUndefined(); expect(sh.pa).toBeUndefined(); } }
  });
  it('only your own team resources are present', () => {
    for (const s of states) expect(Object.keys(s.res)).toContain(String(rec.meta.faction));
  });
});

describe('parseServerMsg', () => {
  it('rejects junk', () => { for (const j of ['', 'nope', '123', 'null', '[]', '{"x":1}', '{"t":5}']) expect(parseServerMsg(j)).toBeNull(); });
  it('accepts a message', () => { expect(parseServerMsg('{"t":"pong","c":3}')).toEqual({ t: 'pong', c: 3 }); });
});
