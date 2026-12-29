import { describe, expect, it } from 'vitest';
import { checkDesign, RULE_IDS } from '../rules/checks.ts';
import { highPlan, highSite, lowPlan, lowSite } from '../rules/fixtures.ts';
import type { Check } from '../rules/types.ts';
import { checkText, RULE_NAMES } from './checkText.ts';

const check = (c: Partial<Check>): Check => ({
  id: 'ROAD_SETBACK', status: 'pass', required: 2, provided: 2, unit: 'm', source: '', basis: 'law', note: null, ...c,
});

describe('the measured against required text', () => {
  it('uses the right comparison for each kind of limit', () => {
    expect(checkText(check({ provided: 6.017 }))).toBe('6.01 m, needs at least 2.00 m');
    expect(checkText(check({ id: 'FAR', required: 10, provided: 9.964, unit: ':1' }))).toBe('9.97, allowed at most 10.00');
    expect(checkText(check({ id: 'MR33_TRIGGER', required: 23, provided: 22.5 }))).toBe('22.50 m, allowed under 23.00 m');
    expect(checkText(check({ id: 'ROAD_FACE_LENGTH', required: 12.5, provided: 21.57, unit: '%' }))).toBe('21.5%, needs more than 12.5%');
    expect(checkText(check({ id: 'PLAN_USE_ROAD', required: 500, provided: 120 }))).toBe('120.00 m, allowed within 500.00 m');
    expect(checkText(check({ id: 'PLAN_USE_ROAD', required: 16, provided: 30 }))).toBe('30.00 m, needs at least 16.00 m');
    expect(checkText(check({ id: 'OPEN_MIN', required: 1826, provided: 2650, unit: 'm2' }))).toBe('2,650 m², needs at least 1,826 m²');
  });
  it('never makes a near miss look like a pass', () => {
    expect(checkText(check({ status: 'fail', provided: 1.9996 }))).toBe('1.99 m, needs at least 2.00 m');
    expect(checkText(check({ id: 'FAR', status: 'fail', required: 10, provided: 10.0001, unit: ':1' }))).toBe('10.01, allowed at most 10.00');
  });
  it('shows a pass within geometry tolerance as the limit', () => {
    expect(checkText(check({ provided: 1.9999999 }))).toBe('2.00 m, needs at least 2.00 m');
  });
  it('does not present a fitted strip as a measurement', () => {
    expect(checkText(check({ id: 'MR33_FIRE_ROAD', required: 6, provided: 6 }))).toBe('A strip 6.00 m wide fits');
    expect(checkText(check({ id: 'REAR_PASSAGE', status: 'fail', provided: null }))).toBe('Needs at least 2.00 m');
  });
  it('covers every rule on real designs without broken numbers', () => {
    for (const [s, p] of [[highSite(), highPlan()], [lowSite(), lowPlan()], [lowSite({ use: 'office' }), lowPlan()]] as const) {
      const { checks } = checkDesign(s, p);
      expect(checks).toHaveLength(RULE_IDS.length);
      for (const c of checks) {
        expect(RULE_NAMES[c.id]).toBeTruthy();
        if (c.status !== 'not-applicable') expect(checkText(c)).toMatch(/\d/);
        expect(checkText(c) ?? '').not.toMatch(/NaN|Infinity|undefined/);
      }
    }
  });
});
