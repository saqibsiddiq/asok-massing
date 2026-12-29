import { subtract } from '../geom/boolean.ts';
import { distanceToChain } from '../geom/ring.ts';
import type { Region, Segment } from '../geom/types.ts';
import * as L from './limits.ts';
import {
  accessFits, alongRing, direction, extentAlong, gapToChain, loopFits, outsideArea, passageFits, regionGap, roadFace, widest,
} from './measure.ts';
import { measure } from './metrics.ts';
import type { BuildingFacts, Facts } from './metrics.ts';
import type { Check, CheckStatus, Metrics, Proposal, RoadFront, RuleId, Site } from './types.ts';

const EPS = 1e-6; // floating-point noise only; geometry already errs on the safe side
const atLeast = (value: number, limit: number) => value >= limit - EPS;

type Result = Pick<Check, 'status'> & Partial<Pick<Check, 'required' | 'provided' | 'unit' | 'basis' | 'note'>>;
type Rule = (site: Site, plan: Proposal, facts: Facts, quick: boolean) => Result;

const NOT_APPLICABLE: Result = { status: 'not-applicable' };
const okIf = (ok: boolean): CheckStatus => (ok ? 'pass' : 'fail');

/** A pass that rests on something nobody has confirmed is not yet a pass. */
function unless(result: Result, doubts: readonly (string | false)[]): Result {
  const open = doubts.filter((d): d is string => d !== false);
  if (result.status !== 'pass' || !open.length) return result;
  return { ...result, status: 'needs-verification', note: open.join(' ') };
}
const widthDoubt = (f: RoadFront) => f.road.widthSource === 'estimate' && 'Road width is an estimate.';
const continuityDoubt = (f: RoadFront) =>
  f.road.continuity === 'unverified' && 'Confirm the road keeps its width to the next public road.';
const parentPlotDoubt = (site: Site) =>
  site.subdividedFromLarger && 'The limit is shared with the rest of the original plot.';

interface Distance { required: number; provided: number }
/** The entry with the least room to spare. */
const tightest = <T extends Distance>(all: readonly T[]): T =>
  all.reduce((a, b) => (b.provided - b.required < a.provided - a.required ? b : a));

/** Distances from a building to single edges; 0 if any of it is outside the plot. */
function gapsToEdges(site: Site, region: Region, edges: readonly Segment[]): number[] {
  const outside = outsideArea(region, site.ring) > 0.01;
  return edges.map((edge) => (outside ? 0 : gapToChain(region, [edge])));
}

/** The frontage most likely to satisfy a width and length test. */
function bestFront(site: Site, widthM: number, lengthM: number): RoadFront {
  return site.fronts.find((f) => f.road.rowWidthM >= widthM && f.lengthM >= lengthM) ??
    site.fronts.reduce((a, b) => (b.road.rowWidthM > a.road.rowWidthM ? b : a));
}

/** The city plan counts hotel rooms, so this turns them into the floor space that holds them. */
const hotelStep = (site: Site): L.UseStep => ({ overM2: (L.HOTEL_ROOMS_STEP.overRooms * site.roomM2) / L.HOTEL_ROOM_SHARE, roadM: L.HOTEL_ROOMS_STEP.roadM });

/** Floor area a use may reach here under the plan. A maybe is reported as needs-verification by the check. */
export function useCap(site: Site, use: 'office' | 'retail' | 'hotel'): number {
  if (site.station !== null && site.station.maybeM <= L.STATION_M) return Infinity;
  const stopped = (use === 'hotel' ? [hotelStep(site)] : L.zoneLimits(site).uses[use]).find(({ roadM }) => {
    const front = bestFront(site, roadM, roadM);
    return !atLeast(front.road.rowWidthM, roadM) || !atLeast(front.lengthM, roadM);
  });
  return stopped ? stopped.overM2 : Infinity;
}

/** Lift machinery stands above the deck, so some part of the roof needs room for it under the plane. */
function liftDoubt(site: Site, { building: b, footprint }: BuildingFacts): string | false {
  // With two roads the most room can be partway along an edge, where their planes cross, so corners are not enough.
  const roof = b.floors.at(-1)!.plate.flatMap((p) => alongRing(p.outer, 1));
  const fronts = heightFronts(site, footprint);
  const room = Math.max(...roof.map((p) => Math.min(...fronts.map((f) =>
    2 * (f.road.rowWidthM + distanceToChain(p, f.chain))))));
  return room < b.deckM + L.LIFT_OVERRUN_M && 'A lift overrun may not fit under the height limit.';
}

function sideRule(wall: 'openings' | 'blank'): Rule {
  return (site, plan, { buildings }) => {
    const sides = site.kinds.flatMap((k, i) => (k.kind === 'neighbour' && k.wall === wall ? [i] : []));
    if (plan.regime === 'high' || !sides.length) return NOT_APPLICABLE;
    const all = buildings.flatMap(({ building: b, footprint }) =>
      gapsToEdges(site, footprint, sides.map((i) => site.edges[i])).map((provided) => ({
        building: b, required: L.sideSetback(wall, b.topM), provided,
      })));
    const worst = tightest(all);
    const result: Result = {
      status: okIf(atLeast(worst.provided, worst.required)),
      required: worst.required, provided: worst.provided, unit: 'm',
      // MR 55 cl. 50 may bar blank walls over 15 m this close; BMA cl. 55 allows them at 2 m.
      basis: wall === 'blank' && worst.building.topM > 15 ? 'call' : 'law',
    };
    if (result.status === 'pass' && wall === 'blank') {
      const low = all.find(({ building: b, provided }) =>
        !atLeast(provided, L.sideSetback('openings', b.topM)) && !atLeast(b.topM - b.deckM, L.BLANK_PARAPET_M));
      if (low) {
        return {
          status: 'fail', required: L.BLANK_PARAPET_M, provided: low.building.topM - low.building.deckM, unit: 'm',
          note: 'A blank wall this close needs a solid 1.8 m parapet above the roof deck.',
        };
      }
    }
    return unless(result, [
      buildings.some((b) => b.building.topM >= L.HIGH_RISE_DECK_M) &&
        'The side distances are written for buildings under 23 m.',
    ]);
  };
}

/** Planes a building has to stay under. Cl. 45-46 let the wider road stand in for the others. */
export function heightFronts(site: Site, footprint: Region): readonly RoadFront[] {
  const { governing, fronts } = site;
  const others = fronts.filter((f) => f !== governing);
  if (!others.length) return [governing];
  const along = direction(governing.chain[0]);
  const lengthOn = (f: RoadFront) => {
    const [lo, hi] = extentAlong(footprint, direction(f.chain[0]));
    return hi - lo;
  };
  const covered = others.every((f) => {
    if (f.road.rowWidthM >= governing.road.rowWidthM) return false; // cl. 45-46 are for unequal roads
    const other = direction(f.chain[0]);
    const parallel = Math.abs(along[0] * other[0] + along[1] * other[1]) > Math.cos(Math.PI / 6);
    return parallel
      // To the far end of the other road, as it may bend away.
      ? Math.max(...f.chain.flat().map((p) => distanceToChain(p, governing.chain))) <= L.CORNER_LIMIT_M &&
        lengthOn(governing) <= L.CORNER_LIMIT_M
      : lengthOn(f) <= L.CORNER_LIMIT_M;
  });
  return covered ? [governing] : fronts;
}

function spacing(a: BuildingFacts, b: BuildingFacts): Distance {
  return {
    required: L.blockGap(a.building.topM, b.building.topM), provided: regionGap(a.footprint, b.footprint),
  };
}

const isHighRise = ({ building, gfaM2 }: BuildingFacts) =>
  L.regimeFor(building.deckM, gfaM2) === 'high';

const RULES: Record<RuleId, Rule> = {
  // Traced from the official map, so the note says how near the border is.
  ZONE: ({ zone: z }) => {
    if (z.borderM === null) return NOT_APPLICABLE;
    const { name } = L.ZONES[z.limits];
    if (z.id === 'state' && z.sure) {
      return { status: 'fail', note: L.STATE_LAND };
    }
    if (!z.sure) {
      return { status: 'needs-verification', note: `Too close to a zone border to be sure, so the stricter ${name} limits are used. Ask the city planning office.` };
    }
    return { status: 'pass', note: `Zone ${name}, about ${Math.round(z.borderM / 10) * 10} m from its border.` };
  },

  FAR: (site, _, { metrics: m }) => unless({
    status: okIf(m.far <= L.zoneLimits(site).farMax + EPS), required: L.zoneLimits(site).farMax, provided: m.far, unit: ':1',
  }, [parentPlotDoubt(site)]),

  OSR: (site, _, { metrics: m }) => {
    const required = L.zoneLimits(site).osrMin * m.gfaM2;
    return unless({
      status: okIf(atLeast(m.openProvidedM2, required)), required, provided: m.openProvidedM2, unit: 'm2',
    }, [parentPlotDoubt(site)]);
  },

  OPEN_MIN: (site, _, { metrics: m }) => {
    const required = L.openLandShare(site.use) * site.openFromM2;
    return { status: okIf(atLeast(m.openProvidedM2, required)), required, provided: m.openProvidedM2, unit: 'm2' };
  },

  // The law says half of "the open space"; we read that as the space required, not all space left over.
  PLANTED: (_, __, { metrics: m }) => ({
    status: okIf(atLeast(m.plantedProvidedM2, m.plantedRequiredM2)),
    required: m.plantedRequiredM2, provided: m.plantedProvidedM2, unit: 'm2', basis: 'call',
  }),

  ROAD_SETBACK: (site, _, { buildings }) => {
    const all = site.fronts.flatMap((front) => buildings.flatMap(({ footprint }) =>
      gapsToEdges(site, footprint, front.chain).map((provided) => ({
        front, required: L.roadSetback('low', front.road.rowWidthM), provided,
      }))));
    const { required, provided } = tightest(all);
    return unless({ status: okIf(atLeast(provided, required)), required, provided, unit: 'm' },
      [site.fronts.map(widthDoubt).find(Boolean) ?? false]);
  },

  SIDE_OPENINGS: sideRule('openings'),
  SIDE_BLANK: sideRule('blank'),

  HEIGHT_2H: (site, _, { buildings }) => {
    const all = buildings.flatMap(({ building: b, footprint }) => {
      const fronts = heightFronts(site, footprint);
      const upstand = b.topM - b.deckM;
      const highest = new Map<Region, number>(); // one test per distinct plate, at its highest floor
      for (const f of b.floors) {
        highest.set(f.plate, Math.max(highest.get(f.plate) ?? 0, f.z0 + f.heightM + upstand));
      }
      return [...highest].flatMap(([plate, top]) => fronts.map((front) => {
        const allowed = 2 * (front.road.rowWidthM + gapToChain(plate, front.chain));
        return { front, allowed, top, required: top, provided: allowed };
      }));
    });
    const worst = tightest(all);
    return unless({
      status: okIf(atLeast(worst.allowed, worst.top)), required: worst.allowed, provided: worst.top, unit: 'm',
    }, [widthDoubt(worst.front), buildings.map((b) => liftDoubt(site, b)).find(Boolean) ?? false]);
  },

  MR33_TRIGGER: (_, plan, { buildings }) => {
    if (plan.regime === 'high') return NOT_APPLICABLE; // already designed to the stricter rules
    const over = buildings.find(isHighRise);
    const shown = over ?? buildings.reduce((a, b) => (b.building.deckM > a.building.deckM ? b : a));
    const byArea = over !== undefined && over.building.deckM < L.HIGH_RISE_DECK_M;
    return byArea
      ? { status: 'fail', required: L.EXTRA_LARGE_M2, provided: shown.gfaM2, unit: 'm2' }
      : { status: okIf(!over), required: L.HIGH_RISE_DECK_M, provided: shown.building.deckM, unit: 'm' };
  },

  MR33_PERIMETER: (site, plan, { buildings }) => {
    if (plan.regime === 'low') return NOT_APPLICABLE;
    const parts = [...buildings.map((b) => b.footprint), plan.ground.basement].filter((r) => r.length);
    const provided = Math.min(...parts.flatMap((r) => gapsToEdges(site, r, site.edges)));
    return { status: okIf(atLeast(provided, L.HIGH_PERIMETER_M)), required: L.HIGH_PERIMETER_M, provided, unit: 'm' };
  },

  MR33_FIRE_ROAD: (_, plan, { buildings, covered }, quick) => {
    if (plan.regime === 'low') return NOT_APPLICABLE;
    const free = subtract(plan.ground.fireRoad, [...covered, ...plan.ground.planted]);
    const footprints = buildings.map((b) => b.footprint);
    const fits = (w: number) => loopFits(free, footprints, w);
    const ok = fits(L.FIRE_ROAD_M);
    return {
      status: okIf(ok), required: L.FIRE_ROAD_M,
      provided: ok ? L.FIRE_ROAD_M : quick ? null : widest(fits, L.FIRE_ROAD_M), unit: 'm',
      note: ok ? null : 'The road has to run all the way round the building.',
    };
  },

  MR33_ROAD_WIDTH: (site, plan, { metrics: m }) => {
    if (plan.regime === 'low') return NOT_APPLICABLE;
    const required = L.highRoadWidth(m.gfaM2);
    const front = bestFront(site, required, L.HIGH_FRONTAGE_M);
    return unless({
      status: okIf(atLeast(front.road.rowWidthM, required)), required, provided: front.road.rowWidthM, unit: 'm',
    }, [widthDoubt(front), continuityDoubt(front)]);
  },

  MR33_FRONTAGE: (site, plan, { metrics: m }) => {
    if (plan.regime === 'low') return NOT_APPLICABLE;
    const front = bestFront(site, L.highRoadWidth(m.gfaM2), L.HIGH_FRONTAGE_M);
    return {
      status: okIf(atLeast(front.lengthM, L.HIGH_FRONTAGE_M)),
      required: L.HIGH_FRONTAGE_M, provided: front.lengthM, unit: 'm',
    };
  },

  // The land from the road to the building must be 12 m wide and clear. We test it with a 12 m disc that may turn.
  MR33_FIRE_ACCESS: (site, plan, { buildings, open, metrics: m }, quick) => {
    if (plan.regime === 'low') return NOT_APPLICABLE;
    const roadM = L.highRoadWidth(m.gfaM2);
    const road = site.fronts.filter((f) => f.road.rowWidthM >= roadM - EPS && f.lengthM >= L.HIGH_FRONTAGE_M - EPS).flatMap((f) => f.chain);
    if (!road.length) return NOT_APPLICABLE; // the two road rules already fail
    const free = plan.ground.planted.length ? subtract(open, plan.ground.planted) : open;
    const footprints = buildings.map((b) => b.footprint);
    const fits = (w: number) => accessFits(free, footprints, road, w);
    const ok = fits(L.FIRE_ACCESS_M);
    return {
      status: okIf(ok), required: L.FIRE_ACCESS_M, provided: ok ? L.FIRE_ACCESS_M : quick ? null : widest(fits, L.FIRE_ACCESS_M),
      unit: 'm', basis: 'call', note: ok ? null : 'Fire engines need a clear way in from the road, with no planting on it.',
    };
  },

  WATER_SETBACK: (site, _, { buildings }) => {
    if (!site.water.length) return NOT_APPLICABLE;
    const all = site.water.flatMap((w) => buildings.map(({ footprint }) => ({
      w, required: w.setbackM, provided: Math.max(0, gapToChain(footprint, w.bank) - w.halfM),
    })));
    const enforced = all.filter((d) => d.w.kind !== 'pond');
    if (!enforced.length) {
      const { required, provided } = tightest(all);
      return atLeast(provided, required) ? NOT_APPLICABLE : {
        status: 'needs-verification', required, provided, unit: 'm', basis: 'call',
        note: 'There is a pond beside this land. If it is public water, buildings have to stay this far back.',
      };
    }
    const { w, required, provided } = tightest(enforced);
    return unless({ status: okIf(atLeast(provided, required)), required, provided, unit: 'm' }, [
      w.guessed && `The width of ${w.name ?? 'this canal'} is a guess. From 10 m wide the distance is 6 m.`,
    ]);
  },

  // The ordinance bars commercial and large buildings here. We keep every building out, small homes too.
  RATCHADA_STRIP: (site, _, { buildings }) => {
    const chain = site.fronts.filter((f) => L.onRatchada(f.road)).flatMap((f) => f.chain);
    if (!chain.length) return NOT_APPLICABLE;
    const provided = Math.min(...buildings.flatMap(({ footprint }) => gapsToEdges(site, footprint, chain)));
    return { status: okIf(atLeast(provided, L.RATCHADA_STRIP_M)), required: L.RATCHADA_STRIP_M, provided, unit: 'm' };
  },

  // Tested on all buildings together, with parking and lobbies counted towards each use.
  PLAN_USE_ROAD: (site, _, { areas }) => {
    const shared = areas.parking + areas.lobby;
    const big = L.roomsIn(areas.hotel, site.roomM2) > L.HOTEL_ROOMS_STEP.overRooms; // rooms only, without the parking
    const required = Math.max(big ? L.HOTEL_ROOMS_STEP.roadM : 0, ...(['office', 'retail'] as const).map((use) =>
      areas[use] <= 0 ? 0 : Math.max(0, ...L.zoneLimits(site).uses[use].filter((s) => areas[use] + shared > s.overM2).map((s) => s.roadM))));
    if (!required) return NOT_APPLICABLE;
    if (site.station && site.station.surelyM <= L.STATION_M) {
      return {
        status: 'pass', required: L.STATION_M, provided: site.station.surelyM, unit: 'm', basis: 'call',
        note: 'Allowed by distance to a station platform.',
      };
    }
    const front = bestFront(site, required, required); // the frontage has to be as long as the road is wide
    const wide = atLeast(front.road.rowWidthM, required);
    const byRoad = wide && atLeast(front.lengthM, required);
    if (!byRoad && site.station && site.station.maybeM <= L.STATION_M) {
      return {
        status: 'needs-verification', required: L.STATION_M, provided: site.station.surelyM, unit: 'm', basis: 'call',
        note: 'The nearest station is mapped only as a point. Measure to the edge of its platform.',
      };
    }
    return unless({
      status: okIf(byRoad), required, unit: 'm', basis: 'call',
      provided: wide ? front.lengthM : front.road.rowWidthM,
      note: wide ? 'Frontage length.' : 'Road width.',
    }, [widthDoubt(front), continuityDoubt(front)]);
  },

  BLOCK_SPACING: (_, __, { buildings }) => {
    if (buildings.length < 2) return NOT_APPLICABLE;
    const pairs = buildings.flatMap((a, i) => buildings.slice(i + 1).map((b) => spacing(a, b)));
    const { required, provided } = tightest(pairs);
    return unless({ status: okIf(atLeast(provided, required)), required, provided, unit: 'm' }, [
      buildings.some((b) => b.building.topM >= L.HIGH_RISE_DECK_M) &&
        'The block distances are written for buildings under 23 m.',
    ]);
  },

  REAR_PASSAGE: (site, plan, { buildings, covered }, quick) => {
    if (site.use === 'condo') return NOT_APPLICABLE;
    const free = subtract(plan.ground.rearPassage, [...covered, ...plan.ground.planted]);
    const footprints = buildings.map((b) => b.footprint);
    const fits = (w: number) => passageFits(free, footprints, site.governing.chain[0], w);
    const ok = fits(L.REAR_PASSAGE_M);
    return {
      status: okIf(ok), required: L.REAR_PASSAGE_M,
      provided: ok ? L.REAR_PASSAGE_M : quick ? null : widest(fits, L.REAR_PASSAGE_M), unit: 'm', basis: 'call',
    };
  },

  ROAD_FACE_LENGTH: (site, _, { buildings }) => {
    const chain = site.fronts.flatMap((f) => f.chain);
    const shares = buildings.map(({ footprint }) => {
      const { facingM, perimeterM } = roadFace(footprint, chain, L.ROAD_FACE_MAX_M);
      return (100 * facingM) / perimeterM;
    });
    const required = 100 * L.ROAD_FACE_SHARE;
    const passes = (s: number) => s > required + EPS; // the law says more than one eighth
    if (shares.some(passes) && !shares.every(passes)) {
      return {
        status: 'needs-verification', required, provided: Math.min(...shares), unit: '%',
        note: 'A block away from the road needs an open front of 6 m, or 12 m above three storeys (cl. 52(6)).',
      };
    }
    return { status: okIf(shares.every(passes)), required, provided: Math.min(...shares), unit: '%' };
  },

  PARKING: (_, __, { metrics: m, areas }) => ({
    status: okIf(m.carsProvided >= m.carsRequired), required: m.carsRequired, provided: m.carsProvided, unit: 'cars',
    // Cl. 5(108) counts shops split by goods or by owner as a department store. Whether these are is not known yet.
    ...(areas.retail >= 300 && { basis: 'call' as const }),
    ...(areas.hotel > 0 && { basis: 'call' as const, note: 'Rooms only. A ballroom or meeting hall adds one space for every 10 m² (cl. 84(17)).' }),
  }),
};

export const RULE_IDS = Object.keys(RULES) as RuleId[];

/** Measures a design and tests it against every rule. `quick` skips measuring how narrow a failing strip is. */
export function checkDesign(site: Site, plan: Proposal, quick = false): { metrics: Metrics; checks: Check[] } {
  if (!plan.buildings.length || plan.buildings.some((b) => !b.floors.some((f) => f.plate.length))) {
    throw new Error('A design needs at least one building with floor area');
  }
  const facts = measure(site, plan);
  const checks = RULE_IDS.map((id): Check => ({
    id, source: L.sourceOf(id, site), basis: 'law', required: null, provided: null, unit: null, note: null,
    ...RULES[id](site, plan, facts, quick),
  }));
  return { metrics: facts.metrics, checks };
}
