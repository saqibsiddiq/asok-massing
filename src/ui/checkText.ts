import { STATION_M } from '../rules/limits.ts';
import type { Check, CheckStatus, RuleId } from '../rules/types.ts';

export const RULE_NAMES: Record<RuleId, string> = {
  ZONE: 'City plan zone', FAR: 'Floor area ratio', OSR: 'Open space for the floor area', OPEN_MIN: 'Open space for the plot',
  PLANTED: 'Planted ground', ROAD_SETBACK: 'Distance from the road',
  SIDE_OPENINGS: 'Distance to neighbours, walls with windows', SIDE_BLANK: 'Distance to neighbours, blank walls',
  HEIGHT_2H: 'Height limit from the road', MR33_TRIGGER: 'Low-rise size limit',
  MR33_PERIMETER: 'Clear ring round a high-rise', MR33_FIRE_ROAD: 'Fire road round a high-rise',
  MR33_ROAD_WIDTH: 'Road width for a high-rise', MR33_FRONTAGE: 'Road frontage for a high-rise',
  MR33_FIRE_ACCESS: 'Way in for fire engines', WATER_SETBACK: 'Distance from water',
  RATCHADA_STRIP: 'Distance from Ratchadaphisek Road',
  PLAN_USE_ROAD: 'Large offices or shops on this road', BLOCK_SPACING: 'Distance between blocks',
  REAR_PASSAGE: 'Clear passage behind the building', ROAD_FACE_LENGTH: 'Wall facing the road', PARKING: 'Parking spaces',
};

export const STATUS_NAMES: Record<CheckStatus, string> = {
  fail: 'Fails', 'needs-verification': 'To confirm', pass: 'Passes', 'not-applicable': 'Does not apply',
};
export const STATUS_ORDER: readonly CheckStatus[] = ['fail', 'needs-verification', 'pass', 'not-applicable'];

type Limit = 'at least' | 'more than' | 'at most' | 'under' | 'within';
function limitOf({ id, required }: Check): Limit {
  if (id === 'FAR' || id === 'HEIGHT_2H') return 'at most';
  if (id === 'MR33_TRIGGER') return 'under';
  if (id === 'ROAD_FACE_LENGTH') return 'more than';
  return id === 'PLAN_USE_ROAD' && required === STATION_M ? 'within' : 'at least';
}

const DIGITS = { m: 2, m2: 0, '%': 1, ':1': 2, cars: 0 } as const;
const UNITS = { m: ' m', m2: ' m²', '%': '%', ':1': '', cars: ' spaces' } as const;
/** These are tested by fitting a strip of the required width, so there is no larger measured value. */
const STRIPS: readonly RuleId[] = ['MR33_FIRE_ROAD', 'MR33_FIRE_ACCESS', 'REAR_PASSAGE'];

/** "Measured 6.02 m, needs at least 6.00 m". Rounds towards failing, so a near miss never looks like a pass. */
export function checkText(check: Check): string | null {
  const { id, status, required, provided, unit } = check;
  if (required === null || !unit) return null;
  const limit = limitOf(check);
  const upper = limit === 'at most' || limit === 'under' || limit === 'within';
  const scale = 10 ** DIGITS[unit];
  const show = (scaled: number) => (scaled / scale).toLocaleString('en-GB', {
    minimumFractionDigits: DIGITS[unit], maximumFractionDigits: DIGITS[unit],
  }) + UNITS[unit];
  const limitText = `${limit} ${show(Math.round(required * scale))}`;
  if (status === 'pass' && STRIPS.includes(id)) return `A strip ${show(Math.round(required * scale))} wide fits`;
  if (provided === null || !Number.isFinite(provided)) return `Needs ${limitText}`;
  // A pass may sit a hair past the limit through rounding in the geometry; show it as the limit itself.
  const value = status !== 'pass' ? provided : upper ? Math.min(provided, required) : Math.max(provided, required);
  const rounded = upper ? Math.ceil(value * scale - 1e-6) : Math.floor(value * scale + 1e-6);
  return `${show(rounded)}, ${upper ? 'allowed' : 'needs'} ${limitText}`;
}
