// Design C: stepped terraces. It stands on the same ground as the design it starts from, so every rule about the
// ground is already met, and each floor above the base steps back from the road.
import { polygonArea, regionArea } from '../geom/boolean.ts';
import { distanceToChain, ringEdges } from '../geom/ring.ts';
import type { Region, Segment, Vec2 } from '../geom/types.ts';
import type { Building, Floor, Site } from '../rules/types.ts';
import type { Envelope } from '../solve/envelope.ts';
import { assignUses, byArea, floorsOf, GROUND_M, shopFloors, verify } from './common.ts';
import type { Design, DesignResult } from './common.ts';
import { axesOf, beyond, extent, isWide, largest, roughClip, sureDepth } from './shape.ts';
import { intersect } from '../geom/boolean.ts';
import { floorsOfAll, withFloors } from './block.ts';
import { TOWER_FLOOR_M } from './tower.ts';

const STEPS_M = [6, 4.5, 3, 2, 1.5]; // how deep one terrace is, the deepest first
const [HIGH_PLATE_M2, LOW_PLATE_M2, PIECE_M2] = [250, 120, 60];
const [HIGH_WIDTH_M, LOW_WIDTH_M] = [12, 6];
const MAX_BASE = 7;
const MAX_FLOORS = 60;
const NEAR_BEST = 0.94; // deeper terraces win while they hold this share of the most floor space
const FEWEST_STEPS = 2; // fewer than this and nobody would call it terraces
const LESS = 0.88;
const TRIES = 5;

/** The quick test first: it never says yes wrongly. */
const wideEnough = (region: Region, metres: number) => region.some((p) => sureDepth(p) >= metres / 2) || isWide(region, metres);

type Level = Omit<Floor, 'use' | 'index'>;
const fail = (reason: string): DesignResult => ({ ok: false, reason, failed: [] });

/** `from` is the design with the most floor space on the same terms, without the budget. `high` is the envelope of a high-rise. */
export function designTerraces(site: Site, from: DesignResult, high: Envelope | null): DesignResult {
  if (!from.ok) return from;
  const base = from.design;
  if (base.regime === 'low') return lowTerraces(site, base);
  const poor = site.floorCapM2 < base.metrics.gfaM2;
  let last = fail(poor ? 'Too little money for terraces.' : 'The land is too shallow for terraces.');
  let capM2 = Math.min(base.metrics.gfaM2, site.floorCapM2);
  for (let i = 0; i < TRIES; i++, capM2 *= LESS) {
    const buildings = stackHigh(site, base, high!, capM2);
    if (!buildings) return last;
    const totalM2 = buildings.reduce((s, b) => s + byArea(b.floors).reduce((x, y) => x + y, 0), 0);
    last = verify(site, { regime: base.regime, buildings, ground: base.ground }, {
      id: 'C', variant: 'Stepped terraces', note: null,
      stoppedBy: totalM2 <= capM2 * NEAR_BEST ? 'MIN_PLATE' : poor ? 'BUDGET' : base.stoppedBy,
    });
    if (last.ok) return last;
  }
  return last;
}

/** `base` is the low building without a budget, so terraces stand on its ground too. A budget takes floors off. */
function lowTerraces(site: Site, base: Design): DesignResult {
  const poor = site.floorCapM2 < base.metrics.gfaM2;
  let last = fail(poor ? 'Too little money for terraces.' : 'The land is too shallow for terraces.');
  const tryOn = (blocks: readonly Building[], capM2: number): DesignResult | null => {
    const buildings = stepLow(site, { ...base, buildings: blocks }, capM2);
    if (!buildings) return null;
    const totalM2 = buildings.reduce((s, b) => s + byArea(b.floors).reduce((x, y) => x + y, 0), 0);
    last = verify(site, { regime: 'low', buildings, ground: base.ground }, {
      id: 'C', variant: 'Stepped terraces', note: null, stoppedBy: totalM2 > base.metrics.gfaM2 * NEAR_BEST ? base.stoppedBy : 'MIN_PLATE',
    });
    return last.ok ? last : null;
  };
  for (let i = 0, capM2 = base.metrics.gfaM2; i < TRIES; i++, capM2 *= LESS) {
    const r = tryOn(base.buildings, capM2);
    if (!r) continue;
    if (r.ok && r.design.metrics.gfaM2 <= site.floorCapM2) return r;
    break;
  }
  if (!poor) return last;
  for (let n = floorsOfAll(base.buildings); n > FEWEST_STEPS; n--) {
    const blocks = withFloors(site, base.buildings, n);
    const r = blocks && tryOn(blocks, site.floorCapM2);
    if (r?.ok) return { ok: true, design: { ...r.design, stoppedBy: 'BUDGET' } };
  }
  return fail('Too little money for terraces.');
}

/** The podium's outline all the way up, each floor `stepM` further from the road than the one below. */
function stackHigh(site: Site, base: Design, envelope: Envelope, capM2: number): Building[] | null {
  const { v } = axesOf(site);
  const [{ floors, topM, deckM }] = base.buildings;
  const upstandM = topM - deckM;
  const ground = floors[0].plate;
  const [front] = extent(ground, v);
  const { podium, tower } = TOWER_FLOOR_M[site.use];
  const shops = shopFloors(site);
  const heightOf = (i: number, keep: number) => (i < shops ? GROUND_M : i < keep ? podium : tower);

  /** Rough floor areas for one depth of terrace, to choose between them quickly. */
  const areasFor = (stepM: number, keep: number): number[] => {
    const areas: number[] = [];
    let total = 0;
    for (let i = 0; i < MAX_FLOORS; i++) {
      const plate = roughClip(ground[0], v, front + Math.max(0, i - keep + 1) * stepM);
      const m2 = plate.outer.length > 2 ? polygonArea(plate) : 0;
      if (m2 < HIGH_PLATE_M2 || total + m2 > capM2) break;
      areas.push(m2);
      total += m2;
    }
    return areas;
  };
  let choice: { stepM: number; keep: number; m2: number } | null = null;
  const all = STEPS_M.flatMap((stepM) => {
    for (let keep = Math.max(1, shops); keep <= MAX_BASE; keep++) {
      const areas = areasFor(stepM, keep);
      if (areas.length < keep + FEWEST_STEPS) return [];
      const top = areas.reduce((s, _, i) => s + heightOf(i, keep), upstandM);
      const uses = assignUses(site, areas, top, 'tower');
      if (uses && uses.lastIndexOf('parking') < keep) return [{ stepM, keep, m2: areas.reduce((s, a) => s + a, 0) }];
    }
    return [];
  });
  const most = Math.max(0, ...all.map((o) => o.m2));
  choice = all.find((o) => o.m2 >= most * NEAR_BEST) ?? null;
  if (!choice) return null;

  const { stepM, keep } = choice;
  const levels: Level[] = [];
  let [z0, total] = [0, 0];
  for (let i = 0; i < MAX_FLOORS; i++) {
    const heightM = heightOf(i, keep);
    const back = Math.max(0, i - keep + 1) * stepM;
    let plate: Region = back ? largest(beyond(ground, v, front + back)) : ground;
    const top = z0 + heightM + upstandM;
    if (!envelope.clears(plate, top)) plate = largest(intersect(plate, envelope.regionAtTop(top)));
    const m2 = regionArea(plate);
    if (m2 < HIGH_PLATE_M2 || total + m2 > capM2 + 1) break;
    levels.push({ z0, heightM, plate });
    z0 += heightM;
    total += m2;
  }
  // Every floor lies inside the one below, so if the top one is wide enough they all are.
  while (levels.length && !wideEnough(levels.at(-1)!.plate, HIGH_WIDTH_M)) z0 -= levels.pop()!.heightM;
  if (levels.length < keep + FEWEST_STEPS) return null;
  const uses = assignUses(site, byArea(levels), z0 + upstandM, 'tower');
  return uses && [{ id: 'C', floors: floorsOf(levels, uses), deckM: z0, topM: z0 + upstandM }];
}

/** Low blocks keep their outlines and heights, and their upper floors step back. */
function stepLow(site: Site, base: Design, capM2: number): Building[] | null {
  const { v } = axesOf(site);
  const stepped = (stepM: number): { buildings: Building[]; m2: number; steps: number } => {
    let [m2, steps] = [0, 0];
    const buildings = base.buildings.flatMap((b, k): Building[] => {
      const upstandM = b.topM - b.deckM;
      const [front] = extent(b.floors.at(-1)!.plate, v);
      for (let keep = Math.max(1, shopFloors(site)); keep <= b.floors.length; keep++) {
        const levels: Level[] = [];
        for (const [i, f] of b.floors.entries()) {
          const back = Math.max(0, i - keep + 1) * stepM;
          const plate = back ? beyond(f.plate, v, front + back).filter((p) => polygonArea(p) >= PIECE_M2 && wideEnough([p], LOW_WIDTH_M)) : f.plate;
          if (!plate.length || regionArea(plate) < LOW_PLATE_M2) break;
          levels.push({ z0: f.z0, heightM: f.heightM, plate });
        }
        const deckM = levels.at(-1)!.z0 + levels.at(-1)!.heightM;
        const uses = assignUses(site, byArea(levels), deckM + upstandM, 'low');
        if (!uses) continue;
        if (uses.lastIndexOf('parking') >= keep) continue;
        const roof = levels.at(-1)!.plate;
        const parapets = b.parapets ? onOld(roof, b.parapets) : [];
        m2 += byArea(levels).reduce((s, a) => s + a, 0);
        steps = Math.max(steps, levels.length - keep);
        return [{ id: `C${k + 1}`, floors: floorsOf(levels, uses), deckM, topM: deckM + upstandM, ...(parapets.length && { parapets }) }];
      }
      return [];
    });
    return { buildings, m2, steps };
  };
  const all = STEPS_M.map(stepped).filter((o) => o.buildings.length === base.buildings.length && o.steps >= FEWEST_STEPS && o.m2 <= capM2 + 1);
  const most = Math.max(0, ...all.map((o) => o.m2));
  return all.find((o) => o.m2 >= most * 0.85)?.buildings ?? null;
}

/** The edges of a smaller roof that still stand where the old roof had a solid wall. */
function onOld(roof: Region, walls: readonly Segment[]): Segment[] {
  return roof.flatMap((p) => ringEdges(p.outer)).filter(([a, b]) => {
    const middle: Vec2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    return distanceToChain(middle, walls) < 0.05;
  });
}
