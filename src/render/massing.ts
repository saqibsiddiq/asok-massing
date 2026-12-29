// Turns a design into triangles and lines: one colour per floor use, a line at every floor.
import type { Design } from '../design/index.ts';
import { ringEdges } from '../geom/ring.ts';
import type { Region, Segment } from '../geom/types.ts';
import { BLANK_PARAPET_M } from '../rules/limits.ts';
import { GROUND_COLOURS, USE_COLOURS } from './colours.ts';
import { FACADES } from './facade.ts';
import { pushPrism } from './prism.ts';

/** `facade` says for each corner how many bays along the wall and how many floors up it is, and what kind of wall it is (0 for none). */
export interface Massing { positions: number[]; normals: number[]; colours: number[]; facade: number[]; lines: number[]; garden: Region }
export const emptyMassing = (): Massing => ({ positions: [], normals: [], colours: [], facade: [], lines: [], garden: [] });

const rgb = new Map<string, readonly [number, number, number]>();
function linear(hex: string): readonly [number, number, number] {
  let c = rgb.get(hex);
  if (!c) {
    const at = (i: number) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; // Three works in linear colour
    };
    rgb.set(hex, (c = [at(1), at(3), at(5)]));
  }
  return c;
}

export function buildMassing({ buildings, ground }: Design): Massing {
  const out = emptyMassing();
  out.garden = ground.planted;
  const paint = (hex: string) => {
    const c = linear(hex);
    while (out.colours.length < out.positions.length) out.colours.push(...c);
    while (out.facade.length < out.positions.length) out.facade.push(0, 0, 0);
  };
  const outline = (plate: Region, z: number) => {
    for (const p of plate) {
      for (const [a, b] of [p.outer, ...p.holes].flatMap(ringEdges)) out.lines.push(a[0], a[1], z, b[0], b[1], z);
    }
  };
  const flat = (region: Region, z: number, hex: string) => {
    for (const p of region) pushPrism(out.positions, out.normals, p, z, z);
    paint(hex);
  };
  // Later layers sit slightly higher, so paving shows over planting where they meet.
  flat(ground.planted, 0.2, GROUND_COLOURS.planted);
  flat(ground.rearPassage, 0.25, GROUND_COLOURS.rearPassage);
  flat(ground.fireRoad, 0.3, GROUND_COLOURS.fireRoad);
  flat(ground.drive, 0.35, GROUND_COLOURS.drive);

  for (const { floors, deckM, parapets = [] } of buildings) {
    outline(floors[0].plate, 0);
    for (let i = 0; i < floors.length;) {
      let j = i; // floors with the same plate and use share their walls
      while (j < floors.length && floors[j].plate === floors[i].plate && floors[j].use === floors[i].use) {
        outline(floors[j].plate, floors[j].z0 + floors[j].heightM);
        j++;
      }
      const last = floors[j - 1];
      const { bayM, kind } = FACADES[floors[i].use];
      for (const p of floors[i].plate) {
        const roof = out.positions.length;
        const wallsM = pushPrism(out.positions, out.normals, p, floors[i].z0, last.z0 + last.heightM);
        while (out.facade.length < roof) out.facade.push(0, 0, 0);
        const walls = out.positions.length - wallsM.length * 18;
        while (out.facade.length < walls) out.facade.push(0, 0, 0);
        for (const long of wallsM) { // two triangles, in the order pushPrism makes them
          const bays = Math.round(long / bayM);
          const [k, up] = [bays ? kind : 0, j - i];
          out.facade.push(0, 0, k, bays, 0, k, bays, up, k, 0, 0, k, bays, up, k, 0, up, k);
        }
      }
      paint(USE_COLOURS[floors[i].use]);
      i = j;
    }
    for (const parapet of parapets) wall(out, parapet, deckM, deckM + BLANK_PARAPET_M);
    paint('#6b6f76');
  }
  return out;
}

function wall(out: Massing, [a, b]: Segment, z0: number, z1: number): void {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  out.positions.push(a[0], a[1], z0, b[0], b[1], z0, b[0], b[1], z1, a[0], a[1], z0, b[0], b[1], z1, a[0], a[1], z1);
  for (let k = 0; k < 6; k++) out.normals.push((b[1] - a[1]) / length, (a[0] - b[0]) / length, 0);
  out.lines.push(a[0], a[1], z1, b[0], b[1], z1);
}
