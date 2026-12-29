import type { StyleSpecification } from 'maplibre-gl';

const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
const TIMEOUT_MS = 6000;

const PLAIN: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#f1efe9' } }],
};

/** A quiet paper map in warm greys, with water and parks to find your way by. */
const PAINT: Record<string, Record<string, string>> = {
  background: { 'background-color': '#f1efe9' },
  water: { 'fill-color': '#cddade' },
  waterway: { 'line-color': '#cddade' },
  park: { 'fill-color': '#dde4d1' },
  landcover_wood: { 'fill-color': '#d5dfc8' },
  landuse_residential: { 'fill-color': '#eeece6' },
  highway_minor: { 'line-color': '#ffffff' },
  highway_path: { 'line-color': '#faf9f6' },
  highway_major_casing: { 'line-color': '#dcd8cf' },
  highway_motorway_casing: { 'line-color': '#dcd8cf' },
};

/** Layers with nothing to show in the middle of Bangkok. They would only cost time. */
const UNSEEN = /^(landcover_(ice|glacier)|aeroway|airport|boundary|label_(state|country|city|town)|road_shield|highway-shield|road_(area_)?pier|railway_service|.*subtle$)/;

/** OpenFreeMap without its buildings, or a plain background when it cannot be reached. */
export async function loadBasemap(): Promise<{ style: StyleSpecification; online: boolean }> {
  try {
    const res = await fetch(STYLE_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const style = (await res.json()) as StyleSpecification;
    const layers = style.layers.filter((l) => !UNSEEN.test(l.id)).filter((l) => !('source-layer' in l && l['source-layer'] === 'building'))
      .map((l) => (PAINT[l.id] ? { ...l, paint: { ...l.paint, ...PAINT[l.id] } } as typeof l : l));
    return { style: { ...style, layers, projection: { type: 'mercator' } }, online: true };
  } catch (error) {
    console.warn('Basemap unavailable, using a plain background:', error);
    return { style: PLAIN, online: false };
  }
}
