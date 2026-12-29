import { makeHeightPlane } from '../geom/heightPlane.ts';
import { insetPlot, keepAway, WALL_STEPS } from '../geom/offset.ts';
import type { EdgeOffset } from '../geom/offset.ts';
import { distanceToChain, ringEdges } from '../geom/ring.ts';
import type { Region, Vec2 } from '../geom/types.ts';
import { heightFronts } from '../rules/checks.ts';
import {
  HIGH_FRONTAGE_M, HIGH_PERIMETER_M, HIGH_RISE_DECK_M, highRegimeGfaCap, onRatchada, RATCHADA_STRIP_M, roadSetback, sideSetback,
} from '../rules/limits.ts';
import type { Regime, RoadFront, RuleId, Site } from '../rules/types.ts';

export interface EdgeSetback { metres: number; ruleId: RuleId }

export interface Envelope {
  regime: Regime;
  base: Region; // the plot after every setback
  setbacks: readonly EdgeSetback[]; // setbacks[i] belongs to site.edges[i]
  drivenBy: readonly RoadFront[]; // roads whose 2H plane applies
  maxTopAt(p: Vec2): number;
  regionAtTop(topM: number): Region;
  /** True when the plate surely stands far enough from every road to be this tall. Much quicker than cutting it. */
  clears(plate: Region, topM: number): boolean;
  /** The same without the 23 m limit, for a parapet above a deck that is itself under 23 m. */
  underPlane(topM: number): Region;
}

/** The low regime ends just below 23 m, so its side setbacks are the ones for a building that tall. */
const LOW_TOP_M = HIGH_RISE_DECK_M;

/** Water keeps its own distance, whichever side of the plot it is on. A pond that may be private does not. */
const waterOffsets = (site: Site): EdgeOffset[] =>
  site.water.flatMap((w) => (w.kind === 'pond' ? [] : w.bank.map((edge) => ({ edge, metres: w.halfM + w.setbackM }))));

/** The plot after the setbacks from its own sides and from water. */
function inset(site: Site, setbacks: readonly number[], stepsPerCap?: number): Region {
  const base = insetPlot(site.ring, setbacks, undefined, stepsPerCap);
  const water = waterOffsets(site);
  return water.length ? keepAway(base, water, undefined, stepsPerCap) : base;
}

/** `adjust` lets a design stand further back than the law asks. */
export function makeEnvelope(
  site: Site, regime: Regime, adjust: (metres: number, edge: number) => number = (m) => m,
): Envelope {
  const legal = site.kinds.map((k): EdgeSetback => {
    if (k.kind === 'road' && onRatchada(k.road)) return { metres: RATCHADA_STRIP_M, ruleId: 'RATCHADA_STRIP' };
    if (regime === 'high') return { metres: HIGH_PERIMETER_M, ruleId: 'MR33_PERIMETER' };
    return k.kind === 'road'
      ? { metres: roadSetback('low', k.road.rowWidthM), ruleId: 'ROAD_SETBACK' }
      : { metres: sideSetback(k.wall, LOW_TOP_M), ruleId: k.wall === 'blank' ? 'SIDE_BLANK' : 'SIDE_OPENINGS' };
  });
  const setbacks = legal.map((s, i) => ({ ...s, metres: Math.max(s.metres, adjust(s.metres, i)) }));
  const base = inset(site, setbacks.map((s) => s.metres));
  // If the whole buildable area meets the 60 m corner tests, so does any building inside it.
  const drivenBy = base.length ? heightFronts(site, base) : [site.governing];
  const planes = drivenBy.map((front) => makeHeightPlane({
    base, roadChain: front.chain, roadWidthM: front.road.rowWidthM,
    roadSetbackM: roadSetback(regime, front.road.rowWidthM),
  }));
  const cap = regime === 'low' ? LOW_TOP_M : Infinity;
  const known = new Map<number, Region>();
  const underPlane = (topM: number): Region => {
    let region = known.get(topM);
    if (!region) {
      // All roads in one cut. A road whose setback does not grow at this height leaves the base as it is.
      const offsets = planes.flatMap((plane, i) => {
        const { chain, road } = drivenBy[i];
        const metres = plane.roadSetbackFor(topM);
        return metres > roadSetback(regime, road.rowWidthM) ? chain.map((edge) => ({ edge, metres })) : [];
      });
      known.set(topM, (region = offsets.length ? keepAway(base, offsets) : base));
    }
    return region;
  };
  return {
    regime, base, setbacks, drivenBy,
    maxTopAt: (p) => {
      let top = cap;
      for (const plane of planes) top = Math.min(top, plane.maxTopAt(p));
      return top;
    },
    underPlane,
    regionAtTop: (topM) => (topM >= cap ? [] : underPlane(topM)),
    clears: (plate, topM) => topM < cap && planes.every((plane, i) => {
      const metres = plane.roadSetbackFor(topM);
      const { chain } = drivenBy[i];
      // Two outlines that do not cross are nearest at a corner of one of them.
      return plate.every(({ outer }) => outer.every((p) => distanceToChain(p, chain) >= metres)
        && chain.every((edge) => edge.every((p) => distanceToChain(p, ringEdges(outer)) >= metres)));
    }),
  };
}

/** Why MR 33 rules out a high-rise here, or null when it does not. */
export function highRegimeBlock(site: Site): string | null {
  if (site.fronts.some((f) => highRegimeGfaCap(f) > 0)) return null;
  return site.fronts.some((f) => f.road.rowWidthM >= 10)
    ? `A high-rise needs at least ${HIGH_FRONTAGE_M} m of frontage on a road 10 m wide or more.`
    : 'A high-rise needs a road at least 10 m wide.';
}

/** The envelope's base with straight cuts instead of arcs, for walls. Always inside `envelope.base`. */
export const wallLine = (site: Site, envelope: Envelope): Region =>
  inset(site, envelope.setbacks.map((s) => s.metres), WALL_STEPS);
