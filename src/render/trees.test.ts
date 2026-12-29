import { expect, it } from 'vitest';
import type { Region } from '../geom/types.ts';
import { createTrees, plantTrees } from './trees.ts';

const garden = (w: number, h = 30): Region => [{ outer: [[0, 0], [w, 0], [w, h], [0, h]], holes: [[[10, 10], [10, 20], [20, 20], [20, 10]]] }];

it('plants trees inside the garden only', () => {
  const trees = plantTrees(garden(60));
  expect(trees.length).toBeGreaterThan(30);
  for (const { x, y } of trees) {
    expect(x > 1.6 && x < 58.4 && y > 1.6 && y < 28.4).toBe(true);
    expect(x > 8.4 && x < 21.6 && y > 8.4 && y < 21.6).toBe(false);
  }
});

it('adds trees when the garden grows and leaves the others where they are', () => {
  const [small, large] = [plantTrees(garden(40)), plantTrees(garden(60))];
  const spots = new Map(large.map((t) => [t.key, `${t.x},${t.y}`]));
  expect(large.length).toBeGreaterThan(small.length);
  for (const t of small) expect(spots.get(t.key)).toBe(`${t.x},${t.y}`);
});

it('grows trees in, shrinks them away, and comes to rest', () => {
  const trees = createTrees();
  trees.set(plantTrees(garden(60)), false);
  let steps = 0;
  while (trees.grow(1 / 60)) steps++;
  expect(steps / 60).toBeLessThan(1.5);
  expect(trees.mesh.count).toBe(plantTrees(garden(60)).length);
  trees.set([], false);
  while (trees.grow(1 / 60));
  trees.set([], true);
  expect(trees.mesh.count).toBe(0);
});
