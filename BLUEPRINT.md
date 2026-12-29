# Bangkok พ.5 massing tool: engineering blueprint

Zone: พ.5-3 / พ.5-4, Sukhumvit-Asok. Uses: condo, office, retail. Static web app, no login, no API keys.

Labels used below:
- **[LAW]** from the regulation text
- **[CALL]** our interpretation of an unclear rule
- **[DESIGN]** our own design choice, not a legal rule

---

## 0. Findings that shaped this design

| Finding | Consequence |
|---|---|
| FAR 10 is a target, not a promise. On a 40×50 m plot, a condo reaches about 9.9 with a 30 m road and about 7.7 with a 16 m road, because the 2H plane removes upper floors | Always show achieved FAR and the constraint that stopped it |
| The 6 m fire road uses the whole 6 m setback, so planting must come out of the area inside it | Design A reserves a ground-level planted pocket before drawing the podium |
| A 20×30 m plot has no workable high-rise | Design A falls back to a low-rise version (section 3.4) |
| One block under 10,000 m² uses only FAR 1.2 on an 80×100 m plot | Design B splits into separate blocks on large plots |
| Only 1,123 of 3,301 OSM buildings around Asok (34%) have a height or floor count | Bundle our own building data and mark estimated heights |
| Only 10 of 2,084 OSM road segments have a width tag | Road width must be a user-editable input |
| UTM 47N grid north is 0.371° off true north at Asok, or 0.65 m per 100 m | The render transform must include this rotation |

Plot figures come from a 0.5 m raster check with no tower inset and a 250 m² minimum floor plate. They are estimates for test fixtures, not final outputs.

---

## 1. Data structures and geometry

### 1.1 Types

```ts
type LngLat = readonly [lng: number, lat: number];     // WGS84, storage and map only
type Vec2 = readonly [x: number, y: number];           // metres, UTM 47N minus anchor
type Ring = readonly Vec2[];                           // open ring; outer CCW, holes CW
interface Polygon { outer: Ring; holes: readonly Ring[] }
type Region = readonly Polygon[];                      // offsets can split a plot

type UseType = 'condo' | 'office' | 'retail';
type Regime = 'low' | 'high';                          // high = MR 33 applies
type EdgeId = string;                                  // stable across vertex drags

interface RoadInfo {
  name: string | null;
  rowWidthM: number;                                   // legal right-of-way, not paving
  widthSource: 'user' | 'curated' | 'estimate';
  continuity: 'unverified' | 'user-confirmed';
}

type EdgeKind =
  | { kind: 'neighbour'; wall: 'openings' | 'blank' }  // default: openings
  | { kind: 'road'; road: RoadInfo };

interface PlotEdge { id: EdgeId; a: LngLat; b: LngLat; data: EdgeKind }

interface ProjectInput {                               // the only persisted state
  edges: readonly PlotEdge[];                          // closed loop, edge i ends at i+1
  use: UseType;
  retailKind: 'commercial' | 'department-store';
  condoUnitM2: number;
  governingRoadEdge: EdgeId | null;                    // drives the 2H plane
  subdividedFromLarger: boolean;                       // shows the parent-plot warning
}

interface Frame {                                      // one per site
  anchorUtm: Vec2;                                     // whole metres
  anchorLngLat: LngLat;
  localToMercator: Float64Array;                       // 4x4, see 1.6
}

interface EdgeSetback { edgeId: EdgeId; metres: number; ruleId: RuleId }

interface Envelope {
  regime: Regime;
  base: Region;                                        // after all setbacks
  setbacks: readonly EdgeSetback[];
  maxTopAt(p: Vec2): number;                           // 2H, plus <23 m in 'low'
  regionAtTop(topM: number): Region;                   // used by floor generation
}

type FloorUse = 'parking' | 'lobby' | 'retail' | 'office' | 'residential';
interface Floor { index: number; z0: number; heightM: number; plate: Region; areaM2: number; use: FloorUse }

interface Building { id: string; floors: readonly Floor[]; deckM: number; topM: number; gfaM2: number }

interface GroundPlan {
  covered: Region; open: Region; fireRoad: Region; drive: Region; planted: Region;
}

interface Metrics {
  landM2: number; gfaM2: number; far: number; osrPct: number;
  openRequiredM2: number;
  openBinding: 'OSR' | 'BUILDING_CONTROL';             // shown in the UI
  openProvidedM2: number;
  plantedRequiredM2: number; plantedProvidedM2: number;
  carsRequired: number; carsProvided: number;
}

type CheckStatus = 'pass' | 'fail' | 'needs-verification' | 'not-applicable';
interface Check {
  id: RuleId; status: CheckStatus;
  required: number | null; provided: number | null; unit: 'm' | 'm2' | '%' | ':1' | 'cars' | null;
  source: string;                                      // e.g. "MR 55 cl. 44"
  basis: 'law' | 'call';
}

type StopReason = 'FAR' | 'HEIGHT_PLANE' | 'MIN_PLATE' | 'ROAD_GFA_CAP' | 'BUILDING_10000' | 'DECK_23M' | 'OPEN_SPACE';

interface Design {
  id: 'A' | 'B'; variant: string; regime: Regime;
  buildings: readonly Building[]; ground: GroundPlan;
  metrics: Metrics; checks: readonly Check[]; stoppedBy: StopReason;
}

type DesignResult = { ok: true; design: Design } | { ok: false; reason: string; failed: readonly RuleId[] };

interface Solution {
  revision: number;
  envelopes: { low: Envelope; high: Envelope | null };
  a: DesignResult; b: DesignResult;
  problems: readonly InputProblem[];                   // self-crossing, no road, too small
}

type RuleId =
  | 'FAR' | 'OSR' | 'OPEN_MIN' | 'PLANTED' | 'ROAD_SETBACK' | 'SIDE_OPENINGS' | 'SIDE_BLANK'
  | 'HEIGHT_2H' | 'MR33_TRIGGER' | 'MR33_PERIMETER' | 'MR33_FIRE_ROAD' | 'MR33_ROAD_WIDTH'
  | 'MR33_FRONTAGE' | 'PLAN_USE_ROAD' | 'BLOCK_SPACING' | 'REAR_PASSAGE' | 'ROAD_FACE_LENGTH' | 'PARKING';
type InputProblem = 'SELF_INTERSECTING' | 'NO_ROAD_EDGE' | 'TOO_SMALL' | 'OUTSIDE_ZONE';
```

### 1.2 Pipeline

`solve(input: ProjectInput, frame: Frame): Solution` is pure: no map, DOM or store access.

1. **Validate** the loop: at least 3 vertices, no crossing, no edge under 0.2 m. If invalid, keep the last valid solution on screen and show the problem.
2. **Project** WGS84 to EPSG:32647 with proj4 (`+proj=utm +zone=47 +datum=WGS84 +units=m +no_defs`), then subtract the anchor.
3. **Normalise** to counter-clockwise, carrying each edge's id and data.
4. **Snap** to a 1 mm integer grid for all polygon operations.
5. **Compute** both envelopes, then designs A and B, then metrics and checks.

UTM distance error at Asok is about 0.005%, so no scale correction is needed.

### 1.3 Setback per edge

| Edge | Low regime | High regime |
|---|---|---|
| Road, W < 10 m | `6 - W/2` | not permitted (road too narrow) |
| Road, 10 ≤ W ≤ 20 m | `W/10` | 6 m |
| Road, W > 20 m | 2 m | 6 m |
| Neighbour, openings | 2 m if top ≤ 9 m, else 3 m | 6 m |
| Neighbour, blank | 1 m if top ≤ 15 m, else 2 m | 6 m |

- Side setbacks use the **whole building's** height, so side walls do not step in as they rise. **[CALL]**
- The blank-wall toggle therefore changes only low-rise designs.
- `6 - W/2` is always above 1 m when W < 10, so the `max(0, …)` guard is harmless.

### 1.4 Offsets on concave plots

Do **not** move edges inward and re-intersect them. That breaks at reflex corners and when edges collapse.

```
buildable = plot − ⋃ capsule(edge_i, setback_i)
```

A capsule is every point within `setback_i` of the edge segment. This is literally "at least s metres from the boundary", so:
- L-shapes, notches and narrow necks need no special cases.
- Neighbouring edges can have different setbacks.
- A plot that pinches apart becomes several polygons.

Rules:
- Round ends use at least 8 segments per quarter circle and are drawn **outside** the true arc, so rounding never under-measures a setback.
- Discard fragments under 20 m².
- Library: `clipper2-ts` behind one `geom/boolean.ts` file. Fallback: `polygon-clipping`.

### 1.5 The 2H plane

At point p, with d = distance from p to the governing road edge chain:

```
D = W + d          maximum top = 2 × (W + d)
```

Turned around for a floor whose top is at height h:

```
roadSetback(h) = max(legalRoadSetback, h/2 − W)
regionAtTop(h) = base − capsules(roadChain, roadSetback(h))
```

The height rule becomes another capsule offset, so one engine handles every shape. Floors sharing a setback are cached.

- `h` is the **highest part** of the building (deck plus upstand). **[LAW: MR 55 cl. 44]**
- The 23 m trigger uses the **roof deck**. **[LAW: MR 33 cl. 1]**
- Only the selected road chain drives the plane. All road edges still get their setback. **[CALL]**
- Corner plots: offer the wider road only if the 60 m tests pass (cl. 45–46).
- No road edge means no envelope. Report `NO_ROAD_EDGE`; never assume a width.

**Envelope mesh.** Slice `base` into 3 m bands parallel to the road chain, triangulate each with earcut, set each vertex to `maxTopAt(p)`, and add side walls. Straight frontages give an exact sloped plane.

Show **two** envelopes, because the setbacks differ: `low` (top < 23 m) and `high` (6 m all round). Display the one for the selected design.

### 1.6 Local metres to the map

Project the anchor and points 50 m east and north of it (UTM → WGS84 → Mercator). Those differences form the 2×2 part of `localToMercator`, which captures rotation and scale together. Z uses `MercatorCoordinate.meterInMercatorCoordinateUnits()`.

- Vertices stay in small local metres. Multiply matrices in float64 and convert once at the end; this avoids jitter.
- Mercator y points south, which flips triangle winding. Correct it once in the root transform.

---

## 2. Rules shared by both designs

### 2.1 Open space and planting

```
bcMin          = 0.30 × land (any residential) or 0.10 × land
openRequired   = max(0.03 × GFA, bcMin)
openBinding    = 0.03 × GFA > bcMin ? 'OSR' : 'BUILDING_CONTROL'
plantRequired  = 0.50 × openRequired
planted        = open − fireRoad − drive − rearPassage − anything above a basement
```

For a condo in พ.5, OSR reaches 30% of land only at exactly FAR 10, so Building Control binds below that. For office and retail, OSR takes over above FAR 3.33.

### 2.2 Road gates

| Condition | Effect |
|---|---|
| W < 10 m | No high regime |
| 10 ≤ W < 18 m | High regime capped at 30,000 m² |
| Road frontage < 12 m | No high regime |
| Office > 10,000 m² | W ≥ 12 m with 12 m frontage, or station ≤ 500 m |
| Retail > 10,000 m² | W ≥ 16 m with 16 m frontage, or station ≤ 500 m |

Station distance runs from the OSM platform edge. Road continuity always shows `needs-verification` until the user confirms it.

### 2.3 Parking

```
cars = max(ceil(GFA / 120), sum of cars by use)       // large buildings
by use: condo units ≥ 60 m²: 1 each | office, commercial: 1 per 60 m² | department store: 1 per 20 m²
parkingArea = cars × 30 m²                            // [DESIGN] stall plus aisle
```

Parking counts towards FAR, including basements **[CALL]**. A condo of small units therefore spends about 25% of its floor area on parking, and an office about 33%. Show usable area beside GFA.

### 2.4 Floor heights **[DESIGN]**

| Use | Ground | Typical in A | Typical in B | Floors in B |
|---|---|---|---|---|
| Condo | 4.5 m | 3.2 m | 3.0 m | 7 |
| Office | 4.5 m | 4.0 m | 3.6 m | 6 |
| Retail | 4.5 m | 4.5 m podium, 4.0 m office above | 4.5 m | 5 |

Every Design B option gives a 22.5 m roof deck.

---

## 3. Design A: stepped tower on podium

Regime: high. Needs W ≥ 10 m and at least 12 m of road frontage.

### 3.1 Ground
1. `core = plot − 6 m capsules` on every edge.
2. The 6 m ring is the fire road: open space, never planted.
3. Reserve a **planted pocket** of `plantRequired` inside the core, cut off by a straight line. Test rear, left, right and front cuts and keep the one with the highest final GFA. The rear is not automatically best, because the 2H plane allows the most height there.
4. `podium = core − pocket`. No basement under the pocket.
5. Planting depends on GFA, so repeat steps 3–4 with the new GFA until it changes by under 1 m² (limit 12 passes).

### 3.2 Podium
- Floors 1 to n hold the lobby, retail frontage and parking. n = floors needed for `parkingArea`, between 2 and 7.
- Each plate is `podium ∩ regionAtTop(floorTop)`.

### 3.3 Tower
1. Try side insets from the podium of 6, 4.5, 3, 1.5 and 0 m.
2. For each, stack floors using `towerBase ∩ regionAtTop(floorTop + upstand)`.
3. Group floors into **at most 3 step-backs**. Each group uses its top floor's region, so every floor is legal and the tower reads as clean blocks.
4. Stop when the next floor breaks FAR 10, the road GFA cap, or the minimum plate (250 m², 12 m wide). Record `stoppedBy`.
5. Choose the highest GFA. If two are within 3%, take the larger inset, for a clearer podium and tower.

**Retail:** retail fills the podium and the tower is office, because a 27-storey shopping building is not a credible concept. Both use tests apply. **[DESIGN]**

### 3.4 Fallback A-low
If a road gate fails or the podium is under 250 m², build a stepped low-rise bar instead: low regime, deck ≤ 22.5 m, under 10,000 m², one solid mass against the road with planting at the rear. State why the tower is not possible.

---

## 4. Design B: sub-23 m courtyard block

Regime: low. Each building has a deck of at most 22.5 m **and** GFA under 10,000 m². We target 9,900 m² for margin.

**Roof:** upstand at most 0.4 m, so the highest part stays under 23 m as well. The roof is not an occupied terrace. Lift overruns are flagged `needs-verification`.

### 4.1 Courtyard
1. `base` = low-regime buildable area.
2. `courtyard = erode(base, barDepth)` and `ring = base − courtyard`. Erosion follows the plot, so an L-shaped plot gets an L-shaped courtyard.
3. Search `barDepth` from 8 to 18 m for the largest plate that satisfies:
   - plate ≤ land − openRequired
   - plate × floors ≤ 9,900 m²
   - courtyard at least 6 m wide **[DESIGN]**
   - planted area ≥ plantRequired
4. The courtyard sits on natural ground with no basement below.
5. Cut one 6 m wide, 5 m high passage from the road for vehicles.
6. Apply `regionAtTop` to each floor. On narrow roads the top floors step back.

Hand check, 40×50 m plot with a 30 m road: base 34×45 m, bar depth 13 m, courtyard 8×19 m, plate 1,378 m², 7 floors, 9,646 m² GFA, FAR 4.8.

### 4.2 When a courtyard does not fit
Try in order: closed ring, U-shape open to the rear, L-shape, then a single bar with a planted rear yard. If the plate is under 120 m², return "no compliant design".

### 4.3 Large plots
If one block leaves more than 25% of the allowed coverage unused, cut the ring into separate blocks with 6 m gaps, each under 10,000 m².
- 6 m is the minimum between facing walls with openings, for buildings 9–23 m high. **[LAW: MR 55 cl. 48]**
- No shared podium, basement or roof, or they become one building.
- Plan use limits are tested on the **combined** floor area. **[CALL]**

### 4.4 Extra checks
- Commercial: clear 2 m rear passage, not planted (Bangkok ordinance cl. 52(7)).
- The wall facing the road must exceed 1/8 of the building's perimeter and be within 20 m of the road (cl. 53).

### 4.5 Keeping A and B distinct
A is a single tall mass with a perimeter fire road. B is low, wide and hollow. When A falls back to A-low, it stays a solid stepped bar, so the options still differ.

---

## 5. State and rendering

### 5.1 Stack (npm versions checked 28 Dec 2026)

| Part | Choice |
|---|---|
| App | Vite 8, React 19, TypeScript 7 |
| Map | maplibre-gl 6.23 |
| 3D | three 0.188 in one MapLibre custom layer |
| Geometry | clipper2-ts 3.0, earcut 3.3, proj4 2.23 |
| State | zustand 5 |
| Tests | vitest 5 |
| Hosting | Static files only |

### 5.2 State

```ts
interface DocState { input: ProjectInput; past: ProjectInput[]; future: ProjectInput[] }
interface LiveState { solution: Solution; lastValid: Solution }
interface UiState {
  mode: 'draw' | 'edit' | 'view'; selectedDesign: 'A' | 'B';
  show: { envelope: boolean; ground: boolean; context: boolean };
  drag: { vertex: number; pointer: LngLat } | null;
}
```

- `Solution` is always derived and never edited or saved.
- `ProjectInput` is encoded in the URL hash, which gives sharing and reload without a login.
- One drag is one undo step.
- Splitting an edge copies its data to both halves, so road settings survive edits.

### 5.3 Live update path

```
pointermove → store the latest pointer only
requestAnimationFrame → build input → solve() → update mesh buffers → triggerRepaint()
                                              → update numbers (at most 10 times/s)
pointerup → commit to history and URL
```

- React does not render during a drag. The 3D layer subscribes to the store directly.
- Only the newest pointer position is solved, so slow frames never queue.
- Buffers are allocated once and reused.

| Step | Budget |
|---|---|
| Project and validate | 0.5 ms |
| Envelopes | 2 ms |
| Designs A and B | 5 ms |
| Mesh buffers | 2 ms |
| **Our total** | **< 10 ms at p95** |

This is a **target, not a measurement**. The first benchmark uses a 12-vertex concave plot. If it misses: solve only the selected design while dragging, then move `solve()` to a Web Worker.

### 5.4 Layers
1. OpenFreeMap style: roads, water, labels. Its building layers are removed.
2. Context buildings: `fill-extrusion` from our bundled GeoJSON. Buildings touching the plot are hidden.
3. Three.js custom layer, `renderingMode: '3d'`: plot, ground plan, massing, transparent envelope.
4. Draw handles and edge labels.

Custom layer rules:
- Use `defaultProjectionData.mainMatrix × localToMercator`, with Mercator projection fixed.
- Share the map's canvas and WebGL context, set `autoClear = false`, and call `renderer.resetState()` before each render.
- Draw the envelope last with `depthWrite: false`.
- Handle WebGL context loss and restore.

**Spike first:** the docs say a 3D custom layer shares the depth buffer with other layers but do not name `fill-extrusion`. If occlusion is wrong, draw context buildings in Three.js too.

### 5.5 Site data

| Data | Source | Failure plan |
|---|---|---|
| Basemap | OpenFreeMap: no key, no registration, **no SLA** | Plain background; the tool still works |
| Buildings, roads, platforms | OSM snapshot for the Asok area, bundled with the app | None needed, it is our own file |
| Zone outline | Traced from the official 2556 sheet | Marked approximate; outside it shows `OUTSIDE_ZONE` |

- Building height: `height` tag, else floors × 3.2 m, else a default by type. Estimated buildings appear paler, with a legend.
- Road width: prefilled from the nearest OSM road's type, shown as "estimate, please confirm".
- Attribution: OpenFreeMap, OpenMapTiles, OpenStreetMap.

---

## 6. Build order

Each gate must pass before the next step.

1. **Spike:** a Three.js box among extruded buildings, rotated correctly. *Gate: aligned with a known building footprint; occlusion correct.*
2. **Geometry core and tests.** *Gate: the fixtures below; p95 under 10 ms.*
3. **Rules and checks.** *Gate: every rule passes and fails on cue.*
4. **Drawing, edge toggles, envelope.** *Gate: live drag with no reload.*
5. **Design A, then Design B.** *Gate: every generated design passes its own checks.*
6. **Deploy a public link early,** then the checklist UI and visual finish.
7. **Break it:** slivers, self-crossing plots, no road, very large plots, plots outside the zone.

### Test fixtures (approximate, condo)

| Plot | Road | Design A | Design B |
|---|---|---|---|
| 40×50 m | 30 m | FAR ~9.9, ~27 floors | Courtyard, FAR ~4.8 |
| 40×50 m | 16 m | FAR ~7.7, stopped by 2H | Courtyard, FAR ~4.8 |
| 40×50 m | 8 m | Not allowed, A-low | Courtyard with front step |
| L-shape, 60×60 minus 30×30 | 30 m | FAR ~10 | L-shaped courtyard |
| Triangle, 60×60 | 30 m | FAR ~7.2 | Small courtyard or U |
| 20×30 m | 30 m | Too small, A-low | Bar |
| 80×100 m | 30 m | FAR ~9.6 | Several blocks |

Exact checks:
- Road setback at W = 8, 9.99, 10, 20, 20.01 gives 2, 1.005, 1, 2, 2 m.
- W = 30 m, 6 m behind the road edge: maximum top is exactly 72 m.
- No generated floor is ever closer to an edge than its setback, on 1,000 random concave plots.

---

## 7. Known gaps to state in the write-up

- Environmental impact assessment, airport height limits and other overlays are not modelled.
- Fire engine turning circles are not checked, only the 6 m width.
- Road width and continuity need confirming with the district office.
- Later amendments to MR 33 and MR 55 were not all checked.
