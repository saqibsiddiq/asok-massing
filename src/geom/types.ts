export type LngLat = readonly [lng: number, lat: number]; // WGS84, storage and map only
export type Vec2 = readonly [x: number, y: number]; // metres, UTM 47N minus anchor
export type Ring = readonly Vec2[]; // open ring; outer CCW, holes CW
export interface Polygon {
  outer: Ring;
  holes: readonly Ring[];
}
export type Region = readonly Polygon[]; // offsets can split a plot
export type Segment = readonly [a: Vec2, b: Vec2];

export interface Frame {
  anchorUtm: Vec2; // whole metres
  anchorLngLat: LngLat;
  localToMercator: Float64Array; // 4x4, column-major
}

export type RingProblem = 'SELF_INTERSECTING' | 'TOO_SMALL' | 'TOO_LARGE' | 'OUTSIDE_AREA';
