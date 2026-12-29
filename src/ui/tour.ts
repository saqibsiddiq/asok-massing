// What the tour says, and where it stands. It only ever starts when somebody asks for it.
import { create } from 'zustand';
import { EXAMPLE_ID, look, setBare, setDrawer, setWord, setView, startWith, useStore } from '../state/store.ts';

const TOUCH = window.matchMedia('(pointer: coarse)').matches;
const SEEN_KEY = 'plot-tour';

interface Step {
  title: string; text: string;
  at: string; // what the ring goes round
  tab?: 'choose' | 'get'; // the panel it needs
  /** Something to try. It is done once `watch` gives another answer than at the start of the step. */
  try?: string; watch?: () => string;
}

const shown = () => useStore.getState().shown;
const facing = () => String(Math.round(Number(document.querySelector<HTMLElement>('.compass')?.dataset.bearing ?? 0) / 20));

export const STEPS: readonly Step[] = [
  { title: 'Your land and its limit', at: '.viewbar',
    text: 'The see-through blue shape is as far as the law lets you build, so the building stays inside it. Change where you look from here, or press ··· to hide the blue shape.' },
  { title: 'Look from any side', at: '.compass', try: 'Try turning the view', watch: facing,
    text: `${TOUCH ? 'Twist with two fingers to turn.' : 'Swipe with two fingers, or hold the right mouse button and drag.'} The red N always shows north.` },
  { title: 'Three ways to build', at: '.designs', try: 'Try pressing another one', watch: shown,
    text: 'The same land, built tall, low or in steps. The small text shows how much you get.' },
  { title: 'What is it for?', at: '.uses', tab: 'choose', try: 'Try another use', watch: () => useStore.getState().input?.use ?? '',
    text: 'Homes, offices, shops and hotels follow different rules, so the building changes with them.' },
  { title: 'Is it allowed?', at: '.fold-rules', tab: 'get',
    text: 'Every rule is checked. Press Rules to see them, and press one to read what the law says. “To confirm” means someone has to check it for real.' },
  { title: 'What does it cost?', at: '.fold-money', tab: 'get',
    text: 'Press Money for rough costs, and what it must sell for. The prices are guesses, so put in your own.' },
  { title: 'Just ask', at: '.askbox',
    text: 'Say what you want in your own words, such as “make it a hotel”, or ask why something is not allowed.' },
  { title: 'Now your own land', at: '.newplot',
    text: 'Press New plot to draw yours, or to pick land that looks empty.' },
];

const word = () => useStore.getState().word ?? '';
/** The same for the second look. */
const CALM_STEPS: readonly Step[] = [
  { title: 'This sentence is your building', at: '.c-bar', try: 'Try pressing an underlined word', watch: word,
    text: 'Press any underlined word to change it. The building changes as you do.' },
  { title: 'Three ways to build', at: '.c-designs', try: 'Try pressing another one', watch: shown,
    text: 'The same land, built tall, low or in steps.' },
  { title: 'What you get', at: '.c-result',
    text: 'An orange dot is something to look at. Press one to read about the rules or the money.' },
  { title: 'Look from any side', at: '.compass', try: 'Try turning the view', watch: facing,
    text: `${TOUCH ? 'Twist with two fingers to turn.' : 'Swipe with two fingers, or hold the right mouse button and drag.'} The red N always shows north.` },
  { title: 'More ways to look', at: '.c-view',
    text: 'From above, from the street, or with the sun. The blue shape is as far as the law lets you build.' },
  { title: 'Just ask', at: '.c-ask',
    text: 'Say what you want in your own words, such as “make it a hotel”, or ask why something is not allowed.' },
  { title: 'Now your own land', at: '.c-plot',
    text: 'Press here to add land next door, change the shape, or start with a new plot.' },
];
export const steps = () => (useStore.getState().calm ? CALM_STEPS : STEPS);

const wasSeen = () => { try { return localStorage.getItem(SEEN_KEY) !== null; } catch { return false; } };
export const useTour = create<{ at: number | null; seen: boolean }>(() => ({ at: null, seen: wasSeen() }));

/** Closes the tour or its offer. It is not offered again on this device. */
export function endTour(): void {
  try { localStorage.setItem(SEEN_KEY, 'seen'); } catch { /* offered again next time */ }
  useTour.setState({ at: null, seen: true });
}
/** Only ever started by a press. It uses the plot on screen, or the example when there is none. */
export function startTour(): void {
  const s = useStore.getState();
  if (s.mode !== 'edit') startWith(EXAMPLE_ID, true);
  else if (s.camera.look === 'street') look('3d');
  setBare(false);
  if (s.calm) { setDrawer(null); setWord(null); }
  if (!s.view.envelope) setView({ envelope: true });
  useTour.setState({ at: 0 });
}
export const goTo = (at: number) => useTour.setState({ at });
