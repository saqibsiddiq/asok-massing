import { readFileSync } from 'node:fs';
import { beforeAll, expect, it, vi } from 'vitest';
import { allPlaces, loadContext } from '../state/store.ts';
import { awayFrom, findPlaces, wordsOf } from './places.ts';

beforeAll(() => {
  vi.stubGlobal('window', { location: { hash: '' } });
  const read = (n: string) => JSON.parse(readFileSync(`public/data/${n}.geojson`, 'utf8'));
  loadContext(Object.fromEntries(['buildings', 'roads', 'stations', 'land', 'zones', 'water', 'scene'].map((n) => [n, read(n)])) as never);
});
const first = (q: string) => findPlaces(allPlaces(), q)[0]?.name;

it('splits words and numbers, in both kinds of digits', () => {
  expect(wordsOf('Soi11')).toEqual(['soi', '11']);
  expect(wordsOf('ซอย ๑๑')).toEqual(['ซอย', '11']);
  expect(wordsOf('Sukhumvit 11/1')).toEqual(['sukhumvit', '11/1']);
});
it('finds streets the way people type them', () => {
  for (const [typed, name] of [
    ['soi 11', 'Soi Sukhumvit 11'], ['soi11', 'Soi Sukhumvit 11'], ['sukhumvit 1', 'Soi Sukhumvit 1'], ['สุขุมวิท 11', 'Soi Sukhumvit 11'], ['ซอย๓๑', 'Soi Sukhumvit 31'],
    ['asoke', 'Asok Montri Road'], ['อโศก', 'Asok Montri Road'], ['soi 21', 'Asok Montri Road'], ['nana nuea', 'Soi Sukhumvit 3'], ['sukhumvit road', 'Sukhumvit Road'],
    ['prasanmit', 'Soi Sukhumvit 23'], ['COWBOY', 'Soi Cowboy'], ['emquart', 'EmQuartier'], ['phrom phong bts', 'Phrom Phong BTS station'],
  ]) expect.soft(first(typed), typed).toBe(name);
});
it('finds nothing for nonsense, nothing at all, or a street that is not here', () => {
  for (const q of ['', '   ', 'zzzz', 'soi 999', '<script>', '???', 'thong lo 10']) expect.soft(first(q), q).toBeUndefined();
});
it('lists a street once and never twice', () => {
  const names = allPlaces().filter((p) => p.kind === 'street').map((p) => p.name);
  expect(new Set(names).size).toBe(names.length);
  expect(names.length).toBeGreaterThan(80);
});
it('measures how far land is from a street', () => {
  const [soi] = findPlaces(allPlaces(), 'soi 11');
  expect(awayFrom(soi, soi.at)).toBeLessThan(0.01);
  expect(awayFrom(soi, [soi.at[0] + 5000, soi.at[1]])).toBeGreaterThan(4000);
});
