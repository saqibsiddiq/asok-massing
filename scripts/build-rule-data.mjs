// Builds public/data/zones.geojson and water.geojson: where the city plan's zones run, and the public water that
// buildings have to stand back from.
//   node scripts/build-rule-data.mjs                  fetch the water from Overpass
//   node scripts/build-rule-data.mjs --from raw.json  use a saved Overpass response
// Run build-site-data.mjs first: the zone lines are measured from its roads. Needs Node 24, which reads TypeScript.
//
// The zones are traced from the official map, not copied from a survey. That map (Plan 2556, sheet 5) prints
// "200 m" on the strips along Sukhumvit, Asok Montri and Ratchadaphisek, so those are measured from the road.
// The state land is outlined by eye. Our match to the printed map is good to about 40 m.
//   http://download.asa.or.th/03media/04law/cpa/BMAlanduse/mr56-bma-05b.jpg
import { readFile, writeFile } from 'node:fs/promises';
import { intersect, polygonArea, subtract, union } from '../src/geom/boolean.ts';
import { capsule } from '../src/geom/offset.ts';
import { makeFrame, toLngLat, toLocal } from '../src/geom/projection.ts';

const BBOX = [13.7285, 100.55, 13.7475, 100.572]; // south, west, north, east
const DATA = new URL('../public/data/', import.meta.url);
const frame = makeFrame([100.5603, 13.737]);
const geojson = async (name) => JSON.parse(await readFile(new URL(`${name}.geojson`, DATA), 'utf8')).features;
const round = ([x, y]) => [Math.round(x * 1e7) / 1e7, Math.round(y * 1e7) / 1e7];

// ---- Zones ----
const STRIP_M = 200;
const FAR = 2500; // beyond the mapped area
const roads = await geojson('roads');
const linesOf = (...names) => roads.filter((f) => names.includes(f.properties.name) && !f.properties.elevated && !f.properties.tunnel)
  .map((f) => f.geometry.coordinates.map((c) => toLocal(frame, c)));

/** One line down the middle of a road mapped as two, read off every 10 m along `axis` (0 is east, 1 is north). */
function middle(lines, axis) {
  const other = 1 - axis;
  const out = [];
  const all = lines.flat().map((p) => p[axis]);
  for (let at = Math.ceil(Math.min(...all) / 10) * 10; at <= Math.max(...all); at += 10) {
    const hits = lines.flatMap((l) => l.slice(1).flatMap((b, i) => {
      const a = l[i];
      return (a[axis] <= at) === (b[axis] <= at) ? [] : [a[other] + ((at - a[axis]) / (b[axis] - a[axis])) * (b[other] - a[other])];
    }));
    if (!hits.length) continue;
    const mid = (Math.min(...hits) + Math.max(...hits)) / 2;
    out.push(axis === 0 ? [at, mid] : [mid, at]);
  }
  return out;
}
/** Carries a line on past both ends in the direction it was going. */
function extend(line) {
  const on = (p, q) => {
    const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    return [p[0] + ((p[0] - q[0]) / d) * FAR, p[1] + ((p[1] - q[1]) / d) * FAR];
  };
  return [on(line[0], line[Math.min(8, line.length - 1)]), ...line, on(line.at(-1), line.at(-Math.min(9, line.length)))];
}
const strip = (line, metres) => union(line.slice(1).map((b, i) => ({ outer: capsule([line[i], b], metres), holes: [] })));
const poly = (outer) => {
  const s = outer.reduce((t, a, i) => { const b = outer[(i + 1) % outer.length]; return t + a[0] * b[1] - b[0] * a[1]; }, 0);
  return [{ outer: s > 0 ? outer : [...outer].reverse(), holes: [] }];
};

const HALF = { sukhumvit: 15, asok: 15, ratchada: 25 }; // half of each road, because the strips start at its edge
const suk = extend(middle(linesOf('Sukhumvit Road', 'Phloen Chit Road'), 0)); // runs west to east
const asok = extend(middle(linesOf('Asok Montri Road'), 1)); // runs south to north
const rat = extend(middle(linesOf('Ratchadaphisek Road'), 1));
const north = poly([...suk, [FAR * 2, FAR * 2], [-FAR * 2, FAR * 2]]);
const south = poly([...suk, [FAR * 2, -FAR * 2], [-FAR * 2, -FAR * 2]]);
const westOf = (line) => poly([...line, [-FAR * 2, line.at(-1)[1]], [-FAR * 2, line[0][1]]]);

/** State land on the printed map, as corners on our copy of it. */
const PIXEL = JSON.parse(await readFile(new URL('./zone-map-fit.json', import.meta.url), 'utf8'));
const fromMap = (px) => px.map(([x, y]) => {
  const [re, im] = [x - PIXEL.map[0], y - PIXEL.map[1]];
  const [kr, ki] = PIXEL.turn;
  const d = kr * kr + ki * ki;
  const [e, n] = [(re * kr + im * ki) / d + PIXEL.ground[0], -((im * kr - re * ki) / d) - PIXEL.ground[1]];
  return toLocal(frame, [PIXEL.origin[0] + e / PIXEL.metres[0], PIXEL.origin[1] + n / PIXEL.metres[1]]);
});
const benjakitti = intersect(intersect(poly(fromMap(PIXEL.state.benjakitti)), westOf(rat)), south);
const state = [
  ['Benjakitti Park and former tobacco factory', subtract(benjakitti, strip(rat, HALF.ratchada))],
  ['Srinakharinwirot University', poly(fromMap(PIXEL.state.university))],
  ['Benchasiri Park', poly(fromMap(PIXEL.state.south))],
];

// Cutting the zones off where our map data stops would draw edges that are not there. On the printed map พ.5 runs
// on north to the canal, about 75 m past our data, and on south down Ratchadaphisek. The railway is its west edge.
const [SOUTH, WEST, NORTH, EAST] = [BBOX[0] - 0.0045, BBOX[1], BBOX[2] + 0.0007, BBOX[3]];
const box = poly([[WEST, SOUTH], [EAST, SOUTH], [EAST, NORTH], [WEST, NORTH]].map((p) => toLocal(frame, p)));
const p5 = subtract(union([
  ...intersect(north, westOf(asok)),
  ...intersect(north, strip(asok, STRIP_M + HALF.asok)),
  ...intersect(intersect(south, westOf(rat)), strip(suk, STRIP_M + HALF.sukhumvit)),
  ...intersect(south, strip(rat, STRIP_M + HALF.ratchada)),
]), state.flatMap(([, r]) => r));

/** Drops corners that move the line less than half a metre, so the file stays small. */
function thin(ring) {
  let out = ring;
  for (let done = false; !done;) {
    done = true;
    out = out.filter((p, i) => {
      if (out.length < 5 || i % 2) return true;
      const [a, b] = [out.at(i - 1), out[(i + 1) % out.length]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const off = Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / l;
      if (off > 0.5) return true;
      done = false;
      return false;
    });
  }
  return out;
}
const close = (ring) => { const r = thin(ring).map((p) => round(toLngLat(frame, p))); return [...r, r[0]]; };
const zone = (region, properties) => intersect(region, box).filter((p) => polygonArea(p) > 500).map((p) => ({
  type: 'Feature', properties, geometry: { type: 'Polygon', coordinates: [close(p.outer), ...p.holes.map(close)] },
}));
const zones = [...zone(p5, { zone: 'P5', name: null }), ...state.flatMap(([name, r]) => zone(r, { zone: 'state', name }))];

// ---- Water (MR 55 cl. 42) ----
const QUERY = `[out:json][timeout:60][bbox:${BBOX.join(',')}];
(way["waterway"~"canal|ditch|drain|river|stream"]; way["natural"="water"]; relation["natural"="water"]["type"="multipolygon"];);
out body geom;`;
const from = process.argv.indexOf('--from');
async function load() {
  if (from > 0) return JSON.parse(await readFile(process.argv[from + 1], 'utf8'));
  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST', headers: { 'User-Agent': 'asok-osm-snapshot/1.0' }, body: new URLSearchParams({ data: QUERY }),
  });
  if (!res.ok) throw new Error(`Overpass returned ${res.status}`);
  return res.json();
}
const raw = await load();
const LAKE_M2 = 10_000; // "large" has no size in the law, so this one is ours
const GUESS_M = 8; // the width the land map gives a canal that OSM has only as a line
/** Canals known to be 10 m wide or more, though OSM has only a line for them. */
const WIDE = { 'Khlong Saen Saep': 16 };
const area = (ring) => Math.abs(ring.reduce((t, a, i) => { const b = ring[(i + 1) % ring.length]; return t + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
const water = [];
const seen = new Set();
for (const e of raw.elements) {
  const t = e.tags ?? {};
  const key = `${e.type}/${e.id}`;
  if (seen.has(key) || (t.tunnel && t.tunnel !== 'no')) continue; // piped water leaves no bank
  const name = t['name:en'] ?? t.name ?? null;
  const add = (properties, geometry) => { seen.add(key); water.push({ type: 'Feature', properties: { id: key, name, ...properties }, geometry }); };
  const coords = (g) => g.map((p) => round([p.lon, p.lat]));
  if (/^(canal|ditch|drain|river|stream)$/.test(t.waterway ?? '') && e.geometry) {
    const known = Number(t.width) || WIDE[name];
    const widthM = known || GUESS_M;
    add({ kind: 'channel', widthM, guessed: !known, setbackM: widthM >= 10 ? 6 : 3 }, { type: 'LineString', coordinates: coords(e.geometry) });
  } else if (t.natural === 'water') {
    const parts = e.geometry ? [e.geometry] : (e.members ?? []).filter((m) => m.geometry && m.role !== 'inner').map((m) => m.geometry);
    const lines = parts.map((g) => coords(g.filter(Boolean))).filter((l) => l.length > 1);
    if (!lines.length) continue;
    const local = lines.map((l) => l.map((p) => toLocal(frame, p)));
    const m2 = local.reduce((s, r) => s + area(r), 0);
    const rim = local.reduce((s, l) => s + l.slice(1).reduce((u, b, i) => u + Math.hypot(b[0] - l[i][0], b[1] - l[i][1]), 0), 0);
    const widthM = Math.round((2 * m2 / rim) * 10) / 10;
    // A small pond is usually private, and the rule is only for public water, so it is flagged and not enforced.
    const kind = t.water === 'canal' ? 'channel' : m2 >= LAKE_M2 ? 'lake' : 'pond';
    add({ kind, widthM: kind === 'channel' ? widthM : null, guessed: kind === 'pond', setbackM: kind === 'channel' ? (widthM >= 10 ? 6 : 3) : 12 },
      { type: 'MultiLineString', coordinates: lines });
  }
}

for (const [name, features, source, license] of [
  ['zones', zones, 'Traced from the Bangkok Comprehensive Plan 2556 land-use map, sheet 5; roads © OpenStreetMap contributors', 'ODbL 1.0'],
  ['water', water, 'OpenStreetMap contributors', 'ODbL 1.0'],
]) {
  if (!features.length) throw new Error(`No ${name} found; refusing to write an empty file`);
  const body = JSON.stringify({ type: 'FeatureCollection', metadata: { source, license }, features });
  await writeFile(new URL(`${name}.geojson`, DATA), body);
  console.log(`${name}: ${features.length} features, ${(body.length / 1024).toFixed(0)} KB`);
}
