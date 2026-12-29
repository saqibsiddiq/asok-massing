import { expect, it } from 'vitest';
import { regionArea } from '../geom/boolean.ts';
import { box } from '../rules/fixtures.ts';
import { clock, shadeOf, sunAt } from './sun.ts';

const height = (v: readonly number[]) => (Math.asin(v[2]) * 180) / Math.PI;

it('puts the sun where almanacs do over Bangkok', () => {
  // The highest the sun gets: 90° less the gap between 13.74° N and where it stands overhead.
  const best = (s: 'mar' | 'jun' | 'dec') => Math.max(...Array.from({ length: 200 }, (_, i) => height(sunAt(s, 11 + i / 100))));
  expect(best('dec')).toBeCloseTo(52.8, 0);
  expect(best('mar')).toBeCloseTo(76.0, 0);
  expect(best('jun')).toBeCloseTo(80.3, 0);
  expect(sunAt('jun', 12.3)[1]).toBeGreaterThan(0); // north of overhead in June, south in December
  expect(sunAt('dec', 12.3)[1]).toBeLessThan(0);
  expect(sunAt('mar', 9)[0]).toBeGreaterThan(0.5); // east in the morning
  expect(sunAt('mar', 16)[0]).toBeLessThan(-0.5);
  expect(Math.abs(height(sunAt('mar', 18.4)))).toBeLessThan(2); // sets at about 6:25 pm
  expect(Math.hypot(...sunAt('dec', 15))).toBeCloseTo(1, 9);
});

it('throws shade away from the sun, as long as the building is tall at 45 degrees', () => {
  const s = Math.SQRT1_2;
  const shade = shadeOf([{ region: box(0, 0, 10, 10), z0: 0, z1: 20 }], [s, 0, s]); // sun in the east
  expect(regionArea(shade)).toBeCloseTo(10 * 30, 1);
  expect(Math.min(...shade[0].outer.map((p) => p[0]))).toBeCloseTo(-20, 2);
  const raised = shadeOf([{ region: box(0, 0, 10, 10), z0: 50, z1: 60 }], [s, 0, s]);
  expect(Math.max(...raised[0].outer.map((p) => p[0]))).toBeCloseTo(-40, 2); // a high floor shades the ground further off
  const diagonal = shadeOf([{ region: box(0, 0, 10, 10), z0: 0, z1: 20 }], [0.5, 0.5, s]);
  expect(regionArea(diagonal)).toBeCloseTo(100 + 2 * 10 * (20 * s), 0);
});

it('says the time', () => {
  expect([8, 12, 14.5, 16.75].map(clock)).toEqual(['8:00 am', '12:00 pm', '2:30 pm', '4:45 pm']);
});
