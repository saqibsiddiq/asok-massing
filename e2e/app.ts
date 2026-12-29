import { chromium } from 'playwright-core';
import type { Browser, Page } from 'playwright-core';
import { afterAll, afterEach, beforeAll, expect } from 'vitest';

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist'] });
});
afterEach(() => Promise.all(browser?.contexts().map((c) => c.close()) ?? [])); // each page holds a whole city, so none may pile up
afterAll(() => browser?.close());

export const EXAMPLE = 'way/1038720209'; // on Asok Montri Road
export const NEXT_DOOR = 'way/1038720205'; // beside it, with a low building

export interface App { page: Page; errors: string[] }

/** The street map comes from outside, so by default it is cut off: the tests then need no internet. */
export async function open({ width = 1280, height = 820, hash = '', streets = false } = {}): Promise<App> {
  const context = await browser.newContext({ viewport: { width, height }, permissions: ['clipboard-read', 'clipboard-write'], hasTouch: width < 640 });
  const page = await context.newPage();
  await page.addInitScript(() => { try { localStorage.setItem('plot-demo', 'seen'); } catch { /* a blank page */ } }); // the demo has a test of its own
  page.setDefaultTimeout(8000); // a button that is not there should fail fast
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('ERR_FAILED')) errors.push(m.text()); });
  if (!streets) await page.route(/openfreemap/, (r) => r.abort());
  await page.route('**/api/chat', (r) => r.fulfill({ json: { ready: false } })); // no test may ever reach the real Claude
  await page.goto(`http://localhost:5199/${hash}`);
  await page.waitForFunction(() => (window as any).asok?.useStore.getState().drawn, null, { timeout: 30_000 });
  await still(page);
  return { page, errors };
}

/** Waits until the camera has stopped. */
export async function still(page: Page) {
  await page.waitForTimeout(120);
  await page.waitForFunction(() => { // a swipe glides on for a moment, so nothing may have changed for a while
    const w = window as any;
    const { map } = w.asok;
    const { lng, lat } = map.getCenter();
    const now = [lng, lat, map.getZoom(), map.getBearing(), map.getPitch()].join();
    if (map.isMoving() || now !== w.lastView) [w.lastView, w.since] = [now, performance.now()];
    return performance.now() - w.since > 90;
  }, null, { timeout: 10_000 });
}

export const state = (page: Page) => page.evaluate(() => {
  const s = (window as any).asok.useStore.getState();
  return {
    mode: s.mode as string, focus: s.focus as string | null, tip: s.tip as string | null, notice: s.notice as string | null,
    pieces: (s.input?.pieces ?? []) as string[], corners: (s.input?.edges ?? []).map((e: any) => e.a) as [number, number][], landM2: (s.numbers?.landM2 ?? 0) as number,
    floors: Math.max(0, ...(s.designs[s.shown]?.ok ? s.designs[s.shown].design.buildings.map((b: any) => b.floors.length) : [])), spinning: s.spinning as boolean,
    bearing: (window as any).asok.map.getBearing() as number, pitch: (window as any).asok.map.getPitch() as number, zoom: (window as any).asok.map.getZoom() as number,
  };
});

/** Screen position of a place on the ground. */
export const onScreen = (page: Page, at: readonly [number, number]) => page.evaluate((p) => {
  const q = (window as any).asok.map.project(p);
  return { x: q.x as number, y: q.y as number };
}, at as [number, number]);

/** A spot well inside a piece, for clicking. */
export const inside = (page: Page, id: string) => page.evaluate((i) => {
  const { land, frame, map } = (window as any).asok;
  const piece = land.get(i);
  const m = frame.localToMercator;
  const xs = piece.ring.map((p: number[]) => p[0]), ys = piece.ring.map((p: number[]) => p[1]);
  for (let k = 1; k < 400; k++) { // scattered points until one is clear of every side
    const x = Math.min(...xs) + ((k * 0.618) % 1) * (Math.max(...xs) - Math.min(...xs));
    const y = Math.min(...ys) + ((k * 0.414) % 1) * (Math.max(...ys) - Math.min(...ys));
    if ([[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4]].every(([a, b]) => land.at([x + a, y + b])?.id === i)) {
      const X = m[0] * x + m[4] * y + m[12], Y = m[1] * x + m[5] * y + m[13];
      const lng = X * 360 - 180, lat = (360 / Math.PI) * Math.atan(Math.exp((1 - 2 * Y) * Math.PI)) - 90;
      const q = map.project([lng, lat]);
      return { x: q.x, y: q.y, lng, lat };
    }
  }
  throw new Error(`No clear spot in ${i}`);
}, id);

/** Brings a place to the middle of the free part of the map, seen from above. */
export async function goTo(page: Page, id: string, zoom = 18) {
  const { lng, lat } = await inside(page, id);
  await page.evaluate(([x, y, z]) => (window as any).asok.map.jumpTo({ center: [x, y], zoom: z, pitch: 0, bearing: 0, padding: (window as any).asok.useStore.getState().mode === 'edit' ? { left: 324, top: 84, right: 324, bottom: 130 } : { left: 384, top: 0, right: 0, bottom: 130 } }), [lng, lat, zoom]);
  await still(page);
  return inside(page, id);
}

export async function dragTo(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, drop = true) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 8, from.y + ((to.y - from.y) * i) / 8);
  await page.waitForTimeout(150);
  if (drop) { await page.mouse.up(); await page.waitForTimeout(150); }
}

export const example = async (page: Page) => { await page.getByRole('button', { name: 'Show an example' }).click(); await page.waitForTimeout(150); await still(page); };
export const edit = async (page: Page) => { await more(page, 'Edit the shape'); await page.waitForTimeout(80); };
/** The row to open first, and the button in it that leads to the page. */
const PAGES = { Rules: ['rules', 'See every rule and the law'], Numbers: ['floors', 'All the numbers'], Money: ['money', 'Put in your own prices'], Land: [null, /^Land, roads and deed/] } as const;
/** Opens a page of the panels as a visitor would. Design is the first page of both. On a small screen the right tab comes first. */
export async function tab(page: Page, name: 'Design' | keyof typeof PAGES) {
  const small = await page.getByRole('tablist').count() > 0;
  for (const [side, back] of [['You get', 'What you get'], ['You choose', 'Your choices']] as const) {
    if (name !== 'Design' && (name === 'Land') !== (side === 'You choose')) continue;
    if (small) await page.getByRole('tab', { name: side }).click();
    if (await button(page, back).count()) await button(page, back).click();
  }
  if (name === 'Design') return;
  if (name === 'Land' && await page.locator('.sides').count()) return; // a plot with no road opens here by itself
  const [row, link] = PAGES[name];
  const fold = page.locator(`.fold-${row} .foldrow`);
  if (row && await fold.getAttribute('aria-expanded') !== 'true') await fold.click();
  await button(page, link).click();
}
/** What the picked design gives. */
export const gets = (page: Page) => page.locator('.side.right, .side.one');
export const chooses = (page: Page) => page.locator('.side.left');
/** Picks one of the three designs, or a use. */
export const pick = (page: Page, name: string) => page.locator('.designs label', { has: page.getByText(name, { exact: true }) }).click();
export const build = (page: Page, use: string) => page.locator('.uses').getByText(use, { exact: true }).click();
export const rule = (page: Page, name: string) => page.getByRole('list', { name: 'Key rules' }).getByRole('button', { name: new RegExp(`^${name}`) });
/** Opens one of the three rows of the right panel. */
export const fold = async (page: Page, row: 'floors' | 'rules' | 'money') => {
  const line = page.locator(`.fold-${row} .foldrow`);
  if (await line.getAttribute('aria-expanded') !== 'true') await line.click();
  return page.locator(`.fold-${row}`);
};
/** The start page shows the first few plots until asked for all. */
export const allLand = (page: Page) => page.getByRole('button', { name: /^Show all \d+/ }).click();
/** Clicks something in one of the two menus behind dots, and closes the menu if it is still open. */
export const more = async (page: Page, name: string) => {
  const dots = button(page, ['Edit the shape', 'Full view', 'Take the tour', 'How sure is this?', 'Redo'].includes(name) ? 'More' : 'What to show');
  const open = () => dots.getAttribute('aria-expanded');
  if (await open() !== 'true') await dots.click();
  await page.locator('.c-menu button', { hasText: new RegExp(`^${name.replace('?', '\\?')}`) }).first().click();
  if (await dots.count() && await open() === 'true') await page.keyboard.press('Escape');
};
export const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
export const noErrors = (app: App) => expect(app.errors).toEqual([]);

/** Square metres of the plot that lie outside its own pieces. */
export const spill = (page: Page) => page.evaluate(`(async () => {
  const { useStore, land, frame } = window.asok;
  const { subtract, regionArea } = await import('/src/geom/boolean.ts');
  const { ground } = await import('/src/land/land.ts');
  const { toLocal } = await import('/src/geom/projection.ts');
  const { signedArea } = await import('/src/geom/ring.ts');
  const { input } = useStore.getState();
  let ring = input.edges.map((e) => toLocal(frame, e.a));
  if (signedArea(ring) < 0) ring = ring.reverse();
  return regionArea(subtract([{ outer: ring, holes: [] }], ground(input.pieces.map((i) => land.get(i)))));
})()`) as Promise<number>; // as text, because the test runner rewrites imports in functions

/** Where the building's highest and lowest points are on the screen. */
export const buildingBox = (app: App) => app.page.evaluate(() => {
  const { map, useStore, layer } = (window as any).asok;
  const { massing } = useStore.getState();
  const M = layer.localToClip;
  const [w, h] = [map.getContainer().clientWidth, map.getContainer().clientHeight];
  const out = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9, w, h };
  for (let i = 0; i < massing.positions.length; i += 3) {
    const [x, y, z] = [massing.positions[i], massing.positions[i + 1], massing.positions[i + 2]];
    const p = [x, y, z, 1];
    const c = [0, 1, 3].map((r) => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r]);
    const [sx, sy] = [((c[0] / c[2] + 1) / 2) * w, ((1 - c[1] / c[2]) / 2) * h];
    out.x0 = Math.min(out.x0, sx); out.x1 = Math.max(out.x1, sx); out.y0 = Math.min(out.y0, sy); out.y1 = Math.max(out.y1, sy);
  }
  return out;
});

/** What a slider says while it is held. It only shows then, so this holds it still for a moment. */
export const heldNote = async (page: Page, name: string) => {
  const slider = page.getByLabel(name);
  await slider.evaluate((el: any) => { el._valueTracker?.setValue(''); el.dispatchEvent(new Event('input', { bubbles: true })); });
  const text = await page.locator('.mix .tip').innerText();
  await slider.dispatchEvent('change');
  return text;
};
