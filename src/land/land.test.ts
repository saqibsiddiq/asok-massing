import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { intersect, regionArea } from '../geom/boolean.ts';
import { makeFrame, toLngLat } from '../geom/projection.ts';
import { findRingProblem, signedArea } from '../geom/ring.ts';
import type { Ring, Vec2 } from '../geom/types.ts';
import { insideRing } from '../rules/measure.ts';
import { MAX_VERTICES, newProject } from '../solve/input.ts';
import { indexRoads, roadAlong } from '../solve/nearestRoad.ts';
import { solve } from '../solve/solve.ts';
import { extend, ground, holdCorner, isWithin, join, makeLand, tidy, trim, without } from './land.ts';
import type { Piece } from './land.ts';

const frame = makeFrame([100.5603, 13.737]);
const load = (n: string) => JSON.parse(readFileSync(`public/data/${n}.geojson`, 'utf8')).features;
const land = makeLand(frame, load('land'));
const roads = indexRoads(frame, load('roads'));
const empty = land.list.filter((p) => p.kind === 'empty');
const off = land.list.filter((p) => p.kind === 'protected');
const outline = (p: Piece): Ring => { const j = join([p]); if (!j.ok) throw new Error(p.id); return j.ring; };
const area = (r: Ring) => Math.abs(signedArea(r));
const box = (x0: number, y0: number, x1: number, y1: number): Ring => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const named = (n: string) => land.list.find((p) => p.name === n)!;

describe('the land data', () => {
  it('has clean outlines and one id each', () => {
    expect(new Set(land.list.map((p) => p.id)).size).toBe(land.list.length);
    expect(land.list.filter((p) => findRingProblem(p.ring))).toEqual([]);
  });
  it('has pieces that do not overlap', () => {
    const covered = regionArea(ground(land.list));
    expect((land.list.reduce((s, p) => s + area(p.ring) - p.holes.reduce((h, l) => h + area(l), 0), 0) - covered) / covered).toBeLessThan(0.002);
  });
  it('keeps a property that stands inside another one out of it', () => {
    const inner = off.find((p) => p.name === 'Residence of Ambassador of Japan')!;
    expect(land.under(inner.ring).map((p) => p.id)).toEqual([inner.id]);
    expect(land.list.filter((p) => p.holes.length).length).toBeGreaterThan(0);
  });
  it('marks the schools, embassies, hospitals, temples and parks we know are there', () => {
    for (const n of ['Wattana Wittaya Academy', 'New International School of Thailand', 'Embassy of India', 'Bumrungrad International Hospital', 'Benjakitti Park', 'Srinakharinwirot University Prasarnmit Campus', 'Calvary Baptist Church', 'The Siam Society']) {
      expect(named(n)?.kind, n).toBe('protected');
    }
  });
  it('keeps empty land off named roads', () => {
    const bad = empty.filter((p) => roads.some((r) => !r.service && r.widthM >= 12 && r.segment.some((v) => insideRing(v, p.ring))));
    expect(bad.map((p) => p.id)).toEqual([]);
  });
});

describe('what fits on empty land', () => {
  it('gives a building on nine in ten empty pieces; the rest are too small or thin', () => {
    const stations = load('stations');
    const fails = empty.filter((p) => {
      const ring = outline(p);
      const s = solve(newProject(ring.map((v) => toLngLat(frame, v)), (i) => {
        const road = roadAlong(roads, [ring[i], ring[(i + 1) % ring.length]]);
        return road ? { kind: 'road', road } : { kind: 'neighbour', wall: 'openings' };
      }), { frame, stations });
      return !s.ok || !(s.a?.ok || s.b?.ok);
    });
    expect(empty.length).toBeGreaterThan(35);
    expect(fails.length / empty.length).toBeLessThan(0.1);
    expect(Math.max(...fails.map((p) => p.areaM2))).toBeLessThan(1400);
  });
});

describe('pulling a corner', () => {
  it('never leaves the land, from any corner of any empty piece in any direction', () => {
    let pulls = 0;
    for (const p of empty) {
      const ring = outline(p);
      const allowed = ground([p]);
      ring.forEach((v, i) => {
        for (let k = 0; k < 6; k++) {
          const to: Vec2 = [v[0] + 60 * Math.cos((k * Math.PI) / 3), v[1] + 60 * Math.sin((k * Math.PI) / 3)];
          const next = ring.map((q, j) => (j === i ? holdCorner(ring, i, to, allowed) : q));
          expect(isWithin(signedArea(next) > 0 ? next : [...next].reverse(), allowed), `${p.id} corner ${i} way ${k}`).toBe(true);
          pulls++;
        }
      });
    }
    expect(pulls).toBeGreaterThan(1500);
  }, 30_000);
  it('goes where it is pulled inside the land, and slides along the border outside it', () => {
    const allowed = [{ outer: box(0, 0, 40, 40), holes: [] }];
    expect(holdCorner(box(0, 0, 40, 40), 2, [30, 25], allowed)).toEqual([30, 25]);
    expect(holdCorner(box(0, 0, 40, 20), 2, [70, 33], allowed)).toEqual([40, 33]);
  });
});

describe('joining land', () => {
  it('makes one clean outline for every neighbour of every empty piece', () => {
    let joined = 0;
    for (const p of empty) for (const q of land.nextTo([p.id]).filter((x) => x.kind !== 'protected')) {
      const j = join([p, q]);
      if (!j.ok) continue; // it would close in somebody else's land
      joined++;
      expect(findRingProblem(j.ring), `${p.id} + ${q.id}`).toBeNull();
      expect(isWithin(j.ring, ground([p, q]))).toBe(true);
      expect(area(j.ring) / (p.areaM2 + q.areaM2)).toBeGreaterThan(0.93);
    }
    expect(joined).toBeGreaterThan(100);
  });
  it('refuses land that does not touch, or that closes in somebody else', () => {
    expect(join([box(0, 0, 10, 10), box(20, 0, 30, 10)])).toEqual({ ok: false, why: 'APART' });
    const ring = [box(0, 0, 30, 10), box(0, 20, 30, 30), box(0, 10, 10, 20), box(20, 10, 30, 20)];
    expect(join(ring)).toEqual({ ok: false, why: 'SURROUNDS' });
  });
  it('adds whole neighbours to a plot that uses only part of its piece, and keeps its shape', () => {
    const at = (id: string, ring: Ring) => ({ id, kind: 'taken', ring, holes: [] }) as unknown as Piece;
    const [mine, next] = [at('a', box(0, 0, 40, 40)), at('b', box(40, 0, 70, 40))];
    const touching = extend([[10, 0], [39.999, 0], [40, 30], [10, 30]], [mine], next); // 1 mm short, as saved corners can be
    expect(touching.ok && area(touching.ring)).toBeCloseTo(30 * 30 + 30 * 40, 0);
    expect(extend(box(0, 0, 20, 40), [mine], next)).toEqual({ ok: false, why: 'APART' });
  });
  it('gives the first piece back when the second is taken out', () => {
    const p = land.get('way/1038720209')!;
    const q = land.get('way/1038720205')!;
    const j = join([p, q]);
    expect(j.ok && area(without(j.ring, q)!) / area(p.ring)).toBeGreaterThan(0.95);
  });
  it('drops small corners only when that gives land up', () => {
    expect(tidy([[0, 0], [20, 0], [40, -0.5], [40, 40], [0, 40]])).toHaveLength(5); // sticks in: stays
    expect(tidy([[0, 0], [20, -0.5], [40, 0], [40, 40], [0, 40]])).toHaveLength(4); // sticks out: goes
  });
});

describe('shapes from anywhere', () => {
  const around = (p: Piece, m: number): Ring => {
    const [xs, ys] = [p.ring.map((v) => v[0]), p.ring.map((v) => v[1])];
    return box(Math.min(...xs) - m, Math.min(...ys) - m, Math.max(...xs) + m, Math.max(...ys) + m);
  };
  it('cuts roads and every off-limits place out of a shape drawn over them', () => {
    let cuts = 0;
    for (const p of off.filter((x) => area(x.ring) < 20_000)) {
      const t = trim(land, around(p, 25));
      if (!t.ok) continue;
      cuts++;
      expect(t.lost, p.id).toContain(p);
      expect(regionArea(intersect([{ outer: t.ring, holes: [] }], ground(off))), p.id).toBeLessThan(2);
      expect(isWithin(t.ring, ground(t.pieces)), p.id).toBe(true);
      expect(t.ring.length).toBeLessThan(MAX_VERTICES * 2);
    }
    expect(cuts).toBeGreaterThan(8);
  });
  it('refuses a shape that goes all the way round an off-limits place', () => {
    const theirs = { id: 'school', kind: 'protected', ring: box(10, 10, 20, 20), holes: [] } as unknown as Piece;
    const half = (id: string, ring: Ring) => ({ id, kind: 'taken', ring, holes: [] }) as unknown as Piece;
    const left = half('left', [[0, 0], [15, 0], [15, 10], [10, 10], [10, 20], [15, 20], [15, 30], [0, 30]]);
    const right = half('right', [[15, 0], [30, 0], [30, 30], [15, 30], [15, 20], [20, 20], [20, 10], [15, 10]]);
    const small = { ...land, under: () => [left, right, theirs] };
    expect(trim(small, box(0, 0, 30, 30))).toEqual({ ok: false, why: 'SURROUNDS' });
    expect(without(box(0, 0, 30, 30), theirs)).toBeNull();
  });
  it('gives nothing for a shape inside a park', () => {
    const [x, y] = [0, 1].map((k) => named('Benjakitti Park').ring.reduce((s, v) => s + v[k], 0) / named('Benjakitti Park').ring.length);
    expect(trim(land, box(x - 15, y - 15, x + 15, y + 15))).toEqual({ ok: false, why: 'NOTHING' });
  });
  it('leaves a shape alone when all of it is on land somebody could buy', () => {
    const p = land.get('way/1304777443')!;
    const t = trim(land, p.ring);
    expect(t).toMatchObject({ ok: true, lostM2: 0, pieces: [{ id: p.id }] });
  });
});
