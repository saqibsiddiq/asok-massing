// What is worth asking now. Each question comes from the plan on screen, and the app can answer every one of them by its own sums.
// No page and no store needed: it is given the facts and what was said before.
import type { UseType } from '../rules/types.ts';
import { topicOf, wishOf } from './wish.ts';
import type { Topic } from './wish.ts';

/** How the app answers a question it proposed itself. */
export type Act =
  | { do: 'try' | 'set'; given: Record<string, unknown> } // works something out and changes nothing, or changes it
  | { do: 'pay' | 'higher' | 'more' | 'road' | 'sun' | 'join' | 'street' | 'biggest' }
  | { do: 'topic'; topic: Topic } | { do: 'find'; use: UseType; rooms?: number; near?: string };
export interface Idea { q: string; about: About; act: Act }
export type About = 'pay' | 'higher' | 'land' | 'road' | 'designs' | 'use' | 'garden' | 'budget' | 'finish' | 'report' | 'check' | 'sun' | 'street' | 'sure' | 'find' | 'most' | 'change';

/** The plan, as far as it decides what is worth asking. */
export interface Facts {
  use: UseType; floors: number; tallM: number; garden: number; askedGarden: boolean; budget: boolean;
  buildM: number; // what it costs to build, in million baht
  pays: boolean | null; // null when no price is known
  fits: readonly { id: string; name: string }[]; // the designs that fit, besides the one on show
  shows: boolean; // whether the one on show fits
  guess: string | null; // the road that decides the height, while its width is our guess
  nextDoor: boolean; report: boolean; toCheck: number; simple: boolean;
}

export const AS_USE: Record<UseType, string> = { condo: 'homes', office: 'offices', retail: 'shops', mixed: 'shops with homes above', hotel: 'a hotel' };
const OTHER_USES: Record<UseType, readonly UseType[]> = { condo: ['hotel', 'mixed', 'office'], mixed: ['condo', 'hotel'], office: ['condo', 'hotel'], retail: ['mixed', 'condo'], hotel: ['condo', 'mixed'] };
const HIGH_M = 23; // from here the law calls it a high building, and its shade reaches far

/** A round sum clearly below what the building costs now. */
export const lessThan = (buildM: number): number => { const step = buildM >= 1000 ? 100 : 50; return Math.round((buildM * 0.6) / step) * step; };

type Scored = Idea & { score: number };
function forPlan(f: Facts): Scored[] {
  if (!f.shows) return [
    ...f.fits.map(({ id, name }, i): Scored => ({ q: `Show the ${name.toLowerCase()}`, about: 'designs', act: { do: 'set', given: { design: id } }, score: 90 - i })),
    { q: 'Find land for 50 homes', about: 'find', act: { do: 'find', use: 'condo', rooms: 50 }, score: 50 },
  ];
  const all: (Scored | false)[] = [
    { q: f.pays === null ? 'What would it have to sell for?' : f.pays ? 'What would make it pay better?' : 'What would make it pay?', about: 'pay', act: { do: 'pay' }, score: f.pays ? 50 : 90 },
    { q: f.floors > 12 ? `Why not higher than ${f.floors} floors?` : `Why only ${f.floors} ${f.floors === 1 ? 'floor' : 'floors'}?`, about: 'higher', act: { do: 'higher' }, score: 80 },
    f.nextDoor && { q: 'Which land next door would help most?', about: 'land', act: { do: 'more' }, score: 72 },
    f.guess !== null && { q: `What if ${f.guess || 'the road'} is not as wide?`, about: 'road', act: { do: 'road' }, score: 66 },
    f.fits.length > 0 && { q: 'Which design holds the most?', about: 'designs', act: { do: 'topic', topic: 'compare' }, score: 60 },
    ...OTHER_USES[f.use].map((use, i): Scored => ({ q: `What if it were ${AS_USE[use]}?`, about: 'use', act: { do: 'try', given: { use } }, score: 56 - i })),
    f.budget ? { q: 'What if I had no budget limit?', about: 'budget', act: { do: 'try', given: { budget_million_baht: 0 } }, score: 70 }
      : f.buildM >= 100 && { q: `What could I build for ฿${lessThan(f.buildM).toLocaleString('en-US')} million?`, about: 'budget', act: { do: 'try', given: { budget_million_baht: lessThan(f.buildM) } }, score: 48 },
    f.garden < 35 ? { q: `What would ${Math.round((f.garden + 20) / 10) * 10}% garden cost me?`, about: 'garden', act: { do: 'try', given: { garden_pct: Math.round((f.garden + 20) / 10) * 10 } }, score: 50 }
      : f.askedGarden && { q: 'How much more with less garden?', about: 'garden', act: { do: 'try', given: { garden_pct: f.garden - 20 } }, score: 62 },
    !f.simple && { q: 'What if the finish were simple?', about: 'finish', act: { do: 'try', given: { finish: 'simple' } }, score: 24 },
    f.report && { q: 'Do I need an environmental report?', about: 'report', act: { do: 'topic', topic: 'report' }, score: 44 },
    f.toCheck > 0 && { q: 'What do I still have to check?', about: 'check', act: { do: 'topic', topic: 'rules' }, score: 42 },
    { q: 'Whose sunlight would it take?', about: 'sun', act: { do: 'sun' }, score: f.tallM >= HIGH_M ? 46 : 30 },
    { q: 'Show it from the street', about: 'street', act: { do: 'street' }, score: 22 },
    { q: 'How sure are these numbers?', about: 'sure', act: { do: 'topic', topic: 'sure' }, score: 28 },
  ];
  return all.filter((i) => i !== false);
}
const FOR_LAND: readonly Scored[] = [
  { q: 'Find land for 50 homes', about: 'find', act: { do: 'find', use: 'condo', rooms: 50 }, score: 90 },
  { q: 'Which empty plot holds the most homes?', about: 'most', act: { do: 'biggest' }, score: 80 },
  { q: 'Find land for a hotel near Asok station', about: 'find', act: { do: 'find', use: 'hotel', near: 'Asok' }, score: 70 },
  { q: 'Find land for 200 homes', about: 'find', act: { do: 'find', use: 'condo', rooms: 200 }, score: 60 },
  { q: 'How sure are these numbers?', about: 'sure', act: { do: 'topic', topic: 'sure' }, score: 50 },
];

/** What somebody tends to wonder about next, the likeliest first. */
const LEADS_TO: Partial<Record<About, readonly About[]>> = {
  pay: ['finish', 'land', 'budget'], higher: ['land', 'road', 'designs'], land: ['pay', 'higher', 'road'], road: ['check', 'higher', 'sure'], designs: ['pay', 'higher', 'sun'],
  use: ['pay', 'report', 'designs'], garden: ['pay', 'sun', 'designs'], budget: ['pay', 'designs', 'garden'], finish: ['pay', 'budget', 'use'], report: ['check', 'budget', 'use'],
  check: ['road', 'report', 'sure'], sun: ['street', 'designs', 'higher'], street: ['sun', 'designs', 'pay'], sure: ['check', 'road', 'pay'], change: ['pay', 'higher', 'designs'],
};
const ABOUT: Partial<Record<Topic, About>> = {
  sure: 'sure', compare: 'designs', report: 'report', height: 'higher', floors: 'higher', space: 'higher', garden: 'garden', roads: 'road', cost: 'pay', rules: 'check', zone: 'check', fire: 'check', setback: 'check', neighbours: 'land', land: 'land', owner: 'land',
};
/** What a question typed by hand was about. */
export function aboutOf(q: string, use: UseType): About | null {
  const wish = wishOf(q, use);
  if (wish) return wish.show ? (wish.show.view === 'street' ? 'street' : wish.show.sun_hour ? 'sun' : null) : 'change';
  if (/\b(profit|money|pay|worth)\b/i.test(q)) return 'pay';
  const topic = topicOf(q);
  return topic ? ABOUT[topic] ?? null : null;
}

/** Questions worth asking now, the best first and one for each subject. `asked` are the questions so far, `last` is what the latest was about. */
export function ideasFor(facts: Facts | null, asked: readonly string[] = [], last: About | null = null): Idea[] {
  const lead = (last && LEADS_TO[last]) ?? [];
  const seen = new Set<About>();
  return (facts ? forPlan(facts) : FOR_LAND).filter((i) => !asked.includes(i.q))
    .map((i) => ({ ...i, score: i.score + (lead.includes(i.about) ? 60 - 8 * lead.indexOf(i.about) : 0) - (i.about === last ? 40 : 0) }))
    .sort((a, b) => b.score - a.score)
    .filter(({ about }) => !facts || (!seen.has(about) && !!seen.add(about)))
    .map(({ q, about, act }) => ({ q, about, act }));
}

/** The questions the AI proposed that are worth showing: new ones, short, and not a wish for what is so already. */
export function worthAsking(proposed: readonly string[], asked: readonly string[], use: UseType | null): string[] {
  const plain = (q: string) => q.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const before = new Set(asked.map(plain));
  return proposed.filter((q) => {
    const p = plain(q);
    if (!p || before.has(p) || /\b(way|relation)\/\d|\bdesign [abc]\b|_/i.test(q)) return false;
    if (use && /\b(make|turn|change|switch)\b/.test(p) && new RegExp(`\\b(it|this|to|into) (into |to )?${AS_USE[use]}$`).test(p)) return false;
    before.add(p);
    return true;
  });
}

/** Those that match what is being typed. Every word typed has to begin a word of the question. */
export function matching(list: readonly string[], typed: string): string[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((q) => { const have = q.toLowerCase().split(/[^\p{L}\p{N}%]+/u); return words.every((w) => have.some((h) => h.startsWith(w))); });
}
