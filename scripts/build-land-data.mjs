// Builds public/data/land.geojson: pieces of land in the Asok area, and what stands in the way of having them.
//   node scripts/build-land-data.mjs                  fetch from Overpass
//   node scripts/build-land-data.mjs --from raw.json  use a saved Overpass response
// Run build-site-data.mjs first: this reads its buildings and roads.
//
// Bangkok's title deeds are not open data, so these are NOT legal boundaries. Every square metre between the
// roads goes to the nearest mapped compound, building or empty patch, and the outlines are then straightened.
import { readFile, writeFile } from 'node:fs/promises';

const BBOX = [13.7285, 100.55, 13.7475, 100.572]; // south, west, north, east
const DATA = new URL('../public/data/', import.meta.url);
const QUERY = `[out:json][timeout:90][bbox:${BBOX.join(',')}];
(
  way["landuse"]; relation["landuse"]["type"="multipolygon"];
  way["amenity"]; relation["amenity"]["type"="multipolygon"];
  way["leisure"]; relation["leisure"]["type"="multipolygon"];
  way["natural"]; relation["natural"]["type"="multipolygon"];
  way["waterway"]; way["railway"]; way["military"]; way["historic"]; way["tourism"="museum"];
  way["office"~"government|diplomatic"]; way["diplomatic"]; way["power"="substation"];
  way["building"~"school|university|hospital|temple|church|mosque|government|public|civic|kindergarten|college"];
  way["highway"="service"];
);
out body geom;`;

const FROM = process.argv.indexOf('--from');
async function load() {
  if (FROM > 0) return JSON.parse(await readFile(process.argv[FROM + 1], 'utf8'));
  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST', headers: { 'User-Agent': 'asok-osm-snapshot/1.0' }, body: new URLSearchParams({ data: QUERY }),
  });
  if (!res.ok) throw new Error(`Overpass returned ${res.status}`);
  return res.json();
}
const geojson = async (name) => JSON.parse(await readFile(new URL(`${name}.geojson`, DATA), 'utf8')).features;

/**
 * Looks empty on the map but is very likely state land: the car park of the Queen Sirikit convention centre, and
 * two large grounds beside Benjakitti Forest Park, once the state tobacco factory, and the strip
 * along the canal at its north edge. A judgement, not a record.
 */
const STATE_LAND = new Set(['way/659684087', 'way/1530864033', 'way/1333746793', 'way/1300001525']);

// ---- One-metre grid ----
const KX = 111320 * Math.cos((13.738 * Math.PI) / 180);
const KY = 110650;
const W = Math.floor((BBOX[3] - BBOX[1]) * KX);
const H = Math.floor((BBOX[2] - BBOX[0]) * KY);
const toGrid = ([lng, lat]) => [(lng - BBOX[1]) * KX, (lat - BBOX[0]) * KY];
const toMap = ([x, y]) => [Math.round((BBOX[1] + x / KX) * 1e7) / 1e7, Math.round((BBOX[0] + y / KY) * 1e7) / 1e7];

/** Calls `paint` for every cell whose centre is inside the rings (even-odd, so holes work). */
function fill(rings, paint) {
  let [y0, y1] = [Infinity, -Infinity];
  for (const r of rings) for (const p of r) [y0, y1] = [Math.min(y0, p[1]), Math.max(y1, p[1])];
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(H, Math.ceil(y1)); y++) {
    const xs = [];
    for (const r of rings) {
      for (let i = 0; i < r.length; i++) {
        const [a, b] = [r[i], r[(i + 1) % r.length]];
        if (a[1] > y + 0.5 !== b[1] > y + 0.5) xs.push(a[0] + ((y + 0.5 - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x < Math.min(W, xs[k + 1] - 0.5); x++) paint(y * W + x);
    }
  }
}
/** The same for every cell within `radius` of a line. */
function stroke(line, radius, paint) {
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i], line[i + 1]];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const len2 = dx * dx + dy * dy || 1;
    const lo = (k, max) => Math.max(0, Math.min(max, Math.floor(Math.min(a[k], b[k]) - radius)));
    const hi = (k, max) => Math.max(0, Math.min(max, Math.ceil(Math.max(a[k], b[k]) + radius)));
    for (let y = lo(1, H); y < hi(1, H); y++) {
      for (let x = lo(0, W); x < hi(0, W); x++) {
        const t = Math.max(0, Math.min(1, ((x + 0.5 - a[0]) * dx + (y + 0.5 - a[1]) * dy) / len2));
        if (Math.hypot(x + 0.5 - a[0] - t * dx, y + 0.5 - a[1] - t * dy) <= radius) paint(y * W + x);
      }
    }
  }
}

// ---- Shapes from the raw data ----
const line = (g) => g.map((p) => toGrid([p.lon, p.lat]));
const closed = (l) => l.length > 3 && Math.hypot(l[0][0] - l.at(-1)[0], l[0][1] - l.at(-1)[1]) < 0.01;
function rings(el) {
  if (el.type === 'way') return el.geometry && closed(line(el.geometry)) ? [line(el.geometry)] : [];
  const parts = (el.members ?? []).filter((m) => m.type === 'way' && m.geometry).map((m) => line(m.geometry));
  const out = [];
  while (parts.length) {
    const chain = parts.shift();
    while (!closed(chain)) {
      const end = chain.at(-1);
      const near = (p) => Math.hypot(p[0] - end[0], p[1] - end[1]) < 0.01;
      const i = parts.findIndex((p) => near(p[0]) || near(p.at(-1)));
      if (i < 0) break;
      const [next] = parts.splice(i, 1);
      chain.push(...(near(next[0]) ? next : next.reverse()).slice(1));
    }
    if (closed(chain)) out.push(chain);
  }
  return out;
}
const areaOf = (r) => Math.abs(r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0) / 2);
const nameOf = (t) => t['name:en'] ?? t.name ?? null;

const raw = await load();
const areas = raw.elements.filter((e) => e.tags).map((e) => ({ id: `${e.type}/${e.id}`, t: e.tags, rings: rings(e) })).filter((a) => a.rings.length);
const [buildings, roads] = [await geojson('buildings'), await geojson('roads')];

/** Why a place cannot be bought, or null. */
function noGo({ t }) {
  const b = t.building ?? '';
  if (/school|kindergarten|college/.test(t.amenity ?? '') || /school|kindergarten|college/.test(b)) return 'school';
  if (t.amenity === 'university' || b === 'university') return 'university';
  if (t.amenity === 'hospital' || b === 'hospital') return 'hospital';
  if (t.amenity === 'place_of_worship' || /temple|church|mosque/.test(b) || t.landuse === 'religious') return 'worship';
  if (t.office === 'diplomatic' || t.diplomatic || /^embassy/i.test(nameOf(t) ?? '')) return 'embassy';
  if (t.office === 'government' || t.government || /police|fire_station|townhall|courthouse|post_office|public_building|library/.test(t.amenity ?? '') || /government|public|civic/.test(b)) return 'government';
  if (t.military) return 'military';
  if (t.leisure === 'park' || t.landuse === 'recreation_ground') return 'park';
  if (t.tourism === 'museum' || (t.historic && t.historic !== 'wayside_shrine')) return 'heritage';
  if (/^(train_)?station$/.test(b) || t.railway === 'station' || t.public_transport === 'station') return 'utility'; // the BTS stations stand over the road
  if (t.landuse === 'railway' || t.power === 'substation' || t.man_made === 'water_works') return 'utility';
  return null;
}
/** What makes a place look empty, or null. */
function empty({ t }) {
  if (t.building) return null;
  if (t.landuse === 'brownfield' || t.landuse === 'greenfield') return 'cleared';
  if (t.landuse === 'meadow' || t.landuse === 'grass' || /scrub|grassland|wood|heath/.test(t.natural ?? '') || t.landuse === 'forest') return 'green';
  if (t.amenity === 'parking' && !/underground|multi-storey|rooftop/.test(t.parking ?? 'surface')) return 'carpark';
  return null;
}

// ---- Paint: every cell gets an owner ----
const FREE = 0;
const ROAD = -1;
const WATER = -2;
const owner = new Int32Array(W * H);
const things = [null]; // things[id]: what owns the cells marked id
const own = (thing) => things.push(thing) - 1;

const compounds = areas.filter((a) => /^(residential|commercial|retail|industrial|construction)$/.test(a.t.landuse ?? '') && areaOf(a.rings[0]) < 20_000 && !noGo(a))
  .sort((a, b) => areaOf(b.rings[0]) - areaOf(a.rings[0]));
for (const c of compounds) {
  const id = own({ osm: c.id, kind: 'taken', name: nameOf(c.t), site: c.t.landuse === 'construction' });
  fill(c.rings, (i) => (owner[i] = id));
}
for (const a of areas.filter((x) => empty(x) && !noGo(x)).sort((x, y) => areaOf(y.rings[0]) - areaOf(x.rings[0]))) {
  const inside = new Map(); // lawns inside a mapped compound belong to that compound
  let cells = 0;
  fill(a.rings, (i) => { cells++; if (owner[i] > 0 && things[owner[i]].kind === 'taken') inside.set(owner[i], (inside.get(owner[i]) ?? 0) + 1); });
  if (!cells || Math.max(0, ...inside.values()) > cells * 0.5) continue;
  const id = own({ osm: a.id, kind: 'empty', look: empty(a), name: nameOf(a.t) });
  fill(a.rings, (i) => { if (owner[i] === FREE) owner[i] = id; });
}
// Buildings: part of the compound they stand in, or a piece of their own.
const built = new Uint8Array(W * H);
const stats = new Map(); // owner -> buildings on it
for (const f of buildings) {
  const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const p of polygons) {
    const cells = [];
    fill(p.map((r) => r.map(toGrid)), (i) => cells.push(i));
    if (!cells.length) continue;
    const under = new Map();
    for (const i of cells) { built[i] = 1; if (owner[i] > 0 && things[owner[i]].kind === 'taken') under.set(owner[i], (under.get(owner[i]) ?? 0) + 1); }
    const [host, share] = [...under].reduce((a, b) => (b[1] > a[1] ? b : a), [0, 0]);
    let id = share > cells.length * 0.5 ? host : 0;
    if (!id) {
      if (cells.length < 40) { for (const i of cells) owner[i] = FREE; continue; } // sheds go to whoever is nearest
      id = own({ osm: f.properties.id, kind: 'taken', name: f.properties.name, site: false });
      for (const i of cells) owner[i] = id;
    }
    const s = stats.get(id) ?? { count: 0, tallestM: 0, name: null };
    if (cells.length >= 40) s.count++;
    if (f.properties.height > s.tallestM && f.properties.heightSource !== 'default') s.tallestM = f.properties.height;
    s.name ??= f.properties.name;
    stats.set(id, s);
  }
}
const protectedAreas = areas.map((a) => ({ ...a, why: noGo(a) })).filter((a) => a.why)
  .sort((a, b) => areaOf(b.rings[0]) - areaOf(a.rings[0]));
for (const a of protectedAreas) {
  // A school building inside mapped school grounds is already covered.
  let [cells, covered] = [0, 0];
  fill(a.rings, (i) => { cells++; if (owner[i] > 0 && things[owner[i]].kind === 'protected') covered++; });
  if (!cells || covered > cells * 0.8) continue;
  const id = own({ osm: a.id, kind: 'protected', why: a.why, name: nameOf(a.t) });
  fill(a.rings, (i) => (owner[i] = id));
}
const WIDTH = { primary: 30, secondary: 20, tertiary: 12, unclassified: 8, residential: 8, living_street: 8, primary_link: 8, pedestrian: 6, service: 5 };
const lanes = new Map(raw.elements.filter((e) => e.tags?.highway === 'service').map((e) => [`way/${e.id}`, e.tags]));
const roadAt = new Int32Array(W * H); // index into roads, plus one
const carParks = new Uint8Array(W * H);
for (const a of areas) if (a.t.amenity === 'parking') fill(a.rings, (i) => (carParks[i] = 1));
/** Driveways, car park aisles and gated lanes belong to the land they cross, whether or not the map says so. */
function isPrivate(f) {
  const p = f.properties;
  if (p.highway !== 'service' || p.name) return false;
  const t = lanes.get(p.id);
  if (!t || t.service || /private|customers|no|permit/.test(t.access ?? '')) return true;
  let [cells, parked] = [0, 0];
  stroke(f.geometry.coordinates.map(toGrid), 1, (i) => { cells++; parked += carParks[i]; });
  return parked > cells * 0.5;
}
roads.forEach((f, k) => {
  const p = f.properties;
  const w = WIDTH[p.highway];
  if (isPrivate(f)) p.private = true; else delete p.private;
  if (!w || p.elevated || p.tunnel || p.private) return;
  stroke(f.geometry.coordinates.map(toGrid), w / 2, (i) => { if (!built[i]) { owner[i] = ROAD; roadAt[i] = k + 1; } });
});
for (const e of raw.elements) {
  if (e.tags?.natural === 'water' || e.tags?.waterway === 'riverbank') { const r = rings(e); if (r.length && !built[0]) fill(r, (i) => { if (!built[i]) owner[i] = WATER; }); }
  if (e.tags?.waterway === 'canal' && e.geometry && e.tags.tunnel !== 'yes') stroke(line(e.geometry), 4, (i) => { if (!built[i]) owner[i] = WATER; });
  if (/^(rail|light_rail)$/.test(e.tags?.railway ?? '') && e.geometry && !e.tags.bridge) stroke(line(e.geometry), 6, (i) => { if (!built[i]) owner[i] = ROAD; });
}

// ---- Give the leftover ground to the nearest owner ----
const beside = (i) => { const x = i % W; return [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W].filter((j) => j >= 0 && j < owner.length); };
function spread() {
  const queue = new Int32Array(W * H);
  const reach = new Uint8Array(W * H);
  let [head, tail] = [0, 0];
  for (let i = 0; i < owner.length; i++) if (owner[i] > 0 && things[owner[i]].kind !== 'protected') queue[tail++] = i;
  while (head < tail) {
    const i = queue[head++];
    if (reach[i] >= 25) continue;
    for (const j of beside(i)) {
      if (owner[j] !== FREE) continue;
      owner[j] = owner[i];
      reach[j] = reach[i] + 1;
      queue[tail++] = j;
    }
  }
}
function parts() {
  const seen = new Uint8Array(W * H);
  const found = new Map(); // owner -> its connected parts
  for (let s = 0; s < owner.length; s++) {
    if (seen[s] || owner[s] <= 0) continue;
    const part = [s];
    seen[s] = 1;
    for (let k = 0; k < part.length; k++) for (const j of beside(part[k])) if (!seen[j] && owner[j] === owner[s]) { seen[j] = 1; part.push(j); }
    const list = found.get(owner[s]);
    if (list) list.push(part); else found.set(owner[s], [part]);
  }
  return found;
}
spread();
for (const [, list] of parts()) { // one piece of land is one connected area; crumbs go to a neighbour
  const main = list.reduce((a, b) => (b.length > a.length ? b : a));
  for (const p of list) if (p !== main || main.length < 60) for (const i of p) owner[i] = FREE;
}
spread();
// A building with one property all round it has no way out of its own, so it belongs to that property.
for (const [id, [part]] of parts()) {
  if (things[id].kind === 'protected') continue;
  const round = new Set();
  for (const i of part) for (const j of beside(i)) if (owner[j] !== id) round.add(owner[j]);
  const [host] = round;
  if (round.size !== 1 || host <= 0 || things[host].kind === 'protected') continue;
  for (const i of part) owner[i] = host;
  const [a, b] = [stats.get(host) ?? { count: 0, tallestM: 0, name: null }, stats.get(id)];
  if (b) stats.set(host, { count: a.count + b.count, tallestM: Math.max(a.tallestM, b.tallestM), name: a.name ?? b.name });
}
// Cells that only touch at a corner would pinch an outline, so give one of them away.
for (let pass = 0, changed = 1; changed && pass < 20; pass++) {
  changed = 0;
  for (let y = 0; y + 1 < H; y++) for (let x = 0; x + 1 < W; x++) {
    const i = y * W + x;
    const [a, b, c, d] = [owner[i], owner[i + 1], owner[i + W], owner[i + W + 1]];
    if (a === d && a !== b && a !== c && a > 0) { owner[i] = b > 0 || b === ROAD ? b : c; changed++; }
    else if (b === c && b !== a && b !== d && b > 0) { owner[i + 1] = a > 0 || a === ROAD ? a : d; changed++; }
  }
}

// ---- Borders ----
// Two pieces share one border, straightened once, so joining them leaves no gap and no overlap.
const TOLERANCE_M = 1.6;
const NODE = W + 1;
const cell = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? -9 : owner[y * W + x]);
const right = (x, y) => cell(x, y - 1) !== cell(x, y); // is the grid line from (x, y) to (x + 1, y) a border?
const up = (x, y) => cell(x - 1, y) !== cell(x, y);
const exits = (x, y) => [
  ...(x < W && right(x, y) ? [[x + 1, y]] : []), ...(y < H && up(x, y) ? [[x, y + 1]] : []),
  ...(x > 0 && right(x - 1, y) ? [[x - 1, y]] : []), ...(y > 0 && up(x, y - 1) ? [[x, y - 1]] : []),
];
const away = (p, a, b) => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const l = Math.hypot(dx, dy);
  return l ? Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / l : Math.hypot(p[0] - a[0], p[1] - a[1]);
};
function simplify(points) {
  if (points.length < 3) return points;
  let [far, k] = [0, 0];
  for (let i = 1; i < points.length - 1; i++) { const d = away(points[i], points[0], points.at(-1)); if (d > far) [far, k] = [d, i]; }
  return far <= TOLERANCE_M ? [points[0], points.at(-1)] : [...simplify(points.slice(0, k + 1)).slice(0, -1), ...simplify(points.slice(k))];
}
const straight = new Map(); // "corner,direction of the first step" -> straightened border, stored both ways
const key = (a, b) => (a[1] * NODE + a[0]) * 4 + (b[0] > a[0] ? 0 : b[1] > a[1] ? 1 : b[0] < a[0] ? 2 : 3);
function trace(from, first) {
  const chain = [from, first];
  while (exits(...chain.at(-1)).length === 2) {
    const [a, b] = exits(...chain.at(-1));
    const prev = chain.at(-2);
    const next = a[0] === prev[0] && a[1] === prev[1] ? b : a;
    if (chain.at(-1)[0] === from[0] && chain.at(-1)[1] === from[1]) break; // came back round
    chain.push(next);
  }
  let line = simplify(chain);
  if (line[0][0] === line.at(-1)[0] && line[0][1] === line.at(-1)[1]) { // an island: split at its far corner
    const k = chain.reduce((m, p, i) => (Math.hypot(p[0] - from[0], p[1] - from[1]) > Math.hypot(chain[m][0] - from[0], chain[m][1] - from[1]) ? i : m), 0);
    line = [...simplify(chain.slice(0, k + 1)).slice(0, -1), ...simplify(chain.slice(k))];
  }
  straight.set(key(chain[0], chain[1]), { line, last: chain.at(-1) });
  straight.set(key(chain.at(-1), chain.at(-2)), { line: [...line].reverse(), last: chain[0] });
}
for (let y = 0; y <= H; y++) for (let x = 0; x <= W; x++) {
  const e = exits(x, y);
  if (e.length > 2) for (const n of e) if (!straight.has(key([x, y], n))) trace([x, y], n);
}
/** The outline of a piece, then the outlines of anything it goes all the way round. Made of shared borders. */
function outline(part, id) {
  const edges = new Map(); // corner -> next corner, piece on the left
  const put = (a, b) => edges.set(a[1] * NODE + a[0], [a, b]);
  for (const i of part) {
    const [x, y] = [i % W, Math.floor(i / W)];
    if (cell(x, y - 1) !== id) put([x, y], [x + 1, y]);
    if (cell(x + 1, y) !== id) put([x + 1, y], [x + 1, y + 1]);
    if (cell(x, y + 1) !== id) put([x + 1, y + 1], [x, y + 1]);
    if (cell(x - 1, y) !== id) put([x, y + 1], [x, y]);
  }
  const loops = [];
  const left = new Set(edges.keys());
  while (left.size) {
    const loop = [];
    let c = left.values().next().value;
    while (left.delete(c)) { const [a, b] = edges.get(c); loop.push(a); c = b[1] * NODE + b[0]; }
    loops.push(loop);
  }
  const straightened = (loop) => {
    const start = loop.findIndex((p) => exits(...p).length > 2);
    if (start < 0) {
      // Both sides of an island's edge have to find the same line, so it always starts at its lowest corner.
      const k = loop.reduce((m, p, i) => (p[1] * NODE + p[0] < loop[m][1] * NODE + loop[m][0] ? i : m), 0);
      const [from, to] = [loop[k], loop[(k + 1) % loop.length]];
      if (!straight.has(key(from, to))) trace(from, to);
      return straight.get(key(from, to)).line.slice(0, -1);
    }
    const out = [];
    let at = loop[start];
    do {
      const { line: l, last } = straight.get(key(at, edges.get(at[1] * NODE + at[0])[1]));
      out.push(...l.slice(0, -1));
      at = last;
    } while (at[0] !== loop[start][0] || at[1] !== loop[start][1]);
    return out;
  };
  loops.sort((a, b) => areaOf(b) - areaOf(a));
  return loops.filter((l, i) => i === 0 || areaOf(l) > 20).map(straightened).filter((r) => r.length > 2);
}

const features = [];
const count = {};
for (const [id, [part]] of parts()) {
  const thing = things[id];
  const loops = outline(part, id);
  if (!loops.length) continue;
  const props = { id: thing.osm, kind: thing.kind, name: thing.name ?? stats.get(id)?.name ?? null, areaM2: Math.round(loops.reduce((m2, l, i) => (i ? m2 - areaOf(l) : areaOf(l)), 0)) };
  if (thing.kind !== 'protected') {
    // Which named road it meets, and along how many metres.
    const touch = new Map();
    for (const i of part) for (const j of [i - 1, i + 1, i - W, i + W]) if (roadAt[j]) touch.set(roadAt[j], (touch.get(roadAt[j]) ?? 0) + 1);
    const byName = new Map();
    for (const [k, n] of touch) { const p = roads[k - 1].properties; const key = p.name ?? ''; byName.set(key, (byName.get(key) ?? 0) + n * (p.name ? 1 : 0.5)); }
    const [road, frontM] = [...byName].reduce((a, b) => (b[1] > a[1] ? b : a), [null, 0]);
    const s = stats.get(id);
    Object.assign(props, { road: road || null, roadTh: roads.find((r) => road && r.properties.name === road && r.properties.nameTh)?.properties.nameTh ?? null, frontM: Math.round(frontM), buildings: s?.count ?? 0, tallestM: s?.tallestM || null });
    if (thing.kind === 'empty') {
      const covered = part.reduce((n, i) => n + built[i], 0);
      let [rim, park] = [0, 0];
      for (const i of part) for (const j of beside(i)) {
        if (owner[j] === id) continue;
        rim++;
        if (owner[j] > 0 && ['park', 'government'].includes(things[owner[j]].why)) park++;
      }
      props.look = thing.look;
      if (park > rim * 0.25 || STATE_LAND.has(thing.osm)) { props.kind = 'protected'; props.why = 'public'; delete props.look; }
      else if (covered > part.length * 0.1 || props.areaM2 < 300 || frontM < 6) { props.kind = 'taken'; delete props.look; props.open = true; } // strips and yards
    }
    if (thing.site) props.site = true;
  } else props.why = thing.why;
  count[props.kind + (props.look ? ` ${props.look}` : props.why ? ` ${props.why}` : '')] = (count[props.kind + (props.look ? ` ${props.look}` : props.why ? ` ${props.why}` : '')] ?? 0) + 1;
  features.push({ type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: loops.map((l) => [...l, l[0]].map(toMap)) } });
}
const body = JSON.stringify({
  type: 'FeatureCollection',
  metadata: { source: 'OpenStreetMap contributors', license: 'ODbL 1.0', osmTimestamp: raw.osm3s.timestamp_osm_base, note: 'Estimated outlines, not title deeds.' },
  features,
});
await writeFile(new URL('land.geojson', DATA), body);
// The app needs to know which lanes are private too, so the mark goes back into the roads file.
const roadsFile = JSON.parse(await readFile(new URL('roads.geojson', DATA), 'utf8'));
await writeFile(new URL('roads.geojson', DATA), JSON.stringify({ ...roadsFile, features: roads }));
console.log(`${roads.filter((f) => f.properties.private).length} of ${roads.length} roads are private lanes`);
console.log(count, `${features.length} pieces, ${(body.length / 1024).toFixed(0)} KB`);
if (process.argv.includes('--list')) {
  for (const f of features.filter((x) => x.properties.kind !== 'taken').sort((a, b) => a.properties.kind.localeCompare(b.properties.kind) || b.properties.areaM2 - a.properties.areaM2)) {
    const p = f.properties;
    console.log(p.id, p.kind, p.look ?? p.why, p.areaM2, `${f.geometry.coordinates[0].length - 1}c`, p.road ?? '-', p.frontM ?? '', p.name ?? '', f.geometry.coordinates[0][0].map((v) => v.toFixed(5)).join());
  }
}
