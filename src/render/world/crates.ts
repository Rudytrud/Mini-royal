// Loot crates (MAP.crates): ornate wooden chests with gold trim + a soft ground glow.
// setOpen animates the lid open and dims the chest; instanced (3 draw calls for all chests).
import * as THREE from 'three';
import { MAP, surfaceY } from '../../shared/map';
import { Parts, M, h1 } from './geom';

export interface Crates { setOpen(id: number, open: boolean): void; update(dt: number): void }

export function buildCrates(parent: THREE.Object3D, mat: THREE.Material, shadows: boolean): Crates {
  const W = 1.0, D = 0.64, H = 0.52, R = D / 2;
  const WOOD = 0x6e3f22, GOLD = 0xe7b54a, IRON = 0x3a3330;
  const base = new Parts();
  base.box(-W / 2, W / 2, 0.06, H, -D / 2, D / 2, WOOD, M.planks);
  base.box(-W / 2 - 0.03, W / 2 + 0.03, 0, 0.08, -D / 2 - 0.03, D / 2 + 0.03, GOLD, M.gold); // plinth rim
  base.box(-W / 2 - 0.02, W / 2 + 0.02, H - 0.06, H, -D / 2 - 0.02, D / 2 + 0.02, GOLD, M.gold); // top rim
  for (const x of [-W / 2 + 0.2, W / 2 - 0.2]) base.box(x - 0.05, x + 0.05, 0.06, H, -D / 2 - 0.025, D / 2 + 0.025, GOLD, M.gold);
  for (const x of [-W / 2, W / 2]) for (const z of [-D / 2, D / 2]) base.box(x - 0.05, x + 0.05, 0.0, H, z - 0.05, z + 0.05, IRON, M.metal);
  base.box(-0.1, 0.1, H - 0.24, H - 0.02, D / 2, D / 2 + 0.05, GOLD, M.gold); // lock plate
  base.box(-0.03, 0.03, H - 0.18, H - 0.1, D / 2 + 0.05, D / 2 + 0.07, IRON, M.metal);
  for (const x of [-W / 2 - 0.03, W / 2 + 0.03]) base.box(x - 0.02, x + 0.02, H * 0.5, H * 0.5 + 0.06, -0.14, 0.14, IRON, M.metal); // handles
  // treasure peeking (visible when open)
  base.box(-W / 2 + 0.06, W / 2 - 0.06, H - 0.12, H - 0.04, -D / 2 + 0.06, D / 2 - 0.06, 0xf4c84a, M.gold);
  const baseG = base.merge()!;

  const lid = new Parts();
  const cyl = new THREE.CylinderGeometry(R, R, W, 14, 1, false, 0, Math.PI);
  cyl.rotateZ(Math.PI / 2); // half-dome along x, arching upward
  // pivot at the back top edge: move so the back edge (z=-R, y=0) sits at origin
  cyl.translate(0, 0, R);
  lid.add(cyl, null, WOOD, M.planks);
  const cap = new THREE.CircleGeometry(R, 14, 0, Math.PI); // end caps
  for (const sx of [-1, 1]) { const c = cap.clone(); c.rotateY(sx * Math.PI / 2); c.translate(sx * W / 2, 0, R); lid.add(c, null, WOOD, M.planks); c.dispose(); }
  for (const x of [-W / 2 + 0.2, W / 2 - 0.2, -W / 2 + 0.02, W / 2 - 0.02]) {
    const band = new THREE.CylinderGeometry(R + 0.025, R + 0.025, 0.1, 14, 1, true, 0, Math.PI);
    band.rotateZ(Math.PI / 2); band.translate(x, 0, R);
    lid.add(band, null, GOLD, M.gold); band.dispose();
  }
  lid.box(-0.08, 0.08, 0.0, 0.14, 2 * R, 2 * R + 0.04, GOLD, M.gold);
  const lidG = lid.merge()!;
  cyl.dispose(); cap.dispose();

  // glow decal texture (radial gradient)
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g2 = cv.getContext('2d')!;
  const grd = g2.createRadialGradient(64, 64, 4, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,224,150,0.85)'); grd.addColorStop(0.28, 'rgba(255,200,110,0.42)'); grd.addColorStop(0.6, 'rgba(255,180,80,0.12)'); grd.addColorStop(1, 'rgba(255,180,80,0)');
  g2.fillStyle = grd; g2.fillRect(0, 0, 128, 128);
  // crisp golden ring (reads as a "loot here" marker from the gameplay camera)
  g2.strokeStyle = 'rgba(255,214,120,0.75)'; g2.lineWidth = 3.5; g2.beginPath(); g2.arc(64, 64, 40, 0, Math.PI * 2); g2.stroke();
  g2.strokeStyle = 'rgba(255,230,170,0.3)'; g2.lineWidth = 9; g2.beginPath(); g2.arc(64, 64, 40, 0, Math.PI * 2); g2.stroke();
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const glowMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffffff, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  const glowG = new THREE.PlaneGeometry(3.2, 3.2); glowG.rotateX(-Math.PI / 2); glowG.translate(0, 0.035, 0); // small lift instead of a big depth offset (no bleed through door thresholds)

  const n = MAP.crates.length;
  const bIm = new THREE.InstancedMesh(baseG, mat, n), lIm = new THREE.InstancedMesh(lidG, mat, n), gIm = new THREE.InstancedMesh(glowG, glowMat, n);
  bIm.name = 'crates'; lIm.name = 'crate-lids'; gIm.name = 'crate-glow';
  for (const im of [bIm, lIm]) { im.castShadow = shadows; im.receiveShadow = true; }
  gIm.renderOrder = 2;
  const pos: THREE.Vector3[] = [], yaw: number[] = [];
  const SC = 1.18; // chests drawn ~18% larger than life so they pop from the gameplay camera
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(SC, SC, SC), p = new THREE.Vector3(), white = new THREE.Color(1, 1, 1);
  MAP.crates.forEach((c, i) => {
    pos.push(new THREE.Vector3(c.pos.x, surfaceY(c.pos.x, c.pos.z) + 0.01, c.pos.z));
    yaw.push(Math.floor(h1(c.id * 3.7) * 4) * (Math.PI / 2) + (c.region === 'wild' ? h1(c.id) : 0));
    bIm.setColorAt(i, white); lIm.setColorAt(i, white);
  });
  const state = new Float32Array(n), target = new Float32Array(n);
  const _c = new THREE.Color();
  const place = (i: number) => {
    const t = state[i], ease = t * t * (3 - 2 * t);
    q.setFromAxisAngle(_up, yaw[i]);
    m.compose(pos[i], q, s); bIm.setMatrixAt(i, m);
    // lid: pivot at the back top edge, rotate open about local x
    e.set(-ease * 1.95, yaw[i], 0, 'YXZ'); q.setFromEuler(e);
    p.set(0, H * SC, -R * SC).applyAxisAngle(_up, yaw[i]).add(pos[i]);
    m.compose(p, q, s); lIm.setMatrixAt(i, m);
    const g = 1 - ease;
    m.compose(pos[i], q.identity(), s.set(g + 0.001, 1, g + 0.001)); gIm.setMatrixAt(i, m); s.set(SC, SC, SC);
    const d = 1 - ease * 0.5;
    _c.setRGB(d, d, d); bIm.setColorAt(i, _c); lIm.setColorAt(i, _c);
  };
  for (let i = 0; i < n; i++) place(i);
  for (const im of [bIm, lIm, gIm]) { im.computeBoundingSphere(); parent.add(im); }
  const idx = new Map<number, number>(); MAP.crates.forEach((c, i) => idx.set(c.id, i));
  let dirty = false;
  return {
    setOpen(id, open) { const i = idx.get(id); if (i === undefined) return; target[i] = open ? 1 : 0; dirty = true; },
    update(dt) {
      if (!dirty) return;
      let any = false;
      for (let i = 0; i < n; i++) {
        if (state[i] === target[i]) continue;
        const sp = dt * 3.0;
        state[i] = target[i] > state[i] ? Math.min(target[i], state[i] + sp) : Math.max(target[i], state[i] - sp);
        place(i); any = true;
      }
      if (any) for (const im of [bIm, lIm, gIm]) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
      else dirty = false;
    },
  };
}
const _up = new THREE.Vector3(0, 1, 0);
