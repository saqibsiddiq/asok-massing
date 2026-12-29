import { expect, it } from 'vitest';
import { environmentalReport } from './permits.ts';

const areas = (a: object) => ({ residential: 0, retail: 0, office: 0, parking: 0, ...a });

it('asks for an environmental report from 80 homes or 4,000 m² of homes', () => {
  expect(environmentalReport(areas({ residential: 3999 }), 79, 22)).toBeNull();
  expect(environmentalReport(areas({ residential: 3000 }), 80, 22)?.needed).toBe(true);
  expect(environmentalReport(areas({ residential: 4000 }), 40, 22)?.needed).toBe(true);
});
it('asks for one for hotels from 80 rooms or 4,000 m²', () => {
  expect(environmentalReport(areas({ hotel: 3999 }), 0, 22, 79)).toBeNull();
  expect(environmentalReport(areas({ hotel: 3500 }), 0, 22, 80)?.needed).toBe(true);
  expect(environmentalReport(areas({ hotel: 4000 }), 0, 22, 60)?.needed).toBe(true);
});
it('asks for one for shops from 10,000 m² or 23 m, parking included', () => {
  expect(environmentalReport(areas({ retail: 5000, parking: 4999 }), 0, 22.9)).toBeNull();
  expect(environmentalReport(areas({ retail: 5000, parking: 5000 }), 0, 20)?.needed).toBe(true);
  expect(environmentalReport(areas({ retail: 5000 }), 0, 23)?.needed).toBe(true);
});
it('says it does not know for large offices, and stays quiet for small ones', () => {
  expect(environmentalReport(areas({ office: 12_000 }), 0, 60)?.needed).toBe(false);
  expect(environmentalReport(areas({ office: 2000 }), 0, 15)).toBeNull();
});
