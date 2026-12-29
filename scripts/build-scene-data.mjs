// Builds public/data/scene.geojson: what stands in the street besides buildings. Only for looking at, never for the rules.
//   node scripts/build-scene-data.mjs                 fetch from Overpass
//   node scripts/build-scene-data.mjs --from raw.json use a saved Overpass response
import { readFile, writeFile } from 'node:fs/promises';

const BBOX = [13.7285, 100.55, 13.7475, 100.572]; // south, west, north, east
const OUT = new URL('../public/data/scene.geojson', import.meta.url);
const QUERY = `[out:json][timeout:60][bbox:${BBOX.join(',')}];
(
  way["railway"="subway"]["bridge"]; way["highway"~"^(footway|steps)$"]["bridge"];
  way["natural"="tree_row"]; node["natural"="tree"]; way["leisure"~"park|garden|pitch"];
  way["landuse"~"grass|forest"]; node["highway"="crossing"];
);
out body geom;`;

async function load() {
  const from = process.argv.indexOf('--from');
  if (from > 0) return JSON.parse(await readFile(process.argv[from + 1], 'utf8'));
  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST', body: new URLSearchParams({ data: QUERY }), headers: { 'User-Agent': 'site-data-script/1.0', Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`Overpass answered ${res.status}`);
  return res.json();
}

const round = (n) => Math.round(n * 1e7) / 1e7;
const line = (g) => g.map((p) => [round(p.lon), round(p.lat)]);
const isClosed = (c) => c.length > 3 && c[0][0] === c.at(-1)[0] && c[0][1] === c.at(-1)[1];

function kindOf({ type, tags: t = {} }) {
  if (type === 'node') return t.natural === 'tree' ? 'tree' : t.highway === 'crossing' && t.crossing !== 'unmarked' ? 'crossing' : null;
  if (t.railway === 'subway' && t.bridge) return 'rail';
  if (t.highway && t.bridge && t.bridge !== 'no' && t.bridge !== 'boardwalk' && Number.parseInt(t.layer, 10) >= 1) return t.highway === 'steps' ? null : 'skywalk';
  if (t.natural === 'tree_row') return 'tree-row';
  if (t.leisure === 'pitch') return 'pitch';
  if (t.landuse === 'forest' || t.natural === 'wood') return 'wood';
  if (/park|garden/.test(t.leisure ?? '') || t.landuse === 'grass') return 'green';
  return null;
}

const raw = await load();
const features = raw.elements.flatMap((el) => {
  const kind = kindOf(el);
  if (!kind) return [];
  const properties = { kind, ...(kind === 'skywalk' && { level: Number.parseInt(el.tags.layer, 10) }) };
  if (el.type === 'node') return [{ type: 'Feature', properties, geometry: { type: 'Point', coordinates: [round(el.lon), round(el.lat)] } }];
  const c = line(el.geometry);
  const area = ['pitch', 'wood', 'green'].includes(kind);
  if (area && !isClosed(c)) return [];
  return [{ type: 'Feature', properties, geometry: area ? { type: 'Polygon', coordinates: [c] } : { type: 'LineString', coordinates: c } }];
});
if (!features.some((f) => f.properties.kind === 'rail')) throw new Error('No railway found; refusing to write');
const metadata = { source: 'OpenStreetMap contributors', license: 'ODbL 1.0', osmTimestamp: raw.osm3s.timestamp_osm_base };
await writeFile(OUT, JSON.stringify({ type: 'FeatureCollection', metadata, features }));
const count = features.reduce((o, f) => ({ ...o, [f.properties.kind]: (o[f.properties.kind] ?? 0) + 1 }), {});
console.log('scene:', count);
