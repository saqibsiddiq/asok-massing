// A rough cost sum. Every price is a starting point that the user can change.
import type { Design } from '../design/index.ts';
import { HOTEL_ROOM_SHARE } from '../rules/limits.ts';
import type { Site, UseType } from '../rules/types.ts';
import { HOME_SHARE } from '../ui/plainText.ts';

export type Quality = 'simple' | 'good' | 'luxury';
export interface Prices {
  quality: Quality;
  landWah: number; // baht for a square wah of land
  build: number; // baht to build a square metre of floor, parking included
  otherPct: number; // design, fees, selling and loans, as a share of the building cost
  sale: number | null; // baht for a square metre sold; null when nobody has given one
}
export const M2_PER_WAH = 4;
/** Our guess at how far a building price this early can be off, either way. */
export const PRICE_SPREAD = 0.15;
/** Our assumption: what a developer keeps of the sales, for profit and risk. */
export const MARGIN = 0.15;

/**
 * Baht to build a square metre. Our guesses. Two figures stand behind them: one 2026 guide starts high-rise homes at
 * 45,000, and the Board of Investment puts high-quality offices at 30,000 to 35,000 (2025).
 */
const BUILD: Record<UseType, Record<Quality, number>> = {
  condo: { simple: 36_000, good: 45_000, luxury: 65_000 },
  mixed: { simple: 36_000, good: 45_000, luxury: 65_000 },
  office: { simple: 28_000, good: 35_000, luxury: 50_000 },
  retail: { simple: 28_000, good: 35_000, luxury: 50_000 },
  hotel: { simple: 42_000, good: 55_000, luxury: 85_000 },
};
/** Asking prices of homes near Asok, checked on 29 Dec 2026. We have no price we trust for the other uses. */
export const HOME_SALE = [150_000, 240_000] as const;
/** How a building cost is usually shared out. Our guesses, for an early budget only. */
export const COST_PARTS = [['Below ground', 0.12], ['Frame and walls', 0.38], ['Lifts, pipes and power', 0.28], ['Finishes', 0.22]] as const;

const MAIN_ROAD = /^(Asok Montri|Sukhumvit|Ratchadaphisek) Road$/;
/** Where the starting prices come from, checked on 29 Dec 2026. */
export function startPrices(roadName: string | null, use: UseType, quality: Quality = 'good'): Prices {
  return {
    quality,
    landWah: MAIN_ROAD.test(roadName ?? '') ? 2_900_000 : 600_000,
    build: BUILD[use][quality],
    otherPct: 20,
    sale: null, // asking prices differ too much to guess a profit from
  };
}
export const pricesFor = (site: Pick<Site, 'governing' | 'use'>, typed: Partial<Prices>): Prices =>
  ({ ...startPrices(site.governing.road.name, site.use, typed.quality), ...typed });

/** Corridors, stairs and lifts cannot be sold or rented, and in a hotel the service rooms cannot either. */
export const sellShare = (use: UseType): number => (use === 'hotel' ? HOTEL_ROOM_SHARE : HOME_SHARE);

export interface Sum { land: number; build: number; other: number; total: number; sellM2: number; breakEven: number; sales: number | null; profit: number | null }

export function addUp(site: Pick<Site, 'landM2' | 'use'>, { metrics: { gfaM2 }, usableM2 }: Pick<Design, 'metrics' | 'usableM2'>, p: Prices): Sum {
  const land = (site.landM2 / M2_PER_WAH) * p.landWah;
  const build = gfaM2 * p.build;
  const other = (build * p.otherPct) / 100;
  const total = land + build + other;
  const sellM2 = usableM2 * sellShare(site.use);
  const sales = p.sale === null ? null : sellM2 * p.sale;
  return { land, build, other, total, sellM2, breakEven: total / sellM2, sales, profit: sales === null ? null : sales - total };
}

/** Whether the sums work out, in one line. `bad` is null when there is no selling price to compare with. */
export function verdict({ breakEven, profit }: Sum, use: UseType, { sale }: Prices): { text: string; bad: boolean | null } {
  if (sale !== null && profit !== null) return { text: `At your price it would ${profit < 0 ? 'lose' : 'make'} ${baht(Math.abs(profit))}.`, bad: profit < 0 };
  if (use !== 'condo') return { text: 'We know no selling price for this use, so we cannot say if it pays. Add yours to see.', bad: null };
  const [low, high] = HOME_SALE;
  if (breakEven > high) return { text: 'At these prices it would lose money.', bad: true };
  return breakEven > low ? { text: 'It would only pay near the top of these prices.', bad: true } : { text: 'At these prices it could pay.', bad: false };
}

export type Span = [low: number, high: number];
export const buildRange = ({ build }: Sum): Span => [build * (1 - PRICE_SPREAD), build * (1 + PRICE_SPREAD)];

/**
 * What the sales leave for the land once the building, the other costs and the developer's share are paid. Uses the
 * price typed in, or for homes the asking prices near Asok. Null when there is no price to work from.
 */
export function landWorth({ build, other, sellM2 }: Sum, use: UseType, { sale }: Prices): Span | null {
  const [low, high] = sale !== null ? [sale, sale] : use === 'condo' ? HOME_SALE : [null, null];
  if (low === null) return null;
  const left = (price: number, spread: number) => Math.max(0, sellM2 * price * (1 - MARGIN) - (build + other) * (1 + spread));
  return [left(low, PRICE_SPREAD), left(high, -PRICE_SPREAD)];
}

/** "฿1.4 billion", or "฿292,000". */
export function baht(v: number): string {
  const size = Math.abs(v);
  const text = size >= 999.5e6 ? `${(size / 1e9).toFixed(size >= 10e9 ? 0 : 1)} billion` : size >= 1e6 ? `${Math.round(size / 1e6)} million`
    : (Math.round(size / 1000) * 1000).toLocaleString('en-GB');
  return `${v < 0 ? '−' : ''}฿${text}`;
}

/** "฿0.9 to 1.2 billion" */
export function bahtRange(low: number, high: number): string {
  if (high <= 0) return 'nothing at these prices';
  const [a, b] = [baht(low), baht(high)];
  if (a === b) return a;
  const [wordA, wordB] = [a.split(' ')[1], b.split(' ')[1]];
  return `${low <= 0 ? '฿0' : wordA === wordB ? a.split(' ')[0] : a} to ${b.slice(1)}`;
}
