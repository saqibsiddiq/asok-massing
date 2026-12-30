import { FLOOR_ORDER } from './lists.ts';
import type { ReactNode } from 'react';
import type { Design } from '../design/index.ts';
import { areaText } from '../land/words.ts';
import { addUp, baht, bahtRange, buildRange, HOME_SALE, pricesFor, sellShare, verdict } from '../money/money.ts';
import { USE_COLOURS, USE_NAMES } from '../render/colours.ts';
import { zoneLimits } from '../rules/limits.ts';
import type { CheckStatus, ProjectInput, RuleId, Site } from '../rules/types.ts';
import { openLand, setPanels, setPopup, showRule, useStore } from '../state/store.ts';
import type { Numbers as PlotNumbers } from '../state/store.ts';
import { OWN_PAGE } from '../state/layout.ts';
import type { GetPage } from '../state/layout.ts';
import { Parts } from './Bars.tsx';
import { MARKS, nameOf, valueOf } from './ruleText.ts';
import { LawText } from './Checklist.tsx';
import { Back } from './Choose.tsx';
import { Chevron } from './Icons.tsx';
import { Money } from './Money.tsx';
import { moneyWord } from './outcome.ts';
import { areaRows, areasOf, floorsIn, headline, heightText, keyFigures, landSplit, reportFor } from './plainText.ts';
import { RulesPage } from './Rules.tsx';
import { WhatIf } from './WhatIf.tsx';

const open = (get: GetPage) => () => setPanels({ get });

const parkingFloors = (d: Design): string => {
  const n = Math.max(...d.buildings.map((b) => b.floors.filter((f) => f.use === 'parking').length));
  return n === 1 ? '1 floor' : `${n} floors`;
};

type Row = 'floors' | 'rules' | 'money';
type All = { input: ProjectInput; site: Site; design: Design; n: PlotNumbers };

/** One line that opens under itself. Only one is open at a time. */
function Fold({ row, name, said, warn, children }: { row: Row; name: string; said: string; warn?: boolean; children: ReactNode }) {
  const page = useStore((s) => s.panels.get);
  const on = page === row || (row === 'floors' && page === 'sum');
  return (
    <section className={`fold-${row}`} aria-label={name}>
      <button type="button" className="foldrow" aria-expanded={on} onClick={() => setPanels({ get: on ? 'shut' : row })}><span>{name}</span><em className={warn ? 'warn' : undefined}>{said}</em><Chevron /></button>
      {on && <div className="folded">{children}</div>}
    </section>
  );
}

function Floors({ site, design }: All) {
  const { far, gfaM2 } = design.metrics;
  const { built, garden, other } = landSplit(design);
  return (
    <>
      <dl className="floors">
        {areaRows(areasOf(design), FLOOR_ORDER).map(({ use, m2 }) => <div key={use}><dt><i style={{ background: USE_COLOURS[use] }} />{USE_NAMES[use]}</dt><dd>{areaText(m2)}</dd></div>)}
        <div className="all"><dt>All floors</dt><dd>{areaText(gfaM2)}</dd></div>
      </dl>
      <p className="note">{far.toFixed(2)} times the land. The law allows {zoneLimits(site).farMax}.</p>
      <p className="note">Of the land, {built}% is building, {garden}% garden and {other}% paved.</p>
      <button type="button" className="link" onClick={open('numbers')}>All the numbers</button>
    </>
  );
}

const KEY: readonly RuleId[] = ['HEIGHT_2H', 'FAR', 'PARKING'];
/** What is broken or unsure, and the rules that decide the size. A press lights one up on the building and shows the law. */
function Rules({ input, site, design, n }: All) {
  const lit = useStore((s) => s.rule);
  const permit = reportFor(design, input);
  const of = (status: CheckStatus) => design.checks.filter((c) => c.status === status);
  const told = new Set<string>(); // the same reason is given once
  const rows = [...of('fail'), ...of('needs-verification'), ...of('pass').filter((c) => KEY.includes(c.id))];
  const why = (note: string) => note.split(/(?<=\.) /).filter((part) => !told.has(part) && told.add(part)).join(' ');
  const list = rows.map((c) => ({ c, note: c.status !== 'pass' && c.note ? why(c.note) : '' }));
  return (
    <>
      <ul className="c-rules">
        {list.map(({ c, note }) => (
          <li key={c.id} data-status={c.status}>
            <button type="button" data-rule={c.id} aria-expanded={lit === c.id} onClick={() => showRule(c.id)}>
              <i aria-hidden="true">{MARKS[c.status]}</i><span>{nameOf(c.id)}</span><b>{valueOf(c, design, n)}</b>
              {note && lit !== c.id && <small>{note}</small>}
            </button>
            {lit === c.id && <LawText check={c} site={site} design={design} />}
          </li>
        ))}
      </ul>
      {permit && <p className="note warn">{permit.needed ? 'Needs' : 'May need'} an environmental report, approved separately before the building permit.</p>}
      <button type="button" className="link" onClick={open('every')}>See every rule and the law</button>
    </>
  );
}

/** Everything in short: how big, whether it is allowed, and whether it pays. */
function Summary({ input, site, design, n }: All) {
  const typed = useStore((s) => s.prices);
  const asks = useStore((s) => s.asks);
  const several = useStore((s) => Object.values(s.designs).filter((r) => r?.ok).length > 1);
  const floors = floorsIn(design);
  const count = (status: CheckStatus) => design.checks.filter((c) => c.status === status).length;
  const [bad, unsure] = [count('fail'), count('needs-verification')];
  const toBuy = (input.bought ?? []).filter((id) => input.pieces?.includes(id) && asks[id] !== 'yes').length;
  const prices = pricesFor(site, typed);
  const sum = addUp(site, design, prices);
  const money = verdict(sum, site.use, prices);
  const rooms = keyFigures(design, input).filter((f) => f.label !== 'all floors' && f.label !== 'tall').map((f) => (/homes|rooms/.test(f.label) ? `${f.value} ${f.label}` : `${f.value} of ${f.label}`));
  const all = { input, site, design, n };
  return (
    <>
      <h3 className="unseen" aria-live="polite">{headline(design)}</h3>
      <p className="big"><strong key={floors}>{floors} floors</strong></p>
      <p className="sub">{rooms.join(', ')}{design.buildings.length > 1 && ` in ${design.buildings.length} buildings`}</p>
      <Fold row="floors" name="Floors" said={areaText(design.metrics.gfaM2)}><Floors {...all} /></Fold>
      <Fold row="rules" name="Rules" said={bad ? `${bad} broken` : unsure ? `${unsure} to confirm` : 'All pass'} warn={bad + unsure > 0}><Rules {...all} /></Fold>
      <Fold row="money" name="Money" said={moneyWord(money.text, money.bad, prices.sale !== null)} warn={!!money.bad}>
        <dl>
          <div><dt>To build</dt><dd>{bahtRange(...buildRange(sum))}</dd></div>
          <div><dt>In all, with the land</dt><dd>{baht(sum.total)}</dd></div>
          <div><dt>Must sell at, per m²</dt><dd>{baht(sum.breakEven)}</dd></div>
          {prices.sale !== null ? <div><dt>Your price</dt><dd>{baht(prices.sale)}</dd></div>
            : site.use === 'condo' && <div><dt>Asked nearby</dt><dd>{bahtRange(...HOME_SALE)}</dd></div>}
        </dl>
        <p className="note">Rough price guesses.</p>
        <button type="button" className="link" onClick={open('prices')}>Put in your own prices</button>
      </Fold>
      {toBuy > 0 && <button type="button" className="next" onClick={openLand}><span>Land to buy</span><em className="warn">{toBuy === 1 ? '1 piece' : `${toBuy} pieces`}</em><Chevron /></button>}
      {several && <button type="button" className="next" onClick={() => setPopup('compare')}><span>Compare the designs</span><Chevron /></button>}
    </>
  );
}

export function NumbersPage({ input, site, design, n }: { input: ProjectInput; site: Site; design: Design; n: PlotNumbers }) {
  const { metrics: m } = design;
  const areas = areasOf(design);
  const { farMax } = zoneLimits(site);
  const { runs, most } = heightText(0, n);
  return (
    <>
      <h3>Floors <b>{areaText(m.gfaM2)}</b></h3>
      <Parts parts={areaRows(areas, FLOOR_ORDER).map(({ use, m2 }) => ({ name: USE_NAMES[use], amount: m2, text: areaText(m2), colour: USE_COLOURS[use] }))} />
      <h3>Your land <b>{areaText(n.landM2)}</b></h3>
      <dl>
        <div><dt>Covered by the building</dt><dd>{landSplit(design).built}%</dd></div>
        <div><dt>To sell or rent, about</dt><dd>{areaText(design.usableM2 * sellShare(site.use))}</dd></div>
        <div><dt>Parking spaces, on {parkingFloors(design)}</dt><dd>{m.carsProvided}</dd></div>
        <div><dt>Building cost, about</dt><dd>{bahtRange(...buildRange(addUp(site, design, pricesFor(site, useStore.getState().prices))))}</dd></div>
      </dl>
      <h3>The most the law allows</h3>
      <dl>
        <div><dt>Floor space</dt><dd>{areaText(farMax * n.landM2)}</dd></div>
        <div><dt>Land you can build on</dt><dd>{areaText(n.buildableM2)}</dd></div>
        <div><dt>Height</dt><dd>{most}</dd></div>
      </dl>
      {runs && <p className="note">{runs}</p>}
      {n.allRoadsLimit && <p className="note">Every road limits the height here. One road can only stand in for the others if it is the widest and the plot meets the 60 m limits.</p>}
      {!!areas.residential && <p className="note">Homes are counted at {input.condoUnitM2} m² each, with a fifth of every home floor kept for corridors, stairs and lifts.</p>}
      {!!areas.hotel && <p className="note">Rooms are counted at {input.roomM2} m² each, with a third of every hotel floor kept for corridors, lifts and staff.</p>}
      <WhatIf input={input} />
    </>
  );
}

/** What the picked design gives, with the long answers one press away. */
export function Get({ input }: { input: ProjectInput }) {
  const site = useStore((s) => s.site);
  const n = useStore((s) => s.numbers);
  const design = useStore((s) => { const r = s.designs[s.shown]; return r?.ok ? r.design : null; });
  const page = useStore((s) => s.panels.get);
  if (!site || !n || !design) return null; // the panel already says why
  const all = { input, site, design, n };
  if (!OWN_PAGE.has(page)) return <Summary {...all} />;
  const from = page === 'every' ? 'rules' : page === 'prices' ? 'money' : 'floors';
  return (
    <>
      <Back to="What you get" onClick={open(from)} />
      {page === 'every' ? <RulesPage design={design} site={site} /> : page === 'numbers' ? <NumbersPage {...all} /> : <Money design={design} site={site} />}
    </>
  );
}
