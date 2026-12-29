import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Design } from '../design/index.ts';
import { regionArea, subtract } from '../geom/boolean.ts';
import { CONCAVE_12, L_SHAPE, mulberry32, randomPlot, rect } from '../geom/fixtures.ts';
import { MAPPED_AREA } from '../geom/plot.ts';
import { makeFrame, toLngLat } from '../geom/projection.ts';
import { distanceToChain, distanceToSegment, ringEdges } from '../geom/ring.ts';
import type { LngLat, Region, Ring, Vec2 } from '../geom/types.ts';
import { road, side } from '../rules/fixtures.ts';
import type { EdgeKind } from '../rules/types.ts';
import { emptyMesh, fillEnvelopeMesh } from './envelopeMesh.ts';
import {
  asSaved, decodeProject, encodeProject, moveVertex, newProject, removeVertex, setEdgeKind, splitEdge,
} from './input.ts';
import { indexRoads, roadAlong } from './nearestRoad.ts';
import { solve } from './solve.ts';

const frame = makeFrame([100.5603, 13.737]);
const context = { frame, stations: [] };
const onMap = (ring: Ring): LngLat[] => ring.map((p) => toLngLat(frame, p));
const project = (ring: Ring, kinds: EdgeKind[]) => newProject(onMap(ring), (i) => kinds[i]);
const solved = (ring: Ring, kinds: EdgeKind[]) => {
  const s = solve(project(ring, kinds), context);
  if (!s.ok) throw new Error(s.problem);
  return s;
};
const plot = (w: number, wall: 'openings' | 'blank' = 'openings') => solved(rect(40, 50), [road(w), side(wall), side(), side()]);

describe('envelopes', () => {
  it('sets back each edge by its own rule', () => {
    const { low, high } = plot(30, 'blank');
    expect(low.setbacks.map((s) => s.metres)).toEqual([2, 2, 3, 3]);
    expect(high!.setbacks.map((s) => s.metres)).toEqual([6, 6, 6, 6]);
    expect(regionArea(low.base)).toBeCloseTo(35 * 45, 0);
    expect(regionArea(high!.base)).toBeCloseTo(28 * 38, 0);
  });

  it('reaches 72 m at the front of a 30 m road, and stays under 23 m in the low regime', () => {
    const { low, high } = plot(30);
    expect(high!.maxTopAt([20, 6])).toBeCloseTo(72, 2);
    expect(low.maxTopAt([20, 40])).toBe(23);
    expect(low.regionAtTop(23)).toEqual([]);
    expect(low.regionAtTop(22.9)).toBe(low.base);
  });

  it('refuses a high-rise on a narrow road or a short frontage, and says which', () => {
    expect(plot(9.9)).toMatchObject({ high: null, highBlockedBy: expect.stringContaining('10 m wide') });
    expect(plot(10).high).not.toBeNull();
    const short = solved([[0, 0], [11, 0], [40, 0], [40, 50], [0, 50]], [road(30), side(), side(), side(), side()]);
    expect(short.highBlockedBy).toContain('12 m of frontage');
  });

  it('obeys every road when a corner plot is too long for the wider one to stand in', () => {
    const corner = (depth: number) =>
      solved(rect(40, depth), [road(30, { name: 'Wide' }), road(12, { name: 'Narrow' }), side(), side()]).high!;
    expect(corner(60).drivenBy).toHaveLength(1);
    const long = corner(90);
    expect(long.drivenBy).toHaveLength(2);
    expect(long.maxTopAt([34, 45])).toBeCloseTo(2 * (12 + 6), 2);
    for (const { outer } of long.regionAtTop(50)) {
      for (const p of outer) expect(long.maxTopAt(p)).toBeGreaterThanOrEqual(50);
    }
  });

  it('reports what is wrong instead of guessing', () => {
    expect(solve(project(rect(40, 50), [side(), side(), side(), side()]), context)).toEqual({ ok: false, problem: 'NO_ROAD_EDGE' });
    const bow = project([[0, 0], [40, 50], [40, 0], [0, 50]], [road(30), side(), side(), side()]);
    expect(solve(bow, context)).toEqual({ ok: false, problem: 'SELF_INTERSECTING' });
  });

  it('leaves an empty envelope when setbacks use up the plot', () => {
    expect(solved(rect(11, 11), [road(30), side(), side(), side()])).toMatchObject({ high: null });
    expect(solved(rect(13, 11), [road(30), side(), side(), side()]).high!.base).toEqual([]);
  });
});

describe('envelope mesh', () => {
  const build = (base: Region, maxTopAt: (p: Vec2) => number) => {
    const mesh = emptyMesh();
    fillEnvelopeMesh(base, maxTopAt, mesh);
    return mesh;
  };
  /** Every edge of a closed surface is used once in each direction. The floor is open, so skip z = 0. */
  const cracks = (positions: number[]) => {
    const count = new Map<string, number>();
    const key = (i: number) => positions.slice(3 * i, 3 * i + 3).map((v) => v.toFixed(4)).join();
    for (let t = 0; t < positions.length / 9; t++) {
      for (let k = 0; k < 3; k++) {
        const [a, b] = [key(3 * t + k), key(3 * t + ((k + 1) % 3))];
        if (a.endsWith(',0.0000') && b.endsWith(',0.0000')) continue;
        count.set(`${a}|${b}`, (count.get(`${a}|${b}`) ?? 0) + 1);
        count.set(`${b}|${a}`, (count.get(`${b}|${a}`) ?? 0) - 1);
      }
    }
    return [...count.values()].filter((v) => v !== 0).length;
  };

  it('draws a straight frontage as one flat slope, with no needless triangles', () => {
    const { high } = plot(30);
    const mesh = build(high!.base, high!.maxTopAt);
    expect(mesh.positions.length / 9).toBe(2 + 4 * 2);
    expect(mesh.topM).toBeCloseTo(2 * (30 + 44), 1);
  });

  it('has no cracks and matches the legal limit, on bent, concave and creased cases', () => {
    const random = mulberry32(5);
    const cases = [
      solved(L_SHAPE, L_SHAPE.map((_, i) => (i === 0 ? road(12) : side()))),
      solved(CONCAVE_12, CONCAVE_12.map((_, i) => (i < 2 ? road(10) : side()))),
      solved(rect(40, 90), [road(30, { name: 'Wide' }), road(12, { name: 'Narrow' }), side(), side()]),
      plot(4), // the 23 m cap creases the slope
    ];
    for (let i = 0; i < 60; i++) {
      const ring = randomPlot(random);
      const s = solve(project(ring, ring.map((_, k) => (k === 0 ? road(12) : side()))), context);
      if (s.ok) cases.push(s);
    }
    expect(cases.length).toBeGreaterThan(45);
    for (const s of cases) {
      for (const e of [s.low, s.high]) {
        if (!e) continue;
        const { positions, normals } = build(e.base, e.maxTopAt);
        expect(cracks(positions)).toBe(0);
        expect(normals.length).toBe(positions.length);
        let [atCorners, atCentres] = [0, 0]; // worst gaps between the surface and the legal limit
        for (let i = 0; i < positions.length; i += 3) {
          const [x, y, z] = positions.slice(i, i + 3);
          if (z !== 0) atCorners = Math.max(atCorners, Math.abs(z - e.maxTopAt([x, y])));
        }
        for (let i = 0; i < positions.length; i += 9) { // roof triangles, tested at their centres
          if (normals[i + 2] < 0.01) continue;
          const mean = (k: number) => (positions[i + k] + positions[i + 3 + k] + positions[i + 6 + k]) / 3;
          atCentres = Math.max(atCentres, Math.abs(mean(2) - e.maxTopAt([mean(0), mean(1)])));
        }
        expect(atCorners).toBeLessThan(1e-6);
        expect(atCentres).toBeLessThan(2);
      }
    }
  });
});

// Real failures: with three roads creasing the roof, an earlier version split one triangle for ever.
it.each<[number, Ring]>([
  [30, [[-14.2455434, -19.1373844], [44.9502995, -19.4244708], [79.1010941, 40.5322562], [-17.4175744, 43.2140517]]],
  [16, [[-4.4599377, -20.7625614], [42.2630965, 21.6324451], [86.9554485, 47.512482], [-8.9328705, 40.8853780]]],
  [16, [[20.6225695, -10.4189057], [42.7372204, 15.6056458], [86.5701841, 42.7572329], [-16.3326425, 49.1610296]]],
])('finishes on a skewed plot with a %s m road and two sois', (width, ring) => {
  const { high } = solved(ring, [road(width, { name: 'A' }), road(8, { name: 'B' }), road(8, { name: 'C' }), side()]);
  const mesh = emptyMesh();
  fillEnvelopeMesh(high!.base, high!.maxTopAt, mesh);
  expect(high!.drivenBy).toHaveLength(3);
  expect(mesh.positions.length / 9).toBeGreaterThan(100);
  expect(mesh.positions.length / 9).toBeLessThan(8000);
});

describe('editing', () => {
  const start = () => project(rect(40, 50), [road(30), side('blank'), side(), side()]);
  const closed = (p: ReturnType<typeof start>) =>
    p.edges.every((e, i) => e.b === p.edges[(i + 1) % p.edges.length].a);

  it('keeps the loop closed and the ids stable when a vertex moves', () => {
    const p = start();
    for (let i = 0; i < 4; i++) {
      const moved = moveVertex(p, i, [100.561, 13.7371]);
      expect(closed(moved)).toBe(true);
      expect(moved.edges.map((e) => e.id)).toEqual(p.edges.map((e) => e.id));
    }
  });

  it('gives both halves of a split edge its settings', () => {
    const p = splitEdge(start(), 0, onMap([[20, 0]])[0]);
    expect(p.edges).toHaveLength(5);
    expect(closed(p)).toBe(true);
    expect(p.edges[1].data).toEqual(p.edges[0].data);
    expect(new Set(p.edges.map((e) => e.id)).size).toBe(5);
    const s = solve(p, context);
    expect(s.ok && s.site.fronts.map((f) => Math.round(f.lengthM))).toEqual([40]);
  });

  it('merges to the longer edge when a vertex goes, and stops at a triangle', () => {
    const corner = start();
    const p = removeVertex(corner, 0); // joins the 50 m side and the 40 m road
    expect(p.edges).toHaveLength(3);
    expect(closed(p)).toBe(true);
    expect(p.edges.map((e) => e.data.kind)).toContain('road'); // the only road outlives a longer neighbour
    expect(removeVertex(p, 1)).toBe(p);
    const other = setEdgeKind(corner, corner.edges[2].id, road(12));
    expect(removeVertex(other, 0).edges.filter((e) => e.data.kind === 'road')).toHaveLength(1); // the longer wins
  });

  it('chooses another road when the governing one stops being a road', () => {
    const p = start();
    const two = setEdgeKind(p, p.edges[2].id, road(12));
    expect(two.governingRoadEdge).toBe(p.edges[0].id);
    expect(setEdgeKind(two, p.edges[0].id, side()).governingRoadEdge).toBe(p.edges[2].id);
  });

  it('solves the same plot whichever way it was drawn', () => {
    const forward = solve(start(), context);
    const back = solve(project([...rect(40, 50)].reverse(), [side(), side('blank'), road(30), side()]), context);
    if (!forward.ok || !back.ok) throw new Error('both should solve');
    expect(regionArea(subtract(forward.low.base, back.low.base))).toBeLessThan(0.01);
    expect(back.edgeIds[back.site.kinds.findIndex((k) => k.kind === 'road')]).toBeTruthy();
  });
});

describe('links', () => {
  const p = project(rect(40, 50), [road(30, { name: 'ถนนสุขุมวิท' }), side('blank'), side(), road(8, { widthSource: 'estimate', continuity: 'unverified' })]);

  it('restores the same project to within 2 mm', () => {
    const text = encodeProject({ ...p, use: 'office', subdividedFromLarger: true, governingRoadEdge: p.edges[3].id });
    expect(text).toMatch(/^[\w-]+$/);
    const back = decodeProject(text)!;
    expect(back).toMatchObject({ use: 'office', subdividedFromLarger: true, governingRoadEdge: back.edges[3].id });
    for (const use of ['condo', 'office', 'retail', 'mixed'] as const) expect(decodeProject(encodeProject({ ...p, use }))!.use).toBe(use);
    expect(decodeProject(encodeProject({ ...p, openPct: 55, shopFloors: 3 }))).toMatchObject({ openPct: 55, shopFloors: 3 });
    const older = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0)))) as unknown[];
    const again = decodeProject(btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(older.slice(0, 8))))));
    expect(again).toMatchObject({ use: 'office', openPct: 0, shopFloors: 1 }); // saved before the sliders
    expect(back.edges.map((e) => e.data)).toEqual(p.edges.map((e) => e.data));
    back.edges.forEach((e, i) => {
      expect(Math.abs(e.a[0] - p.edges[i].a[0]) * 108_000).toBeLessThan(0.002);
      expect(Math.abs(e.a[1] - p.edges[i].a[1]) * 111_000).toBeLessThan(0.002);
    });
  });

  it('rejects damaged and hostile links', () => {
    const forge = (v: unknown) => btoa(JSON.stringify(v));
    const edge = [100.56, 13.737, 0];
    for (const bad of ['', '%%%', 'abc', forge({}), forge([2]), forge([1, 0, 0, 45, 0, 0, [edge, edge]]),
      forge([1, 0, 0, 45, 0, 0, [edge, edge, [0, 0, 0]]]), forge([1, 0, 0, 45, 0, 0, [edge, edge, [100.56, 13.7, 2, -5, 0, 0, null]]]),
      forge([1, 9, 0, 45, 0, 0, [edge, edge, edge]]), forge([1, 0, 0, 45, 0, 0, Array(61).fill(edge)])]) {
      expect(decodeProject(bad)).toBeNull();
    }
    expect(decodeProject(forge([1, 0, 0, 45, 0, 0, [edge, edge, edge]]))).not.toBeNull();
  });
});

describe('road suggestions', () => {
  const feature = (highway: string, y: number, extra = {}) => ({
    properties: { name: highway, highway, elevated: false, tunnel: false, ...extra },
    geometry: { coordinates: onMap([[-100, y], [100, y]]) as unknown as number[][] },
  });
  const edge = [[0, 0], [40, 0]] as const;
  it('finds the road beside an edge and marks its width as an estimate', () => {
    const roads = indexRoads(frame, [feature('primary', -18), feature('residential', 60)]);
    expect(roadAlong(roads, edge)).toEqual({ name: 'primary', rowWidthM: 30, widthSource: 'estimate', continuity: 'unverified' });
    expect(roadAlong(roads, [[40, 0], [40, 50]])).toBeNull(); // at right angles
  });
  it('ignores flyovers, tunnels, footpaths and roads across another plot', () => {
    const roads = indexRoads(frame, [
      feature('primary', -5, { elevated: true }), feature('service', -5, { tunnel: true }), feature('pedestrian', -3), feature('residential', -20),
    ]);
    expect(roadAlong(roads, edge)).toBeNull();
    expect(roadAlong(roads, edge, { anyDistance: true })?.name).toBe('residential');
  });
  it('takes a driveway for a road only when asked to', () => {
    const roads = indexRoads(frame, [feature('service', -5, { private: true, name: null })]);
    expect(roadAlong(roads, edge)).toBeNull();
    expect(roadAlong(roads, edge, { privateToo: true })?.name).toBe('Private lane');
  });
  it('finds Sukhumvit Road in the bundled data', () => {
    const { features } = JSON.parse(readFileSync('public/data/roads.geojson', 'utf8'));
    const roads = indexRoads(frame, features);
    const sukhumvit = roads.filter((r) => r.name === 'Sukhumvit Road');
    expect(sukhumvit.length).toBeGreaterThan(5);
    const [a, b] = sukhumvit.reduce((m, r) => (distanceToSegment([0, 0], r.segment) < distanceToSegment([0, 0], m.segment) ? r : m)).segment;
    const n: Vec2 = [-(b[1] - a[1]), b[0] - a[0]];
    const len = Math.hypot(...n);
    const off = (p: Vec2, d: number): Vec2 => [p[0] + (n[0] / len) * d, p[1] + (n[1] / len) * d];
    expect(roadAlong(roads, [off(a, 0.5), off(b, 0.5)])).not.toBeNull();
  });
});

it('keeps random envelopes clear of every edge, in both regimes', () => {
  const random = mulberry32(77);
  let tested = 0;
  for (let i = 0; i < 150; i++) {
    const ring = randomPlot(random);
    const s = solve(project(ring, ring.map((_, k) => (k % 4 === 0 ? road(6 + 30 * random()) : side(k % 3 ? 'openings' : 'blank')))), context);
    if (!s.ok) continue;
    for (const e of [s.low, s.high]) {
      if (!e) continue;
      for (const { outer } of e.base) {
        tested++;
        s.site.edges.forEach((edge, k) => {
          for (const p of outer) expect(distanceToSegment(p, edge)).toBeGreaterThanOrEqual(e.setbacks[k].metres);
          for (const [a] of ringEdges(outer)) expect(distanceToChain(a, [edge])).toBeGreaterThanOrEqual(e.setbacks[k].metres);
        });
      }
    }
  }
  expect(tested).toBeGreaterThan(50);
});

it('gives exactly the same designs when a saved plot is opened from its link', () => {
  const random = mulberry32(77);
  for (let i = 0; i < 12; i++) {
    const ring = [[0, 0], [70 + 20 * random(), 0], [72 + 9 * random(), 70 + random()], [random(), 71]] as const;
    const saved = asSaved(newProject(ring.map((p) => toLngLat(frame, p)), (k) => (k ? side() : road(30))));
    const [here, there] = [saved, decodeProject(encodeProject(saved))!].map((p) => solve(p, { frame, stations: [] }));
    if (!here.ok || !there.ok) throw new Error('No solution');
    expect(there.a).toEqual(here.a);
    expect(there.b).toEqual(here.b);
  }
});

it('offers two low designs that differ where no tower fits, and follows the open share asked for', () => {
  const p = project(rect(45, 60), [road(8), side(), side(), side()]);
  const run = (patch = {}) => {
    const s = solve({ ...p, ...patch }, { frame, stations: [] });
    if (!s.ok || !s.a?.ok || !s.b?.ok) throw new Error('No solution');
    const open = [s.a.design, s.b.design].map((d) => d.metrics.openProvidedM2 / d.metrics.landM2);
    return { open, a: s.a.design, b: s.b.design, least: s.least! };
  };
  const usual = run();
  expect(usual.a.note).not.toBe(null);
  expect(usual.a.metrics.gfaM2).toBeGreaterThan(usual.b.metrics.gfaM2 * 1.1);
  expect(usual.open[1]).toBeCloseTo(0.5, 1);
  const green = run({ openPct: 65 });
  expect(green.open[1]).toBeCloseTo(0.65, 1);
  expect(green.a.metrics).toEqual(usual.a.metrics); // the one with the most floor space stays to compare with
  expect(green.least.B).toBeCloseTo(usual.open[0], 6);
});

it('takes floors off for a budget and leaves the ground, the garden and the ends of the sliders alone', () => {
  const tallest = (d: Design) => Math.max(...d.buildings.map((b) => b.floors.length));
  for (const [ring, w] of [[rect(40, 50), 30], [rect(40, 50), 8], [L_SHAPE, 30]] as const) for (const [use, openPct] of [['condo', 0], ['mixed', 65], ['office', 0]] as const) {
    const run = (floorCapM2: number) => {
      const s = solve({ ...project(ring, ring.map((_, i) => (i ? side() : road(w)))), use, openPct, floorCapM2 }, context);
      if (!s.ok || !s.a?.ok || !s.b?.ok) throw new Error('No solution');
      return { designs: [s.a.design, s.b.design], ends: [s.plainM2, s.mostM2, s.least, s.tower] };
    };
    const free = run(0);
    free.designs.forEach((full, i) => {
      const cap = Math.round(full.metrics.gfaM2 * 0.7);
      const poor = run(cap);
      const d = poor.designs[i];
      expect(d.metrics.gfaM2).toBeLessThanOrEqual(cap);
      expect(d.stoppedBy).toBe('BUDGET');
      expect(tallest(d)).toBeLessThan(tallest(full));
      expect(Math.abs(d.metrics.openProvidedM2 - full.metrics.openProvidedM2) / full.metrics.landM2).toBeLessThan(0.05);
      expect(d.checks.filter((c) => c.status === 'fail')).toEqual([]);
      expect(poor.ends).toEqual(free.ends);
    });
  }
});

it('uses the same mapped area as the script that fetched the data', () => {
  const [, box] = /const BBOX = \[(.+?)\]/.exec(readFileSync('scripts/build-site-data.mjs', 'utf8'))!;
  const [south, west, north, east] = box.split(',').map(Number);
  expect([...MAPPED_AREA]).toEqual([west, south, east, north]);
});

describe('breaking it', () => {
  const problem = (ring: Ring) => {
    const s = solve(project(ring, [road(30), ...Array.from({ length: 60 }, () => side())]), context);
    return s.ok ? null : s.problem;
  };
  it('names what is wrong with a plot it cannot use', () => {
    expect(problem([[0, 0], [40, 40], [40, 0], [0, 40]])).toBe('SELF_INTERSECTING');
    expect(problem([[0, 0], [40, 0], [80, 0]])).toBe('SELF_INTERSECTING');
    expect(problem([[0, 0], [40, 0], [40, 0], [40, 40], [0, 40]])).toBe('TOO_SMALL');
    expect(problem(rect(300, 300))).toBe('TOO_LARGE');
    expect(problem(rect(223, 223))).toBeNull();
    expect(problem(rect(40, 50).map(([x, y]) => [x + 20_000, y] as const))).toBe('OUTSIDE_AREA');
    expect(problem(rect(40, 50).map(([x, y]) => [x + 1240, y] as const))).toBe('OUTSIDE_AREA'); // straddles the edge
  });
  it.each<[string, Ring]>([
    ['a 60 x 3 m strip', rect(60, 3)], ['a 200 x 9 m strip', rect(200, 9)], ['an 8 x 120 m strip', rect(8, 120)],
    ['a needle', [[0, 0], [100, 0], [50, 2]]], ['a 1 m square', rect(1, 1)],
  ])('explains why %s gets no design', (_, ring) => {
    const { a, b } = solved(ring, [road(30), side(), side(), side()]);
    for (const r of [a, b]) expect(r).toMatchObject({ ok: false, reason: expect.stringMatching(/setbacks|block/) });
  });
  it('still designs around a spike and a corner on a straight edge', () => {
    const spike: Ring = [[0, 0], [20, 0], [40, 0], [40, 40], [20.05, 40], [20, 90], [19.95, 40], [0, 40]];
    const { a, b } = solved(spike, [road(30), road(30), side(), side(), side(), side(), side(), side()]);
    expect([a?.ok, b?.ok]).toEqual([true, true]);
  });
  it('fills the largest plot allowed instead of leaving most of it empty', () => {
    const { b } = solved(rect(223, 223), [road(30), side(), side(), side()]);
    if (!b?.ok) throw new Error('No design');
    expect(b.design.metrics.far).toBeGreaterThan(4);
  });
  it('keeps the only road when a corner beside it is removed', () => {
    const start = project(rect(40, 50), [road(30), side(), side(), side()]);
    for (const i of [0, 1, 2, 3]) {
      const after = removeVertex(start, i);
      expect(after.edges.filter((e) => e.data.kind === 'road')).toHaveLength(1);
      expect(after.governingRoadEdge).toBe(after.edges.find((e) => e.data.kind === 'road')!.id);
    }
  });
});
