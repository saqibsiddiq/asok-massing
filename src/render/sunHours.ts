// How many hours of direct sun the walls of a building get in a day, before and after another one is built.
import { ringEdges, signedArea } from '../geom/ring.ts';
import type { Region, Vec2 } from '../geom/types.ts';
import { sunAt } from './sun.ts';
import type { Season, Solid } from './sun.ts';

export const DAY = [7, 17] as const; // the hours counted
const STEP_H = 0.5;
const WALL_STEP_M = 8;
const HEIGHTS = [1 / 6, 1 / 2, 5 / 6]; // of the wall, so each stands for a third of it
const OFF_WALL_M = 0.15; // so a wall does not shade itself

interface Prism { x: number; y: number; r: number; z0: number; z1: number; edges: Float64Array }
interface Ray { dx: number; dy: number; rise: number } // rise: metres up for each metre along the ground
export interface Standing { id: string; region: Region; z0: number; z1: number }

/** Upright solids, in a form that is quick to look through. */
export const prisms = (solids: readonly Solid[]): Prism[] => solids.flatMap(({ region, z0, z1 }) => region.map((p) => {
  const xs = p.outer.map((q) => q[0]), ys = p.outer.map((q) => q[1]);
  const x = (Math.min(...xs) + Math.max(...xs)) / 2, y = (Math.min(...ys) + Math.max(...ys)) / 2;
  return {
    x, y, z0, z1, r: Math.max(...p.outer.map((q) => Math.hypot(q[0] - x, q[1] - y))),
    edges: Float64Array.from([p.outer, ...p.holes].flatMap(ringEdges).flatMap(([a, b]) => [a[0], a[1], b[0], b[1]])),
  };
}));

const crossings: number[] = [];
/** Whether a solid stands between a point and the sun. */
export function blocks(s: Prism, x: number, y: number, z: number, { dx, dy, rise }: Ray): boolean {
  const cx = s.x - x, cy = s.y - y;
  const along = cx * dx + cy * dy;
  if (along + s.r <= 0 || Math.abs(cx * dy - cy * dx) >= s.r) return false;
  if (z + Math.max(0, along - s.r) * rise >= s.z1 || z + (along + s.r) * rise <= s.z0) return false;
  crossings.length = 0;
  for (let i = 0; i < s.edges.length; i += 4) {
    const ax = s.edges[i] - x, ay = s.edges[i + 1] - y, bx = s.edges[i + 2] - x, by = s.edges[i + 3] - y;
    const a = ax * dy - ay * dx, b = bx * dy - by * dx;
    if (a > 0 === b > 0) continue;
    const k = a / (a - b);
    crossings.push((ax + (bx - ax) * k) * dx + (ay + (by - ay) * k) * dy);
  }
  crossings.sort((p, q) => p - q);
  for (let i = 0; i + 1 < crossings.length; i += 2) {
    const from = Math.max(0, crossings[i]), to = crossings[i + 1];
    if (to > from && z + from * rise < s.z1 && z + to * rise > s.z0) return true;
  }
  return false;
}

/** The sun through the day, every half hour. */
export function dayOf(season: Season): Ray[] {
  const out: Ray[] = [];
  for (let h = DAY[0] + STEP_H / 2; h < DAY[1]; h += STEP_H) {
    const [e, n, up] = sunAt(season, h);
    const flat = Math.hypot(e, n);
    out.push({ dx: e / flat, dy: n / flat, rise: up / flat });
  }
  return out;
}

interface Spot { x: number; y: number; z: number; nx: number; ny: number; m2: number }
/** Points spread over the outside walls, each with its share of the wall. */
function spotsOn({ region, z0, z1 }: Standing): Spot[] {
  const out: Spot[] = [];
  for (const { outer } of region) {
    const side = signedArea(outer) >= 0 ? 1 : -1;
    for (const [a, b] of ringEdges(outer)) {
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 1) continue;
      const [nx, ny]: Vec2 = [((b[1] - a[1]) / length) * side, (-(b[0] - a[0]) / length) * side];
      const n = Math.max(1, Math.round(length / WALL_STEP_M));
      for (let i = 0; i < n; i++) for (const h of HEIGHTS) {
        const k = (i + 0.5) / n;
        out.push({ x: a[0] + (b[0] - a[0]) * k + nx * OFF_WALL_M, y: a[1] + (b[1] - a[1]) * k + ny * OFF_WALL_M, z: z0 + (z1 - z0) * h, nx, ny, m2: length / n });
      }
    }
  }
  return out;
}

/**
 * Hours of sun a day, averaged over the walls. `ours` is the new building and `cleared` what stands on its land today.
 * Null when the new building never stands in the way.
 */
export function sunOn(target: Standing, day: readonly Ray[], city: readonly Prism[], cleared: readonly Prism[], ours: readonly Prism[]): { now: number; after: number } | null {
  const spots = spotsOn(target);
  const hit = (list: readonly Prism[], s: Spot, ray: Ray) => list.some((p) => blocks(p, s.x, s.y, s.z, ray));
  const lit = day.map((ray) => spots.map((s) => s.nx * ray.dx + s.ny * ray.dy > 0.02));
  if (!day.some((ray, t) => spots.some((s, i) => lit[t][i] && hit(ours, s, ray)))) return null;
  let [now, after, all] = [0, 0, 0];
  for (const s of spots) all += s.m2;
  day.forEach((ray, t) => spots.forEach((s, i) => {
    if (!lit[t][i] || hit(city, s, ray)) return;
    if (!hit(cleared, s, ray)) now += s.m2;
    if (!hit(ours, s, ray)) after += s.m2;
  }));
  return { now: (now / all) * STEP_H, after: (after / all) * STEP_H };
}

export interface SunLoss { id: string; name: string | null; heightM: number; guessed: boolean; awayM: number; way: string; at: Vec2; now: number; after: number }
export interface Neighbour extends Standing { name: string | null; guessed: boolean; at: Vec2 }

const REACH_M = 500; // neighbours looked at
const SHADERS_M = 900; // buildings that may shade those neighbours
const LEAST_H = 0.05; // less than this rounds to nothing
const SLICE_MS = 7;
const WAYS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const breathe = () => new Promise<void>((r) => { setTimeout(r); });

/** Every neighbour that loses sun, worst first. Works in short slices, so the map keeps moving. */
export async function sunLost(
  list: readonly Neighbour[], replaced: ReadonlySet<string>, ours: readonly Solid[], middle: Vec2, season: Season, signal: AbortSignal,
): Promise<SunLoss[]> {
  const far = (n: Neighbour) => Math.hypot(n.at[0] - middle[0], n.at[1] - middle[1]);
  const close = list.filter((n) => far(n) < SHADERS_M);
  const city = prisms(close.filter((n) => !replaced.has(n.id)));
  const cleared = prisms(close.filter((n) => replaced.has(n.id)));
  const mine = prisms(ours);
  const day = dayOf(season);
  const out: SunLoss[] = [];
  let since = performance.now();
  for (const n of close) {
    if (replaced.has(n.id) || n.z1 - n.z0 < 3 || far(n) > REACH_M) continue;
    if (performance.now() - since > SLICE_MS) {
      await breathe();
      since = performance.now();
    }
    if (signal.aborted) return [];
    const sun = sunOn(n, day, city, cleared, mine);
    if (!sun || sun.now - sun.after < LEAST_H) continue;
    const turn = (Math.atan2(n.at[0] - middle[0], n.at[1] - middle[1]) * 180) / Math.PI;
    out.push({ ...sun, id: n.id, name: n.name, heightM: n.z1, guessed: n.guessed, at: n.at, awayM: far(n), way: WAYS[Math.round((turn + 360) / 45) % 8] });
  }
  return out.sort((a, b) => (b.now - b.after) - (a.now - a.after));
}
