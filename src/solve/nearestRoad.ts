import { toLocal } from '../geom/projection.ts';
import { distanceToSegment } from '../geom/ring.ts';
import type { Frame, LngLat, Segment, Vec2 } from '../geom/types.ts';
import type { RoadInfo } from '../rules/types.ts';

/**
 * Right-of-way guesses by OSM road type. OSM has a width for almost none of these roads, so every value
 * is marked as an estimate until the user confirms it.
 */
const TYPICAL_WIDTH_M: Record<string, number> = {
  primary: 30, secondary: 20, tertiary: 12, unclassified: 8, residential: 8, living_street: 8, service: 6, primary_link: 8,
};
const MAX_ANGLE_COS = Math.cos(Math.PI / 6);
const PAVEMENT_M = 6; // slack between the mapped centreline and the plot
const DUAL_CARRIAGEWAY_M = 8; // wide roads are mapped as two lines, one per direction

export interface MappedRoad { segment: Segment; name: string | null; widthM: number; service: boolean; private: boolean }
export type RoadIndex = readonly MappedRoad[];

interface RoadFeature {
  properties: { name: string | null; highway: string; elevated: boolean; tunnel: boolean; private?: boolean };
  geometry: { coordinates: number[][] };
}

export function indexRoads(frame: Frame, features: readonly RoadFeature[]): RoadIndex {
  return features.flatMap(({ properties: p, geometry }) => {
    const widthM = TYPICAL_WIDTH_M[p.highway];
    if (!widthM || p.elevated || p.tunnel) return [];
    const line = geometry.coordinates.map((c): Vec2 => toLocal(frame, c as unknown as LngLat));
    return line.slice(1).map((b, i): MappedRoad => ({ segment: [line[i], b], name: p.name, widthM, service: p.highway === 'service', private: !!p.private }));
  });
}

export interface Search { anyDistance?: boolean; privateToo?: boolean }
/**
 * The public road running along an edge, if one does. `anyDistance` finds the closest within 60 m instead.
 * Driveways and car park lanes are no public road, so they only count when `privateToo` is asked for.
 */
export function roadAlong(roads: RoadIndex, [a, b]: Segment, { anyDistance = false, privateToo = false }: Search = {}): RoadInfo | null {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const middle: Vec2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let best: { road: MappedRoad; gap: number } | null = null;
  for (const road of roads) {
    if (road.private && !privateToo) continue;
    const [p, q] = road.segment;
    const span = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const cos = Math.abs((b[0] - a[0]) * (q[0] - p[0]) + (b[1] - a[1]) * (q[1] - p[1])) / (length * span);
    if (!(cos >= MAX_ANGLE_COS)) continue; // also skips zero-length pieces
    const gap = distanceToSegment(middle, road.segment) - road.widthM / 2;
    if (!best || gap < best.gap) best = { road, gap };
  }
  if (!best) return null;
  const reach = PAVEMENT_M + (best.road.widthM >= 20 ? DUAL_CARRIAGEWAY_M : 0);
  if (best.gap > (anyDistance ? 60 : reach)) return null;
  return roadInfo(best.road);
}

export const PRIVATE_LANE = 'Private lane';
export const roadInfo = ({ name, widthM, private: own }: MappedRoad): RoadInfo =>
  ({ name: own ? PRIVATE_LANE : name, rowWidthM: widthM, widthSource: 'estimate', continuity: 'unverified' });

export const UNKNOWN_ROAD: RoadInfo = { name: null, rowWidthM: 8, widthSource: 'estimate', continuity: 'unverified' };
