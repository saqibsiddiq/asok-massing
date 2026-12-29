// How wide each road is drawn, and the paint on it. For looking at only: the rules use the widths in the panel.
import { toLocal } from '../geom/projection.ts';
import type { Frame, LngLat, Vec2 } from '../geom/types.ts';
import type { RoadProps } from '../render/siteData.ts';

const BY_TYPE: Record<string, number> = { motorway: 11, trunk: 11, primary: 10, secondary: 8, tertiary: 7, motorway_link: 6, primary_link: 5.5, residential: 5.5, unclassified: 5.5, living_street: 4.5, service: 4, pedestrian: 4 };
const LANE_M = 3.2;
const PAVEMENT: Record<string, number> = { primary: 3.2, secondary: 2.6, tertiary: 2.2, residential: 1.1, unclassified: 1.1, pedestrian: 0.3 };

export type RoadKind = Pick<RoadProps, 'highway' | 'lanes' | 'widthM'>;
export const lanesOf = (p: RoadKind): number => p.lanes ?? (p.highway === 'primary' ? 3 : /motorway$|secondary|tertiary|residential/.test(p.highway) ? 2 : 1);
export const drivenM = (p: RoadKind): number => Math.max(3, p.widthM ?? (p.lanes ? p.lanes * LANE_M : BY_TYPE[p.highway] ?? 4.5));
export const pavementM = (p: RoadKind): number => PAVEMENT[p.highway] ?? 0.4;

export interface Way { props: RoadProps; line: readonly Vec2[] }
export const waysOf = (frame: Frame, features: readonly { properties: RoadProps; geometry: { coordinates: number[][] } }[]): Way[] =>
  features.map((f) => ({ props: f.properties, line: f.geometry.coordinates.map((c) => toLocal(frame, c as unknown as LngLat)) }));

/** Points along a line at an even distance, with the way it runs there. */
export function along(line: readonly Vec2[], everyM: number, from = everyM / 2): { at: Vec2; dir: Vec2 }[] {
  const out: { at: Vec2; dir: Vec2 }[] = [];
  let next = from;
  let done = 0;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!long) continue;
    const dir: Vec2 = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
    for (; next <= done + long; next += everyM) out.push({ at: [a[0] + dir[0] * (next - done), a[1] + dir[1] * (next - done)], dir });
    done += long;
  }
  return out;
}
