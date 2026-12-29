// Design A: a stepped tower on a podium, inside a 6 m fire road. BLUEPRINT.md section 3.
import { intersect, polygonArea, regionArea, shrink, subtract } from '../geom/boolean.ts';
import type { Polygon, Region, Segment, Vec2 } from '../geom/types.ts';
import { FIRE_ACCESS_M, HIGH_FRONTAGE_M, highRegimeGfaCap, highRoadWidth, openSpaceNeeds, zoneLimits } from '../rules/limits.ts';
import { straightAccess } from '../rules/measure.ts';
import type { Floor, Site } from '../rules/types.ts';
import { wallLine } from '../solve/envelope.ts';
import type { Envelope } from '../solve/envelope.ts';
import { assignUses, byArea, floorsOf, GROUND_M, shopFloors, verify, withinPlanUse } from './common.ts';
import type { DesignResult, StopReason } from './common.ts';
import { axesOf, before, beyond, cutPosition, extent, isWide, largest, roughClip, sureDepth } from './shape.ts';

export const TOWER_FLOOR_M = { condo: { podium: 3.2, tower: 3.2 }, office: { podium: 4, tower: 4 }, retail: { podium: 4.5, tower: 4 }, mixed: { podium: 3.2, tower: 3.2 }, hotel: { podium: 3.6, tower: 3.6 } };
const UPSTAND_M = 1;
const INSETS_M = [0, 1.5, 3, 4.5, 6];
const MIN_PLATE_M2 = 250;
const MIN_WIDTH_M = 12;
const [MIN_PODIUM, MAX_PODIUM] = [2, 7];
const MAX_TOWER_FLOORS = 90;
const SIMILAR = 0.03; // GFA this close counts as equal, and the clearer shape wins
const STEP_COST = 0.004; // a step-back has to earn at least this share of the tower
const TRIES = 4;
const CONTENDER = 0.9; // later passes only revisit layouts within this share of the best

interface Podium { plate: Region; planted: () => Region } // the pocket is only cut out for towers that get built
/** One tower worth building, found with rough areas. `ends` are the top floors of each step-back group. */
interface Option { key: string; podium: Podium; insetM: number; tower: Region; podiumFloors: number; ends: number[]; gfaM2: number }

const topOf = (site: Site, podiumFloors: number, towerFloors: number) =>
  Math.min(podiumFloors, shopFloors(site)) * GROUND_M + Math.max(0, podiumFloors - shopFloors(site)) * TOWER_FLOOR_M[site.use].podium + towerFloors * TOWER_FLOOR_M[site.use].tower + UPSTAND_M;

/** Sorts equal-looking options so that the one with the larger inset comes first. */
function rank(options: Option[]): Option[] {
  const left = [...options].sort((a, b) => b.gfaM2 - a.gfaM2);
  const out: Option[] = [];
  while (left.length) {
    const close = left.filter((o) => o.gfaM2 >= left[0].gfaM2 * (1 - SIMILAR));
    const pick = close.reduce((a, b) => (b.insetM > a.insetM ? b : a));
    out.push(pick);
    left.splice(left.indexOf(pick), 1);
  }
  return out;
}

export const designTower = (site: Site, envelope: Envelope): DesignResult =>
  withinPlanUse(site, (planCap) => towerWithin(site, envelope, planCap));

function towerWithin(site: Site, envelope: Envelope, planCap: number): DesignResult {
  const fail = (reason: string): DesignResult => ({ ok: false, reason, failed: [] });
  const axes = axesOf(site);
  const buildable = wallLine(site, envelope);
  const [core] = largest(buildable);
  if (!core) return fail('The 6 m clear ring uses up the whole plot.');
  const spare = buildable.filter((p) => p !== core); // pieces too separate to build on, so planted
  const spareM2 = regionArea(spare);
  const coreM2 = polygonArea(core);

  const { farMax, osrMin } = zoneLimits(site);
  const needsFor = (gfaM2: number) => {
    const needs = openSpaceNeeds(site.openFromM2, gfaM2, site.use, osrMin);
    return { ...needs, requiredM2: Math.max(needs.requiredM2, site.landM2 * (site.openShare ?? 0)) };
  };
  const shops = shopFloors(site); // these stay in the podium
  const [minPodium, maxPodium] = [Math.max(MIN_PODIUM, shops), Math.max(MAX_PODIUM, shops)];
  const farCap = farMax * site.landM2;
  const roadCap = Math.max(...site.fronts.map(highRegimeGfaCap));
  const cap = Math.min(farCap, roadCap, planCap);
  const capReason: StopReason = cap === farCap ? 'FAR' : cap === roadCap ? 'ROAD_GFA_CAP' : 'PLAN_USE_10000';

  const cuts: Vec2[] = [axes.v, [-axes.u[0], -axes.u[1]], axes.u, [-axes.v[0], -axes.v[1]]]; // rear, left, right, front

  /** The podium for one cut, with a 12 m way in for fire engines kept out of the planting and made up elsewhere. */
  const podiumFor = (n: Vec2, openM2: number, plantM2: number, road: readonly Segment[]): Podium | null => {
    let lostM2 = 0;
    for (let pass = 0; pass < 4; pass++) {
      const podium = split(n, Math.max(0, openM2, plantM2 + lostM2) + 1);
      if (!podium) return null;
      const planted = podium.planted();
      const access = straightAccess(site.ring, podium.plate, road, FIRE_ACCESS_M, planted);
      if (!access?.lostM2) return podium; // with no straight way in, the check decides
      const left = subtract(planted, access.strip);
      if (regionArea(left) >= spareM2 + plantM2) return { plate: podium.plate, planted: () => left };
      lostM2 = access.lostM2 + 1;
    }
    return null;
  };

  /** Splits the core into a planted pocket on one side and the podium. */
  const split = (n: Vec2, pocketM2: number): Podium | null => {
    if (pocketM2 >= coreM2) return null;
    const at = cutPosition(core, n, pocketM2);
    const halves = pocketM2 > 0 ? before([core], n, at) : [core];
    const plate = largest(halves);
    if (!plate.length || polygonArea(plate[0]) < MIN_PLATE_M2) return null;
    return {
      plate,
      planted: () => [
        ...(pocketM2 > 0 ? beyond([core], n, at) : []), ...spare, ...halves.filter((p) => p !== plate[0]),
      ],
    };
  };

  /** Height planes as lines: how far a point is behind each road edge, before the setback. */
  const planes = envelope.drivenBy.map((front) => ({
    widthM: front.road.rowWidthM,
    lines: front.chain.map(([a, b]) => {
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n: Vec2 = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
      return { n, at: a[0] * n[0] + a[1] * n[1] };
    }),
  }));

  /** Rough floor areas under the height plane, one per tower floor, until the plate gets too small. */
  const roughFloors = (tower: Polygon, podiumFloors: number): number[] => {
    const areas: number[] = [];
    let known = roughAreas.get(tower);
    if (!known) roughAreas.set(tower, (known = new Map()));
    for (let k = 1; k <= MAX_TOWER_FLOORS; k++) {
      const top = topOf(site, podiumFloors, k);
      const key = Math.round(top * 1000);
      let area = known.get(key);
      if (area === undefined) known.set(key, (area = roughArea(tower, top)));
      if (!area) break;
      areas.push(area);
    }
    return areas;
  };
  // Another podium floor often just moves the tower up by one floor, so the same heights come back.
  const roughAreas = new Map<Polygon, Map<number, number>>();

  /** One floor's area, or 0 when it is too small or narrow to use. */
  const roughArea = (tower: Polygon, top: number): number => {
    let cut = tower;
    for (const { widthM, lines } of planes) {
      const setback = top / 2 - widthM;
      if (setback <= 6) continue; // the core already keeps this distance
      for (const { n, at } of lines) cut = roughClip(cut, n, at + setback);
    }
    const area = cut.outer.length > 2 ? polygonArea(cut) : 0;
    if (area < MIN_PLATE_M2) return 0;
    if (cut !== tower) {
      const [u, v] = [extent([cut], axes.u), extent([cut], axes.v)];
      if (Math.min(u[1] - u[0], v[1] - v[0]) < MIN_WIDTH_M) return 0;
    }
    return area;
  };

  /** Best floor count and at most three groups, each as large as its top floor allows. */
  const bestGroups = (areas: readonly number[], budgetM2: number): { ends: number[]; gfaM2: number } => {
    let best = { ends: [] as number[], gfaM2: 0 };
    let bestScore = 0;
    const consider = (ends: number[], gfaM2: number) => {
      const score = gfaM2 * (1 - STEP_COST * (ends.length - 1));
      if (gfaM2 <= budgetM2 && score > bestScore) [best, bestScore] = [{ ends, gfaM2 }, score];
    };
    let level = 0; // floors before the plane first bites all share one area
    while (level < areas.length && areas[level] === areas[0]) level++;
    // The best single step below each floor does not depend on what stands above it.
    const below = areas.map((area, j) => {
      let pick = { at: 0, sum: (j + 1) * area };
      for (let i = Math.max(1, level); i <= j; i++) {
        const sum = i * areas[i - 1] + (j + 1 - i) * area;
        if (sum > pick.sum) pick = { at: i, sum };
      }
      return pick;
    });
    for (let n = 1; n <= areas.length; n++) {
      consider([n], n * areas[n - 1]);
      if (n <= level) continue;
      for (let j = Math.max(1, level); j < n; j++) {
        const upper = (n - j) * areas[n - 1];
        consider([j, n], j * areas[j - 1] + upper);
        const { at, sum } = below[j - 1];
        if (at) consider([at, j, n], sum + upper);
      }
    }
    return best;
  };

  const contenders = new Set<string>(); // cut and inset, filled by the first pass
  const optionsFor = (gfaGuess: number): Option[] => {
    const needs = needsFor(gfaGuess);
    const roadM = highRoadWidth(gfaGuess);
    const road = site.fronts.filter((f) => f.road.rowWidthM >= roadM && f.lengthM >= HIGH_FRONTAGE_M).flatMap((f) => f.chain);
    const options: Option[] = [];
    const revisit = contenders.size > 0;
    for (const [c, n] of cuts.entries()) {
      if (revisit && !INSETS_M.some((m) => contenders.has(`${c}/${m}`))) continue;
      const podium = podiumFor(n, needs.requiredM2 - (site.landM2 - coreM2), needs.plantedM2 - spareM2, road);
      if (!podium) continue;
      const podiumM2 = regionArea(podium.plate);
      const sureM = sureDepth(podium.plate[0]);
      let most = 0;
      for (const insetM of INSETS_M) {
        const key = `${c}/${insetM}`;
        if (revisit && !contenders.has(key)) continue;
        const widthM = MIN_WIDTH_M + 2 * insetM;
        if (sureM < widthM / 2 && !isWide(podium.plate, widthM)) break; // a larger inset would not fit either
        const tower = largest(shrink(podium.plate, insetM));
        if (!tower.length || polygonArea(tower[0]) < MIN_PLATE_M2) continue;
        // Enough podium floors for the cars, then the tower on what is left of the allowance.
        let podiumFloors = minPodium;
        for (let pass = 0; pass < 4; pass++) {
          const podiumTotal = podiumFloors * podiumM2;
          const areas = roughFloors(tower[0], podiumFloors);
          const { ends, gfaM2 } = bestGroups(areas, cap - podiumTotal);
          if (!ends.length) break;
          const floors = [...Array<number>(podiumFloors).fill(podiumM2),
            ...ends.flatMap((end, g) => Array<number>(end - (ends[g - 1] ?? 0)).fill(areas[end - 1]))];
          const uses = assignUses(site, floors, topOf(site, podiumFloors, ends.at(-1)!), 'tower');
          const wanted = uses
            ? Math.min(maxPodium, Math.max(minPodium, uses.lastIndexOf('parking') + 1)) : podiumFloors;
          if (uses && wanted <= podiumFloors) {
            most = Math.max(most, podiumTotal + gfaM2);
            options.push({ key, podium, insetM, tower, podiumFloors, ends, gfaM2: podiumTotal + gfaM2 });
            break;
          }
          if (wanted === podiumFloors) break;
          podiumFloors = wanted;
        }
        const latest = options.at(-1);
        if (latest?.key === key && latest.gfaM2 < most * CONTENDER) break; // clearer still only gets smaller
      }
    }
    if (!revisit) {
      const most = Math.max(...options.map((o) => o.gfaM2));
      for (const o of options) if (o.gfaM2 >= most * CONTENDER) contenders.add(o.key);
    }
    return options;
  };

  /** Builds an option with exact shapes, dropping top floors that turn out too small or over the limit. */
  const build = (o: Option): DesignResult => {
    const { podium: podiumM, tower: towerM } = TOWER_FLOOR_M[site.use];
    const levels: Omit<Floor, 'use' | 'index'>[] = [];
    let z0 = 0;
    const add = (plate: Region, heightM: number) => {
      levels.push({ z0, heightM, plate });
      z0 += heightM;
    };
    const under = (plate: Region, topM: number): Region => {
      const allowed = envelope.regionAtTop(topM);
      return allowed === envelope.base ? plate : largest(intersect(plate, allowed));
    };
    // The plane only cuts more with height, so a clear top floor means the whole podium is clear.
    const podiumClear = envelope.regionAtTop(topOf(site, o.podiumFloors, 0)) === envelope.base;
    for (let i = 0; i < o.podiumFloors; i++) {
      const heightM = i < shops ? GROUND_M : podiumM;
      add(podiumClear ? o.podium.plate : under(o.podium.plate, z0 + heightM + UPSTAND_M), heightM);
    }
    let plate = o.tower;
    o.ends.forEach((end, g) => {
      plate = under(plate, topOf(site, o.podiumFloors, end));
      if (!plate.length || regionArea(plate) < MIN_PLATE_M2 || !isWide(plate, MIN_WIDTH_M)) return;
      for (let k = o.ends[g - 1] ?? 0; k < end; k++) add(plate, towerM);
    });
    let areas = byArea(levels);
    let total = areas.reduce((s, a) => s + a, 0);
    while (levels.length > o.podiumFloors && total > cap) {
      total -= areas.pop()!;
      z0 -= levels.pop()!.heightM;
    }
    if (levels.length <= o.podiumFloors) return fail('No tower floor of at least 250 m² fits.');
    areas = byArea(levels);
    const uses = assignUses(site, areas, z0 + UPSTAND_M, 'tower');
    if (!uses) return fail('The parking does not fit.');
    const next = roughFloors(o.tower[0], o.podiumFloors)[levels.length - o.podiumFloors];
    const full = cap - total < Math.min(next ?? Infinity, MIN_PLATE_M2) || (next !== undefined && total + next > cap);
    const stoppedBy: StopReason = full ? capReason : 'HEIGHT_PLANE';
    const fireRoad = subtract([{ outer: site.ring, holes: [] }], buildable);
    return verify(site, {
      regime: 'high',
      buildings: [{ id: 'A', floors: floorsOf(levels, uses), deckM: z0, topM: z0 + UPSTAND_M }],
      ground: {
        fireRoad, planted: o.podium.planted(), drive: [], basement: [],
        rearPassage: site.use === 'condo' ? [] : fireRoad, // it already runs behind the building, uncovered
      },
    }, { id: 'A', variant: 'Tower on podium', stoppedBy, note: null });
  };

  // Planting depends on floor area. Start from the most it could be, then tighten.
  let guess = cap === Infinity ? farCap : cap;
  let best: { options: Option[]; gfaM2: number } | null = null;
  for (let pass = 0; pass < 4; pass++) {
    const options = rank(optionsFor(guess));
    if (!options.length) break;
    const found = options[0].gfaM2;
    const fits = options.filter((o) => o.gfaM2 <= guess * (1 + 1e-9));
    if (fits.length && (!best || fits[0].gfaM2 > best.gfaM2)) best = { options: fits, gfaM2: fits[0].gfaM2 };
    const change = needsFor(guess).requiredM2 - needsFor(found).requiredM2;
    if (Math.abs(change) < 1) break;
    guess = found; // less floor area needs less planting, which allows a little more: this closes in from both sides
  }
  if (!best) {
    return fail(coreM2 < MIN_PLATE_M2
      ? 'The 6 m clear ring leaves too little room for a tower.' : 'No podium and tower of at least 250 m² fit.');
  }
  let last: DesignResult = fail('No tower fits.');
  // A rule about the footprint fails for every tower on the same podium, so move on to another podium.
  const ruledOut = new Set<Podium>();
  let tries = 0;
  for (const option of best.options) {
    if (ruledOut.has(option.podium)) continue;
    if (tries++ === TRIES) break;
    last = build(option);
    if (last.ok) return last;
    if (last.failed.some((r) => r === 'ROAD_FACE_LENGTH' || r === 'REAR_PASSAGE' || r === 'MR33_FIRE_ACCESS')) ruledOut.add(option.podium);
  }
  return last;
}
