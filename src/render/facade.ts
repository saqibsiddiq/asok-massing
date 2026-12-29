// Windows, drawn by the graphics chip on every wall of our building. They show what a floor is for, not a real design.
import type { MeshLambertMaterial } from 'three';
import type { FloorUse } from '../rules/types.ts';

/** How each use looks from outside: the width of one bay in metres, and a number the shader knows it by. */
export const FACADES: Record<FloorUse, { bayM: number; kind: number }> = {
  residential: { bayM: 3.4, kind: 1 }, hotel: { bayM: 3.8, kind: 1 }, office: { bayM: 1.7, kind: 2 }, parking: { bayM: 5, kind: 3 }, retail: { bayM: 4, kind: 4 }, lobby: { bayM: 4, kind: 4 },
};

const LOOK = /* glsl */ `
#include <color_fragment>
float litWindow = 0.0;
vDim = mix(0.86, 1.0, smoothstep(0.0, 14.0, vUp)); // a little darker near the ground, so it stands on it
if (vFacade.z > 0.5) {
  vec2 cell = fract(vFacade.xy);
  vec2 px = fwidth(vFacade.xy) * 0.75 + 1e-4;
  vec4 box = vFacade.z < 1.5 ? vec4(0.05, 0.14, 0.95, 0.86) : vFacade.z < 2.5 ? vec4(0.06, 0.2, 0.94, 0.86) : vFacade.z < 3.5 ? vec4(0.04, 0.42, 0.96, 0.78) : vec4(0.08, 0.06, 0.92, 0.8);
  vec2 inside = smoothstep(box.xy - px, box.xy + px, cell) * (1.0 - smoothstep(box.zw - px, box.zw + px, cell));
  vec2 share = box.zw - box.xy;
  float far = smoothstep(0.35, 0.8, max(px.x, px.y)); // too small to see, so only their average shows
  float pane = mix(inside.x * inside.y, share.x * share.y, far);
  vec2 bay = floor(vFacade.xy);
  float someone = fract(sin(dot(bay, vec2(12.9898, 78.233)) + floor(vSide * 7.0)) * 43758.5453);
  bool parked = vFacade.z > 2.5 && vFacade.z < 3.5;
  vec3 glass = parked ? vec3(0.13, 0.13, 0.13) : mix(vec3(0.17, 0.21, 0.24), vec3(0.42, 0.49, 0.53), clamp(smoothstep(box.y, box.w, cell.y) * 0.65 + someone * 0.35, 0.0, 1.0));
  float close = 1.0 - far;
  if (parked) { // slats across the openings
    glass = mix(glass, diffuseColor.rgb * 0.8, close * step(0.5, fract(cell.y * 14.0)) * 0.7);
  } else {
    float post = 1.0 - smoothstep(0.012, 0.012 + px.x, abs(cell.x - 0.5));
    glass = mix(glass, vec3(0.62, 0.60, 0.56), close * post * 0.8);
    if (vFacade.z < 1.5) { // a glass rail in front of the lower part, with a line of metal on top
      float rail = smoothstep(box.y - px.y, box.y + px.y, cell.y) * (1.0 - smoothstep(0.52 - px.y, 0.52 + px.y, cell.y));
      float metal = 1.0 - smoothstep(0.012, 0.012 + px.y, abs(cell.y - 0.52));
      glass = mix(mix(glass, vec3(0.56, 0.62, 0.63), close * rail * 0.55), vec3(0.72, 0.70, 0.66), close * metal);
    }
  }
  diffuseColor.rgb = mix(diffuseColor.rgb, glass, pane * 0.85);
  diffuseColor.rgb *= 1.0 + close * (0.10 * smoothstep(0.90 - px.y, 0.90 + px.y, cell.y) - 0.14 * (1.0 - smoothstep(0.03, 0.03 + px.y, cell.y)));
  litWindow = pane * (vFacade.z > 2.5 && vFacade.z < 3.5 ? 0.25 : step(0.35, someone)) * evening;
}
diffuseColor.rgb *= vDim;`;

export function addWindows(material: MeshLambertMaterial, uniforms: { grown: { value: number }; evening: { value: number } }): void {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `uniform float grown;\nattribute vec3 facade;\nvarying vec3 vFacade;\nvarying float vUp;\nvarying float vSide;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vFacade = facade;
        vUp = transformed.z;
        vSide = normal.x + 2.0 * normal.y;
        if (transformed.z > 1.0) transformed.z *= grown;`); // the garden stays where it is
    shader.fragmentShader = `uniform float evening;\nvarying vec3 vFacade;\nvarying float vUp;\nvarying float vSide;\nfloat vDim;\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', LOOK)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.72, 0.32) * litWindow;');
  };
}
