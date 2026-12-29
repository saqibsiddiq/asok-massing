import { expect, it } from 'vitest';
import type { Design } from '../design/index.ts';
import type { Region } from '../geom/types.ts';
import { limitTags, spread, tagsOf } from './tags.ts';

const plate: Region = [{ outer: [[0, 0], [10, 0], [10, 10], [0, 10]], holes: [] }];
it('names what fills which floors, and the height on top', () => {
  const uses = ['lobby', 'parking', 'parking', 'residential', 'residential', 'residential'] as const;
  const design = { buildings: [{ topM: 19.6, deckM: 18, floors: uses.map((use, i) => ({ use, plate, z0: 3 * i, heightM: 3 })) }] } as unknown as Design;
  expect(tagsOf(design).map((t) => `${t.text} ${t.small}`)).toEqual(['Parking 2 floors', 'Homes 3 floors', '20 m 6 floors']);
});
it('gives one label for a level limit and two for a sloping one', () => {
  expect(limitTags({ base: plate, maxTopAt: () => 40 })).toHaveLength(1);
  expect(limitTags({ base: plate, maxTopAt: ([, y]) => 40 + 2 * y }).map((t) => t.text)).toEqual(['40 m', '60 m']);
  expect(limitTags({ base: [], maxTopAt: () => 40 })).toEqual([]);
});
it('keeps labels from covering each other', () => {
  const placed = spread([{ x: 0, y: 100 }, { x: 0, y: 96 }, { x: 0, y: 300 }]);
  const ys = placed.map((p) => p.y).sort((a, b) => a - b);
  for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(27);
  expect(placed[2].y).toBe(300);
});
