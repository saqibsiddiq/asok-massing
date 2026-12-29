import { Logo, NAME } from './Brand.tsx';
import { useEffect } from 'react';
import { land, useStore } from '../state/store.ts';
import { areaText, pieceName } from '../land/words.ts';
import { STATUS_ORDER, checkText, RULE_NAMES, STATUS_NAMES } from './checkText.ts';
import { compareGroups, optionsOf } from './compare.ts';
import { zoneText } from './plainText.ts';

const NAMES: Record<string, string> = { condo: 'Homes', mixed: 'Shops + homes', office: 'Offices', retail: 'Shops', hotel: 'Hotel' };

/** A summary on paper. It is on the page only while it is being printed. */
export function Report() {
  const picture = useStore((s) => s.report);
  const input = useStore((s) => s.input);
  const designs = useStore((s) => s.designs);
  const shown = useStore((s) => s.shown);
  const site = useStore((s) => (s.solution?.ok ? s.solution.site : null));
  useEffect(() => {
    if (!picture) return;
    const done = () => useStore.setState({ report: null });
    const image = document.querySelector<HTMLImageElement>('.report img');
    if (!image) return done(); // the plot is gone, so there is nothing to print
    window.addEventListener('afterprint', done, { once: true });
    const print = () => window.print();
    void image.decode().then(print, print); // an unfinished picture would print blank
    return () => window.removeEventListener('afterprint', done);
  }, [picture]);
  const main = designs[shown];
  if (!picture || !input || !site || !main?.ok) return null;
  const { design } = main;
  const first = input.pieces?.[0] && land.get(input.pieces[0]);
  const options = optionsOf(designs, input.openPct);
  const columns = [...options.filter((o) => o.id === shown), ...options.filter((o) => o.id !== shown)];
  const { road } = site.governing;
  const rows = compareGroups(input, site, {}).filter((g) => !g.name.startsWith('Money')).flatMap((g) => g.rows); // guessed prices stay off paper
  const checks = STATUS_ORDER.flatMap((s) => (s === 'not-applicable' ? [] : design.checks.filter((c) => c.status === s)));
  return (
    <article className="report" aria-hidden="true">
      <p className="from"><Logo size={22} /> {NAME}</p>
      <h1>{first ? pieceName(first) : 'My plot'}: what you can build</h1>
      <p>
        {NAMES[input.use]} on {areaText(site.landM2)} of land, {road.name ?? 'an unnamed road'} ({road.rowWidthM} m wide{road.widthSource === 'estimate' ? ', our guess' : ''}).
        {' '}{zoneText(site.zone)} {picture.date}.
      </p>
      <img src={picture.image} alt="" />
      <table>
        <thead><tr><th />{columns.map((o, i) => <th key={o.id}>{o.name}{!i && ', shown above'}</th>)}</tr></thead>
        <tbody>{rows.map(({ name, of }) => <tr key={name}><th>{name}</th>{columns.map((o) => <td key={o.id}>{of(o.design)}</td>)}</tr>)}</tbody>
      </table>
      <h2>Rule by rule, for the design shown</h2>
      <table>
        <tbody>
          {checks.map((c) => (
            <tr key={c.id}><th>{RULE_NAMES[c.id]}</th><td>{STATUS_NAMES[c.status]}</td><td>{checkText(c)}{c.status === 'needs-verification' && c.note ? `. ${c.note}` : ''}</td><td>{c.source}</td></tr>
          ))}
        </tbody>
      </table>
      <p className="fine">
        A rough guide, not legal advice. Plot outlines and buildings come from OpenStreetMap, not from title deeds. Zone lines are good to about 40 m.
        The rules are the 2556 city plan and the building regulations named above. Check them with the district office before you spend money.
      </p>
    </article>
  );
}
