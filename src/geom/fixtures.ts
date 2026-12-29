// Shapes shared by the tests and the benchmark. Metres, counter-clockwise, edge 0 on the road.
import type { Ring, Vec2 } from './types.ts';

export const rect = (w: number, d: number): Ring => [[0, 0], [w, 0], [w, d], [0, d]];

/** 60 x 60 minus 30 x 30 at the rear right. */
export const L_SHAPE: Ring = [[0, 0], [60, 0], [60, 30], [30, 30], [30, 60], [0, 60]];

/** 12 vertices, five of them reflex, about 3,800 m2. */
export const CONCAVE_12: Ring = [
  [0, 0], [72, -2], [74, 26], [60, 28], [61, 40], [78, 43],
  [76, 68], [46, 70], [44, 52], [28, 50], [25, 71], [-3, 66],
];

export function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Star-shaped around the origin, so never self-crossing, with radii uneven enough to pinch. */
export function randomPlot(random: () => number): Ring {
  const n = 5 + Math.floor(random() * 10);
  const ring: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const t = ((i + 0.15 + 0.7 * random()) / n) * 2 * Math.PI;
    const r = 5 + 55 * random() ** 1.5;
    ring.push([r * Math.cos(t), r * Math.sin(t)]);
  }
  return ring;
}
