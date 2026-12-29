// Every legal number in one place. Read from the Thai texts on 28 Dec 2026:
//   Plan  Bangkok Comprehensive Plan regulation 2556, zones พ.5 and ย.10 (cl. 17, 22, 36, 37)
//   BMA   Bangkok building control ordinance 2544 (cl. 50-55, 83-85)
//   MR 33 high-rise regulation, as amended by MR 50 (cl. 1-6)
//   MR 55 (cl. 41-50), with cl. 48 as replaced by MR 61
//   BMA 2530  ordinance for Ratchadaphisek Road south of Sukhumvit
import { legalRoadSetback } from '../geom/heightPlane.ts';
import type { FloorUse, Regime, RoadFront, RoadInfo, RuleId, Site, UseType, ZoneAt } from './types.ts';

/** Past `overM2` a use needs a road this wide, or a station within 500 m. */
export interface UseStep { overM2: number; roadM: number }
interface ZoneLimits { name: string; clause: number; farMax: number; osrMin: number; uses: Record<'office' | 'retail', readonly UseStep[]> }
const OFFICE: readonly UseStep[] = [{ overM2: 10_000, roadM: 12 }];
export const ZONES: Record<ZoneAt['limits'], ZoneLimits> = {
  P5: { name: 'พ.5', clause: 22, farMax: 10, osrMin: 0.03, uses: { office: OFFICE, retail: [{ overM2: 10_000, roadM: 16 }] } },
  Y10: { name: 'ย.10', clause: 17, farMax: 8, osrMin: 0.04, uses: { office: OFFICE, retail: [{ overM2: 5_000, roadM: 12 }, { overM2: 10_000, roadM: 16 }] } },
};
export const STATE_LAND = 'The zone map keeps this land for government use (cl. 33), so private homes, offices and shops are not allowed.';
export const zoneLimits = (site: Pick<Site, 'zone'>) => ZONES[site.zone.limits];

/** A hotel with more rooms than this needs such a road or a station, in both zones (cl. 17(8) and 22(8)). */
export const HOTEL_ROOMS_STEP = { overRooms: 80, roadM: 12 };
export const HOTEL_ROOM_SHARE = 0.65; // our assumption: the rest of a hotel floor is corridors, lifts and service rooms
export const roomsIn = (hotelM2: number, roomM2: number): number => Math.floor((hotelM2 * HOTEL_ROOM_SHARE) / roomM2 + 1e-9);

export const PLANTED_SHARE = 0.5;

export const HIGH_RISE_DECK_M = 23; // 23.00 m and up
export const EXTRA_LARGE_M2 = 10_000; // 10,000 m2 and up
export const HIGH_PERIMETER_M = 6;
export const FIRE_ROAD_M = 6;
export const HIGH_FRONTAGE_M = 12;
export const FIRE_ACCESS_M = 12;
export const RATCHADA_STRIP_M = 15;

export const REAR_PASSAGE_M = 2;
export const ROAD_FACE_SHARE = 1 / 8;
export const ROAD_FACE_MAX_M = 20;
export const BLANK_PARAPET_M = 1.8;
export const CORNER_LIMIT_M = 60;
export const STATION_M = 500;
export const HALF_PLATFORM_M = 100; // our assumption, for a station mapped only as a point
export const LIFT_OVERRUN_M = 4; // design assumption
export const M2_PER_CAR_BUILT = 30; // design assumption: stall plus aisle

const SOURCES: Record<Exclude<RuleId, 'FAR' | 'OSR' | 'PLANTED' | 'PLAN_USE_ROAD'>, string> = {
  ZONE: 'Plan 2556 land-use map, sheet 5',
  OPEN_MIN: 'BMA 2544 cl. 52(1)-(2); MR 33 cl. 6',
  ROAD_SETBACK: 'BMA 2544 cl. 50; MR 55 cl. 41',
  SIDE_OPENINGS: 'BMA 2544 cl. 54; MR 55 cl. 50',
  SIDE_BLANK: 'BMA 2544 cl. 55; MR 55 cl. 50',
  HEIGHT_2H: 'MR 55 cl. 44-46',
  MR33_TRIGGER: 'MR 33 cl. 1',
  MR33_PERIMETER: 'MR 33 cl. 4',
  MR33_FIRE_ROAD: 'MR 33 cl. 3',
  MR33_ROAD_WIDTH: 'MR 33 cl. 2',
  MR33_FRONTAGE: 'MR 33 cl. 2',
  MR33_FIRE_ACCESS: 'MR 33 cl. 2',
  WATER_SETBACK: 'MR 55 cl. 42',
  RATCHADA_STRIP: 'BMA ordinance 2530, Ratchadaphisek Road',
  BLOCK_SPACING: 'MR 55 cl. 48 (amended by MR 61)',
  REAR_PASSAGE: 'BMA 2544 cl. 52(7)',
  ROAD_FACE_LENGTH: 'BMA 2544 cl. 53',
  PARKING: 'BMA 2544 cl. 83-85; MR 7 cl. 3',
};
/** Where a rule comes from. The plan's rules sit in a different clause for each zone. */
export function sourceOf(id: RuleId, site: Pick<Site, 'zone'>): string {
  const cl = `Plan 2556 cl. ${zoneLimits(site).clause}`;
  switch (id) {
    case 'FAR': return `${cl}(1); MR 33 cl. 5`;
    case 'OSR': case 'PLANTED': return `${cl}(2)`;
    case 'PLAN_USE_ROAD': return `${cl}(8)-(10), 36, 37`;
    default: return SOURCES[id];
  }
}

/** MR 33 applies from a 23.00 m roof deck or 10,000 m2 in one building. Area on the plot is not pooled. */
export const regimeFor = (deckM: number, buildingGfaM2: number): Regime =>
  deckM >= HIGH_RISE_DECK_M - 1e-6 || buildingGfaM2 >= EXTRA_LARGE_M2 - 1e-6 ? 'high' : 'low';

/** Minimum open share of the land. Any housing at all brings the higher one, and cl. 5(112) counts short stays as housing. */
export const openLandShare = (use: UseType) => (use === 'condo' || use === 'mixed' || use === 'hotel' ? 0.3 : 0.1);

export function openSpaceNeeds(landM2: number, gfaM2: number, use: UseType, osrMin = ZONES.P5.osrMin) {
  const osrM2 = osrMin * gfaM2;
  const landShareM2 = openLandShare(use) * landM2;
  const requiredM2 = Math.max(osrM2, landShareM2);
  return {
    osrM2, landShareM2, requiredM2,
    binding: osrM2 > landShareM2 ? ('OSR' as const) : ('BUILDING_CONTROL' as const),
    plantedM2: PLANTED_SHARE * requiredM2,
  };
}

export function sideSetback(wall: 'openings' | 'blank', topM: number): number {
  if (wall === 'openings') return topM <= 9 ? 2 : 3;
  return topM <= 15 ? 1 : 2;
}

export const roadSetback = (regime: Regime, widthM: number): number =>
  regime === 'high' ? HIGH_PERIMETER_M : legalRoadSetback(widthM);

/** The 2530 ordinance keeps commercial and large buildings 15 m back from Ratchadaphisek Road south of Sukhumvit. */
export const onRatchada = (road: RoadInfo) => /^(Ratchadaphisek Road|ถนนรัชดาภิเษก)$/.test(road.name ?? '');

/** Gap between facing walls with openings, for two buildings on one plot. */
export function blockGap(topA: number, topB: number): number {
  const taller = [topA, topB].filter((t) => t > 9).length;
  return 4 + taller;
}

/** Road width MR 33 needs for this much floor area. */
export const highRoadWidth = (gfaM2: number) => (gfaM2 > 30_000 ? 18 : 10);

/** Floor area a high-regime scheme may reach on this frontage; 0 when it is not allowed at all. */
export function highRegimeGfaCap(front: RoadFront): number {
  if (front.lengthM < HIGH_FRONTAGE_M || front.road.rowWidthM < 10) return 0;
  return front.road.rowWidthM < 18 ? 30_000 : Infinity;
}

export type AreaByUse = Record<FloorUse, number>;

/** BMA cl. 84(2): 10 cars for the first 30 rooms, then one for every 5 up to 100 rooms, then one for every 10. */
export function hotelCars(rooms: number): number {
  if (!rooms) return 0;
  return 10 + Math.ceil(Math.max(0, Math.min(rooms, 100) - 30) / 5) + Math.ceil(Math.max(0, rooms - 100) / 10);
}

/** Cars for one building. Part cars round up within each use. */
export function carsRequired(
  areas: AreaByUse, topM: number, site: Pick<Site, 'condoUnitM2' | 'retailKind' | 'roomM2'>,
): number {
  const total = Object.values(areas).reduce((s, a) => s + a, 0);
  const units = site.condoUnitM2 >= 60 ? Math.floor(areas.residential / site.condoUnitM2) : 0;
  const per = (area: number, m2: number) => (area >= 300 ? Math.ceil(area / m2 - 1e-9) : 0);
  const byUse =
    units + hotelCars(roomsIn(areas.hotel, site.roomM2)) + per(areas.office, 60) + per(areas.retail, site.retailKind === 'department-store' ? 20 : 60);
  const large = total > 2000 || (topM >= 15 && total > 1000);
  return large ? Math.max(byUse, Math.ceil(total / 120 - 1e-9)) : byUse;
}
