import { palette, winter } from '../../shared/theme';
// Sea + river: one opaque water plane at y=0 using MeshStandardMaterial (so it gets sun specular,
// env reflections, fog and shadows) with depth tint from the baked terrain height texture,
// animated normals, shoreline foam bands and rolling surf lines.
import * as THREE from 'three';
import type { Quality } from '../contracts';
import { buildSplat, EXT, SN } from './terrain';
import { waterNormalTexture } from './noise';
import { shared } from './uber';
import { ISLETS } from './islets';

export function buildWater(parent: THREE.Object3D, q: Quality): THREE.Mesh {
  const s = buildSplat();
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.07, metalness: 0.0 });
  const u = {
    tB: { value: s.texB }, tD: { value: s.texD }, tWN: { value: waterNormalTexture() }, uTime: shared.uTime, uNoise: shared.uNoise,
    cShallow: { value: new THREE.Color(palette.water.shallow) }, cMid: { value: new THREE.Color(palette.water.mid) }, cDeep: { value: new THREE.Color(palette.water.deep) },
    cFar: { value: new THREE.Color(palette.water.far) }, cFoam: { value: new THREE.Color(palette.water.foam) },
    cRivS: { value: new THREE.Color(palette.water.river) }, cRivD: { value: new THREE.Color(palette.water.channel) },
    uIslets: { value: ISLETS.map((i) => new THREE.Vector3(i.x, i.z, i.r)) },
  };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWPos;
uniform sampler2D tB, tD, tWN, uNoise; uniform float uTime;
uniform vec3 cShallow, cMid, cDeep, cFar, cFoam, cRivS, cRivD;
uniform vec3 uIslets[${ISLETS.length}];
float wFoam = 0.0; vec3 wN = vec3(0.0, 1.0, 0.0);`)
      .replace('#include <map_fragment>', `{
  vec2 p = vWPos.xz;
  vec2 suv = (p + ${(EXT + 0.5).toFixed(1)}) / ${SN.toFixed(1)};
  float inside = step(abs(p.x), ${EXT.toFixed(1)}) * step(abs(p.y), ${EXT.toFixed(1)});
  float hgt = mix(-4.0, texture2D(tB, suv).r * 8.0 - 4.0, inside);
  float depth = max(0.0, -hgt);
  // offshore islets: shallow shelf + contact foam around each
  float isl = 99.0;
  for (int i = 0; i < ${ISLETS.length}; i++) isl = min(isl, length(p - uIslets[i].xy) - uIslets[i].z);
  float islD = max(0.0, isl) * 0.22;
  depth = mix(min(depth, islD), islD, 1.0 - inside);
  depth = mix(depth, 6.0, smoothstep(30.0, 60.0, isl) * (1.0 - inside));
  float far = smoothstep(190.0, 330.0, length(p)) * smoothstep(8.0, 40.0, isl);
  float dist = length(cameraPosition - vWPos);
  // animated normals (two scrolling layers + a slow swell)
  vec3 n1 = texture2D(tWN, p * 0.045 + vec2(uTime * 0.012, uTime * 0.007)).xyz * 2.0 - 1.0;
  vec3 n2 = texture2D(tWN, p * 0.11 + vec2(-uTime * 0.017, uTime * 0.021)).xyz * 2.0 - 1.0;
  vec3 n3 = texture2D(tWN, p * 0.011 + vec2(uTime * 0.004, -uTime * 0.003)).xyz * 2.0 - 1.0;
  vec2 nxy = n1.xy * 0.55 + n2.xy * 0.4 + n3.xy * 0.6;
  float nStr = mix(0.55, 0.12, smoothstep(30.0, 400.0, dist));
  wN = normalize(vec3(nxy.x * nStr, 1.0, nxy.y * nStr));
  // colour by depth
  vec3 col = mix(cShallow, cMid, smoothstep(0.0, 1.1, depth));
  col = mix(col, cDeep, smoothstep(1.2, 3.4, depth));
  col = mix(col, cFar, far);
  vec4 Dm = texture2D(tD, suv) * inside;
  // river: muted green-teal, darker along the thalweg (depth), clear olive shallows at the banks
  float riv = Dm.r * (1.0 - smoothstep(150.0, 175.0, length(p)));
  vec3 rc = mix(cRivS, cRivD, smoothstep(0.3, 2.4, depth));
  rc = mix(rc, vec3(0.45, 0.5, 0.33), (1.0 - smoothstep(0.0, 0.6, depth)) * 0.55);
  col = mix(col, rc, riv);
  // caustic shimmer in the shallows
  float caus = texture2D(uNoise, p * 0.35 + nxy * 0.3 + uTime * 0.02).b;
  col += vec3(0.08, 0.12, 0.1) * smoothstep(0.6, 1.0, 1.0 - caus) * (1.0 - smoothstep(0.2, 1.6, depth));
  // foam: contact band + surf lines rolling toward shore
  float fn = texture2D(uNoise, p * 0.25 + vec2(uTime * 0.03, 0.0)).r;
  float fn2 = texture2D(uNoise, p * 0.9 - vec2(0.0, uTime * 0.05)).a;
  float cliffK = Dm.g;
  float shore = 1.0 - smoothstep(0.0, 0.18 + fn * 0.25 + cliffK * 0.35, depth);
  // lacy foam band beyond the contact line, fading (and tinting turquoise) with depth
  float lace = smoothstep(0.42, 0.72, fn2 * 0.7 + fn * 0.5);
  float band = (1.0 - smoothstep(0.15, 0.75 + cliffK * 0.6, depth)) * lace;
  float surf = smoothstep(0.82, 1.0, sin(depth * 7.0 - uTime * 1.7 + fn * 5.0)) * (1.0 - smoothstep(0.3, 1.4 + cliffK, depth)) * smoothstep(0.35, 0.65, fn2);
  float near = max(inside, 1.0 - smoothstep(4.0, 12.0, isl));
  float rivDamp = 1.0 - riv * 0.75;
  wFoam = clamp(shore * (0.65 + 0.5 * fn2) + band * 0.55 + surf * (0.8 + cliffK * 0.5), 0.0, 1.0) * near * rivDamp;
  ${winter ? 'wFoam = max(wFoam, near * (1.0 - smoothstep(0.14, 0.48 + fn2 * 0.22, depth)));' : ''}
  vec3 fc = mix(cFoam, mix(cShallow, cFoam, 0.55), smoothstep(0.05, 0.6, depth));
  col = mix(col, fc, wFoam);
  diffuseColor.rgb = col;
}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.06, 0.9, wFoam);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(normalize(mix(wN, vec3(0.0,1.0,0.0), wFoam * 0.7)), 0.0)).xyz);');
  };
  mat.customProgramCacheKey = () => 'water';
  const g = new THREE.PlaneGeometry(2400, 2400, 1, 1);
  g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, mat);
  m.name = 'water'; m.receiveShadow = q !== 'low';
  m.position.y = 0; m.updateMatrix(); m.matrixAutoUpdate = false;
  parent.add(m);
  return m;
}
