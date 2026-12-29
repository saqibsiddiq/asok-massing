import { describe, expect, it } from 'vitest';
import { polygonArea, regionArea, subtract } from './boolean.ts';
import { CONCAVE_12, L_SHAPE, mulberry32, randomPlot, rect } from './fixtures.ts';
import { capsule, insetPlot } from './offset.ts';
import { findRingProblem, snapRing } from './ring.ts';
import { triangulate } from './triangulate.ts';
import type { Region, Ring, Vec2 } from './types.ts';

// Written separately from ring.ts on purpose: these check the code under test.
function pointToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const ab = [b[0] - a[0], b[1] - a[1]];
  const ap = [p[0] - a[0], p[1] - a[1]];
  const along = ap[0] * ab[0] + ap[1] * ab[1];
  const len2 = ab[0] ** 2 + ab[1] ** 2;
  if (along <= 0) return Math.hypot(...ap);
  if (along >= len2) return Math.hypot(p[0] - b[0], p[1] - b[1]);
  return Math.abs(ab[0] * ap[1] - ab[1] * ap[0]) / Math.sqrt(len2);
}
function segmentGap(a: Vec2, b: Vec2, c: Vec2, d: Vec2): number {
  // Valid for segments that do not cross, which containment is checked for separately.
  return Math.min(
    pointToSegment(a, c, d), pointToSegment(b, c, d), pointToSegment(c, a, b), pointToSegment(d, a, b),
  );
}
function inRing(p: Vec2, ring: Ring): boolean {
  let inside = false;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) {
      inside = !inside;
    }
  });
  return inside;
}
const inRegion = (p: Vec2, region: Region) =>
  region.some((g) => inRing(p, g.outer) && !g.holes.some((h) => inRing(p, h)));

/** Smallest slack between a region's boundary and each plot edge's setback. */
function worstSlack(region: Region, plot: Ring, setbacks: readonly number[]): number {
  let worst = Infinity;
  for (const g of region) for (const r of [g.outer, ...g.holes]) r.forEach((a, i) => {
    const b = r[(i + 1) % r.length];
    plot.forEach((c, k) => {
      worst = Math.min(worst, segmentGap(a, b, c, plot[(k + 1) % plot.length]) - setbacks[k]);
    });
  });
  return worst;
}

describe('capsule', () => {
  it('contains the true shape and exceeds it by under 0.5% of the radius', () => {
    const [a, b]: [Vec2, Vec2] = [[3, 4], [23, -7]];
    const ring = capsule([a, b], 6);
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length];
      expect(Math.max(pointToSegment(p, a, b), pointToSegment(q, a, b))).toBeLessThan(6 * 1.005);
      for (const t of [0, 0.25, 0.5, 0.75]) {
        const at: Vec2 = [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])];
        expect(pointToSegment(at, a, b)).toBeGreaterThan(6 - 1e-9);
      }
    });
  });
});

describe('setbacks', () => {
  it('insets a rectangle to the exact rectangle expected', () => {
    // Section 4.1 hand check: 2 m to the road and 3 m elsewhere leaves 34 x 45 m.
    const region = insetPlot(rect(40, 50), [2, 3, 3, 3]);
    expect(region).toHaveLength(1);
    expect(region[0].outer).toHaveLength(4);
    expect(regionArea(region)).toBeCloseTo(34 * 45, 0);
  });

  it('rounds a reflex corner instead of mitring it', () => {
    const region = insetPlot(L_SHAPE, [6, 6, 6, 6, 6, 6]);
    // 48x48 less the 30x30 notch grown by 6 m, whose reflex corner is a quarter circle.
    const exact = 48 * 48 - (30 * 30 - (6 * 6 - (Math.PI * 36) / 4));
    expect(regionArea(region)).toBeLessThan(exact);
    expect(regionArea(region)).toBeGreaterThan(exact - 0.7);
    expect(worstSlack(region, L_SHAPE, Array(6).fill(6))).toBeGreaterThanOrEqual(0);
  });

  it('splits a dumbbell plot in two when the neck pinches shut', () => {
    const plot: Ring = [
      [0, 0], [30, 0], [30, 12], [50, 12], [50, 0], [80, 0],
      [80, 30], [50, 30], [50, 18], [30, 18], [30, 30], [0, 30],
    ];
    expect(insetPlot(plot, Array(12).fill(2))).toHaveLength(1);
    expect(insetPlot(plot, Array(12).fill(4))).toHaveLength(2);
  });

  it('drops fragments under 20 m2 and keeps larger ones', () => {
    expect(insetPlot(rect(16, 16), [6, 6, 6, 6])).toEqual([]); // 4 x 4 = 16 m2
    expect(insetPlot(rect(17, 17), [6, 6, 6, 6])).toHaveLength(1); // 5 x 5 = 25 m2
  });

  it('returns nothing when setbacks consume the plot', () => {
    expect(insetPlot(rect(10, 40), [6, 6, 6, 6], 0)).toEqual([]);
  });

  it('leaves edges with zero setback where they are', () => {
    expect(regionArea(insetPlot(rect(40, 50), [0, 0, 0, 0]))).toBe(2000);
    expect(regionArea(insetPlot(rect(40, 50), [5, 0, 0, 0]))).toBeCloseTo(40 * 45, 0);
  });

  it('handles collinear edges with different setbacks', () => {
    const plot: Ring = [[0, 0], [20, 0], [40, 0], [40, 50], [0, 50]];
    const region = insetPlot(plot, [2, 6, 2, 2, 2]);
    expect(region).toHaveLength(1);
    expect(worstSlack(region, plot, [2, 6, 2, 2, 2])).toBeGreaterThanOrEqual(0);
  });

  it('rejects bad setbacks', () => {
    expect(() => insetPlot(rect(40, 50), [1, 2])).toThrow(/exactly one/);
    expect(() => insetPlot(rect(40, 50), [1, 2, -1, 2])).toThrow(/negative/);
    expect(() => insetPlot(rect(40, 50), [1, 2, NaN, 2])).toThrow(/finite/);
  });

  it('is never too close, and never needlessly far, on 1,000 random concave plots', () => {
    const random = mulberry32(47);
    let concave = 0;
    let split = 0;
    let samplesKept = 0;
    let plots = 0;
    while (plots < 1000) {
      const plot = snapRing(randomPlot(random));
      const turns = plot.map((b, i) => {
        const a = plot[(i + plot.length - 1) % plot.length];
        const c = plot[(i + 1) % plot.length];
        return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      });
      if (findRingProblem(plot) || turns.every((t) => t >= 0)) continue;
      plots++;
      concave += turns.filter((t) => t < 0).length > 1 ? 1 : 0;
      const setbacks = plot.map(() => 1 + 5 * random());
      const region = insetPlot(plot, setbacks, 0);
      if (region.length > 1) split++;
      expect(worstSlack(region, plot, setbacks)).toBeGreaterThanOrEqual(0);
      for (const g of region) expect(g.outer.every((p) => inRing(p, plot))).toBe(true);

      // Any point clearly beyond every setback has to be kept.
      for (let k = 0; k < 40; k++) {
        const p: Vec2 = [120 * random() - 60, 120 * random() - 60];
        const clear = inRing(p, plot) && plot.every((a, i) =>
          pointToSegment(p, a, plot[(i + 1) % plot.length]) > setbacks[i] * 1.005 + 0.005);
        if (clear) {
          samplesKept++;
          expect(inRegion(p, region)).toBe(true);
        }
      }
    }
    // Guards against the generator quietly producing easy cases.
    expect(concave).toBeGreaterThan(500);
    expect(split).toBeGreaterThan(50);
    expect(samplesKept).toBeGreaterThan(3000);
  });
});

describe('regions with holes', () => {
  const plate: Region = [{ outer: rect(34, 45), holes: [] }];
  const court: Region = [{ outer: [[13, 13], [21, 13], [21, 32], [13, 32]], holes: [] }];
  const ring = subtract(plate, court);

  it('keeps a courtyard as a clockwise hole', () => {
    // Section 4.1 hand check: a 1,378 m2 plate around an 8 x 19 m courtyard.
    expect(ring).toHaveLength(1);
    expect(ring[0].holes).toHaveLength(1);
    expect(regionArea(ring)).toBe(1378);
  });

  it('triangulates to the same area with upward-facing triangles', () => {
    for (const g of [ring[0], ...insetPlot(CONCAVE_12, Array(12).fill(6))]) {
      const { coords, indices } = triangulate(g);
      let sum = 0;
      for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = [indices[i] * 2, indices[i + 1] * 2, indices[i + 2] * 2];
        const area = ((coords[b] - coords[a]) * (coords[c + 1] - coords[a + 1]) -
          (coords[b + 1] - coords[a + 1]) * (coords[c] - coords[a])) / 2;
        expect(area).toBeGreaterThanOrEqual(0);
        sum += area;
      }
      expect(sum).toBeCloseTo(polygonArea(g), 6);
    }
  });
});
