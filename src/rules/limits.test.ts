import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rect } from '../geom/fixtures.ts';
import { makeFrame } from '../geom/projection.ts';
import { road, side } from './fixtures.ts';
import { blockGap, carsRequired, highRegimeGfaCap, hotelCars, roomsIn, openSpaceNeeds, regimeFor, roadSetback, sideSetback } from './limits.ts';
import type { AreaByUse } from './limits.ts';
import { makeSite, roadFronts, stationReach } from './site.ts';

const areas = (a: Partial<AreaByUse>): AreaByUse => ({ parking: 0, lobby: 0, retail: 0, office: 0, residential: 0, hotel: 0, ...a });
const shop = { condoUnitM2: 45, roomM2: 30, retailKind: 'commercial' as const };

it.each([['openings', 9, 2], ['openings', 9.01, 3], ['blank', 15, 1], ['blank', 15.01, 2]] as const)(
  'a wall with %s and a top at %s m stands %s m off', (wall, top, metres) => {
    expect(sideSetback(wall, top)).toBe(metres);
  });

it('uses 6 m to every road in the high regime', () => {
  expect([roadSetback('high', 30), roadSetback('low', 30), roadSetback('low', 16)]).toEqual([6, 2, 1.6]);
});

it.each([[9, 9, 4], [9, 9.01, 5], [22.9, 9, 5], [22.9, 22.9, 6]])(
  'blocks with tops at %s and %s m stand %s m apart', (a, b, gap) => expect(blockGap(a, b)).toBe(gap));

it.each([
  [22.99, 9_999.99, 'low'], [23, 100, 'high'], [10, 10_000, 'high'], [23, 10_000, 'high'],
] as const)('a %s m deck with %s m2 in the building is the %s regime', (deck, gfa, regime) => {
  expect(regimeFor(deck, gfa)).toBe(regime);
});

describe('open space', () => {
  it('switches a condo to OSR only above FAR 10', () => {
    expect(openSpaceNeeds(2000, 20_000, 'condo')).toMatchObject({ requiredM2: 600, plantedM2: 300, binding: 'BUILDING_CONTROL' });
    expect(openSpaceNeeds(2000, 20_100, 'condo').binding).toBe('OSR');
    expect(openSpaceNeeds(2000, 20_000, 'mixed').requiredM2).toBe(600); // any housing brings the higher share
    expect(openSpaceNeeds(2000, 2_000, 'retail').requiredM2).toBe(200);
  });
  it('switches an office to OSR above FAR 3.33', () => {
    expect(openSpaceNeeds(3000, 9_990, 'office').binding).toBe('BUILDING_CONTROL');
    expect(openSpaceNeeds(3000, 10_010, 'office').binding).toBe('OSR');
  });
});

describe('road gates', () => {
  const cap = (width: number, frontage: number) =>
    highRegimeGfaCap(roadFronts(rect(frontage, 50), [road(width), side(), side(), side()])[0]);
  it.each([[9.99, 40, 0], [10, 40, 30_000], [17.99, 40, 30_000], [18, 40, Infinity], [30, 11.99, 0], [30, 12, Infinity]])(
    'a %s m road with %s m of frontage allows %s m2', (w, f, m2) => expect(cap(w, f)).toBe(m2));
});

describe('parking', () => {
  it('takes the larger of the two counts for a large building', () => {
    expect(carsRequired(areas({ office: 6000, parking: 3000 }), 22, shop)).toBe(100); // 6000/60 beats 9000/120
    expect(carsRequired(areas({ residential: 12_000 }), 60, shop)).toBe(100); // small units: 12000/120
    expect(carsRequired(areas({ residential: 12_000 }), 60, { ...shop, condoUnitM2: 60 })).toBe(200);
  });
  it('rounds part cars up within each use', () => {
    expect(carsRequired(areas({ office: 301, retail: 301 }), 8, shop)).toBe(12);
  });
  it('asks nothing of a small office, and charges a department store three times a shop', () => {
    expect(carsRequired(areas({ office: 299 }), 8, shop)).toBe(0);
    expect(carsRequired(areas({ retail: 1200 }), 8, shop)).toBe(20);
    expect(carsRequired(areas({ retail: 1200 }), 8, { ...shop, retailKind: 'department-store' })).toBe(60);
  });
});

it.each([[0, 0], [1, 10], [30, 10], [31, 11], [35, 11], [100, 24], [101, 25], [120, 26]])('a hotel with %s rooms needs %s cars', (rooms, cars) => {
  expect(hotelCars(rooms)).toBe(cars);
});
it('counts hotel cars by room, or by the size of the building when that asks for more', () => {
  const m2 = (rooms: number) => (rooms * 30) / 0.65 + 0.01;
  expect(roomsIn(m2(40), 30)).toBe(40);
  expect(carsRequired(areas({ hotel: m2(40) }), 14, shop)).toBe(hotelCars(40)); // 1,846 m², not a large building
  expect(carsRequired(areas({ hotel: m2(200) }), 60, shop)).toBe(Math.ceil(m2(200) / 120));
});
it('uses the title deed only where it is the smaller area', () => {
  const at = (deedM2: number) => makeSite(rect(40, 50), [road(30), side(), side(), side()], {
    use: 'condo', retailKind: 'commercial', condoUnitM2: 45, roomM2: 30, floorCapM2: Infinity, subdividedFromLarger: false, station: null,
    zone: { id: 'P5', limits: 'P5', sure: true, borderM: null, name: null }, water: [], governingEdge: 0, deedM2,
  })!.landM2;
  expect([at(0), at(1800), at(2500)]).toEqual([2000, 1800, 2000]);
});

describe('road frontages', () => {
  const ring = [[0, 0], [20, 0], [40, 0], [40, 50], [0, 50]] as const;
  it('joins a split frontage and keeps the least certain answer', () => {
    const fronts = roadFronts(ring, [road(30), road(30, { continuity: 'unverified' }), side(), side(), side()]);
    expect(fronts).toHaveLength(1);
    expect(fronts[0]).toMatchObject({ lengthM: 40, road: { continuity: 'unverified' } });
  });
  it('joins a frontage that wraps past the first vertex', () => {
    const fronts = roadFronts(ring, [road(30), side(), side(), side(), road(30)]);
    expect(fronts.map((f) => f.edges)).toEqual([[4, 0]]);
  });
  it('keeps roads of different widths apart, and roads that do not touch', () => {
    expect(roadFronts(ring, [road(30), road(12), side(), side(), side()])).toHaveLength(2);
    expect(roadFronts(ring, [road(30), side(), road(30), side(), side()])).toHaveLength(2);
  });
  it('gives no site without a road on the governing edge', () => {
    const options = { use: 'condo', retailKind: 'commercial', condoUnitM2: 45, roomM2: 30, floorCapM2: Infinity, subdividedFromLarger: false, station: null, zone: { id: 'P5', limits: 'P5', sure: true, borderM: null, name: null }, water: [] } as const;
    expect(makeSite(ring, ring.map(() => side()), { ...options, governingEdge: 0 })).toBeNull();
    expect(makeSite(ring, [road(30), side(), side(), side(), side()], { ...options, governingEdge: 1 })).toBeNull();
  });
});

describe('station distance on the bundled map data', () => {
  const { features } = JSON.parse(readFileSync('public/data/stations.geojson', 'utf8'));
  const plotAt = (lng: number, lat: number) => stationReach(makeFrame([lng, lat]), rect(20, 20), features)!;
  it('is zero on the Asok platforms and falls outside 500 m well away from any line', () => {
    expect(plotAt(100.56035, 13.737).surelyM).toBeLessThan(20);
    expect(plotAt(100.5645, 13.7455).maybeM).toBeGreaterThan(500);
  });
  it('allows for half a platform at a station mapped as a point', () => {
    const point = [{ geometry: { type: 'Point', coordinates: [100.56, 13.737] } }];
    const reach = stationReach(makeFrame([100.56, 13.737]), rect(20, 20).map(([x, y]) => [x + 550, y] as const), point)!;
    expect(reach.surelyM - reach.maybeM).toBe(100);
  });
  it('is unknown without stations', () => {
    expect(stationReach(makeFrame([100.56, 13.737]), rect(20, 20), [])).toBeNull();
  });
});
