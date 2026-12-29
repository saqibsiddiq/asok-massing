import { useEffect, useRef } from 'react';
import { Logo, NAME } from './Brand.tsx';
import { setCalm, useStore } from '../state/store.ts';
import { startTour } from './tour.ts';

/** What this is, and how far to trust it. */
export function About({ onClose }: { onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const quiet = useStore((s) => s.calm);
  useEffect(() => { box.current?.showModal(); }, []);
  return (
    <dialog ref={box} className="about" onClose={onClose} onClick={(e) => { if (e.target === box.current) box.current?.close(); }} aria-labelledby="about-title">
      <div>
        <header><Logo size={34} /><h2 id="about-title">{NAME}</h2><button type="button" aria-label="Close" onClick={() => box.current?.close()}>✕</button></header>
        <p>Pick a piece of land near Asok. See how big a building could stand on it, in three designs checked rule by rule, and stand in the street to look at them.</p>
        <button type="button" className="around" onClick={() => { box.current?.close(); startTour(); }}>Show me around</button>{' '}
        <button type="button" className="around" onClick={() => { box.current?.close(); setCalm(!quiet); }}>{quiet ? 'Back to the old look' : 'Try the calm look'}</button>
        <h3>From real sources</h3>
        <ul>
          <li>Streets, buildings, trees and the train line: OpenStreetMap.</li>
          <li>Photos of the street today: Google Street View. Google only hears where you are looking once you open one.</li>
          <li>Rules: the 2556 Bangkok plan and the national building regulations. Every rule shows its source.</li>
        </ul>
        <h3>Our best guess</h3>
        <ul>
          <li>Every road width. The map has none, so we guess from the kind of road. Correct them if you know better.</li>
          <li>Plot outlines. They are not title deeds.</li>
          <li>The zone line, good to about 40 m.</li>
          <li>The heights of two in three buildings around it.</li>
          <li>Prices.</li>
        </ul>
        <h3>Made up, to look right</h3>
        <ul><li>Windows, colours, cars and garden trees.</li></ul>
        <p className="fine">A rough guide, not legal advice. Ask the district office before you spend money.</p>
      </div>
    </dialog>
  );
}
