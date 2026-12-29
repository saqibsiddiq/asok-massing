// Where each rule is printed. These are the same files the numbers in limits.ts were read from.
import type { RuleId, Site } from './types.ts';

const LIBRARY = 'https://download.asa.or.th/03media/04law'; // kept by the Association of Siamese Architects
const FILES = {
  plan: 'cpa/mr56-bma.pdf', bma44: 'cba/bb/bb44-03.pdf', mr7: 'cba/mr/mr17-07-upd64.pdf',
  mr33: 'cba/mr/mr35-33-upd69.pdf', mr55: 'cba/mr/mr43-55-upd68.pdf', mr61: 'cba/mr/mr50-61.pdf',
} as const;
/** A passage: the file, its page, and where it starts and ends down the page, in points of an A4 sheet. */
export type Place = readonly [file: keyof typeof FILES, page: number, from?: number, to?: number];
const PAGE_POINTS = 842;

export const lawPage = ([file, page]: Place): string => `${LIBRARY}/${FILES[file]}#page=${page}`;
/** Our own picture of the page, and the part to box in per cent of its height. Null where we only have a link. */
export function lawPicture([file, page, from, to]: Place): { src: string; top: number; height: number } | null {
  if (from === undefined || to === undefined) return null;
  return { src: `${import.meta.env.BASE_URL}law/${file}-${page}.webp`, top: (100 * (from - 4)) / PAGE_POINTS, height: (100 * (to - from + 8)) / PAGE_POINTS };
}
export const BONUS_PAGE: Place = ['plan', 79, 110, 146];
export const HIGH_RISE_FAR_PAGE: Place = ['mr33', 2, 531, 618];

const PLACES: Partial<Record<RuleId, Place>> = { // the zone map and the 1987 road ordinance are not in these files
  OPEN_MIN: ['bma44', 15, 345, 415], ROAD_SETBACK: ['bma44', 15, 72, 282], SIDE_OPENINGS: ['bma44', 16, 165, 220], SIDE_BLANK: ['bma44', 16, 224, 316], HEIGHT_2H: ['mr55', 9, 636, 740],
  MR33_TRIGGER: ['mr33', 1, 227, 330], MR33_PERIMETER: ['mr33', 2, 472, 524], MR33_FIRE_ROAD: ['mr33', 2, 360, 465], MR33_ROAD_WIDTH: ['mr33', 2, 213, 353], MR33_FRONTAGE: ['mr33', 2, 213, 353],
  MR33_FIRE_ACCESS: ['mr33', 2, 320, 353], WATER_SETBACK: ['mr55', 9, 436, 575], BLOCK_SPACING: ['mr61', 1], REAR_PASSAGE: ['bma44', 15, 714, 782], ROAD_FACE_LENGTH: ['bma44', 16, 71, 162],
  PARKING: ['bma44', 27, 567, 776],
};
const PLAN_PLACES: Record<Site['zone']['limits'], Partial<Record<RuleId, Place>>> = {
  P5: { FAR: ['plan', 50, 572, 631], OSR: ['plan', 50, 632, 731], PLANTED: ['plan', 50, 712, 731], PLAN_USE_ROAD: ['plan', 49, 343, 535] },
  Y10: { FAR: ['plan', 37, 435, 490], OSR: ['plan', 37, 489, 580], PLANTED: ['plan', 37, 561, 580], PLAN_USE_ROAD: ['plan', 36, 151, 402] },
};

/** The passage a rule stands on, or null when we have no page to show. */
export const placeOf = (id: RuleId, site: Pick<Site, 'zone'>): Place | null => PLAN_PLACES[site.zone.limits][id] ?? PLACES[id] ?? null;
export function pageOf(id: RuleId, site: Pick<Site, 'zone'>): string | null {
  const place = placeOf(id, site);
  return place && lawPage(place);
}
