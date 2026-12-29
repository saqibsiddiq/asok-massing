import { useEffect, useState } from 'react';
import { areaText, pieceName } from '../land/words.ts';
import { land, useStore } from '../state/store.ts';
import { floorsIn, roomFor } from './plainText.ts';

const TOUCH = window.matchMedia('(pointer: coarse)').matches;

const RESTS_MS = 200;
/** The land the pointer has come to rest on. Naming every piece it passes over would flicker. */
function useRested(hover: string | null): string | null {
  const [rested, setRested] = useState(hover);
  useEffect(() => {
    const id = setTimeout(() => setRested(hover), RESTS_MS);
    return () => clearTimeout(id);
  }, [hover]);
  return rested;
}

/** One line over the map: what stopped a pull, what the building becomes, or what the pointer is on. */
export function Pill() {
  const input = useStore((s) => s.input);
  const mode = useStore((s) => s.mode);
  const dragging = useStore((s) => s.draft !== null);
  const shaping = useStore((s) => s.shaping);
  const quiet = useStore((s) => s.calm); // there the line at the bottom says it
  const fresh = useStore((s) => s.fresh);
  const tip = useStore((s) => s.tip);
  const done = useStore((s) => s.done);
  const hover = useRested(useStore((s) => s.hover));
  const problem = useStore((s) => s.numbers?.problem);
  const result = useStore((s) => s.designs[s.shown]);
  useEffect(() => {
    if (!tip && !done) return;
    const id = setTimeout(() => useStore.setState({ tip: null, done: null }), 6000);
    return () => clearTimeout(id);
  }, [tip, done]);
  useEffect(() => { // read once, then out of the way
    if (!fresh) return;
    const id = setTimeout(() => useStore.setState({ fresh: false }), 7000);
    return () => clearTimeout(id);
  }, [fresh]);
  if (tip) return <p className="hint stop" role="status">{tip}</p>;
  if (dragging && input) {
    const text = problem ? 'This shape does not work'
      : result?.ok ? `${floorsIn(result.design)} floors, ${roomFor(result.design, input)}`
      : 'No building fits this shape';
    return <p className="hint live">{text}</p>; // the panel says the same, so this is not announced twice
  }
  const piece = hover ? land.get(hover) : undefined;
  if (piece) {
    const mine = mode === 'edit' && input?.pieces?.includes(piece.id);
    return <p className="hint">{pieceName(piece)}, {mine ? 'in your plan' : piece.kind === 'protected' ? 'off limits' : areaText(piece.areaM2)}</p>;
  }
  if (done) return <p className="hint" role="status">{done}</p>;
  if (mode !== 'edit') return null;
  if (shaping) return quiet ? null : <p className="hint" role="status">Drag a dot, or pick orange land to add it</p>;
  return fresh ? <p className="hint" role="status">{TOUCH ? 'Drag to move. Two fingers turn and zoom.' : 'Drag to move. Swipe or right-drag to turn. Pinch or scroll to zoom.'}</p> : null;
}
