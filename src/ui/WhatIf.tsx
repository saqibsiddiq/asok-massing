import { useEffect, useState } from 'react';
import { areaText } from '../land/words.ts';
import { bahtRange, buildRange } from '../money/money.ts';
import type { ProjectInput } from '../rules/types.ts';
import { changeProject, useStore, whatIf } from '../state/store.ts';
import type { Turn } from '../state/store.ts';
import { Chevron } from './Icons.tsx';
import { floorsIn } from './plainText.ts';

function Turns({ input }: { input: ProjectInput }) {
  const shown = useStore((s) => s.shown);
  const now = useStore((s) => { const r = s.designs[s.shown]; return r?.ok ? r.design.metrics.gfaM2 : 0; });
  const [turns, setTurns] = useState<readonly Turn[]>([]);
  useEffect(() => {
    const stop = new AbortController();
    void whatIf(input, shown, stop.signal, (turn) => { if (!stop.signal.aborted) setTurns((all) => [...all, turn]); });
    return () => stop.abort();
  }, [input, shown]);
  return (
    <ul className="turns">
      {turns.map(({ name, use, design, sum }) => {
        const by = design && now ? Math.round((100 * (design.metrics.gfaM2 - now)) / now) : 0;
        return (
          <li key={name}>
            <span>{use ? <button type="button" className="link" onClick={() => changeProject({ use })}>{name}</button> : name}</span>
            <b data-way={!design || by < 0 ? 'less' : by > 0 ? 'more' : 'same'}>{!design ? 'Does not fit' : by ? `${by > 0 ? '+' : '−'}${Math.abs(by)}% floor space` : 'Same size'}</b>
            {design && sum && <small>{floorsIn(design)} floors, {areaText(design.metrics.gfaM2)}, {bahtRange(...buildRange(sum))} to build</small>}
          </li>
        );
      })}
      {!turns.length && <li role="status">Working it out…</li>}
    </ul>
  );
}

/** Other uses of the land, and what happens if our guess at the road is wrong. Worked out only when somebody looks. */
export function WhatIf({ input }: { input: ProjectInput }) {
  const [open, setOpen] = useState(false);
  const shown = useStore((s) => s.shown);
  const revision = useStore((s) => (s.draft ? 0 : s.revision)); // start again when the plan changes
  const again = `${shown}${revision}`;
  return (
    <section className="fold">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>What if…<Chevron /></button>
      {open && <Turns key={again} input={input} />}
    </section>
  );
}
