import { Map as MapLibreMap, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import {
  AmbientLight, BoxGeometry, DirectionalLight, Mesh, MeshBasicMaterial, MeshLambertMaterial,
} from 'three';
import { makeFrame } from '../geom/projection.ts';
import type { Frame, LngLat, Vec2 } from '../geom/types.ts';
import { loadBasemap } from '../render/basemap.ts';
import { buildingPolygons, buildingsGeometry } from '../render/extrude.ts';
import { loadSiteData } from '../render/siteData.ts';
import type { BuildingFeature } from '../render/siteData.ts';
import { ThreeLayer } from '../render/ThreeLayer.ts';

setWorkerUrl(workerUrl);

export type ContextMode = 'fill-extrusion' | 'three' | 'none';

const ASOK_JUNCTION: LngLat = [100.5603, 13.737];
/** Las Colinas Condominium: a rectangular 44-storey tower about 200 m from the anchor. */
const TARGET_ID = 'way/329745923';

export interface FittedBox {
  centre: Vec2;
  width: number;
  depth: number;
  angle: number;
  height: number;
  corners: Vec2[];
  /** Largest gap between a box corner and the mapped corner, in metres. */
  residualM: number;
}

/** Fits a true rectangle to a four-cornered footprint. */
function fitBox(ring: readonly Vec2[], height: number): FittedBox {
  if (ring.length !== 4) throw new Error('The target footprint must have four corners');
  const side = (i: number) => {
    const [a, b] = [ring[i], ring[(i + 1) % 4]];
    return [b[0] - a[0], b[1] - a[1]] as const;
  };
  const [s0, s1, s2, s3] = [side(0), side(1), side(2), side(3)];
  const angle = Math.atan2(s0[1] - s2[1], s0[0] - s2[0]);
  const width = (Math.hypot(...s0) + Math.hypot(...s2)) / 2;
  const depth = (Math.hypot(...s1) + Math.hypot(...s3)) / 2;
  const centre: Vec2 = [0, 1].map((k) => ring.reduce((s, p) => s + p[k], 0) / 4) as [number, number];
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const corners = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([u, v]): Vec2 => {
    const [x, y] = [(u * width) / 2, (v * depth) / 2];
    return [centre[0] + c * x - s * y, centre[1] + s * x + c * y];
  });
  const residualM = Math.max(...corners.map((p, i) => Math.hypot(p[0] - ring[i][0], p[1] - ring[i][1])));
  return { centre, width, depth, angle, height, corners, residualM };
}

export interface SpikeScene {
  map: MapLibreMap;
  frame: Frame;
  layer: ThreeLayer;
  target: BuildingFeature;
  targetRing: readonly Vec2[];
  box: FittedBox;
  online: boolean;
  setContext(mode: ContextMode): void;
  setRotation(on: boolean): void;
  setBoxVisible(on: boolean): void;
  setTargetExtrusion(on: boolean): void;
  destroy(): void;
}

export async function createSpike(container: HTMLElement, signal: AbortSignal): Promise<SpikeScene | null> {
  const [{ style, online }, data] = await Promise.all([loadBasemap(), loadSiteData()]);
  if (signal.aborted) return null;

  const frame = makeFrame(ASOK_JUNCTION);
  const target = data.buildings.features.find((f) => f.properties.id === TARGET_ID);
  if (!target) throw new Error(`${TARGET_ID} is missing from the building data`);
  const context = data.buildings.features.filter((f) => f !== target);
  const targetRing = buildingPolygons(frame, target)[0].outer;
  const box = fitBox(targetRing, target.properties.height);

  const map = new MapLibreMap({
    container, style, center: [100.56198, 13.7371], zoom: 16.4, pitch: 60, bearing: -25, maxPitch: 80,
    canvasContextAttributes: { antialias: true },
    attributionControl: { customAttribution: '© OpenStreetMap contributors' },
  });
  signal.addEventListener('abort', () => map.remove(), { once: true });
  await map.once('load');
  if (signal.aborted) return null;

  const layer = new ThreeLayer('three', frame.localToMercator);
  const sun = new DirectionalLight(0xffffff, 2);
  sun.position.set(-0.6, -1, 1.4);
  const boxMesh = new Mesh(
    new BoxGeometry(box.width, box.depth, box.height), new MeshBasicMaterial({ color: 0xff00aa }),
  );
  boxMesh.position.set(box.centre[0], box.centre[1], box.height / 2);
  boxMesh.rotation.z = box.angle;
  const contextMesh = new Mesh(
    buildingsGeometry(frame, context), new MeshLambertMaterial({ color: 0xd8d4cc }),
  );
  contextMesh.visible = false;
  layer.scene.add(new AmbientLight(0xffffff, 1.4), sun, boxMesh, contextMesh);

  const beforeId = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
  const addLayers = () => {
    map.addSource('context', { type: 'geojson', data: { type: 'FeatureCollection', features: context } });
    map.addSource('target', { type: 'geojson', data: target });
    map.addSource('stations', { type: 'geojson', data: data.stations });
    map.addSource('roads', { type: 'geojson', data: data.roads });
    map.addLayer({
      id: 'roads', type: 'line', source: 'roads',
      paint: { 'line-color': '#8a8f98', 'line-width': 1, 'line-dasharray': [3, 2] },
    }, beforeId);
    map.addLayer({
      id: 'platforms', type: 'fill', source: 'stations', filter: ['==', ['get', 'kind'], 'platform'],
      paint: { 'fill-color': '#1f7a4d' },
    }, beforeId);
    map.addLayer({
      id: 'station-points', type: 'circle', source: 'stations',
      filter: ['==', ['get', 'kind'], 'station-point'],
      paint: { 'circle-color': '#1d4ed8', 'circle-radius': 6, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 },
    }, beforeId);
    map.addLayer({
      id: 'context', type: 'fill-extrusion', source: 'context',
      paint: {
        'fill-extrusion-color': ['match', ['get', 'heightSource'], 'default', '#efece6', '#cfcac0'],
        'fill-extrusion-base': ['get', 'base'],
        'fill-extrusion-height': ['get', 'height'],
      },
    }, beforeId);
    map.addLayer({
      id: 'target-extrusion', type: 'fill-extrusion', source: 'target', layout: { visibility: 'none' },
      paint: { 'fill-extrusion-color': '#ff00aa', 'fill-extrusion-height': ['get', 'height'] },
    }, beforeId);
    map.addLayer(layer, beforeId);
    map.addLayer({
      id: 'target-outline', type: 'line', source: 'target',
      paint: { 'line-color': '#111', 'line-width': 2 },
    }, beforeId);
  };
  addLayers();
  // After a lost WebGL context MapLibre rebuilds its own layers but drops custom ones.
  map.on('webglcontextrestored', () => {
    const attach = () => {
      if (!map.getLayer(layer.id)) map.addLayer(layer, 'target-outline');
    };
    if (map.isStyleLoaded()) attach();
    else map.once('style.load', attach);
  });

  const show = (id: string, on: boolean) =>
    map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  // Same matrix with the turn removed and both axis scales kept: isolates the rotation error.
  const unrotated = frame.localToMercator.slice();
  unrotated[1] = 0;
  unrotated[4] = 0;

  return {
    map, frame, layer, target, targetRing, box, online,
    setContext(mode) {
      show('context', mode === 'fill-extrusion');
      contextMesh.visible = mode === 'three';
      map.triggerRepaint();
    },
    setRotation(on) {
      layer.localToMercator = on ? frame.localToMercator : unrotated;
      map.triggerRepaint();
    },
    setBoxVisible(on) {
      boxMesh.visible = on;
      map.triggerRepaint();
    },
    setTargetExtrusion: (on) => show('target-extrusion', on),
    destroy: () => map.remove(),
  };
}
