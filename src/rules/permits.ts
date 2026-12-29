// Approvals a design needs besides the building rules. These are not limits, so nothing here fails a design.
import type { AreaByUse } from './limits.ts';

export interface Permit { needed: boolean; why: string } // not needed for sure: ask

export const EIA_SOURCE = 'Environment ministry notification on EIA projects, 2566, and No. 2 of 2568';
const [EIA_HOMES, EIA_HOMES_M2, EIA_SHOPS_M2, EIA_SHOPS_M] = [80, 4000, 10_000, 23];

/**
 * Whether the design needs an environmental impact assessment. Homes and hotels: from 80 units or 4,000 m2. Department stores
 * and malls: from 10,000 m2 or 23 m, since 1 August 2025. We found no figure for offices, so large ones are a question.
 */
export function environmentalReport(areas: Partial<AreaByUse>, homes: number, topM: number, rooms = 0): Permit | null {
  const { residential = 0, retail = 0, office = 0, hotel = 0 } = areas;
  const total = Object.values(areas).reduce((s, a) => s + a, 0);
  const large = total >= EIA_SHOPS_M2 || topM >= EIA_SHOPS_M;
  if (homes >= EIA_HOMES || residential >= EIA_HOMES_M2) return { needed: true, why: `Homes need one from ${EIA_HOMES} homes or 4,000 m².` };
  if (rooms >= EIA_HOMES || hotel >= EIA_HOMES_M2) return { needed: true, why: `Hotels need one from ${EIA_HOMES} rooms or 4,000 m².` };
  if (retail && !residential && !office && large) return { needed: true, why: 'Shopping centres need one from 10,000 m² or 23 m tall, since August 2025.' };
  return large && (office || retail) ? { needed: false, why: 'We could not confirm the size at which this kind of building needs one.' } : null;
}
