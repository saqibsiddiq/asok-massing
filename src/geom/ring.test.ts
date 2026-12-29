import { describe, expect, it } from 'vitest';
import { CONCAVE_12, L_SHAPE, rect } from './fixtures.ts';
import {
  distanceToSegment, findRingProblem, normaliseCcw, ringEdges, signedArea, snapPoint, snapRing,
} from './ring.ts';
import type { Ring } from './types.ts';

describe('snapping', () => {
  it('rounds to the 1 mm grid and is idempotent', () => {
    expect(snapPoint([1.23449, -9.87651])).toEqual([1.234, -9.877]);
    const once = snapRing([[0.1 + 0.2, 1 / 3], [12.00049, 5], [3, 7.7777]]);
    expect(snapRing(once)).toEqual(once);
  });

  it('never returns negative zero', () => {
    expect(Object.is(snapPoint([-0.0001, 0])[0], 0)).toBe(true);
  });
});

describe('ring validation', () => {
  it('accepts simple plots in either winding', () => {
    for (const ring of [rect(40, 50), L_SHAPE, CONCAVE_12]) {
      expect(findRingProblem(ring)).toBeNull();
      expect(findRingProblem([...ring].reverse())).toBeNull();
    }
  });

  it('accepts a vertex in the middle of a straight side', () => {
    expect(findRingProblem([[0, 0], [20, 0], [40, 0], [40, 50], [0, 50]])).toBeNull();
  });

  it.each<[string, Ring]>([
    ['bow-tie', [[0, 0], [40, 40], [40, 0], [0, 40]]],
    ['vertex touching another edge', [[0, 0], [40, 0], [40, 40], [20, 0], [0, 40]]],
    ['repeated vertex (figure of eight)', [[0, 0], [20, 20], [40, 0], [40, 40], [20, 20], [0, 40]]],
    ['spike that folds back on itself', [[0, 0], [40, 0], [40, 60], [40, 30], [0, 30]]],
    ['zero-area line', [[0, 0], [40, 0], [20, 0]]],
  ])('rejects a %s', (_, ring) => {
    expect(findRingProblem(ring)).toBe('SELF_INTERSECTING');
  });

  it.each<[string, Ring]>([
    ['two vertices', [[0, 0], [40, 0]]],
    ['an edge under 0.2 m', [[0, 0], [40, 0], [40, 0.199], [0, 50]]],
    ['a duplicate vertex', [[0, 0], [40, 0], [40, 0], [0, 50]]],
    ['a NaN coordinate', [[0, 0], [40, NaN], [40, 50]]],
  ])('rejects %s', (_, ring) => {
    expect(findRingProblem(ring)).toBe('TOO_SMALL');
  });

  it('accepts an edge of exactly 0.2 m', () => {
    expect(findRingProblem([[0, 0], [40, 0], [40, 0.2], [0, 50]])).toBeNull();
  });
});

describe('winding', () => {
  it('keeps each edge with its own data when it reverses a clockwise loop', () => {
    const cw = [...L_SHAPE].reverse();
    const key = ([a, b]: readonly [unknown, unknown]) => [String(a), String(b)].sort().join('|');
    const data = ringEdges(cw).map(key);
    const out = normaliseCcw(cw, data);
    expect(signedArea(out.ring)).toBe(2700);
    expect(ringEdges(out.ring).map(key)).toEqual(out.edgeData);
  });

  it('leaves a counter-clockwise loop alone', () => {
    expect(normaliseCcw(L_SHAPE, [0, 1, 2, 3, 4, 5])).toEqual({
      ring: L_SHAPE, edgeData: [0, 1, 2, 3, 4, 5],
    });
  });
});

it('measures distance to the segment, not to its infinite line', () => {
  expect(distanceToSegment([5, 3], [[0, 0], [10, 0]])).toBe(3);
  expect(distanceToSegment([13, 4], [[0, 0], [10, 0]])).toBe(5);
});
