import { Box3, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { designB } from '../design/index.ts';
import { rect } from '../geom/fixtures.ts';
import { road, side, site } from '../rules/fixtures.ts';
import { makeModel } from './model.ts';

it('makes a model in metres with one named part per floor, standing upright', () => {
  const ring = rect(40, 50).map(([x, y]) => [x + 1000, y + 2000] as const);
  const r = designB(site(ring, ring.map((_, i) => (i ? side() : road(30))), { use: 'mixed' }));
  if (!r.ok) throw new Error(r.reason);
  const model = makeModel(r.design, ring);
  model.updateMatrixWorld(true);
  const names: string[] = [];
  model.traverse((o) => names.push(o.name));
  expect(names).toContain('Floor 1 Shops');
  expect(names.filter((n) => n.startsWith('Floor')).length).toBe(r.design.buildings.reduce((s, b) => s + b.floors.length, 0));
  const { min, max } = new Box3().setFromObject(model);
  const size = max.clone().sub(min);
  expect(size.y).toBeCloseTo(Math.max(...r.design.buildings.map((b) => b.deckM)), 2);
  expect(size.distanceTo(new Vector3(40, size.y, 50))).toBeLessThan(0.05);
  expect(min.length()).toBeLessThan(80); // near the origin
});
