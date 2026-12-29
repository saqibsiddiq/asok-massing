// Parked and passing cars. Made up, to show how big things are. Quiet colours, because the building is what matters.
import {
  BufferGeometry, Color, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, Group, InstancedMesh, MeshLambertMaterial, Object3D, Shape,
} from 'three';
import type { Vec2 } from '../geom/types.ts';
import { along, drivenM, lanesOf } from '../city/roads.ts';
import type { Way } from '../city/roads.ts';

const chance = (x: number, y: number, n: number) => { const v = Math.sin(x * 12.9898 + y * 78.233 + n * 37.719) * 43758.5453; return v - Math.floor(v); };
const PAINTS = ['#e4e4e1', '#d9d9d6', '#c4c6c7', '#a4a8ab', '#7d8286', '#55595d', '#3d4043', '#5c6872'];

interface Car { at: Vec2; dir: Vec2; paint: string; tall: number }

/** Cars in their lanes. Traffic in Thailand keeps left. */
export function carsOn(ways: readonly Way[], free: (p: Vec2) => boolean): Car[] {
  const out: Car[] = [];
  for (const { props, line } of ways) {
    if (props.elevated || props.tunnel || !/^(primary|secondary|tertiary|residential)$/.test(props.highway)) continue;
    const [lanes, wide] = [lanesOf(props), drivenM(props)];
    const oneWay = /primary/.test(props.highway); // big roads are mapped as one line for each direction
    const gap = oneWay ? 15 : 38;
    for (let k = 0; k < lanes; k++) {
      const s = ((k + 0.5) / lanes - 0.5) * wide;
      for (const { at, dir } of along(line, gap, gap * chance(k, line[0][0], 1))) {
        if (chance(at[0], at[1], k) < 0.6) continue;
        const shift = (chance(at[0], at[1], 9) - 0.5) * gap * 0.5;
        const p: Vec2 = [at[0] - dir[1] * s + dir[0] * shift, at[1] + dir[0] * s + dir[1] * shift];
        if (!free(p)) continue;
        const back = !oneWay && s < 0;
        out.push({ at: p, dir: back ? [-dir[0], -dir[1]] : dir, paint: PAINTS[Math.floor(chance(p[0], p[1], 3) * PAINTS.length)], tall: 0.95 + 0.2 * chance(p[0], p[1], 5) });
      }
    }
  }
  return out;
}

/** One car, 4.4 m long, its nose along x: the painted body in white, so every one can have its own colour. */
function carShape(): BufferGeometry {
  const [positions, normals, colours]: number[][] = [[], [], []];
  const add = (part: BufferGeometry, hex: string) => {
    const g = part.index ? part.toNonIndexed() : part;
    positions.push(...g.getAttribute('position').array);
    normals.push(...g.getAttribute('normal').array);
    const c = new Color(hex);
    for (let i = 0; i < g.getAttribute('position').count; i++) colours.push(c.r, c.g, c.b);
  };
  const side = (points: [number, number][], wide: number, bevel: number) => {
    const s = new Shape();
    points.forEach(([x, z], i) => (i ? s.lineTo(x, z) : s.moveTo(x, z)));
    s.closePath();
    // Drawn from the side, then stood up: x stays, the shape's y becomes up, and its depth becomes the width.
    return new ExtrudeGeometry(s, { depth: wide - 2 * bevel, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1 }).translate(0, 0, -(wide / 2 - bevel)).rotateX(Math.PI / 2);
  };
  add(side([[-2.08, 0.34], [2.08, 0.34], [2.14, 0.58], [1.95, 0.78], [0.95, 0.9], [-1.95, 0.94], [-2.12, 0.8]], 1.74, 0.06), '#ffffff');
  add(side([[-1.72, 0.92], [0.98, 0.9], [0.32, 1.38], [-1.18, 1.4]], 1.52, 0.08), '#2a3138');
  add(side([[-1.12, 1.41], [0.26, 1.39], [0.2, 1.46], [-1.06, 1.47]], 1.4, 0.03), '#ffffff');
  for (const x of [-1.32, 1.34]) for (const y of [-0.8, 0.8]) add(new CylinderGeometry(0.33, 0.33, 0.2, 14).translate(x, y, 0.33), '#26262a');
  for (const y of [-0.62, 0.62]) { add(side([[2.15, 0.6], [2.2, 0.6], [2.18, 0.72], [2.1, 0.72]], 0.34, 0.01).translate(0, y, 0), '#fbf6e2'); add(side([[-2.19, 0.66], [-2.12, 0.66], [-2.1, 0.8], [-2.17, 0.8]], 0.34, 0.01).translate(0, y, 0), '#a32a22'); }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  g.setAttribute('color', new Float32BufferAttribute(colours, 3));
  return g;
}

export function createFurniture(ways: readonly Way[], free: (p: Vec2) => boolean) {
  const group = new Group();
  // ---- Cars ----
  const cars = carsOn(ways, free);
  const mesh = new InstancedMesh(carShape(), new MeshLambertMaterial({ vertexColors: true }), Math.max(1, cars.length));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const [spot, colour] = [new Object3D(), new Color()];
  group.add(mesh);

  return {
    group,
    /** Keeps the traffic clear of whoever stands in the road. */
    clear([x, y]: Vec2, metres = 16) {
      let n = 0;
      for (const { at, dir, paint, tall } of cars) {
        if (Math.hypot(at[0] - x, at[1] - y) < metres) continue;
        spot.position.set(at[0], at[1], 0);
        spot.rotation.z = Math.atan2(dir[1], dir[0]);
        spot.scale.set(1, 1, tall);
        spot.updateMatrix();
        mesh.setMatrixAt(n, spot.matrix);
        mesh.setColorAt(n++, colour.set(paint));
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
  };
}
