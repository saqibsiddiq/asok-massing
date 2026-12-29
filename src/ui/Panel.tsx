import { useMemo, useRef, useState } from 'react';
import type { ProjectInput } from '../rules/types.ts';
import type { Size } from '../state/layout.ts';
import { browse, finishDrawing, outlined, removeLastPoint, setCalm, setPanels, useStore } from '../state/store.ts';
import { About } from './About.tsx';
import { NAME } from './Brand.tsx';
import { Mark } from './calm/Top.tsx';
import { Browse } from './Browse.tsx';
import { Choose } from './Choose.tsx';
import { Corners } from './Corners.tsx';
import { Designs, NoFit } from './Designs.tsx';
import { Get } from './Get.tsx';
import { OWN_PAGE } from '../state/layout.ts';
import { Chevron } from './Icons.tsx';
import { PieceCard } from './PieceCard.tsx';
import { Search } from './Search.tsx';

const area = (m2: number) => `${Math.round(m2).toLocaleString('en-GB')} m²`;

const TOUCH = window.matchMedia('(pointer: coarse)').matches;
const PRESS = TOUCH ? 'Tap' : 'Click';

function DrawPanel() {
  const points = useStore((s) => s.points);
  const count = points.length;
  const now = useMemo(() => outlined(points), [points]);
  return (
    <>
      <p className="lead" role="status">{count === 0 ? `${PRESS} each corner of your land. Corners snap to the borders.`
        : count < 3 ? `Good. ${3 - count} more ${count === 2 ? 'corner' : 'corners'} at least.`
        : now?.problem ?? `Add more corners, or press Done.`}</p>
      {count === 0 && <Search />}
      {now?.keep && <div className="outlined">
        <strong>{area(now.m2)}</strong><span>{count} corners</span>
        {now.lostM2 >= 1 && <p><i />{area(now.lostM2)} is left out: {now.lost.length ? now.lost.join(', ') : 'road or water'}.</p>}
      </div>}
      <div className="row">
        {count > 0 && <button type="button" className="primary" disabled={count < 3} onClick={finishDrawing}>Done</button>}
        {count > 0 && <button type="button" onClick={removeLastPoint}>Go back one</button>}
        <button type="button" onClick={browse}>Cancel</button>
      </div>
      {count > 0 && <p className="note">Wrong spot? Drag a corner to move it.</p>}
      {count === 0 && <Corners />}
    </>
  );
}

/** The first page: finding land, or drawing it. */
export function Start({ error }: { error: string | null }) {
  const mode = useStore((s) => s.mode);
  const ready = useStore((s) => s.ready);
  const focus = useStore((s) => s.focus);
  const [about, setAbout] = useState(false);
  return (
    <aside className="panel start" key={mode}>{/* a phone scrolls all of it, and a new page starts at its top */}
      <header className="bar">
        <Mark /><strong>{NAME}</strong><span>Asok, Bangkok</span>
      </header>
      {about && <About onClose={() => setAbout(false)} />}
      <div className="scroll" key={focus ?? mode}>
        {!focus && <h1>{mode === 'draw' ? 'Draw your plot' : 'What can you build here?'}</h1>}
        {error ? <p role="alert">{error}</p>
          : !ready ? <p role="status">Loading the map…</p>
          : focus ? <PieceCard key={focus} id={focus} />
          : mode === 'draw' ? <DrawPanel /> : <Browse />}
      </div>
      {ready && !error && !focus && (
        <p className="foot">A rough guide, not legal advice.<br /><button type="button" className="link" onClick={() => setAbout(true)}>How sure is it?</button> <button type="button" className="link" onClick={() => setCalm(true)}>Calm look</button></p>
      )}
    </aside>
  );
}

type Side = 'left' | 'right';
const NAMES = { left: 'You choose', right: 'You get' } as const;

/** A panel at one side of the map, which folds away to a strip with its name on it. */
function SidePanel({ side, input }: { side: Side; input: ProjectInput }) {
  const away = useStore((s) => s.panels[side] && !(side === 'left' && s.focus)); // a piece of land somebody pressed always shows
  const page = useStore((s) => (side === 'left' ? s.focus ?? s.panels.choose : OWN_PAGE.has(s.panels.get) ? s.panels.get : 'sum'));
  if (away) {
    return <button type="button" className={`strip ${side}`} aria-expanded="false" title={`Show ${NAMES[side].toLowerCase()}`} onClick={() => setPanels({ [side]: false })}><Chevron /><span>{NAMES[side]}</span></button>;
  }
  return (
    <aside className={`panel side ${side}`} aria-label={NAMES[side]}>
      <header><h2>{NAMES[side]}</h2><button type="button" className="foldup" aria-expanded="true" aria-label={`Fold away ${NAMES[side].toLowerCase()}`} title="Fold away" onClick={() => setPanels({ [side]: true })}><Chevron /></button></header>
      <div className="scroll" key={page}>{side === 'left' ? <Choose input={input} /> : <><NoFit /><Get input={input} /></>}</div>
    </aside>
  );
}

const PULL_PX = 36;
/** The handle on top of the sheet: pulled or pressed, it goes down to a strip and up again. */
function Handle({ down }: { down: boolean }) {
  const from = useRef<number | null>(null);
  const pulled = useRef(false);
  return (
    <button
      type="button" className="handle" aria-expanded={!down} aria-label={down ? 'Show the panel' : 'Pull the panel down'}
      onClick={() => { if (!pulled.current) setPanels({ down: !down }); pulled.current = false; }}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); from.current = e.clientY; pulled.current = false; }}
      onPointerMove={(e) => {
        if (from.current === null) return;
        const by = e.clientY - from.current;
        if (Math.abs(by) < PULL_PX) return;
        from.current = null;
        pulled.current = true;
        setPanels({ down: by > 0 });
      }}
      onPointerUp={() => { from.current = null; }} onPointerCancel={() => { from.current = null; }}
    ><i /></button>
  );
}

/** One panel with both pages, where there is no room for two. On a phone it is a sheet at the bottom. */
function OnePanel({ size, input }: { size: Size; input: ProjectInput }) {
  const { tab, down, left: folded, choose, get } = useStore((s) => s.panels);
  const focus = useStore((s) => s.focus);
  const phone = size === 'phone';
  if (!phone && folded && !focus) return <button type="button" className="strip left" aria-expanded="false" title="Show the panel" onClick={() => setPanels({ left: false })}><Chevron /><span>Your plan</span></button>;
  const low = phone && down && !focus;
  const page = focus ? 'choose' : tab;
  return (
    <aside className="panel side one left" aria-label="Your plan" data-down={low}>
      {phone && <Handle down={low} />}
      <Designs />
      {!low && <>
        <NoFit />
        <div className="tabs" role="tablist" aria-label="Your plan">
          {(['choose', 'get'] as const).map((id) => (
            <button
              key={id} type="button" role="tab" id={`tab-${id}`} aria-controls="tab-body" aria-selected={page === id} tabIndex={page === id ? 0 : -1}
              onClick={() => { useStore.setState({ focus: null }); setPanels({ tab: id }); }}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
                const other = (e.currentTarget.nextElementSibling ?? e.currentTarget.previousElementSibling) as HTMLButtonElement;
                other.focus();
                other.click();
              }}
            >{id === 'choose' ? NAMES.left : NAMES.right}</button>
          ))}
          {!phone && <button type="button" className="foldup" aria-expanded="true" aria-label="Fold away the panel" title="Fold away" onClick={() => setPanels({ left: true })}><Chevron /></button>}
        </div>
        <div className="scroll" role="tabpanel" id="tab-body" aria-labelledby={`tab-${page}`} key={`${page}${focus ?? (page === 'choose' ? choose : OWN_PAGE.has(get) ? get : 'sum')}`}>
          {page === 'choose' ? <Choose input={input} /> : <Get input={input} />}
        </div>
      </>}
    </aside>
  );
}

/** The panels round a plot. */
export function Panels({ size }: { size: Size }) {
  const input = useStore((s) => s.input);
  if (!input) return null;
  return size === 'wide' ? <><SidePanel side="left" input={input} /><SidePanel side="right" input={input} /></> : <OnePanel size={size} input={input} />;
}
