import { useEffect, useState } from 'react';
import { ANSWERS, areaText, pieceName } from '../land/words.ts';
import type { ProjectInput } from '../rules/types.ts';
import { Outline } from './Pictures.tsx';
import { gain } from './plainText.ts';
import { addPiece, besides, dropPiece, findIdeas, inspect, land, setHover, tryRoad, useStore } from '../state/store.ts';
import type { Idea } from '../state/store.ts';
import { Chevron } from './Icons.tsx';

const SETTLE_MS = 500;
const SHOWN = 2;
const NEIGHBOURS = 5; // shown before anybody asks for the rest

/** Changes that would let more be built, best first, each tried out on the real rules. */
export function Ideas({ input }: { input: ProjectInput }) {
  const shown = useStore((s) => s.shown);
  const asks = useStore((s) => s.asks);
  const busy = useStore((s) => s.draft !== null);
  const calm = useStore((s) => s.calm);
  const [found, setFound] = useState<{ for: ProjectInput; list: Idea[] } | null>(null);
  useEffect(() => {
    if (busy) return;
    const stop = new AbortController();
    const id = setTimeout(() => {
      void findIdeas(input, shown, stop.signal).then((list) => { if (!stop.signal.aborted) setFound({ for: input, list }); });
    }, SETTLE_MS);
    return () => { clearTimeout(id); stop.abort(); };
  }, [input, shown, asks, busy]);
  if (!found || found.for !== input || !found.list.length) return null;
  const { list } = found;
  const road = list.find((i) => i.road); // always offered, because it only takes a tape measure
  const best = [...list.filter((i) => i.land).slice(0, road ? SHOWN - 1 : SHOWN), ...(road ? [road] : [])];
  const top = best.reduce((a, b) => (b.after.metrics.gfaM2 > a.after.metrics.gfaM2 ? b : a)); // all start from the same design
  const rows = (
    <ul className="more" aria-label="What would get you more">
      {best.map(({ land: piece, road: r, before, after }) => (
        <li key={piece?.id ?? r!.edge} onMouseEnter={() => piece && setHover(piece.id)} onMouseLeave={() => setHover(null)}>
          <button type="button" onClick={() => { setHover(null); if (piece) addPiece(piece.id); else tryRoad(r!.name, r!.widthM); }}>
            <span>{piece ? `Add ${areaText(piece.areaM2)} next door` : `If ${r!.name ?? 'the side road'} is ${r!.widthM} m`}</span>
            <b>{gain(before, after, input)}</b>
          </button>
        </li>
      ))}
    </ul>
  );
  if (calm) return <section className="ideas"><h3>What would get you more?</h3>{rows}</section>;
  return <details className="line"><summary><span>Build more</span><em className="good">up to {gain(top.before, top.after, input)}</em><Chevron /></summary>{rows}</details>;
}

/** The pieces in the plan, who still has to agree, and what lies next door. */
export function MyLand({ input }: { input: ProjectInput }) {
  const asks = useStore((s) => s.asks);
  const [all, setAll] = useState(false);
  const mine = (input.pieces ?? []).flatMap((id) => land.get(id) ?? []);
  const next = besides(input).sort((a, b) => Number(a.kind === 'protected') - Number(b.kind === 'protected') || (a.buildings ?? 0) - (b.buildings ?? 0) || b.areaM2 - a.areaM2);
  const toBuy = mine.filter((p) => input.bought?.includes(p.id));
  const waiting = toBuy.filter((p) => asks[p.id] !== 'yes').length;
  const point = (id: string) => ({ onMouseEnter: () => setHover(id), onMouseLeave: () => setHover(null) });
  if (!mine.length) return null;
  return (
    <section className="mine" aria-label="More land">
      {toBuy.length > 0 && <h3>Land to buy <small>{waiting === 0 ? 'Every owner said yes' : `${waiting} ${waiting === 1 ? 'owner' : 'owners'} still to agree`}</small></h3>}
      {toBuy.length > 0 && <ul>
        {toBuy.map((p) => (
          <li key={p.id} {...point(p.id)}>
            <Outline ring={p.ring} />
            <button type="button" className="name" onClick={() => useStore.setState({ focus: p.id })}>
              {pieceName(p)}<small>{areaText(p.areaM2)}. {ANSWERS[asks[p.id] ?? 'none']}</small>
            </button>
            {mine.length > 1 && <button type="button" className="small" aria-label={`Remove ${pieceName(p)}`} onClick={() => { setHover(null); dropPiece(p.id); }}>Remove</button>}
          </li>
        ))}
      </ul>}
      <h3>{next.length ? 'Add land next door' : 'No neighbours to add'}</h3>
      {next.length > 0 && <p className="note">Press a name to read about it.</p>}
      {next.length > 0 && (
        <ul className="next">
          {(all ? next : next.slice(0, NEIGHBOURS)).map((p) => (
            <li key={p.id} {...point(p.id)}>
              <Outline ring={p.ring} />
              <button type="button" className="name" onClick={() => inspect(p.id)}>
                {pieceName(p)}<small>{areaText(p.areaM2)}{p.kind === 'empty' ? '. Looks empty' : asks[p.id] ? `. ${ANSWERS[asks[p.id]]}` : ''}</small>
              </button>
              {p.kind === 'protected' ? <b className="tag stop">Off limits</b>
                : asks[p.id] === 'no' ? <b className="tag stop">No</b>
                : <button type="button" className="small" data-piece={p.id} aria-label={`Add ${pieceName(p)}`} onClick={() => { setHover(null); addPiece(p.id); }}>Add</button>}
            </li>
          ))}
        </ul>
      )}
      {next.length > NEIGHBOURS && !all && <button type="button" className="link" onClick={() => setAll(true)}>Show all {next.length}</button>}
    </section>
  );
}
