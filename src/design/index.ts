import { STATE_LAND } from '../rules/limits.ts';
import type { RuleId, Site } from '../rules/types.ts';
import type { Envelope } from '../solve/envelope.ts';
import { designLow } from './block.ts';
import type { DesignResult } from './common.ts';
import { designTerraces } from './terraces.ts';
import { designTower } from './tower.ts';

export { DESIGN_IDS } from './common.ts';
export type { Design, DesignId, DesignResult, StopReason } from './common.ts';

/** What the user asked for: the share of the land to leave open, and floors of shops below homes. */
export interface Wish { open: number; shops: number }
export const NO_WISH: Wish = { open: 0, shops: 1 };
const STEP = 0.05;
export const TOO_POOR = 'The budget is too small for a tower here.';

/** Nothing private may be built well inside state land, so there is no design to look for. */
const barred = ({ zone }: Site): DesignResult | null =>
  (zone.id === 'state' && zone.sure ? { ok: false, reason: STATE_LAND, failed: [] } : null);

/** The design asked for, or the nearest one that fits and passes: fewer shops first, then less garden. */
function nearest(site: Site, wish: Wish, make: (site: Site) => DesignResult): DesignResult {
  const at = (open: number, shops: number) => make({ ...site, openShare: open, shopFloors: shops });
  const asked = at(wish.open, wish.shops);
  if (asked.ok || (!wish.open && wish.shops === 1)) return asked;
  let best = at(0, 1);
  if (!best.ok) return best;
  let { shops } = wish;
  for (; shops > 1; shops--) {
    const r = at(0, shops);
    if (r.ok) { best = r; break; }
  }
  for (let open = wish.open; open > STEP / 2; open -= STEP) {
    const r = at(open, shops);
    if (r.ok) return r;
  }
  return best;
}

/**
 * Design A: a tower, or the most a low building can hold with the reason a tower does not work.
 * `keepOpen` is what the tower leaves open without its budget. A smaller tower needs less open land by law,
 * and would spread over the garden if it were not told to stay on its ground.
 */
export function designA(site: Site, high: Envelope | null, blockedBy: string | null, wish = NO_WISH, keepOpen = 0): DesignResult {
  const no = barred(site);
  if (no) return no;
  const kept: DesignResult | null = !high || keepOpen <= wish.open ? null : nearest(site, wish, (s) => designTower({ ...s, openShare: Math.max(s.openShare ?? 0, keepOpen) }, high));
  if (kept?.ok) return { ok: true, design: { ...kept.design, openWish: wish.open } };
  const tower: DesignResult = high ? nearest(site, wish, (s) => designTower(s, high))
    : { ok: false, reason: blockedBy ?? '', failed: [] as RuleId[] };
  if (tower.ok) return tower;
  if (keepOpen) { // a tower would fit, but the money does not reach that far: low then, and the garden stays
    const low = nearest(site, { ...wish, open: Math.max(wish.open, keepOpen) }, (s) => designLow(s, 'A', TOO_POOR));
    if (low.ok) return { ok: true, design: { ...low.design, openWish: wish.open } };
  }
  return nearest(site, { ...wish, open: 0 }, (s) => designLow(s, 'A', keepOpen ? TOO_POOR : tower.reason));
}

/** Design B: low blocks with a roof deck under 23 m, leaving as much land open as asked. */
export const designB = (site: Site, wish = NO_WISH): DesignResult =>
  barred(site) ?? nearest(site, wish, (s) => designLow(s, 'B', null));

/** Design C: terraces on the ground of the design they start from, which is one without a budget. */
export const designC = (site: Site, from: DesignResult, high: Envelope | null): DesignResult =>
  barred(site) ?? designTerraces(site, from, high);
