import { expect, it } from 'vitest';
import { erode, regionArea, subtract } from './boolean.ts';
import { mulberry32, randomPlot, rect } from './fixtures.ts';
import { keepAway } from './offset.ts';
import { findRingProblem, ringEdges, snapRing } from './ring.ts';

it('erodes a rectangle to its inner rectangle', () => {
  expect(regionArea(erode([{ outer: rect(40, 50), holes: [] }], 5))).toBeCloseTo(30 * 40, 0);
});

it('agrees with keeping away from every edge, to about 3 mm, on strips with arcs and holes', () => {
  const random = mulberry32(5);
  for (let i = 0; i < 150; i++) {
    const ring = snapRing(randomPlot(random));
    if (findRingProblem(ring)) continue;
    const plot = [{ outer: ring, holes: [] }];
    const free = subtract(plot, keepAway(plot, ringEdges(ring).map((edge) => ({ edge, metres: 6 })), 0));
    const metres = [0.99, 2.99][i % 2];
    const edges = free.flatMap((p) => [p.outer, ...p.holes].flatMap(ringEdges));
    const slow = keepAway(free, edges.map((edge) => ({ edge, metres })), 0);
    const fast = erode(free, metres);
    const length = edges.reduce((s, [a, b]) => s + Math.hypot(b[0] - a[0], b[1] - a[1]), 0);
    expect(regionArea(subtract(fast, slow)) / length).toBeLessThan(0.004);
    expect(regionArea(subtract(slow, fast)) / length).toBeLessThan(0.004);
  }
});
