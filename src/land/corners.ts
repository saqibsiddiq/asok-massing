// Reads the corners of a plot out of whatever somebody pastes: a survey list, a GeoJSON or a KML file.
import { utmToLngLat } from '../geom/projection.ts';
import type { LngLat } from '../geom/types.ts';

const within = (v: number, lo: number, hi: number) => v >= lo && v <= hi;
/** Two numbers as a place in Thailand: degrees or UTM zone 47N, in either order. */
function place(a: number, b: number): LngLat | null {
  const [low, high] = a < b ? [a, b] : [b, a];
  if (within(low, 5, 21) && within(high, 97, 106)) return [high, low];
  if (within(low, 160_000, 840_000) && within(high, 560_000, 2_330_000)) return utmToLngLat([low, high]);
  return null;
}

const numbersIn = (line: string): number[] =>
  (line.replace(/(?<![\d.])\d{1,3}(?:,\d{3})+(?![\d])/g, (n) => n.replaceAll(',', '')).match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);

function firstRing(value: unknown): LngLat[] | null {
  if (Array.isArray(value)) {
    const points = value.map((p) => (Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number' ? place(p[0], p[1]) : null));
    if (points.length > 2 && points.every((p) => p !== null)) return points;
  }
  if (typeof value !== 'object' || value === null) return null;
  for (const inside of Object.values(value)) {
    const ring = firstRing(inside);
    if (ring) return ring;
  }
  return null;
}

/** The corners in order, or null when there are fewer than three. */
export function readCorners(text: string): LngLat[] | null {
  let points: LngLat[] = [];
  const kml = /<(?:\w+:)?coordinates>([^<]+)</i.exec(text)?.[1];
  if (/^\s*[{[]/.test(text)) {
    try { points = firstRing(JSON.parse(text)) ?? []; } catch { points = []; }
  }
  if (!points.length) {
    for (const line of kml ? kml.trim().split(/\s+/) : text.split(/[\n;]+/)) {
      const all = numbersIn(line);
      for (let i = 0; i + 1 < all.length; i++) { // a corner's own number may come first
        const p = place(all[i], all[i + 1]);
        if (p) { points.push(p); i++; }
      }
    }
  }
  const [first, last] = [points[0], points.at(-1)];
  if (points.length > 3 && first && last && Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-7) points = points.slice(0, -1); // closed
  return points.length < 3 ? null : points;
}
