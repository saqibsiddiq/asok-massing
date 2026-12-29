import { BufferGeometry, Float32BufferAttribute } from 'three';
import { toLocal } from '../geom/projection.ts';
import type { Frame, LngLat, Polygon, Ring } from '../geom/types.ts';
import { pushPrism } from './prism.ts';
import type { BuildingFeature } from './siteData.ts';

export function buildingPolygons(frame: Frame, feature: BuildingFeature): Polygon[] {
  const { geometry } = feature;
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  const toRing = (ring: number[][]): Ring =>
    ring.slice(0, -1).map((p) => toLocal(frame, p as unknown as LngLat)); // GeoJSON repeats the first point
  return polygons.map(([outer, ...holes]) => ({ outer: toRing(outer), holes: holes.map(toRing) }));
}

/** One merged mesh for many buildings. */
export function buildingsGeometry(frame: Frame, features: readonly BuildingFeature[]): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  for (const f of features) {
    for (const polygon of buildingPolygons(frame, f)) {
      pushPrism(positions, normals, polygon, f.properties.base, f.properties.height);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  return geometry;
}
