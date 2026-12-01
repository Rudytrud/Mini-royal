// Decorative (no collider) dressing that complements the solid kit props — medium/high only.
// Curated around existing compositions, never inside a collider footprint / door approach /
// helipad (clutter.decorBlocked), never on bridges or water:
//  - oil stains + tyre marks on the yards of industrial / harbour / military, beside parked vehicles
//  - traffic cones beside barriers and delivery trucks, small debris piles beside damaged cars
//  - subtle graffiti tags on shipping containers + concrete perimeter walls
//  - concrete pads under generators / electrical cabinets / sheds
//  - pallets lying flat + cargo straps near forklifts and pallet stacks
//  - small rowboats moored at the wooden piers, tyre fenders + rope coils on pier edges
import * as THREE from 'three';
import { MAP, heightAt, isWater, onBridge, distToRoad, doorApproach, type Obstacle } from '../../../shared/map';
import { ChunkedParts, Parts, M, h1, displace } from '../geom';
import { PIERS, QUAY, lamp } from '../props';
import { decorBlocked } from '../clutter';
import { rbox, rb, sh } from './util';
import { pallet } from './items';
import { kitModel } from './index';
import { OIL_SPOTS } from './decals';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _up = new THREE.Vector3(0, 1, 0);
function mk(f: (P: Parts) => void): THREE.BufferGeometry { const P = new Parts(); f(P); return P.merge()!; }
const okGround = (x: number, z: number) => heightAt(x, z) > 0.4 && !isWater(x, z) && !onBridge(x, z);
function place(D: ChunkedParts, g: THREE.BufferGeometry, x: number, z: number, rot: number, y = heightAt(x, z), sc = 1) {
  _q.setFromAxisAngle(_up, rot); _m.compose(_p.set(x, y, z), _q, _s.set(sc, sc, sc));
  D.at(x, z).add(g, _m, -1 as any, 0);
}
function fp(o: Obstacle) { const r = Math.abs(Math.sin(o.rot)) > 0.5; return { w: r ? o.d : o.w, d: r ? o.w : o.d }; }

// ------------------------------------------------------------------ geometry
const coneGeo = mk((P) => { P.box(-0.19, 0.19, 0, 0.035, -0.19, 0.19, 0xd8642a, M.plain); P.cyl(0, 0.035, 0, 0.03, 0.14, 0.55, 10, 0xe2702e, M.plain); P.cyl(0, 0.26, 0, 0.085, 0.095, 0.08, 10, 0xf2f0ea, M.paint); P.cyl(0, 0.42, 0, 0.05, 0.06, 0.05, 10, 0xf2f0ea, M.paint); });
/** soft-edged flat decal blob (fan), colour fades to the rim colour so it blends with the ground */
function blob(r: number, col: number, rim: number, seed: number, mat: number = M.plain): THREE.BufferGeometry {
  const pts: number[] = [], cols: number[] = [];
  const c0 = new THREE.Color(col), c1 = new THREE.Color(rim);
  const n = 14;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
    const r0 = r * (0.7 + h1(seed + i) * 0.5), r1 = r * (0.7 + h1(seed + ((i + 1) % n)) * 0.5);
    pts.push(0, 0, 0, Math.cos(a1) * r1, 0, Math.sin(a1) * r1, Math.cos(a0) * r0, 0, Math.sin(a0) * r0);
    cols.push(c0.r, c0.g, c0.b, c1.r, c1.g, c1.b, c1.r, c1.g, c1.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pts.length / 3).fill([0, 1, 0]).flat(), 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  g.setAttribute('aMat', new THREE.BufferAttribute(new Float32Array(pts.length / 3).fill(mat), 1));
  return g;
}
void blob;
function upQuad(P: Parts, a: number[], b: number[], c: number[], d: number[], col: number) {
  const cy = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
  if (cy >= 0) P.quad(a, b, c, d, col, M.plain); else P.quad(a, d, c, b, col, M.plain);
}
/** tyre marks: two parallel curved dark strips (a vehicle turning in the yard) */
function tyreMarks(seed: number): THREE.BufferGeometry {
  return mk((P) => {
    const R = 5 + h1(seed) * 4, span = 0.9 + h1(seed * 3) * 0.6, n = 12;
    for (const off of [-0.8, 0.8]) for (let i = 0; i < n; i++) {
      const a0 = (i / n) * span, a1 = ((i + 1) / n) * span, r = R + off;
      const fade = Math.sin(((i + 0.5) / n) * Math.PI);
      const col = new THREE.Color(0x3a3530).lerp(new THREE.Color(0x6a655c), 1 - fade * 0.8).getHex();
      const ri = r - 0.12, ro = r + 0.12;
      upQuad(P, [Math.cos(a0) * ri - R, 0, Math.sin(a0) * ri], [Math.cos(a1) * ri - R, 0, Math.sin(a1) * ri], [Math.cos(a1) * ro - R, 0, Math.sin(a1) * ro], [Math.cos(a0) * ro - R, 0, Math.sin(a0) * ro], col);
    }
  });
}
const marks = [0, 1, 2].map((k) => tyreMarks(k * 7 + 3));
const debrisGeo = [0, 1].map((v) => mk((P) => {
  for (let i = 0; i < 8; i++) {
    const a = h1(v * 31 + i) * 6.28, d = h1(v * 7 + i * 3) * 0.7, s = 0.08 + h1(v + i * 5) * 0.16;
    let g: THREE.BufferGeometry = new THREE.DodecahedronGeometry(s, 0); g = displace(g, 0.25, 3, v * 3 + i);
    g.translate(Math.cos(a) * d, s * 0.4, Math.sin(a) * d);
    P.add(g, null, [0xa8a296, 0x8f8a80, 0x6a6560, 0x7d6a58][(i + v) % 4], M.concrete); g.dispose();
  }
  P.box(-0.4, 0.3, 0, 0.04, -0.3, -0.18, 0x6a5440, M.planks);
  P.box(0.1, 0.5, 0, 0.02, 0.2, 0.45, 0xa8b0b4, M.metal); // sheet scrap
}));
const strapGeo = mk((P) => { // loose ratchet strap coil
  const t = new THREE.TorusGeometry(0.18, 0.025, 3, 12); t.rotateX(Math.PI / 2); t.translate(0, 0.03, 0); P.add(t, null, 0xd0a030, M.cloth); t.dispose();
  P.box(0.15, 0.6, 0.0, 0.01, -0.025, 0.025, 0xd0a030, M.cloth); P.box(0.55, 0.66, 0.0, 0.04, -0.04, 0.04, 0x555555, M.metal);
});
const flatPallet = mk((P) => pallet(P, 0, 0, 0, 1.2, 1.0));
const tyreFender = mk((P) => { const t = new THREE.TorusGeometry(0.32, 0.12, 6, 12); t.translate(0, 0, 0); P.add(t, null, 0x1e1f21, M.plain); t.dispose(); });
const ropeCoil = mk((P) => { for (let k = 0; k < 2; k++) { const t = new THREE.TorusGeometry(0.26 - k * 0.06, 0.05, 4, 12); t.rotateX(Math.PI / 2); t.translate(0, 0.05 + k * 0.06, 0); P.add(t, null, 0xc9b48a, M.cloth); t.dispose(); } });

// ------------------------------------------------------------------ graffiti (stylised tags as flat panels)
const TAG = [0xd8413a, 0x2e8fd8, 0xf0c13a, 0x3fae6a, 0xe46aa0, 0xf2efe6];
function tag(P: Parts, along: 'x' | 'z', a: number, y: number, face: number, sgn: number, seed: number) {
  // a few chunky overlapping letters (rounded boxes) + outline + drip, on the face plane
  const n = 3 + Math.floor(h1(seed) * 3), c1 = TAG[Math.floor(h1(seed * 3) * TAG.length)], c2 = TAG[(Math.floor(h1(seed * 3) * TAG.length) + 2) % TAG.length];
  for (let i = 0; i < n; i++) {
    const w = 0.28 + h1(seed + i) * 0.18, h = 0.4 + h1(seed * 2 + i) * 0.25, u = a + (i - n / 2) * 0.3, v = y + (h1(seed * 5 + i) - 0.5) * 0.15;
    const t = 0.012 + (i % 2) * 0.003;
    if (along === 'x') { rbox(P, u, v, face + sgn * 0.012, w + 0.06, h + 0.06, 0.012, 0.01, 0x1c1c1e, M.paint); rbox(P, u, v, face + sgn * (0.012 + t), w, h, 0.012, 0.01, i % 2 ? c1 : c2, M.paint); }
    else { rbox(P, face + sgn * 0.012, v, u, 0.012, h + 0.06, w + 0.06, 0.01, 0x1c1c1e, M.paint); rbox(P, face + sgn * (0.012 + t), v, u, 0.012, h, w, 0.01, i % 2 ? c1 : c2, M.paint); }
  }
  // drip lines
  for (let k = 0; k < 2; k++) { const u = a + (h1(seed * 9 + k) - 0.5) * n * 0.25, l = 0.15 + h1(seed + k * 4) * 0.25; if (along === 'x') P.box(u - 0.012, u + 0.012, y - 0.3 - l, y - 0.25, face + sgn * 0.01, face + sgn * 0.026, c1, M.paint); else P.box(face + sgn * 0.01, face + sgn * 0.026, y - 0.3 - l, y - 0.25, u - 0.012, u + 0.012, c1, M.paint); }
}

const benchGeo = mk((P) => {
  for (const x of [-0.78, 0.78]) { P.box(x - 0.045, x + 0.045, 0, 0.44, -0.22, 0.22, 0x2f3336, M.metal); P.box(x - 0.045, x + 0.045, 0.44, 0.9, 0.17, 0.23, 0x2f3336, M.metal); }
  for (let i = 0; i < 3; i++) rb(P, -0.98, 0.98, 0.42, 0.47, -0.23 + i * 0.135, -0.12 + i * 0.135, 0.015, 0x9a6a3e, M.planks);
  for (let i = 0; i < 2; i++) rb(P, -0.98, 0.98, 0.58 + i * 0.17, 0.69 + i * 0.17, 0.2, 0.25, 0.015, 0x9a6a3e, M.planks);
});
const bagGeo = [0, 1].map((v) => mk((P) => {
  const cols = [0x1e1f22, 0x2c3a4e, 0x3a3c3a];
  for (let i = 0; i < 3; i++) {
    const g = new THREE.SphereGeometry(0.5, 8, 6); g.scale(0.55 + h1(i + v) * 0.15, 0.5 + h1(i * 3 + v) * 0.15, 0.5); displace(g, 0.12, 3, i + v * 5);
    g.translate(-0.35 + i * 0.36 + (h1(i * 7) - 0.5) * 0.1, 0.22 + (i === 1 && v ? 0.25 : 0), (h1(i * 5 + v) - 0.5) * 0.3);
    P.add(g, null, cols[(i + v) % 3], M.plain); g.dispose();
    P.cyl(-0.35 + i * 0.36, 0.45 + (i === 1 && v ? 0.25 : 0), 0, 0.03, 0.05, 0.1, 6, cols[(i + v) % 3], M.plain);
  }
}));
const bollardGeo = mk((P) => { P.cyl(0, 0, 0, 0.17, 0.2, 0.5, 10, 0x2a2c2e, M.metal); P.cyl(0, 0.5, 0, 0.26, 0.2, 0.1, 10, 0x2a2c2e, M.metal); P.cyl(0, 0.6, 0, 0.18, 0.26, 0.06, 10, 0x34373a, M.metal); P.cyl(0, 0.2, 0, 0.175, 0.175, 0.08, 10, 0xd0a030, M.paint); });
/** lamps placed by the prop kit at house fronts (NOT part of props.ts streetLamps) — for light pools if wanted */
export const HOUSE_LAMPS: { x: number; y: number; z: number; h: number }[] = [];

export function buildDressing(parent: THREE.Object3D, mat: THREE.Material) {
  const D = new ChunkedParts(48);
  // --- street kit at house fronts: a bench + a lamp flanking the door approach (approach stays clear)
  for (const b of MAP.buildings) {
    if (b.style !== 'house' || !b.accessible) continue;
    const ap = doorApproach(b);
    const nx = b.door === 'e' ? 1 : b.door === 'w' ? -1 : 0, nz = b.door === 's' ? 1 : b.door === 'n' ? -1 : 0;
    const tx = -nz, tz = nx; // along the front wall
    const fx = b.x + nx * (b.w / 2), fz = b.z + nz * (b.d / 2); // door on the wall
    const half = nx ? (ap.z1 - ap.z0) / 2 : (ap.x1 - ap.x0) / 2;
    const s = h1(b.id * 3.3) > 0.5 ? 1 : -1;
    const bx = fx + tx * s * (half + 1.4) + nx * 1.0, bz = fz + tz * s * (half + 1.4) + nz * 1.0;
    if (okGround(bx, bz) && distToRoad(bx, bz) > 0.6 && !decorBlocked(bx, bz, 0.45)) place(D, benchGeo, bx, bz, Math.atan2(-nx, -nz));
    const lx = fx - tx * s * (half + 0.7) + nx * 0.8, lz = fz - tz * s * (half + 0.7) + nz * 0.8;
    if (okGround(lx, lz) && !decorBlocked(lx, lz, 0.2)) { const y = heightAt(lx, lz); lamp(D.at(lx, lz), lx, y, lz, 3.0); HOUSE_LAMPS.push({ x: lx, y, z: lz, h: 3.0 }); }
  }
  // --- trash bags at one end of every dumpster
  for (const o of MAP.obstacles) {
    if (o.kind !== 'dumpster') continue;
    const { w, d } = fp(o), alongX = w > d, e = h1(o.id * 1.7) > 0.5 ? 1 : -1;
    const x = alongX ? o.x + e * (w / 2 + 0.45) : o.x, z = alongX ? o.z : o.z + e * (d / 2 + 0.45);
    if (okGround(x, z) && !decorBlocked(x, z, 0.35)) place(D, bagGeo[o.id % 2], x, z, alongX ? Math.PI / 2 : 0);
  }
  // --- harbour quay (props.ts QUAY): bollards every ~6 m on the coping, tyre fenders on the face, a moored rowboat
  {
    let acc = 99, k = 0;
    const row0 = kitModel('boat_beached', 12, 11, true);
    for (let i = 0; i < QUAY.length - 1; i++) {
      const a = QUAY[i], b = QUAY[i + 1], seg = Math.hypot(b.x - a.x, b.z - a.z);
      acc += seg;
      if (acc >= 6) {
        acc = 0; k++;
        const x = a.x - a.nx * 0.5, z = a.z - a.nz * 0.5;
        void bollardGeo; // bollards/ladders/rails now part of the quay itself (props.ts)
        // tyre fender hanging on the face between bollards
        const fx = a.x + a.nx * 0.08, fz = a.z + a.nz * 0.08;
        _q.setFromAxisAngle(_up, Math.atan2(a.nx, a.nz)); _m.compose(_p.set(fx, a.y - 0.75, fz), _q, _s.set(1, 1, 1)); D.at(fx, fz).add(tyreFender, _m, -1 as any, 0);
        if (k % 2) D.at(fx, fz).beam(fx - a.nx * 0.05, a.y + 0.05, fz - a.nz * 0.05, fx, a.y - 0.45, fz, 0.03, 0x8a7a5a, M.cloth);
        // one rowboat moored off the quay with a line to the bollard (in the harbour camera view)
        if (k === 4) {
          const ang = Math.atan2(b.x - a.x, b.z - a.z);
          let off = 2.2; while (off < 7 && heightAt(a.x + a.nx * off, a.z + a.nz * off) > -0.8) off += 0.4;
          const bx = a.x + a.nx * off, bz = a.z + a.nz * off;
          _q.setFromAxisAngle(_up, ang + Math.PI / 2); _m.compose(_p.set(bx, -0.42, bz), _q, _s.set(1, 1, 1));
          D.at(bx, bz).add(row0, _m, -1 as any, 0);
          const ex = bx + Math.sin(ang) * 1.6, ez = bz + Math.cos(ang) * 1.6;
          D.at(bx, bz).beam(x, a.y + 0.7, z, (x + ex) / 2 + a.nx * 0.3, 0.25, (z + ez) / 2 + a.nz * 0.3, 0.035, 0xc9b48a, M.cloth);
          D.at(bx, bz).beam((x + ex) / 2 + a.nx * 0.3, 0.25, (z + ez) / 2 + a.nz * 0.3, ex, 0.45, ez, 0.035, 0xc9b48a, M.cloth);
        }
      }
    }
  }
  const obs = MAP.obstacles;
  const yards = new Set(['industrial', 'harbor', 'military']);
  // --- around vehicles: oil stains beside the engine bay, tyre marks behind them in yards
  for (const o of obs) {
    const veh = o.kind === 'car' || o.kind === 'pickup' || o.kind === 'van' || o.kind === 'mil_truck' || o.kind === 'jeep' || o.kind === 'delivery_truck' || o.kind === 'forklift' || o.kind === 'tractor';
    if (!veh) continue;
    const { w, d } = fp(o), alongX = w > d, L = Math.max(w, d), Wd = Math.min(w, d);
    const s = h1(o.id * 3.7);
    // oil stain just off the side of the vehicle
    const sd = s > 0.5 ? 1 : -1, t = (h1(o.id * 1.9) - 0.5) * L * 0.5;
    const ox = alongX ? o.x + t : o.x + sd * (Wd / 2 + 0.55), oz = alongX ? o.z + sd * (Wd / 2 + 0.55) : o.z + t;
    if (okGround(ox, oz) && !decorBlocked(ox, oz, 0.4)) OIL_SPOTS.push({ x: ox, z: oz, r: 0.6 + (o.id % 3) * 0.2, rot: s * 6 });
    if (yards.has(o.region) && h1(o.id * 5.3) < 0.6) {
      const e = h1(o.id * 2.3) > 0.5 ? 1 : -1;
      const mx = alongX ? o.x + e * (L / 2 + 0.4) : o.x, mz = alongX ? o.z : o.z + e * (L / 2 + 0.4);
      if (okGround(mx, mz) && !decorBlocked(mx, mz, 0.8)) place(D, marks[o.id % 3], mx, mz, (alongX ? (e > 0 ? Math.PI / 2 : -Math.PI / 2) : (e > 0 ? 0 : Math.PI)) + (h1(o.id) - 0.5) * 0.4, heightAt(mx, mz) + 0.006);
    }
    // debris + cones by damaged / abandoned civilian cars in town
    if ((o.kind === 'car' || o.kind === 'pickup') && h1(o.id * 7.7) < 0.45) {
      const dx = alongX ? o.x - sd * L * 0.3 : o.x - sd * (Wd / 2 + 0.7), dz = alongX ? o.z - sd * (Wd / 2 + 0.7) : o.z - sd * L * 0.3;
      if (okGround(dx, dz) && !decorBlocked(dx, dz, 0.7)) place(D, debrisGeo[o.id % 2], dx, dz, h1(o.id) * 6);
    }
  }
  // --- cones beside barriers and delivery trucks
  for (const o of obs) {
    if (o.kind !== 'barrier' && o.kind !== 'delivery_truck') continue;
    const { w, d } = fp(o), alongX = w > d, L = Math.max(w, d);
    for (let k = 0; k < (o.kind === 'barrier' ? 2 : 3); k++) {
      if (h1(o.id * 3 + k) < 0.35) continue;
      const e = k % 2 ? 1 : -1, off = L / 2 + 0.5 + k * 0.35;
      const cx = alongX ? o.x + e * off : o.x + (h1(o.id + k) - 0.5) * 0.4, cz = alongX ? o.z + (h1(o.id + k) - 0.5) * 0.4 : o.z + e * off;
      if (okGround(cx, cz) && !decorBlocked(cx, cz, 0.22)) place(D, coneGeo, cx, cz, h1(k + o.id) * 6, heightAt(cx, cz) - 0.01);
    }
  }
  // --- flat pallets + loose straps around forklifts / pallet stacks / racks
  for (const o of obs) {
    if (o.kind !== 'forklift' && o.kind !== 'pallet_stack' && o.kind !== 'cargo_net') continue;
    if (h1(o.id * 4.1) < 0.4) continue;
    const a = h1(o.id * 6.1) * Math.PI * 2, r = Math.max(o.w, o.d) / 2 + 1.0;
    const x = o.x + Math.cos(a) * r, z = o.z + Math.sin(a) * r;
    if (okGround(x, z) && !decorBlocked(x, z, 0.75)) place(D, h1(o.id * 2.9) < 0.6 ? flatPallet : strapGeo, x, z, Math.round(a / (Math.PI / 2)) * (Math.PI / 2) + (h1(o.id) - 0.5) * 0.3, heightAt(x, z) - 0.01);
  }
  // --- concrete pads under generators / elecboxes / sheds (flat, 3 cm, slightly larger than the base)
  for (const o of obs) {
    if (o.kind !== 'generator' && o.kind !== 'elecbox' && o.kind !== 'shed_small') continue;
    const { w, d } = fp(o), m = o.kind === 'shed_small' ? 0.5 : 0.35, y = heightAt(o.x, o.z);
    rb(D.at(o.x, o.z), o.x - w / 2 - m, o.x + w / 2 + m, y - 0.06, y + 0.03, o.z - d / 2 - m, o.z + d / 2 + m, 0.03, 0xa9a49a, M.concrete);
  }
  // --- graffiti on some containers and concrete perimeter walls (street-facing / yard-facing sides)
  for (const o of obs) {
    if (!(o.kind === 'wall' && o.color === undefined)) continue; // walls only: tags on containers read as smears
    const { w, d } = fp(o), alongX = w > d, L = Math.max(w, d);
    const n = o.kind === 'wall' ? Math.floor(L / 14) : 1;
    for (let i = 0; i < Math.max(1, n); i++) {
      const s = o.id * 13 + i * 7;
      if (h1(s) < (o.kind === 'wall' ? 0.45 : 0.6)) continue;
      const sgn = h1(s * 1.7) > 0.5 ? 1 : -1;
      const a = (alongX ? o.x : o.z) + (n > 1 ? ((i + 0.5) / n - 0.5) * L : (h1(s * 2.3) - 0.5) * L * 0.4);
      const y = heightAt(o.x, o.z) + (o.kind === 'wall' ? 1.1 : 1.0);
      const face = alongX ? o.z + sgn * d / 2 : o.x + sgn * w / 2;
      const P = D.at(o.x, o.z);
      tag(P, alongX ? 'x' : 'z', a, y, face, sgn, s);
    }
  }
  // --- piers: tyre fenders hung on the edges, rope coils, small rowboats moored at the wooden ones
  const row = kitModel('boat_beached', 11, 7, true);
  PIERS.forEach((p, pi) => {
    const deck = p.kind === 'concrete' ? 1.5 : 1.1;
    for (let a = 3; a < p.len - 1; a += p.kind === 'concrete' ? 5 : 3.5) {
      for (const sd of [-1, 1]) {
        if (h1(pi * 31 + a * 3 + sd) < 0.5) continue;
        const c = sd * (p.w / 2 + 0.06);
        const x = p.x + p.dx * a + p.dz * c, z = p.z + p.dz * a - p.dx * c;
        _q.setFromAxisAngle(_up, Math.atan2(p.dx, p.dz) + Math.PI / 2); _m.compose(_p.set(x, deck - 0.45, z), _q, _s.set(1, 1, 1));
        D.at(x, z).add(tyreFender, _m, -1 as any, 0);
      }
      if (p.kind === 'wood' && h1(pi * 7 + a) > 0.7) {
        const c = (h1(pi + a) - 0.5) * (p.w - 1.0), x = p.x + p.dx * a + p.dz * c, z = p.z + p.dz * a - p.dx * c;
        place(D, ropeCoil, x, z, a, Math.max(deck, heightAt(x, z)) - 0.01, 0.9);
      }
    }
    if (p.kind === 'wood' && p.len > 6) {
      // rowboat on the opposite side to the animated boat, near the pier head, scaled down (decor)
      const side = pi % 2 ? -1 : 1, a = p.len * 0.82;
      let off = p.w / 2 + 1.4;
      const deep = (o: number) => { for (const t of [-1.8, 0, 1.8]) { const xx = p.x + p.dx * (a + t) + p.dz * o * side, zz = p.z + p.dz * (a + t) - p.dx * o * side; if (heightAt(xx, zz) > -0.7) return false; } return true; };
      while (off < 6 && !deep(off)) off += 0.4;
      const x = p.x + p.dx * a + p.dz * off * side, z = p.z + p.dz * a - p.dx * off * side;
      if (deep(off)) {
        _q.setFromAxisAngle(_up, Math.atan2(p.dx, p.dz) + Math.PI / 2 + (h1(pi) - 0.5) * 0.15);
        _m.compose(_p.set(x, -0.32, z), _q, _s.set(0.72, 0.72, 0.72));
        D.at(x, z).add(row, _m, -1 as any, 0);
        // mooring line to the pier
        const px = p.x + p.dx * a + p.dz * (p.w / 2) * side, pz = p.z + p.dz * a - p.dx * (p.w / 2) * side;
        D.at(x, z).beam(px, deck - 0.05, pz, x + p.dx * 1.4, 0.35, z + p.dz * 1.4, 0.025, 0xc9b48a, M.cloth);
      }
    }
  });
  D.build(mat, parent, false, 'kit-decor');
  void sh;
}
