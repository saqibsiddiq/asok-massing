// Bonus floor space. The city plan lets a building earn up to 20% more (Plan 2556 cl. 51-57), while the high-rise
// regulation stops every tall building at 10 times the land (MR 33 cl. 5). We never count on the bonus.
import type { Design } from '../design/index.ts';
import { ZONES } from './limits.ts';
import type { Site } from './types.ts';

export const BONUS_SHARE = 0.2;
export const HIGH_RISE_FAR = 10;
export const BONUS_THAI = 'การเพิ่มอัตราส่วนพื้นที่อาคารรวมต่อพื้นที่ดินตามข้อ ๕๑ ถึงข้อ ๕๖ ให้มีอัตราส่วนพื้นที่อาคารรวมต่อพื้นที่ดินรวมกันเพิ่มได้ไม่เกินร้อยละยี่สิบ';
export const HIGH_RISE_FAR_THAI = 'ต้องมีค่าสูงสุดของอัตราส่วนพื้นที่อาคารรวมกันทุกชั้นของอาคารทุกหลังต่อพื้นที่ดินที่ใช้เป็นที่ตั้งอาคารไม่เกิน 10 ต่อ 1';

export interface Bonus {
  baseFar: number;
  planFar: number; // with the whole bonus
  clash: boolean; // the plan would allow more than the high-rise regulation does
  helps: boolean; // floor space is what stops this design, so more of it would be used
  ways: { what: string; gives: string; clause: number }[];
}

export function bonusOf(site: Pick<Site, 'zone' | 'landM2' | 'use'>, { metrics, stoppedBy }: Pick<Design, 'metrics' | 'stoppedBy'>): Bonus | null {
  if (site.zone.id === 'state') return null;
  const baseFar = ZONES[site.zone.limits].farMax;
  const planFar = Number((baseFar * (1 + BONUS_SHARE)).toFixed(2));
  const homes = site.use === 'condo' || site.use === 'mixed';
  return {
    baseFar, planFar, clash: planFar > HIGH_RISE_FAR, helps: stoppedBy === 'FAR' || metrics.far > 0.985 * baseFar,
    ways: [
      { what: `Hold back rain: a tank of ${Math.ceil(site.landM2 / 50)} m³ on this land`, gives: '+5%, and more for a bigger tank', clause: 55 },
      { what: 'A green building certificate', gives: '+5% to 20%, by its level', clause: 56 },
      ...(homes ? [{ what: 'Cheaper homes for people on low incomes', gives: 'up to 4 m² for each m² of them', clause: 52 }] : []),
      { what: 'A park open to everyone, in public buildings', gives: 'up to 5 m² for each m² of it', clause: 53 },
      { what: 'Extra parking for the public within 500 m of a station, in public buildings', gives: 'up to 30 m² for each space', clause: 54 },
    ],
  };
}
