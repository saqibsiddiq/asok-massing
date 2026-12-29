import type { CustomLayerInterface, CustomRenderMethodInput, Map as MapLibreMap } from 'maplibre-gl';
import { Camera, Scene, WebGLRenderer } from 'three';
import { multiply4 } from './matrix.ts';

/**
 * Draws a Three.js scene in the map's own WebGL context and depth buffer. The scene is in local
 * metres (x east, y north, z up); `localToMercator` carries it onto the map. That matrix flips y and
 * MapLibre's flips it back, so triangle winding needs no further correction.
 */
export class ThreeLayer implements CustomLayerInterface {
  readonly type = 'custom';
  readonly renderingMode = '3d';
  readonly scene = new Scene();
  /** Local metres to clip space for the last drawn frame. */
  localToClip: Float64Array | null = null;
  readonly id: string;
  localToMercator: Float64Array;
  private readonly camera = new Camera();
  private renderer: WebGLRenderer | null = null;
  /** Whether the graphics chip has everything it needs. Nothing is drawn before. */
  ready = false;

  constructor(id: string, localToMercator: Float64Array) {
    this.id = id;
    this.localToMercator = localToMercator;
  }

  onAdd(map: MapLibreMap, gl: WebGL2RenderingContext): void {
    this.ready = false;
    const made = this.renderer = new WebGLRenderer({ canvas: map.getCanvas(), context: gl });
    this.renderer.autoClear = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false; // the city stands still, so its shadows are only drawn when something changed
    this.renderer.shadowMap.needsUpdate = true;
    const shadows = this.renderer.shadowMap as unknown as { needsUpdate: boolean; render: (...args: unknown[]) => void };
    const draw = shadows.render.bind(shadows);
    shadows.render = (...args) => {
      if (!shadows.needsUpdate) return;
      // The map narrows the depth range for each of its layers. Left like that, every surface would lie in its own shadow.
      // Asked of the map, which remembers it. Asking the chip would stop everything until it had caught up.
      const [near, far] = (map as unknown as { painter?: { context?: { depthRange?: { current?: number[] } } } }).painter?.context?.depthRange?.current ?? [0, 1];
      gl.depthRange(0, 1);
      draw(...args);
      gl.depthRange(near, far);
    };
    // Getting the chip ready takes a while. Done in the background, the page keeps answering meanwhile.
    const start = () => {
      if (this.renderer !== made) return;
      this.ready = true;
      map.triggerRepaint();
    };
    setTimeout(() => { if (this.renderer === made) made.compileAsync(this.scene, this.camera).then(start, start); }); // once the whole scene is filled in
  }

  shadowsChanged(): void {
    if (this.renderer) this.renderer.shadowMap.needsUpdate = true;
  }

  render(gl: WebGL2RenderingContext, input: CustomRenderMethodInput): void {
    this.localToClip = multiply4(input.defaultProjectionData.mainMatrix, this.localToMercator);
    if (!this.renderer || !this.ready) return;
    this.camera.projectionMatrix.fromArray(this.localToClip);
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
    this.renderer.resetState();
    // Drawing shadows moves the drawing area, and Three puts it back to the size it knows. The map resizes the canvas itself.
    this.renderer.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    this.renderer.render(this.scene, this.camera);
  }

  onRemove(): void {
    this.renderer?.dispose(); // frees Three's objects; the context itself belongs to the map
    this.renderer = null;
  }
}
