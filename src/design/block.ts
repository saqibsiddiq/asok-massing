// Design B: blocks with a deck under 23 m around a garden, BLUEPRINT.md section 4. The same builder
// replaces Design A where a tower is not possible, there with as much floor space as fits.
import { intersect, polygonArea, regionArea, shrink, subtract, union } from '../geom/boolean.ts';
import { capsule } from '../geom/offset.ts';
import { distanceToChain, ringEdges } from '../geom/ring.ts';
import type { Region, Segment, Vec2 } from '../geom/types.ts';
import { BLANK_PARAPET_M, openSpaceNeeds, REAR_PASSAGE_M, sideSetback, zoneLimits } from '../rules/limits.ts';
import type { Building, Floor, Site } from '../rules/types.ts';
import { makeEnvelope, wallLine } from '../solve/envelope.ts';
import type { Envelope } from '../solve/envelope.ts';
import { assignUses, byArea, floorsOf, GROUND_M, shopFloors, verify, withinPlanUse } from './common.ts';
import type { Design, DesignResult, StopReason } from './common.ts';
import { axesOf, before, cutPosition, extent, FAR_AWAY, isWide, largest, slab } from './shape.ts';

const TYPICAL = { condo: { heightM: 3, floors: 7 }, office: { heightM: 3.6, floors: 6 }, retail: { heightM: 4.5, floors: 5 }, mixed: { heightM: 3, floors: 7 }, hotel: { heightM: 3.6, floors: 6 } };
const DECK_M = 22.5; // the highest roof deck of every kind of low building
/** Floors in all, with this many of them shops. */
const mixedFloors = (shops: number) => shops + Math.floor((DECK_M - shops * GROUND_M) / TYPICAL.mixed.heightM + 1e-9);
const UPSTAND_M = 0.4;
const BLOCK_GFA_M2 = 9900;
const MIN_PLATE_M2 = 120;
const [MIN_DEPTH, MAX_DEPTH] = [8, 18]; // a block lit from both sides
const SOLID_DEPTH = 24;
const COURT_M = 6;
const GAP_M = 6.01;
const DRIVE_M = 6;
const PASSAGE_HEIGHT_M = 5;
const SPARE_COVER = 0.25; // more unused than this and we try separate blocks
const MIN_CELL_M = 14;
const MAX_CELLS = 6;
const GRID_TRIES = 4;
const NEAR_ENOUGH = 0.9; // share of a very small budget that is worth no more searching
const FEWEST_FLOORS = 2; // a budget takes floors off down to this, and only then ground

const CLOSE_COVER = 0.04; // the same when the user chose how much to leave open, to land near that

type Kind = 'ring' | 'u' | 'l' | 'bar' | 'solid';
const NAMES: Record<Kind, string> = {
  ring: 'Courtyard block', u: 'U-shaped block', l: 'L-shaped block', bar: 'Bar with rear garden', solid: 'Low-rise bar',
};
interface Shape { kind: Kind; plate: Region; court: Region }

/** Largest value in [lo, hi] for which `ok` holds, given that it holds up to some point. */
function largestThat(lo: number, hi: number, ok: (t: number) => boolean): number | null {
  if (!ok(lo)) return null;
  if (ok(hi)) return hi;
  for (let i = 0; i < 7; i++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Most floors of shops that leave room for their parking and at least one floor of homes, on floors of this size. */
export function mostLowShops(site: Site, plateM2: number): number {
  let n = 1;
  while (n * GROUND_M < DECK_M) {
    const more = { ...site, shopFloors: n + 1 };
    if (!assignUses(more, Array<number>(mixedFloors(n + 1)).fill(plateM2), DECK_M + UPSTAND_M, 'low')) break;
    n++;
  }
  return n;
}

/** Roof edges closer to a blank-wall boundary than a wall with windows may be. */
function parapetsOn(site: Site, roof: Region): Segment[] {
  const near = site.edges.filter((_, i) => { const k = site.kinds[i]; return k.kind === 'neighbour' && k.wall === 'blank'; });
  const limit = sideSetback('openings', 23);
  return roof.flatMap((p) => ringEdges(p.outer)).filter(([a, b]) => {
    const middle: Vec2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    return distanceToChain(middle, near) < limit;
  });
}

/** The same blocks on the same ground with at most `most` floors, or null when their parking no longer works out. */
export function withFloors(site: Site, buildings: readonly Building[], most: number): Building[] | null {
  const out: Building[] = [];
  for (const { id, floors, deckM, topM } of buildings) {
    const levels = floors.slice(0, most).map(({ z0, heightM, plate }) => ({ z0, heightM, plate }));
    const last = levels[levels.length - 1];
    const [newDeckM, upstandM] = [last.z0 + last.heightM, topM - deckM];
    const uses = assignUses(site, byArea(levels), newDeckM + upstandM, 'low');
    if (!uses) return null;
    const parapets = upstandM > UPSTAND_M + 0.01 ? parapetsOn(site, last.plate) : [];
    out.push({ id, floors: floorsOf(levels, uses), deckM: newDeckM, topM: newDeckM + upstandM, ...(parapets.length && { parapets }) });
  }
  return out;
}
export const floorsOfAll = (buildings: readonly Building[]) => Math.max(...buildings.map((b) => b.floors.length));

/** The ground is chosen first, by the law and the garden. A budget then takes floors off, and never moves the garden. */
export function designLow(site: Site, id: 'A' | 'B', note: string | null): DesignResult {
  const full = withinPlanUse({ ...site, floorCapM2: Infinity }, (planCap) => lowWithin(site, id, note, planCap));
  if (!full.ok || full.design.metrics.gfaM2 <= site.floorCapM2) return full;
  const { design } = full;
  const fewest = Math.max(FEWEST_FLOORS, shopFloors(site) + 1);
  for (let n = floorsOfAll(design.buildings) - 1; n >= fewest; n--) {
    const buildings = withFloors(site, design.buildings, n);
    if (!buildings || buildings.reduce((s, b) => s + byArea(b.floors).reduce((x, y) => x + y, 0), 0) > site.floorCapM2) continue;
    const r = verify(site, { regime: 'low', buildings, ground: design.ground }, { id, variant: design.variant, stoppedBy: 'BUDGET', note });
    if (r.ok) return r;
  }
  // Not even the fewest floors can be paid for on that ground, so the building has to cover less of it.
  const gfa = (r: DesignResult) => (r.ok ? r.design.metrics.gfaM2 : 0);
  const at = (n?: number) => withinPlanUse(site, (planCap) => lowWithin(site, id, note, planCap, n));
  let best = at(fewest);
  for (const n of [fewest + 1, fewest + 2, undefined]) {
    if (gfa(best) > site.floorCapM2 * NEAR_ENOUGH) break;
    const r = at(n);
    if (gfa(r) > gfa(best)) best = r;
  }
  return best.ok ? { ok: true, design: { ...best.design, stoppedBy: 'BUDGET' } } : best;
}

function lowWithin(site: Site, id: 'A' | 'B', note: string | null, planCap: number, atMost = Infinity): DesignResult {
  const axes = axesOf(site);
  const { u, v } = axes;
  const { heightM: typicalM, floors: usualFloors } = TYPICAL[site.use];
  const shops = shopFloors(site);
  // Each extra floor of shops is taller than the floor of homes it replaces.
  const floorCount = Math.min(atMost, site.use === 'mixed' ? mixedFloors(shops) : usualFloors);
  const wish = site.openShare ?? 0;
  const plot: Region = [{ outer: site.ring, holes: [] }];
  const failure = (reason: string): DesignResult => ({ ok: false, reason, failed: [] });

  /** A plate of at most `limitM2` in one cell, or null when this kind of shape does not fit. */
  const shapeIn = (cell: Region, kind: Kind, limitM2: number): Shape | null => {
    const [u0, u1] = extent(cell, u);
    const [v0] = extent(cell, v);
    const finish = (court: Region): Shape | null => {
      const plate = largest(subtract(cell, court));
      return plate.length && regionArea(plate) >= MIN_PLATE_M2 ? { kind, plate, court } : null;
    };
    if (kind === 'bar' || kind === 'solid') {
      const deepest = kind === 'solid' ? SOLID_DEPTH : MAX_DEPTH;
      const within = cutPosition(cell[0], [-v[0], -v[1]], limitM2); // front part holding the limit
      const depth = Math.min(deepest, -within - v0 - 0.01);
      if (depth >= MIN_DEPTH) {
        const plate = largest(before(cell, v, v0 + depth));
        return plate.length && regionArea(plate) >= MIN_PLATE_M2 && isWide(plate, 6) ? { kind, plate, court: [] } : null;
      }
      // A long frontage would make the bar too thin, so keep the depth and shorten it instead.
      const strip = largest(before(cell, v, v0 + 14));
      if (!strip.length) return null;
      const middle = (u0 + u1) / 2;
      const cutTo = (half: number) => largest(intersect(strip, slab(axes, middle - half, middle + half, -FAR_AWAY, FAR_AWAY)));
      const half = largestThat(6, (u1 - u0) / 2, (h) => regionArea(cutTo(h)) <= limitM2);
      const plate = half === null ? [] : cutTo(half);
      return plate.length && regionArea(plate) >= MIN_PLATE_M2 ? { kind, plate, court: [] } : null;
    }
    const courtAt = (depth: number): Region => {
      if (kind === 'ring') return shrink(cell, depth);
      const right = kind === 'u' ? u1 - depth : FAR_AWAY;
      return right - (u0 + depth) < COURT_M ? [] : intersect(cell, slab(axes, u0 + depth, right, v0 + depth, FAR_AWAY));
    };
    // Deeper blocks cover more. Take the deepest that keeps the court wide and the plate within limits.
    const cellM2 = regionArea(cell);
    const fits = (depth: number) => {
      const court = courtAt(depth);
      return court.length > 0 && cellM2 - regionArea(court) <= limitM2 && isWide(court, COURT_M);
    };
    const depth = largestThat(MIN_DEPTH, MAX_DEPTH, fits);
    return depth === null ? null : finish(courtAt(depth));
  };

  interface Base { envelope: Envelope; main: Region; parapet: boolean }
  const isBlank = (i: number) => {
    const kind = site.kinds[i];
    return kind.kind === 'neighbour' && kind.wall === 'blank';
  };
  const governing = new Set(site.governing.edges);
  const baseFor = (parapet: boolean): Base => {
    const envelope = makeEnvelope(site, 'low', (metres, i) => {
      // Without the parapet a blank wall has to stand as far back as one with windows.
      if (isBlank(i)) return parapet ? metres : sideSetback('openings', 23);
      // Shops and offices need a clear passage behind them, even along a rear road.
      return site.use !== 'condo' && !governing.has(i) ? REAR_PASSAGE_M : metres;
    });
    return { parapet, envelope, main: largest(wallLine(site, envelope)) };
  };

  /** Ground along the boundaries that face away from the road, and along all but the main road. */
  const strip = (edge: Segment) => ({ outer: capsule(edge, 3.5), holes: [] });
  const allStrips: Region = site.edges.filter((_, i) => !governing.has(i)).map(strip);
  const rearStrips: Region = site.edges.flatMap((edge, i) => {
    const [a, b] = edge;
    const outward = ((b[1] - a[1]) * v[0] - (b[0] - a[0]) * v[1]) / Math.hypot(b[0] - a[0], b[1] - a[1]);
    return outward > 0.1 && !governing.has(i) ? [strip(edge)] : [];
  });

  /** Lays out blocks on a grid of cells and builds them. Reports how much of the allowance is used. */
  const layOut = (base: Base, nx: number, ny: number, kinds: readonly Kind[]): DesignResult => {
    const first = tryLayout(base, nx, ny, kinds, rearStrips);
    if (first.ok || first.failed.join() !== 'REAR_PASSAGE') return first;
    return tryLayout(base, nx, ny, kinds, allStrips); // a jagged rear needs the passage to come round the sides
  };

  const tryLayout = (
    { envelope, main, parapet }: Base, nx: number, ny: number, kinds: readonly Kind[], strips: Region,
  ): DesignResult => {
    if (!main.length) return failure('The setbacks use up the whole plot.');
    const [u0, u1] = extent(main, u);
    const [v0, v1] = extent(main, v);
    const [cw, cd] = [(u1 - u0 - (nx - 1) * GAP_M) / nx, (v1 - v0 - (ny - 1) * GAP_M) / ny];
    const column = (i: number) => u0 + i * (cw + GAP_M);
    const row = (j: number) => v0 + j * (cd + GAP_M);
    const cells: { cell: Region; i: number; j: number }[] = [];
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const cell = nx * ny === 1 ? main
          : largest(intersect(main, slab(axes, column(i), column(i) + cw, row(j), row(j) + cd)));
        if (cell.length && regionArea(cell) >= MIN_PLATE_M2 && isWide(cell, MIN_DEPTH)) cells.push({ cell, i, j });
      }
    }
    if (!cells.length) return failure('No block of at least 120 m² fits.');
    const cellTotal = cells.reduce((s, c) => s + regionArea(c.cell), 0);
    const upstandM = parapet ? BLANK_PARAPET_M : UPSTAND_M;
    const several = cells.length > 1;

    // Cover as much as open space allows, then give some back if the planting falls short.
    const leftOpenM2 = Math.max(wish * site.landM2, openSpaceNeeds(site.openFromM2, 0, site.use).landShareM2);
    let coverM2 = Math.min(
      site.landM2 - leftOpenM2, site.landM2 / (1 + zoneLimits(site).osrMin * floorCount), planCap / floorCount) - 1;
    let last: DesignResult = failure('No block of at least 120 m² fits.');
    for (let pass = 0; pass < 5 && coverM2 >= MIN_PLATE_M2; pass++) {
      const shapes = cells.map(({ cell }) => {
        const limit = Math.min(BLOCK_GFA_M2 / floorCount, (coverM2 * regionArea(cell)) / cellTotal);
        for (const kind of kinds) {
          const shape = shapeIn(cell, kind, limit);
          if (shape) return shape;
        }
        return null;
      });
      const placed = shapes.flatMap((shape, k) => (shape ? [{ shape, ...cells[k] }] : []));
      if (!placed.length) return last;

      // Vehicles come in between two columns, or else through the front blocks.
      const lastRow = row(Math.max(...placed.map((p) => p.j)));
      let drive: Region;
      if (nx > 1) {
        const left = column(Math.floor(nx / 2)) - GAP_M;
        drive = slab(axes, left, left + GAP_M, -FAR_AWAY, ny > 1 ? lastRow : v0 + 12);
      } else {
        const first = placed[0].shape;
        const [a, b] = extent(first.plate, u);
        const centre = first.court.length ? (extent(first.court, u)[0] + extent(first.court, u)[1]) / 2 : (a + b) / 2;
        const strip = (to: number) => slab(axes, centre - DRIVE_M / 2, centre + DRIVE_M / 2, -FAR_AWAY, to);
        const inCourt = intersect(first.court, strip(FAR_AWAY));
        const [f0, f1] = extent(first.plate, v);
        drive = strip(ny > 1 && several ? lastRow : inCourt.length ? extent(inCourt, v)[0] : (f0 + f1) / 2);
      }
      const passesUnder = nx === 1 && (placed[0].shape.court.length > 0 || several);

      const buildings: Building[] = [];
      for (const [k, { shape, j }] of placed.entries()) {
        const levels: Omit<Floor, 'use' | 'index'>[] = [];
        const cutPlate = passesUnder && !(several && row(j) === lastRow)
          ? subtract(shape.plate, drive).filter((p) => polygonArea(p) >= 20) : shape.plate;
        const known = new Map<Region, Map<Region, Region>>();
        let z0 = 0;
        for (let f = 0; f < floorCount; f++) {
          const heightM = f < shops ? GROUND_M : typicalM;
          const from = z0 < PASSAGE_HEIGHT_M ? cutPlate : shape.plate;
          const allowed = envelope.underPlane(z0 + heightM + upstandM);
          let plate = from;
          if (allowed !== envelope.base) {
            const seen = known.get(from) ?? known.set(from, new Map()).get(from)!;
            plate = seen.get(allowed) ?? intersect(from, allowed).filter((p) => polygonArea(p) >= 60 && isWide([p], 6));
            seen.set(allowed, plate);
          }
          if (!plate.length || regionArea(plate) < MIN_PLATE_M2) break;
          levels.push({ z0, heightM, plate });
          z0 += heightM;
        }
        const uses = assignUses(site, byArea(levels), z0 + upstandM, 'low');
        if (!uses) continue;
        const roof = levels[levels.length - 1].plate;
        const parapets = parapet ? parapetsOn(site, roof) : [];
        buildings.push({
          id: `${id}${k + 1}`, floors: floorsOf(levels, uses), deckM: z0, topM: z0 + upstandM,
          ...(parapets.length && { parapets }),
        });
      }
      if (!buildings.length) return last;

      // Ground: everything uncovered is planted, except the drive and the passage behind each row.
      const footprint = union(buildings.flatMap((b) => [...new Set(b.floors.map((f) => f.plate))].flat()));
      const open = subtract(plot, footprint);
      const driveway = intersect(open, drive);
      const behind = site.use === 'condo' ? [] : intersect(subtract(plot, cells.flatMap((c) => c.cell)),
        union([...strips, ...Array.from({ length: ny - 1 }, (_, j) =>
          slab(axes, -FAR_AWAY, FAR_AWAY, row(j) + cd, row(j + 1))).flat()]));
      const notPlanted = union([...driveway, ...behind]);
      const planted = notPlanted.length ? subtract(open, notPlanted) : open;
      const plates = buildings.map((b) => regionArea(b.floors[b.floors.length - 1].plate));
      const stoppedBy: StopReason = plates.some((p) => p * floorCount > BLOCK_GFA_M2 * 0.97) ? 'BUILDING_10000'
        : plates.reduce((s, p) => s + p, 0) > coverM2 * 0.97
          ? (coverM2 + 1 >= planCap / floorCount ? 'PLAN_USE_10000' : wish * site.landM2 >= leftOpenM2 ? 'YOUR_GARDEN' : 'OPEN_SPACE') : 'DECK_23M';
      last = verify(site, {
        regime: 'low', buildings,
        ground: { fireRoad: [], drive: driveway, planted, rearPassage: behind, basement: [] },
      }, { id, variant: buildings.length > 1 ? `${buildings.length} separate blocks` : NAMES[placed[0].shape.kind], stoppedBy, note });
      if (last.ok) return last;
      // More garden only helps when open space or planting is what failed.
      if (!last.failed.every((r) => r === 'PLANTED' || r === 'OSR' || r === 'OPEN_MIN')) return last;
      coverM2 *= 0.92;
    }
    return last;
  };

  const best = (base: Base): DesignResult => {
    const kinds: Kind[] = ['ring', 'u', 'l', 'bar', 'solid'];
    let single = layOut(base, 1, 1, kinds);
    for (let k = 1; !single.ok && k < kinds.length; k++) {
      const next = layOut(base, 1, 1, kinds.slice(k)); // a shape that fits but breaks a rule gives way to the next
      if (next.ok) single = next;
    }
    if (single.ok && (single.design.variant === NAMES.l || single.design.variant === NAMES.bar)) {
      for (const kind of ['bar', 'solid'] as const) { // on a small plot a plain bar can hold more
        const bar = layOut(base, 1, 1, [kind]);
        if (bar.ok && single.ok && bar.design.metrics.gfaM2 > single.design.metrics.gfaM2) single = bar;
      }
    }
    const { main } = base;
    if (!main.length) return single;
    const coverable = Math.min(regionArea(main), site.landM2 - Math.max(wish * site.landM2, openSpaceNeeds(site.openFromM2, 0, site.use).landShareM2), planCap / floorCount);
    const used = single.ok ? single.design.metrics.landM2 - single.design.metrics.openProvidedM2 : 0;
    if (used >= coverable * (1 - (wish ? CLOSE_COVER : SPARE_COVER))) return single;

    const [u0, u1] = extent(main, u);
    const [v0, v1] = extent(main, v);
    const size = (length: number, n: number) => (length - (n - 1) * GAP_M) / n;
    const grids: { nx: number; ny: number; cover: number }[] = [];
    for (let nx = 1; nx <= MAX_CELLS; nx++) {
      for (let ny = 1; ny <= MAX_CELLS; ny++) {
        const [w, d] = [size(u1 - u0, nx), size(v1 - v0, ny)];
        if (nx * ny === 1 || Math.min(w, d) < MIN_CELL_M) continue;
        const fill = regionArea(main) / ((u1 - u0) * (v1 - v0)); // how much of its bounding box the plot fills
        grids.push({ nx, ny, cover: Math.min(coverable, nx * ny * Math.min(BLOCK_GFA_M2 / floorCount, w * d * fill * 0.95)) });
      }
    }
    // Most ground covered first, then the fewest blocks.
    grids.sort((a, b) => (Math.abs(b.cover - a.cover) > coverable * 0.03 ? b.cover - a.cover : a.nx * a.ny - b.nx * b.ny));
    let choice = single;
    for (const { nx, ny } of grids.slice(0, GRID_TRIES)) {
      const next = layOut(base, nx, ny, kinds);
      if (next.ok && (!choice.ok || next.design.metrics.gfaM2 > choice.design.metrics.gfaM2)) choice = next;
      if (choice.ok && choice !== single) break;
    }
    return choice;
  };

  const plain = best(baseFor(false));
  if (!site.kinds.some((_, i) => isBlank(i))) return plain;
  // Closer to the blank side with a 1.8 m parapet, if that earns floor space worth having.
  const closer = best(baseFor(true));
  const gfa = (r: DesignResult) => (r.ok ? (r.design as Design).metrics.gfaM2 : 0);
  return gfa(closer) > gfa(plain) * 1.01 ? closer : plain;
}
