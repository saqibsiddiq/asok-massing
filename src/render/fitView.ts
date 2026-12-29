// Works out where the camera has to be for the whole building to fit the free part of the screen.
import type { Vec2 } from '../geom/types.ts';

/** MapLibre's camera stands this many screen heights away, whatever the zoom. */
const FOCAL_HEIGHTS = 1.5;
const LAT = 13.7375;
const WORLD_M = 40_075_017 * Math.cos((LAT * Math.PI) / 180);
export const metresPerPixel = (zoom: number) => WORLD_M / (512 * 2 ** zoom);

export interface Room { width: number; height: number; left: number; right: number; top: number; bottom: number } // pixels
export interface Fit { zoom: number; padding: { left: number; right: number; top: number; bottom: number } }

/** Screen position of points round the plot's centre, in pixels right of and above it. */
function project(points: readonly Vec2[], tallM: number, bearing: number, pitch: number, zoom: number, focal: number) {
  const [b, p] = [(bearing * Math.PI) / 180, (pitch * Math.PI) / 180];
  const away = focal * metresPerPixel(zoom);
  return points.flatMap(([x, y]) => [0, tallM].map((z) => {
    const ahead = x * Math.sin(b) + y * Math.cos(b);
    const right = x * Math.cos(b) - y * Math.sin(b);
    const depth = away + ahead * Math.sin(p) - z * Math.cos(p);
    if (depth < away * 0.2) return null; // level with the camera or behind it
    return { x: (focal * right) / depth, y: (focal * (ahead * Math.cos(p) + z * Math.sin(p))) / depth };
  }));
}

/** `points` are corners measured from the centre of the view. */
export function fitView(points: readonly Vec2[], tallM: number, bearing: number, pitch: number, room: Room, maxZoom: number): Fit {
  const focal = FOCAL_HEIGHTS * room.height;
  const free = { x: room.width - room.left - room.right, y: room.height - room.top - room.bottom };
  const spread = (zoom: number) => {
    const at = project(points, tallM, bearing, pitch, zoom, focal);
    if (at.some((q) => !q)) return null;
    const [xs, ys] = [at.map((q) => q!.x), at.map((q) => q!.y)];
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  };
  let [lo, hi] = [13, maxZoom];
  for (let i = 0; i < 20; i++) {
    const mid = i === 0 ? maxZoom : (lo + hi) / 2;
    const s = spread(mid);
    if (s && s.x1 - s.x0 <= free.x && s.y1 - s.y0 <= free.y) lo = mid; else hi = mid;
    if (lo === maxZoom) break;
  }
  const s = spread(lo)!;
  // Padding moves the centre of the view, so the building ends up in the middle of the free space.
  const dx = room.left + (free.x - (s.x1 - s.x0)) / 2 - s.x0 - room.width / 2;
  const dy = room.top + (free.y - (s.y1 - s.y0)) / 2 + s.y1 - room.height / 2;
  return {
    zoom: lo,
    padding: { left: Math.max(0, 2 * dx), right: Math.max(0, -2 * dx), top: Math.max(0, 2 * dy), bottom: Math.max(0, -2 * dy) },
  };
}

export interface Block { at: Vec2; heightM: number }

/** How many metres of building stand between the camera and the plot. Looking from higher up sees over more. */
export function hiddenM(blocks: readonly Block[], radiusM: number, bearing: number, pitch = 55): number {
  const b = (bearing * Math.PI) / 180;
  const slope = 1 / Math.tan((Math.max(1, pitch) * Math.PI) / 180);
  let hidden = 0;
  for (const { at: [x, y], heightM } of blocks) {
    const back = -(x * Math.sin(b) + y * Math.cos(b)); // metres towards the camera
    const aside = Math.abs(x * Math.cos(b) - y * Math.sin(b));
    if (back > 0 && back < 220 && aside < radiusM + 12) hidden += Math.max(0, heightM - Math.max(0, back - radiusM) * slope);
  }
  return hidden;
}

/** The direction with the least building between the camera and the plot, preferring `wanted`. */
export function clearBearing(blocks: readonly Block[], radiusM: number, wanted: number): number {
  const score = (bearing: number) => hiddenM(blocks, radiusM, bearing);
  const turned = Array.from({ length: 12 }, (_, i) => wanted + i * 30);
  const off = (a: number) => Math.min(a - wanted, 360 - (a - wanted));
  return turned.reduce((best, a) => (score(a) + off(a) * 0.05 < score(best) + off(best) * 0.05 ? a : best));
}
