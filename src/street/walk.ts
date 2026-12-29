// Walking along the mapped streets: where you can go from here, and the best place to stand first.
import type { Vec2 } from '../geom/types.ts';
import type { Placed } from '../city/city.ts';
import type { Way } from '../city/roads.ts';

interface Node { at: Vec2; to: { node: number; way: number }[] }
export interface Streets { nodes: readonly Node[]; names: readonly (string | null)[]; main: readonly boolean[] }
/** A place on a street: `along` metres from node `a` on the way to node `b`. */
export interface Spot { a: number; b: number; along: number }

const ON_FOOT = /^(primary|secondary|tertiary|unclassified|residential|living_street|pedestrian|service)$/;
export const STEP_M = 9;

const between = (p: Vec2, q: Vec2) => Math.hypot(q[0] - p[0], q[1] - p[1]);
/** Compass direction in degrees, 0 to the north. */
export const headingTo = (from: Vec2, to: Vec2): number => ((Math.atan2(to[0] - from[0], to[1] - from[1]) * 180) / Math.PI + 360) % 360;
export const turnBetween = (a: number, b: number): number => ((b - a + 540) % 360) - 180;

export function makeStreets(ways: readonly Way[], blocked: (p: Vec2) => boolean): Streets {
  const nodes: Node[] = [];
  const known = new Map<string, number>();
  const nodeAt = (p: Vec2) => {
    const key = `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
    let i = known.get(key);
    if (i === undefined) { i = nodes.push({ at: p, to: [] }) - 1; known.set(key, i); }
    return i;
  };
  ways.forEach(({ props, line }, way) => {
    if (!ON_FOOT.test(props.highway) || props.elevated || props.tunnel) return;
    for (let i = 1; i < line.length; i++) {
      const long = between(line[i - 1], line[i]);
      if (long < 0.2) continue;
      // A path through a building or across the plot is no place to stand.
      const steps = Math.ceil(long / 3);
      if (Array.from({ length: steps + 1 }, (_, k): Vec2 => [line[i - 1][0] + ((line[i][0] - line[i - 1][0]) * k) / steps, line[i - 1][1] + ((line[i][1] - line[i - 1][1]) * k) / steps]).some(blocked)) continue;
      const [a, b] = [nodeAt(line[i - 1]), nodeAt(line[i])];
      nodes[a].to.push({ node: b, way });
      nodes[b].to.push({ node: a, way });
    }
  });
  return { nodes, names: ways.map((w) => w.props.name), main: ways.map((w) => /primary|secondary|tertiary/.test(w.props.highway)) };
}

export function placeOf({ nodes }: Streets, { a, b, along }: Spot): Vec2 {
  const [p, q] = [nodes[a].at, nodes[b].at];
  const t = along / (between(p, q) || 1);
  return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
}
const wayOf = ({ nodes }: Streets, { a, b }: Spot) => nodes[a].to.find((t) => t.node === b)!.way;
export const nameOf = (s: Streets, spot: Spot): string | null => s.names[wayOf(s, spot)];

export interface Exit { heading: number; name: string | null; to: Spot }
const AT_CORNER_M = 0.5;

/** Every way on from here, each a few steps long. Close to a corner that is every street that meets there. */
export function exits(s: Streets, spot: Spot): Exit[] {
  const long = between(s.nodes[spot.a].at, s.nodes[spot.b].at);
  const corner = spot.along < AT_CORNER_M ? spot.a : long - spot.along < AT_CORNER_M ? spot.b : null;
  const starts: Spot[] = corner !== null ? s.nodes[corner].to.map((t) => ({ a: corner, b: t.node, along: 0 }))
    : [spot, { a: spot.b, b: spot.a, along: long - spot.along }];
  const here = placeOf(s, spot);
  return starts.map((from) => {
    const to = go(s, from, STEP_M);
    return { heading: headingTo(here, placeOf(s, to)), name: nameOf(s, from), to };
  }).filter((e) => between(here, placeOf(s, e.to)) > 0.5);
}

/** Walks on, round bends in the street, and stops where streets meet or end. */
export function go(s: Streets, from: Spot, metres: number): Spot {
  let { a, b, along } = from;
  for (let left = metres, i = 0; i < 40; i++) {
    const long = between(s.nodes[a].at, s.nodes[b].at);
    if (along + left < long) return { a, b, along: along + left };
    left -= long - along;
    const on = s.nodes[b].to.filter((t) => t.node !== a);
    if (on.length !== 1 || left < 0.5) return { a, b, along: long };
    [a, b, along] = [b, on[0].node, 0];
  }
  return { a, b, along };
}

/** The spot on any street nearest to a place, within reach of it. */
export function nearest(s: Streets, p: Vec2, reachM = 60): Spot | null {
  let best: { d: number; spot: Spot } | null = null;
  s.nodes.forEach(({ at, to }, a) => {
    for (const { node: b } of to) {
      if (b < a) continue;
      const q = s.nodes[b].at;
      const long = between(at, q);
      const t = Math.min(1, Math.max(0, ((p[0] - at[0]) * (q[0] - at[0]) + (p[1] - at[1]) * (q[1] - at[1])) / (long * long)));
      const d = Math.hypot(p[0] - at[0] - t * (q[0] - at[0]), p[1] - at[1] - t * (q[1] - at[1]));
      if (d <= reachM && (!best || d < best.d)) best = { d, spot: { a, b, along: t * long } };
    }
  });
  return (best as { spot: Spot } | null)?.spot ?? null;
}

/** Whether a straight look from eye height to a point in the air is free of buildings. */
export function sees(blocks: readonly Placed[], [x, y, z]: readonly number[], [tx, ty, tz]: readonly number[]): boolean {
  const [x0, x1, y0, y1] = [Math.min(x, tx), Math.max(x, tx), Math.min(y, ty), Math.max(y, ty)];
  return !blocks.some(({ box, heightM, polygons }) => {
    if (box[0] > x1 || box[2] < x0 || box[1] > y1 || box[3] < y0) return false;
    return polygons.some(({ outer }) => outer.some(([ax, ay], i) => {
      const [bx, by] = outer[(i + 1) % outer.length];
      const d = (tx - x) * (by - ay) - (ty - y) * (bx - ax);
      if (Math.abs(d) < 1e-9) return false;
      const t = ((ax - x) * (by - ay) - (ay - y) * (bx - ax)) / d;
      const u = ((ax - x) * (ty - y) - (ay - y) * (tx - x)) / d;
      return t > 0 && t < 1 && u >= 0 && u <= 1 && z + (tz - z) * t < heightM;
    }));
  });
}

export const EYE_M = 1.7;

/** Where most of the building can be seen from, a comfortable way off and on a big street if possible. */
export function bestSpot(s: Streets, blocks: readonly Placed[], middle: Vec2, ring: readonly Vec2[], tallM: number): Spot | null {
  const want = Math.min(85, Math.max(32, tallM * 1.15));
  const near = blocks.filter((b) => Math.hypot(b.at[0] - middle[0], b.at[1] - middle[1]) < 260);
  // The middle, and a spot halfway out to every corner, so a sliver of wall does not count as a view.
  const parts = [middle, middle, ...ring.map((p): Vec2 => [(p[0] + middle[0]) / 2, (p[1] + middle[1]) / 2])];
  const looks = parts.flatMap((p) => [0.1, 0.45, 0.9].map((h) => [...p, tallM * h]));
  let best: { score: number; spot: Spot } | null = null;
  s.nodes.forEach(({ at, to }, a) => {
    if (between(at, middle) > 320) return;
    for (const { node: b, way } of to) {
      if (b < a) continue;
      const long = between(at, s.nodes[b].at);
      for (let along = Math.min(3, long / 2); along < long; along += 8) {
        const spot = { a, b, along };
        const p = placeOf(s, spot);
        const d = between(p, middle);
        if (d > 170 || d < 12) continue;
        const clear = looks.filter((to) => sees(near, [...p, EYE_M], to)).length / looks.length;
        const score = clear * 50 - Math.abs(d - want) * 0.25 + (s.main[way] ? 14 : 0);
        if (!best || score > best.score) best = { score, spot };
      }
    }
  });
  return (best as { spot: Spot } | null)?.spot ?? nearest(s, middle, 400);
}

/** Google's own address for its street photos, at the same place and looking the same way. */
/**
 * Google's own Street View, for showing inside the page. With a key it uses their Embed API. Without one it uses the
 * address behind the "Embed a map" button on Google Maps, which works today but which Google does not promise to keep.
 */
export function photoFrame([lng, lat]: readonly [number, number], heading: number, pitch: number, key = ''): string {
  const [at, h, p] = [[lat.toFixed(6), lng.toFixed(6)], heading.toFixed(0), Math.max(-90, Math.min(90, pitch)).toFixed(0)];
  if (key) return `https://www.google.com/maps/embed/v1/streetview?${new URLSearchParams({ key, location: at.join(), heading: h, pitch: p, fov: '90' })}`;
  return `https://www.google.com/maps/embed?pb=!6m7!1m6!2m2!1d${at[0]}!2d${at[1]}!3f${h}!4f${p}!5f0.8`;
}
export const photoLink = ([lng, lat]: readonly [number, number], heading: number, pitch: number): string =>
  `https://www.google.com/maps/@?${new URLSearchParams({ api: '1', map_action: 'pano', viewpoint: `${lat.toFixed(6)},${lng.toFixed(6)}`, heading: heading.toFixed(0), pitch: Math.max(-90, Math.min(90, pitch)).toFixed(0), fov: '90' })}`;
