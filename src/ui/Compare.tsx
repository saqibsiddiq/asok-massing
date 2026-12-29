import { useEffect, useRef, useState } from 'react';
import type { ProjectInput, Site } from '../rules/types.ts';
import { showDesign, useStore } from '../state/store.ts';
import { checkText, RULE_NAMES, STATUS_NAMES } from './checkText.ts';
import { compareGroups, compareRules, optionsOf } from './compare.ts';
import { saveSheet } from './files.ts';

/** Every design next to each other, down to every rule. */
export function Compare({ input, site, onClose }: { input: ProjectInput; site: Site; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const designs = useStore((s) => s.designs);
  const shown = useStore((s) => s.shown);
  const prices = useStore((s) => s.prices);
  const [failed, setFailed] = useState(false);
  useEffect(() => { box.current?.showModal(); }, []);
  const options = optionsOf(designs, input.openPct);
  return (
    <dialog ref={box} className="about compare" onClose={onClose} onClick={(e) => { if (e.target === box.current) box.current?.close(); }} aria-labelledby="compare-title">
      <div>
        <header><h2 id="compare-title">Compare the designs</h2><button type="button" aria-label="Close" onClick={() => box.current?.close()}>✕</button></header>
        <table>
          <thead>
            <tr><td />{options.map((o) => (
              <th key={o.id} scope="col">{o.name}<button type="button" aria-pressed={shown === o.id} aria-label={`Show ${o.name} on the map`} onClick={() => showDesign(o.id)}>{shown === o.id ? 'On the map' : 'Show it'}</button></th>
            ))}</tr>
          </thead>
          {compareGroups(input, site, prices).map((g) => (
            <tbody key={g.name}>
              <tr className="part"><th colSpan={options.length + 1} scope="rowgroup">{g.name}</th></tr>
              {g.rows.map((r) => <tr key={r.name}><th scope="row">{r.name}</th>{options.map((o) => <td key={o.id}>{r.of(o.design)}</td>)}</tr>)}
            </tbody>
          ))}
          <tbody>
            <tr className="part"><th colSpan={options.length + 1} scope="rowgroup">Rule by rule</th></tr>
            {compareRules(options).map(({ id, checks }) => (
              <tr key={id}>
                <th scope="row">{RULE_NAMES[id]}<small>{checks.find((c) => c)!.source}</small></th>
                {checks.map((c, i) => (
                  <td key={options[i].id}>{c && <><b data-status={c.status}>{STATUS_NAMES[c.status]}</b>{c.status !== 'not-applicable' && checkText(c) && <small>{checkText(c)}</small>}</>}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <footer>
          <button type="button" className="primary" onClick={() => { setFailed(false); saveSheet().catch((e: unknown) => { console.error(e); setFailed(true); }); }}>Get the spreadsheet</button>
          <p role="status">{failed ? 'That did not work. Try again.' : 'Opens in Excel, with every floor and a cost sum you can change.'}</p>
        </footer>
      </div>
    </dialog>
  );
}
