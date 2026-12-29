// Everything that stands around the plot, ready to be put into a scene. The map and the street view share the shapes.
import { BufferAttribute, BufferGeometry, Color, Group, InstancedMesh, Mesh, MeshLambertMaterial, Object3D, Sphere, Vector3 } from 'three';
import type { Frame, Vec2 } from '../geom/types.ts';
import { insideRing } from '../rules/measure.ts';
import { distanceToSegment } from '../geom/ring.ts';
import { farTreeShape, treeShape } from '../render/trees.ts';
import type { SiteData } from '../render/siteData.ts';
import { streetTrees } from './green.ts';
import type { StreetTree } from './green.ts';
import { buildInfra, toGeometry } from './infra.ts';
import type { Mesh3 } from './infra.ts';
import { buildCity, indexOf } from './mesh.ts';
import type { Block, CityMesh } from './mesh.ts';
import { drivenM, waysOf } from './roads.ts';
import type { Way } from './roads.ts';
import { makeWalls, turnPale } from './walls.ts';

export interface Placed extends Block { at: Vec2; box: readonly [number, number, number, number] }
export interface CityParts { mesh: CityMesh; infra: Mesh3; trees: StreetTree[]; ways: Way[]; blocks: readonly Placed[] }

const CELL_M = 40;
/** Answers whether a building stands on a spot, without asking all of them each time. */
export function coverOf(blocks: readonly Placed[]): (p: Vec2) => boolean {
  const cells = new Map<string, Placed[]>();
  const cell = (m: number) => Math.floor(m / CELL_M);
  for (const b of blocks) {
    for (let i = cell(b.box[0]); i <= cell(b.box[2]); i++) for (let j = cell(b.box[1]); j <= cell(b.box[3]); j++) {
      const key = `${i},${j}`;
      const own = cells.get(key);
      if (own) own.push(b); else cells.set(key, [b]);
    }
  }
  return (p) => (cells.get(`${cell(p[0])},${cell(p[1])}`) ?? []).some((b) => b.polygons.some((q) => insideRing(p, q.outer)));
}

/** Answers whether a spot is on the tarmac, again without asking every road. */
export function roadsAt(ways: readonly Way[]): (p: Vec2) => boolean {
  const cells = new Map<string, [Vec2, Vec2, number][]>();
  const cell = (m: number) => Math.floor(m / CELL_M);
  for (const { props, line } of ways) {
    const reach = drivenM(props) / 2 + 0.6;
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      for (let x = cell(Math.min(a[0], b[0]) - reach); x <= cell(Math.max(a[0], b[0]) + reach); x++) for (let y = cell(Math.min(a[1], b[1]) - reach); y <= cell(Math.max(a[1], b[1]) + reach); y++) {
        const key = `${x},${y}`;
        const own = cells.get(key);
        if (own) own.push([a, b, reach]); else cells.set(key, [[a, b, reach]]);
      }
    }
  }
  return (p) => (cells.get(`${cell(p[0])},${cell(p[1])}`) ?? []).some(([a, b, reach]) => distanceToSegment(p, [a, b]) < reach);
}

/** Works the shapes out once. It takes a moment, so the page does it while the map loads. */
export function cityParts(frame: Frame, data: SiteData, blocks: readonly Placed[]): CityParts {
  const ways = waysOf(frame, data.roads.features);
  const onRoad = roadsAt(ways.filter((w) => !w.props.elevated && !w.props.tunnel && w.props.highway !== 'service'));
  const built = coverOf(blocks);
  return {
    mesh: buildCity(blocks), infra: buildInfra(frame, data.scene, data.stations, ways), blocks, ways,
    trees: streetTrees(frame, data.scene, (p) => !built(p) && !onRoad(p)),
  };
}

const NEAR_M = 280; // what stands closer than this throws shadows
const DETAIL_M = 210; // trees further off are drawn with a tenth of the shapes
const TREES_M = 700; // and beyond this they are only dots, so they are left out
/** Big enough for everything. Three would otherwise measure the whole city again each time a building fades. */
const EVERYWHERE = new Sphere(new Vector3(), 6000);

/** One copy of the city for one scene. Buildings can be taken away, or made see-through. */
export function createCity(parts: CityParts, evening: { value: number }) {
  const group = new Group();
  const pale = { value: 0 }; // 1 when the city is one quiet colour
  const walls = makeWalls(evening, false, pale);
  const make = (material: MeshLambertMaterial) => {
    const g = new BufferGeometry();
    for (const [name, a] of Object.entries(parts.mesh.attributes)) g.setAttribute(name, a);
    g.boundingSphere = EVERYWHERE;
    g.setIndex(new BufferAttribute(new Uint32Array(0), 1));
    const mesh = new Mesh(g, material);
    mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  };
  const [far, near, ghosts] = [make(walls), make(walls), make(makeWalls(evening, true, pale))];
  ghosts.renderOrder = 7;
  near.castShadow = near.receiveShadow = true;
  const put = (mesh: typeof far, ids: string[]) => {
    const old = mesh.geometry; // a fresh geometry, because the old index has another length
    const g = new BufferGeometry();
    for (const [name, a] of Object.entries(parts.mesh.attributes)) g.setAttribute(name, a);
    g.boundingSphere = EVERYWHERE;
    g.setIndex(new BufferAttribute(indexOf(parts.mesh, ids), 1));
    mesh.geometry = g;
    mesh.visible = ids.length > 0;
    old.setIndex(null);
    for (const name of Object.keys(parts.mesh.attributes)) old.deleteAttribute(name); // still used by the new one
    old.dispose();
  };
  // The railway and the footbridges, in one piece near the plot and another further off.
  const works = toGeometry(parts.infra);
  const steel = turnPale(new MeshLambertMaterial({ vertexColors: true }), pale);
  const share = () => { const g = new BufferGeometry(); for (const [name, a] of Object.entries(works.attributes)) g.setAttribute(name, a); g.boundingSphere = EVERYWHERE; return g; };
  const [closeWorks, farWorks] = [new Mesh(share(), steel), new Mesh(share(), steel)];
  closeWorks.castShadow = closeWorks.receiveShadow = true;
  const splitWorks = (at: Vec2 | null) => {
    const { positions: p } = parts.infra;
    const [here, there]: number[][] = [[], []];
    for (let i = 0; i < p.length / 3; i += 3) (at && Math.hypot(p[i * 3] - at[0], p[i * 3 + 1] - at[1]) < NEAR_M ? here : there).push(i, i + 1, i + 2);
    for (const [mesh, own] of [[closeWorks, here], [farWorks, there]] as const) {
      const g = share();
      g.setIndex(new BufferAttribute(new Uint32Array(own), 1));
      mesh.geometry = g;
      mesh.visible = own.length > 0;
    }
  };
  const grove = (shape: BufferGeometry) => {
    const mesh = new InstancedMesh(shape, turnPale(new MeshLambertMaterial({ vertexColors: true }), pale), Math.max(1, parts.trees.length));
    mesh.count = 0;
    mesh.boundingSphere = EVERYWHERE;
    group.add(mesh);
    return mesh;
  };
  const [trees, farTrees] = [grove(treeShape(false)), grove(farTreeShape())];
  trees.castShadow = true;
  for (const o of [closeWorks, farWorks, trees, farTrees]) o.frustumCulled = false;
  group.add(closeWorks, farWorks);

  let centre: Vec2 | null = null;
  let taken = new Set<string>();
  let seeThrough = new Set<string>();
  let close: string[] = [];
  let cleared = '';
  const plant = (keep: (p: Vec2) => boolean) => {
    const [spot, colour] = [new Object3D(), new Color()];
    const counts = new Map([[trees, 0], [farTrees, 0]]);
    for (const t of parts.trees) {
      if (!keep(t.at)) continue;
      const away = centre ? Math.hypot(t.at[0] - centre[0], t.at[1] - centre[1]) : Infinity;
      if (away > TREES_M) continue; // the map of the whole area has none: it is easier to read
      const mesh = away < DETAIL_M ? trees : farTrees;
      const n = counts.get(mesh)!;
      spot.position.set(t.at[0], t.at[1], 0);
      spot.rotation.z = t.tint * 6;
      spot.scale.set(t.tallM * 0.92, t.tallM * 0.92, t.tallM);
      spot.updateMatrix();
      mesh.setMatrixAt(n, spot.matrix);
      mesh.setColorAt(n, colour.setHSL(0.22 + 0.06 * t.tint, 0.32, 0.74 + 0.14 * t.tint));
      counts.set(mesh, n + 1);
    }
    for (const [mesh, n] of counts) {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  };
  plant(() => true);
  splitWorks(null);
  put(far, parts.blocks.map((b) => b.id));
  put(near, []);
  put(ghosts, []);
  const same = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x));

  return {
    group,
    pale,
    /** How many buildings are see-through now. */
    faded: () => seeThrough.size,
    /** Whether anything changed, so shadows are only drawn again when they have to be. */
    set({ at, hidden, faded, plot }: { at: Vec2 | null; hidden: Iterable<string>; faded?: Iterable<string>; plot: readonly Vec2[] | null }): boolean {
      const [gone, ghost] = [new Set(hidden), new Set(faded)];
      const moved = !centre !== !at || (centre && at && Math.hypot(at[0] - centre[0], at[1] - centre[1]) > 1);
      const lost = !same(gone, taken);
      if (moved) {
        centre = at;
        close = at ? parts.blocks.filter((b) => Math.hypot(b.at[0] - at[0], b.at[1] - at[1]) < NEAR_M).map((b) => b.id) : [];
        const beside = new Set(close);
        splitWorks(at);
        put(far, parts.blocks.filter((b) => !beside.has(b.id)).map((b) => b.id));
      }
      if (moved || lost || !same(ghost, seeThrough)) {
        [taken, seeThrough] = [gone, ghost];
        put(near, close.filter((id) => !gone.has(id) && !ghost.has(id)));
        put(ghosts, close.filter((id) => !gone.has(id) && ghost.has(id)));
      }
      const key = plot ? plot.map((p) => p.map(Math.round).join()).join(' ') : '';
      const replant = key !== cleared;
      if (replant || moved) { cleared = key; plant((p) => !plot || !insideRing(p, plot)); }
      return !!moved || lost || replant;
    },
    dispose() {
      works.dispose();
      for (const m of [far, near, ghosts, closeWorks, farWorks, trees, farTrees]) { m.geometry.dispose(); (m.material as MeshLambertMaterial).dispose(); }
    },
  };
}
