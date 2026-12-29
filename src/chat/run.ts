// Carries out what the chat asks for, with the same actions the buttons use. Nothing here trusts the input: Claude wrote it.
import { DESIGN_IDS } from '../design/index.ts';
import type { DesignId } from '../design/index.ts';
import { areaText, NO_GO, pieceFacts, pieceName } from '../land/words.ts';
import { addUp, baht, bahtRange, buildRange, pricesFor } from '../money/money.ts';
import type { Prices, Quality } from '../money/money.ts';
import { lawOf } from '../rules/law.ts';
import { takePicture } from '../render/picture.ts';
import { clock, SUN_HOURS } from '../render/sun.ts';
import type { Season } from '../render/sun.ts';
import type { UseType } from '../rules/types.ts';
import { OPEN_LIMITS, ROAD_WIDTH_LIMITS, ROOM_LIMITS, SHOP_FLOOR_LIMITS, UNIT_LIMITS } from '../solve/input.ts';
import {
  addPiece, besides, browse, changeEdge, changePlan, changeRoad, chooseGoverning, dropPiece, EXAMPLE_ID, findIdeas, land, look, openLand, openPage, setBare, setDrawer, setPopup, setPrices,
  setQuality, setShaping, setSun, setView, showDesign, showRule, spin, startDrawing, startWith, tryPlan, undo, useStore, whatIf,
} from '../state/store.ts';
import type { Look, PlanPatch } from '../state/store.ts';
import { checkText, RULE_NAMES, STATUS_NAMES } from '../ui/checkText.ts';
import { designNames } from '../ui/compare.ts';
import { saveModel, savePicture, saveSheet, today } from '../ui/files.ts';
import { floorsIn, gain, landSplit, roomFor } from '../ui/plainText.ts';
import { startTour } from '../ui/tour.ts';
import { withGarden, withJust } from './aim.ts';
import { findPlots } from './find.ts';
import { checked, Wrong } from './checked.ts';
import type { Given } from './checked.ts';
import type { Found } from './find.ts';
import { planNow, roadsOf, USE_WORDS } from './plan.ts';
import { FILES, FINISHES, PAGES, PLACES, SEASONS, SIDES, USES, VIEWS, WINDOWS } from './tools.js';

/** `say` is the line the visitor sees, and `tell` is what Claude reads. */
export interface Outcome { say: string; tell: unknown; bad?: boolean; plots?: Found[] }
const within = (key: string, v: number, [low, high]: readonly [number, number]): number => {
  if (v < low || v > high) throw new Wrong(`${key} has to be from ${low} to ${high}.`);
  return v;
};
/** The plan on screen, or an error when there is none. */
const plan = () => {
  const { mode, input, site } = useStore.getState();
  if (mode !== 'edit' || !input) throw new Wrong('No plan is open. Find a plot first.');
  return { input, site };
};
/** What the app said about the last step, when it did not work. */
const refusal = () => useStore.getState().notice;

/** A price somebody gave, said back without rounding. */
const exact = (v: number) => `฿${v.toLocaleString('en-US')}`;
const PRICE_LIMITS = { landWah: [1000, 1e7], build: [1000, 5e5], otherPct: [0, 200] } as const;
/** What a call wants chosen, as the plan and the prices take it, and in words. `now` is the use in the plan. */
function choices(g: Given, now: UseType): { patch: PlanPatch; prices: Partial<Prices>; said: string[] } {
  const [patch, prices, said]: [PlanPatch, Partial<Prices>, string[]] = [{}, {}, []];
  const num = (key: string, limits: readonly [number, number]) => (g[key] === undefined ? undefined : within(key, g[key] as number, limits));
  if (USES.includes(g.use as UseType) && g.use !== now) { patch.use = g.use as UseType; said.push(USE_WORDS[patch.use]); }
  const open = num('open_land_pct', OPEN_LIMITS);
  if (open !== undefined) { patch.openPct = Math.round(open); said.push(patch.openPct ? `${patch.openPct}% open land` : 'no garden asked for'); }
  const shops = num('shop_floors', SHOP_FLOOR_LIMITS);
  if (shops !== undefined) { patch.shopFloors = Math.round(shops); said.push(`${patch.shopFloors} ${patch.shopFloors === 1 ? 'floor' : 'floors'} of shops`); }
  const [home, room] = [num('home_m2', UNIT_LIMITS), num('room_m2', ROOM_LIMITS)];
  if (home !== undefined) { patch.condoUnitM2 = home; said.push(`homes of ${home} m²`); }
  if (room !== undefined) { patch.roomM2 = room; said.push(`rooms of ${room} m²`); }
  const budget = num('budget_million_baht', [0, 1e6]);
  if (budget !== undefined) { patch.budget = budget * 1e6; said.push(budget ? `${baht(patch.budget)} to build` : 'no budget limit'); }
  if (FINISHES.includes(g.finish as Quality)) { prices.quality = g.finish as Quality; said.push(`${g.finish as string} finish`); }
  const sale = num('sale_price_per_m2', [0, 5e6]);
  if (sale !== undefined) { prices.sale = sale || null; said.push(sale ? `sold at ${exact(sale)} a m²` : 'no selling price'); }
  const [landWah, build, otherPct] = [num('land_price_per_wah', PRICE_LIMITS.landWah), num('building_cost_per_m2', PRICE_LIMITS.build), num('other_costs_pct', PRICE_LIMITS.otherPct)];
  if (landWah !== undefined) { prices.landWah = landWah; said.push(`land at ${exact(landWah)} a square wah`); }
  if (build !== undefined) { prices.build = build; said.push(`building at ${exact(build)} a m²`); }
  if (otherPct !== undefined) { prices.otherPct = otherPct; said.push(`${otherPct}% other costs`); }
  return { patch, prices, said };
}

const MONTHS = { mar: 'March', jun: 'June', dec: 'December' } as const;
/** Which neighbours lose sun, once that has been worked out. */
async function sunLoss(season: Season, stop: AbortSignal): Promise<object> {
  const lost = () => { const { sunLost } = useStore.getState(); return sunLost?.season === season ? sunLost.list : null; };
  for (const until = Date.now() + SUN_WAIT_MS; !lost() && Date.now() < until && !stop.aborted;) await new Promise((r) => setTimeout(r, 100));
  const list = lost();
  if (!list) return { note: 'The shade is on the map. How much sun the neighbours lose is still being worked out.' };
  const hours = (h: number) => Math.round(h * 10) / 10;
  return { buildings_in_the_shade_at_this_hour: useStore.getState().shaded, neighbours_that_lose_sun_over_the_whole_day: list.length, most_affected_over_the_day: [...list].sort((a, b) => b.now - b.after - (a.now - a.after)).slice(0, 5).map((n) => ({ name: n.name ?? 'a building without a name', away: `${Math.round(n.awayM)} m ${n.way}`, hours_of_sun_a_day: { today: hours(n.now), with_this_building: hours(n.after) } })) };
}
const SUN_WAIT_MS = 6000;

/** The size of the building on show, to tell what a change did. */
const figures = () => {
  const { designs, shown, input } = useStore.getState();
  const r = designs[shown];
  return r?.ok && input ? { design: designNames(designs, input.openPct)[shown], floors: floorsIn(r.design), room_for: roomFor(r.design, input), all_floors: areaText(r.design.metrics.gfaM2), garden: `${landSplit(r.design).garden}% of the land` } : { fits: false };
};
const changed = (before: object) => ({ before_the_change: before, the_building_is_the_same: JSON.stringify(before) === JSON.stringify(figures()), plan: planNow() });

type Doer = (given: Given, stop: AbortSignal) => Outcome | Promise<Outcome>;
const DOERS: Record<string, Doer> = {
  async change_plan(g, stop) {
    const { input, site } = plan();
    if (!site) throw new Wrong('One side of the land has to be a road first.');
    const before = figures();
    const { patch, prices, said } = choices(g, input.use);
    if (prices.quality) setQuality(prices.quality); // before the budget, which it stretches
    const { quality: _, ...typed } = prices;
    if (Object.keys(typed).length) setPrices(typed);
    const design = DESIGN_IDS.includes(g.design as DesignId) ? (g.design as DesignId) : undefined;
    if (Object.keys(patch).length) changePlan(patch, design); else if (design) showDesign(design);
    const now = useStore.getState();
    if (design) said.push(designNames(now.designs, now.input!.openPct)[design].toLowerCase());
    if (g.garden_pct !== undefined) { // last, because the use and the design decide how much there can be
      const wanted = within('garden_pct', g.garden_pct as number, OPEN_LIMITS);
      if (!await withGarden(runTool, wanted, stop)) throw new Wrong('Nothing stands on this land now, so there is no garden to set.');
      said.push(`about ${Math.round(wanted)}% garden`);
    }
    if (!said.length) return { say: 'Nothing to change', tell: planNow() };
    return { say: `Set: ${said.join(', ')}`, tell: changed(before) };
  },

  what_if(g) {
    const { input, site } = plan();
    if (!site) throw new Wrong('One side of the land has to be a road first.');
    const { patch, prices, said } = choices(g, input.use);
    const roadM = g.main_road_m === undefined ? undefined : within('main_road_m', g.main_road_m as number, ROAD_WIDTH_LIMITS);
    if (roadM !== undefined) said.push(`a road ${roadM} m wide`);
    const garden = g.garden_pct === undefined ? undefined : within('garden_pct', g.garden_pct as number, OPEN_LIMITS);
    if (garden !== undefined) said.push(`about ${Math.round(garden)}% garden`);
    if (!said.length) throw new Wrong('Say what should be different from the plan.');
    const attempt = (more: PlanPatch) => tryPlan({ ...patch, ...more }, { prices, ...(roadM !== undefined && { roadM }) });
    const made = attempt({});
    if (!made) throw new Wrong('Nothing can be worked out with that.');
    const names = designNames(made.designs, made.input.openPct);
    /** One design, with the open land that gives it the wanted garden. Each design leaves a different share paved. */
    const tried = (id: DesignId) => {
      let r = made.designs[id];
      for (let tries = 0; garden !== undefined && tries < 3 && r?.ok; tries++) {
        const split = landSplit(r.design);
        if (Math.abs(garden - split.garden) < 3) break;
        r = attempt({ openPct: Math.min(OPEN_LIMITS[1], Math.max(0, Math.round(100 - split.built + garden - split.garden))) })?.designs[id] ?? null;
      }
      return r;
    };
    const typed = pricesFor(made.site, made.prices);
    return { say: `Tried ${said.join(', ')}`, tell: { tried: said, plan_not_changed: true, building_budget_in_this_try: made.input.floorCapM2 ? baht(made.input.floorCapM2 * typed.build) : 'no limit. If the user named a budget, try again with budget_million_baht', on_show_now: useStore.getState().shown, designs: DESIGN_IDS.map((id) => {
      const r = tried(id);
      if (!r?.ok) return { name: names[id], fits: false };
      const { design } = r;
      const sum = addUp(made.site, design, typed);
      const split = landSplit(design);
      return {
        name: names[id], floors: floorsIn(design), room_for: roomFor(design, made.input), all_floors: areaText(design.metrics.gfaM2), garden: `${split.garden}% of the land`,
        parking_spaces: design.metrics.carsProvided, to_build: bahtRange(...buildRange(sum)), all_with_land: baht(sum.total), covers_its_cost_at_per_m2: baht(sum.breakEven),
        ...(sum.profit !== null && { profit_at_your_price: baht(sum.profit) }), rules_broken: design.checks.filter((c) => c.status === 'fail').map((c) => RULE_NAMES[c.id]),
      };
    }) } };
  },

  async aim_for(g, stop) {
    if (!plan().site) throw new Wrong('One side of the land has to be a road first.');
    if ([g.floors, g.homes, g.garden_pct].every((v) => v === undefined) || (g.floors !== undefined && g.homes !== undefined)) throw new Wrong('Give floors or homes, garden_pct, or one of the first two with garden_pct.');
    const before = figures();
    if (g.garden_pct !== undefined) { // first, because the homes have to fit on what the garden leaves
      const step = await withGarden(runTool, within('garden_pct', g.garden_pct as number, OPEN_LIMITS), stop);
      if (!step) throw new Wrong('Nothing stands on this land now, so there is no garden to set.');
      if (step.bad || (g.floors === undefined && g.homes === undefined)) return step;
    }
    const { text, steps } = g.floors !== undefined ? await withJust(runTool, within('floors', g.floors as number, [1, 200]), 'floors', {}, stop) : await withJust(runTool, within('homes', g.homes as number, [1, 1e5]), 'homes', {}, stop);
    return { say: steps.at(-1)?.say ?? 'Nothing to change', tell: { result: text, asked_for: g, reached: figures(), ...changed(before) } };
  },

  set_road_width(g) {
    const { input } = plan();
    const width = within('width_m', g.width_m as number, ROAD_WIDTH_LIMITS);
    const wanted = (g.road as string).trim().toLowerCase();
    const edge = input.edges.find((e) => e.data.kind === 'road' && (e.data.road.name ?? '').toLowerCase() === wanted);
    if (edge?.data.kind !== 'road') throw new Wrong(`That road is not beside the plot. The roads are: ${roadsOf(input).map((r) => r.name || '(no name)').join(', ')}.`);
    const before = figures();
    changeRoad(edge.id, { rowWidthM: width, widthSource: g.measured ? 'user' : 'estimate' });
    return { say: `${edge.data.road.name ?? 'The road'} set to ${width} m`, tell: changed(before) };
  },

  async try_options(_, stop) {
    const { input, site } = plan();
    const { shown, prices } = useStore.getState();
    const now = useStore.getState().designs[shown];
    const turns: object[] = [];
    await whatIf(input, shown, stop, ({ name, design, sum }) => turns.push({ name, ...(design && sum
      ? { floors: floorsIn(design), room_for: roomFor(design, input), all_floors: areaText(design.metrics.gfaM2), to_build: bahtRange(...buildRange(sum)), covers_its_cost_at_per_m2: baht(sum.breakEven) } : { fits: false }) }));
    const more = (await findIdeas(input, shown, stop)).slice(0, 5).map(({ land: piece, road, before, after }) => ({
      change: piece ? `add ${pieceName(piece)}, ${areaText(piece.areaM2)}` : `${road!.name ?? 'the side road'} is really ${road!.widthM} m wide`, ...(piece && { id: piece.id }),
      gives: gain(before, after, input), // the land is bought at the same price as the rest
      ...(site && { covers_its_cost_at_per_m2: baht(addUp({ ...site, landM2: after.metrics.landM2 }, after, pricesFor(site, prices)).breakEven) }),
    }));
    return { say: 'Tried other uses, road widths and land next door', tell: { plan_as_it_is: { use: USE_WORDS[input.use], ...figures(), ...(site && now?.ok && { covers_its_cost_at_per_m2: baht(addUp(site, now.design, pricesFor(site, prices)).breakEven) }) }, other_choices: turns, would_give_more: more } };
  },

  list_neighbours() {
    const { input } = plan();
    const list = besides(input);
    return { say: 'Looked at the land next door', tell: list.map((p) => ({ id: p.id, name: pieceName(p), size: areaText(p.areaM2), now: pieceFacts(p), ...(p.kind === 'protected' && { off_limits: p.why ? NO_GO[p.why] : true }) })) };
  },

  change_land(g) {
    const { input } = plan();
    const piece = land.get(g.id as string);
    if (!piece) throw new Wrong('There is no land with that id. Use list_neighbours.');
    const [adding, name] = [g.action === 'add', pieceName(piece)];
    if (adding && piece.kind === 'protected') throw new Wrong(`${name} is off limits. ${pieceFacts(piece)}`);
    if (adding === !!input.pieces?.includes(piece.id)) throw new Wrong(adding ? 'It is in the plan already.' : 'It is not in the plan.');
    if (!adding && input.pieces!.length < 2) throw new Wrong('That is all the land in the plan.');
    const before = figures();
    if (adding) addPiece(piece.id); else dropPiece(piece.id);
    if (useStore.getState().input === input) throw new Wrong(refusal() ?? 'That land cannot be joined.');
    return { say: `${adding ? 'Added' : 'Removed'} ${name}`, tell: { ...(refusal() && { note: refusal() }), ...changed(before) } };
  },

  async find_plots(g, stop) {
    const { found, close, many, place } = await findPlots({ use: g.use as UseType, rooms: g.min_homes as number, minM2: g.min_land_m2 as number, maxM2: g.max_land_m2 as number, near: g.near as string }, stop);
    const plots = found.length ? found : close;
    return {
      say: many ? `Found ${many} ${many === 1 ? 'piece' : 'pieces'} of land` : 'Found nothing big enough', plots,
      tell: { how_many_fit: many, ...(g.near !== undefined && { near: place ?? 'no such place on this map, so the whole area was searched' }), [found.length ? 'smallest_that_fit' : 'closest']: plots.map(({ id, name, text }) => ({ id, name, text })), note: 'The land only looks empty. Nobody says it is for sale.' },
    };
  },

  open_plot(g) {
    const piece = land.get(g.id as string);
    if (!piece || piece.kind === 'protected') throw new Wrong('That is not a piece of land a plan can start with. Use find_plots.');
    startWith(piece.id);
    if (!useStore.getState().input?.pieces?.includes(piece.id)) throw new Wrong(refusal() ?? 'That land cannot be used.');
    return { say: `Opened ${pieceName(piece)}`, tell: planNow() };
  },

  read_rule(g) {
    const { site } = plan();
    const { designs, shown } = useStore.getState();
    const r = designs[shown];
    const check = r?.ok ? r.design.checks.find((c) => c.id === g.rule) : undefined;
    if (!site || !r?.ok || !check) throw new Wrong('That is not a rule in this plan. Use an id from its list of rules.');
    const { plain, thai } = lawOf(check, site, r.design);
    return { say: `Read the rule: ${RULE_NAMES[check.id].toLowerCase()}`, tell: { rule: RULE_NAMES[check.id], in_plain_words: plain, thai_text_shortened: thai ?? 'not saved here', this_design: { height_m_of_the_whole_building: Math.round(Math.max(...r.design.buildings.map((b) => b.topM))), status: STATUS_NAMES[check.status], measured: checkText(check), note: check.note ?? null } } };
  },

  set_side(g) {
    const { input } = plan();
    const edge = input.edges[(g.side as number) - 1];
    const before = figures();
    if (!edge) throw new Wrong(`There is no side ${g.side as number}. The plot has ${input.edges.length} sides.`);
    const said: string[] = [];
    if (SIDES.includes(g.is as 'road')) { changeEdge(edge.id, g.is as 'road'); said.push({ road: 'is a road', openings: 'is a neighbour, with windows in our wall', blank: 'is a neighbour, with no windows in our wall' }[g.is as 'road']); }
    if (g.decides_height) {
      if (useStore.getState().input!.edges.find((e) => e.id === edge.id)?.data.kind !== 'road') throw new Wrong('That side is not a road.');
      chooseGoverning(edge.id);
      said.push('decides the height');
    }
    if (!said.length) throw new Wrong('Say what the side should be.');
    return { say: `Side ${g.side as number} ${said.join(' and ')}`, tell: changed(before) };
  },

  async show(g, stop) {
    plan();
    const said: string[] = [];
    let found: object | null = null;
    const view = { ...(g.evening !== undefined && { evening: g.evening as boolean }), ...(g.legal_limit !== undefined && { envelope: g.legal_limit as boolean }), ...(g.city !== undefined && { context: g.city as boolean }), ...(g.full_colour !== undefined && { colour: g.full_colour as boolean }), ...(g.sizes !== undefined && { sizes: g.sizes as boolean }) };
    if (g.full_view !== undefined) { setBare(g.full_view as boolean); said.push(g.full_view ? 'full view' : 'panels'); }
    if (VIEWS.includes(g.view as Look)) { look(g.view as Look); said.push({ '3d': 'the 3D view', above: 'the view from above', street: 'the view from the street', area: 'the whole area' }[g.view as Look]); }
    const now = useStore.getState().view;
    for (const key of Object.keys(view) as (keyof typeof view)[]) if (view[key] === now[key]) delete view[key]; // nothing to say about what is so already
    if (Object.keys(view).length) {
      if (view.evening) setSun(null); // the two lights do not go together
      setView(view);
      said.push(...Object.entries(view).map(([key, on]) => (key === 'evening' ? on ? 'evening light' : 'daylight' : key === 'colour' ? on ? 'the city in full colour' : 'a pale city' : `${on ? '' : 'no '}${{ envelope: 'legal limit', context: 'city', sizes: 'sizes' }[key]!}`)));
    }
    if (g.sun_off) { setSun(null); said.push('no shade'); }
    if (g.sun_hour !== undefined || SEASONS.includes(g.sun_season as Season)) {
      const now = useStore.getState().sun;
      const hour = g.sun_hour === undefined ? now?.hour ?? 15 : within('sun_hour', g.sun_hour as number, SUN_HOURS);
      const season = SEASONS.includes(g.sun_season as Season) ? (g.sun_season as Season) : now?.season ?? 'dec';
      setSun({ season, hour });
      said.push(`the shade in ${MONTHS[season]} at ${clock(hour)}`);
      found = await sunLoss(season, stop);
    }
    if (WINDOWS.includes(g.window as 'compare_designs')) { setPopup(g.window === 'compare_designs' ? 'compare' : 'heights'); said.push(g.window === 'compare_designs' ? 'the designs side by side' : 'the heights around it'); }
    if (g.turning !== undefined) { spin(g.turning as boolean); said.push(g.turning ? 'it from all sides' : 'it standing still'); }
    if (PAGES.includes(g.page as 'sum')) { if (g.page === 'land') openLand(); else openPage(g.page as 'sum'); said.push({ sum: 'the summary', rules: 'every rule', numbers: 'all the numbers', money: 'the prices', land: 'your land' }[g.page as 'sum']); }
    if (g.rule !== undefined) {
      const { designs, shown, rule } = useStore.getState();
      const r = designs[shown];
      const check = r?.ok ? r.design.checks.find((c) => c.id === g.rule) : undefined;
      if (!check) throw new Wrong('That is not a rule in this plan.');
      if (rule !== check.id) showRule(check.id);
      said.push(RULE_NAMES[check.id].toLowerCase());
    }
    if (!said.length) throw new Wrong('Say what to show.');
    return { say: `Showing ${said.join(', ')}`, tell: found ?? 'Done.' };
  },

  async make_file(g) {
    plan();
    const { designs, shown } = useStore.getState();
    const file = g.file as (typeof FILES)[number];
    if (file === 'link') {
      try { await navigator.clipboard.writeText(location.href); } catch { return { say: 'The link is in the address bar', tell: 'The browser did not let the app copy it. The address in the address bar is the link.' }; }
      return { say: 'Copied the link', tell: 'Copied. Whoever opens it sees this plan.' };
    }
    if (file !== 'picture' && !designs[shown]?.ok) throw new Wrong('No design fits yet, so there is nothing to put in a file.');
    if (file === 'report') useStore.setState({ report: { image: await takePicture(), date: today() } });
    else await { spreadsheet: saveSheet, model_3d: saveModel, picture: savePicture }[file]();
    return { say: { report: 'Opened the report to print', spreadsheet: 'Saved the spreadsheet', model_3d: 'Saved the 3D model', picture: 'Saved the picture' }[file], tell: 'Done. Files go to the downloads of the browser.' };
  },

  go_to(g) {
    const place = g.place as (typeof PLACES)[number];
    if (place === 'edit_shape') { plan(); setDrawer(null); look('above'); setShaping(true); }
    else ({ choose_land: browse, draw_plot: startDrawing, example: () => startWith(EXAMPLE_ID), tour: startTour })[place]();
    return { say: { choose_land: 'Back to the land', draw_plot: 'Ready to draw', edit_shape: 'The corners can be moved now', example: 'Opened the example', tour: 'Started the tour' }[place], tell: place === 'draw_plot' ? 'The user can now click the corners on the map.' : place === 'edit_shape' ? 'The user can now drag the corners.' : planNow() };
  },

  undo() {
    plan();
    if (!useStore.getState().past.length) throw new Wrong('There is nothing to undo.');
    undo();
    return { say: 'Undid the last change', tell: planNow() };
  },
};

export async function runTool(name: string, input: unknown, stop: AbortSignal): Promise<Outcome> {
  try {
    return await DOERS[name]?.(checked(name, input), stop) ?? { say: 'That did not work', tell: `There is no tool called ${name}.`, bad: true };
  } catch (e) {
    if (!(e instanceof Wrong)) console.error(e);
    return { say: e instanceof Wrong ? e.message : 'That did not work', tell: e instanceof Wrong ? e.message : 'The app could not do that.', bad: true };
  }
}
