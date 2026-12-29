import { ringEdges, signedArea } from '../geom/ring.ts';
import { toLocal } from '../geom/projection.ts';
import type { Frame, LngLat, Ring, Vec2 } from '../geom/types.ts';
import { HALF_PLATFORM_M } from './limits.ts';
import { ringGap } from './measure.ts';
import type { EdgeKind, RoadFront, Site, StationReach } from './types.ts';

/** Groups road edges that touch and share a name and width into one frontage. */
export function roadFronts(ring: Ring, kinds: readonly EdgeKind[]): RoadFront[] {
  const n = ring.length;
  const edges = ringEdges(ring);
  const same = (i: number, j: number) => {
    const [a, b] = [kinds[i], kinds[j]];
    return a.kind === 'road' && b.kind === 'road' &&
      a.road.name === b.road.name && a.road.rowWidthM === b.road.rowWidthM;
  };
  const start = kinds.findIndex((_, i) => !same((i + n - 1) % n, i)); // do not split a run at the seam
  const groups: number[][] = [];
  for (let k = 0; k < n; k++) {
    const i = (Math.max(start, 0) + k) % n;
    if (kinds[i].kind !== 'road') continue;
    const last = groups.at(-1);
    if (last && last.at(-1) === (i + n - 1) % n && same(last.at(-1)!, i)) last.push(i);
    else groups.push([i]);
  }
  return groups.map((g) => {
    const roads = g.map((i) => (kinds[i] as Extract<EdgeKind, { kind: 'road' }>).road);
    const chain = g.map((i) => edges[i]);
    return {
      edges: g, chain,
      road: { // the least certain edge speaks for the whole frontage
        ...roads[0],
        widthSource: roads.find((r) => r.widthSource === 'estimate')?.widthSource ?? roads[0].widthSource,
        continuity: roads.find((r) => r.continuity === 'unverified')?.continuity ?? 'user-confirmed',
      },
      lengthM: chain.reduce((s, [a, b]) => s + Math.hypot(b[0] - a[0], b[1] - a[1]), 0),
    };
  });
}

export type SiteOptions = Pick<
  Site, 'use' | 'retailKind' | 'condoUnitM2' | 'subdividedFromLarger' | 'station' | 'zone' | 'water' | 'roomM2' | 'floorCapM2'
> & { governingEdge: number; deedM2?: number };

/** Null when the governing edge is not a road: no road, no envelope. */
export function makeSite(ring: Ring, kinds: readonly EdgeKind[], options: SiteOptions): Site | null {
  if (kinds.length !== ring.length) throw new Error('Each edge needs exactly one kind');
  const { governingEdge, deedM2 = 0, ...rest } = options;
  const fronts = roadFronts(ring, kinds);
  const governing = fronts.find((f) => f.edges.includes(governingEdge));
  if (!governing) return null;
  const drawnM2 = signedArea(ring); // the smaller area gives the stricter limits
  return { ring, edges: ringEdges(ring), kinds, landM2: deedM2 ? Math.min(drawnM2, deedM2) : drawnM2, openFromM2: Math.max(drawnM2, deedM2), fronts, governing, ...rest };
}

interface StationGeometry { geometry: { type: string; coordinates: unknown } }

/**
 * Straight-line distance from the plot to the nearest platform. The plan measures from the platform's
 * edge, so a station mapped only as a point may be nearer than it looks by up to half a platform.
 */
export function stationReach(
  frame: Frame, plot: Ring, stations: readonly StationGeometry[],
): StationReach | null {
  if (!stations.length) return null;
  let surelyM = Infinity;
  let maybeM = Infinity;
  for (const { geometry: g } of stations) {
    const isPoint = g.type === 'Point';
    if (!isPoint && g.type !== 'Polygon') throw new Error(`Unexpected station geometry: ${g.type}`);
    const line = (isPoint ? [g.coordinates] : (g.coordinates as LngLat[][])[0]) as LngLat[];
    const d = ringGap(plot, line.map((p): Vec2 => toLocal(frame, p)));
    surelyM = Math.min(surelyM, d);
    maybeM = Math.min(maybeM, isPoint ? Math.max(0, d - HALF_PLATFORM_M) : d);
  }
  return { surelyM, maybeM };
}
