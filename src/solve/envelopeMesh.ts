import { regionArea } from '../geom/boolean.ts';
import { triangulate } from '../geom/triangulate.ts';
import type { Region, Vec2 } from '../geom/types.ts';

type Vec3 = readonly [x: number, y: number, z: number];

/** Plain arrays, cleared and refilled each frame so dragging does not allocate new ones. */
export interface MeshData { positions: number[]; normals: number[]; lines: number[]; topM: number }
export const emptyMesh = (): MeshData => ({ positions: [], normals: [], lines: [], topM: 0 });

const TOLERANCE_M = 0.25; // how far the drawn surface may sit from the true limit along an edge
const SAMPLE_M = 1;
const MIN_PIECE_M = 2;
/** Pieces across a curved or creased roof. Dragging uses the coarse one to stay smooth. */
export const DETAIL = { live: 8, final: 20 } as const;
const CORNER_COS = Math.cos(Math.PI / 9); // smaller turns are arc steps, not corners

/**
 * Fills `out` with the solid between the ground and `maxTopAt`. A straight frontage gives one flat sloped
 * roof, drawn as it is. If the roof curves or creases anywhere, every edge over a set length is halved
 * until none is left. Length alone decides, so this always ends and neighbouring triangles always agree.
 */
export function fillEnvelopeMesh(base: Region, maxTopAt: (p: Vec2) => number, out: MeshData, detail: number = DETAIL.final): void {
  const { positions, normals, lines } = out;
  let used = 0; // numbers written so far. Writing over the last frame is much faster than clearing and refilling.
  let lined = 0;
  out.topM = 0;
  const at = (x: number, y: number): Vec3 => [x, y, maxTopAt([x, y])];

  const bends = (a: Vec3, b: Vec3): boolean => {
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / SAMPLE_M);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const top = maxTopAt([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
      if (Math.abs(top - (a[2] + t * (b[2] - a[2]))) > TOLERANCE_M) return true;
    }
    return false;
  };
  const pieces = base.map((polygon) => {
    const { coords, indices } = triangulate(polygon);
    const corner = (i: number) => at(coords[2 * i], coords[2 * i + 1]);
    const triangles: [Vec3, Vec3, Vec3][] = [];
    for (let i = 0; i < indices.length; i += 3) {
      triangles.push([corner(indices[i]), corner(indices[i + 1]), corner(indices[i + 2])]);
    }
    return { polygon, triangles };
  });
  const flat = !pieces.some(({ triangles }) => triangles.some(([a, b, c]) => bends(a, b) || bends(b, c) || bends(c, a)));
  const longest2 = flat ? Infinity : Math.max(MIN_PIECE_M, Math.sqrt(regionArea(base)) / detail) ** 2;
  const middle = (p: Vec3, q: Vec3) => at((p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
  const length2 = (p: Vec3, q: Vec3) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2;

  const point = (x: number, y: number, z: number, nx: number, ny: number, nz: number): void => {
    positions[used] = x;
    positions[used + 1] = y;
    positions[used + 2] = z;
    normals[used] = nx;
    normals[used + 1] = ny;
    normals[used + 2] = nz;
    used += 3;
  };
  const line = (ax: number, ay: number, az: number, bx: number, by: number, bz: number): void => {
    lines[lined] = ax;
    lines[lined + 1] = ay;
    lines[lined + 2] = az;
    lines[lined + 3] = bx;
    lines[lined + 4] = by;
    lines[lined + 5] = bz;
    lined += 6;
  };

  const roof = (a: Vec3, b: Vec3, c: Vec3): void => {
    const ab = length2(a, b);
    const bc = length2(b, c);
    const ca = length2(c, a);
    const longest = Math.max(ab, bc, ca);
    if (longest > longest2) {
      if (longest === ab) split(a, b, c);
      else if (longest === bc) split(b, c, a);
      else split(c, a, b);
      return;
    }
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    const x = nx / len, y = ny / len, z = nz / len;
    point(a[0], a[1], a[2], x, y, z);
    point(b[0], b[1], b[2], x, y, z);
    point(c[0], c[1], c[2], x, y, z);
    if (a[2] > out.topM) out.topM = a[2];
    if (b[2] > out.topM) out.topM = b[2];
    if (c[2] > out.topM) out.topM = c[2];
  };

  const split = (p: Vec3, q: Vec3, r: Vec3): void => {
    const m = middle(p, q);
    roof(p, m, r);
    roof(m, q, r);
  };

  const wall = (a: Vec3, b: Vec3): void => {
    if (length2(a, b) > longest2) {
      const m = middle(a, b);
      wall(a, m);
      wall(m, b);
      return;
    }
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = (b[1] - a[1]) / len, ny = (a[0] - b[0]) / len;
    point(a[0], a[1], 0, nx, ny, 0);
    point(b[0], b[1], 0, nx, ny, 0);
    point(b[0], b[1], b[2], nx, ny, 0);
    point(a[0], a[1], 0, nx, ny, 0);
    point(b[0], b[1], b[2], nx, ny, 0);
    point(a[0], a[1], a[2], nx, ny, 0);
    line(a[0], a[1], a[2], b[0], b[1], b[2]);
    line(a[0], a[1], 0, b[0], b[1], 0);
  };

  for (const { polygon, triangles } of pieces) {
    for (const [a, b, c] of triangles) roof(a, b, c);
    for (const ring of [polygon.outer, ...polygon.holes]) {
      const n = ring.length;
      ring.forEach((p, i) => {
        const [prev, next] = [ring[(i + n - 1) % n], ring[(i + 1) % n]];
        const a = at(p[0], p[1]);
        wall(a, at(next[0], next[1]));
        const [ux, uy, vx, vy] = [p[0] - prev[0], p[1] - prev[1], next[0] - p[0], next[1] - p[1]];
        if (ux * vx + uy * vy < CORNER_COS * Math.hypot(ux, uy) * Math.hypot(vx, vy)) {
          line(p[0], p[1], 0, a[0], a[1], a[2]);
        }
      });
    }
  }
  positions.length = normals.length = used;
  lines.length = lined;
}
