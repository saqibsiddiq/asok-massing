// What the assignment asks for, checked on the page as a reviewer would.
import { describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { build, button, example, fold, gets, goTo, noErrors, onScreen, open, spill, state, tab } from './app.ts';

const YARD = 'way/1336822609'; // open land on Soi Sukhumvit 6
const envelope = (page: Page) => page.evaluate(() => {
  const e = (window as any).asok.envelopeMesh;
  return { corners: e.positions.length as number, topM: e.topM as number };
});
const rules = (page: Page) => page.getByRole('list', { name: 'Key rules' });

describe('the assignment', () => {
  it('starts by drawing a plot of any shape on the map, which is then yours', async () => {
    const app = await open();
    const { page } = app;
    await button(page, 'Draw my plot').click();
    await goTo(page, YARD, 19);
    const c = await page.evaluate((id) => (window as any).asok.land.get(id).at, YARD);
    const { x, y } = await onScreen(page, c);
    for (const [dx, dy] of [[-90, -60], [60, -80], [90, 10], [20, 0], [10, 70], [-70, 60]]) { await page.mouse.click(x + dx, y + dy); await page.waitForTimeout(60); }
    await button(page, 'Done').click();
    const s = await state(page);
    expect(s.mode).toBe('edit');
    expect(s.corners.length).toBeGreaterThanOrEqual(5);
    expect(await spill(page)).toBeLessThan(1.5);
    expect(await page.locator('.topbar').innerText()).toContain('My plot');
    await tab(page, 'Land');
    expect(await page.locator('.side.left').innerText()).not.toMatch(/owners? still to agree/);
    noErrors(app);
  });
  it('shows the allowed space, three designs and their verdicts without a click, and the key rules with one', async () => {
    const { page } = await open();
    await example(page);
    expect((await envelope(page)).corners).toBeGreaterThan(0);
    expect(await page.evaluate(() => (window as any).asok.useStore.getState().view.envelope)).toBe(true);
    for (const card of await page.locator('.designs label').allInnerTexts()) expect(card).toMatch(/\d+ floors[\s\S]*homes/);
    expect(await gets(page).innerText()).toMatch(/\d+ floors[\s\S]*\d+ homes[\s\S]*Floors[\s\S]*All floors\s*[\d,]+ m²[\s\S]*Rules\s*(All pass|\d+ to confirm)[\s\S]*Money/);
    const short = await (await fold(page, 'rules')).innerText();
    expect(short).toMatch(/Height\s*\d+ of \d+ m/);
    expect(short).toMatch(/Floor space\s*[\d.]+ of 10/);
    expect(await (await fold(page, 'floors')).innerText()).toMatch(/All floors[\s\S]*times the land\. The law allows 10/);
    expect(await page.locator('.designs label').count()).toBe(3);
    await tab(page, 'Rules');
    const text = await rules(page).innerText();
    for (const rule of ['Floors', 'Open space', 'Road gap', 'Neighbours', 'Height']) expect(text).toContain(rule);
    expect(await rules(page).locator('li[data-status="fail"]').count()).toBe(0);
    const said = await rules(page).locator('button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')!));
    expect(said).toHaveLength(5);
    for (const s of said) expect(s, 'a dial says its figure in words too').toMatch(/^[A-Z][a-z ]+: .{8,}\. \w+/);
    expect(await page.locator('.zone').innerText()).toBe('Zone พ.5: floors can add up to 10 times the land.');
  });
  it('changes the allowed space and the rules when the road or the use changes, with no reload', async () => {
    const { page } = await open();
    await example(page);
    // The example touches more than one road and misses the 60 m limits, so by law each road limits its height.
    expect(await page.locator('.roadline').innerText()).toContain('other roads limit the height too');
    await page.evaluate(() => { (window as any).same = true; });
    const width = page.locator('.roadline input');
    await tab(page, 'Land');
    const all = page.locator('.roads').getByLabel(/Road width/);
    for (let i = 0; i < await all.count(); i++) { await all.nth(i).fill('30'); await all.nth(i).press('Enter'); }
    await tab(page, 'Design');
    await tab(page, 'Rules'); // the rules on the right change while the road on the left does
    await width.fill('16');
    await width.press('Enter');
    const [before, was] = [await envelope(page), await rules(page).innerText()];
    await width.fill('29');
    await width.press('Enter');
    await button(page, 'Asok Montri Road: more').click();
    expect(await width.inputValue()).toBe('30');
    const wide = await envelope(page);
    expect(wide.topM).toBeGreaterThan(before.topM + 5);
    expect(await rules(page).innerText()).not.toBe(was);
    await width.fill('8');
    await width.press('Enter');
    expect((await envelope(page)).topM).toBeLessThan(wide.topM);
    await tab(page, 'Design');
    const homes = await gets(page).innerText();
    await build(page, 'Offices');
    expect(await gets(page).innerText()).not.toBe(homes);
    expect(await page.evaluate(() => (window as any).same)).toBe(true);
  });
  it('uses stricter limits outside the zone and near its edge', async () => {
    const { page } = await open();
    const zoneOn = async (id: string) => {
      await page.evaluate(`import('/src/state/store.ts').then((s) => s.startWith('${id}'))`);
      await tab(page, 'Rules');
      const text = await page.locator('.zone').innerText();
      const far = await page.evaluate(() => {
        const s = (window as any).asok.useStore.getState();
        return s.designs[s.shown].ok ? s.designs[s.shown].design.checks.find((c: any) => c.id === 'FAR').required : null;
      });
      return [text, far];
    };
    expect(await zoneOn('way/1456733627')).toEqual(['Zone พ.5: floors can add up to 10 times the land.', 10]);
    expect(await zoneOn('way/1306270757')).toEqual(['Zone ย.10: floors can add up to 8 times the land.', 8]);
    const [text, far] = await zoneOn('way/1288203511');
    expect(text).toMatch(/^Too close to a zone edge/);
    expect(far).toBe(8);
  });
  it('keeps land still to buy apart from your own, in a shared link too', async () => {
    const { page } = await open();
    await example(page);
    await tab(page, 'Land');
    await button(page, 'Add Building').click();
    const hash = await page.evaluate(() => location.hash);
    const { page: other } = await open({ hash });
    expect(await other.locator('.topbar').innerText()).toContain('My plot');
    expect(await gets(other).innerText()).toContain('Land to buy');
    await button(other, /^Land to buy/).click();
    expect(await other.locator('.mine').innerText()).toContain('Land to buy');
    expect(await other.locator('.mine ul').first().locator('li').count()).toBe(1);
  });
});
