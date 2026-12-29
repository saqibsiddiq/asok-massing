// The demo that plays by itself on the first visit.
import { describe, expect, it } from 'vitest';
import { build, button, example, more, noErrors, open, state, still } from './app.ts';
import type { Page } from 'playwright-core';

const card = (page: Page) => page.getByRole('region', { name: 'Demo' });
const title = (page: Page) => card(page).getByRole('heading').innerText();
/** A visit by somebody who has never been here. */
const first = async (page: Page, hash = '') => {
  await page.evaluate(() => sessionStorage.setItem('new', 'yes'));
  await page.addInitScript(() => { if (sessionStorage.getItem('new')) { localStorage.removeItem('plot-demo'); sessionStorage.removeItem('new'); } });
  await page.goto(`http://localhost:5199/?again${hash}`);
  await page.waitForFunction(() => (window as any).asok?.useStore.getState().drawn);
};

describe('the demo', () => {
  it('starts by itself once, goes on by itself, and leaves nothing behind', async () => {
    const app = await open();
    const { page } = app;
    expect(await card(page).count()).toBe(0); // seen before
    await first(page);
    await card(page).waitFor();
    expect(await title(page)).toBe('Find land');
    await expect.poll(() => title(page), { timeout: 12000 }).toBe('Or draw your own');
    await button(page, 'Pause').click();
    const held = await title(page);
    await page.waitForTimeout(9000);
    expect(await title(page)).toBe(held);
    for (let i = 0; i < 11; i++) await card(page).getByRole('button', { name: 'Next' }).click(); // faster than the scenes themselves
    expect(await title(page)).toBe('Undo, compare and share');
    await card(page).getByRole('button', { name: 'Next' }).click();
    expect(await title(page)).toBe('Your turn');
    await button(page, 'Pick empty land').click();
    expect(await card(page).count()).toBe(0);
    await still(page);
    expect(await state(page)).toMatchObject({ mode: 'browse', pitch: 0, bearing: 0 }); // straight down, so no building hides a plot
    expect(new URL(page.url()).hash).toBe('');
    expect(await page.evaluate(() => (window as any).asok.useStore.getState().past.length)).toBe(0);
    await page.reload();
    await page.waitForFunction(() => (window as any).asok?.useStore.getState().drawn);
    await page.waitForTimeout(500);
    expect(await card(page).count()).toBe(0);
    noErrors(app);
  });
  it('stays away from a shared plan, and gives back the plan it was started over', async () => {
    const app = await open();
    const { page } = app;
    await example(page);
    await build(page, 'Hotel');
    const { hash } = new URL(page.url());
    await first(page, hash);
    await still(page);
    expect(await card(page).count()).toBe(0);
    await more(page, 'How sure is this?');
    await button(page, 'Watch the demo').click();
    await card(page).waitFor();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => title(page)).toBe('See what fits');
    await page.keyboard.press('Escape');
    expect(await card(page).count()).toBe(0);
    expect(new URL(page.url()).hash).toBe(hash);
    expect((await state(page)).mode).toBe('edit');
    noErrors(app);
  });
});
