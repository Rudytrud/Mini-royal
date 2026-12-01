// Soft, semi-transparent ground decals (2 instanced draw calls for the whole island):
//  - contact shadows: blurred radial ellipse (~50% at the centre) under every vehicle, crate stack,
//    barrel cluster, pallet/cargo pile, generator and dumpster — grounds props without black blobs
//  - oil stains: irregular, low-opacity dark patches beside parked vehicles (positions from dressing.ts)
import * as THREE from 'three';
import { MAP, heightAt, type Obstacle } from '../../../shared/map';
import { h1 } from '../geom';

const CONTACT = new Set(['car', 'pickup', 'van', 'mil_truck', 'jeep', 'delivery_truck', 'forklift', 'tractor', 'ammo_stack', 'fuel_drums', 'pallet_stack',
  'cargo_net', 'generator', 'dumpster', 'crates', 'barrel', 'woodpile', 'boat_beached', 'elecbox', 'rack', 'bin']);
const VEH = new Set(['car', 'pickup', 'van', 'mil_truck', 'jeep', 'delivery_truck', 'forklift', 'tractor']);

function tex(kind: 'radial' | 'oil'): THREE.Texture {
  const N = 64, cv = document.createElement('canvas'); cv.width = cv.height = N;
  const cx = cv.getContext('2d')!, img = cx.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N * 2 - 1, v = (y + 0.5) / N * 2 - 1;
    let a: number;
    if (kind === 'radial') { const r = Math.hypot(u, v); const t = Math.max(0, Math.min(1, (r - 0.3) / 0.7)); a = 0.52 * Math.pow(1 - t * t * (3 - 2 * t), 1.3); }
    else { const ang = Math.atan2(v, u), r = Math.hypot(u, v) / (0.75 + 0.18 * Math.sin(ang * 3 + 1) + 0.08 * Math.sin(ang * 7)); const t = Math.max(0, Math.min(1, (r - 0.45) / 0.55)); a = 0.42 * (1 - t * t * (3 - 2 * t)) * (0.85 + 0.15 * h1(x * 7 + y * 13)); }
    const o = (y * N + x) * 4; img.data[o] = kind === 'oil' ? 16 : 8; img.data[o + 1] = kind === 'oil' ? 14 : 8; img.data[o + 2] = kind === 'oil' ? 12 : 10; img.data[o + 3] = Math.round(a * 255);
  }
  cx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function decalMesh(t: THREE.Texture, items: { x: number; z: number; sx: number; sz: number; rot: number }[], name: string, parent: THREE.Object3D) {
  if (!items.length) return;
  const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const im = new THREE.InstancedMesh(g, mat, items.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
  items.forEach((it, i) => { q.setFromAxisAngle(up, it.rot); m.compose(p.set(it.x, heightAt(it.x, it.z) + 0.035, it.z), q, s.set(it.sx, 1, it.sz)); im.setMatrixAt(i, m); });
  im.name = name; im.castShadow = false; im.receiveShadow = false; im.renderOrder = 1;
  im.computeBoundingSphere();
  parent.add(im);
}

export const OIL_SPOTS: { x: number; z: number; r: number; rot: number }[] = [];

export function buildDecals(parent: THREE.Object3D) {
  const items: { x: number; z: number; sx: number; sz: number; rot: number }[] = [];
  for (const o of MAP.obstacles as Obstacle[]) {
    if (!CONTACT.has(o.kind) || o.r > 0) continue;
    if (o.kind === 'container') continue;
    const rotd = Math.abs(Math.sin(o.rot)) > 0.5, w = rotd ? o.d : o.w, d = rotd ? o.w : o.d;
    const k = VEH.has(o.kind) ? 1.0 : 0.75; // vehicles: wider, softer spill
    items.push({ x: o.x, z: o.z, sx: w + 1.1 * k + 0.4, sz: d + 1.1 * k + 0.4, rot: 0 });
  }
  decalMesh(tex('radial'), items, 'contact-shadows', parent);
  decalMesh(tex('oil'), OIL_SPOTS.map((o) => ({ x: o.x, z: o.z, sx: o.r * 2, sz: o.r * 1.6, rot: o.rot })), 'oil-stains', parent);
}
