import proj4 from 'proj4';
import type { Frame, LngLat, Vec2 } from './types.ts';

const utm47n = proj4('WGS84', '+proj=utm +zone=47 +datum=WGS84 +units=m +no_defs');

/** MapLibre's sphere for heights. Using the same one keeps our z equal to fill-extrusion's. */
const EARTH_RADIUS_M = 6371008.8;
const FRAME_STEP_M = 50;

export function lngLatToUtm([lng, lat]: LngLat): Vec2 {
  const [x, y] = utm47n.forward([lng, lat]);
  return [x, y];
}

export function utmToLngLat([x, y]: Vec2): LngLat {
  const [lng, lat] = utm47n.inverse([x, y]);
  return [lng, lat];
}

/** Web Mercator in MapLibre's 0..1 units, y pointing south. */
export function lngLatToMercator([lng, lat]: LngLat): Vec2 {
  const phi = (lat * Math.PI) / 180;
  return [
    (180 + lng) / 360,
    (1 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) / Math.PI) / 2,
  ];
}

export function mercatorUnitsPerMetre(lat: number): number {
  return 1 / (2 * Math.PI * EARTH_RADIUS_M * Math.cos((lat * Math.PI) / 180));
}

/**
 * Local frame for one site. The 2x2 part of `localToMercator` is measured by projecting points east
 * and north of the anchor, so it holds three things at once: the 0.371 degree turn from grid north to
 * true north, the y flip, and Web Mercator's uneven scale. That last one is easy to miss: Mercator puts
 * ellipsoidal latitudes on a sphere, which stretches north-south 0.64% more than east-west here. A plain
 * rotation with one scale would be 0.63 m out per 100 m.
 */
export function makeFrame(near: LngLat): Frame {
  const utm = lngLatToUtm(near);
  const anchorUtm: Vec2 = [Math.round(utm[0]), Math.round(utm[1])];
  const anchorLngLat = utmToLngLat(anchorUtm);
  const o = lngLatToMercator(anchorLngLat);
  const e = lngLatToMercator(utmToLngLat([anchorUtm[0] + FRAME_STEP_M, anchorUtm[1]]));
  const n = lngLatToMercator(utmToLngLat([anchorUtm[0], anchorUtm[1] + FRAME_STEP_M]));
  const s = FRAME_STEP_M;
  // prettier-ignore
  const localToMercator = new Float64Array([
    (e[0] - o[0]) / s, (e[1] - o[1]) / s, 0, 0,
    (n[0] - o[0]) / s, (n[1] - o[1]) / s, 0, 0,
    0, 0, mercatorUnitsPerMetre(anchorLngLat[1]), 0,
    o[0], o[1], 0, 1,
  ]);
  return { anchorUtm, anchorLngLat, localToMercator };
}

export function toLocal(frame: Frame, p: LngLat): Vec2 {
  const [x, y] = lngLatToUtm(p);
  return [x - frame.anchorUtm[0], y - frame.anchorUtm[1]];
}

export function toLngLat(frame: Frame, [x, y]: Vec2): LngLat {
  return utmToLngLat([x + frame.anchorUtm[0], y + frame.anchorUtm[1]]);
}
