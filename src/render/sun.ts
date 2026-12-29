// Where the sun stands over Asok, and the shade buildings throw on the ground.
import { union } from '../geom/boolean.ts';
import { ringEdges } from '../geom/ring.ts';
import type { Polygon, Region, Vec2 } from '../geom/types.ts';

const LAT = (13.7375 * Math.PI) / 180;
const LNG = 100.56;
const CLOCK_LNG = 105; // Thai time follows this meridian, so the sun is about 18 minutes late in Bangkok

export type Season = 'mar' | 'jun' | 'dec';
export const DAYS: Record<Season, number> = { mar: 79, jun: 172, dec: 355 }; // day of the year
export const SUN_HOURS = [8, 17] as const; // lower than this and every shadow runs off the map

/** 14.5 is "2:30 pm". */
/** How close to evening it is: 0 until the middle of the afternoon, 1 at the last hour. */
export const lateness = (hour: number): number => Math.min(1, Math.max(0, (hour - 15.25) / (SUN_HOURS[1] - 15.25)));

export function clock(hour: number): string {
  const h = Math.floor(hour);
  return `${((h + 11) % 12) + 1}:${String(Math.round((hour - h) * 60)).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

/** Direction to the sun at a clock time: east, north and up, one metre long. */
export function sunAt(season: Season, hour: number): readonly [east: number, north: number, up: number] {
  const n = DAYS[season];
  const y = (2 * Math.PI * (n - 1)) / 365; // Spencer's series for how far north the sun is overhead
  const tilt = 0.006918 - 0.399912 * Math.cos(y) + 0.070257 * Math.sin(y) - 0.006758 * Math.cos(2 * y) + 0.000907 * Math.sin(2 * y)
    - 0.002697 * Math.cos(3 * y) + 0.00148 * Math.sin(3 * y);
  const b = (2 * Math.PI * (n - 81)) / 364;
  const lateMin = 4 * (LNG - CLOCK_LNG) + 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  const turn = ((hour + lateMin / 60 - 12) * 15 * Math.PI) / 180;
  return [
    -Math.cos(tilt) * Math.sin(turn),
    Math.cos(LAT) * Math.sin(tilt) - Math.sin(LAT) * Math.cos(tilt) * Math.cos(turn),
    Math.sin(LAT) * Math.sin(tilt) + Math.cos(LAT) * Math.cos(tilt) * Math.cos(turn),
  ];
}

export interface Solid { region: Region; z0: number; z1: number } // metres above the ground

/** Shade on flat ground from upright solids, merged into one shape. */
export function shadeOf(solids: readonly Solid[], [e, n, up]: readonly [number, number, number]): Region {
  const parts: Polygon[] = [];
  for (const { region, z0, z1 } of solids) {
    const at = (z: number, [x, y]: Vec2): Vec2 => [x - (e / up) * z, y - (n / up) * z];
    const [dx, dy] = [(-e / up) * (z1 - z0), (-n / up) * (z1 - z0)];
    for (const p of region) {
      for (const z of [z0, z1]) parts.push({ outer: p.outer.map((q) => at(z, q)), holes: p.holes.map((h) => h.map((q) => at(z, q))) });
      for (const [a, b] of [p.outer, ...p.holes].flatMap(ringEdges)) {
        if ((b[1] - a[1]) * dx - (b[0] - a[0]) * dy <= 0) continue; // this wall faces the sun, so the others cover it
        parts.push({ outer: [at(z0, a), at(z1, a), at(z1, b), at(z0, b)], holes: [] });
      }
    }
  }
  return union(parts);
}
