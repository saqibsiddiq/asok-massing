// The ask box: what the app answers by itself, and the back and forth with Claude, played here by a script.
import { describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { button, example, fold, noErrors, open, state, still } from './app.ts';

const box = (page: Page) => page.getByLabel('Ask, or say what to change');
const talk = (page: Page) => page.getByRole('region', { name: 'Answers' });
const ask = async (page: Page, text: string) => {
  await box(page).fill(text);
  await box(page).press('Enter');
  await talk(page).locator('.words[aria-busy="false"]').waitFor();
};
const input = (page: Page) => page.evaluate(() => JSON.parse(JSON.stringify((window as any).asok.useStore.getState().input)) as { use: string; budget?: number });
const last = (page: Page) => talk(page).locator('.answer').last().innerText();

type Turn = { content: object[]; stop: string } | { failed: string } | { status: number; why: string };
/** Lets Claude be played by a list of turns, and keeps what it was sent. */
async function play(page: Page, turns: Turn[]) {
  const heard: { messages: { role: string; content: any[] }[] }[] = [];
  await page.route('**/api/chat', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { ready: true } });
    heard.push(route.request().postDataJSON());
    const t = turns[heard.length - 1];
    if ('why' in t) return route.fulfill({ status: t.status, json: { why: t.why } });
    if ('failed' in t) return route.fulfill({ body: `${JSON.stringify({ text: 'Half an' })}\n${JSON.stringify(t)}\n` });
    const words = t.content.flatMap((b: any) => (b.type === 'text' ? [JSON.stringify({ text: b.text })] : []));
    return route.fulfill({ body: `${[...words, JSON.stringify({ done: t })].join('\n')}\n` });
  });
  return heard;
}
const text = (t: string) => ({ type: 'text', text: t });
const call = (id: string, name: string, given: object) => ({ type: 'tool_use', id, name, input: given });

describe('answers without Claude', () => {
  it('says why it cannot go higher, with the figures of the panel', async () => {
    const app = await open();
    const { page } = app;
    await example(page);
    await box(page).click(); // good questions wait until somebody clicks the box
    await page.locator('.ideas').getByRole('button', { name: /^Why (only|not higher)/ }).click();
    await talk(page).locator('.words[aria-busy="false"]').waitFor();
    const m = /Height\s*(\d+) of (\d+) m/.exec(await (await fold(page, 'rules')).innerText())!;
    expect(await last(page)).toContain(`${m[1]} m tall`);
    expect(await last(page)).toContain(`${m[2]} m at the back`);
    noErrors(app);
  });
  it('changes the plan in plain words, and one press takes it back', async () => {
    const app = await open();
    const { page } = app;
    await example(page);
    const before = await input(page);
    await ask(page, 'make it a hotel under 500 million');
    expect((await input(page)).use).toBe('hotel');
    expect(await last(page)).toMatch(/hotel rooms/);
    await button(page, 'Undo this').click();
    expect(await input(page)).toEqual(before);
    expect(await button(page, 'Undo this').count()).toBe(0);
    noErrors(app);
  });
  it('sets several things at once, and answers questions about the plan', async () => {
    const app = await open();
    const { page } = app;
    await example(page);
    await ask(page, 'offices with 30% garden');
    expect((await input(page)).use).toBe('office');
    expect(await last(page)).toMatch(/3\d% garden|29% garden|28% garden/);
    await button(page, 'Undo this').click();
    expect((await input(page)).use).toBe('condo');
    await ask(page, '10 floors');
    expect((await state(page)).floors).toBe(10);
    const kept = await input(page);
    for (const [question, says] of [['how many homes?', /room for about/], ['is there enough parking?', /parking spaces/], ['which design is best?', /holds the most/], ['who owns this land?', /do not know who owns/]] as const) {
      await ask(page, question);
      expect(await last(page)).toMatch(says);
    }
    expect(await input(page), 'a question changes nothing').toEqual(kept);
    noErrors(app);
  });
  it('finds land from the first page, and opens it', async () => {
    const { page } = await open();
    await ask(page, 'find land for 50 homes');
    await talk(page).locator('.plots button').first().click();
    await still(page);
    expect((await state(page)).mode).toBe('edit');
    expect((await state(page)).floors).toBeGreaterThan(0);
  });
  it('says what it can do when the chat is off', async () => {
    const { page } = await open();
    await example(page);
    await ask(page, 'tell me a story');
    expect(await last(page)).toContain('did not understand');
  });
});

describe('answers from Claude', () => {
  it('carries out a call, sends the result back, and leaves an undo', async () => {
    const app = await open();
    const { page } = app;
    const heard = await play(page, [
      { content: [text('One moment.'), call('a', 'change_plan', { use: 'office' })], stop: 'tool_use' },
      { content: [text('Done: offices now.')], stop: 'end_turn' },
    ]);
    await example(page);
    await ask(page, 'could my sister work here?');
    expect((await input(page)).use).toBe('office');
    expect(await last(page)).toMatch(/One moment\.[\s\S]*Done: offices now\./);
    expect(await talk(page).innerText()).toContain('kept for 30 days');
    expect(heard).toHaveLength(2);
    expect(heard[0].messages[0].content[0].text).toContain('<plan>');
    const [, , back] = heard[1].messages;
    expect(back.content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'a' });
    expect(back.content[0].is_error).toBeUndefined();
    await button(page, 'Undo this').click();
    expect((await input(page)).use).toBe('condo');
    noErrors(app);
  });
  it('never carries out a wrong call, or one that was cut short', async () => {
    const { page } = await open();
    const heard = await play(page, [
      { content: [call('a', 'change_plan', { use: 'castle' })], stop: 'tool_use' },
      { content: [text('That is not possible.')], stop: 'end_turn' },
      { content: [call('b', 'change_plan', { use: 'hotel' })], stop: 'max_tokens' },
    ]);
    await example(page);
    await ask(page, 'build me a castle please');
    expect(heard[1].messages[2].content[0].is_error).toBe(true);
    expect((await input(page)).use).toBe('condo');
    await ask(page, 'and tell me everything about it');
    expect((await input(page)).use).toBe('condo');
    expect(await last(page)).toContain('too long');
  });
  it('says in plain words what went wrong, and still works after it', async () => {
    const { page } = await open();
    const heard = await play(page, [
      { failed: 'busy' }, { content: [text('I')], stop: 'refusal' }, { status: 429, why: 'limit' }, { content: [text('Hello again.')], stop: 'end_turn' },
    ]);
    await example(page);
    for (const says of ['Too many questions at once', 'cannot help with that one', 'all the questions for today', 'Hello again.']) {
      await ask(page, 'tell me a story');
      expect(await last(page)).toContain(says);
    }
    expect(heard[3].messages, 'what failed is not sent again').toHaveLength(1);
  });
});
