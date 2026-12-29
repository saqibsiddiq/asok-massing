// The server side of the chat. It keeps the key, counts the questions, and passes the answer on as it is written.
// Claude answers when there is a key for it, else Google's Gemini.
// The tools run in the visitor's browser, so this only ever talks: it holds no plan and changes nothing.
import Anthropic from '@anthropic-ai/sdk';
import { getCache, metric } from '@vercel/functions';
import { createHash } from 'node:crypto';
import { askGemini, GeminiError } from './gemini.js';
import { promptFor } from './prompt.js';
import { TOOLS } from './tools.js';

const MODEL = 'claude-opus-5-6';
const MOST = { messages: 60, bytes: 200_000, answerTokens: 4000 };
const DAY_S = 86_400;
/** Requests a day. One question takes one to four of them. Both are rough; the sure limit is the spend limit on the account. Gemini has a free limit of its own, so it may be asked more. */
const limits = () => { const free = by() === 'gemini'; return { day: Number(process.env.CHAT_PER_DAY) || (free ? 1500 : 400), visitor: Number(process.env.CHAT_PER_VISITOR) || (free ? 200 : 60) }; };
const RETRIES = 2;

/** @typedef {import('@anthropic-ai/sdk/resources/beta/messages/messages').BetaMessageParam} Message */
/** @typedef {import('@anthropic-ai/sdk/resources/beta/messages/messages').BetaContentBlock} Block */

const refuse = (/** @type {string} */ why, /** @type {number} */ status) => Response.json({ why }, { status });
const by = () => (process.env.ANTHROPIC_API_KEY ? 'claude' : process.env.GEMINI_API_KEY ? 'gemini' : null);

/** Lets a page ask whether the chat is switched on, and who answers. */
export const GET = () => Response.json({ ready: by() !== null, by: by() }, { headers: { 'Cache-Control': 'no-store' } });

/** Counts a request, and says whether it is one too many. @param {Request} request */
async function tooMany(request) {
  const day = new Date().toISOString().slice(0, 10);
  const from = request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0] ?? 'local';
  const visitor = createHash('sha256').update(`${day} ${from}`).digest('hex').slice(0, 16); // no address is kept
  const cache = getCache({ namespace: 'chat' });
  const keys = [`${day}-all`, `${day}-${visitor}`];
  const [all, one] = (await Promise.all(keys.map((k) => cache.get(k)))).map((n) => Number(n) || 0);
  const most = limits();
  if (all >= most.day || one >= most.visitor) return true;
  await Promise.all([cache.set(keys[0], all + 1, { ttl: DAY_S }), cache.set(keys[1], one + 1, { ttl: DAY_S })]);
  return false;
}

/** The messages when they have the right shape, or null. Claude checks what is inside them. @param {unknown} body @returns {Message[] | null} */
export function readMessages(body) {
  const list = /** @type {{ messages?: unknown }} */ (body)?.messages;
  if (!Array.isArray(list) || !list.length || list.length > MOST.messages) return null;
  const fine = list.every((m, i) => m && typeof m === 'object' && m.role === (i % 2 ? 'assistant' : 'user') && Array.isArray(m.content) && m.content.length > 0);
  return fine && list.at(-1).role === 'user' ? list.map(({ role, content }) => ({ role, content })) : null;
}

/** What to keep of an answer when another model took over half-way: only its words count from before. @param {Block[]} content */
export function settled(content) {
  const last = content.findLastIndex((b) => b.type === 'fallback');
  return content.filter((b, i) => i >= last || b.type === 'text' || b.type === 'fallback');
}

/** @param {Request} request */
export async function POST(request) {
  const who = by();
  if (!who) return refuse('off', 503);
  const origin = request.headers.get('origin');
  if (origin && URL.parse(origin)?.host !== request.headers.get('host')) return refuse('origin', 403);
  const text = await request.text();
  if (text.length > MOST.bytes) return refuse('long', 413);
  let messages = null;
  try { messages = readMessages(JSON.parse(text)); } catch { /* not ours */ }
  if (!messages) return refuse('shape', 400);
  if (await tooMany(request).catch(() => false)) { metric('chat.requests', 1, { outcome: 'limit' }); return refuse('limit', 429); }

  const client = who === 'claude' ? new Anthropic() : null;
  const encoder = new TextEncoder();
  const ask = (/** @type {Anthropic} */ claude) => claude.beta.messages.stream({
    model: MODEL,
    max_tokens: MOST.answerTokens,
    cache_control: { type: 'ephemeral' },
    output_config: { effort: 'low' },
    system: promptFor(messages),
    tools: TOOLS.map((t) => ({ ...t, eager_input_streaming: true })),
    messages,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
  }, { signal: request.signal });

  const body = new ReadableStream({
    async start(out) {
      const say = (/** @type {object} */ line) => out.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
      let outcome = 'error';
      try {
        for (let tries = 0; ; tries++) {
          try {
            if (!client) {
              const answer = await askGemini(process.env.GEMINI_API_KEY ?? '', /** @type {import('./gemini.js').Message[]} */ (messages), request.signal, (text) => say({ text }));
              outcome = answer.stop;
              say({ done: answer });
              break;
            }
            const stream = ask(client);
            for await (const event of stream) {
              if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') say({ text: event.delta.text });
            }
            const { content, stop_reason: stop } = await stream.finalMessage();
            outcome = stop ?? 'none';
            say({ done: { content: settled(content), stop } });
            break;
          } catch (e) { // a broken stream is worth another go, an answer from the service is not
            const answered = e instanceof GeminiError || e instanceof Anthropic.APIError && !(e instanceof Anthropic.APIConnectionError);
            if (answered || request.signal.aborted || tries >= RETRIES) throw e;
            say({ again: true });
          }
        }
      } catch (e) {
        if (!request.signal.aborted) {
          console.error('chat', e instanceof Anthropic.APIError || e instanceof GeminiError ? `${e.status} ${e.message}` : e);
          say({ failed: e instanceof Anthropic.RateLimitError || (e instanceof Anthropic.APIError && e.status === 529) || (e instanceof GeminiError && [429, 503, 504].includes(e.status)) ? 'busy' : 'error' });
        }
      }
      metric('chat.requests', 1, { outcome });
      try { out.close(); } catch { /* the visitor left */ }
    },
  });
  return new Response(body, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' } });
}
