import { describe, expect, it } from 'vitest';
import { rect } from '../geom/fixtures.ts';
import type { Region } from '../geom/types.ts';
import { checkDesign, RULE_IDS } from './checks.ts';
import { box, floors, highPlan, highSite, lowPlan, lowSite, road, side, site, tower } from './fixtures.ts';
import type { Building, Check, GroundPlan, Proposal, RuleId, Site, WaterNear, ZoneAt } from './types.ts';

type Case = [Site, Proposal];
const run = ([s, p]: Case) =>
  Object.fromEntries(checkDesign(s, p).checks.map((c) => [c.id, c])) as Record<RuleId, Check>;
const failures = (c: Case) => checkDesign(...c).checks.filter((k) => k.status === 'fail').map((k) => k.id).sort();

const ground = (p: Proposal, g: Partial<GroundPlan>): Proposal => ({ ...p, ground: { ...p.ground, ...g } });
const reshape = (p: Proposal, plate: Region): Proposal => ({
  ...p, buildings: p.buildings.map((b) => ({ ...b, floors: b.floors.map((f) => ({ ...f, plate })) })),
});
const alter = (p: Proposal, i: number, f: (b: Building) => Building): Proposal =>
  ({ ...p, buildings: p.buildings.map((b, k) => (k === i ? f(b) : b)) });
const withParapet = (p: Proposal, m: number) => alter(p, 1, (b) => ({ ...b, topM: b.deckM + m }));

const sixParkingFloors = (p: Proposal) => alter(p, 0, (b) => ({
  ...b, floors: b.floors.map((f) => (f.index === 6 ? { ...f, use: 'parking' } : f)),
}));

/** A canal 8 m wide along the back, with its near bank at `y`. */
const canal = (y: number, extra: Partial<WaterNear> = {}): { water: WaterNear[] } =>
  ({ water: [{ name: 'Khlong', kind: 'channel', guessed: false, setbackM: 3, halfM: 4, bank: [[[0, y + 4], [80, y + 4]]], ...extra }] });
const inZone = (zone: Partial<ZoneAt>) => ({ zone: { id: 'P5', limits: 'P5', sure: true, borderM: 200, name: null, ...zone } as ZoneAt });
const ratchada = road(30, { name: 'Ratchadaphisek Road' });

const blankSite = () => lowSite({}, road(30), side('blank'));
const high = (): Case => [highSite(), highPlan()];
const low = (): Case => [lowSite(), lowPlan()];

describe('compliant designs', () => {
  it('passes a 20-storey condo on every rule that applies', () => {
    expect(failures(high())).toEqual([]);
    const c = run(high());
    expect(RULE_IDS.filter((id) => c[id].status === 'not-applicable').sort()).toEqual([
      'BLOCK_SPACING', 'MR33_TRIGGER', 'PLAN_USE_ROAD', 'RATCHADA_STRIP', 'REAR_PASSAGE', 'SIDE_BLANK', 'SIDE_OPENINGS',
      'WATER_SETBACK', 'ZONE',
    ]);
  });

  it('passes a pair of low office blocks on every rule that applies', () => {
    expect(failures(low())).toEqual([]);
    const c = run(low());
    expect(RULE_IDS.filter((id) => c[id].status === 'not-applicable').sort()).toEqual([
      'MR33_FIRE_ACCESS', 'MR33_FIRE_ROAD', 'MR33_FRONTAGE', 'MR33_PERIMETER', 'MR33_ROAD_WIDTH', 'RATCHADA_STRIP', 'SIDE_BLANK',
      'WATER_SETBACK', 'ZONE',
    ]);
  });

  it('measures the 20-storey condo correctly', () => {
    expect(checkDesign(...high()).metrics).toMatchObject({
      landM2: 2000, gfaM2: 28 * 27 * 20, far: 7.56, openRequiredM2: 600, openBinding: 'BUILDING_CONTROL',
      openProvidedM2: 1244, plantedRequiredM2: 300, plantedProvidedM2: 308, carsRequired: 126, carsProvided: 126,
    });
  });
});

/** For each rule: a design where it passes, a small change that breaks it, and what else must break too. */
const CUES: Record<RuleId, { good: () => Case; bad: () => Case; also?: RuleId[] }> = {
  ZONE: { good: () => [lowSite(inZone({})), lowPlan()], bad: () => [lowSite(inZone({ id: 'state', limits: 'Y10' })), lowPlan()] },
  FAR: {
    good: high,
    bad: () => [highSite({}, road(60)), { // 27 x 756 m2 = 20,412 m2 on 2,000 m2 of land
      ...highPlan(), buildings: [tower('T', box(6, 6, 34, 33), ['lobby', ...floors('parking', 7), ...floors('residential', 19)], 4.5, 3.2, 1)],
    }],
  },
  OSR: { // 100 x 100 m plot at FAR 9.3: 22.6% open beats the 10% land rule but not 3% of the floor area
    good: low,
    bad: () => {
      const s = site(rect(100, 100), [road(30), side(), side(), side()], { use: 'office' });
      const plate = box(6, 6, 94, 94);
      return [s, {
        regime: 'high',
        buildings: [tower('T', plate, ['lobby', ...floors('parking', 4), ...floors('office', 7)], 4.5, 3.2, 1)],
        ground: {
          fireRoad: [{ outer: s.ring, holes: [[...plate[0].outer].reverse()] }],
          rearPassage: box(6, 94, 94, 96), planted: [], drive: [], basement: [],
        },
      }];
    },
    also: ['PLANTED'], // the fire road takes all the ground that is left
  },
  OPEN_MIN: {
    good: high,
    bad: () => [highSite(), { ...lowPlan(), buildings: [tower('T', box(3, 2, 37, 47), ['lobby', 'parking', 'parking'], 4.5, 3, 0.4)], ground: { ...lowPlan().ground, planted: [] } }],
    also: ['PLANTED'],
  },
  PLANTED: { good: high, bad: () => [highSite(), ground(highPlan(), { planted: box(6, 34, 34, 44) })] },
  ROAD_SETBACK: { good: low, bad: () => [lowSite(), alter(lowPlan(), 0, (b) => ({ ...b, floors: b.floors.map((f) => ({ ...f, plate: box(3, 1.99, 37, 30) })) }))] },
  SIDE_OPENINGS: { good: low, bad: () => [lowSite(), alter(lowPlan(), 0, (b) => ({ ...b, floors: b.floors.map((f) => ({ ...f, plate: box(2.99, 2, 37, 30) })) }))] },
  SIDE_BLANK: {
    good: () => [blankSite(), lowPlan()],
    bad: () => [blankSite(), alter(lowPlan(), 1, (b) => ({ ...b, floors: b.floors.map((f) => ({ ...f, plate: box(43, 2, 78.01, 30) })) }))],
    also: ['REAR_PASSAGE'],
  },
  HEIGHT_2H: { good: high, bad: () => [highSite({}, road(27)), highPlan()] }, // 2 x (27 + 6) = 66.0 < 66.3
  MR33_TRIGGER: { good: low, bad: () => [lowSite(), alter(lowPlan(), 0, (b) => ({ ...b, deckM: 23 }))] },
  MR33_PERIMETER: { good: high, bad: () => [highSite(), ground(highPlan(), { basement: box(5.99, 6, 34, 33) })] },
  MR33_FIRE_ROAD: { // a planter 0.5 m into the road at one point
    good: high, bad: () => [highSite(), ground(highPlan(), { planted: [...highPlan().ground.planted, ...box(0, 20, 0.5, 21)] })],
  },
  MR33_ROAD_WIDTH: { good: () => [highSite({}, road(28)), highPlan()], bad: () => [highSite({}, road(9.99)), highPlan()], also: ['HEIGHT_2H'] },
  MR33_FRONTAGE: {
    good: high,
    bad: () => [site([[0, 0], [11.99, 0], [40, 0], [40, 50], [0, 50]], [road(30), side(), side(), side(), side()]), highPlan()],
    also: ['ROAD_FACE_LENGTH'], // only the part opposite the short frontage faces it
  },
  MR33_FIRE_ACCESS: { // a bed of plants right across the front
    good: high, bad: () => [highSite(), ground(reshape(highPlan(), box(6, 15, 34, 42)), { planted: box(6, 6, 34, 9) })], also: ['PLANTED'],
  },
  WATER_SETBACK: { good: () => [lowSite(canal(33)), lowPlan()], bad: () => [lowSite(canal(32.9)), lowPlan()] },
  RATCHADA_STRIP: {
    good: () => [site(rect(80, 60), [ratchada, side(), side(), side()], { use: 'office' }),
      ground({ ...lowPlan(), buildings: lowPlan().buildings.map((b, i) => ({ ...b, floors: b.floors.map((f) => ({ ...f, plate: i ? box(43, 15, 77, 43) : box(3, 15, 37, 43) })) })) }, { planted: [], rearPassage: box(3, 43, 77, 45) })],
    bad: () => [lowSite({}, ratchada), lowPlan()],
  },
  PLAN_USE_ROAD: { good: low, bad: () => [lowSite({}, road(11.99)), lowPlan()] },
  BLOCK_SPACING: { good: low, bad: () => [lowSite(), alter(lowPlan(), 1, (b) => ({ ...b, floors: b.floors.map((f) => ({ ...f, plate: box(42.99, 2, 77, 30) })) }))] },
  REAR_PASSAGE: { good: low, bad: () => [lowSite(), ground(lowPlan(), { rearPassage: box(3, 30, 77, 31.9) })] },
  ROAD_FACE_LENGTH: { // the whole building sits more than 20 m back
    good: high, bad: () => [highSite(), ground(reshape(highPlan(), box(6, 20.01, 34, 44)), { planted: box(6, 6, 34, 17) })].map((x, i) => (i ? sixParkingFloors(x as Proposal) : x)) as Case,
    also: ['MR33_FIRE_ACCESS'], // the planting between it and the road leaves only 6 m at each side
  },
  PARKING: { good: high, bad: () => [highSite({ condoUnitM2: 60 }), highPlan()] }, // 176 units instead of 126 cars
};

describe('every rule passes and fails on cue', () => {
  it('has a cue for each rule', () => {
    expect(Object.keys(CUES).sort()).toEqual([...RULE_IDS].sort());
    expect(RULE_IDS).toHaveLength(22);
  });

  it.each(RULE_IDS)('%s', (id) => {
    const { good, bad, also = [] } = CUES[id];
    expect(run(good())[id].status).toBe('pass');
    expect(failures(bad())).toEqual([id, ...also].sort());
    for (const c of [run(good())[id], run(bad())[id]]) {
      if (id === 'ZONE') { expect(c.note).toBeTruthy(); continue; } // a place on a map, not a number
      expect(c.source).toMatch(id === 'RATCHADA_STRIP' ? /2530/ : /cl\. \d/);
      expect(c.required).not.toBeNull();
      expect(c.provided).not.toBeNull();
      expect(c.unit).not.toBeNull();
    }
  });
});

/** Designs that meet the number but rest on something the tool cannot know. */
const DOUBTS: Partial<Record<RuleId, () => Case>> = {
  ZONE: () => [lowSite(inZone({ limits: 'Y10', sure: false, borderM: 12 })), lowPlan()],
  WATER_SETBACK: () => [lowSite(canal(33, { guessed: true })), lowPlan()],
  FAR: () => [highSite({ subdividedFromLarger: true }), highPlan()],
  OSR: () => [highSite({ subdividedFromLarger: true }), highPlan()],
  ROAD_SETBACK: () => [lowSite({}, road(30, { widthSource: 'estimate' })), lowPlan()],
  SIDE_OPENINGS: () => [lowSite(), withParapet(lowPlan(), 0.5)], // top at exactly 23 m
  SIDE_BLANK: () => [blankSite(), withParapet(lowPlan(), 0.5)],
  HEIGHT_2H: () => [highSite({}, road(30, { widthSource: 'estimate' })), highPlan()],
  MR33_ROAD_WIDTH: () => [highSite({}, road(30, { continuity: 'unverified' })), highPlan()],
  PLAN_USE_ROAD: () => [lowSite({}, road(30, { continuity: 'unverified' })), lowPlan()],
  BLOCK_SPACING: () => [lowSite(), withParapet(lowPlan(), 0.5)],
  ROAD_FACE_LENGTH: () => [site(rect(80, 100), [road(30), side(), side(), side()]), {
    ...lowPlan(), buildings: [lowPlan().buildings[0], tower('Rear', box(3, 40, 37, 60), ['residential'], 4.5, 3, 0.4)],
  }],
};

describe('needs-verification', () => {
  it.each(Object.keys(DOUBTS) as RuleId[])('%s asks, and says why', (id) => {
    const c = run(DOUBTS[id]!())[id];
    expect(c.status).toBe('needs-verification');
    expect(c.note).toBeTruthy();
    expect(run(CUES[id].good())[id].status).toBe('pass'); // and is a plain pass once settled
  });

  it('never appears on a rule that is pure measurement', () => {
    const measured = RULE_IDS.filter((id) => !(id in DOUBTS));
    expect(measured).toEqual([
      'OPEN_MIN', 'PLANTED', 'MR33_TRIGGER', 'MR33_PERIMETER', 'MR33_FIRE_ROAD', 'MR33_FRONTAGE',
      'MR33_FIRE_ACCESS', 'RATCHADA_STRIP', 'REAR_PASSAGE', 'PARKING',
    ]);
    for (const make of Object.values(DOUBTS)) {
      const c = run(make());
      for (const id of measured) expect(c[id].status).not.toBe('needs-verification');
    }
  });

  it('does not soften a failure into a question', () => {
    const doubtful = road(9, { widthSource: 'estimate', continuity: 'unverified' });
    expect(run([highSite({}, doubtful), highPlan()])).toMatchObject({
      MR33_ROAD_WIDTH: { status: 'fail' }, HEIGHT_2H: { status: 'fail' },
    });
  });
});

describe('the residential zone', () => {
  const y10 = inZone({ id: 'Y10', limits: 'Y10' });
  it('allows 8 times the land and asks for 4% open space, and cites its own clause', () => {
    const c = run([highSite(y10), highPlan()]);
    expect(c.FAR).toMatchObject({ status: 'pass', required: 8, source: 'Plan 2556 cl. 17(1); MR 33 cl. 5' });
    expect(c.OSR.required).toBeCloseTo(0.04 * 28 * 27 * 20, 6);
    expect(run(high()).FAR).toMatchObject({ required: 10, source: 'Plan 2556 cl. 22(1); MR 33 cl. 5' });
    const tall = { ...highPlan(), buildings: [tower('T', box(6, 6, 34, 33), ['lobby', ...floors('parking', 6), ...floors('residential', 15)], 4.5, 3.2, 1)] };
    expect(failures([highSite(y10, road(60)), tall])).toEqual(['FAR', 'PLANTED']); // 8.3 times the land, and half of 4% is more planting
    expect(failures([highSite({}, road(60)), tall])).toEqual([]);
  });
  it('needs a 12 m road for shops over 5,000 m2, and 16 m over 10,000 m2, unless a station is near', () => {
    const shops = (m2: number): Proposal => ({ ...lowPlan(), buildings: [tower('S', box(3, 2, 3 + m2 / 5 / 28, 30), floors('retail', 5), 4.5, 3, 0.4)] });
    const at = (m2: number, roadM: number, extra = {}) => run([lowSite({ ...y10, use: 'retail', ...extra }, road(roadM)), shops(m2)]).PLAN_USE_ROAD.status;
    expect([at(4_900, 8), at(5_100, 8), at(5_100, 12), at(10_100, 12), at(10_100, 16)]).toEqual(['not-applicable', 'fail', 'pass', 'fail', 'pass']);
    expect(at(5_100, 8, { station: { surelyM: 400, maybeM: 400 } })).toBe('pass');
    expect(at(5_100, 8, { zone: inZone({}).zone })).toBe('not-applicable');
  });
});

describe('water', () => {
  it('does not enforce a pond that may be private, but says so when it is near', () => {
    const pond = (y: number) => run([lowSite(canal(y, { kind: 'pond', setbackM: 12, guessed: true })), lowPlan()]).WATER_SETBACK;
    expect(pond(35)).toMatchObject({ status: 'needs-verification', required: 12, provided: 5 });
    expect(pond(43).status).toBe('not-applicable');
  });
});

describe('limits exactly on the line', () => {
  it('passes at the limit for distances', () => {
    expect(run(low()).ROAD_SETBACK).toMatchObject({ status: 'pass', required: 2, provided: 2 });
    expect(run(low()).SIDE_OPENINGS).toMatchObject({ status: 'pass', required: 3, provided: 3 });
    expect(run(low()).BLOCK_SPACING).toMatchObject({ status: 'pass', required: 6, provided: 6 });
    expect(run(high()).MR33_PERIMETER).toMatchObject({ status: 'pass', required: 6, provided: 6 });
  });

  it('counts a deck of exactly 23 m, or exactly 10,000 m2, as high-rise', () => {
    const deck = (m: number) => run([lowSite(), alter(lowPlan(), 0, (b) => ({ ...b, deckM: m, topM: m }))]).MR33_TRIGGER;
    expect(deck(22.99).status).toBe('pass');
    expect(deck(23).status).toBe('fail');
    const big = (w: number) => {
      const plan = lowPlan();
      return run([site(rect(100, 100), [road(30), side(), side(), side()]), {
        ...plan, buildings: [tower('B', box(3, 3, 3 + w, 43), floors('residential', 5), 4.5, 3, 0.4)],
      }]).MR33_TRIGGER;
    };
    expect(big(49.99).status).toBe('pass');
    expect(big(50)).toMatchObject({ status: 'fail', required: 10_000, provided: 10_000, unit: 'm2' });
  });

  it('needs an 18 m road above 30,000 m2 but not at it', () => {
    const at = (depth: number) => run([site(rect(112, 112), [road(17), side(), side(), side()]), {
      ...highPlan(), buildings: [tower('B', box(6, 6, 106, 6 + depth), floors('residential', 10), 4.5, 3, 1)],
    }]).MR33_ROAD_WIDTH;
    expect(at(30)).toMatchObject({ status: 'pass', required: 10 });
    expect(at(30.01)).toMatchObject({ status: 'fail', required: 18, provided: 17 });
  });

  it('does not let one eighth of the perimeter pass: the law says more than', () => {
    const plan = (w: number, d: number) => run([
      site(rect(200, 200), [road(30), side(), side(), side()]),
      { ...lowPlan(), buildings: [tower('B', box(10, 10, 10 + w, 10 + d), ['residential'], 4.5, 3, 0.4)] },
    ]).ROAD_FACE_LENGTH;
    expect(plan(10, 30).status).toBe('fail'); // 10 of 80 m
    expect(plan(10.1, 30).status).toBe('pass');
  });
});

describe('open questions stay open', () => {
  const statusOf = (c: Case, id: RuleId) => run(c)[id];

  it('will not pass an estimated road width or an unconfirmed road', () => {
    const estimate = highSite({}, road(30, { widthSource: 'estimate' }));
    for (const id of ['ROAD_SETBACK', 'HEIGHT_2H', 'MR33_ROAD_WIDTH'] as const) {
      expect(statusOf([estimate, highPlan()], id)).toMatchObject({ status: 'needs-verification' });
    }
    const unverified = highSite({}, road(30, { continuity: 'unverified' }));
    expect(statusOf([unverified, highPlan()], 'MR33_ROAD_WIDTH').status).toBe('needs-verification');
    expect(statusOf([unverified, highPlan()], 'HEIGHT_2H').status).toBe('pass');
  });

  it('still fails outright when the estimate is not enough', () => {
    expect(statusOf([highSite({}, road(9, { widthSource: 'estimate' })), highPlan()], 'MR33_ROAD_WIDTH').status).toBe('fail');
  });

  it('flags FAR and OSR on a plot cut from a larger one', () => {
    const c = run([highSite({ subdividedFromLarger: true }), highPlan()]);
    expect([c.FAR.status, c.OSR.status]).toEqual(['needs-verification', 'needs-verification']);
  });

  it('asks about a rear block when another block holds the road', () => {
    const plan = lowPlan();
    const c = run([site(rect(80, 100), [road(30), side(), side(), side()]), {
      ...plan, buildings: [plan.buildings[0], tower('Rear', box(3, 40, 37, 60), ['residential'], 4.5, 3, 0.4)],
    }]).ROAD_FACE_LENGTH;
    expect(c).toMatchObject({ status: 'needs-verification', note: expect.stringContaining('52(6)') });
  });
});

describe('conditions beyond the simple numbers', () => {
  it('requires a 1.8 m parapet on a blank wall closer than a wall with openings could be', () => {
    const near = alter(lowPlan(), 1, (b) => ({ ...b, floors: b.floors.map((f) => ({ ...f, plate: box(43, 2, 78, 30) })) }));
    expect(run([blankSite(), near]).SIDE_BLANK).toMatchObject({ status: 'fail', required: 1.8 });
    expect(run([blankSite(), withParapet(near, 1.8)]).SIDE_BLANK).toMatchObject({
      status: 'needs-verification', provided: 2, // 22.5 m deck plus 1.8 m is over 23 m
    });
    expect(run([blankSite(), lowPlan()]).SIDE_BLANK).toMatchObject({ status: 'pass', basis: 'call' }); // 3 m away: no parapet needed
  });

  it('lets a nearby station stand in for the road, up to exactly 500 m', () => {
    const at = (surelyM: number, maybeM = surelyM) =>
      run([lowSite({ station: { surelyM, maybeM } }, road(8)), lowPlan()]).PLAN_USE_ROAD.status;
    expect([at(500), at(500.01)]).toEqual(['pass', 'fail']);
    expect([at(560, 460), at(610, 510)]).toEqual(['needs-verification', 'fail']); // station mapped as a point
  });

  it('asks 16 m of road and frontage for large retail, and nothing at 10,000 m2 or less', () => {
    const shops = (p: Proposal): Proposal => ({
      ...p, buildings: p.buildings.map((b) => ({ ...b, floors: b.floors.map((f) => (f.use === 'office' ? { ...f, use: 'retail' } : f)) })),
    });
    const at = (w: number) => run([lowSite({ use: 'retail' }, road(w)), shops(lowPlan())]).PLAN_USE_ROAD.status;
    expect([at(15.99), at(16)]).toEqual(['fail', 'pass']);
    const one = { ...lowPlan(), buildings: [lowPlan().buildings[0]] };
    expect(run([lowSite({}, road(8)), one]).PLAN_USE_ROAD.status).toBe('not-applicable');
  });

  it('sees a building outside the plot as having no setback', () => {
    const c = run([lowSite(), alter(lowPlan(), 0, (b) => ({ ...b, floors: b.floors.map((f) => ({ ...f, plate: box(-10, 2, 37, 30) })) }))]);
    expect(c.SIDE_OPENINGS).toMatchObject({ status: 'fail', provided: 0 });
    const beyond = run([lowSite(), alter(lowPlan(), 0, (b) => ({ ...b, floors: b.floors.map((f) => ({ ...f, plate: box(-44, 2, -10, 30) })) }))]);
    expect(beyond.SIDE_OPENINGS).toMatchObject({ status: 'fail', provided: 0 }); // 10 m away, on the wrong side
  });

  it('does not count planting under a building, on the fire road or above a basement', () => {
    const planted = (g: Partial<GroundPlan>) => checkDesign(highSite(), ground(highPlan(), g)).metrics.plantedProvidedM2;
    expect(planted({ planted: box(6, 20, 34, 44) })).toBeCloseTo(308, 6);
    expect(planted({ planted: box(6, 33, 34, 50) })).toBeCloseTo(308, 6);
    expect(planted({ basement: box(6, 33, 20, 44) })).toBeCloseTo(308 - 14 * 11, 6);
    expect(planted({ planted: [...box(6, 33, 34, 44), ...box(10, 35, 30, 44)] })).toBeCloseTo(308, 6); // no double count
  });

  it('tests stepped floors at their own distance from the road', () => {
    const lower = tower('T', box(6, 6, 34, 33), floors('residential', 20), 4.5, 3.2, 1);
    const upperAt = (y: number): Building => ({
      ...lower, deckM: 75, topM: 76,
      floors: [...lower.floors, { index: 20, z0: 71.8, heightM: 3.2, plate: box(6, y, 34, 33), use: 'residential' }],
    });
    const at = (y: number) => run([highSite(), { ...highPlan(), buildings: [upperAt(y)] }]).HEIGHT_2H;
    expect(at(8)).toMatchObject({ status: 'pass', required: 76, provided: 76 }); // 2 x (30 + 8)
    expect(at(7.9).status).toBe('fail');
  });

  it('on a corner, uses the wider road only while the side along the narrower one is within 60 m', () => {
    const corner = (depth: number) => run([
      site(rect(40, 90), [road(30, { name: 'Wide' }), road(10, { name: 'Narrow' }), side(), side()]),
      { ...highPlan(), buildings: [tower('T', box(6, 6, 34, 6 + depth), floors('residential', 20), 4.5, 3.2, 1)] },
    ]).HEIGHT_2H;
    expect(corner(60)).toMatchObject({ status: 'pass', required: 72 });
    expect(corner(61)).toMatchObject({ status: 'fail', required: 32 }); // now 2 x (10 + 6)
  });
  it('between two roads, uses the wider road only when all of the other one is within 60 m', () => {
    const between = (depth: number, far: number) => run([
      site([[0, 0], [40, 0], [40, depth], [0, far]], [road(30, { name: 'Wide' }), side(), road(10, { name: 'Narrow' }), side()]),
      { ...highPlan(), buildings: [tower('T', box(6, 6, 34, depth - 6), floors('residential', 16), 4.5, 3.2, 1)] },
    ]).HEIGHT_2H;
    expect(between(50, 60).required).toBe(72);
    expect(between(50, 62).required).toBeLessThan(45); // 50 m at one end, 62 m at the other
  });
});

it('refuses a design with nothing in it', () => {
  expect(() => checkDesign(highSite(), { ...highPlan(), buildings: [] })).toThrow(/at least one building/);
});

it('finds room for a lift between two roads, where only the middle of the roof is high enough', () => {
  const between = site(rect(60, 60), [road(30, { name: 'South' }), side(), road(30, { name: 'North' }), side()]);
  const b = tower('A', box(6, 6, 54, 54), [...floors('parking', 6), ...floors('residential', 16)], 4.5, 3.15, 1);
  const c = run([between, { regime: 'high', buildings: [b], ground: { fireRoad: [], planted: [], drive: [], basement: [], rearPassage: [] } }]);
  expect(b.topM).toBeLessThanOrEqual(72); // 2 x (30 + 6) at either road
  expect(b.deckM + 4).toBeGreaterThan(72); // no room at the corners
  expect(c.HEIGHT_2H.status).toBe('pass');
});
