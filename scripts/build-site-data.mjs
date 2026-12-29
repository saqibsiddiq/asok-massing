// Builds public/data/*.geojson from OpenStreetMap for the Sukhumvit-Asok area.
//   node scripts/build-site-data.mjs                 fetch from Overpass
//   node scripts/build-site-data.mjs --from raw.json use a saved Overpass response
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const BBOX = [13.7285, 100.55, 13.7475, 100.572]; // south, west, north, east
const OUT = new URL('../public/data/', import.meta.url);
const STOREY_M = 3.2;

const QUERY = `[out:json][timeout:120][bbox:${BBOX.join(',')}];
(
  way["building"]; relation["building"]["type"="multipolygon"]; way["building:part"];
  way["highway"];
  way["railway"="platform"]; relation["railway"="platform"];
  way["public_transport"="platform"]["bus"!="yes"];
  node["railway"="station"];
);
out body geom;`;

const DRIVABLE = new Set([
  'motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary',
  'secondary_link', 'tertiary', 'tertiary_link', 'unclassified', 'residential', 'living_street',
  'service', 'pedestrian',
]);

/** Fallback heights by building type, used only when OSM has no height or storey count. */
const DEFAULT_HEIGHT_M = {
  house: 7, detached: 7, semidetached_house: 7, terrace: 9.6, residential: 9.6, shed: 3,
  carport: 3, roof: 4, service: 4, parking: 12.8, apartments: 22.4, condominium: 22.4, hotel: 25.6,
  office: 25.6, commercial: 12.8, retail: 9.6, university: 16, school: 12.8, hospital: 19.2,
  train_station: 12, station: 12, church: 10,
};
const DEFAULT_OTHER_M = 9.6;

async function load() {
  const i = process.argv.indexOf('--from');
  if (i > 0) return JSON.parse(await readFile(process.argv[i + 1], 'utf8'));
  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    headers: { 'User-Agent': 'asok-osm-snapshot/1.0' },
    body: new URLSearchParams({ data: QUERY }),
  });
  if (!res.ok) throw new Error(`Overpass returned ${res.status}`);
  return res.json();
}

const round = (v) => Math.round(v * 1e7) / 1e7;
const toCoords = (geometry) => geometry.map((p) => [round(p.lon), round(p.lat)]);
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const isClosed = (r) => r.length >= 4 && same(r[0], r[r.length - 1]);

/** Signed area in square metres; planar approximation, good enough for sorting and winding. */
function area(ring) {
  const kx = 111320 * Math.cos((ring[0][1] * Math.PI) / 180);
  let s = 0;
  for (let i = 0; i + 1 < ring.length; i++) {
    s += (ring[i][0] - ring[0][0]) * (ring[i + 1][1] - ring[0][1]);
    s -= (ring[i + 1][0] - ring[0][0]) * (ring[i][1] - ring[0][1]);
  }
  return (s / 2) * kx * 110650;
}
const wind = (ring, ccw) => (area(ring) > 0 === ccw ? ring : [...ring].reverse());

function contains(ring, [x, y]) {
  let c = false;
  for (let i = 0; i + 1 < ring.length; i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[i + 1];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) c = !c;
  }
  return c;
}
const centre = (ring) => {
  const n = ring.length - 1;
  return [0, 1].map((k) => ring.slice(0, n).reduce((s, p) => s + p[k], 0) / n);
};

/** Joins multipolygon member ways end to end. Throws away chains that never close. */
function joinRings(lines) {
  const left = lines.map((l) => [...l]);
  const rings = [];
  while (left.length) {
    const chain = left.shift();
    while (!isClosed(chain)) {
      const end = chain[chain.length - 1];
      const i = left.findIndex((l) => same(l[0], end) || same(l[l.length - 1], end));
      if (i < 0) break;
      const next = left.splice(i, 1)[0];
      if (!same(next[0], end)) next.reverse();
      chain.push(...next.slice(1));
    }
    if (isClosed(chain)) rings.push(chain);
  }
  return rings;
}

function polygonsOf(el) {
  if (el.type === 'way') {
    const ring = toCoords(el.geometry);
    return isClosed(ring) ? [[wind(ring, true)]] : [];
  }
  const lines = (role) =>
    el.members.filter((m) => m.type === 'way' && m.geometry && (m.role || 'outer') === role)
      .map((m) => toCoords(m.geometry));
  const inners = joinRings(lines('inner'));
  return joinRings(lines('outer')).map((o) => [
    wind(o, true),
    ...inners.filter((h) => contains(o, centre(h))).map((h) => wind(h, false)),
  ]);
}

function metres(text) {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(?:m|metres?|meters?)?\s*$/i.exec(text ?? '');
  return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}
function storeys(text) {
  const n = Number(text);
  return text && Number.isFinite(n) && n > 0 ? n : null;
}

function heightOf(tags) {
  const tagged = metres(tags.height) ?? metres(tags['building:height']);
  if (tagged) return { height: tagged, source: 'height' };
  const levels = storeys(tags['building:levels']);
  if (levels) return { height: Math.round(levels * STOREY_M * 10) / 10, source: 'levels' };
  return defaultHeight(tags);
}
const defaultHeight = (tags) => ({
  height: DEFAULT_HEIGHT_M[tags.building] ?? DEFAULT_OTHER_M, source: 'default',
});
const baseOf = (tags) =>
  metres(tags.min_height) ?? (storeys(tags['building:min_level']) ?? 0) * STOREY_M;

const nameOf = (t) => t['name:en'] ?? t.name ?? null;
const feature = (properties, geometry) => ({ type: 'Feature', properties, geometry });

function buildings(elements) {
  const parse = (el) => ({ el, polys: polygonsOf(el), base: 0, ...heightOf(el.tags) });
  const isPart = (el) => 'building:part' in el.tags && el.tags['building:part'] !== 'no';
  const tagged = elements.filter((el) => el.tags && ('building' in el.tags || isPart(el)));
  const parts = tagged.filter(isPart).map((el) => ({ ...parse(el), base: baseOf(el.tags) }))
    .filter((p) => p.polys.length && p.height > p.base);
  const outlines = tagged.filter((el) => !isPart(el) && el.tags.building !== 'no').map(parse)
    .filter((b) => b.polys.length);

  // An outline tagged with its tower's height would turn the whole podium into a tower.
  const kept = outlines.filter((b) => {
    const own = parts.filter((p) => contains(b.polys[0][0], centre(p.polys[0][0])));
    if (!own.length) return true;
    const ground = own.filter((p) => p.base === 0)
      .reduce((s, p) => s + Math.abs(area(p.polys[0][0])), 0);
    if (ground >= 0.9 * Math.abs(area(b.polys[0][0]))) return false;
    if (b.height >= 0.9 * Math.max(...own.map((p) => p.height))) {
      Object.assign(b, defaultHeight(b.el.tags));
    }
    return true;
  });

  return [...kept, ...parts].map(({ el, polys, base, height, source }) =>
    feature(
      {
        id: `${el.type}/${el.id}`, name: nameOf(el.tags), type: el.tags.building ?? 'part',
        height, base, heightSource: source,
      },
      polys.length === 1
        ? { type: 'Polygon', coordinates: polys[0] }
        : { type: 'MultiPolygon', coordinates: polys },
    ));
}

const roads = (elements) =>
  elements.filter((el) => el.type === 'way' && DRIVABLE.has(el.tags?.highway)).map((el) =>
    feature(
      {
        id: `way/${el.id}`, name: nameOf(el.tags), nameTh: el.tags['name:th'] ?? el.tags.name ?? null,
        highway: el.tags.highway, widthM: metres(el.tags.width), lanes: storeys(el.tags.lanes),
        elevated: el.tags.bridge !== undefined && el.tags.bridge !== 'no',
        tunnel: el.tags.tunnel !== undefined && el.tags.tunnel !== 'no',
      },
      { type: 'LineString', coordinates: toCoords(el.geometry) },
    ));

const distM = (a, b) =>
  Math.hypot((a[0] - b[0]) * 111320 * Math.cos((a[1] * Math.PI) / 180), (a[1] - b[1]) * 110650);

/** Platforms where OSM has them. A station without one is kept as a point and labelled as such. */
function stations(elements) {
  const nodes = elements.filter((el) => el.type === 'node' && el.tags?.railway === 'station')
    .map((el) => ({ el, at: [round(el.lon), round(el.lat)], used: false }));
  const systemOf = (t) => (/^BL\d+$/.test(t.ref ?? '') ? 'MRT' : 'BTS');
  const props = (n) => ({
    station: nameOf(n.el.tags), ref: n.el.tags.ref ?? null, system: systemOf(n.el.tags),
  });
  const out = elements
    .filter((el) => el.type === 'way' && (el.tags?.railway === 'platform' || el.tags?.public_transport === 'platform'))
    .map((el) => {
      const line = toCoords(el.geometry);
      const c = centre([...line, line[0]]);
      const near = nodes.reduce((a, b) => (distM(a.at, c) <= distM(b.at, c) ? a : b));
      if (distM(near.at, c) > 200) throw new Error(`Platform way/${el.id} has no station within 200 m`);
      near.used = true;
      return feature(
        { id: `way/${el.id}`, ...props(near), kind: 'platform' },
        isClosed(line)
          ? { type: 'Polygon', coordinates: [wind(line, true)] }
          : { type: 'LineString', coordinates: line },
      );
    });
  for (const n of nodes.filter((x) => !x.used)) {
    out.push(feature({ id: `node/${n.el.id}`, ...props(n), kind: 'station-point' },
      { type: 'Point', coordinates: n.at }));
  }
  return out;
}

const raw = await load();
const meta = {
  source: 'OpenStreetMap contributors', license: 'ODbL 1.0',
  osmTimestamp: raw.osm3s.timestamp_osm_base, bbox: [BBOX[1], BBOX[0], BBOX[3], BBOX[2]],
};
await mkdir(OUT, { recursive: true });
for (const [name, features] of Object.entries({
  buildings: buildings(raw.elements), roads: roads(raw.elements), stations: stations(raw.elements),
})) {
  if (!features.length) throw new Error(`No ${name} found; refusing to write an empty file`);
  const body = JSON.stringify({ type: 'FeatureCollection', metadata: meta, features });
  await writeFile(new URL(`${name}.geojson`, OUT), body);
  console.log(`${name}: ${features.length} features, ${(body.length / 1024).toFixed(0)} KB`);
}
