// The questions people ask most, answered by the app's own sums. They cost nothing and work even when the chat is switched off.
import { outcome, shownDesign, withGarden, withJust } from './aim.ts';
import { areaText } from '../land/words.ts';
import { addUp, baht, bahtRange, buildRange, HOME_SALE, pricesFor, verdict } from '../money/money.ts';
import { lawOf } from '../rules/law.ts';
import type { RuleId } from '../rules/types.ts';
import { findIdeas, undo, useStore } from '../state/store.ts';
import { checkText, RULE_NAMES, STATUS_NAMES } from '../ui/checkText.ts';
import { optionsOf } from '../ui/compare.ts';
import { floorsIn, gain, heightText, landSplit, reportFor, roomFor, whyNotBigger } from '../ui/plainText.ts';
import { findPlots } from './find.ts';
import type { Wanted } from './find.ts';
import { roadsOf } from './plan.ts';
import { runTool } from './run.ts';
import type { Outcome } from './run.ts';
import { fileIn, isQuestion, plainOf, topicOf, kindIn, wishOf } from './wish.ts';
import type { Topic, Wish } from './wish.ts';

export interface Quick { text: string; steps: Outcome[] }
type Answer = (stop: AbortSignal) => Promise<Quick>;

export const ASKS = { higher: 'Why can’t I go higher?', money: 'Will it make money?', more: 'What would get me more?', hotel: 'Make it a hotel', homes: 'Make it homes', find: 'Find land for 50 homes' } as const;

/** What is worth asking now, best first. */
export function askable(): string[] {
  const { mode, input, site } = useStore.getState();
  if (mode !== 'edit' || !input || !site) return [ASKS.find, 'Find land for 200 homes', 'Find land for a hotel'];
  return [ASKS.higher, input.use === 'hotel' ? ASKS.homes : ASKS.hotel, ASKS.money, ASKS.find];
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
  return { text: [`This one is ${Math.round(tall)} m tall. ${whyNotBigger(design.stoppedBy, site)}`, runs ?? `The limit is ${most} everywhere on this land.`, more].filter(Boolean).join('\n\n'), steps: [] };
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
  return { text: ideas.map(({ land, road, before, after }) => `${land ? `Add ${areaText(land.areaM2)} next door` : `If ${road!.name ?? 'the side road'} is ${road!.widthM} m wide`}: ${gain(before, after, now.input)}`).join('\n'), steps: [] };
};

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

/** The answer to a question the app understands without Claude, or null. `sure` is for exact matches only. */
export function understand(text: string, sure: boolean): Answer | null {
  const t = plainOf(text);
  const exact = (Object.values(ASKS) as string[]).concat(askable()).includes(text);
  const editing = useStore.getState().mode === 'edit';
  const simple = editing && t.split(' ').length <= 7 && !isQuestion(t) && !/\b(and|then|but|with|make|change|if)\b/.test(t); // one thing to look at, so there is nothing to think about
  if (sure && !exact && !(simple && (wishOf(t, useStore.getState().input!.use)?.show || fileIn(t)))) return null;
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
