// A quick look at somebody else's drawings: a few numbers off the plans, held against the same limits as our own designs.
import type { FloorUse, Site, UseType } from './types.ts';
import { heightFronts } from './checks.ts';
import {
  carsRequired, HIGH_FRONTAGE_M, HIGH_PERIMETER_M, highRoadWidth, M2_PER_CAR_BUILT, onRatchada, openLandShare, openSpaceNeeds, RATCHADA_STRIP_M, regimeFor, roadSetback, sideSetback, zoneLimits,
} from './limits.ts';

export interface PlanNumbers { floorM2: number; buildings: number; heightM: number; roadGapM: number; sideGapM: number; openM2: number; plantedM2: number; cars: number }
export interface PlanLine { name: string; has: number; limit: number; most: boolean; unit: ' m²' | ' m' | ''; ok: boolean | null } // null: it depends on something not asked for

const MAIN: Record<UseType, FloorUse> = { condo: 'residential', mixed: 'residential', office: 'office', retail: 'retail', hotel: 'hotel' };

/** One line for each rule the given numbers can answer. Anything left empty is skipped. */
export function checkPlan(site: Site, p: Partial<PlanNumbers>): PlanLine[] {
  const lines: PlanLine[] = [];
  const add = (name: string, has: number | undefined, limit: number, unit: PlanLine['unit'], most = false) => {
    if (has !== undefined) lines.push({ name, has, limit, most, unit, ok: most ? has <= limit + 1e-6 : has >= limit - 1e-6 });
  };
  const { floorM2, heightM } = p;
  const limits = zoneLimits(site);
  const high = regimeFor(heightM ?? 0, (floorM2 ?? 0) / Math.max(1, p.buildings ?? 1)) === 'high'; // the size limit is for each building
  add('Floor space', floorM2, limits.farMax * site.landM2, ' m²', true);
  if (p.roadGapM !== undefined) {
    const gapM = p.roadGapM;
    const fronts = heightFronts(site, [{ outer: site.ring, holes: [] }]);
    const allowed = fronts.map((f) => 2 * (f.road.rowWidthM + gapM));
    add('Height of a front that goes straight up', heightM, Math.min(...allowed), ' m', true);
    const line = lines.at(-1);
    if (line?.ok === false && heightM! <= Math.max(...allowed)) line.ok = null; // fine if the narrower road is further away
  }
  add('Gap to the road', p.roadGapM, Math.max(...site.fronts.map((f) => (onRatchada(f.road) ? RATCHADA_STRIP_M : roadSetback(high ? 'high' : 'low', f.road.rowWidthM)))), ' m');
  const walls = site.kinds.flatMap((k) => (k.kind === 'neighbour' ? [k.wall] : []));
  if (walls.length && (high || heightM !== undefined)) {
    add('Gap to the neighbours', p.sideGapM, high ? HIGH_PERIMETER_M : Math.max(...walls.map((w) => sideSetback(w, heightM!))), ' m');
  }
  const open = openSpaceNeeds(site.openFromM2, floorM2 ?? 0, site.use, limits.osrMin);
  add('Open land', p.openM2, floorM2 === undefined ? openLandShare(site.use) * site.openFromM2 : open.requiredM2, ' m²');
  add('Planted land', p.plantedM2, open.plantedM2, ' m²');
  if (high) {
    const need = highRoadWidth(floorM2 ?? 0);
    add('Road width for a tall or large building', Math.max(...site.fronts.map((f) => f.road.rowWidthM)), need, ' m');
    add('Road frontage', Math.max(...site.fronts.map((f) => f.lengthM)), HIGH_FRONTAGE_M, ' m');
  }
  if (p.cars !== undefined && floorM2 !== undefined) {
    const areas = { residential: 0, office: 0, retail: 0, hotel: 0, lobby: 0, parking: 0, [MAIN[site.use]]: Math.max(0, floorM2 - p.cars * M2_PER_CAR_BUILT) };
    add('Parking spaces', p.cars, carsRequired(areas, heightM ?? 0, site), '');
  }
  return lines;
}
