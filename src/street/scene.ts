// The street as somebody standing in it would see it: the city from the map, and the design in its place.
import { BufferAttribute, BufferGeometry, Fog, Mesh, MeshLambertMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Scene, WebGLRenderer } from 'three';
import { createCity } from '../city/city.ts';
import type { CityParts } from '../city/city.ts';
import type { Paint } from '../city/infra.ts';
import type { Vec2 } from '../geom/types.ts';
import { emptyMassing } from '../render/massing.ts';
import type { Massing } from '../render/massing.ts';
import { createPlotObjects } from '../render/plotObjects.ts';
import { within } from '../render/sharpness.ts';
import { plantTrees } from '../render/trees.ts';
import { createFurniture } from './furniture.ts';
import { createSky } from './sky.ts';
import { EYE_M } from './walk.ts';

const FOLLOW_M = 60; // how far to walk before shadows are drawn round the new place

export function createStreetScene(canvas: HTMLCanvasElement, parts: CityParts, ground: readonly Paint[], free: (p: Vec2) => boolean) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const scene = new Scene();
  const camera = new PerspectiveCamera(64, 1, 0.25, 2600);
  camera.up.set(0, 0, 1);
  const sky = createSky();
  const objects = createPlotObjects(4096); // seen from close by
  objects.floor.visible = false; // the ground here catches shadows itself
  objects.setGrown(1, 0);
  const city = createCity(parts, objects.evening);
  const fog = new Fog(0xffffff, 140, 1250);
  scene.fog = fog;
  const furniture = createFurniture(parts.ways, free);
  scene.add(sky.mesh, objects.group, city.group, furniture.group);

  // ---- The ground, painted layer over layer without depth, so nothing flickers ----
  const flat = (geometry: BufferGeometry, hex: string, order: number) => {
    const mesh = new Mesh(geometry, new MeshLambertMaterial({ color: hex, depthWrite: false }));
    mesh.renderOrder = order;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
  };
  flat(new PlaneGeometry(6000, 6000), '#b7b5ae', -9);
  ground.forEach(({ hex, triangles }, i) => {
    if (!triangles.length) return;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(triangles), 3));
    const up = new Float32Array(triangles.length);
    for (let k = 2; k < up.length; k += 3) up[k] = 1;
    g.setAttribute('normal', new BufferAttribute(up, 3));
    flat(g, hex, -8 + i * 0.5);
  });

  let id = 0;
  let ready = false;
  let lit: Vec2 | null = null;
  let [heading, pitch]: [number, number] = [0, 0];
  let [hidden, plot]: [readonly string[], readonly Vec2[] | null] = [[], null];
  const draw = () => {
    id = 0;
    renderer.render(scene, camera);
  };
  const soon = () => { if (ready) id ||= requestAnimationFrame(draw); };
  const relight = () => { renderer.shadowMap.needsUpdate = true; soon(); };
  const dress = () => {
    city.set({ at: lit, hidden, plot });
    relight();
  };
  const aim = () => {
    const [h, p] = [(heading * Math.PI) / 180, (pitch * Math.PI) / 180];
    camera.lookAt(camera.position.x + Math.sin(h) * Math.cos(p), camera.position.y + Math.cos(h) * Math.cos(p), camera.position.z + Math.sin(p));
    soon();
  };

  return {
    camera,
    /** Gets the graphics chip ready without holding up the page, then draws for the first time. */
    async start(): Promise<void> {
      await renderer.compileAsync(scene, camera).catch(() => {});
      ready = true;
      draw();
    },
    /** `aside` is how much of the left the menu covers, so the view is centred in what is left. */
    resize(width: number, height: number, aside: number) {
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1, within(width, height, 2_200_000)));
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      if (aside) camera.setViewOffset(width, height, -aside / 2, 0, width, height); else camera.clearViewOffset();
      camera.updateProjectionMatrix();
      soon();
    },
    setZoom(fov: number) { camera.fov = fov; camera.updateProjectionMatrix(); soon(); },
    look(toHeading: number, toPitch: number) { [heading, pitch] = [toHeading, toPitch]; aim(); },
    stand([x, y]: Vec2) {
      camera.position.set(x, y, EYE_M);
      if (!lit || Math.hypot(x - lit[0], y - lit[1]) > FOLLOW_M) { lit = [x, y]; objects.setMiddle(lit); dress(); }
      furniture.clear([x, y]);
      aim();
    },
    setDesign(massing: Massing | null, ring: readonly Vec2[] | null, replaced: readonly string[]) {
      const mesh = massing ?? emptyMassing();
      objects.setMassing(mesh);
      objects.setPlot(ring as never);
      objects.trees.set(plantTrees(mesh.garden), true);
      [plot, hidden] = [ring, replaced];
      dress();
    },
    setSun(direction: readonly [number, number, number] | null, late: number, viewer: number) {
      objects.setLight(viewer);
      objects.setSunlight(direction, late);
      const haze = sky.set(late, direction ?? [0, 0, 1]);
      fog.color.copy(haze);
      relight();
    },
    dispose() {
      ready = false;
      cancelAnimationFrame(id);
      city.dispose();
      scene.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose(); });
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
export type StreetScene = ReturnType<typeof createStreetScene>;
