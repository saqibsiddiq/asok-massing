import { describe, expect, it } from 'vitest';
import { regionArea } from './boolean.ts';
import { CONCAVE_12, mulberry32, randomPlot, rect } from './fixtures.ts';
import { legalRoadSetback, makeHeightPlane } from './heightPlane.ts';
import { insetPlot } from './offset.ts';
import { findRingProblem, ringEdges, snapRing } from './ring.ts';

const plane = (plot = rect(40, 50), roadWidthM = 30, extra = {}) =>
  makeHeightPlane({
    base: insetPlot(plot, plot.map(() => 6)),
    roadChain: [ringEdges(plot)[0]], roadWidthM, roadSetbackM: 6, ...extra,
  });

it.each([[8, 2], [9.99, 1.005], [10, 1], [20, 2], [20.01, 2]])(
  'road %s m wide needs a %s m setback', (width, setback) => {
    expect(legalRoadSetback(width)).toBeCloseTo(setback, 12);
  });

describe('2H plane', () => {
  it('allows exactly 72 m at 6 m behind the edge of a 30 m road', () => {
    expect(plane().maxTopAt([20, 6])).toBe(72);
  });

  it('allows twice the road width on the road edge itself', () => {
    expect(plane().maxTopAt([20, 0])).toBe(60);
  });

  it('measures from the end of the road edge, not from its extension', () => {
    expect(plane().maxTopAt([43, 4])).toBe(2 * (30 + 5));
  });

  it('uses the nearest edge of a bent frontage', () => {
    const p = makeHeightPlane({
      base: [], roadChain: [[[0, 0], [20, 0]], [[20, 0], [40, 20]]], roadWidthM: 16, roadSetbackM: 6,
    });
    expect(p.maxTopAt([10, 7])).toBe(46);
    expect(p.maxTopAt([25, 15])).toBeCloseTo(2 * (16 + 10 / Math.SQRT2), 9);
  });

  it('returns the base unchanged until the plane passes the setback', () => {
    const p = plane();
    expect(p.regionAtTop(72)).toBe(p.regionAtTop(10));
    expect(p.regionAtTop(72.1)).not.toBe(p.regionAtTop(10));
  });

  it('steps back half a metre per metre of height', () => {
    // Top 90 m by a 30 m road needs 15 m from the road: 28 m wide, from y = 15 to y = 44.
    expect(plane().roadSetbackFor(90)).toBe(15);
    expect(regionArea(plane().regionAtTop(90))).toBeCloseTo(28 * 29, 0);
  });

  it('is empty once the plane has passed the rear of the plot', () => {
    expect(plane().regionAtTop(2 * (30 + 45))).toEqual([]);
  });

  it('reuses the region for the same top', () => {
    const p = plane();
    expect(p.regionAtTop(90)).toBe(p.regionAtTop(90));
  });

  it('excludes the cap itself, because the low regime needs a top under 23 m', () => {
    const p = plane(undefined, 30, { capM: 23 });
    expect(p.maxTopAt([20, 20])).toBe(23);
    expect(p.regionAtTop(23)).toEqual([]);
    expect(p.regionAtTop(22.9)).toHaveLength(1);
  });

  it('refuses to guess a missing road', () => {
    expect(() => plane(undefined, 0)).toThrow(/road width/);
    expect(() => makeHeightPlane({ base: [], roadChain: [], roadWidthM: 30, roadSetbackM: 6 }))
      .toThrow(/road edge/);
  });

  it('never lets a floor poke through, on the 12-vertex plot and 300 random ones', () => {
    const random = mulberry32(2);
    const plots = [CONCAVE_12];
    while (plots.length < 301) {
      const plot = snapRing(randomPlot(random));
      if (!findRingProblem(plot)) plots.push(plot);
    }
    let checked = 0;
    for (const plot of plots) {
      const p = plane(plot, 12);
      for (const top of [20, 40, 60, 80, 100]) {
        for (const g of p.regionAtTop(top)) {
          for (const v of g.outer) {
            checked++;
            expect(p.maxTopAt(v)).toBeGreaterThanOrEqual(top);
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(3000);
  });
});
