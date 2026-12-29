// Everyday wording for a design. Kept apart from the components so it can be tested.
import type { Design, DesignResult, StopReason } from '../design/index.ts';
import { HIGH_RISE_DECK_M, roomsIn, zoneLimits } from '../rules/limits.ts';
import { environmentalReport } from '../rules/permits.ts';
import { regionArea } from '../geom/boolean.ts';
import type { Check, FloorUse, ProjectInput, Regime, Site, ZoneAt } from '../rules/types.ts';

/** Our assumption: a fifth of each home floor goes to corridors, stairs and lifts. */
export const HOME_SHARE = 0.8;

const numbers = new Intl.NumberFormat('en-GB');
const count = (n: number) => numbers.format(n);
/** Two significant figures, because these are estimates. */
export function rough(n: number): number {
  if (n < 10) return Math.round(n);
  const step = 10 ** (Math.floor(Math.log10(n)) - 1);
  return Math.round(n / step) * step;
}

export const floorsIn = (d: Design) => Math.max(...d.buildings.map((b) => b.floors.length));

/** Floor area of each use, over all buildings. */
export function areasOf({ buildings }: Design): Partial<Record<FloorUse, number>> {
  const plates = new Map<unknown, number>(); // floors often share one plate
  const out: Partial<Record<FloorUse, number>> = {};
  for (const f of buildings.flatMap((b) => b.floors)) {
    let m2 = plates.get(f.plate);
    if (m2 === undefined) plates.set(f.plate, (m2 = regionArea(f.plate)));
    out[f.use] = (out[f.use] ?? 0) + m2;
  }
  return out;
}
/** How big an average home and hotel room are. */
export type Sizes = Pick<ProjectInput, 'condoUnitM2' | 'roomM2'>;
export const homesIn = (m2: number, homeM2: number) => Math.max(1, rough((m2 * HOME_SHARE) / homeM2));

/** True where no tower fits, so both designs are low and differ in how much land they leave open. */
export const lowOnly = ({ A }: { A: DesignResult | null }) => !!A?.ok && A.design.regime === 'low';

/** What the land goes to, in whole per cent that add up to 100. */
export function landSplit({ ground, metrics: { landM2, openProvidedM2 } }: Design): { built: number; garden: number; other: number } {
  const built = Math.round(100 * (1 - openProvidedM2 / landM2));
  const garden = Math.min(100 - built, Math.round((100 * regionArea(ground.planted)) / landM2));
  return { built, garden, other: 100 - built - garden };
}

/** "about 490 homes", or the floor space for offices and shops. */
export function roomFor(d: Design, { condoUnitM2: homeM2, roomM2 }: Sizes): string {
  const { residential = 0, office = 0, retail = 0, hotel = 0 } = areasOf(d);
  if (hotel) return `about ${count(roomsIn(hotel, roomM2))} hotel rooms`;
  const work = [retail && 'shops', office && 'offices'].filter(Boolean).join(' and ');
  if (!residential) return `about ${count(rough(retail + office))} m² of ${work}`;
  const homes = `about ${count(homesIn(residential, homeM2))} homes`;
  return work ? `${homes} above ${count(rough(retail + office))} m² of ${work}` : homes;
}

/** Whether this design needs an environmental report, counting homes the way the panel does. */
export function reportFor(d: Design, { condoUnitM2: homeM2, roomM2 }: Sizes) {
  const areas = areasOf(d);
  return environmentalReport(areas, areas.residential ? homesIn(areas.residential, homeM2) : 0, Math.max(...d.buildings.map((b) => b.topM)), roomsIn(areas.hotel ?? 0, roomM2));
}

/** "A tower with 21 floors" */
export function headline(d: Design): string {
  const floors = floorsIn(d);
  const n = d.buildings.length;
  return d.regime === 'high' ? `A tower with ${floors} floors`
    : n > 1 ? `${n} low buildings, up to ${floors} floors each` : `A low building with ${floors} floors`;
}

/** The three figures people ask for first. */
export function keyFigures(d: Design, { condoUnitM2: homeM2, roomM2 }: Sizes): { value: string; label: string }[] {
  const { residential = 0, office = 0, retail = 0, hotel = 0 } = areasOf(d);
  const m2 = (v: number) => `${count(rough(v))} m²`;
  const uses = [
    ...(residential ? [{ value: count(homesIn(residential, homeM2)), label: 'homes' }] : []),
    ...(hotel ? [{ value: count(roomsIn(hotel, roomM2)), label: 'hotel rooms' }] : []),
    ...(retail ? [{ value: m2(retail), label: 'shops' }] : []),
    ...(office ? [{ value: m2(office), label: 'offices' }] : []),
  ];
  const tall = { value: `${Math.round(Math.max(...d.buildings.map((b) => b.topM)))} m`, label: 'tall' };
  return uses.length > 1 ? [...uses, tall] : [...uses, { value: m2(d.metrics.gfaM2), label: 'all floors' }, tall];
}

/** What a change adds, in the unit the answer uses: "+2 floors, +30 homes". */
export function gain(before: Design | null, after: Design, sizes: Sizes): string {
  const homes = (d: Design | null) => {
    const { residential = 0, hotel = 0 } = d ? areasOf(d) : {};
    return residential ? homesIn(residential, sizes.condoUnitM2) : hotel ? roomsIn(hotel, sizes.roomM2) : 0;
  };
  const [floors, more] = [floorsIn(after) - (before ? floorsIn(before) : 0), homes(after) - homes(before)];
  const space = homes(after) ? more > 0 && `+${count(more)} ${areasOf(after).hotel ? 'rooms' : 'homes'}` : `+${count(rough(after.metrics.gfaM2 - (before?.metrics.gfaM2 ?? 0)))} m²`;
  return [floors > 0 && `+${floors} ${floors === 1 ? 'floor' : 'floors'}`, space].filter(Boolean).join(', ');
}

/** Share of the floor space the zone allows, in whole per cent. */
export const shareUsed = (d: Design, site: Pick<Site, 'zone'>) => Math.min(100, Math.round((d.metrics.far / zoneLimits(site).farMax) * 100));

/** How a rule is met, in words, with a bar: `fill` is the design and `need` marks the least it has to reach. */
export function gauge(check: Check): { text: string; fill: number; need: number | null } | null {
  const { id, status, required, provided } = check;
  if (required === null || provided === null || !(required > 0) || !Number.isFinite(provided)) return null;
  const r = provided / required;
  if (id === 'FAR' || id === 'HEIGHT_2H') {
    const text = status === 'fail' ? 'Over the limit' : r > 0.985 ? (id === 'FAR' ? 'At the limit' : 'Touches the limit') : `${Math.round(r * 100)}% used`;
    return { text, fill: Math.min(1, r), need: null };
  }
  const text = status === 'fail' ? 'Too little' : r < 1.02 ? 'Just enough' : r < 1.95 ? `${Math.round((r - 1) * 100)}% more than needed`
    : `${Number(r.toFixed(1))}× the minimum`;
  return { text, fill: Math.min(1, r / Math.max(1, r)), need: Math.min(1, 1 / Math.max(1, r)) };
}

const WHY_NOT_BIGGER: Record<Exclude<StopReason, 'FAR'>, string> = {
  BUDGET: 'Your budget stops it here. More money buys more floors, up to what the law allows.',
  YOUR_GARDEN: 'You asked for this much open land, so the building covers less.',
  HEIGHT_PLANE: 'The law ties height to road width.',
  MIN_PLATE: 'Any higher and the floors would be too small to use.',
  ROAD_GFA_CAP: 'The road is under 18 m wide, so the law allows 30,000 m² of floor space at most.',
  PLAN_USE_10000: 'On a road this narrow the city plan limits the floor space of this kind of building.',
  BUILDING_10000: 'Each low building has to stay under 10,000 m² of floor space.',
  DECK_23M: 'Low buildings have to keep their roof under 23 m. Going higher brings stricter rules.',
  OPEN_SPACE: 'The law keeps part of the land open to the sky.',
};
export const whyNotBigger = (reason: StopReason, site: Pick<Site, 'zone'>): string => reason === 'FAR'
  ? `The law allows floor space of up to ${zoneLimits(site).farMax} times the land here, and this building reaches that.`
  : `${WHY_NOT_BIGGER[reason]}${reason === 'BUDGET' || reason === 'YOUR_GARDEN' ? '' : ' That is where our design stops. An architect could shape it differently and may fit more.'}`;

/** The zone in a few words, for lists. */
export const zoneName = (z: ZoneAt): string =>
  z.borderM === null ? '' : z.id === 'state' && z.sure ? 'Government zone' : !z.sure ? 'On a zone edge' : z.id === 'P5' ? 'Zone พ.5' : 'Zone ย.10';

/** The zone in a sentence, with what it allows. */
export function zoneText(z: ZoneAt): string {
  if (z.borderM === null) return '';
  if (z.id === 'state' && z.sure) return 'The city plan keeps this land for the government. Private buildings are not allowed.';
  const far = zoneLimits({ zone: z }).farMax;
  if (!z.sure) return `Too close to a zone edge to be sure, so we use the stricter limit: floors up to ${far} times the land. Ask the city planning office.`;
  return `${zoneName(z)}: floors can add up to ${far} times the land.`;
}

/** Floor areas in whole square metres that still add up to the whole, so the list never looks wrong by one. */
export function areaRows(areas: Partial<Record<FloorUse, number>>, order: readonly FloorUse[]): { use: FloorUse; m2: number }[] {
  const rows = order.flatMap((use) => (areas[use] ? [{ use, m2: Math.floor(areas[use]), rest: areas[use] % 1 }] : []));
  const total = Math.round(rows.reduce((sum, r) => sum + r.m2 + r.rest, 0));
  const spare = total - rows.reduce((sum, r) => sum + r.m2, 0);
  for (const r of [...rows].sort((a, b) => b.rest - a.rest).slice(0, spare)) r.m2++;
  return rows.map(({ use, m2 }) => ({ use, m2 }));
}

/** The height limit, told the same way everywhere: the most at the back, and how it falls towards the road. */
export function heightText(tallM: number, { topM, lowM, regime }: { topM: number; lowM: number; regime: Regime }): { most: string; share: number; runs: string | null } {
  const under = regime === 'low' && topM >= HIGH_RISE_DECK_M;
  const most = under ? `under ${HIGH_RISE_DECK_M} m` : `${Math.floor(topM)} m`;
  const flat = under ? lowM >= HIGH_RISE_DECK_M : topM - lowM < 1;
  return { most, share: tallM / (under ? HIGH_RISE_DECK_M : topM), runs: flat ? null : `The limit is ${Math.floor(lowM)} m by the road and rises to ${most.replace('under ', 'just under ')} at the back.` };
}
