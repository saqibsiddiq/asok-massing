// The full view, folding a side away, and the sheet on a phone.
import { describe, expect, it } from 'vitest';
import { allLand, buildingBox, button, edit, example, gets, more, noErrors, open, pick, state, still } from './app.ts';
import type { App } from './app.ts';

/** How far the middle of the building is from the middle of the screen, in pixels to the right. */
const off = async (app: App) => { const b = await buildingBox(app); return (b.x0 + b.x1) / 2 - b.w / 2; };

describe('the full view', () => {
  it('leaves only the compass and one small bar, and gives everything back', async () => {
    const app = await open();
    const { page } = app;
    await example(page);
    await edit(page);
    await more(page, 'Full view');
    expect(await page.locator('.side, .topbar, .viewbar, .askbar, .legend').count()).toBe(0);
    expect(await page.locator('.corner').first().isVisible()).toBe(false);
    expect(await page.locator('.compass').isVisible()).toBe(true);
    expect(await page.locator('.barebar').innerText()).toMatch(/Tall tower[\s\S]*\d+ floors, \d+ homes[\s\S]*Show panels/);
    for (const back of [() => page.keyboard.press('Escape'), () => page.keyboard.press('f'), () => button(page, 'Show panels').click()]) {
      await back();
      await expect.poll(() => page.locator('.side').count()).toBe(2);
      await page.keyboard.press('f');
      await expect.poll(() => page.locator('.side').count()).toBe(0);
    }
    noErrors(app);
  });
  it('does not open while somebody types the letter F', async () => {
    const { page } = await open();
    await example(page);
    await page.getByLabel('Ask, or say what to change').pressSequentially('fifty floors for a family');
    expect(await page.locator('.side').count()).toBe(2);
  });
});

describe('folding a side away', () => {
  it('leaves a strip with its name, and moves the building into the free middle', async () => {
    const app = await open({ width: 1440, height: 900 });
    const { page } = app;
    await example(page);
    expect(Math.abs(await off(app))).toBeLessThan(90);
    await button(page, 'Fold away you choose').click();
    await page.waitForTimeout(700); await still(page);
    const strip = page.locator('.strip.left');
    expect(await strip.innerText()).toBe('You choose');
    expect(await page.locator('.side.left').count()).toBe(0);
    expect(await gets(page).isVisible()).toBe(true);
    expect(await off(app)).toBeLessThan(-60);
    await strip.click();
    await page.waitForTimeout(700); await still(page);
    expect(Math.abs(await off(app))).toBeLessThan(90);
    noErrors(app);
  });
  it('has one panel with two pages where there is no room for two', async () => {
    const app = await open({ width: 900, height: 800 });
    const { page } = app;
    await example(page);
    expect(await page.locator('.side').count()).toBe(1);
    await page.getByRole('tab', { name: 'You choose' }).focus();
    await page.keyboard.press('ArrowRight');
    expect(await page.getByRole('tab', { selected: true }).innerText()).toBe('You get');
    expect(await gets(page).innerText()).toMatch(/All floors\s*[\d,]+ m²/);
    await button(page, 'Fold away the panel').click();
    expect(await page.locator('.strip').innerText()).toBe('Your plan');
    noErrors(app);
  });
});

it('pulls the sheet down on a phone, keeps the designs in reach, and up again', async () => {
  const app = await open({ width: 390, height: 844 });
  const { page } = app;
  await example(page);
  const top = async () => (await page.locator('.side.one').boundingBox())!.y;
  const up = await top();
  const handle = (await page.locator('.handle').boundingBox())!;
  const [x, y] = [handle.x + handle.width / 2, handle.y + handle.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 80, { steps: 6 });
  await page.mouse.up();
  await expect.poll(top).toBeGreaterThan(up + 150);
  const { floors } = await state(page);
  await pick(page, 'Low building');
  expect((await state(page)).floors).toBeLessThan(floors);
  await button(page, 'Show the panel').click();
  await expect.poll(top).toBeLessThan(up + 2);
  noErrors(app);
});

it('puts land that holds nothing by itself at the end of the list, and says so', async () => {
  const { page } = await open();
  const rows = page.locator('.lands').first().locator('li');
  await allLand(page);
  await expect.poll(async () => (await rows.allInnerTexts()).filter((t) => t.includes('Too small by itself')).length, { timeout: 15_000 }).toBeGreaterThan(0);
  const marked = (await rows.allInnerTexts()).map((t) => t.includes('Too small by itself'));
  expect(marked.indexOf(true)).toBe(marked.filter((m) => !m).length);
});
