import { expect, it } from 'vitest';
import { shrink } from '../geom/boolean.ts';
import { CONCAVE_12, mulberry32, rect } from '../geom/fixtures.ts';
import { findRingProblem } from '../geom/ring.ts';
import type { Polygon, Vec2 } from '../geom/types.ts';
import { isWide, sureDepth } from './shape.ts';

const solid = (outer: readonly Vec2[]): Polygon => ({ outer, holes: [] });

it('finds the depth of simple shapes', () => {
  expect(sureDepth(solid(rect(40, 60)))).toBeCloseTo(20, 1);
  expect(sureDepth(solid([[0, 0], [30, 0], [30, 10], [10, 10], [10, 30], [0, 30]]))).toBeGreaterThan(4.9);
});

it('never promises more depth than the exact shrink leaves', () => {
  const random = mulberry32(5);
  let close = 0;
  let count = 0;
  const shapes: Vec2[][] = [[...CONCAVE_12]];
  while (shapes.length < 300) {
    const n = 4 + Math.floor(random() * 9);
    shapes.push(Array.from({ length: n }, (_, i): Vec2 => {
      const t = ((i + 0.7 * random()) / n) * 2 * Math.PI;
      const r = 15 + 45 * random();
      return [Math.round(r * Math.cos(t) * 1000) / 1000, Math.round(r * Math.sin(t) * 1000) / 1000];
    }));
  }
  for (const ring of shapes) {
    if (findRingProblem(ring)) continue;
    const depth = sureDepth(solid(ring));
    if (!depth) continue;
    count++;
    expect(shrink([solid(ring)], depth - 0.01).length, JSON.stringify(ring)).toBeGreaterThan(0);
    if (!isWide([solid(ring)], 2 * depth * 1.05 + 0.02)) close++;
  }
  expect(count).toBeGreaterThan(200);
  expect(close / count).toBeGreaterThan(0.8); // and it is usually close, or it would save nothing
});
