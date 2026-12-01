// Shared vertex-colour + procedural-pattern material for all merged static geometry and props.
// The per-vertex attribute `aMat` selects a world-space pattern (plaster, planks, roof tiles,
// corrugated metal, masonry, concrete, glass...) with bump-mapped normals, so the entire island's
// buildings can be drawn with a handful of draw calls and no texture downloads.
import * as THREE from 'three';
import { noiseTexture } from './noise';

export const shared = {
  uTime: { value: 0 },
  uNoise: { value: null as THREE.Texture | null },
  /** followed fighter position: geometry between the camera and this point is cut away (soft circle) */
  uFocus: { value: new THREE.Vector3(0, -1000, 0) },
  /** MSAA available (medium/high): occlusion cutout uses alpha-to-coverage for a soft edge */
  a2c: true,
};

export const GLSL_COMMON = /* glsl */`
float wHash(float n){ return fract(sin(n*127.1+311.7)*43758.5453); }
vec3 wBumpN(vec3 pos, vec3 n, float h){
  vec3 dpx = dFdx(pos), dpy = dFdy(pos);
  float dhx = dFdx(h), dhy = dFdy(h);
  vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
  float det = dot(dpx, r1);
  vec3 g = sign(det) * (dhx * r1 + dhy * r2);
  return normalize(abs(det) * n - g);
}
`;

export interface UberOpts { occlude?: boolean; wind?: number; grass?: boolean; side?: THREE.Side; glow?: boolean; cards?: THREE.Texture }

export function makeUber(opts: UberOpts = {}): THREE.MeshStandardMaterial {
  shared.uNoise.value = noiseTexture().tex;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.0, side: opts.side ?? THREE.FrontSide });
  const wind = opts.wind ?? 0;
  if (opts.cards) { mat.map = opts.cards; mat.alphaTest = 0.5; mat.side = THREE.DoubleSide; }
  const occl = opts.occlude !== false;
  const a2c = shared.a2c;
  if (a2c && (occl || opts.cards)) mat.alphaToCoverage = true;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = shared.uTime;
    sh.uniforms.uNoise = shared.uNoise;
    sh.uniforms.uFocus = shared.uFocus;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aMat;
varying float vMat;
varying vec3 vWPos;
varying vec3 vWNrm;
uniform float uTime;
`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vMat = aMat;
${wind > 0 ? `{
  vec3 ip = vec3(0.0);
  #ifdef USE_INSTANCING
  ip = instanceMatrix[3].xyz;
  #endif
  float ph = uTime * 1.6 + ip.x * 0.23 + ip.z * 0.19;
  ${opts.grass
    ? `float k = max(0.0, position.y) * ${wind.toFixed(3)};
  transformed.x += (sin(ph) * 0.6 + sin(ph * 2.7 + position.x * 3.0) * 0.4) * k;
  transformed.z += (cos(ph * 0.8) * 0.5) * k;`
    : `float k = max(0.0, position.y - 1.2); k = k * k * ${wind.toFixed(4)};
  transformed.x += (sin(ph) * 0.7 + sin(ph * 2.3 + position.y) * 0.3) * k;
  transformed.z += (cos(ph * 0.83) * 0.6) * k;`}
}` : ''}`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
{
  vec4 wp4 = vec4(transformed, 1.0);
  vec3 wn = objectNormal;
  #ifdef USE_INSTANCING
  wp4 = instanceMatrix * wp4;
  wn = mat3(instanceMatrix) * wn;
  #endif
  wp4 = modelMatrix * wp4;
  vWPos = wp4.xyz;
  vWNrm = normalize(mat3(modelMatrix) * wn);
}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying float vMat;
varying vec3 vWPos;
varying vec3 vWNrm;
uniform sampler2D uNoise;
uniform float uTime;
uniform vec3 uFocus;
${GLSL_COMMON}
`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float pRough = 0.85; float pMetal = 0.0; float pBump = 0.0; vec3 pEmis = vec3(0.0);
${opts.cards ? `if (floor(vMat + 0.5) != 22.0) { diffuseColor = vec4(diffuse * vColor.rgb, 1.0); }` : ''}
{
  vec3 wp = vWPos; vec3 wn = normalize(vWNrm); vec3 an = abs(wn);
  float m = floor(vMat + 0.5);
  vec2 puv = an.y > 0.72 ? wp.xz : (an.x > an.z ? vec2(wp.z, wp.y) : vec2(wp.x, wp.y));
  float aa = clamp(1.6 - length(fwidth(puv)) * 9.0, 0.0, 1.0); // pattern fade with distance
  float nF = texture2D(uNoise, puv * 0.37).r;
  float nM = texture2D(uNoise, wp.xz * 0.045 + wp.y * 0.02).g;
  float nD = texture2D(uNoise, puv * 1.7).a;
  vec3 col = diffuseColor.rgb;
  float pat = 1.0;
  vec2 sd = normalize(wn.xz + vec2(1e-5, 0.0)); vec2 sp = vec2(-sd.y, sd.x);
  if (m > 22.5 && m < 23.5) {  // 23 weathered plaster: rain streaks, damp / sun-bleached patches, spalls
    float bl = texture2D(uNoise, puv * 0.11).g;
    pat = (0.9 + 0.14 * nF) * (0.93 + 0.09 * bl) * (0.96 + 0.08 * nD);
    float wall = 1.0 - step(0.45, an.y);
    float st = texture2D(uNoise, vec2(puv.x * 0.9, puv.y * 0.045)).r;
    float st2 = texture2D(uNoise, vec2(puv.x * 3.1 + 0.3, puv.y * 0.09)).a;
    float streak = smoothstep(0.56, 0.86, st * 0.65 + st2 * 0.45) * wall;
    col *= 1.0 - streak * 0.14;
    col = mix(col, col * vec3(0.9, 0.85, 0.76), smoothstep(0.55, 0.9, nM) * 0.45);
    float spall = smoothstep(0.8, 0.86, texture2D(uNoise, puv * 0.19 + 0.41).b * 0.6 + texture2D(uNoise, puv * 0.07).r * 0.5) * wall;
    if (spall > 0.01) { // exposed brick under broken plaster
      float v = puv.y / 0.12; float ri = floor(v); float fv = fract(v);
      float u = puv.x / 0.25 + mod(ri, 2.0) * 0.5; float fu = fract(u);
      float mortar = smoothstep(0.0, 0.08, fu) * smoothstep(1.0, 0.92, fu) * smoothstep(0.0, 0.14, fv) * smoothstep(1.0, 0.86, fv);
      col = mix(col, vec3(0.5, 0.27, 0.19) * mix(0.62, 1.0, mortar) * (0.85 + 0.3 * wHash(ri * 5.0 + floor(u))), spall * 0.9);
      pBump = mortar * spall;
    }
    pBump += nD * 0.35 + nF * 0.4; pRough = 0.9 + 0.08 * streak;
  } else if (m > 23.5 && m < 25.5) { // 24 weathered tiles, 25 mossy tiles
    if (an.y > 0.2) {
      float r = dot(wp.xz, sd) / 0.4; float ri = floor(r); float rf = fract(r);
      float a = dot(wp.xz, sp) / 0.36 + wHash(ri) * 0.5; float ai = floor(a); float af = fract(a);
      float sh = sin(af * 3.14159);
      float lip = smoothstep(0.0, 0.3, rf);
      float bev = smoothstep(0.0, 0.12, af) * smoothstep(1.0, 0.88, af); // bevelled tile sides
      float th = wHash(ri * 7.0 + ai * 1.31);
      float stepK = 0.62 + 0.38 * smoothstep(0.0, 0.55, rf);          // overlapping course: shadowed under each row lip
      pat = (0.8 + 0.32 * th) * mix(0.4, 1.0, lip) * (0.72 + 0.3 * sh) * stepK * mix(0.7, 1.0, bev);
      // per-house dirt / weathering streaks (low frequency, world space) + odd replaced (lighter) tiles
      float dirt = texture2D(uNoise, vec2(dot(wp.xz, sp) * 0.18, dot(wp.xz, sd) * 0.025) + floor(wp.xz / 9.0) * 0.37).g;
      col *= 1.0 - smoothstep(0.5, 0.82, dirt) * 0.22;
      col *= 1.0 + step(0.955, wHash(ri * 3.7 + ai * 5.9)) * 0.18;
      col *= mix(vec3(1.06, 0.96, 0.9), vec3(0.92, 0.98, 1.04), wHash(ri * 3.1 + ai * 9.7)); // fired-clay tone jitter
      // grime runs down the slope, darker in the tile gutters
      float run = texture2D(uNoise, vec2(dot(wp.xz, sp) * 0.6, dot(wp.xz, sd) * 0.05)).r;
      col *= 1.0 - smoothstep(0.55, 0.85, run) * 0.18 * (1.0 - sh * 0.5);
      pat *= 0.9 + 0.2 * nM;
      pBump = sh * 1.0 + rf * 1.8 + bev * 0.5;
      pRough = 0.68 + 0.2 * th;
      if (m > 24.5) {
        float mo = smoothstep(0.66, 0.86, texture2D(uNoise, wp.xz * 0.13 + 0.2).g * 0.8 + nF * 0.35 + (1.0 - lip) * 0.12);
        mo *= 0.55 + 0.45 * smoothstep(0.3, 0.7, texture2D(uNoise, puv * 1.3).a); // speckled, in the tile gaps
        col = mix(col, vec3(0.26, 0.3, 0.12) * (0.8 + 0.4 * nD), mo * 0.55);
        pRough = mix(pRough, 0.97, mo); pBump += mo * nD;
      }
    } else { pat = 0.85; pRough = 0.8; }
  } else if (m > 25.5 && m < 26.5) { // 26 rubber / matte plastic
    pat = 0.92 + 0.1 * nF; pRough = 0.96; pBump = nD * 0.1;
  } else if (m < 0.5) {               // plain painted
    pat = 0.94 + 0.12 * nF; pRough = 0.8;
  } else if (m < 1.5) {        // plaster
    float bl = texture2D(uNoise, puv * 0.11).g;
    pat = (0.88 + 0.16 * nF) * (0.92 + 0.1 * bl) * (0.96 + 0.08 * nD);
    pBump = nD * 0.35 + nF * 0.4; pRough = 0.92;
  } else if (m < 2.5 || (m > 9.5 && m < 10.5)) { // planks (2 horizontal, 10 vertical)
    float c = m < 2.5 ? puv.y / 0.21 : puv.x / 0.24;
    float along = m < 2.5 ? puv.x : puv.y;
    float row = floor(c); float f = fract(c);
    float seam = smoothstep(0.0, 0.07, f) * smoothstep(1.0, 0.93, f);
    float gr = texture2D(uNoise, m < 2.5 ? vec2(along * 0.12, c * 0.9) : vec2(c * 0.9, along * 0.12)).a;
    pat = (0.8 + 0.34 * wHash(row)) * mix(0.55, 1.0, seam) * (0.86 + 0.24 * gr);
    pBump = seam * 0.9 + gr * 0.2; pRough = 0.86;
  } else if (m < 3.5) {        // clay roof tiles
    if (an.y > 0.2) {
      float r = dot(wp.xz, sd) / 0.3; float ri = floor(r); float rf = fract(r);
      float a = dot(wp.xz, sp) / 0.27 + wHash(ri) * 0.5; float ai = floor(a); float af = fract(a);
      float sh = sin(af * 3.14159);
      float lip = smoothstep(0.0, 0.22, rf);
      pat = (0.78 + 0.36 * wHash(ri * 7.0 + ai * 1.31)) * mix(0.5, 1.0, lip) * (0.72 + 0.3 * sh);
      pat *= 0.9 + 0.2 * nM;
      pBump = sh * 0.7 + rf * 0.9;
    } else pat = 0.85;
    pRough = 0.78;
  } else if (m < 4.5 || (m > 15.5 && m < 17.5)) { // corrugated metal
    float c = m > 16.5 ? wp.z : (m > 15.5 ? wp.x : (an.y > 0.45 ? dot(wp.xz, sp) : puv.x));
    float s = sin(c / 0.16 * 6.2831);
    float rust = smoothstep(0.55, 0.85, nM + nF * 0.3);
    pat = (0.86 + 0.14 * s) * (0.9 + 0.12 * nF);
    if (m > 15.5) { // shipping containers: vertical rust runs + worn paint patches
      float along = m > 16.5 ? wp.z : wp.x;
      float run = texture2D(uNoise, vec2(along * 0.55, wp.y * 0.05)).r;
      float run2 = texture2D(uNoise, vec2(along * 1.9 + 0.3, wp.y * 0.12)).a;
      rust = max(rust * 0.6, smoothstep(0.58, 0.88, run * 0.7 + run2 * 0.5));
      // roof: pooled-water rust blooms + dirt
      if (an.y > 0.7) rust = max(rust, smoothstep(0.5, 0.8, nM * 0.8 + nF * 0.4) * 0.5);
      // thin rust tears running down from the top seams / hardware
      float tear = smoothstep(0.78, 0.95, texture2D(uNoise, vec2(along * 3.1, 0.37)).r) * (0.55 + 0.45 * texture2D(uNoise, vec2(along * 3.1, wp.y * 0.25)).g) * step(an.y, 0.5);
      float chip = smoothstep(0.7, 0.8, texture2D(uNoise, puv * 0.6).a);
      col = mix(col, vec3(0.3, 0.12, 0.05), clamp(rust * 0.6 + tear * 0.55, 0.0, 0.85));
      col = mix(col, vec3(0.46, 0.45, 0.43), chip * 0.4 * (1.0 - rust)); // worn-through bare steel
      col *= 0.9 + 0.1 * nD; // grime mottling
    } else {
      col = mix(col, col * vec3(0.95, 0.72, 0.52), rust * 0.45);
      if (an.y < 0.45) { // walls: vertical grime / rain streaks
        float st = texture2D(uNoise, vec2(puv.x * 0.8, puv.y * 0.035)).r;
        col *= 1.0 - smoothstep(0.55, 0.85, st) * 0.22;
        col = mix(col, col * vec3(0.9, 0.7, 0.5), smoothstep(0.8, 0.95, texture2D(uNoise, vec2(puv.x * 2.3, 0.61)).g) * 0.35);
      }
    }
    pBump = s * 0.55; pRough = 0.6 + rust * 0.3; pMetal = 0.12 * (1.0 - rust);
  } else if (m > 18.5 && m < 19.5) { // natural rock: triplanar noise, strata, crevices, moss on top
    vec3 bw = an * an * an * an; bw /= (bw.x + bw.y + bw.z);
    float r1 = texture2D(uNoise, wp.zy * 0.17).r * bw.x + texture2D(uNoise, wp.xz * 0.17).r * bw.y + texture2D(uNoise, wp.xy * 0.17).r * bw.z;
    float r2 = texture2D(uNoise, wp.zy * 0.71).a * bw.x + texture2D(uNoise, wp.xz * 0.71).a * bw.y + texture2D(uNoise, wp.xy * 0.71).a * bw.z;
    float r3 = texture2D(uNoise, wp.zy * 0.05 + 0.3).g * bw.x + texture2D(uNoise, wp.xz * 0.05 + 0.3).g * bw.y + texture2D(uNoise, wp.xy * 0.05 + 0.3).g * bw.z;
    float strata = 0.5 + 0.5 * sin(wp.y * 3.4 + r1 * 4.0 + r3 * 3.0);
    float crev = smoothstep(0.9, 0.99, 1.0 - abs(r1 * 2.0 - 1.0)) * (0.5 + 0.5 * r2);
    pat = (0.74 + 0.3 * r1) * (0.9 + 0.14 * r2) * (0.92 + 0.1 * strata) * (1.0 - 0.16 * crev);
    col *= mix(vec3(0.94, 0.96, 1.02), vec3(1.06, 1.0, 0.92), r3);
    float moss = smoothstep(0.55, 0.8, wn.y) * smoothstep(0.42, 0.62, r3 + (r2 - 0.5) * 0.5);
    col = mix(col, vec3(0.157, 0.254, 0.042) * (0.75 + 0.45 * r2), moss * 0.7);
    pBump = r1 * 0.9 + r2 * 0.55 + strata * 0.25 - crev * 0.8;
    pRough = 0.9;
  } else if (m < 5.5) { // masonry
    {
      float v = puv.y / 0.34; float ri = floor(v); float fv = fract(v);
      float u = puv.x / 0.62 + wHash(ri) * 3.0; float ci = floor(u); float fu = fract(u);
      float mortar = smoothstep(0.0, 0.07, fu) * smoothstep(1.0, 0.93, fu) * smoothstep(0.0, 0.1, fv) * smoothstep(1.0, 0.9, fv);
      pat = (0.72 + 0.42 * wHash(ri * 13.0 + ci)) * mix(0.5, 1.0, mortar) * (0.85 + 0.25 * nF);
      pBump = mortar * (0.7 + 0.5 * nF);
    }
    pRough = 0.9;
  } else if (m < 6.5) {        // brick
    float v = puv.y / 0.12; float ri = floor(v); float fv = fract(v);
    float u = puv.x / 0.25 + mod(ri, 2.0) * 0.5; float ci = floor(u); float fu = fract(u);
    float mortar = smoothstep(0.0, 0.08, fu) * smoothstep(1.0, 0.92, fu) * smoothstep(0.0, 0.14, fv) * smoothstep(1.0, 0.86, fv);
    pat = (0.8 + 0.3 * wHash(ri * 5.0 + ci)) * mix(0.6, 1.0, mortar);
    pBump = mortar; pRough = 0.9;
  } else if (m < 7.5) {        // concrete panels
    vec2 pg = puv / vec2(2.4, 1.6);
    vec2 fp = fract(pg);
    float seam = smoothstep(0.0, 0.012, fp.x) * smoothstep(0.0, 0.02, fp.y);
    float stain = smoothstep(0.4, 0.9, nM) * 0.25;
    pat = (0.9 + 0.12 * nF) * mix(0.7, 1.0, seam) * (1.0 - stain) * (0.95 + 0.08 * nD);
    pBump = seam * 0.4 + nD * 0.25; pRough = 0.93;
  } else if (m < 8.5) {        // painted metal
    pat = 0.93 + 0.1 * nF; pRough = 0.42; pMetal = 0.55; pBump = nD * 0.05;
  } else if (m < 9.5) {        // gold trim (emissive glow)
    pat = 0.9 + 0.2 * nF; pRough = 0.28; pMetal = 1.0;
    pEmis = col * 0.9 + vec3(0.12, 0.07, 0.01);
  } else if (m < 11.5) {       // glass
    float sky = smoothstep(-0.2, 0.9, wn.y) ;
    pat = 1.0; pRough = 0.06; pMetal = 0.2;
    col = col * (0.55 + 0.3 * nM);
    pEmis = vec3(1.0, 0.72, 0.38) * 0.12 * step(0.72, wHash(floor(wp.x * 0.7) + floor(wp.z * 0.7) * 17.0 + floor(wp.y))) ;
  } else if (m < 12.5) {       // foliage (soft clumps, no cellular grain)
    float l1 = texture2D(uNoise, puv * 0.33).r;
    float l2 = texture2D(uNoise, puv * 0.9 + 0.37).g;
    pat = (0.8 + 0.28 * smoothstep(0.15, 0.85, l1)) * (0.92 + 0.12 * l2);
    pBump = l1 * 0.6 + l2 * 0.3; pRough = 0.8;
    pEmis = col * 0.05;
  } else if (m < 13.5) {       // asphalt
    pat = 0.85 + 0.2 * nD + 0.1 * nF; pRough = 0.95; pBump = nD * 0.3;
  } else if (m < 14.5) {       // canvas / cloth
    pat = 0.9 + 0.12 * nF + 0.05 * sin(puv.x * 60.0); pRough = 0.95; pBump = nD * 0.2;
  } else if (m < 15.5) {       // hay / straw
    float st = texture2D(uNoise, vec2(puv.x * 0.6, puv.y * 5.0)).a;
    pat = 0.75 + 0.45 * st; pBump = st * 0.8; pRough = 0.95;
  } else if (m < 18.5) {       // lamp glass, emissive
    pat = 1.0; pEmis = col * 2.2; pRough = 0.2;
  } else if (m < 20.5) {       // bark
    float st = texture2D(uNoise, vec2(atan(wn.z, wn.x) * 0.8, wp.y * 0.6)).r;
    pat = 0.7 + 0.45 * st; pBump = st; pRough = 0.95;
  } else if (m < 21.5) {      // 21 painted wood / misc
    pat = 0.9 + 0.15 * nF; pBump = nD * 0.15; pRough = 0.75;
  } else if (m < 22.5) {      // 22 leaf cards (alpha-tested)
    pat = 1.0; pRough = 0.75; pEmis = col * 0.06;
  } else {                     // 30 vehicle glazing (prop kit): glossy dark glass + fake sky-reflection strip
    vec3 vd = normalize(cameraPosition - wp);
    float fres = pow(1.0 - clamp(dot(wn, vd), 0.0, 1.0), 2.0);
    float sk = fract((wp.x - wp.z) * 0.28 + wp.y * 1.1);
    float strip = smoothstep(0.0, 0.05, sk) * smoothstep(0.34, 0.26, sk);
    vec3 skyC = vec3(0.62, 0.76, 0.9);
    col = col * 0.9 + skyC * (0.12 + 0.3 * fres) + skyC * 0.55 * strip;
    pat = 1.0; pRough = 0.22; pMetal = 0.15;
    pEmis = skyC * (0.06 + 0.22 * strip);
  }
  pat = mix(0.95, pat, aa);
  col *= pat;
  diffuseColor.rgb = col;
  pBump *= aa;
}
`)
      .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
${occl ? `{
  // occlusion: a soft circular cutout (constant screen size) around the camera->fighter ray,
  // only for geometry above the fighter's head and in front of it. No dithering.
  vec3 ro = cameraPosition; vec3 rd = uFocus + vec3(0.0, 1.0, 0.0) - ro; float L = length(rd); rd /= max(L, 1e-3);
  vec3 w = vWPos - ro; float t = dot(w, rd);
  if (t > 0.0 && t < L - 0.3 && vWPos.y > uFocus.y + 1.6) {
    float d = length(w - rd * t);
    float R = 4.2 * t / L;
    float keep = max(smoothstep(R * 0.95, R, d), 1.0 - smoothstep(uFocus.y + 1.6, uFocus.y + 1.85, vWPos.y)); // narrow edge: clean cutaway, no wide dither band
    ${a2c ? 'diffuseColor.a *= keep; if (diffuseColor.a < 0.01) discard;' : 'if (keep < 0.5) discard;'}
  }
}` : ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = pRough;`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
metalnessFactor = pMetal;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = wBumpN(-vViewPosition, normal, pBump * 0.012);${opts.cards ? '\n#ifdef DOUBLE_SIDED\nif (floor(vMat + 0.5) == 22.0) normal *= faceDirection;\n#endif' : ''}${opts.grass ? '\nnormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);' : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += pEmis;`);
  };
  mat.customProgramCacheKey = () => 'uber' + (a2c ? 'A' : '') + (opts.occlude === false ? 'n' : 'o') + wind + (opts.grass ? 'g' : '') + (opts.side ?? 0) + (opts.cards ? 'c' : '');
  return mat;
}
