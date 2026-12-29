import { intersect, regionArea, subtract } from '../geom/boolean.ts';
import { signedArea } from '../geom/ring.ts';
import type { Region } from '../geom/types.ts';
import { carsRequired, M2_PER_CAR_BUILT, openSpaceNeeds, zoneLimits } from './limits.ts';
import type { AreaByUse } from './limits.ts';
import { mergeAll } from './measure.ts';
import type { Building, Metrics, Proposal, Site } from './types.ts';

export interface BuildingFacts { building: Building; footprint: Region; areas: AreaByUse; gfaM2: number }

/** Shapes and areas measured from the floor plates, shared by the metrics and every check. */
export interface Facts {
  buildings: readonly BuildingFacts[];
  areas: AreaByUse;
  covered: Region;
  open: Region;
  metrics: Metrics;
}

const noArea = (): AreaByUse => ({ parking: 0, lobby: 0, retail: 0, office: 0, residential: 0, hotel: 0 });

export function measure(site: Site, { buildings, ground }: Proposal): Facts {
  const plateArea = new Map<Region, number>(); // floors often share one plate
  const areaOf = (plate: Region) => {
    let a = plateArea.get(plate);
    if (a === undefined) plateArea.set(plate, (a = regionArea(plate)));
    return a;
  };
  const facts = buildings.map((building): BuildingFacts => {
    const areas = noArea();
    for (const f of building.floors) areas[f.use] += areaOf(f.plate);
    return {
      building, areas, footprint: mergeAll(building.floors.map((f) => f.plate)),
      gfaM2: Object.values(areas).reduce((s, a) => s + a, 0),
    };
  });
  const areas = noArea();
  for (const f of facts) for (const k of Object.keys(areas) as (keyof AreaByUse)[]) areas[k] += f.areas[k];
  const gfaM2 = facts.reduce((s, f) => s + f.gfaM2, 0);

  const covered = facts.length === 1 ? facts[0].footprint : mergeAll(facts.map((f) => f.footprint));
  const open = subtract([{ outer: site.ring, holes: [] }], covered);
  const notPlantable = [...new Set([ground.fireRoad, ground.drive, ground.rearPassage, ground.basement])].flat();
  const planted = ground.planted.length
    ? subtract(intersect(ground.planted, open), notPlantable) : [];
  const needs = openSpaceNeeds(site.openFromM2, gfaM2, site.use, zoneLimits(site).osrMin);
  const missingM2 = Math.max(0, signedArea(site.ring) - site.landM2); // drawn, but not on the title deed
  const openProvidedM2 = Math.max(0, regionArea(open) - missingM2);
  return {
    buildings: facts, areas, covered, open,
    metrics: {
      landM2: site.landM2, gfaM2, far: gfaM2 / site.landM2,
      osrPct: gfaM2 > 0 ? (100 * openProvidedM2) / gfaM2 : Infinity,
      openRequiredM2: needs.requiredM2, openBinding: needs.binding, openProvidedM2,
      plantedRequiredM2: needs.plantedM2, plantedProvidedM2: regionArea(planted),
      carsRequired: facts.reduce((s, f) => s + carsRequired(f.areas, f.building.topM, site), 0),
      carsProvided: Math.floor(areas.parking / M2_PER_CAR_BUILT + 1e-9),
    },
  };
}
