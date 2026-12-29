// The compass, and the tour that never gets in the way.
import { describe, expect, it } from 'vitest';
import { button, example, more, noErrors, open, pick, state, still } from './app.ts';
import type { Page } from 'playwright-core';

const card = (page: Page) => page.getByRole('region', { name: 'Tour' });
const next = (page: Page) => card(page).getByRole('button', { name: /^(Next|Done)$/ }).click();
/** Waits until the card and the ring have settled, then says where everything is. */
const boxes = async (page: Page) => {
  await page.waitForTimeout(450);
  const box = async (s: string) => (await page.locator(s).boundingBox())!;
  return { card: await box('.tour'), ring: await box('.tourring') };
};
type Box = { x: number; y: number; width: number; height: number };
const meet = (a: Box, b: Box) => a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;

describe('the compass', () => {
  it('is large, turns with the view, and faces north when pressed', async () => {
    const app = await open();
    const { page } = app;
    await example(page);
    const compass = page.locator('.compass');
    const box = (await compass.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(90);
    const { bearing } = await state(page);
    expect(Math.abs(Number(await compass.getAttribute('data-bearing')) - bearing)).toBeLessThan(1);
    // The N really lies to the north of the middle, as the map draws it.
    const off = await page.evaluate(() => {
      const { map } = (window as any).asok;
      const [r, n] = [document.querySelector('.compass')!.getBoundingClientRect(), document.querySelector('.compass .N')!.getBoundingClientRect()];
      const shown = Math.atan2(n.x + n.width / 2 - r.x - r.width / 2, r.y + r.height / 2 - n.y - n.height / 2);
      return Math.abs(Math.sin((shown + (map.getBearing() * Math.PI) / 180) / 2));
    });
    expect(off).toBeLessThan(0.06);
    await compass.click();
    await still(page);
    expect(Math.abs((await state(page)).bearing)).toBeLessThan(0.1);
    expect(await compass.getAttribute('aria-label')).toBe('Facing north');
    await button(page, 'Street').click();
    await page.locator('.street[data-drawn="true"]').waitFor();
    const street = page.locator('.streetcompass .compass');
    const before = await street.getAttribute('data-bearing');
    await page.locator('.eye').focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => street.getAttribute('data-bearing')).not.toBe(before);
    noErrors(app);
  });
});

describe('the tour', () => {
  it('waits to be asked, covers nothing it explains, and leaves the page in use', async () => {
    const app = await open();
    const { page } = app;
    expect(await card(page).count()).toBe(0);
    await button(page, 'How sure is it?').click();
    await button(page, 'Show me around').click();
    await card(page).waitFor();
    await still(page);
    for (let i = 1; i <= 8; i++) {
      expect(await card(page).innerText()).toContain(`${i} of 8`);
      const b = await boxes(page);
      expect(meet(b.card, b.ring), `step ${i}`).toBe(false);
      expect(b.card.y + b.card.height).toBeLessThanOrEqual(820);
      expect(b.card.x + b.card.width).toBeLessThanOrEqual(1280);
      if (i === 3) { // the thing itself works while the card is open, and the card notices
        expect(await card(page).innerText()).toContain('Try pressing another one');
        await pick(page, 'Low building');
        await expect.poll(() => card(page).innerText()).toContain('That’s it');
      }
      await next(page);
    }
    expect(await card(page).count()).toBe(0);
    noErrors(app);
  });
  it('offers itself once beside the questions, and a no is remembered', async () => {
    const { page } = await open();
    await example(page);
    const offer = page.locator('.offer');
    await page.getByLabel('Ask, or say what to change').click();
    await page.waitForTimeout(1300);
    const at = (await offer.boundingBox())!;
    for (const s of ['.viewbar', '.legend', '.hint', '.compassbox']) {
      const other = await page.locator(s).count() ? await page.locator(s).boundingBox() : null;
      if (other) expect(meet(at, other), s).toBe(false);
    }
    await button(page, 'No thanks').click();
    expect(await offer.count()).toBe(0);
    await page.reload();
    await page.waitForFunction(() => (window as any).asok?.useStore.getState().drawn);
    await still(page);
    expect(await offer.count()).toBe(0);
    await more(page, 'How sure is this?'); // still there for who wants it
    await button(page, 'Show me around').click();
    expect(await card(page).innerText()).toContain('1 of 8');
    await page.keyboard.press('Escape');
    expect(await card(page).count()).toBe(0);
  });
  it('keeps off the map on a phone, with what it explains in view above it', async () => {
    const app = await open({ width: 390, height: 844 });
    const { page } = app;
    await button(page, 'How sure is it?').click();
    await button(page, 'Show me around').click();
    await card(page).waitFor();
    await still(page);
    for (let i = 1; i <= 8; i++) {
      const b = await boxes(page);
      const panel = (await page.locator('.side.one').boundingBox())!;
      expect(b.card.y, `step ${i}: the building stays in sight`).toBeGreaterThan(844 * 0.45);
      expect(b.card.y + b.card.height).toBeLessThanOrEqual(844);
      if (i === 5) expect(await page.getByRole('tab', { name: 'You get' }).getAttribute('aria-selected')).toBe('true');
      expect(meet(b.card, b.ring), `step ${i}`).toBe(false);
      expect(b.ring.y).toBeGreaterThanOrEqual([1, 2, 8].includes(i) ? 0 : panel.y - 6) // the view buttons, the compass and New plot stand above the sheet;
      if (i === 4) expect(meet((await page.locator('.uses').boundingBox())!, (await page.locator('.tabs').boundingBox())!)).toBe(false);
      await next(page);
    }
    noErrors(app);
  });
});
