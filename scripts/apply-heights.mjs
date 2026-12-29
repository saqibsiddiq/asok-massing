// Puts published heights on well-known buildings in public/data/buildings.geojson. Safe to run twice.
//   node scripts/apply-heights.mjs
import { readFile, writeFile } from 'node:fs/promises';

const STOREY_M = 3.2;
const FILE = new URL('../public/data/buildings.geojson', import.meta.url);
const { buildings } = JSON.parse(await readFile(new URL('published-heights.json', import.meta.url), 'utf8'));
const data = JSON.parse(await readFile(FILE, 'utf8'));
for (const b of buildings) {
  const found = data.features.find((f) => f.properties.id === b.id);
  if (!found) throw new Error(`${b.name} (${b.id}) is not in the building data`);
  const height = b.heightM ?? Math.round(b.floors * STOREY_M * 10) / 10;
  console.log(`${b.name}: ${found.properties.height} m to ${height} m`);
  Object.assign(found.properties, { height, heightSource: 'published' });
}
await writeFile(FILE, JSON.stringify(data));
