// The train line, stations, skywalks and raised roads, and everything painted on the ground.
import { BufferAttribute, BufferGeometry, Color } from 'three';
import type { FeatureCollection, LineString, Point, Polygon as GeoPolygon } from 'geojson';
import { union } from '../geom/boolean.ts';
import { capsule } from '../geom/offset.ts';
import { toLocal } from '../geom/projection.ts';
import { distanceToSegment, signedArea } from '../geom/ring.ts';
import { triangulate } from '../geom/triangulate.ts';
import type { Frame, LngLat, Polygon, Ring, Vec2 } from '../geom/types.ts';
import { pushPrism } from '../render/prism.ts';
import type { SiteData } from '../render/siteData.ts';
import { along, drivenM, lanesOf, pavementM } from './roads.ts';
import type { Way } from './roads.ts';

export interface SceneProps { kind: 'rail' | 'skywalk' | 'tree' | 'tree-row' | 'green' | 'wood' | 'pitch' | 'crossing'; level?: number }
export type SceneData = FeatureCollection<LineString | Point | GeoPolygon, SceneProps>;

export interface Mesh3 { positions: number[]; normals: number[]; colours: number[] }
const empty = (): Mesh3 => ({ positions: [], normals: [], colours: [] });
const paint = new Color();
const colour = (m: Mesh3, hex: string) => { paint.set(hex); while (m.colours.length < m.positions.length) m.colours.push(paint.r, paint.g, paint.b); };

export function toGeometry(m: Mesh3): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(m.positions), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(m.normals), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(m.colours), 3));
  return g;
}

/** A solid with a floor as well as a roof, because people walk under it. */
function slab(m: Mesh3, p: Polygon, z0: number, z1: number, hex: string) {
  pushPrism(m.positions, m.normals, p, z0, z1);
  const { coords, indices } = triangulate(p);
  for (const i of [...indices].reverse()) { m.positions.push(coords[2 * i], coords[2 * i + 1], z0); m.normals.push(0, 0, -1); }
  colour(m, hex);
}
const boxRing = ([x, y]: Vec2, [ux, uy]: Vec2, long: number, wide: number): Ring => {
  const [a, b] = [long / 2, wide / 2];
  return [[-a, -b], [a, -b], [a, b], [-a, b]].map(([s, t]) => [x + ux * s - uy * t, y + uy * s + ux * t]);
};
const box = (m: Mesh3, at: Vec2, dir: Vec2, long: number, wide: number, z0: number, z1: number, hex: string) => {
  pushPrism(m.positions, m.normals, { outer: boxRing(at, dir, long, wide), holes: [] }, z0, z1);
  colour(m, hex);
};
/** A band that follows a line, joined up at its corners. */
const band = (lines: readonly (readonly Vec2[])[], half: number) =>
  union(lines.flatMap((line) => line.slice(1).flatMap((b, i) => (Math.hypot(b[0] - line[i][0], b[1] - line[i][1]) > 0.01 ? [{ outer: capsule([line[i], b], half, 4), holes: [] }] : []))));

const RAIL_M = 12.4; // top of the train deck. The map does not say; the real one is about this high
const LEVEL_M = 5.8; // one level of footbridge
const RAISED_M = 7.5; // a raised road
const CONCRETE = '#c3c0b8';

const linesOf = (frame: Frame, scene: SceneData, kind: SceneProps['kind']) => scene.features.filter((f) => f.properties.kind === kind && f.geometry.type === 'LineString')
  .map((f) => ({ level: f.properties.level ?? 1, line: (f.geometry as LineString).coordinates.map((c) => toLocal(frame, c as unknown as LngLat)) }));

export function buildInfra(frame: Frame, scene: SceneData, stations: SiteData['stations'], ways: readonly Way[]): Mesh3 {
  const m = empty();
  // ---- Trains ----
  const tracks = linesOf(frame, scene, 'rail').map((r) => r.line);
  for (const p of band(tracks, 2.3)) slab(m, p, RAIL_M - 1.9, RAIL_M, CONCRETE);
  for (const line of tracks) {
    for (const s of [-2.2, 2.2]) for (const { at, dir } of along(line, 6)) box(m, [at[0] - dir[1] * s, at[1] + dir[0] * s], dir, 6.05, 0.18, RAIL_M, RAIL_M + 0.95, '#d2cfc7');
  }
  const piers: Vec2[] = [];
  const pier = (at: Vec2, dir: Vec2, wide: number, top: number, thick = 1.7) => {
    if (piers.some((p) => Math.hypot(p[0] - at[0], p[1] - at[1]) < 16)) return;
    piers.push(at);
    box(m, at, dir, thick, thick, 0, top - 1.4, CONCRETE);
    box(m, at, dir, thick + 0.3, wide, top - 1.6, top, CONCRETE);
  };
  for (const line of tracks) {
    for (const { at, dir } of along(line, 30)) { // one column in the middle carries both tracks
      const other = tracks.filter((t) => t !== line).flatMap((t) => along(t, 2)).filter((q) => Math.hypot(q.at[0] - at[0], q.at[1] - at[1]) < 13)
        .sort((a, b) => Math.hypot(a.at[0] - at[0], a.at[1] - at[1]) - Math.hypot(b.at[0] - at[0], b.at[1] - at[1]))[0];
      const mid: Vec2 = other ? [(at[0] + other.at[0]) / 2, (at[1] + other.at[1]) / 2] : at;
      pier(mid, dir, other ? Math.hypot(other.at[0] - at[0], other.at[1] - at[1]) + 3.5 : 4, RAIL_M - 1.9);
    }
  }
  for (const f of stations.features) {
    if (f.geometry.type !== 'Polygon') continue;
    let outer: Ring = f.geometry.coordinates[0].slice(0, -1).map((c) => toLocal(frame, c as unknown as LngLat));
    if (signedArea(outer) < 0) outer = [...outer].reverse();
    slab(m, { outer, holes: [] }, RAIL_M - 0.4, RAIL_M + 1.1, '#cfccc4');
  }
  // ---- Skywalks ----
  const walks = linesOf(frame, scene, 'skywalk');
  for (const level of new Set(walks.map((w) => w.level))) {
    const own = walks.filter((w) => w.level === level).map((w) => w.line);
    const top = level * LEVEL_M;
    for (const p of band(own, 1.7)) { slab(m, p, top - 0.6, top, '#cbc8c0'); slab(m, p, top + 2.9, top + 3.05, '#b9bdbd'); }
    for (const line of own) {
      for (const { at, dir } of along(line, 5)) for (const s of [-1.6, 1.6]) {
        const side: Vec2 = [at[0] - dir[1] * s, at[1] + dir[0] * s];
        box(m, side, dir, 5, 0.08, top, top + 1.05, '#aeb4b3');
        box(m, side, dir, 0.14, 0.14, top, top + 3, '#8f9694');
      }
      if (own.length) for (const { at, dir } of along(line, 18)) pier(at, dir, 3, top - 0.6, 0.7);
    }
  }
  // ---- Raised roads ----
  const ground = new Set(ways.filter((w) => !w.props.elevated).flatMap((w) => w.line.map(String)));
  for (const { props, line } of ways) {
    if (!props.elevated || line.length < 2) continue;
    const half = drivenM(props) / 2 + 0.5;
    const cut = along(line, 6, 0);
    const total = cut.length * 6;
    const [low0, low1] = [ground.has(String(line[0])), ground.has(String(line.at(-1)))];
    const z = (i: number) => RAISED_M * Math.min(1, low0 ? (i * 6) / Math.min(70, total / 2) : 1, low1 ? Math.max(0, total - 6 - i * 6) / Math.min(70, total / 2) : 1);
    for (let i = 1; i < cut.length; i++) {
      const [a, b, za, zb] = [cut[i - 1], cut[i], z(i - 1), z(i)];
      if (Math.max(za, zb) < 0.3) continue;
      const edge = (c: typeof a, s: number): Vec2 => [c.at[0] - c.dir[1] * half * s, c.at[1] + c.dir[0] * half * s];
      const quad = (p: number[][], n: number[], hex: string) => { for (const k of [0, 1, 2, 0, 2, 3]) { m.positions.push(...p[k]); m.normals.push(...n); } colour(m, hex); };
      const [r0, r1, l0, l1] = [edge(a, -1), edge(b, -1), edge(a, 1), edge(b, 1)];
      quad([[...r0, za], [...r1, zb], [...l1, zb], [...l0, za]], [0, 0, 1], '#a7a6a2');
      quad([[...l0, za - 1], [...l1, zb - 1], [...r1, zb - 1], [...r0, za - 1]], [0, 0, -1], CONCRETE);
      quad([[...r0, za - 1], [...r1, zb - 1], [...r1, zb + 0.8], [...r0, za + 0.8]], [a.dir[1], -a.dir[0], 0], CONCRETE);
      quad([[...l1, zb - 1], [...l0, za - 1], [...l0, za + 0.8], [...l1, zb + 0.8]], [-a.dir[1], a.dir[0], 0], CONCRETE);
      if (i % 5 === 0 && za > 3) pier(a.at, a.dir, half * 1.5, za - 1, 1.3);
    }
  }
  return m;
}

/** Flat things in the order they are drawn, each over the one before. */
export interface Paint { hex: string; triangles: number[] }

export function buildGround(frame: Frame, scene: SceneData, water: SiteData['water'], ways: readonly Way[], inPlot: (p: Vec2) => boolean): Paint[] {
  const layer = (hex: string): Paint => ({ hex, triangles: [] });
  const [grass, wood, pitch, pond, kerb, path, tar, mark] = [layer('#a9b88f'), layer('#94a87c'), layer('#9db394'), layer('#8fa9ac'), layer('#c9c5bb'), layer('#b5b1a8'), layer('#86868a'), layer('#e9e7e0')];
  const fill = (to: Paint, p: Polygon) => { const { coords, indices } = triangulate(p); for (const i of indices) to.triangles.push(coords[2 * i], coords[2 * i + 1], 0); };
  const quad = (to: Paint, at: Vec2, dir: Vec2, long: number, wide: number) => { const r = boxRing(at, dir, long, wide); for (const k of [0, 1, 2, 0, 2, 3]) to.triangles.push(...r[k], 0); };
  const strip = (to: Paint, line: readonly Vec2[], half: number) => {
    line.forEach((p, i) => {
      if (i) {
        const a = line[i - 1];
        const long = Math.hypot(p[0] - a[0], p[1] - a[1]);
        if (long) quad(to, [(p[0] + a[0]) / 2, (p[1] + a[1]) / 2], [(p[0] - a[0]) / long, (p[1] - a[1]) / long], long, half * 2);
      }
      for (let k = 0; k < 8; k++) { // a round joint
        const [s, t] = [(k * Math.PI) / 4, ((k + 1) * Math.PI) / 4];
        to.triangles.push(p[0], p[1], 0, p[0] + half * Math.cos(s), p[1] + half * Math.sin(s), 0, p[0] + half * Math.cos(t), p[1] + half * Math.sin(t), 0);
      }
    });
  };
  const ring = (c: number[][]): Ring => { const r = c.slice(0, -1).map((q) => toLocal(frame, q as unknown as LngLat)); return signedArea(r) < 0 ? r.reverse() : r; };
  for (const f of scene.features) {
    if (f.geometry.type !== 'Polygon') continue;
    fill(f.properties.kind === 'pitch' ? pitch : f.properties.kind === 'wood' ? wood : grass, { outer: ring(f.geometry.coordinates[0]), holes: [] });
  }
  for (const f of water.features) {
    const g = f.geometry as { type: string; coordinates: unknown };
    const lines = (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []) as number[][][];
    for (const l of lines) strip(pond, l.map((c) => toLocal(frame, c as unknown as LngLat)), Math.max(2, (f.properties.widthM ?? 8) / 2));
    if (!lines.length) for (const c of (g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as number[][][][]) fill(pond, { outer: ring(c[0]), holes: c.slice(1).map((h) => [...ring(h)].reverse()) });
  }
  const flat = ways.filter((w) => !w.props.elevated && !w.props.tunnel && w.line.length > 1);
  for (const { props, line } of flat) {
    const half = drivenM(props) / 2;
    if (props.highway === 'pedestrian') { strip(path, line, half); continue; }
    if (props.highway === 'service' && line.some(inPlot)) continue;
    strip(kerb, line, half + pavementM(props));
    strip(tar, line, half);
    const lanes = lanesOf(props);
    if (lanes < 2 || props.highway === 'service') continue;
    for (let k = 1; k < lanes; k++) {
      const s = (k / lanes - 0.5) * half * 2;
      for (const { at, dir } of along(line, 8)) quad(mark, [at[0] - dir[1] * s, at[1] + dir[0] * s], dir, 2.6, 0.13);
    }
  }
  const main = flat.filter((w) => !/service|pedestrian/.test(w.props.highway));
  for (const f of scene.features) {
    if (f.properties.kind !== 'crossing' || f.geometry.type !== 'Point') continue;
    const p = toLocal(frame, f.geometry.coordinates as unknown as LngLat);
    let best: { d: number; dir: Vec2; half: number } | null = null;
    for (const { props, line } of main) for (let i = 1; i < line.length; i++) {
      const d = distanceToSegment(p, [line[i - 1], line[i]]);
      const long = Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
      if (long && d < 2 && (!best || d < best.d)) best = { d, dir: [(line[i][0] - line[i - 1][0]) / long, (line[i][1] - line[i - 1][1]) / long], half: drivenM(props) / 2 };
    }
    if (!best) continue;
    for (let s = -best.half + 0.6; s < best.half - 0.2; s += 1.05) quad(mark, [p[0] - best.dir[1] * s, p[1] + best.dir[0] * s], best.dir, 3, 0.5);
  }
  return [grass, wood, pitch, pond, kerb, path, tar, mark];
}
