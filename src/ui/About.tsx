import { useEffect, useRef } from 'react';
import { Icon } from './Icons.tsx';
import { Logo, NAME } from './Brand.tsx';
import { setCalm, useStore } from '../state/store.ts';
import { startDemo } from './demo.ts';
import { startTour } from './tour.ts';

const TRUST = [
  { kind: 'real', name: 'From real sources', icon: 'm6 12.5 4 4 8.5-9', list: [
    ['Map', 'Streets, buildings, trees and the train line are from OpenStreetMap.'],
    ['Rules', 'The 2556 Bangkok plan and the national building regulations. Every rule shows its source.'],
    ['Street photos', 'Google Street View. Google only hears where you are looking once you open one.'],
  ] },
  { kind: 'guess', name: 'Our best guess', icon: 'M5 10c2.5-3 4.5-3 7 0s4.5 3 7 0M5 15.5c2.5-3 4.5-3 7 0s4.5 3 7 0', list: [
    ['Road widths', 'All of them, from the kind of road. Correct them if you know better.'],
    ['Plot outlines', 'They are not title deeds.'],
    ['Zone line', 'Good to about 40 m.'],
    ['Heights', 'Two in three of the buildings around it.'],
    ['Prices', 'All of them. Put in your own under Money.'],
  ] },
  { kind: 'made', name: 'Made up, to look right', icon: 'M4 20l1-4.5L16.5 4 20 7.5 8.5 19zM14 6.5 17.5 10', list: [
    ['Looks', 'Windows, colours, cars and garden trees.'],
  ] },
] as const;

/** What this is, and how far to trust it. */
export function About({ onClose }: { onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const quiet = useStore((s) => s.calm);
  useEffect(() => { box.current?.showModal(); }, []);
  const go = (act: () => void) => () => { box.current?.close(); act(); };
  return (
    <dialog ref={box} className="about sure" onClose={onClose} onClick={(e) => { if (e.target === box.current) box.current?.close(); }} aria-labelledby="about-title">
      <div>
        <header>
          <Logo size={46} />
          <div><h2 id="about-title">{NAME}</h2><p>See how big a building could stand on a piece of land near Asok.</p></div>
          <button type="button" aria-label="Close" title="Close" onClick={() => box.current?.close()}><Icon size={18}><path d="M6 6l12 12M18 6 6 18" /></Icon></button>
        </header>
        <div className="ways">
          {!quiet && <button type="button" className="main" onClick={go(startDemo)}><Icon size={17}><path d="M8 5.5v13l10-6.5z" /></Icon>Watch the demo</button>}
          <button type="button" className={quiet ? 'main' : ''} onClick={go(startTour)}>Show me around</button>
          <button type="button" onClick={go(() => setCalm(!quiet))}>{quiet ? 'Back to the old look' : 'Try the calm look'}</button>
        </div>
        <h3 className="how">How sure is it?</h3>
        {TRUST.map(({ kind, name, icon, list }) => (
          <section key={kind} data-kind={kind}>
            <h3><i><Icon size={16}><path d={icon} /></Icon></i>{name}</h3>
            <dl>{list.map(([what, text]) => <div key={what}><dt>{what}</dt><dd>{text}</dd></div>)}</dl>
          </section>
        ))}
        <p className="fine">A rough guide, not legal advice. Ask the district office before you spend money.</p>
      </div>
    </dialog>
  );
}
