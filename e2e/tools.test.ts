// Sun, money and the things to take away.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { build, button, chooses, edit, example, gets, heldNote, noErrors, open, pick, state, still, tab } from './app.ts';

/** How much of the map a shade covers, in triangles, and whether the sun line says it reaches anybody. */
const shade = async (page: Page) => {
  await page.waitForTimeout(250);
  return page.evaluate(() => {
    const { layer } = (window as any).asok;
    const parts: { count: number; opacity: number }[] = [];
    layer.scene.traverse((o: any) => { if (o.renderOrder === 2.5) parts.push({ count: o.geometry.drawRange.count, opacity: o.material.opacity }); });
    const [city, ours] = parts.sort((a, b) => a.opacity - b.opacity).map((p) => p.count);
    return { city, ours };
  });
};

describe('sun and shade', () => {
  it('draws shade for the hour and the season, follows the design, and goes away again', async () => {
    const app = await open();
    const { page } = app;
    await example(page);
    expect(await shade(page)).toEqual({ city: 0, ours: 0 });
    await button(page, 'Sun').click();
    const at3 = await shade(page);
    expect(at3.city).toBeGreaterThan(100);
    expect(at3.ours).toBeGreaterThan(0);
    const bar = page.locator('.sunbar');
    expect(await bar.innerText()).toMatch(/3:00 pm[\s\S]*Your shade reaches (one|\d+) other building/);
    const reached = () => page.evaluate(() => (window as any).asok.useStore.getState().shaded as number);
    const tower = await reached();
    await pick(page, 'Low building');
    await page.waitForTimeout(250);
    expect(await reached()).toBeLessThanOrEqual(tower);
    await pick(page, 'Tall tower');
    await button(page, 'June').click();
    await page.getByLabel('Time of day').focus();
    for (let i = 0; i < 11; i++) await page.keyboard.press('ArrowLeft');
    expect(await bar.innerText()).toContain('12:15 pm'); // the sun is almost overhead
    await page.waitForTimeout(250);
    expect(await reached()).toBeLessThanOrEqual(tower);
    await button(page, 'Sun').click();
    expect(await shade(page)).toEqual({ city: 0, ours: 0 });
    expect(await bar.count()).toBe(0);
    noErrors(app);
  });
  it('keeps up when the plot changes while the sun is on', async () => {
    const app = await open();
    const { page } = app;
    await example(page);
    await edit(page);
    await button(page, 'Sun').click();
    const before = await shade(page);
    await page.locator('.corner').first().focus();
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
    const after = await shade(page);
    expect(after.city).toBeGreaterThan(0);
    expect(after.ours).toBeGreaterThan(0);
    expect(before.ours).toBeGreaterThan(0);
    noErrors(app);
  });
});

describe('money', () => {
  it('finds the price that covers the cost, and the profit once a price is typed', async () => {
    const { page } = await open();
    await example(page);
    await tab(page, 'Money');
    const money = page.locator('.money');
    expect(await money.innerText()).toMatch(/Sell at ฿[\d,]+ a square metre to cover the cost/);
    expect(await money.innerText()).not.toMatch(/Profit\s*฿|Loss/);
    const price = page.getByLabel('Your selling price, per m²');
    await price.fill('400000'); await price.press('Enter');
    expect(await money.innerText()).toMatch(/Profit\s*฿/);
    await price.fill('100000'); await price.press('Enter');
    expect(await money.innerText()).toMatch(/Loss\s*฿/);
    await money.getByText('Our price guesses').click();
    const land = page.getByLabel('Land, per square wah');
    const cost = () => money.locator('.big strong').innerText();
    const dear = await cost();
    await land.fill('600000'); await land.press('Enter');
    expect(Number((await cost()).replace(/\D/g, ''))).toBeLessThan(Number(dear.replace(/\D/g, '')));
    const [panel, field] = await Promise.all([gets(page).boundingBox(), land.boundingBox()]);
    expect(field!.x + field!.width).toBeLessThan(panel!.x + panel!.width);
  });
});

describe('things to take away', () => {
  it('prints a report with both designs, every rule and its law', async () => {
    const app = await open();
    const { page } = app;
    await example(page);
    await page.evaluate(() => { window.print = () => { (window as any).printed = document.querySelector('.report')!.textContent; }; });
    await button(page, 'Share').click();
    await page.getByRole('button', { name: /^Report/ }).click();
    await page.waitForFunction(() => (window as any).printed);
    const text = await page.evaluate(() => (window as any).printed as string);
    for (const part of ['what you can build', 'A tower with', 'A low building', 'Floor area ratio', 'MR 33', 'not legal advice']) expect(text).toContain(part);
    expect(await page.locator('.report img').evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(500);
    expect(await page.locator('.report').isVisible()).toBe(false); // only on paper
    await page.emulateMedia({ media: 'print' });
    expect(await page.locator('.report').isVisible()).toBe(true);
    expect(await gets(page).isVisible()).toBe(false);
    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    expect(await page.locator('.report').count()).toBe(0);
    noErrors(app);
  });
  it('saves the building as a 3D file with a part for every floor', async () => {
    const app = await open();
    const { page } = app;
    await example(page);
    await button(page, 'Share').click();
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /^3D model/ }).click()]);
    expect(file.suggestedFilename()).toBe('my-building.glb');
    const bytes = readFileSync(await file.path());
    expect(bytes.subarray(0, 4).toString()).toBe('glTF');
    const names = (JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString()).nodes as { name?: string }[]).map((n) => n.name ?? '');
    expect(names.filter((n) => n.startsWith('Floor')).length).toBe((await state(page)).floors);
    noErrors(app);
  });
});

describe('your own mix', () => {
  const slide = async (page: Page, name: string, key: string, times: number) => {
    await page.getByLabel(name).focus();
    for (let i = 0; i < times; i++) await page.keyboard.press(key);
    await page.keyboard.press('Tab');
    await page.waitForTimeout(150);
  };
  const figures = (page: Page) => page.evaluate(() => {
    const s = (window as any).asok.useStore.getState();
    const d = s.designs[s.shown].design;
    const { landM2, openProvidedM2, gfaM2 } = d.metrics;
    const uses = d.buildings[0].floors.map((f: any) => f.use) as string[];
    return { shown: s.shown as string, open: (100 * openProvidedM2) / landM2, gfaM2: gfaM2 as number, uses, draft: s.draft, past: s.past.length as number, fails: d.checks.filter((c: any) => c.status === 'fail').length as number };
  });

  it('goes from the most building to half garden and beyond where no tower fits, and back with one undo', async () => {
    const app = await open();
    const { page } = app;
    await page.locator('.lands button').first().click();
    await still(page);
    expect(await page.locator('.designs').innerText()).toMatch(/Most building[\s\S]*More garden/);
    const most = await figures(page);
    expect(most.shown).toBe('A');
    const slider = page.getByLabel('Building or garden');
    const box = (await slider.boundingBox())!;
    await page.mouse.move(box.x + 8, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.75, box.y + box.height / 2, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    const mine = await figures(page);
    expect(mine).toMatchObject({ shown: 'B', draft: null, fails: 0, past: most.past + 1 }); // the whole slide is one step
    expect(mine.open).toBeGreaterThan(most.open + 10);
    expect(mine.gfaM2).toBeLessThan(most.gfaM2);
    expect(await page.locator('.designs').innerText()).toMatch(/Most building[\s\S]*Your mix/);
    // Dragged away and dropped back where it was: the note must not stay lying over the next slider.
    const at = { x: box.x + box.width * 0.75, y: box.y + box.height / 2 };
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 20, at.y, { steps: 4 });
    expect(await page.locator('.mix .tip').count()).toBe(1);
    await page.mouse.move(at.x, at.y, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    expect(await page.locator('.mix .tip').count()).toBe(0);
    expect(await heldNote(page, 'Building or garden')).toContain(`${Math.round(100 - mine.open)}% building`);
    await page.waitForTimeout(600);
    await page.reload();
    await page.waitForFunction(() => (window as any).asok?.useStore.getState().ready);
    await gets(page).locator('.big').waitFor();
    const input = await page.evaluate(() => (window as any).asok.useStore.getState().input.openPct as number);
    expect(input).toBeGreaterThan(50); // the link keeps it, and opens on it
    expect(await figures(page)).toMatchObject({ shown: 'B', gfaM2: mine.gfaM2 });
    await slide(page, 'Building or garden', 'Home', 1);
    expect(await figures(page)).toMatchObject({ shown: 'A', gfaM2: most.gfaM2 });
    await button(page, 'Undo').click();
    expect(await page.evaluate(() => (window as any).asok.useStore.getState().input.openPct as number)).toBe(input);
    noErrors(app);
  });
  it('gives a tower more garden without leaving the tower', async () => {
    const app = await open();
    const { page } = app;
    await example(page);
    const before = await figures(page);
    await slide(page, 'Building or garden', 'ArrowRight', 3);
    const after = await figures(page);
    expect(after).toMatchObject({ shown: 'A', draft: null, fails: 0 });
    expect(after.open).toBeGreaterThan(before.open + 5);
    noErrors(app);
  });
  it('trades floors of homes for shops, only when both are built', async () => {
    const app = await open();
    const { page } = app;
    await example(page);
    expect(await page.getByLabel('Homes or shops').count()).toBe(0);
    await build(page, 'Shops + homes');
    await pick(page, 'Low building');
    // Shops split between sellers need so many cars that one floor of them is the most. A single shop needs a third.
    expect(await chooses(page).innerText()).toContain('more parking than fits');
    await page.getByLabel('Shop parking').selectOption('commercial');
    await slide(page, 'Homes or shops', 'ArrowRight', 1);
    const two = await figures(page);
    expect(two.uses.filter((u) => u === 'retail').length).toBe(2);
    expect(two.uses.at(-1)).toBe('residential');
    expect(two.fails).toBe(0);
    expect(await heldNote(page, 'Homes or shops')).toMatch(/\d+% homes\s*\d+% shops\s*\(2 of 6 floors\)/);
    noErrors(app);
  });
});
