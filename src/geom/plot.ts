import { toLocal } from './projection.ts';
import { findRingProblem, normaliseCcw, signedArea, snapRing } from './ring.ts';
import type { Frame, LngLat, Ring, RingProblem } from './types.ts';

/** What the bundled roads and buildings cover: west, south, east, north. Matches scripts/build-site-data.mjs. */
export const MAPPED_AREA = [100.55, 13.7285, 100.572, 13.7475] as const;
/** Our own limit, about 31 rai. Far beyond one project, where a single tower or 36 blocks stop making sense. */
export const MAX_PLOT_M2 = 50_000;

export const isMapped = ([lng, lat]: LngLat) =>
  lng >= MAPPED_AREA[0] && lat >= MAPPED_AREA[1] && lng <= MAPPED_AREA[2] && lat <= MAPPED_AREA[3];

export type PreparedPlot<T> =
  | { ok: true; ring: Ring; edgeData: readonly T[] }
  | { ok: false; problem: RingProblem };

/** Map vertices to a valid counter-clockwise ring on the 1 mm grid. `edgeData[i]` is edge i to i+1. */
export function preparePlot<T>(
  frame: Frame,
  vertices: readonly LngLat[],
  edgeData: readonly T[],
): PreparedPlot<T> {
  const ring = snapRing(vertices.map((v) => toLocal(frame, v)));
  const problem = !vertices.every(isMapped) ? 'OUTSIDE_AREA'
    : findRingProblem(ring) ?? (Math.abs(signedArea(ring)) > MAX_PLOT_M2 ? 'TOO_LARGE' : null);
  return problem ? { ok: false, problem } : { ok: true, ...normaliseCcw(ring, edgeData) };
}
