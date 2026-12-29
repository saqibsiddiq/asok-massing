import { polygonArea, subtractRings } from './boolean.ts';
import { ringEdges } from './ring.ts';
import type { Region, Ring, Segment, Vec2 } from './types.ts';

const STEPS_PER_CAP = 16; // 8 per quarter circle
/** Two sides per quarter circle: straight walls round a reflex corner, a little further back than the law asks. */
export const WALL_STEPS = 4;

/**
 * Snapping moves a capsule vertex and then a clipped vertex by up to 0.71 mm each. This margin
 * keeps the result at or beyond the legal distance after both.
 */
export const SNAP_MARGIN_M = 0.002;
export const MIN_FRAGMENT_M2 = 20;

/**
 * Every point within `radius` of the segment, as a counter-clockwise ring. The round ends are drawn
 * outside the true arc, touching it at each side's midpoint, so the capsule is never too small.
 */
export function capsule([a, b]: Segment, radius: number, stepsPerCap = STEPS_PER_CAP): Ring {
  const step = Math.PI / stepsPerCap;
  const heading = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const r = radius / Math.cos(step / 2);
  const ring: Vec2[] = [];
  for (const [centre, start] of [[b, heading - Math.PI / 2], [a, heading + Math.PI / 2]] as const) {
    for (let i = 0; i < stepsPerCap; i++) {
      const t = start + (i + 0.5) * step;
      ring.push([centre[0] + r * Math.cos(t), centre[1] + r * Math.sin(t)]);
    }
  }
  return ring;
}

export interface EdgeOffset {
  edge: Segment;
  metres: number;
}

/** The part of `region` at least `metres` from each edge. Fragments under `minFragmentM2` go. */
export function keepAway(
  region: Region,
  offsets: readonly EdgeOffset[],
  minFragmentM2 = MIN_FRAGMENT_M2,
  stepsPerCap = STEPS_PER_CAP,
): Region {
  const active = offsets.filter((o) => o.metres > 0);
  const cut = active.length
    ? subtractRings(region, active.map((o) => capsule(o.edge, o.metres + SNAP_MARGIN_M, stepsPerCap)))
    : region;
  return cut.filter((p) => polygonArea(p) >= minFragmentM2);
}

/** plot minus the capsules of all its edges; `setbacks[i]` belongs to the edge from vertex i. */
export function insetPlot(
  plot: Ring, setbacks: readonly number[], minFragmentM2?: number, stepsPerCap?: number,
): Region {
  if (setbacks.length !== plot.length) throw new Error('Each edge needs exactly one setback');
  if (!setbacks.every((s) => Number.isFinite(s) && s >= 0)) {
    throw new Error('Setbacks must be finite and not negative');
  }
  const edges = ringEdges(plot);
  return keepAway(
    [{ outer: plot, holes: [] }],
    edges.map((edge, i) => ({ edge, metres: setbacks[i] })),
    minFragmentM2,
    stepsPerCap,
  );
}
