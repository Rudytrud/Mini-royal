// Combat/one-shot effects: tracers, muzzle flashes (pooled point lights + sprites), impact
// sparks/dust, floating damage numbers, elimination bursts, pickup sparkle, heal glow, dodge dust.
// Everything is pooled and bounded; nothing allocates per frame.
import * as THREE from 'three';
import type { Quality } from '../contracts';
import { Particles } from './particles';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const _white3 = new THREE.Color(1, 1, 1);

function radialTexture(stops: [number, string][], size = 64): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) gr.addColorStop(o, col);
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function starTexture(size = 128): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d')!, h = size / 2;
  const gr = g.createRadialGradient(h, h, 0, h, h, h);
  gr.addColorStop(0, 'rgba(255,255,240,1)'); gr.addColorStop(0.18, 'rgba(255,220,140,0.95)'); gr.addColorStop(0.5, 'rgba(255,140,40,0.25)'); gr.addColorStop(1, 'rgba(255,120,20,0)');
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  g.globalCompositeOperation = 'lighter'; g.fillStyle = 'rgba(255,230,170,0.9)';
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    g.beginPath(); g.moveTo(h, h);
    g.lineTo(h + Math.cos(a - 0.12) * h * 0.35, h + Math.sin(a - 0.12) * h * 0.35);
    g.lineTo(h + Math.cos(a) * h * 0.98, h + Math.sin(a) * h * 0.98);
    g.lineTo(h + Math.cos(a + 0.12) * h * 0.35, h + Math.sin(a + 0.12) * h * 0.35);
    g.closePath(); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

interface Tracer { from: THREE.Vector3; dir: THREE.Vector3; len: number; t: number; dur: number; w: number; color: THREE.Color; active: boolean }
interface Flash { sprite: THREE.Sprite; t: number; active: boolean }
interface Light { light: THREE.PointLight; t: number }
interface Num { sprite: THREE.Sprite; canvas: HTMLCanvasElement; t: number; active: boolean; target: number; value: number; armor: boolean; base: THREE.Vector3; side: number }

export class Effects {
  readonly group = new THREE.Group();
  readonly sparks: Particles; // additive
  readonly dust: Particles; // alpha-blended
  private tracers: Tracer[] = [];
  private tracerMesh: THREE.InstancedMesh; // additive hot core + fading trail
  private tracerBody: THREE.InstancedMesh; // alpha-blended saturated color body (reads on bright grass/sand)
  /** live position of a fighter (numbers follow their target instead of hanging where the hit happened) */
  posOf: ((id: number) => THREE.Vector3 | null) | null = null;
  private flashes: Flash[] = [];
  private lights: Light[] = [];
  private nextLight = 0;
  private nums: Num[] = [];
  private scale = 600;

  constructor(private ctx: { camera: THREE.PerspectiveCamera; renderer: THREE.WebGLRenderer; quality: Quality }) {
    const q = ctx.quality;
    this.sparks = new Particles(q === 'low' ? 600 : q === 'medium' ? 1200 : 2000, true);
    this.dust = new Particles(q === 'low' ? 250 : 600, false);
    this.group.add(this.sparks.points, this.dust.points);
    // tracers: instanced unit box along +z, additive, per-instance color carries fade
    // tapered bolt along +z (0..1): pointed tail, fat bright head
    const tg = new THREE.LatheGeometry([new THREE.Vector2(0, 0), new THREE.Vector2(0.08, 0.2), new THREE.Vector2(0.16, 0.7), new THREE.Vector2(0.5, 0.86), new THREE.Vector2(0.42, 0.95), new THREE.Vector2(0, 1)], 6);
    tg.rotateX(Math.PI / 2);
    const tm = new THREE.MeshBasicMaterial({ color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false });
    const cap = 96;
    this.tracerMesh = new THREE.InstancedMesh(tg, tm, cap * 2);
    this.tracerMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.tracerMesh.setColorAt(0, _c.set(0)); this.tracerMesh.count = 0; this.tracerMesh.frustumCulled = false;
    this.tracerMesh.renderOrder = 13;
    this.group.add(this.tracerMesh);
    const bm = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, depthWrite: false, toneMapped: false });
    this.tracerBody = new THREE.InstancedMesh(tg, bm, cap);
    this.tracerBody.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.tracerBody.setColorAt(0, _c.set(0)); this.tracerBody.count = 0; this.tracerBody.frustumCulled = false;
    this.tracerBody.renderOrder = 12;
    this.group.add(this.tracerBody);
    for (let i = 0; i < cap; i++) this.tracers.push({ from: new THREE.Vector3(), dir: new THREE.Vector3(), len: 0, t: 0, dur: 0, w: 0.05, color: new THREE.Color(), active: false });
    // muzzle flash sprites
    const star = starTexture();
    for (let i = 0; i < 24; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: star, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }));
      s.visible = false; s.renderOrder = 14; this.group.add(s);
      this.flashes.push({ sprite: s, t: 0, active: false });
    }
    const nl = q === 'high' ? 4 : q === 'medium' ? 2 : 0;
    for (let i = 0; i < nl; i++) {
      const l = new THREE.PointLight(0xffb060, 0, 7, 2); l.castShadow = false;
      this.group.add(l); this.lights.push({ light: l, t: 1 });
    }
    for (let i = 0; i < 28; i++) {
      const c = document.createElement('canvas'); c.width = 128; c.height = 64;
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, transparent: true, toneMapped: false }));
      s.visible = false; s.renderOrder = 21; s.center.set(0.5, 0);
      this.group.add(s);
      this.nums.push({ sprite: s, canvas: c, t: 0, active: false, target: -1, value: 0, armor: false, base: new THREE.Vector3(), side: 1 });
    }
  }

  tracer(from: THREE.Vector3, to: THREE.Vector3, color: number, width = 0.05) {
    let tr = this.tracers.find((t) => !t.active);
    if (!tr) { tr = this.tracers[0]; for (const t of this.tracers) if (t.t / t.dur > tr.t / tr.dur) tr = t; }
    tr.from.copy(from); tr.dir.subVectors(to, from); tr.len = tr.dir.length();
    if (tr.len < 0.01) return; tr.dir.multiplyScalar(1 / tr.len);
    // long enough to be on screen for several frames in live play (not only in freeze frames)
    tr.t = 0; tr.dur = Math.min(0.36, 0.17 + tr.len / 140); tr.w = width; tr.color.set(color); tr.active = true;
  }

  muzzle(pos: THREE.Vector3, big = 1) {
    let f = this.flashes.find((x) => !x.active) ?? this.flashes[0];
    f.active = true; f.t = 0; f.sprite.visible = true; f.sprite.position.copy(pos);
    f.sprite.scale.setScalar(1.05 * big); f.sprite.material.rotation = Math.random() * 6.28;
    if (this.lights.length) {
      const l = this.lights[this.nextLight++ % this.lights.length];
      l.light.position.copy(pos); l.t = 0;
    }
    for (let i = 0; i < 3; i++) this.sparks.emit(pos.x, pos.y, pos.z, (Math.random() - 0.5) * 2, Math.random() * 1.5, (Math.random() - 0.5) * 2, 1, 0.75, 0.35, 0.08, 0.15, 2, 3, 0.02);
  }

  /** bullet impact: on a fighter (spark) or on the world (spark + dust) */
  impact(pos: THREE.Vector3, dir: THREE.Vector3, onFighter: boolean, armor = false) {
    const n = onFighter ? 12 : 9;
    const [r, g, b] = onFighter ? (armor ? [0.35, 0.7, 1.4] : [1.4, 1.2, 0.9]) : [1.2, 0.8, 0.4];
    for (let i = 0; i < n; i++) {
      _v.set(-dir.x + (Math.random() - 0.5) * 1.6, Math.random() * 1.4 + 0.2, -dir.z + (Math.random() - 0.5) * 1.6).normalize().multiplyScalar(2 + Math.random() * 4);
      this.sparks.emit(pos.x, pos.y, pos.z, _v.x, _v.y, _v.z, r, g, b, 0.16, 0.22 + Math.random() * 0.18, 9, 2, 0.05);
    }
    for (let i = 0; i < 1; i++) { // brief impact pop
      this.sparks.emit(pos.x, pos.y, pos.z, 0, 0.2, 0, r, g, b, 0.3, 0.08, 0, 0, 0.5, 0.8);
    }
    if (!onFighter) for (let i = 0; i < 3; i++)
      this.dust.emit(pos.x, pos.y, pos.z, (Math.random() - 0.5) * 0.8 - dir.x * 0.6, 0.4 + Math.random() * 0.6, (Math.random() - 0.5) * 0.8 - dir.z * 0.6, 0.82, 0.76, 0.64, 0.22, 0.5 + Math.random() * 0.3, 0.3, 2, 0.7, 0.35);
  }

  /** floating damage: health = white, armor = blue; one number per target+type merges rapid hits with a re-pop */
  damageNumber(target: number, pos: THREE.Vector3, amount: number, armor: boolean) {
    let n = this.nums.find((x) => x.active && x.target === target && x.armor === armor && x.t < 0.55);
    if (!n) {
      n = this.nums.find((x) => !x.active);
      if (!n) { n = this.nums[0]; for (const x of this.nums) if (x.t > n.t) n = x; }
      n.value = 0; n.target = target; n.armor = armor; n.active = true;
      // health and armor on opposite sides of the head so both read and never sit on the nameplate
      n.side = ((target % 2 ? 1 : -1) * (armor ? -1 : 1));
      n.base.copy(pos);
    }
    n.t = 0; n.value += amount; n.sprite.visible = true;
    const g = n.canvas.getContext('2d')!;
    g.clearRect(0, 0, 128, 64);
    g.font = '900 52px "Barlow Condensed","Arial Narrow",Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 11; g.lineJoin = 'round'; g.strokeStyle = n.armor ? 'rgba(8,26,60,0.95)' : 'rgba(20,22,32,0.95)';
    const txt = String(Math.round(n.value));
    g.strokeText(txt, 64, 34); g.fillStyle = n.armor ? '#4fb8ff' : '#ffffff'; g.fillText(txt, 64, 34);
    (n.sprite.material.map as THREE.CanvasTexture).needsUpdate = true;
  }

  /** stylized elimination: gold/blue motes rising and swirling out of the fighter */
  elimBurst(pos: THREE.Vector3) {
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 0.5, h = Math.random() * 1.4;
      const gold = Math.random() < 0.6;
      const sp = 0.6 + Math.random() * 1.6;
      this.sparks.emit(pos.x + Math.cos(a) * r, pos.y + 0.1 + h * 0.4, pos.z + Math.sin(a) * r,
        Math.cos(a) * sp * 0.6, 1.2 + Math.random() * 2.6, Math.sin(a) * sp * 0.6,
        gold ? 1.5 : 0.35, gold ? 1.05 : 0.75, gold ? 0.3 : 1.6, 0.13 + Math.random() * 0.1, 1.0 + Math.random() * 0.9, -0.4, 1.6, 0.02);
    }
    for (let i = 0; i < 6; i++) this.dust.emit(pos.x, pos.y + 0.2, pos.z, (Math.random() - 0.5) * 2, 0.3, (Math.random() - 0.5) * 2, 0.8, 0.75, 0.65, 0.6, 1.0, 0, 2, 1.6, 0.35);
  }
  pickup(pos: THREE.Vector3, color: number) {
    _c.set(color);
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      this.sparks.emit(pos.x + Math.cos(a) * 0.45, pos.y + 0.2, pos.z + Math.sin(a) * 0.45, Math.cos(a) * 0.4, 1.6 + Math.random() * 1.4, Math.sin(a) * 0.4,
        _c.r * 1.4 + 0.2, _c.g * 1.4 + 0.2, _c.b * 1.4 + 0.2, 0.1, 0.55 + Math.random() * 0.3, 1.5, 2.2, 0.02);
    }
  }
  /** call each frame while healing */
  healTick(pos: THREE.Vector3, shield: boolean, dt: number) {
    if (Math.random() > dt * 22) return;
    const a = Math.random() * Math.PI * 2, r = 0.45 + Math.random() * 0.2;
    this.sparks.emit(pos.x + Math.cos(a) * r, pos.y + 0.1 + Math.random() * 0.4, pos.z + Math.sin(a) * r, 0, 0.9 + Math.random() * 0.8, 0,
      shield ? 0.3 : 0.45, shield ? 0.7 : 1.3, shield ? 1.5 : 0.45, 0.11, 0.8, 0, 0.5, 0.03);
  }
  healBurst(pos: THREE.Vector3, shield: boolean) {
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2;
      this.sparks.emit(pos.x + Math.cos(a) * 0.6, pos.y + 0.15, pos.z + Math.sin(a) * 0.6, -Math.cos(a) * 0.3, 1.0, -Math.sin(a) * 0.3,
        shield ? 0.3 : 0.45, shield ? 0.7 : 1.3, shield ? 1.5 : 0.45, 0.12, 0.7, 0, 1, 0.04);
    }
  }
  dodgeDust(pos: THREE.Vector3, dx: number, dz: number) {
    for (let i = 0; i < 10; i++)
      this.dust.emit(pos.x + (Math.random() - 0.5) * 0.5, pos.y + 0.08, pos.z + (Math.random() - 0.5) * 0.5,
        -dx * (0.6 + Math.random()) + (Math.random() - 0.5), 0.4 + Math.random() * 0.5, -dz * (0.6 + Math.random()) + (Math.random() - 0.5),
        0.85, 0.78, 0.66, 0.3, 0.5 + Math.random() * 0.4, 0.4, 2.5, 0.9, 0.4);
  }
  confetti(pos: THREE.Vector3) {
    const cols = [[1.4, 1.0, 0.2], [0.3, 0.7, 1.5], [1.4, 0.4, 0.6], [1.3, 1.3, 1.3]];
    for (let i = 0; i < 90; i++) {
      const c = cols[i % 4], a = Math.random() * Math.PI * 2;
      this.sparks.emit(pos.x, pos.y + 2, pos.z, Math.cos(a) * (1 + Math.random() * 3), 3 + Math.random() * 4, Math.sin(a) * (1 + Math.random() * 3), c[0], c[1], c[2], 0.12, 1.8 + Math.random(), 4, 1.2, 0.08);
    }
  }

  update(dt: number) {
    const cam = this.ctx.camera;
    const h = this.ctx.renderer.domElement.height;
    this.scale = h / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2));
    this.sparks.update(dt, this.scale); this.dust.update(dt, this.scale);
    // tracers: saturated colored body (alpha) + white-hot additive core racing to the impact, and a
    // thin fading trail along the whole shot line so the shot direction still reads a few frames later
    let n = 0, nb = 0;
    for (const t of this.tracers) {
      if (!t.active) continue;
      t.t += dt;
      const k = t.t / t.dur;
      if (k >= 1) { t.active = false; continue; }
      const seg = Math.min(3.2, t.len * 0.65);
      const travel = Math.min(1, k / 0.55), head = t.len * travel;
      const tail = k < 0.55 ? Math.max(0, head - seg) : t.len - seg * (1 - (k - 0.55) / 0.45);
      _q.setFromUnitVectors(Z, t.dir);
      _v.copy(t.from).addScaledVector(t.dir, tail);
      const w = t.w * (1 - k * 0.35), L = Math.max(0.01, head - tail);
      _m.compose(_v, _q, _s.set(w * 1.6, w * 1.6, L));
      this.tracerBody.setMatrixAt(nb, _m); this.tracerBody.setColorAt(nb, t.color); nb++;
      _m.compose(_v, _q, _s.set(w * 0.62, w * 0.62, L));
      this.tracerMesh.setMatrixAt(n, _m);
      this.tracerMesh.setColorAt(n, _c.copy(t.color).lerp(_white3, 0.6).multiplyScalar(1.6));
      n++;
      // fading trail from the muzzle to the bolt head
      const trail = Math.min(head, 7);
      _v2.copy(t.from).addScaledVector(t.dir, head - trail);
      _m.compose(_v2, _q, _s.set(w * 0.4, w * 0.4, Math.max(0.01, trail)));
      this.tracerMesh.setMatrixAt(n, _m);
      this.tracerMesh.setColorAt(n, _c.copy(t.color).multiplyScalar(0.4 * (1 - k)));
      n++;
    }
    this.tracerMesh.count = n; this.tracerBody.count = nb;
    if (n) { this.tracerMesh.instanceMatrix.needsUpdate = true; this.tracerMesh.instanceColor!.needsUpdate = true; }
    if (nb) { this.tracerBody.instanceMatrix.needsUpdate = true; this.tracerBody.instanceColor!.needsUpdate = true; }
    for (const f of this.flashes) {
      if (!f.active) continue;
      f.t += dt;
      if (f.t > 0.09) { f.active = false; f.sprite.visible = false; continue; }
      f.sprite.material.opacity = 1 - (f.t / 0.09) * 0.7;
    }
    for (const l of this.lights) { l.t += dt; l.light.intensity = l.t < 0.07 ? 14 * (1 - l.t / 0.07) : 0; }
    for (const nm of this.nums) {
      if (!nm.active) continue;
      nm.t += dt;
      if (nm.t > 1.0) { nm.active = false; nm.sprite.visible = false; continue; }
      // follow the target (never orphaned where the hit landed); keep the last spot once it is gone
      const p = this.posOf ? this.posOf(nm.target) : null;
      if (p) nm.base.set(p.x, p.y + 2.35, p.z);
      // pop: big on impact, settles fast, gentle shrink while rising
      const pop = nm.t < 0.12 ? 1.75 - (nm.t / 0.12) * 0.65 : 1.1 - Math.min(0.2, (nm.t - 0.12) * 0.35);
      nm.sprite.position.set(nm.base.x + nm.side * 0.8, nm.base.y + nm.t * 0.8 + (nm.armor ? 0.25 : 0), nm.base.z);
      nm.sprite.scale.set(1.25 * pop, 0.625 * pop, 1);
      nm.sprite.material.opacity = nm.t > 0.72 ? 1 - (nm.t - 0.72) / 0.28 : 1;
    }
  }
}
