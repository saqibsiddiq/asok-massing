import { useState } from 'react';
import { DESIGN_IDS } from '../../design/index.ts';
import { areaText, pieceName } from '../../land/words.ts';
import { takePicture } from '../../render/picture.ts';
import type { Size } from '../../state/layout.ts';
import { backToLand, besides, browse, EXAMPLE_ID, land, look, redo, setBare, setCalm, setDrawer, setShaping, setWord, showDesign, startDrawing, startWith, undo, useStore } from '../../state/store.ts';
import { About } from '../About.tsx';
import { NAME } from '../Brand.tsx';
import { designNames } from '../compare.ts';
import { saveModel, savePicture, saveSheet, today } from '../files.ts';
import { floorsIn, keyFigures } from '../plainText.ts';
import { endTour, startTour, useTour } from '../tour.ts';
import { useSaying } from '../useSaying.ts';
import { Menu, Sign } from './bits.tsx';

export const Mark = () => (
  <span className="c-mark" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 18 18"><path fill="#fff" d="M6 2h7v4H6zM3 7h10v3H3zM5 11h10v2.4H5z" /><path fill="#5b8cff" d="M2 15h14v1.4H2z" /></svg></span>
);

/** Which land this is, and what can be done with it. */
function PlotMenu() {
  const input = useStore((s) => s.input)!;
  const site = useStore((s) => s.site);
  const first = input.pieces?.[0] ? land.get(input.pieces[0]) : undefined;
  const name = first && input.bought?.includes(first.id) ? pieceName(first) : 'My plot';
  const next = besides(input).filter((p) => p.kind !== 'protected').length;
  const road = site?.governing.road.name;
  return (
    <Menu name="My plot" className="c-pill c-plot" face={<><Mark /><b>{name}</b><Sign of="down" size={16} /></>}>
      {(close) => {
        const go = (act: () => void) => () => { close(); act(); };
        return <>
          {site && <p>{areaText(site.landM2)}{road ? ` on ${road}` : ' of land'}</p>}
          <button type="button" onClick={go(() => setDrawer('next'))}>Land next door<small>{next === 1 ? '1 piece' : `${next} pieces`}</small></button>
          <button type="button" onClick={go(() => { setDrawer(null); setWord(null); look('above'); setShaping(true); })}>Change the shape</button>
          <button type="button" onClick={go(() => setDrawer('roads'))}>Roads and walls</button>
          <button type="button" onClick={go(() => setDrawer('deed'))}>Size on the title deed</button>
          <hr />
          <button type="button" onClick={go(browse)}>New plot</button>
        </>;
      }}
    </Menu>
  );
}

/** The three designs. The numbers under each name are why one would pick it. */
function DesignPill({ size }: { size: Size }) {
  const input = useStore((s) => s.input);
  const shown = useStore((s) => s.shown);
  const designs = useStore((s) => s.designs);
  const most = useStore((s) => s.mostM2);
  if (!input || !designs[shown]) return null;
  const names = designNames(designs, input.openPct);
  return (
    <fieldset className="c-pill c-designs">
      <legend className="unseen">Three ways to build it</legend>
      {DESIGN_IDS.map((id) => {
        const r = designs[id];
        const first = r?.ok ? keyFigures(r.design, input)[0] : null;
        const room = first && `${first.value}${first.label === 'homes' ? ' homes' : first.label === 'hotel rooms' ? ' rooms' : ''}`;
        return (
          <label key={id} data-off={!r?.ok}>
            <input type="radio" name="design" checked={shown === id} onChange={() => showDesign(id)} />
            <b>{names[id]}</b>
            <span>{r?.ok ? size === 'phone' ? room : `${floorsIn(r.design)} floors · ${room}` : input.floorCapM2 && most?.[id] ? 'Too little money' : 'Does not fit'}</span>
          </label>
        );
      })}
    </fieldset>
  );
}

export function ShareItems({ close, say }: { close: () => void; say: (text: string) => void }) {
  const works = useStore((s) => !!s.designs[s.shown]?.ok);
  const run = (act: () => Promise<void>) => () => { close(); act().catch((e: unknown) => { console.error(e); say('That did not work. Try again.'); }); };
  const copy = async () => {
    close();
    try { await navigator.clipboard.writeText(location.href); say('Link copied'); } catch { say('Copy the address bar instead'); }
  };
  return (
    <>
      <button type="button" onClick={() => void copy()}>Copy link</button>
      <hr />
      <button type="button" disabled={!works} onClick={run(async () => useStore.setState({ report: { image: await takePicture(), date: today() } }))}>Report<small>to print</small></button>
      <button type="button" disabled={!works} onClick={run(saveSheet)}>Spreadsheet<small>for Excel</small></button>
      <button type="button" disabled={!works} onClick={run(saveModel)}>3D model<small>.glb file</small></button>
      <button type="button" onClick={run(savePicture)}>Picture</button>
    </>
  );
}

export function MoreItems({ close, about }: { close: () => void; about: () => void }) {
  const quiet = useStore((s) => s.calm);
  const go = (act: () => void) => () => { close(); act(); };
  return (
    <>
      <button type="button" onClick={go(startTour)}>Take the tour<small>1 minute</small></button>
      <button type="button" onClick={go(about)}>How sure is this?</button>
      <hr />
      <button type="button" className="c-oldlook" onClick={go(() => setCalm(!quiet))}>{quiet ? 'Back to the old look' : 'Try the calm look'}</button>
    </>
  );
}

/** What runs along the top: which land, which design, and what to do with it. */
export function Top({ size }: { size: Size }) {
  const mode = useStore((s) => s.mode);
  const hasLand = useStore((s) => s.input !== null);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const shaping = useStore((s) => s.shaping && !s.drawer);
  const tour = useTour();
  const [about, setAbout] = useState(false);
  const [saying, say] = useSaying();
  const phone = size === 'phone';
  const more = (own?: (close: () => void) => React.ReactNode) => (
    <Menu name="More" className="c-more" face={<Sign of="dots" />}>{(close) => <>{own?.(close)}<MoreItems close={close} about={() => setAbout(true)} /></>}</Menu>
  );
  return (
    <header className="c-top">
      {mode === 'edit' ? <PlotMenu /> : <div className="c-pill c-plot"><span className="c-name"><Mark /><b>{mode === 'draw' ? 'New plot' : NAME}</b></span></div>}
      {mode === 'edit' && !shaping && <DesignPill size={size} />}
      {mode === 'browse' && !phone && !tour.seen && tour.at === null && (
        <div className="c-pill c-offer"><button type="button" onClick={startTour}>New here? <b>Take a one-minute tour</b></button><button type="button" aria-label="No thanks" title="No thanks" onClick={endTour}>✕</button></div>
      )}
      <div className="c-pill c-acts" role="group" aria-label="Tools">
        {mode === 'edit' && <>
          <button type="button" aria-label="Undo" title="Undo" disabled={!canUndo} onClick={undo}><Sign of="undo" /></button>
          {!phone && <Menu name="Share" className="c-share" face="Share">{(close) => <ShareItems close={close} say={say} />}</Menu>}
          {more((close) => <>
            {phone && <><ShareItems close={close} say={say} /><hr /></>}
            <button type="button" disabled={!canRedo} onClick={() => { close(); redo(); }}>Redo</button>
            <button type="button" onClick={() => { close(); setBare(true); }}>Full view<small>{phone ? '' : 'F'}</small></button>
            <hr />
          </>)}
        </>}
        {mode === 'browse' && <>
          <button type="button" onClick={startDrawing}>{phone ? 'Draw' : 'Draw my own land'}</button>
          {hasLand ? <button type="button" onClick={backToLand}>{phone ? 'My plot' : 'Back to my plot'}</button>
            : !phone && <button type="button" onClick={() => startWith(EXAMPLE_ID, true)}>Show an example</button>}
          {more((close) => phone && !hasLand && <button type="button" onClick={() => { close(); startWith(EXAMPLE_ID, true); }}>Show an example</button>)}
        </>}
        {mode === 'draw' && <>
          <button type="button" onClick={() => setDrawer('corners')}>{phone ? 'Coordinates' : 'I have the coordinates'}</button>
          <button type="button" onClick={browse}>Cancel</button>
        </>}
        <p role="status">{saying}</p>
      </div>
      {about && <About onClose={() => setAbout(false)} />}
    </header>
  );
}
