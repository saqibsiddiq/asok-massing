import { useEffect, useRef } from 'react';
import { EXAMPLE_ID, startDrawing, startWith } from '../state/store.ts';
import { endDemo, goToScene, PACE, SCENES, setPaused, STILL, useDemo } from './demo.ts';

/** What has to scroll to bring it into view. */
const pageOf = (el: HTMLElement | null): HTMLElement | null => {
  for (let p = el?.parentElement ?? null; p; p = p.parentElement) if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  return null;
};

/** Follows the thing the scene is about. */
function Ring({ at }: { at: string }) {
  const ring = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const follow = () => {
      const r = ring.current;
      const target = document.querySelector<HTMLElement>(at);
      if (!r) return;
      const page = pageOf(target)?.getBoundingClientRect(); // only the part of it that can be seen
      const box = target?.getBoundingClientRect();
      const [top, bottom] = [Math.max(box?.top ?? 0, page?.top ?? 0), Math.min(box?.bottom ?? 0, page?.bottom ?? Infinity)];
      r.style.display = box && box.width > 0 && bottom - top > 8 ? 'block' : 'none';
      if (!box) return;
      r.style.transform = `translate(${Math.round(box.left - 5)}px, ${Math.round(top - 5)}px)`;
      r.style.width = `${Math.round(box.width + 10)}px`;
      r.style.height = `${Math.round(bottom - top + 10)}px`;
      r.style.borderRadius = target!.closest('.panel') ? '15px' : '34px';
    };
    const first = setTimeout(() => { // once the panel has turned to its page
      const target = document.querySelector<HTMLElement>(at);
      const page = pageOf(target);
      if (target && page) { const [t, p] = [target.getBoundingClientRect(), page.getBoundingClientRect()]; if (t.bottom > p.bottom || t.top < p.top) page.scrollTop += t.top - p.top - 12; }
    }, 120);
    follow();
    const id = setInterval(follow, 60);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [at]);
  return <div ref={ring} className="tourring demoring" />;
}

/** The card with what is going on, and the ways to stop, go back and go on. */
export function Demo() {
  const { at, paused, ring, replay } = useDemo();
  const on = at !== null;
  useEffect(() => {
    if (!on) return;
    const key = (e: KeyboardEvent) => {
      const { at: now, paused: still } = useDemo.getState();
      if (now === null || e.ctrlKey || e.metaKey || e.altKey || e.key === 'Tab') return;
      const pressing = (e.target as HTMLElement).closest?.('.demo button') && (e.key === ' ' || e.key === 'Enter');
      if (pressing) return;
      e.preventDefault();
      e.stopImmediatePropagation(); // no shortcut of the app while it plays
      if (e.key === 'Escape') endDemo();
      if (e.key === 'ArrowRight') goToScene(now + 1);
      if (e.key === 'ArrowLeft') goToScene(now - 1);
      if (e.key === ' ') setPaused(!still);
    };
    const away = () => { if (document.hidden) setPaused(true); };
    window.addEventListener('keydown', key, true);
    document.addEventListener('visibilitychange', away);
    return () => { window.removeEventListener('keydown', key, true); document.removeEventListener('visibilitychange', away); };
  }, [on]);
  if (at === null) return null;
  const scene = SCENES[at];
  return (
    <>
      <div className="demoshield" onClick={() => { if (scene) setPaused(!paused); }} />
      {scene && ring && <Ring key={ring} at={ring} />}
      <section className="demo" aria-label="Demo" data-paused={paused} data-top={scene?.top}>
        {scene ? <>
          <div className="demobar" aria-hidden="true">{SCENES.map((x, i) => <i key={x.title} data-done={i < at}>{i === at && <b key={at} style={{ animationDuration: `${x.ms * PACE}ms` }} />}</i>)}</div>
          <div aria-live="polite" key={at} className="demowords"><h2>{scene.title}</h2><p>{scene.text}</p></div>
          <footer>
            <button type="button" className="demoskip" onClick={() => endDemo()}>Skip demo</button>
            <button type="button" disabled={at === 0} onClick={() => goToScene(at - 1)}>Back</button>
            {!STILL && <button type="button" onClick={() => setPaused(!paused)}>{paused ? 'Play' : 'Pause'}</button>}
            <button type="button" className="next" onClick={() => goToScene(at + 1)}>Next</button>
          </footer>
        </> : <>
          <div className="demowords" aria-live="polite"><h2>Your turn</h2><p>A rough guide, not legal advice. To watch this again, press “How sure is it?”.</p></div>
          <footer className="demoend">
            {replay ? <button type="button" className="next" onClick={() => endDemo()}>Back to my plan</button> : <>
              <button type="button" onClick={() => endDemo(() => startWith(EXAMPLE_ID, true))}>Try the example</button>
              <button type="button" onClick={() => endDemo(startDrawing)}>Draw my plot</button>
              <button type="button" className="next" onClick={() => endDemo()}>Pick empty land</button>
            </>}
          </footer>
        </>}
      </section>
    </>
  );
}
