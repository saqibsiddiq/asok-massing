// A hazy Bangkok sky, drawn on the inside of a ball that moves with the viewer.
import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from 'three';

const HAZE = { day: new Color('#dfe5e6'), dusk: new Color('#f1c8a2') };
const TOP = { day: new Color('#86abcb'), dusk: new Color('#5b6fae') };

export function createSky() {
  const material = new ShaderMaterial({
    side: BackSide, depthWrite: false, depthTest: false, fog: false,
    uniforms: { haze: { value: new Color() }, top: { value: new Color() }, sun: { value: new Vector3(0, 0, 1) }, late: { value: 0 } },
    vertexShader: 'varying vec3 dir; void main() { dir = position; gl_Position = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec3 dir; uniform vec3 haze; uniform vec3 top; uniform vec3 sun; uniform float late;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      float cloud(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; } return v; }
      void main() {
        vec3 d = normalize(dir);
        float up = max(d.z, 0.0);
        vec3 c = mix(haze, top, pow(up, 0.55));
        float near = max(dot(d, normalize(sun)), 0.0);
        c += mix(vec3(0.16, 0.14, 0.10), vec3(0.42, 0.24, 0.08), late) * pow(near, 12.0) * 0.8;
        vec2 p = d.xy / (up + 0.16) * 1.15;
        float w = smoothstep(0.48, 0.82, cloud(p)) * smoothstep(0.02, 0.28, up);
        c = mix(c, mix(vec3(0.97, 0.97, 0.96), vec3(0.98, 0.78, 0.64), late), w * 0.62);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(new SphereGeometry(500, 32, 20), material);
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  const { haze, top, sun, late } = material.uniforms;
  return {
    mesh,
    /** Colours the sky for the hour, and returns the haze that far things fade into. */
    set(at: number, towards: readonly [number, number, number]): Color {
      late.value = at;
      (sun.value as Vector3).set(...towards);
      (top.value as Color).copy(TOP.day).lerp(TOP.dusk, at);
      return (haze.value as Color).copy(HAZE.day).lerp(HAZE.dusk, at);
    },
  };
}
