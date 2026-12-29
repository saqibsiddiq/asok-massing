// Short labels that stand beside the building: how tall it is, and what fills which floors.
import type { Design } from '../design/index.ts';
import { toLocal } from '../geom/projection.ts';
import type { Frame } from '../geom/types.ts';
import type { Envelope } from '../solve/envelope.ts';
import type { Vec2 } from '../geom/types.ts';
import { signedArea } from '../geom/ring.ts';
import { HIGH_RISE_DECK_M } from '../rules/limits.ts';
import type { FloorUse, ProjectInput } from '../rules/types.ts';

export interface Tag { text: string; small?: string; at: readonly Vec2[]; z: number; kind: 'top' | 'floors' | 'limit' | 'roof' | 'garden' | 'road'; warn?: string; round?: { at: readonly Vec2[]; z: number } }

const NAMES: Record<FloorUse, string> = { residential: 'Homes', office: 'Offices', retail: 'Shops', hotel: 'Hotel', parking: 'Parking', lobby: 'Lobby' };
const floorsText = (n: number) => (n === 1 ? '1 floor' : `${n} floors`);

/** `at` holds every corner the label may stand beside. The one furthest to the right on the screen is taken. */
export function tagsOf({ buildings }: Design): Tag[] {
  const tallest = buildings.reduce((a, b) => (b.deckM > a.deckM ? b : a));
  const tags: Tag[] = [];
  for (let i = 0; i < tallest.floors.length;) {
    const { use, z0 } = tallest.floors[i];
    let j = i;
    while (tallest.floors[j + 1]?.use === use) j++;
    const last = tallest.floors[j];
    if (use !== 'lobby') tags.push({ text: NAMES[use], small: floorsText(j - i + 1), at: tallest.floors[Math.floor((i + j) / 2)].plate.flatMap((p) => p.outer), z: (z0 + last.z0 + last.heightM) / 2, kind: 'floors' });
    i = j + 1;
  }
  tags.push({ text: `${Math.round(tallest.topM)} m`, small: floorsText(tallest.floors.length), at: tallest.floors.at(-1)!.plate.flatMap((p) => p.outer), z: tallest.topM, kind: 'top' });
  return tags;
}

/** The lowest and highest point of the legal limit. */
export function limitEnds({ base, maxTopAt }: Pick<Envelope, 'base' | 'maxTopAt'>): { low: { at: Vec2; z: number }; high: { at: Vec2; z: number } } | null {
  const all = base.flatMap((p) => p.outer).map((at) => ({ at, z: maxTopAt(at) }));
  if (!all.length) return null;
  return { low: all.reduce((a, b) => (b.z < a.z ? b : a)), high: all.reduce((a, b) => (b.z > a.z ? b : a)) };
}
const middle = (ring: readonly Vec2[]): Vec2 => [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
/** The few labels of the second look, each on a stem over the thing it names. */
export function pinsOf({ buildings, ground }: Design, input: ProjectInput, frame: Frame, say: { roof: string; garden: string | null }): Tag[] {
  const tallest = buildings.reduce((a, b) => (b.deckM > a.deckM ? b : a));
  const top = tallest.floors.at(-1)!.plate.reduce((a, b) => (b.outer.length > a.outer.length ? b : a)).outer;
  const pins: Tag[] = [{ text: say.roof, at: [middle(top)], z: tallest.topM, kind: 'roof' }];
  const beds = [...ground.planted].sort((a, b) => b.outer.length - a.outer.length);
  if (say.garden && beds.length) pins.push({ text: say.garden, at: [middle(beds[0].outer)], z: 5, kind: 'garden' });
  const front = input.edges.find((e) => e.id === input.governingRoadEdge);
  if (front?.data.kind === 'road') {
    const { rowWidthM, widthSource } = front.data.road;
    const [a, b] = [toLocal(frame, front.a), toLocal(frame, front.b)];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const flip = signedArea(input.edges.map((e) => toLocal(frame, e.a))) >= 0 ? 1 : -1;
    const out = rowWidthM / 2; // the middle of the road
    pins.push({ text: `Road ${rowWidthM} m wide`, ...(widthSource === 'estimate' && { warn: 'our guess' }), z: 0, kind: 'road',
      // Places along the road, the nearest first. The map takes one that the building does not hide.
      at: [0.5, 0.1, 0.9, -0.3, 1.3, -0.8, 1.8].map((t) => [a[0] + (b[0] - a[0]) * t + ((b[1] - a[1]) / long) * out * flip, a[1] + (b[1] - a[1]) * t - ((b[0] - a[0]) / long) * out * flip]),
      round: { at: buildings.flatMap((h) => h.floors[0].plate.flatMap((p) => [...p.outer])), z: tallest.topM },
    });
  }
  return pins;
}
const LEVEL_M = 1;
/** `mostM` is the highest point of the whole shape, which may lie between its corners. The panel names the same one. */
export function limitTags(envelope: Pick<Envelope, 'base' | 'maxTopAt'>, mostM = 0): Tag[] {
  const ends = limitEnds(envelope);
  if (!ends) return [];
  const { low, high } = ends;
  const m = (z: number) => (z === HIGH_RISE_DECK_M ? `under ${z} m` : `${Math.floor(z + 1e-6)} m`);
  if (high.z - low.z < LEVEL_M) return [{ text: m(high.z), small: 'legal limit', at: [high.at], z: high.z, kind: 'limit' }];
  return [
    { text: m(low.z), small: 'limit by the road', at: [low.at], z: low.z, kind: 'limit' },
    { text: m(Math.max(high.z, mostM)), small: 'limit at the back', at: [high.at], z: high.z, kind: 'limit' },
  ];
}

interface Placed { x: number; y: number; to: number }
const [GAP_PX, HIGH_PX] = [16, 27];
/** Moves labels down until none covers another. `to` keeps the height on the building each one points at. */
export function spread(wanted: readonly { x: number; y: number }[]): Placed[] {
  const out = wanted.map(({ x, y }) => ({ x: x + GAP_PX, y, to: y }));
  const order = [...out].sort((a, b) => a.y - b.y);
  for (let i = 1; i < order.length; i++) order[i].y = Math.max(order[i].y, order[i - 1].y + HIGH_PX);
  return out;
}
