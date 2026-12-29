// What a rule looks like on the building: the plane, strip or floors it is about, for the design on the map.
import { subtract } from '../geom/boolean.ts';
import { keepAway } from '../geom/offset.ts';
import { ringEdges } from '../geom/ring.ts';
import type { Region, Segment, Vec2 } from '../geom/types.ts';
import { heightFronts } from '../rules/checks.ts';
import * as L from '../rules/limits.ts';
import { direction, extentAlong, gapToChain, mergeAll } from '../rules/measure.ts';
import type { FloorUse, Proposal, RoadFront, RuleId, Site } from '../rules/types.ts';
import { triangulate } from '../geom/triangulate.ts';
import { pushPrism } from './prism.ts';

/** Triangles, lines (six numbers each), and a few words for a spot on the ground. */
export interface RuleMark { fill: number[]; lines: number[]; label: { at: Vec2; text: string } | null }
type P3 = readonly [number, number, number];

const GROUND_Z = 0.55; // just above the ground plan
const LAYER_M = 3.2; // a storey, for piling up the land
const metres = (v: number) => `${Number(v.toFixed(1))} m`;

export const emptyMark = (): RuleMark => ({ fill: [], lines: [], label: null });

const flat = (mark: RuleMark, region: Region, z = GROUND_Z) => {
  for (const p of region) {
    const { coords, indices } = triangulate(p);
    for (const i of indices) mark.fill.push(coords[2 * i], coords[2 * i + 1], z);
  }
  outline(mark, region, z);
};
const line = (mark: RuleMark, a: P3, b: P3) => mark.lines.push(...a, ...b);
const outline = (mark: RuleMark, region: Region, z: number) => {
  for (const p of region) for (const [a, b] of [p.outer, ...p.holes].flatMap(ringEdges)) line(mark, [...a, z], [...b, z]);
};
const quad = (mark: RuleMark, a: P3, b: P3, c: P3, d: P3) => {
  mark.fill.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) line(mark, p, q);
};
const middle = ([a, b]: Segment): Vec2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const lengthOf = ([a, b]: Segment) => Math.hypot(b[0] - a[0], b[1] - a[1]);
/** The straight part of a road that stands for the rest of it. */
const main = (chain: readonly Segment[]) => chain.reduce((x, y) => (lengthOf(y) > lengthOf(x) ? y : x));

/** The slope the building has to stay under, from the far side of the road to just past where it touches the building. */
function heightPlane(mark: RuleMark, site: Site, { buildings }: Proposal): void {
  let worst: { front: RoadFront; allowed: number; top: number; gap: number } | null = null;
  for (const b of buildings) {
    const highest = new Map<Region, number>();
    for (const f of b.floors) highest.set(f.plate, Math.max(highest.get(f.plate) ?? 0, f.z0 + f.heightM + b.topM - b.deckM));
    for (const front of heightFronts(site, mergeAll(b.floors.map((f) => f.plate)))) {
      for (const [plate, top] of highest) {
        const gap = gapToChain(plate, front.chain);
        const allowed = 2 * (front.road.rowWidthM + gap);
        if (!worst || allowed - top < worst.allowed - worst.top) worst = { front, allowed, top, gap };
      }
    }
  }
  if (!worst) return;
  const { front: { road, chain }, allowed, gap } = worst;
  const edge = main(chain);
  const u = direction(edge);
  const n: Vec2 = [-u[1], u[0]]; // into the plot
  const start = edge[0][0] * n[0] + edge[0][1] * n[1];
  const whole = mergeAll(buildings.flatMap((b) => b.floors.map((f) => f.plate)));
  const [from, to] = extentAlong(whole, u);
  const tallest = Math.max(...buildings.map((b) => b.topM));
  const at = (s: number, t: number): Vec2 => [u[0] * s + n[0] * (start + t), u[1] * s + n[1] * (start + t)];
  const slope = (s: number, t: number): P3 => [...at(s, t), 2 * (road.rowWidthM + t)];
  const [s0, s1, end] = [from - 4, to + 4, Math.max(gap + 4, tallest / 2 - road.rowWidthM + 1)];
  quad(mark, slope(s0, -road.rowWidthM), slope(s1, -road.rowWidthM), slope(s1, end), slope(s0, end));
  line(mark, slope(s0, gap), slope(s1, gap));
  const s = s1; // measured at the side, where the building does not hide it
  line(mark, [...at(s, -road.rowWidthM), GROUND_Z], [...at(s, gap), GROUND_Z]);
  line(mark, [...at(s, gap), GROUND_Z], slope(s, gap));
  mark.label = { at: at(s, (gap - road.rowWidthM) / 2), text: `${metres(road.rowWidthM + gap)} across, so ${metres(allowed)} up` };
}

/** The land between the plot's edges and the line `metresAt` behind each of them. */
function strips(mark: RuleMark, site: Site, metresAt: (i: number) => number): void {
  const plot: Region = [{ outer: site.ring, holes: [] }];
  const offsets = site.edges.flatMap((edge, i) => { const m = metresAt(i); return m > 0 ? [{ edge, metres: m }] : []; });
  if (!offsets.length) return;
  flat(mark, subtract(plot, keepAway(plot, offsets)));
  const widest = offsets.reduce((a, b) => (lengthOf(b.edge) > lengthOf(a.edge) ? b : a));
  mark.label = { at: middle(widest.edge), text: `${metres(widest.metres)} kept clear` };
}

const floorsOf = (mark: RuleMark, { buildings }: Proposal, use: FloorUse) => {
  const none: number[] = [];
  for (const { floors } of buildings) {
    for (let i = 0; i < floors.length;) {
      let j = i;
      while (j < floors.length && floors[j].plate === floors[i].plate && floors[j].use === floors[i].use) j++;
      if (floors[i].use === use) {
        const [z0, z1] = [floors[i].z0, floors[j - 1].z0 + floors[j - 1].heightM];
        for (const p of floors[i].plate) pushPrism(mark.fill, none, p, z0, z1);
        for (let k = i; k < j; k++) outline(mark, floors[k].plate, floors[k].z0);
        outline(mark, floors[i].plate, z1);
      }
      i = j;
    }
  }
};

/** The road in front of the plot, as wide as the law needs or as it is. */
function roadBand(mark: RuleMark, { road, chain }: RoadFront, text: string): void {
  const edge = main(chain);
  const [x, y] = direction(edge);
  const out = ([a, b]: Vec2): Vec2 => [a + y * road.rowWidthM, b - x * road.rowWidthM];
  const up = (p: Vec2): P3 => [...p, GROUND_Z];
  quad(mark, up(edge[0]), up(edge[1]), up(out(edge[1])), up(out(edge[0])));
  mark.label = { at: middle([edge[0], out(edge[1])]), text };
}

/** Shapes for one rule. Empty when the rule has nothing to show on this design. */
export function ruleMark(id: RuleId, site: Site, plan: Proposal, { far }: { far: number }): RuleMark {
  const mark = emptyMark();
  const plot: Region = [{ outer: site.ring, holes: [] }];
  const { ground, buildings } = plan;
  const covered = () => mergeAll(buildings.flatMap((b) => b.floors.map((f) => f.plate)));
  const roads = [...site.fronts].sort((a, b) => b.road.rowWidthM - a.road.rowWidthM);
  switch (id) {
    case 'HEIGHT_2H': heightPlane(mark, site, plan); break;
    case 'FAR': { // the land piled up as often as the law allows, and filled as far as this design goes
      const { farMax } = L.zoneLimits(site);
      for (const p of plot) pushPrism(mark.fill, [], p, 0, Math.min(far, farMax) * LAYER_M);
      for (let k = 0; k <= farMax; k++) outline(mark, plot, Math.max(GROUND_Z, k * LAYER_M));
      mark.label = { at: site.ring[0], text: `Your land ${farMax} times over. This uses ${far.toFixed(1)}` };
      break;
    }
    case 'OSR': case 'OPEN_MIN': flat(mark, subtract(plot, covered())); break;
    case 'PLANTED': flat(mark, ground.planted); break;
    case 'ROAD_SETBACK': strips(mark, site, (i) => { const k = site.kinds[i]; return k.kind === 'road' ? L.roadSetback('low', k.road.rowWidthM) : 0; }); break;
    case 'RATCHADA_STRIP': strips(mark, site, (i) => { const k = site.kinds[i]; return k.kind === 'road' && L.onRatchada(k.road) ? L.RATCHADA_STRIP_M : 0; }); break;
    case 'MR33_PERIMETER': strips(mark, site, () => L.HIGH_PERIMETER_M); break;
    case 'SIDE_OPENINGS': case 'SIDE_BLANK': {
      const wall = id === 'SIDE_BLANK' ? 'blank' : 'openings';
      const tallest = Math.max(...buildings.map((b) => b.topM));
      strips(mark, site, (i) => { const k = site.kinds[i]; return k.kind === 'neighbour' && k.wall === wall ? L.sideSetback(wall, tallest) : 0; });
      break;
    }
    case 'MR33_TRIGGER': flat(mark, plot, L.HIGH_RISE_DECK_M); break;
    case 'MR33_FIRE_ROAD': flat(mark, ground.fireRoad); break;
    case 'MR33_FIRE_ACCESS': flat(mark, subtract(plot, [...covered(), ...ground.planted])); break;
    case 'REAR_PASSAGE': flat(mark, ground.rearPassage); break;
    case 'MR33_ROAD_WIDTH': case 'PLAN_USE_ROAD': roadBand(mark, roads[0], `${metres(roads[0].road.rowWidthM)} wide`); break;
    case 'MR33_FRONTAGE': roadBand(mark, roads[0], `${metres(roads[0].lengthM)} along the road`); break;
    case 'PARKING': floorsOf(mark, plan, 'parking'); break;
    case 'BLOCK_SPACING': outline(mark, covered(), GROUND_Z); break;
    case 'ROAD_FACE_LENGTH': {
      const chain = site.fronts.flatMap((f) => f.chain);
      for (const { outer } of covered()) {
        for (const [a, b] of ringEdges(outer)) {
          const mid = middle([a, b]);
          const [x, y] = direction([a, b]);
          const d = (p: Vec2) => gapToChain([{ outer: [p, p, p], holes: [] }], chain);
          if (d(mid) <= L.ROAD_FACE_MAX_M && d(mid) - d([mid[0] + y * 0.1, mid[1] - x * 0.1]) > 0.07) quad(mark, [...a, 0], [...b, 0], [...b, 4.5], [...a, 4.5]);
        }
      }
      break;
    }
    case 'WATER_SETBACK': {
      const near = site.water.flatMap((w) => w.bank.map((edge) => ({ edge, metres: w.halfM + w.setbackM })));
      if (near.length) flat(mark, subtract(plot, keepAway(plot, near)));
      break;
    }
    case 'ZONE': flat(mark, plot); break;
  }
  return mark;
}
