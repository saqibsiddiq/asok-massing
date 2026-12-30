import { addUp, pricesFor, startPrices } from '../money/money.ts';
import type { Prices, Quality, Sum } from '../money/money.ts';
import type { Season } from '../render/sun.ts';
import { makePlaces } from '../land/places.ts';
import type { Place } from '../land/places.ts';
import type { SunLoss } from '../render/sunHours.ts';
import { create } from 'zustand';
import { DESIGN_IDS } from '../design/index.ts';
import type { Design, DesignResult } from '../design/index.ts';
import { regionArea } from '../geom/boolean.ts';
import { isMapped, preparePlot } from '../geom/plot.ts';
import { makeFrame, toLngLat, toLocal } from '../geom/projection.ts';
import { distanceToSegment, findRingProblem, signedArea, snapRing } from '../geom/ring.ts';
import type { LngLat, Region, Ring, Segment, Vec2 } from '../geom/types.ts';
import { extend, ground, holdCorner, isWithin, join, makeLand, trim, without } from '../land/land.ts';
import type { Land, Piece } from '../land/land.ts';
import { NO_GO, pieceName } from '../land/words.ts';
import type { Ask } from '../land/words.ts';
import { buildMassing } from '../render/massing.ts';
import type { Massing } from '../render/massing.ts';
import type { SiteData } from '../render/siteData.ts';
import { HIGH_RISE_DECK_M } from '../rules/limits.ts';
import { makeSurroundings, zoneOf } from '../rules/surroundings.ts';
import type { Surroundings } from '../rules/surroundings.ts';
import type { EdgeId, EdgeKind, ProjectInput, Regime, RoadInfo, ZoneAt, Site, RuleId, UseType } from '../rules/types.ts';
import { DETAIL, emptyMesh, fillEnvelopeMesh } from '../solve/envelopeMesh.ts';
import { asSaved, MAX_VERTICES, decodeProject, encodeProject, moveVertex, newProject, removeVertex, setEdgeKind } from '../solve/input.ts';
import { PROBLEMS } from './problems.ts';
import { limitEnds } from '../render/tags.ts';
import { PANELS } from './layout.ts';
import type { Drawer, Panels, Word } from './layout.ts';
import { indexRoads, roadAlong, UNKNOWN_ROAD } from '../solve/nearestRoad.ts';
import type { RoadIndex } from '../solve/nearestRoad.ts';
import { solve } from '../solve/solve.ts';
import type { DesignId, InputProblem, Solution, SolveContext } from '../solve/solve.ts';

export const ASOK_JUNCTION: LngLat = [100.5603, 13.737];
export const frame = makeFrame(ASOK_JUNCTION);
const HISTORY = 100;
const ASKS_KEY = 'asok-asks';
const CALM_KEY = 'plot-calm';
const DESIGN_SHARE = 0.4; // most of a drag's time that may go to designs, so the envelope keeps up
const NUMBERS_MS = 100; // the panel refreshes at most ten times a second during a drag

/** The envelope now on screen. One buffer, refilled in place; `revision` says when it changed. */
export const envelopeMesh = emptyMesh();

export interface Numbers {
  landM2: number;
  buildableM2: number;
  topM: number;
  lowM: number; // the limit where it is lowest, by the road
  regime: Regime;
  problem: InputProblem | null;
  highBlockedBy: string | null;
  allRoadsLimit: boolean; // the chosen road cannot stand in for the others
}

export type Look = '3d' | 'above' | 'street' | 'area';

export interface Mark { id: string; text: string }

interface State {
  input: ProjectInput | null; // saved
  draft: ProjectInput | null; // mid-drag
  past: readonly ProjectInput[];
  future: readonly ProjectInput[];
  solution: Solution | null;
  revision: number;
  numbers: Numbers | null;
  mode: 'browse' | 'draw' | 'edit'; // looking for land, drawing it, or seeing what fits on it
  fresh: boolean; // new land that nobody has moved round yet, so say how
  focus: string | null; // the piece of land being asked about
  hover: string | null; // the piece under the pointer, on the map or in the list
  asks: Readonly<Record<string, Ask>>;
  tip: string | null; // one line over the map: why the last click or pull was stopped
  done: string | null; // the same, for something that worked
  camera: { look: Look; turn: number; at: number }; // `at` goes up with every request
  spinning: boolean;
  cinema: 'high' | 'low' | null; // the demo is playing, so the camera is slow and leaves room for its card, which on a phone is at the top or at the bottom
  bare: boolean; // everything but the compass is out of the way
  panels: Panels;
  calm: boolean; // the second look, with one sentence in place of the panels
  drawer: Drawer | null; // what its drawer shows
  word: Word | null; // the word whose control is open
  seek: UseType | null; // what that somebody wants to build, so a plot they press starts with it
  marks: readonly Mark[]; // plots that hold what somebody looks for
  zoomed: { by: number; at: number }; // `at` goes up with every press
  shaping: boolean; // corners and side lengths are on the map
  points: readonly LngLat[]; // corners placed so far while drawing
  selected: EdgeId | null;
  shown: DesignId; // the design on the map, with the envelope it was made for
  picked: boolean; // somebody chose it; until then the one with more floor space is shown
  designs: Record<DesignId, DesignResult | null>; // latest of each
  least: Record<DesignId, number> | null; // the smallest open share each design could have
  mostM2: Record<DesignId, number> | null; // floor space each would have without a budget
  plainM2: Record<DesignId, number> | null; // and with no garden asked for either
  tower: boolean; // whether a tower fits here, money aside
  mostShops: Record<DesignId, number> | null; // floors of shops that fit in each
  massing: Massing | null;
  view: { envelope: boolean; context: boolean; sizes: boolean; evening: boolean; colour: boolean }; // `colour` is for the city, which is pale without it
  rule: RuleId | null; // the rule lit up on the building
  replaced: readonly string[]; // mapped buildings that would make way for this one
  sun: { season: Season; hour: number } | null; // null while shade is off
  site: Site | null; // the land the panel talks about
  shaded: number | null; // other buildings the design's shade reaches
  sunLost: { season: Season; list: readonly SunLoss[] } | null; // null while it is being worked out
  prices: Partial<Prices>; // what the user typed over the starting prices
  report: { image: string; date: string } | null; // while it is being printed
  popup: 'compare' | 'heights' | null; // the window over everything
  near: Place | null; // the street or building looked up
  notice: string | null;
  ready: boolean;
  /** The land is coloured in on the map, so there is something to look at. */
  drawn: boolean;
}

const NONE: State['designs'] = { A: null, B: null, C: null };
export const useStore = create<State>(() => ({
  input: null, draft: null, past: [], future: [], solution: null, revision: 0, numbers: null,
  mode: 'browse', fresh: false, focus: null, hover: null, asks: readAsks(), tip: null, done: null, camera: { look: 'above', turn: 0, at: 0 }, spinning: false, cinema: null, bare: false, panels: PANELS, calm: readCalm(), drawer: null, word: null, marks: [], seek: null, zoomed: { by: 0, at: 0 }, shaping: false,
  points: [], selected: null, shown: 'A', picked: false, designs: NONE, least: null, mostM2: null, plainM2: null, tower: true, mostShops: null, massing: null, view: { envelope: true, context: true, sizes: true, evening: false, colour: false }, rule: null, replaced: [], sun: null, site: null, shaded: null, sunLost: null, prices: {}, report: null, popup: null, near: null, notice: null, ready: false, drawn: false,
}));
const { getState: get, setState: set } = useStore;

let context: SolveContext = { frame, stations: [] };
let around: Surroundings = { zones: [], water: [] };
let roads: RoadIndex = [];
/** Every mapped piece of land. Filled once the map data has loaded. */
export let land: Land = makeLand(frame, []);
let numbersAt = 0;
let panelDue = 0;
let designDueAt = 0;
let designs: State['designs'] = NONE; // copied to the store when the panel refreshes

const ofSolution = (s: Extract<Solution, { ok: true }>, id: DesignId) => (id === 'A' ? s.a : id === 'B' ? s.b : s.c);

/** The design with more floor space, or the user's own mix where they made one. */
function better({ A, B }: State['designs'], mixed: boolean): DesignId {
  if (!B?.ok) return 'A';
  if (mixed && A?.ok && A.design.regime === 'low') return 'B';
  return A?.ok && A.design.metrics.far >= B.design.metrics.far ? 'A' : 'B';
}

/** Solves one input and refills the mesh. Runs on every frame of a drag, so React must not follow it. */
function show(input: ProjectInput | null, rest: Partial<State>, live = false, choose = false): void {
  let shown = rest.shown ?? get().shown;
  // While dragging only the design on the map is solved, and on hard plots not on every frame.
  const started = performance.now();
  const wantDesign = !live || started >= designDueAt;
  const { B: lastB } = designs;
  const solution = input && solve(input, context, !live ? DESIGN_IDS : wantDesign ? [shown] : [], lastB?.ok ? lastB.design.openWish : 0);
  let { massing } = get();
  if (solution?.ok && wantDesign) {
    designs = live ? { ...designs, [shown]: ofSolution(solution, shown) } : { A: solution.a, B: solution.b, C: solution.c };
    if (choose) shown = better(designs, input!.openPct > 0);
    const design = designs[shown];
    massing = design?.ok ? buildMassing(design.design) : null;
    const done = performance.now();
    designDueAt = live ? done + (done - started) * (1 / DESIGN_SHARE - 1) : 0;
  } else if (!solution || (!solution.ok && solution.problem === 'NO_ROAD_EDGE')) {
    [designs, massing] = [NONE, null];
  }
  let numbers: Numbers | null = null;
  if (solution?.ok) {
    const design = designs[shown];
    const wanted: Regime = design?.ok ? design.design.regime : shown === 'B' ? 'low' : 'high';
    const envelope = (wanted === 'high' && solution.high) || solution.low;
    fillEnvelopeMesh(envelope.base, envelope.maxTopAt, envelopeMesh, live ? DETAIL.live : DETAIL.final);
    numbers = {
      landM2: solution.site.landM2, buildableM2: regionArea(envelope.base), topM: envelopeMesh.topM, lowM: limitEnds(envelope)?.low.z ?? 0,
      regime: envelope.regime, problem: null, highBlockedBy: solution.highBlockedBy,
      allRoadsLimit: envelope.drivenBy.length > 1,
    };
  } else if (solution && solution.problem !== 'NO_ROAD_EDGE' && get().numbers) {
    numbers = { ...get().numbers!, problem: solution.problem }; // keep the last valid envelope on screen
  } else {
    fillEnvelopeMesh([], () => 0, envelopeMesh);
    if (solution && !solution.ok) {
      numbers = { landM2: 0, buildableM2: 0, topM: 0, lowM: 0, regime: 'low', problem: solution.problem, highBlockedBy: null, allRoadsLimit: false };
    }
  }
  const now = performance.now();
  const refresh = !live || now - numbersAt >= NUMBERS_MS || numbers?.problem !== get().numbers?.problem;
  if (refresh) numbersAt = now;
  const panel = { numbers, designs, site: solution?.ok ? solution.site : null, ...(live && refresh && input && wantDesign && reach(input, shown)) };
  cancelAnimationFrame(panelDue);
  const limits = !live && solution?.ok ? { least: solution.least, mostShops: solution.mostShops, mostM2: solution.mostM2, plainM2: solution.plainM2, tower: solution.tower } : {};
  set({ ...rest, ...limits, shown, solution, massing, revision: get().revision + 1, ...(refresh && !live && panel) });
  // The building follows the hand first, and the panel comes one frame later. Both in one frame would be felt as a hitch.
  if (live && refresh) panelDue = requestAnimationFrame(() => set(panel));
}

/** While the garden slides, how much of the budget it leaves room for changes with it. */
function reach(input: ProjectInput, shown: DesignId): Partial<State> {
  const { input: saved, mostM2 } = get();
  const now = designs[shown];
  if (slidFrom === null || !saved || !mostM2 || !now?.ok || (input.openPct === saved.openPct && input.shopFloors === saved.shopFloors)) return {};
  let m2 = now.design.metrics.gfaM2;
  if (now.design.stoppedBy === 'BUDGET' || (input.floorCapM2 && m2 > input.floorCapM2 * 0.9)) {
    const free = solve({ ...input, floorCapM2: 0 }, context, [shown], designs.B?.ok ? designs.B.design.openWish : 0);
    const r = free.ok ? ofSolution(free, shown) : null;
    if (r?.ok) m2 = r.design.metrics.gfaM2;
  }
  return { mostM2: { ...mostM2, [shown]: m2 } };
}

function saveLink(input: ProjectInput | null): void {
  const { pathname, search } = window.location;
  window.history.replaceState(null, '', `${pathname}${search}${input ? `#p=${encodeProject(input)}` : ''}`);
}

/** Makes `input` the saved project, as one undo step. */
export function commit(next: ProjectInput | null, rest: Partial<State> = {}): void {
  const input = next && asSaved(next);
  const { input: before, past } = get();
  const history = before && before !== next ? { past: [...past, before].slice(-HISTORY), future: [] } : {};
  show(input, { ...history, input, draft: null, notice: null, tip: null, done: null, fresh: false, ...rest }, false, !(rest.picked ?? get().picked));
  saveLink(input);
}

export const preview = (draft: ProjectInput, tip: string | null = null): void => show(draft, { draft, tip }, true);

export function cancelPreview(): void {
  if (get().draft) show(get().input, { draft: null });
}

function step(from: 'past' | 'future', to: 'past' | 'future'): void {
  const state = get();
  const input = state[from].at(-1);
  if (!input || !state.input || state.draft || state.mode !== 'edit') return;
  show(input, { input, [from]: state[from].slice(0, -1), [to]: [...state[to], state.input], notice: null, tip: null, focus: null, fresh: false });
  saveLink(input);
}
export const undo = () => step('past', 'future');
export const redo = () => step('future', 'past');

/** The plan as it is now, to come back to later whatever has happened since. */
export type Kept = Pick<State, 'input' | 'prices' | 'shown' | 'picked'>;
export const keep = (): Kept => { const { input, prices, shown, picked } = get(); return { input, prices, shown, picked }; };
/** Goes back to a kept plan, as one new step, so that can be undone as well. */
export function goBackTo({ input, prices, shown, picked }: Kept): void {
  if (!input) return browse();
  set({ prices });
  commit(input, { ...SETTLED, shown, picked });
}

export function showDesign(shown: DesignId): void {
  if (!get().draft && shown !== get().shown) show(get().input, { shown, picked: true });
}
export function changeProject(patch: Partial<Pick<ProjectInput, 'use' | 'retailKind' | 'condoUnitM2' | 'roomM2' | 'deedM2' | 'subdividedFromLarger'>>): void {
  const { input, site, prices } = get();
  if (!input) return;
  const next = { ...input, ...patch };
  const build = (use: UseType) => pricesFor({ governing: site!.governing, use }, prices).build;
  commit(site ? sameMoney(next, build(input.use), build(next.use)) : next);
}
export type PlanPatch = Partial<Pick<ProjectInput, 'use' | 'openPct' | 'shopFloors' | 'condoUnitM2' | 'roomM2'>> & { budget?: number };
/** The plan with other choices in it. `before` and `after` are the prices on each side of the change. */
function patched(input: ProjectInput, governing: Site['governing'], { budget, ...patch }: PlanPatch, before: Partial<Prices>, after = before): ProjectInput {
  const next = { ...input, ...patch };
  const build = (use: UseType, prices: Partial<Prices>) => pricesFor({ governing, use }, prices).build;
  return budget === undefined ? sameMoney(next, build(input.use, before), build(next.use, after)) : { ...next, floorCapM2: budget ? Math.max(1, Math.round(budget / build(next.use, after))) : 0 };
}
/** Several choices at once, as one step to undo. `budget` is baht for the building, 0 for no limit. */
export function changePlan(patch: PlanPatch, shown?: DesignId): void {
  const { input, site, prices } = get();
  if (input && site) commit(patched(input, site.governing, patch, prices), shown ? { shown, picked: true } : {});
}
/** What the plan would be with other choices, or with its main road another width. It changes nothing. */
export function tryPlan(patch: PlanPatch, more: { roadM?: number; prices?: Partial<Prices> } = {}): { input: ProjectInput; site: Site; designs: State['designs']; prices: Partial<Prices> } | null {
  const { input, site, prices } = get();
  if (!input || !site) return null;
  const after = { ...prices, ...more.prices };
  if (more.prices?.quality && more.prices.build === undefined) delete after.build;
  if (patch.use && patch.use !== input.use) { if (more.prices?.build === undefined) delete after.build; if (more.prices?.sale === undefined) delete after.sale; } // a price typed for one use says nothing about another
  let plan = patched(input, site.governing, patch, prices, after);
  const { name } = site.governing.road;
  if (more.roadM !== undefined) plan = { ...plan, edges: plan.edges.map((e) => (e.data.kind === 'road' && e.data.road.name === name ? { ...e, data: { kind: 'road', road: { ...e.data.road, rowWidthM: more.roadM! } } } : e)) };
  const s = solve(asSaved(plan), context, DESIGN_IDS);
  return s.ok ? { input: plan, site: s.site, designs: { A: s.a, B: s.b, C: s.c }, prices: after } : null;
}
/** Follows a slider. Nothing is saved until `endSlide`, so one slide is one step to undo. */
export function mix(patch: Partial<Pick<ProjectInput, 'openPct' | 'shopFloors' | 'floorCapM2'>>, shown: DesignId): void {
  const { input } = get();
  if (!input) return;
  slidFrom ??= get().shown;
  show({ ...input, ...patch }, { draft: { ...input, ...patch }, shown, picked: true, fresh: false }, true);
}
let slidFrom: DesignId | null = null;
export function endSlide(): void {
  const { draft, input, shown } = get();
  if (slidFrom === null || !draft || !input) return;
  slidFrom = null;
  if (draft.openPct === input.openPct && draft.shopFloors === input.shopFloors && draft.floorCapM2 === input.floorCapM2) show(input, { draft: null, shown });
  else commit(draft, { shown, picked: true });
}
export const setView = (patch: Partial<State['view']>) => set({ view: { ...get().view, ...patch } });
export const select = (selected: EdgeId | null) => set({ selected });

export const setHover = (hover: string | null) => { if (hover !== get().hover) set({ hover }); };
export const setTip = (tip: string | null) => { if (tip !== get().tip) set({ tip }); };

// ---- Looking around ----

/** Handles and rules are drawn on the map, so asking for them leaves the street. */
const offStreet = (): Partial<State> => (get().camera.look === 'street' ? { camera: { look: '3d', turn: 0, at: get().camera.at + 1 } } : {});
export const look = (to: Look) => set({ camera: { look: to, turn: 0, at: get().camera.at + 1 }, spinning: false });
export const turn = (degrees: number) => set({ camera: { ...get().camera, turn: degrees, at: get().camera.at + 1 }, spinning: false });
export const spin = (spinning: boolean) => { if (spinning !== get().spinning) set({ spinning }); };
export const setSun = (sun: State['sun']) => set({ sun, fresh: false, ...(sun ? {} : { shaded: null, sunLost: null }) });
/** Lights a rule up on the building, or puts it out when it is already lit. */
export const showRule = (rule: RuleId | null) => set({ rule: rule === get().rule ? null : rule, fresh: false, ...(rule && rule !== get().rule && offStreet()) });
/** The design now on the map. The panel's copy is a frame older during a drag. */
export const latestDesign = () => designs[get().shown];
export const setPrices = (patch: Partial<Prices>) => reprice({ ...get().prices, ...patch });
/** A better finish costs more, so the same budget pays for less floor space. */
export function setQuality(quality: Quality): void {
  const next = { ...get().prices, quality };
  delete next.build;
  reprice(next);
}
/** The budget is kept as floor space, so the space changes when building costs something else, and the money does not. */
const sameMoney = (p: ProjectInput, build: number, next: number): ProjectInput =>
  (p.floorCapM2 && build !== next ? { ...p, floorCapM2: Math.max(1, Math.round((p.floorCapM2 * build) / next)) } : p);
function reprice(next: Partial<Prices>): void {
  const { prices, input, site, past, future } = get();
  if (!site || !input) return set({ prices: next });
  // In every step that can be undone too, each with its own use. So this is no step of its own.
  const same = (p: ProjectInput): ProjectInput => {
    const now = sameMoney(p, ...([prices, next].map((x) => pricesFor({ governing: site.governing, use: p.use }, x).build) as [number, number]));
    return now === p ? p : asSaved(now);
  };
  set({ prices: next, past: past.map(same), future: future.map(same) });
  const now = same(input);
  if (now === input) return;
  show(now, { input: now });
  saveLink(now);
}
export const setPopup = (popup: State['popup']) => set({ popup });
export const setBare = (bare: boolean) => set({ bare, hover: null, ...(!bare && { spinning: false }) });
export const setPanels = (patch: Partial<Panels>) => set({ panels: { ...get().panels, ...patch } });
/** Opens a page of the results wherever they are now: folded away, on the other tab or in the sheet. */
export const openPage = (page: Panels['get']) => set({ drawer: get().calm ? (page === 'rules' || page === 'money' ? page : 'floors') : null,  bare: false, panels: { ...get().panels, right: false, tab: 'get', down: false, get: page } });
export const openLand = () => set({ drawer: get().calm ? 'next' : null,  bare: false, focus: null, panels: { ...get().panels, left: false, tab: 'choose', down: false, choose: 'land' } });

/** To the control of the road that decides the height. */
export const openRoad = () => set({ bare: false, focus: null, panels: { ...get().panels, left: false, tab: 'choose', down: false, choose: 'main' }, word: 'road' });

// ---- The second look ----

function readCalm(): boolean {
  try { return localStorage.getItem(CALM_KEY) === 'yes'; } catch { return false; }
}
/** Changes the look and nothing else: the plan, the view and the undo steps stay as they are. */
export function setCalm(calm: boolean): void {
  try { localStorage.setItem(CALM_KEY, calm ? 'yes' : 'no'); } catch { /* for this visit only */ }
  set({ calm, drawer: null, word: null, marks: [], seek: null, shaping: false, bare: false, focus: null, done: calm ? 'This is the calm look. To go back, press ··· at the top.' : 'This is the old look again.' });
}
export const setDrawer = (drawer: Drawer | null) => set({ drawer, focus: null, rule: null, ...(drawer && { bare: false }) });
export const setWord = (word: Word | null) => { if (word !== get().word) set({ word }); };
export const setMarks = (marks: readonly Mark[], seek: UseType | null) => set({ marks, seek });
export const zoomBy = (by: number) => set({ zoomed: { by, at: get().zoomed.at + 1 } });
export const setShaping = (shaping: boolean) => { if (shaping !== get().shaping) set({ shaping, selected: null, ...(shaping && offStreet()) }); };

// ---- Land ----

const local = (input: ProjectInput): Ring => input.edges.map((e) => toLocal(frame, e.a));
const piecesOf = (input: ProjectInput): Piece[] => (input.pieces ?? []).flatMap((id) => land.get(id) ?? []);

/** Sides are roads wherever the map has one beside them. Settings made on `before` are kept. */
function plotFrom(ring: Ring, pieces: readonly Piece[], before: ProjectInput | null = null): ProjectInput {
  const old = before?.edges.map((e) => ({ data: e.data, id: e.id, a: toLocal(frame, e.a), b: toLocal(frame, e.b) })) ?? [];
  const near = (p: Vec2, q: Vec2) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.02;
  const kept: (string | null)[] = [];
  const side = (i: number): Segment => [ring[i], ring[(i + 1) % ring.length]];
  const privateToo = !ring.some((_, i) => roadAlong(roads, side(i))); // land behind a gate still needs a way in
  const made = newProject(ring.map((v) => toLngLat(frame, v)), (i): EdgeKind => {
    const [a, b] = side(i);
    const same = old.find((e) => near(e.a, a) && near(e.b, b));
    kept.push(same?.id ?? null);
    if (same) return same.data;
    const road = roadAlong(roads, [a, b], { privateToo });
    if (!road) return { kind: 'neighbour', wall: 'openings' };
    const known = old.find((e) => e.data.kind === 'road' && e.data.road.name === road.name);
    return known?.data ?? { kind: 'road', road };
  });
  const main = kept.indexOf(before?.governingRoadEdge ?? '');
  return {
    ...made, pieces: pieces.map((p) => p.id), bought: (before?.bought ?? []).filter((id) => pieces.some((p) => p.id === id)),
    ...(before && { use: before.use, retailKind: before.retailKind, condoUnitM2: before.condoUnitM2, subdividedFromLarger: before.subdividedFromLarger, openPct: before.openPct, shopFloors: before.shopFloors, roomM2: before.roomM2, floorCapM2: before.floorCapM2 }),
    ...(main >= 0 && { governingRoadEdge: made.edges[main].id }),
  };
}

/** A fresh piece of land is always shown at an angle, however the last one was being looked at. */
const from3d = () => ({ camera: { look: '3d' as const, turn: 0, at: get().camera.at + 1 } });
/** New land: nothing chosen yet, and the building shown clear of any handles. */
const NEW_LAND = { rule: null, fresh: true, picked: false, shaping: false, prices: {} } as const;
const PAGES = () => ({ panels: { ...get().panels, choose: 'main', get: 'sum', tab: 'choose', down: false } as const });
const SETTLED = { mode: 'edit', points: [], selected: null, focus: null, hover: null } as const;
const SURROUNDS = 'That would close in land that belongs to somebody else, with no way out. Add that land first.';

/** Starts again with one whole piece of land, which still has to be bought unless it is `owned`. */
export function startWith(id: string, owned = false): void {
  const piece = land.get(id);
  if (!piece || piece.kind === 'protected') return;
  const { input } = get();
  const whole = join([piece]);
  if (!whole.ok) return set({ notice: 'This land goes all the way round somebody else\'s, so no plan can start with it.' });
  const made = { ...plotFrom(whole.ring, [piece]), bought: owned ? [] : [id] };
  const { seek } = get();
  commit(input ? { ...made, use: seek ?? input.use, retailKind: input.retailKind, condoUnitM2: input.condoUnitM2, roomM2: input.roomM2 } : { ...made, ...(seek && { use: seek }) }, { ...SETTLED, ...from3d(), ...NEW_LAND, ...PAGES(), drawer: null, word: null });
}

/** What a piece of land would give by itself, without putting it on the map. */
export function tryPiece(id: string, use: UseType): { site: Site; designs: State['designs'] } | null {
  const piece = land.get(id);
  const whole = piece && piece.kind !== 'protected' ? join([piece]) : null;
  if (!piece || !whole?.ok) return null;
  const s = solve({ ...plotFrom(whole.ring, [piece]), use }, context, DESIGN_IDS, 0);
  return s.ok ? { site: s.site, designs: { A: s.a, B: s.b, C: s.c } } : null;
}
const MAYBE_TOO_SMALL_M2 = 1000;
let tooSmall: ReadonlySet<string> | null = null;
/** The empty pieces that hold no building by themselves. Only the small ones need trying. */
export function holdNothing(): ReadonlySet<string> {
  return tooSmall ??= new Set(land.list.filter((p) => p.kind === 'empty' && p.areaM2 < MAYBE_TOO_SMALL_M2).flatMap((p) => {
    const tried = tryPiece(p.id, 'condo');
    return tried && Object.values(tried.designs).some((d) => d?.ok) ? [] : [p.id];
  }));
}

/** The plan zone a piece of land is in. */
export const zoneAt = (piece: Piece): ZoneAt => zoneOf(around, piece.ring);

/** Pieces that can be joined to the land now, and the off-limits ones beside it. */
export function besides(input: ProjectInput): Piece[] {
  return land.nextTo(input.pieces ?? []);
}

/** The plan with one more piece, or why it cannot be joined. */
function withPiece(input: ProjectInput, piece: Piece): ProjectInput | string {
  const all = [...piecesOf(input), piece];
  const joined = extend(local(input), piecesOf(input), piece);
  if (!joined.ok) return joined.why === 'SURROUNDS' ? SURROUNDS : 'Your plot does not reach that land yet. Pull its edge out to it first.';
  if (joined.ring.length > MAX_VERTICES) return 'That would make a shape with too many corners. Try another neighbour.';
  const plot = preparePlot(frame, joined.ring.map((v) => toLngLat(frame, v)), joined.ring);
  return plot.ok ? plotFrom(joined.ring, all, { ...input, bought: [...(input.bought ?? []), piece.id] }) : PROBLEMS[plot.problem];
}

export function addPiece(id: string): void {
  const { input, asks } = get();
  const piece = land.get(id);
  if (!input || !piece || piece.kind === 'protected' || input.pieces?.includes(id)) return;
  if (asks[id] === 'no') return set({ notice: 'The owner said no, so this land cannot be added. Change that answer first.' });
  const joined = withPiece(input, piece);
  if (typeof joined === 'string') return set({ notice: joined });
  commit(joined, { ...SETTLED, done: `Added ${pieceName(piece)}` });
}

// ---- What would get more ----

/** One change to the plan, and the design on the map before and after it. */
export interface Idea { land: Piece | null; road: { edge: EdgeId; name: string | null; widthM: number } | null; before: Design | null; after: Design }
const TRIED = 6; // neighbours worth trying
const WIDTH_STEPS = [10, 12, 16, 18]; // road widths at which some rule changes
const WIDER_M = 4;
let moving = false; // no trying out while the map moves, which would make it stutter
export const setMoving = (on: boolean) => { moving = on; };

/** Tries the neighbours and the guessed road widths one by one, with a pause after each so the page stays quick. */
export async function findIdeas(input: ProjectInput, id: DesignId, stop: AbortSignal): Promise<Idea[]> {
  const measured = (plan: ProjectInput) => {
    const s = solve(plan, context, id === 'B' ? ['A', 'B'] : [id]);
    const r = s.ok ? ofSolution(s, id) : null;
    return r?.ok ? r.design : null;
  };
  const { asks } = get();
  const next = besides(input).filter((p) => p.kind !== 'protected' && !p.site && (p.tallestM ?? 0) < HIGH_RISE_DECK_M && asks[p.id] !== 'no') // nobody sells a tower to be knocked down
    .sort((a, b) => (a.buildings ?? 0) - (b.buildings ?? 0) || b.areaM2 - a.areaM2).slice(0, TRIED);
  const seen = new Set<string | null>();
  const tries: { plan: () => ProjectInput | string; land: Piece | null; road: Idea['road'] }[] = next.map((piece) => ({ plan: () => withPiece(input, piece), land: piece, road: null }));
  for (const e of input.edges) {
    if (e.data.kind !== 'road' || e.data.road.widthSource !== 'estimate' || seen.has(e.data.road.name)) continue;
    const { name, rowWidthM } = e.data.road;
    seen.add(name);
    const widthM = WIDTH_STEPS.find((w) => w > rowWidthM) ?? rowWidthM + WIDER_M;
    tries.push({ plan: () => widerRoad(input, name, widthM), land: null, road: { edge: e.id, name, widthM } });
  }
  const pause = async () => { do await new Promise((done) => setTimeout(done, 20)); while (moving && !stop.aborted); };
  const before = measured(input);
  const m2 = (d: Design | null) => d?.metrics.gfaM2 ?? 0;
  const floors = (d: Design | null) => Math.max(0, ...(d?.buildings.map((b) => b.floors.length) ?? []));
  const found: Idea[] = [];
  for (const { plan, land: piece, road } of tries) {
    await pause();
    if (stop.aborted) return [];
    const made = plan();
    if (typeof made === 'string') continue;
    const after = measured(made);
    if (after && (m2(after) > 1.04 * m2(before) || (floors(after) > floors(before) && m2(after) > m2(before)))) found.push({ land: piece, road, before, after });
  }
  return found.sort((a, b) => m2(b.after) - m2(a.after));
}
/** What another choice, or a wrong guess of ours, would do to the plan. */
export interface Turn { name: string; use: UseType | null; design: Design | null; sum: Sum | null }
const USE_TURNS: readonly [UseType, string][] = [['condo', 'Homes instead'], ['mixed', 'Shops and homes instead'], ['office', 'Offices instead'], ['retail', 'Shops instead'], ['hotel', 'A hotel instead']];
const ROAD_ERROR_M = 2;

/** Works each one out by itself, with a pause in between so the page stays quick. */
export async function whatIf(input: ProjectInput, id: DesignId, stop: AbortSignal, each: (turn: Turn) => void): Promise<void> {
  const { prices } = get();
  const main = input.edges.find((e) => e.id === input.governingRoadEdge);
  const road = main?.data.kind === 'road' ? main.data.road : null;
  const cost = (use: UseType, typed: Partial<Prices>) => startPrices(main?.data.kind === 'road' ? main.data.road.name : null, use, typed.quality).build;
  const plans: [string, UseType | null, ProjectInput][] = [
    ...(road && road.rowWidthM > ROAD_ERROR_M + 1 ? [-ROAD_ERROR_M, ROAD_ERROR_M].map((by): [string, null, ProjectInput] => [
      `The road is ${road.rowWidthM + by} m wide, not ${road.rowWidthM}`, null,
      { ...input, edges: input.edges.map((e) => (e.data.kind === 'road' && e.data.road.name === road.name ? { ...e, data: { kind: 'road', road: { ...e.data.road, rowWidthM: road.rowWidthM + by } } } : e)) },
    ]) : []),
    ...USE_TURNS.filter(([use]) => use !== input.use).map(([use, name]): [string, UseType, ProjectInput] => [name, use, sameMoney({ ...input, use }, prices.build ?? cost(input.use, prices), cost(use, prices))]),
  ];
  for (const [name, use, plan] of plans) {
    do await new Promise((done) => setTimeout(done, 20)); while (moving && !stop.aborted);
    if (stop.aborted) return;
    const s = solve(plan, context, id === 'B' ? ['A', 'B'] : [id]);
    const r = s.ok ? ofSolution(s, id) : null;
    const design = r?.ok ? r.design : null;
    const typed = use ? { ...prices, build: undefined, sale: null } : prices; // a price typed for one use says nothing about another
    if (typed.build === undefined) delete typed.build;
    each({ name, use, design, sum: s.ok && design ? addUp(s.site, design, pricesFor(s.site, typed)) : null });
  }
}
const widerRoad = (input: ProjectInput, name: string | null, rowWidthM: number): ProjectInput => ({
  ...input, edges: input.edges.map((e) => (e.data.kind === 'road' && e.data.road.name === name && e.data.road.widthSource === 'estimate' ? { ...e, data: { kind: 'road', road: { ...e.data.road, rowWidthM } } } : e)),
});
/** Puts a wider road in the plan to see what it does. It stays marked as a guess. */
export function tryRoad(name: string | null, widthM: number): void {
  const { input } = get();
  if (input) commit(widerRoad(input, name, widthM), { done: `Trying ${name ?? 'the road'} at ${widthM} m. Undo to go back.` });
}

export function dropPiece(id: string, rest: Partial<State> = {}): void {
  const { input } = get();
  const piece = land.get(id);
  if (!input || !piece || !input.pieces?.includes(id)) return;
  const ring = without(local(input), piece);
  if (input.pieces.length < 2) return set({ ...rest, mode: 'browse', focus: null, notice: 'That was all your land. Pick another piece.' });
  if (!ring) return set({ ...rest, focus: null, done: null, notice: `${pieceName(piece)} is in the middle of your land, so it cannot be left out by itself. Remove the land around it first.` });
  const left = land.under(ring).filter((p) => p.id !== id && input.pieces!.includes(p.id));
  const lost = input.pieces.length - 1 - left.length;
  commit(plotFrom(ring, left, input), {
    ...SETTLED, ...rest,
    notice: lost > 0 ? `${lost === 1 ? 'One other piece was' : `${lost} other pieces were`} only joined through that land, so ${lost === 1 ? 'it is' : 'they are'} gone too.` : null,
  });
}

let named: Pick<SiteData, 'roads' | 'stations' | 'buildings' | 'land'> | null = null;
let places: Place[] | null = null;
/** Everything that can be looked up by name, listed the first time somebody types. */
export function allPlaces(): readonly Place[] {
  if (places || !named) return places ?? [];
  const inside = (line: readonly LngLat[]): Vec2[][] => { // streets run on past the area we know
    const runs: Vec2[][] = [[]];
    for (const p of line) if (isMapped(p)) runs.at(-1)!.push(toLocal(frame, p)); else if (runs.at(-1)!.length) runs.push([]);
    return runs;
  };
  const outline = (g: { type: string; coordinates: unknown }) => {
    let c = g.coordinates as unknown[];
    while (Array.isArray((c[0] as unknown[])?.[0])) c = c[0] as unknown[];
    return inside((typeof c[0] === 'number' ? [c] : c) as unknown as LngLat[]);
  };
  return places = makePlaces(
    named.roads.features.map(({ properties: p, geometry }) => ({ id: p.id, name: p.name, also: p.nameTh, lines: inside(geometry.coordinates as unknown as LngLat[]) })),
    named.stations.features.map(({ properties: p, geometry }) => ({ id: p.id, name: `${p.station} ${p.system} station`, also: p.ref, lines: outline(geometry) })),
    [...named.land.features, ...named.buildings.features].filter((f) => !/ (BTS|MRT) station$/i.test(f.properties.name ?? ''))
      .map(({ properties: p, geometry }) => ({ id: p.id, name: p.name, lines: outline(geometry) })),
  );
}
/** The mapped buildings with their heights, for the drawing of the skyline. */
export const buildingsAround = () => (named?.buildings.features ?? []).map((f) => ({
  id: f.properties.id, name: f.properties.name, topM: f.properties.height, guessed: f.properties.heightSource === 'default',
  ring: ((f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates.flatMap((p) => p[0])) as unknown as LngLat[]).map((p) => toLocal(frame, p)),
}));
export const setNear = (near: Place | null) => set({ near, hover: null });

/** Opens what we know about a piece, or says why there is nothing to know. */
export function inspect(id: string | null): void {
  if (!id) return set({ focus: null, tip: 'That is a road or water. Nobody can build there.' });
  const { input, mode } = get();
  if (mode === 'browse' && land.get(id)?.kind === 'empty') return startWith(id);
  if (mode === 'edit' && input?.pieces?.includes(id)) return set({ focus: null, tip: null, selected: null });
  set({ focus: id, tip: null, notice: null });
}
export const closeFocus = () => set({ focus: null });

function readAsks(): Record<string, Ask> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(ASKS_KEY) ?? '{}');
    return Object.fromEntries(Object.entries(saved as object).filter(([, v]) => ['asked', 'yes', 'no'].includes(v as string)));
  } catch {
    return {}; // storage switched off or damaged: start clean
  }
}
/** Notes an owner's answer. A no takes the land out of the plan. */
export function setAsk(id: string, ask: Ask): void {
  const asks = { ...get().asks, [id]: ask };
  if (ask === 'none') delete asks[id];
  try { localStorage.setItem(ASKS_KEY, JSON.stringify(asks)); } catch { /* kept for this visit only */ }
  set({ asks });
  if (ask === 'no' && get().input?.pieces?.includes(id)) dropPiece(id, { focus: null, done: 'The owner said no, so that land is out of your plan' });
}

let allowedFor = '';
let allowed: Region = [];
function allowedGround(input: ProjectInput): Region {
  const key = (input.pieces ?? []).join();
  if (key !== allowedFor) [allowedFor, allowed] = [key, ground(piecesOf(input))];
  return allowed;
}

/** What stops a corner from being pulled to a spot outside the land. */
function barrier(at: Vec2, input: ProjectInput): string {
  const piece = land.at(at);
  if (!piece) return 'That is a road or water, so your land stops here';
  if (input.pieces?.includes(piece.id)) return 'A side would cut across land that is not yours';
  if (piece.kind === 'protected') return `Off limits: ${piece.name ?? NO_GO[piece.why!]}`;
  return `${pieceName(piece)} is not your land. Click it if you want to buy it`;
}

/** Corner `i` moved towards `to`, as far as the land allows. */
export function pullCorner(base: ProjectInput, i: number, to: LngLat): { input: ProjectInput; tip: string | null } {
  if (!base.pieces?.length) return { input: moveVertex(base, i, to), tip: null };
  const want = toLocal(frame, to);
  const got = holdCorner(local(base), i, want, allowedGround(base));
  const short = Math.hypot(got[0] - want[0], got[1] - want[1]) > 1.5;
  return { input: moveVertex(base, i, toLngLat(frame, got)), tip: short ? barrier(want, base) : null };
}

/** Saves a corner where it was let go. A pull that leads nowhere puts the land back as it was. */
export function dropCorner(base: ProjectInput, i: number, to: LngLat): void {
  const { input, tip } = pullCorner(base, i, to);
  const ring = local(input);
  const n = ring.length;
  const added = n > (get().input?.edges.length ?? n) && distanceToSegment(ring[i], [ring[(i + n - 1) % n], ring[(i + 1) % n]]) < 0.3;
  const crossed = findRingProblem(snapRing(ring)) !== null;
  if (!added && !crossed) return commit(input, { tip });
  show(get().input, { draft: null, tip: tip ?? (crossed ? 'The sides of your land cannot cross' : null) });
}

// ---- Drawing ----

export const browse = () => set({ mode: 'browse', drawer: null, word: null, ...(get().calm && { sun: null, shaded: null, sunLost: null }), shaping: false, points: [], notice: null, tip: null, focus: null, selected: null, spinning: false });
export const startDrawing = () => set({ mode: 'draw', drawer: null, word: null, points: [], notice: null, tip: null, focus: null, hover: null, selected: null, spinning: false });
export const backToLand = () => { if (get().input) set({ mode: 'edit', drawer: null, word: null, points: [], notice: null, tip: null, focus: null, hover: null, ...from3d() }); };
export function addPoint(p: LngLat): void {
  const { points } = get();
  if (points.length >= MAX_VERTICES) set({ notice: `A plot can have up to ${MAX_VERTICES} corners.` });
  else set({ points: [...points, p], notice: null });
}
export const removeLastPoint = () => set({ points: get().points.slice(0, -1), notice: null });
export const movePoint = (i: number, to: LngLat) => set({ points: get().points.map((p, k) => (k === i ? to : p)), notice: null });

const NOT_YOURS = {
  SURROUNDS: 'That shape goes all the way round a road or land you cannot have. Draw it beside that instead.',
  NOTHING: 'That shape is on a road or on land nobody can buy. Try another spot.',
} as const;
/** What a drawing would give, before anybody presses Done. */
export interface Outlined { ring: Ring; keep: Ring | null; m2: number; lostM2: number; lost: string[]; problem: string | null }
export function outlined(points: readonly LngLat[]): Outlined | null {
  if (points.length < 3) return null;
  const plot = preparePlot(frame, points, points);
  if (!plot.ok) return { ring: points.map((p) => toLocal(frame, p)), keep: null, m2: 0, lostM2: 0, lost: [], problem: PROBLEMS[plot.problem] };
  const cut = trim(land, plot.ring);
  if (!cut.ok) return { ring: plot.ring, keep: null, m2: 0, lostM2: signedArea(plot.ring), lost: [], problem: NOT_YOURS[cut.why] };
  return { ring: plot.ring, keep: cut.ring, m2: signedArea(cut.ring), lostM2: cut.lostM2, lost: cut.lost.map((p) => p.name ?? NO_GO[p.why!]), problem: null };
}
/** The nearest border of a piece of land within reach of a spot, its corners first. Null when there is none. */
export function snapped(p: Vec2, reachM: number): Vec2 | null {
  let [corner, side]: { at: Vec2; d: number }[] = [{ at: p, d: reachM }, { at: p, d: reachM }];
  for (const { ring, holes } of land.list) for (const r of [ring, ...holes]) r.forEach((a, i) => {
    const b = r[(i + 1) % r.length];
    if (Math.min(a[0], b[0]) > p[0] + reachM || Math.max(a[0], b[0]) < p[0] - reachM || Math.min(a[1], b[1]) > p[1] + reachM || Math.max(a[1], b[1]) < p[1] - reachM) return;
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    const on: Vec2 = [a[0] + t * dx, a[1] + t * dy];
    const [c, s] = [Math.hypot(a[0] - p[0], a[1] - p[1]), Math.hypot(on[0] - p[0], on[1] - p[1])];
    if (c < corner.d) corner = { at: a, d: c };
    if (s < side.d) side = { at: on, d: s };
  });
  return corner.d < reachM ? corner.at : side.d < reachM ? side.at : null;
}

/** Cuts roads and off-limits land out of a shape from anywhere: drawn by hand or from a link. */
function settle(ring: Ring, before: ProjectInput | null, rest: Partial<State>): boolean {
  const cut = trim(land, ring);
  if (!cut.ok) {
    set({ notice: NOT_YOURS[cut.why] });
    return false;
  }
  if (cut.ring.length > MAX_VERTICES) {
    set({ notice: 'What is left of that shape has too many corners. Try a simpler one.' });
    return false;
  }
  const names = cut.lost.map((p) => p.name ?? NO_GO[p.why!]);
  commit(cut.lostM2 || !before ? plotFrom(cut.ring, cut.pieces, before) : { ...before, pieces: cut.pieces.map((p) => p.id), bought: (before.bought ?? []).filter((id) => cut.pieces.some((p) => p.id === id)) }, {
    ...SETTLED, ...from3d(), ...rest,
    notice: cut.lostM2 ? `We cut out the part on ${names.length ? `land you cannot have (${names.join(', ')})` : 'roads or water'}.` : null,
  });
  return true;
}

/** Goes straight to the plot from corners somebody typed or opened. */
export function startWithCorners(points: readonly LngLat[]): void {
  set({ points: points.slice(0, MAX_VERTICES + 1) });
  finishDrawing();
}

export function finishDrawing(): void {
  const { points } = get();
  if (points.length < 3) return set({ notice: 'A plot needs at least three corners.' });
  if (points.length > MAX_VERTICES) return set({ points: [], notice: `A plot can have up to ${MAX_VERTICES} corners.` });
  const plot = preparePlot(frame, points, points);
  if (!plot.ok) return set({ notice: PROBLEMS[plot.problem] });
  settle(plot.ring, null, { ...NEW_LAND, ...PAGES() });
}

// ---- Edges ----

export function removeCorner(i: number): void {
  const { input } = get();
  if (!input || input.edges.length <= 3) return;
  const next = removeVertex(input, i);
  const roadsOf = (p: ProjectInput) => p.edges.filter((e) => e.data.kind === 'road');
  const [only, ...more] = roadsOf(input);
  const [left] = roadsOf(next);
  const ring = local(next);
  if (next.pieces?.length && !isWithin(signedArea(ring) > 0 ? ring : [...ring].reverse(), allowedGround(next))) {
    return set({ tip: 'Without that corner you would take land that is not yours' });
  }
  const moved = only && !more.length && left && (left.a !== only.a || left.b !== only.b);
  commit(next, moved ? {
    notice: `Side ${next.edges.indexOf(left) + 1} is now the road side. Check that it still runs along the road.`,
  } : {});
}

export function changeEdge(id: EdgeId, to: 'road' | 'openings' | 'blank'): void {
  const { input } = get();
  const edge = input?.edges.find((e) => e.id === id);
  if (!input || !edge) return;
  const segment: Segment = [toLocal(frame, edge.a), toLocal(frame, edge.b)];
  commit(setEdgeKind(input, id, to === 'road'
    ? { kind: 'road', road: roadAlong(roads, segment, { anyDistance: true, privateToo: true }) ?? UNKNOWN_ROAD }
    : { kind: 'neighbour', wall: to }), { selected: id });
}

/** Changes a road along its whole frontage, so a road split over several edges stays one road. */
export function changeRoad(id: EdgeId, patch: Partial<RoadInfo>): void {
  const { input, solution } = get();
  if (!input) return;
  const ids = solution?.ok ? solution.edgeIds : [];
  const front = solution?.ok ? solution.site.fronts.find((f) => f.edges.some((i) => ids[i] === id)) : undefined;
  const affected = new Set(front ? front.edges.map((i) => ids[i]) : [id]);
  const road = input.edges.find((e) => e.id === id)?.data;
  const name = road?.kind === 'road' ? road.road.name : null;
  if (name && patch.rowWidthM !== undefined) for (const e of input.edges) if (e.data.kind === 'road' && e.data.road.name === name) affected.add(e.id); // one road may touch the land in two places, and has one width
  commit({
    ...input,
    edges: input.edges.map((e) =>
      affected.has(e.id) && e.data.kind === 'road' ? { ...e, data: { kind: 'road', road: { ...e.data.road, ...patch } } } : e),
  });
}

export function chooseGoverning(id: EdgeId): void {
  const { input } = get();
  if (input) commit({ ...input, governingRoadEdge: id });
}

// ---- Start-up ----

export function openLink(): void {
  const text = /^#p=(.+)$/.exec(window.location.hash)?.[1];
  if (!text) return;
  const input = decodeProject(text);
  if (!input) return set({ notice: 'This link is damaged, so no plot was loaded.' });
  const plot = preparePlot(frame, input.edges.map((e) => e.a), input.edges);
  if (plot.ok) settle(plot.ring, input, NEW_LAND);
  else set({ notice: PROBLEMS[plot.problem] });
}

export function loadContext(data: SiteData): void {
  around = makeSurroundings(frame, data.zones.features, data.water.features);
  context = { frame, stations: data.stations.features.map(({ geometry }) => ({ geometry })), around };
  roads = indexRoads(frame, data.roads.features.map((f) => ({
    properties: f.properties, geometry: { coordinates: f.geometry.coordinates },
  })));
  land = makeLand(frame, data.land.features);
  places = null;
  tooSmall = null;
  named = data;
  set({ ready: true });
  openLink();
}

/** A low building on Asok Montri Road, well inside พ.5, where both a tower and low blocks fit. */
export const EXAMPLE_ID = 'way/1038720209';
