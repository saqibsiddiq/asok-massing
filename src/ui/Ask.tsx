import { useEffect, useRef, useState } from 'react';
import { ask, askAgain, canTakeBack, checkReady, newTalk, next, setOpen, stopAnswer, takeBack, useChat } from '../chat/chat.ts';
import type { Said } from '../chat/chat.ts';
import { matching } from '../chat/ideas.ts';
import { askable } from '../chat/quick.ts';
import { keep, setHover, startWith, useStore } from '../state/store.ts';
import type { Size } from '../state/layout.ts';
import { TourOffer } from './Tour.tsx';
import { Words } from './Words.tsx';

function Answer({ said, last }: { said: Said; last: boolean }) {
  useStore((s) => s.input); // whether it can still be taken back depends on these
  useStore((s) => s.prices);
  useStore((s) => s.shown);
  const busy = said.state === 'busy';
  return (
    <>
      <p className="said" data-last={last || undefined}>{said.asked}</p>
      {said.steps.map((step, i) => <p className="step" key={i}>{step}</p>)}
      {said.text && <Words text={said.text} />}
      {busy && said.doing && <p className="wait">{said.doing}</p>}
      {said.plots.length > 0 && (
        <ul className="plots">
          {said.plots.map((p) => (
            <li key={p.id} onMouseEnter={() => setHover(p.id)} onMouseLeave={() => setHover(null)}>
              <button type="button" onClick={() => { setHover(null); setOpen(false); startWith(p.id); }}><b>{p.name}</b><small>{p.text}</small></button>
            </li>
          ))}
        </ul>
      )}
      {last && !busy && (
        <div className="then">
          {said.state === 'failed' && <button type="button" onClick={() => askAgain(said)}>Try again</button>}
          {canTakeBack(said, keep()) && <button type="button" onClick={() => takeBack(said)}>Undo this</button>}
          {next(said).map((q) => <button type="button" key={q} onClick={() => void ask(q)}>{q}</button>)}
        </div>
      )}
    </>
  );
}

export function Talk() {
  const said = useChat((s) => s.said);
  const ready = useChat((s) => s.ready);
  const by = useChat((s) => s.by);
  const words = useRef<HTMLDivElement>(null);
  const [last, text] = [said.at(-1)!, said.at(-1)!.text];
  useEffect(() => { // follows the answer, but a long one stays at its question so it can be read from the top
    const el = words.current!;
    const from = el.querySelector<HTMLElement>('.said[data-last]');
    el.scrollTop = from ? Math.min(el.scrollHeight, from.offsetTop - el.offsetTop - 4) : el.scrollHeight;
  }, [last, text]);
  return (
    <section className="talk" aria-label="Answers">
      <header>
        <span>{ready ? by === 'gemini' ? 'Answers by Google Gemini, an AI. It can be wrong. Google may read what you type, so keep it free of private things.' : 'Answers by Claude, an AI. It can be wrong. Chats are kept for 30 days.' : 'Answers from this tool’s own sums'}</span>
        <button type="button" onClick={newTalk}>New talk</button>
        <button type="button" aria-label="Close the answers" title="Close" onClick={() => setOpen(false)}>✕</button>
      </header>
      <div className="words" ref={words} aria-live="polite" aria-busy={last.state === 'busy'}>
        {said.map((s) => <Answer key={s.id} said={s} last={s === last} />)}
      </div>
    </section>
  );
}

/** The line to write in. */
export function AskBox({ size, typed, onAsk }: { size: Size; typed?: [string, (text: string) => void]; onAsk?: () => void }) {
  const older = useChat((s) => s.said.length > 0);
  const busy = useChat((s) => s.said.at(-1)?.state === 'busy');
  const editing = useStore((s) => s.mode === 'edit');
  const own = useState('');
  const [text, setText] = typed ?? own;
  const turnTo = () => { if (older) setOpen(true); onAsk?.(); }; // a click or a key, never the focus alone: a browser gives that back by itself when somebody returns to the tab
  const send = () => { if (text.trim() && !busy) { void ask(text); setText(''); } };
  return (
      <form className="askbox" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <input
          type="text" aria-label="Ask, or say what to change" placeholder={editing ? 'Ask, or say what to change' : size === 'phone' ? 'Find land for…' : 'Say what you want, like “land for 50 homes”'}
          maxLength={500} value={text} autoComplete="off" enterKeyHint="send"
          onFocus={() => void checkReady()} onClick={turnTo} onChange={(e) => { setText(e.target.value); turnTo(); }}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); e.currentTarget.blur(); } else if (e.key === 'ArrowDown') turnTo(); }}
        />
        {busy ? <button type="button" aria-label="Stop" title="Stop" onClick={stopAnswer}><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M7 7h10v10H7z" fill="currentColor" /></svg></button>
          : <button type="submit" aria-label="Send" title="Send" disabled={!text.trim()}><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg></button>}
      </form>
  );
}

/** The box at the bottom: ask something, or say what to change. A few good questions wait above it. */
export function Ask({ size }: { size: Size }) {
  const open = useChat((s) => s.open && s.said.length > 0);
  const editing = useStore((s) => s.mode === 'edit');
  useStore((s) => s.designs); // the questions follow the plan
  useStore((s) => s.shown);
  const [here, setHere] = useState(false); // somebody clicked the box
  const [typed, setTyped] = useState('');
  if (open && here) setHere(false); // so the list does not come back when the answers are closed
  const ideas = here && !open ? matching(askable(), typed).slice(0, size === 'phone' ? 3 : 4) : [];
  return (
    <div className="askbar" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setHere(false); }}>
      {open ? <Talk /> : here && (ideas.length > 0 || editing) && (
        <div className="ideas" onMouseDown={(e) => e.preventDefault()}>{/* the box keeps the focus, or Safari hides the list before the click lands */}
          {editing && !typed && <TourOffer />}
          {ideas.map((q) => <button type="button" key={q} onClick={() => { setTyped(''); void ask(q); }}>{q}</button>)}
        </div>
      )}
      <AskBox size={size} typed={[typed, setTyped]} onAsk={() => setHere(true)} />
    </div>
  );
}
