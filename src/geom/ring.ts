import type { Ring, RingProblem, Segment, Vec2 } from './types.ts';

export const GRID_PER_M = 1000; // 1 mm grid
export const MIN_EDGE_M = 0.2;

const snapValue = (v: number) => Math.round(v * GRID_PER_M) / GRID_PER_M + 0; // + 0 clears -0

export const snapPoint = ([x, y]: Vec2): Vec2 => [snapValue(x), snapValue(y)];
export const snapRing = (ring: Ring): Ring => ring.map(snapPoint);

/** Positive for counter-clockwise rings. */
export function signedArea(ring: Ring): number {
  if (ring.length < 3) return 0;
  const [ox, oy] = ring[0];
  let sum = 0;
  for (let i = 1; i + 1 < ring.length; i++) {
    const a = ring[i];
    const b = ring[i + 1];
    sum += (a[0] - ox) * (b[1] - oy) - (b[0] - ox) * (a[1] - oy);
  }
  return sum / 2;
}

/** Edge i runs from vertex i to vertex i + 1. */
export const ringEdges = (ring: Ring): Segment[] =>
  ring.map((a, i) => [a, ring[(i + 1) % ring.length]]);

export const distanceToSegment = (p: Vec2, s: Segment): number => Math.sqrt(squaredDistance(p, s));

// Math.hypot and unpacking arrays are several times slower, and this runs thousands of times a frame.
function squaredDistance(p: Vec2, s: Segment): number {
  const a = s[0];
  const b = s[1];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  const u = t < 0 ? 0 : t > 1 ? 1 : t;
  const x = p[0] - a[0] - u * dx;
  const y = p[1] - a[1] - u * dy;
  return x * x + y * y;
}

export function distanceToChain(p: Vec2, chain: readonly Segment[]): number {
  let best = Infinity;
  for (let i = 0; i < chain.length; i++) {
    const d = squaredDistance(p, chain[i]);
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

const toGrid = ([x, y]: Vec2): Vec2 => [Math.round(x * GRID_PER_M), Math.round(y * GRID_PER_M)];
// Exact below ~47 km: grid coordinates are integers and the products stay under 2^53.
const orient = (a: Vec2, b: Vec2, c: Vec2) =>
  Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
const inBox = (a: Vec2, b: Vec2, p: Vec2) =>
  p[0] >= Math.min(a[0], b[0]) && p[0] <= Math.max(a[0], b[0]) &&
  p[1] >= Math.min(a[1], b[1]) && p[1] <= Math.max(a[1], b[1]);

/** True when the segments share any point, touching included. */
function segmentsMeet(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (o1 !== o2 && o3 !== o4) return true;
  return (
    (o1 === 0 && inBox(a, b, c)) || (o2 === 0 && inBox(a, b, d)) ||
    (o3 === 0 && inBox(c, d, a)) || (o4 === 0 && inBox(c, d, b))
  );
}

/** Checks a loop of any winding. Returns null when it is a simple polygon we can work with. */
export function findRingProblem(ring: Ring): RingProblem | null {
  const n = ring.length;
  if (n < 3) return 'TOO_SMALL';
  for (const [a, b] of ringEdges(ring)) {
    if (!(Math.hypot(b[0] - a[0], b[1] - a[1]) >= MIN_EDGE_M)) return 'TOO_SMALL'; // also catches NaN
  }
  const g = ring.map(toGrid);
  for (let i = 0; i < n; i++) {
    const a = g[i];
    const b = g[(i + 1) % n];
    const c = g[(i + 2) % n];
    const foldsBack =
      orient(a, b, c) === 0 && (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < 0;
    if (foldsBack) return 'SELF_INTERSECTING';
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // neighbours across the seam
      if (segmentsMeet(a, b, g[j], g[(j + 1) % n])) return 'SELF_INTERSECTING';
    }
  }
  return null;
}

/** Makes a loop counter-clockwise, keeping each edge's data on the same physical edge. */
export function normaliseCcw<T>(ring: Ring, edgeData: readonly T[]): { ring: Ring; edgeData: T[] } {
  const n = ring.length;
  if (edgeData.length !== n) throw new Error('Each edge needs exactly one data entry');
  if (signedArea(ring) >= 0) return { ring, edgeData: [...edgeData] };
  return {
    ring: ring.map((_, i) => ring[n - 1 - i]),
    edgeData: edgeData.map((_, i) => edgeData[(2 * n - 2 - i) % n]),
  };
}
