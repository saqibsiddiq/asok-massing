import { useEffect, useMemo, useRef, useState } from 'react';
import { coverOf } from '../city/city.ts';
import { buildGround } from '../city/infra.ts';
import { toLngLat } from '../geom/projection.ts';
import type { Vec2 } from '../geom/types.ts';
import { isMouseWheel } from '../render/gestures.ts';
import { makeCompass } from '../render/compass.ts';
import { calm, glide } from '../render/motion.ts';
import type { Around } from '../render/plotMap.ts';
import { lateness, sunAt } from '../render/sun.ts';
import { insideRing } from '../rules/measure.ts';
import { frame, look, useStore } from '../state/store.ts';
import { taken } from '../state/layout.ts';
import { createStreetScene } from './scene.ts';
import type { StreetScene } from './scene.ts';
import { bestSpot, exits, EYE_M, headingTo, makeStreets, nameOf, nearest, photoFrame, photoLink, placeOf, sees, turnBetween } from './walk.ts';
import type { Spot, Streets } from './walk.ts';

const DRAG_DEG = 0.14; // per pixel
const [NARROW, WIDE, USUAL] = [22, 82, 64];
const WALK_MS = 620;
const middleOf = (ring: readonly Vec2[]): Vec2 => {
  const [xs, ys] = [ring.map((p) => p[0]), ring.map((p) => p[1])];
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
};
const tallOf = (positions: readonly number[] | undefined) => { let z = 8; for (let i = 2; positions && i < positions.length; i += 3) z = Math.max(z, positions[i]); return z; };

const SEEN_M = 750; // roads further off than this are lost in the haze
const waysNear = (ways: Around['parts']['ways'], [x, y]: Vec2) => ways.filter((w) => w.line.some((p) => Math.hypot(p[0] - x, p[1] - y) < SEEN_M));
const KEY = (import.meta.env.VITE_GOOGLE_MAPS_KEY as string | undefined) ?? '';

/** The way to look from a spot to have the building in view. */
const towards = (at: Vec2, middle: Vec2) => {
  const up = (Math.atan2(tallOf(useStore.getState().massing?.positions) * 0.5 - EYE_M, Math.hypot(middle[0] - at[0], middle[1] - at[1])) * 180) / Math.PI;
  return { heading: headingTo(at, middle), pitch: Math.min(34, up * 0.86) };
};

function StreetCompass({ heading, faceNorth }: { heading: number; faceNorth: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const press = useRef(faceNorth);
  const made = useRef<ReturnType<typeof makeCompass> | null>(null);
  useEffect(() => { press.current = faceNorth; });
  useEffect(() => {
    made.current = makeCompass(() => press.current());
    box.current!.replaceChildren(made.current.el);
  }, []);
  useEffect(() => made.current?.show(heading), [heading]);
  return <div className="streetcompass" ref={box} />;
}

/** Standing in the street. Drag to look round, press an arrow or a spot on the road to walk there. */
export default function StreetView({ around: { parts, data } }: { around: Around }) {
  const massing = useStore((s) => s.massing);
  const site = useStore((s) => (s.solution?.ok ? s.solution.site : null));
  const plotRing = useStore((s) => s.site?.ring ?? null);
  const replaced = useStore((s) => s.replaced);
  const sun = useStore((s) => s.sun);
  const aside = useStore((s) => { const t = taken(s, window.innerWidth); return t.left - t.right; }); // what the panels cover more on the left
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<StreetScene | null>(null);
  const [walked, setWalked] = useState<{ on: Streets; spot: Spot } | null>(null); // since these streets were laid out
  const [turned, setTurned] = useState<{ on: Streets; heading: number; pitch: number } | null>(null);
  const [photo, setPhoto] = useState<string | null>(null); // the real street, where the person stood when they asked for it
  const [drawn, setDrawn] = useState(false);
  const [moved, setMoved] = useState(false);
  const eye = useRef({ heading: 0, pitch: 0, fov: USUAL, at: [0, 0] as Vec2, first: 0 });
  const walking = useRef(0);

  const middle = useMemo(() => (plotRing ? middleOf(plotRing) : null), [plotRing]);
  // Streets that do not run through a building or over the plot.
  const streets = useMemo(() => {
    if (!plotRing || !middle) return null;
    const gone = new Set(replaced);
    const built = coverOf(parts.blocks.filter((b) => !gone.has(b.id) && b.baseM < 3 && !/station$|^roof$/.test(b.type)));
    return makeStreets(waysNear(parts.ways, middle), (p) => built(p) || insideRing(p, plotRing));
  }, [plotRing, middle, replaced, parts]);
  /** Somewhere good to stand when the plot changes. The view stays put when only the design does. */
  const start = useMemo(() => {
    if (!streets || !middle || !plotRing) return null;
    const gone = new Set(replaced);
    const spot = bestSpot(streets, parts.blocks.filter((b) => !gone.has(b.id)), middle, plotRing, tallOf(useStore.getState().massing?.positions));
    return spot && { spot, ...towards(placeOf(streets, spot), middle) };
  }, [streets, middle, plotRing, replaced, parts]);
  const spot = walked?.on === streets ? walked.spot : start?.spot ?? null;
  const view = turned?.on === streets ? turned : start ?? { heading: 0, pitch: 0 };

  const turnTo = (heading: number, pitch: number) => {
    eye.current.heading = (heading + 360) % 360;
    eye.current.pitch = Math.max(-35, Math.min(78, pitch));
    scene.current?.look(eye.current.heading, eye.current.pitch);
    if (streets) setTurned({ on: streets, heading: eye.current.heading, pitch: eye.current.pitch });
  };
  // ---- The scene, made once ----
  // After the first paint, so the page answers the click at once.
  const [begun, setBegun] = useState(false);
  useEffect(() => { const id = setTimeout(() => setBegun(true), 30); return () => clearTimeout(id); }, []);
  useEffect(() => {
    if (!begun) return;
    const ring = useStore.getState().site?.ring;
    const built = coverOf(parts.blocks.filter((b) => b.baseM < 3 && !/station$/.test(b.type)));
    const clear = (p: Vec2) => !built(p) && !(ring && insideRing(p, ring));
    const canvas = document.createElement('canvas'); // a new one each time, because closing a scene ends its canvas too
    host.current!.append(canvas);
    const ways = ring ? waysNear(parts.ways, middleOf(ring)) : parts.ways;
    const made = createStreetScene(canvas, { ...parts, ways }, buildGround(frame, data.scene, data.water, ways, (p) => !!ring && insideRing(p, ring)), clear);
    scene.current = made;
    if (import.meta.env.DEV) Object.assign(window, { street: { eye: eye.current, scene: made } });
    let gone = false;
    made.resize(host.current!.clientWidth, host.current!.clientHeight, 0); // before the chip gets busy: changing the size would wait for it
    void made.start().then(() => { if (!gone) setDrawn(true); });
    return () => { gone = true; setDrawn(false); cancelAnimationFrame(walking.current); scene.current = null; made.dispose(); canvas.remove(); };
  }, [parts, data, begun]);
  useEffect(() => {
    const el = host.current!;
    const fit = () => scene.current?.resize(el.clientWidth, el.clientHeight, aside);
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    fit();
    return () => watch.disconnect();
  }, [aside, begun]);
  useEffect(() => {
    if (!streets || !start || !scene.current) return;
    cancelAnimationFrame(walking.current);
    Object.assign(eye.current, { at: placeOf(streets, start.spot), first: start.heading, heading: start.heading, pitch: start.pitch });
    scene.current.stand(eye.current.at);
    scene.current.look(start.heading, start.pitch);
  }, [streets, start, begun]);
  useEffect(() => { scene.current?.setDesign(massing, site?.ring ?? plotRing, replaced); }, [massing, site, plotRing, replaced, begun]);
  useEffect(() => {
    scene.current?.setSun(sun ? sunAt(sun.season, sun.hour) : null, sun ? lateness(sun.hour) : 0, eye.current.first + 40);
  }, [sun, start, begun]);

  const walkTo = (to: Spot) => {
    if (!streets) return;
    cancelAnimationFrame(walking.current);
    setMoved(true);
    const [from, end] = [eye.current.at, placeOf(streets, to)];
    setWalked({ on: streets, spot: to });
    const far = Math.hypot(end[0] - from[0], end[1] - from[1]);
    const ms = calm() ? 0 : Math.min(1400, WALK_MS + far * 9);
    const began = performance.now();
    const step = (now: number) => {
      const t = ms ? Math.min(1, (now - began) / ms) : 1;
      const k = glide(t);
      eye.current.at = [from[0] + (end[0] - from[0]) * k, from[1] + (end[1] - from[1]) * k];
      scene.current?.stand(eye.current.at);
      if (t < 1) walking.current = requestAnimationFrame(step);
    };
    step(began);
  };
  const ways = useMemo(() => (streets && spot ? exits(streets, spot) : []), [streets, spot]);
  const ahead = (from: number) => ways.map((e) => ({ e, off: Math.abs(turnBetween(view.heading + from, e.heading)) })).sort((a, b) => a.off - b.off)[0];
  const step = (from: number) => { const next = ahead(from); if (next && next.off < 80) walkTo(next.e.to); };

  // ---- Looking round, and pressing on the road ----
  const live = useRef({ walkTo, turnTo, streets, step });
  useEffect(() => { live.current = { walkTo, turnTo, streets, step }; });
  useEffect(() => {
    const el = host.current!;
    const stop = new AbortController();
    const { signal } = stop;
    const fingers = new Map<number, { x: number; y: number }>();
    let [far, apart] = [0, 0];
    const zoom = (by: number) => { eye.current.fov = Math.max(NARROW, Math.min(WIDE, eye.current.fov * by)); scene.current?.setZoom(eye.current.fov); };
    const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 1) far = 0; else apart = spread();
    }, { signal });
    el.addEventListener('pointermove', (e) => {
      const last = fingers.get(e.pointerId);
      if (!last) return;
      const [dx, dy] = [e.clientX - last.x, e.clientY - last.y];
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      far += Math.hypot(dx, dy);
      if (fingers.size === 2) { const now = spread(); if (apart) zoom(apart / now); apart = now; return; }
      const slow = eye.current.fov / USUAL;
      live.current.turnTo(eye.current.heading - dx * DRAG_DEG * slow, eye.current.pitch + dy * DRAG_DEG * slow);
      if (far > 6) setMoved(true);
    }, { signal });
    const up = (e: PointerEvent) => {
      const single = fingers.size === 1;
      fingers.delete(e.pointerId);
      apart = 0;
      const { streets: s } = live.current;
      if (!single || far > 6 || e.type === 'pointercancel' || !s || !scene.current) return;
      // Where on the ground was that?
      const box = el.getBoundingClientRect();
      const { camera } = scene.current;
      const p = camera.position.clone().set(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2, 0.5).unproject(camera).sub(camera.position);
      if (p.z >= -0.01) return;
      const t = camera.position.z / -p.z;
      const at: Vec2 = [camera.position.x + p.x * t, camera.position.y + p.y * t];
      if (Math.hypot(at[0] - eye.current.at[0], at[1] - eye.current.at[1]) > 160 || !sees(parts.blocks, [...eye.current.at, EYE_M], [...at, 0.1])) return;
      const to = nearest(s, at, 14);
      if (to) live.current.walkTo(to);
    };
    el.addEventListener('pointerup', up, { signal });
    el.addEventListener('pointercancel', up, { signal });
    el.addEventListener('wheel', (e) => {
      e.preventDefault(); // two fingers turn, as they do on the map. A mouse wheel or a pinch zooms
      if (e.ctrlKey || isMouseWheel(e)) return zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? 0.01 : 0.003)));
      live.current.turnTo(eye.current.heading + e.deltaX * DRAG_DEG, eye.current.pitch - e.deltaY * DRAG_DEG);
    }, { passive: false, signal });
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement || (e.target instanceof Element && e.target.closest('.panel'))) return; // the tabs use arrow keys too
      const { heading, pitch } = eye.current;
      if (e.key === 'ArrowUp') live.current.step(0);
      else if (e.key === 'ArrowDown') live.current.step(180);
      else if (e.key === 'ArrowLeft') live.current.turnTo(heading - 12, pitch);
      else if (e.key === 'ArrowRight') live.current.turnTo(heading + 12, pitch);
      else return;
      e.preventDefault();
    }, { signal });
    return () => stop.abort();
  }, [parts]);

  const here = streets && spot ? placeOf(streets, spot) : null;
  const away = here && middle ? Math.hypot(here[0] - middle[0], here[1] - middle[1]) : 0;
  const home = here && middle ? towards(here, middle) : null;
  const lost = home && Math.abs(turnBetween(view.heading, home.heading)) > 42;
  const quiet = useStore((s) => s.calm);
  const [name, count] = [streets && spot ? nameOf(streets, spot) : null, new Set(ways.map((w) => w.name)).size];
  return (
    <section className="street" aria-label="Street view" data-photo={!!photo} data-drawn={drawn}>
      <div ref={host} className="eye" tabIndex={0} role="img" aria-label="The street. Drag to look round, use the arrow keys to walk and turn." />
      <div className="streettop">
        <div className="switch" role="group" aria-label="What to look at">
          <button type="button" aria-pressed={!!photo} disabled={!here} onClick={() => here && setPhoto((p) => p ?? photoFrame(toLngLat(frame, here), view.heading, view.pitch, KEY))}>Today, real photo</button>
          <button type="button" aria-pressed={!photo} onClick={() => setPhoto(null)}>Your building</button>
        </div>
      </div>
      {photo && here && (
        <figure className="photo">
          <iframe src={photo} title="Google Street View: the real street today" allow="fullscreen; accelerometer; gyroscope" referrerPolicy="no-referrer-when-downgrade" />
          <figcaption>No photo here? Walk to a bigger street first, or <a href={photoLink(toLngLat(frame, here), view.heading, view.pitch)} target="_blank" rel="noreferrer">open Google Maps</a>.</figcaption>
        </figure>
      )}
      {!photo && <>
      <StreetCompass heading={view.heading} faceNorth={() => turnTo(0, view.pitch)} />
      <div className="walk" aria-label="Walk" role="group">
        {ways.map((e) => {
          const a = (turnBetween(view.heading, e.heading) * Math.PI) / 180;
          return (
            <button
              key={`${e.to.a}-${e.to.b}`} type="button" aria-label={`Walk ${Math.cos(a) > 0.5 ? 'forward' : Math.cos(a) < -0.5 ? 'back' : Math.sin(a) > 0 ? 'right' : 'left'}${e.name && count > 1 ? `, ${e.name}` : ''}`}
              style={{ transform: `translate(${Math.sin(a) * 62}px, ${-Math.cos(a) * 26}px) scaleY(0.62) rotate(${a}rad)`, zIndex: Math.cos(a) > 0 ? 1 : 2 }} onClick={() => walkTo(e.to)}
            ><svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true"><path d="m4 16 8-9 8 9" /></svg></button>
          );
        })}
      </div>
      <p className="streetname">
        {name ?? 'Small lane'}<span>{Math.round(away)} m from your building</span>
        {lost && <button type="button" onClick={() => home && turnTo(home.heading, home.pitch)}>Look at it</button>}
        {quiet && <button type="button" className="c-out" onClick={() => look('3d')}>Back to 3D</button>}
      </p>
      {drawn && !moved && <p className="hint" role="status">Drag to look around. Tap an arrow or the road to walk.</p>}
      </>}
    </section>
  );
}
