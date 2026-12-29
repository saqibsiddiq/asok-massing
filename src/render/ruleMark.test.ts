// Every rule must explain itself, and those with a shape must draw one that agrees with the design.
import { describe, expect, it } from 'vitest';
import { rect } from '../geom/fixtures.ts';
import { designA, designB, NO_WISH } from '../design/index.ts';
import { road, side, site } from '../rules/fixtures.ts';
import { lawOf } from '../rules/law.ts';
import type { UseType } from '../rules/types.ts';
import { highRegimeBlock, makeEnvelope } from '../solve/envelope.ts';
import { ruleMark } from './ruleMark.ts';

const ROAD_M = 20;
const plans = (['condo', 'office', 'retail', 'mixed'] as UseType[]).flatMap((use) => {
  const s = site(rect(60, 60), [road(ROAD_M), side(), side(), side()], { use });
  const block = highRegimeBlock(s);
  return [designA(s, block ? null : makeEnvelope(s, 'high'), block, NO_WISH), designB(s, NO_WISH)]
    .flatMap((r, i) => (r.ok ? [{ name: `${use} ${'AB'[i]}`, s, d: r.design }] : []));
});

it('has designs to test', () => expect(plans.length).toBeGreaterThanOrEqual(6));

describe.each(plans)('$name', ({ s, d }) => {
  it('explains every rule in plain words and gives its source', () => {
    for (const c of d.checks) {
      const { plain } = lawOf(c, s, d);
      expect(plain.length, c.id).toBeGreaterThan(20);
      expect(plain, c.id).not.toMatch(/undefined|NaN|null/);
      expect(c.source, c.id).toBeTruthy();
    }
  });
  it('draws whole triangles and whole lines, with real numbers only', () => {
    for (const c of d.checks) {
      const m = ruleMark(c.id, s, d, d.metrics);
      expect(m.fill.length % 9, c.id).toBe(0);
      expect(m.lines.length % 6, c.id).toBe(0);
      expect([...m.fill, ...m.lines].every(Number.isFinite), c.id).toBe(true);
      if (m.label) { expect(m.label.text, c.id).not.toMatch(/undefined|NaN|Infinity/); expect(m.label.at.every(Number.isFinite), c.id).toBe(true); }
    }
  });
  it('draws the rules people ask about most', () => {
    for (const id of ['HEIGHT_2H', 'FAR', 'ROAD_SETBACK'] as const) expect(ruleMark(id, s, d, d.metrics).lines.length, id).toBeGreaterThan(0);
  });
  it('tilts the height limit at exactly 2 up for every 1 across', () => {
    const { fill } = ruleMark('HEIGHT_2H', s, d, d.metrics);
    // The road runs along y = 0 and the plot lies above it, so the far side of the road is at y = -20.
    for (let i = 0; i < fill.length; i += 3) expect(fill[i + 2]).toBeCloseTo(2 * (fill[i + 1] + ROAD_M), 4);
  });
  it('never lets the building through the height limit it draws', () => {
    for (const b of d.buildings) for (const f of b.floors) for (const p of f.plate) for (const v of p.outer) {
      expect(f.z0 + f.heightM).toBeLessThanOrEqual(2 * (v[1] + ROAD_M) + 0.02);
    }
  });
});
