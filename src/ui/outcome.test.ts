import { describe, expect, it } from 'vitest';
import { rect } from '../geom/fixtures.ts';
import { road, side, site } from '../rules/fixtures.ts';
import { designA, designB } from '../design/index.ts';
import type { DesignResult } from '../design/index.ts';
import { makeEnvelope } from '../solve/envelope.ts';
import { designNames } from './compare.ts';
import { moneyScale, outcome } from './outcome.ts';

const s = site(rect(45, 60), [road(16), side(), side(), side()]);
const got = (r: DesignResult) => { if (!r.ok) throw new Error(r.reason); return r.design; };
const make = (capM2 = 0, open = 0) => {
  const t = { ...s, floorCapM2: capM2 || Infinity };
  return { tower: got(designA(t, makeEnvelope(t, 'high'), null, { open, shops: 1 })), low: got(designB(t, { open, shops: 1 })) };
};
const plain = make();
const build = 45_000;

describe('the line under the sliders', () => {
  it('names the budget, the garden or the law, whichever stops the building', () => {
    expect(outcome(plain.tower, { build, capM2: 0 }, plain.tower.metrics.gfaM2, plain.tower.metrics.gfaM2)).toMatch(/^\d+ floors on \d+% of the land, for about ฿[\d.]+ (million|billion)\. (The road’s width limits the height here|That is all the floor space the law allows|Floors above that would be too small to use)\.$/);
    expect(outcome(plain.low, { build, capM2: 0 }, plain.low.metrics.gfaM2, plain.low.metrics.gfaM2)).toContain('stop below 23 m');
    const green = make(0, 0.8).tower;
    expect(outcome(green, { build, capM2: 0 }, green.metrics.gfaM2, plain.tower.metrics.gfaM2)).toContain('Less garden would allow more.');
    const poor = make(7000).tower;
    expect(outcome(poor, { build, capM2: 7000 }, plain.tower.metrics.gfaM2, plain.tower.metrics.gfaM2)).toMatch(/all your budget pays for|too little for one more floor/);
  });
  it('blames the money, not the garden, when more money would build more there', () => {
    const { tower } = make(7000, 0.75);
    const text = outcome({ ...tower, stoppedBy: 'HEIGHT_PLANE' }, { build, capM2: 7000 }, tower.metrics.gfaM2 * 1.2, plain.tower.metrics.gfaM2);
    expect(text).toMatch(/all your budget pays for|too little for one more floor/);
  });
  it('calls a tower plot without the money for a tower by its own name', () => {
    const t = { ...s, floorCapM2: 700 };
    const designs = { A: designA(t, makeEnvelope(t, 'high'), null, { open: 0, shops: 1 }, 0.5), B: designB(t), C: null };
    expect(got(designs.A).regime).toBe('low');
    expect(designNames(designs, 0)).toEqual({ A: 'Small building', B: 'Low building', C: 'Terraces' });
    expect(designNames({ ...designs, A: { ok: true, design: { ...plain.tower, buildings: plain.tower.buildings.map((b) => ({ ...b, deckM: 12 })) } } }, 0).A).toBe('Small building');
    expect(designNames({ ...designs, A: { ok: true, design: plain.tower } }, 0).A).toBe('Tall tower');
  });
  it('says how much money is left, and what would use it', () => {
    const cap = Math.round(make(0, 0.8).tower.metrics.gfaM2 + 1000);
    const green = make(cap, 0.8).tower;
    const text = outcome(green, { build, capM2: cap }, green.metrics.gfaM2, plain.tower.metrics.gfaM2);
    expect(text).toContain('฿45 million is left over. Less garden would use more of it.');
    const lots = Math.round(plain.low.metrics.gfaM2 + 2000);
    expect(outcome(make(lots).low, { build, capM2: lots }, plain.low.metrics.gfaM2, plain.low.metrics.gfaM2)).toMatch(/฿90 million is left over\. A low building/);
  });
});

it('gives the budget a scale of round sums that covers the most the land can use', () => {
  for (const top of [2.4e6, 18e6, 119e6, 598e6, 2.3e9, 41e9]) {
    const { min, max, step } = moneyScale(top);
    expect(max).toBeGreaterThanOrEqual(top);
    expect(max - top).toBeLessThan(step);
    expect(min).toBeGreaterThan(0);
    expect(min).toBeLessThan(max);
    expect((max - min) / step).toBeLessThanOrEqual(60);
    expect(String(step)).toMatch(/^[125]0+$/);
  }
});
