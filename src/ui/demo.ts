// The demo: the app plays itself for about a minute and a half, one short scene for each thing it can do. It works on the example plot, and puts
// everything back afterwards. It starts by itself once, on the first visit.
import { create } from 'zustand';
import { ask, newTalk, setOpen, useChat } from '../chat/chat.ts';
import { askable } from '../chat/quick.ts';
import {
  addPiece, addPoint, browse, changePlan, commit, endSlide, EXAMPLE_ID, frame, goBackTo, keep, land, look, mix, openLand, openPage, setBare, setNear, setPanels, setShaping, setSun, showDesign, showRule, spin, startDrawing, startWith, useStore,
} from '../state/store.ts';
import type { Kept } from '../state/store.ts';
import { toLngLat } from '../geom/projection.ts';
import { endTour } from './tour.ts';

const SEEN_KEY = 'plot-demo';
/** How slowly it plays. The times in the scenes are for 1, which is too fast to read and watch at once. */
export const PACE = 1.5;
const NEXT_DOOR = 'way/1038720205'; // beside the example, with a low building
export const STILL = window.matchMedia('(prefers-reduced-motion: reduce)').matches; // then nothing moves by itself, and Next goes on
const TOUCH = window.matchMedia('(pointer: coarse)').matches;
const s = useStore.getState;

/** What a scene can use: a pause that waits along when the demo is paused, something that runs for a while, and the ring. */
interface Stage { wait: (ms: number) => Promise<void>; during: (ms: number, at: (share: number) => void) => Promise<void>; ring: (at: string | null) => void }
/** `top` is for a phone: the card then goes over the map, as the scene is about the panel below it. */
interface Scene { title: string; text: string; ms: number; at?: string; land?: true; top?: true; act?: (on: Stage) => Promise<void> | void }

export const SCENES: readonly Scene[] = [
  { title: 'Find land', text: 'Green plots look empty. Red ones are off limits. Pick one, or search for a street.', ms: 4500, at: '.panel.start .lands', land: true, top: true },
  { title: 'Or draw your own', text: 'Click each corner. They snap to the borders of the land.', ms: 5000, land: true,
    act: async ({ wait }) => {
      const ring = land.get(EXAMPLE_ID)?.ring ?? [];
      startDrawing();
      const middle = ring.reduce((sum, p) => [sum[0] + p[0] / ring.length, sum[1] + p[1] / ring.length] as [number, number], [0, 0] as [number, number]);
      setNear({ id: EXAMPLE_ID, name: 'Say this is yours', kind: 'building', lines: [ring], at: middle, words: [], names: [] }); // the map goes there
      const corners = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([x, y]) => ring.reduce((a, b) => (b[0] * x + b[1] * y > a[0] * x + a[1] * y ? b : a)));
      await wait(1300);
      for (const c of new Set(corners)) { addPoint(toLngLat(frame, c)); await wait(600); }
    } },
  { title: 'See what fits', text: `The blue shape is the legal limit. Turn the view with two fingers${TOUCH ? '' : ' or the right mouse button'}.`, ms: 4500,
    act: async ({ wait }) => { look('3d'); await wait(1100); if (!STILL) spin(true); } },
  { title: 'Three designs', text: 'The same land, built tall, low or in steps.', ms: 4500, at: '.designs',
    act: async ({ wait }) => { await wait(900); showDesign('B'); await wait(1100); showDesign('C'); await wait(1100); showDesign('A'); } },
  { title: 'Choose what it is for', text: 'The rules differ for each, so the building changes.', ms: 4500, at: '.uses',
    act: async ({ wait }) => { setPanels({ tab: 'choose' }); await wait(1000); changePlan({ use: 'hotel' }, 'A'); await wait(1500); changePlan({ use: 'mixed' }, 'A'); } },
  { title: 'Slide the budget and garden', text: 'The building follows as you slide.', ms: 5000, at: '.mix[data-kind=budget]',
    act: async ({ wait, during, ring }) => {
      setPanels({ tab: 'choose' });
      await wait(500);
      const most = s().mostM2?.A ?? 0;
      if (most) await during(1200, (k) => mix({ floorCapM2: Math.round(most * (1 - 0.4 * k)) }, 'A'));
      endSlide();
      await wait(300);
      ring('.mix[data-kind=garden]');
      await wait(300);
      const from = s().input?.openPct ?? 0;
      await during(1200, (k) => mix({ openPct: Math.round(from + (75 - from) * k) }, 'A'));
      endSlide();
    } },
  { title: 'Build more', text: 'Add land next door, if its owner would sell. You can also reshape the plot or correct a road.', ms: 4500, at: '.mine', top: true,
    act: async ({ wait }) => { openLand(); await wait(1300); addPiece(NEXT_DOOR); } },
  { title: 'Every rule is checked', text: 'Press a rule to see it on the building and read the law.', ms: 4500, at: '.fold-rules', top: true,
    act: async ({ wait }) => { openPage('rules'); await wait(1300); showRule('HEIGHT_2H'); } },
  { title: 'What it costs', text: 'And what it must sell for. Our prices are guesses, so put in your own.', ms: 4000, at: '.fold-money', top: true, act: () => openPage('money') },
  { title: 'Sun and shade', text: 'See whose sun your building takes, hour by hour.', ms: 4500, at: '.sunbar',
    act: async ({ wait, during }) => { setSun({ season: 'dec', hour: 9 }); await wait(700); await during(2800, (k) => setSun({ season: 'dec', hour: 9 + Math.round(28 * k) / 4 })); } },
  { title: 'Stand in the street', text: 'Look around, or see a photo of today. Press ··· for more ways to look.', ms: 5500, at: '.viewbar', act: () => look('street') },
  { title: 'Just ask', text: 'Ask a question, or say what to change, like “make it a hotel”.', ms: 5000, at: '.askbar', top: true,
    act: async ({ wait }) => { if (useChat.getState().said.length) return setOpen(true); const [q] = askable(); await wait(500); void ask(q); } },
  { title: 'Undo, compare and share', text: 'Share a link, or take a report, a spreadsheet or a 3D model with you.', ms: 4500, at: '.actions' },
];

const wasSeen = () => { try { return localStorage.getItem(SEEN_KEY) !== null; } catch { return true; } }; // where nothing can be kept, it would come back every time
/** `at` is the scene, one past the last for the end card, and null while there is no demo. */
export const useDemo = create<{ at: number | null; paused: boolean; ring: string | null; replay: boolean }>(() => ({ at: null, paused: false, ring: null, replay: false }));
const get = useDemo.getState;

let run = 0; // goes up with every scene, so an older one knows that it is over
let before: (Kept & { state: Partial<ReturnType<typeof s>>; talked: boolean }) | null = null;
let example: Kept | null = null;

/** The app as every scene expects to find it. */
function tidy(forLand: boolean): void {
  endSlide();
  setShaping(false);
  if (s().near) setNear(null);
  setBare(false);
  spin(false);
  if (s().sun) setSun(null);
  if (!before?.talked && useChat.getState().said.length) newTalk(); else setOpen(false);
  useStore.setState({ rule: null, focus: null, hover: null, popup: null, notice: null, tip: null, done: null, fresh: false, points: [], panels: { left: false, right: false, tab: 'choose', down: false, choose: 'main', get: 'sum' } });
  if (forLand) return browse();
  if (!example) {
    startWith(EXAMPLE_ID, true);
    changePlan({ use: 'condo' }, 'A');
    example = keep();
  } else if (s().mode !== 'edit' || s().input !== example.input || s().shown !== example.shown) goBackTo(example);
  if (s().camera.look !== '3d') look('3d');
}

async function play(at: number): Promise<void> {
  const mine = ++run;
  const scene = SCENES[at];
  useDemo.setState({ at, ring: scene?.at ?? null });
  if (!scene) return tidy(false);
  let gone = 0;
  const over = Symbol('over');
  const wait = async (ms: number) => {
    for (const until = gone + ms * PACE; gone < until;) {
      const from = performance.now();
      await new Promise((done) => setTimeout(done, Math.min(40, until - gone)));
      if (mine !== run) throw over;
      if (!get().paused) gone += performance.now() - from;
    }
  };
  const during: Stage['during'] = async (ms, act) => {
    for (const from = gone; !STILL && gone < from + ms * PACE;) { act((gone - from) / (ms * PACE)); await wait(16); }
    act(1);
  };
  try {
    tidy(!!scene.land);
    await scene.act?.({ wait, during, ring: (ring) => useDemo.setState({ ring }) });
    if (STILL) return;
    await wait(Math.max(300, scene.ms - gone / PACE));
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
export const goToScene = (at: number) => { useDemo.setState({ paused: false }); void play(Math.max(0, Math.min(SCENES.length, at))); };
export const setPaused = (paused: boolean) => useDemo.setState({ paused });

/** Stops, puts back what was there before, and then does what was chosen. */
export function endDemo(then?: () => void): void {
  if (get().at === null || !before) return;
  run++;
  tidy(true);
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
  useDemo.setState({ at: null, paused: false, ring: null });
  then?.();
}
