import { expect, it } from 'vitest';
import { L_SHAPE } from './fixtures.ts';
import { preparePlot } from './plot.ts';
import { makeFrame, toLngLat } from './projection.ts';

const frame = makeFrame([100.5603, 13.737]);
const onMap = L_SHAPE.map((p) => toLngLat(frame, p));

it('recovers the drawn plot exactly on the grid', () => {
  const plot = preparePlot(frame, onMap, ['road', 'b', 'c', 'd', 'e', 'f']);
  expect(plot).toEqual({ ok: true, ring: L_SHAPE, edgeData: ['road', 'b', 'c', 'd', 'e', 'f'] });
});

it('gives the same road edge whichever way the user drew the plot', () => {
  // Reversed, the road edge (vertex 0 to 1) is the one between the last two vertices.
  const plot = preparePlot(frame, [...onMap].reverse(), ['e', 'd', 'c', 'b', 'road', 'f']);
  if (!plot.ok) throw new Error(plot.problem);
  const i = plot.edgeData.indexOf('road');
  expect([plot.ring[i], plot.ring[(i + 1) % 6]]).toEqual([[0, 0], [60, 0]]);
});

it('reports a crossing plot', () => {
  const crossed = [onMap[0], onMap[2], onMap[1], onMap[4]];
  expect(preparePlot(frame, crossed, [0, 1, 2, 3])).toEqual({ ok: false, problem: 'SELF_INTERSECTING' });
});
