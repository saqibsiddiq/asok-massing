import { useEffect, useRef, useState } from 'react';
import { OWN_PAGE, sizeOf, taken, uiScale } from '../state/layout.ts';
import { closeFocus, setPanels, useStore } from '../state/store.ts';
import { endTour, goTo, startTour, steps, useTour } from './tour.ts';
import { placeCard } from './tourPlace.ts';

/** Brings what the step is about to the top of its own page, when it has to be scrolled to. */
function bringUp(target: HTMLElement): void {
  const page = target.closest('.scroll');
  if (page) page.scrollBy({ top: (target.getBoundingClientRect().top - page.getBoundingClientRect().top) / uiScale() - 12 });
}

/** A small card beside the thing it explains. Everything else stays in use while it is open. */
function Card({ at }: { at: number }) {
  const all = steps();
  const step = all[at];
  const card = useRef<HTMLElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const [done, setDone] = useState(false);
  useEffect(() => { next.current?.focus({ preventScroll: true }); }, []); // they asked for it, so the keyboard starts here
  useEffect(() => {
    let ready = false;
    let before = '';
    const phone = sizeOf(window.innerWidth) === 'phone';
    const follow = () => {
      const target = document.querySelector<HTMLElement>(step.at);
      if (!ready && useStore.getState().calm) {
        ready = !!target;
        before = step.watch?.() ?? '';
      } else if (!ready) { // the example may still be on its way
        const { panels, focus } = useStore.getState();
        if (focus) closeFocus();
        const side = step.tab === 'choose' ? 'left' : 'right';
        if (step.tab && (panels.tab !== step.tab || panels[side] || panels.left || panels.down || (step.tab === 'choose' ? panels.choose !== 'main' : OWN_PAGE.has(panels.get)))) {
          setPanels({ tab: step.tab, down: false, left: false, right: false, choose: 'main', get: 'sum' });
        }
        ready = !!target;
        if (target && step.tab) bringUp(target);
        before = step.watch?.() ?? '';
      }
      if (ready && step.watch && step.watch() !== before) setDone(true);
      const box = target?.getBoundingClientRect();
      const [r, c] = [ring.current, card.current];
      if (!r || !c) return;
      const seen = !!box && box.width > 0;
      const css = (el: HTMLElement, name: string, value: string) => { if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value); };
      css(r, 'display', seen ? 'block' : 'none');
      css(r, 'border-radius', step.at === '.compass' ? '50%' : step.at === '.c-result' || step.tab ? '15px' : '40px');
      if (seen) {
        css(r, 'transform', `translate(${Math.round(box.left - 5)}px, ${Math.round(box.top - 5)}px)`);
        css(r, 'width', `${Math.round(box.width + 10)}px`);
        css(r, 'height', `${Math.round(box.height + 10)}px`);
      }
      if (phone) { // there the card sits at the bottom, and makes way for what it explains
        const rest = window.innerHeight - 68 - c.offsetHeight; // as in layout.css
        const over = seen && box.bottom + 12 > rest && box.top < window.innerHeight - 68;
        return css(c, 'transform', over ? `translateY(${Math.round(Math.max(76, box.top - 17 - c.offsetHeight) - rest)}px)` : 'none');
      }
      const { left, right } = taken(useStore.getState(), window.innerWidth);
      const p = placeCard(seen ? box : null, { w: c.offsetWidth, h: c.offsetHeight }, { w: window.innerWidth, h: window.innerHeight }, { left, right });
      css(c, 'transform', `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`);
    };
    follow();
    const id = setInterval(follow, 80); // the panel scrolls and the lists grow under it
    return () => clearInterval(id);
  }, [step]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog[open], .c-menu')) endTour(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const last = at === all.length - 1;
  return (
    <>
      <div ref={ring} className="tourring" />
      <section ref={card} className="tour" aria-label="Tour">
        <button type="button" className="shut" aria-label="Close the tour" title="Close the tour" onClick={endTour}>✕</button>
        <div aria-live="polite">
          <h2>{step.title}</h2>
          <p>{step.text}</p>
          {step.try && <p className="try" data-done={done}>{done ? '✓ That’s it' : step.try}</p>}
        </div>
        <footer>
          <span>{at + 1} of {all.length}</span>
          {at > 0 && <button type="button" onClick={() => { setDone(false); goTo(at - 1); }}>Back</button>}
          <button type="button" className="next" ref={next} onClick={() => { setDone(false); if (last) endTour(); else goTo(at + 1); }}>{last ? 'Done' : 'Next'}</button>
        </footer>
      </section>
    </>
  );
}

/** The tour while it runs. */
export function Tour() {
  const at = useTour((s) => s.at);
  const editing = useStore((s) => s.mode === 'edit');
  useEffect(() => { // leaving the plot is the end of it
    if (at !== null && !editing) endTour();
  }, [at, editing]);
  return editing && at !== null ? <Card at={at} /> : null;
}

/** One small offer beside the questions, for people who have not seen it. */
export function TourOffer() {
  const { at, seen } = useTour();
  if (at !== null || seen) return null;
  return (
    <span className="offer">
      <button type="button" onClick={startTour}>New here? Show me around</button>
      <button type="button" className="shut" aria-label="No thanks" title="No thanks" onClick={endTour}>✕</button>
    </span>
  );
}
