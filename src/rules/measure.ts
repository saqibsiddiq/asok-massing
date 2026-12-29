import { erode, intersect, regionArea, subtract, union } from '../geom/boolean.ts';
import { distanceToChain, distanceToSegment, ringEdges } from '../geom/ring.ts';
import type { Region, Ring, Segment, Vec2 } from '../geom/types.ts';

const cross = (a: Vec2, b: Vec2, c: Vec2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

function segmentGap(s: Segment, t: Segment): number {
  const [a, b] = s;
  const [c, d] = t;
  if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return 0;
  return Math.min(
    distanceToSegment(a, t), distanceToSegment(b, t), distanceToSegment(c, s), distanceToSegment(d, s),
  );
}

export function insideRing([x, y]: Vec2, ring: Ring): boolean {
  let inside = false;
  for (let i = 0; i < ring.length; i++) { // no edge list: the fire road's outline has hundreds of corners
    const a = ring[i];
    const b = ring[i + 1 === ring.length ? 0 : i + 1];
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Smallest distance between two filled outlines; 0 when they overlap. */
export function ringGap(a: Ring, b: Ring): number {
  if ((b.length && insideRing(b[0], a)) || (b.length > 2 && insideRing(a[0], b))) return 0;
  let best = Infinity;
  for (const s of ringEdges(a)) for (const t of ringEdges(b)) best = Math.min(best, segmentGap(s, t));
  return best;
}

/** Smallest distance from a region's outline to a chain of segments. Infinity for an empty region. */
export function gapToChain(region: Region, chain: readonly Segment[]): number {
  let best = Infinity;
  for (const p of region) {
    for (const s of ringEdges(p.outer)) for (const t of chain) best = Math.min(best, segmentGap(s, t));
  }
  return best;
}

export function regionGap(a: Region, b: Region): number {
  let best = Infinity;
  for (const p of a) for (const q of b) best = Math.min(best, ringGap(p.outer, q.outer));
  return best;
}

/** Room given back for snapping and arc rounding when testing that something of a set width fits. */
const WIDTH_SLACK_M = 0.02;

/** True when a disc `widthM` across can travel a closed loop around each building inside `free`. */
export function loopFits(free: Region, buildings: readonly Region[], widthM: number): boolean {
  const track = erode(free, (widthM - WIDTH_SLACK_M) / 2);
  return buildings.every((building) => building.every((b) =>
    track.some((t) => t.holes.some((h) => b.outer.every((p) => insideRing(p, h))))));
}

/** Unit vector from a road edge into the plot, which is counter-clockwise. */
const inwardOf = (edge: Segment): Vec2 => {
  const [x, y] = direction(edge);
  return [-y, x];
};

/**
 * True when a disc `widthM` across can travel over `free` ground from the road to each building. The road itself
 * counts as clear, so a building 6 m behind a wide frontage is reached straight from it.
 */
export function accessFits(free: Region, buildings: readonly Region[], road: readonly Segment[], widthM: number): boolean {
  if (!road.length) return false;
  const reach = (widthM - WIDTH_SLACK_M) / 2;
  const onRoad = road.map((edge) => {
    const [[a, b], [x, y]] = [edge, inwardOf(edge)];
    return { outer: [a, [a[0] - x * widthM, a[1] - y * widthM], [b[0] - x * widthM, b[1] - y * widthM], b] as Ring, holes: [] };
  });
  const track = erode(union([...free, ...onRoad]), reach);
  const TOUCH_M = 0.1;
  const fromRoad = track.filter((t) => gapToChain([t], road) <= TOUCH_M || road.some(([a]) => insideRing(a, t.outer)));
  return buildings.every((b) => fromRoad.some((t) => regionGap([t], b) <= reach + TOUCH_M));
}

/**
 * The straight strip `widthM` wide from a road edge to the building that crosses the least of `avoid`.
 * Null when no straight strip stays on the plot.
 */
export function straightAccess(
  plot: Ring, plate: Region, road: readonly Segment[], widthM: number, avoid: Region,
): { strip: Region; lostM2: number } | null {
  const PLACES = 5;
  let best: { strip: Region; lostM2: number } | null = null;
  for (const edge of road) {
    const [along, inward] = [direction(edge), inwardOf(edge)];
    const length = Math.hypot(edge[1][0] - edge[0][0], edge[1][1] - edge[0][1]);
    if (length < widthM) continue;
    const at = (s: number, t: number): Vec2 =>
      [edge[0][0] + along[0] * s + inward[0] * t, edge[0][1] + along[1] * s + inward[1] * t];
    const start = dot(edge[0], inward);
    const strip = (s: number, depth: number): Region =>
      [{ outer: [at(s, 0), at(s + widthM, 0), at(s + widthM, depth), at(s, depth)], holes: [] }];
    const [e0, e1] = extentAlong(plate, along);
    const middle = (e0 + e1 - widthM) / 2 - dot(edge[0], along);
    const places = [middle, ...Array.from({ length: PLACES }, (_, i) => ((length - widthM) * i) / (PLACES - 1))];
    for (const place of places) {
      const s = Math.min(length - widthM, Math.max(0, place));
      const met = intersect(plate, strip(s, 1000));
      if (!met.length) continue;
      const depth = extentAlong(met, inward)[0] - start;
      if (depth <= 0) continue;
      const found = strip(s, depth);
      if (outsideArea(found, plot) > 0.1) continue;
      const lostM2 = avoid.length ? regionArea(intersect(found, avoid)) : 0;
      if (!best || lostM2 < best.lostM2 - 0.01) best = { strip: found, lostM2 };
      if (!lostM2) return best;
    }
  }
  return best;
}

const dot = (p: Vec2, d: Vec2) => p[0] * d[0] + p[1] * d[1];
export function extentAlong(region: Region, dir: Vec2): [min: number, max: number] {
  const values = region.flatMap((p) => p.outer.map((v) => dot(v, dir)));
  return [Math.min(...values), Math.max(...values)];
}

export function direction([a, b]: Segment): Vec2 {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
}

/** Where the line at `along` = c crosses a ring, measured along `inward` and sorted. */
function crossings(rings: readonly Ring[], along: Vec2, inward: Vec2, c: number): number[] {
  const out: number[] = [];
  for (const ring of rings) {
    for (const [a, b] of ringEdges(ring)) {
      const [da, db] = [dot(a, along) - c, dot(b, along) - c];
      if (da >= 0 !== db >= 0) out.push(dot(a, inward) + (da / (da - db)) * (dot(b, inward) - dot(a, inward)));
    }
  }
  return out.sort((x, y) => x - y);
}

/** True when a strip `widthM` wide passes behind every part of each building, as seen from the road. */
export function passageFits(free: Region, buildings: readonly Region[], road: Segment, widthM: number): boolean {
  const along = direction(road);
  const inward: Vec2 = [-along[1], along[0]]; // the plot is counter-clockwise, so left is inside
  const half = (widthM - WIDTH_SLACK_M) / 2;
  const SLACK_M = 0.05;
  const track = erode(free, half);
  if (!track.length) return false;
  return buildings.every((building) => {
    const [b0, b1] = extentAlong(building, along);
    const [from, to] = [b0 + half + SLACK_M, b1 - half - SLACK_M];
    const steps = Math.max(1, Math.ceil(to - from)); // about every metre
    const lines = Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps).map((c) => ({
      c, rear: crossings(building.map((p) => p.outer), along, inward, c).at(-1),
    }));
    return track.some((piece) => lines.every(({ c, rear }) =>
      rear === undefined || (crossings([piece.outer, ...piece.holes], along, inward, c).at(-1) ?? -Infinity) > rear));
  });
}

/** Widest strip for which `fits` holds, to about 5 cm. Used only to report a failing width. */
export function widest(fits: (widthM: number) => boolean, limitM: number): number {
  let [lo, hi] = [0, limitM];
  for (let i = 0; i < 7; i++) {
    const mid = (lo + hi) / 2;
    if (mid > 0.05 && fits(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Outline length facing the road within `maxM` of it, and the whole outer perimeter. */
export function roadFace(footprint: Region, chain: readonly Segment[], maxM: number) {
  const STEP_M = 0.5;
  let facingM = 0;
  let perimeterM = 0;
  for (const { outer } of footprint) {
    for (const [a, b] of ringEdges(outer)) {
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      perimeterM += length;
      const normal: Vec2 = [(b[1] - a[1]) / length, (a[0] - b[0]) / length];
      const steps = Math.ceil(length / STEP_M);
      for (let i = 0; i < steps; i++) {
        const t = (i + 0.5) / steps;
        const p: Vec2 = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
        const d = distanceToChain(p, chain);
        const ahead = distanceToChain([p[0] + normal[0] * 0.01, p[1] + normal[1] * 0.01], chain);
        // Walls turned more than 45 degrees from the road do not count as facing it.
        if (d <= maxM && (d - ahead) / 0.01 >= Math.SQRT1_2 - 1e-6) facingM += length / steps;
      }
    }
  }
  return { facingM, perimeterM };
}

/** Points along a ring, corners included, at most `stepM` apart. */
export const alongRing = (ring: Ring, stepM: number): Vec2[] =>
  ringEdges(ring).flatMap(([a, b]) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / stepM));
    return Array.from({ length: steps }, (_, i): Vec2 =>
      [a[0] + (i / steps) * (b[0] - a[0]), a[1] + (i / steps) * (b[1] - a[1])]);
  });

export const outsideArea = (region: Region, plot: Ring): number =>
  region.length ? regionArea(subtract(region, [{ outer: plot, holes: [] }])) : 0;

/** Union of many regions, skipping repeats of the same object. */
export const mergeAll = (regions: readonly Region[]): Region => union([...new Set(regions)].flat());
