import { LAND_COLOURS } from '../render/colours.ts';
import { useStore } from '../state/store.ts';

/** What the colours of the land mean. The colours of the floors stand beside their sizes in the results. */
export function Legend() {
  const editing = useStore((s) => s.mode === 'edit');
  const shaping = useStore((s) => s.shaping);
  const sun = useStore((s) => s.sun !== null);
  if (editing && !shaping && !sun) return null;
  return (
    <ul className="legend" aria-label="Colours on the map">
      {!editing && <li><i style={{ background: LAND_COLOURS.empty }} />Looks empty</li>}
      {!editing && <li><i className="hatched" />Off limits</li>}
      {shaping && <li><i style={{ background: LAND_COLOURS.beside }} />Land next door</li>}
      {editing && sun && <li><i style={{ background: '#8f8fa3' }} />New shade</li>}
    </ul>
  );
}
