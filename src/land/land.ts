// Pieces of land: which ones there are, which touch, and what shape a plot may take on them.
import { intersect, regionArea, subtract, union, withoutSlivers } from '../geom/boolean.ts';
import { toLocal } from '../geom/projection.ts';
import { distanceToSegment, ringEdges, signedArea, snapRing } from '../geom/ring.ts';
import type { Frame, LngLat, Polygon, Region, Ring, Vec2 } from '../geom/types.ts';
import { insideRing } from '../rules/measure.ts';

export type NoGo =
  | 'school' | 'university' | 'hospital' | 'worship' | 'embassy' | 'government' | 'military' | 'park' | 'heritage' | 'utility' | 'public';
export type Look = 'cleared' | 'green' | 'carpark';

/** As written by scripts/build-land-data.mjs. Outlines are estimates, not title deeds. */
export interface PieceProps {
  id: string;
  kind: 'empty' | 'taken' | 'protected';
  name: string | null;
  areaM2: number;
  road?: string | null;
  roadTh?: string | null;
  frontM?: number;
  buildings?: number;
  tallestM?: number | null; // only when the map says how tall
  look?: Look;
  why?: NoGo;
  site?: boolean; // being built on
  open?: boolean; // a yard or strip with nothing on it
}
export interface Piece extends PieceProps { ring: Ring; holes: readonly Ring[]; at: LngLat } // holes: land of others it goes all round

type Box = readonly [number, number, number, number];
const boxOf = (ring: Ring): Box => {
  const [xs, ys] = [ring.map((p) => p[0]), ring.map((p) => p[1])];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
const solid = (ring: Ring): Polygon => ({ outer: ring, holes: [] });
const shape = (p: Piece): Polygon => ({ outer: p.ring, holes: p.holes });
const biggest = (region: Region): Polygon | null =>
  region.reduce<Polygon | null>((a, b) => (!a || signedArea(b.outer) > signedArea(a.outer) ? b : a), null);

/** Less than this under a plot is a rounding leftover, not land the plot uses. */
const TOUCH_M2 = 10;
/** How far a shape may be outside its land. Rounding and smoothing stay well under this. */
const SPILL_M2 = 1;
const SHARED_M = 2; // pieces that only meet at a corner are not next to each other

export interface Land {
  list: readonly Piece[];
  get(id: string): Piece | undefined;
  at(p: Vec2): Piece | null;
  /** Pieces a shape lies on, largest share first. */
  under(ring: Ring): Piece[];
  /** Pieces that share a border with any of these. */
  nextTo(ids: readonly string[]): Piece[];
}

interface Feature { properties: PieceProps; geometry: { coordinates: number[][][] } }

export function makeLand(frame: Frame, features: readonly Feature[]): Land {
  const list = features.map(({ properties, geometry }): Piece => {
    const corners = geometry.coordinates[0].slice(0, -1) as unknown as LngLat[];
    const turn = (ring: Ring, ccw: boolean) => (signedArea(ring) > 0 === ccw ? ring : [...ring].reverse());
    const [outer, ...holes] = geometry.coordinates.map((l) => snapRing(l.slice(0, -1).map((c) => toLocal(frame, c as unknown as LngLat))));
    const mean = (k: 0 | 1) => corners.reduce((s, c) => s + c[k], 0) / corners.length;
    return { ...properties, ring: turn(outer, true), holes: holes.map((h) => turn(h, false)), at: [mean(0), mean(1)] };
  });
  const byId = new Map(list.map((p) => [p.id, p]));
  const boxes = list.map((p) => boxOf(p.ring));

  // Neighbours share a border corner for corner, so matching sides finds them.
  const sides = new Map<string, Piece[]>();
  const sideKeys = (p: Piece) => [p.ring, ...p.holes].flatMap(ringEdges).filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) >= SHARED_M)
    .map(([a, b]) => [a.join(), b.join()].sort().join(' '));
  for (const p of list) for (const k of sideKeys(p)) sides.set(k, [...(sides.get(k) ?? []), p]);

  return {
    list,
    get: (id) => byId.get(id),
    at: (p) => list.find((piece, i) => {
      const [x0, y0, x1, y1] = boxes[i];
      return p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1 && insideRing(p, piece.ring) && !piece.holes.some((h) => insideRing(p, h));
    }) ?? null,
    under(ring) {
      const [x0, y0, x1, y1] = boxOf(ring);
      return list.flatMap((piece, i) => {
        const b = boxes[i];
        if (b[0] > x1 || b[2] < x0 || b[1] > y1 || b[3] < y0) return [];
        const m2 = regionArea(intersect([solid(ring)], [shape(piece)]));
        return m2 > TOUCH_M2 ? [{ piece, m2 }] : [];
      }).sort((a, b) => b.m2 - a.m2).map((x) => x.piece);
    },
    nextTo(ids) {
      const found = new Set<Piece>();
      for (const id of ids) {
        const piece = byId.get(id);
        if (piece) for (const k of sideKeys(piece)) for (const q of sides.get(k)!) if (!ids.includes(q.id)) found.add(q);
      }
      return [...found];
    },
  };
}

const HOLE_M2 = 20; // straightened borders can leave slivers; anything bigger is somebody else's land
const surrounds = (p: Polygon) => p.holes.some((h) => Math.abs(signedArea(h)) > HOLE_M2);

/** Everything these pieces cover, slivers between them included. */
export const ground = (pieces: readonly Piece[]): Region =>
  union(pieces.map(shape)).map((p) => ({ ...p, holes: p.holes.filter((h) => Math.abs(signedArea(h)) > HOLE_M2) }));

const KEEP_IN_M = 0.01;
const SMOOTH_M = 1;

/**
 * Drops corners that hardly matter, so there are fewer dots to handle. A corner that sticks out can go for up
 * to a metre, because that only gives land up. One that sticks in has to stay, or the plot would take land.
 */
export function tidy(ring: Ring): Ring {
  const out = [...ring];
  for (let dropped = true; dropped && out.length > 4;) {
    dropped = false;
    let [best, at] = [Infinity, -1];
    out.forEach((p, i) => {
      const [a, b] = [out[(i + out.length - 1) % out.length], out[(i + 1) % out.length]];
      const turn = (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]);
      const off = distanceToSegment(p, [a, b]);
      if (off <= (turn > 0 ? SMOOTH_M : KEEP_IN_M) && off < best) [best, at] = [off, i];
    });
    if (at >= 0) { out.splice(at, 1); dropped = true; }
  }
  return out;
}

export type Joined = { ok: true; ring: Ring } | { ok: false; why: 'APART' | 'SURROUNDS' };

/** One outline round a shape and more pieces. */
export function join(shapes: readonly (Ring | Piece)[]): Joined {
  const region = union(shapes.map((s) => ('ring' in s ? shape(s) : solid(s)))).filter((p) => signedArea(p.outer) > HOLE_M2);
  if (region.length !== 1) return { ok: false, why: 'APART' };
  if (surrounds(region[0])) return { ok: false, why: 'SURROUNDS' };
  return { ok: true, ring: tidy(region[0].outer) };
}

const GAP_M = 0.01; // saved corners are rounded to about a millimetre, which can leave a hair between neighbours

/** A plot on some pieces, with one more whole piece added. */
export function extend(ring: Ring, on: readonly Piece[], piece: Piece): Joined {
  const unused = withoutSlivers(subtract(ground(on), [solid(ring)]), GAP_M);
  const region = subtract(ground([...on, piece]), unused).filter((p) => signedArea(p.outer) > HOLE_M2);
  if (region.length !== 1) return { ok: false, why: 'APART' };
  if (surrounds(region[0])) return { ok: false, why: 'SURROUNDS' };
  return { ok: true, ring: tidy(region[0].outer) };
}

/** What is left of a plot without a piece, as its largest part. Null if nothing is, or if it would go all round the piece. */
export function without(ring: Ring, piece: Piece): Ring | null {
  const left = biggest(subtract([solid(ring)], [shape(piece)]));
  return left && !surrounds(left) && signedArea(left.outer) > TOUCH_M2 ? tidy(left.outer) : null;
}

export type Trimmed = { ok: true; ring: Ring; pieces: Piece[]; lostM2: number; lost: Piece[] } | { ok: false; why: 'NOTHING' | 'SURROUNDS' };

/** The part of a shape that lies on land somebody could buy. */
export function trim(land: Land, ring: Ring): Trimmed {
  const ccw = signedArea(ring) > 0 ? ring : [...ring].reverse();
  const all = land.under(ccw);
  let pieces = all.filter((p) => p.kind !== 'protected');
  let kept = ccw;
  // Cutting can leave only a crumb of a piece, which then has to go as well. Twice is enough to settle.
  for (let pass = 0; pass < 2; pass++) {
    const left = pieces.length ? biggest(intersect([solid(kept)], ground(pieces))) : null;
    if (!left || signedArea(left.outer) < TOUCH_M2) return { ok: false, why: 'NOTHING' };
    if (surrounds(left)) return { ok: false, why: 'SURROUNDS' };
    if (signedArea(kept) - signedArea(left.outer) < SPILL_M2) break;
    kept = tidy(left.outer);
    pieces = land.under(kept).filter((p) => p.kind !== 'protected');
  }
  const lostM2 = kept === ccw ? 0 : signedArea(ccw) - signedArea(kept);
  return { ok: true, ring: kept, pieces, lostM2, lost: all.filter((p) => p.kind === 'protected') };
}

export const isWithin = (ring: Ring, allowed: Region): boolean => regionArea(subtract([solid(ring)], allowed)) <= SPILL_M2;

const closest = (p: Vec2, [a, b]: readonly [Vec2, Vec2]): Vec2 => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return [a[0] + t * dx, a[1] + t * dy];
};

/** Where corner `i` ends up when pulled towards `to`: it slides along the border instead of crossing it. */
export function holdCorner(ring: Ring, i: number, to: Vec2, allowed: Region): Vec2 {
  const ways = signedArea(ring) > 0;
  const fits = (p: Vec2) => {
    const next = ring.map((v, k) => (k === i ? p : v));
    return isWithin(ways ? next : [...next].reverse(), allowed);
  };
  if (fits(to)) return to;
  let target = to;
  if (!allowed.some((poly) => insideRing(to, poly.outer) && !poly.holes.some((h) => insideRing(to, h)))) {
    let gap = Infinity;
    for (const poly of allowed) for (const r of [poly.outer, ...poly.holes]) for (const side of ringEdges(r)) {
      const p = closest(to, side);
      const d = Math.hypot(p[0] - to[0], p[1] - to[1]);
      if (d < gap) [gap, target] = [d, p];
    }
    if (fits(target)) return target;
  }
  // The corner itself is fine there, but a side would cut across somebody else's land. Go as far as that allows.
  let [lo, hi] = [0, 1];
  const from = ring[i];
  const part = (t: number): Vec2 => [from[0] + t * (target[0] - from[0]), from[1] + t * (target[1] - from[1])];
  for (let k = 0; k < 7; k++) {
    const mid = (lo + hi) / 2;
    if (fits(part(mid))) lo = mid; else hi = mid;
  }
  return part(lo);
}
