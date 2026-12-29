import { describe, expect, it } from 'vitest';
import { regionArea, subtract } from '../geom/boolean.ts';
import { L_SHAPE, mulberry32, randomPlot, rect } from '../geom/fixtures.ts';
import { distanceToChain, findRingProblem, signedArea, snapRing } from '../geom/ring.ts';
import type { Ring } from '../geom/types.ts';
import { checkDesign } from '../rules/checks.ts';
import { road, side, site } from '../rules/fixtures.ts';
import { roomsIn } from '../rules/limits.ts';
import type { Site, UseType } from '../rules/types.ts';
import { highRegimeBlock, makeEnvelope } from '../solve/envelope.ts';
import { mostLowShops } from './block.ts';
import { designA, designB, designC, NO_WISH } from './index.ts';
import type { Design, DesignResult } from './index.ts';

const USES: UseType[] = ['condo', 'office', 'retail', 'mixed', 'hotel'];
const TRIANGLE: Ring = [[0, 0], [60, 0], [0, 60]];

function both(s: Site, wish = NO_WISH): { a: DesignResult; b: DesignResult } {
  const block = highRegimeBlock(s);
  return { a: designA(s, block ? null : makeEnvelope(s, 'high'), block, wish), b: designB(s, wish) };
}
const plot = (ring: Ring, roadM: number, use: UseType = 'condo', wall: 'openings' | 'blank' = 'openings') =>
  site(ring, ring.map((_, i) => (i ? side(wall) : road(roadM))), { use });

function unwrap(r: DesignResult): Design {
  if (!r.ok) throw new Error(`${r.reason} ${r.failed.join()}`);
  return r.design;
}

/** Tests the finished shapes again from nothing, and that the building could stand up. */
function audit(s: Site, d: Design) {
  const again = checkDesign(s, d);
  expect(again.checks.filter((c) => c.status === 'fail')).toEqual([]);
  expect(again.metrics).toEqual(d.metrics);
  for (const b of d.buildings) {
    b.floors.forEach((f, i) => {
      expect(f.index).toBe(i);
      expect(f.z0).toBeCloseTo(i ? b.floors[i - 1].z0 + b.floors[i - 1].heightM : 0, 6);
      // A floor may only overhang the vehicle passage, which ends 5 m above the ground.
      if (i > 0 && b.floors[i - 1].z0 >= 5) expect(regionArea(subtract(f.plate, b.floors[i - 1].plate))).toBeLessThan(0.5);
    });
    expect(b.deckM).toBeCloseTo(b.floors.at(-1)!.z0 + b.floors.at(-1)!.heightM, 6);
  }
}

describe('the blueprint plots', () => {
  // [name, plot, road width, FAR range of A, FAR range of B, whether A is a tower], condo
  const cases: [string, Ring, number, [number, number], [number, number], boolean][] = [
    ['40 x 50 on a 30 m road', rect(40, 50), 30, [9.8, 10], [4.6, 4.9], true],
    ['40 x 50 on a 16 m road', rect(40, 50), 16, [8.8, 9.2], [4.6, 4.9], true],
    ['40 x 50 on an 8 m road', rect(40, 50), 8, [4.6, 4.9], [4.6, 4.9], false],
    ['L-shape on a 30 m road', L_SHAPE, 30, [9.6, 10], [4, 4.9], true],
    ['triangle on a 30 m road', TRIANGLE, 30, [7.7, 8.9], [4.4, 4.9], true],
    ['20 x 30 on a 30 m road', rect(20, 30), 30, [3.5, 4.3], [3.5, 4.3], false],
    ['80 x 100 on a 30 m road', rect(80, 100), 30, [9.7, 10], [4.6, 4.9], true],
  ];
  it.each(cases)('%s', (_, ring, width, farA, farB, tower) => {
    const { a, b } = both(plot(ring, width));
    const [da, db] = [unwrap(a), unwrap(b)];
    expect(da.regime).toBe(tower ? 'high' : 'low');
    expect(da.note === null).toBe(tower);
    expect(db.regime).toBe('low');
    for (const [d, [lo, hi]] of [[da, farA], [db, farB]] as const) {
      expect(d.metrics.far).toBeGreaterThan(lo);
      expect(d.metrics.far).toBeLessThanOrEqual(hi);
    }
  });

  it.each(cases)('%s passes its own checks for every use and wall type', (_, ring, width) => {
    for (const use of USES) {
      for (const wall of ['openings', 'blank'] as const) {
        const s = plot(ring, width, use, wall);
        const { a, b } = both(s);
        audit(s, unwrap(a));
        audit(s, unwrap(b));
      }
    }
  });
});

/** The most floor space any podium and tower with up to two step-backs can hold on a w x d rectangle. */
function exhaustive(w: number, d: number, W: number, use: UseType): number {
  const land = w * d;
  const [podiumM, towerM] = { condo: [3.2, 3.2], office: [4, 4], retail: [4.5, 4], mixed: [3.2, 3.2], hotel: [3.6, 3.6] }[use];
  const housing = use !== 'office' && use !== 'retail';
  const most = Math.min(10 * land, W < 18 ? 30000 : Infinity);
  let best = 0;
  // Offices and shops need less planting when they are smaller, so each size limit is searched by itself.
  for (const cap of housing ? [most] : Array.from({ length: 13 }, (_, i) => most * (1 - i / 40))) {
    const planted = 0.5 * Math.max((housing ? 0.3 : 0.1) * land, 0.03 * cap);
    for (const cut of ['front', 'rear', 'side']) {
      for (const inset of [0, 1.5, 3, 4.5, 6]) {
        for (let podiumFloors = 2; podiumFloors <= 7; podiumFloors++) {
          let [cw, cd, front] = [w - 12, d - 12, 6];
          if (cut === 'side') cw -= planted / cd;
          else {
            // The 12 m way in for fire engines runs along one side: 6 m of it is ring, 6 m is lost to planting.
            const t = planted / (cut === 'front' ? cw - 6 : cw);
            cd -= t;
            if (cut === 'front') front += t;
          }
          const areas: number[] = [];
          for (let k = 1; ; k++) {
            const top = 4.5 + (podiumFloors - 1) * podiumM + k * towerM + 1;
            const depth = front + cd - inset - Math.max(front + inset, top / 2 - W);
            const area = depth * (cw - 2 * inset);
            if (depth < 12 || cw - 2 * inset < 12 || area < 250 || k > 90) break;
            areas.push(area);
          }
          for (let n = 1; n <= areas.length; n++) {
            for (let j = 0; j < n; j++) {
              for (let i = 0; i <= j; i++) {
                const gfa = podiumFloors * cw * cd + (i && i * areas[i - 1]) +
                  (j > i ? (j - i) * areas[j - 1] : 0) + (n - j) * areas[n - 1];
                if (gfa <= cap && gfa > best) best = gfa;
              }
            }
          }
        }
      }
    }
  }
  return best;
}

it.each(USES)('matches an exhaustive search for the tower on rectangles: %s', (use) => {
  for (const [w, d] of [[40, 50], [50, 40], [60, 60]]) {
    for (const W of [16, 30]) {
      const best = exhaustive(w, d, W, use);
      const gfa = unwrap(both(plot(rect(w, d), W, use)).a).metrics.gfaM2;
      expect(gfa).toBeLessThanOrEqual(best * 1.001);
      expect(gfa).toBeGreaterThan(best * 0.96); // within 3% the clearer shape is chosen
    }
  }
});

describe('Design A', () => {
  it('says why a tower is not possible', () => {
    expect(unwrap(both(plot(rect(40, 50), 8)).a).note).toMatch(/road at least 10 m/);
    expect(unwrap(both(plot(rect(20, 30), 30)).a).note).toMatch(/6 m clear ring/);
  });
  it('names the limit that stopped it', () => {
    expect(unwrap(both(plot(rect(40, 50), 40)).a).stoppedBy).toBe('FAR');
    expect(unwrap(both(plot(rect(40, 50), 16)).a).stoppedBy).toBe('HEIGHT_PLANE');
    expect(unwrap(both(plot(rect(60, 60), 16)).a).stoppedBy).toBe('ROAD_GFA_CAP');
  });
  it('keeps the fire road clear of planting', () => {
    const { ground } = unwrap(both(plot(L_SHAPE, 30)).a);
    expect(regionArea(ground.planted) - regionArea(subtract(ground.planted, ground.fireRoad))).toBeLessThan(0.1);
  });
  it('puts shops below offices for retail', () => {
    const uses = unwrap(both(plot(rect(40, 50), 30, 'retail')).a).buildings[0].floors.map((f) => f.use);
    expect(uses.slice(0, 2)).toEqual(['retail', 'retail']);
    expect(uses.at(-1)).toBe('office');
  });
  it('puts shops on the street and homes on top for mixed use, with the garden and the passage each needs', () => {
    for (const r of Object.values(both(plot(rect(40, 50), 30, 'mixed')))) {
      const d = unwrap(r);
      for (const b of d.buildings) {
        const uses = b.floors.map((f) => f.use);
        expect(uses[0]).toBe('retail');
        expect(uses.filter((u) => u === 'retail').length).toBe(1);
        expect(uses.at(-1)).toBe('residential');
      }
      expect(d.metrics.openRequiredM2).toBeGreaterThanOrEqual(600);
      expect(d.metrics.carsProvided).toBeGreaterThanOrEqual(d.metrics.carsRequired);
      expect(d.checks.find((c) => c.id === 'REAR_PASSAGE')?.status).toBe('pass');
    }
  });
  it('keeps shops and their parking within the plan limit on a narrow road, without capping the homes', () => {
    const s = plot(rect(80, 100), 14, 'mixed');
    for (const r of Object.values(both(s))) {
      const d = unwrap(r);
      audit(s, d);
      const floor = d.buildings.flatMap((b) => b.floors).filter((f) => f.use !== 'residential').reduce((t, f) => t + regionArea(f.plate), 0);
      expect(floor).toBeLessThanOrEqual(10_000);
      expect(d.metrics.gfaM2).toBeGreaterThan(15_000);
    }
  });
});

describe('Design B', () => {
  it('keeps every block under 23 m and 10,000 m²', () => {
    const d = unwrap(both(plot(rect(80, 100), 30)).b);
    expect(d.buildings.length).toBeGreaterThan(1);
    for (const b of d.buildings) {
      expect(b.deckM).toBeLessThan(23);
      expect(b.floors.reduce((s, f) => s + regionArea(f.plate), 0)).toBeLessThan(10000);
    }
  });
  it('fills one block to just under 10,000 m² before splitting it', () => {
    const d = unwrap(both(plot(L_SHAPE, 30, 'retail')).b);
    expect(d.buildings.length).toBe(1);
    expect(d.stoppedBy).toBe('BUILDING_10000');
    expect(d.metrics.gfaM2).toBeGreaterThan(9500);
    expect(d.metrics.gfaM2).toBeLessThan(10000);
  });
  it('leaves a passage through the ground floor to the courtyard', () => {
    const [b] = unwrap(both(plot(rect(40, 50), 30)).b).buildings;
    expect(regionArea(b.floors[0].plate)).toBeLessThan(regionArea(b.floors[2].plate) - 70); // about 6 x 13 m
  });
  it('raises a 1.8 m parapet only beside a blank wall that needs it', () => {
    const s = site(rect(30, 40), [road(16), side(), side(), side('blank')]);
    const [b] = unwrap(both(s).b).buildings;
    expect(b.parapets?.length).toBeGreaterThan(0);
    expect(b.topM - b.deckM).toBeCloseTo(1.8, 6);
    for (const [p, q] of b.parapets!) {
      expect(distanceToChain([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], [s.edges[3]])).toBeLessThan(3);
    }
    const [plain] = unwrap(both(plot(rect(30, 40), 16)).b).buildings;
    expect(plain.parapets).toBeUndefined();
    expect(plain.topM - plain.deckM).toBeCloseTo(0.4, 6);
  });
  it('explains itself when nothing fits', () => {
    const { a, b } = both(plot(rect(8, 12), 30));
    for (const r of [a, b]) {
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).not.toBe('');
    }
  });
});

describe('what the user asks for', () => {
  const openOf = (d: Design) => d.metrics.openProvidedM2 / d.metrics.landM2;
  const areaOf = (d: Design, use: string) => d.buildings.flatMap((b) => b.floors).filter((f) => f.use === use).reduce((t, f) => t + regionArea(f.plate), 0);

  it.each(USES)('leaves about as much land open as asked, and passes every rule: %s', (use) => {
    const s = plot(rect(45, 60), use === 'hotel' ? 12 : 8, use); // on 8 m a hotel stops at 80 rooms
    let before = Infinity;
    for (const open of [0.4, 0.5, 0.6, 0.7]) {
      const d = unwrap(designB(s, { open, shops: 1 }));
      audit(s, d);
      expect(openOf(d)).toBeGreaterThan(open - 0.01);
      expect(openOf(d)).toBeLessThan(open + 0.09);
      expect(d.metrics.gfaM2).toBeLessThan(before); // more garden always costs floor space
      before = d.metrics.gfaM2;
    }
  });
  it('gives a tower more garden too', () => {
    const s = plot(rect(45, 60), 30);
    const high = makeEnvelope(s, 'high');
    const [usual, green] = [0, 0.7].map((open) => unwrap(designA(s, high, null, { open, shops: 1 })));
    audit(s, green);
    expect(green.regime).toBe('high');
    expect(openOf(green)).toBeGreaterThan(0.69);
    expect(regionArea(green.ground.planted)).toBeGreaterThan(regionArea(usual.ground.planted) * 1.5);
  });
  it('puts as many floors of shops below the homes as asked, each tall enough for shops', () => {
    for (const roadM of [8, 30]) {
      const s = plot(rect(45, 60), roadM, 'mixed');
      let share = 0;
      for (const shops of [1, 2, 3]) {
        const { a, b } = both(s, { open: 0, shops });
        for (const d of [unwrap(a), unwrap(b)]) {
          audit(s, d);
          for (const { floors } of d.buildings) {
            expect(floors.map((f) => f.use).lastIndexOf('retail')).toBe(shops - 1);
            expect(floors.at(-1)!.use).toBe('residential');
            for (const f of floors) if (f.use === 'retail') expect(f.heightM).toBeGreaterThanOrEqual(3.5); // MR 55 cl. 22, floor to floor
          }
        }
        const d = unwrap(b);
        const now = areaOf(d, 'retail') / (areaOf(d, 'retail') + areaOf(d, 'residential'));
        expect(now).toBeGreaterThan(share);
        share = now;
      }
      expect(mostLowShops(s, 800)).toBe(3); // a fourth would leave no floor for their cars
    }
  });
  it('comes as near as it can when too much is asked for', () => {
    for (const s of [plot(rect(20, 30), 8, 'mixed'), plot(rect(40, 50), 30, 'mixed')]) {
      const { a, b } = both(s, { open: 0.8, shops: 10 });
      for (const r of [a, b]) audit(s, unwrap(r));
    }
  });
});

it('asks for a check when a lift overrun may not fit under the height limit', () => {
  const s = plot(rect(40, 50), 6);
  const [b] = unwrap(both(s).b).buildings;
  // The same block on the front setback, as high as the plane lets it go.
  const status = (deckM: number) => checkDesign(s, {
    regime: 'low', ground: { fireRoad: [], drive: [], planted: [], rearPassage: [], basement: [] },
    buildings: [{ ...b, floors: b.floors.map((f) => ({ ...f, plate: [{ outer: [[4, 4], [36, 4], [36, 8], [4, 8]], holes: [] }] })), deckM, topM: deckM + 0.4 }],
  }).checks.find((c) => c.id === 'HEIGHT_2H')!;
  expect(status(19.4).status).not.toBe('pass');
});

describe.each([1, 2, 3, 4])('random plots, batch %i', (seed) => {
  it('never offers a design that fails, never crashes, and always gives a reason', () => {
    const random = mulberry32(100 + seed);
    let offered = 0;
    let plots = 0;
    while (plots < 40) {
      const ring = snapRing(randomPlot(random).map(([x, y]) => [x * 1.3, y * 1.3] as const));
      if (findRingProblem(ring) || signedArea(ring) < 300) continue;
      const main = Math.floor(random() * ring.length);
      const s = site(ring, ring.map((_, i) => (i === main || random() < 0.12
        ? road(5 + 30 * random(), { name: `R${i}` }) : side(random() < 0.3 ? 'blank' : 'openings'))),
      { use: USES[plots++ % USES.length], governingEdge: main });
      const { a, b } = both(s, plots % 2 ? NO_WISH : { open: 0.3 + 0.5 * random(), shops: 1 + Math.floor(random() * 5) });
      for (const r of [a, b]) {
        if (r.ok) {
          offered++;
          audit(s, r.design);
        } else expect(r.reason.length).toBeGreaterThan(10);
      }
    }
    expect(offered).toBeGreaterThan(60);
  }, 30000);
});

describe('stepped terraces', () => {
  const make = (s: Site, wish = NO_WISH) => {
    const { a } = both(s, wish);
    return { a: unwrap(a), c: designC(s, a, highRegimeBlock(s) ? null : makeEnvelope(s, 'high')) };
  };
  const shapes: [string, Ring, number][] = [
    ['40 x 50 on a 30 m road', rect(40, 50), 30], ['40 x 50 on an 8 m road', rect(40, 50), 8], ['L-shape', L_SHAPE, 30],
    ['triangle', TRIANGLE, 30], ['80 x 100', rect(80, 100), 30], ['30 x 60 on a 16 m road', rect(30, 60), 16],
  ];
  it.each(shapes)('%s: every rule holds, and each floor steps back from the road', (name, ring, width) => {
    for (const use of USES) {
      for (const wall of ['openings', 'blank'] as const) {
        const s = plot(ring, width, use, wall);
        const { a, c } = make(s);
        if (!c.ok) { expect(c.reason, `${name} ${use}`).toMatch(/shallow/); continue; }
        audit(s, c.design);
        expect(c.design.id).toBe('C');
        expect(c.design.metrics.gfaM2).toBeLessThanOrEqual(a.metrics.gfaM2 + 1);
        for (const b of c.design.buildings) {
          const areas = b.floors.map((f) => regionArea(f.plate));
          expect(new Set(areas.map(Math.round)).size).toBeGreaterThan(2);
        }
      }
    }
  });
  it('fits on an ordinary plot for every use', () => {
    for (const use of USES) expect(make(plot(rect(40, 50), 30, use)).c.ok, use).toBe(true);
  });
});

describe('a budget', () => {
  it('holds every design under the floor space it pays for, and says so', () => {
    for (const use of USES) {
      const s = { ...plot(rect(40, 50), 30, use), floorCapM2: 9000 };
      const { a, b } = both(s);
      for (const d of [unwrap(a), unwrap(b)]) {
        audit(s, d);
        expect(d.metrics.gfaM2).toBeLessThanOrEqual(9000);
      }
      expect(unwrap(a).stoppedBy).toBe('BUDGET');
    }
  });
  it('changes nothing when it pays for more than the law allows', () => {
    const s = plot(rect(40, 50), 30);
    expect(unwrap(both({ ...s, floorCapM2: 50_000 }).a).metrics).toEqual(unwrap(both(s).a).metrics);
  });
});

it('holds a hotel at 80 rooms on a narrow road without a station', () => {
  const s = plot(rect(40, 60), 10, 'hotel');
  const { a, b } = both(s);
  for (const d of [unwrap(a), unwrap(b)]) {
    audit(s, d);
    const m2 = d.buildings.flatMap((x) => x.floors).filter((f) => f.use === 'hotel').reduce((t, f) => t + regionArea(f.plate), 0);
    expect(roomsIn(m2, s.roomM2)).toBeLessThanOrEqual(80);
  }
});

it('never builds more because the title deed is smaller than the outline', () => {
  for (const [w, d, roadM] of [[50, 60, 30], [32, 30, 16]] as const) {
    const built = [0, 0.95, 0.85].map((share) => {
      const s = site(rect(w, d), [road(roadM), side(), side(), side()], { deedM2: share * w * d });
      const high = makeEnvelope(s, 'high');
      return [designA(s, high, null), designB(s)].map((r) => (r.ok ? r.design.metrics.gfaM2 : 0));
    });
    for (const i of [0, 1]) for (const k of [1, 2]) expect(built[k][i]).toBeLessThanOrEqual(built[k - 1][i] * 1.01);
  }
});
