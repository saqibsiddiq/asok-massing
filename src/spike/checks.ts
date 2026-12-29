import { toLngLat } from '../geom/projection.ts';
import type { LngLat, Vec2 } from '../geom/types.ts';
import { projectPoint } from '../render/matrix.ts';
import type { ContextMode, SpikeScene } from './scene.ts';

interface Image { width: number; height: number; data: Uint8Array }
interface Mask { width: number; height: number; on: Uint8Array; count: number }

export interface CornerResult { worstPx: number; worstM: number }
export interface MaskResult {
  pixels: [a: number, b: number];
  overlap: number; // intersection over union
  strayPixels: number; // pixels of one mask more than 1 px from the other
}
export interface OcclusionResult extends MaskResult { bearing: number; visibleShare: number }
export interface GateOneReport {
  boxFitM: number;
  controlPixels: number; // change between two empty frames; anything but 0 voids the other numbers
  cornersRotated: CornerResult;
  cornersUnrotated: CornerResult;
  silhouette: MaskResult;
  silhouetteUnrotated: MaskResult;
  occlusion: OcclusionResult[];
}

const CLOSE = { center: [100.56198, 13.73755] as [number, number], zoom: 17, pitch: 60 };
const BEARINGS = [0, 90, 180, 270];

/** Draws one frame and reads it back before the browser clears the drawing buffer. */
async function capture({ map }: SpikeScene): Promise<Image> {
  const settled = map.once('idle'); // tiles loaded and label fades finished
  map.triggerRepaint();
  await settled;
  const gl = map.getCanvas().getContext('webgl2')!;
  const [width, height] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
  const data = new Uint8Array(width * height * 4);
  const done = new Promise<void>((resolve) => {
    map.once('render', () => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
      resolve();
    });
  });
  map.triggerRepaint();
  await done;
  return { width, height, data };
}

/** Pixels that differ between a frame with the object and the same frame without it. */
function difference(a: Image, b: Image): Mask {
  const on = new Uint8Array(a.width * a.height);
  let count = 0;
  for (let i = 0; i < on.length; i++) {
    let d = 0;
    for (let k = 0; k < 3; k++) d += Math.abs(a.data[i * 4 + k] - b.data[i * 4 + k]);
    if (d > 60) {
      on[i] = 1;
      count++;
    }
  }
  return { width: a.width, height: a.height, on, count };
}

function compare(a: Mask, b: Mask): MaskResult {
  const near = (m: Mask, x: number, y: number) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const [u, v] = [x + dx, y + dy];
      if (u >= 0 && v >= 0 && u < m.width && v < m.height && m.on[v * m.width + u]) return true;
    }
    return false;
  };
  let both = 0;
  let strayPixels = 0;
  for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) {
    const i = y * a.width + x;
    if (a.on[i] && b.on[i]) both++;
    else if ((a.on[i] && !near(b, x, y)) || (b.on[i] && !near(a, x, y))) strayPixels++;
  }
  const union = a.count + b.count - both;
  return { pixels: [a.count, b.count], overlap: union ? both / union : 0, strayPixels };
}

/** Box corners through our matrix against MapLibre's own projection of the mapped corners. */
function corners({ map, frame, layer, targetRing }: SpikeScene): CornerResult {
  const canvas = map.getCanvas();
  const toScreen = (p: Vec2): Vec2 => {
    const [x, y] = projectPoint(layer.localToClip!, p[0], p[1], 0);
    return [((x + 1) / 2) * canvas.clientWidth, ((1 - y) / 2) * canvas.clientHeight];
  };
  let worstPx = 0;
  let worstM = 0;
  for (const p of targetRing) {
    const lngLat: LngLat = toLngLat(frame, p);
    const truth = map.project([lngLat[0], lngLat[1]]);
    const ours = toScreen(p);
    worstPx = Math.max(worstPx, Math.hypot(ours[0] - truth.x, ours[1] - truth.y));
    const m = layer.localToMercator;
    const t = frame.localToMercator;
    const dx = (m[0] - t[0]) * p[0] + (m[4] - t[4]) * p[1];
    const dy = (m[1] - t[1]) * p[0] + (m[5] - t[5]) * p[1];
    worstM = Math.max(worstM, Math.hypot(dx / t[0], dy / t[5]));
  }
  return { worstPx, worstM };
}

export async function runGateOneChecks(spike: SpikeScene): Promise<GateOneReport> {
  const { map } = spike;
  const camera = { center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
  const shot = async (mode: ContextMode, box: boolean, extrusion = false) => {
    spike.setContext(mode);
    spike.setBoxVisible(box);
    spike.setTargetExtrusion(extrusion);
    return capture(spike);
  };
  map.setLayoutProperty('target-outline', 'visibility', 'none');
  try {
    // 1. Alignment: our box against MapLibre's own extrusion of the same footprint, nothing else drawn.
    map.jumpTo({ ...CLOSE, bearing: -25 });
    const empty = await shot('none', false);
    const native = difference(await shot('none', false, true), empty);
    const ours = difference(await shot('none', true), empty);
    const cornersRotated = corners(spike);
    spike.setRotation(false);
    const turned = difference(await shot('none', true), empty);
    const cornersUnrotated = corners(spike);
    spike.setRotation(true);
    const controlPixels = difference(await shot('none', false), empty).count;

    // 2. Occlusion: fill-extrusion context against an all-Three.js scene, where one renderer and one
    //    depth buffer make the result correct by construction.
    const occlusion: OcclusionResult[] = [];
    for (const bearing of BEARINGS) {
      map.jumpTo({ ...CLOSE, bearing });
      const whole = difference(await shot('none', true), await shot('none', false));
      const mixed = difference(await shot('fill-extrusion', true), await shot('fill-extrusion', false));
      const reference = difference(await shot('three', true), await shot('three', false));
      occlusion.push({ bearing, visibleShare: reference.count / whole.count, ...compare(mixed, reference) });
    }
    return {
      boxFitM: spike.box.residualM, controlPixels, cornersRotated, cornersUnrotated,
      silhouette: compare(ours, native), silhouetteUnrotated: compare(turned, native), occlusion,
    };
  } finally {
    spike.setRotation(true);
    spike.setContext('fill-extrusion');
    spike.setBoxVisible(true);
    spike.setTargetExtrusion(false);
    map.setLayoutProperty('target-outline', 'visibility', 'visible');
    map.jumpTo(camera);
  }
}
