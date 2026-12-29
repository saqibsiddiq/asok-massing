// Where the tour's card goes: beside what it talks about, never on top of it.
export interface Box { left: number; top: number; right: number; bottom: number }

const GAP = 16;
const [TOP, FOOT, SIDE] = [92, 96, 12]; // the top bar and the ask box stay free

/** `free.left` and `free.right` are what the panels cover. */
export function placeCard(target: Box | null, card: { w: number; h: number }, screen: { w: number; h: number }, free: { left: number; right: number }): { x: number; y: number } {
  const [from, to] = [Math.max(SIDE, free.left), screen.w - Math.max(SIDE, free.right) - card.w];
  const across = (x: number) => Math.max(from, Math.min(x, to));
  const down = (y: number) => Math.max(TOP, Math.min(y, screen.h - FOOT - card.h));
  if (!target) return { x: to, y: down(screen.h) };
  const middle = (target.top + target.bottom) / 2 - card.h / 2;
  if (target.right <= from + GAP) return { x: from, y: down(middle) }; // something in the left panel
  if (target.left >= screen.w - free.right - GAP && free.right) return { x: to, y: down(middle) }; // or in the right one
  const centre = across((target.left + target.right) / 2 - card.w / 2);
  if (target.bottom + GAP + card.h <= screen.h - FOOT) return { x: centre, y: target.bottom + GAP };
  return target.top - GAP - card.h >= TOP ? { x: centre, y: target.top - GAP - card.h } : { x: across(target.left - GAP - card.w), y: down(target.top) };
}
