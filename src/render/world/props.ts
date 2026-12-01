// Obstacles (exactly filling their collider footprints), bridges, docks/piers, street lamps,
// boats (animated, instanced) and instanced rocks.
import * as THREE from 'three';
import { MAP, heightAt, surfaceY, type Obstacle } from '../../shared/map';
import { fbm } from '../../shared/rng';
import { ChunkedParts, Parts, M, h1, displace, groundAO, cellInstances, noise3, facetedRock } from './geom';
import { sandbagGeo } from './buildings';

const STEEL = 0x5b6166, YEL = 0xe0a52a, CONC = 0xb3aea4;

/** effective axis-aligned footprint of a box obstacle (matches map.ts collider code) */
export function footprint(o: Obstacle) {
  const rotd = Math.abs(Math.sin(o.rot)) > 0.5;
  const w = rotd ? o.d : o.w, d = rotd ? o.w : o.d;
  return { x0: o.x - w / 2, x1: o.x + w / 2, z0: o.z - d / 2, z1: o.z + d / 2, w, d };
}
function groundMin(x0: number, x1: number, z0: number, z1: number) {
  let m = 1e9;
  for (let i = 0; i <= 3; i++) for (let j = 0; j <= 3; j++) m = Math.min(m, heightAt(x0 + ((x1 - x0) * i) / 3, z0 + ((z1 - z0) * j) / 3));
  return m;
}
function groundMax(x0: number, x1: number, z0: number, z1: number) {
  let m = -1e9;
  for (let i = 0; i <= 3; i++) for (let j = 0; j <= 3; j++) m = Math.max(m, heightAt(x0 + ((x1 - x0) * i) / 3, z0 + ((z1 - z0) * j) / 3));
  return m;
}

// ------------------------------------------------------------------ obstacle builders
function container(P: Parts, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, col: number, seed: number) {
  const g0 = P.geos.length;
  containerParts(P, x0, x1, z0, z1, y0, y1, col, seed);
  // weathering gradient: grimy, rust-browned lower third, slightly sun-bleached top edge
  for (let gi = g0; gi < P.geos.length; gi++) {
    const g = P.geos[gi], p = g.attributes.position as THREE.BufferAttribute, c = g.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const t = Math.max(0, Math.min(1, (p.getY(i) - y0) / (y1 - y0)));
      const k = 0.6 + 0.4 * Math.min(1, t / 0.6), top = 1;
      c.setXYZ(i, c.getX(i) * k * top * (t < 0.4 ? 1.04 : 1), c.getY(i) * k * top * (t < 0.4 ? 0.93 : 1), c.getZ(i) * k * top * (t < 0.4 ? 0.82 : 1));
    }
  }
}
function containerParts(P: Parts, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, col: number, seed: number) {
  const alongX = x1 - x0 > z1 - z0;
  const e = 0.07;
  P.box(x0 + e, x1 - e, y0 + 0.12, y1 - 0.12, z0 + e, z1 - e, col, alongX ? M.corrX : M.corrZ);
  const dark = new THREE.Color(col).multiplyScalar(0.62).getHex();
  // corner posts + rails (exactly on the footprint edges)
  const pt = 0.17;
  for (const x of [x0, x1 - pt]) for (const z of [z0, z1 - pt]) P.box(x, x + pt, y0, y1, z, z + pt, dark, M.metal);
  for (const y of [y0, y1 - 0.14]) {
    P.box(x0, x1, y, y + 0.14, z0, z0 + 0.12, dark, M.metal); P.box(x0, x1, y, y + 0.14, z1 - 0.12, z1, dark, M.metal);
    P.box(x0, x0 + 0.12, y, y + 0.14, z0, z1, dark, M.metal); P.box(x1 - 0.12, x1, y, y + 0.14, z0, z1, dark, M.metal);
  }
  // roof panel
  P.box(x0 + 0.1, x1 - 0.1, y1 - 0.14, y1 - 0.06, z0 + 0.1, z1 - 0.1, col, alongX ? M.corrZ : M.corrX);
  // doors on one end with locking bars
  const endA = h1(seed) > 0.5;
  const H = y1 - y0 - 0.3;
  if (alongX) {
    const x = endA ? x1 - e : x0 + e, s = endA ? 1 : -1;
    const xa = Math.min(x, x + s * 0.04), xb = Math.max(x, x + s * 0.04);
    P.box(xa, xb, y0 + 0.15, y0 + 0.15 + H, z0 + 0.15, z1 - 0.15, new THREE.Color(col).multiplyScalar(0.9).getHex(), M.plain);
    P.box(xa, xb + 0.0, y0 + 0.15, y0 + 0.15 + H, (z0 + z1) / 2 - 0.02, (z0 + z1) / 2 + 0.02, dark, M.metal);
    for (const f of [0.18, 0.36, 0.64, 0.82]) { const z = z0 + (z1 - z0) * f; P.box(Math.min(x, x + s * 0.07), Math.max(x, x + s * 0.07), y0 + 0.2, y0 + 0.1 + H, z - 0.025, z + 0.025, 0x9aa0a4, M.metal); }
  } else {
    const z = endA ? z1 - e : z0 + e, s = endA ? 1 : -1;
    const za = Math.min(z, z + s * 0.04), zb = Math.max(z, z + s * 0.04);
    P.box(x0 + 0.15, x1 - 0.15, y0 + 0.15, y0 + 0.15 + H, za, zb, new THREE.Color(col).multiplyScalar(0.9).getHex(), M.plain);
    P.box((x0 + x1) / 2 - 0.02, (x0 + x1) / 2 + 0.02, y0 + 0.15, y0 + 0.15 + H, za, zb, dark, M.metal);
    for (const f of [0.18, 0.36, 0.64, 0.82]) { const x = x0 + (x1 - x0) * f; P.box(x - 0.025, x + 0.025, y0 + 0.2, y0 + 0.1 + H, Math.min(z, z + s * 0.07), Math.max(z, z + s * 0.07), 0x9aa0a4, M.metal); }
  }
  // ISO corner castings (lighter, worn), vent slots near the top corners, a hazard placard
  const cast = new THREE.Color(col).multiplyScalar(0.45).lerp(new THREE.Color(0x6a6a66), 0.5).getHex();
  for (const x of [x0 - 0.01, x1 - 0.17]) for (const z of [z0 - 0.01, z1 - 0.17]) for (const y of [y0, y1 - 0.15]) P.box(x, x + 0.18, y, y + 0.15, z, z + 0.18, cast, M.metal);
  if (alongX) { for (const x of [x0 + 0.5, x1 - 0.9]) for (const z of [z0 - 0.01, z1 - 0.02]) P.box(x, x + 0.4, y1 - 0.45, y1 - 0.3, z, z + 0.03, dark, M.metal); }
  else { for (const z of [z0 + 0.5, z1 - 0.9]) for (const x of [x0 - 0.01, x1 - 0.02]) P.box(x, x + 0.03, y1 - 0.45, y1 - 0.3, z, z + 0.4, dark, M.metal); }
  if (h1(seed * 9.3) < 0.5) { if (alongX) P.box(x1 - 1.4, x1 - 1.0, y0 + 0.6, y0 + 1.0, z1 - 0.06, z1 - 0.03, 0xe8a030, M.paint); else P.box(x1 - 0.06, x1 - 0.03, y0 + 0.6, y0 + 1.0, z1 - 1.4, z1 - 1.0, 0xe8a030, M.paint); }
  // company logo panel on the long sides
  const lc = [0xf2efe6, 0x2a2b2d, 0xe0a52a][Math.floor(h1(seed * 3) * 3)];
  if (alongX) { const cx = (x0 + x1) / 2; P.box(cx - 1.0, cx + 1.0, y0 + 1.0, y0 + 1.6, z0 + 0.04, z0 + 0.07, lc, M.paint); P.box(cx - 1.0, cx + 1.0, y0 + 1.0, y0 + 1.6, z1 - 0.07, z1 - 0.04, lc, M.paint); }
  else { const cz = (z0 + z1) / 2; P.box(x0 + 0.04, x0 + 0.07, y0 + 1.0, y0 + 1.6, cz - 1.0, cz + 1.0, lc, M.paint); P.box(x1 - 0.07, x1 - 0.04, y0 + 1.0, y0 + 1.6, cz - 1.0, cz + 1.0, lc, M.paint); }
}

function crateBox(P: Parts, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, seed: number) {
  const plank = [0xa27a4c, 0x94703f, 0xb08654][Math.floor(h1(seed) * 3)];
  const frame = new THREE.Color(plank).multiplyScalar(0.7).getHex();
  const e = 0.06;
  P.box(x0 + e, x1 - e, y0 + e, y1 - e, z0 + e, z1 - e, plank, M.vplanks);
  const t = 0.09;
  // 12 frame edges
  for (const y of [y0, y1 - t]) { P.box(x0, x1, y, y + t, z0, z0 + t, frame, M.planks); P.box(x0, x1, y, y + t, z1 - t, z1, frame, M.planks); P.box(x0, x0 + t, y, y + t, z0, z1, frame, M.planks); P.box(x1 - t, x1, y, y + t, z0, z1, frame, M.planks); }
  for (const x of [x0, x1 - t]) for (const z of [z0, z1 - t]) P.box(x, x + t, y0, y1, z, z + t, frame, M.planks);
  // diagonal braces on the 4 sides
  const d = 0.035;
  P.beam(x0 + t, y0 + t, z0 + d, x1 - t, y1 - t, z0 + d, 0.08, frame, M.planks, 0.05);
  P.beam(x0 + t, y0 + t, z1 - d, x1 - t, y1 - t, z1 - d, 0.08, frame, M.planks, 0.05);
  P.beam(x0 + d, y0 + t, z0 + t, x0 + d, y1 - t, z1 - t, 0.05, frame, M.planks, 0.08);
  P.beam(x1 - d, y0 + t, z0 + t, x1 - d, y1 - t, z1 - t, 0.05, frame, M.planks, 0.08);
}

function crates(P: Parts, o: Obstacle) {
  const f = footprint(o);
  const y0 = groundMin(f.x0, f.x1, f.z0, f.z1) - 0.05, top = heightAt(o.x, o.z) + o.h;
  const nx = Math.max(1, Math.round(f.w / 1.2)), nz = Math.max(1, Math.round(f.d / 1.2)), ny = Math.max(1, Math.round((top - y0) / 1.15));
  const sx = f.w / nx, sz = f.d / nz, sy = (top - y0) / ny;
  for (let k = 0; k < ny; k++) for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const ins = k > 0 ? 0.06 : 0.0;
    crateBox(P, f.x0 + i * sx + ins, f.x0 + (i + 1) * sx - ins, y0 + k * sy, y0 + (k + 1) * sy, f.z0 + j * sz + ins, f.z0 + (j + 1) * sz - ins, o.id * 7 + i + j * 3 + k * 11);
  }
}

function wall(P: Parts, o: Obstacle) {
  const f = footprint(o);
  const y0 = groundMin(f.x0, f.x1, f.z0, f.z1) - 0.4, base = heightAt(o.x, o.z), top = base + o.h;
  const alongX = f.w > f.d;
  if (o.color !== undefined) {
    // dry stone wall with cap stones
    P.box(f.x0, f.x1, y0, top - 0.14, f.z0, f.z1, o.color, M.stone);
    const L = alongX ? f.w : f.d, n = Math.max(1, Math.round(L / 0.55));
    for (let i = 0; i < n; i++) {
      const a = i / n, b = (i + 1) / n, hh = 0.1 + h1(o.id * 13 + i) * 0.06;
      const c = new THREE.Color(o.color).multiplyScalar(0.85 + h1(i + o.id) * 0.25).getHex();
      if (alongX) P.box(f.x0 + f.w * a + 0.02, f.x0 + f.w * b - 0.02, top - 0.14, top - 0.14 + hh + 0.04, f.z0, f.z1, c, M.stone);
      else P.box(f.x0, f.x1, top - 0.14, top - 0.14 + hh + 0.04, f.z0 + f.d * a + 0.02, f.z0 + f.d * b - 0.02, c, M.stone);
    }
  } else {
    // precast concrete perimeter wall with posts and barbed wire
    P.box(f.x0, f.x1, y0, top, f.z0, f.z1, 0xb9b3a5, M.concrete);
    const L = alongX ? f.w : f.d, n = Math.max(1, Math.round(L / 3));
    for (let i = 0; i <= n; i++) {
      const a = i / n;
      if (alongX) { const x = Math.min(f.x1 - 0.15, Math.max(f.x0, f.x0 + f.w * a - 0.15)); P.box(x, x + 0.3, y0, top + 0.12, f.z0, f.z1, 0x9e988b, M.concrete); P.box(x + 0.12, x + 0.18, top, top + 0.55, (f.z0 + f.z1) / 2 - 0.03, (f.z0 + f.z1) / 2 + 0.03, 0x45484a, M.metal); }
      else { const z = Math.min(f.z1 - 0.15, Math.max(f.z0, f.z0 + f.d * a - 0.15)); P.box(f.x0, f.x1, y0, top + 0.12, z, z + 0.3, 0x9e988b, M.concrete); P.box((f.x0 + f.x1) / 2 - 0.03, (f.x0 + f.x1) / 2 + 0.03, top, top + 0.55, z + 0.12, z + 0.18, 0x45484a, M.metal); }
    }
    // olive stripe + wire coil
    if (alongX) { P.box(f.x0, f.x1, base + 0.3, base + 0.55, f.z0 - 0.01, f.z1 + 0.01, 0x6b7350, M.paint); }
    else { P.box(f.x0 - 0.01, f.x1 + 0.01, base + 0.3, base + 0.55, f.z0, f.z1, 0x6b7350, M.paint); }
    const steps = Math.round(L / 0.35);
    for (let i = 0; i < steps; i++) {
      const a0 = i / steps, a1 = (i + 1) / steps, ph0 = i * 1.9, ph1 = (i + 1) * 1.9;
      const c = alongX ? (f.z0 + f.z1) / 2 : (f.x0 + f.x1) / 2;
      const pa = [alongX ? f.x0 + f.w * a0 : c + Math.cos(ph0) * 0.2, top + 0.4 + Math.sin(ph0) * 0.2, alongX ? c + Math.cos(ph0) * 0.2 : f.z0 + f.d * a0];
      const pb = [alongX ? f.x0 + f.w * a1 : c + Math.cos(ph1) * 0.2, top + 0.4 + Math.sin(ph1) * 0.2, alongX ? c + Math.cos(ph1) * 0.2 : f.z0 + f.d * a1];
      P.beam(pa[0], pa[1], pa[2], pb[0], pb[1], pb[2], 0.025, 0x7a7d80, M.metal);
    }
  }
}

function fence(P: Parts, o: Obstacle) {
  const f = footprint(o);
  const alongX = f.w > f.d, L = alongX ? f.w : f.d, n = Math.max(1, Math.round(L / 2.4));
  const c = alongX ? (f.z0 + f.z1) / 2 : (f.x0 + f.x1) / 2;
  const wood = 0x8b6a45, grey = 0x9b8e78;
  for (let i = 0; i <= n; i++) {
    const a = (alongX ? f.x0 : f.z0) + (L * i) / n;
    const x = alongX ? Math.min(f.x1 - 0.07, Math.max(f.x0 + 0.07, a)) : c, z = alongX ? c : Math.min(f.z1 - 0.07, Math.max(f.z0 + 0.07, a));
    const g = heightAt(x, z);
    P.box(x - 0.07, x + 0.07, g - 0.3, g + o.h + 0.05 + h1(i) * 0.05, z - 0.07, z + 0.07, grey, M.bark);
  }
  for (const yy of [0.4, 0.85]) {
    for (let i = 0; i < n; i++) {
      const a0 = (alongX ? f.x0 : f.z0) + (L * i) / n, a1 = (alongX ? f.x0 : f.z0) + (L * (i + 1)) / n;
      const p0 = alongX ? [a0, c] : [c, a0], p1 = alongX ? [a1, c] : [c, a1];
      const g0 = heightAt(p0[0], p0[1]) + yy, g1 = heightAt(p1[0], p1[1]) + yy + (h1(i * 3 + yy) - 0.5) * 0.06;
      const off = alongX ? [0, 0.1] : [0.1, 0];
      P.beam(p0[0] + off[0], g0, p0[1] + off[1], p1[0] + off[0], g1, p1[1] + off[1], 0.1, wood, M.planks, 0.05);
    }
  }
}

function sandbags(P: Parts, o: Obstacle) {
  const f = footprint(o);
  const alongX = f.w > f.d, L = alongX ? f.w : f.d, D = alongX ? f.d : f.w;
  const base = groundMin(f.x0, f.x1, f.z0, f.z1) - 0.05;
  const layers = Math.max(1, Math.round((heightAt(o.x, o.z) + o.h - base) / 0.27));
  const lh = (heightAt(o.x, o.z) + o.h - base) / layers;
  const rows = Math.max(1, Math.round(D / 0.48)), rw = D / rows;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (let k = 0; k < layers; k++) for (let r = 0; r < rows; r++) {
    const n = Math.max(1, Math.round(L / 0.62)), bl = L / n;
    for (let i = 0; i < n + (k % 2); i++) {
      let a = (alongX ? f.x0 : f.z0) + bl * (i + 0.5) - (k % 2 ? bl / 2 : 0);
      const lo = (alongX ? f.x0 : f.z0) + bl * 0.42, hi = (alongX ? f.x1 : f.z1) - bl * 0.42;
      a = Math.max(lo, Math.min(hi, a));
      const c = (alongX ? f.z0 : f.x0) + rw * (r + 0.5);
      q.setFromAxisAngle(up, (alongX ? 0 : Math.PI / 2) + (h1(i * 7 + k + r) - 0.5) * 0.12);
      s.set(bl / 0.64 * 0.5, lh / 0.3 * 0.5 * 1.08, rw / 0.46 * 0.5);
      p.set(alongX ? a : c, base + lh * (k + 0.5), alongX ? c : a);
      m.compose(p, q, s.multiplyScalar(2));
      const col = new THREE.Color(0xc2ad80).multiplyScalar(0.85 + h1(i + k * 5 + r * 3) * 0.25).getHex();
      P.add(sandbagGeo, m, col, M.cloth);
    }
  }
}

function hay(P: Parts, o: Obstacle) {
  const f = footprint(o);
  const y0 = groundMin(f.x0, f.x1, f.z0, f.z1) - 0.05, top = heightAt(o.x, o.z) + o.h;
  const mid = (y0 + top) / 2, alongX = f.w > f.d;
  for (const [a, b] of [[y0, mid], [mid, top]] as [number, number][]) {
    const ins = a > y0 ? 0.05 : 0;
    P.box(f.x0 + ins, f.x1 - ins, a, b - 0.02, f.z0 + ins, f.z1 - ins, 0xd2b45a, M.hay);
    for (const t of [0.3, 0.7]) {
      if (alongX) { const x = f.x0 + f.w * t; P.box(x - 0.03, x + 0.03, a - 0.005, b - 0.015, f.z0 + ins - 0.01, f.z1 - ins + 0.01, 0x6b5a3a, M.plain); }
      else { const z = f.z0 + f.d * t; P.box(f.x0 + ins - 0.01, f.x1 - ins + 0.01, a - 0.005, b - 0.015, z - 0.03, z + 0.03, 0x6b5a3a, M.plain); }
    }
  }
  // loose straw at the base
  P.box(f.x0 - 0.15, f.x1 + 0.15, heightAt(o.x, o.z) - 0.02, heightAt(o.x, o.z) + 0.04, f.z0 - 0.15, f.z1 + 0.15, 0xc9aa52, M.hay);
}

function barrels(P: Parts, o: Obstacle) {
  const f = footprint(o);
  const y0 = groundMax(f.x0, f.x1, f.z0, f.z1);
  P.box(f.x0, f.x1, y0 - 0.2, y0 + 0.14, f.z0, f.z1, 0x9b7a4e, M.planks);
  const cols = [0xb03a2e, 0x2e6fa8, 0xd4892a, 0x3f7a4a];
  const r = Math.min(f.w, f.d) / 4 - 0.02;
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    const x = f.x0 + f.w * (0.25 + i * 0.5), z = f.z0 + f.d * (0.25 + j * 0.5), c = cols[(i * 2 + j + o.id) % 4];
    const h = Math.min(1.0, heightAt(o.x, o.z) + o.h - y0 - 0.14);
    P.cyl(x, y0 + 0.14, z, r, r, h, 14, c, M.metal);
    for (const t of [0.25, 0.75]) P.cyl(x, y0 + 0.14 + h * t - 0.03, z, r + 0.015, r + 0.015, 0.06, 14, new THREE.Color(c).multiplyScalar(0.7).getHex(), M.metal);
    P.cyl(x + r * 0.4, y0 + 0.14 + h, z, 0.05, 0.05, 0.03, 8, 0x555555, M.metal);
  }
}

function tank(P: Parts, o: Obstacle) {
  const f = footprint(o);
  const g = groundMin(f.x0, f.x1, f.z0, f.z1) - 0.3, base = heightAt(o.x, o.z), top = base + o.h;
  // bund wall exactly on the footprint
  const t = 0.3, bh = base + 1.0;
  P.box(f.x0, f.x1, g, bh, f.z0, f.z0 + t, CONC, M.concrete); P.box(f.x0, f.x1, g, bh, f.z1 - t, f.z1, CONC, M.concrete);
  P.box(f.x0, f.x0 + t, g, bh, f.z0, f.z1, CONC, M.concrete); P.box(f.x1 - t, f.x1, g, bh, f.z0, f.z1, CONC, M.concrete);
  P.box(f.x0 + t, f.x1 - t, g, base + 0.1, f.z0 + t, f.z1 - t, 0x8f8b82, M.concrete);
  const r = Math.min(f.w, f.d) / 2 - 0.55;
  P.cyl(o.x, base + 0.1, o.z, r, r, o.h - 1.4, 28, 0xdcdad2, M.metal);
  for (let k = 1; k < 4; k++) P.cyl(o.x, base + 0.1 + (o.h - 1.4) * (k / 4) - 0.05, o.z, r + 0.04, r + 0.04, 0.1, 28, 0xb8b6ae, M.metal);
  const dome = new THREE.SphereGeometry(r, 28, 8, 0, Math.PI * 2, 0, Math.PI * 0.22);
  dome.scale(1, 1.6, 1); dome.translate(o.x, base + o.h - 1.3 - r * Math.cos(Math.PI * 0.22) * 1.6, o.z);
  P.add(dome, null, 0xcfcdc5, M.metal); dome.dispose();
  P.box(o.x - 2.0, o.x + 2.0, base + 1.6, base + 2.6, o.z + r - 0.02, o.z + r + 0.02, 0xd4892a, M.paint);
  // ladder + railing
  const lx = o.x - r - 0.08;
  P.box(lx - 0.03, lx, base + 0.1, top - 0.5, o.z - 0.25, o.z - 0.21, 0x6c7176, M.metal); P.box(lx - 0.03, lx, base + 0.1, top - 0.5, o.z + 0.21, o.z + 0.25, 0x6c7176, M.metal);
  for (let y = base + 0.4; y < top - 0.6; y += 0.4) P.box(lx - 0.03, lx, y, y + 0.03, o.z - 0.21, o.z + 0.21, 0x6c7176, M.metal);
  const ring = new THREE.TorusGeometry(r * 0.75, 0.03, 4, 28); ring.rotateX(Math.PI / 2); ring.translate(o.x, top - 0.2, o.z); P.add(ring, null, 0x6c7176, M.metal); ring.dispose();
  // pipes to the ground
  P.hcyl(o.x + r * 0.5, base + 0.5, (o.z + f.z1) / 2 + 0.4, 0.14, 2.4, 10, 'z', 0x7d8386, M.metal);
}

function silo(P: Parts, o: Obstacle) {
  const f = footprint(o);
  const g = groundMin(f.x0, f.x1, f.z0, f.z1) - 0.3, base = heightAt(o.x, o.z) + 0.5, top = heightAt(o.x, o.z) + o.h;
  P.box(f.x0, f.x1, g, base, f.z0, f.z1, CONC, M.concrete);
  const r = Math.min(f.w, f.d) / 2 - 0.12;
  const bodyH = top - base - r * 0.55;
  P.cyl(o.x, base, o.z, r, r, bodyH, 28, 0xc9ccc8, M.corr);
  for (let k = 1; k < 6; k++) P.cyl(o.x, base + (bodyH * k) / 6 - 0.04, o.z, r + 0.03, r + 0.03, 0.08, 28, 0xa9aca8, M.metal);
  P.cyl(o.x, base + bodyH, o.z, 0.35, r + 0.08, r * 0.55, 28, 0x9ea19d, M.metal);
  P.cyl(o.x, top, o.z, 0.3, 0.38, 0.4, 12, 0x8a8d89, M.metal);
  // ladder cage
  const lz = o.z + r + 0.1;
  P.box(o.x - 0.24, o.x - 0.2, base, top - 0.3, lz, lz + 0.04, 0x6c7176, M.metal); P.box(o.x + 0.2, o.x + 0.24, base, top - 0.3, lz, lz + 0.04, 0x6c7176, M.metal);
  for (let y = base + 0.3; y < top - 0.4; y += 0.35) P.box(o.x - 0.2, o.x + 0.2, y, y + 0.03, lz, lz + 0.04, 0x6c7176, M.metal);
}

function crane(P: Parts, o: Obstacle, jibAngle: number) {
  const f = footprint(o);
  const g = groundMin(f.x0, f.x1, f.z0, f.z1) - 0.3, base = heightAt(o.x, o.z);
  P.box(f.x0, f.x1, g, base + 0.5, f.z0, f.z1, CONC, M.concrete);
  const top = base + o.h - 3.5; // mast top; cab/jib above
  const s = Math.min(f.w, f.d) / 2 - 0.12;
  const cs: [number, number][] = [[-s, -s], [s, -s], [s, s], [-s, s]];
  for (const [cx, cz] of cs) P.box(o.x + cx - 0.1, o.x + cx + 0.1, base + 0.5, top, o.z + cz - 0.1, o.z + cz + 0.1, YEL, M.paint);
  const seg = 2.2;
  for (let y = base + 0.5; y < top - 0.1; y += seg) {
    const y1 = Math.min(top, y + seg);
    for (let i = 0; i < 4; i++) {
      const [ax, az] = cs[i], [bx, bz] = cs[(i + 1) % 4];
      P.beam(o.x + ax, y, o.z + az, o.x + bx, y1, o.z + bz, 0.07, YEL, M.paint);
      P.beam(o.x + ax, y1, o.z + az, o.x + bx, y1, o.z + bz, 0.08, YEL, M.paint);
    }
  }
  // slewing platform, cab, apex
  const ca = Math.cos(jibAngle), sa = Math.sin(jibAngle);
  const W = (along: number, side: number, y: number): [number, number, number] => [o.x + ca * along - sa * side, y, o.z + sa * along + ca * side];
  P.cyl(o.x, top, o.z, s + 0.5, s + 0.5, 0.5, 16, 0x4b5257, M.metal);
  const cab = W(0.6, s + 0.9, top + 0.5);
  P.cbox(cab[0], top + 1.3, cab[2], 1.6, 1.6, 1.6, 0xeceae2, M.paint, -jibAngle);
  const cw = W(1.4, s + 0.9, top + 1.3);
  P.cbox(cw[0], top + 1.35, cw[2], 0.06, 1.0, 1.4, C_GLASS, M.glass, -jibAngle);
  const apexY = top + 6.5;
  for (const [cx, cz] of [[-0.6, -0.6], [0.6, -0.6], [0.6, 0.6], [-0.6, 0.6]] as [number, number][]) P.beam(o.x + cx * 1.6, top + 0.5, o.z + cz * 1.6, o.x + cx * 0.3, apexY, o.z + cz * 0.3, 0.12, YEL, M.paint);
  // jib (triangular lattice) and counter jib
  const jl = 15, cl = 6, jy = top + 1.0, jh = 1.4;
  const rails = [[-0.7, 0], [0.7, 0], [0, jh]] as [number, number][];
  for (const [sd, yy] of rails) { const a = W(-cl, sd, jy + yy), b = W(jl, sd * (yy ? 1 : 1), jy + yy * (yy ? 0.6 : 1)); P.beam(a[0], a[1], a[2], b[0], b[1], b[2], 0.12, YEL, M.paint); }
  for (let t = -cl; t < jl; t += 1.6) {
    const t1 = t + 1.6;
    for (const sd of [-0.7, 0.7]) { const a = W(t, sd, jy), b = W(t1, 0, jy + jh * (t1 > 0 ? 1 - 0.4 * (t1 / jl) : 1)); P.beam(a[0], a[1], a[2], b[0], b[1], b[2], 0.06, YEL, M.paint); }
    const a = W(t, -0.7, jy), b = W(t, 0.7, jy); P.beam(a[0], a[1], a[2], b[0], b[1], b[2], 0.06, YEL, M.paint);
  }
  // counterweights
  for (let k = 0; k < 3; k++) { const p = W(-cl + 0.8 + k * 1.0, 0, jy - 0.6); P.cbox(p[0], p[1], p[2], 0.9, 1.4, 1.6, 0x8f8b82, M.concrete, -jibAngle); }
  // tie cables
  const ap: [number, number, number] = [o.x, apexY, o.z];
  for (const d of [jl * 0.55, jl]) { const p = W(d, 0, jy + jh * (1 - 0.4 * (d / jl))); P.beam(ap[0], ap[1], ap[2], p[0], p[1], p[2], 0.04, 0x3a3a3a, M.metal); }
  { const p = W(-cl, 0, jy + jh); P.beam(ap[0], ap[1], ap[2], p[0], p[1], p[2], 0.04, 0x3a3a3a, M.metal); }
  // trolley + hook + hanging load
  const tp = W(jl * 0.62, 0, jy);
  P.cbox(tp[0], jy - 0.15, tp[2], 1.0, 0.3, 1.2, 0x4b5257, M.metal, -jibAngle);
  const hookY = base + 10.5;
  P.box(tp[0] - 0.02, tp[0] + 0.02, hookY + 0.6, jy - 0.3, tp[2] - 0.02, tp[2] + 0.02, 0x2a2a2a, M.metal);
  P.cbox(tp[0], hookY + 0.4, tp[2], 0.5, 0.5, 0.3, YEL, M.paint, -jibAngle);
  // (no hanging load: a container floating mid-air read as a bug — the hook block hangs empty)
  // warning light
  P.cyl(o.x, apexY, o.z, 0.15, 0.15, 0.3, 8, 0xff5a3a, M.lamp);
}
const C_GLASS = 0x34505e;

// ------------------------------------------------------------------ bridges
function bridges(stat: ChunkedParts) {
  for (const b of MAP.bridges) {
    const P = stat.at(b.x, b.z);
    const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2, D = b.deckY;
    if (b.name === 'Central Bridge') {
      // stone arch bridge: side profile with three arches, extruded across the deck width
      const sh = new THREE.Shape();
      sh.moveTo(-b.w / 2, -2.4); sh.lineTo(b.w / 2, -2.4); sh.lineTo(b.w / 2, D); sh.lineTo(-b.w / 2, D); sh.lineTo(-b.w / 2, -2.4);
      for (const c of [-7, 0, 7]) {
        const r = c === 0 ? 2.4 : 2.0, spring = D - 0.65 - r;
        const hole = new THREE.Path();
        hole.moveTo(c - r, -2.2); hole.lineTo(c + r, -2.2); hole.lineTo(c + r, spring);
        hole.absarc(c, spring, r, 0, Math.PI, false);
        hole.lineTo(c - r, -2.2);
        sh.holes.push(hole);
      }
      const g = new THREE.ExtrudeGeometry(sh, { depth: b.d, bevelEnabled: false, curveSegments: 10 });
      g.translate(0, 0, -b.d / 2);
      P.add(g, new THREE.Matrix4().makeTranslation(b.x, 0, b.z), 0xb3a58e, M.stone); g.dispose();
      // arch rings (voussoirs) on both faces
      for (const c of [-7, 0, 7]) {
        const r = c === 0 ? 2.4 : 2.0, spring = D - 0.65 - r;
        for (let i = 0; i <= 8; i++) {
          const a = (i / 8) * Math.PI, x = b.x + c + Math.cos(a) * (r + 0.18), y = spring + Math.sin(a) * (r + 0.18);
          for (const zz of [z0 - 0.04, z1 + 0.04]) P.cbox(x, y, zz, 0.42, 0.42, 0.12, 0x9b8e78, M.stone, 0);
        }
        // cutwaters
        for (const zz of [z0, z1]) { void zz; }
      }
      // deck asphalt + lines
      P.box(x0, x1, D - 0.02, D + 0.05, z0 + 0.5, z1 - 0.5, 0x55565a, M.asphalt);
      P.box(x0, x1, D + 0.05, D + 0.055, b.z - 0.06, b.z + 0.06, 0xd9b04a, M.paint);
      for (const zz of [z0 + 0.8, z1 - 0.8]) P.box(x0, x1, D + 0.05, D + 0.055, zz - 0.06, zz + 0.06, 0xe8e2d0, M.paint);
      // parapets + lamps
      for (const [za, zb] of [[z0, z0 + 0.45], [z1 - 0.45, z1]]) {
        P.box(x0, x1, D, D + 0.8, za, zb, 0xb9ab94, M.stone);
        P.box(x0 - 0.05, x1 + 0.05, D + 0.8, D + 0.95, za - 0.05, zb + 0.05, 0x9b8e78, M.stone);
        for (const xx of [x0 + 0.3, b.x, x1 - 0.3]) lamp(P, xx, D + 0.95, (za + zb) / 2, 3.2);
      }
      // diamond-nosed piers between the arches
      for (const c of [-4.45, 4.45]) for (const zz of [z0 - 0.2, z1 + 0.2]) P.cbox(b.x + c, -0.65, zz, 1.5, 3.1, 1.5, 0xa89a82, M.stone, Math.PI / 4);
    } else if (b.name === 'North Crossing') {
      // steel Pratt truss on concrete piers
      P.box(x0, x1, D - 0.6, D, z0 + 0.2, z1 - 0.2, 0x9c978d, M.concrete);
      P.box(x0, x1, D - 0.02, D + 0.04, z0 + 0.6, z1 - 0.6, 0x55565a, M.asphalt);
      P.box(x0, x1, D + 0.04, D + 0.045, b.z - 0.06, b.z + 0.06, 0xd9b04a, M.paint);
      const rust = 0x8e3b2a, H = 3.4, n = 8;
      for (const zz of [z0 + 0.3, z1 - 0.3]) {
        P.box(x0, x1, D, D + 0.35, zz - 0.18, zz + 0.18, rust, M.metal);
        P.box(x0 + b.w / n, x1 - b.w / n, D + H - 0.3, D + H, zz - 0.18, zz + 0.18, rust, M.metal);
        for (let i = 0; i <= n; i++) {
          const x = x0 + (b.w * i) / n;
          if (i > 0 && i < n) P.box(x - 0.1, x + 0.1, D, D + H, zz - 0.12, zz + 0.12, rust, M.metal);
          if (i < n) {
            const xa = x, xb = x0 + (b.w * (i + 1)) / n;
            if (i === 0) P.beam(xa, D + 0.2, zz, xb, D + H - 0.15, zz, 0.24, rust, M.metal, 0.2);
            else if (i === n - 1) P.beam(xa, D + H - 0.15, zz, xb, D + 0.2, zz, 0.24, rust, M.metal, 0.2);
            else if (i < n / 2) P.beam(xa, D + H - 0.2, zz, xb, D + 0.2, zz, 0.12, rust, M.metal, 0.12);
            else P.beam(xa, D + 0.2, zz, xb, D + H - 0.2, zz, 0.12, rust, M.metal, 0.12);
          }
        }
        // rivet plates at nodes
        for (let i = 1; i < n; i++) { const x = x0 + (b.w * i) / n; P.box(x - 0.25, x + 0.25, D + H - 0.5, D + H - 0.05, zz - 0.2, zz + 0.2, 0x7a3324, M.metal); }
      }
      for (let i = 1; i < n; i++) { const x = x0 + (b.w * i) / n; P.box(x - 0.1, x + 0.1, D + H - 0.25, D + H, z0 + 0.3, z1 - 0.3, rust, M.metal); }
      for (const xx of [b.x - 6, b.x + 6]) { P.box(xx - 0.8, xx + 0.8, -2.4, D - 0.6, z0 + 0.4, z1 - 0.4, CONC, M.concrete); }
    } else {
      // wooden footbridge on pilings
      const n = Math.round(b.w / 0.32);
      for (let i = 0; i < n; i++) {
        const xa = x0 + (b.w * i) / n, xb = x0 + (b.w * (i + 1)) / n - 0.03;
        P.box(xa, xb, D - 0.12, D, z0 + 0.1, z1 - 0.1, new THREE.Color(0x8b6a45).multiplyScalar(0.85 + h1(i) * 0.3).getHex(), M.planks);
      }
      P.box(x0, x1, D - 0.35, D - 0.12, z0 + 0.3, z0 + 0.5, 0x5e4129, M.planks); P.box(x0, x1, D - 0.35, D - 0.12, z1 - 0.5, z1 - 0.3, 0x5e4129, M.planks);
      for (let x = x0 + 0.2; x <= x1; x += 2.4) for (const zz of [z0 + 0.15, z1 - 0.15]) {
        P.box(x - 0.08, x + 0.08, D, D + 1.0, zz - 0.08, zz + 0.08, 0x5e4129, M.bark);
        if (heightAt(x, zz) < 1.5) P.cyl(x, -2.4, zz, 0.16, 0.18, D - 0.2 + 2.4, 8, 0x4f3a28, M.bark);
      }
      for (const zz of [z0 + 0.15, z1 - 0.15]) { P.box(x0, x1, D + 0.95, D + 1.05, zz - 0.07, zz + 0.07, 0x7a5a3a, M.planks); P.box(x0, x1, D + 0.5, D + 0.56, zz - 0.04, zz + 0.04, 0x7a5a3a, M.planks); }
    }
    // abutments down into the banks at both ends
    for (const xe of [x0, x1]) {
      const g = heightAt(xe, b.z);
      if (g < D) P.box(xe - (xe < b.x ? 1.2 : 0), xe + (xe < b.x ? 0 : 1.2), Math.min(g, -1) - 1, D - 0.05, z0, z1, 0xa89a82, M.stone);
    }
  }
}
function flip(p: number[]) { const o: number[] = []; for (let i = 0; i < p.length; i += 9) o.push(p[i], p[i + 1], p[i + 2], p[i + 6], p[i + 7], p[i + 8], p[i + 3], p[i + 4], p[i + 5]); return o; }

export function lamp(P: Parts, x: number, y: number, z: number, h: number) {
  P.cyl(x, y, z, 0.12, 0.16, 0.35, 8, 0x2f3336, M.metal);
  P.cyl(x, y, z, 0.05, 0.07, h, 8, 0x2f3336, M.metal);
  P.cyl(x, y + h, z, 0.18, 0.1, 0.12, 8, 0x2f3336, M.metal);
  P.cyl(x, y + h + 0.12, z, 0.14, 0.14, 0.34, 8, 0xffd48a, M.lamp);
  P.cyl(x, y + h + 0.46, z, 0.02, 0.22, 0.16, 8, 0x2f3336, M.metal);
}

// ------------------------------------------------------------------ docks
interface Pier { x: number; z: number; dx: number; dz: number; len: number; w: number; kind: 'wood' | 'concrete' }
function findShore(x: number, z: number, dx: number, dz: number): { x: number; z: number } {
  for (let s = 0; s < 120; s += 0.5) if (heightAt(x + dx * s, z + dz * s) < 0.3) return { x: x + dx * s, z: z + dz * s };
  return { x, z };
}
export const PIERS: Pier[] = [];
function docks(stat: ChunkedParts) {
  const defs: [number, number, number, number, number, number, 'wood' | 'concrete'][] = [
    [40, 150, 0, 1, 30, 9, 'concrete'],
    [66, 140, 0.55, 0.84, 18, 4, 'wood'],
    [-118, 96, -0.8, 0.6, 18, 3.2, 'wood'],
    [-88, 128, -0.6, 0.8, 16, 3.2, 'wood'],
    [11, 138, -1, 0, 4.5, 2.6, 'wood'],
    [11, 154, -1, 0.1, 4.5, 2.6, 'wood'],
  ];
  for (const [sx, sz, dx0, dz0, len, w, kind] of defs) {
    const l = Math.hypot(dx0, dz0), dx = dx0 / l, dz = dz0 / l;
    const s = findShore(sx, sz, dx, dz);
    const st = { x: s.x - dx * 3, z: s.z - dz * 3 };
    PIERS.push({ x: st.x, z: st.z, dx, dz, len: len + 3, w, kind });
    const P = stat.at(st.x + dx * len / 2, st.z + dz * len / 2);
    const ang = Math.atan2(dx, dz);
    const L = len + 3, deck = kind === 'concrete' ? 1.5 : 1.1;
    const toW = (a: number, c: number): [number, number] => [st.x + dx * a + dz * c, st.z + dz * a - dx * c];
    const box = (a0: number, a1: number, y0: number, y1: number, c0: number, c1: number, col: number, mat: number) => {
      const [cx, cz] = toW((a0 + a1) / 2, (c0 + c1) / 2);
      P.cbox(cx, (y0 + y1) / 2, cz, c1 - c0, y1 - y0, a1 - a0, col, mat, ang);
    };
    if (kind === 'concrete') {
      box(0, L, -2.6, deck, -w / 2, w / 2, 0xa9a49a, M.concrete);
      box(0, L, deck, deck + 0.04, -w / 2 + 0.3, w / 2 - 0.3, 0x9a958b, M.concrete);
      for (let a = 4; a < L; a += 4.5) for (const c of [-w / 2 + 0.35, w / 2 - 0.35]) {
        const [x, z] = toW(a, c);
        P.cyl(x, deck, z, 0.16, 0.2, 0.5, 10, 0x2f3336, M.metal);
        P.cyl(x, deck + 0.5, z, 0.24, 0.24, 0.08, 10, 0x2f3336, M.metal);
      }
      for (let a = 2; a < L; a += 3) for (const c of [-w / 2 - 0.12, w / 2 + 0.12]) box(a - 0.25, a + 0.25, -0.6, deck - 0.1, c - 0.12, c + 0.12, 0x2a2b2d, M.plain); // tyre fenders
      box(0, L, deck, deck + 0.02, -0.08, 0.08, YEL, M.paint);
      // little harbour office kiosk + crates at the head
      box(L - 6, L - 3, deck, deck + 2.6, -w / 2 + 0.6, -w / 2 + 3.4, 0xe9e4d8, M.plaster);
      box(L - 6.2, L - 2.8, deck + 2.6, deck + 2.8, -w / 2 + 0.4, -w / 2 + 3.6, 0x2e6fa8, M.metal);
      const [lx, lz] = toW(L - 1, w / 2 - 0.6); lamp(P, lx, deck, lz, 4);
      const [lx2, lz2] = toW(10, w / 2 - 0.6); lamp(P, lx2, deck, lz2, 4);
    } else {
      const n = Math.round(L / 0.3);
      for (let i = 0; i < n; i++) box((L * i) / n, (L * (i + 1)) / n - 0.03, deck - 0.1, deck, -w / 2, w / 2, new THREE.Color(0x8b6a45).multiplyScalar(0.8 + h1(i * 1.7 + sx) * 0.35).getHex(), M.planks);
      box(0, L, deck - 0.32, deck - 0.1, -w / 2 + 0.15, -w / 2 + 0.35, 0x5e4129, M.planks);
      box(0, L, deck - 0.32, deck - 0.1, w / 2 - 0.35, w / 2 - 0.15, 0x5e4129, M.planks);
      for (let a = 0.4; a <= L; a += 2.2) for (const c of [-w / 2 + 0.1, w / 2 - 0.1]) {
        const [x, z] = toW(a, c);
        const g = heightAt(x, z);
        P.cyl(x, Math.min(g, -0.2) - 2.4, z, 0.13, 0.15, deck + 2.6 + 0.35 - Math.min(g, -0.2) + Math.min(g, -0.2) * 0, 8, 0x4f3a28, M.bark);
      }
      // rope coil + crate at the end
      const [rx, rz] = toW(L - 1.0, w / 4); P.cyl(rx, deck, rz, 0.32, 0.32, 0.12, 12, 0xc9b48a, M.cloth);
      box(L - 2.4, L - 1.6, deck, deck + 0.8, -w / 2 + 0.2, -w / 2 + 1.0, 0xa27a4c, M.vplanks);
    }
  }
}

// ------------------------------------------------------------------ street lamps (cosmetic)
function streetLamps(stat: ChunkedParts) {
  const regions = MAP.regions.filter((r) => ['coastal', 'rivertown', 'harbor', 'industrial', 'military'].includes(r.id));
  for (const road of MAP.roads) {
    if (road.kind !== 'road') continue;
    let acc = 0, side = 1;
    for (let i = 0; i < road.pts.length - 1; i++) {
      const a = road.pts[i], b = road.pts[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z);
      const nx = -(b.z - a.z) / l, nz = (b.x - a.x) / l;
      for (let s = 6; s < l - 6; s += 1) {
        acc += 1;
        if (acc < 18) continue;
        const x = a.x + (b.x - a.x) * (s / l) + nx * (road.width / 2 + 0.7) * side, z = a.z + (b.z - a.z) * (s / l) + nz * (road.width / 2 + 0.7) * side;
        if (!regions.some((r) => Math.hypot(x - r.center.x, z - r.center.z) < r.radius)) continue;
        if (heightAt(x, z) < 0.5) continue;
        if (MAP.buildings.some((bd) => Math.abs(x - bd.x) < bd.w / 2 + 1 && Math.abs(z - bd.z) < bd.d / 2 + 1)) continue;
        if (MAP.obstacles.some((o) => Math.hypot(x - o.x, z - o.z) < Math.max(o.w, o.d) / 2 + 1)) continue;
        acc = 0; side = -side;
        const P = stat.at(x, z);
        lamp(P, x, heightAt(x, z) - 0.1, z, 3.8);
      }
    }
  }
}

// ------------------------------------------------------------------ ground decals (cosmetic, flat)
function decals(stat: ChunkedParts) {
  // helipad in the military compound
  const hx = 92, hz = -86, y = heightAt(hx, hz) + 0.03;
  const P = stat.at(hx, hz);
  const ring = new THREE.RingGeometry(4.2, 4.6, 40); ring.rotateX(-Math.PI / 2); ring.translate(hx, y, hz); P.add(ring, null, 0xe8c64a, M.paint); ring.dispose();
  const disc = new THREE.CircleGeometry(4.2, 40); disc.rotateX(-Math.PI / 2); disc.translate(hx, y - 0.01, hz); P.add(disc, null, 0x6f706a, M.concrete); disc.dispose();
  P.box(hx - 1.4, hx - 0.9, y, y + 0.01, hz - 1.8, hz + 1.8, 0xf2f0ea, M.paint); P.box(hx + 0.9, hx + 1.4, y, y + 0.01, hz - 1.8, hz + 1.8, 0xf2f0ea, M.paint); P.box(hx - 0.9, hx + 0.9, y, y + 0.01, hz - 0.25, hz + 0.25, 0xf2f0ea, M.paint);
  // harbour yard: container bay outlines + yellow walkway + quay bollards along the river edge
  {
    const H = stat.at(22, 128);
    const line = (x0: number, x1: number, z0: number, z1: number, c: number) => { const y = Math.max(heightAt((x0 + x1) / 2, (z0 + z1) / 2), 0) + 0.03; H.box(x0, x1, y, y + 0.012, z0, z1, c, M.paint); };
    const bx0 = 11.5, bx1 = 29.5, bz0 = 124.2, bz1 = 131.8;
    line(bx0, bx1, bz0 - 0.08, bz0 + 0.08, 0xe8e2d0); line(bx0, bx1, bz1 - 0.08, bz1 + 0.08, 0xe8e2d0);
    line(bx0 - 0.08, bx0 + 0.08, bz0, bz1, 0xe8e2d0); line(bx1 - 0.08, bx1 + 0.08, bz0, bz1, 0xe8e2d0);
    for (let x = bx0 + 3.2; x < bx1 - 1; x += 3.2) line(x - 0.05, x + 0.05, bz0, bz0 + 1.2, 0xe8e2d0);
    line(32.0, 33.0, 104, 138, 0xd9b04a); // pedestrian lane
    for (let z = 105; z < 137; z += 3) line(32.1, 32.9, z, z + 1.4, 0x2a2b2d);
    line(10, 50, 140.5, 141.1, 0xd9b04a);
    for (let z = 116; z <= 164; z += 6) {
      let x = 6; for (let k = 0; k < 40 && heightAt(x, z) < 1.2; k++) x += 0.5;
      const y = heightAt(x + 0.6, z);
      if (y < 0.8) continue;
      H.cyl(x + 0.6, y - 0.1, z, 0.16, 0.2, 0.6, 10, 0x2f3336, M.metal);
      H.cyl(x + 0.6, y + 0.5, z, 0.25, 0.25, 0.08, 10, 0x2f3336, M.metal);
    }
  }
  // parking bay lines in the industrial yard
  const Q = stat.at(-84, -76);
  for (let i = 0; i < 6; i++) { const x = -96 + i * 3; Q.box(x - 0.06, x + 0.06, heightAt(x, -74) + 0.03, heightAt(x, -74) + 0.04, -76.5, -71.5, 0xe8e2d0, M.paint); }
}

// ------------------------------------------------------------------ main obstacle pass
// ------------------------------------------------------------------ harbour quay (west waterfront)
/** quay edge samples (edge point on the waterline, outward normal into the water, deck height) — used by kit/dressing.ts */
export const QUAY: { x: number; z: number; nx: number; nz: number; y: number }[] = [];
function quay(stat: ChunkedParts) {
  QUAY.length = 0;
  const deck = 1.78, bottom = -2.2, z0 = 94, z1 = 134.5, step = 1.5;
  const shoreX = (z: number) => { for (let x = 34; x > -12; x -= 0.1) if (heightAt(x, z) < 0.05) return x + 0.05; return NaN; };
  const raw: [number, number][] = [];
  for (let z = z0; z <= z1 + 1e-6; z += step) { const x = shoreX(z); if (!isNaN(x)) raw.push([x, z]); }
  if (raw.length < 3) return;
  const pts = raw.map(([x, z], i) => [(raw[Math.max(0, i - 1)][0] + x * 2 + raw[Math.min(raw.length - 1, i + 1)][0]) / 4, z] as [number, number]);
  const inl = (x: number, z: number) => { let d = 1.5; while (d < 7 && heightAt(x + d, z) < deck - 0.05) d += 0.25; return d + 0.5; };
  const COL = 0xaaa59a, FACE = 0x9a9387, COP = 0xd8d2c4, WET = 0x3c4637, YELLOW = 0xe2b22e, GALV = 0x8d9296;
  let run = 0;
  const marks: { x: number; z: number; kind: 'bollard' | 'ladder'; n: number[] }[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const P = stat.at((ax + bx) / 2, (az + bz) / 2);
    const ia = inl(ax, az), ib = inl(bx, bz);
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz), nx = -dz / L, nz = dx / L;
    const n = nx < 0 ? [nx, nz] : [-nx, -nz];
    QUAY.push({ x: ax, z: az, nx: n[0], nz: n[1], y: deck });
    const q = (p: number[][], col: number, mat: number, want: number[]) => {
      const [A, B, C] = p; const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
      const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
      if (cx * want[0] + cy * want[1] + cz * want[2] >= 0) P.quad(p[0], p[1], p[2], p[3], col, mat); else P.quad(p[0], p[3], p[2], p[1], col, mat);
    };
    const o = (x: number, z: number, d: number): [number, number] => [x + n[0] * d, z + n[1] * d];
    // deck slab + back skirt
    q([[ax, deck, az], [bx, deck, bz], [bx + ib, deck, bz], [ax + ia, deck, az]], COL, M.concrete, [0, 1, 0]);
    q([[ax + ia, deck, az], [bx + ib, deck, bz], [bx + ib, deck - 1.2, bz], [ax + ia, deck - 1.2, az]], COL, M.concrete, [-n[0], 0, -n[1]]);
    // cut-stone sea wall (masonry pattern), proud dark waterline/algae band
    q([[ax, bottom, az], [bx, bottom, bz], [bx, deck, bz], [ax, deck, az]], FACE, M.stone, [n[0], 0, n[1]]);
    { const [a0x, a0z] = o(ax, az, 0.04), [b0x, b0z] = o(bx, bz, 0.04); q([[a0x, -0.6, a0z], [b0x, -0.6, b0z], [b0x, 0.55, b0z], [a0x, 0.55, a0z], ], WET, M.stone, [n[0], 0, n[1]]); }
    // coping: chunky light stones overhanging the face (reads as a hard edge from above), yellow safety line on the deck
    const ang = Math.atan2(dx, dz);
    { const [cx, cz] = o((ax + bx) / 2, (az + bz) / 2, -0.2); P.cbox(cx, deck + 0.09, cz, 0.8, 0.22, L - 0.03, i % 2 ? COP : 0xc9c3b6, M.stone, ang); }
    { const [cx, cz] = o((ax + bx) / 2, (az + bz) / 2, -1.05); P.cbox(cx, deck + 0.012, cz, 0.14, 0.02, L, YELLOW, M.paint, ang); }
    P.cbox(ax + n[0] * 0.01, (deck + bottom) / 2, az, 0.03, deck - bottom, 0.05, 0x6f6a60, M.plain, ang);
    // fixtures along the edge: bollard every 6 m, ladder every 18 m, yellow rail segments in between
    const steps = Math.max(1, Math.round(L / 0.5));
    for (let k = 0; k < steps; k++) {
      const t = (k + 0.5) / steps, x = ax + dx * t, z = az + dz * t;
      run += L / steps;
      const idx = Math.floor(run / 6), prev = Math.floor((run - L / steps) / 6);
      if (idx !== prev) marks.push({ x, z, kind: idx % 3 === 1 ? 'ladder' : 'bollard', n });
    }
  }
  const near = (x: number, z: number) => marks.some((m) => Math.hypot(m.x - x, m.z - z) < 1.4);
  for (const m of marks) {
    const P = stat.at(m.x, m.z);
    if (m.kind === 'bollard') {
      const x = m.x - m.n[0] * 0.5, z = m.z - m.n[1] * 0.5;
      P.cyl(x, deck + 0.14, z, 0.18, 0.21, 0.5, 10, 0x2a2c2e, M.metal); P.cyl(x, deck + 0.64, z, 0.27, 0.2, 0.1, 10, 0x2a2c2e, M.metal); P.cyl(x, deck + 0.74, z, 0.19, 0.27, 0.06, 10, 0x34373a, M.metal); P.cyl(x, deck + 0.32, z, 0.185, 0.185, 0.08, 10, YELLOW, M.paint);
    } else {
      // ladder: stiles hooked over the coping and down the face to below the waterline
      const tx = -m.n[1], tz = m.n[0];
      for (const sd of [-0.28, 0.28]) {
        const x = m.x + tx * sd, z = m.z + tz * sd;
        P.beam(x - m.n[0] * 0.25, deck + 0.95, z - m.n[1] * 0.25, x + m.n[0] * 0.12, deck + 0.95, z + m.n[1] * 0.12, 0.06, YELLOW, M.paint);
        P.beam(x + m.n[0] * 0.12, deck + 0.95, z + m.n[1] * 0.12, x + m.n[0] * 0.12, -0.9, z + m.n[1] * 0.12, 0.06, GALV, M.metal);
        P.beam(x - m.n[0] * 0.25, deck + 0.95, z - m.n[1] * 0.25, x - m.n[0] * 0.25, deck + 0.2, z - m.n[1] * 0.25, 0.06, YELLOW, M.paint);
      }
      for (let y = -0.6; y < deck; y += 0.32) P.beam(m.x + m.n[0] * 0.12 - tx * 0.28, y, m.z + m.n[1] * 0.12 - tz * 0.28, m.x + m.n[0] * 0.12 + tx * 0.28, y, m.z + m.n[1] * 0.12 + tz * 0.28, 0.04, GALV, M.metal);
    }
  }
  // yellow safety-rail segments (posts every 2 m, top + mid rail) where no bollard / ladder is
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const n = QUAY[i], P = stat.at(ax, az);
    const pa = [ax - n.nx * 0.45, az - n.nz * 0.45], pb = [bx - n.nx * 0.45, bz - n.nz * 0.45];
    if (near(pa[0], pa[1]) || near(pb[0], pb[1]) || i % 4 === 3) continue;
    for (const [x, z] of [pa]) P.box(x - 0.04, x + 0.04, deck + 0.18, deck + 1.05, z - 0.04, z + 0.04, YELLOW, M.paint);
    P.beam(pa[0], deck + 1.05, pa[1], pb[0], deck + 1.05, pb[1], 0.06, YELLOW, M.paint);
    P.beam(pa[0], deck + 0.62, pa[1], pb[0], deck + 0.62, pb[1], 0.04, YELLOW, M.paint);
    if (near(bx - n.nx * 0.45 + (bx - ax), bz - n.nz * 0.45 + (bz - az)) || i % 4 === 2) P.box(pb[0] - 0.04, pb[0] + 0.04, deck + 0.18, deck + 1.05, pb[1] - 0.04, pb[1] + 0.04, YELLOW, M.paint);
  }
  { const [x, z] = pts[pts.length - 1]; QUAY.push({ x, z, nx: QUAY[QUAY.length - 1].nx, nz: QUAY[QUAY.length - 1].nz, y: deck }); }
}

export function buildProps(stat: ChunkedParts) {
  const stacked = new Set<number>();
  for (const o of MAP.obstacles) {
    if (o.r > 0) continue; // circles (rocks, trees) are instanced elsewhere
    const P = stat.at(o.x, o.z);
    const f = footprint(o);
    const p0 = P.geos.length;
    switch (o.kind) {
      case 'container': {
        const g = groundMin(f.x0, f.x1, f.z0, f.z1) - 0.05;
        const ground = heightAt(o.x, o.z);
        if (o.variant === 1) container(P, f.x0, f.x1, f.z0, f.z1, ground + 2.6 + 0.01, ground + o.h, o.color ?? 0x8a8f94, o.id);
        else container(P, f.x0, f.x1, f.z0, f.z1, g, ground + o.h, o.color ?? 0x8a8f94, o.id);
        stacked.add(o.id);
        break;
      }
      case 'crates': crates(P, o); break;
      case 'wall': wall(P, o); break;
      case 'fence': fence(P, o); break;
      case 'sandbags': sandbags(P, o); break;
      case 'hay': hay(P, o); break;
      case 'barrel': barrels(P, o); break;
      case 'tank': tank(P, o); break;
      case 'silo': silo(P, o); break;
      case 'crane': crane(P, o, o.x > 40 ? 0.12 : Math.PI); break; // jibs point over the east container stacks / west water, not across the yard // jibs swing over the quay / yard
    }
    if (o.kind !== 'crane' && !(o.kind === 'container' && o.variant === 1)) groundAO(P.geos.slice(p0), heightAt(o.x, o.z), Math.min(2.2, o.h), 0.3);
  }
  bridges(stat);
  docks(stat);
  quay(stat);
  streetLamps(stat);
  decals(stat);
}

// ------------------------------------------------------------------ instanced rocks
export function buildRocks(parent: THREE.Object3D, mat: THREE.Material, shadows: boolean): THREE.InstancedMesh[] {
  const rocks = MAP.obstacles.filter((o) => o.kind === 'rock');
  const variants: THREE.BufferGeometry[] = [];
  // faceted, cleaved stone (flat facets + sharp edges); the shader adds triplanar strata + moss
  for (let v = 0; v < 4; v++) variants.push(facetedRock(v * 5.7 + 1.3, [0, 0, 1, 3][v]));
  const out: THREE.InstancedMesh[] = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), pv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  // small decorative pebbles around big rocks + standalone scree (non-blocking, < 0.35 m)
  const pebbles: { x: number; z: number; r: number; v: number }[] = [];
  for (const o of rocks) for (let k = 0; k < 3; k++) {
    const a = h1(o.id * 3 + k) * Math.PI * 2, d = o.r + 0.4 + h1(o.id + k * 7) * 1.2;
    pebbles.push({ x: o.x + Math.cos(a) * d, z: o.z + Math.sin(a) * d, r: 0.15 + h1(o.id * 5 + k) * 0.2, v: k % 4 });
  }
  // shoreline rocks: placed only where their whole footprint is water (never on walkable ground)
  const shore: { x: number; z: number; r: number; y: number; hs: number; v: number }[] = [];
  const avoid = [{ x: 25, z: 170, r: 38 }, { x: -100, z: 125, r: 22 }, { x: 4, z: 175, r: 16 }, { x: 4, z: -170, r: 14 }];
  const NS = 1600;
  for (let i = 0; i < NS; i++) {
    const th = (i / NS) * Math.PI * 2;
    // boulder density follows the map's cliff mask: heavy scatter under cliffs, sparse on beaches
    const cliff = Math.max(0, Math.min(1, (fbm(Math.cos(th) * 3.1 + 9, Math.sin(th) * 3.1 + 9, 3, 91) + 0.08) / 0.2));
    const patch = cliff * 0.9 + (Math.sin(th * 7 + 1.3) * 0.5 + Math.sin(th * 17 + 0.4) * 0.35) * 0.4;
    if (patch < 0.35) continue;
    let cx = 0, cz = 0, found = false;
    for (let r = 120; r < 230; r += 0.5) { cx = Math.cos(th) * r; cz = Math.sin(th) * r; if (heightAt(cx, cz) < 0.1) { found = true; break; } }
    if (!found || avoid.some((a) => Math.hypot(cx - a.x, cz - a.z) < a.r)) continue;
    if (h1(i * 1.37) > 0.4 + cliff * 0.3) continue;
    // a few small boulders up on the cliff face itself (steep ground, < 0.7 m tall, cosmetic)
    if (cliff > 0.6 && h1(i * 4.7) < 0.45) {
      for (let r2 = 0; r2 < 6; r2 += 0.5) {
        const lx = cx - Math.cos(th) * r2, lz = cz - Math.sin(th) * r2, lh = heightAt(lx, lz);
        if (lh > 0.4 && lh < 2.6 && Math.abs(heightAt(lx + Math.cos(th), lz + Math.sin(th)) - lh) > 0.6) {
          const rr = 0.35 + h1(i * 8.1) * 0.35;
          shore.push({ x: lx, z: lz, r: rr, y: lh - rr * 0.35, hs: rr * 1.1, v: (i + 1) % 4 });
          break;
        }
      }
    }
    const r = 0.7 + h1(i * 2.1) * 1.9 * Math.min(1, patch + 0.3);
    const d = r * 0.9 + 0.8 + h1(i * 3.3) * 3.5;
    const x = cx + Math.cos(th) * d + (h1(i) - 0.5) * 2, z = cz + Math.sin(th) * d + (h1(i * 5) - 0.5) * 2;
    const hc = heightAt(x, z);
    if (hc > -0.15) continue;
    let ok = true;
    for (let k = 0; k < 8 && ok; k++) { const a = (k / 8) * Math.PI * 2; if (heightAt(x + Math.cos(a) * r * 0.8, z + Math.sin(a) * r * 0.8) > 0.12) ok = false; }
    if (!ok) continue;
    shore.push({ x, z, r, y: hc - 0.2, hs: -hc + 0.2 + r * (0.5 + h1(i * 7) * 0.5), v: i % 4 });
  }
  for (let v = 0; v < 4; v++) {
    const list = rocks.filter((o) => (o.variant ?? 0) % 4 === v);
    const peb = pebbles.filter((p) => p.v === v);
    const sh = shore.filter((p) => p.v === v);
    const geo = variants[v];
    const mats: THREE.Matrix4[] = [], cols: THREE.Color[] = [];
    const im = { setMatrixAt: (_: number, mm: THREE.Matrix4) => mats.push(mm.clone()), setColorAt: (_: number, c: THREE.Color) => cols.push(c.clone()) };
    let i = 0;
    for (const o of list) {
      q.setFromAxisAngle(up, h1(o.id) * Math.PI * 2);
      // sink 25-30 % into the ground, measured from the LOWEST ground under the footprint so the
      // downhill side (quarry rim, slopes) never floats
      const hgt = o.h * (1.2 + h1(o.id * 9) * 0.2);
      let gmin = heightAt(o.x, o.z);
      for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; gmin = Math.min(gmin, heightAt(o.x + Math.cos(a) * o.r * 0.85, o.z + Math.sin(a) * o.r * 0.85)); }
      s.set(o.r * 1.12, hgt + (heightAt(o.x, o.z) - gmin), o.r * 1.12);
      pv.set(o.x, gmin - hgt * 0.27, o.z);
      m.compose(pv, q, s); im.setMatrixAt(i, m);
      col.setHex(0x9a9083).multiplyScalar(0.8 + h1(o.id * 2) * 0.35); im.setColorAt(i, col);
      i++;
    }
    for (const p of peb) {
      q.setFromAxisAngle(up, h1(p.x) * 6.28);
      s.set(p.r, p.r * 0.8, p.r); pv.set(p.x, surfaceY(p.x, p.z) - p.r * 0.2, p.z);
      m.compose(pv, q, s); im.setMatrixAt(i, m);
      col.setHex(0x8f877b).multiplyScalar(0.8 + h1(p.z) * 0.3); im.setColorAt(i, col);
      i++;
    }
    for (const p of sh) {
      q.setFromAxisAngle(up, h1(p.x * 3.1 + p.z) * 6.28);
      s.set(p.r, p.hs, p.r * (0.8 + h1(p.z) * 0.4)); pv.set(p.x, p.y, p.z);
      m.compose(pv, q, s); im.setMatrixAt(i, m);
      col.setHex(0x8a8276).multiplyScalar(0.75 + h1(p.x) * 0.35); im.setColorAt(i, col);
      i++;
    }
    out.push(...cellInstances(geo, mat, mats, cols, 80, parent, 'rocks' + v, shadows));
  }
  return out;
}

// ------------------------------------------------------------------ boats (instanced, bobbing)
export interface Boats { update(t: number): void }
export function buildBoats(parent: THREE.Object3D, mat: THREE.Material, shadows: boolean): Boats {
  // hull geometry: lofted hull from cross sections
  const hull = (L: number, W: number, H: number, col: number, deckCol: number, cabin: boolean) => {
    const P = new Parts();
    const secs = 16, ring: [number, number][] = [[-1, 1], [-0.95, 0.3], [-0.6, -0.15], [0, -0.3], [0.6, -0.15], [0.95, 0.3], [1, 1]];
    const pts: number[] = [];
    const sec = (t: number) => { const z = (t - 0.5) * L; const u = Math.max(0, (t - 0.55) / 0.45); const bow = Math.sqrt(Math.max(0, 1 - Math.pow(u, 1.7))); const stern = t < 0.08 ? 0.85 + t * 1.8 : 1; return { z, w: W / 2 * Math.max(0.0, bow) * stern, sheer: H * (1 + Math.max(0, t - 0.6) * 0.6) }; };
    for (let i = 0; i < secs; i++) {
      const a = sec(i / secs), b = sec((i + 1) / secs);
      for (let k = 0; k < ring.length - 1; k++) {
        const p = (s: { z: number; w: number; sheer: number }, r: [number, number]) => [r[0] * s.w, r[1] > 0 ? s.sheer * r[1] : r[1] * H * 1.2, s.z];
        const a0 = p(a, ring[k]), a1 = p(a, ring[k + 1]), b0 = p(b, ring[k]), b1 = p(b, ring[k + 1]);
        pts.push(...a0, ...b0, ...b1, ...a0, ...b1, ...a1);
      }
    }
    // fix winding so the hull faces outward
    const out: number[] = [], inner: number[] = [];
    for (let i = 0; i < pts.length; i += 9) {
      const ax = pts[i], ay = pts[i + 1], az = pts[i + 2], bx = pts[i + 3], by = pts[i + 4], bz = pts[i + 5], cx = pts[i + 6], cy = pts[i + 7], cz = pts[i + 8];
      const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay), ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      const mx = (ax + bx + cx) / 3, my = (ay + by + cy) / 3 - H * 0.3;
      if (nx * mx + ny * my < 0) out.push(ax, ay, az, cx, cy, cz, bx, by, bz); else out.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      inner.push(out[out.length - 9], out[out.length - 8], out[out.length - 7], out[out.length - 3], out[out.length - 2], out[out.length - 1], out[out.length - 6], out[out.length - 5], out[out.length - 4]);
    }
    P.tris(out, col, M.paint);
    P.tris(inner, 0x6b5a48, M.planks); // inside of the hull
    // gunwale rim so the hull reads from above
    for (let i = 0; i < secs; i++) {
      const a = sec(i / secs), b = sec((i + 1) / secs);
      for (const sg of [-1, 1]) P.beam(sg * a.w, a.sheer + 0.04, a.z, sg * b.w, b.sheer + 0.04, b.z, 0.12, 0xf2f0ea, M.paint, 0.08);
    }
    P.box(-W / 2 * 0.92, W / 2 * 0.92, H * 0.75, H * 0.8, -L * 0.45, sec(0.62).z, deckCol, M.planks);
    // tapered fore-deck following the bow lines
    for (let i = 0; i < secs; i++) {
      const t0 = i / secs, t1 = (i + 1) / secs; if (t1 <= 0.62) continue;
      const a = sec(Math.max(0.62, t0)), b = sec(t1), ya = H * 0.8 + (a.sheer - H) * 0.6, yb = H * 0.8 + (b.sheer - H) * 0.6;
      P.quad([-a.w * 0.95, ya, a.z], [-b.w * 0.95, yb, b.z], [b.w * 0.95, yb, b.z], [a.w * 0.95, ya, a.z], deckCol, M.planks);
    }
    P.box(-W / 2 * 0.98, W / 2 * 0.98, H * 0.55, H * 0.68, -L * 0.48, sec(0.62).z, 0xf2f0ea, M.paint);
    if (cabin) {
      P.box(-W * 0.32, W * 0.32, H * 0.8, H * 0.8 + 1.3, -L * 0.15, L * 0.12, 0xf2f0ea, M.paint);
      P.box(-W * 0.33, W * 0.33, H * 0.8 + 0.6, H * 0.8 + 1.05, L * 0.12 - 0.02, L * 0.12 + 0.02, C_GLASS, M.glass);
      P.box(-W * 0.36, W * 0.36, H * 0.8 + 1.3, H * 0.8 + 1.4, -L * 0.18, L * 0.15, col, M.paint);
      P.cyl(0, H * 0.8 + 1.4, -L * 0.05, 0.04, 0.04, 1.6, 6, 0x555555, M.metal);
    }
    return P.merge()!;
  };
  const types = [
    { g: hull(7, 2.4, 0.8, 0xb8352c, 0x9a7448, true), spots: [] as number[][] },
    { g: hull(5.5, 2.0, 0.6, 0x2e6fa8, 0x9a7448, false), spots: [] as number[][] },
    { g: hull(9, 3.0, 1.0, 0xf2f0ea, 0x8b6a45, true), spots: [] as number[][] },
  ];
  // moor boats beside piers
  PIERS.forEach((p, i) => {
    const side = i % 2 ? 1 : -1;
    const off = p.w / 2 + (p.kind === 'concrete' ? 2.2 : 1.6);
    const t = types[i % 3];
    const a = p.len * (p.kind === 'concrete' ? 0.35 : 0.65);
    t.spots.push([p.x + p.dx * a + p.dz * off * side, p.z + p.dz * a - p.dx * off * side, Math.atan2(p.dx, p.dz), i]);
    if (p.kind === 'wood' && p.len > 10) { const t2 = types[(i + 1) % 3]; t2.spots.push([p.x + p.dx * (a - 6) - p.dz * off * side, p.z + p.dz * (a - 6) + p.dx * off * side, Math.atan2(p.dx, p.dz) + 0.1, i + 10]); }
  });
  types[1].spots.push([-128, 150, 0.8, 30], [70, 178, 2.2, 31]);
  types[2].spots.push([-2, 160, 0.1, 32]);
  // cargo ship moored at the concrete pier
  const cp = PIERS.find((p) => p.kind === 'concrete');
  const ships: THREE.InstancedMesh[] = [];
  const all: { im: THREE.InstancedMesh; spots: number[][] }[] = [];
  for (const t of types) {
    const im = new THREE.InstancedMesh(t.g, mat, Math.max(1, t.spots.length));
    im.count = t.spots.length; im.castShadow = shadows; im.receiveShadow = true; im.frustumCulled = false; im.name = 'boats';
    parent.add(im); all.push({ im, spots: t.spots });
  }
  if (cp) {
    const P = new Parts();
    const L = 46, W = 9;
    const sh = hull(L, W, 3.2, 0x2a3a55, 0x7b2a24, false);
    P.add(sh, null, -1 as any, M.paint); sh.dispose();
    // bridge / superstructure at the stern
    P.box(-W * 0.4, W * 0.4, 2.6, 8.5, -L * 0.45, -L * 0.3, 0xf2f0ea, M.paint);
    P.box(-W * 0.42, W * 0.42, 7.4, 8.0, -L * 0.3 - 0.02, -L * 0.3 + 0.02, C_GLASS, M.glass);
    P.box(-W * 0.44, W * 0.44, 8.5, 8.7, -L * 0.455, -L * 0.29, 0xd9d6cc, M.paint);
    P.box(-W * 0.5, W * 0.5, 7.3, 7.45, -L * 0.3, -L * 0.27, 0xf2f0ea, M.paint); // bridge wings
    for (const yy of [4.4, 5.9]) P.box(-W * 0.41, W * 0.41, yy, yy + 0.5, -L * 0.3 - 0.02, -L * 0.3 + 0.02, C_GLASS, M.glass);
    P.cyl(0, 8.8, -L * 0.4, 0.7, 0.8, 3.0, 12, 0xb8352c, M.paint);
    // container stacks
    const cols = [0xb03a2e, 0x2e6fa8, 0x2f8f5b, 0xd4892a, 0x6b4ea0, 0x8a8f94];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) for (let k = 0; k < 1 + ((r + c) % 3); k++) {
      const z = -L * 0.22 + r * 6.4, x = -W * 0.3 + c * 2.7;
      container(P, x - 1.22, x + 1.22, z - 3.0, z + 3.0, 2.6 + k * 2.6, 5.2 + k * 2.6, cols[(r * 3 + c + k) % 6], r * 9 + c + k);
    }
    const g = P.merge()!;
    const ship = new THREE.InstancedMesh(g, mat, 1);
    ship.castShadow = shadows; ship.receiveShadow = true; ship.frustumCulled = false; ship.name = 'ship';
    parent.add(ship); ships.push(ship);
    all.push({ im: ship, spots: [[cp.x + cp.dx * (cp.len * 0.62) + cp.dz * (cp.w / 2 + W / 2 + 1.0), cp.z + cp.dz * (cp.len * 0.62) - cp.dx * (cp.w / 2 + W / 2 + 1.0), Math.atan2(cp.dx, cp.dz), 99]] });
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pv = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
  const update = (t: number) => {
    for (const { im, spots } of all) {
      for (let i = 0; i < spots.length; i++) {
        const [x, z, yaw, seed] = spots[i];
        const big = seed === 99 ? 0.15 : 1;
        e.set(Math.sin(t * 0.9 + seed) * 0.035 * big, yaw, Math.sin(t * 0.7 + seed * 1.7) * 0.05 * big);
        q.setFromEuler(e);
        pv.set(x, (seed === 99 ? -0.4 : 0.05) + Math.sin(t * 1.1 + seed * 2.3) * 0.07 * big, z);
        m.compose(pv, q, s); im.setMatrixAt(i, m);
      }
      im.instanceMatrix.needsUpdate = true;
    }
  };
  update(0);
  for (const { im } of all) im.computeBoundingSphere();
  return { update };
}
