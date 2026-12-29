import { triangulate } from '../geom/triangulate.ts';
import type { Polygon } from '../geom/types.ts';

/** Appends a flat-shaded prism: roof plus outward-facing walls. No walls when it has no height. Returns how long each wall is. */
export function pushPrism(positions: number[], normals: number[], polygon: Polygon, z0: number, z1: number): number[] {
  const wallsM: number[] = [];
  const { coords, indices } = triangulate(polygon);
  for (const i of indices) {
    positions.push(coords[i * 2], coords[i * 2 + 1], z1);
    normals.push(0, 0, 1);
  }
  if (z1 === z0) return wallsM;
  for (const ring of [polygon.outer, ...polygon.holes]) {
    ring.forEach(([ax, ay], i) => {
      const [bx, by] = ring[(i + 1) % ring.length];
      const len = Math.hypot(bx - ax, by - ay);
      if (len === 0) return;
      wallsM.push(len);
      positions.push(ax, ay, z0, bx, by, z0, bx, by, z1, ax, ay, z0, bx, by, z1, ax, ay, z1);
      for (let k = 0; k < 6; k++) normals.push((by - ay) / len, (ax - bx) / len, 0);
    });
  }
  return wallsM;
}
