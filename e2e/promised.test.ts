import { describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { build, gets, more, open, pick, rule, still, tab } from './app.ts';

const example = async (size = {}) => {
  const app = await open(size);
  await app.page.getByRole('button', { name: 'Show an example' }).click();
  await still(app.page);
  return app;
};
const design = (page: Page) => page.evaluate(() => {
  const s = (window as any).asok.useStore.getState();
  const r = s.designs[s.shown];
  return { id: s.shown as string, m2: (r.ok ? r.design.metrics.gfaM2 : 0) as number, fails: r.ok ? r.design.checks.filter((c: any) => c.status === 'fail').length as number : -1, stop: r.ok ? r.design.stoppedBy as string : '', land: s.numbers.landM2 as number };
});

describe('more to choose from', () => {
  it('has terraces and hotels that break no rule', async () => {
    const { page, errors } = await example();
    await pick(page, 'Terraces');
    expect(await design(page)).toMatchObject({ id: 'C', fails: 0 });
    await page.getByRole('radio', { name: 'Hotel' }).check({ force: true });
    await page.waitForFunction(() => /rooms/.test(document.querySelector('.designs')!.textContent!));
    expect(await design(page)).toMatchObject({ fails: 0 });
    expect(await gets(page).innerText()).toContain('Hotel');
    expect(errors).toEqual([]);
  });
  it('builds less for less money, less again for a better finish, and undoes it', async () => {
    const { page, errors } = await example();
    const full = await design(page);
    const slider = page.getByLabel('Budget to build');
    await slider.focus();
    for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowLeft');
    await page.waitForFunction(() => (window as any).asok.useStore.getState().input.floorCapM2 > 0);
    const poor = await design(page);
    expect(poor.m2).toBeLessThan(full.m2 * 0.7);
    expect(poor).toMatchObject({ stop: 'BUDGET', fails: 0 });
    await tab(page, 'Money');
    await page.getByRole('button', { name: 'Luxury' }).click();
    expect((await design(page)).m2).toBeLessThan(poor.m2);
    for (let i = 0; i < 20; i++) await page.getByRole('button', { name: 'Undo' }).click(); // one for each press of the key
    expect(await page.getByRole('button', { name: 'Undo' }).count() && await page.getByRole('button', { name: 'Undo' }).isEnabled()).toBeFalsy();
    expect((await design(page)).m2).toBeCloseTo(full.m2, 0);
    expect(errors).toEqual([]);
  });
  it('leaves each slider where it was put, and hatches what the other one leaves no use for', async () => {
    const { page, errors } = await example();
    const at = (name: string) => page.getByLabel(name).evaluate((e: HTMLInputElement) => Number(e.value));
    const hatched = () => page.locator('.mix[data-kind=budget] .off.high').evaluateAll((all) => all.reduce((s, e) => s + e.getBoundingClientRect().width, 0));
    const press = async (name: string, key: string, times: number) => {
      await page.getByLabel(name).focus();
      for (let i = 0; i < times; i++) await page.keyboard.press(key);
      await page.waitForTimeout(200);
    };
    const line = () => page.locator('.mix[data-kind=budget] .tip').innerText();
    await press('Budget to build', 'ArrowLeft', 20);
    const [money, garden] = [await at('Budget to build'), await at('Building or garden')];
    expect(await line()).toContain('all your budget pays for');
    expect(await hatched()).toBe(0);
    await press('Building or garden', 'End', 1);
    expect(await at('Building or garden')).toBeGreaterThan(garden);
    expect(await at('Budget to build')).toBe(money);
    const some = await hatched();
    expect(some).toBeGreaterThan(20);
    expect(await line()).toMatch(/is left over\. Less garden would use more of it/);
    const green = await at('Building or garden');
    await pick(page, 'Low building');
    await page.waitForTimeout(200);
    expect(await hatched()).toBeGreaterThan(some);
    await build(page, 'Offices'); // costs less to build
    await page.waitForTimeout(200);
    expect(await page.locator('.mix[data-kind=budget] .ends').innerText()).toContain(`฿${money / 1e6} million`);
    await build(page, 'Homes');
    await page.waitForTimeout(200);
    expect([await at('Budget to build'), await at('Building or garden')]).toEqual([money, green]);
    expect((await design(page)).fails).toBe(0);
    expect(errors).toEqual([]);
  });
  it('works out other uses, and switches to one', async () => {
    const { page } = await example();
    await tab(page, 'Money');
    expect(await page.locator('.money').innerText()).toMatch(/Building\s+฿\d+ (million )?to \d+[\s\S]*The land could be worth/);
    await tab(page, 'Numbers');
    await page.getByRole('button', { name: 'What if…' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.turns li b').length === 6);
    expect(await page.locator('.turns').innerText()).toMatch(/28 m wide, not 30[\s\S]*Offices instead/);
    await page.getByRole('button', { name: 'Offices instead' }).click();
    expect(await page.evaluate(() => (window as any).asok.useStore.getState().input.use)).toBe('office');
  });
});

describe('the land, more exactly', () => {
  it('goes by the title deed where that is smaller, and keeps it in the link', async () => {
    const { page } = await example();
    const before = await design(page);
    await tab(page, 'Land');
    await page.getByText('Size on the title deed').click();
    await page.getByLabel('Rai').fill('1');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => (window as any).asok.useStore.getState().input.deedM2 === 1600);
    const after = await design(page);
    expect(after.land).toBe(1600);
    expect(after.m2).toBeLessThanOrEqual(before.m2 * 1.01);
    expect(await page.locator('.deed').innerText()).toMatch(/16% less[\s\S]*Check the outline/);
    const { page: again } = await open({ hash: new URL(page.url()).hash });
    expect((await design(again)).land).toBe(1600);
  });
  it('takes typed corners, and says when they make no plot', async () => {
    const { page, errors } = await example();
    const corners = await page.evaluate(() => (window as any).asok.useStore.getState().input.edges.map((e: any) => `${e.a[1]}, ${e.a[0]}`).join('\n'));
    const { land } = await design(page);
    await page.getByRole('button', { name: 'New plot' }).click();
    await page.getByRole('button', { name: 'Draw my plot' }).click();
    await page.getByText('I have the corner coordinates').click();
    await page.getByLabel('Corner coordinates').fill('hello');
    await page.getByRole('button', { name: 'Use these corners' }).click();
    expect(await page.getByRole('alert').innerText()).toContain('at least 3 corners');
    await page.getByLabel('Corner coordinates').fill(corners);
    await page.getByRole('button', { name: 'Use these corners' }).click();
    await still(page);
    expect(Math.abs((await design(page)).land - land)).toBeLessThan(5);
    expect(errors).toEqual([]);
  });
});

describe('the law and the drawings', () => {
  it('boxes the passage on the printed page', async () => {
    const { page, errors } = await example();
    await tab(page, 'Rules');
    await rule(page, 'Height').click();
    await page.getByRole('button', { name: 'See it in the printed law' }).click();
    await page.waitForFunction(() => document.querySelector<HTMLImageElement>('.lawpage img')?.complete);
    const [box, sheet, picture] = await Promise.all(['.lawpage mark', '.lawpage .sheet', '.lawpage img'].map(async (s) => (await page.locator(s).boundingBox())!));
    expect((box.y - picture.y) / picture.height).toBeCloseTo(632 / 842, 2);
    expect(box.y).toBeGreaterThanOrEqual(sheet.y - 1); // scrolled to it
    expect(box.y + box.height).toBeLessThanOrEqual(sheet.y + sheet.height + 1);
    await page.getByRole('button', { name: 'Close' }).click();
    expect(await page.locator('.lawpage').count()).toBe(0);
    expect(errors).toEqual([]);
  });
  it("checks an architect's numbers and lists what waits for drawings", async () => {
    const { page } = await example();
    await tab(page, 'Rules');
    await page.getByText('For the drawings stage').click();
    expect(await page.locator('.later').innerText()).toMatch(/Access for everyone[\s\S]*Energy code/);
    await page.getByText("Check an architect's plan").click();
    await page.getByLabel('All floors together (m²)').fill('16000');
    expect(await page.locator('.found').innerText()).toContain('within the limits');
    await page.getByLabel('Height to the roof (m)').fill('60');
    await page.getByLabel('Smallest gap to the road (m)').fill('4');
    expect(await page.locator('.found').innerText()).toMatch(/1 limit is broken[\s\S]*Gap to the road/);
  });
});

describe('looking at it', () => {
  it('writes the sizes beside the building, and takes them away', async () => {
    const { page, errors } = await example();
    const tags = page.locator('.tags > :is(.tag-roof, .tag-floors):visible');
    expect(await tags.allInnerTexts(), 'only the height until somebody turns to the floors').toEqual([expect.stringMatching(/^\d+ m$/)]);
    const row = page.locator('.fold-floors .foldrow');
    await row.click(); // shut, then opened by hand
    await row.click();
    expect((await tags.allInnerTexts()).join('|')).toMatch(/^(?=.*Parking \d+ floors)(?=.*Homes \d+ floors)(?=.*\d+ m\b)/);
    const boxes = (await Promise.all((await tags.all()).map((t) => t.boundingBox()))).map((b) => b!).sort((a, b) => a.y - b.y);
    for (let i = 1; i < boxes.length; i++) expect(boxes[i].y).toBeGreaterThanOrEqual(boxes[i - 1].y + boxes[i - 1].height);
    await more(page, 'Sizes');
    expect(await tags.count()).toBe(0);
    expect(errors).toEqual([]);
  });
  it('has an evening light and a drawing of the heights around it', async () => {
    const { page, errors } = await example();
    const light = () => page.evaluate(() => getComputedStyle(document.querySelector<HTMLElement>('.map')!).backgroundColor);
    const day = await light();
    await more(page, 'Evening light');
    expect(await light()).not.toBe(day);
    await more(page, 'Daylight');
    expect(await light()).toBe(day);
    await more(page, 'Compare heights');
    expect(await page.locator('.skyline').innerText()).toMatch(/lower than \d+ buildings|tallest building|lower than one/);
    expect(await page.locator('.skyline svg text.own').textContent()).toMatch(/Yours, \d+ m/);
    expect(errors).toEqual([]);
  });
  it('stays inside a phone screen on every page', async () => {
    const { page, errors } = await example({ width: 390, height: 844 });
    for (const name of ['Tall tower', 'Low building', 'Terraces']) { // the height never slides under the bars
      await pick(page, name);
      await still(page);
      const [tag, top, bar] = [(await page.locator('.tags .tag-roof').boundingBox())!, (await page.locator('.topbar .which').boundingBox())!, (await page.locator('.viewbar').boundingBox())!];
      expect(tag.x, name).toBeGreaterThanOrEqual(0);
      expect(tag.x + tag.width, name).toBeLessThanOrEqual(390);
      expect(tag.y, name).toBeGreaterThanOrEqual(top.y + top.height);
      expect(tag.y + tag.height, name).toBeLessThanOrEqual(bar.y);
    }
    for (const name of ['Design', 'Rules', 'Numbers', 'Money', 'Land'] as const) {
      await tab(page, name);
      await page.evaluate(() => document.querySelectorAll<HTMLDetailsElement>('.scroll details').forEach((d) => { d.open = true; }));
      const over = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.panel *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && getComputedStyle(e).position !== 'absolute').map((e) => `${e.tagName}.${e.className} ${e.textContent!.slice(0, 40)}`));
      expect(over, name).toEqual([]);
      expect(await page.locator('.side .scroll').evaluate((e) => e.scrollTop), 'a new page starts at its top').toBe(0);
    }
    expect(errors).toEqual([]);
  });
});
