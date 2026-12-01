// Sea + river: one opaque water plane at y=0 using MeshStandardMaterial (so it gets sun specular,
// env reflections, fog and shadows) with depth tint from the baked terrain height texture,
// animated normals, shoreline foam bands and rolling surf lines.
import * as THREE from 'three';
import type { Quality } from '../contracts';
import { buildSplat, EXT, SN } from './terrain';
import { waterNormalTexture } from './noise';
import { shared } from './uber';
import { ISLETS } from './islets';
import { SUN_DIR } from '../core';
import { MAP, heightAt, distToRiver, riverHalfAt } from '../../shared/map';

// W texture (1 m): rg = river flow direction (downstream), b = distance to the nearest foam emitter
// (shore boulders, bridge piers; 0..3 m), a = river band mask
let W: Uint8Array | null = null, texW: THREE.DataTexture | null = null;
function flowTex(): THREE.DataTexture {
  if (texW) return texW;
  const N = SN; W = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = i - EXT, z = j - EXT, k = (j * N + i) * 4;
    W[k] = 128; W[k + 1] = 255; W[k + 2] = 255; W[k + 3] = 0;
    if (heightAt(x, z) > 0.6) continue;
    const dr = distToRiver(x, z); if (dr > riverHalfAt(x, z) + 4) continue;
    const gx = distToRiver(x + 0.5, z) - distToRiver(x - 0.5, z), gz = distToRiver(x, z + 0.5) - distToRiver(x, z - 0.5);
    let tx = -gz, tz = gx; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    if (tz < 0) { tx = -tx; tz = -tz; }
    W[k] = (tx * 0.5 + 0.5) * 255; W[k + 1] = (tz * 0.5 + 0.5) * 255;
    W[k + 3] = (0.2 + 0.8 * Math.max(0, Math.min(1, 1 - dr / (riverHalfAt(x, z) + 0.5)))) * 255; // a: 0.2 + 0.8 * centre-ness across the channel
  }
  texW = new THREE.DataTexture(W, N, N, THREE.RGBAFormat);
  texW.magFilter = texW.minFilter = THREE.LinearFilter; texW.generateMipmaps = false; texW.needsUpdate = true;
  return texW;
}
/** foam rings around boulders / piers standing in the water: [x, z, radius] */
export function setFoamEmitters(list: [number, number, number][]) {
  flowTex();
  const all = list.slice();
  for (const b of MAP.bridges) {
    const along = b.axis === 'x' ? b.w : b.d;
    for (let t = -along / 2; t <= along / 2; t += 2.5) {
      const x = b.axis === 'x' ? b.x + t : b.x, z = b.axis === 'x' ? b.z : b.z + t;
      if (heightAt(x, z) < -0.3) all.push([x, z, 1.4]);
    }
  }
  const N = SN, w = W!;
  for (const [cx, cz, r] of all) {
    const R = r + 3;
    for (let z = Math.floor(cz - R); z <= Math.ceil(cz + R); z++) for (let x = Math.floor(cx - R); x <= Math.ceil(cx + R); x++) {
      const i = x + EXT, j = z + EXT; if (i < 0 || j < 0 || i >= N || j >= N) continue;
      const d = Math.max(0, Math.hypot(x - cx, z - cz) - r), k = (j * N + i) * 4 + 2;
      w[k] = Math.min(w[k], Math.min(1, d / 3) * 255);
    }
  }
  texW!.needsUpdate = true;
}

export function buildWater(parent: THREE.Object3D, q: Quality): THREE.Mesh {
  const s = buildSplat();
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.07, metalness: 0.0 });
  const u = {
    tB: { value: s.texB }, tD: { value: s.texD }, tWN: { value: waterNormalTexture() }, uTime: shared.uTime, uNoise: shared.uNoise,
    cShallow: { value: new THREE.Color(0x4fd4d6) }, cMid: { value: new THREE.Color(0x1f96c6) }, cDeep: { value: new THREE.Color(0x1660a8) },
    cFar: { value: new THREE.Color(0x0e468c) }, cRivM: { value: new THREE.Color(0x2c8a80) }, cFoam: { value: new THREE.Color(0xf6f4ec) },
    cRivS: { value: new THREE.Color(0x7ccfb2) }, cRivD: { value: new THREE.Color(0x123f48) }, tW: { value: flowTex() },
    uIslets: { value: ISLETS.map((i) => new THREE.Vector3(i.x, i.z, i.r)) },
    cSky: { value: new THREE.Color(0x9cc4ec) }, uSunV: { value: SUN_DIR.clone().negate().normalize() },
  };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWPos;
uniform sampler2D tB, tD, tWN, uNoise, tW; uniform float uTime;
uniform vec3 cShallow, cMid, cDeep, cFar, cFoam, cRivS, cRivM, cRivD, cSky, uSunV;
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
  vec4 Wm = texture2D(tW, (p + ${(EXT + 0.5).toFixed(1)}) / ${SN.toFixed(1)}) * vec4(1.0, 1.0, 1.0, step(abs(p.x), ${EXT.toFixed(1)}) * step(abs(p.y), ${EXT.toFixed(1)}));
  {
    // river: stylized 2-octave ripples advected along the flow direction (two-phase flow map, no stretching)
    vec2 fl = (Wm.rg * 2.0 - 1.0) * 1.6;
    float ph0 = fract(uTime * 0.12), ph1 = fract(uTime * 0.12 + 0.5);
    float wB = abs(ph0 * 2.0 - 1.0);
    vec2 q0 = p - fl * ph0 * 4.0, q1 = p - fl * ph1 * 4.0 + 0.37;
    vec2 r0 = (texture2D(tWN, q0 * 0.09).xy * 2.0 - 1.0) * 0.7 + (texture2D(tWN, q0 * 0.24).xy * 2.0 - 1.0) * 0.45;
    vec2 r1 = (texture2D(tWN, q1 * 0.09).xy * 2.0 - 1.0) * 0.7 + (texture2D(tWN, q1 * 0.24).xy * 2.0 - 1.0) * 0.45;
    nxy = mix(nxy, mix(r0, r1, wB) * 1.25, Wm.a);
  }
  float nStr = mix(0.34, 0.1, smoothstep(30.0, 400.0, dist));
  wN = normalize(vec3(nxy.x * nStr, 1.0, nxy.y * nStr));
  // colour by depth
  // sea: a narrow light-turquoise shallow band, then clearly deeper blue
  vec3 col = mix(cShallow, cMid, smoothstep(0.05, 0.6, depth));
  col = mix(col, cDeep, smoothstep(0.9, 3.0, depth));
  col = mix(col, cFar, far);
  vec4 Dm = texture2D(tD, suv) * inside;
  // river: muted green-teal, darker along the thalweg (depth), clear olive shallows at the banks
  float riv = Dm.r * (1.0 - smoothstep(150.0, 175.0, length(p)));
  // river (greener / darker than the sea): narrow shallow rim -> teal -> dark channel, by cross-channel position
  float cen = clamp((Wm.a - 0.2) / 0.8, 0.0, 1.0);
  float rk = max(cen, smoothstep(0.0, 1.6, depth) * 0.6) + (texture2D(uNoise, p * 0.05).g - 0.5) * 0.12;
  vec3 rc = mix(cRivS, cRivM, smoothstep(0.02, 0.16, rk));
  rc = mix(rc, cRivD, smoothstep(0.3, 0.75, rk));
  // contact darkening in the water right around boulders / bridge piers (eddy shadow)
  rc *= mix(0.72, 1.0, smoothstep(0.15, 0.9, Wm.b * 3.0 / 2.2));
  col = mix(col, rc, riv);
  // caustic shimmer in the shallows
  float caus = texture2D(uNoise, p * 0.35 + nxy * 0.3 + uTime * 0.02).b;
  col += vec3(0.08, 0.12, 0.1) * smoothstep(0.6, 1.0, 1.0 - caus) * (1.0 - smoothstep(0.2, 1.6, depth));
  // foam: contact band + surf lines rolling toward shore
  float fn = texture2D(uNoise, p * 0.25 + vec2(uTime * 0.03, 0.0)).r;
  float fn2 = texture2D(uNoise, p * 0.9 - vec2(0.0, uTime * 0.05)).a;
  float cliffK = Dm.g;
  float shore = 1.0 - smoothstep(0.0, 0.14 + fn * 0.22 + cliffK * 0.35 + 0.1 * (0.5 + 0.5 * sin(uTime * 1.1 + fn * 5.0)), depth);
  // lacy foam band beyond the contact line, fading (and tinting turquoise) with depth
  float lace = smoothstep(0.42, 0.72, fn2 * 0.7 + fn * 0.5);
  float band = (1.0 - smoothstep(0.15, 0.75 + cliffK * 0.6, depth)) * lace;
  float surf = smoothstep(0.82, 1.0, sin(depth * 7.0 - uTime * 1.7 + fn * 5.0)) * (1.0 - smoothstep(0.3, 1.4 + cliffK, depth)) * smoothstep(0.35, 0.65, fn2);
  float near = max(inside, 1.0 - smoothstep(4.0, 12.0, isl));
  float rivDamp = 1.0 - riv * 0.75;
  wFoam = clamp(shore * (0.65 + 0.5 * fn2) + band * 0.55 + surf * (0.8 + cliffK * 0.5), 0.0, 1.0) * near * rivDamp;
  // river: soft contact foam line along the banks + slow drifting flecks (gentle, no surf)
  float pulse = 0.5 + 0.5 * sin(uTime * 1.3 + fn * 6.0 + p.x * 0.05);
  // continuous bank foam line: always present, thickness breathing with time and noise
  float rivFoam = riv * (1.0 - smoothstep(0.02, 0.08 + 0.06 * pulse + fn * 0.06, depth)) * (0.55 + 0.45 * smoothstep(0.2, 0.6, fn2));
  // foam rings around boulders / bridge piers (breaking, drifting downstream)
  float fd = Wm.b * 3.0;
  float ringW = 0.18 + 0.2 * pulse + fn * 0.2;
  float ringF = (1.0 - smoothstep(ringW * 0.5, ringW + 0.15, fd)) * smoothstep(0.35, 0.65, fn2 + fn * 0.3) * step(fd, 2.9) * step(0.02, depth);
  rivFoam = max(rivFoam, ringF * 0.8);
  wFoam = max(wFoam, clamp(rivFoam, 0.0, 0.85) * near);
  // cheap sky reflection: fresnel toward a sky tint (env-map reflections stay on), brighter at grazing angles
  vec3 vdir = normalize(cameraPosition - vWPos);
  float fres = pow(1.0 - max(dot(wN, vdir), 0.0), 4.0);
  col = mix(col, cSky, clamp(fres * 0.8 + 0.06, 0.0, 0.55) * (1.0 - wFoam));
  // sun glint sparkle on wave crests (cheap: half-vector against the perturbed normal)
  vec3 hv = normalize(vdir + uSunV);
  // stylized sun highlight: two slow scrolling normal layers, hard-thresholded sun-aligned specular (no sparkle noise)
  vec3 sn = normalize(vec3((n1.xy * 0.6 + n2.xy * 0.4) * 0.35, 1.0).xzy);
  float sp = dot(reflect(-vdir, sn), uSunV);
  float glint = smoothstep(0.965, 0.975, sp) * 0.22 + smoothstep(0.9, 0.965, sp) * 0.05;
  col += vec3(1.0, 0.9, 0.7) * glint * (1.0 - wFoam) * (1.0 - smoothstep(80.0, 300.0, dist));
  vec3 fc = mix(cFoam, mix(cShallow, cFoam, 0.55), smoothstep(0.05, 0.6, depth));
  col = mix(col, fc, wFoam);
  diffuseColor.rgb = col;
}`)
      .replace('#include <opaque_fragment>', 'outgoingLight = min(outgoingLight, vec3(0.92));\n#include <opaque_fragment>')
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('? getShadow( directionalShadowMap[ i ]', '? 0.75 + 0.25 * getShadow( directionalShadowMap[ i ]'))
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.32, 0.9, wFoam);')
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
