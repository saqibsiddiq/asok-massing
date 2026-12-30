import { useEffect, useRef } from 'react';
import { pull } from '../render/motion.ts';
import type { Moving } from '../render/motion.ts';
import { EXAMPLE_ID, startDrawing, startWith } from '../state/store.ts';
import { Logo } from './Brand.tsx';
import { endDemo, goToPart, goToScene, PARTS, SCENES, scenesDone, setPaused, STILL, useDemo } from './demo.ts';
import type { Spot } from './demo.ts';

/** What has to scroll to bring it into view. */
const pageOf = (el: HTMLElement | null): HTMLElement | null => {
  for (let p = el?.parentElement ?? null; p; p = p.parentElement) if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  return null;
};
const find = (at: string) => document.querySelector<HTMLElement>(at);
function reveal(at: string): void {
  const target = find(at)?.closest<HTMLElement>('.mix') ?? find(at); // a slider with its name
  const page = pageOf(target);
  if (!target || !page) return;
  const [t, p] = [target.getBoundingClientRect(), page.getBoundingClientRect()];
  if (t.bottom > p.bottom || t.top < p.top) page.scrollTo({ top: page.scrollTop + t.top - p.top - 12, behavior: STILL ? 'auto' : 'smooth' });
}
/** The box round something: x, y, width and height, of the part of it that can be seen. */
function boxOf(at: string): number[] | null {
  const target = find(at);
  const box = target?.getBoundingClientRect();
  if (!target || !box?.width) return null;
  const page = pageOf(target)?.getBoundingClientRect();
  const [top, bottom] = [Math.max(box.top, page?.top ?? 0), Math.min(box.bottom, page?.bottom ?? Infinity)];
  return bottom - top > 8 ? [box.left - 5, top - 5, box.width + 10, bottom - top + 10] : null;
}
/** Where the pointer goes: the handle of a slider, or else the middle. */
function spotOf(at: Spot): readonly number[] | null {
  if (typeof at !== 'string') return at();
  const el = find(at);
  const box = el?.getBoundingClientRect();
  if (!el || !box?.width) return null;
  if (!(el instanceof HTMLInputElement) || el.type !== 'range') return [box.left + box.width / 2, box.top + box.height * 0.56];
  const share = (Number(el.value) - Number(el.min)) / (Number(el.max) - Number(el.min) || 1);
  const half = box.height / 2;
  return [box.left + half + (box.width - 2 * half) * share, box.top + half];
}

/** The highlight and the pointer. Both glide to whatever the scene is about, wherever it moves, and a small bar for each scene fills up as it plays. */
function Stage() {
  const ring = useRef<HTMLDivElement>(null);
  const hand = useRef<HTMLDivElement>(null);
  const [at, spot] = [useDemo((d) => d.ring), useDemo((d) => d.hand)];
  useEffect(() => { // once the panel has turned to its page
    if (!at) return;
    const id = setTimeout(() => reveal(at), 120);
    return () => clearTimeout(id);
  }, [at]);
  useEffect(() => { if (typeof spot === 'string') reveal(spot); }, [spot]);
  useEffect(() => {
    let id = 0;
    let last = performance.now();
    let box: Moving[] | null = null; // null while it is hidden, so it fades in where it is needed and does not fly there
    let tip: Moving[] | null = null;
    const towards = (now: Moving[] | null, to: readonly number[], seconds: number, stiffness: number) =>
      (now && !STILL ? now.map((m, i) => pull(m, to[i], seconds, stiffness)) : to.map((v) => ({ at: v, speed: 0 })));
    const step = (now: number) => {
      const seconds = Math.min(0.1, Math.max(0, now - last) / 1000);
      last = now;
      const d = useDemo.getState();
      const [r, h] = [ring.current, hand.current];
      if (r) {
        const to = d.ring ? boxOf(d.ring) : null;
        if (to) {
          box = towards(box, to, seconds, 130);
          r.style.transform = `translate(${box[0].at}px, ${box[1].at}px)`;
          r.style.width = `${box[2].at}px`;
          r.style.height = `${box[3].at}px`;
          r.style.borderRadius = `${Math.min(find(d.ring!)?.closest('.panel') ? 15 : 34, box[3].at / 2)}px`;
        } else if (!d.ring) box = null;
        r.style.opacity = to ? '1' : '0';
      }
      if (h) {
        const to = d.hand && spotOf(d.hand);
        if (to) {
          tip ??= [to[0] + 70, to[1] + 90].map((v) => ({ at: v, speed: 0 })); // comes in from below, as a hand would
          tip = towards(tip, to, seconds, d.down ? 900 : 75);
          h.style.transform = `translate(${tip[0].at}px, ${tip[1].at}px)`;
        }
        h.style.opacity = to ? '1' : '0';
        h.dataset.down = String(d.down);
      }
      const bars = document.querySelectorAll<HTMLElement>('.demoparts b');
      scenesDone().forEach((share, i) => { if (bars[i]) bars[i].style.transform = `scaleX(${share})`; });
      id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, []);
  return (
    <>
      <div ref={ring} className="demoring" aria-hidden="true" />
      {!STILL && <div ref={hand} className="demohand" aria-hidden="true"><i /><svg viewBox="0 0 24 24" width="30" height="30"><path d="M5 3.200v15.600l4.300-3.900 2.700 6.200 2.900-1.300-2.700-6h5.700z" /></svg></div>}
    </>
  );
}

/** The card with what is going on, and the ways to stop, go back and go on. */
export function Demo() {
  const [at, paused, replay] = [useDemo((d) => d.at), useDemo((d) => d.paused), useDemo((d) => d.replay)];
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
      <Stage />
      <section className="demo" aria-label="Demo" data-paused={paused} data-low={!scene || scene.low}>
        {scene ? <>
          <nav className="demoparts" aria-label="Chapters">
            {PARTS.map((name, i) => <button key={name} type="button" aria-current={scene.part === i ? 'step' : undefined} onClick={() => goToPart(i)}><span>{SCENES.filter((x) => x.part === i).map((x) => <i key={x.title}><b /></i>)}</span>{name}</button>)}
          </nav>
          <div aria-live="polite" key={at} className="demowords">{at === 0 && <Logo size={34} />}<div><h2>{scene.title}</h2><p>{scene.text}</p></div></div>
          <footer>
            <button type="button" className="demoskip" onClick={() => endDemo()}>Skip demo</button>
            <button type="button" disabled={at === 0} onClick={() => goToScene(at - 1)}>Back</button>
            {!STILL && <button type="button" onClick={() => setPaused(!paused)}>{paused ? 'Play' : 'Pause'}</button>}
            <button type="button" className="next" onClick={() => goToScene(at + 1)}>Next</button>
          </footer>
        </> : <>
          <div className="demowords" aria-live="polite"><Logo size={34} /><div><h2>Your turn</h2><p>A rough guide, not legal advice. You can replay this from “How sure is it?”.</p></div></div>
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
