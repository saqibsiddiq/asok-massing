// Looking through the empty land for a piece that holds what somebody wants.
import type { DesignId } from '../design/index.ts';
import { awayFrom, findPlaces } from '../land/places.ts';
import type { Place } from '../land/places.ts';
import { areaText, pieceName } from '../land/words.ts';
import type { Piece } from '../land/land.ts';
import type { UseType } from '../rules/types.ts';
import { roomsIn } from '../rules/limits.ts';
import { allPlaces, land, tryPiece, useStore } from '../state/store.ts';
import { areasOf, floorsIn, homesIn, roomFor } from '../ui/plainText.ts';

export interface Wanted { use?: UseType; rooms?: number; minM2?: number; maxM2?: number; near?: string }
export interface Found { id: string; name: string; m2: number; floors: number; rooms: number; text: string }

const NEAR_M = 300;
const SHOWN = 3;
const tried = new Map<string, Found | null>();

/** The biggest design a piece of land holds by itself. */
export function best(piece: Piece, use: UseType): Found | null {
  const { condoUnitM2 = 45, roomM2 = 30 } = useStore.getState().input ?? {};
  const key = `${piece.id} ${use} ${condoUnitM2} ${roomM2}`;
  let found = tried.get(key);
  if (found === undefined) {
    const made = tryPiece(piece.id, use);
    const fits = made ? (['A', 'B', 'C'] as DesignId[]).flatMap((id) => { const r = made.designs[id]; return r?.ok ? [r.design] : []; }) : [];
    const top = fits.sort((a, b) => b.metrics.gfaM2 - a.metrics.gfaM2)[0];
    if (!top) found = null;
    else {
      const { residential = 0, hotel = 0 } = areasOf(top);
      const rooms = residential ? homesIn(residential, condoUnitM2) : hotel ? roomsIn(hotel, roomM2) : 0;
      found = { id: piece.id, name: piece.name || piece.road ? pieceName(piece) : `${pieceName(piece)}, small lane`, m2: piece.areaM2, floors: floorsIn(top), rooms, text: `${areaText(piece.areaM2)}. Up to ${floorsIn(top)} floors, ${roomFor(top, { condoUnitM2, roomM2 })}` };
    }
    tried.set(key, found);
  }
  return found;
}

export interface Search { use: UseType; rooms?: number; minM2?: number; maxM2?: number; place?: Place | null }
/** Every empty piece that holds enough, the smallest that is big enough first. `close` holds the nearest misses when none does. */
export async function searchLand({ use, rooms = 0, minM2 = 0, maxM2 = Infinity, place = null }: Search, stop: AbortSignal): Promise<{ enough: Found[]; close: Found[] }> {
  const pieces = land.list.filter((p) => p.kind === 'empty' && p.areaM2 >= minM2 && p.areaM2 <= maxM2 && (!place || Math.min(...p.ring.map((q) => awayFrom(place, q))) <= NEAR_M));
  const all: Found[] = [];
  for (const piece of pieces) {
    await new Promise((done) => setTimeout(done, 0)); // the page stays quick
    if (stop.aborted) break;
    const f = best(piece, use);
    if (f) all.push(f);
  }
  const enough = all.filter((f) => f.rooms >= rooms).sort((a, b) => (rooms ? a.rooms - b.rooms || a.m2 - b.m2 : b.m2 - a.m2));
  return { enough, close: enough.length ? [] : all.sort((a, b) => b.rooms - a.rooms).slice(0, 2) };
}

/** The same for the chat, which knows a place by its name and shows only a few. */
export async function findPlots({ use, near, ...rest }: Wanted, stop: AbortSignal): Promise<{ found: Found[]; close: Found[]; many: number; place: string | null }> {
  const place = near ? findPlaces(allPlaces(), near, 1)[0] ?? null : null;
  const { enough, close } = await searchLand({ ...rest, use: use ?? useStore.getState().input?.use ?? 'condo', place }, stop);
  return { found: enough.slice(0, SHOWN), close, many: enough.length, place: place?.name ?? null };
}
