import 'maplibre-gl/dist/maplibre-gl.css';
import './sidebar.css';
import './layout.css';
import './tool.css';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createPlotMap } from '../render/plotMap.ts';
import type { Around } from '../render/plotMap.ts';
import { openLink, useStore } from '../state/store.ts';
import { Ask } from './Ask.tsx';
import { Calm } from './calm/Calm.tsx';
import { Splash } from './Brand.tsx';
import { Legend } from './Legend.tsx';
import { Panels, Start } from './Panel.tsx';
import { Popup } from './Popup.tsx';
import { Report } from './Report.tsx';
import { SunBar } from './SunBar.tsx';
import { Say } from './Say.tsx';
import { TopBar } from './TopBar.tsx';
import { Tour } from './Tour.tsx';
import { Demo } from './Demo.tsx';
import { firstVisit, SCENES, useDemo } from './demo.ts';
import { BareBar, ViewBar } from './ViewBar.tsx';
import { drawn as covered, sizeOf, uiScale } from '../state/layout.ts';
import type { Size } from '../state/layout.ts';

const loadStreet = () => import('../street/StreetView.tsx');
const StreetView = lazy(loadStreet);

function useWidth(): number {
  const [width, setWidth] = useState(window.innerWidth);
  useEffect(() => {
    const on = () => {
      setWidth(window.innerWidth);
      document.documentElement.style.setProperty('--ui', String(uiScale()));
    };
    on();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return width;
}

export function Tool() {
  const width = useWidth();
  const size: Size = sizeOf(width);
  const left = useStore((s) => covered(s, width).left);
  const right = useStore((s) => covered(s, width).right);
  const down = useStore((s) => s.panels.down && !s.focus);
  const container = useRef<HTMLDivElement>(null);
  const mode = useStore((s) => s.mode);
  const bare = useStore((s) => s.bare);
  const ready = useStore((s) => s.ready);
  const drawn = useStore((s) => s.drawn);
  const shaping = useStore((s) => s.shaping);
  const inStreet = useStore((s) => s.mode === 'edit' && s.camera.look === 'street' && s.site !== null);
  const [around, setAround] = useState<Around | null>(null);
  const editing = mode === 'edit';
  const calm = useStore((s) => s.calm);
  const raised = useStore((s) => calm && width < (s.input?.use === 'mixed' && editing ? 1560 : 1400)); // the sentence would run into the headline
  const demo = useDemo((d) => (d.at === null ? undefined : SCENES[d.at]?.at === '.askbar' ? 'ask' : 'on'));
  useEffect(() => { if (ready && drawn) firstVisit(); }, [ready, drawn]);
  const [online, setOnline] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    createPlotMap(container.current!, abort.signal)
      .then((made) => { if (made) { setOnline(made.online); setAround(made.scene); } })
      .catch((e: unknown) => {
        console.error(e);
        if (!abort.signal.aborted) setError('The map could not start. Reload the page to try again.');
      });
    window.addEventListener('hashchange', openLink, { signal: abort.signal }); // a link pasted into this tab
    return () => abort.abort();
  }, []);

  useEffect(() => { // fetched while they look at the building, so the street opens at once
    if (!editing) return;
    const id = setTimeout(() => void loadStreet().catch(() => {}), 2500);
    return () => clearTimeout(id);
  }, [editing]);

  return (
    <main id={calm ? 'calm' : 'tool'} data-raised={calm && raised} data-mode={mode} data-demo={demo} data-size={size} data-bare={bare} data-down={down} data-shaping={shaping} data-street={inStreet} style={{ '--left': `${left}px`, '--right': `${right}px` } as React.CSSProperties}>
      <div ref={container} className="map" />
      {inStreet && around && <Suspense fallback={<div className="street" />}><StreetView around={around} /></Suspense>}
      {!(ready && drawn) && !error && <Splash />}
      {calm ? <Calm size={size} online={online} error={error} street={inStreet} /> : <>
      {!bare && (editing && ready && !error ? <><TopBar size={size} /><Panels size={size} /></> : <Start error={error} />)}
      {ready && !bare && !inStreet && <Legend />}
      {ready && !inStreet && <Say online={online} quiet={bare} />}
      {editing && !bare && <SunBar />}
      {editing && !bare && <ViewBar />}
      {editing && bare && <BareBar />}
      {ready && drawn && !bare && mode !== 'draw' && <Ask size={size} />}
      {ready && drawn && !bare && <Tour />}
      {ready && drawn && <Demo />}
      </>}
      {editing && <Popup />}
      {editing && <Report />}
    </main>
  );
}
