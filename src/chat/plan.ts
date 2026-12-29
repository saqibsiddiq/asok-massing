// The plan in figures and plain words, the way the chat reads it. Everything here comes from the same sums as the panels.
import { areaText, pieceName } from '../land/words.ts';
import { addUp, baht, buildRange, bahtRange, HOME_SALE, pricesFor, verdict } from '../money/money.ts';
import { zoneLimits } from '../rules/limits.ts';
import type { Design, DesignId } from '../design/index.ts';
import type { ProjectInput } from '../rules/types.ts';
import { land, useStore } from '../state/store.ts';
import { checkText, RULE_NAMES, STATUS_NAMES } from '../ui/checkText.ts';
import { designNames } from '../ui/compare.ts';
import { areaRows, areasOf, floorsIn, heightText, landSplit, reportFor, roomFor, whyNotBigger, zoneText } from '../ui/plainText.ts';

export const USE_WORDS = { condo: 'homes', office: 'offices', retail: 'shops', mixed: 'shops with homes above', hotel: 'a hotel' } as const;

/** The roads of a plan, each once. */
export const roadsOf = (input: ProjectInput) => [...new Map(input.edges.flatMap((e) => (e.data.kind === 'road' ? [[e.data.road.name, e.data.road] as const] : []))).values()]
  .map(({ name, rowWidthM, widthSource }) => ({ name: name ?? '', width_m: rowWidthM, guess: widthSource !== 'user' }));

const short = (d: Design, input: ProjectInput) => ({
  floors: floorsIn(d), room_for: roomFor(d, input), all_floors: areaText(d.metrics.gfaM2), height_m: Math.round(Math.max(...d.buildings.map((b) => b.topM))),
});

/** Every side in the order the panel numbers them. */
const sidesOf = (input: ProjectInput) => input.edges.map(({ a, b, data }, i) => ({
  side: i + 1, length_m: Math.round(Math.hypot((b[0] - a[0]) * 111_320 * Math.cos((a[1] * Math.PI) / 180), (b[1] - a[1]) * 110_574)),
  is: data.kind === 'road' ? `road: ${data.road.name ?? 'no name'}` : data.wall === 'blank' ? 'neighbour, our wall has no windows' : 'neighbour, our wall has windows',
}));

export function planNow(): object {
  const { mode, input, site, numbers, designs, shown, prices, camera, bare, sun } = useStore.getState();
  if (mode !== 'edit' || !input) return { screen: mode === 'draw' ? 'drawing a plot' : 'choosing land, no plan open', empty_pieces_nearby: land.list.filter((p) => p.kind === 'empty').length };
  const names = designNames(designs, input.openPct);
  const base = {
    screen: bare ? 'full view' : 'the plan', view: camera.look, ...(sun && { shade_shown: `${sun.season}, ${sun.hour}:00` }),
    land: {
      size: areaText(numbers?.landM2 ?? 0), zone: site ? zoneText(site.zone) : 'not known yet', roads: roadsOf(input), ...(site && { road_that_decides_height: site.governing.road.name ?? 'no name' }), sides: sidesOf(input),
      pieces: (input.pieces ?? []).flatMap((id) => { const p = land.get(id); return p ? [{ id, name: pieceName(p), size: areaText(p.areaM2), still_to_buy: !!input.bought?.includes(id) }] : []; }),
    },
  };
  if (!site || !numbers) return { ...base, problem: 'Nothing can be worked out until one side of the land is a road.' };
  const typed = pricesFor(site, prices);
  const r = designs[shown];
  const choices = {
    use: input.use, budget_for_the_building: input.floorCapM2 ? baht(input.floorCapM2 * typed.build) : 'no limit', open_land_asked_pct: input.openPct || 'not asked',
    ...(input.use === 'mixed' && { shop_floors: input.shopFloors }), ...(input.use === 'hotel' ? { room_m2: input.roomM2 } : { home_m2: input.condoUnitM2 }),
    finish: typed.quality, building_cost_per_m2: `฿${typed.build.toLocaleString('en-US')}`, land_price_per_wah: `฿${typed.landWah.toLocaleString('en-US')}`, other_costs: `${typed.otherPct}% of the building`, sale_price_per_m2: typed.sale === null ? 'not given' : `฿${typed.sale.toLocaleString('en-US')}`,
  };
  const all = (Object.keys(designs) as DesignId[]).map((id) => { const d = designs[id]; return { id, name: names[id], ...(d?.ok ? { ...short(d.design, input), covers_its_cost_at_per_m2: baht(addUp(site, d.design, typed).breakEven) } : { fits: false }) }; });
  if (!r?.ok) return { ...base, choices, designs: all, shown, problem: 'The design on show does not fit here.' };
  const { design } = r;
  const { farMax } = zoneLimits(site);
  const tall = heightText(0, numbers);
  const sum = addUp(site, design, typed);
  const split = landSplit(design);
  const report = reportFor(design, input);
  return {
    ...base, choices, designs: all, shown,
    on_show: {
      name: names[shown], ...short(design, input),
      floors_by_use: Object.fromEntries(areaRows(areasOf(design), ['residential', 'hotel', 'office', 'retail', 'lobby', 'parking']).map(({ use, m2 }) => [use, areaText(m2)])),
      land_use: `${split.built}% building, ${split.garden}% garden, ${split.other}% paved`, parking_spaces: design.metrics.carsProvided,
      height_limit: tall.runs ?? `${tall.most} everywhere`, floor_space: `${design.metrics.far.toFixed(2)} times the land, the law allows ${farMax}`,
      why_no_bigger: whyNotBigger(design.stoppedBy, site),
      environmental_report: report ? (report.needed ? 'needed' : 'ask the city') : 'not needed at this size',
      rules: design.checks.filter((c) => c.status !== 'not-applicable').map((c) => ({ id: c.id, name: RULE_NAMES[c.id], status: STATUS_NAMES[c.status], measured: checkText(c) })),
    },
    money_from_rough_prices: {
      to_build: bahtRange(...buildRange(sum)), all_with_land: baht(sum.total), covers_its_cost_at_per_m2: baht(sum.breakEven), land_alone: `${baht(sum.land)}, the same however much or little is built`,
      ...(input.use === 'condo' && { homes_nearby_ask_per_m2: bahtRange(...HOME_SALE) }), verdict: verdict(sum, input.use, typed).text,
    },
  };
}
