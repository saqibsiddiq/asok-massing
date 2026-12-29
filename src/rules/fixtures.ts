// Hand-built designs that comply with every rule. Metres, road along y = 0, plot above it.
import { rect } from '../geom/fixtures.ts';
import type { Region, Ring } from '../geom/types.ts';
import { makeSite } from './site.ts';
import type { SiteOptions } from './site.ts';
import type { Building, EdgeKind, Floor, FloorUse, Proposal, RoadInfo, Site } from './types.ts';

export const box = (x0: number, y0: number, x1: number, y1: number): Region =>
  [{ outer: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], holes: [] }];

export const road = (rowWidthM: number, extra: Partial<RoadInfo> = {}): EdgeKind => ({
  kind: 'road', road: { name: 'Road', rowWidthM, widthSource: 'user', continuity: 'user-confirmed', ...extra },
});
export const side = (wall: 'openings' | 'blank' = 'openings'): EdgeKind => ({ kind: 'neighbour', wall });

export function site(ring: Ring, kinds: EdgeKind[], options: Partial<SiteOptions> = {}): Site {
  const made = makeSite(ring, kinds, {
    use: 'condo', retailKind: 'commercial', condoUnitM2: 45, roomM2: 30, floorCapM2: Infinity, subdividedFromLarger: false,
    station: null, governingEdge: 0, zone: { id: 'P5', limits: 'P5', sure: true, borderM: null, name: null }, water: [], ...options,
  });
  if (!made) throw new Error('The fixture has no road');
  return made;
}

/** Stacks floors on one plate. `uses` runs from the ground up. */
export function tower(
  id: string, plate: Region, uses: readonly FloorUse[], groundM: number, typicalM: number, upstandM: number,
): Building {
  let z0 = 0;
  const floors = uses.map((use, index): Floor => {
    const heightM = index === 0 ? groundM : typicalM;
    const floor = { index, z0, heightM, plate, use };
    z0 += heightM;
    return floor;
  });
  return { id, floors, deckM: z0, topM: z0 + upstandM };
}

export const floors = (use: FloorUse, n: number): FloorUse[] => Array<FloorUse>(n).fill(use);

/** 40 x 50 m plot on a 30 m road: 20-storey condo inside a 6 m fire road, planting at the rear. */
export const highSite = (options: Partial<SiteOptions> = {}, front = road(30)) =>
  site(rect(40, 50), [front, side(), side(), side()], options);

export function highPlan(): Proposal {
  const ring: Region = [{ outer: rect(40, 50), holes: [[[6, 6], [6, 44], [34, 44], [34, 6]]] }];
  return {
    regime: 'high',
    buildings: [tower('T', box(6, 6, 34, 33), ['lobby', ...floors('parking', 5), ...floors('residential', 14)], 4.5, 3.2, 1)],
    ground: { fireRoad: ring, planted: box(6, 33, 34, 44), drive: [], rearPassage: [], basement: [] },
  };
}

/** 80 x 45 m plot on a 30 m road: two six-storey office blocks 6 m apart, 11,424 m2 together. */
export const lowSite = (options: Partial<SiteOptions> = {}, front = road(30), wall = side()) =>
  site(rect(80, 45), [front, wall, side(), side()], { use: 'office', ...options });

export function lowPlan(): Proposal {
  const uses = ['lobby', ...floors('parking', 2), ...floors('office', 3)] as FloorUse[];
  return {
    regime: 'low',
    buildings: [
      tower('L', box(3, 2, 37, 30), uses, 4.5, 3.6, 0.4), tower('R', box(43, 2, 77, 30), uses, 4.5, 3.6, 0.4),
    ],
    ground: { fireRoad: [], drive: [], planted: box(3, 32, 77, 42), rearPassage: box(3, 30, 77, 32), basement: [] },
  };
}
