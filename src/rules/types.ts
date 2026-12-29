import type { LngLat, Region, Ring, Segment } from '../geom/types.ts';

export type UseType = 'condo' | 'office' | 'retail' | 'mixed' | 'hotel'; // mixed = shops with homes above
export type Regime = 'low' | 'high'; // high = MR 33 applies
export type EdgeId = string;

export interface RoadInfo {
  name: string | null;
  rowWidthM: number; // legal right-of-way, not paving
  widthSource: 'user' | 'curated' | 'estimate';
  continuity: 'unverified' | 'user-confirmed';
}

export type EdgeKind =
  | { kind: 'neighbour'; wall: 'openings' | 'blank' }
  | { kind: 'road'; road: RoadInfo };

export interface PlotEdge { id: EdgeId; a: LngLat; b: LngLat; data: EdgeKind }

/** The only thing saved. Edge i ends where edge i + 1 starts. */
export interface ProjectInput {
  pieces?: readonly string[]; // the mapped pieces of land this plot lies on; the rules do not use it
  bought?: readonly string[]; // those the plan still has to buy; the rest belong to the developer already
  edges: readonly PlotEdge[];
  use: UseType;
  retailKind: 'commercial' | 'department-store';
  condoUnitM2: number;
  openPct: number; // share of the land the user wants left open, in per cent; 0 leaves it to us
  shopFloors: number; // floors of shops below the homes, for mixed use
  roomM2: number; // an average hotel room
  floorCapM2: number; // the most floor space the budget pays for; 0 for no budget
  deedM2: number; // the area written on the title deed; 0 when nobody gave one
  governingRoadEdge: EdgeId | null; // its road drives the 2H plane
  subdividedFromLarger: boolean;
}

export type FloorUse = 'parking' | 'lobby' | 'retail' | 'office' | 'residential' | 'hotel';
export interface Floor { index: number; z0: number; heightM: number; plate: Region; use: FloorUse }

export interface Building {
  id: string;
  floors: readonly Floor[];
  deckM: number; // roof deck: decides MR 33
  topM: number; // highest part: decides the 2H plane and side setbacks
  parapets?: readonly Segment[]; // solid 1.8 m walls above the deck, on blank sides near a neighbour
}

/** What the design says each piece of ground is for. Areas are measured, never taken from here. */
export interface GroundPlan {
  fireRoad: Region;
  drive: Region;
  planted: Region;
  rearPassage: Region;
  basement: Region;
}

/** One road along the plot: neighbouring road edges with the same name and width. */
export interface RoadFront { road: RoadInfo; edges: readonly number[]; chain: readonly Segment[]; lengthM: number }

/** Plot to the nearest platform. `maybeM` is lower when a station is mapped only as a point. */
export interface StationReach { surelyM: number; maybeM: number }

export type ZoneId = 'P5' | 'Y10' | 'state'; // พ.5, ย.10, and land for government use
/** The city plan zone under a plot. `limits` is the stricter of two zones when the plot is too near a border. */
export interface ZoneAt {
  id: ZoneId;
  limits: 'P5' | 'Y10';
  sure: boolean;
  borderM: number | null; // to the nearest zone border; null when no zone map is loaded
  name: string | null;
}

/** Public water whose setback reaches the plot. */
export interface WaterNear {
  name: string | null;
  kind: 'channel' | 'lake' | 'pond'; // a pond may be private, so it is flagged and not enforced
  guessed: boolean; // its width, or for a pond whether it is public
  setbackM: number;
  halfM: number; // half its width when `bank` is its middle line, and 0 when it is the real bank
  bank: readonly Segment[];
}

/** Everything about the plot the rules need, in local metres. */
export interface Site {
  ring: Ring;
  edges: readonly Segment[];
  kinds: readonly EdgeKind[]; // kinds[i] belongs to edges[i]
  landM2: number; // the smaller of the area drawn and the one on the title deed
  openFromM2: number; // the larger of the two, because more land has to leave more of it open
  fronts: readonly RoadFront[];
  governing: RoadFront;
  use: UseType;
  retailKind: 'commercial' | 'department-store';
  condoUnitM2: number;
  openShare?: number; // wanted by the user, on top of what the law asks for
  shopFloors?: number; // wanted by the user; one when missing
  roomM2: number;
  floorCapM2: number; // Infinity without a budget
  subdividedFromLarger: boolean;
  station: StationReach | null; // null when no station is known
  zone: ZoneAt;
  water: readonly WaterNear[];
}

export interface Proposal { regime: Regime; buildings: readonly Building[]; ground: GroundPlan }

export interface Metrics {
  landM2: number; gfaM2: number; far: number; osrPct: number;
  openRequiredM2: number; openBinding: 'OSR' | 'BUILDING_CONTROL'; openProvidedM2: number;
  plantedRequiredM2: number; plantedProvidedM2: number;
  carsRequired: number; carsProvided: number;
}

export type RuleId =
  | 'ZONE' | 'FAR' | 'OSR' | 'OPEN_MIN' | 'PLANTED' | 'ROAD_SETBACK' | 'SIDE_OPENINGS' | 'SIDE_BLANK'
  | 'HEIGHT_2H' | 'MR33_TRIGGER' | 'MR33_PERIMETER' | 'MR33_FIRE_ROAD' | 'MR33_ROAD_WIDTH'
  | 'MR33_FRONTAGE' | 'MR33_FIRE_ACCESS' | 'WATER_SETBACK' | 'RATCHADA_STRIP' | 'PLAN_USE_ROAD' | 'BLOCK_SPACING' | 'REAR_PASSAGE' | 'ROAD_FACE_LENGTH' | 'PARKING';

export type CheckStatus = 'pass' | 'fail' | 'needs-verification' | 'not-applicable';
export interface Check {
  id: RuleId;
  status: CheckStatus;
  required: number | null;
  provided: number | null;
  unit: 'm' | 'm2' | '%' | ':1' | 'cars' | null;
  source: string;
  basis: 'law' | 'call'; // call = our reading of an unclear rule
  note: string | null;
}
