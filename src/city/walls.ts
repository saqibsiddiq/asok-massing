// Windows, shopfronts and floor lines for the buildings around, drawn by the graphics chip.
import { DoubleSide, FrontSide, MeshLambertMaterial } from 'three';

/** One quiet colour for the city, with a trace of its own shades left. `pale` runs from 0 to 1. */
const PALE = 'diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.90, 0.885, 0.85), vec3(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1))), 0.10), pale);';
/** Lets a plain material turn pale with the rest. */
export function turnPale(material: MeshLambertMaterial, pale: { value: number }): MeshLambertMaterial {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.pale = pale;
    shader.fragmentShader = `uniform float pale;\n${shader.fragmentShader}`.replace('#include <color_fragment>', `#include <color_fragment>\n${PALE}`);
  };
  return material;
}

const FACADE = /* glsl */ `
#include <color_fragment>
float litWindow = 0.0;
float shade = mix(0.8, 1.0, smoothstep(0.0, 9.0, vHigh)); // darker near the ground, where the street keeps the light out
if (vFacade.z > 0.5) {
  float kind = floor(vFacade.z);
  float seed = fract(vFacade.z);
  vec2 cell = fract(vFacade.xy);
  vec2 bay = floor(vFacade.xy);
  vec2 px = fwidth(vFacade.xy) * 0.75 + 1e-4;
  float some = fract(sin(dot(bay, vec2(12.9898, 78.233)) + seed * 91.7) * 43758.5453);
  bool street = vFacade.y < 1.0 && kind > 2.5 || vFacade.y < 1.0 && kind > 1.5 && kind < 2.5;
  vec4 box = kind < 1.5 ? vec4(0.26, 0.30, 0.74, 0.76) : kind < 2.5 ? vec4(0.10, 0.10, 0.90, 0.84) : kind < 3.5 ? vec4(0.05, 0.16, 0.95, 0.96) : vec4(0.12, 0.32, 0.88, 0.82);
  if (street) box = vec4(0.06, 0.0, 0.94, 0.70);
  vec2 share = box.zw - box.xy;
  float far = smoothstep(0.35, 0.8, max(px.x, px.y)); // too small to see, so only their average shows
  if (far > 0.99) { // most of the city: one colour does it
    bool glassy = kind > 2.5 && kind < 3.5;
    diffuseColor.rgb = mix(diffuseColor.rgb, glassy ? vec3(0.28, 0.36, 0.41) : vec3(0.28, 0.31, 0.32), share.x * share.y * 0.88);
    litWindow = share.x * share.y * 0.27 * evening;
  } else {
  vec2 inside = clamp((cell - box.xy) / (2.0 * px) + 0.5, 0.0, 1.0) * clamp((box.zw - cell) / (2.0 * px) + 0.5, 0.0, 1.0);
  float pane = mix(inside.x * inside.y, share.x * share.y, far);
  if (kind < 1.5) pane *= step(0.3, some);
  vec3 low = kind > 2.5 && kind < 3.5 ? vec3(0.17, 0.23, 0.27) : vec3(0.20, 0.22, 0.23);
  vec3 high = kind > 2.5 && kind < 3.5 ? vec3(0.40, 0.50, 0.56) : vec3(0.36, 0.40, 0.42);
  vec3 glass = mix(low, high, clamp(smoothstep(box.y, box.w, cell.y) * 0.6 + some * 0.4, 0.0, 1.0));
  if (street) glass = mix(vec3(0.16, 0.15, 0.14), vec3(0.42, 0.37, 0.30), some * 0.8);
  if (!street && kind < 3.5) glass = mix(glass, vec3(0.60, 0.59, 0.56), (1.0 - far) * (1.0 - smoothstep(0.012, 0.012 + px.x, abs(cell.x - 0.5))) * 0.7);
  if (!street && (kind < 2.5 || kind > 3.5)) glass = mix(glass, vec3(0.66, 0.63, 0.57), (1.0 - far) * step(0.72, some) * step(0.5, fract(some * 17.0) + cell.x - 0.5) * 0.6); // curtains
  // Balconies: a pale rail across the lower part of the opening.
  if (kind > 1.5 && kind < 2.5 && !street) {
    float rail = (1.0 - far) * step(0.45, fract(seed * 7.0)) * smoothstep(0.10 - px.y, 0.10 + px.y, cell.y) * (1.0 - smoothstep(0.36 - px.y, 0.36 + px.y, cell.y));
    glass = mix(glass, diffuseColor.rgb * 0.92, rail);
  }
  diffuseColor.rgb = mix(diffuseColor.rgb, glass, pane * 0.88);
  float slab = (1.0 - far) * (1.0 - smoothstep(0.035, 0.035 + px.y, cell.y));
  diffuseColor.rgb *= 1.0 - 0.16 * slab;
  if (street) { // signs over the shops
    float sign = (1.0 - far) * smoothstep(0.74 - px.y, 0.74 + px.y, cell.y) * (1.0 - smoothstep(0.93 - px.y, 0.93 + px.y, cell.y)) * smoothstep(0.05, 0.07, cell.x) * (1.0 - smoothstep(0.93, 0.95, cell.x));
    vec3 tint = some < 0.3 ? vec3(0.45, 0.16, 0.12) : some < 0.5 ? vec3(0.13, 0.24, 0.33) : some < 0.65 ? vec3(0.16, 0.29, 0.20) : vec3(0.62, 0.56, 0.45);
    diffuseColor.rgb = mix(diffuseColor.rgb, tint, sign * (kind > 3.5 ? 0.85 : 0.0));
  }
  litWindow = pane * step(street ? 0.1 : 0.55, some) * evening * (street ? 0.8 : 0.6);
  }
}
diffuseColor.rgb *= shade;
${PALE}`;

export function makeWalls(evening: { value: number }, ghost = false, pale = { value: 0 }): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ vertexColors: true, side: ghost ? DoubleSide : FrontSide, ...(ghost && { transparent: true, opacity: 0.16, depthWrite: false }) });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { evening, pale });
    shader.vertexShader = `attribute vec3 facade;\nvarying vec3 vFacade;\nvarying float vHigh;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFacade = facade;\nvHigh = transformed.z;');
    shader.fragmentShader = `uniform float evening;\nuniform float pale;\nvarying vec3 vFacade;\nvarying float vHigh;\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', FACADE)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.76, 0.42) * litWindow;');
  };
  return material;
}
