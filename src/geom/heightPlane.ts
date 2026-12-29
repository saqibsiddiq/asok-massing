import { keepAway } from './offset.ts';
import { distanceToChain } from './ring.ts';
import type { Region, Segment, Vec2 } from './types.ts';

/** Low-regime road setback from road width W. See BLUEPRINT.md section 1.3. */
export function legalRoadSetback(widthM: number): number {
  if (widthM < 10) return Math.max(0, 6 - widthM / 2);
  if (widthM <= 20) return widthM / 10;
  return 2;
}

export interface HeightPlane {
  /** Highest legal top at a point: twice its distance to the far side of the road. */
  maxTopAt(p: Vec2): number;
  /** The road setback a part of the building needs when its top is at `topM`. */
  roadSetbackFor(topM: number): number;
  /** Where a part of the building with its top at `topM` may stand. */
  regionAtTop(topM: number): Region;
}

export interface HeightPlaneInput {
  base: Region; // already inset by every edge's setback
  roadChain: readonly Segment[]; // the governing road's edges only
  roadWidthM: number;
  roadSetbackM: number; // the setback already applied to the chain
  capM?: number; // exclusive upper limit on the top, e.g. 23 in the low regime
}

export function makeHeightPlane(input: HeightPlaneInput): HeightPlane {
  const { base, roadChain, roadWidthM, roadSetbackM, capM = Infinity } = input;
  if (!roadChain.length) throw new Error('The height plane needs a road edge');
  if (!(roadWidthM > 0)) throw new Error('The height plane needs a road width');

  const cache = new Map<number, Region>();
  const roadSetbackFor = (topM: number) => Math.max(roadSetbackM, topM / 2 - roadWidthM);

  return {
    maxTopAt: (p) => Math.min(capM, 2 * (roadWidthM + distanceToChain(p, roadChain))),
    roadSetbackFor,
    regionAtTop(topM) {
      if (topM >= capM) return [];
      const metres = roadSetbackFor(topM);
      if (metres <= roadSetbackM) return base; // the base already keeps this distance
      let region = cache.get(metres);
      if (!region) {
        region = keepAway(base, roadChain.map((edge) => ({ edge, metres })));
        cache.set(metres, region);
      }
      return region;
    },
  };
}
