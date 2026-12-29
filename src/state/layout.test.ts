import { expect, it } from 'vitest';
import { PANELS, sizeOf, taken } from './layout.ts';

const plan = { mode: 'edit', bare: false, focus: null, panels: PANELS } as const;

it('picks two panels, one panel or a sheet by the width', () => {
  expect([390, 720, 721, 1119, 1120, 1920].map(sizeOf)).toEqual(['phone', 'phone', 'mid', 'mid', 'wide', 'wide']);
});

it('leaves the same room on both sides of a plan, and more once a side is folded', () => {
  const both = taken(plan, 1440);
  expect(both.left).toBe(both.right);
  const folded = taken({ ...plan, panels: { ...PANELS, left: true } }, 1440);
  expect(folded.left).toBeLessThan(both.left);
  expect(folded.right).toBe(both.right);
  expect(taken({ ...plan, panels: { ...PANELS, left: true }, focus: 'x' }, 1440).left, 'land somebody pressed opens the side again').toBe(both.left);
});

it('gives the whole screen to the full view, and keeps the right side free where there is one panel', () => {
  expect(taken({ ...plan, bare: true }, 1440)).toMatchObject({ left: 0, right: 0, top: 0 });
  expect(taken(plan, 900).right).toBe(0);
  expect(taken(plan, 390)).toMatchObject({ left: 0, right: 0 });
  expect(taken({ ...plan, mode: 'browse' }, 1440)).toMatchObject({ right: 0, top: 0, bottom: 0 });
});
