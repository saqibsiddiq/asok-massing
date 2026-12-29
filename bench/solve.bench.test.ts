// Everything a drag frame computes before drawing: the envelope alone (Gate 4) and with the shown design
// (Gate 5), on a 12-vertex concave plot whose
// two roads crease the envelope, which is the slow case for its mesh.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { CONCAVE_12, mulberry32 } from '../src/geom/fixtures.ts';
import { makeFrame, toLngLat } from '../src/geom/projection.ts';
import { road, side } from '../src/rules/fixtures.ts';
import { makeSurroundings } from '../src/rules/surroundings.ts';
import { DETAIL, emptyMesh, fillEnvelopeMesh } from '../src/solve/envelopeMesh.ts';
import { moveVertex, newProject } from '../src/solve/input.ts';
import { solve } from '../src/solve/solve.ts';
import type { DesignId } from '../src/solve/solve.ts';
import { buildMassing } from '../src/render/massing.ts';
import type { UseType } from '../src/rules/types.ts';

const FRAMES = 1200;
const LIMIT_MS = 10;
const TERRACES_MS = 16; // terraces start from a finished tower, so they get one whole screen frame

const cases: [string, DesignId[], UseType][] = [
  ['envelope only', [], 'condo'], ['with design A', ['A'], 'condo'], ['with design B', ['B'], 'condo'], ['with design C', ['C'], 'condo'],
  ['shops and homes, design A', ['A'], 'mixed'],
];
it.each(cases)(`solves and meshes a drag frame fast enough at p95: %s`, (name, designs, use) => {
  const frame = makeFrame([100.5603, 13.737]);
  const features = (name: string) => JSON.parse(readFileSync(`public/data/${name}.geojson`, 'utf8')).features;
  const stations = features('stations');
  const around = makeSurroundings(frame, features('zones'), features('water'));
  const start = { ...newProject(CONCAVE_12.map((p) => toLngLat(frame, p)), (i) =>
    (i === 0 ? road(30, { name: 'A' }) : i === 6 ? road(12, { name: 'B' }) : side())), use };
  const random = mulberry32(12);
  const mesh = emptyMesh();
  const times: number[] = [];
  let triangles = 0;
  for (let i = 0; i < FRAMES; i++) {
    const vertex = i % CONCAVE_12.length;
    const [x, y] = CONCAVE_12[vertex];
    const to = toLngLat(frame, [x + 2 * random() - 1, y + 2 * random() - 1]);
    const t = performance.now();
    const s = solve(moveVertex(start, vertex, to), { frame, stations, around }, designs);
    if (!s.ok) throw new Error(s.problem);
    const shown = s.c ?? s.a ?? s.b; // the envelope that goes with the design on screen
    const envelope = shown?.ok && shown.design.regime === 'low' ? s.low : s.high ?? s.low;
    for (const r of s.c ? [s.c] : [s.a, s.b]) if (r?.ok) buildMassing(r.design);
    fillEnvelopeMesh(envelope.base, envelope.maxTopAt, mesh, DETAIL.live);
    times.push(performance.now() - t);
    triangles += mesh.positions.length / 9;
  }
  times.sort((a, b) => a - b);
  const at = (q: number) => `${times[Math.ceil(q * FRAMES) - 1].toFixed(2)} ms`;
  console.log(`${name}: solve + mesh, ${FRAMES} frames, ${Math.round(triangles / FRAMES)} triangles on average\n` +
    `p50 ${at(0.5)} | p95 ${at(0.95)} | p99 ${at(0.99)} | max ${at(1)}`);
  expect(times[Math.ceil(0.95 * FRAMES) - 1]).toBeLessThan(designs.includes('C') ? TERRACES_MS : LIMIT_MS);
});
