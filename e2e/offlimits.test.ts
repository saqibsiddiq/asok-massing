// 2. Land nobody can have.
import { describe, expect, it } from 'vitest';
import { button, goTo, open } from './app.ts';

const pieceNamed = (page: any, name: string) => page.evaluate((n: string) => (window as any).asok.land.list.find((x: any) => x.name === n).id, name);

describe('2. off limits', () => {
  it('marks a school, an embassy, a tax office, a hospital and a park as off limits, with no way to buy them', async () => {
    const { page } = await open();
    for (const name of ['Wattana Wittaya Academy', 'Embassy of India', 'Bangkok Area Revenue Office', 'Rutnin Eye Hospital', 'Benjakitti Park']) {
      const at = await goTo(page, await pieceNamed(page, name));
      await page.mouse.click(at.x, at.y);
      await expect.poll(() => page.locator('.panel').innerText(), { timeout: 5000 }).toContain(name);
      const text = await page.locator('.panel').innerText();
      expect(text).toContain('Off limits');
      expect(text).not.toMatch(/See what fits|Add it/);
      await button(page, 'Back').click();
    }
  });
  it('says a road is a road', async () => {
    const { page } = await open();
    await page.evaluate(() => (window as any).asok.map.jumpTo({ center: [100.5603, 13.7375], zoom: 18.5, pitch: 0, padding: { left: 370, top: 0, right: 0, bottom: 0 } }));
    const spot = await page.evaluate(() => {
      const { map, land, frame } = (window as any).asok;
      const road = (window as any).asok.map.querySourceFeatures('land').length;
      const m = frame.localToMercator;
      for (let x = -40; x < 60; x += 4) for (let y = -40; y < 60; y += 4) {
        if (land.at([x, y]) || land.at([x + 4, y]) || land.at([x, y + 4])) continue;
        const X = m[0] * x + m[4] * y + m[12], Y = m[1] * x + m[5] * y + m[13];
        const q = map.project([X * 360 - 180, (360 / Math.PI) * Math.atan(Math.exp((1 - 2 * Y) * Math.PI)) - 90]);
        if (q.x > 400 && q.x < 1200 && q.y > 50 && q.y < 660 && !map.queryRenderedFeatures(q, { layers: ['context'] }).length) return { x: q.x, y: q.y, road };
      }
      return null;
    });
    await page.mouse.click(spot!.x, spot!.y);
    await expect.poll(() => page.locator('.hint').innerText()).toContain('road or water');
  });
});
