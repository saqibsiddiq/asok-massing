// 1. Land cannot be stretched over roads, neighbours or public places.
import { describe, expect, it } from 'vitest';
import { button, dragTo, edit, example, EXAMPLE, goTo, inside, noErrors, onScreen, open, spill, state, tab } from './app.ts';

describe('1. land stays inside its borders', () => {
  it('stops every corner at the border when pulled 90 m outwards', async () => {
    const app = await open();
    const { page } = app;
    await example(page);
    await edit(page);
    await goTo(page, EXAMPLE, 17.6);
    const before = await state(page);
    const middle = await inside(page, EXAMPLE);
    for (let i = 0; i < before.corners.length; i++) {
      const from = await onScreen(page, before.corners[i]);
      const d = Math.hypot(from.x - middle.x, from.y - middle.y);
      await dragTo(page, from, { x: from.x + ((from.x - middle.x) / d) * 200, y: from.y + ((from.y - middle.y) / d) * 200 });
      expect(await spill(page), `corner ${i}`).toBeLessThan(1.5);
      if ((await state(page)).corners.join() !== before.corners.join()) await page.keyboard.press('Control+z');
    }
    // The + in the middle of each side adds a corner, which has to stay inside as well.
    for (let i = 0; i < before.corners.length; i++) {
      const [a, b] = [before.corners[i], before.corners[(i + 1) % before.corners.length]];
      const from = await onScreen(page, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
      const d = Math.hypot(from.x - middle.x, from.y - middle.y);
      await dragTo(page, from, { x: from.x + ((from.x - middle.x) / d) * 90, y: from.y + ((from.y - middle.y) / d) * 90 });
      expect(await spill(page), `side ${i}`).toBeLessThan(1.5);
      expect(await page.evaluate(() => (window as any).asok.useStore.getState().numbers.problem)).toBeNull();
      if ((await state(page)).corners.join() !== before.corners.join()) await page.keyboard.press('Control+z');
    }
    expect((await state(page)).landM2).toBeLessThanOrEqual(before.landM2 + 1);
    noErrors(app);
  });
  it('says what is in the way: a road or a named neighbour', async () => {
    const { page } = await open();
    await example(page);
    await edit(page);
    await goTo(page, EXAMPLE, 17.6);
    const { corners } = await state(page);
    const west = corners.reduce((a, b) => (b[0] < a[0] ? b : a));
    const south = corners.reduce((a, b) => (b[1] < a[1] ? b : a));
    const w = await onScreen(page, west);
    await dragTo(page, w, { x: w.x - 25, y: w.y });
    expect(await page.locator('.hint').innerText()).toMatch(/road or water/);
    const s = await onScreen(page, south);
    await dragTo(page, s, { x: s.x + 10, y: s.y + 60 });
    expect(await page.locator('.hint').innerText()).toMatch(/not your land|road or water/);
  });
  it('still lets you use less of your land, and undo it', async () => {
    const { page } = await open();
    await example(page);
    await edit(page);
    await goTo(page, EXAMPLE, 18);
    const before = await state(page);
    const middle = await inside(page, EXAMPLE);
    const i = before.corners.reduce((b, c, k) => (c[0] - c[1] > before.corners[b][0] - before.corners[b][1] ? k : b), 0);
    const from = await onScreen(page, before.corners[i]);
    await dragTo(page, from, { x: from.x + (middle.x - from.x) * 0.3, y: from.y + (middle.y - from.y) * 0.3 });
    const after = await state(page);
    expect(after.landM2).toBeLessThan(before.landM2 - 20);
    await button(page, 'Undo').click();
    expect((await state(page)).landM2).toBeCloseTo(before.landM2, 1);
  });
  it('cuts a school out of a drawing and says so', async () => {
    const { page } = await open();
    await button(page, 'Draw my plot').click();
    const school = await page.evaluate(() => {
      const p = (window as any).asok.land.list.find((x: any) => x.name === 'Sawasdee Witthaya School');
      return { id: p.id, at: p.at };
    });
    await goTo(page, school.id, 17.6);
    const c = await onScreen(page, school.at);
    for (const [dx, dy] of [[-110, -110], [110, -110], [110, 110], [-110, 110]]) { await page.mouse.click(c.x + dx, c.y + dy); await page.waitForTimeout(60); }
    await button(page, 'Done').click();
    const s = await state(page);
    expect(s.mode).toBe('edit');
    expect(s.pieces).not.toContain(school.id);
    expect(s.notice).toContain('Sawasdee Witthaya School');
    expect(await spill(page)).toBeLessThan(1.5);
  });
  it('refuses a drawing that is only park', async () => {
    const { page } = await open();
    await button(page, 'Draw my plot').click();
    const id = await page.evaluate(() => (window as any).asok.land.list.find((x: any) => x.name === 'Benjakitti Park').id);
    const c = await goTo(page, id, 18);
    for (const [dx, dy] of [[-4, -4], [4, -4], [4, 4]]) { await page.mouse.click(c.x + dx * 5, c.y + dy * 5); await page.waitForTimeout(60); }
    await button(page, 'Done').click();
    expect((await state(page)).mode).toBe('draw');
    expect(await page.getByRole('alert').innerText()).toMatch(/nobody can buy/);
  });
  it('opens a shared link with the same land', async () => {
    const { page } = await open();
    await example(page);
    await tab(page, 'Land');
    await button(page, 'Add Building').click();
    const [mine, hash] = [await state(page), await page.evaluate(() => location.hash)];
    const theirs = await state((await open({ hash })).page);
    expect(theirs.pieces.toSorted()).toEqual(mine.pieces.toSorted());
    expect(theirs.landM2).toBeCloseTo(mine.landM2, 1);
  });
});
