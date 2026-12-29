// Trees for the garden. They stand on a fixed grid, so a growing garden adds trees and never moves the ones already there.
import {
  Color, CylinderGeometry, IcosahedronGeometry, InstancedMesh, MeshLambertMaterial, Object3D, CircleGeometry, BufferGeometry, Float32BufferAttribute,
} from 'three';
import type { Region, Ring, Vec2 } from '../geom/types.ts';

const EVERY_M = 5.2;
const FROM_EDGE_M = 1.7; // a crown stays on its own side of the boundary
const MOST = 260;

export interface Tree { key: string; x: number; y: number; tallM: number; tint: number }

const chance = (i: number, j: number, n: number) => { // the same every time for the same spot
  const v = Math.sin(i * 127.1 + j * 311.7 + n * 74.7) * 43758.5453;
  return v - Math.floor(v);
};

/** Whether a point is inside a ring, and how far it is from the nearest side. */
function place([x, y]: Vec2, ring: Ring): { inside: boolean; away: number } {
  let inside = false;
  let away = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[ax, ay], [bx, by]] = [ring[j], ring[i]];
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    const [dx, dy] = [bx - ax, by - ay];
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    away = Math.min(away, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return { inside, away };
}

export function plantTrees(garden: Region): Tree[] {
  const trees: Tree[] = [];
  for (const { outer, holes } of garden) {
    const [xs, ys] = [outer.map((p) => p[0]), outer.map((p) => p[1])];
    const [i0, i1] = [Math.floor(Math.min(...xs) / EVERY_M), Math.ceil(Math.max(...xs) / EVERY_M)];
    const [j0, j1] = [Math.floor(Math.min(...ys) / EVERY_M), Math.ceil(Math.max(...ys) / EVERY_M)];
    if ((i1 - i0) * (j1 - j0) > 40_000) continue;
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const p: Vec2 = [(i + (j % 2) / 2 + 0.55 * (chance(i, j, 1) - 0.5)) * EVERY_M, (j + 0.55 * (chance(i, j, 2) - 0.5)) * EVERY_M];
        const edge = place(p, outer);
        if (!edge.inside || edge.away < FROM_EDGE_M) continue;
        const inHole = holes.map((h) => place(p, h));
        if (inHole.some((h) => h.inside || h.away < FROM_EDGE_M)) continue;
        trees.push({ key: `${i},${j}`, x: p[0], y: p[1], tallM: 3.6 + 2.8 * chance(i, j, 3), tint: chance(i, j, 4) });
      }
    }
  }
  if (trees.length <= MOST) return trees;
  return trees.sort((a, b) => chance(a.x, a.y, 5) - chance(b.x, b.y, 5)).slice(0, MOST);
}

/** One tree a metre tall: its shade on the grass, a trunk and three round crowns. */
export const treeShape = (shade = true): BufferGeometry => joined([
  ...(shade ? [[new CircleGeometry(0.36, 12).translate(0.07, 0.05, 0.004), '#8a9b78'] as const] : []),
  [new CylinderGeometry(0.022, 0.034, 0.46, 5).rotateX(Math.PI / 2).translate(0, 0, 0.23), '#7d7062'],
  [new IcosahedronGeometry(0.27, 1).scale(1, 1, 0.86).translate(-0.05, 0.02, 0.6), '#7f9868'],
  [new IcosahedronGeometry(0.2, 1).translate(0.15, -0.08, 0.66), '#8ba372'],
  [new IcosahedronGeometry(0.2, 1).scale(1, 1, 0.9).translate(0.02, 0.05, 0.82), '#9bb181'],
]);
/** The same tree as seen from far away. */
export const farTreeShape = (): BufferGeometry => joined([
  [new CylinderGeometry(0.03, 0.03, 0.4, 3, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.2), '#7d7062'],
  [new IcosahedronGeometry(0.33, 0).scale(1, 1, 0.95).translate(0.02, 0, 0.68), '#89a171'],
]);

function joined(parts: readonly (readonly [BufferGeometry, string])[]): BufferGeometry {
  const [positions, normals, colours]: number[][] = [[], [], []];
  for (const [part, colour] of parts) {
    const g = part.index ? part.toNonIndexed() : part;
    positions.push(...g.getAttribute('position').array);
    normals.push(...g.getAttribute('normal').array);
    const c = new Color(colour);
    for (let i = 0; i < g.getAttribute('position').count; i++) colours.push(c.r, c.g, c.b);
  }
  const shape = new BufferGeometry();
  shape.setAttribute('position', new Float32BufferAttribute(positions, 3));
  shape.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  shape.setAttribute('color', new Float32BufferAttribute(colours, 3));
  return shape;
}

export function createTrees() {
  const mesh = new InstancedMesh(treeShape(), new MeshLambertMaterial({ vertexColors: true }), MOST * 2);
  mesh.count = 0;
  mesh.frustumCulled = false;
  const standing = new Map<string, { tree: Tree; size: number; to: number; wait: number }>();
  const [spot, colour] = [new Object3D(), new Color()];
  const write = () => {
    let n = 0;
    for (const { tree, size } of standing.values()) {
      if (n >= MOST * 2) break;
      spot.position.set(tree.x, tree.y, 0.36);
      spot.rotation.z = tree.tint * 6;
      spot.scale.setScalar(Math.max(0.001, size * tree.tallM));
      spot.updateMatrix();
      mesh.setMatrixAt(n, spot.matrix);
      mesh.setColorAt(n, colour.setHSL(0.24 + 0.05 * tree.tint, 0.5, 0.86 + 0.1 * tree.tint));
      n++;
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };
  return {
    mesh,
    /** Sets which trees there should be. New ones start small, and those no longer wanted shrink away. */
    set(trees: readonly Tree[], atOnce: boolean) {
      const wanted = new Set(trees.map((t) => t.key));
      for (const [key, t] of standing) if (!wanted.has(key)) t.to = 0;
      for (const tree of trees) {
        const old = standing.get(tree.key);
        if (old) old.to = 1;
        else standing.set(tree.key, { tree, size: 0, to: 1, wait: tree.tint * 0.28 }); // not all in the same instant
      }
      if (atOnce) {
        for (const [key, t] of standing) { if (t.to) t.size = 1; else standing.delete(key); }
      }
      write();
    },
    /** Moves every tree on by some seconds. Returns whether any is still growing or shrinking. */
    grow(seconds: number): boolean {
      let busy = false;
      for (const [key, t] of standing) {
        if (t.to && t.size === 1) continue;
        busy = true;
        if (t.wait > 0) { t.wait -= seconds; continue; }
        t.size += (t.to - t.size) * (1 - Math.exp(-seconds * 9)) + (t.to ? 0.35 : -0.35) * seconds;
        if (t.to && t.size >= 1) t.size = 1;
        if (!t.to && t.size <= 0.01) standing.delete(key);
      }
      if (busy) write();
      return busy;
    },
  };
}
