import earcut from 'earcut';
import type { Polygon } from './types.ts';

/** Flat xy coordinates plus counter-clockwise triangle indices. */
export function triangulate(polygon: Polygon): { coords: number[]; indices: number[] } {
  const coords: number[] = [];
  const holeStarts: number[] = [];
  for (const [x, y] of polygon.outer) coords.push(x, y);
  for (const hole of polygon.holes) {
    holeStarts.push(coords.length / 2);
    for (const [x, y] of hole) coords.push(x, y);
  }
  const indices = earcut(coords, holeStarts);
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i] * 2, indices[i + 1] * 2, indices[i + 2] * 2];
    const cross =
      (coords[b] - coords[a]) * (coords[c + 1] - coords[a + 1]) -
      (coords[b + 1] - coords[a + 1]) * (coords[c] - coords[a]);
    if (cross < 0) [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
  }
  return { coords, indices };
}
