// The only file that knows about the clipping library.
import { Clipper64, ClipperOffset, ClipType, EndType, FillRule, JoinType, PathType, PolyTree64 } from 'clipper2-ts';
import type { Path64, PolyPath64 } from 'clipper2-ts';
import { GRID_PER_M, signedArea } from './ring.ts';
import type { Polygon, Region, Ring } from './types.ts';

const toPath = (ring: Ring): Path64 =>
  ring.map(([x, y]) => ({ x: Math.round(x * GRID_PER_M), y: Math.round(y * GRID_PER_M) }));

function toRing(path: Path64, ccw: boolean): Ring {
  const ring: Ring = path.map((p) => [p.x / GRID_PER_M, p.y / GRID_PER_M]);
  return signedArea(ring) > 0 === ccw ? ring : [...ring].reverse();
}

const regionPaths = (region: Region) =>
  region.flatMap((p) => [toPath(p.outer), ...p.holes.map(toPath)]);

function collect(node: PolyPath64, out: Polygon[]): void {
  for (let i = 0; i < node.count; i++) {
    const outer = node.child(i);
    const holes: Ring[] = [];
    for (let j = 0; j < outer.count; j++) {
      const hole = outer.child(j);
      holes.push(toRing(hole.poly!, false));
      collect(hole, out); // islands inside a hole are separate polygons
    }
    out.push({ outer: toRing(outer.poly!, true), holes });
  }
}

function run(op: ClipType, subject: Region, clip: Path64[]): Region {
  if (!subject.length) return [];
  const clipper = new Clipper64();
  clipper.addPaths(regionPaths(subject), PathType.Subject);
  if (clip.length) clipper.addPaths(clip, PathType.Clip);
  const tree = new PolyTree64();
  if (!clipper.execute(op, FillRule.NonZero, tree)) throw new Error('Polygon clipping failed');
  const out: Polygon[] = [];
  collect(tree, out);
  return out;
}

/**
 * Moves every wall inwards by `metres`, keeping corners square. Fast, but a design choice only: it
 * under-measures at reflex corners, so legal distances use `keepAway` instead.
 */
export const shrink = (region: Region, metres: number): Region => inwards(region, metres, JoinType.Miter);

const ARC_GRID = 2; // largest gap between a true arc and its chords, in grid steps

/** Everything at least `metres` from the outline, holes included. Errs by up to 2 mm towards smaller. */
export const erode = (region: Region, metres: number): Region =>
  inwards(region, metres + ARC_GRID / GRID_PER_M, JoinType.Round);

/** The region without any part thinner than `metres`. The rest keeps its outline. */
export const withoutSlivers = (region: Region, metres: number): Region =>
  intersect(offsetBy(shrink(region, metres / 2), metres / 2, JoinType.Miter), region);

function inwards(region: Region, metres: number, join: JoinType): Region {
  return metres <= 0 ? region : offsetBy(region, -metres, join);
}

function offsetBy(region: Region, metres: number, join: JoinType): Region {
  if (!region.length) return region;
  const offset = new ClipperOffset(2, ARC_GRID);
  offset.addPaths(regionPaths(region), join, EndType.Polygon);
  const tree = new PolyTree64();
  offset.execute(metres * GRID_PER_M, tree);
  const out: Polygon[] = [];
  collect(tree, out);
  return out;
}

/** Subtracts the union of `rings`. Each ring must be counter-clockwise; they may overlap. */
export const subtractRings = (subject: Region, rings: readonly Ring[]): Region =>
  run(ClipType.Difference, subject, rings.map(toPath));

export const subtract = (a: Region, b: Region): Region =>
  run(ClipType.Difference, a, regionPaths(b));

export const intersect = (a: Region, b: Region): Region =>
  run(ClipType.Intersection, a, regionPaths(b));

/** Merges overlapping polygons into one clean region. */
export const union = (region: Region): Region => run(ClipType.Union, region, []);

export const polygonArea = (p: Polygon): number =>
  signedArea(p.outer) + p.holes.reduce((s, h) => s + signedArea(h), 0);

export const regionArea = (region: Region): number =>
  region.reduce((s, p) => s + polygonArea(p), 0);
