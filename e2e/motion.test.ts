// Changes move instead of jumping, end exactly in place, and stand still for people who ask for that.
import { expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { example, noErrors, open } from './app.ts';

/** How clearly the legal limit shows on every frame after a click: it is faint until the building has its full height. */
const watch = (page: Page, text: string, ms = 1500) => page.evaluate(async ([label, time]) => {
  let glass: any;
  (window as any).asok.layer.scene.traverse((o: any) => { if (o.renderOrder === 3) glass = o.material; });
  const seen: number[] = [];
  [...document.querySelectorAll('label')].find((l) => l.textContent!.includes(label as string))!.click();
  const end = performance.now() + (time as number);
  while (performance.now() < end) {
    await new Promise(requestAnimationFrame);
    seen.push(glass.opacity);
  }
  return seen;
}, [text, ms] as const);

it('eases from one design to the other and arrives exactly', async () => {
  const app = await open();
  await example(app.page);
  await app.page.waitForTimeout(1200);
  const seen = await watch(app.page, 'Low building');
  const full = seen.at(-1)!;
  expect(full).toBeCloseTo(0.16, 5);
  expect(Math.min(...seen), 'moves on the way').toBeLessThan(full / 2);
  expect(new Set(seen).size, 'in many small steps').toBeGreaterThan(8);
  noErrors(app);
});

it('changes at once when the computer asks for less motion', async () => {
  const app = await open();
  await app.page.emulateMedia({ reducedMotion: 'reduce' });
  await example(app.page);
  await app.page.waitForTimeout(300);
  expect(new Set(await watch(app.page, 'Low building', 700)).size).toBe(1);
  noErrors(app);
});

it('never leaves the building half grown when two choices follow each other quickly', async () => {
  const app = await open();
  await example(app.page);
  await app.page.waitForTimeout(1200);
  await watch(app.page, 'Low building', 120);
  await watch(app.page, 'Tall tower', 90);
  expect((await watch(app.page, 'Low building')).at(-1)).toBeCloseTo(0.16, 5);
  noErrors(app);
});
