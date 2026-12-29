// The bonus question, the sun neighbours lose, the comparison with its spreadsheet, and the street search.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { allLand, noErrors, open, state, still, tab } from './app.ts';
import type { App } from './app.ts';

const store = (app: App, pick: string) => app.page.evaluate((p) => {
  const s = (window as any).asok.useStore.getState();
  return JSON.parse(JSON.stringify(p.split('.').reduce((o: any, k: string) => o?.[k], s) ?? null));
}, pick);
const example = async (app: App) => {
  await app.page.getByRole('button', { name: 'Show an example' }).click();
  await still(app.page);
};

describe('bonus floor space', () => {
  it('shows what both laws say, and leads to the printed pages', async () => {
    const app = await open();
    await example(app);
    await tab(app.page, 'Rules');
    const box = app.page.locator('.bonus');
    await box.locator('summary').click();
    const text = await box.innerText();
    expect(text).toContain('12×');
    expect(text).toContain('10×');
    expect(text).toContain('Only the city');
    const { page } = app;
    for (const [name, file, picture] of [['Plan 2556 cl. 57, page 79', /mr56-bma\.pdf#page=79$/, /plan-79\.webp$/], ['MR 33 cl. 5, page 2', /mr35-33-upd69\.pdf#page=2$/, /mr33-2\.webp$/]] as const) {
      await box.getByRole('button', { name }).click();
      const law = page.locator('.lawpage');
      expect(await law.getByRole('link', { name: 'Open the whole law' }).getAttribute('href')).toMatch(file);
      expect(await law.locator('img').getAttribute('src')).toMatch(picture);
      await law.getByRole('button', { name: 'Close' }).click();
    }
    noErrors(app);
  });
});

describe('sun lost by neighbours', () => {
  it('lists them, numbers them on the map, and follows the season and the design', async () => {
    const app = await open();
    await example(app);
    const { page } = app;
    await page.getByRole('button', { name: 'Sun', exact: true }).click();
    const line = page.locator('.sunlost summary');
    await line.waitFor();
    await line.click();
    await page.getByRole('button', { name: 'December' }).click();
    await page.waitForFunction(() => (window as any).asok.useStore.getState().sunLost?.season === 'dec');
    const list = (await store(app, 'sunLost.list')) as { now: number; after: number }[];
    expect(list.length).toBeGreaterThan(2);
    for (const l of list) expect(l.after).toBeLessThan(l.now);
    expect(await page.locator('.sunlost li').count()).toBe(Math.min(5, list.length));
    expect(await page.locator('.sun-label').count()).toBe(Math.min(5, list.length));
    const lose = (l: typeof list) => l.reduce((s, x) => s + x.now - x.after, 0);
    await page.getByRole('radio', { name: /Low building/ }).check({ force: true });
    await page.waitForFunction((n) => { const l = (window as any).asok.useStore.getState().sunLost?.list; return l && l.length !== n; }, list.length);
    expect(lose((await store(app, 'sunLost.list')) as typeof list), 'a low building takes less sun').toBeLessThan(lose(list));
    await page.getByRole('button', { name: 'Sun', exact: true }).click();
    expect(await page.locator('.sun-label').count()).toBe(0);
    noErrors(app);
  });
});

describe('comparing the designs', () => {
  for (const [name, width, height] of [['laptop', 1280, 720], ['phone', 375, 740]] as const) {
    it(`fits on a ${name}, and can pick a design`, async () => {
      const app = await open({ width, height });
      await example(app);
      const { page } = app;
      if (width < 640) await page.getByRole('tab', { name: 'You get' }).click();
      await page.getByRole('button', { name: /^Compare the designs/ }).click();
      const box = page.getByRole('dialog');
      expect(await box.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
      const text = await box.innerText();
      for (const word of ['Tall tower', 'Low building', 'Cost in all', 'Parking spaces', 'Terraces', 'Garden', 'MR 33']) expect.soft(text).toContain(word);
      expect(await store(app, 'shown')).toBe('A');
      await box.getByRole('button', { name: 'Show Low building on the map' }).click();
      expect(await store(app, 'shown')).toBe('B');
      await page.keyboard.press('Escape');
      expect(await page.getByRole('dialog').count()).toBe(0);
      noErrors(app);
    });
  }
  it('saves a spreadsheet that holds the plan', async () => {
    const app = await open();
    await example(app);
    const { page } = app;
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /^Spreadsheet/ }).click()]);
    expect(file.suggestedFilename()).toBe('my-plan.xlsx');
    const text = readFileSync(await file.path()).toString('utf8');
    expect(text.startsWith('PK')).toBe(true);
    for (const name of ['Read me', 'Compare', 'Money', 'Rules', 'Floors']) expect.soft(text).toContain(`<sheet name="${name}"`);
    expect(text).toContain('Asok Montri Road');
    expect(text).toContain('HYPERLINK(');
    noErrors(app);
  });
});

describe('finding a street', () => {
  it('goes there, marks it, and lists the empty land nearby', async () => {
    const app = await open();
    const { page } = app;
    await allLand(page);
    const all = await page.locator('.lands').first().locator('li').count();
    await page.getByRole('combobox', { name: 'Find a street or building' }).fill('soi 11');
    await page.keyboard.press('Enter');
    await still(page);
    expect(await store(app, 'near.name')).toBe('Soi Sukhumvit 11');
    expect(await page.locator('.near-label').innerText()).toBe('Soi Sukhumvit 11');
    expect((await state(page)).zoom).toBeGreaterThan(15);
    const near = await page.locator('.lands').first().locator('li').count();
    expect(near).toBeGreaterThan(0);
    expect(near).toBeLessThan(all);
    await page.locator('.lands').first().locator('button').first().click();
    await still(page);
    expect((await state(page)).mode).toBe('edit');
    expect(await page.locator('.near-label').count()).toBe(0);
    await page.getByRole('button', { name: 'New plot' }).click();
    await still(page);
    expect(await page.getByRole('combobox', { name: 'Find a street or building' }).inputValue(), 'the search is still there').toBe('Soi Sukhumvit 11');
    await page.getByRole('button', { name: 'Clear the search' }).click();
    await still(page);
    if (await page.getByRole('button', { name: /^Show all/ }).count()) await allLand(page);
    expect(await page.locator('.lands').first().locator('li').count()).toBe(all);
    noErrors(app);
  });
  it('works with arrows, a tap, and a name that is not here', async () => {
    const app = await open({ width: 375, height: 740 });
    const { page } = app;
    const box = page.getByRole('combobox', { name: 'Find a street or building' });
    await box.fill('sukhumvit 3');
    await page.keyboard.press('ArrowDown');
    expect(await page.getByRole('option').nth(1).getAttribute('aria-selected')).toBe('true');
    await box.fill('asoke');
    await page.getByRole('option').first().tap();
    expect(await store(app, 'near.name')).toBe('Asok Montri Road');
    await box.fill('zzzz');
    expect(await page.locator('.search').getByRole('option').count()).toBe(0);
    expect(await page.locator('.search [role=status]').innerText()).toContain('Nothing by that name');
    noErrors(app);
  });
});
