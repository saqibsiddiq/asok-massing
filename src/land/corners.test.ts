import { expect, it } from 'vitest';
import { lngLatToUtm } from '../geom/projection.ts';
import type { LngLat } from '../geom/types.ts';
import { readCorners } from './corners.ts';

const corners: LngLat[] = [[100.5601, 13.7371], [100.5605, 13.7371], [100.5605, 13.7375], [100.5601, 13.7375]];
const same = (text: string) => {
  const got = readCorners(text)!;
  expect(got).toHaveLength(4);
  got.forEach((p, i) => { expect(p[0]).toBeCloseTo(corners[i][0], 6); expect(p[1]).toBeCloseTo(corners[i][1], 6); });
};

it('reads degrees in either order, with or without corner numbers', () => {
  same(corners.map(([lng, lat]) => `${lat}, ${lng}`).join('\n'));
  same(corners.map(([lng, lat], i) => `P${i + 1}\t${lng}\t${lat}`).join('\n'));
  same(corners.map(([lng, lat]) => `(${lat} ${lng})`).join('; '));
});
it('reads UTM, with commas in the thousands too', () => {
  const utm = corners.map(lngLatToUtm);
  same(utm.map(([e, n], i) => `${i + 1}, ${e.toFixed(3)}, ${n.toFixed(3)}`).join('\n'));
  same(utm.map(([e, n]) => `${n.toLocaleString('en-US', { maximumFractionDigits: 3 })} ${e.toLocaleString('en-US', { maximumFractionDigits: 3 })}`).join('\n'));
});
it('reads GeoJSON and KML, and drops the corner that closes them', () => {
  const closed = [...corners, corners[0]];
  same(JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { size: [1, 2, 3] }, geometry: { type: 'Polygon', coordinates: [closed] } }] }));
  same(`<kml><Polygon><coordinates>\n${closed.map((p) => `${p.join()},0`).join(' ')}\n</coordinates></Polygon></kml>`);
});
it('gives nothing for text without three corners', () => {
  for (const text of ['', 'hello', '13.7, 100.5', '{"type":', '1 2\n3 4\n5 6', '{}']) expect(readCorners(text)).toBeNull();
});
