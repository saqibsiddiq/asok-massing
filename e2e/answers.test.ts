// Asking about a rule, and asking what would get more.
import { describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { button, example, fold, noErrors, open, rule, state, tab } from './app.ts';

const lit = (page: Page) => page.evaluate(() => (window as any).asok.useStore.getState().rule as string | null);
const label = (page: Page) => page.locator('.rule-label');
const size = (page: Page) => page.evaluate(() => { const s = (window as any).asok.useStore.getState(); const d = s.designs[s.shown].design; return { m2: d.metrics.gfaM2 as number, floors: Math.max(...d.buildings.map((b: any) => b.floors.length)) as number }; });
const pixels = async (page: Page) => (await page.locator('canvas.maplibregl-canvas').screenshot()).toString('base64');

describe('asking about a rule', () => {
  it('shows the law and lights the rule up on the building, one rule at a time', async () => {
    const app = await open();
    const { page } = app;
    await example(page);
    await tab(page, 'Rules');
    await page.waitForTimeout(1500);
    const plain = await pixels(page);
    await rule(page, 'Height').click();
    await label(page).waitFor();
    expect(await lit(page)).toBe('HEIGHT_2H');
    expect(await label(page).innerText()).toMatch(/^[\d.]+ m across, so [\d.]+ m up$/);
    expect(await page.locator('.law').innerText()).toMatch(/twice its distance to the far side of the road[\s\S]*Here:/);
    expect(await page.locator('.law [lang="th"]').innerText()).toMatch(/[ก-๙]{10}/);
    await page.waitForTimeout(400);
    expect(await pixels(page) === plain, 'the building looks different').toBe(false);

    await rule(page, 'Floors').click();
    expect(await lit(page)).toBe('FAR');
    expect(await page.locator('.law').count()).toBe(1);
    await rule(page, 'Floors').click();
    expect(await lit(page)).toBeNull();
    expect(await label(page).count()).toBe(0);
    noErrors(app);
  });
  it('follows the road width while a rule is lit, and goes out with Escape or a new plot', async () => {
    const { page } = await open();
    await example(page);
    await tab(page, 'Rules');
    await rule(page, 'Height').click();
    await label(page).waitFor();
    const before = await label(page).innerText();
    await tab(page, 'Land');
    const all = page.locator('.roads').getByLabel(/Road width/);
    for (let i = 0; i < await all.count(); i++) { await all.nth(i).fill('14'); await all.nth(i).press('Enter'); }
    await expect.poll(() => label(page).innerText()).not.toBe(before);
    await page.locator('canvas.maplibregl-canvas').focus();
    await page.keyboard.press('Escape');
    await expect.poll(() => lit(page)).toBeNull();
    await tab(page, 'Rules');
    await rule(page, 'Floors').click();
    await button(page, 'New plot').click();
    await expect.poll(() => label(page).count()).toBe(0);
  });
  it('works from the full list of rules too', async () => {
    const { page } = await open();
    await example(page);
    await tab(page, 'Rules');
    await page.locator('.checks details[data-status="pass"] summary').click();
    await page.locator('.checks button.link', { hasText: 'Parking spaces' }).click();
    expect(await lit(page)).toBe('PARKING');
    expect(await page.locator('.checks .law').innerText()).toContain('Here:');
  });
});

describe('what would get more', () => {
  const ideas = (page: Page) => page.getByRole('list', { name: 'What would get you more' }).getByRole('button');
  /** The ideas wait in one line, which closes when the plan changes. */
  const openIdeas = async (page: Page) => {
    const line = page.locator('details.line', { hasText: 'Build more' });
    await line.waitFor();
    if (!await line.evaluate((d: HTMLDetailsElement) => d.open)) await line.locator('summary').click();
    await ideas(page).first().waitFor();
  };
  it('promises only what the change then brings, and can be undone', async () => {
    const app = await open();
    const { page } = app;
    await example(page);
    await openIdeas(page);
    const count = await ideas(page).count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      const [before, corners] = [await size(page), (await state(page)).corners.length];
      await openIdeas(page);
      const said = await ideas(page).nth(i).innerText();
      expect(said).toMatch(/\+[\d,]+ (floors?|homes|m²)/);
      await ideas(page).nth(i).click();
      await expect.poll(async () => (await size(page)).m2).toBeGreaterThan(before.m2);
      const floors = Number(/\+(\d+) floors?/.exec(said)?.[1] ?? 0);
      if (floors) expect((await size(page)).floors - before.floors).toBe(floors);
      await button(page, 'Undo').click();
      await expect.poll(() => size(page)).toEqual(before);
      expect((await state(page)).corners.length).toBe(corners);
    }
    noErrors(app);
  });
  it('never suggests a school, an embassy or an owner who said no', async () => {
    const { page } = await open();
    await example(page);
    await openIdeas(page);
    await ideas(page).first().hover();
    const id = await page.evaluate(() => (window as any).asok.useStore.getState().hover as string);
    expect(await page.evaluate((p) => (window as any).asok.land.get(p).kind, id)).not.toBe('protected');
    const said = await ideas(page).first().innerText();
    await page.evaluate((p) => { const s = (window as any).asok.useStore; s.setState({ asks: { ...s.getState().asks, [p]: 'no' } }); }, id);
    await expect.poll(async () => (await ideas(page).allInnerTexts()).includes(said), { timeout: 5000 }).toBe(false);
  });
});

it('says when an environmental report is needed, without failing the design', async () => {
  const { page } = await open();
  await example(page);
  expect(await (await fold(page, 'rules')).innerText()).toContain('Needs an environmental report');
  await tab(page, 'Rules');
  await expect.poll(() => page.locator('.checks details[data-status="needs-verification"]').evaluate((d: HTMLDetailsElement) => d.open)).toBe(true);
  expect(await page.locator('.checks .extra').innerText()).toMatch(/needed[\s\S]*80 homes/);
  expect(await page.locator('.checks details[data-status="fail"]').count()).toBe(0);
});
