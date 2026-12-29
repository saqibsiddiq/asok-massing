// The parts of the chat that need no page: what a call must look like, what a message must look like, and what a sum of money means.
import { describe, expect, it } from 'vitest';
import { parted } from './parted.ts';
import { checked } from './checked.ts';
import { moneyIn } from './moneyIn.ts';
import { addPart, stopOf, toGemini } from './gemini.js';
import { readMessages, settled } from './server.js';
import { promptFor } from './prompt.js';
import { TOOLS } from './tools.js';
import { fileIn, topicOf, wishOf } from './wish.ts';

describe('a call from Claude', () => {
  it('passes when every field is right', () => {
    expect(checked('change_plan', { use: 'hotel', budget_million_baht: 500 })).toEqual({ use: 'hotel', budget_million_baht: 500 });
    expect(checked('try_options', {})).toEqual({});
  });
  it('is turned down with a reason Claude can act on', () => {
    const why = (name: string, input: unknown) => { try { checked(name, input); return 'no error'; } catch (e) { return (e as Error).message; } };
    expect(why('fly', {})).toContain('no tool called fly');
    expect(why('change_plan', { use: 'castle' })).toContain('one of condo');
    expect(why('change_plan', { floors: 90 })).toContain('not a field');
    expect(why('change_plan', { home_m2: '45' })).toContain('has to be a number');
    expect(why('change_plan', { home_m2: Infinity })).toContain('has to be a number');
    expect(why('set_road_width', { road: 'Asok Montri Road' })).toContain('is missing');
    for (const bad of [null, 'x', [1]]) expect(why('change_plan', bad)).toContain('object');
  });
  it('can only be one of the tools that are described, each with its own name', () => {
    expect(new Set(TOOLS.map((t) => t.name)).size).toBe(TOOLS.length);
    for (const t of TOOLS) {
      expect(t.description.length, t.name).toBeGreaterThan(20);
      expect(Object.keys(t.input_schema.properties)).toEqual(expect.arrayContaining(t.input_schema.required ?? []));
    }
  });
});

describe('what the server lets through', () => {
  const user = { role: 'user', content: [{ type: 'text', text: 'hi' }] };
  const claude = { role: 'assistant', content: [{ type: 'text', text: 'hello' }] };
  it('takes turns that begin and end with the visitor, and drops anything else sent along', () => {
    expect(readMessages({ messages: [{ ...user, extra: 1 }], model: 'another' })).toEqual([user]);
    expect(readMessages({ messages: [user, claude, user] })).toHaveLength(3);
  });
  it('refuses every other shape', () => {
    for (const messages of [undefined, [], [claude], [user, claude], [user, user], [{ role: 'user', content: 'hi' }], [{ role: 'user', content: [] }], [null], Array.from({ length: 61 }, (_, i) => (i % 2 ? claude : user))]) {
      expect(readMessages({ messages })).toBeNull();
    }
    expect(readMessages(null)).toBeNull();
  });
  it('keeps only the words from before another model took over', () => {
    const [text, call, over, after] = [{ type: 'text', text: 'a' }, { type: 'tool_use', id: '1' }, { type: 'fallback' }, { type: 'tool_use', id: '2' }] as never[];
    expect(settled([text, call, over, after])).toEqual([text, over, after]);
    expect(settled([text, call])).toEqual([text, call]);
  });
});

it('reads sums of money the way people write them', () => {
  expect(['under ฿500 million', '1.2bn', '1,200 m baht', 'about 80 mil', '2 billion'].map((t) => moneyIn(t))).toEqual([500, 1200, 1200, 80, 2000]);
  for (const t of ['50 homes', '45 m² each', 'a 30 m2 room', '']) expect(moneyIn(t), t).toBeUndefined();
});

describe('plain sentences, read without Claude', () => {
  it('finds everything a sentence asks for', () => {
    expect(wishOf('Make it a hotel with 30% garden under 500 million', 'condo')).toEqual({ plan: { use: 'hotel', budget_million_baht: 500 }, garden: 30 });
    expect(wishOf('shops and homes with 3 floors of shops', 'condo')).toEqual({ plan: { use: 'mixed', shop_floors: 3 } });
    expect(wishOf('ten floors please', 'condo')).toEqual({ plan: {}, floors: 10 });
    expect(wishOf('homes of 80 m2', 'condo')).toEqual({ plan: { home_m2: 80 } });
    expect(wishOf('sell at 250k per m²', 'condo')).toEqual({ plan: { sale_price_per_m2: 250_000 } });
    expect(wishOf('add the land next door', 'condo')).toMatchObject({ land: 'add' });
    expect(wishOf('show me the shade at 9 am', 'condo')).toEqual({ plan: {}, show: { sun_hour: 9 } });
  });
  it('does not take a road for money, nor metres for millions', () => {
    expect(wishOf('what if the road is 40 m wide', 'condo')).toEqual({ plan: {}, roadM: 40 });
  });
  it('changes nothing for a question, a refusal or small talk', () => {
    for (const t of ['how many homes are there?', 'is this legal', 'don’t make it a hotel', 'tell me a story', '']) expect(wishOf(t, 'condo'), t).toBeNull();
  });
  it('knows what a question is about', () => {
    expect(['is parking enough?', 'how tall is it', 'who owns this', 'which design is best', 'is it legal'].map(topicOf)).toEqual(['parking', 'height', 'owner', 'compare', 'rules']);
    expect(topicOf('tell me a joke')).toBeNull();
  });
});

describe('Gemini in place of Claude', () => {
  it('gets back its own call with the signature, and the result under the same name', () => {
    const content: Parameters<typeof addPart>[0] = [];
    expect(addPart(content, { text: 'I will ' })).toBe('I will ');
    addPart(content, { text: 'look.' });
    addPart(content, { functionCall: { name: 'undo', id: 'c1' }, thoughtSignature: 's1' });
    addPart(content, { functionCall: { name: 'try_options' } });
    expect(stopOf('STOP', content)).toBe('tool_use');
    const [first, second] = content.filter((b) => b.type === 'tool_use');
    const sent = toGemini([{ role: 'assistant', content }, { role: 'user', content: [
      { type: 'tool_result', tool_use_id: first.id, content: 'done' }, { type: 'tool_result', tool_use_id: second.id, content: 'no', is_error: true },
    ] }]);
    expect(sent).toEqual([
      { role: 'model', parts: [{ text: 'I will look.' }, { functionCall: { name: 'undo', args: {}, id: 'c1' }, thoughtSignature: 's1' }, { functionCall: { name: 'try_options', args: {} } }] },
      { role: 'user', parts: [{ functionResponse: { name: 'undo', response: { result: 'done' }, id: 'c1' } }, { functionResponse: { name: 'try_options', response: { error: 'no' } } }] },
    ]);
  });
  it('never carries out a call that was cut short, and knows a refusal', () => {
    const call = [{ type: 'tool_use', id: 'a', name: 'undo' }];
    expect([stopOf('MAX_TOKENS', call), stopOf('SAFETY', []), stopOf('STOP', [{ type: 'text', text: 'Hi' }]), stopOf('STOP', []), stopOf(undefined, call)]).toEqual(['max_tokens', 'refusal', 'end_turn', null, null]);
  });
});

describe('things to look at and to take away, asked in plain words', () => {
  const show = (t: string) => wishOf(t, 'condo')?.show;
  it('finds the right switch or window', () => {
    expect(show('compare heights')).toEqual({ window: 'compare_heights' });
    expect(show('show evening light')).toEqual({ evening: true });
    expect(show('hide the city')).toEqual({ city: false });
    expect(show('show the shade in june at 9 am')).toEqual({ sun_hour: 9, sun_season: 'jun' });
  });
  it('finds the right file, and leaves the environmental report alone', () => {
    expect(['save it as excel', 'download the 3d model', 'copy the link', 'print a report'].map(fileIn)).toEqual(['spreadsheet', 'model_3d', 'link', 'report']);
    expect(fileIn('get an environmental report')).toBeNull();
  });
});

describe('what a small model says by mistake', () => {
  it('never shows the plan as it was sent, not even while it is still coming in', () => {
    expect(parted('<plan>{"floors":21}</plan>It has 21 floors.').text).toBe('It has 21 floors.');
    expect(parted('<plan>{"floors":2').text).toBe('');
  });
});

describe('the language of an answer', () => {
  const asked = (question: string) => [{ role: 'user', content: [{ type: 'text', text: '<plan>{"road":"ถนนอโศกมนตรี","zone":"พ.5"}</plan>' }, { type: 'text', text: question }] }];
  it('follows what was typed, not the Thai in the plan or in the law', () => {
    expect(promptFor(asked('Which plot is best for 50 homes?'))).toContain('Never answer in Thai');
    expect(promptFor(asked('What is zone พ.5?'))).toContain('Never answer in Thai');
    expect(promptFor(asked('สร้างได้กี่ชั้น'))).toContain('Write all of it in Thai');
  });
  it('still knows it after a tool has answered, and changes when the user does', () => {
    const tool = { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'a', content: 'กฎกระทรวง' }] };
    expect(promptFor([...asked('How tall?'), { role: 'assistant', content: [] }, tool])).toContain('Never answer in Thai');
    expect(promptFor([...asked('How tall?'), { role: 'assistant', content: [] }, ...asked('สูงเท่าไร')])).toContain('Write all of it in Thai');
  });
});
