// The design as a 3D file an architect can open: one named part per floor, in metres, with y up as the format wants.
import { BufferAttribute, BufferGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import type { Design } from '../design/index.ts';
import type { Region, Ring } from '../geom/types.ts';
import { GROUND_COLOURS, USE_COLOURS, USE_NAMES } from '../render/colours.ts';
import { pushPrism } from '../render/prism.ts';
import type { FloorUse } from '../rules/types.ts';

function part(name: string, region: Region, z0: number, z1: number, colour: string): Mesh {
  const positions: number[] = [];
  const normals: number[] = [];
  for (const p of region) pushPrism(positions, normals, p, z0, z1);
  const shape = new BufferGeometry();
  shape.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  shape.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  const mesh = new Mesh(shape, new MeshStandardMaterial({ color: colour, roughness: 0.9, metalness: 0 }));
  mesh.name = name;
  return mesh;
}

/** `ring` is the plot. The model sits round its first corner, because far-off origins make other programs jitter. */
export function makeModel(design: Design, ring: Ring): Group {
  const plan = new Group();
  plan.name = 'Plan';
  plan.add(part('Plot', [{ outer: ring, holes: [] }], 0, 0, '#d9dadd'));
  if (design.ground.planted.length) plan.add(part('Garden', design.ground.planted, 0.05, 0.05, GROUND_COLOURS.planted));
  for (const b of design.buildings) {
    const building = new Group();
    building.name = design.buildings.length > 1 ? `Building ${b.id}` : 'Building';
    for (const f of b.floors) building.add(part(`Floor ${f.index + 1} ${USE_NAMES[f.use as FloorUse]}`, f.plate, f.z0, f.z0 + f.heightM, USE_COLOURS[f.use]));
    plan.add(building);
  }
  plan.position.set(-ring[0][0], 0, ring[0][1]);
  plan.rotation.x = -Math.PI / 2;
  return plan;
}

export async function modelFile(design: Design, ring: Ring): Promise<Blob> {
  const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js'); // only fetched when asked for
  const data = await new GLTFExporter().parseAsync(makeModel(design, ring), { binary: true });
  return new Blob([data as ArrayBuffer], { type: 'model/gltf-binary' });
}
