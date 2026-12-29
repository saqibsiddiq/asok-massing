import { expect, it } from 'vitest';
import { designA, designB } from '../design/index.ts';
import type { Design, DesignResult } from '../design/index.ts';
import { rect } from '../geom/fixtures.ts';
import type { Check, RuleId, UseType } from '../rules/types.ts';
import { road, side, site } from '../rules/fixtures.ts';
import { makeEnvelope } from '../solve/envelope.ts';
import { areaRows, gauge, headline, heightText, keyFigures, landSplit, rough, roomFor } from './plainText.ts';

const SIZES = { condoUnitM2: 45, roomM2: 30 };

const unwrap = (r: DesignResult): Design => {
  if (!r.ok) throw new Error(r.reason);
  return r.design;
};
const land = (w: number, d: number, use: UseType = 'condo') =>
  site(rect(w, d), [road(30), side(), side(), side()], { use });

it('rounds estimates to two figures', () => {
  expect([7.4, 94.6, 894, 1234, 40_236].map(rough)).toEqual([7, 95, 890, 1200, 40_000]);
});

it('describes a tower, one low building and several in everyday words', () => {
  const s = land(40, 50);
  const tower = unwrap(designA(s, makeEnvelope(s, 'high'), null));
  expect(headline(tower)).toMatch(/^A tower with \d+ floors$/);
  expect(keyFigures(tower, SIZES).map((f) => f.label)).toEqual(['homes', 'all floors', 'tall']);
  expect(headline(unwrap(designB(s)))).toBe('A low building with 7 floors');
  expect(headline(unwrap(designB(land(80, 100))))).toMatch(/^\d low buildings, up to 7 floors each$/);
});

it('splits the land into parts that add up to 100', () => {
  const s = land(45, 60);
  for (const d of [unwrap(designA(s, makeEnvelope(s, 'high'), null)), unwrap(designB(s, { open: 0.5, shops: 1 }))]) {
    const { built, garden, other } = landSplit(d);
    expect(built + garden + other).toBe(100);
    expect(Math.min(built, garden, other)).toBeGreaterThanOrEqual(0);
  }
  expect(landSplit(unwrap(designB(s, { open: 0.5, shops: 1 }))).built).toBe(50);
});

it('leaves room for corridors when it counts homes', () => {
  const d = unwrap(designB(land(40, 50)));
  expect(roomFor(d, SIZES)).toBe(`about ${rough((d.usableM2 * 0.8) / 45)} homes`);
  expect(roomFor(unwrap(designB(land(40, 50, 'office'))), SIZES)).toMatch(/^about [\d,]+ m² of offices$/);
  expect(roomFor(unwrap(designB(land(40, 50, 'retail'))), SIZES)).toMatch(/m² of shops$/);
});

it('names both homes and shops when a building has both', () => {
  const d = unwrap(designB(land(40, 50, 'mixed')));
  expect(roomFor(d, SIZES)).toMatch(/^about \d+ homes above [\d,]+ m² of shops$/);
  expect(keyFigures(d, SIZES).map((f) => f.label)).toEqual(['homes', 'shops', 'tall']);
});

it('says how each rule is met, and never rounds a pass past its limit', () => {
  const check = (id: RuleId, required: number, provided: number, status: Check['status'] = 'pass') =>
    gauge({ id, status, required, provided, unit: 'm', source: '', basis: 'law', note: null });
  expect(check('FAR', 10, 6.98)).toMatchObject({ text: '70% used', need: null });
  expect(check('HEIGHT_2H', 60, 59.9)!.text).toBe('Touches the limit');
  expect(check('OPEN_MIN', 571, 1198)).toMatchObject({ text: '2.1× the minimum', fill: 1 });
  expect(check('OPEN_MIN', 571, 576)!.text).toBe('Just enough');
  expect(check('ROAD_SETBACK', 2, 1, 'fail')).toEqual({ text: 'Too little', fill: 0.5, need: 1 });
});

it('rounds the floor areas so that the list adds up to its own total', () => {
  const rows = areaRows({ residential: 9054.6, lobby: 704.7, parking: 3526.6 }, ['residential', 'office', 'lobby', 'parking']);
  expect(rows.map((r) => r.use)).toEqual(['residential', 'lobby', 'parking']);
  expect(rows.reduce((sum, r) => sum + r.m2, 0)).toBe(13_286);
  for (const [i, exact] of [9054.6, 704.7, 3526.6].entries()) expect(Math.abs(rows[i].m2 - exact)).toBeLessThan(1);
  expect(areaRows({}, ['residential'])).toEqual([]);
});

it('tells the height limit the same way for a slope, a flat top and the 23 m line', () => {
  expect(heightText(69.5, { topM: 103.4, lowM: 28.2, regime: 'high' })).toMatchObject({ most: '103 m', runs: 'The limit is 28 m by the road and rises to 103 m at the back.' });
  expect(heightText(50, { topM: 100, lowM: 99.6, regime: 'high' })).toEqual({ most: '100 m', share: 0.5, runs: null });
  expect(heightText(22.9, { topM: 23, lowM: 23, regime: 'low' })).toMatchObject({ most: 'under 23 m', runs: null });
  expect(heightText(22.9, { topM: 23, lowM: 16, regime: 'low' }).runs).toBe('The limit is 16 m by the road and rises to just under 23 m at the back.');
});
