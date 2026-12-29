// Streets, stations and named buildings, found by typing part of a name. Everything comes from the map data already on the page.
import { distanceToSegment } from '../geom/ring.ts';
import type { Vec2 } from '../geom/types.ts';

export interface Place { id: string; name: string; kind: 'street' | 'station' | 'building'; lines: readonly (readonly Vec2[])[]; at: Vec2; words: readonly string[]; names: readonly string[] }
export interface Named { id: string; name: string | null; also?: string | null; lines: readonly (readonly Vec2[])[] }

/** Names people use that the map does not have. */
const ALSO: Record<string, readonly string[]> = {
  'Asok Montri Road': ['soi sukhumvit 21', 'สุขุมวิท 21'],
  'Soi Sukhumvit 3': ['nana nuea', 'nana north', 'นานาเหนือ'],
  'Soi Sukhumvit 4': ['nana tai', 'nana south', 'นานาใต้'],
  'Soi Sukhumvit 23': ['soi prasanmit', 'ประสานมิตร'],
};
const THAI = /\p{Script=Thai}/u;

/** "Soi11" and "ซอย ๑๑" both become a word and a number. */
export function wordsOf(text: string): string[] {
  return text.normalize('NFKC').toLowerCase().replace(/[\u200b-\u200d]/g, '')
    .replace(/[๐-๙]/g, (d) => String(d.charCodeAt(0) - 0x0e50))
    .replace(/ซอย|ถนน|แยก/g, ' $& ').replace(/(\p{L}|\p{M})(\d)/gu, '$1 $2').replace(/(\d)(\p{L})/gu, '$1 $2')
    .split(/[^\p{L}\p{M}\d/]+/u).filter(Boolean)
    .map((w) => (w === 'asoke' ? 'asok' : w === 'thanon' || w === 'rd' ? 'road' : w));
}

const middleOf = (lines: readonly (readonly Vec2[])[]): Vec2 => {
  const points = lines.flat();
  const mean = points.reduce<Vec2>((s, p) => [s[0] + p[0] / points.length, s[1] + p[1] / points.length], [0, 0]);
  return points.reduce((a, b) => (Math.hypot(b[0] - mean[0], b[1] - mean[1]) < Math.hypot(a[0] - mean[0], a[1] - mean[1]) ? b : a));
};

/** One place for each street name, though the map cuts streets into many parts. */
export function makePlaces(streets: readonly Named[], stations: readonly Named[], buildings: readonly Named[]): Place[] {
  const out = new Map<string, Place>();
  const add = (kind: Place['kind'], list: readonly Named[]) => {
    for (const { id, name, also, lines } of list) {
      const real = lines.filter((l) => l.length > 0);
      if (!name || !real.length) continue;
      const key = `${kind} ${name}`;
      const before = out.get(key);
      if (before && kind === 'building') continue; // the first of several with one name
      const names = [name, ...(also ? [also] : []), ...(kind === 'street' ? ALSO[name] ?? [] : [])];
      const all = [...(before?.lines ?? []), ...real];
      out.set(key, { id: before?.id ?? id, name, kind, lines: all, at: middleOf(all), words: before?.words ?? names.flatMap(wordsOf), names: before?.names ?? names.map((n) => keyOf(wordsOf(n))) });
    }
  };
  add('street', streets);
  add('station', stations);
  add('building', buildings);
  return [...out.values()];
}

/** A lane number alone means a lane off Sukhumvit, as it does to everyone who lives there. */
const keyOf = (words: readonly string[]): string => {
  const rest = words.filter((w) => w !== 'soi' && w !== 'ซอย');
  return rest.length === 1 && /^\d/.test(rest[0]) ? `${words[0] === 'ซอย' ? 'สุขุมวิท' : 'sukhumvit'} ${rest[0]}` : rest.join(' ');
};

const RANK = { street: 2, station: 1.5, building: 0 } as const;
/** The best matches, closest first. Every word typed has to be found. */
export function findPlaces(places: readonly Place[], query: string, most = 6): Place[] {
  const typed = wordsOf(query);
  if (!typed.length) return [];
  const key = keyOf(typed);
  const scored = places.flatMap((place) => {
    let score = RANK[place.kind] - place.name.length / 100;
    for (const [i, t] of typed.entries()) {
      const whole = place.words.includes(t);
      const last = i === typed.length - 1;
      const part = place.words.some((w) => w.startsWith(t) || (THAI.test(t) && w.includes(t)));
      if (!whole && !(part && (last || !/^\d/.test(t)))) return [];
      score += whole ? 4 : 1;
    }
    if (place.names.includes(key)) score += 6;
    return [{ place, score }];
  });
  return scored.sort((a, b) => b.score - a.score).slice(0, most).map((s) => s.place);
}

/** Metres from a point to the nearest part of a place. */
export function awayFrom(place: Place, p: Vec2): number {
  let best = Infinity;
  for (const line of place.lines) line.forEach((a, i) => { best = Math.min(best, distanceToSegment(p, [a, line[i + 1] ?? a])); });
  return best;
}
