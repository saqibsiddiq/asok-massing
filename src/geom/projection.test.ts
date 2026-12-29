import { describe, expect, it } from 'vitest';
import {
  lngLatToMercator, lngLatToUtm, makeFrame, toLngLat, toLocal, utmToLngLat,
} from './projection.ts';
import type { LngLat, Vec2 } from './types.ts';

const ASOK: LngLat = [100.5603, 13.737];

/** Snyder's transverse Mercator series, written out here so proj4 is checked by something else. */
function snyderUtm47([lng, lat]: LngLat): Vec2 {
  const a = 6378137;
  const f = 1 / 298.257223563;
  const e2 = f * (2 - f);
  const ep2 = e2 / (1 - e2);
  const phi = (lat * Math.PI) / 180;
  const N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const T = Math.tan(phi) ** 2;
  const C = ep2 * Math.cos(phi) ** 2;
  const A = ((lng - 99) * Math.PI * Math.cos(phi)) / 180;
  const M =
    a * ((1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * phi -
      ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * phi) +
      ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * phi) -
      ((35 * e2 ** 3) / 3072) * Math.sin(6 * phi));
  const x = N * (A + ((1 - T + C) * A ** 3) / 6 +
    ((5 - 18 * T + T ** 2 + 72 * C - 58 * ep2) * A ** 5) / 120);
  const y = M + N * Math.tan(phi) * (A ** 2 / 2 + ((5 - T + 9 * C + 4 * C ** 2) * A ** 4) / 24 +
    ((61 - 58 * T + T ** 2 + 600 * C - 330 * ep2) * A ** 6) / 720);
  return [500000 + 0.9996 * x, 0.9996 * y];
}

describe('WGS84 <-> UTM 47N', () => {
  it('agrees with an independent formula to 1 mm across the site area', () => {
    for (const p of [ASOK, [100.55, 13.7285], [100.572, 13.7475]] as LngLat[]) {
      const [x, y] = lngLatToUtm(p);
      const [ex, ey] = snyderUtm47(p);
      expect(Math.hypot(x - ex, y - ey)).toBeLessThan(0.001);
    }
  });

  it('round-trips to well under 1 mm', () => {
    const utm = lngLatToUtm(ASOK);
    const back = lngLatToUtm(utmToLngLat(utm));
    expect(Math.hypot(back[0] - utm[0], back[1] - utm[1])).toBeLessThan(1e-5);
  });
});

describe('site frame', () => {
  const frame = makeFrame(ASOK);

  it('anchors on whole metres and round-trips local points', () => {
    expect(frame.anchorUtm.every(Number.isInteger)).toBe(true);
    const back = toLocal(frame, toLngLat(frame, [37.123, -81.456]));
    expect(back[0]).toBeCloseTo(37.123, 5);
    expect(back[1]).toBeCloseTo(-81.456, 5);
  });

  it('turns grid north 0.371 degrees clockwise of true north', () => {
    const m = frame.localToMercator;
    const phi = (ASOK[1] * Math.PI) / 180;
    const expected = Math.atan(Math.tan(((ASOK[0] - 99) * Math.PI) / 180) * Math.sin(phi));
    const eastPerNorth = m[4] / m[0]; // both measured along Mercator x, so its stretch cancels
    expect(Math.asin(eastPerNorth)).toBeCloseTo(expected, 5);
    expect((expected * 180) / Math.PI).toBeCloseTo(0.371, 3);
  });

  it('stretches north-south 0.64% more than east-west', () => {
    const m = frame.localToMercator;
    expect(-m[5] / m[0]).toBeCloseTo(1.0064, 3);
  });

  it('places points within 5 mm of their true Mercator position 300 m from the anchor', () => {
    const m = frame.localToMercator;
    const metresPerUnit = 1 / Math.hypot(m[0], m[1]);
    for (const p of [[300, 0], [0, 300], [-300, 0], [0, -300], [212, 212]] as Vec2[]) {
      const x = m[0] * p[0] + m[4] * p[1] + m[12];
      const y = m[1] * p[0] + m[5] * p[1] + m[13];
      const truth = lngLatToMercator(toLngLat(frame, p));
      expect(Math.hypot(x - truth[0], y - truth[1]) * metresPerUnit).toBeLessThan(0.005);
    }
  });

  it('needs both corrections: each one alone is worth over 0.6 m per 100 m', () => {
    const m = frame.localToMercator;
    const truth = lngLatToMercator(toLngLat(frame, [0, 100]));
    const errorOf = (x: number, y: number) =>
      Math.hypot(m[12] + x - truth[0], m[13] + y - truth[1]) / m[0];
    expect(errorOf(0, 100 * m[5])).toBeCloseTo(0.65, 2); // no rotation
    expect(errorOf(100 * m[4], -100 * m[0])).toBeCloseTo(0.63, 1); // one scale for both axes
  });
});
