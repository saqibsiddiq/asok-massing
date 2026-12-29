import { regionArea } from '../geom/boolean.ts';
import { checkDesign, useCap } from '../rules/checks.ts';
import { carsRequired, M2_PER_CAR_BUILT } from '../rules/limits.ts';
import type { AreaByUse } from '../rules/limits.ts';
import type {
  Building, Check, Floor, FloorUse, GroundPlan, Metrics, Proposal, Regime, RuleId, Site, UseType,
} from '../rules/types.ts';

export type StopReason =
  | 'YOUR_GARDEN' | 'BUDGET' | 'FAR' | 'HEIGHT_PLANE' | 'MIN_PLATE' | 'ROAD_GFA_CAP' | 'PLAN_USE_10000' | 'BUILDING_10000' | 'DECK_23M' | 'OPEN_SPACE';

export type DesignId = 'A' | 'B' | 'C';
export const DESIGN_IDS: readonly DesignId[] = ['A', 'B', 'C'];

export interface Design {
  id: DesignId;
  variant: string;
  regime: Regime;
  buildings: readonly Building[];
  ground: GroundPlan;
  metrics: Metrics;
  usableM2: number; // floor area without parking and lobbies
  checks: readonly Check[];
  stoppedBy: StopReason;
  note: string | null;
  openWish: number; // share of the land it was asked to leave open, 0 for no more than the law needs
}

export type DesignResult = { ok: true; design: Design } | { ok: false; reason: string; failed: readonly RuleId[] };

export const GROUND_M = 4.5; // also every floor of shops
/** Floors of shops wanted below the homes. */
export const shopFloors = (site: Site): number => (site.use === 'mixed' ? site.shopFloors ?? 1 : 1);
/** Floors that come first, before parking, and the use that fills the rest. */
const PROGRAMME: Record<UseType, { tower: readonly FloorUse[]; low: readonly FloorUse[]; tall: FloorUse; short: FloorUse }> = {
  condo: { tower: ['lobby'], low: ['lobby'], tall: 'residential', short: 'residential' },
  office: { tower: ['lobby'], low: ['lobby'], tall: 'office', short: 'office' },
  retail: { tower: ['retail', 'retail'], low: ['retail'], tall: 'office', short: 'retail' }, // shops below, offices above
  mixed: { tower: ['retail'], low: ['retail'], tall: 'residential', short: 'residential' }, // shops below, homes above
  hotel: { tower: ['lobby'], low: ['lobby'], tall: 'hotel', short: 'hotel' },
};

/** Gives each floor a use, with the fewest parking floors that hold the cars. Null when none does. */
export function assignUses(site: Site, floorM2: readonly number[], topM: number, shape: 'tower' | 'low'): FloorUse[] | null {
  const programme = PROGRAMME[site.use];
  const wanted = site.use === 'mixed' ? Array<FloorUse>(shopFloors(site)).fill('retail') : programme[shape];
  const lead = wanted.slice(0, floorM2.length);
  const main = shape === 'tower' ? programme.tall : programme.short;
  const floorUse = (i: number, parking: number): FloorUse =>
    (i < lead.length ? lead[i] : i < lead.length + parking ? 'parking' : main);
  for (let parking = 0; parking <= floorM2.length - lead.length; parking++) {
    const areas: AreaByUse = { parking: 0, lobby: 0, retail: 0, office: 0, residential: 0, hotel: 0 };
    for (let i = 0; i < floorM2.length; i++) areas[floorUse(i, parking)] += floorM2[i];
    if (Math.floor(areas.parking / M2_PER_CAR_BUILT) >= carsRequired(areas, topM, site)) {
      const uses = floorM2.map((_, i) => floorUse(i, parking));
      return uses.includes(main) ? uses : null;
    }
  }
  return null;
}

/**
 * On smaller roads the plan limits offices and shops, parking included. `make` gets the most floor area to try.
 * Homes above shops do not count, but their parking does, so for those the largest size that passes is looked for.
 */
export function withinPlanUse(site: Site, build: (planCap: number) => DesignResult): DesignResult {
  /** The budget is one more limit on floor space. */
  const make = (planCap: number): DesignResult => {
    const r = build(Math.min(planCap, site.floorCapM2));
    return r.ok && r.design.stoppedBy === 'PLAN_USE_10000' && site.floorCapM2 <= planCap ? { ok: true, design: { ...r.design, stoppedBy: 'BUDGET' } } : r;
  };
  const caps = (uses: readonly ('office' | 'retail' | 'hotel')[]) => Math.min(Infinity, ...uses.map((use) => useCap(site, use) - 1));
  if (site.use !== 'mixed' && site.use !== 'hotel') return make(caps(site.use === 'condo' ? [] : site.use === 'office' ? ['office'] : ['retail', 'office']));
  const counted = caps([site.use === 'hotel' ? 'hotel' : 'retail']); // the part of the building the plan limits
  let best = make(Infinity);
  if (counted === Infinity) return best;
  // A floor of shops and up to two of parking cover at most twice the land between them, so small plots stay within the limit.
  if (site.use === 'mixed' && site.landM2 * 2 * shopFloors(site) <= counted && best.ok) return best;
  for (const times of [3, 2.6, 2.3, 2, 1.8, 1.6, 1.3, 1]) {
    if (best.ok && best.design.metrics.gfaM2 >= counted * times) break; // nothing smaller can beat it
    const r = make(counted * times);
    if (r.ok && (!best.ok || r.design.metrics.gfaM2 > best.design.metrics.gfaM2)) best = r;
  }
  return best;
}

export const floorsOf = (levels: readonly Omit<Floor, 'use' | 'index'>[], uses: readonly FloorUse[]): Floor[] =>
  levels.map((level, index) => ({ ...level, index, use: uses[index] }));

export const byArea = (floors: readonly { plate: Floor['plate'] }[]): number[] => {
  const known = new Map<Floor['plate'], number>();
  return floors.map(({ plate }) => {
    let a = known.get(plate);
    if (a === undefined) known.set(plate, (a = regionArea(plate)));
    return a;
  });
};

/** Runs every check. A design is only offered when none of them fails. */
export function verify(
  site: Site, proposal: Proposal, about: Pick<Design, 'id' | 'variant' | 'stoppedBy' | 'note'>,
): DesignResult {
  const { metrics, checks } = checkDesign(site, proposal, true);
  const failed = checks.filter((c) => c.status === 'fail').map((c) => c.id);
  if (failed.length) return { ok: false, reason: 'No layout we tried passes every rule on this plot.', failed };
  const usableM2 = proposal.buildings.reduce((sum, b) => {
    const areas = byArea(b.floors);
    return sum + b.floors.reduce((s, f, i) => (f.use === 'parking' || f.use === 'lobby' ? s : s + areas[i]), 0);
  }, 0);
  return { ok: true, design: { ...about, ...proposal, metrics, checks, usableM2, openWish: site.openShare ?? 0 } };
}
