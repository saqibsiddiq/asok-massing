import { describe, expect, it } from 'vitest';
import { aboutOf, ideasFor, matching, worthAsking } from './ideas.ts';
import type { Facts } from './ideas.ts';

const plan: Facts = { use: 'condo', floors: 21, tallM: 70, garden: 15, askedGarden: false, budget: false, buildM: 530, pays: false, fits: [{ id: 'B', name: 'Low building' }], shows: true, guess: 'Asok Montri Road', nextDoor: true, report: true, toCheck: 3, simple: false };
const asks = (more: Partial<Facts> = {}, ...rest: [asked?: string[], last?: Parameters<typeof ideasFor>[2]]) => ideasFor({ ...plan, ...more }, ...rest).map((i) => i.q);

describe('questions worth asking', () => {
  it('come from the plan, the most pressing first', () => {
    expect(asks().slice(0, 4)).toEqual(['What would make it pay?', 'Why not higher than 21 floors?', 'Which land next door would help most?', 'What if Asok Montri Road is not as wide?']);
    expect(asks({ use: 'hotel', pays: null })[0]).toBe('What would it have to sell for?');
    expect(asks({ floors: 7 })).toContain('Why only 7 floors?');
  });
  it('leave out what this plan gives no reason for', () => {
    const all = asks({ nextDoor: false, guess: null, report: false, toCheck: 0, fits: [], simple: true }).join('|');
    for (const words of ['next door', 'as wide', 'environmental', 'have to check', 'Which design', 'finish']) expect(all).not.toContain(words);
    expect(asks({ budget: true })).toContain('What if I had no budget limit?');
    for (const use of ['condo', 'office', 'retail', 'mixed', 'hotel'] as const) expect(asks({ use }).find((q) => q.startsWith('What if it were'))).not.toContain({ condo: 'homes?', office: 'offices', retail: 'were shops?', mixed: 'above', hotel: 'hotel' }[use]);
  });
  it('are never repeated, and each is about something else', () => {
    const first = asks()[0];
    expect(asks({}, [first])).not.toContain(first);
    const abouts = ideasFor(plan).map((i) => i.about);
    expect(new Set(abouts).size).toBe(abouts.length);
    expect(asks({}, ['What if it were a hotel?'])).toContain('What if it were shops with homes above?');
  });
  it('follow from what was just asked', () => {
    expect(asks({}, ['What would make it pay?'], 'pay')[0]).toBe('Which land next door would help most?');
    expect(asks({}, ['Whose sunlight would it take?'], 'sun').slice(0, 2)).toContain('Which design holds the most?');
    expect(['how tall is it', 'is it profitable', 'is it worth the money', 'make it a hotel'].map((q) => aboutOf(q, 'condo'))).toEqual(['higher', null, 'pay', 'change']);
  });
  it('offer a way out when nothing fits, and land when there is no plan', () => {
    expect(asks({ shows: false })[0]).toBe('Show the low building');
    expect(ideasFor(null)[0].q).toBe('Find land for 50 homes');
    expect(ideasFor(null, ['Find land for 50 homes'], 'find').map((i) => i.q)).toContain('Find land for 200 homes');
  });
});

it('drops what the AI proposes when it was asked, is so already or shows an id', () => {
  expect(worthAsking(['Make it homes', 'why can’t I go higher', 'Add way/123', 'Make it a hotel', 'Make it a hotel!'], ['Why can’t I go higher?'], 'condo')).toEqual(['Make it a hotel']);
  expect(worthAsking(['เปลี่ยนเป็นโรงแรม'], [], 'condo')).toHaveLength(1);
});

it('narrows down while typing', () => {
  const list = ['What would 30% garden cost me?', 'Why only 7 floors?'];
  expect([matching(list, 'gard'), matching(list, 'why fl'), matching(list, 'zebra'), matching(list, '')]).toEqual([[list[0]], [list[1]], [], list]);
});
