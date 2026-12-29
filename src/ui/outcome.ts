// The line under the garden and budget sliders: what they give together, and the one thing that stops it there.
import type { Design, StopReason } from '../design/index.ts';
import { baht } from '../money/money.ts';
import { floorsIn, landSplit } from './plainText.ts';

const STOPS: Partial<Record<StopReason, string>> = {
  DECK_23M: 'A low building has to stop below 23 m.',
  MIN_PLATE: 'Floors above that would be too small to use.',
  HEIGHT_PLANE: 'The road’s width limits the height here.',
  FAR: 'That is all the floor space the law allows.',
  OPEN_SPACE: 'The law keeps the rest of the land open.',
  ROAD_GFA_CAP: 'The narrow road limits the floor space.',
  PLAN_USE_10000: 'The narrow road limits the floor space.',
  BUILDING_10000: 'A low building has to stay under 10,000 m² of floors.',
};

export interface Money { build: number; capM2: number } // baht for a m² of floor; what the budget pays for, 0 for no budget

/** `mostM2` is the floor space this design would have without a budget, `plainM2` with no garden asked for either. */
export function outcome(design: Design, { build, capM2 }: Money, mostM2: number, plainM2: number): string {
  const { gfaM2 } = design.metrics;
  const floors = floorsIn(design);
  const first = `${floors} ${floors === 1 ? 'floor' : 'floors'} on ${landSplit(design).built}% of the land, for about ${baht(gfaM2 * build)}.`;
  const poor = capM2 > 0 && (design.stoppedBy === 'BUDGET' || mostM2 > gfaM2 * 1.005);
  const garden = plainM2 > gfaM2 * 1.02; // less garden would hold more
  const spareM2 = capM2 - gfaM2;
  if (poor) {
    return `${first} ${spareM2 > gfaM2 * 0.03 ? `${baht(spareM2 * build)} is left over, too little for one more floor.` : 'That is all your budget pays for.'}`;
  }
  const why = STOPS[design.stoppedBy] ?? 'This design fits no more here.';
  if (capM2 && spareM2 * build >= 1e6) return `${first} ${baht(spareM2 * build)} is left over. ${garden ? 'Less garden would use more of it.' : why}`;
  return `${first} ${garden ? 'Less garden would allow more.' : why}`;
}

/** The verdict on the money in a few words. */
export const moneyWord = (text: string, bad: boolean | null, priced: boolean): string =>
  bad === null ? 'Add a selling price' : /near the top/.test(text) ? 'Might only just pay' : bad ? 'Would lose money' : priced ? 'Would make money' : 'Could pay';

/** A scale in round sums of money, from little to the most this land could use. */
export function moneyScale(topBaht: number): { min: number; max: number; step: number } {
  const rough = Math.max(1e6, topBaht / 60);
  const ten = 10 ** Math.floor(Math.log10(rough));
  const step = ten * ([1, 2, 5, 10].find((n) => n * ten >= rough) ?? 10);
  const max = Math.ceil(topBaht / step) * step;
  return { min: Math.min(max - step, Math.max(step, Math.round((topBaht * 0.15) / step) * step)), max, step };
}
