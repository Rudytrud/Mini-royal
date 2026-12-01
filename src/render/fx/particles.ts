// Bounded, pooled point-sprite particles (one draw call per blend mode, no per-frame allocation).
import * as THREE from 'three';

const VS = `
attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
varying vec3 vC; varying float vA; uniform float uScale;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uScale / -mv.z, 0.0, 256.0);
  vC = aColor; vA = aAlpha;
}`;
const FS = `
varying vec3 vC; varying float vA; uniform float uHard;
void main(){
  vec2 d = gl_PointCoord - 0.5; float r = length(d) * 2.0;
  if (r > 1.0) discard;
  float a = mix(1.0 - r * r, smoothstep(1.0, 0.6, r), uHard);
  gl_FragColor = vec4(vC, vA * a);
}`;

export class Particles {
  readonly points: THREE.Points;
  private n = 0;
  private pos: Float32Array; private col: Float32Array; private size: Float32Array; private alpha: Float32Array;
  private vel: Float32Array; private life: Float32Array; private maxLife: Float32Array;
  private grav: Float32Array; private drag: Float32Array; private s0: Float32Array; private s1: Float32Array; private a0: Float32Array;
  private geo: THREE.BufferGeometry;
  private mat: THREE.ShaderMaterial;
  constructor(readonly cap: number, additive: boolean, hard = 0) {
    this.pos = new Float32Array(cap * 3); this.col = new Float32Array(cap * 3); this.size = new Float32Array(cap); this.alpha = new Float32Array(cap);
    this.vel = new Float32Array(cap * 3); this.life = new Float32Array(cap); this.maxLife = new Float32Array(cap);
    this.grav = new Float32Array(cap); this.drag = new Float32Array(cap); this.s0 = new Float32Array(cap); this.s1 = new Float32Array(cap); this.a0 = new Float32Array(cap);
    const g = new THREE.BufferGeometry();
    const mk = (a: Float32Array, n: number) => { const b = new THREE.BufferAttribute(a, n); b.setUsage(THREE.DynamicDrawUsage); return b; };
    g.setAttribute('position', mk(this.pos, 3)); g.setAttribute('aColor', mk(this.col, 3));
    g.setAttribute('aSize', mk(this.size, 1)); g.setAttribute('aAlpha', mk(this.alpha, 1));
    g.setDrawRange(0, 0);
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uScale: { value: 600 }, uHard: { value: hard } },
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 12 : 11;
  }
  /** color as linear r,g,b */
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, r: number, g: number, b: number,
    size: number, life: number, grav = 0, drag = 0, sizeEnd = size, alpha = 1) {
    let i: number;
    if (this.n < this.cap) i = this.n++;
    else { i = Math.floor(Math.random() * this.cap); } // full: overwrite a random particle (bounded)
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.col[i3] = r; this.col[i3 + 1] = g; this.col[i3 + 2] = b;
    this.life[i] = 0; this.maxLife[i] = life; this.grav[i] = grav; this.drag[i] = drag;
    this.s0[i] = size; this.s1[i] = sizeEnd; this.a0[i] = alpha; this.size[i] = size; this.alpha[i] = alpha;
  }
  get count() { return this.n; }
  update(dt: number, scale: number) {
    this.mat.uniforms.uScale.value = scale;
    let i = 0;
    while (i < this.n) {
      const l = (this.life[i] += dt);
      if (l >= this.maxLife[i]) { this.kill(i); continue; }
      const i3 = i * 3, k = Math.exp(-this.drag[i] * dt);
      this.vel[i3] *= k; this.vel[i3 + 1] = this.vel[i3 + 1] * k - this.grav[i] * dt; this.vel[i3 + 2] *= k;
      this.pos[i3] += this.vel[i3] * dt; this.pos[i3 + 1] += this.vel[i3 + 1] * dt; this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      const t = l / this.maxLife[i];
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * t;
      this.alpha[i] = this.a0[i] * (t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85);
      i++;
    }
    this.geo.setDrawRange(0, this.n);
    for (const k of ['position', 'aColor', 'aSize', 'aAlpha']) {
      const a = this.geo.attributes[k] as THREE.BufferAttribute;
      a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); a.needsUpdate = true;
    }
  }
  private kill(i: number) {
    const j = --this.n; if (i === j) return;
    const i3 = i * 3, j3 = j * 3;
    for (let c = 0; c < 3; c++) { this.pos[i3 + c] = this.pos[j3 + c]; this.vel[i3 + c] = this.vel[j3 + c]; this.col[i3 + c] = this.col[j3 + c]; }
    this.life[i] = this.life[j]; this.maxLife[i] = this.maxLife[j]; this.grav[i] = this.grav[j]; this.drag[i] = this.drag[j];
    this.s0[i] = this.s0[j]; this.s1[i] = this.s1[j]; this.a0[i] = this.a0[j]; this.size[i] = this.size[j]; this.alpha[i] = this.alpha[j];
  }
}
