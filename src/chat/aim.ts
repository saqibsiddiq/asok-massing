// Gets the building on show to a wanted size: so many floors, so many homes, or so much garden. The plan has no such settings,
// so this looks for the budget or the open land that comes out right.
import { addUp, bahtRange, buildRange, pricesFor } from '../money/money.ts';
import { roomsIn } from '../rules/limits.ts';
import { OPEN_LIMITS } from '../solve/input.ts';
import { goBackTo, keep, useStore } from '../state/store.ts';
import { optionsOf } from '../ui/compare.ts';
import { areasOf, floorsIn, headline, homesIn, landSplit, roomFor, whyNotBigger } from '../ui/plainText.ts';
import type { Outcome } from './run.ts';

type Run = (name: string, given: Record<string, unknown>, stop: AbortSignal) => Promise<Outcome>;

/** The design on show with everything it stands on, or null when it does not fit. */
export const shownDesign = () => { const { designs, shown, input, site, numbers } = useStore.getState(); const r = designs[shown]; return r?.ok && input && site && numbers ? { design: r.design, input, site, numbers } : null; };

/** The building after a change, in two sentences. */
export function outcome(): string {
  const now = shownDesign();
  if (!now) {
    const { designs, input } = useStore.getState();
    const fits = optionsOf(designs, input!.openPct).map((o) => o.name.toLowerCase());
    return fits.length ? `This design does not fit any more. What does fit: ${fits.join(' and ')}. Pick one at the top.` : 'Nothing fits on this land like that. You can undo it, or add land next door.';
  }
  const { design, input, site } = now;
  const what = headline(design).replace(/^A /, 'a ');
  return `Now it is ${what} and room for ${roomFor(design, input)}. It costs about ${bahtRange(...buildRange(addUp(site, design, pricesFor(site, useStore.getState().prices))))} to build.`;
}

/** Finds the budget that pays for just this many floors, or for room for this many homes. */
export async function withJust(run: Run, wanted: number, unit: 'floors' | 'homes', rest: Record<string, unknown>, stop: AbortSignal): Promise<{ text: string; steps: Outcome[] }> {
  const count = () => {
    const now = shownDesign();
    if (!now) return 0;
    const { residential = 0, hotel = 0 } = areasOf(now.design);
    return unit === 'floors' ? floorsIn(now.design) : hotel ? roomsIn(hotel, now.input.roomM2) : residential ? homesIn(residential, now.input.condoUnitM2) : 0;
  };
  const first = await run('change_plan', { ...rest, budget_million_baht: 0 }, stop);
  const [most, top] = [shownDesign(), count()];
  if (first.bad || !most || !top) return { text: first.bad ? String(first.tell) : outcome(), steps: [] };
  const word = unit === 'floors' ? 'floors' : most.input.use === 'hotel' ? 'rooms' : 'homes';
  if (wanted >= top) return { text: wanted === top ? outcome() : `${wanted} ${word} is more than fits. This design holds ${unit === 'floors' ? '' : 'about '}${top} at most. ${unit === 'floors' ? whyNotBigger(most.design.stoppedBy, most.site) : `Smaller ${word} or more land would give you more.`}`, steps: [first] };
  const start = keep();
  const perM2 = pricesFor(most.site, useStore.getState().prices).build / 1e6;
  let [low, high, m2] = [0, most.design.metrics.gfaM2, (most.design.metrics.gfaM2 * wanted) / top];
  let step = first;
  const near = () => Math.abs(count() - wanted) <= (unit === 'floors' ? 0 : wanted * 0.03);
  for (let tries = 0; tries < 7 && !stop.aborted; tries++) {
    goBackTo(start); // so all the tries together are one change
    step = await run('change_plan', { budget_million_baht: m2 * perM2 }, stop);
    if (near()) break;
    if (count() > wanted) high = m2; else low = m2;
    m2 = (low + high) / 2;
  }
  return { text: `${near() ? '' : `The closest we get is ${count()} ${word}. `}${outcome()}`, steps: [step] };
}

/** The share of open land that gives about this much garden. Paved ground around it stays much the same. */
export async function withGarden(run: Run, wanted: number, stop: AbortSignal): Promise<Outcome | null> {
  const from = shownDesign();
  if (!from) return null;
  const start = keep();
  const split = landSplit(from.design);
  let open = 100 - split.built + wanted - split.garden;
  let step: Outcome | null = null;
  for (let tries = 0; tries < 3; tries++) {
    if (step) goBackTo(start);
    step = await run('change_plan', { open_land_pct: Math.min(OPEN_LIMITS[1], Math.max(0, Math.round(open))) }, stop);
    const now = shownDesign();
    const off = now ? wanted - landSplit(now.design).garden : 0;
    if (Math.abs(off) < 3) break;
    open += off;
  }
  return step && { ...step, say: `Aimed for ${Math.round(wanted)}% garden` };
}
