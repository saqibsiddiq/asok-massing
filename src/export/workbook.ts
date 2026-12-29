// The spreadsheet: every design in numbers, a cost sum that keeps working when prices are changed, every rule, and every floor.
import { regionArea } from '../geom/boolean.ts';
import { addUp, landWorth, M2_PER_WAH, MARGIN, PRICE_SPREAD, pricesFor, sellShare } from '../money/money.ts';
import type { Prices } from '../money/money.ts';
import { USE_NAMES } from '../render/colours.ts';
import { bonusOf, HIGH_RISE_FAR } from '../rules/bonus.ts';
import { lawOf } from '../rules/law.ts';
import { pageOf } from '../rules/lawPages.ts';
import { roomsIn, zoneLimits } from '../rules/limits.ts';
import type { ProjectInput, Site } from '../rules/types.ts';
import { RULE_NAMES, STATUS_NAMES } from '../ui/checkText.ts';
import { compareRules } from '../ui/compare.ts';
import type { Option } from '../ui/compare.ts';
import { areasOf, floorsIn, homesIn, landSplit, reportFor, zoneText } from '../ui/plainText.ts';
import { xlsx } from './xlsx.ts';
import type { Cell, Sheet } from './xlsx.ts';

export interface Plan { name: string; input: ProjectInput; site: Site; options: readonly Option[]; prices: Partial<Prices>; date: string; link: string }

const head = (...names: string[]): Cell[] => names.map((v) => ({ v, look: 'head' }));
const round = (v: number, digits = 2) => Number(v.toFixed(digits));
const UNITS: Record<string, string> = { m: 'm', m2: 'm²', '%': '%', ':1': '× the land', cars: 'spaces' };

function compareSheet({ name, input, site, options }: Plan): Sheet {
  const homeM2 = input.condoUnitM2;
  const row = (label: string, unit: string, of: (o: Option) => Cell): Cell[] => [label, ...options.map(of), unit];
  const use = (o: Option) => areasOf(o.design);
  return {
    name: 'Compare', widths: [38, ...options.map(() => 20), 14], freeze: 3,
    rows: [
      [{ v: name, look: 'title' }], [],
      head('', ...options.map((o) => o.name), 'Unit'),
      row('Land', 'm²', () => round(site.landM2)),
      row('Floors', '', (o) => floorsIn(o.design)),
      row('Buildings', '', (o) => o.design.buildings.length),
      row('Height to the top', 'm', (o) => round(Math.max(...o.design.buildings.map((b) => b.topM)))),
      row('All floors together', 'm²', (o) => round(o.design.metrics.gfaM2)),
      row('Floor space compared with land (FAR)', '× the land', (o) => round(o.design.metrics.far)),
      row('Most the zone allows', '× the land', () => zoneLimits(site).farMax),
      ...(['residential', 'hotel', 'office', 'retail', 'lobby', 'parking'] as const).filter((u) => options.some((o) => use(o)[u]))
        .map((u) => row(`${USE_NAMES[u]}, floor space`, 'm²', (o) => round(use(o)[u] ?? 0))),
      ...(options.some((o) => use(o).residential) ? [row(`Homes of ${homeM2} m², about`, 'homes', (o) => { const m2 = use(o).residential; return m2 ? homesIn(m2, homeM2) : 0; })] : []),
      ...(options.some((o) => use(o).hotel) ? [row(`Hotel rooms of ${input.roomM2} m², about`, 'rooms', (o) => roomsIn(use(o).hotel ?? 0, input.roomM2))] : []),
      row('Floor space to sell or rent, about', 'm²', (o) => round(o.design.usableM2 * sellShare(site.use))),
      row('Open space', 'm²', (o) => round(o.design.metrics.openProvidedM2)),
      row('Open space needed', 'm²', (o) => round(o.design.metrics.openRequiredM2)),
      row('Ground covered by the building', '% of land', (o) => landSplit(o.design).built),
      row('Garden', '% of land', (o) => landSplit(o.design).garden),
      row('Parking', 'spaces', (o) => o.design.metrics.carsProvided),
      row('Parking needed', 'spaces', (o) => o.design.metrics.carsRequired),
      row('Environmental report', '', (o) => { const p = reportFor(o.design, input); return p ? (p.needed ? 'Needed' : 'Ask the city') : 'Not needed at this size'; }),
      row('Rules broken', '', (o) => o.design.checks.filter((c) => c.status === 'fail').length),
      row('Rules still to confirm', '', (o) => o.design.checks.filter((c) => c.status === 'needs-verification').length),
    ],
  };
}

function moneySheet({ site, options, prices: typed }: Plan): Sheet {
  const p = pricesFor(site, typed);
  const sums = options.map((o) => addUp(site, o.design, p));
  const worth = (i: number, end: 0 | 1) => (p.sale === null ? '' : landWorth(sums[i], site.use, p)![end]);
  const row = (label: string, value: (i: number) => number | string, formula: (col: string) => string, look: 'whole' | 'total' = 'whole'): Cell[] =>
    [look === 'total' ? { v: label, look } : label, ...options.map((_, i): Cell => ({ v: value(i), f: formula('BCD'[i]), look }))];
  return {
    name: 'Money', widths: [44, 20, 20, 20],
    rows: [
      [{ v: 'Cost sum, in baht', look: 'title' }],
      ['Change the yellow cells and the sums below follow. The prices are rough guesses, not a valuation.'],
      ['Land, per square wah (4 m²)', { v: p.landWah, look: 'input' }],
      ['Building, per m² of floor', { v: p.build, look: 'input' }],
      ['Other costs, % of building', { v: p.otherPct, look: 'input' }],
      ['Your selling price, per m²', { v: p.sale, look: 'input' }],
      ['Part of the floor space that can be sold, %', { v: sellShare(site.use) * 100, look: 'input' }], [],
      head('', ...options.map((o) => o.name)),
      ['Land, m²', ...options.map(() => round(site.landM2))],
      ['All floors, m²', ...options.map((o) => round(o.design.metrics.gfaM2))],
      ['Floors without parking and lobbies, m²', ...options.map((o) => round(o.design.usableM2))],
      row('Land cost', (i) => sums[i].land, (c) => `${c}10/${M2_PER_WAH}*$B$3`),
      row('Building cost', (i) => sums[i].build, (c) => `${c}11*$B$4`),
      row('Design, fees and loans', (i) => sums[i].other, (c) => `${c}14*$B$5/100`),
      row('Cost in all', (i) => sums[i].total, (c) => `SUM(${c}13:${c}15)`, 'total'),
      row('Floor space to sell, m²', (i) => sums[i].sellM2, (c) => `${c}12*$B$7/100`),
      row('Selling price that covers the cost, per m²', (i) => sums[i].breakEven, (c) => `${c}16/${c}17`, 'total'),
      row('Sales at your price', (i) => sums[i].sales ?? '', (c) => `IF($B$6="","",${c}17*$B$6)`),
      row('Profit at your price', (i) => sums[i].profit ?? '', (c) => `IF($B$6="","",${c}19-${c}16)`, 'total'),
      [], [{ v: 'How sure is this?', look: 'title' }],
      ['A building price this early can be this far off either way, %', { v: PRICE_SPREAD * 100, look: 'input' }],
      ["The developer's share of the sales, %", { v: MARGIN * 100, look: 'input' }],
      row('To build, at the low end', (i) => sums[i].build * (1 - PRICE_SPREAD), (c) => `${c}14*(1-$B$23/100)`),
      row('To build, at the high end', (i) => sums[i].build * (1 + PRICE_SPREAD), (c) => `${c}14*(1+$B$23/100)`),
      row('What the land could be worth, low', (i) => worth(i, 0), (c) => `IF($B$6="","",MAX(0,${c}19*(1-$B$24/100)-(${c}14+${c}15)*(1+$B$23/100)))`),
      row('What the land could be worth, high', (i) => worth(i, 1), (c) => `IF($B$6="","",MAX(0,${c}19*(1-$B$24/100)-(${c}14+${c}15)*(1-$B$23/100)))`),
    ],
  };
}

function rulesSheet({ site, options }: Plan): Sheet {
  return {
    name: 'Rules', widths: [36, ...options.flatMap(() => [13, 12, 12]), 12, 34, 60, 60, 18], freeze: 1,
    rows: [
      head('Rule', ...options.flatMap((o) => [o.name, 'Here', 'Limit']), 'Unit', 'Where the law says it', 'In plain words', 'In Thai, shortened', 'Printed page'),
      ...compareRules(options).map(({ id, checks }): Cell[] => {
        const i = checks.findIndex((c) => c && c.status !== 'not-applicable');
        const check = checks[i]!;
        const { plain, thai } = lawOf(check, site, options[i].design);
        const page = pageOf(id, site);
        return [
          { v: RULE_NAMES[id], look: 'wrap' },
          ...checks.flatMap((c): Cell[] => {
            const real = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? round(v) : null);
            return [c ? STATUS_NAMES[c.status] : null, real(c?.provided), real(c?.required)];
          }),
          check.unit ? UNITS[check.unit] : null, { v: check.source, look: 'wrap' },
          { v: check.note ? `${plain} ${check.note}` : plain, look: 'wrap' }, { v: thai, look: 'wrap' },
          page ? { v: 'Open the page', f: `HYPERLINK("${page}","Open the page")` } : null,
        ];
      }),
    ],
  };
}

function floorsSheet({ options }: Plan): Sheet {
  const list = options.flatMap((o) => o.design.buildings.flatMap((b, n) => b.floors.map((f): Cell[] =>
    [o.name, n + 1, f.index + 1, USE_NAMES[f.use], round(f.z0), round(f.heightM), round(regionArea(f.plate))])));
  const last = list.length + 1;
  return {
    name: 'Floors', widths: [18, 11, 9, 14, 16, 14, 16, 4, 18, 16], freeze: 1,
    rows: [
      [...head('Design', 'Building', 'Floor', 'Use', 'Starts at, m', 'Height, m', 'Floor space, m²'), null, ...head('All floors', 'm²')],
      ...list.map((r, i): Cell[] => (options[i] ? [...r, null, options[i].name, { v: round(options[i].design.metrics.gfaM2), look: 'exact', f: `SUMIF(A$2:A$${last},I${i + 2},G$2:G$${last})` }] : r)),
    ],
  };
}

function readMe({ name, site, options, date, link }: Plan): Sheet {
  const { road } = site.governing;
  const bonus = bonusOf(site, options[0].design);
  return {
    name: 'Read me', widths: [120],
    rows: [
      { v: name, look: 'title' as const },
      `Made on ${date}. A rough guide, not legal advice. Check it with the district office before you spend money.`, null,
      zoneText(site.zone),
      `Main road: ${road.name ?? 'no name on the map'}, ${road.rowWidthM} m wide${road.widthSource === 'estimate' ? '. This width is our guess, and it changes how tall you can build' : ''}.`,
      ...(bonus?.clash ? [`Bonus floor space is not counted. The city plan (cl. 57) could allow ${bonus.planFar} times the land, but the high-rise law (MR 33 cl. 5) stops at ${HIGH_RISE_FAR}. Ask the city which one wins.`] : []),
      'The rules are the 2556 city plan and the building regulations named on the Rules sheet. A new city plan is being drafted.',
      'Plot outlines and buildings come from OpenStreetMap, not from title deeds. Zone lines are good to about 40 m.',
      'Every price on the Money sheet is a rough guess that you can change.', null,
      `Open this plan again: ${link}`,
    ].map((c) => [typeof c === 'string' ? { v: c, look: 'wrap' as const } : c]),
  };
}

export const workbook = (plan: Plan): Uint8Array<ArrayBuffer> =>
  xlsx([readMe(plan), compareSheet(plan), moneySheet(plan), rulesSheet(plan), floorsSheet(plan)]);
