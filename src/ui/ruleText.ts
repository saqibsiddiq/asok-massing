// Short names, marks and values of the rules, for the lists beside the building.
import type { Design } from '../design/index.ts';
import type { Check, CheckStatus, RuleId } from '../rules/types.ts';
import type { Numbers } from '../state/store.ts';
import { RULE_NAMES } from './checkText.ts';
import { heightText } from './plainText.ts';

const SHORT: Partial<Record<RuleId, string>> = {
  HEIGHT_2H: 'Height', FAR: 'Floor space', PARKING: 'Parking', OSR: 'Open space', OPEN_MIN: 'Open space for the plot', MR33_ROAD_WIDTH: 'Road for a tall building',
  MR33_FIRE_ROAD: 'Way round for fire engines', MR33_FIRE_ACCESS: 'Way in for fire engines', MR33_PERIMETER: 'Clear ring around it', MR33_FRONTAGE: 'Side along the road',
  SIDE_OPENINGS: 'To neighbours, with windows', SIDE_BLANK: 'To neighbours, no windows',
};
export const nameOf = (id: RuleId) => SHORT[id] ?? RULE_NAMES[id];
/** "70 of 103 m" where there is a most, "6 m, needs 2" where there is a least. */
export function valueOf({ id, required, provided, unit }: Check, design: Design, n: Numbers): string {
  if (id === 'HEIGHT_2H') { // told as everywhere else: the whole building against the limit where it is highest
    const tallM = Math.max(...design.buildings.map((b) => b.topM));
    return `${Math.round(tallM)} of ${heightText(tallM, n).most}`.replace('of under', 'm, under');
  }
  if (required === null || provided === null || !unit || !Number.isFinite(provided)) return '';
  const digits = unit === ':1' ? 2 : 0;
  const show = (v: number, up: boolean) => ((up ? Math.ceil(v * 10 ** digits - 1e-6) : Math.floor(v * 10 ** digits + 1e-6)) / 10 ** digits).toLocaleString('en-GB');
  const mark = unit === 'm2' ? ' m²' : unit === 'm' ? ' m' : unit === '%' ? '%' : '';
  if (id === 'FAR') return `${show(provided, true)} of ${show(required, false)}${mark}`;
  return id === 'MR33_TRIGGER' || id === 'PLAN_USE_ROAD' ? `${show(provided, true)}${mark}` : `${show(provided, false)}${mark}, needs ${show(required, true)}`;
}
export const MARKS: Record<CheckStatus, string> = { fail: '✕', 'needs-verification': '?', pass: '✓', 'not-applicable': '–' };
