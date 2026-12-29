import { useId, useState } from 'react';
import { findPlaces } from '../land/places.ts';
import type { Place } from '../land/places.ts';
import { allPlaces, setNear, useStore } from '../state/store.ts';

const KINDS: Record<Place['kind'], string> = { street: 'Street', station: 'Station', building: 'Building or place' };

/** Finds a street, station or building by name. It looks only through the map data on this page. */
export function Search() {
  const near = useStore((s) => s.near);
  const [text, setText] = useState(near?.name ?? '');
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const list = useId();
  const found = open && text.trim() ? findPlaces(allPlaces(), text) : [];
  const choose = (place: Place) => { setText(place.name); setOpen(false); setNear(place); };
  const clear = () => { setText(''); setOpen(false); if (near) setNear(null); };
  return (
    <div className="search" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <input
        type="text" role="combobox" aria-label="Find a street or building" placeholder="Find a street or building" autoComplete="off" spellCheck={false}
        aria-expanded={found.length > 0} aria-controls={list} aria-autocomplete="list" aria-activedescendant={found.length ? `${list}-${at}` : undefined}
        value={text} onChange={(e) => { setText(e.target.value); setOpen(true); setAt(0); }} onFocus={() => { if (text !== near?.name) setOpen(true); }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') return clear();
          if (e.key === 'Enter' && found[at]) return choose(found[at]);
          if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || !found.length) return;
          e.preventDefault();
          setAt((at + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length);
        }}
      />
      {text && <button type="button" aria-label="Clear the search" onClick={clear}>✕</button>}
      <ul role="listbox" id={list} aria-label="Places found" hidden={!found.length}>
        {found.map((p, i) => (
          <li key={`${p.kind}${p.id}`} id={`${list}-${i}`} role="option" aria-selected={i === at} onPointerDown={(e) => e.preventDefault()} onPointerMove={() => setAt(i)} onClick={() => choose(p)}>
            {p.name}<small>{KINDS[p.kind]}</small>
          </li>
        ))}
      </ul>
      {open && text.trim().length > 1 && !found.length && <p className="note" role="status">Nothing by that name here. This map covers Sukhumvit from Nana to Phrom Phong.</p>}
    </div>
  );
}
