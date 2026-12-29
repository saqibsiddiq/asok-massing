import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../geom/types.ts';
import { carsOn } from '../street/furniture.ts';
import { coverOf, createCity, roadsAt } from './city.ts';
import type { CityParts, Placed } from './city.ts';
import { buildCity, indexOf } from './mesh.ts';
import { along } from './roads.ts';
import type { Way } from './roads.ts';

const block = (id: string, x: number, y: number, half: number, heightM: number, type = 'yes', baseM = 0): Placed => ({
  id, type, baseM, heightM, at: [x, y], box: [x - half, y - half, x + half, y + half],
  polygons: [{ outer: [[x - half, y - half], [x + half, y - half], [x + half, y + half], [x - half, y + half]], holes: [] }],
});
const blocks = [block('low', 0, 0, 6, 8), block('tall', 50, 0, 10, 90, 'office'), block('far', 900, 0, 10, 30)];
const mesh = buildCity(blocks);

describe('the city', () => {
  it('draws every building inside its own outline and never above its roof furniture', () => {
    const p = mesh.attributes.position.array;
    for (const b of blocks) {
      const own = [...indexOf(mesh, [b.id])];
      expect(own.length).toBeGreaterThan(30);
      const [xs, zs] = [own.map((i) => p[i * 3]), own.map((i) => p[i * 3 + 2])];
      expect(Math.min(...xs)).toBeGreaterThan(b.box[0] - 1);
      expect(Math.max(...xs)).toBeLessThan(b.box[2] + 1);
      expect(Math.min(...zs)).toBeCloseTo(0);
      expect(Math.max(...zs)).toBeGreaterThanOrEqual(b.heightM * 0.7);
      expect(Math.max(...zs)).toBeLessThan(b.heightM + 8);
    }
  });
  it('knows where a building stands', () => {
    const built = coverOf(blocks);
    expect([[0, 0], [55, 5], [30, 0], [899, 3]].map(([x, y]) => built([x, y]))).toEqual([true, true, false, true]);
  });
  it('knows where the tarmac is, also on long roads', () => {
    const on = roadsAt([{ props: { name: null, highway: 'primary', widthM: 10 }, line: [[0, 0], [300, 300]] } as unknown as Way]);
    expect([[150, 150], [154, 150], [170, 150], [299, 299]].map(([x, y]) => on([x, y]))).toEqual([true, true, false, true]);
  });
  it('takes buildings away, makes them see-through, and says when the shadows must be drawn again', () => {
    const parts: CityParts = { mesh, infra: { positions: [], normals: [], colours: [] }, trees: [], ways: [], blocks };
    const city = createCity(parts, { value: 0 });
    const base = { at: [0, 0] as Vec2, plot: null };
    expect(city.set({ ...base, hidden: ['low'] })).toBe(true);
    expect(city.set({ ...base, hidden: ['low'] })).toBe(false);
    expect(city.faded()).toBe(0);
    city.set({ ...base, hidden: ['low'], faded: ['tall'] });
    expect(city.faded()).toBe(1);
    expect(city.set({ ...base, hidden: [] })).toBe(true);
    city.dispose();
  });
  it('spaces things evenly round the bends of a street', () => {
    const at = along([[0, 0], [10, 0], [10, 10]], 5, 2).map((s) => s.at);
    expect(at).toEqual([[2, 0], [7, 0], [10, 2], [10, 7]]);
  });
  it('keeps cars on the left and out of buildings', () => {
    const road = { props: { name: null, highway: 'tertiary' }, line: [[0, 0], [600, 0]] } as unknown as Way;
    const cars = carsOn([road], ([x]) => x < 400);
    expect(cars.length).toBeGreaterThan(3);
    for (const c of cars) {
      expect(c.at[0]).toBeLessThan(400);
      expect(Math.sign(c.dir[0]), 'driving east means being on the north side').toBe(Math.sign(c.at[1]));
    }
  });
});
