// Cheap instanced ground decor (purely cosmetic, never blocks movement and stays off colliders,
// roads and crates): reeds + pebbles along the river's sloped banks, small stone clusters and
// dirt-side tufts in open meadows so the land between points of interest is not empty grass.
import * as THREE from 'three';
import { MAP, heightAt, distToRiver, riverHalfAt, onBridge } from '../../shared/map';
import { Rng } from '../../shared/rng';
import type { Quality } from '../contracts';
import { M, h1, cellInstances, facetedRock } from './geom';
import { makeUber } from './uber';
import { splatAt } from './terrain';
import { occupancy } from './vegetation';
import { EXT, SN } from './terrain';

function free(x: number, z: number): boolean {
  const i = Math.round(x) + EXT, j = Math.round(z) + EXT;
  if (i < 0 || j < 0 || i >= SN || j >= SN) return false;
  if (occupancy()[j * SN + i]) return false;
  if (onBridge(x, z)) return false;
  for (const r of MAP.roads) for (let k = 0; k < r.pts.length - 1; k++) {
    const a = r.pts[k], b = r.pts[k + 1], dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
    if (Math.hypot(a.x + dx * t - x, a.z + dz * t - z) < r.width / 2 + 0.8) return false;
  }
  return true;
}

function reedGeo(): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [];
  const n = 16;
  for (let b = 0; b < n; b++) {
    const a = h1(b * 3.1) * Math.PI * 2, r = 0.05 + h1(b * 1.7) * 0.22;
    const ox = Math.cos(a) * r, oz = Math.sin(a) * r, hh = 0.9 + h1(b * 5.3) * 0.7, lean = 0.12 + h1(b) * 0.2;
    const tx = -Math.sin(a) * 0.055, tz = Math.cos(a) * 0.055;
    const ex = ox + Math.cos(a) * lean, ez = oz + Math.sin(a) * lean;
    const v = [[ox - tx, 0, oz - tz, 0.4], [ox + tx, 0, oz + tz, 0.4], [ex, hh, ez, 1.0]];
    for (const p of v) { pos.push(p[0], p[1], p[2]); col.push(p[3], p[3], p[3]); }
    if (b % 3 === 0) { // cattail head
      const hy = hh * 0.82, hx = ox + Math.cos(a) * lean * 0.82, hz = oz + Math.sin(a) * lean * 0.82;
      const q = [[hx - 0.035, hy - 0.16, hz], [hx + 0.035, hy - 0.16, hz], [hx, hy + 0.04, hz], [hx, hy - 0.16, hz - 0.035], [hx, hy - 0.16, hz + 0.035], [hx, hy + 0.04, hz]];
      for (const p of q) { pos.push(p[0], p[1], p[2]); col.push(0.55, 0.3, 0.15); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const nrm = new Float32Array(pos.length); for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aMat', new THREE.BufferAttribute(new Float32Array(pos.length / 3).fill(M.plain), 1));
  return g;
}

function stoneGeo(seed: number): THREE.BufferGeometry { return facetedRock(seed, Math.floor(h1(seed) * 3) === 1 ? 2 : 0); }

export function buildDecor(parent: THREE.Object3D, mat: THREE.Material, q: Quality, shadows: boolean) {
  const rng = new Rng(MAP.seed ^ 0x7d3);
  const m = new THREE.Matrix4(), quat = new THREE.Quaternion(), s = new THREE.Vector3(), pv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
  const reeds: THREE.Matrix4[] = [], reedC: THREE.Color[] = [];
  const stones: THREE.Matrix4[][] = [[], [], []], stoneC: THREE.Color[][] = [[], [], []];
  const addStone = (x: number, z: number, r: number, y?: number, tint = 0x948a7c) => {
    const v = Math.floor(h1(x * 1.3 + z * 7.1) * 3);
    quat.setFromAxisAngle(up, h1(x + z * 3) * 6.28);
    m.compose(pv.set(x, (y ?? heightAt(x, z)) - r * 0.22, z), quat, s.set(r * (0.9 + h1(z) * 0.4), r * (0.75 + h1(x) * 0.4), r));
    stones[v].push(m.clone()); stoneC[v].push(c.setHex(tint).multiplyScalar(0.78 + h1(x * 3.7 + z) * 0.35).clone());
  };
  // --- river banks: walk the shoreline on both sides, reeds in clumps + pebbles at the waterline
  const R = MAP.river;
  for (let i = 0; i < R.length - 1; i++) {
    const a = R[i], b = R[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z);
    const tx = (b.x - a.x) / L, tz = (b.z - a.z) / L, nx = -tz, nz = tx;
    for (let d = 0; d < L; d += 1.1) {
      const cx = a.x + tx * d, cz = a.z + tz * d;
      for (const side of [-1, 1]) {
        // find the waterline along the bank normal
        const half = riverHalfAt(cx, cz);
        let wx = 0, wz = 0, ok = false;
        for (let o = half - 2.5; o < half + 6; o += 0.25) {
          wx = cx + nx * side * o; wz = cz + nz * side * o;
          if (heightAt(wx, wz) > 0.05) { ok = true; break; }
        }
        if (!ok || Math.hypot(wx, wz) > 172 || distToRiver(wx, wz) > half + 6) continue;
        const k = h1(cx * 0.37 + cz * 0.11 + side * 5.3);
        const clump = Math.sin(d * 0.21 + i * 1.7 + side * 2.0) + Math.sin(d * 0.53 + side) * 0.5;
        for (let rr = 0; rr < 3; rr++) if (clump > 0.1 && k < 0.92) {
          const o = (rng.next() - 0.6) * 1.6;
          const rx = wx + nx * side * o + tx * (rng.next() - 0.5), rz = wz + nz * side * o + tz * (rng.next() - 0.5);
          const hgt = heightAt(rx, rz);
          if (hgt > -0.5 && hgt < 0.7 && free(rx, rz)) {
            quat.setFromAxisAngle(up, rng.next() * 6.28);
            const sc = 0.7 + rng.next() * 0.6;
            m.compose(pv.set(rx, Math.max(hgt, -0.05) - 0.05, rz), quat, s.set(sc, sc * (0.8 + rng.next() * 0.5), sc));
            reeds.push(m.clone()); reedC.push(c.setRGB(0.3 + rng.next() * 0.18, 0.48 + rng.next() * 0.12, 0.13).clone());
          }
        }
        if (k > 0.55) {
          const o = (rng.next() - 0.7) * 1.4;
          const rx = wx + nx * side * o, rz = wz + nz * side * o;
          if (free(rx, rz)) addStone(rx, rz, 0.25 + rng.next() * 0.35, Math.max(heightAt(rx, rz), -0.3), 0x8c8273);
        }
      }
    }
  }
  // --- open meadow detail: small stone clusters (all < 0.35 m tall, non-blocking)
  const nClusters = q === 'low' ? 40 : 150;
  let guard = 0, placed = 0;
  while (placed < nClusters && guard++ < nClusters * 40) {
    const a = rng.next() * Math.PI * 2, d = Math.sqrt(rng.next()) * MAP.radius * 0.9;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (heightAt(x, z) < 0.8 || splatAt('C', x, z, 2) < 0.7 || !free(x, z)) continue;
    const n = 2 + Math.floor(rng.next() * 4);
    for (let k = 0; k < n; k++) {
      const sx = x + (rng.next() - 0.5) * 2.4, sz = z + (rng.next() - 0.5) * 2.4;
      if (free(sx, sz)) addStone(sx, sz, (k === 0 ? 0.32 : 0.14) + rng.next() * 0.16);
    }
    placed++;
  }
  // --- meshes
  const grassMat = makeUber({ occlude: false, wind: 0.12, grass: true, side: THREE.DoubleSide });
  if (reeds.length) cellInstances(reedGeo(), grassMat, reeds, reedC, q === 'low' ? 200 : 80, parent, 'reeds', false);
  for (let v = 0; v < 3; v++) if (stones[v].length) cellInstances(stoneGeo(v * 3.7 + 11), mat, stones[v], stoneC[v], q === 'low' ? 200 : 80, parent, 'stones' + v, shadows && q === 'high');
}
