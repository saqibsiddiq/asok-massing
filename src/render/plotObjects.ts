import {
  BackSide, BufferAttribute, BufferGeometry, Color, DirectionalLight, DoubleSide, DynamicDrawUsage, Group,
  HemisphereLight, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, MeshDepthMaterial, MeshLambertMaterial, PlaneGeometry, RGBADepthPacking, ShadowMaterial,
} from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { triangulate } from '../geom/triangulate.ts';
import type { Region, Ring, Vec2 } from '../geom/types.ts';
import type { MeshData } from '../solve/envelopeMesh.ts';
import { addWindows } from './facade.ts';
import type { Massing } from './massing.ts';
import type { RuleMark } from './ruleMark.ts';
import { createTrees } from './trees.ts';

/** Copies values into a geometry, making a new buffer only when the old one is too small. */
function upload(geometry: BufferGeometry, name: string, values: readonly number[]): void {
  let attribute = geometry.getAttribute(name) as BufferAttribute | undefined;
  if (!attribute || attribute.array.length < values.length) {
    attribute = new BufferAttribute(new Float32Array(Math.max(600, Math.ceil(values.length / 3) * 6)), 3);
    attribute.setUsage(DynamicDrawUsage);
    if (geometry.hasAttribute(name)) geometry.dispose(); // frees the old buffer
    geometry.setAttribute(name, attribute);
  }
  (attribute.array as Float32Array).set(values);
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, values.length);
  attribute.needsUpdate = true;
}

const [GLASS, GLASS_EDGES] = [0.16, 0.34];
const DAYLIGHT = 0xfff4e2;
const MARK = 0x1d4ed8;
/** With no hour chosen the light comes over one of the viewer's shoulders, so the side in view is the bright one. */
export const SHOULDER = 48;
const usualLight = (bearing: number) => { const a = ((bearing + 180) * Math.PI) / 180; return [Math.sin(a), Math.cos(a), 1.35] as const; };
const SHADOW_M = 260; // shadows are drawn this far round the plot
const SHADOW_PX = 2048; // 25 cm to a dot, enough from the air

/** Points a light at the plot and lets it throw shadows there. */
export function throwShadows(light: DirectionalLight, sizePx: number, reachM: number): void {
  light.castShadow = true;
  light.shadow.mapSize.set(sizePx, sizePx);
  Object.assign(light.shadow.camera, { left: -reachM, right: reachM, top: reachM, bottom: -reachM, near: 10, far: 1300 });
  light.shadow.normalBias = 0.35;
  light.shadow.bias = -0.0006;
}

export interface Stroke { from: Vec2; to: Vec2; colour: string; widthPx: number }

const shadeMaterial = (color: number, opacity: number) => new MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false });

export function createPlotObjects(shadowPx = SHADOW_PX) {
  const group = new Group();
  const make = () => new BufferGeometry();
  const [fill, strokes, solid, outline, blocks, floors] = [make(), make(), make(), make(), make(), make()];
  const grown = { value: 1 }; // height of the building on its way up, as a share of its real height
  const evening = { value: 0 }; // 1 when the lights are on
  const growing = <M extends LineBasicMaterial | MeshDepthMaterial>(material: M): M => {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.grown = grown;
      shader.vertexShader = `uniform float grown;\n${shader.vertexShader}`.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nif (transformed.z > 1.0) transformed.z *= grown;'); // the garden stays where it is
    };
    return material;
  };
  const glass = new MeshLambertMaterial({ color: 0x3b74f0, transparent: true, opacity: GLASS, depthWrite: false, side: BackSide });
  const glassEdges = new LineBasicMaterial({ color: 0x2a5bd7, transparent: true, opacity: GLASS_EDGES });
  const walls = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  addWindows(walls, { grown, evening });
  const trees = createTrees();
  // The rule being asked about: its shape, with lines thick enough to follow from far away.
  const marked = new Mesh(make(), new MeshBasicMaterial({ color: MARK, transparent: true, opacity: 0.2, depthWrite: false, side: DoubleSide }));
  const thick = new LineMaterial({ color: MARK, linewidth: 2.5, transparent: true, opacity: 0.95, depthTest: false });
  // A line that starts behind the camera has no place on the screen.
  thick.vertexShader = thick.vertexShader.replace('// ndc space', 'if (clipStart.w <= 0.0 || clipEnd.w <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }\n// ndc space');
  const markLines = new LineSegments2(new LineSegmentsGeometry(), thick);
  markLines.onBeforeRender = (renderer) => {
    const { drawingBufferWidth, drawingBufferHeight } = renderer.getContext();
    thick.resolution.set(drawingBufferWidth, drawingBufferHeight);
    thick.uniformsNeedUpdate = true;
  };
  for (const [o, order] of [[marked, 8], [markLines, 9]] as const) {
    o.renderOrder = order;
    o.frustumCulled = false;
    o.visible = false;
    group.add(o);
  }
  const objects = [
    // Opaque and without depth, so it is drawn first and never covers the ground plan just above it.
    new Mesh(fill, new MeshBasicMaterial({ color: 0xf7f7f5, depthWrite: false })),
    new Mesh(blocks, walls),
    new LineSegments(floors, growing(new LineBasicMaterial({ color: 0x2b2620, transparent: true, opacity: 0.22 }))),
    // Only the far walls of the legal limit are drawn, so it never tints the building in front of them.
    new Mesh(solid, glass),
    new LineSegments(outline, glassEdges),
    // The boundary stays visible through buildings, like the handles on it.
    new Mesh(strokes, new MeshBasicMaterial({ vertexColors: true, depthTest: false, depthWrite: false, transparent: true })),
  ];
  const shades = { city: new Mesh(make(), shadeMaterial(0x1c2430, 0.2)), ours: new Mesh(make(), shadeMaterial(0x2338a8, 0.26)) };
  [...objects, shades.city, shades.ours].forEach((o, i) => {
    o.renderOrder = i < objects.length ? i : 2.5; // on the ground, before the see-through legal limit
    o.frustumCulled = false; // the camera holds the whole matrix, so Three cannot cull correctly
    o.geometry.setDrawRange(0, 0);
    group.add(o);
  });
  trees.mesh.renderOrder = 1.5;
  group.add(trees.mesh);
  const sun = new DirectionalLight(DAYLIGHT, 2.1);
  throwShadows(sun, shadowPx, SHADOW_M);
  const built = objects[1] as Mesh;
  built.castShadow = built.receiveShadow = true;
  built.customDepthMaterial = growing(new MeshDepthMaterial({ depthPacking: RGBADepthPacking, side: DoubleSide }));
  trees.mesh.castShadow = true;
  /** Catches the shadows that fall on the map. */
  const floor = new Mesh(new PlaneGeometry(SHADOW_M * 2.2, SHADOW_M * 2.2), new ShadowMaterial({ color: 0x20242e, opacity: 0.15, depthWrite: false }));
  floor.receiveShadow = true;
  floor.renderOrder = 0.2;
  floor.frustumCulled = false;
  floor.position.z = 0.04;
  let [middle, towards]: [Vec2, readonly [number, number, number]] = [[0, 0], usualLight(0)];
  let [usual, real] = [usualLight(0), false];
  const aim = () => {
    const long = Math.hypot(...towards) / 600;
    sun.position.set(middle[0] + towards[0] / long, middle[1] + towards[1] / long, towards[2] / long);
    sun.target.position.set(middle[0], middle[1], 0);
    sun.target.updateMatrixWorld();
  };
  aim();
  const sky = new HemisphereLight(0xf4f7ff, 0xd8d2c4, 2.0);
  sky.position.set(0, 0, 1);
  group.add(sky, sun, sun.target, floor);
  const colour = new Color();

  return {
    group,
    trees,
    evening,
    floor,
    /** Moves the shadows to where the plot is. */
    setMiddle(at: Vec2) { middle = at; floor.position.set(at[0], at[1], 0.04); aim(); },
    /** The way the light looks at the plot while no hour is chosen. */
    setLight(bearing: number) { usual = usualLight(bearing); if (!real) { towards = usual; aim(); } },
    /** How much of its height the building has, and how clearly the legal limit shows round it. */
    setGrown(height: number, limit: number) {
      grown.value = Math.max(0.001, height);
      glass.opacity = GLASS * limit;
      glassEdges.opacity = GLASS_EDGES * limit;
    },
    setEnvelope(mesh: MeshData) {
      upload(solid, 'position', mesh.positions);
      upload(solid, 'normal', mesh.normals);
      upload(outline, 'position', mesh.lines);
      solid.setDrawRange(0, mesh.positions.length / 3);
      outline.setDrawRange(0, mesh.lines.length / 3);
    },
    /** Lights up one rule, or none. The see-through legal limit makes room for it. */
    setMark({ fill: triangles, lines }: RuleMark) {
      marked.visible = triangles.length > 0;
      markLines.visible = lines.length > 0;
      if (marked.visible) {
        upload(marked.geometry, 'position', triangles);
        marked.geometry.setDrawRange(0, triangles.length / 3);
      }
      if (markLines.visible) {
        markLines.geometry.dispose();
        markLines.geometry = new LineSegmentsGeometry().setPositions(lines);
      }
      glass.visible = glassEdges.visible = !lines.length;
    },
    setMassing(mesh: Massing) {
      upload(blocks, 'position', mesh.positions);
      upload(blocks, 'normal', mesh.normals);
      upload(blocks, 'color', mesh.colours);
      upload(blocks, 'facade', mesh.facade);
      upload(floors, 'position', mesh.lines);
      blocks.setDrawRange(0, mesh.positions.length / 3);
      floors.setDrawRange(0, mesh.lines.length / 3);
    },
    /** Shade lies just above the ground plan, so buildings still cover it. */
    setShade(which: 'city' | 'ours', region: Region) {
      const values: number[] = [];
      for (const p of region) {
        const { coords, indices } = triangulate(p);
        for (const i of indices) values.push(coords[2 * i], coords[2 * i + 1], which === 'city' ? 0.42 : 0.45);
      }
      upload(shades[which].geometry, 'position', values);
      shades[which].geometry.setDrawRange(0, values.length / 3);
      shades.city.visible = false; // the shadows themselves show it. What this building adds is tinted on top
    },
    /** Lights the building from the sun, or from the usual side. */
    setSunlight(to: readonly [number, number, number] | null, late: number) {
      evening.value = late;
      sun.color.set(DAYLIGHT).lerp(colour.set(0xff9d5c), late * 0.8);
      sky.color.set(0xffffff).lerp(colour.set(0xb9b6e8), late * 0.6);
      real = to !== null;
      towards = to ?? usual;
      aim();
    },
    setPlot(ring: Ring | null) {
      const values: number[] = [];
      if (ring) {
        const { coords, indices } = triangulate({ outer: ring, holes: [] });
        for (const i of indices) values.push(coords[2 * i], coords[2 * i + 1], 0.1);
      }
      upload(fill, 'position', values);
      fill.setDrawRange(0, values.length / 3);
    },
    /** Flat strips along the ground, sized in screen pixels. */
    setStrokes(list: readonly Stroke[], metresPerPixel: number) {
      const positions: number[] = [];
      const colours: number[] = [];
      for (const s of list) {
        const [dx, dy] = [s.to[0] - s.from[0], s.to[1] - s.from[1]];
        const length = Math.hypot(dx, dy);
        if (length === 0) continue;
        const half = (s.widthPx * metresPerPixel) / 2;
        const [ux, uy] = [(dx / length) * half, (dy / length) * half];
        const at = (p: Vec2, along: number, across: number) =>
          positions.push(p[0] + ux * along - uy * across, p[1] + uy * along + ux * across, 0.15);
        at(s.from, -1, -1); at(s.to, 1, -1); at(s.to, 1, 1);
        at(s.from, -1, -1); at(s.to, 1, 1); at(s.from, -1, 1);
        colour.set(s.colour);
        for (let i = 0; i < 6; i++) colours.push(colour.r, colour.g, colour.b);
      }
      upload(strokes, 'position', positions);
      upload(strokes, 'color', colours);
      strokes.setDrawRange(0, positions.length / 3);
    },
  };
}
