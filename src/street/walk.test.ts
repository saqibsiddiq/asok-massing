import { describe, expect, it } from 'vitest';
import type { Placed } from '../city/city.ts';
import type { Way } from '../city/roads.ts';
import { bestSpot, EYE_M, exits, go, headingTo, makeStreets, nearest, photoFrame, photoLink, placeOf, sees, turnBetween } from './walk.ts';

const way = (line: [number, number][], name: string | null = null, highway = 'residential') => ({ line, props: { name, highway } }) as unknown as Way;
const block = (x: number, y: number, half: number, heightM: number) => ({
  id: `${x},${y}`, at: [x, y], box: [x - half, y - half, x + half, y + half], heightM,
  polygons: [{ outer: [[x - half, y - half], [x + half, y - half], [x + half, y + half], [x - half, y + half]], holes: [] }],
}) as unknown as Placed;
const cross = makeStreets([way([[0, 0], [100, 0], [200, 0]], 'Long'), way([[100, 0], [100, 80]], 'Side')], () => false);

describe('walking', () => {
  it('reads directions as a compass does', () => {
    expect(headingTo([0, 0], [0, 5])).toBeCloseTo(0);
    expect(headingTo([0, 0], [5, 0])).toBeCloseTo(90);
    expect(headingTo([0, 0], [-5, 0])).toBeCloseTo(270);
    expect(turnBetween(350, 10)).toBeCloseTo(20);
    expect(turnBetween(10, 350)).toBeCloseTo(-20);
  });
  it('offers both ways along a street, and every street at a crossing', () => {
    const on = nearest(cross, [50, 3])!;
    expect(placeOf(cross, on)).toEqual([50, 0]);
    expect(exits(cross, on).map((e) => Math.round(e.heading)).toSorted()).toEqual([270, 90]);
    const middle = nearest(cross, [100, 0])!;
    expect(exits(cross, middle).map((e) => Math.round(e.heading)).toSorted((a, b) => a - b)).toEqual([0, 90, 270]);
  });
  it('stops where streets meet and where they end', () => {
    const on = nearest(cross, [95, 0])!;
    const ends = exits(cross, on).map((e) => placeOf(cross, e.to)[0]).toSorted((a, b) => a - b);
    expect(ends[1]).toBeCloseTo(100); // not past the crossing
    const { a, b } = nearest(cross, [150, 0])!;
    const last = go(cross, { a, b, along: 0 }, 500);
    expect(placeOf(cross, last)[0]).toBeCloseTo(200);
  });
  it('never stands inside a building', () => {
    const s = makeStreets([way([[0, 0], [40, 0]]), way([[0, 50], [40, 50]])], ([, y]) => y < 10);
    expect(nearest(s, [20, 0], 20)).toBeNull();
    expect(nearest(s, [20, 45], 20)).not.toBeNull();
  });
  it('sees over a low building but not through a tall one', () => {
    expect(sees([block(50, 0, 5, 40)], [0, 0, EYE_M], [100, 0, 20])).toBe(false);
    expect(sees([block(50, 0, 5, 5)], [0, 0, EYE_M], [100, 0, 60])).toBe(true);
    expect(sees([block(50, 30, 5, 40)], [0, 0, EYE_M], [100, 0, 20])).toBe(true);
  });
  it('picks a spot the building can be seen from', () => {
    const s = makeStreets([way([[-60, -80], [-60, 80]], 'Open'), way([[60, -80], [60, 80]], 'Behind a wall')], () => false);
    const wall = Array.from({ length: 17 }, (_, i) => block(40, -80 + i * 10, 5.1, 50));
    const ring: [number, number][] = [[-10, -10], [10, -10], [10, 10], [-10, 10]];
    const spot = bestSpot(s, wall, [0, 0], ring, 50)!;
    expect(placeOf(s, spot)[0]).toBe(-60);
  });
  it('writes the real photo link with the place, latitude first', () => {
    const q = new URL(photoLink([100.56, 13.74], 45, 10)).searchParams;
    expect(q.get('viewpoint')).toMatch(/^13\.74\d*,100\.56/);
    expect(Number(q.get('heading'))).toBe(45);
  });
  it('asks for the photo with a key when there is one, and without when there is none', () => {
    expect(photoFrame([100.56, 13.74], 45, 10)).toBe('https://www.google.com/maps/embed?pb=!6m7!1m6!2m2!1d13.740000!2d100.560000!3f45!4f10!5f0.8');
    const q = new URL(photoFrame([100.56, 13.74], 45, 10, 'abc')).searchParams;
    expect([q.get('key'), q.get('location')]).toEqual(['abc', '13.740000,100.560000']);
  });
});
