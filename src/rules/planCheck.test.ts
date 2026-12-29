import { expect, it } from 'vitest';
import { designA, designB } from '../design/index.ts';
import { makeEnvelope } from '../solve/envelope.ts';
import { rect } from '../geom/fixtures.ts';
import { road, side, site as makeSite } from './fixtures.ts';
import { checkPlan } from './planCheck.ts';
import { laterChecks } from './later.ts';

const site = makeSite(rect(50, 60), [road(30), side(), side(), side()]);
const broken = (p: Parameters<typeof checkPlan>[1]) => checkPlan(site, p).filter((l) => l.ok === false).map((l) => l.name);

it('says nothing about numbers nobody gave', () => {
  expect(checkPlan(site, {})).toEqual([]);
  expect(checkPlan(site, { floorM2: 5000 }).map((l) => l.name)).toEqual(['Floor space']);
});
it('finds the limits a plan breaks', () => {
  expect(broken({ floorM2: 30_001 })).toEqual(['Floor space']);
  expect(broken({ heightM: 22.9, roadGapM: 3, sideGapM: 3 })).toEqual([]);
  expect(broken({ heightM: 23, roadGapM: 3, sideGapM: 3 })).toEqual(['Gap to the road', 'Gap to the neighbours']); // a high-rise from here
  expect(broken({ heightM: 73, roadGapM: 6 })).toEqual(['Height of a front that goes straight up']); // twice 30 m and 6 m
  expect(broken({ openM2: 899, plantedM2: 450 })).toEqual(['Open land']);
  expect(broken({ floorM2: 9000, cars: 2 })).toEqual(['Parking spaces']);
});
it('leaves the height open where it depends on which road is close', () => {
  const corner = makeSite(rect(70, 90), [road(30), road(8), side(), side()]);
  const height = (heightM: number) => checkPlan(corner, { heightM, roadGapM: 6 }).find((l) => l.name.startsWith('Height'))!.ok;
  expect([height(28), height(29), height(72), height(73)]).toEqual([true, null, null, false]);
});
it('agrees with the full checks about our own designs', () => {
  for (const r of [designA(site, makeEnvelope(site, 'high'), null), designB(site)]) {
    if (!r.ok) throw new Error(r.reason);
    const { metrics: m, buildings, checks } = r.design;
    const gap = (id: string) => checks.find((c) => c.id === id)!.provided!;
    const heightM = r.design.regime === 'low' ? Math.max(...buildings.map((b) => b.deckM)) : undefined; // our towers step back as they rise
    expect(broken({ floorM2: m.gfaM2, buildings: buildings.length, heightM, roadGapM: gap('ROAD_SETBACK'), openM2: m.openProvidedM2, plantedM2: m.plantedProvidedM2, cars: m.carsProvided })).toEqual([]);
  }
});
it('lists what waits for drawings, by size and use', () => {
  const names = (use: 'office' | 'hotel', gfaM2: number) => laterChecks({ use, landM2: 1000 }, { gfaM2 }, false).map((l) => l.name);
  expect(names('office', 1999)).not.toContain('Energy code');
  expect(names('office', 2000)).toContain('Energy code');
  expect(names('hotel', 1000)).toContain('Hotel licence');
});
