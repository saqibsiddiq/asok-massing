// Builds one mesh out of every building, and remembers which triangles belong to which.
import { BufferAttribute, Color } from 'three';
import { signedArea } from '../geom/ring.ts';
import type { Polygon, Ring, Vec2 } from '../geom/types.ts';
import { pushPrism } from '../render/prism.ts';
import { chanceOf, lookOf, WALL } from './look.ts';

export interface Block { id: string; type: string; baseM: number; heightM: number; polygons: readonly Polygon[] }
export interface CityMesh {
  attributes: { position: BufferAttribute; normal: BufferAttribute; color: BufferAttribute; facade: BufferAttribute };
  /** First and last corner of each building, by id. */
  spans: ReadonlyMap<string, readonly [number, number]>;
}

const PLANT_M = 2.6; // lift rooms and water tanks on a flat roof
const STATION = { floorM: 6.6, topM: 11.8, roofM: 19 }; // a station stands above the road, and the map only knows its outline

/** A tiled roof over a shape with four corners: two long sides, two short ones. */
function hipRoof(positions: number[], normals: number[], ring: Ring, z: number): void {
  const side = (i: number) => Math.hypot(ring[(i + 1) % 4][0] - ring[i][0], ring[(i + 1) % 4][1] - ring[i][1]);
  const at = side(0) + side(2) >= side(1) + side(3) ? 0 : 1; // the first long side
  const [a, b, c, d] = [0, 1, 2, 3].map((i) => ring[(at + i) % 4]);
  const mid = (p: Vec2, q: Vec2): Vec2 => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const [from, to] = [mid(d, a), mid(b, c)];
  const [long, short] = [Math.hypot(to[0] - from[0], to[1] - from[1]) || 1, Math.min(side(at + 1), side((at + 3) % 4))];
  const back = Math.min(0.5, (short * 0.5) / long);
  const up = z + short * 0.24;
  const ridge = (t: number) => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, up];
  const [r, s] = [ridge(back), ridge(1 - back)];
  const at0 = (p: Vec2) => [p[0], p[1], z];
  const face = (...p: number[][]) => {
    const [u, v] = [[0, 1, 2].map((i) => p[1][i] - p[0][i]), [0, 1, 2].map((i) => p[2][i] - p[0][i])];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    for (const q of p) { positions.push(...q); normals.push(n[0] / l, n[1] / l, n[2] / l); }
  };
  face(at0(a), at0(b), s); face(at0(a), s, r);
  face(at0(c), at0(d), r); face(at0(c), r, s);
  face(at0(b), at0(c), s); face(at0(d), at0(a), r);
}

const contains = (ring: Ring, [x, y]: Vec2) => ring.reduce((inside, [bx, by], i) => {
  const [ax, ay] = ring[(i + ring.length - 1) % ring.length];
  return (ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !inside : inside;
}, false);

export function buildCity(blocks: readonly Block[]): CityMesh {
  const positions: number[] = [];
  const normals: number[] = [];
  const colours: number[] = [];
  const facade: number[] = [];
  const spans = new Map<string, readonly [number, number]>();
  const paint = new Color();
  const fill = (hex: string, dim = 1) => {
    paint.set(hex);
    while (colours.length < positions.length) colours.push(paint.r * dim, paint.g * dim, paint.b * dim);
    while (facade.length < positions.length) facade.push(0, 0, 0);
  };
  /** One upright piece with a flat roof. `wall` 0 has no windows. */
  const prism = (p: Polygon, z0: number, z1: number, look: { wall: number; bayM: number; storeyM: number; colour: string; roof: string }, seed: number, roof = true) => {
    const first = positions.length;
    const walls = pushPrism(positions, normals, p, z0, z1);
    const flat = positions.length - walls.length * 18;
    if (!roof) { // a tiled one goes here instead
      const cut = flat - first;
      positions.splice(first, cut);
      normals.splice(first, cut);
    }
    paint.set(look.roof);
    const roofEnd = roof ? flat : first;
    while (colours.length < roofEnd) { colours.push(paint.r, paint.g, paint.b); facade.push(0, 0, 0); }
    const up = Math.max(1, Math.round((z1 - z0) / look.storeyM));
    paint.set(look.colour);
    for (const long of walls) {
      const bays = Math.max(1, Math.round(long / look.bayM));
      const k = look.wall && long > 1.6 ? look.wall + 0.05 + seed * 0.9 : 0;
      facade.push(0, 0, k, bays, 0, k, bays, up, k, 0, 0, k, bays, up, k, 0, up, k);
      for (let i = 0; i < 6; i++) colours.push(paint.r, paint.g, paint.b);
    }
  };
  const box = (x: number, y: number, w: number, d: number, z0: number, z1: number, hex: string) => {
    const outer: Ring = [[x - w / 2, y - d / 2], [x + w / 2, y - d / 2], [x + w / 2, y + d / 2], [x - w / 2, y + d / 2]];
    pushPrism(positions, normals, { outer, holes: [] }, z0, z1);
    fill(hex);
  };

  for (const { id, type, baseM, heightM, polygons } of blocks) {
    const first = positions.length / 3;
    const seed = chanceOf(id, 3);
    const look = lookOf(id, type, heightM, polygons);
    for (const p of polygons) {
      if (p.outer.length < 3) continue;
      if (/station$/.test(type) && baseM === 0 && heightM === 12) {
        prism(p, STATION.floorM, STATION.topM, { wall: WALL.plain, bayM: 4, storeyM: 5, colour: '#c9c9c4', roof: '#b9b8b2' }, seed);
        prism(p, STATION.roofM, STATION.roofM + 0.5, { wall: WALL.plain, bayM: 4, storeyM: 5, colour: '#dcdcd6', roof: '#e2e1db' }, seed);
        continue;
      }
      const floor = look.slab ? Math.max(baseM, heightM - 0.5) : baseM;
      const pitched = look.pitched && p.outer.length === 4 && !p.holes.length;
      prism(p, floor, heightM, look, seed, !pitched);
      if (pitched) { hipRoof(positions, normals, p.outer, heightM); fill(look.roof); continue; }
      const m2 = Math.abs(signedArea(p.outer));
      if (heightM < 12 || m2 < 160 || look.slab) continue;
      const c: Vec2 = [p.outer.reduce((s, q) => s + q[0], 0) / p.outer.length, p.outer.reduce((s, q) => s + q[1], 0) / p.outer.length];
      const size = Math.min(9, Math.sqrt(m2) * 0.28);
      if ([[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([i, j]) => contains(p.outer, [c[0] + i * size * 0.6, c[1] + j * size * 0.6]) && !p.holes.some((h) => contains(h, c)))) {
        box(c[0], c[1], size, size * 0.7, heightM, heightM + PLANT_M + seed * 1.6, '#c6c2b9');
        box(c[0] + size * 0.62, c[1] - size * 0.2, size * 0.24, size * 0.4, heightM, heightM + 1.5, '#aeb1b0');
      }
    }
    fill(look.colour);
    spans.set(id, [first, positions.length / 3]);
  }
  return {
    attributes: {
      position: new BufferAttribute(new Float32Array(positions), 3),
      normal: new BufferAttribute(new Int8Array(normals.map((n) => Math.round(n * 127))), 3, true),
      color: new BufferAttribute(new Uint8Array(colours.map((c) => Math.round(c * 255))), 3, true),
      facade: new BufferAttribute(new Float32Array(facade), 3),
    },
    spans,
  };
}

/** The triangles of some buildings, for drawing only those. */
export function indexOf(mesh: CityMesh, ids: Iterable<string>): Uint32Array {
  const spans = [...ids].flatMap((id) => { const s = mesh.spans.get(id); return s ? [s] : []; });
  const out = new Uint32Array(spans.reduce((n, [a, b]) => n + b - a, 0));
  let n = 0;
  for (const [a, b] of spans) for (let i = a; i < b; i++) out[n++] = i;
  return out;
}
