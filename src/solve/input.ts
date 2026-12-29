import type { LngLat } from '../geom/types.ts';
import type { EdgeId, EdgeKind, PlotEdge, ProjectInput } from '../rules/types.ts';

let nextId = 1;
const newId = (): EdgeId => `e${nextId++}`;

export const NEIGHBOUR: EdgeKind = { kind: 'neighbour', wall: 'openings' };
export const MAX_VERTICES = 60;

const distance2 = (e: PlotEdge) => (e.a[0] - e.b[0]) ** 2 + (e.a[1] - e.b[1]) ** 2;

export function newProject(vertices: readonly LngLat[], kindOf: (i: number) => EdgeKind = () => NEIGHBOUR): ProjectInput {
  const edges = vertices.map((a, i): PlotEdge => ({
    id: newId(), a, b: vertices[(i + 1) % vertices.length], data: kindOf(i),
  }));
  return withGoverning({
    edges, use: 'condo', retailKind: 'department-store', condoUnitM2: 45, openPct: 0, shopFloors: 1, roomM2: 30, floorCapM2: 0, deedM2: 0, governingRoadEdge: null, subdividedFromLarger: false,
  });
}

/** Keeps the chosen road while it exists, and otherwise picks the widest. */
function withGoverning(input: ProjectInput): ProjectInput {
  const roads = input.edges.flatMap((e) => (e.data.kind === 'road' ? [{ id: e.id, width: e.data.road.rowWidthM }] : []));
  if (roads.some((r) => r.id === input.governingRoadEdge)) return input;
  const widest = roads.length ? roads.reduce((a, b) => (b.width > a.width ? b : a)).id : null;
  return widest === input.governingRoadEdge ? input : { ...input, governingRoadEdge: widest };
}

/** Vertex i is the start of edge i. */
export function moveVertex(input: ProjectInput, i: number, to: LngLat): ProjectInput {
  const n = input.edges.length;
  return {
    ...input,
    edges: input.edges.map((e, k) => (k === i ? { ...e, a: to } : k === (i + n - 1) % n ? { ...e, b: to } : e)),
  };
}

/** Adds a vertex on edge i. Both halves keep its settings; the new vertex has index i + 1. */
export function splitEdge(input: ProjectInput, i: number, at: LngLat): ProjectInput {
  if (input.edges.length >= MAX_VERTICES) return input;
  const e = input.edges[i];
  return { ...input, edges: [...input.edges.slice(0, i), { ...e, b: at }, { ...e, id: newId(), a: at }, ...input.edges.slice(i + 1)] };
}

/**
 * Removes vertex i. The merged edge keeps the settings of the longer of the two it replaces, unless that
 * would drop the plot's only road, without which nothing can be worked out.
 */
export function removeVertex(input: ProjectInput, i: number): ProjectInput {
  const n = input.edges.length;
  if (n <= 3) return input;
  const before = input.edges[(i + n - 1) % n];
  const after = input.edges[i];
  const [longer, shorter] = distance2(before) >= distance2(after) ? [before, after] : [after, before];
  const roadElsewhere = input.edges.some((e) => e !== shorter && e.data.kind === 'road');
  const kept = shorter.data.kind === 'road' && !roadElsewhere ? shorter : longer;
  const edges = input.edges.flatMap((e) => (e === after ? [] : e === before ? [{ ...kept, a: before.a, b: after.b }] : [e]));
  return withGoverning({ ...input, edges });
}

export function setEdgeKind(input: ProjectInput, id: EdgeId, data: EdgeKind): ProjectInput {
  return withGoverning({ ...input, edges: input.edges.map((e) => (e.id === id ? { ...e, data } : e)) });
}

// ---- Link format: base64url JSON, checked field by field because anyone can edit a link. ----

const VERSION = 1;
const WALLS = ['openings', 'blank'] as const;
const WIDTH_SOURCES = ['user', 'curated', 'estimate'] as const;
const USES = ['condo', 'office', 'retail', 'mixed', 'hotel'] as const; // links store the position, so only add at the end
const RETAIL = ['commercial', 'department-store'] as const;
export const ROAD_WIDTH_LIMITS = [1, 100] as const;
export const UNIT_LIMITS = [20, 500] as const;
export const OPEN_LIMITS = [0, 80] as const; // per cent
export const ROOM_LIMITS = [12, 200] as const;
export const CAP_LIMITS = [0, 2_000_000] as const; // m² of floors a budget pays for
export const DEED_LIMITS = [0, 200_000] as const; // m²
export const SHOP_FLOOR_LIMITS = [1, 10] as const;
const round8 = (v: number) => Math.round(v * 1e8) / 1e8; // about 1 mm

/** Corners as a link stores them, about 1 mm apart, so a shared link gives exactly the same numbers. */
export function asSaved(input: ProjectInput): ProjectInput {
  const at = ([lng, lat]: LngLat): LngLat => [round8(lng), round8(lat)];
  return { ...input, edges: input.edges.map((e) => ({ ...e, a: at(e.a), b: at(e.b) })) };
}

export function encodeProject(input: ProjectInput): string {
  const edges = input.edges.map(({ a, data }) => {
    const at = [round8(a[0]), round8(a[1])];
    if (data.kind === 'neighbour') return [...at, WALLS.indexOf(data.wall)];
    const { rowWidthM, widthSource, continuity, name } = data.road;
    return [...at, 2, rowWidthM, WIDTH_SOURCES.indexOf(widthSource), continuity === 'user-confirmed' ? 1 : 0, name];
  });
  const governing = input.edges.findIndex((e) => e.id === input.governingRoadEdge);
  const json = JSON.stringify([
    VERSION, USES.indexOf(input.use), RETAIL.indexOf(input.retailKind), input.condoUnitM2,
    input.subdividedFromLarger ? 1 : 0, governing, edges, input.bought ?? [], input.openPct, input.shopFloors,
    input.roomM2, input.floorCapM2, input.deedM2,
  ]);
  const bytes = String.fromCharCode(...new TextEncoder().encode(json));
  return btoa(bytes).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

/** Null when the text is not a project this version can read. */
export function decodeProject(text: string): ProjectInput | null {
  try {
    const bytes = Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
    const raw: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!Array.isArray(raw) || raw[0] !== VERSION) return null;
    const [, use, retail, unit, subdivided, governing, edges, bought, open = 0, shops = 1, room = 30, cap = 0, deed = 0] = raw as unknown[]; // older links stop sooner
    if (!Array.isArray(edges) || edges.length < 3 || edges.length > MAX_VERTICES) return null;
    const pick = <T>(list: readonly T[], i: unknown): T => {
      const value = typeof i === 'number' ? list[i] : undefined;
      if (value === undefined) throw new Error('Unknown option');
      return value;
    };
    const within = (v: unknown, lo: number, hi: number): number => {
      if (typeof v !== 'number' || !(v >= lo && v <= hi)) throw new Error('Number out of range');
      return v;
    };
    const kinds: EdgeKind[] = [];
    const vertices = (edges as unknown[]).map((e): LngLat => {
      if (!Array.isArray(e)) throw new Error('Bad edge');
      const [lng, lat, kind, width, source, confirmed, name] = e as unknown[];
      kinds.push(kind === 2
        ? { kind: 'road', road: {
            rowWidthM: within(width, ...ROAD_WIDTH_LIMITS), widthSource: pick(WIDTH_SOURCES, source),
            continuity: confirmed === 1 ? 'user-confirmed' : 'unverified',
            name: typeof name === 'string' ? name.slice(0, 80) : null,
          } }
        : { kind: 'neighbour', wall: pick(WALLS, kind) });
      return [within(lng, 100.3, 100.9), within(lat, 13.4, 14.1)]; // Bangkok
    });
    const made = newProject(vertices, (i) => kinds[i]);
    const chosen = typeof governing === 'number' ? made.edges[governing] : undefined;
    return withGoverning({
      ...made, use: pick(USES, use), retailKind: pick(RETAIL, retail), condoUnitM2: within(unit, ...UNIT_LIMITS),
      openPct: within(open, ...OPEN_LIMITS), shopFloors: Math.round(within(shops, ...SHOP_FLOOR_LIMITS)),
      roomM2: within(room, ...ROOM_LIMITS), floorCapM2: within(cap, ...CAP_LIMITS), deedM2: within(deed, ...DEED_LIMITS),
      subdividedFromLarger: subdivided === 1,
      bought: Array.isArray(bought) ? bought.filter((id): id is string => typeof id === 'string').slice(0, MAX_VERTICES) : [],
      governingRoadEdge: chosen?.data.kind === 'road' ? chosen.id : made.governingRoadEdge,
    });
  } catch {
    return null;
  }
}
