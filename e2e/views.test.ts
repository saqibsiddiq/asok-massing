// 3. The building can be seen whole, from every side.
import { describe, expect, it } from 'vitest';
import { buildingBox, button, edit, example, more, noErrors, open, state, still } from './app.ts';
import type { App } from './app.ts';

const view = async (app: App, name: string) => { await app.page.locator('.viewbar').getByText(name, { exact: true }).click(); await app.page.waitForTimeout(150); await still(app.page); };

describe('3. seeing the whole building', () => {
  it('fits the whole building beside the menu in 3D and from above', async () => {
    const app = await open();
    await example(app.page);
    for (const [name, lo, hi] of [['3D', 50, 60], ['Above', 0, 1]] as const) {
      await view(app, name);
      const s = await state(app.page);
      expect(s.pitch, name).toBeGreaterThanOrEqual(lo);
      expect(s.pitch, name).toBeLessThanOrEqual(hi);
      const b = await buildingBox(app);
      expect(b.x0, name).toBeGreaterThan(312); // between the two panels
      expect(b.x1, name).toBeLessThan(b.w - 312);
      expect(b.y0, name).toBeGreaterThan(74);
      expect(b.y1, name).toBeLessThan(b.h - 60);
      expect(b.y1 - b.y0, `${name} is big enough to see`).toBeGreaterThan(100);
    }
    noErrors(app);
  });
  it('shows the whole area without dots all over it, then comes back', async () => {
    const app = await open();
    await example(app.page);
    await edit(app.page);
    await more(app.page, 'Whole area');
    await still(app.page);
    expect((await state(app.page)).zoom).toBeLessThan(15.5);
    expect(await app.page.locator('.corner').first().isVisible()).toBe(false);
    await view(app, '3D');
    expect(await app.page.locator('.corner').first().isVisible()).toBe(true);
  });
  it('turns left and right, and goes round by itself until stopped', async () => {
    const app = await open();
    await example(app.page);
    const start = (await state(app.page)).bearing;
    await button(app.page, 'What to show').click(); await button(app.page, 'Turn left').click(); await app.page.keyboard.press('Escape');
    await app.page.waitForTimeout(200); await still(app.page);
    expect(Math.abs((await state(app.page)).bearing - start) % 315).toBeCloseTo(45, 0);
    await more(app.page, 'Turn round slowly');
    const a = (await state(app.page)).bearing;
    await app.page.waitForTimeout(700);
    expect((await state(app.page)).bearing).not.toBeCloseTo(a, 0);
    await button(app.page, 'Stop').click();
    const b = (await state(app.page)).bearing;
    await app.page.waitForTimeout(300);
    expect((await state(app.page)).bearing).toBeCloseTo(b, 3);
  });
  it('turns with a two-finger swipe, moves with a drag, and zooms with a pinch or a mouse wheel', async () => {
    const app = await open();
    const { page } = app;
    await example(page);
    const [x, y] = [900, 420];
    await page.mouse.move(x, y);
    const swipe = async (dx: number, dy: number) => { for (let i = 0; i < 10; i++) await page.mouse.wheel(dx, dy); await still(page); };
    const near = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
    const s0 = await state(page);

    await swipe(-14, 0); // both fingers to the right
    const s1 = await state(page);
    const turned = ((s1.bearing - s0.bearing + 540) % 360) - 180;
    expect(turned, 'as far as the fingers went').toBeGreaterThan(34.5);
    expect(turned, 'and only a little further').toBeLessThan(35 + 15);
    expect(s1.zoom).toBeCloseTo(s0.zoom, 5);
    await page.waitForTimeout(300);
    await swipe(0, -7); // both down: look from higher up
    const s2 = await state(page);
    expect(s2.pitch).toBeLessThan(s1.pitch - 17);
    expect(s2.pitch).toBeGreaterThan(s1.pitch - 17.5 - 15);
    expect(s2.zoom).toBeCloseTo(s0.zoom, 5);

    const centre = () => page.evaluate(() => (window as any).asok.map.getCenter().toArray() as [number, number]);
    const c2 = await centre();
    await page.mouse.down();
    await page.mouse.move(x - 300, y + 100, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(200); await still(page);
    const [s3, c3] = [await state(page), await centre()];
    expect(near(s3.bearing, s2.bearing)).toBeLessThan(0.01);
    expect(s3.pitch).toBeCloseTo(s2.pitch, 3);
    expect(Math.hypot(c3[0] - c2[0], c3[1] - c2[1]) * 110_000, 'metres moved').toBeGreaterThan(50);
    expect(s3.focus).toBe(null); // and the drag picked nothing

    await page.waitForTimeout(300);
    await page.keyboard.down('Control'); // how browsers report a pinch
    await swipe(0, -7);
    await page.keyboard.up('Control');
    await page.waitForTimeout(300); await still(page);
    const s4 = await state(page);
    expect(s4.zoom).toBeGreaterThan(s3.zoom + 0.05);
    expect(near(s4.bearing, s3.bearing)).toBeLessThan(0.01);
    await page.waitForTimeout(300);
    await page.mouse.wheel(0, 120); // one step of a mouse wheel
    await page.waitForTimeout(400); await still(page);
    const s5 = await state(page);
    expect(s5.zoom).toBeLessThan(s4.zoom - 0.05);
    expect(near(s5.bearing, s3.bearing)).toBeLessThan(0.01);
    noErrors(app);
  });
  it('makes the city see-through while it stands in front of the building', async () => {
    const { page } = await open();
    await page.emulateMedia({ reducedMotion: 'reduce' }); // every swipe then turns by exactly as much as asked
    await example(page);
    const faded = () => page.evaluate(() => (window as any).asok.city.faded() as number);
    expect(await faded()).toBe(0);
    await page.mouse.move(900, 420);
    /** Sand colours on the map: the floors with homes. */
    const homes = async () => {
      const png = (await page.screenshot({ clip: { x: 330, y: 80, width: 610, height: 590 } })).toString('base64');
      return page.evaluate(async (data) => {
        const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
        const pen = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
        pen.drawImage(image, 0, 0);
        const { data: px } = pen.getImageData(0, 0, image.width, image.height);
        let n = 0;
        for (let i = 0; i < px.length; i += 4) if (px[i] - px[i + 2] > 28 && px[i + 1] - px[i + 2] > 13) n++;
        return n;
      }, png);
    };
    const seen: number[] = [];
    let compared = 0;
    for (let i = 0; i < 12; i++) { // once round, 30 degrees at a time
      for (let k = 0; k < 4; k++) await page.mouse.wheel(-30, 0);
      await still(page);
      seen.push(await faded());
      if (seen.at(-1) === 0 || compared++ > 1) continue;
      await page.waitForTimeout(500);
      const through = await homes();
      await page.evaluate(() => (window as any).asok.useStore.setState((s: any) => ({ view: { ...s.view, context: false } })));
      await page.waitForTimeout(300);
      const alone = await homes();
      await page.evaluate(() => (window as any).asok.useStore.setState((s: any) => ({ view: { ...s.view, context: true } })));
      expect(through / alone, 'the building shows through').toBeGreaterThan(0.85);
    }
    expect(Math.max(...seen)).toBeGreaterThan(0);
    expect(seen.at(-1)).toBe(0); // back where it began
    await page.evaluate(() => { const { map } = (window as any).asok; map.jumpTo({ center: [100.5665, 13.7345], bearing: map.getBearing() + 150 }); });
    await still(page);
    expect(await faded(), 'solid again at another place').toBe(0);
  });
  it('does it all with a mouse: right button turns, any wheel zooms, and nothing opens by accident', async () => {
    const app = await open();
    const { page } = app;
    await example(page);
    await page.evaluate(() => { (window as any).menus = 0; addEventListener('contextmenu', (e) => { if (!e.defaultPrevented) (window as any).menus++; }); });
    await page.mouse.move(900, 420);
    const s0 = await state(page);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(750, 390, { steps: 10 });
    await page.mouse.up({ button: 'right' });
    await page.waitForTimeout(300); await still(page);
    const s1 = await state(page);
    expect(Math.abs(s1.bearing - s0.bearing)).toBeGreaterThan(5);
    expect(s1.zoom).toBeCloseTo(s0.zoom, 5);
    expect(s1.focus).toBe(null);
    expect(await page.evaluate(() => (window as any).menus), 'no browser menu').toBe(0);
    for (const [name, deltaY, wheelDeltaY] of [['steps', 120, -120], ['smooth, Linux', 15, -15], ['smooth, Windows', 12.5, -15]] as const) {
      const before = await state(page);
      await page.waitForTimeout(300);
      await page.evaluate(async ([dy, wheel]) => {
        for (let i = 0; i < 10; i++) {
          const e = new WheelEvent('wheel', { deltaY: dy, bubbles: true, cancelable: true, clientX: 900, clientY: 420 });
          Object.defineProperty(e, 'wheelDeltaY', { value: wheel });
          (window as any).asok.map.getCanvas().dispatchEvent(e);
          await new Promise((r) => setTimeout(r, 16));
        }
      }, [deltaY, wheelDeltaY]);
      await page.waitForTimeout(400); await still(page);
      const after = await state(page);
      expect(after.zoom, name).toBeLessThan(before.zoom - 0.1);
      expect(after.pitch, name).toBeCloseTo(before.pitch, 3);
      expect(after.bearing, name).toBeCloseTo(before.bearing, 3);
    }
    noErrors(app);
  });
  it('moves with one finger, and turns and zooms with two on a phone', async () => {
    const { page } = await open({ width: 390, height: 844 });
    await example(page);
    const cdp = await page.context().newCDPSession(page);
    const touch = async (at: (i: number) => [number, number][]) => {
      const points = (i: number) => at(i).map(([x, y], id) => ({ x, y, id }));
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(0) });
      for (let i = 1; i <= 12; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(i) }); await page.waitForTimeout(20); }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(400); await still(page);
    };
    const centre = () => page.evaluate(() => (window as any).asok.map.getCenter().toArray() as [number, number]);
    const [s0, c0] = [await state(page), await centre()];
    await touch((i) => [[140 + 10 * i, 250]]);
    const [s1, c1] = [await state(page), await centre()];
    expect(s1.bearing).toBeCloseTo(s0.bearing, 3);
    expect(Math.hypot(c1[0] - c0[0], c1[1] - c0[1]) * 110_000, 'metres moved').toBeGreaterThan(20);
    expect(s1.focus).toBe(null);
    const around = (i: number, r: number): [number, number][] => [0, Math.PI].map((o) => [195 + r * Math.cos(o + i * 0.08), 250 + r * Math.sin(o + i * 0.08)]);
    await touch((i) => around(i, 60));
    const s2 = await state(page);
    expect(Math.abs(((s2.bearing - s1.bearing + 540) % 360) - 180)).toBeGreaterThan(20);
    await touch((i) => around(0, 35 + 5 * i));
    expect((await state(page)).zoom).toBeGreaterThan(s2.zoom + 0.3);
  });
  it('moves the map with a drag while the plot is edited, and still turns with a swipe', async () => {
    const { page } = await open();
    await example(page);
    const centre = () => page.evaluate(() => (window as any).asok.map.getCenter().toArray() as number[]);
    await edit(page);
    const [s0, c0] = [await state(page), await centre()];
    await page.mouse.move(900, 200);
    await page.mouse.down();
    await page.mouse.move(800, 260, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(200); await still(page);
    expect((await state(page)).bearing).toBeCloseTo(s0.bearing, 3);
    expect(Math.hypot((await centre())[0] - c0[0], (await centre())[1] - c0[1])).toBeGreaterThan(1e-5);
    for (let i = 0; i < 10; i++) await page.mouse.wheel(-14, 0);
    await still(page);
    expect((await state(page)).bearing).not.toBeCloseTo(s0.bearing, 0);
  });
  it('switches the city and the legal limit on and off, in the menu of things to show', async () => {
    const { page } = await open();
    await example(page);
    const shown = () => page.evaluate(() => (window as any).asok.city.group.visible as boolean);
    expect(await shown()).toBe(true);
    await button(page, 'What to show').click(); // it stays open, so several things can be switched
    await page.getByRole('switch', { name: 'City', exact: true }).click();
    expect(await shown()).toBe(false);
    expect(await page.getByRole('switch', { name: 'City', exact: true }).getAttribute('aria-checked')).toBe('false');
    await page.getByRole('switch', { name: 'City', exact: true }).click();
    expect(await shown()).toBe(true);
    const limit = () => page.evaluate(() => (window as any).asok.useStore.getState().view.envelope);
    expect(await limit()).toBe(true);
    await page.getByRole('switch', { name: 'Legal limit' }).click();
    expect(await limit()).toBe(false);
    await page.getByRole('switch', { name: 'Legal limit' }).click();
    expect(await limit()).toBe(true);
  });
});
