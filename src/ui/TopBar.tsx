import { useState } from 'react';
import { areaText, pieceName } from '../land/words.ts';
import type { Size } from '../state/layout.ts';
import { browse, land, redo, setBare, setPanels, setShaping, undo, useStore } from '../state/store.ts';
import { About } from './About.tsx';
import { Menu, Sign } from './calm/bits.tsx';
import { Mark, MoreItems, ShareItems } from './calm/Top.tsx';
import { useSaying } from './useSaying.ts';
import { Designs } from './Designs.tsx';

/** Which land this is, the three designs, and what to do with it. */
export function TopBar({ size }: { size: Size }) {
  const input = useStore((s) => s.input);
  const site = useStore((s) => s.site);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const shaping = useStore((s) => s.shaping);
  const [about, setAbout] = useState(false);
  const [saying, say] = useSaying();
  const phone = size === 'phone';
  const first = input?.pieces?.[0];
  const piece = first ? land.get(first) : undefined;
  const road = site?.governing.road.name;
  return (
    <header className="topbar" aria-label="Your plot">
      <div className="which">
        <Mark />
        <div><h1>{piece && input!.bought?.includes(piece.id) ? pieceName(piece) : 'My plot'}</h1>{site && <small>{areaText(site.landM2)}{road ? ` on ${road}` : ' of land'}</small>}</div>
        <button type="button" className="newplot" onClick={browse}>New plot</button>
      </div>
      {size === 'wide' && <Designs />}
      <div className="actions" role="group" aria-label="Tools">
        {shaping && <button type="button" className="doneshaping" onClick={() => { setShaping(false); setPanels({ choose: 'main' }); }}>Done editing</button>}
        <button type="button" className="round" aria-label="Undo" title="Undo" disabled={!canUndo} onClick={undo}><Sign of="undo" /></button>
        {!phone && <Menu name="Share" className="share" face="Share">{(close) => <ShareItems close={close} say={say} />}</Menu>}
        <Menu name="More" className="more" face={<Sign of="dots" />}>{(close) => {
          const go = (act: () => void) => () => { close(); act(); };
          return (
            <>
              {phone && <><ShareItems close={close} say={say} /><hr /></>}
              <button type="button" disabled={!canRedo} onClick={go(redo)}>Redo</button>
              {!shaping && <button type="button" onClick={go(() => setShaping(true))}>Edit the shape</button>}
              <button type="button" onClick={go(() => setBare(true))}>Full view{!phone && <small>F</small>}</button>
              <hr />
              <MoreItems close={close} about={() => setAbout(true)} />
            </>
          );
        }}</Menu>
        <p role="status">{saying}</p>
      </div>
      {about && <About onClose={() => setAbout(false)} />}
    </header>
  );
}
