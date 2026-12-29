import { useEffect, useMemo, useState } from 'react';
import type { Look } from '../land/land.ts';
import { ADVERTS, ADVERTS_SEEN } from '../land/adverts.ts';
import { areaText, LOOKS } from '../land/words.ts';
import { backToLand, EXAMPLE_ID, holdNothing, land, setHover, startDrawing, startWith, useStore, zoneAt } from '../state/store.ts';
import { awayFrom } from '../land/places.ts';
import { Chevron } from './Icons.tsx';
import { Outline } from './Pictures.tsx';
import { zoneName } from './plainText.ts';
import { Search } from './Search.tsx';
import { startTour } from './tour.ts';

const KINDS: readonly [Look | 'all', string][] = [['all', 'All kinds'], ['cleared', 'Cleared'], ['green', 'Overgrown'], ['carpark', 'Car parks']];

const BY_STREET_M = 150;
const BY_PLACE_M = 300;

/** Finding land: draw it, look a place up, or pick from the list. */
export function Browse() {
  const hasLand = useStore((s) => s.input !== null);
  return (
    <>
      <p className="lead">Pick a green plot, or draw your own.</p>
      <div className="row">
        <button type="button" className="primary" onClick={startDrawing}>Draw my plot</button>
        {hasLand ? <button type="button" onClick={backToLand}>Back to my plot</button>
          : <button type="button" onClick={() => startWith(EXAMPLE_ID, true)}>Show an example</button>}
      </div>
      {!hasLand && <p className="newhere">New here? <button type="button" className="link" onClick={startTour}>Take a one-minute tour</button></p>}
      <Search />
      <LandList first={4} />
    </>
  );
}

/** Every piece of land that looks empty: those surely in พ.5 first, then the rest, each biggest first. */
export function LandList({ first }: { first?: number }) {
  const [all, setAll] = useState(!first);
  const hover = useStore((s) => s.hover);
  const asks = useStore((s) => s.asks);
  const current = useStore((s) => s.input?.pieces);
  const [kind, setKind] = useState<Look | 'all'>('all');
  const empty = useMemo(() => land.list.filter((p) => p.kind === 'empty').map((p) => ({ p, zone: zoneAt(p) }))
    .sort((a, b) => Number(b.zone.limits === 'P5') - Number(a.zone.limits === 'P5') || b.p.areaM2 - a.p.areaM2), []);
  const near = useStore((s) => s.near);
  const [bare, setBare] = useState<ReadonlySet<string>>(new Set()); // too small to hold a building; tried once the page is up
  useEffect(() => { const id = setTimeout(() => setBare(holdNothing()), 1200); return () => clearTimeout(id); }, []);
  const list = useMemo(() => {
    const some = empty.filter(({ p }) => kind === 'all' || p.look === kind).sort((a, b) => Number(bare.has(a.p.id)) - Number(bare.has(b.p.id)));
    if (!near) return some;
    const reach = near.kind === 'street' ? BY_STREET_M : BY_PLACE_M;
    return some.map((e) => ({ ...e, away: Math.min(...e.p.ring.map((q) => awayFrom(near, q))) })).filter((e) => e.away <= reach).sort((a, b) => a.away - b.away);
  }, [empty, kind, near, bare]);
  return (
    <>
      <div className="landhead">
        <h2>{list.length === 1 ? '1 empty plot' : `${list.length} empty plots`}{near && ` near ${near.name}`}</h2>
        <select aria-label="Kind of land" value={kind} onChange={(e) => setKind(e.target.value as Look | 'all')}>{KINDS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      </div>
      {near && !list.length && <p className="note">Nothing here looks empty. Draw your plot, or click a building on the map to ask about its land.</p>}
      <ul className="lands">
        {(all ? list : list.slice(0, first)).map(({ p, zone }) => (
          <li key={p.id}>
            <button
              type="button" data-hover={hover === p.id} onClick={() => startWith(p.id)}
              onMouseEnter={() => setHover(p.id)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(p.id)} onBlur={() => setHover(null)}
            >
              <Outline ring={p.ring} />
              <strong>{p.road ?? p.name ?? 'Small lane, no name'}</strong>
              <span>{areaText(p.areaM2)}</span>
              <small>{LOOKS[p.look!]}, {zoneName(zone).replace(/^(Zone|On|Government)/, (w) => w.toLowerCase())}{bare.has(p.id) && '. Too small by itself'}{current?.includes(p.id) ? '. In your plan' : asks[p.id] === 'no' ? '. Owner said no' : ''}</small>
            </button>
          </li>
        ))}
      </ul>
      {!all && list.length > first! && <button type="button" className="next" onClick={() => setAll(true)}><span>Show all {list.length}</span><Chevron /></button>}
      <p className="note">Empty on the map does not mean for sale. Outlines are estimates, not title deeds.</p>
      <details className="line">
      <summary><span>Real adverts nearby</span><Chevron /></summary>
      <ul className="lands">
        {ADVERTS.map((a) => (
          <li key={a.url}><a href={a.url} target="_blank" rel="noreferrer"><strong>{a.where}</strong><span>{a.size}</span><small>{a.price}</small></a></li>
        ))}
      </ul>
      <p className="note">Seen on {ADVERTS_SEEN}. The adverts do not say exactly where the land is, so it is not on the map.</p>
      </details>
    </>
  );
}
