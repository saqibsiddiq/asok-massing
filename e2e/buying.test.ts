// 2. Empty land, buying next door, and land nobody can have.
import { describe, expect, it } from 'vitest';
import { allLand, button, example, EXAMPLE, goTo, NEXT_DOOR, noErrors, open, state, tab } from './app.ts';

const GREEN = 'way/1336822609'; // open land on Soi Sukhumvit 6
const pieceNamed = (page: any, name: string) => page.evaluate((n: string) => (window as any).asok.land.list.find((x: any) => x.name === n).id, name);

describe('2. empty land and buying', () => {
  it('lists every empty piece, filters them, and starts from any of them', async () => {
    const app = await open();
    const { page } = app;
    const total = await page.evaluate(() => (window as any).asok.land.list.filter((p: any) => p.kind === 'empty').length);
    const rows = page.locator('.lands').first().locator('button');
    await allLand(page);
    expect(await rows.count()).toBe(total);
    await page.getByLabel('Kind of land').selectOption('cleared');
    const cleared = await rows.count();
    expect(cleared).toBeGreaterThan(0);
    expect(cleared).toBeLessThan(total);
    await rows.first().click();
    const s = await state(page);
    expect(s.mode).toBe('edit');
    expect(s.floors).toBeGreaterThan(0);
    noErrors(app);
  });
  it('starts from a click on a green piece on the map', async () => {
    const { page } = await open();
    const at = await goTo(page, GREEN);
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(200);
    expect((await state(page)).pieces).toEqual([GREEN]);
  });
  it('shows built-on land as something to buy first, and lets you plan with it', async () => {
    const { page } = await open();
    const id = await pieceNamed(page, 'DoubleTree by Hilton Bangkok Ploenchit');
    const at = await goTo(page, id);
    await page.mouse.click(at.x, at.y);
    await expect.poll(() => page.locator('.panel').innerText()).toContain('Somebody owns this');
    await button(page, 'See what fits here').click();
    expect((await state(page)).pieces).toEqual([id]);
  });
  it('adds land next door, and the building grows', async () => {
    const { page } = await open();
    await example(page);
    const before = await state(page);
    const at = await goTo(page, NEXT_DOOR);
    await page.mouse.click(at.x, at.y);
    await button(page, 'Add it to my plan').click();
    const after = await state(page);
    expect(after.pieces).toEqual([EXAMPLE, NEXT_DOOR]);
    expect(after.landM2).toBeGreaterThan(before.landM2 + 700);
    expect(after.floors).toBeGreaterThanOrEqual(before.floors);
    await tab(page, 'Land');
    expect(await page.locator('.mine').innerText()).toContain('1 owner still to agree');
    await button(page, 'Remove Building').click();
    expect((await state(page)).pieces).toEqual([EXAMPLE]);
  });
  it('says who to ask about the owner, and offers no message to write', async () => {
    const { page } = await open();
    await example(page);
    await tab(page, 'Land');
    await page.locator('.next .name').first().click();
    const card = page.getByRole('region', { name: 'Piece of land' });
    expect(await card.innerText()).toMatch(/What did the owner say\?[\s\S]*The land office does/);
    expect(await card.innerText()).not.toMatch(/write|message|e-?mail/i);
    expect(await page.locator('textarea, a[href^="mailto:"]').count()).toBe(0);
  });
  it('remembers a no, takes the land out, and will not add it again', async () => {
    const { page } = await open();
    await example(page);
    await tab(page, 'Land');
    await button(page, 'Add Building').click();
    await page.locator('.mine .name', { hasText: /^Building/ }).first().click();
    await page.getByLabel('Said no').click();
    expect((await state(page)).pieces).toEqual([EXAMPLE]);
    await page.reload();
    await page.waitForFunction(() => (window as any).asok?.useStore.getState().input);
    await tab(page, 'Land');
    expect(await button(page, 'Add Building').count()).toBe(0);
    await page.locator('.next .name', { hasText: /^Building/ }).first().click();
    await page.getByLabel('Said yes').check();
    await button(page, 'Add it to my plan').click();
    expect(await page.locator('.mine').innerText()).toContain('Every owner said yes');
  });
  it('links to real adverts and says when they were seen', async () => {
    const { page } = await open();
    const links = page.locator('.lands a');
    expect(await links.count()).toBe(3);
    for (const a of await links.all()) expect(await a.getAttribute('href')).toMatch(/^https:\/\/www\.(ennxo|thailand-property)\.com\//);
    await page.getByText('Real adverts nearby').click();
    expect(await page.locator('.panel').innerText()).toMatch(/Seen on \d+ \w+ \d{4}/);
  });
});
