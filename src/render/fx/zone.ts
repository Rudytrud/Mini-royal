// Survival-zone visuals: translucent orange-red energy curtain with scrolling noise, a faint
// terrain-draped tint outside the safe zone, and a thin white/gold ring marking the next zone.
import * as THREE from 'three';
import type { ZoneState } from '../../shared/types';
import { surfaceY } from '../../shared/map';

const EXTENT = 230, RES = 256;
let heightTex: THREE.DataTexture | null = null;
/** island surface heights baked once into a half-float texture for vertex-shader draping */
export function heightTexture(): THREE.DataTexture {
  if (heightTex) return heightTex;
  const data = new Uint16Array(RES * RES);
  for (let j = 0; j < RES; j++) for (let i = 0; i < RES; i++) {
    const x = -EXTENT + (i / (RES - 1)) * EXTENT * 2, z = -EXTENT + (j / (RES - 1)) * EXTENT * 2;
    data[j * RES + i] = THREE.DataUtils.toHalfFloat(Math.max(-0.2, surfaceY(x, z)));
  }
  const t = new THREE.DataTexture(data, RES, RES, THREE.RedFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true;
  heightTex = t;
  return t;
}

const DRAPE_VS = `
attribute float aT; attribute float aA;
uniform sampler2D uH; uniform vec2 uC; uniform float uR; uniform float uSpan; uniform float uPow; uniform float uLift;
varying float vT; varying vec2 vW; varying float vD;
void main(){
  vD = pow(aT, uPow) * uSpan;
  float r = max(0.0, uR + vD);
  vec2 w = uC + vec2(cos(aA), sin(aA)) * r;
  vec2 huv = (w + ${EXTENT.toFixed(1)}) / ${(EXTENT * 2).toFixed(1)};
  float h = texture2D(uH, clamp(huv, 0.0, 1.0)).r;
  vT = aT; vW = w;
  gl_Position = projectionMatrix * viewMatrix * vec4(w.x, h + uLift, w.y, 1.0);
}`;

function polarGrid(angSeg: number, radSeg: number): THREE.BufferGeometry {
  const pos: number[] = [], t: number[] = [], a: number[] = [], idx: number[] = [];
  for (let j = 0; j <= radSeg; j++) for (let i = 0; i <= angSeg; i++) { pos.push(0, 0, 0); t.push(j / radSeg); a.push((i / angSeg) * Math.PI * 2); }
  const row = angSeg + 1;
  for (let j = 0; j < radSeg; j++) for (let i = 0; i < angSeg; i++) {
    const p = j * row + i; idx.push(p, p + row, p + 1, p + 1, p + row, p + row + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aT', new THREE.Float32BufferAttribute(t, 1));
  g.setAttribute('aA', new THREE.Float32BufferAttribute(a, 1));
  g.setIndex(idx);
  return g;
}

export class ZoneView {
  private whiteout = { value: 0 };
  readonly group = new THREE.Group();
  private curtain: THREE.Mesh;
  private cMat: THREE.ShaderMaterial;
  private tint: THREE.Mesh;
  private tMat: THREE.ShaderMaterial;
  private ring: THREE.Mesh;
  private rMat: THREE.ShaderMaterial;
  private t = 0;
  private inner: THREE.Mesh;
  private iMat: THREE.ShaderMaterial;

  constructor(quality: 'low' | 'medium' | 'high') {
    const H = heightTexture();
    const cg = new THREE.CylinderGeometry(1, 1, 1, quality === 'low' ? 96 : 160, 1, true);
    cg.translate(0, 0.5, 0);
    this.cMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uWinter: this.whiteout, uTime: { value: 0 }, uR: { value: 190 }, uH: { value: H } },
      vertexShader: `varying vec2 vUv; varying vec3 vW; varying vec3 vN; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `
        varying vec2 vUv; varying vec3 vW; uniform float uTime, uWinter; uniform float uR; uniform sampler2D uH;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        varying vec3 vN;
        float hexEdge(vec2 p){ // distance to hex cell border (0 at edge)
          p.x *= 1.1547; p.y += mod(floor(p.x), 2.0) * 0.5;
          vec2 f = abs(fract(p) - 0.5);
          return abs(max(f.x * 1.5 + f.y, f.y * 2.0) - 1.0);
        }
        void main(){
          float u = vUv.x * 6.2831853 * uR;           // meters along the wall
          vec2 huv = (vW.xz + ${EXTENT.toFixed(1)}) / ${(EXTENT * 2).toFixed(1)};
          float ground = texture2D(uH, clamp(huv, 0.0, 1.0)).r;
          float d = max(0.0, vW.y - ground);           // meters above the terrain
          vec3 V = normalize(cameraPosition - vW);
          float fres = pow(1.0 - abs(dot(normalize(vN), V)), 2.0);   // denser where the wall is seen edge-on
          // vertical energy flow scrolling upward
          float f = n(vec2(u * 0.18, d * 0.07 - uTime * 0.6)) * 0.55 + n(vec2(u * 0.5, d * 0.2 - uTime * 1.4)) * 0.45;
          float streak = smoothstep(0.6, 0.95, n(vec2(u * 0.9, d * 0.01 - uTime * 0.8)));
          float fade = exp(-d * 0.045);
          // bright moving edge line where the wall meets the ground
          float edge = exp(-d * 3.0) * (0.75 + 0.25 * sin(u * 0.9 - uTime * 7.0));
          float glowBase = exp(-d * 0.35) * 0.25;
          vec3 col = mix(vec3(0.9, 0.16, 0.05), vec3(1.0, 0.5, 0.14), f);
          float hexL = (1.0 - smoothstep(0.0, 0.07, hexEdge(vec2(u * 0.33, d * 0.33 - uTime * 0.25)))) * (0.55 + 0.45 * f);
          float stripes = smoothstep(0.82, 1.0, fract(u * 0.06 + d * 0.03 - uTime * 0.2)) * 0.25;
          float a = (0.07 + f * 0.1 + streak * 0.18 + hexL * 0.22 + stripes) * fade + fres * 0.2 * fade + glowBase;
          col += vec3(1.0, 0.6, 0.25) * hexL * 0.6 * fade;
          col += vec3(1.0, 0.75, 0.4) * edge * 1.4;
          gl_FragColor = vec4(mix(col, vec3(0.78,0.94,1.0), uWinter) * (1.0 + streak * 0.5), clamp(a + edge, 0.0, 0.9));
        }`,
    });
    this.curtain = new THREE.Mesh(cg, this.cMat);
    this.curtain.frustumCulled = false; this.curtain.renderOrder = 9;
    this.tMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      uniforms: { uWinter: this.whiteout, uH: { value: H }, uC: { value: new THREE.Vector2() }, uR: { value: 190 }, uSpan: { value: 520 }, uPow: { value: 2.2 }, uLift: { value: 0.3 }, uTime: { value: 0 } },
      vertexShader: DRAPE_VS,
      fragmentShader: `varying float vT; varying vec2 vW; varying float vD; uniform float uTime, uWinter;
        void main(){ float edge = exp(-vD * 0.4);
          // darken the storm side; warm glow only right next to the wall
          gl_FragColor = vec4(mix(mix(vec3(0.1, 0.04, 0.05), vec3(0.9, 0.3, 0.08), edge), vec3(0.66,0.84,1.),uWinter), 0.34 + edge * 0.1); }`,
    });
    this.tint = new THREE.Mesh(polarGrid(quality === 'low' ? 128 : 256, quality === 'low' ? 24 : 40), this.tMat);
    this.tint.frustumCulled = false; this.tint.renderOrder = 2;
    this.rMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      uniforms: { uWinter: this.whiteout, uH: { value: H }, uC: { value: new THREE.Vector2() }, uR: { value: 100 }, uSpan: { value: 0.9 }, uPow: { value: 1 }, uLift: { value: 0.35 }, uTime: { value: 0 } },
      vertexShader: DRAPE_VS.replace('float r = max(0.0, uR + vD);', 'float r = max(0.0, uR + (aT - 0.5) * uSpan);'),
      fragmentShader: `varying float vT; varying vec2 vW; uniform float uTime, uWinter;
        void main(){ float e = 1.0 - abs(vT - 0.5) * 2.0; float pulse = 0.75 + 0.25 * sin(uTime * 3.0);
          gl_FragColor = vec4(mix(vec3(1.0, 0.82, 0.4), vec3(1.0), e) * 1.2, e * 0.85 * pulse); }`,
    });
    this.ring = new THREE.Mesh(polarGrid(quality === 'low' ? 192 : 320, 2), this.rMat);
    this.ring.frustumCulled = false; this.ring.renderOrder = 3;
    this.iMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      uniforms: { uWinter: this.whiteout, uH: { value: H }, uC: { value: new THREE.Vector2() }, uR: { value: 190 }, uSpan: { value: 5 }, uPow: { value: 1 }, uLift: { value: 0.32 }, uTime: { value: 0 } },
      vertexShader: DRAPE_VS.replace('float r = max(0.0, uR + vD);', 'float r = max(0.0, uR - uSpan + aT * uSpan);'),
      fragmentShader: `varying float vT; varying vec2 vW; uniform float uTime, uWinter; uniform vec2 uC; uniform float uR;
        void main(){
          float ang = atan(vW.y - uC.y, vW.x - uC.x) * uR;      // meters along the edge
          float chev = smoothstep(0.35, 0.5, abs(fract(ang * 0.3 + abs(vT - 0.5) * 0.6 - uTime * 0.4) - 0.5));
          float a = pow(vT, 2.2) * 0.5 + chev * vT * 0.22;
          gl_FragColor = vec4(mix(mix(vec3(1.0, 0.35, 0.08), vec3(1.0, 0.75, 0.35), chev), vec3(0.8,0.95,1.),uWinter), a); }`,
    });
    this.inner = new THREE.Mesh(polarGrid(quality === 'low' ? 192 : 320, 4), this.iMat);
    this.inner.frustumCulled = false; this.inner.renderOrder = 3;
    this.group.add(this.tint, this.inner, this.ring, this.curtain);
  }

  set(z: ZoneState, blizzard = false) {
    this.whiteout.value = blizzard ? 1 : 0;
    this.curtain.visible = z.radius > 0.3;
    this.curtain.position.set(z.center.x, -6, z.center.z);
    this.curtain.scale.set(Math.max(0.3, z.radius), 64, Math.max(0.3, z.radius));
    this.cMat.uniforms.uR.value = Math.max(0.3, z.radius);
    this.tMat.uniforms.uC.value.set(z.center.x, z.center.z); this.tMat.uniforms.uR.value = z.radius;
    this.iMat.uniforms.uC.value.set(z.center.x, z.center.z); this.iMat.uniforms.uR.value = z.radius; this.inner.visible = z.radius > 6;
    const showNext = z.nextRadius < z.radius - 0.5 || Math.hypot(z.nextCenter.x - z.center.x, z.nextCenter.z - z.center.z) > 0.5;
    this.ring.visible = showNext && z.nextRadius > 0.3;
    this.rMat.uniforms.uC.value.set(z.nextCenter.x, z.nextCenter.z); this.rMat.uniforms.uR.value = z.nextRadius;
    this.rMat.uniforms.uSpan.value = Math.min(1.2, 0.5 + z.nextRadius * 0.004);
  }
  update(dt: number) {
    this.t += dt;
    this.cMat.uniforms.uTime.value = this.t; this.rMat.uniforms.uTime.value = this.t; this.tMat.uniforms.uTime.value = this.t; this.iMat.uniforms.uTime.value = this.t;
  }
}
