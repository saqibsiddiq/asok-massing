// What the map around a plot adds to the rules: the plan zone it is in, and public water beside it.
import { toLocal } from '../geom/projection.ts';
import { distanceToChain, ringEdges } from '../geom/ring.ts';
import type { Frame, LngLat, Ring, Segment } from '../geom/types.ts';
import { insideRing, ringGap } from './measure.ts';
import type { WaterNear, ZoneAt, ZoneId } from './types.ts';

/** Our match to the printed zone map is good to about this much, so nearer plots are too close to call. */
export const ZONE_DOUBT_M = 40;

export interface ZoneProps { zone: 'P5' | 'state'; name: string | null }
export interface WaterProps { name: string | null; kind: WaterNear['kind']; widthM: number | null; guessed: boolean; setbackM: number }
interface ZoneFeature { properties: ZoneProps; geometry: { coordinates: number[][][] } }
interface WaterFeature {
  properties: WaterProps;
  geometry: { type: string; coordinates: unknown };
}
interface Area { zone: 'P5' | 'state'; name: string | null; ring: Ring; edges: Segment[] }
interface Water extends WaterNear { box: readonly [number, number, number, number] }

export interface Surroundings { zones: readonly Area[]; water: readonly Water[] }

const chain = (line: Ring): Segment[] => line.slice(1).map((b, i): Segment => [line[i], b]);

export function makeSurroundings(frame: Frame, zones: readonly ZoneFeature[], water: readonly WaterFeature[]): Surroundings {
  const local = (line: readonly (readonly number[])[]): Ring => line.map((c) => toLocal(frame, c as unknown as LngLat));
  return {
    zones: zones.map(({ properties: p, geometry }) => {
      const ring = local(geometry.coordinates[0]).slice(0, -1);
      return { ...p, ring, edges: ringEdges(ring) };
    }),
    water: water.map(({ properties: p, geometry: g }): Water => {
      const lines = (g.type === 'LineString' ? [g.coordinates] : g.coordinates) as number[][][];
      const points = lines.map(local);
      const all = points.flat();
      const [xs, ys] = [all.map((v) => v[0]), all.map((v) => v[1])];
      return {
        name: p.name, kind: p.kind, guessed: p.guessed, setbackM: p.setbackM,
        // A canal mapped as a line runs down the middle of the water; an outline is the bank itself.
        halfM: g.type === 'LineString' ? (p.widthM ?? 0) / 2 : 0,
        bank: points.flatMap(chain), box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
      };
    }),
  };
}

/**
 * The zone a plot is in. Anything not พ.5 or state land in the mapped area is ย.10. A plot across a border,
 * or too near one to call, is held to the stricter limits.
 */
export function zoneOf({ zones }: Surroundings, plot: Ring): ZoneAt {
  if (!zones.length) return { id: 'P5', limits: 'P5', sure: true, borderM: null, name: null };
  let borderM = Infinity;
  for (const z of zones) for (const p of plot) borderM = Math.min(borderM, distanceToChain(p, z.edges));
  // Corners on both sides mean the border runs through the plot, however far each corner is from it.
  const at = plot.map((p) => zones.find((z) => insideRing(p, z.ring)));
  const across = at.some((z) => z !== at[0]);
  if (across) borderM = 0;
  const most = at.toSorted((a, b) => at.filter((z) => z === b).length - at.filter((z) => z === a).length)[0];
  const id: ZoneId = most?.zone ?? 'Y10';
  const sure = borderM >= ZONE_DOUBT_M;
  return { id, limits: id === 'P5' && sure ? 'P5' : 'Y10', sure, borderM, name: most?.name ?? null };
}

/** Water near enough for its setback to reach the plot. */
export function waterNear({ water }: Surroundings, plot: Ring): WaterNear[] {
  const [xs, ys] = [plot.map((p) => p[0]), plot.map((p) => p[1])];
  const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  return water.flatMap(({ box, ...w }) => {
    const reach = w.halfM + w.setbackM;
    if (box[0] > x1 + reach || box[2] < x0 - reach || box[1] > y1 + reach || box[3] < y0 - reach) return [];
    const bank = w.bank.filter((s) => ringGap(plot, s as Ring) < reach);
    return bank.length ? [{ ...w, bank }] : [];
  });
}
