import { intersect, polygonArea, shrink } from '../geom/boolean.ts';
import type { Polygon, Region, Ring, Vec2 } from '../geom/types.ts';
import { direction } from '../rules/measure.ts';
import type { Site } from '../rules/types.ts';

/** `u` runs along the governing road and `v` points from it into the plot. */
export interface Axes { u: Vec2; v: Vec2 }

export function axesOf(site: Site): Axes {
  const length2 = ([a, b]: readonly [Vec2, Vec2]) => (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
  const longest = site.governing.chain.reduce((a, b) => (length2(b) > length2(a) ? b : a));
  const u = direction(longest);
  return { u, v: [-u[1], u[0]] };
}

export const dot = (p: Vec2, d: Vec2) => p[0] * d[0] + p[1] * d[1];
const back = (d: Vec2): Vec2 => [-d[0], -d[1]];
export const FAR_AWAY = 5000;

/** The rectangle between two distances along each axis. */
export function slab({ u, v }: Axes, u0: number, u1: number, v0: number, v1: number): Region {
  const at = (a: number, b: number): Vec2 => [a * u[0] + b * v[0], a * u[1] + b * v[1]];
  return [{ outer: [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)], holes: [] }];
}

export function extent(region: Region, d: Vec2): [number, number] {
  let [lo, hi] = [Infinity, -Infinity];
  for (const { outer } of region) {
    for (const p of outer) {
      const t = p[0] * d[0] + p[1] * d[1];
      if (t < lo) lo = t;
      if (t > hi) hi = t;
    }
  }
  return [lo, hi];
}

/** Ring kept where dot(p, n) >= c. Concave rings come back with zero-width bridges: fine for areas only. */
function clipRing(ring: Ring, n: Vec2, c: number): Vec2[] {
  const out: Vec2[] = [];
  if (!ring.length) return out;
  const nx = n[0];
  const ny = n[1];
  let p = ring[ring.length - 1];
  let dp = p[0] * nx + p[1] * ny - c;
  for (let i = 0; i < ring.length; i++) {
    const q = ring[i];
    const dq = q[0] * nx + q[1] * ny - c;
    if (dp >= 0 !== dq >= 0) {
      const t = dp / (dp - dq);
      out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
    }
    if (dq >= 0) out.push(q);
    p = q;
    dp = dq;
  }
  return out;
}

/** Quick clip for searching. The final shapes are always cut exactly. */
export const roughClip = (p: Polygon, n: Vec2, c: number): Polygon =>
  ({ outer: clipRing(p.outer, n, c), holes: p.holes.map((h) => clipRing(h, n, c)).filter((h) => h.length > 2) });

/** Position along `n` beyond which the polygon holds `areaM2`. */
export function cutPosition(p: Polygon, n: Vec2, areaM2: number): number {
  let [lo, hi] = extent([p], n);
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (polygonArea(roughClip(p, n, mid)) > areaM2) lo = mid;
    else hi = mid;
  }
  return lo; // the side with slightly more than asked
}

/** The part of `region` where dot(p, n) >= c, cut exactly. */
export function beyond(region: Region, n: Vec2, c: number): Region {
  return intersect(region, slab({ u: n, v: [-n[1], n[0]] }, c, FAR_AWAY, -FAR_AWAY, FAR_AWAY));
}
export const before = (region: Region, n: Vec2, c: number): Region => beyond(region, back(n), -c);

export const largest = (region: Region): Region =>
  region.length < 2 ? region : [region.reduce((a, b) => (polygonArea(b) > polygonArea(a) ? b : a))];

/**
 * A distance the outline can certainly be shrunk by with something left, found by looking for a deep point.
 * It can be too low but not too high, so callers still need the exact test above it.
 */
export function sureDepth(polygon: Polygon): number {
  const edges: number[] = []; // start, unit direction and length of each edge; the inside is on its left
  const notches: number[] = []; // each inward corner, with the directions of its two edges
  for (const ring of [polygon.outer, ...polygon.holes]) {
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const [o, a, b] = [ring[(i + n - 1) % n], ring[i], ring[(i + 1) % n]];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const before = Math.hypot(a[0] - o[0], a[1] - o[1]);
      if (!length || !before) return 0;
      const [ux, uy, tx, ty] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length, (a[0] - o[0]) / before, (a[1] - o[1]) / before];
      edges.push(a[0], a[1], ux, uy, length);
      if (tx * uy - ty * ux < 0) notches.push(a[0], a[1], tx, ty, ux, uy);
    }
  }
  const depth = (x: number, y: number, enough: number): number => {
    let best = Infinity;
    let inside = false;
    for (let i = 0; i < edges.length; i += 5) {
      const px = x - edges[i], py = y - edges[i + 1];
      const ux = edges[i + 2], uy = edges[i + 3], length = edges[i + 4];
      const along = px * ux + py * uy;
      const rest = along < 0 ? along : along > length ? along - length : 0;
      const across = ux * py - uy * px;
      const d = Math.sqrt(across * across + rest * rest);
      if (d < best && (best = d) <= enough) return 0; // not deeper than what we have
      if (py < 0 !== py - uy * length < 0 && px < (py / uy) * ux) inside = !inside;
    }
    if (!inside) return 0;
    for (let i = 0; i < notches.length; i += 6) { // square corners reach further than the arc round them
      const px = x - notches[i], py = y - notches[i + 1];
      const tx = notches[i + 2], ty = notches[i + 3], ux = notches[i + 4], uy = notches[i + 5];
      if (px * tx + py * ty <= 0 || px * ux + py * uy >= 0) continue; // only the wedge in front of the corner
      best = Math.min(best, Math.max(tx * py - ty * px, ux * py - uy * px));
    }
    return best;
  };
  const [x0, x1] = extent([polygon], [1, 0]);
  const [y0, y1] = extent([polygon], [0, 1]);
  const GRID = 8;
  let [x, y, best] = [0, 0, 0];
  for (let i = 0; i < GRID; i++) {
    for (let j = 0; j < GRID; j++) {
      const [px, py] = [x0 + ((i + 0.5) / GRID) * (x1 - x0), y0 + ((j + 0.5) / GRID) * (y1 - y0)];
      const d = depth(px, py, best);
      if (d > best) [x, y, best] = [px, py, d];
    }
  }
  if (!best) return 0;
  for (let step = Math.max(x1 - x0, y1 - y0) / GRID / 2; step > 0.1; step /= 2) {
    const [cx, cy] = [x, y];
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const d = i || j ? depth(cx + i * step, cy + j * step, best) : 0;
        if (d > best) [x, y, best] = [cx + i * step, cy + j * step, d];
      }
    }
  }
  return best;
}

export const isWide = (region: Region, metres: number) => shrink(region, metres / 2 - 0.01).length > 0;
