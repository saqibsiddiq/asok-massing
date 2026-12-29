import { mostLowShops } from '../design/block.ts';
import { designA, designB, designC, DESIGN_IDS, NO_WISH } from '../design/index.ts';
import type { DesignId, DesignResult } from '../design/index.ts';
import { OPEN_LIMITS, SHOP_FLOOR_LIMITS } from './input.ts';
import { regionArea } from '../geom/boolean.ts';
import { preparePlot } from '../geom/plot.ts';
import type { Frame, RingProblem } from '../geom/types.ts';
import { makeSite, stationReach } from '../rules/site.ts';
import { waterNear, zoneOf } from '../rules/surroundings.ts';
import type { Surroundings } from '../rules/surroundings.ts';
import type { EdgeId, ProjectInput, Site } from '../rules/types.ts';
import { highRegimeBlock, makeEnvelope } from './envelope.ts';
import type { Envelope } from './envelope.ts';

export type InputProblem = RingProblem | 'NO_ROAD_EDGE';

/** Without `around` the plot counts as inside พ.5 with no water near it, as in the rule tests. */
export interface SolveContext { frame: Frame; stations: Parameters<typeof stationReach>[2]; around?: Surroundings }
const NOTHING: Surroundings = { zones: [], water: [] };

export type Solution =
  | { ok: false; problem: InputProblem }
  | {
      ok: true;
      site: Site;
      edgeIds: readonly EdgeId[]; // edgeIds[i] is site.edges[i]
      low: Envelope;
      high: Envelope | null;
      highBlockedBy: string | null;
      a: DesignResult | null; // null when not asked for
      b: DesignResult | null;
      c: DesignResult | null;
      mostShops: Record<DesignId, number> | null; // floors of shops that fit, for mixed use
      mostM2: Record<DesignId, number> | null; // floor space without a budget, when all were asked for
      plainM2: Record<DesignId, number> | null; // the same with no garden asked for either
      tower: boolean; // whether a tower fits, money aside
      least: Record<DesignId, number> | null; // the smallest open share each could have, when all were asked for
    };

export type { DesignId } from '../design/index.ts';

/** Open land as a share of the plot. */
const openOf = (r: DesignResult) => (r.ok ? r.design.metrics.openProvidedM2 / r.design.metrics.landM2 : 0);
const isTower = (r: DesignResult) => r.ok && r.design.regime === 'high';
const [HALF, MORE, MOST_OPEN] = [0.5, 0.1, OPEN_LIMITS[1] / 100];

/**
 * Where no tower fits, both designs are low: A has the most floor space and B leaves more open.
 * Until the user says how much, that is half the land, or clearly more than A leaves.
 */
const moreOpen = (a: DesignResult) => Math.min(MOST_OPEN, Math.max(HALF, Math.round((openOf(a) + MORE) * 20) / 20));

/** The last answer for towers, because moving a slider does not change it and finding it is slow. */
let towerShops: { key: string; stations: unknown; around: unknown; most: number } | null = null;

const noteOf = (r: DesignResult) => (r.ok ? r.design.note : r.reason);
/** The last design A with no garden or budget asked for. */
let freeTop: { key: string; stations: unknown; around: unknown; a: DesignResult } | null = null;

interface Plain { key: string; stations: unknown; around: unknown; m2: Record<DesignId, number>; open: Record<DesignId, number> }
/** The same for what the sliders are measured against. */
let plainDesigns: Plain | null = null;

/** Pure: the same input always gives the same answer, with no map, page or store involved. */
export function solve(
  input: ProjectInput, { frame, stations, around = NOTHING }: SolveContext, designs: readonly DesignId[] = DESIGN_IDS,
  lastOpen = 0, // what B alone aims for in the middle of a drag, when A is not there to compare with
): Solution {
  const plot = preparePlot(frame, input.edges.map((e) => e.a), input.edges);
  if (!plot.ok) return plot;
  const site = makeSite(plot.ring, plot.edgeData.map((e) => e.data), {
    use: input.use, retailKind: input.retailKind, condoUnitM2: input.condoUnitM2, roomM2: input.roomM2,
    floorCapM2: input.floorCapM2 || Infinity, deedM2: input.deedM2,
    subdividedFromLarger: input.subdividedFromLarger, station: stationReach(frame, plot.ring, stations),
    zone: zoneOf(around, plot.ring), water: waterNear(around, plot.ring),
    governingEdge: plot.edgeData.findIndex((e) => e.id === input.governingRoadEdge),
  });
  if (!site) return { ok: false, problem: 'NO_ROAD_EDGE' };
  const highBlockedBy = highRegimeBlock(site);
  // Each envelope is made when first used: a drag frame shows only one of them.
  let low: Envelope | undefined;
  let high: Envelope | undefined;
  const getHigh = () => (highBlockedBy ? null : (high ??= makeEnvelope(site, 'high')));
  const wish = { open: input.openPct / 100, shops: input.use === 'mixed' ? input.shopFloors : 1 };
  const free = { ...site, floorCapM2: Infinity }; // without a budget
  const poor = input.floorCapM2 > 0;
  const needA = designs.includes('A') || designs.includes('C');
  // What a budget may not move: design A with no garden or budget asked for. The same all along a slide of either, so it is kept.
  const topOf = (): DesignResult => {
    const key = JSON.stringify({ ...input, openPct: 0, floorCapM2: 0 });
    if (freeTop?.key !== key || freeTop.stations !== stations || freeTop.around !== around) freeTop = { key, stations, around, a: designA(free, getHigh(), highBlockedBy, { ...wish, open: 0 }) };
    return freeTop.a;
  };
  const topA = needA && poor ? topOf() : null;
  // The same with the garden: terraces start from it, and the slider of the budget is measured against it.
  const freeA = !needA || (poor && designs.length === 1 && designs[0] === 'A') ? null : poor && (!wish.open || !isTower(topA!)) ? topA! : designA(poor ? free : site, getHigh(), highBlockedBy, wish);
  const a = !topA || !designs.includes('A') ? freeA : designA(site, isTower(topA) ? getHigh() : null, highBlockedBy ?? noteOf(topA), wish, isTower(topA) ? openOf(topA) : 0);
  const lowTop = topA ?? freeA;
  const usual = !lowTop ? lastOpen : lowTop.ok && !isTower(lowTop) ? moreOpen(lowTop) : 0; // a budget never moves the garden
  const b = designs.includes('B') ? designB(site, { ...wish, open: wish.open || usual }) : null;
  // Terraces start from the design with the most floor space that leaves as much land open as asked.
  // Terraces take their own floors off for a budget, so they start from the design without one.
  const start = !designs.includes('C') ? null : !isTower(freeA!) && wish.open ? designB(free, wish) : freeA!;
  const c = start && designC(site, start, getHigh());
  const m2 = (r: DesignResult | null) => (r?.ok ? r.design.metrics.gfaM2 : 0);
  /** What the sliders are measured against: how far each design could go with no garden or budget asked for. */
  const plainOf = (): Plain => {
    const key = JSON.stringify({ ...input, openPct: 0, floorCapM2: 0 });
    if (plainDesigns?.key === key && plainDesigns.stations === stations && plainDesigns.around === around) return plainDesigns;
    const none = { ...NO_WISH, shops: wish.shops };
    const asked = wish.open > 0 || input.floorCapM2 > 0;
    const pa = asked ? designA(free, getHigh(), highBlockedBy, none) : a!;
    const pb = asked ? designB(free, { ...none, open: pa.ok && !isTower(pa) ? moreOpen(pa) : 0 }) : b!;
    const pc = asked ? designC(free, pa, getHigh()) : c!;
    const low = !isTower(pa);
    return (plainDesigns = { key, stations, around, m2: { A: m2(pa), B: m2(pb), C: m2(pc) }, open: { A: openOf(pa), B: openOf(low ? pa : pb), C: openOf(pa) } });
  };
  const plain = a && b && c ? plainOf() : null;
  const most = (r: DesignResult): number => {
    if (!r.ok) return 1;
    if (!isTower(r)) return mostLowShops(site, Math.max(...r.design.buildings.map((b) => regionArea(b.floors.at(-1)!.plate))));
    const key = JSON.stringify({ ...input, openPct: 0, shopFloors: 1 });
    if (towerShops?.key === key && towerShops.stations === stations && towerShops.around === around) return towerShops.most;
    let n = 1;
    while (n < SHOP_FLOOR_LIMITS[1]) {
      const next = designA(site, getHigh(), highBlockedBy, { open: 0, shops: n + 1 });
      if (!next.ok || next.design.buildings[0].floors[n].use !== 'retail') break;
      n++;
    }
    towerShops = { key, stations, around, most: n };
    return n;
  };
  const mostM2 = !plain ? null : !input.floorCapM2 ? { A: m2(a), B: m2(b), C: m2(c) }
    : { A: m2(freeA), B: m2(designB(free, { ...wish, open: wish.open || usual })), C: m2(designC(free, start!, getHigh())) };
  const mostShops = input.use === 'mixed' && a && b ? { A: most(a), B: most(b), C: most(a) } : null;
  return {
    ok: true, site, edgeIds: plot.edgeData.map((e) => e.id), highBlockedBy,
    get low() { return (low ??= makeEnvelope(site, 'low')); },
    get high() { return getHigh(); },
    a, b, c, tower: !!lowTop && isTower(lowTop), mostM2, plainM2: plain?.m2 ?? null, least: plain?.open ?? null, mostShops,
  };
}
