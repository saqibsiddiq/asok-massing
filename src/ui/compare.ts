// The designs side by side. The screen, the printed report and the spreadsheet all read from here, so they cannot disagree.
import { DESIGN_IDS, TOO_POOR } from '../design/index.ts';
import type { Design, DesignId, DesignResult } from '../design/index.ts';
import { areaText } from '../land/words.ts';
import { addUp, bahtRange, buildRange, landWorth, baht, pricesFor, sellShare } from '../money/money.ts';
import type { Prices } from '../money/money.ts';
import { zoneLimits } from '../rules/limits.ts';
import { HIGH_RISE_DECK_M } from '../rules/limits.ts';
import type { Check, RuleId, Site } from '../rules/types.ts';
import { STATUS_ORDER } from './checkText.ts';
import { floorsIn, headline, landSplit, lowOnly, reportFor, roomFor } from './plainText.ts';
import type { Sizes } from './plainText.ts';

type Designs = Record<DesignId, DesignResult | null>;
export const designNames = (designs: Designs, openPct: number): Record<DesignId, string> =>
  (designs.A?.ok && (designs.A.design.note === TOO_POOR || (designs.A.design.regime === 'high' && designs.A.design.buildings.every((b) => b.deckM < HIGH_RISE_DECK_M))) ? { A: 'Small building', B: 'Low building', C: 'Terraces' }
    : lowOnly(designs) ? { A: 'Most building', B: openPct ? 'Your mix' : 'More garden', C: 'Terraces' } : { A: 'Tall tower', B: 'Low building', C: 'Terraces' });

export interface Option { id: DesignId; name: string; design: Design }
/** The designs that fit, in the order of the cards. */
export const optionsOf = (designs: Designs, openPct: number): Option[] => {
  const names = designNames(designs, openPct);
  return DESIGN_IDS.flatMap((id) => { const r = designs[id]; return r?.ok ? [{ id, name: names[id], design: r.design }] : []; });
};

export interface Row { name: string; of: (d: Design) => string }
export interface Group { name: string; rows: Row[] }

export function compareGroups(input: Sizes, site: Site, typed: Partial<Prices>): Group[] {
  const prices = pricesFor(site, typed);
  const sum = (d: Design) => addUp(site, d, prices);
  return [
    { name: 'The building', rows: [
      { name: 'Building', of: headline },
      { name: 'Room for', of: (d) => roomFor(d, input) },
      { name: 'All floors together', of: (d) => areaText(d.metrics.gfaM2) },
      { name: 'Floor space to sell or rent', of: (d) => areaText(d.usableM2 * sellShare(site.use)) },
      { name: 'Floor space compared with land (FAR)', of: (d) => `${d.metrics.far.toFixed(2)} of ${zoneLimits(site).farMax}` },
      { name: 'Height', of: (d) => `${Math.max(...d.buildings.map((b) => b.topM)).toFixed(1)} m, ${floorsIn(d)} floors` },
    ] },
    { name: 'The land', rows: [
      { name: 'Open space', of: (d) => `${areaText(Math.floor(d.metrics.openProvidedM2 + 1e-6))}, needs ${areaText(d.metrics.openRequiredM2)}` },
      { name: 'Ground covered by the building', of: (d) => `${landSplit(d).built}% of the land` },
      { name: 'Garden', of: (d) => `${landSplit(d).garden}% of the land` },
      { name: 'Parking spaces', of: (d) => `${d.metrics.carsProvided}, needs ${d.metrics.carsRequired}` },
    ] },
    { name: 'Permits', rows: [
      { name: 'Environmental report', of: (d) => { const p = reportFor(d, input); return p ? (p.needed ? 'Needed' : 'Ask the city') : 'Not needed at this size'; } },
      { name: 'Rules', of: (d) => `Breaks none, ${d.checks.filter((c) => c.status === 'needs-verification').length} still to confirm` },
    ] },
    { name: 'Money, from rough prices', rows: [
      { name: 'To build', of: (d) => bahtRange(...buildRange(sum(d))) },
      { name: 'Cost in all, with land', of: (d) => baht(sum(d).total) },
      { name: 'Covers its cost at', of: (d) => `${baht(sum(d).breakEven)} a m²` },
      ...(prices.sale === null ? [] : [{ name: 'Profit at your price', of: (d: Design) => baht(sum(d).profit!) }]),
      { name: 'The land could be worth', of: (d) => { const w = landWorth(sum(d), site.use, prices); return w ? bahtRange(...w) : 'Add a selling price'; } },
    ] },
  ];
}

/** Every rule that applies to at least one design, those needing care first, with one check for each design. */
export function compareRules(options: readonly Option[]): { id: RuleId; checks: (Check | null)[] }[] {
  const ids = [...new Set(options.flatMap((o) => o.design.checks.map((c) => c.id)))];
  const rows = ids.map((id) => ({ id, checks: options.map((o) => o.design.checks.find((c) => c.id === id) ?? null) }));
  const rank = (r: { checks: (Check | null)[] }) => Math.min(...r.checks.map((c) => (c ? STATUS_ORDER.indexOf(c.status) : 9)));
  return rows.filter((r) => r.checks.some((c) => c && c.status !== 'not-applicable')).sort((a, b) => rank(a) - rank(b));
}
