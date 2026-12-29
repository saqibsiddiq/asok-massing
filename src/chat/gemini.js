// Lets Google's Gemini answer in place of Claude. The page always sends and gets messages in Claude's form, and this turns them over.
import { promptFor } from './prompt.js';
import { TOOLS } from './tools.js';

/** Each has its own free limit, so when one has run out the next is asked. The best comes first, and the slowest last. */
const MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.6-flash'];
/** Until when to leave a model alone, after it said no. @type {Map<string, number>} */
const resting = new Map();
const REST_MS = 30_000;
const URL_OF = (/** @type {string} */ model) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`;
const ANSWER_TOKENS = 8000; // its thinking counts too
const OWN_ID = 'own_'; // a call that Gemini gave no id
/** Gemini signs its calls and wants the signature back. This stands in for a call another model made. */
const UNSIGNED = 'skip_thought_signature_validator';
const REFUSED = ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION'];
const NEXT_MODEL = [404, 429, 500, 503, 504];
const START_MS = 9000; // one that has not begun by then gives way to the next
const PAUSE_MS = 12_000; // the longest wait in the middle of an answer

/** @typedef {{ type: string, text?: string, id?: string, name?: string, input?: unknown, signature?: string, tool_use_id?: string, content?: unknown, is_error?: boolean }} Block */
/** @typedef {{ role: string, content: Block[] }} Message */
/** @typedef {{ text?: string, thought?: boolean, thoughtSignature?: string, functionCall?: { name: string, args?: object, id?: string }, functionResponse?: object }} Part */

/** The service said no. */
export class GeminiError extends Error {
  constructor(/** @type {number} */ status, /** @type {string} */ message) { super(message); this.status = status; }
}

/** @param {readonly Message[]} messages */
export function toGemini(messages) {
  /** @type {Map<string, string>} */
  const names = new Map();
  return messages.map(({ role, content }) => {
    let calls = 0;
    /** @type {Part[]} */
    const parts = [];
    for (const b of content) {
      if (b.type === 'text' && (b.text || b.signature)) parts.push({ text: b.text ?? '', ...(b.signature && { thoughtSignature: b.signature }) });
      const id = (/** @type {string} */ given) => (given.startsWith(OWN_ID) ? {} : { id: given });
      if (b.type === 'tool_use' && b.id && b.name) {
        names.set(b.id, b.name);
        const signature = b.signature ?? (calls ? null : UNSIGNED); // only the first of several calls has one
        calls++;
        parts.push({ functionCall: { name: b.name, args: /** @type {object} */ (b.input ?? {}), ...id(b.id) }, ...(signature && { thoughtSignature: signature }) });
      }
      if (b.type === 'tool_result' && b.tool_use_id) parts.push({ functionResponse: { name: names.get(b.tool_use_id) ?? 'unknown', response: { [b.is_error ? 'error' : 'result']: b.content ?? '' }, ...id(b.tool_use_id) } });
    }
    return { role: role === 'assistant' ? 'model' : 'user', parts };
  }).filter((m) => m.parts.length);
}

/** Adds a piece of an answer to what came before it. Returns the new words. @param {Block[]} content @param {Part} part */
export function addPart(content, part) {
  if (part.thought) return '';
  const signature = part.thoughtSignature;
  if (part.functionCall) {
    const { name, args = {}, id } = part.functionCall;
    content.push({ type: 'tool_use', id: id ?? `${OWN_ID}${name}_${crypto.randomUUID()}`, name, input: args, ...(signature && { signature }) });
    return '';
  }
  const text = part.text ?? '';
  if (!text && !signature) return '';
  const last = content.at(-1);
  if (last?.type === 'text' && !last.signature) {
    last.text += text;
    if (signature) last.signature = signature;
  } else content.push({ type: 'text', text, ...(signature && { signature }) });
  return text;
}

/** Why it stopped, in Claude's words. Null when the answer broke off. @param {string | undefined} why @param {readonly Block[]} content */
export function stopOf(why, content) {
  if (why === 'MAX_TOKENS') return 'max_tokens'; // a call may be half finished, so this comes first
  if (why && REFUSED.includes(why)) return 'refusal';
  if (why !== 'STOP') return null;
  return content.some((b) => b.type === 'tool_use') ? 'tool_use' : content.some((b) => b.text) ? 'end_turn' : null;
}

/** @param {string} key @param {readonly Message[]} messages @param {AbortSignal} signal */
async function open(key, messages, signal) {
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: promptFor(messages) }] },
    contents: toGemini(messages),
    tools: [{ functionDeclarations: TOOLS.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.input_schema })) }],
    generationConfig: { maxOutputTokens: ANSWER_TOKENS, thinkingConfig: { thinkingLevel: 'LOW' } },
  });
  let failed = new GeminiError(503, 'no model');
  const fresh = MODELS.filter((m) => (resting.get(m) ?? 0) < Date.now());
  for (const model of fresh.length ? fresh : MODELS) {
    const late = new AbortController();
    const timer = setTimeout(() => late.abort(), START_MS);
    try {
      const answer = await fetch(URL_OF(model), { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body, signal: AbortSignal.any([signal, late.signal]) });
      if (answer.ok && answer.body) return answer.body;
      failed = new GeminiError(answer.status, `${model}: ${(await answer.text()).slice(0, 400)}`);
    } catch (e) {
      if (signal.aborted) throw e;
      failed = new GeminiError(504, `${model}: ${late.signal.aborted ? 'too slow' : e}`);
    } finally { clearTimeout(timer); }
    if (!NEXT_MODEL.includes(failed.status)) break;
    resting.set(model, Date.now() + REST_MS);
    console.warn('chat', failed.status, failed.message.replace(/\s+/g, ' ').slice(0, 200));
  }
  throw failed;
}

/** One answer, passed on word by word. @param {string} key @param {readonly Message[]} messages @param {AbortSignal} signal @param {(text: string) => void} onText */
export async function askGemini(key, messages, signal, onText) {
  const reader = (await open(key, messages, signal)).pipeThrough(new TextDecoderStream()).getReader();
  /** @type {Block[]} */
  const content = [];
  /** @type {string | undefined} */
  let why;
  for (let rest = ''; ;) {
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    const quiet = new Promise((_, no) => { timer = setTimeout(() => no(new GeminiError(504, 'went quiet')), PAUSE_MS); });
    const { done, value } = await /** @type {ReturnType<typeof reader.read>} */ (Promise.race([reader.read(), quiet])).finally(() => clearTimeout(timer));
    const lines = (rest + (value ?? (done ? '\n' : ''))).split(/\r?\n/);
    rest = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const { candidates, promptFeedback } = JSON.parse(line.slice(5));
      if (promptFeedback?.blockReason) return { content: [], stop: 'refusal' };
      for (const part of candidates?.[0]?.content?.parts ?? []) {
        const text = addPart(content, part);
        if (text) onText(text);
      }
      why = candidates?.[0]?.finishReason ?? why;
    }
    if (done) break;
  }
  const stop = stopOf(why, content);
  if (!stop) throw new Error(`Gemini broke off: ${why}`);
  return { content, stop };
}
