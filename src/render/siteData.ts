import type { SceneData } from '../city/infra.ts';
import type { PieceProps } from '../land/land.ts';
import type { WaterProps, ZoneProps } from '../rules/surroundings.ts';
import type { Feature, FeatureCollection, LineString, MultiPolygon, Point, Polygon } from 'geojson';

export interface BuildingProps {
  id: string;
  name: string | null;
  type: string;
  height: number;
  base: number;
  heightSource: 'height' | 'levels' | 'default' | 'published'; // 'default' means OSM had neither; 'published' is ours, see scripts/published-heights.json
}
export type BuildingFeature = Feature<Polygon | MultiPolygon, BuildingProps>;

export interface RoadProps {
  id: string;
  name: string | null;
  nameTh: string | null;
  highway: string;
  widthM: number | null;
  lanes: number | null;
  elevated: boolean;
  tunnel: boolean;
  private?: boolean; // a driveway or a car park lane
}

export interface StationProps {
  id: string;
  station: string;
  ref: string | null;
  system: 'BTS' | 'MRT';
  kind: 'platform' | 'station-point'; // the MRT platform is not mapped in OSM, only its station node
}

export interface SiteData {
  buildings: FeatureCollection<Polygon | MultiPolygon, BuildingProps>;
  roads: FeatureCollection<LineString, RoadProps>;
  stations: FeatureCollection<Polygon | LineString | Point, StationProps>;
  land: FeatureCollection<Polygon, PieceProps>;
  zones: FeatureCollection<Polygon, ZoneProps>;
  water: FeatureCollection<Polygon | MultiPolygon | LineString, WaterProps>;
  scene: SceneData;
}

async function load<T>(name: string): Promise<T> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/${name}.geojson`);
  if (!res.ok) throw new Error(`Could not load ${name}.geojson (HTTP ${res.status})`);
  return res.json() as Promise<T>;
}

export async function loadSiteData(): Promise<SiteData> {
  const [buildings, roads, stations, land, zones, water, scene] = await Promise.all([
    load<SiteData['buildings']>('buildings'),
    load<SiteData['roads']>('roads'),
    load<SiteData['stations']>('stations'),
    load<SiteData['land']>('land'),
    load<SiteData['zones']>('zones'),
    load<SiteData['water']>('water'),
    load<SiteData['scene']>('scene'),
  ]);
  return { buildings, roads, stations, land, zones, water, scene };
}
