// Standing in the street in front of the building.
import { describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { button, edit, example, noErrors, open, pick, state } from './app.ts';

const enter = async (page: Page) => {
  await page.locator('.viewbar').getByText('Street', { exact: true }).click();
  await page.locator('.street[data-drawn="true"]').waitFor();
  await page.waitForTimeout(600);
};
const picture = async (page: Page) => (await page.locator('.street canvas').screenshot()).toString('base64');
const eye = (page: Page) => page.evaluate(() => { const { at, heading } = (window as any).street.eye; return { at: at.join() as string, heading: heading as number }; });
const metresOff = async (page: Page) => Number(/(\d+) m from/.exec(await page.locator('.streetname').innerText())![1]);

describe('street view', () => {
  it('stands on a street with the building in sight, and follows the design', async () => {
    const app = await open();
    const { page } = app;
    await example(page);
    await enter(page);
    expect(await metresOff(page)).toBeLessThan(170);
    const after = await picture(page);
    await pick(page, 'Low building'); // the panel still works
    await page.waitForTimeout(600);
    expect(await picture(page)).not.toBe(after);
    noErrors(app);
  });
  it('looks round with a drag and the keys, and walks with the arrows', async () => {
    const app = await open();
    const { page } = app;
    await example(page);
    await enter(page);
    const start = await eye(page);
    await page.mouse.move(900, 300);
    await page.mouse.down();
    await page.mouse.move(600, 300, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(100);
    const turned = await eye(page);
    expect(turned.at).toBe(start.at);
    expect(turned.heading).not.toBe(start.heading);
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(100);
    expect((await eye(page)).heading).not.toBe(turned.heading);
    await page.locator('.walk button').first().click();
    await page.waitForTimeout(1500);
    expect((await eye(page)).at).not.toBe(start.at);
    noErrors(app);
  });
  it('shows the real photo of the same place inside the page, and asks Google for nothing before that', async () => {
    const app = await open();
    const { page } = app;
    const outside: string[] = [];
    await page.route(/google\.com/, (r) => { outside.push(r.request().url()); return r.fulfill({ contentType: 'text/html', body: 'a photo' }); });
    await example(page);
    await enter(page);
    expect(outside).toEqual([]);
    await button(page, 'Today, real photo').click();
    const frame = page.locator('.photo iframe');
    await frame.waitFor();
    const [, lat, lng] = /!1d([\d.]+)!2d([\d.]+)/.exec((await frame.getAttribute('src'))!)!.map(Number);
    const [cx, cy] = (await state(page)).corners[0];
    expect(Math.hypot((lat - cy) * 110_600, (lng - cx) * 108_200)).toBeLessThan(220);
    await expect.poll(() => outside.length).toBe(1);
    expect(page.url()).toContain('localhost'); // still here
    // Google's name, buttons and terms stay uncovered.
    const box = (await frame.boundingBox())!;
    for (const other of ['.side.left', '.side.right', '.topbar', '.viewbar', '.streettop', '.askbar']) {
      const b = (await page.locator(other).boundingBox())!;
      expect(b.x < box.x + box.width && box.x < b.x + b.width && b.y < box.y + box.height && box.y < b.y + b.height, other).toBe(false);
    }
    await button(page, 'Your building').click();
    expect(await frame.count()).toBe(0);
    noErrors(app);
  });
  it('leaves for the map when the plot is edited, and can be opened again and again', async () => {
    const app = await open();
    const { page } = app;
    await example(page);
    for (let i = 0; i < 3; i++) {
      await enter(page);
      await page.locator('.viewbar').getByText('3D', { exact: true }).click();
      await expect.poll(() => page.locator('.street').count()).toBe(0);
    }
    await enter(page);
    await edit(page);
    await expect.poll(() => page.locator('.street').count()).toBe(0);
    expect(await page.locator('.corner:visible').count()).toBeGreaterThan(2);
    noErrors(app);
  });
});
