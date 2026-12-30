import { sizeOf, taken, uiScale } from '../state/layout.ts';
import { Map as MapLibreMap, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl';
import type { GeoJSONSource, MapMouseEvent } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { addSwipe } from './gestures.ts';
import { intersect, regionArea, subtract } from '../geom/boolean.ts';
import { MAPPED_AREA } from '../geom/plot.ts';
import { compassControl } from './compass.ts';
import { projectPoint } from './matrix.ts';
import { limitTags, pinsOf, spread, tagsOf } from './tags.ts';
import type { Tag } from './tags.ts';
import { toLngLat, toLocal } from '../geom/projection.ts';
import { signedArea } from '../geom/ring.ts';
import type { LngLat, Polygon, Region, Vec2 } from '../geom/types.ts';
import { NO_GO } from '../land/words.ts';
import { ringGap } from '../rules/measure.ts';
import type { EdgeKind, ProjectInput } from '../rules/types.ts';
import { splitEdge } from '../solve/input.ts';
import {
  look, openRoad, setDrawer, setShaping, setWord, startWith,
  addPoint, movePoint, outlined, snapped, ASOK_JUNCTION, backToLand, besides, browse, cancelPreview, closeFocus, dropCorner, envelopeMesh, finishDrawing, frame, inspect, land,
  loadContext, preview, pullCorner, redo, removeCorner, removeLastPoint, select, setBare, setHover, setMoving, setTip, latestDesign, showRule, spin, undo, useStore,
} from '../state/store.ts';
import type { Look, Outlined } from '../state/store.ts';
import { cityParts, createCity } from '../city/city.ts';
import type { CityParts, Placed } from '../city/city.ts';
import { drivenM, pavementM } from '../city/roads.ts';
import { loadBasemap } from './basemap.ts';
import { BUILDING_COLOURS, LAND_COLOURS, ZONE_COLOUR } from './colours.ts';
import { buildingPolygons } from './extrude.ts';
import { calm, glide, makeFollower } from './motion.ts';
import { emptyMassing } from './massing.ts';
import { emptyMark, ruleMark } from './ruleMark.ts';
import type { Massing } from './massing.ts';
import { clearBearing, fitView, hiddenM, metresPerPixel } from './fitView.ts';
import type { Block } from './fitView.ts';
import { Color } from 'three';
import { plantTrees } from './trees.ts';
import { createPlotObjects, SHOULDER } from './plotObjects.ts';
import type { Stroke } from './plotObjects.ts';
import { setCamera } from './picture.ts';
import { keepSmooth } from './sharpness.ts';
import { loadSiteData } from './siteData.ts';
import type { SiteData } from './siteData.ts';
import { shadeOf, sunAt, lateness } from './sun.ts';
import type { Design } from '../design/index.ts';
import { addUp, bahtRange, buildRange, pricesFor } from '../money/money.ts';
import { landSplit } from '../ui/plainText.ts';
import { sunLost } from './sunHours.ts';
import type { Neighbour } from './sunHours.ts';
import { SUN_ROWS } from '../ui/sunRows.ts';
import type { Solid } from './sun.ts';
import { ThreeLayer } from './ThreeLayer.ts';

setWorkerUrl(workerUrl);

export const EDGE_COLOURS = { road: '#c2410c', openings: '#0f766e', blank: '#52525b' } as const;
export const edgeType = (data: EdgeKind) => (data.kind === 'road' ? 'road' : data.wall);

/** The same while the city is pale, where only the plot has colours. */
const PALE_GROUND = { greens: '#e2e8d8', kerbs: '#ebe8e1', tarmac: '#dcd8cf' };
const GROUND = { green: '#cfd9bd', wood: '#bfcdaa', pitch: '#c5d3bd', kerb: '#e3dfd6', tar: '#bdbbb7' };
const LIGHT = { anchor: 'map', position: [1.2, 211, 35] as [number, number, number], intensity: 0.12 } as const; // from where the building is lit
/** Where a place on the ground is in the window now, for whatever has to point at it. */
export const onScreen: { of: ((p: LngLat) => Vec2) | null } = { of: null };
const ARRIVE_MS = 1100; // the camera's way to a new plot
const DRAW_COLOUR = '#1d4ed8';
const CLOSE_PX = 14;
const SNAP_PX = 10;
const DRAW_ZOOM = 17.2;
const LABEL_PX = 26;
const NUDGE_M = 0.5;
const SHORT_M = 9; // shorter sides get no label or + of their own
const ARROWS: Record<string, Vec2> = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };

/** Thin slanted lines that join up when repeated. */
function hatch(colour: string): ImageData {
  const size = 16;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [size, size];
  const c = canvas.getContext('2d')!;
  [c.strokeStyle, c.lineWidth] = [colour, 2];
  for (const x of [-size, 0, size]) {
    c.moveTo(x - 2, size + 2);
    c.lineTo(x + size + 2, -2);
  }
  c.stroke();
  return c.getImageData(0, 0, size, size);
}

/** What the street view is built from. */
export interface Around { parts: CityParts; data: SiteData }

/** How long the last drag frames took, for the performance check. */
export const frameTimes: number[] = [];

/** Runs `draw` once per display frame with only the newest value, so slow frames never queue. */
function latestPerFrame<T>(draw: (value: T) => void) {
  let waiting: { value: T } | null = null;
  let id = 0;
  return {
    push(value: T) {
      waiting = { value };
      id ||= requestAnimationFrame(() => {
        id = 0;
        const next = waiting;
        waiting = null;
        if (next) draw(next.value);
      });
    },
    cancel() {
      cancelAnimationFrame(id);
      id = 0;
      waiting = null;
    },
  };
}

export async function createPlotMap(container: HTMLElement, signal: AbortSignal): Promise<{ online: boolean; scene: Around } | null> {
  const [{ style, online }, data] = await Promise.all([loadBasemap(), loadSiteData()]);
  if (signal.aborted) return null;

  const map = new MapLibreMap({
    container, style, center: [...ASOK_JUNCTION], zoom: 15.4, pitch: 0, maxPitch: 80, doubleClickZoom: false,
    canvasContextAttributes: { antialias: false }, // see sharpness.ts for how edges get smooth
    attributionControl: online ? {} : { customAttribution: '© OpenStreetMap contributors' },
  });
  signal.addEventListener('abort', () => map.remove(), { once: true });
  map.addControl(new NavigationControl({ showCompass: false }), 'bottom-right');
  map.addControl(compassControl(calm), 'bottom-right');
  await map.once('load');
  if (signal.aborted) return null;

  const objects = createPlotObjects();
  const layer = new ThreeLayer('plot', frame.localToMercator);
  layer.scene.add(objects.group);
  const beforeId = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
  map.addSource('stations', { type: 'geojson', data: data.stations });
  map.addSource('land', { type: 'geojson', data: data.land, promoteId: 'id' });
  const on = (state: string) => ['boolean', ['feature-state', state], false] as ['boolean', ...unknown[]];
  const lineOpacity = (taken: number) => ['case', on('mine'), 0, on('hover'), 1, on('focus'), 1, on('beside'), 0.9, on('dim'), 0.3, ['match', ['get', 'kind'], 'taken', taken, 'protected', 0.45, 0.9]] as never;
  map.addLayer({
    id: 'land', type: 'fill', source: 'land',
    paint: {
      'fill-antialias': false, // land-line draws the edge
      'fill-color': ['case', on('beside'), LAND_COLOURS.beside, ['match', ['get', 'kind'], 'empty', LAND_COLOURS.empty, 'protected', LAND_COLOURS.protected, '#6b7280']],
      'fill-opacity': ['case', on('mine'), 0, on('hover'), 0.6, on('focus'), 0.6, on('beside'), 0.35, on('dim'), 0.2, ['match', ['get', 'kind'], 'empty', 0.7, 'protected', 0.12, 0]],
    } as never,
  }, beforeId);
  map.addLayer({
    id: 'land-line', type: 'line', source: 'land',
    paint: {
      'line-color': ['case', on('beside'), LAND_COLOURS.beside, ['match', ['get', 'kind'], 'empty', LAND_COLOURS.empty, 'protected', LAND_COLOURS.protected, '#6b7280']],
      'line-width': ['case', on('hover'), 3, on('focus'), 3, 1.5],
      'line-opacity': lineOpacity(0),
    } as never,
  }, beforeId);
  map.addImage('hatch', hatch(LAND_COLOURS.protected), { pixelRatio: 2 }); // the usual sign for keep out
  map.addLayer({
    id: 'land-hatch', type: 'fill', source: 'land', filter: ['==', ['get', 'kind'], 'protected'],
    paint: { 'fill-pattern': 'hatch', 'fill-opacity': 0.42 },
  }, 'land-line');
  map.addSource('outline', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }); // the plot while it is drawn
  map.addLayer({ id: 'outline-yours', type: 'fill', source: 'outline', filter: ['==', ['get', 'part'], 'yours'], paint: { 'fill-color': LAND_COLOURS.mine, 'fill-opacity': 0.26 } }, beforeId);
  map.addLayer({ id: 'outline-lost', type: 'fill', source: 'outline', filter: ['==', ['get', 'part'], 'lost'], paint: { 'fill-pattern': 'hatch', 'fill-opacity': 0.9 } }, beforeId);
  map.addSource('zones', { type: 'geojson', data: data.zones });
  map.addLayer({
    id: 'zone-edge', type: 'line', source: 'zones', filter: ['==', ['get', 'zone'], 'P5'],
    paint: { 'line-color': ZONE_COLOUR, 'line-width': 2.5, 'line-dasharray': [3, 2] },
  }, beforeId);
  map.addSource('context', { type: 'geojson', data: data.buildings });
  map.addLayer({
    id: 'context-flat', type: 'fill', source: 'context',
    paint: { 'fill-color': BUILDING_COLOURS.flat },
  }, 'land'); // for the view from above, where walls cannot be seen
  map.addLayer({
    id: 'platforms', type: 'fill', source: 'stations', filter: ['==', ['get', 'kind'], 'platform'],
    paint: { 'fill-color': BUILDING_COLOURS.platform },
  }, beforeId);
  map.addLayer({
    id: 'context', type: 'fill-extrusion', source: 'context',
    paint: {
      'fill-extrusion-color': ['match', ['get', 'heightSource'], 'default', BUILDING_COLOURS.guessed, BUILDING_COLOURS.known],
      'fill-extrusion-base': ['get', 'base'],
      'fill-extrusion-height': ['get', 'height'],
      'fill-extrusion-opacity': 0, // the city is drawn by the layer above. This one tells which building the pointer is on
    },
  });
  map.addLayer(layer);
  if (online) { // the plain background has no letters to write with
    const short = Object.entries(NO_GO).flatMap(([why, text]) => [why, `Off limits: ${text.replace(/^an? /, '')}`]);
    map.addLayer({
      id: 'land-names', type: 'symbol', source: 'land', filter: ['==', ['get', 'kind'], 'protected'], minzoom: 16.4, // the hatching says enough from further off
      
      layout: {
        'text-field': ['coalesce', ['get', 'name'], ['match', ['get', 'why'], ...short, 'Off limits']], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-max-width': 9,
      },
      paint: { 'text-color': '#8a3b33', 'text-halo-color': '#fff', 'text-halo-width': 1.5 },
    } as never);
  }
  map.on('webglcontextrestored', () => { // MapLibre rebuilds its own layers but drops custom ones
    const attach = () => {
      if (map.getLayer(layer.id)) return;
      map.addLayer(layer);
      orderLayers();
    };
    if (map.isStyleLoaded()) attach();
    else map.once('style.load', attach);
  });

  loadContext(data);
  // The loading screen stays until the land and the city show, but never for long.
  const landShows = () => { if (layer.ready && map.isSourceLoaded('land') && map.isSourceLoaded('streets')) shown(); };
  const shown = () => { map.off('render', landShows); useStore.setState({ drawn: true }); };
  map.on('render', landShows);
  setTimeout(shown, 5000);

  // ---- The streets, as wide as they are drawn everywhere else ----
  const metres = (value: number) => value / metresPerPixel(0); // a line this many pixels wide at zoom 0 is that many metres
  const streets = { ...data.roads, features: data.roads.features.filter((f) => !f.properties.elevated && !f.properties.tunnel).map((f) => ({
    ...f, properties: { ...f.properties, tar: metres(drivenM(f.properties)), kerb: metres(drivenM(f.properties) + 2 * pavementM(f.properties)) },
  })) };
  const wide = (of: string) => ['interpolate', ['exponential', 2], ['zoom'], 13, ['*', ['get', of], 2 ** 13], 22, ['*', ['get', of], 2 ** 22]];
  map.addSource('streets', { type: 'geojson', data: streets });
  map.addSource('scene', { type: 'geojson', data: data.scene });
  map.addLayer({
    id: 'greens', type: 'fill', source: 'scene', filter: ['==', ['geometry-type'], 'Polygon'],
    paint: { 'fill-color': ['match', ['get', 'kind'], 'pitch', GROUND.pitch, 'wood', GROUND.wood, GROUND.green] },
  } as never, 'context-flat');
  for (const [id, of, colour] of [['kerbs', 'kerb', GROUND.kerb], ['tarmac', 'tar', GROUND.tar]] as const) {
    map.addLayer({ id, type: 'line', source: 'streets', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': colour, 'line-width': wide(of) } } as never, 'context-flat');
  }

  map.addSource('near', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'near', type: 'line', source: 'near', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#7d9ceb', 'line-width': 7 } }, 'context-flat');

  // ---- The sky, seen when looking up from the street ----
  let skyFor = -1;
  const paintSky = (late: number) => {
    if (late === skyFor) return;
    skyFor = late;
    const mix = (day: string, dusk: string) => `#${new Color(day).lerp(new Color(dusk), late).getHexString()}`;
    const far = mix('#f3f1ec', '#ffc49c');
    container.style.background = far; // shows between the end of the ground and the start of the sky
    map.setLight({ ...LIGHT, color: mix('#ffffff', '#ffc7a1'), intensity: LIGHT.intensity + 0.16 * late });
    map.setSky({
      'sky-color': mix('#dfe4e6', '#5a6fc4'), 'horizon-color': far, 'fog-color': far,
      'sky-horizon-blend': 0.9, 'horizon-fog-blend': 0.9, 'fog-ground-blend': 0.92, 'atmosphere-blend': 0,
    });
  };
  paintSky(0);

  // ---- The garden fills with trees ----
  let [treeId, treeAt] = [0, 0];
  const treeStep = (now: number) => {
    treeId = 0;
    const more = objects.trees.grow(Math.min(0.1, (now - treeAt) / 1000));
    treeAt = now;
    layer.shadowsChanged();
    smooth?.busy();
    map.triggerRepaint();
    if (more) treeId = requestAnimationFrame(treeStep);
  };
  const plant = (garden: Region) => {
    objects.trees.set(plantTrees(garden), calm());
    if (treeId) return;
    treeAt = performance.now();
    treeId = requestAnimationFrame(treeStep);
  };
  signal.addEventListener('abort', () => cancelAnimationFrame(treeId), { once: true });

  // ---- The building grows into place ----
  let topM = 0; // of the building on the map
  let smooth: ReturnType<typeof keepSmooth> | null = null;
  const height = makeFollower((at) => {
    const share = topM ? at / topM : 1;
    objects.setGrown(share, Math.max(0, 1 - 1.5 * Math.abs(1 - share)));
    layer.shadowsChanged();
    smooth?.busy();
    map.triggerRepaint();
  });
  let arriving = 0;
  const pace = () => (useStore.getState().cinema ? 1.9 : 1); // the demo takes its time
  signal.addEventListener('abort', () => { height.stop(); clearTimeout(arriving); }, { once: true });
  /** The first building on a plot rises as the camera gets there, and every later one starts at the height on the screen. */
  const grow = (mesh: Massing | null, byHand: boolean) => {
    const first = topM === 0;
    topM = 0;
    for (let i = 2; mesh && i < mesh.positions.length; i += 3) topM = Math.max(topM, mesh.positions[i]);
    clearTimeout(arriving);
    if (first && topM && !byHand && !calm()) {
      objects.setGrown(0, 0);
      arriving = window.setTimeout(() => height.follow(topM, false), ARRIVE_MS * 0.55 * pace());
    } else if (topM) height.follow(topM, byHand);
    else height.reset();
  };

  // ---- Buildings on the plot are hidden once an edit is finished ----
  const mapped = data.buildings.features.map((f) => ({ id: f.properties.id, type: f.properties.type, baseM: f.properties.base, heightM: f.properties.height, polygons: buildingPolygons(frame, f) }));
  const bounds = (ring: readonly Vec2[]) => {
    const [xs, ys] = [ring.map((p) => p[0]), ring.map((p) => p[1])];
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  const boxes = mapped.map((m) => m.polygons.map((p: Polygon) => bounds(p.outer)));
  const centres = new Map(mapped.map((m) => {
    const ring = m.polygons.reduce((a, b) => (signedArea(b.outer) > signedArea(a.outer) ? b : a)).outer;
    const c: Vec2 = [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
    return [m.id, land.at(c) || !ring.length ? c : ring[0]] as const;
  }));
  const parts: CityParts = cityParts(frame, data, mapped.map((m, i): Placed => ({
    ...m, at: centres.get(m.id)!, box: [0, 1, 2, 3].map((k) => boxes[i].reduce((s, b) => (k < 2 ? Math.min(s, b[k]) : Math.max(s, b[k])), boxes[i][0][k])) as unknown as Placed['box'],
  })));
  const city = createCity(parts, objects.evening);
  layer.scene.add(city.group);
  let hidden = '';
  const hideBuildings = () => {
    const { solution } = useStore.getState();
    let ids: string[] = [];
    if (solution?.ok) {
      const { ring } = solution.site;
      const [x0, y0, x1, y1] = bounds(ring);
      ids = mapped.filter((m, i) => m.polygons.some((p, k) => {
        const b = boxes[i][k];
        return b[0] <= x1 && b[2] >= x0 && b[1] <= y1 && b[3] >= y0 && ringGap(ring, p.outer) === 0;
      })).map((m) => m.id);
    } else if (useStore.getState().input) return; // a plot with a problem keeps what it had
    if (ids.join() === hidden) return;
    hidden = ids.join();
    map.setFilter('context', ids.length ? ['!', ['in', ['get', 'id'], ['literal', ids]]] : null);
    useStore.setState({ replaced: ids });
  };

  // ---- Handles and labels: page elements over the map, reused by position ----
  let dragging: number | null = null;
  const button = (className: string) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = className;
    return el;
  };
  const drag = latestPerFrame<{ base: ProjectInput; vertex: number; to: LngLat }>(({ base, vertex, to }) => {
    const start = performance.now();
    const pulled = pullCorner(base, vertex, to);
    preview(pulled.input, pulled.tip);
    frameTimes.push(performance.now() - start);
    if (frameTimes.length > 5000) frameTimes.shift();
  });
  /** Moves one vertex with a marker. `begin` gives the project and vertex to move, or null to refuse. */
  const makeDraggable = (marker: Marker, begin: () => { base: ProjectInput; vertex: number } | null) => {
    let active: { base: ProjectInput; vertex: number } | null = null;
    const here = (): LngLat => marker.getLngLat().toArray();
    marker.on('dragstart', () => {
      active = begin();
      dragging = active && active.vertex;
    });
    marker.on('drag', () => {
      if (active) drag.push({ ...active, to: here() });
    });
    marker.on('dragend', () => {
      const done = active;
      active = null;
      dragging = null;
      drag.cancel();
      if (done) dropCorner(done.base, done.vertex, here());
      else sync();
    });
  };

  interface Pin { marker: Marker; el: HTMLButtonElement }
  const corners: Pin[] = [];
  const middles: Pin[] = [];
  const labels: Pin[] = [];
  const makeCorner = (i: number): Pin => {
    const el = button('corner');
    const marker = new Marker({ element: el, draggable: true });
    makeDraggable(marker, () => {
      const { input } = useStore.getState();
      return input && { base: input, vertex: i };
    });
    el.addEventListener('keydown', (e) => {
      const { input } = useStore.getState();
      if (!input) return;
      if (e.key === 'Delete' || e.key === 'Backspace') removeCorner(i);
      else if (ARROWS[e.key]) {
        const [x, y] = toLocal(frame, input.edges[i].a);
        const [dx, dy] = ARROWS[e.key];
        dropCorner(input, i, toLngLat(frame, [x + dx * NUDGE_M, y + dy * NUDGE_M]));
      } else return;
      e.preventDefault();
      e.stopPropagation(); // the map would pan on arrow keys
    });
    el.addEventListener('dblclick', () => {
      const { input } = useStore.getState();
      if (input) removeCorner(i);
    });
    return { marker, el };
  };
  const makeMiddle = (i: number): Pin => {
    const el = button('middle');
    el.tabIndex = -1;
    const marker = new Marker({ element: el, draggable: true });
    makeDraggable(marker, () => {
      const { input } = useStore.getState();
      if (!input) return null;
      // Not where the marker is: by now it has moved, and may already be outside the land.
      const { a, b } = input.edges[i];
      const split = splitEdge(input, i, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
      return split !== input ? { base: split, vertex: i + 1 } : null;
    });
    return { marker, el };
  };
  const makeLabel = (i: number): Pin => {
    const el = button('edge-label');
    el.addEventListener('click', () => select(useStore.getState().input?.edges[i]?.id ?? null));
    return { marker: new Marker({ element: el }), el };
  };
  const resize = (pins: Pin[], count: number, make: (i: number) => Pin) => {
    while (pins.length > count) pins.pop()!.marker.remove();
    while (pins.length < count) {
      const pin = make(pins.length);
      pin.marker.setLngLat([...ASOK_JUNCTION]).addTo(map);
      pins.push(pin);
    }
  };

  let cursor: LngLat | null = null;
  const dots: Marker[] = [];
  const lengths: Marker[] = []; // on the sides drawn so far
  const hand = document.createElement('div'); // what the next click does, beside the pointer
  hand.className = 'hand';
  hand.append(document.createElement('span'));
  const handMarker = new Marker({ element: hand });
  const put = (text: string) => { if (hand.firstElementChild!.textContent !== text) hand.firstElementChild!.textContent = text; };
  const apart = (a: LngLat, b: LngLat) => { const [p, q] = [toLocal(frame, a), toLocal(frame, b)]; return Math.hypot(q[0] - p[0], q[1] - p[1]); };
  /** Borders pull a corner towards them, so a drawing follows the real land without a steady hand. */
  const pullTo = (p: LngLat): LngLat => {
    const on = snapped(toLocal(frame, p), SNAP_PX * metresPerPixel(map.getZoom()));
    return on ? [...toLngLat(frame, on)] : p;
  };
  const outline = (points: readonly LngLat[]) => {
    const now: Outlined | null = outlined(points);
    const feature = (part: string, { outer, holes }: Polygon) => ({
      type: 'Feature' as const, properties: { part },
      geometry: { type: 'Polygon' as const, coordinates: [outer, ...holes].map((r) => [...r, r[0]].map((p) => [...toLngLat(frame, p)])) },
    });
    const whole = now && { outer: now.ring, holes: [] };
    const lost = !now || !whole ? [] : !now.keep ? [whole] : now.lostM2 ? subtract([whole], [{ outer: now.keep, holes: [] }]) : [];
    (map.getSource('outline') as GeoJSONSource).setData({ type: 'FeatureCollection', features: [...(now?.keep ? [feature('yours', { outer: now.keep, holes: [] })] : []), ...lost.map((p) => feature('lost', p))] });
  };

  /** Keeps labels a fixed number of pixels outside their edge, whatever the camera angle. */
  const placeLabels = (project: ProjectInput) => {
    const flip = signedArea(project.edges.map((e) => toLocal(frame, e.a))) >= 0 ? 1 : -1;
    labels.forEach(({ marker }, i) => {
      const { a, b } = project.edges[i];
      const [p, q] = [toLocal(frame, a), toLocal(frame, b)];
      const middle: Vec2 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const outward: Vec2 = [middle[0] + (q[1] - p[1]) * 0.1 * flip, middle[1] - (q[0] - p[0]) * 0.1 * flip];
      const at = toLngLat(frame, middle);
      const from = map.project([...at]);
      const to = map.project([...toLngLat(frame, outward)]);
      const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
      marker.setLngLat([...at]);
      marker.setOffset([((to.x - from.x) / length) * LABEL_PX * 1.6, ((to.y - from.y) / length) * LABEL_PX]);
    });
  };

  const drawStrokes = () => {
    const { mode, points, input, draft, selected, shaping } = useStore.getState();
    let strokes: Stroke[] = [];
    if (mode === 'draw') {
      const line = [...points, ...(cursor && points.length ? [cursor] : [])].map((p) => toLocal(frame, p));
      strokes = line.slice(1).map((to, i) => ({ from: line[i], to, colour: DRAW_COLOUR, widthPx: 4 }));
      if (line.length >= 3) strokes.push({ from: line[line.length - 1], to: line[0], colour: '#9db0e0', widthPx: 2 });
      outline([...points, ...(cursor ? [cursor] : [])]);
    } else {
      strokes = ((draft ?? input)?.edges ?? []).map((e) => ({
        from: toLocal(frame, e.a), to: toLocal(frame, e.b),
        colour: shaping ? EDGE_COLOURS[edgeType(e.data)] : DRAW_COLOUR, widthPx: !shaping ? 3 : e.id === selected ? 9 : 5,
      }));
    }
    objects.setStrokes(strokes, metresPerPixel(map.getZoom()));
  };

  // ---- The rule being asked about, drawn on the building ----
  const ruleLabel = document.createElement('div');
  ruleLabel.className = 'rule-label';
  const ruleMarker = new Marker({ element: ruleLabel });
  let markedFor: readonly unknown[] = [];
  const markRule = () => {
    const { mode, rule, solution, designs, shown, massing } = useStore.getState();
    const on = mode === 'edit' && rule && solution?.ok && massing ? rule : null;
    if (on === markedFor[0] && massing === markedFor[1]) return;
    markedFor = [on, massing];
    const design = latestDesign() ?? designs[shown];
    const mark = on && solution?.ok && design?.ok ? ruleMark(on, solution.site, design.design, design.design.metrics) : emptyMark();
    objects.setMark(mark);
    if (mark.label) {
      ruleLabel.textContent = mark.label.text;
      ruleMarker.setLngLat([...toLngLat(frame, mark.label.at)]).addTo(map);
    } else ruleMarker.remove();
  };

  let moved: number | null = null; // the corner of a drawing under the hand
  const pulling = latestPerFrame<[number, LngLat]>(([i, to]) => movePoint(i, pullTo(to)));
  let shownMassing: Massing | null = null;
  /** Brings everything on the map in line with the store. */
  function sync(): void {
    const { mode, input, draft, solution, points, selected, massing, view } = useStore.getState();
    const editing = mode === 'edit' ? draft ?? input : null;
    const count = editing?.edges.length ?? 0;
    // While a middle handle is dragged its pin must survive, so the pins are only recounted afterwards.
    if (!draft) {
      resize(corners, count, makeCorner);
      resize(middles, count, makeMiddle);
      resize(labels, count, makeLabel);
    }
    if (editing && (!draft || labels.length === count)) {
      editing.edges.forEach((e, i) => {
        const [p, q] = [toLocal(frame, e.a), toLocal(frame, e.b)];
        const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (dragging !== i) corners[i].marker.setLngLat([...e.a]);
        corners[i].el.setAttribute('aria-label', `Corner ${i + 1}. Arrow keys move it, Delete removes it.`);
        middles[i].marker.setLngLat([(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2]);
        middles[i].el.setAttribute('aria-label', `Drag to add a corner on side ${i + 1}`);
        const type = edgeType(e.data);
        const { el } = labels[i];
        const number = document.createElement('b'); // only shown while the panel lists the sides
        number.textContent = `Side ${i + 1}: `;
        el.replaceChildren(number, `${Math.round(length)} m${type === 'road' ? ', road' : ''}`);
        el.dataset.type = type;
        el.hidden = length < SHORT_M;
        middles[i].el.hidden = length < SHORT_M;
        el.setAttribute('aria-pressed', String(e.id === selected));
      });
      placeLabels(editing);
    }
    while (dots.length > (mode === 'draw' ? points.length : 0)) dots.pop()!.remove();
    const sides = mode === 'draw' ? points.slice(1).map((b, i) => [points[i], b] as const) : [];
    while (lengths.length > sides.length) lengths.pop()!.remove();
    sides.forEach(([a, b], i) => {
      if (!lengths[i]) {
        const el = document.createElement('div');
        el.className = 'sidelength';
        lengths[i] = new Marker({ element: el }).setLngLat([...a]).addTo(map);
      }
      lengths[i].setLngLat([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]).getElement().textContent = `${Math.round(apart(a, b))} m`;
    });
    if (mode === 'draw') {
      points.forEach((p, i) => {
        if (!dots[i]) {
          const el = document.createElement('div');
          el.className = 'dot';
          el.title = 'Drag to move this corner';
          const dot = dots[i] = new Marker({ element: el, draggable: true }).setLngLat([...p]).addTo(map);
          dot.on('dragstart', () => { moved = i; cursor = null; handMarker.remove(); });
          dot.on('drag', () => pulling.push([i, dot.getLngLat().toArray()]));
          dot.on('dragend', () => { pulling.cancel(); moved = null; movePoint(i, pullTo(dot.getLngLat().toArray())); });
        } else if (moved !== i) dots[i].setLngLat([...p]);
      });
      dots[0]?.getElement().classList.toggle('closes', points.length >= 3);
    }
    objects.setPlot(mode === 'edit' && solution?.ok ? solution.site.ring : null);
    objects.group.visible = true;
    if (shownMassing !== (mode === 'edit' ? massing : null)) {
      shownMassing = mode === 'edit' ? massing : null;
      objects.setMassing(shownMassing ?? emptyMassing());
      grow(shownMassing, draft !== null);
      plant(shownMassing?.garden ?? []);
      layer.shadowsChanged();
    }
    objects.setEnvelope(mode === 'edit' && view.envelope ? envelopeMesh : { positions: [], normals: [], lines: [], topM: 0 });
    markRule();
    drawStrokes();
    map.triggerRepaint();
  }

  map.on('move', () => {
    const { mode, input, draft } = useStore.getState();
    const shown = draft ?? input;
    if (mode === 'edit' && shown && labels.length === shown.edges.length) placeLabels(shown);
  });
  const HANDLES_ZOOM = 16.3; // further out the dots would cover the land they belong to
  const onZoom = () => {
    container.classList.toggle('far', map.getZoom() < HANDLES_ZOOM);
    drawStrokes();
  };
  map.on('zoom', onZoom);
  onZoom();

  // ---- Drawing ----
  const drawing = () => useStore.getState().mode === 'draw';
  const near = (e: MapMouseEvent, p: LngLat) => {
    const at = map.project([...p]);
    return Math.hypot(at.x - e.point.x, at.y - e.point.y);
  };
  map.on('click', (e) => {
    if (!drawing()) {
      select(null);
      setWord(null);
      return inspect(pieceAt(e));
    }
    const { points } = useStore.getState();
    if (points.length >= 3 && near(e, points[0]) <= CLOSE_PX) return finishDrawing();
    const to = pullTo(e.lngLat.toArray());
    if (points.some((p) => near(e, p) <= CLOSE_PX || apart(p, to) < 0.5)) return; // a corner is there already, or it is the second half of a double click
    addPoint(to);
  });
  map.on('dblclick', () => {
    if (drawing()) finishDrawing();
  });
  const follow = latestPerFrame<MapMouseEvent>((e) => {
    const { points } = useStore.getState();
    if (moved !== null || !drawing()) return;
    const closes = points.length >= 3 && near(e, points[0]) <= CLOSE_PX;
    const at = closes ? points[0] : pullTo(e.lngLat.toArray());
    const held = !closes && points.some((p) => near(e, p) <= CLOSE_PX);
    cursor = closes || held ? null : at;
    put(closes ? 'Click to finish' : held ? 'Drag to move' : points.length ? `${Math.round(apart(points[points.length - 1], at))} m` : 'Click a corner of your land');
    handMarker.setLngLat([...at]).addTo(map);
    drawStrokes();
    map.triggerRepaint();
  });
  /** The piece under the pointer. A tall building stands for the land it is on, not the land drawn behind it. */
  const pieceAt = (e: MapMouseEvent): string | null => {
    const top = map.getLayoutProperty('context', 'visibility') === 'none' ? undefined
      : map.queryRenderedFeatures(e.point, { layers: ['context'] })[0];
    const from = top && centres.get(String(top.properties.id));
    return (from && land.at(from)?.id) ?? land.at(toLocal(frame, e.lngLat.toArray()))?.id ?? null;
  };
  const pointed = latestPerFrame<MapMouseEvent>((e) => {
    const id = pieceAt(e);
    setHover(id);
    map.getCanvas().style.cursor = id ? 'pointer' : '';
  });
  map.on('mousemove', (e) => {
    if (drawing()) return e.originalEvent.buttons ? undefined : follow.push(e);
    if (dragging !== null || e.originalEvent.buttons) return;
    pointed.push(e);
  });
  map.on('mouseout', () => {
    pointed.cancel();
    if (!drawing()) return setHover(null);
    follow.cancel();
    cursor = null;
    handMarker.remove();
    drawStrokes();
  });

  window.addEventListener('keydown', (e) => {
    const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
    if (typing || document.querySelector('dialog[open]')) return;
    const key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && (key === 'z' || key === 'y')) {
      e.preventDefault();
      if (drawing()) removeLastPoint();
      else if (key === 'y' || e.shiftKey) redo();
      else undo();
    } else if (drawing()) {
      if (e.key === 'Escape') { if (useStore.getState().points.length) removeLastPoint(); else browse(); }
      else if (e.key === 'Backspace') removeLastPoint();
      else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) finishDrawing();
    } else if (key === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (useStore.getState().mode === 'edit') setBare(!useStore.getState().bare);
    } else if (e.key === 'Escape') {
      const { draft, bare, focus, mode, rule, drawer, word, shaping, calm: quiet } = useStore.getState();
      if (draft) cancelPreview();
      else if (bare) setBare(false);
      else if (focus) closeFocus();
      else if (rule) showRule(null);
      else if (word) setWord(null);
      else if (drawer) setDrawer(null);
      else if (quiet && shaping) { setShaping(false); look('3d'); }
      else if (mode === 'browse') backToLand();
    }
  }, { signal });

  // ---- Follow the store ----
  let cityRound: { input: ProjectInput; hidden: string; blocks: (Block & { id: string })[]; radiusM: number } | null = null;
  /** The buildings around the plot, measured from its middle. */
  const roundPlot = (input: ProjectInput) => {
    if (cityRound?.input !== input || cityRound.hidden !== hidden) {
      const [x0, y0, x1, y1] = bounds(input.edges.map((e) => toLocal(frame, e.a)));
      const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
      const gone = new Set(hidden.split(','));
      const blocks = mapped.flatMap((m): (Block & { id: string })[] => {
        const [x, y] = centres.get(m.id)!;
        const at: Vec2 = [x - cx, y - cy];
        return gone.has(m.id) || Math.hypot(...at) > 260 ? [] : [{ id: m.id, at, heightM: m.heightM }];
      });
      cityRound = { input, hidden, blocks, radiusM: Math.hypot(x1 - x0, y1 - y0) / 2 };
    }
    return cityRound;
  };
  let touched = false; // somebody moved the map since the last ready-made view
  /** What lies over the map. The card of the demo does too, and the building has to stay clear of it. */
  const room = (w: number) => {
    const at = taken(useStore.getState(), w);
    const { cinema, mode, bare } = useStore.getState();
    if (!cinema || mode !== 'edit') return at;
    if (sizeOf(w) !== 'phone') return { ...at, bottom: at.bottom + 120 * uiScale() };
    if (cinema === 'high') return { ...at, top: at.top + 140 };
    return bare ? { ...at, bottom: at.bottom + 110 } : at; // it lies over the sheet
  };
  let arrivesAt = 0; // when the camera is where it was sent
  const middleOfFree = (): Vec2 => {
    const { clientWidth: w, clientHeight: h } = map.getContainer();
    const t = room(w);
    return [(t.left + w - t.right) / 2, (t.top + h - t.bottom) / 2];
  };
  let freeAt: Vec2 = [0, 0];
  /** After panels come or go: the same view in the new free space, or what they were looking at moved into its middle. */
  const makeRoom = () => {
    const { mode, camera } = useStore.getState();
    if (mode !== 'edit' || camera.look === 'street') return;
    const [was, now] = [freeAt, middleOfFree()];
    if (!touched) return frameCamera(camera.look, 420);
    freeAt = now;
    map.panBy([was[0] - now[0], was[1] - now[1]], { duration: 420, easing: glide });
  };
  /** Moves the camera for one of the ready-made views. */
  const frameCamera = (to: Look, usual = 700) => {
    if (to === 'street') return; // drawn by itself, over the map
    const duration = usual * pace();
    arrivesAt = performance.now() + duration;
    const { input, massing, mode } = useStore.getState();
    const { clientWidth: w, clientHeight: h } = map.getContainer();
    const wide = sizeOf(w) !== 'phone';
    const over = room(w);
    [touched, freeAt] = [false, middleOfFree()];
    if (to === 'area' || !input || mode !== 'edit') {
      const [west, south, east, north] = MAPPED_AREA;
      const [[x0, y0], [x1, y1]] = [toLocal(frame, [west, south]), toLocal(frame, [east, north])];
      const zoom = Math.log2(metresPerPixel(0) / Math.max((x1 - x0) / (w - over.left - over.right - 40), (y1 - y0) / (h - over.top - over.bottom - 20)));
      map.easeTo({
        center: [(west + east) / 2, (south + north) / 2], duration, easing: glide,
        ...(mode !== 'edit' ? { // looking for land: straight down, so no building hides an empty plot
          zoom: zoom + (wide ? 0 : 0.8), pitch: 0, bearing: 0 } : { zoom: zoom + (wide ? 0.8 : 1.2), pitch: 48, bearing: -12 }),
        padding: { left: over.left, right: over.right, top: over.top, bottom: over.bottom },
      });
      return;
    }
    const ring = input.edges.map((e) => toLocal(frame, e.a));
    const [x0, y0, x1, y1] = bounds(ring);
    const centre: Vec2 = [(x0 + x1) / 2, (y0 + y1) / 2];
    const around = (p: Vec2): Vec2 => [p[0] - centre[0], p[1] - centre[1]];
    let tallM = 10;
    for (let i = 2; massing && i < massing.positions.length; i += 3) tallM = Math.max(tallM, massing.positions[i]);
    const front = input.edges.find((e) => e.id === input.governingRoadEdge);
    let bearing = 0;
    if (front && to !== 'above') {
      const [p, q] = [toLocal(frame, front.a), toLocal(frame, front.b)];
      const flip = signedArea(ring) >= 0 ? 1 : -1;
      bearing = (Math.atan2(-(q[1] - p[1]) * flip, (q[0] - p[0]) * flip) * 180) / Math.PI;
    }
    if (to === '3d') {
      const { blocks, radiusM } = roundPlot(input);
      bearing = clearBearing(blocks, radiusM, bearing + 25);
    }
    const { blocks: beside, radiusM: reachM } = roundPlot(input);
    objects.setLight(bearing + [SHOULDER, -SHOULDER].sort((a, b) => hiddenM(beside, reachM, bearing + a, 52) - hiddenM(beside, reachM, bearing + b, 52))[0]);
    layer.shadowsChanged();
    const pitch = to === 'above' ? 0 : 55;
    const { zoom, padding } = fitView(ring.map(around), tallM, bearing, pitch, {
      width: w, height: h, left: over.left + (wide ? 56 : 24), right: over.right + (wide ? 92 : 40), top: over.top + (wide ? 60 : 44), bottom: over.bottom + 24,
    }, 19);
    map.easeTo({ center: [...toLngLat(frame, centre)], zoom, pitch, bearing, padding, duration, easing: glide });
  };
  /** Names of places lie on the ground, so everything that stands is drawn over them. */
  const orderLayers = () => map.moveLayer(layer.id);
  const IN_THE_WAY_M = 15;
  const EACH_M = 5;
  let stripesOpacity = 0.42;
  let faded = '';
  /** Buildings go see-through while they stand between the camera and the plot. */
  const fade = () => {
    const { mode, camera, input, view } = useStore.getState();
    const stripes = mode !== 'edit' ? 0.42 : 0.16;
    if (stripes !== stripesOpacity) map.setPaintProperty('land-hatch', 'fill-opacity', stripesOpacity = stripes);
    let inTheWay: string[] = [];
    if (mode === 'edit' && input && camera.look !== 'area' && view.context) {
      const { x, y } = map.project([...input.edges[0].a]);
      const { clientWidth: w, clientHeight: h } = map.getContainer();
      if (x >= 0 && y >= 0 && x <= w && y <= h) { // or they went to look at another place
        const { blocks, radiusM } = roundPlot(input);
        const [bearing, pitch] = [map.getBearing(), map.getPitch()];
        if (hiddenM(blocks, radiusM, bearing, pitch) > IN_THE_WAY_M) inTheWay = blocks.filter((b) => hiddenM([b], radiusM, bearing, pitch) > EACH_M).map((b) => b.id);
      }
    }
    const key = `${inTheWay.join()}|${hidden}|${mode}|${input ? 1 : 0}`;
    if (key === faded && cityAt === input) return;
    [faded, cityAt] = [key, input];
    dressCity(inTheWay);
  };
  let cityAt: ProjectInput | null = null;
  const dressCity = (inTheWay: string[]) => {
    const { mode, input, solution } = useStore.getState();
    let at: Vec2 | null = null;
    if (mode === 'edit' && input) {
      const [x0, y0, x1, y1] = bounds(input.edges.map((e) => toLocal(frame, e.a)));
      at = [(x0 + x1) / 2, (y0 + y1) / 2];
      objects.setMiddle(at);
    }
    city.set({ at, hidden: mode === 'edit' && hidden ? hidden.split(',') : [], faded: inTheWay, plot: mode === 'edit' && solution?.ok ? solution.site.ring : null });
    layer.shadowsChanged();
    map.triggerRepaint();
  };
  map.on('move', fade);
  map.on('movestart', () => setMoving(true));
  map.on('moveend', () => setMoving(false));
  smooth = keepSmooth(map, { fine: () => useStore.getState().mode === 'edit', signal });
  // ---- The street or building somebody looked up ----
  const nearLabel = document.createElement('div');
  nearLabel.className = 'near-label';
  const nearMarker = new Marker({ element: nearLabel, anchor: 'bottom', offset: [0, -6] });
  const markNear = () => {
    const { mode, near } = useStore.getState();
    const on = mode !== 'edit' ? near : null;
    (map.getSource('near') as GeoJSONSource).setData({
      type: 'Feature', properties: {},
      geometry: { type: 'MultiLineString', coordinates: (on?.lines ?? []).filter((l) => l.length > 1).map((l) => l.map((p) => [...toLngLat(frame, p)])) },
    });
    if (!on) return void nearMarker.remove();
    nearLabel.textContent = on.name;
    nearMarker.setLngLat([...toLngLat(frame, on.at)]).addTo(map);
  };
  const goNear = () => {
    const { near } = useStore.getState();
    if (!near) return;
    const { clientWidth: w, clientHeight: h } = map.getContainer();
    const side = Math.max(30, room(w).left);
    const [x0, y0, x1, y1] = bounds(near.lines.flat());
    const fits = Math.log2(metresPerPixel(0) / Math.max((x1 - x0) / (w - side - 90), (y1 - y0) / (h - 140), 0.01));
    map.easeTo({
      center: [...toLngLat(frame, [(x0 + x1) / 2, (y0 + y1) / 2])], zoom: Math.max(drawing() ? DRAW_ZOOM : 15.2, Math.min(17.6, fits)), pitch: 0, bearing: 0, duration: 900 * pace(), easing: glide,
      padding: { left: side, right: 20, top: 30, bottom: 30 },
    });
  };
  /** For drawing, the buildings lie down and every border shows, so nothing covers the land. */
  const flat = (on: boolean) => {
    city.group.visible = !on && useStore.getState().view.context;
    layer.shadowsChanged();
    map.setPaintProperty('land-line', 'line-opacity', lineOpacity(on ? 0.5 : 0));
  };
  const onMode = () => {
    const { mode } = useStore.getState();
    markNear();
    map.getCanvas().style.cursor = drawing() ? 'crosshair' : '';
    cursor = null;
    handMarker.remove();
    if (mode !== 'draw') outline([]);
    flat(mode === 'draw');
    if (mode === 'edit') frameCamera(useStore.getState().camera.look, ARRIVE_MS);
    else if (mode === 'browse') { if (useStore.getState().near) goNear(); else frameCamera('area', 900); }
    else map.easeTo({ pitch: 0, bearing: 0, duration: 700, easing: glide, ...(map.getZoom() < DRAW_ZOOM && { zoom: DRAW_ZOOM }) });
    fade();
  };

  // ---- Turning round the plot ----
  let [spinId, swayed] = [0, 0];
  const swayAt = (ms: number) => 13 * Math.min(1, ms / 5000) * Math.sin((ms / 27_000) * 2 * Math.PI);
  const spinStep = (last: number) => {
    spinId = requestAnimationFrame((now) => {
      if (!useStore.getState().spinning) return;
      const ms = Math.min(100, now - last);
      if (!useStore.getState().cinema) map.setBearing(map.getBearing() + ms * 0.014); // once round in about 25 seconds
      else if (now > arrivesAt) { // for the demo a slow sway to both sides, so it never turns behind a neighbour
        swayed += ms;
        map.setBearing(map.getBearing() + swayAt(swayed) - swayAt(swayed - ms));
      }
      spinStep(now);
    });
  };
  const startSpin = () => {
    if (!useStore.getState().cinema) {
      touched = true;
      if (map.getPitch() < 30) map.jumpTo({ pitch: 55 });
    }
    spinStep(performance.now());
  };
  for (const event of ['mousedown', 'touchstart', 'wheel'] as const) map.on(event, () => spin(false));

  // ---- Turning it by hand ----
  const knowsHow = () => { if (useStore.getState().fresh) useStore.setState({ fresh: false }); };
  addSwipe(map, {
    signal,
    active: () => { const { mode, camera } = useStore.getState(); return mode === 'edit' && camera.look !== 'area'; },
    onTurn: () => { touched = true; spin(false); knowsHow(); },
  });
  map.on('movestart', (e) => { if (e.originalEvent) { touched = true; knowsHow(); } }); // moved by a person, not by a view button

  // ---- Colour the pieces ----
  let marked: { id: string; state: string }[] = [];
  const markLand = () => {
    const { mode, input, focus, hover, shaping, marks } = useStore.getState();
    const held = new Set(marks.map((m) => m.id));
    const next = [
      ...(mode === 'browse' && marks.length ? land.list.filter((p) => p.kind === 'empty' && !held.has(p.id)).map((p) => ({ id: p.id, state: 'dim' })) : []),
      ...(mode === 'edit' && input ? [
        ...(input.pieces ?? []).map((id) => ({ id, state: 'mine' })),
        ...(shaping ? besides(input) : []).filter((p) => p.kind !== 'protected').map((p) => ({ id: p.id, state: 'beside' })),
      ] : []),
      ...(focus ? [{ id: focus, state: 'focus' }] : []), ...(hover ? [{ id: hover, state: 'hover' }] : []),
    ];
    const has = (list: typeof next, m: { id: string; state: string }) => list.some((x) => x.id === m.id && x.state === m.state);
    for (const m of marked) if (!has(next, m)) map.setFeatureState({ source: 'land', id: m.id }, { [m.state]: false });
    for (const m of next) if (!has(marked, m)) map.setFeatureState({ source: 'land', id: m.id }, { [m.state]: true });
    marked = next;
  };

  // ---- The plots that hold what somebody looks for ----
  const plotMarks: Marker[] = [];
  const markPlots = () => {
    const { mode, marks } = useStore.getState();
    while (plotMarks.length) plotMarks.pop()!.remove();
    if (mode !== 'browse') return;
    for (const { id, text } of marks) {
      const piece = land.get(id);
      if (!piece) continue;
      const el = button('plot-mark');
      el.textContent = text;
      el.addEventListener('click', (e) => { e.stopPropagation(); setHover(null); startWith(id); });
      el.addEventListener('pointerenter', () => setHover(id));
      el.addEventListener('pointerleave', () => setHover(null));
      const { ring } = piece;
      const at: Vec2 = [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
      plotMarks.push(new Marker({ element: el, anchor: 'bottom', offset: [0, -12] }).setLngLat([...toLngLat(frame, at)]).addTo(map));
    }
  };

  // ---- A pale city, so the plot is the only thing in colour ----
  let dressed = '';
  const letters = map.getStyle().layers.filter((l) => l.type === 'symbol').map((l) => l.id);
  const dress = () => {
    const { view, mode, camera } = useStore.getState();
    const pale = !view.colour && !view.evening;
    const names = !pale || mode !== 'edit' || camera.look === 'area' || camera.look === 'above';
    const key = `${pale} ${names}`;
    if (key === dressed) return;
    dressed = key;
    city.pale.value = pale ? 1 : 0;
    map.setPaintProperty('greens', 'fill-color', pale ? PALE_GROUND.greens : ['match', ['get', 'kind'], 'pitch', GROUND.pitch, 'wood', GROUND.wood, GROUND.green]);
    map.setPaintProperty('kerbs', 'line-color', pale ? PALE_GROUND.kerbs : GROUND.kerb);
    map.setPaintProperty('tarmac', 'line-color', pale ? PALE_GROUND.tarmac : GROUND.tar);
    for (const id of letters) map.setLayoutProperty(id, 'visibility', names ? 'visible' : 'none');
    map.setLayoutProperty('zone-edge', 'visibility', pale ? 'none' : 'visible');
    map.triggerRepaint();
  };

  // ---- Sun and shade ----
  const solidsOf = ({ buildings }: Design): Solid[] => {
    const solids: Solid[] = [];
    for (const { floors, deckM, topM } of buildings) {
      for (const f of floors) {
        const last = solids.at(-1);
        if (last?.region === f.plate && last.z1 === f.z0) last.z1 = f.z0 + f.heightM;
        else solids.push({ region: f.plate, z0: f.z0, z1: f.z0 + f.heightM });
      }
      solids.at(-1)!.z1 += topM - deckM;
    }
    return solids;
  };
  const SHADE_REACH_M = 350; // city buildings further from the plot than this throw no shade here
  let cityShade: { key: string; region: Region } = { key: '', region: [] };
  const EVENING_H = 16.6; // low sun, for the picture only
  const drawShade = () => {
    const { mode, sun, input, draft, designs, shown, view } = useStore.getState();
    if (draft) return; // worked out again when the corner is let go
    const on = mode === 'edit' && sun && input;
    const direction = on ? sunAt(sun.season, sun.hour) : null;
    const late = on ? lateness(sun.hour) : mode === 'edit' && view.evening ? 1 : 0;
    objects.setSunlight(direction ?? (late ? sunAt('dec', EVENING_H) : null), late);
    layer.shadowsChanged();
    paintSky(late);
    const result = designs[shown];
    if (!direction || !input) {
      objects.setShade('city', []);
      objects.setShade('ours', []);
      return map.triggerRepaint();
    }
    const ring = input.edges.map((e) => toLocal(frame, e.a));
    const [x0, y0, x1, y1] = bounds(ring);
    const middle: Vec2 = [(x0 + x1) / 2, (y0 + y1) / 2];
    const key = [sun!.season, sun!.hour, view.context, hidden, ...middle.map(Math.round)].join();
    const gone = new Set(hidden.split(','));
    const standing = mapped.filter((m) => !gone.has(m.id));
    if (cityShade.key !== key) {
      const near = view.context ? standing.filter((m) => {
        const [x, y] = centres.get(m.id)!;
        return Math.hypot(x - middle[0], y - middle[1]) < SHADE_REACH_M;
      }) : [];
      cityShade = { key, region: shadeOf(near.map((m) => ({ region: m.polygons, z0: m.baseM, z1: m.heightM })), direction) };
      objects.setShade('city', cityShade.region);
    }
    let fresh: Region = [];
    let reached = 0;
    if (result?.ok) {
      const solids = solidsOf(result.design);
      const ours = shadeOf(solids, direction);
      fresh = subtract(ours, cityShade.region); // only what this building adds
      const boxOf = ours.map((p) => bounds(p.outer));
      const touched = new Set(standing.filter((m) => m.polygons.some((p) => {
        const b = bounds(p.outer);
        const close = ours.filter((_, i) => boxOf[i][0] <= b[2] && boxOf[i][2] >= b[0] && boxOf[i][1] <= b[3] && boxOf[i][3] >= b[1]);
        return close.length > 0 && regionArea(intersect([p], close)) > 5; // less than 5 m² is only a corner
      })).map((m) => m.id));
      reached = touched.size;
    }
    objects.setShade('ours', fresh);
    if (useStore.getState().shaded !== reached) useStore.setState({ shaded: reached });
    map.triggerRepaint();
  };
  const shadeSoon = latestPerFrame<null>(drawShade);

  // ---- The sun each neighbour loses, worked out once the design has settled ----
  const neighbours = data.buildings.features.map((f, i): Neighbour => ({
    id: mapped[i].id, region: mapped[i].polygons, z0: mapped[i].baseM, z1: mapped[i].heightM,
    name: f.properties.name, guessed: f.properties.heightSource === 'default', at: centres.get(mapped[i].id)!,
  }));
  const SETTLE_MS = 350;
  let counting = new AbortController();
  let countedFor: readonly unknown[] = [];
  const countSun = () => {
    const { mode, sun, input, draft, designs, shown } = useStore.getState();
    const result = designs[shown];
    const wanted = mode === 'edit' && sun && !draft && input && result?.ok ? [sun.season, result, hidden] : [];
    if (wanted.length === countedFor.length && wanted.every((w, i) => w === countedFor[i])) return;
    countedFor = wanted;
    counting.abort();
    if (useStore.getState().sunLost) useStore.setState({ sunLost: null });
    if (!wanted.length || !sun || !input || !result?.ok) return;
    const { signal: stop } = counting = new AbortController();
    const [x0, y0, x1, y1] = bounds(input.edges.map((e) => toLocal(frame, e.a)));
    setTimeout(() => {
      if (stop.aborted) return;
      void sunLost(neighbours, new Set(hidden.split(',')), solidsOf(result.design), [(x0 + x1) / 2, (y0 + y1) / 2], sun.season, stop)
        .then((list) => { if (!stop.aborted) useStore.setState({ sunLost: { season: sun.season, list } }); });
    }, SETTLE_MS);
  };
  const sunMarkers = Array.from({ length: SUN_ROWS }, (_, i) => {
    const el = document.createElement('div');
    el.className = 'sun-label';
    return { el, marker: new Marker({ element: el }), n: i + 1 };
  });
  const markSunLost = () => {
    const list = useStore.getState().sunLost?.list ?? [];
    for (const { el, marker, n } of sunMarkers) {
      const loss = list[n - 1];
      if (!loss) { marker.remove(); continue; }
      el.innerHTML = '';
      el.append(Object.assign(document.createElement('b'), { textContent: n }), ` −${(loss.now - loss.after).toFixed(1)} h`);
      marker.setLngLat([...toLngLat(frame, loss.at)]).addTo(map);
    }
  };

  // ---- Heights and floors, written beside the building ----
  const tagBox = document.createElement('div');
  tagBox.className = 'tags';
  tagBox.setAttribute('aria-hidden', 'true'); // the panel says the same
  map.getCanvasContainer().append(tagBox);
  const LIMIT_WIDE_PX = 140; // the longest of the labels on the left
  let tags: { tag: Tag; el: HTMLElement; line: HTMLElement; was: string }[] = [];
  const placeTags = () => {
    const m = layer.localToClip;
    if (!tags.length || !m) return;
    const { clientWidth: w, clientHeight: h } = map.getContainer();
    const at = tags.map(({ tag }) => {
      let best = { x: -Infinity, y: 0, left: Infinity, up: Infinity };
      for (const [px, py] of tag.at) {
        const [cx, cy, cz] = projectPoint(m, px, py, tag.z);
        const x = ((cx + 1) / 2) * w;
        if (cz >= 1) continue;
        if (x > best.x) best = { ...best, x, y: ((1 - cy) / 2) * h };
        best.left = Math.min(best.left, x);
        best.up = Math.min(best.up, ((1 - cy) / 2) * h);
      }
      return best;
    });
    const pinned = (kind: Tag['kind']) => kind === 'roof' || kind === 'garden' || kind === 'road';
    const own = tags.flatMap(({ tag }, i) => (tag.kind !== 'limit' && !pinned(tag.kind) && at[i].x > 0 ? [i] : []));
    const right = Math.max(...own.map((i) => at[i].x));
    const left = Math.min(...own.map((i) => at[i].left)) - 18; // the legal limit is written on the other side
    const put = new Map(spread(own.map((i) => ({ x: right, y: at[i].y }))).map((p, k) => [own[k], p]));
    const over = room(w); // the panels
    const phone = sizeOf(w) === 'phone'; // no room at the side, where the colours are listed: one label above the roof
    tags.forEach((t, i) => {
      if (pinned(t.tag.kind)) {
        let { x, y } = at[i];
        const half = t.el.offsetWidth / 2;
        const { round } = t.tag;
        if (round) { // beside the building, not across it
          const place = ([px, py]: Vec2, z: number) => { const [cx, cy, cz] = projectPoint(m, px, py, z); return { x: ((cx + 1) / 2) * w, y: ((1 - cy) / 2) * h, off: cz >= 1 }; };
          const wall = round.at.flatMap((p) => [place(p, 0), place(p, round.z)]);
          const [x0, x1, y0, y1] = [Math.min(...wall.map((q) => q.x)), Math.max(...wall.map((q) => q.x)), Math.min(...wall.map((q) => q.y)), Math.max(...wall.map((q) => q.y))];
          const free = t.tag.at.map((p) => place(p, 0)).find((q) => !q.off && q.x - half > over.left + 4 && q.x + half < w - over.right - 4 && q.y > over.top + 46 && q.y < h - over.bottom - 8 && (q.x + half < x0 || q.x - half > x1 || q.y - 48 > y1 || q.y < y0));
          [x, y] = free ? [free.x, free.y] : [-1e4, 0];
        }
        const seen = x - half > over.left + 4 && x + half < w - over.right - 4 && y > over.top + 46 && y < h - over.bottom - 8;
        const now = seen ? `translate(${Math.round(x)}px,${Math.round(y)}px) translate(-50%, calc(-100% - 16px))` : '';
        if (now === t.was) return;
        t.was = now;
        t.el.style.visibility = seen ? '' : 'hidden'; // still there, so its width is known
        if (seen) t.el.style.transform = now;
        return;
      }
      const p = phone ? { x: Math.min((at[i].left + at[i].x) / 2, w - 180), y: Math.max(76, at[i].up - 18) } /* below the buttons */ : put.get(i) ?? { x: Math.max(over.left + LIMIT_WIDE_PX, Math.min(left, at[i].x)), y: at[i].y };
      const seen = (!phone || t.tag.kind === 'top') && at[i].x > 0 && at[i].x < w && p.y > over.top + 12 && p.y < h && map.getPitch() > (t.tag.kind === 'limit' ? 20 : -1);
      const now = seen ? `translate(${Math.round(p.x)}px,${Math.round(p.y)}px)${phone ? ' translateX(-50%)' : ''}` : '';
      if (now === t.was) return;
      t.was = now;
      t.el.style.display = seen ? '' : 'none';
      t.el.style.transform = now;
      const behind = t.tag.kind === 'limit' && at[i].x > left + 60; // a line to it would run across the building
      t.line.style.width = `${behind || phone ? 0 : Math.max(0, Math.round(Math.abs(p.x - at[i].x) - 3))}px`;
    });
  };
  let tagsFor: readonly unknown[] = [];
  const writeTags = () => {
    const { mode, designs, shown, view, solution, draft, camera, rule, numbers, calm: quiet, drawer, word, input, prices, bare, sun, shaping, panels } = useStore.getState();
    // Beside the panels, the page that is open there decides what is written on the building.
    const seen = sizeOf(window.innerWidth) === 'wide' ? !panels.right : panels.tab === 'get' && !panels.down && !panels.left;
    const page = quiet ? drawer : seen && !bare ? panels.get : null;
    const result = designs[shown];
    const on = mode === 'edit' && view.sizes && !draft && camera.look !== 'area' && !rule && result?.ok && solution?.ok;
    const wanted = on ? [result, view.envelope, quiet, page, word, input, prices, bare, !sun, shaping] : [];
    if (wanted.length === tagsFor.length && wanted.every((v, i) => v === tagsFor[i])) return;
    tagsFor = wanted;
    const limits = () => (view.envelope && on ? limitTags((result.design.regime === 'high' && solution.high) || solution.low, numbers?.topM) : []);
    const pins = () => {
      if (!on || !input) return [];
      const tallM = Math.max(...result.design.buildings.map((b) => b.topM));
      const roof = word === 'budget' ? `${bahtRange(...buildRange(addUp(solution.site, result.design, pricesFor(solution.site, prices))))} to build` : `${Math.round(tallM)} m`;
      const all = pinsOf(result.design, input, frame, { roof, garden: word === 'garden' ? `${landSplit(result.design).garden}% garden` : null });
      return [...(bare || page === 'floors' || sun || shaping ? all.filter((p) => p.kind !== 'road') : all), ...(page === 'floors' ? tagsOf(result.design).filter((t) => t.kind === 'floors') : page === 'rules' ? limits() : [])];
    };
    const list = on ? pins() : [];
    tagBox.replaceChildren();
    tags = list.map((tag) => {
      const el = document.createElement(tag.kind === 'road' ? 'button' : 'div');
      if (tag.kind === 'road') { el.tabIndex = -1; el.title = 'Set the road width'; el.addEventListener('click', (e) => { e.stopPropagation(); if (useStore.getState().calm) setWord(useStore.getState().word === 'road' ? null : 'road'); else openRoad(); }); }
      const line = document.createElement('i');
      el.className = `tag-${tag.kind}`;
      el.append(line, Object.assign(document.createElement('b'), { textContent: tag.text }), tag.small ? ` ${tag.small}` : '', ...(tag.warn ? [Object.assign(document.createElement('em'), { textContent: tag.warn })] : []));
      tagBox.append(el);
      return { tag, el, line, was: ' ' };
    });
    placeTags();
  };
  map.on('render', placeTags);

  // ---- A picture for the report ----
  setCamera(() => new Promise((done) => {
    clearTimeout(arriving);
    if (topM) height.jump(topM); // never a half-grown building on paper
    while (objects.trees.grow(0.1)); // nor half-grown trees
    smooth?.finest();
    map.once('render', () => { // the picture only exists while the frame is being drawn
      const from = map.getCanvas();
      const { clientWidth: w } = map.getContainer();
      const scale = from.width / w;
      const over = room(w); // panels lie over these parts
      const left = over.left * scale;
      const to = document.createElement('canvas');
      [to.width, to.height] = [from.width - left - over.right * scale, from.height];
      const c = to.getContext('2d')!;
      c.fillStyle = container.style.background;
      c.fillRect(0, 0, to.width, to.height);
      c.drawImage(from, -left, 0);
      done(to.toDataURL('image/jpeg', 0.9));
    });
    map.triggerRepaint();
  }));

  const unsubscribe = useStore.subscribe((now, before) => {
    writeTags();
    // Only for things that keep changing under the hand. A hover, a press or a switch is one picture, and would blink.
    if (now.revision !== before.revision || (now.sun && before.sun && now.sun.hour !== before.sun.hour)) smooth?.busy();
    if (now.sun !== before.sun || now.view.evening !== before.view.evening || (now.view.evening && now.mode !== before.mode) || (now.sun && (now.designs !== before.designs || now.input !== before.input || now.draft !== before.draft
      || now.shown !== before.shown || now.mode !== before.mode || now.view !== before.view))) shadeSoon.push(null);
    if (now.input !== before.input) hideBuildings();
    if (now.sun !== before.sun || now.designs !== before.designs || now.shown !== before.shown || now.input !== before.input || now.draft !== before.draft || now.mode !== before.mode) countSun();
    if (now.sunLost !== before.sunLost) markSunLost();
    if (now.near !== before.near && now.mode === before.mode) { markNear(); if (now.near) goNear(); else if (now.mode === 'browse') frameCamera('area', 900); }
    if (now.view.context !== before.view.context) {
      map.setLayoutProperty('context', 'visibility', now.view.context ? 'visible' : 'none');
      city.group.visible = now.view.context && now.mode !== 'draw';
      layer.shadowsChanged();
    }
    if (now.view !== before.view || now.mode !== before.mode || now.camera !== before.camera) dress();
    if (now.marks !== before.marks || now.mode !== before.mode) markPlots();
    if (now.zoomed !== before.zoomed) { touched = true; map.zoomTo(map.getZoom() + now.zoomed.by, { duration: calm() ? 0 : 260 }); }
    if (now.input !== before.input || now.view !== before.view || now.solution !== before.solution) fade();
    if (now.mode !== before.mode) onMode();
    else if (now.camera !== before.camera) {
      if (now.camera.turn) touched = true;
      if (now.camera.turn) map.easeTo({ bearing: map.getBearing() + now.camera.turn, duration: 400 });
      else frameCamera(now.camera.look);
      fade();
    }
    if (now.mode === before.mode && (now.bare !== before.bare || now.panels.left !== before.panels.left || now.panels.right !== before.panels.right || !now.focus !== !before.focus || now.calm !== before.calm || !now.drawer !== !before.drawer)) makeRoom();
    if (now.spinning && !before.spinning) startSpin();
    if (!now.spinning && before.spinning) cancelAnimationFrame(spinId);
    if (now.input !== before.input || now.mode !== before.mode || now.focus !== before.focus || now.hover !== before.hover || now.shaping !== before.shaping || now.marks !== before.marks) markLand();
    if (now.mode === 'edit' && now.focus && now.focus !== before.focus) setTip(null);
    if (now.revision !== before.revision || now.mode !== before.mode || now.points !== before.points || now.selected !== before.selected || now.view !== before.view || now.shaping !== before.shaping || now.rule !== before.rule) sync();
  });
  signal.addEventListener('abort', () => {
    unsubscribe();
    drag.cancel();
    follow.cancel();
    pulling.cancel();
    pointed.cancel();
    shadeSoon.cancel();
    counting.abort();
    cancelAnimationFrame(spinId);
  }, { once: true });

  hideBuildings();
  dress();
  onMode();
  markLand();
  sync();
  writeTags();
  onScreen.of = (p) => { const { x, y } = map.project([...p]); return [x, y]; };
  signal.addEventListener('abort', () => { onScreen.of = null; }, { once: true });
  if (import.meta.env.DEV) Object.assign(window, { asok: { map, useStore, frameTimes, envelopeMesh, frame, land, layer, city } });
  return { online, scene: { parts, data } };
}
