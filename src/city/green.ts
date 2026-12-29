// Trees along the streets and in the parks: the mapped ones where they stand, and others spread over mapped greenery.
import { toLocal } from '../geom/projection.ts';
import { signedArea } from '../geom/ring.ts';
import type { Frame, LngLat, Ring, Vec2 } from '../geom/types.ts';
import { insideRing } from '../rules/measure.ts';
import { along } from './roads.ts';
import type { SceneData } from './infra.ts';

export interface StreetTree { at: Vec2; tallM: number; tint: number }
const MOST = 2600;

const chance = (x: number, y: number, n: number) => { const v = Math.sin(x * 12.9898 + y * 78.233 + n * 37.719) * 43758.5453; return v - Math.floor(v); };

export function streetTrees(frame: Frame, scene: SceneData, free: (p: Vec2) => boolean): StreetTree[] {
  const out: StreetTree[] = [];
  const add = (at: Vec2, small = 0) => { if (free(at)) out.push({ at, tallM: 5 + 4.5 * chance(at[0], at[1], 1) - small, tint: chance(at[0], at[1], 2) }); };
  for (const { geometry: g, properties: { kind } } of scene.features) {
    const local = (c: number[]) => toLocal(frame, c as unknown as LngLat);
    if (kind === 'tree' && g.type === 'Point') add(local(g.coordinates));
    else if (kind === 'tree-row' && g.type === 'LineString') for (const { at } of along(g.coordinates.map(local), 7)) add(at);
    else if ((kind === 'wood' || kind === 'green') && g.type === 'Polygon') {
      const ring: Ring = g.coordinates[0].slice(0, -1).map(local);
      const [xs, ys] = [ring.map((p) => p[0]), ring.map((p) => p[1])];
      const every = kind === 'wood' ? 7 : Math.abs(signedArea(ring)) < 120 ? 6 : 10;
      for (let x = Math.min(...xs); x < Math.max(...xs); x += every) for (let y = Math.min(...ys); y < Math.max(...ys); y += every) {
        const at: Vec2 = [x + every * chance(x, y, 3), y + every * chance(x, y, 4)];
        if (insideRing(at, ring)) add(at, kind === 'green' ? 1.6 : 0);
      }
    }
  }
  return out.length <= MOST ? out : out.sort((a, b) => a.tint - b.tint).slice(0, MOST);
}
