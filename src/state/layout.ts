// Where the panels lie, so the map, the street and the styles all leave the same room free.
export type Size = 'phone' | 'mid' | 'wide';
/** `wide` has a panel on each side. `mid` has one panel with two pages, and `phone` the same as a sheet at the bottom. */
export const sizeOf = (width: number): Size => (width <= 720 ? 'phone' : width < 1120 ? 'mid' : 'wide');

const [EASY_W, EASY_H, MOST] = [1536, 850, 2]; // the window the panels were drawn for, and how much they grow at most
/** How much bigger the panels are than drawn, so they stay readable on a big screen or in a zoomed-out browser. Never smaller. */
export const uiScale = (width: number = globalThis.innerWidth ?? 0, height: number = globalThis.innerHeight ?? 0): number =>
  Math.round(100 * Math.max(1, Math.min(MOST, width / EASY_W, height / EASY_H))) / 100;

export type ChoosePage = 'main' | 'land';
/** `sum` is how it starts: the floors are open, without their names on the building. `every`, `prices` and `numbers` are pages of their own. */
export type GetPage = 'sum' | 'floors' | 'rules' | 'money' | 'shut' | 'every' | 'prices' | 'numbers';
/** Long enough for a page of their own. */
export const OWN_PAGE: ReadonlySet<GetPage> = new Set(['every', 'prices', 'numbers']);
export interface Panels {
  left: boolean; right: boolean; // folded away to a strip
  tab: 'choose' | 'get'; // which one is on show where there is room for only one
  down: boolean; // the sheet on a phone, pulled down
  choose: ChoosePage; get: GetPage;
}
/** The second look: one sentence at the bottom, and one drawer at the right for the details. */
export type Drawer = 'floors' | 'rules' | 'money' | 'next' | 'roads' | 'deed' | 'sun' | 'lands' | 'corners';
/** The word of the sentence whose control is open. */
export type Word = 'use' | 'shops' | 'garden' | 'budget' | 'road' | 'month' | 'hour' | 'wanted' | 'place' | 'ask';
export const DRAWER_PX = 396; // with the room beside it, also in calm.css
export const CALM_FOOT_PX = 204; // the sheet on a phone
/** On a phone the drawer covers this share of the screen. */
export const CALM_DRAWER_SHARE = 0.56;

export const PANELS: Panels = { left: false, right: false, tab: 'choose', down: false, choose: 'main', get: 'sum' };

const EDGE = 20;
const [START, SIDE, STRIP] = [340, 288, 38]; // widths, also in tool.css
const [TOP_BAR, BOTTOM] = [84, 96];
export interface Taken { left: number; right: number; top: number; bottom: number }

/** The pixels at each side of the map that something lies over, as drawn. The styles use these, and grow them with everything else. */
export function drawn({ mode, bare, focus, panels, calm, drawer }: { mode: 'browse' | 'draw' | 'edit'; bare: boolean; focus: string | null; panels: Panels; calm?: boolean; drawer?: Drawer | null }, width: number): Taken {
  const size = sizeOf(width);
  if (calm) {
    const open = !bare && !!(drawer || focus);
    if (size === 'phone') return { left: 0, right: 0, top: bare || mode !== 'edit' ? 60 : 124, bottom: bare ? 84 : open ? Math.round(window.innerHeight * CALM_DRAWER_SHARE) : CALM_FOOT_PX };
    return { left: 0, right: open ? DRAWER_PX : 0, top: bare ? 0 : 84, bottom: 96 };
  }
  if (mode !== 'edit') return size === 'phone' ? { left: 0, right: 0, top: 0, bottom: 0 } : { left: START + 2 * EDGE, right: 0, top: 0, bottom: 0 };
  if (bare) return { left: 0, right: 0, top: 0, bottom: 72 };
  if (size === 'phone') return { left: 0, right: 0, top: 66, bottom: 66 }; // the map ends where the sheet begins
  const side = (folded: boolean) => (folded ? STRIP : SIDE) + 2 * EDGE;
  return { left: side(panels.left && !focus), right: size === 'wide' ? side(panels.right) : 0, top: TOP_BAR, bottom: BOTTOM };
}

/** The same in pixels of the window. */
export function taken(state: Parameters<typeof drawn>[0], width: number, scale = uiScale()): Taken {
  const { left, right, top, bottom } = drawn(state, width);
  return { left: left * scale, right: right * scale, top: top * scale, bottom: bottom * scale };
}
