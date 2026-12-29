import { MARKS, nameOf, valueOf } from '../ruleText.ts';
import { useEffect } from 'react';
import type { Design } from '../../design/index.ts';
import { areaText } from '../../land/words.ts';
import { addUp, baht, bahtRange, buildRange, HOME_SALE, landWorth, MARGIN, pricesFor, verdict } from '../../money/money.ts';
import { USE_COLOURS, USE_NAMES } from '../../render/colours.ts';
import { zoneLimits } from '../../rules/limits.ts';
import { laterChecks } from '../../rules/later.ts';
import { EIA_SOURCE } from '../../rules/permits.ts';
import type { Check, CheckStatus, ProjectInput, RuleId, Site } from '../../rules/types.ts';
import type { Drawer } from '../../state/layout.ts';
import { closeFocus, setDrawer, setHover, setPrices, setPopup, setShaping, setWord, showRule, startWith, useStore } from '../../state/store.ts';
import type { Numbers } from '../../state/store.ts';
import { Bonus } from '../Bonus.tsx';
import { LandList } from '../Browse.tsx';
import { Beyond, LawText } from '../Checklist.tsx';
import { Corners } from '../Corners.tsx';
import { Deed } from '../Deed.tsx';
import { NumbersPage } from '../Get.tsx';
import { Chevron } from '../Icons.tsx';
import { FLOOR_ORDER } from '../lists.ts';
import { Finish, Guesses } from '../Money.tsx';
import { Ideas, MyLand } from '../MyLand.tsx';
import { NumberField } from '../NumberField.tsx';
import { PieceCard } from '../PieceCard.tsx';
import { areaRows, areasOf, reportFor, whyNotBigger } from '../plainText.ts';
import { PlanCheck } from '../PlanCheck.tsx';
import { Roads } from '../Roads.tsx';
import { ZoneLine } from '../Rules.tsx';
import { Lost } from '../SunBar.tsx';
import { Sign } from './bits.tsx';
import { counted, useFind } from './find.ts';

interface All { input: ProjectInput; site: Site; design: Design; n: Numbers }

function Floors({ input, site, design, n }: All) {
  const several = useStore((s) => Object.values(s.designs).filter((r) => r?.ok).length > 1);
  const { gfaM2, far } = design.metrics;
  return (
    <>
      <h2 className="c-title">{areaText(gfaM2)} of floors</h2>
      <p className="c-lead">{far.toFixed(2)} times the land. The law allows {zoneLimits(site).farMax}.</p>
      <dl className="floors">
        {areaRows(areasOf(design), FLOOR_ORDER).map(({ use, m2 }) => <div key={use}><dt><i style={{ background: USE_COLOURS[use] }} />{USE_NAMES[use]}</dt><dd>{areaText(m2)}</dd></div>)}
        <div className="all"><dt>All floors</dt><dd>{areaText(gfaM2)}</dd></div>
      </dl>
      <Ideas input={input} />
      {several && <button type="button" className="next" onClick={() => setPopup('compare')}><span>Compare the designs</span><Chevron /></button>}
      <details className="fold"><summary>All the numbers<Chevron /></summary><NumbersPage {...{ input, site, design, n }} /></details>
    </>
  );
}

const ROAD_RULES: readonly RuleId[] = ['HEIGHT_2H', 'MR33_ROAD_WIDTH', 'ROAD_SETBACK', 'PLAN_USE_ROAD', 'MR33_FRONTAGE'];

const RuleRow = ({ check, design, n }: { check: Check; design: Design; n: Numbers }) => (
  <li data-status={check.status}>
    <button type="button" disabled={check.status === 'not-applicable'} onClick={() => showRule(check.id)}>
      <i aria-hidden="true">{MARKS[check.status]}</i><span>{nameOf(check.id)}</span><b>{valueOf(check, design, n)}</b>
      {check.status !== 'pass' && check.note && <small>{check.note}</small>}
    </button>
  </li>
);

function Rules({ input, site, design, n }: All) {
  const rule = useStore((s) => s.rule);
  const { checks } = design;
  const lit = checks.find((c) => c.id === rule);
  if (lit) return (
    <section className="c-onerule">
      <button type="button" className="c-back" onClick={() => showRule(null)}><Sign of="back" size={16} />All rules</button>
      <h2 className="c-title"><i data-status={lit.status} aria-hidden="true">{MARKS[lit.status]}</i>{nameOf(lit.id)}<b>{valueOf(lit, design, n)}</b></h2>
      {lit.status === 'needs-verification' && <p className="c-lead">Someone still has to check this one.</p>}
      <LawText check={lit} site={site} design={design} />
      {ROAD_RULES.includes(lit.id) && <button type="button" className="primary wide" onClick={() => setWord('road')}>Set the road width</button>}
    </section>
  );
  const of = (status: CheckStatus) => checks.filter((c) => c.status === status);
  const [bad, unsure, fine, none] = [of('fail'), of('needs-verification'), of('pass'), of('not-applicable')];
  const key = fine.filter((c) => c.id === 'FAR' || c.id === 'PARKING' || c.id === 'HEIGHT_2H');
  const rest = fine.filter((c) => !key.includes(c));
  const permit = reportFor(design, input);
  return (
    <>
      <h2 className="c-title">{bad.length ? `${bad.length} ${bad.length === 1 ? 'rule is' : 'rules are'} broken` : 'No rule is broken'}</h2>
      <p className="c-lead">{unsure.length ? `On our numbers. Someone still has to check ${unsure.length === 1 ? 'this one' : `these ${unsure.length}`}.` : 'On our numbers.'}</p>
      <ul className="c-rules">{[...bad, ...unsure, ...key].map((c) => <RuleRow key={c.id} check={c} design={design} n={n} />)}</ul>
      {rest.length > 0 && <details className="fold"><summary>{rest.length} more that pass<Chevron /></summary><ul className="c-rules">{rest.map((c) => <RuleRow key={c.id} check={c} design={design} n={n} />)}</ul></details>}
      {none.length > 0 && <details className="fold"><summary>{none.length} that do not apply here<Chevron /></summary><ul className="c-rules">{none.map((c) => <RuleRow key={c.id} check={c} design={design} n={n} />)}</ul></details>}
      {permit && <div className="c-note"><strong>{permit.needed ? 'Needs an environmental report' : 'May need an environmental report'}</strong><span>{permit.why} It is approved separately, before the building permit.</span><small>{EIA_SOURCE}</small></div>}
      <details className="fold">
        <summary>Why not bigger?<Chevron /></summary>
        <p>{whyNotBigger(design.stoppedBy, site)}</p><ZoneLine />{design.note && <p>Why no tower? {design.note}</p>}
      </details>
      <Bonus design={design} site={site} />
      <PlanCheck site={site} />
      <section className="checks"><Beyond later={laterChecks(site, design.metrics, design.regime === 'high')} /></section>
    </>
  );
}

function Money({ site, design }: All) {
  const typed = useStore((s) => s.prices);
  const prices = pricesFor(site, typed);
  const sum = addUp(site, design, prices);
  const { text } = verdict(sum, site.use, prices);
  const worth = landWorth(sum, site.use, prices);
  return (
    <section className="money c-money">
      <h2 className="c-title" role="status">{text.replace(/\.$/, '')}</h2>
      <p className="c-lead">All prices are rough guesses. Put in your own.</p>
      <dl>
        <div><dt>To build</dt><dd>{bahtRange(...buildRange(sum))}</dd></div>
        <div><dt>In all, with the land</dt><dd>{baht(sum.total)}</dd></div>
        <div><dt>Must sell at, per m²</dt><dd>{baht(sum.breakEven)}</dd></div>
        {site.use === 'condo' && <div><dt>Homes nearby ask</dt><dd>{bahtRange(...HOME_SALE)}</dd></div>}
        {sum.sales !== null && <div><dt>Sales at your price</dt><dd>{baht(sum.sales)}</dd></div>}
        {sum.profit !== null && <div className={sum.profit < 0 ? 'loss' : 'gain'}><dt>{sum.profit < 0 ? 'Loss' : 'Profit'}</dt><dd>{baht(Math.abs(sum.profit))}</dd></div>}
      </dl>
      <NumberField label="Your selling price, per m²" value={prices.sale} limits={[1000, 5_000_000]} onSave={(sale) => setPrices({ sale })} />
      <Finish quality={prices.quality} />
      {worth && <p className="worth">The land could be worth <strong>{bahtRange(...worth)}</strong> to a builder.<small>{prices.sale === null ? 'If homes sell at 150,000 to 240,000 a m²' : 'At your selling price'}, after the building, the other costs and {MARGIN * 100}% of the sales as profit.</small></p>}
      <Guesses site={site} prices={prices} build={sum.build} />
    </section>
  );
}

function Found() {
  const { on, enough, close, use } = useFind();
  const hover = useStore((s) => s.hover);
  if (!on) return <LandList />;
  const list = enough.length ? enough : close;
  return (
    <>
      <h2 className="c-title">{enough.length ? counted(use) ? 'Closest in size' : 'Biggest first' : 'None is big enough'}</h2>
      <p className="c-lead">{enough.length ? 'They look empty. Nobody says they are for sale.' : list.length ? 'These come closest.' : 'Try fewer homes, or look anywhere.'}</p>
      <ul className="lands">
        {list.map((f) => (
          <li key={f.id}>
            <button type="button" data-hover={hover === f.id} onClick={() => startWith(f.id)} onMouseEnter={() => setHover(f.id)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(f.id)} onBlur={() => setHover(null)}>
              <strong>{f.name}</strong><span>{f.rooms ? `${f.rooms} ${use === 'hotel' ? 'rooms' : 'homes'}` : `${f.floors} floors`}</span><small>{areaText(f.m2)}, up to {f.floors} floors</small>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

const TABS: readonly [Drawer & ('floors' | 'rules' | 'money'), string][] = [['floors', 'Floors'], ['rules', 'Rules'], ['money', 'Money']];
const NAMES: Partial<Record<Drawer, string>> = { next: 'Land next door', roads: 'Roads and walls', deed: 'Size on the title deed', sun: 'Who loses sun', lands: 'Empty land', corners: 'Corner coordinates' };

/** Everything longer than a headline, in one place at the right. */
export function Details() {
  const drawer = useStore((s) => s.drawer);
  const focus = useStore((s) => s.focus);
  const rule = useStore((s) => s.rule);
  const input = useStore((s) => s.input);
  const site = useStore((s) => s.site);
  const n = useStore((s) => s.numbers);
  const lost = useStore((s) => s.sunLost);
  const mode = useStore((s) => s.mode);
  const design = useStore((s) => { const r = s.designs[s.shown]; return r?.ok ? r.design : null; });
  const noRoad = mode === 'edit' && !!input && !site;
  useEffect(() => { if (noRoad) setDrawer('roads'); }, [noRoad]); // nothing can be worked out before that
  const sides = drawer === 'roads' || drawer === 'next';
  useEffect(() => { // the sides are named on the map, and the land next door is lit up
    if (!sides || focus) return;
    setShaping(true);
    return () => setShaping(false);
  }, [sides, focus]);
  if (!drawer && !focus) return null;
  const tab = !focus && TABS.some(([id]) => id === drawer);
  const all = input && site && n && design ? { input, site, design, n } : null;
  const close = () => { if (focus) closeFocus(); setDrawer(null); };
  return (
    <aside className="panel c-drawer" aria-label={focus ? 'Piece of land' : 'Details'}>
      <header>
        {tab ? <div role="tablist" aria-label="Details">{TABS.map(([id, name]) => <button key={id} type="button" role="tab" aria-selected={drawer === id} onClick={() => setDrawer(id)}>{name}</button>)}</div>
          : <h1>{focus ? 'This land' : NAMES[drawer!]}</h1>}
        <button type="button" className="c-shut" aria-label="Close" title="Close" onClick={close}>✕</button>
      </header>
      <div className="scroll" key={focus ?? `${drawer}${rule ?? ''}`}>
        {focus ? <PieceCard key={focus} id={focus} />
          : tab ? !all ? <p role="status">No building fits here, so there is nothing to show yet.</p> : drawer === 'floors' ? <Floors {...all} /> : drawer === 'rules' ? <Rules {...all} /> : <Money {...all} />
          : drawer === 'next' ? input && <><p className="c-lead">Somebody owns it, so you would have to buy it.</p><MyLand input={input} />{design && <Ideas input={input} />}</>
          : drawer === 'roads' ? input && <Roads input={input} />
          : drawer === 'deed' ? input && <Deed input={input} open />
          : drawer === 'sun' ? lost && <Lost list={lost.list} open />
          : drawer === 'corners' ? <Corners open /> : <Found />}
      </div>
    </aside>
  );
}
