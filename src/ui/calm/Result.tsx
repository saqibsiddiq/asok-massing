import type { Design } from '../../design/index.ts';
import { areaText } from '../../land/words.ts';
import { addUp, pricesFor, verdict } from '../../money/money.ts';
import { LAND_COLOURS } from '../../render/colours.ts';
import type { ProjectInput, Site } from '../../rules/types.ts';
import type { Drawer } from '../../state/layout.ts';
import { land, setDrawer, useStore } from '../../state/store.ts';
import { RULE_NAMES } from '../checkText.ts';
import { moneyWord } from '../outcome.ts';
import { floorsIn, keyFigures, reportFor } from '../plainText.ts';
import { Sign } from './bits.tsx';
import { counted, stopSeeking, useFind } from './find.ts';

const Link = ({ to, calm, children }: { to: Drawer; calm?: boolean; children: React.ReactNode }) => (
  <button type="button" data-calm={calm} onClick={() => setDrawer(useStore.getState().drawer === to ? null : to)}><i />{children}<Sign of="on" size={15} /></button>
);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What the building holds, in a few words. */
function roomLine(design: Design, input: ProjectInput): string {
  const [first, second] = keyFigures(design, input);
  const n = design.buildings.length;
  const main = first.label === 'homes' || first.label === 'hotel rooms' ? `${first.value} ${first.label}${second.label === 'shops' ? ' over shops' : ''}` : first.label === 'all floors' ? `${first.value} of floors` : `${first.value} of ${first.label}`;
  return n > 1 ? `${main} in ${n} buildings` : main;
}

function Worries({ input, site, design }: { input: ProjectInput; site: Site; design: Design }) {
  const typed = useStore((s) => s.prices);
  const asks = useStore((s) => s.asks);
  const prices = pricesFor(site, typed);
  const { text, bad } = verdict(addUp(site, design, prices), site.use, prices);
  const unsure = design.checks.filter((c) => c.status === 'needs-verification').length;
  const permit = reportFor(design, input);
  const toBuy = (input.bought ?? []).some((id) => input.pieces?.includes(id) && asks[id] !== 'yes');
  const money = moneyWord(text, bad, prices.sale !== null);
  return (
    <nav aria-label="Details">
      <Link to="rules" calm={unsure === 0}>{unsure ? `${plural(unsure, 'rule')} to confirm` : 'No rule is broken'}</Link>
      {permit && <Link to="rules"><span className="c-long">{permit.needed ? 'Needs' : 'May need'} an environmental report</span><span className="c-short">Environmental report{!permit.needed && '?'}</span></Link>}
      <Link to="money" calm={!bad && bad !== null}>{money}</Link>
      {toBuy && <Link to="next">Land to buy</Link>}
    </nav>
  );
}

function EditResult({ input }: { input: ProjectInput }) {
  const site = useStore((s) => s.site);
  const n = useStore((s) => s.numbers);
  const shown = useStore((s) => s.shown);
  const result = useStore((s) => s.designs[s.shown]);
  const sun = useStore((s) => s.sun);
  const shaded = useStore((s) => s.shaded);
  const lost = useStore((s) => s.sunLost);
  const shaping = useStore((s) => s.shaping && !s.drawer);
  if (!site || !n) return <h1 className="c-less">One thing to set</h1>;
  if (shaping) return <><h1>{areaText(n.landM2)}</h1><h2>{site.governing.road.name ? `on ${site.governing.road.name}` : 'of land'}</h2></>;
  if (sun) return (
    <>
      <h1>{plural(shaded ?? 0, 'building')}</h1><h2>{shaded === 1 ? 'gets' : 'get'} your shade</h2>
      <nav aria-label="Details">{lost ? lost.list.length > 0 ? <Link to="sun">{plural(lost.list.length, 'neighbour loses', 'neighbours lose')} sun</Link> : <p>No neighbour loses sun on this day.</p> : <p>Counting the sun each neighbour loses…</p>}</nav>
    </>
  );
  if (!result) return null;
  if (!result.ok) return (
    <>
      <h1 className="c-less">{shown === 'A' ? 'No building fits' : 'This kind does not fit'}</h1>
      <p role="status">{result.reason}{result.failed.length > 0 && ` Rules it breaks: ${result.failed.map((id) => RULE_NAMES[id]).join(', ')}.`} {input.floorCapM2 ? 'Try a bigger budget, or another design.' : 'Add land next door, or try a new plot.'}</p>
      <nav aria-label="Details"><Link to="next">Land next door</Link></nav>
    </>
  );
  const { design } = result;
  return (
    <>
      <h1 aria-live="polite">{floorsIn(design)} floors</h1><h2>{roomLine(design, input)}</h2>
      <Worries input={input} site={site} design={design} />
    </>
  );
}

function BrowseResult() {
  const { on, busy, enough, close, rooms, use } = useFind();
  useStore((s) => s.drawn); // the land has arrived
  const near = useStore((s) => s.near);
  const empty = land.list.filter((p) => p.kind === 'empty').length;
  const what = counted(use) ? `${rooms} ${use === 'hotel' ? 'rooms' : 'homes'}` : use === 'office' ? 'offices' : 'shops';
  return (
    <>
      <h1>{on ? busy && !enough.length ? 'Looking…' : plural(enough.length, 'plot') : plural(empty, 'empty plot')}</h1>
      <h2>{on ? <>could hold {what}{near && ` near ${near.name}`}</> : 'near Asok, Bangkok'}</h2>
      <nav aria-label="Details">
        {on && !busy && !enough.length && close.length > 0 && <p>The closest holds {close[0].rooms}.</p>}
        <Link to="lands" calm>See the list</Link>
        {on && <button type="button" data-calm onClick={() => { stopSeeking(); setDrawer(null); useStore.setState({ near: null }); }}><i />Show every plot again</button>}
      </nav>
      <ul className="c-key" aria-label="Colours on the map"><li><i style={{ background: LAND_COLOURS.empty }} />Looks empty</li><li><i className="c-hatched" />Off limits</li></ul>
    </>
  );
}

/** The answer in the corner: how big, how many, and what to look at. */
export function Result() {
  const mode = useStore((s) => s.mode);
  const input = useStore((s) => s.input);
  const points = useStore((s) => s.points.length);
  return (
    <section className="c-result" aria-label="What you get">
      {mode === 'edit' ? input && <EditResult input={input} /> : mode === 'browse' ? <BrowseResult />
        : <><h1>{points ? plural(points, 'corner') : 'Draw your land'}</h1><h2>{points > 2 ? 'press Done to finish' : points ? 'at least three are needed' : 'corner by corner'}</h2></>}
    </section>
  );
}
