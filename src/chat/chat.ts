// The talk itself: what was said, and the back and forth with Claude (or Gemini, which speaks through the same messages) while it uses the tools.
import type { BetaContentBlock, BetaMessageParam, BetaToolResultBlockParam } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { create } from 'zustand';
import { goBackTo, keep, useStore } from '../state/store.ts';
import type { Kept } from '../state/store.ts';
import type { Found } from './find.ts';
import { planNow } from './plan.ts';
import { askable, LOST, propose, understand, vetted } from './quick.ts';
import { runTool } from './run.ts';

const URL = `${import.meta.env.BASE_URL}api/chat`;
const ROUNDS = 8; // times Claude may use tools for one question
const LONGEST = 500; // letters in a question
const REFRESH = 40; // messages after which a new talk starts by itself, before it gets slow and dear

/** One question and its answer. */
export interface Said {
  id: number; asked: string; text: string;
  steps: readonly string[]; plots: readonly Found[];
  state: 'busy' | 'done' | 'failed';
  before: Kept | null; after: Kept | null; // the plan around it, when it changed something
  doing: string | null; // what is going on while there is nothing to read yet
  then: readonly string[]; // what the answer proposes to ask next
}
export const useChat = create<{ ready: boolean | null; by: 'claude' | 'gemini' | null; open: boolean; said: readonly Said[] }>(() => ({ ready: null, by: null, open: false, said: [] }));
const get = useChat.getState;

/** What to say while a tool is at work. */
const DOING: Record<string, string> = {
  change_plan: 'Changing the plan…', what_if: 'Trying it out…', aim_for: 'Finding the size…', try_options: 'Trying the options…', find_plots: 'Looking for land…', open_plot: 'Opening the land…',
  list_neighbours: 'Looking next door…', change_land: 'Changing the land…', read_rule: 'Reading the rule…', show: 'Showing it…', make_file: 'Making the file…',
};
/** An answer without its last line, which holds what to ask next. That line is hidden while it is still being written. */
export function parted(text: string): { text: string; then: string[] } {
  const line = /<next>([^<]*)(?:<\/next>)?/.exec(text);
  return {
    text: text.replace(/\s*<next>[^<]*(?:<\/next>?|<\/?[a-z]*)?/g, '').replace(/\s*<\/?(?:n(?:e(?:x(?:t)?)?)?)?$/, '').trim(),
    then: line ? line[1].split('|').map((q) => q.trim()).filter((q) => q && q.length <= 60).slice(0, 2) : [],
  };
}

let history: BetaMessageParam[] = []; // only ever added to: Claude's thinking belongs to exactly what came before it
let aside: string[] = []; // what the app answered by itself since Claude last heard
let stop: AbortController | null = null;
let count = 0;

// The talk stays while this tab is open, so a reload does not lose it. It is kept nowhere else.
const KEPT = 'plot-talk';
function store(): void {
  try {
    if (!get().said.length) return sessionStorage.removeItem(KEPT);
    sessionStorage.setItem(KEPT, JSON.stringify({ said: get().said.map((s) => ({ ...s, before: null, after: null })), history, aside }));
  } catch { /* too long, or not allowed: it lasts until the reload */ }
}
try {
  const kept = JSON.parse(sessionStorage.getItem(KEPT) ?? 'null') as { said: Said[]; history: BetaMessageParam[]; aside: string[] } | null;
  if (kept?.said.length && Array.isArray(kept.history) && Array.isArray(kept.aside)) {
    useChat.setState({ said: kept.said });
    ({ history, aside } = kept);
    count = Math.max(...kept.said.map((s) => s.id));
  }
} catch { /* start afresh */ }

const patch = (id: number, change: Partial<Said>) => useChat.setState({ said: get().said.map((s) => (s.id === id ? { ...s, ...change } : s)) });

let asked: Promise<boolean> | null = null;
/** Whether Claude can be reached from here. A site without the server part, or without a key, answers no. */
export const checkReady = (): Promise<boolean> => asked ??= fetch(URL).then(async (r) => (r.ok ? ((await r.json()) as { ready?: boolean; by?: 'claude' | 'gemini' }) : null)).catch(() => null)
  .then((r) => { const ready = r?.ready === true; useChat.setState({ ready, by: ready ? r.by ?? 'claude' : null }); if (!ready) asked = null; return ready; }); // asked again next time: the key may have been added since

const FAILS: Record<string, string> = {
  limit: 'That is all the questions for today. The buttons above the box still work.',
  long: 'This talk has become too long. Start a new one.',
  busy: 'Too many questions at once. Try again in a minute.',
  refused: 'I cannot help with that one. Ask me about this land, or what could stand on it.',
  cut: 'That answer got too long. Try asking for a part of it.',
};
const BROKEN = 'The answer did not come through. Check your connection and try again.';
class Failed extends Error {}

interface Turn { content: BetaContentBlock[]; stop: string | null }
/** One message from Claude, passed on word by word. */
async function hear(messages: readonly BetaMessageParam[], onText: (soFar: string) => void, signal: AbortSignal): Promise<Turn> {
  const answer = await fetch(URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages }), signal });
  if (!answer.ok || !answer.body) throw new Failed(((await answer.json().catch(() => null)) as { why?: string } | null)?.why ?? 'error');
  const reader = answer.body.pipeThrough(new TextDecoderStream()).getReader();
  let [rest, text] = ['', ''];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) throw new Failed('error'); // it always says when it has finished
    const lines = (rest + value).split('\n');
    rest = lines.pop()!;
    for (const line of lines.filter(Boolean)) {
      const m = JSON.parse(line) as { text?: string; again?: true; done?: Turn; failed?: string };
      if (m.text) onText(text += m.text);
      if (m.again) onText(text = '');
      if (m.failed) throw new Failed(m.failed);
      if (m.done) return m.done;
    }
  }
}

async function askClaude(id: number, question: string, signal: AbortSignal): Promise<void> {
  if (history.length > REFRESH) history = [];
  const talk = [...history];
  const heard = aside.length ? [{ type: 'text' as const, text: `<answered_by_the_app>\n${aside.join('\n')}\n</answered_by_the_app>` }] : [];
  talk.push({ role: 'user', content: [{ type: 'text', text: `<plan>\n${JSON.stringify({ ...planNow(), worth_asking_next: askable(get().said.map((s) => s.asked)).slice(0, 8) })}\n</plan>` }, ...heard, { type: 'text', text: question }] });
  let before = ''; // words from earlier rounds of this answer
  for (let round = 0; round < ROUNDS; round++) {
    const { content, stop: why } = await hear(talk, (text) => { const now = parted(before + text); patch(id, { text: now.text, ...(now.text && { doing: null }) }); }, signal);
    if (why === 'refusal') { patch(id, { text: before.trim() }); throw new Failed('refused'); } // half a sentence helps nobody
    talk.push({ role: 'assistant', content });
    const words = content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('').trim();
    if (words) before += `${words}\n\n`;
    patch(id, { text: parted(before).text });
    if (why === 'max_tokens') throw new Failed('cut');
    if (why !== 'tool_use') { // only a finished call may be carried out
      patch(id, { then: vetted(parted(before).then, get().said.map((s) => s.asked)) });
      history = talk;
      aside = [];
      return;
    }
    const results: BetaToolResultBlockParam[] = [];
    for (const call of content) {
      if (call.type !== 'tool_use') continue;
      patch(id, { doing: DOING[call.name] ?? 'Working it out…' });
      const { say, tell, bad, plots } = await runTool(call.name, call.input, signal);
      if (signal.aborted) return;
      const now = get().said.find((s) => s.id === id)!;
      patch(id, { ...(!bad && { steps: [...now.steps, say] }), ...(plots && { plots }) });
      results.push({ type: 'tool_result', tool_use_id: call.id, content: typeof tell === 'string' ? tell : JSON.stringify(tell), ...(bad && { is_error: true }) });
    }
    patch(id, { doing: 'Working it out…' });
    talk.push({ role: 'user', content: results });
  }
  throw new Failed('cut');
}

/** An answer from the app's own sums. */
async function answerSelf(id: number, question: string, own: NonNullable<ReturnType<typeof understand>>, signal: AbortSignal): Promise<void> {
  const { text: answer, steps, then = [] } = await own(signal);
  patch(id, { text: answer, then: propose(then), steps: steps.map((s) => s.say), plots: steps.flatMap((s) => s.plots ?? []) });
  aside.push(`Asked: ${question}\nAnswered: ${answer}`);
}

/** Answers a question. The ones on the buttons never need Claude. */
export async function ask(text: string): Promise<void> {
  const question = text.trim().slice(0, LONGEST);
  if (!question || get().said.at(-1)?.state === 'busy') return;
  const [id, before] = [++count, keep()];
  stop = new AbortController();
  const { signal } = stop;
  useChat.setState({ open: true, said: [...get().said, { id, asked: question, text: '', steps: [], plots: [], state: 'busy', before: null, after: null, doing: 'Working it out…', then: [] }] });
  useStore.setState({ notice: null });
  let state: Said['state'] = 'done';
  try {
    const own = understand(question, true) ?? ((await checkReady()) ? null : understand(question, false));
    if (own) await answerSelf(id, question, own, signal);
    else if (get().ready) await askClaude(id, question, signal);
    else patch(id, { text: LOST });
  } catch (e) {
    if (signal.aborted) return;
    if (!(e instanceof Failed)) console.error(e);
    // Claude cannot be reached: the app may still know the answer, as long as nothing was changed yet.
    const own = e instanceof Failed && ['off', 'limit', 'busy', 'error'].includes(e.message) && !get().said.find((s) => s.id === id)?.steps.length ? understand(question, false) : null;
    if (e instanceof Failed && e.message === 'off') useChat.setState({ ready: false });
    const known = !!own && (await answerSelf(id, question, own, signal).then(() => true, () => false));
    if (!known) {
      state = 'failed';
      const why = FAILS[e instanceof Failed ? e.message : ''] ?? BROKEN;
      const so = get().said.find((s) => s.id === id)?.text;
      patch(id, { text: so ? `${so}\n\n${why}` : why });
    }
  }
  if (signal.aborted) return;
  const after = keep();
  const changed = after.input !== before.input || after.shown !== before.shown || after.prices !== before.prices;
  patch(id, { state, doing: null, ...(changed && { before, after }) });
  store();
}
/** Asks the last question once more, after it went wrong. */
export function askAgain(said: Said): void {
  useChat.setState({ said: get().said.filter((s) => s.id !== said.id) });
  void ask(said.asked);
}

/** Whether the plan is still as an answer left it, so taking the answer back takes nothing else with it. */
export const canTakeBack = ({ before, after }: Said, now: Kept): boolean => !!before && !!after && after.input === now.input && after.prices === now.prices && after.shown === now.shown;
export function takeBack(said: Said): void {
  if (!canTakeBack(said, keep())) return;
  goBackTo(said.before!);
  patch(said.id, { before: null, after: null });
  aside.push('The user took the last change back.');
  store();
}
export function stopAnswer(): void {
  stop?.abort();
  const last = get().said.at(-1);
  if (last?.state === 'busy') patch(last.id, { state: 'done', doing: null, text: last.text || 'Stopped.' });
}
export function newTalk(): void {
  stopAnswer();
  history = [];
  aside = [];
  useChat.setState({ said: [], open: false });
  store();
}
export const setOpen = (open: boolean) => useChat.setState({ open });

const NEXT = 3;
/** What to ask next: first what follows from this answer, then what the plan itself makes worth asking. */
export function next(said: Said): readonly string[] {
  const asked = get().said.map((s) => s.asked);
  return [...new Set([...said.then.filter((q) => !asked.includes(q)), ...askable(asked, !!said.after, said.then)])].slice(0, NEXT);
}
