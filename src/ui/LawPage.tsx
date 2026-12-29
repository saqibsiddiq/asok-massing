import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { lawPage, lawPicture } from '../rules/lawPages.ts';
import type { Place } from '../rules/lawPages.ts';

function Page({ place, title, onClose }: { place: Place; title: string; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const mark = useRef<HTMLElement>(null);
  const picture = lawPicture(place)!;
  useEffect(() => { box.current?.showModal(); }, []);
  return createPortal(
    <dialog className="about lawpage" ref={box} aria-label={`The printed law: ${title}`} onClose={onClose} onClick={(e) => { if (e.target === box.current) box.current?.close(); }}>
      <header><strong>{title}</strong><a href={lawPage(place)} target="_blank" rel="noreferrer">Open the whole law</a><button type="button" aria-label="Close" onClick={() => box.current?.close()}>✕</button></header>
      <div className="sheet"><div>
        <img src={picture.src} width={1034} height={1462} alt={`Page ${place[1]}, in Thai`} onLoad={() => mark.current?.scrollIntoView({ block: 'center' })} />
        <mark ref={mark} style={{ top: `${picture.top}%`, height: `${picture.height}%` }} />
      </div></div>
    </dialog>, document.body,
  );
}

/** Opens the printed page with the passage boxed. Where we have no picture of the page, it is a plain link. */
export function LawPageLink({ place, title, children = 'See it in the printed law' }: { place: Place; title: string; children?: string }) {
  const [open, setOpen] = useState(false);
  if (!lawPicture(place)) return <a href={lawPage(place)} target="_blank" rel="noreferrer">See the printed page</a>;
  return (
    <>
      <button type="button" className="link" onClick={() => setOpen(true)}>{children}</button>
      {open && <Page place={place} title={title} onClose={() => setOpen(false)} />}
    </>
  );
}
