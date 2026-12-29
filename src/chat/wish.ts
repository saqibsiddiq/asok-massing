// Reads what somebody wants changed out of a plain sentence, so the box works without Claude too. No page and no plan needed.
import type { UseType } from '../rules/types.ts';
import { moneyIn } from './moneyIn.ts';

/** Fields of the change_plan tool, plus wishes that only mean something next to the plan on screen. */
export interface Wish {
  plan: Record<string, string | number>;
  garden?: number | 'more' | 'less';
  size?: 'bigger' | 'smaller';
  floors?: number;
  homes?: number; // or hotel rooms
  cheaper?: true;
  taller?: boolean; // false for lower
  roadM?: number;
  land?: 'add' | 'remove';
  show?: Record<string, string | number | boolean>;
}

export const USE_ASKED: readonly [RegExp, UseType][] = [
  [/\b(shops? (and|with|\+|under|below) (the )?homes?|homes? (and|with|above|over|\+) (the )?shops?|mixed( use)?)\b/, 'mixed'], [/\bhotels?\b/, 'hotel'], [/\b(offices?|workspace)\b(?<!district office)/, 'office'],
  [/\b(shops?|retail|mall|stores?)\b/, 'retail'], [/\b(homes?|condos?|condominiums?|flats?|apartments?|houses|housing|residential)\b/, 'condo'],
];
export const kindIn = (t: string): UseType | undefined => USE_ASKED.find(([words]) => words.test(t))?.[1];

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20 };
const N = String.raw`(\d+|${Object.keys(WORDS).join('|')})`;
const numberOf = (word: string) => WORDS[word] ?? Number(word);
const metric = /(\d+(?:\.\d+)?)\s*(?:m2|m²|sq\.? ?m|sqm|square met)/;

/** Small letters, no curly quotes. */
export const plainOf = (text: string) => text.toLowerCase().replace(/[’']/g, '').replace(/\s+/g, ' ').trim();
/** A question about how things are, rather than a wish. */
export const isQuestion = (t: string) => /^(what|whats|why|how|is|are|does|do|which|who|whos|when|where|will|explain|tell me)\b/.test(t) && !/^(what if|what about|how about)\b/.test(t);

function showIn(t: string): Wish['show'] {
  if (/\b(sun|shade|shadows?|sunlight)\b/.test(t)) {
    const at = /\b(\d{1,2})(?::\d\d)?\s*(am|pm|oclock)?\b/.exec(t);
    const hour = !at ? (/\bnoon|midday\b/.test(t) ? 12 : /\bmorning\b/.test(t) ? 9 : 15) : at[2] === 'pm' && Number(at[1]) < 12 ? Number(at[1]) + 12 : Number(at[1]);
    const season = /\bjune|summer\b/.test(t) ? 'jun' : /\bmarch\b/.test(t) ? 'mar' : null;
    if (/\b(hide|no|off|stop)\b/.test(t)) return { sun_off: true };
    return { sun_hour: Math.min(17, Math.max(8, hour)), ...(season && { sun_season: season }) };
  }
  if (/\bfull ?(view|screen)\b|\bhide (all |the |every )*(panels?|menus?|everything)\b/.test(t)) return { full_view: true };
  if (/\b(show|bring back) (the )?(panels?|menus?)\b/.test(t)) return { full_view: false };
  if (/\bcompare\b.*\b(heights?|neighbou?rs|buildings)\b/.test(t)) return { window: 'compare_heights' };
  if (/^(show |open |see )?(me )?compare (the |all )?(three )?designs$|\bside by side\b/.test(t)) return { window: 'compare_designs' };
  if (/^(show |turn on )?(the )?(evening|night|sunset)( light)?$/.test(t)) return { evening: true };
  if (/^(show |back to )?(the )?day(light|time)$/.test(t)) return { evening: false };
  if (/\b(turn|spin|rotate|go) (it |the building )?(a?round|slowly)\b/.test(t)) return { turning: true };
  const off = /\b(hide|off|without|remove)\b/.test(t);
  if (off || /\b(show|on)\b/.test(t)) {
    if (/\b(legal limit|blue shape|limit shape)\b/.test(t)) return { legal_limit: !off };
    if (/\b(full|real)[- ]colou?r\b/.test(t)) return { full_colour: !off };
    if (/\b(the city|other buildings|buildings around)\b/.test(t)) return { city: !off };
    if (/\b(sizes|measurements|dimensions)\b/.test(t)) return { sizes: !off };
  }
  if (!/\b(show|see|look|looks|view|open|go to|take me|zoom|walk)\b/.test(t) && !/^(3d|above|street)$/.test(t)) return undefined;
  if (/\b(street|walk|eye level|ground level|pavement)\b/.test(t)) return { view: 'street' };
  if (/\b(above|the top|birds? ?eye|from the sky)\b/.test(t)) return { view: 'above' };
  if (/\b(whole area|neighbou?rhood|surroundings|zoom out|whole city)\b/.test(t)) return { view: 'area' };
  if (/\b(3d|normal view)\b/.test(t)) return { view: '3d' };
  if (/\brules?\b/.test(t)) return { page: 'rules' };
  if (/\b(prices?|money|costs?)\b/.test(t)) return { page: 'money' };
  if (/\b(numbers|figures|details)\b/.test(t)) return { page: 'numbers' };
  return /\b(my land|roads?|deed)\b/.test(t) ? { page: 'land' } : undefined;
}

/** The file somebody asks for, or null. */
export function fileIn(t: string): 'report' | 'spreadsheet' | 'model_3d' | 'picture' | 'link' | null {
  if (!/\b(make|save|get|give|download|export|print|copy|share|send)\b/.test(t)) return null;
  if (/\b(spreadsheet|excel|xlsx)\b/.test(t)) return 'spreadsheet';
  if (/\b(3d (model|file)|glb|model file)\b/.test(t)) return 'model_3d';
  if (/\b(picture|image|screenshot|photo)\b/.test(t)) return 'picture';
  if (/\blink\b/.test(t)) return 'link';
  return /\b(print|pdf|report)\b/.test(t) && !/\benvironment/.test(t) ? 'report' : null;
}

/** What a sentence asks to change, or null when it asks for nothing we know. `now` is the use in the plan. */
export function wishOf(text: string, now: UseType): Wish | null {
  const t = plainOf(text);
  const show = showIn(t);
  if (show) return { plan: {}, show };
  if (isQuestion(t) || /\b(dont|do not|never)\b/.test(t)) return null;
  const wish: Wish = { plan: {} };
  const { plan } = wish;
  const less = /\b(less|smaller|reduce|fewer|lower)\b/.test(t);

  const road = /\b(road|street|soi|lane)\b/.test(t) && /(\d+(?:\.\d+)?)\s*(?:m|metres?|meters?)\b(?!²|2)/.exec(t);
  if (road) wish.roadM = Number(road[1]);

  const shops = new RegExp(String.raw`\b${N} (?:floors?|stor(?:e?y|e?ys|ies)) of shops?\b|\b${N} shop floors?\b`).exec(t);
  if (shops) { plan.shop_floors = numberOf(shops[1] ?? shops[2]); if (now !== 'mixed') plan.use = 'mixed'; }
  const floors = !shops && new RegExp(String.raw`\b${N}[ -](?:floors?|stor(?:e?y|e?ys|ies))\b`).exec(t);
  if (floors) wish.floors = numberOf(floors[1]);

  const homes = /\b(\d[\d,]*) (homes?|condos?|flats?|apartments?|units?|rooms?)\b/.exec(t);
  if (homes) wish.homes = Number(homes[1].replace(/,/g, ''));

  const selling = /\b(sell|sells|selling|sale|sold)\b/.test(t);
  const price = selling && /(\d[\d,]*(?:\.\d+)?)\s*(k|thousand)?/.exec(t);
  if (price) plan.sale_price_per_m2 = Number(price[1].replace(/,/g, '')) * (price[2] ? 1000 : 1);

  const size = !selling && metric.exec(t);
  if (size) plan[/\brooms?\b/.test(t) || (now === 'hotel' && !/\b(home|flat|condo|apartment)/.test(t)) ? 'room_m2' : 'home_m2'] = Number(size[1]);
  else if (/\b(bigger|larger|smaller) (homes?|flats?|condos?|apartments?|units?|rooms?)\b/.test(t)) wish.size = less ? 'smaller' : 'bigger';

  if (/\b(gardens?|greenery|green|trees|open (land|space)|park)\b/.test(t)) {
    const share = /(\d+)\s*(?:%|percent|per cent)/.exec(t);
    wish.garden = share ? Number(share[1]) : /\bhalf\b/.test(t) ? 50 : /\b(no|without)\b/.test(t) ? 0 : less ? 'less' : 'more';
  }

  const budget = !road && !selling && !size ? moneyIn(t) : undefined;
  if (budget !== undefined) plan.budget_million_baht = budget;
  else if (/\b(no|any|without a?|remove the) ?(budget|spending|money)? ?limit\b|\bunlimited\b/.test(t)) plan.budget_million_baht = 0;
  else if (/\b(cheaper|lower budget|less money|spend less|smaller building|building smaller)\b/.test(t)) wish.cheaper = true;

  const finish = /\b(luxury|luxurious|fancy)\b/.test(t) ? 'luxury' : /\b(simple|basic) (finish|quality|building)\b/.test(t) ? 'simple' : /\bgood (finish|quality)\b/.test(t) ? 'good' : null;
  if (finish) plan.finish = finish;

  const land = /\b(land|plot|neighbou?r|next door)\b/.test(t) && /\b(add|buy|join|include|remove|drop|take out)\b/.exec(t);
  if (land) wish.land = /remove|drop|take/.test(land[1]) ? 'remove' : 'add';

  if (/\b(tall )?tower\b/.test(t)) plan.design = 'A';
  else if (/\b(low[- ]?rise|low (building|block))\b/.test(t)) plan.design = 'B';
  else if (/\b(terraces?|stepped|steps)\b/.test(t)) plan.design = 'C';
  else if (/\b(taller|higher|bigger building|make it bigger)\b/.test(t)) wish.taller = true;
  else if (/\b(shorter|lower|not so (high|tall)|less (high|tall))\b/.test(t) && !wish.cheaper && wish.garden === undefined) wish.taller = false;

  const use = kindIn(t);
  if (use && use !== now && plan.use === undefined && wish.size === undefined && !(now === 'mixed' && (use === 'retail' || use === 'condo') && (shops || size))
    && (Object.keys(plan).length > 0 || Object.keys(wish).length > 1 || t.split(' ').length <= 4 || /\b(make|turn|change|switch|try|build|want|into|if|about|give|do|put|need|like)\b/.test(t))) plan.use = use;
  return Object.keys(plan).length || Object.keys(wish).length > 1 ? wish : null;
}

export type Topic = 'hello' | 'help' | 'thanks' | 'sure' | 'compare' | 'parking' | 'report' | 'height' | 'space' | 'setback' | 'neighbours' | 'fire' | 'garden' | 'zone' | 'roads' | 'owner' | 'floors' | 'homes' | 'cost' | 'land' | 'rules';
const TOPICS: readonly [RegExp, Topic][] = [
  [/^(hi|hello|hey|good (morning|evening|afternoon)|sawasdee)\b/, 'hello'],
  [/^(thanks?|thank you|great|cool|nice|ok|okay)\b/, 'thanks'],
  [/\b(what can (you|i|this)|how (do|does|can) (i|this|it) (use|work|start)|help|what is this( tool| app| site)?$|who are you)\b/, 'help'],
  [/\b(sure|accurate|accuracy|trust|guess(es|ed)?|source|sources|reliable|correct|real data)\b/, 'sure'],
  [/\b(best|better|compare|difference|versus|vs|which (one|design))\b/, 'compare'],
  [/\b(parking|cars?|park my)\b/, 'parking'],
  [/\b(environment(al)?|eia|report)\b/, 'report'],
  [/\b(own|owns|owner|for sale|available|buy)\b/, 'owner'],
  [/\b(zone|zoning|city plan)\b/, 'zone'],
  [/\b(fire)\b/, 'fire'],
  [/\b(set ?back|from the road|to the road)\b/, 'setback'],
  [/\b(how wide|road width|width of)\b/, 'roads'],
  [/\b(neighbou?rs?|next door|boundary|side)\b/, 'neighbours'],
  [/\b(gardens?|green|trees|open (land|space)|plant(ed|s)?)\b/, 'garden'],
  [/\b(how (high|tall)|height|metres high)\b/, 'height'],
  [/\b(far|floor (area|space)|floor ratio|times the land)\b/, 'space'],
  [/\b(how many (floors|storeys|stories|levels))\b/, 'floors'],
  [/\b(how many|how much room|capacity)\b/, 'homes'],
  [/\b(costs?|prices?|expensive|how much|budget|baht)\b/, 'cost'],
  [/\b(how (big|large)|size|area)\b/, 'land'],
  [/\b(rules?|legal|allowed|law|laws|permits?|permission|break|breaks|comply)\b/, 'rules'],
];
/** What a question is about, or null. */
export const topicOf = (text: string): Topic | null => { const t = plainOf(text); return TOPICS.find(([words]) => words.test(t))?.[1] ?? null; };
