import { expect, it } from 'vitest';
import { bonusOf } from './bonus.ts';
import { existsSync } from 'node:fs';
import { lawPicture, pageOf, placeOf } from './lawPages.ts';
import type { Design } from '../design/index.ts';
import type { ZoneAt } from './types.ts';

const zone = (limits: 'P5' | 'Y10', id: ZoneAt['id'] = limits): ZoneAt => ({ id, limits, sure: true, borderM: 100, name: null });
const design = (far: number, stoppedBy: Design['stoppedBy'] = 'HEIGHT_PLANE') => ({ metrics: { far }, stoppedBy }) as unknown as Design;

it('says the two laws clash in พ.5 and not in ย.10', () => {
  expect(bonusOf({ zone: zone('P5'), landM2: 1904, use: 'condo' }, design(7))).toMatchObject({ baseFar: 10, planFar: 12, clash: true, helps: false });
  expect(bonusOf({ zone: zone('Y10'), landM2: 1904, use: 'condo' }, design(7))).toMatchObject({ baseFar: 8, planFar: 9.6, clash: false });
  expect(bonusOf({ zone: zone('P5', 'state'), landM2: 1904, use: 'condo' }, design(7))).toBeNull();
});
it('says a bonus helps only where floor space is what stops the design', () => {
  expect(bonusOf({ zone: zone('P5'), landM2: 1904, use: 'office' }, design(9.99))!.helps).toBe(true);
  expect(bonusOf({ zone: zone('P5'), landM2: 1904, use: 'office' }, design(6, 'FAR'))!.helps).toBe(true);
});
it('sizes the rain tank from the land, at 1 m³ for every 50 m²', () => {
  expect(bonusOf({ zone: zone('P5'), landM2: 1904, use: 'office' }, design(7))!.ways[0].what).toContain('39 m³');
});
it('points to the page of the zone the land is in', () => {
  expect(pageOf('FAR', { zone: zone('P5') })).toMatch(/mr56-bma\.pdf#page=50$/);
  expect(pageOf('FAR', { zone: zone('Y10') })).toMatch(/#page=37$/);
  expect(pageOf('ZONE', { zone: zone('P5') })).toBeNull();
});

it('has a picture of every page it boxes a passage on', () => {
  for (const limits of ['P5', 'Y10'] as const) {
    for (const id of ['FAR', 'OSR', 'PLANTED', 'PLAN_USE_ROAD', 'OPEN_MIN', 'ROAD_SETBACK', 'SIDE_OPENINGS', 'SIDE_BLANK', 'HEIGHT_2H', 'MR33_TRIGGER', 'MR33_PERIMETER', 'MR33_FIRE_ROAD', 'MR33_ROAD_WIDTH', 'WATER_SETBACK', 'REAR_PASSAGE', 'ROAD_FACE_LENGTH', 'PARKING'] as const) {
      const picture = lawPicture(placeOf(id, { zone: zone(limits) })!)!;
      expect(existsSync(`public${picture.src}`), picture.src).toBe(true);
      expect(picture.top + picture.height).toBeLessThan(100);
    }
  }
});
