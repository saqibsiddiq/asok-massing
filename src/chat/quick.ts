// The questions people ask most, answered by the app's own sums. They cost nothing and work even when the chat is switched off.
import { outcome, shownDesign, withGarden, withJust } from './aim.ts';
import { aboutOf, AS_USE, ideasFor, worthAsking } from './ideas.ts';
import type { Act, Facts, Idea } from './ideas.ts';
import { DESIGN_IDS } from '../design/index.ts';
import { areaText } from '../land/words.ts';
import { addUp, baht, bahtRange, buildRange, HOME_SALE, pricesFor, verdict } from '../money/money.ts';
import { lawOf } from '../rules/law.ts';
import { roomsIn } from '../rules/limits.ts';
import type { RuleId } from '../rules/types.ts';
import { besides, findIdeas, tryPlan, undo, useStore } from '../state/store.ts';
import { checkText, RULE_NAMES, STATUS_NAMES } from '../ui/checkText.ts';
import { optionsOf } from '../ui/compare.ts';
import { areasOf, floorsIn, gain, heightText, homesIn, landSplit, reportFor, roomFor, whyNotBigger } from '../ui/plainText.ts';
import { findPlots, searchLand } from './find.ts';
import type { Wanted } from './find.ts';
import { roadsOf } from './plan.ts';
import { runTool } from './run.ts';
import type { Outcome } from './run.ts';
import { fileIn, isQuestion, plainOf, topicOf, kindIn, wishOf } from './wish.ts';
import type { Topic, Wish } from './wish.ts';

export interface Quick { text: string; steps: Outcome[]; then?: Idea[] } // `then` is what follows from just this answer
type Answer = (stop: AbortSignal) => Promise<Quick>;

/** What decides which questions are worth asking. Null while no plan is open. */
function facts(): Facts | null {
  const { mode, input, site, designs, shown, prices } = useStore.getState();
  if (mode !== 'edit' || !input || !site) return null;
  const fits = optionsOf(designs, input.openPct);
  const design = fits.find((o) => o.id === shown)?.design;
  const { road } = site.governing;
  const typed = pricesFor(site, prices);
  const sum = design && addUp(site, design, typed);
  const bad = sum ? verdict(sum, site.use, typed).bad : null;
  return {
    use: input.use, floors: design ? floorsIn(design) : 0, tallM: design ? Math.max(...design.buildings.map((b) => b.topM)) : 0, garden: design ? landSplit(design).garden : 0,
    askedGarden: input.openPct > 0, budget: !!input.floorCapM2, buildM: (sum?.build ?? 0) / 1e6, pays: bad === null ? null : !bad,
    fits: fits.filter((o) => o.id !== shown), shows: !!design, guess: road.widthSource === 'user' ? null : road.name ?? '',
    nextDoor: besides(input).some((p) => p.kind !== 'protected'), report: !!design && !!reportFor(design, input), toCheck: design?.checks.filter((c) => c.status === 'needs-verification').length ?? 0, simple: typed.quality === 'simple',
  };
}
/** How to answer the questions the app has proposed. */
const proposed = new Map<string, Idea>();
const propose = (list: readonly Idea[]): string[] => { for (const i of list) proposed.set(i.q, i); return list.map(({ q }) => q); };

/** What is worth asking now, best first. */
export function askable(asked: readonly string[] = [], changed = false, besides: readonly string[] = []): string[] {
  const { input } = useStore.getState();
  const last = asked.at(-1);
  const offered = besides.map((q) => proposed.get(q)?.about); // one button for each subject
  return propose(ideasFor(facts(), asked, last === undefined ? null : changed ? 'change' : proposed.get(last)?.about ?? aboutOf(last, input?.use ?? 'condo')).filter((i) => !offered.includes(i.about)));
}

/** What a change would add, in the middle of a sentence. */
const extra = (...of: Parameters<typeof gain>) => `${gain(...of).replaceAll('+', '')} more`;
const NONE = { text: 'Nothing fits on this land as it is, so there is no building to talk about yet. Try adding land next door.', steps: [] };

const higher: Answer = async (stop) => {
  const now = shownDesign();
  if (!now) return NONE;
  const { design, input, site, numbers } = now;
  const tall = Math.max(...design.buildings.map((b) => b.topM));
  const { runs, most } = heightText(tall, numbers);
  const [idea] = await findIdeas(input, useStore.getState().shown, stop);
  const more = idea && (idea.land ? `Adding ${areaText(idea.land.areaM2)} next door would give ${extra(idea.before, idea.after, input)}.` : `If ${idea.road!.name ?? 'the side road'} is really ${idea.road!.widthM} m wide, you would get ${extra(idea.before, idea.after, input)}.`);
  return { text: [`This one is ${Math.round(tall)} m tall. ${whyNotBigger(design.stoppedBy, site)}`, runs ?? `The limit is ${most} everywhere on this land.`, more].filter(Boolean).join('\n\n'), steps: [], ...(idea?.land && { then: [JOIN] }) };
};

const money: Answer = async () => {
  const now = shownDesign();
  if (!now) return NONE;
  const { design, site } = now;
  const prices = pricesFor(site, useStore.getState().prices);
  const sum = addUp(site, design, prices);
  const nearby = site.use === 'condo' && prices.sale === null ? ` Homes nearby are offered at ${bahtRange(...HOME_SALE)}.` : '';
  return { text: `${verdict(sum, site.use, prices).text} With the land it costs about ${baht(sum.total)}, so each square metre would have to sell at ${baht(sum.breakEven)}.${nearby}\n\nThese are rough price guesses. You can change them under Money.`, steps: [] };
};

const more: Answer = async (stop) => {
  const now = shownDesign();
  if (!now) return NONE;
  const ideas = (await findIdeas(now.input, useStore.getState().shown, stop)).slice(0, 3);
  if (!ideas.length) return { text: 'We tried the land next door and wider roads. None of them would get you a bigger building.', steps: [] };
  return { text: ideas.map(({ land, road, before, after }) => `- ${land ? `Add ${land.name ? `${land.name}, ` : ''}${areaText(land.areaM2)} next door` : `If ${road!.name ?? 'the side road'} is ${road!.widthM} m wide`}: ${gain(before, after, now.input)}`).join('\n') + (ideas.some((i) => i.land) ? '\n\nSomebody owns that land, so you would have to buy it first.' : ''), steps: [], ...(ideas.some((i) => i.land) && { then: [JOIN] }) };
};

/** What each square metre has to bring in, and what would lower that. */
const pay: Answer = async (stop) => {
  const now = shownDesign();
  if (!now) return NONE;
  const { design, input, site } = now;
  const { prices, designs, shown } = useStore.getState();
  const typed = pricesFor(site, prices);
  const sum = addUp(site, design, typed);
  const most = typed.sale ?? (site.use === 'condo' ? HOME_SALE[1] : null);
  if (most === null) return money(stop);
  const ways: { what: string; costs: number; idea?: Idea }[] = optionsOf(designs, input.openPct).filter((o) => o.id !== shown)
    .map((o) => ({ what: `The ${o.name.toLowerCase()} instead`, costs: addUp(site, o.design, typed).breakEven, idea: { q: `Show the ${o.name.toLowerCase()}`, about: 'designs', act: { do: 'set', given: { design: o.id } } } }));
  const attempt = (what: string, idea: Idea, ...of: Parameters<typeof tryPlan>) => {
    const made = tryPlan(...of);
    const r = made?.designs[shown];
    if (made && r?.ok) ways.push({ what, idea, costs: addUp(made.site, r.design, pricesFor(made.site, made.prices)).breakEven });
  };
  if (typed.quality !== 'simple') attempt('A simple finish', SIMPLE, {}, { prices: { quality: 'simple' } });
  if (input.floorCapM2) attempt('No budget limit', { q: 'Take the budget limit off', about: 'budget', act: { do: 'set', given: { budget_million_baht: 0 } } }, { budget: 0 });
  if (input.openPct) attempt('No extra garden', { q: 'Take the extra garden off', about: 'garden', act: { do: 'set', given: { open_land_pct: 0 } } }, { openPct: 0 });
  const idea = (await findIdeas(input, shown, stop)).find((i) => i.land);
  if (idea) ways.push({ what: `${areaText(idea.land!.areaM2)} more land from next door`, costs: addUp({ ...site, landM2: idea.after.metrics.landM2 }, idea.after, typed).breakEven, idea: JOIN });
  const good = ways.filter((w) => w.costs < 0.99 * sum.breakEven).sort((a, b) => a.costs - b.costs).slice(0, 3);
  const best = good[0]?.costs ?? sum.breakEven;
  const against = typed.sale === null ? `Homes nearby are offered at ${bahtRange(...HOME_SALE)}.` : `Your price is ${baht(typed.sale)}.`;
  return {
    text: [
      `To pay for everything, each square metre sold has to bring in **${baht(sum.breakEven)}**. ${against}`,
      good.length ? `What would lower it:\n${good.map((w) => `- ${w.what}: **${baht(w.costs)}**`).join('\n')}` : 'We tried the other designs, a simple finish and the land next door. None of them lowers it.',
      `${best > most ? 'So nothing we tried is enough by itself.' : sum.breakEven > most ? 'The best of these comes within reach of that price.' : ''} The land alone is about ${baht(sum.land)} of the ${baht(sum.total)}. All prices are rough guesses, and you can change them under Money.`.trim(),
    ].join('\n\n'),
    steps: [], then: good.flatMap((w) => (w.idea ? [w.idea] : [])).slice(0, 1),
  };
};
const JOIN: Idea = { q: 'Add the best land next door', about: 'land', act: { do: 'join' } };
const SIMPLE: Idea = { q: 'Use a simple finish', about: 'finish', act: { do: 'set', given: { finish: 'simple' } } };

interface Tried { name: string; fits?: false; floors: number; room_for: string; garden: string; to_build: string; covers_its_cost_at_per_m2: string }
/** Works out another choice and sets it beside the plan. Nothing changes. */
const attempted = (given: Record<string, unknown>): Answer => async (stop) => {
  const now = shownDesign();
  if (!now) return NONE;
  const [as, was] = await Promise.all([given, {}].map((g) => runTool('what_if', Object.keys(g).length ? g : { budget_million_baht: now.input.floorCapM2 ? (now.input.floorCapM2 * pricesFor(now.site, useStore.getState().prices).build) / 1e6 : 0 }, stop)));
  if (as.bad || was.bad) return { text: String(as.bad ? as.tell : was.tell), steps: [] };
  const at = DESIGN_IDS.indexOf(useStore.getState().shown);
  const list = (as.tell as { designs: Tried[] }).designs;
  const then = list[at].fits === false ? list.find((d) => d.fits !== false) : list[at];
  const before = (was.tell as { designs: Tried[] }).designs[at];
  if (!then) return { text: 'Nothing would fit on this land like that. Your plan is unchanged.', steps: [] };
  if (JSON.stringify(then) === JSON.stringify(before)) return { text: `That would change nothing: still ${before.floors} floors and ${before.room_for}. ${whyNotBigger(now.design.stoppedBy, now.site)}`, steps: [] };
  const use = given.use as keyof typeof AS_USE | undefined;
  const q = use ? `Make it ${AS_USE[use]}` : given.garden_pct !== undefined ? `Make the garden ${parseInt(then.garden)}%` : given.finish ? SIMPLE.q
    : given.budget_million_baht ? `Set the budget to ฿${(given.budget_million_baht as number).toLocaleString('en-US')} million` : 'Take the budget limit off';
  const got = parseInt(then.garden);
  const moved = given.garden_pct !== undefined && Math.abs(got - (given.garden_pct as number)) >= 3;
  const same = then.floors === before.floors && then.room_for === before.room_for;
  const line = (what: string, of: 'garden' | 'to_build' | 'covers_its_cost_at_per_m2') => (then[of] === before[of] ? [] : [`- ${what} ${then[of].replace(' of the land', '')}, now ${before[of].replace(' of the land', '')}`]);
  return {
    text: [
      `${then === list[at] ? '' : `This design would not fit, but the ${then.name.toLowerCase()} would. `}${same ? `The size stays the same: ${then.floors} floors and ${then.room_for}.` : `It would have **${then.floors} floors** and ${then.room_for}. Your plan now has ${before.floors} floors and ${before.room_for}.`}`,
      [...line('Garden:', 'garden'), ...line('To build:', 'to_build'), ...line('Each m² sold has to bring in', 'covers_its_cost_at_per_m2')].join('\n'),
      `${moved ? `${got}% is the closest this land gets to ${given.garden_pct as number}% garden. ` : ''}Nothing has changed yet, and the prices are rough.`,
    ].join('\n\n'),
    steps: [], then: [{ q, about: 'change', act: { do: 'set', given: { ...given, ...(given.garden_pct !== undefined && { garden_pct: got }), ...(then !== list[at] && { design: DESIGN_IDS[list.indexOf(then)] }) } } }],
  };
};

/** What a wrong guess of the road width would do, both ways. */
const roadWrong: Answer = async () => {
  const now = shownDesign();
  if (!now) return NONE;
  const { road } = now.site.governing;
  const { shown } = useStore.getState();
  const name = road.name ?? 'The road';
  const lines = [-2, 2].flatMap((by) => {
    const roadM = road.rowWidthM + by;
    if (roadM < 1) return [];
    const r = tryPlan({}, { roadM })?.designs[shown];
    return [`- ${roadM} m: ${r?.ok ? `${floorsIn(r.design)} floors, ${roomFor(r.design, now.input)}` : 'this design would not fit'}`];
  });
  return { text: `We guessed ${road.rowWidthM} m for ${name}, which gives ${floorsIn(now.design)} floors and ${roomFor(now.design, now.input)}. If it is really:\n${lines.join('\n')}\n\nMeasure from the plots on one side to the plots on the other, then type it in, like “the road is ${road.rowWidthM + 2} m wide”.`, steps: [] };
};

const sunTaken: Answer = async (stop) => {
  if (!shownDesign()) return NONE;
  const step = await runTool('show', { sun_hour: 15, sun_season: 'dec' }, stop);
  const t = step.tell as { neighbours_that_lose_sun_over_the_whole_day?: number; note?: string; most_affected_over_the_day?: { name: string; away: string; hours_of_sun_a_day: { today: number; with_this_building: number } }[] };
  const many = t.neighbours_that_lose_sun_over_the_whole_day;
  const [worst] = t.most_affected_over_the_day ?? [];
  return { text: step.bad ? String(step.tell) : many === undefined ? t.note ?? 'The shade is on the map.' : !many ? 'On a December day no neighbour loses a noticeable amount of sun. The map shows the shade at 3 pm.'
    : `On a December day **${many} ${many === 1 ? 'neighbour loses' : 'neighbours lose'} sun**.${worst ? ` The most: ${worst.name}, ${worst.away}, from ${worst.hours_of_sun_a_day.today} to ${worst.hours_of_sun_a_day.with_this_building} hours a day.` : ''}\n\nThe map shows the shade at 3 pm. The heights of many buildings around are estimates.`, steps: step.bad ? [] : [step] };
};

/** The empty pieces with room for the most homes. */
const biggest: Answer = async (stop) => {
  const { enough } = await searchLand({ use: 'condo' }, stop);
  const plots = enough.sort((a, b) => b.rooms - a.rooms).slice(0, 3);
  return { text: plots.length ? `These hold the most homes, out of ${enough.length} pieces that look empty and could be built on. Nobody says they are for sale.` : 'We found no empty land that can be built on.', steps: plots.length ? [{ say: `Compared ${enough.length} pieces of land`, tell: null, plots }] : [] };
};

/** Answers a question the app proposed itself. */
function answerTo(act: Act): Answer {
  switch (act.do) {
    case 'try': return attempted(act.given);
    case 'set': return async (stop) => { const step = await runTool('change_plan', act.given, stop); return { text: step.bad ? String(step.tell) : outcome(), steps: step.bad ? [] : [step] }; };
    case 'topic': return told(act.topic);
    case 'find': return find(act);
    case 'join': return grant({ plan: {}, land: 'add' });
    case 'street': return grant({ plan: {}, show: { view: 'street' } });
    default: return { pay, higher, more, road: roadWrong, sun: sunTaken, biggest }[act.do];
  }
}

const grant = (wish: Wish): Answer => async (stop) => {
  const { input, site } = useStore.getState();
  if (wish.show) {
    const step = await runTool('show', wish.show, stop);
    return { text: step.bad ? String(step.tell) : `${step.say}.`, steps: [] };
  }
  const steps: Outcome[] = [];
  const problems: string[] = [];
  const run = async (name: string, given: Record<string, unknown>) => { const step = await runTool(name, given, stop); if (step.bad) problems.push(String(step.tell)); else steps.push(step); };
  if (wish.roadM !== undefined) {
    const name = site?.governing.road.name ?? roadsOf(input!)[0]?.name ?? '';
    await run('set_road_width', { road: name, width_m: wish.roadM, measured: false });
  }
  if (wish.land) {
    if (wish.land === 'add') {
      const idea = (await findIdeas(useStore.getState().input!, useStore.getState().shown, stop)).find((i) => i.land);
      if (idea) await run('change_land', { action: 'add', id: idea.land!.id }); else problems.push('No land next door would make the building bigger.');
    } else await run('change_land', { action: 'remove', id: input!.pieces?.at(-1) ?? '' });
  }
  const plan: Record<string, unknown> = { ...wish.plan };
  if (wish.size) { const [key, now] = input!.use === 'hotel' ? ['room_m2', input!.roomM2] : ['home_m2', input!.condoUnitM2]; plan[key] = Math.round(Number(now) * (wish.size === 'bigger' ? 1.3 : 0.77)); }
  if (wish.taller !== undefined && useStore.getState().designs.B?.ok) {
    const { shown } = useStore.getState();
    if (wish.taller && shown === 'A') return higher(stop);
    plan.design = wish.taller ? 'A' : 'B';
  }
  if (wish.floors !== undefined) return withJust(runTool, wish.floors, 'floors', plan, stop);
  if (wish.homes !== undefined) return withJust(runTool, wish.homes, 'homes', plan, stop);
  if (wish.cheaper) { const now = shownDesign(); if (now) plan.budget_million_baht = Math.round((0.75 * now.design.metrics.gfaM2 * pricesFor(now.site, useStore.getState().prices).build) / 1e6); }
  if (Object.keys(plan).length) await run('change_plan', plan);
  let garden = '';
  if (wish.garden !== undefined) {
    const now = shownDesign();
    const had = now ? landSplit(now.design).garden : 0;
    const wanted = wish.garden === 'more' ? had + 15 : wish.garden === 'less' ? Math.max(0, had - 10) : wish.garden;
    const step = await withGarden(runTool, wanted, stop);
    if (step?.bad) problems.push(String(step.tell)); else if (step) steps.push(step);
    const then = shownDesign();
    if (then) {
      const { built, garden: got, other } = landSplit(then.design);
      garden = `${Math.abs(got - wanted) < 3 ? '' : got > wanted ? 'The law asks for more garden than that. ' : 'That is the most garden that fits. '}The land is ${built}% building, ${got}% garden and ${other}% paved.`;
    }
  }
  const change = steps.length > 0;
  if (change && Object.keys(plan).length === 1 && plan.sale_price_per_m2 !== undefined) return { ...(await money(stop)), steps };
  return { text: [problems.join(' '), change && outcome(), change && wish.land === 'add' && 'Somebody owns that land, so you would have to buy it first.', garden, wish.roadM !== undefined && change && 'The road width is still marked as a guess. Measure it before you count on this.'].filter(Boolean).join('\n\n'), steps };
};

/** What the law says on one rule, and how this design meets it. */
const ruled = (id: RuleId): string => {
  const now = shownDesign();
  const check = now?.design.checks.find((c) => c.id === id);
  if (!now || !check) return '';
  const measured = checkText(check);
  return `${lawOf(check, now.site, now.design).plain}\n\nThis design: ${STATUS_NAMES[check.status].toLowerCase()}${measured ? `. ${measured}` : ''}.`;
};

const CAN = 'Tell me what to change, like “make it a hotel with 30% garden”, “10 floors” or “under 500 million”. Or ask about the height, the rules, parking, the cost, or land for more homes.';
const BY_TOPIC: Record<Topic, () => string> = {
  hello: () => `Hello. ${CAN}`,
  thanks: () => 'You are welcome. Anything else to change?',
  help: () => `This shows how big a building the law allows on a piece of land near Asok. ${CAN}`,
  sure: () => 'The streets and buildings come from OpenStreetMap, and the rules from the Bangkok plan and the national building laws. Road widths, plot outlines and all prices are our guesses. Ask the district office before you spend money.',
  compare: () => {
    const { designs, input, site, prices } = useStore.getState();
    if (!input || !site) return '';
    const list = optionsOf(designs, input.openPct);
    const most = [...list].sort((a, b) => b.design.metrics.gfaM2 - a.design.metrics.gfaM2)[0];
    return `${list.map(({ name, design }) => `${name}: ${floorsIn(design)} floors, ${roomFor(design, input)}, ${bahtRange(...buildRange(addUp(site, design, pricesFor(site, prices))))} to build`).join('\n')}\n\nThe ${most.name.toLowerCase()} holds the most. The cheapest to build: ${[...list].sort((a, b) => a.design.metrics.gfaM2 - b.design.metrics.gfaM2)[0].name.toLowerCase()}.`;
  },
  parking: () => { const { metrics: m } = shownDesign()!.design; return `There are ${m.carsProvided} parking spaces, and the law asks for ${m.carsRequired}.\n\n${ruled('PARKING')}`; },
  report: () => { const { design, input } = shownDesign()!; const r = reportFor(design, input); return r ? (r.needed ? 'Yes, this design needs an environmental report. It has to be approved before you can build.' : 'It might need an environmental report. Ask the city.') : 'No, at this size it needs no environmental report.'; },
  height: () => { const { design, numbers } = shownDesign()!; const tall = Math.max(...design.buildings.map((b) => b.topM)); const { runs, most } = heightText(tall, numbers); return `It is ${Math.round(tall)} m tall, with ${floorsIn(design)} floors. ${runs ?? `The limit is ${most} everywhere on this land.`}`; },
  space: () => ruled('FAR'), setback: () => ruled('ROAD_SETBACK'), zone: () => ruled('ZONE'),
  neighbours: () => ruled(shownDesign()!.design.regime === 'high' ? 'MR33_PERIMETER' : 'SIDE_OPENINGS'),
  fire: () => ruled(shownDesign()!.design.regime === 'high' ? 'MR33_FIRE_ROAD' : 'SIDE_BLANK'),
  garden: () => { const { built, garden, other } = landSplit(shownDesign()!.design); return `The land is ${built}% building, ${garden}% garden and ${other}% paved.\n\n${ruled('PLANTED')}`; },
  roads: () => `${roadsOf(shownDesign()!.input).map((r) => `${r.name || 'The side road'}: ${r.width_m} m${r.guess ? ', our guess' : ''}`).join('\n')}\n\nThe width decides how high you can build. If you measured one, say “the road is 32 m wide”.`,
  owner: () => 'We do not know who owns this land, or whether it is for sale. The land office can look up the owner from the title deed.',
  floors: () => { const { design, input } = shownDesign()!; return `${floorsIn(design)} floors${design.buildings.length > 1 ? ` in each of ${design.buildings.length} buildings` : ''}, with room for ${roomFor(design, input)}.`; },
  homes: () => { const { design, input } = shownDesign()!; const text = roomFor(design, input); return `There is room for ${text}${/homes/.test(text) ? `, counted at ${input.condoUnitM2} m² each` : /rooms/.test(text) ? `, counted at ${input.roomM2} m² each` : ''}.`; },
  cost: () => { const { design, site } = shownDesign()!; const sum = addUp(site, design, pricesFor(site, useStore.getState().prices)); return `About ${bahtRange(...buildRange(sum))} to build, and ${baht(sum.total)} in all with the land. These are rough price guesses.`; },
  land: () => { const { numbers } = shownDesign()!; return `The land is ${areaText(numbers.landM2)}. The law lets you build on ${areaText(numbers.buildableM2)} of it.`; },
  rules: () => { const { checks } = shownDesign()!.design; const ask = checks.filter((c) => c.status === 'needs-verification'); return `On our numbers it breaks no rule.${ask.length ? ` Somebody still has to check ${ask.length}: ${ask.map((c) => RULE_NAMES[c.id].toLowerCase()).join(', ')}.` : ''}`; },
};
const ANYWHERE: readonly Topic[] = ['hello', 'thanks', 'help', 'sure', 'owner'];
const told = (topic: Topic): Answer => async () => (!ANYWHERE.includes(topic) && !shownDesign() ? NONE : { text: BY_TOPIC[topic](), steps: [] });

const find = (wanted: Wanted): Answer => async (stop) => {
  const { found, close, many, place } = await findPlots(wanted, stop);
  const rooms = wanted.use === 'hotel' ? 'rooms' : 'homes';
  const near = wanted.near && place ? ` near ${place}` : '';
  const steps: Outcome[] = [{ say: many ? `Found ${many} ${many === 1 ? 'piece' : 'pieces'} of land` : 'Found nothing big enough', tell: null, plots: found.length ? found : close }];
  const size = wanted.rooms ? ` could hold ${wanted.rooms} ${rooms} or more` : ' could hold a building like that';
  return { text: many ? `${many === 1 ? 'One piece' : `${many} pieces`} of land${near}${size}. ${many > 1 ? 'These are the closest in size.' : ''} They look empty, but nobody says they are for sale.`.replace('  ', ' ')
    : `No empty land${near}${size.replace(' could hold', ' holds')} by itself.${close.length ? ' These come closest.' : ''}`, steps };
};

const undone: Answer = async (stop) => {
  if (useStore.getState().mode !== 'edit' || !useStore.getState().past.length) return { text: 'There is nothing to undo.', steps: [] };
  undo();
  void stop;
  return { text: 'Done. The last change is gone.', steps: [] };
};

/** Whether this land can give what a wish asks for, so no button offers what cannot be. */
function possible({ homes, floors, garden }: Wish): boolean {
  const now = shownDesign();
  if (!now) return true;
  if (homes !== undefined || floors !== undefined) {
    const r = tryPlan({ budget: 0 })?.designs[useStore.getState().shown];
    if (!r?.ok) return false;
    const { residential = 0, hotel = 0 } = areasOf(r.design);
    if (floors !== undefined && floors > floorsIn(r.design)) return false;
    if (homes !== undefined && homes > (hotel ? roomsIn(hotel, now.input.roomM2) : residential ? homesIn(residential, now.input.condoUnitM2) : 0)) return false;
  }
  if (typeof garden === 'number') {
    const r = tryPlan({ openPct: 100 - landSplit(now.design).built + garden - landSplit(now.design).garden })?.designs[useStore.getState().shown];
    return !!r?.ok && Math.abs(landSplit(r.design).garden - garden) < 6;
  }
  return true;
}
/** Of what the AI proposes next, only what the app knows how to answer or this land can really give. Other languages pass, since the app reads only English. */
export function vetted(list: readonly string[], asked: readonly string[]): string[] {
  const { mode, input } = useStore.getState();
  const use = mode === 'edit' ? input?.use ?? null : null;
  const plain = (q: string) => plainOf(q).replace(/[?.!]/g, '');
  return worthAsking(list, asked, use).flatMap((q) => {
    const known = [...proposed.keys()].find((k) => plain(k) === plain(q));
    if (known) return [known];
    if (/[^\p{Script=Latin}\P{L}]/u.test(q)) return [q];
    const wish = use && wishOf(q, use);
    return wish && !wish.show && possible(wish) ? [q] : [];
  });
}
export { propose };

/** The answer to a question the app understands without Claude, or null. `sure` is for exact matches only. */
export function understand(text: string, sure: boolean): Answer | null {
  const t = plainOf(text);
  const ours = proposed.get(text);
  if (ours) return answerTo(ours.act);
  const editing = useStore.getState().mode === 'edit';
  const simple = editing && t.split(' ').length <= 7 && !isQuestion(t) && !/\b(and|then|but|with|make|change|if)\b/.test(t); // one thing to look at, so there is nothing to think about
  if (sure && !(simple && (wishOf(t, useStore.getState().input!.use)?.show || fileIn(t)))) return null;
  if (/^undo\b/.test(t)) return undone;
  const use = kindIn(t);
  if (/\b(find|search|look for|where)\b/.test(t) && /\b(land|plots?|site|place|where)\b/.test(t)) {
    const n = /(\d[\d,]*)\s*(?:homes?|condos?|flats?|apartments?|rooms?|units?)/.exec(t);
    const near = /\b(?:near|on|by|beside|close to)\s+([^?.!,]+)/.exec(t)?.[1];
    return find({ use: use ?? (/\brooms?\b/.test(t) ? 'hotel' : 'condo'), ...(n && { rooms: Number(n[1].replace(/,/g, '')) }), ...(near && { near }) });
  }
  const topic = topicOf(t);
  if (!editing) return topic && ANYWHERE.includes(topic) ? told(topic) : null;
  if (/\b(why|what stops)\b.*\b(high|higher|tall|taller|big|bigger|more|limit)/.test(t)) return higher;
  if (/\b(what|how)\b.*\b(more|bigger|higher|taller)\b/.test(t) && !/\bcosts? more\b/.test(t)) return more;
  if (/\b(add|buy|join|include)\b.*\b(school|temple|wat|mosque|church|shrine|university|hospital|embassy|government|police|road|street)\b/.test(t)) return async () => ({ text: 'That land is off limits, so nothing was added. Schools, temples, government land and roads cannot be bought for a building.', steps: [] });
  const file = isQuestion(t) ? null : fileIn(t);
  if (file) return async (stop) => { const step = await runTool('make_file', { file }, stop); return { text: step.bad ? String(step.tell) : `${step.say}.`, steps: [] }; };
  const wish = wishOf(t, useStore.getState().input!.use);
  if (wish) return grant(wish);
  if (/\b(make|earn|lose|worth)\b.*\b(money|profit)\b|\bprofit|\bpay off\b|\bsell (it )?(for|at)\b/.test(t)) return money;
  if (use && use !== useStore.getState().input!.use && isQuestion(t) && !/\bnear(by)?\b/.test(t)) return grant({ plan: { use } }); // the quickest way to know what a hotel would give is to look
  return topic ? told(topic) : null;
}
/** What to say when nothing was understood. */
export const LOST = `I did not understand that. ${CAN}`;
