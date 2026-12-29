import { expect, it } from 'vitest';
import { nextSharpness, within } from './sharpness.ts';

const frames = (ms: number) => Array.from({ length: 30 }, () => ms);

it('draws lighter after a slow movement, but never mushy', () => {
  let ratio = 1;
  for (let i = 0; i < 20; i++) ratio = nextSharpness(ratio, frames(40), 1);
  expect(ratio).toBeCloseTo(0.75, 5);
});

it('gets sharp again when frames come quickly, and never sharper than the screen', () => {
  let ratio = 0.75;
  for (let i = 0; i < 20; i++) ratio = nextSharpness(ratio, frames(12), 1);
  expect(ratio).toBe(1);
});

it('leaves it alone when all is well, or when there is too little to judge by', () => {
  expect(nextSharpness(0.85, frames(18), 1)).toBe(0.85);
  expect(nextSharpness(1, [60, 60], 1)).toBe(1);
});

it('counts a few dropped frames as slow, though most are quick', () => {
  expect(nextSharpness(1, [...frames(16.7), ...frames(33).slice(0, 8)], 1)).toBeLessThan(1);
});

it('draws no more dots on a bigger window', () => {
  for (const [w, h] of [[1280, 720], [2560, 1440], [390, 844]]) expect((w * within(w, h, 1e6)) * (h * within(w, h, 1e6))).toBeCloseTo(1e6, 0);
});
