// The demo: the app plays itself for about a minute and a half, one scene running on into the next. A pointer shows what is pressed. It works on
// the example plot, and puts everything back afterwards. It starts by itself once, on the first visit.
import { create } from 'zustand';
import { ask, newTalk, setOpen, useChat } from '../chat/chat.ts';
import { askable } from '../chat/quick.ts';
import {
  addPiece, addPoint, browse, changePlan, commit, endSlide, EXAMPLE_ID, frame, goBackTo, keep, land, look, mix, setBare, setNear, setShaping, setSun, showDesign, showRule, spin, startDrawing, startWith, useStore,
} from '../state/store.ts';
import type { Kept } from '../state/store.ts';
import { toLngLat } from '../geom/projection.ts';
import type { Vec2 } from '../geom/types.ts';
import { onScreen } from '../render/plotMap.ts';
import { PANELS, sizeOf, uiScale } from '../state/layout.ts';
import type { Panels } from '../state/layout.ts';
import { NAME } from './Brand.tsx';
import { endTour } from './tour.ts';

const SEEN_KEY = 'plot-demo';
const NEXT_DOOR = 'way/1038720205'; // beside the example, with a low building
export const STILL = window.matchMedia('(prefers-reduced-motion: reduce)').matches; // then nothing moves by itself, and Next goes on
const TOUCH = window.matchMedia('(pointer: coarse)').matches;
const s = useStore.getState;

/** What the pointer points at: something on the page, or a spot in the window that may move along with the map. */
export type Spot = string | (() => readonly [number, number] | null);
/** What a scene can use. Everything here waits along while the demo is paused. */
interface Stage {
  wait: (ms: number) => Promise<void>;
  during: (ms: number, at: (share: number) => void) => Promise<void>; // starts and stops gently
  ring: (at: string | null) => void;
  point: (at: Spot) => Promise<void>; // the pointer goes there
  press: (at: Spot, act: () => void) => Promise<void>;
  drag: (slider: string, ms: number, act: (share: number) => void) => Promise<void>;
}
export const PARTS = ['Land', 'Building', 'Checks', 'Share'] as const;
/** `low` is for a phone: the card then lies at the bottom, as the scene is about the map and not the panel.
 * `on` is the page the scene needs: the land, the building with its panels, or the building by itself. */
interface Scene { part: number; title: string; text: string; ms: number; on?: 'land' | 'bare'; low?: true; panels?: Partial<Panels>; at?: string; act?: (stage: Stage) => Promise<void> | void }

const middleOf = (ring: readonly Vec2[]): Vec2 => ring.reduce((sum, p) => [sum[0] + p[0] / ring.length, sum[1] + p[1] / ring.length] as Vec2, [0, 0] as Vec2);
const spotOf = (p: Vec2): Spot => () => onScreen.of?.(toLngLat(frame, p)) ?? null;
/** Two big empty plots that nothing lies over, so the pointer can go from one to the other. */
function twoPlots(): { id: string; at: Vec2 }[] {
  const phone = sizeOf(window.innerWidth) === 'phone';
  const free = (at: Vec2) => {
    const spot = onScreen.of?.(toLngLat(frame, at));
    return !!spot && spot[0] > (phone ? 40 : 440 * uiScale()) && spot[0] < window.innerWidth - 80 && spot[1] > 110 && spot[1] < window.innerHeight * (phone ? 0.42 : 0.62);
  };
  const list = land.list.filter((p) => p.kind === 'empty').sort((a, b) => b.areaM2 - a.areaM2).map((p) => ({ id: p.id, at: middleOf(p.ring) })).filter((p) => free(p.at));
  const far = list.find((p) => Math.hypot(p.at[0] - list[0].at[0], p.at[1] - list[0].at[1]) > 250);
  return [...list.slice(0, 1), ...(far ? [far] : [])];
}

export const SCENES: readonly Scene[] = [
  { part: 0, title: `Welcome to ${NAME}`, text: 'Pick a piece of land in Bangkok and see what you could build on it.', ms: 6000, low: true, on: 'bare' },
  { part: 0, title: 'Find empty land', text: 'Green plots look empty. Red ones are off limits.', ms: 6500, low: true, on: 'land',
    act: async ({ wait, point }) => {
      await wait(1500);
      for (const { id, at } of twoPlots()) { await point(spotOf(at)); useStore.setState({ hover: id }); await wait(900); }
      useStore.setState({ hover: null });
    } },
  { part: 0, title: 'Or draw your own', text: 'Click each corner. It snaps to the edge of the land.', ms: 7500, low: true, on: 'land',
    act: async ({ wait, press }) => {
      const ring = land.get(EXAMPLE_ID)?.ring ?? [];
      startDrawing();
      setNear({ id: EXAMPLE_ID, name: 'Say this is yours', kind: 'building', lines: [ring], at: middleOf(ring), words: [], names: [] }); // the map goes there
      const corners = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([x, y]) => ring.reduce((a, b) => (b[0] * x + b[1] * y > a[0] * x + a[1] * y ? b : a)));
      await wait(1900);
      for (const c of new Set(corners)) await press(spotOf(c), () => addPoint(toLngLat(frame, c)));
    } },
  { part: 1, title: 'See what fits', text: `The blue shape is the most the law allows. ${TOUCH ? 'Turn it with two fingers.' : 'Turn it with two fingers, or drag with the right mouse button.'}`, ms: 6800, low: true },
  { part: 1, title: 'Compare three designs', text: 'The same land, built tall, low or in steps.', ms: 7500, at: '.designs',
    act: async ({ wait, press }) => {
      await wait(500);
      for (const [n, id] of [[2, 'B'], [3, 'C'], [1, 'A']] as const) { await press(`.designs label:nth-of-type(${n})`, () => showDesign(id)); await wait(900); }
    } },
  { part: 1, title: 'Choose what it is for', text: 'Homes, offices, shops or a hotel. Each has its own rules.', ms: 7500, panels: { tab: 'choose' }, at: '.uses',
    act: async ({ wait, press }) => {
      await wait(500);
      for (const [n, use] of [[5, 'hotel'], [2, 'office'], [1, 'condo']] as const) { await press(`.uses label:nth-of-type(${n})`, () => changePlan({ use }, 'A')); await wait(900); }
    } },
  { part: 1, title: 'Set your budget and garden', text: 'Slide, and the building follows your hand.', ms: 9000, panels: { tab: 'choose' }, at: '.mix[data-kind=budget]',
    act: async ({ wait, drag, ring }) => {
      await wait(400);
      const most = s().mostM2?.A ?? 0;
      const budget = (k: number) => mix({ floorCapM2: k <= 0 ? 0 : Math.round(most * (1 - 0.45 * k)) }, 'A');
      if (most) { await drag('Budget to build', 1500, budget); await wait(500); await drag('Budget to build', 1100, (k) => budget(1 - k)); }
      ring('.mix[data-kind=garden]');
      const from = s().input?.openPct ?? 0;
      const least = from || Math.round(s().least?.A ? s().least!.A * 100 : 0);
      const garden = (k: number) => mix({ openPct: k <= 0 ? from : Math.round(least + (72 - least) * k) }, 'A');
      await drag('Building or garden', 1500, garden); await wait(500); await drag('Building or garden', 1100, (k) => garden(1 - k));
    } },
  { part: 1, title: 'Add the land next door', text: 'More land can mean a bigger building, if the owner would sell.', ms: 7500, panels: { tab: 'choose', choose: 'land' }, at: '.mine',
    act: async ({ wait, press }) => {
      await wait(900);
      await press(`[data-piece="${NEXT_DOOR}"]`, () => addPiece(NEXT_DOOR));
      look('3d'); // back far enough for the bigger building
      sway();
    } },
  { part: 2, title: 'Every rule is checked', text: 'Press one to see it on the building and read the law.', ms: 7000, panels: { tab: 'get', get: 'rules' }, at: '.fold-rules',
    act: async ({ wait, press }) => { await wait(700); await press('[data-rule=HEIGHT_2H]', () => { if (s().rule !== 'HEIGHT_2H') showRule('HEIGHT_2H'); }); } },
  { part: 2, title: 'What it costs', text: 'And what it must sell for. Prices are our guess, so put in your own.', ms: 6000, panels: { tab: 'get', get: 'money' }, at: '.fold-money' },
  { part: 2, title: 'Follow the sun', text: 'See whose light your building takes, hour by hour.', ms: 8500, low: true, at: '.sunbar',
    act: async ({ wait, press, drag }) => {
      await wait(300);
      await press('.viewbar .sunny', () => setSun({ season: 'dec', hour: 8 }));
      await wait(500);
      await drag('Time of day', 4200, (k) => setSun({ season: 'dec', hour: 8 + Math.round(20 * 8.5 * k) / 20 }));
    } },
  { part: 2, title: 'Stand in the street', text: 'Look up at it from the pavement, or see a photo of today.', ms: 7500, low: true,
    act: async ({ wait, press, during }) => {
      await wait(300);
      await press('.viewbar button:nth-of-type(3)', () => look('street'));
      useDemo.setState({ hand: null });
      await wait(1200);
      let was = 0;
      await during(4200, (k) => { // a slow look to one side, as a hand on a trackpad would
        const to = 260 * Math.sin(k * Math.PI);
        document.querySelector('.street .eye')?.dispatchEvent(new WheelEvent('wheel', { deltaX: to - was, bubbles: true, cancelable: true }));
        was = to;
      });
    } },
  { part: 3, title: 'Just ask', text: 'Ask anything, or say what to change, like “make it a hotel”.', ms: 7000, at: '.askbar',
    act: async ({ wait, press }) => {
      const talking = useChat.getState().said.length > 0;
      const [q] = askable();
      await wait(300);
      await press('.askbar', () => { if (talking) setOpen(true); else void ask(q); });
      useDemo.setState({ hand: null });
    } },
  { part: 3, title: 'Take it with you', text: 'Send a link, or save a report, a spreadsheet or a 3D model.', ms: 6500, low: true,
    act: async ({ wait, press }) => { await wait(300); await press(SHARE, () => openMenu(true)); } },
];
const SHARE = '.actions .share > button, .actions .more > button';
const openMenu = (open: boolean) => { const el = document.querySelector<HTMLElement>(SHARE); if (el && (el.getAttribute('aria-expanded') === 'true') !== open) el.click(); };

const wasSeen = () => { try { return localStorage.getItem(SEEN_KEY) !== null; } catch { return true; } }; // where nothing can be kept, it would come back every time
/** `at` is the scene, one past the last for the end card, and null while there is no demo. */
export const useDemo = create<{ at: number | null; paused: boolean; ring: string | null; hand: Spot | null; down: boolean; replay: boolean }>(() => ({ at: null, paused: false, ring: null, hand: null, down: false, replay: false }));
const get = useDemo.getState;

let run = 0; // goes up with every scene, so an older one knows that it is over
let before: (Kept & { state: Partial<ReturnType<typeof s>>; talked: boolean }) | null = null;
let example: Kept | null = null;

/** The app as a scene expects to find it. What is right already is left alone, so one scene runs on into the next. */
function tidy({ on, panels, low }: Pick<Scene, 'on' | 'panels' | 'low'>): void {
  useStore.setState({ cinema: low ? 'low' : 'high' });
  endSlide();
  setShaping(false);
  openMenu(false);
  if (s().sun) setSun(null);
  if (!before?.talked && useChat.getState().said.length) newTalk(); else setOpen(false);
  if (on !== 'land') {
    if (!example) {
      startWith(EXAMPLE_ID, true);
      changePlan({ use: 'condo' }, 'A');
      example = keep();
    } else if (s().mode !== 'edit' || s().shown !== example.shown || JSON.stringify(s().input) !== JSON.stringify(example.input)) goBackTo(example);
    if (s().camera.look !== '3d') look('3d');
  }
  useStore.setState({ rule: null, focus: null, hover: null, popup: null, notice: null, tip: null, done: null, fresh: false, points: [], panels: { ...PANELS, ...panels } });
  if (s().bare !== (on === 'bare')) setBare(on === 'bare');
  if (on === 'land' && s().mode !== 'browse') browse();
  if (s().near) setNear(null);
  sway();
}
/** The camera moves a little all the time, except over the land, in the street and while the demo is paused. */
const sway = () => spin(!STILL && !get().paused && s().mode === 'edit' && s().camera.look === '3d');

let gone = 0; // of the scene that is on, in ms
/** How far each part has come, from 0 to 1. */
export function partsDone(): number[] {
  const { at } = get();
  return PARTS.map((_, part) => {
    const all = SCENES.map((x, i) => ({ ms: x.ms, part: x.part, done: at === null ? 0 : i < at ? 1 : i > at ? 0 : STILL ? 1 : Math.min(1, gone / x.ms) })).filter((x) => x.part === part);
    return all.reduce((sum, x) => sum + x.ms * x.done, 0) / all.reduce((sum, x) => sum + x.ms, 0);
  });
}

const [GO_MS, PRESS_MS] = [720, 170]; // the pointer on its way, and pressing
async function play(at: number): Promise<void> {
  const mine = ++run;
  const scene = SCENES[at];
  gone = 0;
  useDemo.setState({ at, ring: scene?.at ?? null, hand: null, down: false });
  const over = Symbol('over');
  const wait = async (ms: number) => {
    for (const until = gone + ms; gone < until;) {
      const from = performance.now();
      await new Promise((done) => setTimeout(done, Math.min(40, until - gone)));
      if (mine !== run) throw over;
      if (!get().paused) gone += performance.now() - from;
    }
  };
  const during: Stage['during'] = async (ms, act) => {
    let last = performance.now();
    for (const from = gone; !STILL && gone < from + ms;) {
      act((1 - Math.cos(Math.PI * Math.min(1, (gone - from) / ms))) / 2);
      const now = await new Promise<number>(requestAnimationFrame); // in step with the screen
      if (mine !== run) throw over;
      if (!get().paused) gone += Math.min(100, Math.max(0, now - last));
      last = now;
    }
    act(1);
  };
  const point: Stage['point'] = async (hand) => { if (STILL) return; useDemo.setState({ hand }); await wait(GO_MS); };
  const press: Stage['press'] = async (spot, act) => {
    await point(spot);
    useDemo.setState({ down: true });
    await wait(STILL ? 0 : PRESS_MS);
    act();
    useDemo.setState({ down: false });
    await wait(STILL ? 0 : PRESS_MS);
  };
  const drag: Stage['drag'] = async (name, ms, act) => {
    const slider = `input[type=range][aria-label="${name}"]`;
    if (get().hand !== slider) await point(slider);
    useDemo.setState({ down: true });
    await during(ms, act);
    endSlide();
    useDemo.setState({ down: false });
  };
  try {
    const framed = () => [s().mode, s().bare, sizeOf(window.innerWidth) === 'phone' && s().cinema].join();
    const was = framed();
    tidy(scene ?? { on: 'bare', low: true });
    if (was !== framed() && s().mode === 'edit') { // once the page has made room, the building comes to the middle of it
      await wait(60);
      look('3d');
      sway();
    }
    if (!scene) return;
    await scene.act?.({ wait, during, point, press, drag, ring: (ring) => useDemo.setState({ ring }) });
    if (STILL) return;
    await wait(Math.max(900, scene.ms - gone)); // time to take in how it ended
    void play(at + 1);
  } catch (e) { if (e !== over) { console.error(e); if (mine === run) endDemo(); } }
}

export function startDemo(): void {
  if (get().at !== null || s().calm) return;
  try { localStorage.setItem(SEEN_KEY, 'seen'); } catch { /* it cannot be kept */ }
  endTour(); // one guide is enough, so the other is no longer offered
  const { past, future, view, panels, sun, camera, mode, near } = s();
  before = { ...keep(), state: { past, future, view, panels, sun, mode, near }, talked: useChat.getState().said.length > 0 };
  before.state.camera = camera;
  example = null;
  useStore.setState({ view: { envelope: true, context: true, sizes: true, evening: false, colour: view.colour }, seek: null });
  useDemo.setState({ paused: false, replay: before.input !== null });
  void play(0);
}
/** Starts by itself for somebody who is new and did not come for a plan of someone else. */
export function firstVisit(): void {
  if (!wasSeen() && !s().input && s().mode === 'browse' && !window.location.hash) startDemo();
}
export const goToPart = (part: number) => goToScene(SCENES.findIndex((x) => x.part === part));
export const goToScene = (at: number) => { useDemo.setState({ paused: false }); void play(Math.max(0, Math.min(SCENES.length, at))); };
export const setPaused = (paused: boolean) => { useDemo.setState({ paused }); sway(); };

/** Stops, puts back what was there before, and then does what was chosen. */
export function endDemo(then?: () => void): void {
  if (get().at === null || !before) return;
  run++;
  tidy({ on: 'land' });
  useStore.setState({ cinema: null });
  const { state, talked: _, ...plan } = before;
  if (plan.input) {
    goBackTo(plan);
    const at = state.camera?.look === 'street' ? '3d' : state.camera?.look ?? '3d';
    useStore.setState({ ...state, camera: s().camera });
    if (state.mode === 'edit') look(at); else if (state.mode === 'browse') browse();
  } else {
    commit(null, { shown: 'A', picked: false, prices: {}, mode: 'browse' });
    useStore.setState({ past: [], future: [], view: state.view!, panels: state.panels! });
    look('above'); // straight down, so no building hides an empty plot
  }
  before = null;
  useDemo.setState({ at: null, paused: false, ring: null, hand: null, down: false });
  then?.();
}
