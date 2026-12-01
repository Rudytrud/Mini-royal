// Decorative relief + countryside dressing, merged into the static chunk geometry (no extra draw
// calls, no colliders):
//  - rock outcrops: faceted stone on steep ground, crowning the coastal cliff lip, breaking up the
//    cliff faces and studding the Radar Peak summit, so elevation reads from the overview
//  - lawn props from lawn.ts: post-and-rail fence runs, small timber tool sheds, rock clusters
// Hedgerows and groves (foliage) are built by vegetation.ts from the same layout.
import * as THREE from 'three';
import { MAP, heightAt, coastRadius, distToRoad, distToRiver, riverHalfAt, onBridge } from '../../shared/map';
import { fbm } from '../../shared/rng';
import type { Quality } from '../contracts';
import { ChunkedParts, Parts, M, h1, facetedRock } from './geom';
import { occupancy, taper } from './vegetation';
import { EXT, SN, forestAt, splatAt, pathAt } from './terrain';
import { setFoamEmitters } from './water';
import { lawnLayout, lawnOK } from './lawn';

const smooth = (e0: number, e1: number, x: number) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _n = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

function occ(x: number, z: number, pad = 0) {
  const o = occupancy();
  for (let dz = -pad; dz <= pad; dz++) for (let dx = -pad; dx <= pad; dx++) {
    const i = Math.round(x) + dx + EXT, j = Math.round(z) + dz + EXT;
    if (i < 0 || j < 0 || i >= SN || j >= SN || o[j * SN + i]) return true;
  }
  return false;
}

export function buildScenery(stat: ChunkedParts, q: Quality) {
  const ROCKS = [0, 1, 2, 3, 4, 5].map((v) => facetedRock(v * 3.17 + 41, [0, 1, 2, 0, 3, 1][v]));
  const col = new THREE.Color();
  /** place a rock: base at ground (sunk `sink` of its height), optionally leaning with the slope */
  const rock = (x: number, z: number, r: number, hgt: number, seed: number, tint = 0x958b7e, lean = 0.5, sink = 0.28) => {
    let gmin = heightAt(x, z);
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; gmin = Math.min(gmin, heightAt(x + Math.cos(a) * r * 0.8, z + Math.sin(a) * r * 0.8)); }
    const gx = heightAt(x + 1, z) - heightAt(x - 1, z), gz = heightAt(x, z + 1) - heightAt(x, z - 1);
    _n.set(-gx, 2, -gz).normalize();
    _q2.setFromUnitVectors(_up, _n.lerp(_up, 1 - lean).normalize());
    _q.setFromAxisAngle(_up, h1(seed) * Math.PI * 2).premultiply(_q2);
    _m.compose(_p.set(x, gmin - hgt * sink, z), _q, _s.set(r * (0.85 + h1(seed * 3.1) * 0.3), hgt + (heightAt(x, z) - gmin) * 0.6, r * (0.85 + h1(seed * 5.7) * 0.3)));
    const g = stat.at(x, z).add(ROCKS[Math.floor(h1(seed * 7.7) * ROCKS.length)], _m, -1 as any, M.rock);
    col.setHex(tint).multiplyScalar(0.78 + h1(seed * 2.3) * 0.34);
    const c = g.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * col.r, c.getY(i) * col.g, c.getZ(i) * col.b);
  };
  const dens = q === 'low' ? 0.4 : 1;

  // ---- 1. outcrops on steep ground (cliff faces, ridges, river-free slopes)
  const step = 2.6;
  for (let z = -195; z <= 195; z += step) for (let x = -195; x <= 195; x += step) {
    const jx = x + (h1(x * 0.31 + z * 1.7) - 0.5) * step, jz = z + (h1(x * 1.3 - z * 0.7) - 0.5) * step;
    const h = heightAt(jx, jz);
    if (h < 0.3) continue;
    const gx = (heightAt(jx + 1.2, jz) - heightAt(jx - 1.2, jz)) / 2.4, gz = (heightAt(jx, jz + 1.2) - heightAt(jx, jz - 1.2)) / 2.4;
    const sl = Math.hypot(gx, gz);
    if (sl < 0.55) continue;
    if (Math.hypot(jx - 98, jz - 92) < 23.5) continue; // quarry pit walls are cut stone already
    if (distToRiver(jx, jz) < riverHalfAt(jx, jz) + 8) continue; // carved banks stay earthy
    if (distToRoad(jx, jz) < 2.5 || onBridge(jx, jz) || occ(jx, jz, 1)) continue;
    const seed = jx * 3.7 + jz * 11.3;
    if (h1(seed) > 0.42 * dens) continue;
    const r = 0.7 + h1(seed * 1.9) * 1.3 * Math.min(1, sl);
    rock(jx, jz, r, r * (0.8 + h1(seed * 4.1) * 0.9), seed, 0x8f877b, 0.65, 0.3);
  }

  // ---- 2. coastal cliff ring: big slabs straddling the cliff lip + a talus line at the foot
  const NS = q === 'low' ? 700 : 1300;
  for (let i = 0; i < NS; i++) {
    const th = (i / NS) * Math.PI * 2;
    const cliff = smooth(-0.08, 0.12, fbm(Math.cos(th) * 3.1 + 9, Math.sin(th) * 3.1 + 9, 3, 91));
    if (cliff < 0.5) continue;
    const cr = coastRadius(th), cx = Math.cos(th), cz = Math.sin(th);
    // find the lip: last point (walking outward) above 2.4 m before the drop
    let lip = -1;
    for (let t = 0.9; t < 1.0; t += 0.002) { const r = t * cr; if (heightAt(cx * r, cz * r) < 1.8) { lip = r - 1.2; break; } }
    if (lip < 0) continue;
    const seed = i * 7.31 + 3;
    const roll = h1(seed);
    const lx = cx * lip, lz = cz * lip;
    if (occ(lx, lz, 1) || distToRoad(lx, lz) < 3) continue;
    if (roll < 0.34 * dens) {
      // lip slab, half hanging over the face
      const r = 1.0 + h1(seed * 2.2) * 1.6;
      const o = (h1(seed * 3.3) - 0.3) * 1.5;
      rock(lx + cx * o, lz + cz * o, r, r * (0.7 + h1(seed * 5.5) * 0.8), seed, 0x8b8275, 0.4, 0.35);
    }
    if (h1(seed * 8.8) < 0.5 * dens) {
      // face block, sitting on the cliff face (breaks the long strata bands)
      const o = 1.5 + h1(seed * 6.1) * 2.0;
      const fx = cx * (lip + o), fz = cz * (lip + o);
      if (heightAt(fx, fz) > 0.2) rock(fx, fz, 0.8 + h1(seed * 9.4) * 1.0, 1.2 + h1(seed * 1.1) * 1.4, seed + 1, 0x80786c, 0.9, 0.3);
    }
  }

  // ---- 3. Radar Peak summit / upper slopes: rocky crown
  for (let k = 0; k < 260 * dens; k++) {
    const a = h1(k * 1.37) * Math.PI * 2, d = Math.sqrt(h1(k * 2.71)) * 46;
    const x = 5 + Math.cos(a) * d, z = -130 + Math.sin(a) * d * 0.9;
    const h = heightAt(x, z);
    if (h < 11 || occ(x, z, 1) || distToRoad(x, z) < 2.5) continue;
    const patch = fbm(x / 14, z / 14, 2, 313);
    if (patch < -0.05) continue;
    const r = 0.6 + h1(k * 5.9) * 1.6 * smooth(11, 26, h);
    rock(x, z, r, r * (0.7 + h1(k * 3.3) * 0.9), k * 13.1 + 7, 0x9a9184, 0.6, 0.3);
  }

  // ---- 4. lawn props: fences, sheds, rock clusters
  const lawn = lawnLayout();
  for (const f of lawn.features) {
    const P = stat.at(f.x, f.z);
    if (f.kind === 'rocks') {
      const n = 3 + Math.floor(h1(f.seed) * 4);
      for (let k = 0; k < n; k++) {
        const a = h1(f.seed + k * 3.1) * Math.PI * 2, d = k === 0 ? 0 : 0.9 + h1(f.seed * 1.3 + k) * 1.6;
        const r = k === 0 ? 0.9 + h1(f.seed * 2.9) * 0.6 : 0.3 + h1(f.seed + k * 7.7) * 0.5;
        if (occ(f.x + Math.cos(a) * d, f.z + Math.sin(a) * d, 1)) continue;
        rock(f.x + Math.cos(a) * d, f.z + Math.sin(a) * d, r, r * (0.7 + h1(f.seed * 4.4 + k) * 0.6), f.seed + k * 17, 0x968c7f, 0.3, 0.25);
      }
    } else if (f.kind === 'fence' || (f.kind === 'hedge' && h1(f.seed * 2.2) < 0.25)) {
      // post-and-rail run (for hedges: a short fence continuing the hedge line)
      const tx = Math.cos(f.rot), tz = Math.sin(f.rot);
      const s0 = f.kind === 'fence' ? -f.len / 2 : f.len / 2 + 0.8, s1 = f.kind === 'fence' ? f.len / 2 : f.len / 2 + 7.5;
      const gap = f.kind === 'fence' ? Math.floor(h1(f.seed) * 4) : -1;
      let k = 0;
      for (let s = s0; s < s1 - 0.1; s += 2.4, k++) {
        const x0 = f.x + tx * s, z0 = f.z + tz * s, s2 = Math.min(s1, s + 2.4), x1 = f.x + tx * s2, z1 = f.z + tz * s2;
        if (distToRoad(x1, z1) < 2 || occ(x1, z1, 1) || occ((x0 + x1) / 2, (z0 + z1) / 2, 1) || (f.kind === 'hedge' && !lawnOK(x1, z1, 0.5))) break;
        const g0 = heightAt(x0, z0), g1 = heightAt(x1, z1);
        const lean = (h1(f.seed + k) - 0.5) * 0.08;
        P.beam(x0, g0 - 0.25, z0, x0 + lean, g0 + 1.0, z0, 0.12, 0x7a6a54, M.bark);
        if (k === gap) continue;
        for (const y of [0.42, 0.82]) P.beam(x0, g0 + y, z0, x1, g1 + y + (h1(f.seed * 3 + k + y) - 0.5) * 0.06, z1, 0.08, 0x9a7a52, M.planks, 0.05);
        if (s2 >= s1 - 0.01) P.beam(x1, g1 - 0.25, z1, x1, g1 + 1.0, z1, 0.12, 0x7a6a54, M.bark);
      }
    } else if (f.kind === 'shed') {
      shed(P, f.x, f.z, f.rot, f.seed);
    }
  }

  // ---- 4b. a few round hay bales (decor) lying on the mown swaths of the hay / stubble lawn fields
  for (const f of lawn.fields) {
    if (f.type === 1) continue;
    const n = 2 + Math.floor(h1(f.x0 * 3.1 + f.z0) * 2);
    for (let k = 0; k < n; k++) {
      const x = f.x0 + 2 + h1(f.x0 + k * 5.3) * (f.x1 - f.x0 - 4), z = f.z0 + 2 + h1(f.z0 + k * 7.9) * (f.z1 - f.z0 - 4);
      if (occ(x, z, 1)) continue;
      const P = stat.at(x, z), g = heightAt(x, z), rot = h1(k * 3.3 + f.x1) * Math.PI, r = 0.55;
      const b = new THREE.CylinderGeometry(r, r, 1.15, 14, 1); b.rotateZ(Math.PI / 2); b.rotateY(rot); b.translate(x, g + r - 0.06, z);
      P.add(b, null, 0xd2ad5c, M.hay); b.dispose();
      for (const sgn of [-1, 1]) {
        const e = new THREE.CircleGeometry(r * 0.96, 14); e.rotateY(Math.PI / 2 * sgn); e.rotateY(rot);
        e.translate(x + Math.cos(-rot) * 0.58 * sgn, g + r - 0.06, z + Math.sin(-rot) * 0.58 * sgn);
        P.add(e, null, 0xb08a44, M.hay); e.dispose();
      }
    }
  }
  // ---- 4c. quarry: scree / rubble fans at the foot of each terrace wall (irregular, with gaps, so the
  // terraces stop reading as perfect rings) + rubble skirts round the boulders that sit in the pit
  {
    const QX = 98, QZ = 92, dq = q === 'low' ? 0.5 : 1;
    for (let k = 0; k < 3; k++) {
      const R = k * 6.5 + 5.0, n = Math.round((20 + k * 14) * dq);
      for (let i = 0; i < n; i++) {
        const th = (i / n) * Math.PI * 2 + (h1(i * 3.7 + k) - 0.5) * 0.2;
        const fan = fbm(Math.cos(th) * 2 + k * 3, Math.sin(th) * 2, 2, 404 + k);
        if (fan < -0.05) continue; // gaps between fans
        const m = 2 + Math.floor(h1(i * 5.1 + k) * 4 + fan * 4);
        for (let j = 0; j < m; j++) {
          const rr = R - h1(i * 7.3 + j + k) * (0.8 + fan * 2.2), tj = th + (h1(i * 2.9 + j * 1.3 + k) - 0.5) * 0.12;
          const x = QX + Math.cos(tj) * rr, z = QZ + Math.sin(tj) * rr;
          if (occ(x, z)) continue;
          const r = 0.15 + h1(i * 9.7 + j + k * 3) * (0.25 + fan * 0.4);
          rock(x, z, r, r * (0.5 + h1(i + j * 3.3) * 0.5), i * 31.7 + j * 7 + k * 101, h1(i + j) < 0.5 ? 0xa89a86 : 0x8e8272, 0.3, 0.3);
        }
      }
    }
    for (const o of MAP.obstacles) {
      if (Math.hypot(o.x - QX, o.z - QZ) > 25 || o.kind === 'tree' || o.kind === 'pine') continue;
      if (!/rock|boulder/.test(String(o.kind))) continue;
      const rad = (o.r > 0 ? o.r : Math.max(o.w, o.d) / 2) + 0.15;
      const n = Math.round(7 * dq);
      for (let j = 0; j < n; j++) {
        const r = 0.12 + h1(o.id * 5 + j) * 0.22;
        const a = h1(o.id * 3.1 + j * 1.7) * Math.PI * 2, d = rad + r + h1(o.id + j * 2.3) * 0.6;
        const x = o.x + Math.cos(a) * d, z = o.z + Math.sin(a) * d;
        rock(x, z, r, r * 0.6, o.id * 17.3 + j, 0x9a8e7e, 0.3, 0.35);
      }
    }
  }
  // ---- 5. woodland floor + river margins (nature dressing)
  natureDressing(stat, q, rock);
}

/** woodland floor (stones, fallen branches) + river-margin rocks: decorative, merged into the static chunks */
function natureDressing(stat: ChunkedParts, q: Quality, rock: (x: number, z: number, r: number, hgt: number, seed: number, tint?: number, lean?: number, sink?: number) => void) {
  if (q !== 'low') {
    // deliberate clusters at tree bases (sticks + a few half-buried stones); open field centres stay empty
    const okAt = (x: number, z: number, pad: number) => !(heightAt(x, z) < 0.6 || occ(x, z, pad) || distToRoad(x, z) < 2 || onBridge(x, z) || distToRiver(x, z) < riverHalfAt(x, z) + 1
      || pathAt(x, z) > 0.3 || splatAt('C', x, z, 0) > 0.3 || splatAt('B', x, z, 1) > 0.3 || splatAt('B', x, z, 2) > 0.3 || splatAt('A', x, z, 2) > 0.6);
    const share = q === 'high' ? 1 : 0.55;
    for (const o of MAP.obstacles) {
      if (o.kind !== 'tree' && o.kind !== 'pine') continue;
      const fo = forestAt(o.x, o.z), k = o.id;
      if (h1(k * 5.3 + 0.7) > (0.25 + fo * 0.5) * share) continue;
      const side = h1(k * 2.2) * Math.PI * 2;
      // stones: 1-3, tucked against the trunk side
      if (h1(k * 3.9) < 0.6) {
        const n = 1 + Math.floor(h1(k * 3.3) * 3);
        for (let i = 0; i < n; i++) {
          const a = side + (h1(k * 7 + i) - 0.5) * 1.4, d = 1.0 + h1(k * 11 + i) * 1.2;
          const x = o.x + Math.cos(a) * d, z = o.z + Math.sin(a) * d;
          if (!okAt(x, z, 0)) continue;
          const r = (i ? 0.12 : 0.2) + h1(k * 13 + i) * (i ? 0.14 : 0.26);
          rock(x, z, r, r * (0.55 + h1(k * 17 + i) * 0.5), k * 19.7 + i, fo > 0.4 ? 0x8a8a7a : 0x9a9082, 0.4, 0.3);
        }
      }
      // sticks: 1-3 fallen branches on the opposite side, roughly parallel (blown down together)
      if (fo > 0.15 && h1(k * 8.1) < 0.7) {
        const n = 1 + Math.floor(h1(k * 9.3) * 3), th0 = h1(k * 4.1) * Math.PI;
        for (let i = 0; i < n; i++) {
          const a = side + Math.PI + (h1(k * 5 + i) - 0.5) * 1.2, d = 1.4 + h1(k * 6 + i) * 1.6;
          const x = o.x + Math.cos(a) * d, z = o.z + Math.sin(a) * d;
          if (!okAt(x, z, 1)) continue;
          const P = stat.at(x, z);
          const L = 0.9 + h1(k * 2.3 + i) * 1.4, th = th0 + (h1(k * 3 + i) - 0.5) * 0.7, r0 = 0.045 + h1(k * 6.7 + i) * 0.045;
          const cx = Math.cos(th), cz = Math.sin(th);
          const ax = x - cx * L / 2, az = z - cz * L / 2, bx = x + cx * L / 2, bz = z + cz * L / 2;
          const ya = heightAt(ax, az) + r0 * 0.35, yb = heightAt(bx, bz) + r0 * 0.2;
          const bc = h1(k * 8.8 + i) < 0.4 ? 0x8a7c68 : 0x5e4a36;
          taper(P, ax, ya, az, bx, yb, bz, r0, r0 * 0.35, bc, M.bark);
          if (h1(k * 9.9 + i) < 0.6) {
            const t = 0.3 + h1(k * 3.1 + i) * 0.4, ta = th + (i % 2 ? 0.7 : -0.7), tl = 0.3 + h1(k * 5.5 + i) * 0.4;
            const px = ax + (bx - ax) * t, pz = az + (bz - az) * t, py = ya + (yb - ya) * t;
            const ex = px + Math.cos(ta) * tl, ez = pz + Math.sin(ta) * tl;
            taper(P, px, py, pz, ex, heightAt(ex, ez) + 0.03, ez, r0 * 0.45, r0 * 0.15, bc, M.bark, 4);
          }
        }
      }
    }
  }
  // river margins: clusters of big rounded boulders half in the water / on the pebble bar
  const dens = q === 'low' ? 0.5 : 1;
  for (let z = -175; z <= 175; z += 4) for (let x = -175; x <= 175; x += 4) {
    const jx = x + (h1(x * 0.7 + z * 1.9) - 0.5) * 4, jz = z + (h1(x * 1.3 - z * 0.3) - 0.5) * 4;
    const h = heightAt(jx, jz);
    if (h < -0.3 || h > 0.8 || Math.hypot(jx, jz) > 165 || Math.hypot(jx - 22, jz - 122) < 42) continue;
    const dr = distToRiver(jx, jz), rh = riverHalfAt(jx, jz);
    if (dr < rh - 1.5 || dr > rh + 2.5) continue;
    if (onBridge(jx, jz) || distToRoad(jx, jz) < 4 || MAP.bridges.some((b) => Math.abs(jx - b.x) < b.w / 2 + 6 && Math.abs(jz - b.z) < b.d / 2 + 6)) continue;
    const seed = jx * 5.1 + jz * 9.7;
    if (h1(seed) > 0.3 * dens) continue;
    const n = 2 + Math.floor(h1(seed * 1.7) * 3);
    for (let i = 0; i < n; i++) {
      const ox = i ? (h1(seed + i * 3.1) - 0.5) * 3.2 : 0, oz = i ? (h1(seed + i * 5.7) - 0.5) * 3.2 : 0;
      const r = i ? 0.5 + h1(seed * 2.3 + i) * 0.7 : 1.1 + h1(seed * 2.9) * 0.8;
      const rx = jx + ox, rz = jz + oz;
      if (occ(rx, rz, 1)) continue;
      rock(rx, rz, r, r * (0.75 + h1(seed * 3.7 + i) * 0.4) + Math.max(0, -heightAt(rx, rz)), seed + i * 7, h1(seed * 4.4 + i) < 0.5 ? 0x8d877c : 0x7f786c, 0.6, 0.3);
      if (heightAt(rx, rz) < 0.12) FOAM.push([rx, rz, r * 0.8]);
    }
  }
  setFoamEmitters(FOAM);
}
const FOAM: [number, number, number][] = [];

const SHED_W = [0x8a6a48, 0x6f7f68, 0x9c5a3c, 0x7d6b5a];
/** small timber tool shed (decor only): plank walls, corrugated lean-to or pitched roof, door, base */
function shed(P: Parts, x: number, z: number, rot: number, seed: number) {
  const Q = new Parts();
  const W = 2.2 + h1(seed) * 0.8, D = 1.8 + h1(seed * 2) * 0.5, H = 1.9 + h1(seed * 3) * 0.3;
  const wc = SHED_W[Math.floor(h1(seed * 5) * SHED_W.length)];
  Q.box(-W / 2 - 0.1, W / 2 + 0.1, -0.3, 0.12, -D / 2 - 0.1, D / 2 + 0.1, 0x9a948a, M.concrete);
  Q.box(-W / 2, W / 2, 0.12, H, -D / 2, D / 2, wc, M.vplanks);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) Q.box(sx * W / 2 - 0.07, sx * W / 2 + 0.07, 0.12, H + 0.02, sz * D / 2 - 0.07, sz * D / 2 + 0.07, 0x5a4a3a, M.planks);
  // door + small window
  Q.box(-0.45, 0.45, 0.14, 1.75, D / 2, D / 2 + 0.04, new THREE.Color(wc).multiplyScalar(0.7).getHex(), M.vplanks);
  Q.beam(-0.42, 0.25, D / 2 + 0.05, 0.42, 1.6, D / 2 + 0.05, 0.06, 0x5a4a3a, M.planks);
  Q.box(W / 2, W / 2 + 0.03, 1.0, 1.5, -0.3, 0.3, 0x34505e, M.glass);
  // pitched roof (two corrugated slopes) with overhang
  const rise = 0.75, ov = 0.25;
  const roofC = h1(seed * 7) < 0.5 ? 0x6b4a3a : 0x5d6266;
  for (const s of [-1, 1]) {
    const a = [-W / 2 - ov, H, s * (D / 2 + ov)], b = [W / 2 + ov, H, s * (D / 2 + ov)], c = [W / 2 + ov, H + rise, 0], d = [-W / 2 - ov, H + rise, 0];
    const g = new THREE.BufferGeometry();
    const pts = s > 0 ? [...a, ...b, ...c, ...a, ...c, ...d] : [...a, ...c, ...b, ...a, ...d, ...c];
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    g.computeVertexNormals();
    Q.add(g, null, roofC, M.corrX);
    // thickness / underside
    const u = g.clone(); u.translate(0, -0.06, 0); const up = u.attributes.position.array as Float32Array;
    for (let i = 0; i < up.length; i += 9) { for (let k = 0; k < 3; k++) { const t = up[i + 3 + k]; up[i + 3 + k] = up[i + 6 + k]; up[i + 6 + k] = t; } }
    u.computeVertexNormals(); Q.add(u, null, 0x4a3a2c, M.planks);
  }
  // gable triangles
  for (const sx of [-1, 1]) {
    const g = new THREE.BufferGeometry();
    const pts = sx > 0 ? [W / 2, H, -D / 2, W / 2, H + rise, 0, W / 2, H, D / 2] : [-W / 2, H, -D / 2, -W / 2, H, D / 2, -W / 2, H + rise, 0];
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.computeVertexNormals();
    Q.add(g, null, wc, M.vplanks);
  }
  // clutter: barrel, firewood stack against the side
  Q.cyl(-W / 2 - 0.45, 0.0, 0.3, 0.3, 0.3, 0.9, 10, 0x3f6a4a, M.metal);
  for (let i = 0; i < 3; i++) Q.hcyl(0, 0.15 + i * 0.22, -D / 2 - 0.3, 0.11, W * 0.7, 6, 'x', 0x8a6a48, M.bark);
  const g = Q.merge()!;
  // baked contact darkening toward the ground
  const c = g.attributes.color as THREE.BufferAttribute, p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < c.count; i++) { const k = 0.65 + 0.35 * Math.min(1, Math.max(0, p.getY(i)) / 1.2); c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k); }
  let gmin = heightAt(x, z);
  for (const [dx, dz] of [[-1.4, -1.2], [1.4, -1.2], [-1.4, 1.2], [1.4, 1.2]]) gmin = Math.min(gmin, heightAt(x + dx, z + dz));
  _q.setFromAxisAngle(_up, rot);
  _m.compose(_p.set(x, gmin, z), _q, _s.set(1, 1, 1));
  P.add(g, _m, -1 as any, 0);
  g.dispose();
}
