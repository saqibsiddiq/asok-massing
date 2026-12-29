// What this tool cannot settle from a shape on a map. An architect or the city has to, once there are drawings.
import type { Metrics, Site } from './types.ts';

export interface Later { name: string; why: string; source: string }
const ENERGY_M2 = 2000;
const HOMES_ONLY = 'condo';

export function laterChecks(site: Pick<Site, 'use' | 'landM2'>, { gfaM2 }: Pick<Metrics, 'gfaM2'>, high: boolean): Later[] {
  const list: (Later | false)[] = [
    { name: 'Stairs and ways out', why: high ? 'A high-rise needs fire stairs, a fire lift, sprinklers and smoke control on every floor.' : 'Distance to a stair, stair width and doors on every floor.', source: high ? 'MR 33' : 'MR 55 and MR 39' },
    { name: 'Access for everyone', why: 'Ramps, lifts, toilets and parking for people with disabilities and older people.', source: 'Accessibility regulation 2548, with No. 2 of 2564' },
    gfaM2 >= ENERGY_M2 && { name: 'Energy code', why: `Walls, roof, lights and cooling have to meet the energy code from ${ENERGY_M2.toLocaleString('en-GB')} m².`, source: 'Building Energy Code regulation 2563' },
    { name: 'Room sizes, light and air', why: 'Ceiling heights, windows and air for each room.', source: 'MR 55 and MR 39' },
    { name: 'Water, drains and waste', why: 'Rainwater kept on the land, waste water treatment and a rubbish room.', source: 'Plan 2556, MR 33 and MR 44' },
    site.use === 'hotel' && { name: 'Hotel licence', why: 'A hotel needs its own licence, with rules for rooms and services.', source: 'Hotel Act 2547' },
    (site.use === HOMES_ONLY || site.use === 'mixed') && { name: 'Selling the homes one by one', why: 'Homes with separate owners have to be registered as a condominium.', source: 'Condominium Act 2522' },
    { name: 'The ground and the structure', why: 'Soil tests, piles, wind and earthquakes, signed by an engineer.', source: 'Building Control Act 2522' },
  ];
  return list.filter((l) => l !== false);
}
