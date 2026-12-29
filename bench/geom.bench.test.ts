// Gate 2 benchmark: one simulated drag frame of geometry on a 12-vertex concave plot.
// Vertex positions and the road width change every frame, so nothing is reused between frames.
import { expect, it } from 'vitest';
import { regionArea } from '../src/geom/boolean.ts';
import { CONCAVE_12, mulberry32 } from '../src/geom/fixtures.ts';
import { legalRoadSetback, makeHeightPlane } from '../src/geom/heightPlane.ts';
import { insetPlot } from '../src/geom/offset.ts';
import { preparePlot } from '../src/geom/plot.ts';
import { makeFrame, toLngLat } from '../src/geom/projection.ts';
import { ringEdges } from '../src/geom/ring.ts';
import { triangulate } from '../src/geom/triangulate.ts';
import type { LngLat, Region } from '../src/geom/types.ts';

const FRAMES = 2000;
const LIMIT_MS = 10;
const LOW_TOPS = Array.from({ length: 7 }, (_, i) => 4.5 + 3 * i);
const HIGH_TOPS = Array.from({ length: 32 }, (_, i) => 4.5 + 3.2 * i);

const frame = makeFrame([100.5603, 13.737]);

function dragFrame(vertices: readonly LngLat[], roadWidthM: number) {
  const plot = preparePlot(frame, vertices, vertices.map((_, i) => i === 0));
  if (!plot.ok) throw new Error(plot.problem);
  const edges = ringEdges(plot.ring);
  const roadChain = edges.filter((_, i) => plot.edgeData[i]);
  const regionsFor = (road: number, side: number, tops: number[], capM?: number): Region[] => {
    const base = insetPlot(plot.ring, plot.edgeData.map((isRoad) => (isRoad ? road : side)));
    const plane = makeHeightPlane({ base, roadChain, roadWidthM, roadSetbackM: road, capM });
    return tops.map((top) => plane.regionAtTop(top));
  };
  const envelopes = () => [
    regionsFor(legalRoadSetback(roadWidthM), 3, LOW_TOPS, 23),
    regionsFor(6, 6, HIGH_TOPS),
  ];
  const floors = envelopes().flat();
  let areaM2 = 0;
  let triangles = 0;
  for (const region of floors) {
    areaM2 += regionArea(region);
    for (const polygon of region) triangles += triangulate(polygon).indices.length / 3;
  }
  return { areaM2, triangles, distinct: new Set(floors).size };
}

it(`solves a drag frame in under ${LIMIT_MS} ms at p95`, () => {
  const random = mulberry32(12);
  const times: number[] = [];
  let distinct = 0;
  for (let i = 0; i < FRAMES; i++) {
    const moved = CONCAVE_12.map(([x, y]) =>
      toLngLat(frame, [x + 2 * random() - 1, y + 2 * random() - 1]));
    const width = 12 + 4 * random(); // narrow road: most floors need their own step back
    const start = performance.now();
    const out = dragFrame(moved, width);
    times.push(performance.now() - start);
    expect(out.areaM2).toBeGreaterThan(0);
    distinct += out.distinct;
  }
  const first = times[0];
  const coldP95 = [...times.slice(0, 60)].sort((a, b) => a - b)[56];
  const sorted = [...times].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(FRAMES - 1, Math.ceil(q * FRAMES) - 1)];
  const ms = (v: number) => `${v.toFixed(2)} ms`;
  console.log(
    `12-vertex concave plot, ${FRAMES} frames, warm-up included, ` +
    `${LOW_TOPS.length + HIGH_TOPS.length} floor regions per frame (${(distinct / FRAMES).toFixed(1)} distinct)\n` +
    `p50 ${ms(at(0.5))} | p95 ${ms(at(0.95))} | p99 ${ms(at(0.99))} | max ${ms(at(1))}\n` +
    `first frame ${ms(first)} | p95 of first 60 frames ${ms(coldP95)}`,
  );
  expect(at(0.95)).toBeLessThan(LIMIT_MS);
});
