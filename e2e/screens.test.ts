// 4 and 5. Short menus that work, on any screen.
import { describe, expect, it } from 'vitest';
import { build, button, buildingBox, chooses, edit, example, fold, gets, noErrors, open, pick, state, tab } from './app.ts';
import type { App } from './app.ts';

const nothingCovers = async (app: App, boxes: string[]) => {
  const rects = [];
  for (const b of boxes) if (await app.page.locator(b).isVisible()) rects.push([b, (await app.page.locator(b).boundingBox())!] as const);
  for (const [a, p] of rects) for (const [b, q] of rects) {
    if (a < b) expect(p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height, `${a} over ${b}`).toBe(false);
  }
};

describe('4. short menus that work', () => {
  it('starts with little to read, and opens each detail only when asked', async () => {
    const app = await open();
    const { page } = app;
    await example(page);
    const words = async () => (await page.locator('.panel').allInnerTexts()).join(' ').split(/\s+/).length;
    expect(await words()).toBeLessThan(230);
    for (const [name, text] of [['Rules', 'Passes'], ['Numbers', 'The most the law allows'], ['Money', 'to cover the cost'], ['Land', 'Add land next door']] as const) {
      await tab(page, name);
      expect(await (name === 'Land' ? chooses(page) : gets(page)).innerText()).toContain(text);
      expect(await page.locator('.designs').isVisible(), 'the designs stay on top').toBe(true);
    }
    expect(await chooses(page).innerText()).toContain('Neighbour, our wall');
    // The name of the panel stays put while a long page moves under it.
    await tab(page, 'Rules');
    const head = page.locator('.side.right > header');
    const before = await head.boundingBox();
    await page.locator('.side.right .scroll').evaluate((e) => e.scrollTo(0, e.scrollHeight));
    expect(await head.boundingBox()).toEqual(before);
    await tab(page, 'Design');
    expect(await words()).toBeLessThan(230);
    noErrors(app);
  });
  it('starts with the design that has more floor space, until somebody chooses', async () => {
    const { page } = await open();
    await page.locator('.lands button').first().click(); // too narrow a road for a tower
    const far = () => page.evaluate(() => {
      const { designs, shown } = (window as any).asok.useStore.getState();
      return [designs[shown].design.metrics.far, designs.A.design.metrics.far, designs.B.design.metrics.far] as number[];
    });
    const [shown, a, b] = await far();
    expect(shown).toBe(Math.max(a, b));
    await pick(page, 'More garden');
    await build(page, 'Offices');
    expect((await far())[0]).toBe((await far())[2]);
  });
  it('builds shops with homes above, says so everywhere, and keeps it in the link', async () => {
    const app = await open();
    const { page } = app;
    await example(page);
    await build(page, 'Shops + homes');
    const check = async () => {
      expect(await gets(page).innerText()).toMatch(/floors[\s\S]*homes[\s\S]*Rules\s*(All pass|\d+ to confirm)/);
      expect(await (await fold(page, 'floors')).innerText()).toMatch(/Homes[\s\S]*Shops/);
      expect(await page.locator('.uses input:checked').evaluate((el) => el.parentElement!.textContent)).toBe('Shops + homes');
    };
    await check();
    await page.waitForTimeout(600); // the address is written shortly after a change
    await page.reload();
    await page.waitForFunction(() => (window as any).asok?.useStore.getState().ready);
    await gets(page).locator('.big').waitFor();
    await check();
  });
  it('shows the building clear, and the dots only while editing', async () => {
    const { page } = await open();
    await example(page);
    expect(await page.locator('.corner:visible, .edge-label:visible').count()).toBe(0);
    await edit(page);
    expect(await page.locator('.corner:visible').count()).toBeGreaterThan(2);
    await button(page, 'Done editing').click();
    expect(await page.locator('.corner:visible').count()).toBe(0);
  });
  it('always offers a way to other land and back', async () => {
    const { page } = await open();
    await example(page);
    await button(page, 'New plot').click();
    expect((await state(page)).mode).toBe('browse');
    await button(page, 'Back to my plot').click();
    expect((await state(page)).mode).toBe('edit');
  });
  it('changes the answer with the use and the kind of building', async () => {
    const { page } = await open();
    await example(page);
    const answer = () => gets(page).innerText();
    const homes = await answer();
    await build(page, 'Offices');
    const offices = await answer();
    expect(offices).toContain('Offices');
    expect(offices).not.toBe(homes);
    await pick(page, 'Low building');
    expect(await answer()).not.toBe(offices);
  });
});

it('opens under its own name, and says what is real and what is a guess', async () => {
  const app = await open();
  const { page } = app;
  expect(await page.title()).toMatch(/what can you build here/i);
  expect(await page.locator('.splash').count()).toBe(0);
  await button(page, 'How sure is it?').click();
  expect(await page.getByRole('dialog').innerText()).toMatch(/OpenStreetMap[\s\S]*best guess[\s\S]*road width[\s\S]*Made up[\s\S]*not legal advice/i);
  await page.keyboard.press('Escape');
  expect(await page.getByRole('dialog').count()).toBe(0);
  noErrors(app);
});

describe('5. easy on any screen', () => {
  it.each([1130, 1280, 1440])('keeps a long road name clear of the designs at %i wide', async (width) => {
    const app = await open({ width, height: 800 });
    const { page } = app;
    await page.evaluate(`import('/src/state/store.ts').then((s) => {
      const long = window.asok.land.list.filter((p) => p.kind === 'empty').sort((a, b) => (b.road ?? '').length - (a.road ?? '').length)[0];
      s.startWith(long.id);
    })`);
    await page.locator('.topbar .designs').waitFor();
    await nothingCovers(app, ['.which', '.topbar .designs', '.actions']);
    await button(page, 'New plot').click();
    expect((await state(page)).mode).toBe('browse');
  });
  it.each([[1280, 820], [1024, 700], [768, 1024], [390, 844]])('has nothing overlapping at %i by %i', async (width, height) => {
    const app = await open({ width, height });
    expect(await app.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await example(app.page);
    if (height === 844) { // on a phone every design shows without scrolling
      const a = (await app.page.locator('.designs').boundingBox())!;
      expect(a.y + a.height).toBeLessThan(height);
    }
    const always = ['.topbar', '.side.left', '.side.right', '.viewbar', '.compassbox', '.maplibregl-ctrl-attrib', ...(width > 640 ? ['.askbar'] : [])]; // on a phone the ask box is the foot of the sheet
    await nothingCovers(app, [...always, '.hint']);
    const b = await buildingBox(app);
    expect(b.y0).toBeGreaterThan(0);
    await button(app.page, 'Sun').click();
    await nothingCovers(app, [...always, '.sunbar', '.hint', '.legend']);
    await button(app.page, 'Sun').click();
    await app.page.locator('.viewbar').getByText('Street', { exact: true }).click();
    await app.page.locator('.streetname').waitFor();
    await nothingCovers(app, [...always, '.streettop', '.streetname', '.street .hint', '.streetcompass']);
    noErrors(app);
  });
  it('works with the keyboard alone', async () => {
    const { page } = await open();
    await button(page, 'Show an example').focus();
    await page.keyboard.press('Enter');
    expect((await state(page)).mode).toBe('edit');
    const before = await state(page);
    await button(page, 'More').focus();
    await page.keyboard.press('Enter');
    await button(page, 'Edit the shape').focus();
    await page.keyboard.press('Enter');
    await page.locator('.corner').first().focus();
    for (const k of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) await page.keyboard.press(k);
    expect((await state(page)).landM2).toBeLessThanOrEqual(before.landM2 + 1);
  });
  it('works with the street map too, and names what is off limits', async () => {
    const app = await open({ streets: true });
    if (!(await app.page.evaluate(() => !!(window as any).asok.map.getLayer('land-names')))) return; // no internet here
    await example(app.page);
    expect((await state(app.page)).floors).toBeGreaterThan(0);
    noErrors(app);
  });
});
