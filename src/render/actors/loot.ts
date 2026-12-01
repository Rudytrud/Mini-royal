// Ground loot visuals: instanced weapon models, ammo boxes, medkits, shield potions, armor vests,
// each with a restrained rarity-colored ground glow (and a short light beam for rare+ weapons).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { AmmoKind, LootItem, Rarity, WeaponKind } from '../../shared/types';
import { BALANCE } from '../../shared/balance';
import { surfaceY } from '../../shared/map';
import { Kit } from './kit';
import { weaponGeo } from './weapons';
import { MODEL_SCALE } from './template';

const CAP = 640;
const WK: WeaponKind[] = ['pistol', 'smg', 'shotgun', 'rifle'];
const AK: AmmoKind[] = ['light', 'shells', 'medium'];
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();

function merged(k: Kit) { const g = mergeGeometries(k.parts.map((p) => p.geo))!; g.computeBoundingSphere(); return g; }

function ammoGeo(kind: AmmoKind) {
  const k = new Kit(), b = 'x';
  const body = kind === 'light' ? 0xc9a23a : kind === 'shells' ? 0xb8342c : 0x5d7a3a;
  const tip = kind === 'shells' ? 0xd9b25a : 0xd9a64a;
  k.box(b, 0.5, 0.3, 0.34, body, { p: [0, 0.15, 0] }, 0.03);
  k.box(b, 0.52, 0.06, 0.36, 0x2a2a2e, { p: [0, 0.31, 0] }, 0.02);
  k.box(b, 0.24, 0.12, 0.02, 0xf2efe6, { p: [0, 0.16, 0.172] }, 0.01);
  const n = kind === 'shells' ? 3 : 4;
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * (kind === 'shells' ? 0.13 : 0.09);
    if (kind === 'shells') { k.cyl(b, 0.045, 0.045, 0.16, 0xc23a2a, { p: [x, 0.42, 0] }, 8); k.cyl(b, 0.047, 0.047, 0.04, tip, { p: [x, 0.34, 0] }, 8); }
    else { k.cyl(b, 0.025, 0.025, 0.12, tip, { p: [x, 0.39, 0] }, 6); k.cone(b, 0.025, 0.05, 0xb87333, { p: [x, 0.475, 0] }, 6); }
  }
  return merged(k);
}
function medkitGeo() {
  const k = new Kit(), b = 'x';
  k.box(b, 0.62, 0.34, 0.42, 0xf4f2ee, { p: [0, 0.17, 0] }, 0.06);
  k.box(b, 0.64, 0.07, 0.44, 0xd8d4cc, { p: [0, 0.26, 0] }, 0.03);
  k.box(b, 0.22, 0.06, 0.04, 0x2d2f34, { p: [0, 0.38, 0] }, 0.02);
  k.box(b, 0.2, 0.06, 0.02, 0xe0262e, { p: [0, 0.17, 0.215] }, 0.008);
  k.box(b, 0.06, 0.2, 0.02, 0xe0262e, { p: [0, 0.17, 0.215] }, 0.008);
  k.box(b, 0.2, 0.012, 0.06, 0xe0262e, { p: [0, 0.345, 0] }, 0.004);
  k.box(b, 0.06, 0.012, 0.2, 0xe0262e, { p: [0, 0.345, 0] }, 0.004);
  return merged(k);
}
function shieldGeo() {
  const k = new Kit(), b = 'x';
  k.lathe(b, [[0, 0], [0.17, 0.0], [0.21, 0.08], [0.21, 0.28], [0.15, 0.38], [0.07, 0.43], [0.07, 0.52], [0, 0.52]], 0x3f8fff, {}, 16);
  k.cyl(b, 0.08, 0.08, 0.08, 0xa87a4a, { p: [0, 0.55, 0] }, 10);
  k.box(b, 0.2, 0.12, 0.02, 0xdaf0ff, { p: [0, 0.2, 0.205] }, 0.01);
  return merged(k);
}
function armorGeo() {
  const k = new Kit(), b = 'x';
  k.box(b, 0.62, 0.62, 0.22, 0x4e5f73, { p: [0, 0.31, 0] }, 0.08);
  k.box(b, 0.5, 0.22, 0.06, 0x3a4757, { p: [0, 0.24, 0.12] }, 0.03);
  k.sym((s) => k.box(b, 0.14, 0.12, 0.22, 0x4e5f73, { p: [s * 0.2, 0.66, 0] }, 0.04));
  k.box(b, 0.12, 0.08, 0.03, 0x8fb8e8, { p: [0, 0.46, 0.12] }, 0.01);
  return merged(k);
}
function ringTexture(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,0.35)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.18)');
  gr.addColorStop(0.78, 'rgba(255,255,255,0.75)'); gr.addColorStop(0.86, 'rgba(255,255,255,0.25)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function beamTexture(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = 8; c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.25)'); gr.addColorStop(1, 'rgba(255,255,255,0.75)');
  g.fillStyle = gr; g.fillRect(0, 0, 8, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function inst(geo: THREE.BufferGeometry, mat: THREE.Material, cap = CAP, color = false) {
  const m = new THREE.InstancedMesh(geo, mat, cap);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  if (color) { m.setColorAt(0, _c.set(0xffffff)); m.instanceColor!.setUsage(THREE.DynamicDrawUsage); }
  m.count = 0; m.frustumCulled = false;
  return m;
}

const rarityColor = Object.fromEntries(Object.entries(BALANCE.rarity).map(([k, v]) => [k, new THREE.Color(v.color)])) as Record<Rarity, THREE.Color>;
const bodyTint = Object.fromEntries(Object.entries(rarityColor).map(([k, c]) => [k, new THREE.Color(1, 1, 1).lerp(c, k === 'common' ? 0.15 : 0.55)])) as Record<Rarity, THREE.Color>;
const NEUTRAL = { ammo: new THREE.Color(0xf2d27a), medkit: new THREE.Color(0x7dff9a), shield: new THREE.Color(0x58b4ff), armor: new THREE.Color(0x8fb8ff) };

export class LootView {
  readonly group = new THREE.Group();
  private wBody: Record<WeaponKind, THREE.InstancedMesh>;
  private wAcc: Record<WeaponKind, THREE.InstancedMesh>;
  private ammo: Record<AmmoKind, THREE.InstancedMesh>;
  private medkit: THREE.InstancedMesh; private shield: THREE.InstancedMesh; private armor: THREE.InstancedMesh;
  private rings: THREE.InstancedMesh; private beams: THREE.InstancedMesh;
  private items: LootItem[] = [];
  private ys = new Map<number, number>();
  private t = 0;

  constructor() {
    const accMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.2 });
    accMat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_INSTANCING_COLOR\ntotalEmissiveRadiance += vColor * 0.45;\n#endif');
    };
    const vc = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05 });
    const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.25 });
    bodyMat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.9) * 0.6 * pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 2.5);');
    };
    const potion = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.2, metalness: 0.0, emissive: 0x1a4fa0, emissiveIntensity: 0.6 });
    this.wBody = {} as any; this.wAcc = {} as any; this.ammo = {} as any;
    for (const k of WK) {
      const g = weaponGeo(k);
      this.wBody[k] = inst(g.body, bodyMat, 256, true); this.wAcc[k] = inst(g.accent, accMat, 256, true);
      this.wBody[k].castShadow = true;
      this.group.add(this.wBody[k], this.wAcc[k]);
    }
    for (const a of AK) { this.ammo[a] = inst(ammoGeo(a), vc, 256); this.ammo[a].castShadow = true; this.group.add(this.ammo[a]); }
    this.medkit = inst(medkitGeo(), vc, 128); this.shield = inst(shieldGeo(), potion, 128); this.armor = inst(armorGeo(), vc, 128);
    for (const m of [this.medkit, this.shield, this.armor]) { m.castShadow = true; this.group.add(m); }
    const rg = new THREE.PlaneGeometry(1, 1); rg.rotateX(-Math.PI / 2);
    this.rings = inst(rg, new THREE.MeshBasicMaterial({ map: ringTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 }), CAP, true);
    this.rings.renderOrder = 4;
    const bg = new THREE.CylinderGeometry(0.16, 0.3, 1, 12, 1, true); bg.translate(0, 0.5, 0);
    this.beams = inst(bg, new THREE.MeshBasicMaterial({ map: beamTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide }), 256, true);
    this.beams.renderOrder = 5;
    this.group.add(this.rings, this.beams);
  }

  set(loot: LootItem[]) { this.items = loot; }
  private push(m: THREE.InstancedMesh, mat: THREE.Matrix4, col?: THREE.Color) {
    const i = m.userData.n as number; if (i >= m.instanceMatrix.count) return;
    m.setMatrixAt(i, mat); if (col) m.setColorAt(i, col); m.userData.n = i + 1;
  }

  update(dt: number) {
    this.t += dt;
    const meshes = this.group.children as THREE.InstancedMesh[];
    for (const m of meshes) m.userData.n = 0;
    const push = this.push;
    for (const it of this.items) {
      let y = this.ys.get(it.id);
      if (y === undefined) { y = surfaceY(it.pos.x, it.pos.z); this.ys.set(it.id, y); if (this.ys.size > 4000) this.ys.clear(); }
      const ph = it.id * 1.7;
      const bob = Math.sin(this.t * 2.2 + ph) * 0.05;
      const rot = this.t * 0.7 + ph;
      let glow: THREE.Color, size = 1.1;
      if (it.kind === 'weapon' && it.weapon) {
        const w = it.weapon, s = 1.0; // geometry is already in meters (same size as held, ~1.18 render scale aside)
        _e.set(0, rot, Math.PI / 2 - 0.25); _q.setFromEuler(_e);
        _m.compose(_p.set(it.pos.x, y + 0.34 + bob, it.pos.z), _q, _s.set(s, s, s));
        // recenter: grip-origin model → rotate about its middle
        push(this.wBody[w.kind], _m, bodyTint[w.rarity]); push(this.wAcc[w.kind], _m, rarityColor[w.rarity]);
        glow = rarityColor[w.rarity]; size = w.kind === 'pistol' ? 1.2 : 1.6;
        if (w.rarity === 'rare' || w.rarity === 'epic' || w.rarity === 'legendary') {
          const h = w.rarity === 'legendary' ? 2.6 : w.rarity === 'epic' ? 2.0 : 1.5;
          _m.compose(_p.set(it.pos.x, y + 0.02, it.pos.z), _q.identity(), _s.set(1, h, 1));
          push(this.beams, _m, _c.copy(glow).multiplyScalar(0.4));
        }
      } else {
        const base = it.kind === 'ammo' ? this.ammo[it.ammoKind ?? 'light'] : it.kind === 'medkit' ? this.medkit : it.kind === 'shield' ? this.shield : this.armor;
        _e.set(0, rot * 0.6, 0); _q.setFromEuler(_e);
        const s = it.kind === 'ammo' ? 0.9 : 0.95;
        _m.compose(_p.set(it.pos.x, y + 0.08 + bob * 0.6, it.pos.z), _q, _s.set(s, s, s));
        push(base, _m);
        glow = it.kind === 'ammo' ? NEUTRAL.ammo : NEUTRAL[it.kind as 'medkit' | 'shield' | 'armor'];
        size = 1.0;
      }
      const pulse = 0.85 + Math.sin(this.t * 3 + ph) * 0.15;
      _m.compose(_p.set(it.pos.x, y + 0.04, it.pos.z), _q.identity(), _s.set(size * pulse, 1, size * pulse));
      push(this.rings, _m, _c.copy(glow).multiplyScalar(it.kind === 'weapon' ? 0.55 : 0.28));
    }
    for (const m of meshes) {
      const n = m.userData.n as number;
      m.count = n;
      if (n) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    }
  }
}
