// Moving the pointer about must never make the picture blink.
import { expect, it } from 'vitest';
import { button, example, inside, NEXT_DOOR, noErrors, open, still, tab } from './app.ts';
import type { App } from './app.ts';

/** Counts redraws at another size, and every text the line over the map shows, while the pointer moves. */
async function during({ page }: App, move: () => Promise<void>) {
  await page.waitForFunction(() => { // the picture sharpens about a second after the last movement
    const w = window as any;
    const now = w.asok.map.getCanvas().width;
    if (now !== w.lastSize) [w.lastSize, w.sizeAt] = [now, performance.now()];
    return performance.now() - w.sizeAt > 1200;
  });
  await page.evaluate(() => {
    const w = window as any;
    const canvas = w.asok.map.getCanvas() as HTMLCanvasElement;
    w.seen = { sizes: 0, texts: [], hovers: new Set() };
    const text = () => { const t = document.querySelector('.hint')?.textContent ?? ''; if (w.seen.texts.at(-1) !== t) w.seen.texts.push(t); };
    text();
    const size = new MutationObserver((l) => { w.seen.sizes += l.length; });
    size.observe(canvas, { attributes: true, attributeFilter: ['width', 'height'] });
    const line = new MutationObserver(text);
    line.observe(document.querySelector('main')!, { subtree: true, childList: true, characterData: true });
    const off = w.asok.useStore.subscribe((s: any) => w.seen.hovers.add(s.hover));
    w.stop = () => { size.disconnect(); line.disconnect(); off(); };
  });
  await move();
  const now = await page.evaluate(() => { const w = window as any; return { ...w.seen, hovers: w.seen.hovers.size as number }; }) as { sizes: number; texts: string[]; hovers: number };
  await page.waitForTimeout(500);
  const sizes = await page.evaluate(() => { const w = window as any; w.stop(); return w.seen.sizes as number; });
  return { ...now, sizes };
}

it('keeps the picture still while the pointer passes over the map, the list and the panel', async () => {
  const app = await open({ width: 1440, height: 900 });
  const { page } = app;
  await page.mouse.move(700, 300);
  const map = await during(app, () => page.mouse.move(1000, 520, { steps: 40 }));
  expect(map.hovers, 'it did pass over land').toBeGreaterThan(4);
  expect(map.sizes).toBe(0);
  expect(map.texts.length, map.texts.join(' | ')).toBeLessThanOrEqual(2);
  const list = await during(app, async () => { for (let y = 390; y < 800; y += 40) await page.mouse.move(150, y, { steps: 2 }); });
  expect(list.hovers).toBeGreaterThan(4);
  expect(list.sizes).toBe(0);
  noErrors(app);
});

it('keeps the building still while the pointer passes over the city and the menus', async () => {
  const app = await open({ width: 1440, height: 900 });
  const { page } = app;
  await example(page);
  const city = await during(app, async () => { await page.mouse.move(1100, 300); await page.mouse.move(700, 700, { steps: 28 }); }); // at 40 it stays about 0.2 s on the two biggest plots, which counts as resting
  expect(city.hovers).toBeGreaterThan(2);
  expect(city.sizes).toBe(0);
  expect(city.texts.length, city.texts.join(' | ')).toBeLessThanOrEqual(2);
  await tab(page, 'Land');
  const menus = await during(app, async () => { await page.mouse.move(100, 120); await page.mouse.move(280, 700, { steps: 30 }); await page.mouse.move(1100, 845, { steps: 20 }); });
  expect(menus.sizes).toBe(0);
  await tab(page, 'Rules');
  const rule = await during(app, () => page.locator('.keyrules button').first().click());
  expect(rule.sizes, 'lighting up a rule').toBe(0);
  // It still names the land once the pointer rests.
  await button(page, 'Above').click();
  await still(page);
  const at = await inside(page, NEXT_DOOR);
  await page.mouse.move(at.x, at.y);
  await expect.poll(() => page.locator('.hint').innerText()).toMatch(/m²|off limits/);
  noErrors(app);
});
