// Stylized, non-gory elimination dissolve: noise-threshold discard with a glowing gold/blue edge.
// All patched materials share one program (same cache key); each keeps its own uniforms.
import * as THREE from 'three';

export interface DissolveUniforms { uDissolve: { value: number }; uEdge: { value: THREE.Color }; uFlash: { value: THREE.Color }; uFlashK: { value: number }; uRim: { value: THREE.Color } }

export function patchFighterMaterial<T extends THREE.Material>(mat: T): T & { userData: { fx: DissolveUniforms } } {
  const u: DissolveUniforms = {
    uDissolve: { value: 0 }, uEdge: { value: new THREE.Color(1.0, 0.78, 0.25) },
    uFlash: { value: new THREE.Color(1, 1, 1) }, uFlashK: { value: 0 }, uRim: { value: new THREE.Color(0.5, 0.45, 0.38) },
  };
  mat.userData.fx = u;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDisPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvDisPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vDisPos; uniform float uDissolve; uniform vec3 uEdge; uniform vec3 uFlash; uniform float uFlashK; uniform vec3 uRim;
float disHash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float disNoise(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(disHash(i), disHash(i+vec3(1,0,0)), f.x), mix(disHash(i+vec3(0,1,0)), disHash(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(disHash(i+vec3(0,0,1)), disHash(i+vec3(1,0,1)), f.x), mix(disHash(i+vec3(0,1,1)), disHash(i+vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
float disN = disNoise(vDisPos * 5.0) * 0.7 + disNoise(vDisPos * 13.0) * 0.3;
float disT = uDissolve * 1.15 - 0.08 + (vDisPos.y - floor(vDisPos.y / 4.0) * 4.0) * 0.0;
if (uDissolve > 0.0 && disN < disT) discard;`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
if (uDissolve > 0.0 && disN < disT + 0.09) gl_FragColor.rgb = mix(gl_FragColor.rgb, uEdge * 2.2, 0.9);
#ifdef MR_RIM
vec3 rimN = normalize(normal);
float rimK = pow(1.0 - clamp(dot(rimN, normalize(vViewPosition)), 0.0, 1.0), 2.6);
vec3 rimW = normalize((vec4(rimN, 0.0) * viewMatrix).xyz);
gl_FragColor.rgb *= 1.0 + 0.28 * max(rimW.y, 0.0); // brighter tops for the high camera
gl_FragColor.rgb += uRim * rimK;
#endif
gl_FragColor.rgb = mix(gl_FragColor.rgb, uFlash, uFlashK);`);
  };
  if ((mat as any).isMeshStandardMaterial) (mat as any).defines = { ...((mat as any).defines ?? {}), MR_RIM: '' };
  mat.customProgramCacheKey = () => 'mr-fighter-fx';
  return mat as any;
}
