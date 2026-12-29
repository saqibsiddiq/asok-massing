import { expect, it } from 'vitest';
import type { Metrics } from '../rules/types.ts';
import { addUp, baht, bahtRange, buildRange, landWorth, startPrices, verdict } from './money.ts';

const sum = (p: object) => addUp({ landM2: 2000, use: 'condo' }, { metrics: { gfaM2: 10_000 } as Metrics, usableM2: 8000 }, { quality: 'good', landWah: 1_000_000, build: 40_000, otherPct: 25, sale: null, ...p });
it('adds up the cost and finds the price that covers it', () => {
  const s = sum({ sale: 200_000 });
  expect(s).toMatchObject({ land: 500e6, build: 400e6, other: 100e6, total: 1000e6, sellM2: 6400, sales: 1280e6, profit: 280e6 });
  expect(s.breakEven).toBe(156_250);
  expect(sum({ sale: s.breakEven }).profit).toBeCloseTo(0, 3);
  expect(sum({}).profit).toBe(null);
});
it('starts dearer on the main roads and for a better finish, and guesses no selling price', () => {
  expect(startPrices('Asok Montri Road', 'condo')).toMatchObject({ landWah: 2_900_000, build: 45_000, sale: null });
  expect(startPrices('Soi Sukhumvit 11', 'office')).toMatchObject({ landWah: 600_000, sale: null });
  expect(startPrices(null, 'hotel', 'luxury').build).toBeGreaterThan(startPrices(null, 'hotel').build);
});
it('gives a range for the building and for what is left for the land', () => {
  const s = sum({ sale: 200_000 });
  expect(buildRange(s).map(Math.round)).toEqual([340e6, 460e6]);
  const at = { ...startPrices(null, 'condo'), sale: 200_000 };
  expect(landWorth(s, 'condo', at)!.map(Math.round)).toEqual([1280e6 * 0.85 - 575e6, 1280e6 * 0.85 - 425e6]);
  expect(landWorth(s, 'office', { ...at, sale: null })).toBeNull(); // no price we trust
  expect(landWorth(s, 'condo', { ...at, sale: 1000 })).toEqual([0, 0]);
  expect(bahtRange(0.9e9, 1.2e9)).toBe('฿900 million to 1.2 billion');
  expect(bahtRange(1.1e9, 1.4e9)).toBe('฿1.1 to 1.4 billion');
  expect(bahtRange(0, 0)).toBe('nothing at these prices');
});
it('writes money the way people say it', () => {
  expect([1.38e9, 999.8e6, 601e6, 291_800, -670e6, 12.4e9].map(baht)).toEqual(['฿1.4 billion', '฿1.0 billion', '฿601 million', '฿292,000', '−฿670 million', '฿12 billion']);
});

it('says plainly whether it pays, and says nothing where it has no price to go by', () => {
  const sum = (breakEven: number, profit: number | null = null) => ({ land: 0, build: 0, other: 0, total: 0, sellM2: 1, breakEven, sales: null, profit });
  const none = startPrices(null, 'condo');
  expect(none.sale).toBeNull();
  expect(verdict(sum(290_000), 'condo', none)).toEqual({ text: 'At these prices it would lose money.', bad: true });
  expect(verdict(sum(200_000), 'condo', none).bad).toBe(true);
  expect(verdict(sum(120_000), 'condo', none)).toEqual({ text: 'At these prices it could pay.', bad: false });
  expect(verdict(sum(120_000), 'hotel', none).bad).toBeNull();
  expect(verdict(sum(120_000, -5e6), 'hotel', { ...none, sale: 100_000 })).toEqual({ text: 'At your price it would lose ฿5 million.', bad: true });
  expect(verdict(sum(120_000, 5e6), 'condo', { ...none, sale: 200_000 })).toEqual({ text: 'At your price it would make ฿5 million.', bad: false });
});
