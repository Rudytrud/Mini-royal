// Allocation-free collision helpers on top of the frozen MAP colliders.
import { MAP, isWater, coastRadius } from '../shared/map';
import type { Aabb, Circle } from '../shared/map';

const CELL = 4;
const ORIGIN = -200;
const DIM = 100; // 400 m / 4 m
const aCells: number[][] = Array.from({ length: DIM * DIM }, () => []);
const cCells: number[][] = Array.from({ length: DIM * DIM }, () => []);
const AABBS: Aabb[] = MAP.aabbs;
const CIRCLES: Circle[] = MAP.circles;

function ci(v: number) { return Math.max(0, Math.min(DIM - 1, Math.floor((v - ORIGIN) / CELL))); }
AABBS.forEach((a, i) => {
  for (let x = ci(a.minX); x <= ci(a.maxX); x++) for (let z = ci(a.minZ); z <= ci(a.maxZ); z++) aCells[x * DIM + z].push(i);
});
CIRCLES.forEach((c, i) => {
  for (let x = ci(c.x - c.r); x <= ci(c.x + c.r); x++) for (let z = ci(c.z - c.r); z <= ci(c.z + c.r); z++) cCells[x * DIM + z].push(i);
});

const aStamp = new Uint32Array(AABBS.length);
const cStamp = new Uint32Array(CIRCLES.length);
let stamp = 1;
const qa: number[] = [];
const qc: number[] = [];
/** fills qa/qc with collider indices near (x,z) (deduped). */
function query(x: number, z: number, r: number) {
  stamp++; qa.length = 0; qc.length = 0;
  const x0 = ci(x - r), x1 = ci(x + r), z0 = ci(z - r), z1 = ci(z + r);
  for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
    const k = cx * DIM + cz;
    const al = aCells[k]; for (let i = 0; i < al.length; i++) { const id = al[i]; if (aStamp[id] !== stamp) { aStamp[id] = stamp; qa.push(id); } }
    const cl = cCells[k]; for (let i = 0; i < cl.length; i++) { const id = cl[i]; if (cStamp[id] !== stamp) { cStamp[id] = stamp; qc.push(id); } }
  }
}

/** true if inside the island and not water (bridges count as land) */
export function terrainOk(x: number, z: number): boolean {
  const r2 = x * x + z * z;
  if (r2 > 150 * 150) { if (Math.sqrt(r2) > coastRadius(Math.atan2(z, x)) + 1) return false; }
  return !isWater(x, z);
}

/** true if a disc at (x,z) overlaps any collider */
export function overlapsCollider(x: number, z: number, r: number): boolean {
  query(x, z, r + 0.1);
  for (let i = 0; i < qa.length; i++) { const a = AABBS[qa[i]]; if (x + r > a.minX && x - r < a.maxX && z + r > a.minZ && z - r < a.maxZ) return true; }
  for (let i = 0; i < qc.length; i++) { const c = CIRCLES[qc[i]]; const dx = x - c.x, dz = z - c.z, rr = c.r + r; if (dx * dx + dz * dz < rr * rr) return true; }
  return false;
}

const out = { x: 0, z: 0 };
/** push a disc out of colliders (few iterations). Writes into the shared `out`. */
function pushOut(x: number, z: number, r: number) {
  for (let it = 0; it < 3; it++) {
    query(x, z, r + 0.1);
    let moved = false;
    for (let i = 0; i < qa.length; i++) {
      const a = AABBS[qa[i]];
      if (x + r <= a.minX || x - r >= a.maxX || z + r <= a.minZ || z - r >= a.maxZ) continue;
      const px = Math.max(a.minX, Math.min(x, a.maxX)), pz = Math.max(a.minZ, Math.min(z, a.maxZ));
      let dx = x - px, dz = z - pz; const d2 = dx * dx + dz * dz;
      if (d2 > 1e-10) {
        if (d2 >= r * r) continue;
        const d = Math.sqrt(d2), p = r - d; x += (dx / d) * p; z += (dz / d) * p; moved = true;
      } else {
        // center inside box: exit through nearest face
        const l = x - a.minX, rr = a.maxX - x, t = z - a.minZ, b = a.maxZ - z;
        const m = Math.min(l, rr, t, b);
        if (m === l) x = a.minX - r; else if (m === rr) x = a.maxX + r; else if (m === t) z = a.minZ - r; else z = a.maxZ + r;
        moved = true; dx = 0; dz = 0;
      }
    }
    for (let i = 0; i < qc.length; i++) {
      const c = CIRCLES[qc[i]];
      const dx = x - c.x, dz = z - c.z, rr = c.r + r, d2 = dx * dx + dz * dz;
      if (d2 >= rr * rr) continue;
      const d = Math.sqrt(d2) || 1e-4, p = rr - d;
      x += (dx / d) * p; z += (dz / d) * p; moved = true;
    }
    if (!moved) break;
  }
  out.x = x; out.z = z;
}

/**
 * Move a disc by (dx,dz) with sliding against colliders, never entering water or leaving the island.
 * Sub-steps keep it from tunnelling through thin walls. Mutates pos.
 */
export function moveDisc(pos: { x: number; z: number }, dx: number, dz: number, r: number): void {
  const len = Math.hypot(dx, dz);
  const steps = Math.max(1, Math.ceil(len / 0.2));
  const sx = dx / steps, sz = dz / steps;
  for (let s = 0; s < steps; s++) {
    pushOut(pos.x + sx, pos.z + sz, r);
    if (terrainOk(out.x, out.z)) { pos.x = out.x; pos.z = out.z; continue; }
    // slide along the shoreline: try each axis alone
    pushOut(pos.x + sx, pos.z, r);
    if (terrainOk(out.x, out.z)) { pos.x = out.x; pos.z = out.z; continue; }
    pushOut(pos.x, pos.z + sz, r);
    if (terrainOk(out.x, out.z)) { pos.x = out.x; pos.z = out.z; continue; }
    break;
  }
}

/** Nudge a position out of colliders without moving into water (used after separation). */
export function settle(pos: { x: number; z: number }, r: number): void {
  pushOut(pos.x, pos.z, r);
  if (terrainOk(out.x, out.z)) { pos.x = out.x; pos.z = out.z; }
}

/** distance from point to segment start where a disc of radius r centered on the segment is hit; Infinity if none */
export function rayCircle(ax: number, az: number, ux: number, uz: number, len: number, cx: number, cz: number, r: number): number {
  const fx = ax - cx, fz = az - cz;
  const b = fx * ux + fz * uz, c = fx * fx + fz * fz - r * r;
  if (c <= 0) return 0;
  const disc = b * b - c; if (disc < 0) return Infinity;
  const t = -b - Math.sqrt(disc);
  return t >= 0 && t <= len ? t : Infinity;
}
