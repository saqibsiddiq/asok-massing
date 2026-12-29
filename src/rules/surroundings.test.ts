import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { regionArea } from '../geom/boolean.ts';
import { rect } from '../geom/fixtures.ts';
import { makeFrame, toLngLat, toLocal } from '../geom/projection.ts';
import { ringEdges } from '../geom/ring.ts';
import type { LngLat, Ring, Vec2 } from '../geom/types.ts';
import { newProject } from '../solve/input.ts';
import { solve } from '../solve/solve.ts';
import { road, side } from './fixtures.ts';
import { accessFits, gapToChain, straightAccess } from './measure.ts';
import { makeSurroundings, waterNear, zoneOf } from './surroundings.ts';

const frame = makeFrame([100.5603, 13.737]);
const read = (name: string) => JSON.parse(readFileSync(`public/data/${name}.geojson`, 'utf8')).features;
const around = makeSurroundings(frame, read('zones'), read('water'));
const square = (at: LngLat, m = 30): Ring => {
  const [x, y] = toLocal(frame, at);
  return rect(m, m).map(([a, b]): Vec2 => [x + a - m / 2, y + b - m / 2]);
};

describe('zones on the bundled map', () => {
  // Read by eye off the printed map, away from any border.
  it.each<[string, LngLat, string]>([
    ['Asok junction, north side', [100.5595, 13.7395], 'P5'],
    ['Nana, north of Sukhumvit', [100.5555, 13.7435], 'P5'],
    ['Soi 31', [100.5665, 13.7395], 'Y10'],
    ['Soi 4, deep in', [100.5545, 13.7365], 'Y10'],
    ['Benjakitti Park', [100.5565, 13.7305], 'state'],
    ['the university', [100.5650, 13.7455], 'state'],
  ])('%s', (_, at, id) => {
    expect(zoneOf(around, square(at))).toMatchObject({ id, sure: true, limits: id === 'P5' ? 'P5' : 'Y10' });
  });
  it('uses the stricter limits near a border or across one, and says it is not sure', () => {
    const p5 = around.zones.find((z) => z.zone === 'P5')!;
    const [a, b] = p5.edges.reduce((s, t) => (Math.hypot(t[1][0] - t[0][0], t[1][1] - t[0][1]) > Math.hypot(s[1][0] - s[0][0], s[1][1] - s[0][1]) ? t : s));
    const middle = toLngLat(frame, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    expect(zoneOf(around, square(middle))).toMatchObject({ sure: false, limits: 'Y10', borderM: 0 });
  });
});

it('does not take the end of our map for the edge of a zone', () => {
  // By the canal in the north and on Ratchadaphisek in the south, พ.5 runs on past the mapped area.
  for (const at of [[100.5590, 13.7472], [100.5612, 13.7288]] as LngLat[]) {
    expect(zoneOf(around, square(at, 16))).toMatchObject({ id: 'P5', sure: true });
  }
});

describe('water on the bundled map', () => {
  it('finds a canal beside a plot and nothing far from one', () => {
    const canal = around.water.find((w) => w.name === 'Khlong Saen Saep')!;
    const [p] = canal.bank[0];
    const near = rect(30, 30).map(([x, y]): Vec2 => [p[0] + x, p[1] - canal.halfM - 32 + y]);
    expect(waterNear(around, near).some((w) => w.name === 'Khlong Saen Saep' && w.setbackM === 6)).toBe(true);
    expect(waterNear(around, square([100.5610, 13.7385]))).toEqual([]);
  });
  it('keeps every floor of both designs back from it', () => {
    const plot = rect(60, 60);
    const bank = [[[-20, 62], [80, 62]]] as [Vec2, Vec2][];
    const wet = { zones: [], water: [{ name: 'Khlong', kind: 'channel' as const, guessed: false, setbackM: 6, halfM: 0, bank, box: [-20, 62, 80, 62] as const }] };
    const input = newProject(plot.map((p) => toLngLat(frame, p)), (i) => (i === 0 ? road(30) : side()));
    const [dry, s] = [solve(input, { frame, stations: [] }), solve(input, { frame, stations: [], around: wet })];
    if (!s.ok || !dry.ok) throw new Error('No plot');
    expect(regionArea(s.low.base)).toBeLessThan(regionArea(dry.low.base));
    for (const r of [s.a!, s.b!]) {
      if (!r.ok) throw new Error(r.reason);
      for (const f of r.design.buildings.flatMap((b) => b.floors)) expect(gapToChain(f.plate, bank)).toBeGreaterThanOrEqual(6);
      expect(r.design.checks.find((c) => c.id === 'WATER_SETBACK')!.status).toBe('pass');
    }
  });
});

describe('the way in for fire engines', () => {
  const [plot, front] = [rect(40, 60), ringEdges(rect(40, 60)).slice(0, 1)];
  const free = [{ outer: plot, holes: [] }];
  const block = (y: number) => [{ outer: rect(28, 20).map(([x, z]): Vec2 => [x + 6, z + y]), holes: [] }];
  it('is open with clear ground, and shut by planting across it', () => {
    expect(accessFits(free, [block(30)], front, 12)).toBe(true);
    const planted = (x1: number) => [{ outer: plot, holes: [[[0, 10], [0, 14], [x1, 14], [x1, 10]] as Ring] }];
    expect(accessFits(planted(27.9), [block(30)], front, 12)).toBe(true);
    expect(accessFits(planted(28.2), [block(30)], front, 12)).toBe(false);
  });
  it('is shut by a neck under 12 m, and may turn a corner', () => {
    const flag = (w: number): Ring => [[0, 0], [w, 0], [w, 30], [40, 30], [40, 90], [0, 90]];
    const at = (w: number, x: number) => {
      const ring = flag(w);
      return accessFits([{ outer: ring, holes: [] }], [[{ outer: rect(10, 20).map(([a, b]): Vec2 => [a + x, b + 45]), holes: [] }]], ringEdges(ring).slice(0, 1), 12);
    };
    expect([at(11.8, 2), at(12.1, 2), at(12.1, 28)]).toEqual([false, true, true]);
  });
  it('picks the straight strip that crosses the least planting', () => {
    const avoid = [{ outer: [[0, 8], [20, 8], [20, 20], [0, 20]] as Ring, holes: [] }];
    expect(straightAccess(plot, block(30), front, 12, avoid)!.lostM2).toBe(0);
    expect(straightAccess(plot, block(30), front, 12, [{ outer: [[0, 8], [40, 8], [40, 20], [0, 20]] as Ring, holes: [] }])!.lostM2).toBeCloseTo(144, 0);
  });
});

it('offers nothing private on state land', () => {
  const at = square([100.5565, 13.7305], 60).map((p) => toLngLat(frame, p));
  const s = solve(newProject(at, (i) => (i === 0 ? road(30) : side())), { frame, stations: [], around });
  expect(s.ok && [s.a!.ok, s.b!.ok, (s.a as { reason: string }).reason]).toEqual([false, false, expect.stringContaining('government use')]);
});
