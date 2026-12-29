import { expect, it } from 'vitest';
import { box as corners } from '../rules/fixtures.ts';
import { blocks, dayOf, prisms, sunLost, sunOn } from './sunHours.ts';
import type { Neighbour } from './sunHours.ts';

const box = (x: number, y: number, w: number, d: number) => corners(x, y, x + w, y + d);
const near = (id: string, x: number, y: number, z1 = 20, size = 20): Neighbour =>
  ({ id, region: box(x, y, size, size), z0: 0, z1, name: null, guessed: false, at: [x + size / 2, y + size / 2] });

it('knows when something stands between a point and the sun', () => {
  const [tower] = prisms([{ region: box(10, -5, 10, 10), z0: 0, z1: 30 }]);
  const east = { dx: 1, dy: 0, rise: 1 };
  expect(blocks(tower, 0, 0, 0, east)).toBe(true);
  expect(blocks(tower, 0, 0, 25, east), 'the sun passes over it').toBe(false);
  expect(blocks(tower, 0, 6, 0, east), 'beside it').toBe(false);
  expect(blocks(tower, 0, 0, 0, { dx: -1, dy: 0, rise: 1 }), 'behind').toBe(false);
  const [raised] = prisms([{ region: box(10, -5, 10, 10), z0: 25, z1: 30 }]);
  expect(blocks(raised, 0, 0, 0, east), 'under a raised floor').toBe(false);
  expect(blocks(raised, 0, 0, 10, east)).toBe(true);
});
it('sees through a courtyard only where the hole is', () => {
  const [ring] = prisms([{ region: [{ outer: box(0, 0, 30, 30)[0].outer, holes: [box(10, 10, 10, 10)[0].outer] }], z0: 0, z1: 10 }]);
  expect(blocks(ring, 15, 15, 0, { dx: 1, dy: 0, rise: 3 })).toBe(false); // out of the top of the yard
  expect(blocks(ring, 15, 15, 0, { dx: 1, dy: 0, rise: 0.1 })).toBe(true);
});
it('gives a lone building the sun its walls can have, about a quarter to a half of the day', () => {
  const alone = near('a', 0, 0);
  const sun = sunOn(alone, dayOf('mar'), prisms([alone]), [], prisms([{ region: box(-60, 0, 20, 20), z0: 0, z1: 60 }]))!;
  expect(sun.now).toBeGreaterThan(2.5);
  expect(sun.now).toBeLessThan(5.1); // never more than two of four walls at once
  expect(sun.after).toBeLessThan(sun.now); // a tower to the west takes the afternoon
});
it('lists only neighbours that lose sun, worst first, and says where they are', async () => {
  const list = [near('north', 0, 50), near('far', 0, 400), near('beside', 60, 25)];
  const lost = await sunLost(list, new Set(), [{ region: box(0, 0, 20, 20), z0: 0, z1: 80 }], [10, 10], 'dec', new AbortController().signal);
  expect(lost.map((l) => l.id)).toEqual(expect.arrayContaining(['north', 'beside']));
  expect(lost.map((l) => l.id)).not.toContain('far');
  expect(lost.find((l) => l.id === 'north')).toMatchObject({ way: 'north', awayM: 50 });
  const by = lost.map((l) => l.now - l.after);
  expect(by).toEqual(by.toSorted((a, b) => b - a));
});
it('counts the shade of what stands on the land today', async () => {
  const [old, next] = [near('old', 0, 0, 80), near('next', 0, 40)];
  const same = await sunLost([old, next], new Set(['old']), [{ region: box(0, 0, 20, 20), z0: 0, z1: 80 }], [10, 10], 'dec', new AbortController().signal);
  expect(same).toEqual([]); // the same building again takes nothing
});
