import { expect, it } from 'vitest';
import { glide, pull } from './motion.ts';
import type { Moving } from './motion.ts';

it('moves the camera from start to end without going past', () => {
  expect(glide(0)).toBe(0);
  expect(glide(1)).toBe(1);
  for (let t = 0.01; t <= 1; t += 0.01) expect(glide(t)).toBeGreaterThanOrEqual(glide(t - 0.01));
});

const travel = (from: Moving, to: number, seconds: number, stiffness: number) => {
  const seen = [from];
  for (let t = 0; t < seconds; t += 1 / 60) seen.push(pull(seen.at(-1)!, to, 1 / 60, stiffness));
  return seen;
};

it('grows a building in under a second and hardly passes its height', () => {
  const seen = travel({ at: 0, speed: 0 }, 70, 0.9, 130);
  expect(Math.max(...seen.map((s) => s.at))).toBeLessThan(70 * 1.03);
  expect(Math.abs(seen.at(-1)!.at - 70)).toBeLessThan(0.7);
});

it('carries on from where it is when the target changes on the way', () => {
  const half = travel({ at: 0, speed: 0 }, 70, 0.15, 130).at(-1)!;
  const next = pull(half, 23, 1 / 60, 130);
  expect(Math.abs(next.at - half.at)).toBeLessThan(8); // one frame of travel, not a jump
});

it('keeps up with the hand', () => {
  expect(Math.abs(travel({ at: 60, speed: 0 }, 70, 0.2, 900).at(-1)!.at - 70)).toBeLessThan(0.3);
});
