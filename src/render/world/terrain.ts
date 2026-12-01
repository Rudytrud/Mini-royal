// Terrain: chunked height-field mesh built from heightAt(), a baked splat atlas (sand/dirt/rock/
// gravel/cobble/concrete/fields/AO) and a custom MeshStandardMaterial splat shader; plus road
// ribbons (asphalt with edge/centre lines, dirt tracks with ruts) conforming to the terrain.
import * as THREE from 'three';
import { MAP, heightAt, rawHeight, coastRadius, distToRiver, riverHalfAt, polyDist, onBridge } from '../../shared/map';
import { fbm } from '../../shared/rng';
import type { Quality } from '../contracts';
import { sampleNoise, noiseTexture } from './noise';
import { GLSL_COMMON, shared } from './uber';
import { lawnLayout } from './lawn';
import { SUN_DIR } from '../core';

export const EXT = 220;           // terrain half extent (m)
export const SN = EXT * 2 + 1;    // splat texels per side (1 m)

const smooth = (e0: number, e1: number, x: number) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

export interface Plot { x0: number; x1: number; z0: number; z1: number; type: number }
export const PLOTS: Plot[] = [
  { x0: 82, x1: 96, z0: 28, z1: 42, type: 0 },
  { x0: 99, x1: 113, z0: 14, z1: 42, type: 1 },
  { x0: 115.5, x1: 130, z0: 28, z1: 42, type: 2 },
  { x0: 101, x1: 116, z0: -40, z1: -14, type: 2 },
  { x0: 118, x1: 132, z0: -40, z1: -14, type: 1 },
  { x0: 121, x1: 134, z0: -2, z1: 16, type: 0 },
];

/**
 * Woodland trail corridors: A* on a 1 m grid that stays >= ~1.5 m from every tree trunk, so the
 * dirt trails (cosmetic, ~3 m wide) thread the real gaps between the MAP tree colliders.
 */
function woodTrail(ax: number, az: number, bx: number, bz: number): { x: number; z: number }[] {
  const x0 = Math.min(ax, bx) - 24, z0 = Math.min(az, bz) - 24, W = Math.ceil(Math.abs(bx - ax)) + 49, H = Math.ceil(Math.abs(bz - az)) + 49;
  const cost = new Float32Array(W * H).fill(1);
  for (const o of MAP.obstacles) {
    if (o.r <= 0 && o.kind !== 'tree' && o.kind !== 'pine') continue;
    const rad = (o.kind === 'tree' || o.kind === 'pine' ? 0.5 : o.r) + 2.6;
    for (let j = Math.floor(o.z - rad - z0); j <= Math.ceil(o.z + rad - z0); j++) for (let i = Math.floor(o.x - rad - x0); i <= Math.ceil(o.x + rad - x0); i++) {
      if (i < 0 || j < 0 || i >= W || j >= H) continue;
      const d = Math.hypot(x0 + i - o.x, z0 + j - o.z) - (rad - 2.6);
      if (d < 2.6) cost[j * W + i] += d < 1.05 ? 400 : 5 * (2.6 - d) * (2.6 - d);
    }
  }
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (heightAt(x0 + i, z0 + j) < 0.5) cost[j * W + i] += 400;
  const si = Math.round(ax - x0), sj = Math.round(az - z0), ei = Math.round(bx - x0), ej = Math.round(bz - z0);
  const g = new Float32Array(W * H).fill(1e9), from = new Int32Array(W * H).fill(-1), done = new Uint8Array(W * H);
  const open: number[] = [sj * W + si]; g[sj * W + si] = 0;
  const hh = (k: number) => Math.hypot((k % W) - ei, Math.floor(k / W) - ej);
  let guard = 0;
  while (open.length && guard++ < 200000) {
    let bi = 0, bf = 1e18;
    for (let k = 0; k < open.length; k++) { const f = g[open[k]] + hh(open[k]); if (f < bf) { bf = f; bi = k; } }
    const cur = open[bi]; open[bi] = open[open.length - 1]; open.pop();
    if (done[cur]) continue; done[cur] = 1;
    if (cur === ej * W + ei) break;
    const ci = cur % W, cj = Math.floor(cur / W);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ni = ci + di, nj = cj + dj; if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
      const nk = nj * W + ni; if (done[nk]) continue;
      const ng = g[cur] + cost[nk] * (di && dj ? 1.414 : 1);
      if (ng < g[nk]) { g[nk] = ng; from[nk] = cur; open.push(nk); }
    }
  }
  const out: { x: number; z: number }[] = [];
  let k = ej * W + ei;
  if (from[k] < 0) return [{ x: ax, z: az }, { x: bx, z: bz }];
  let n = 0;
  while (k >= 0) { if (n++ % 3 === 0 || k === sj * W + si) out.push({ x: x0 + (k % W), z: z0 + Math.floor(k / W) }); k = from[k]; }
  return out.reverse();
}

/** cosmetic foot trails (dirt) — no gameplay meaning */
export const TRAILS: { x: number; z: number }[][] = [
  woodTrail(-99, -24, -150, -4),
  woodTrail(-99, 12, -146, 40),
  woodTrail(-128, -38, -128, 46),
  woodTrail(-93, 2, -72, 22),
  [{ x: 8, z: -118 }, { x: 4, z: -126 }],
  [{ x: 96, z: 82 }, { x: 104, z: 92 }, { x: 110, z: 98 }],
  [{ x: -60, z: 102 }, { x: -50, z: 118 }],
];

export interface SplatData {
  A: Uint8Array; B: Uint8Array; C: Uint8Array; D: Uint8Array; // RGBA8 each
  /** E (nature masks): r = forest floor / leaf litter, g = mud, b = worn grass, a = tire-track distance (0..4 m) */
  E: Uint8Array;
  /** F (nature masks 2): r = woodland glade, g = foot trail, b = grounding ring (AO skirt under rocks / shrubs / stumps), a = distance inside a field plot (0..8 m) */
  F: Uint8Array;
  texA: THREE.DataTexture; texB: THREE.DataTexture; texC: THREE.DataTexture; texD: THREE.DataTexture; texE: THREE.DataTexture; texF: THREE.DataTexture;
}

type P2 = { x: number; z: number };
/** door centre on the wall and its outward normal */
export function doorFrame(b: { x: number; z: number; w: number; d: number; door: 'n' | 's' | 'e' | 'w' }): [P2, P2] {
  if (b.door === 'n') return [{ x: b.x, z: b.z - b.d / 2 }, { x: 0, z: -1 }];
  if (b.door === 's') return [{ x: b.x, z: b.z + b.d / 2 }, { x: 0, z: 1 }];
  if (b.door === 'w') return [{ x: b.x - b.w / 2, z: b.z }, { x: -1, z: 0 }];
  return [{ x: b.x + b.w / 2, z: b.z }, { x: 1, z: 0 }];
}
function nearestRoadPt(x: number, z: number): P2 & { d: number } {
  let best = { x, z, d: 1e9 };
  for (const r of MAP.roads) for (let i = 0; i < r.pts.length - 1; i++) {
    const a = r.pts[i], b = r.pts[i + 1], dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
    const px = a.x + dx * t, pz = a.z + dz * t, d = Math.hypot(px - x, pz - z) - r.width / 2;
    if (d < best.d) { const k = Math.min(1, (r.width / 2 - 0.5) / Math.max(1e-3, d + r.width / 2)); best = { x: px + (x - px) * (1 - k), z: pz + (z - pz) * (1 - k), d }; }
  }
  return best;
}
/** cosmetic tire tracks (vehicle ruts in grass/dirt) around farms and yards */
let tracksCache: P2[][] | null = null;
export function tireTracks(): P2[][] {
  if (tracksCache) return tracksCache;
  const out: P2[][] = [];
  const bez = (a: P2, c: P2, b: P2, n: number) => { const o: P2[] = []; for (let k = 0; k <= n; k++) { const t = k / n, u = 1 - t; o.push({ x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, z: u * u * a.z + 2 * u * t * c.z + t * t * b.z }); } return o; };
  for (const b of MAP.buildings) {
    if (!(b.region === 'farmland' || b.style === 'barn' || b.style === 'warehouse' || b.style === 'barracks')) continue;
    const [d, n] = doorFrame(b);
    const p0 = { x: d.x + n.x * 1.2, z: d.z + n.z * 1.2 }, p1 = { x: d.x + n.x * 8, z: d.z + n.z * 8 };
    const r = nearestRoadPt(p1.x, p1.z);
    if (r.d > 40 || r.d < 1.5) continue;
    out.push(bez(p0, p1, r, Math.max(6, Math.ceil((Math.hypot(p1.x - p0.x, p1.z - p0.z) + r.d) / 1.5))));
  }
  // tractor lanes between / around the farm plots
  out.push([{ x: 97.5, z: 10 }, { x: 97.6, z: 26 }, { x: 97.4, z: 44 }]);
  out.push([{ x: 80, z: 44.8 }, { x: 106, z: 45 }, { x: 132, z: 44.6 }]);
  out.push([{ x: 117, z: -43 }, { x: 117.1, z: -27 }, { x: 116.9, z: -11 }]);
  out.push([{ x: 99, z: -11.6 }, { x: 117, z: -11.4 }, { x: 134, z: -11.8 }]);
  out.push(bez({ x: 96, z: 4 }, { x: 108, z: 8 }, { x: 119.5, z: 0 }, 14));
  tracksCache = out;
  return out;
}

let treeGrid: { td: Float32Array; fd: Float32Array; fw: Float32Array } | null = null;
/** distance to the nearest tree trunk (m, capped at 12) and smoothed tree density, 1 m grids */
function treeGrids() {
  if (treeGrid) return treeGrid;
  const N = SN, td = new Float32Array(N * N).fill(12), fd = new Float32Array(N * N), fw = new Float32Array(N * N);
  for (const o of MAP.obstacles) {
    if (o.kind !== 'tree' && o.kind !== 'pine') continue;
    const R = 12;
    for (let z = Math.floor(o.z - R); z <= Math.ceil(o.z + R); z++) for (let x = Math.floor(o.x - R); x <= Math.ceil(o.x + R); x++) {
      const i = x + EXT, j = z + EXT; if (i < 0 || j < 0 || i >= N || j >= N) continue;
      const d = Math.hypot(x - o.x, z - o.z); if (d > R) continue;
      const k = j * N + i;
      if (d < td[k]) td[k] = d;
      fd[k] += Math.exp(-(d * d) / 50);
      fw[k] += Math.exp(-(d * d) / 220);
    }
  }
  treeGrid = { td, fd, fw };
  return treeGrid;
}
/** woodland glades: the widest gaps between trunks inside dense tree groups (centre + radius) */
let gladeCache: { x: number; z: number; r: number }[] | null = null;
export function glades(): { x: number; z: number; r: number }[] {
  if (gladeCache) return gladeCache;
  const { td, fw } = treeGrids();
  const c: { x: number; z: number; r: number; s: number }[] = [];
  for (let j = 2; j < SN - 2; j += 2) for (let i = 2; i < SN - 2; i += 2) {
    const k = j * SN + i;
    if (td[k] < 5.5 || fw[k] < 2.2) continue;
    c.push({ x: i - EXT, z: j - EXT, r: td[k], s: td[k] + fw[k] * 0.3 });
  }
  c.sort((a, b) => b.s - a.s);
  const out: { x: number; z: number; r: number }[] = [];
  for (const g of c) { if (out.length >= 7) break; if (out.some((o) => Math.hypot(o.x - g.x, o.z - g.z) < 22)) continue; if (heightAt(g.x, g.z) < 0.8) continue; out.push({ x: g.x, z: g.z, r: g.r }); }
  gladeCache = out;
  return out;
}
const gridAt = (g: Float32Array, x: number, z: number) => { const i = Math.round(x) + EXT, j = Math.round(z) + EXT; return i < 0 || j < 0 || i >= SN || j >= SN ? 0 : g[j * SN + i]; };
/** distance to the nearest tree trunk (m, capped at 12) */
export function treeDistAt(x: number, z: number) { const i = Math.round(x) + EXT, j = Math.round(z) + EXT; return i < 0 || j < 0 || i >= SN || j >= SN ? 12 : treeGrids().td[j * SN + i]; }
/** 0..1 how "in the forest" a point is (smoothed tree density) */
export function forestAt(x: number, z: number) { return smooth(0.9, 2.6, gridAt(treeGrids().fd, x, z)); }

let splatCache: SplatData | null = null;
export function buildSplat(): SplatData {
  if (splatCache) return splatCache;
  const lawn = lawnLayout();
  for (const f of lawn.fields) PLOTS.push(f);
  const N = SN;
  const H = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) H[j * N + i] = heightAt(i - EXT, j - EXT);
  const A = new Uint8Array(N * N * 4), B = new Uint8Array(N * N * 4), C = new Uint8Array(N * N * 4), D = new Uint8Array(N * N * 4);
  const ao = new Float32Array(N * N).fill(1);
  const reg = (id: string) => MAP.regions.find((r) => r.id === id)!;
  const ind = reg('industrial'), harb = reg('harbor'), coast = reg('coastal'), rt = reg('rivertown'), farm = reg('farmland'), wood = reg('woodlands');
  const dirtRoads = MAP.roads.filter((r) => r.kind === 'dirt');
  const townB = MAP.buildings.filter((b) => b.region === 'coastal' || b.region === 'rivertown');
  const mainRoads = MAP.roads.filter((r) => r.kind === 'road');
  const E = new Uint8Array(N * N * 4), F = new Uint8Array(N * N * 4);
  // extra foot trails: each woodland glade gets a trail from the nearest road / track (A* between trunks)
  {
    const wd = MAP.regions.find((r) => r.id === 'woodlands')!;
    for (const g of glades()) {
      if (Math.hypot(g.x - wd.center.x, g.z - wd.center.z) > wd.radius * 1.5) continue;
      let best: { x: number; z: number } | null = null, bd = 1e9;
      for (const tr of TRAILS) for (const p of tr) { const d = Math.hypot(p.x - g.x, p.z - g.z); if (d > 6 && d < bd) { bd = d; best = p; } }
      for (const r of MAP.roads) for (const p of r.pts) { const d = Math.hypot(p.x - g.x, p.z - g.z) * 1.15; if (d < bd) { bd = d; best = p; } }
      if (best && bd < 60) TRAILS.push(woodTrail(best.x, best.z, g.x, g.z));
    }
  }
  const GL = glades();
  const worn = new Float32Array(N * N), mud = new Float32Array(N * N), litter = new Float32Array(N * N);
  const TG = treeGrids();
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = i - EXT, z = j - EXT, k = j * N + i, h = H[k];
    const hx = H[j * N + Math.min(N - 1, i + 1)] - H[j * N + Math.max(0, i - 1)];
    const hz = H[Math.min(N - 1, j + 1) * N + i] - H[Math.max(0, j - 1) * N + i];
    const slope = Math.hypot(hx, hz) / 2;
    const r = Math.hypot(x, z), t = r / coastRadius(Math.atan2(z, x));
    const nA = sampleNoise(x * 0.021, z * 0.021, 1), nB = sampleNoise(x * 0.06, z * 0.06, 0), nC = sampleNoise(x * 0.13, z * 0.13, 3);
    // --- sand (beaches) and wet river banks
    let sand = t > 0.74 ? smooth(1.9 + nB * 0.8, 0.7, h) : 0;
    const dr = distToRiver(x, z);
    const rh = riverHalfAt(x, z);
    let bankGravel = 0;
    // carved natural bank zone (D.r): the terrain shader swaps rock for mud / pebbles / grass here
    const bank = dr < rh + 10 ? 1 - smooth(rh + 5.5, rh + 10, dr + (nC - 0.5) * 2) : 0;
    if (dr < rh + 8) {
      // natural sloped bank: wet mud at the waterline, a pebble band just above it, grass blending in
      const band = smooth(1.5 + nB * 0.6, 0.6, h) * smooth(-1.2, -0.2, h);
      bankGravel = band * (0.55 + 0.45 * smooth(0.3, 0.7, nC));
      sand = Math.max(sand, 0.6 * smooth(0.9, 0.0, h) * (1 - bankGravel));
      // west bank: a brighter sandy beach with pebbles (east bank stays earthy)
      const gx = distToRiver(x + 0.5, z) - distToRiver(x - 0.5, z);
      if (gx < -0.2 && h > -0.6) {
        const beach = smooth(rh + 5, rh + 1.5, dr + (nC - 0.5) * 1.5) * smooth(2.2, 1.0, h);
        sand = Math.max(sand, beach * 0.85);
        bankGravel = Math.max(bankGravel, beach * smooth(0.55, 0.75, nC) * 0.8);
      }
    }
    // --- rock
    let rock = smooth(0.45, 0.85, slope + (nB - 0.5) * 0.25);
    rock = Math.max(rock, smooth(13, 18, h + nA * 4) * smooth(0.35, 0.6, nB + 0.2));
    const dq = Math.hypot(x - 98, z - 92);
    rock = Math.max(rock, smooth(26, 21, dq) * smooth(17, 19.5, dq) * 0.9);
    if (t > 0.86) rock = Math.max(rock, smooth(0.35, 0.7, slope));
    rock *= 1 - bank * 0.92;
    // coastline character (D.g cliff, D.b beach): same cliff mask the map uses for its shoreline
    const th = Math.atan2(z, x);
    const cliffM = smooth(-0.08, 0.12, fbm(Math.cos(th) * 3.1 + 9, Math.sin(th) * 3.1 + 9, 3, 91)) * smooth(0.8, 0.9, t);
    const beachM = (1 - smooth(-0.08, 0.12, fbm(Math.cos(th) * 3.1 + 9, Math.sin(th) * 3.1 + 9, 3, 91))) * smooth(0.78, 0.9, t);
    // --- gravel (quarry floor, river pebble banks)
    const gravel = Math.max(smooth(19.5, 15, dq + (nB - 0.5) * 3), bankGravel);
    // --- dirt (tracks, shoulders, patches, trails)
    let dirt = 0;
    for (const rd of dirtRoads) dirt = Math.max(dirt, smooth(rd.width / 2 + 1.6, rd.width / 2 - 0.4, polyDist(x, z, rd.pts) + (nC - 0.5) * 1.2));
    let dMain = 99, dTrail = 99, dDirtRd = 99;
    for (const rd of mainRoads) { const d = polyDist(x, z, rd.pts) - rd.width / 2; dMain = Math.min(dMain, d); dirt = Math.max(dirt, smooth(1.8, 0.2, d + (nC - 0.5) * 1.0) * 0.75); }
    for (const tr of TRAILS) { const d = polyDist(x, z, tr); dTrail = Math.min(dTrail, d); }
    F[k * 4 + 1] = smooth(2.3, 0.6, dTrail + (nC - 0.5) * 1.1) * 255;
    { // glade: noise-warped soft mask around each glade centre
      let gl = 0;
      for (const g of GL) { const d = Math.hypot(x - g.x, z - g.z) / Math.max(5, g.r + 1.5) + (nB - 0.5) * 0.45 + (nC - 0.5) * 0.25; gl = Math.max(gl, smooth(1.0, 0.45, d)); }
      F[k * 4] = gl * 255;
    }
    for (const rd of dirtRoads) dDirtRd = Math.min(dDirtRd, polyDist(x, z, rd.pts) - rd.width / 2);
    // nature masks: worn verges along roads and trails, puddles on dirt tracks, forest-floor litter
    worn[k] = Math.max(smooth(1.2, 2.0, dMain) * smooth(4.2, 2.4, dMain + (nB - 0.5) * 3.0) * smooth(0.35, 0.75, nC) * 0.6, smooth(3.4, 1.6, dTrail + (nB - 0.5) * 1.5) * 0.65, smooth(2.6, 0.8, dDirtRd + (nC - 0.5) * 1.6) * 0.55);
    mud[k] = smooth(0.4, -0.6, dDirtRd) * smooth(0.62, 0.8, sampleNoise(x * 0.05 + 0.3, z * 0.05, 0)) * 0.95;
    { const fo = smooth(0.9, 2.6, TG.fd[k]), td = TG.td[k];
      // patchy: dense litter right around the trunks, broken drifts between them, grass in the glades
      litter[k] = Math.max(fo * (1 - smooth(1.6, 3.2, td + (nC - 0.5) * 2)) * smooth(0.35, 0.7, nB + (nC - 0.5) * 0.5) * 0.7, (1 - smooth(0.6, 1.8, td + (nC - 0.5))) * (0.2 + fo * 0.3)); }
    // farmyard
    dirt = Math.max(dirt, smooth(12, 7, Math.hypot(x - 96, z - 4) + (nC - 0.5) * 3) * 0.85);
    // --- cobble streets in towns
    let cobble = 0;
    for (const g of [coast, rt]) {
      const d = Math.hypot(x - g.center.x, z - g.center.z);
      if (d > g.radius * 1.1) continue;
      let near = 99;
      for (const b of townB) {
        if (b.region !== g.id) continue;
        const dx = Math.max(b.x - b.w / 2 - x, 0, x - b.x - b.w / 2), dz = Math.max(b.z - b.d / 2 - z, 0, z - b.z - b.d / 2);
        near = Math.min(near, Math.hypot(dx, dz));
      }
      for (const rd of mainRoads) near = Math.min(near, polyDist(x, z, rd.pts) - rd.width / 2 + 1.5);
      cobble = Math.max(cobble, smooth(g.radius * 0.95, g.radius * 0.75, d) * smooth(5.5, 3.0, near + (nC - 0.5) * 2.5));
    }
    cobble *= 1 - smooth(0.62, 0.78, nA) * 0.7; // lawns
    if (t > 0.9) cobble *= 0.0;
    // --- concrete pads
    let conc = 0;
    { const d = Math.hypot(x - ind.center.x, z - ind.center.z); conc = Math.max(conc, smooth(ind.radius * 0.95, ind.radius * 0.75, d + (nB - 0.5) * 5)); }
    if (x > 66 && x < 122 && z > -112 && z < -62) conc = Math.max(conc, 1);
    { const d = Math.hypot(x - harb.center.x, z - harb.center.z); conc = Math.max(conc, smooth(harb.radius * 1.0, harb.radius * 0.8, d + (nB - 0.5) * 5) * smooth(0.6, 1.3, h)); }
    // --- fields
    let field = 0, ftype = 0, fin = 0;
    for (const p of PLOTS) {
      const inside = Math.min(x - p.x0, p.x1 - x, z - p.z0, p.z1 - z);
      const f = p.type === 1 ? smooth(-0.3, 0.6, inside) : smooth(-0.2, 1.1, inside + (nC - 0.5) * 1.6 + (nB - 0.5) * 0.8); // hay / stubble: ragged border
      if (f > field) { field = f; ftype = p.type; fin = inside; }
    }
    F[k * 4 + 3] = Math.max(0, Math.min(1, fin / 8)) * 255;
    // --- grass dryness
    let dry = smooth(0.4, 0.75, nA * 0.7 + nB * 0.4);
    { const d = Math.hypot(x - farm.center.x, z - farm.center.z); dry = Math.min(1, dry + smooth(farm.radius * 1.3, farm.radius * 0.6, d) * 0.3); }
    { const d = Math.hypot(x - wood.center.x, z - wood.center.z); dry *= 1 - smooth(wood.radius * 1.2, wood.radius * 0.5, d) * 0.8; }
    if (h > 10) dry = Math.min(1, dry + 0.25);
    A[k * 4] = sand * 255; A[k * 4 + 1] = dirt * 255; A[k * 4 + 2] = rock * 255; A[k * 4 + 3] = gravel * 255;
    B[k * 4] = Math.max(0, Math.min(1, (h + 4) / 8)) * 255; B[k * 4 + 1] = cobble * 255; B[k * 4 + 2] = conc * 255;
    C[k * 4] = field * 255; C[k * 4 + 1] = (ftype / 2) * 255; C[k * 4 + 2] = Math.max(0, 1 - (dirt + cobble + conc + sand + rock + field + gravel) * 2.5) * 255; // open-grass mask (decor scatter)
    C[k * 4 + 3] = dry * 255;
    D[k * 4] = bank * 255; D[k * 4 + 1] = cliffM * 255; D[k * 4 + 2] = beachM * 255; D[k * 4 + 3] = 255;
  }
  // --- ambient occlusion stamps (contact darkening around buildings, props, trees)
  const stampRect = (x0: number, x1: number, z0: number, z1: number, pad: number, k: number) => {
    for (let z = Math.floor(z0 - pad); z <= Math.ceil(z1 + pad); z++) for (let x = Math.floor(x0 - pad); x <= Math.ceil(x1 + pad); x++) {
      const i = x + EXT, j = z + EXT; if (i < 0 || j < 0 || i >= N || j >= N) continue;
      const dx = Math.max(x0 - x, 0, x - x1), dz = Math.max(z0 - z, 0, z - z1), d = Math.hypot(dx, dz);
      if (d > pad) continue;
      ao[j * N + i] *= 1 - k * (1 - d / pad);
    }
  };
  const stampCirc = (cx: number, cz: number, rad: number, k: number) => {
    for (let z = Math.floor(cz - rad); z <= Math.ceil(cz + rad); z++) for (let x = Math.floor(cx - rad); x <= Math.ceil(cx + rad); x++) {
      const i = x + EXT, j = z + EXT; if (i < 0 || j < 0 || i >= N || j >= N) continue;
      const d = Math.hypot(x - cx, z - cz); if (d > rad) continue;
      ao[j * N + i] *= 1 - k * (1 - d / rad);
    }
  };
  for (const b of MAP.buildings) { stampRect(b.x - b.w / 2, b.x + b.w / 2, b.z - b.d / 2, b.z + b.d / 2, 3.2, 0.42); stampRect(b.x - b.w / 2, b.x + b.w / 2, b.z - b.d / 2, b.z + b.d / 2, 1.0, 0.35); }
  for (const o of MAP.obstacles) {
    if (o.kind === 'tree' || o.kind === 'pine') stampCirc(o.x, o.z, 3.2, 0.35);
    else if (o.r > 0) stampCirc(o.x, o.z, o.r + 1.4, 0.5);
    else { const rot = Math.abs(Math.sin(o.rot)) > 0.5; const w = rot ? o.d : o.w, d = rot ? o.w : o.d; stampRect(o.x - w / 2, o.x + w / 2, o.z - d / 2, o.z + d / 2, o.kind === 'fence' ? 0.6 : 1.6, o.kind === 'fence' ? 0.2 : 0.5); }
  }
  for (const f of lawn.features) {
    if (f.kind === 'rocks') stampCirc(f.x, f.z, 3.6, 0.35);
    else if (f.kind === 'grove') stampCirc(f.x, f.z, 6.5, 0.4);
    else if (f.kind === 'shed') stampRect(f.x - 1.6, f.x + 1.6, f.z - 1.6, f.z + 1.6, 1.6, 0.5);
    else if (f.kind === 'hedge') { const tx = Math.cos(f.rot), tz = Math.sin(f.rot); for (let s2 = -f.len / 2; s2 <= f.len / 2; s2 += 1.5) stampCirc(f.x + tx * s2, f.z + tz * s2, 2.0, 0.3); }
  }
  for (let k = 0; k < N * N; k++) B[k * 4 + 3] = Math.max(0, Math.min(1, ao[k])) * 255;
  // --- nature stamps: worn door aprons, muddy barn yards, gravel aprons around yard buildings
  const stampGroundArr = (cx: number, cz: number, r: number, kk: number) => {
    for (let z = Math.floor(cz - r); z <= Math.ceil(cz + r); z++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const i = x + EXT, j = z + EXT; if (i < 0 || j < 0 || i >= N || j >= N) continue;
      const d = Math.hypot(x - cx, z - cz) / r + (sampleNoise(x * 0.3, z * 0.3, 3) - 0.5) * 0.3; if (d >= 1) continue;
      const kx = (j * N + i) * 4 + 2; F[kx] = Math.max(F[kx], kk * smooth(1, 0.5, d) * 255);
    }
  };
  const stampE = (arr: Float32Array | null, cx: number, cz: number, rx: number, rz: number, kk: number, ch = -1, nz = 0.5) => {
    for (let z = Math.floor(cz - rz - 1); z <= Math.ceil(cz + rz + 1); z++) for (let x = Math.floor(cx - rx - 1); x <= Math.ceil(cx + rx + 1); x++) {
      const i = x + EXT, j = z + EXT; if (i < 0 || j < 0 || i >= N || j >= N) continue;
      const n = sampleNoise(x * 0.11 + 0.5, z * 0.11, 3);
      const d = Math.hypot((x - cx) / rx, (z - cz) / rz) + (n - 0.5) * nz;
      if (d >= 1) continue;
      const v = kk * smooth(1, 0.45, d), kx = j * N + i;
      if (arr) arr[kx] = Math.max(arr[kx], v);
      else A[kx * 4 + ch] = Math.max(A[kx * 4 + ch], v * 255);
    }
  };
  for (const b of MAP.buildings) {
    if (b.style === 'lighthouse' || b.style === 'radar') continue;
    const [d, n] = doorFrame(b);
    const cx = d.x + n.x * 2.2, cz = d.z + n.z * 2.2, along = b.doorW / 2 + 1.6;
    stampE(worn, cx, cz, n.x ? 3.0 : along, n.x ? along : 3.0, 0.9);
    if (b.style === 'barn' || (b.region === 'farmland' && b.style !== 'house')) {
      stampE(mud, d.x + n.x * 2.6, d.z + n.z * 2.6, n.x ? 3.2 : along + 0.6, n.x ? along + 0.6 : 3.2, 0.95, -1, 0.7);
      stampE(null, b.x, b.z, b.w / 2 + 3.5, b.d / 2 + 3.5, 0.75, 3, 0.6);
    } else if ((b.style === 'shed' || b.style === 'warehouse' || b.style === 'barracks') && b.region !== 'industrial' && b.region !== 'harbor') {
      stampE(null, b.x, b.z, b.w / 2 + 3.0, b.d / 2 + 3.0, 0.6, 3, 0.7);
    }
  }
  for (const f of lawn.features) if (f.kind === 'shed') { stampE(worn, f.x, f.z, 3.4, 3.4, 0.8); }
  // grounding rings (F.b) under small solid props / lawn rock clusters, worn grass along fence lines
  for (const o of MAP.obstacles) {
    if (o.kind === 'tree' || o.kind === 'pine') continue;
    const big = Math.max(o.w, o.d, o.r * 2);
    if (o.kind === 'fence' || /fence|rail|gate/.test(String(o.kind))) {
      const rot = Math.abs(Math.sin(o.rot)) > 0.5; const w = rot ? o.d : o.w, d = rot ? o.w : o.d;
      stampE(worn, o.x, o.z, w / 2 + 1.0, d / 2 + 1.0, 0.55, -1, 0.9);
      continue;
    }
    if (big > 4.5) continue;
    stampGroundArr(o.x, o.z, (o.r > 0 ? o.r : big / 2) + 0.45, 0.55 + 0.4 * Math.abs(Math.sin(o.id * 12.9898) * 43758.5453 % 1));
  }
  for (const f of lawn.features) if (f.kind === 'rocks') stampGroundArr(f.x, f.z, 2.2, 0.7);
  // farmyard: trampled mud around the yard centre, puddles
  stampE(mud, 96, 4, 9, 7, 0.75, -1, 0.9);
  // tire tracks: distance field to the track centre lines (bilinear-friendly, ruts drawn in the shader)
  const TK = new Float32Array(N * N).fill(4);
  for (const tr of tireTracks()) for (let s2 = 0; s2 < tr.length - 1; s2++) {
    const a = tr[s2], b = tr[s2 + 1];
    for (let z = Math.floor(Math.min(a.z, b.z) - 4); z <= Math.ceil(Math.max(a.z, b.z) + 4); z++) for (let x = Math.floor(Math.min(a.x, b.x) - 4); x <= Math.ceil(Math.max(a.x, b.x) + 4); x++) {
      const i = x + EXT, j = z + EXT; if (i < 0 || j < 0 || i >= N || j >= N) continue;
      const d = polyDist(x, z, [a, b]); const kx = j * N + i;
      if (d < TK[kx]) TK[kx] = d;
    }
  }
  for (let k = 0; k < N * N; k++) {
    const tk = TK[k];
    worn[k] = Math.max(worn[k], tk < 3 ? smooth(2.4, 1.2, tk) * 0.55 : 0);
    const blk = Math.min(1, (C[k * 4] / 255) + (B[k * 4 + 1] / 255) + (B[k * 4 + 2] / 255)); // fields / cobble / concrete
    E[k * 4] = Math.max(0, Math.min(1, litter[k] * (1 - blk) * (1 - A[k * 4 + 2] / 255))) * 255;
    E[k * 4 + 1] = Math.max(0, Math.min(1, mud[k] * (1 - B[k * 4 + 2] / 255))) * 255;
    E[k * 4 + 2] = Math.max(0, Math.min(1, worn[k] * (1 - blk))) * 255;
    E[k * 4 + 3] = (tk / 4) * 255;
    // open-grass mask (decor scatter) also excludes the new worn / muddy / track ground
    C[k * 4 + 2] = Math.min(C[k * 4 + 2], Math.max(0, 1 - (worn[k] + mud[k]) * 1.6 - (tk < 1.6 ? 1 : 0) - (A[k * 4 + 3] / 255) * 2) * 255);
  }
  // --- macro relief shading (D.a): exaggerated large-scale sun lambert + cavity from a blurred
  // height field, so slopes, ridges and hollows read from the overview camera.
  {
    const blur = (src: Float32Array, r: number) => {
      const tmp = new Float32Array(N * N), out = new Float32Array(N * N);
      for (let j = 0; j < N; j++) { let acc = 0, cnt = 0; for (let i = -r; i < N + r; i++) { if (i + r < N) { acc += src[j * N + i + r]; cnt++; } if (i - r - 1 >= 0) { acc -= src[j * N + i - r - 1]; cnt--; } if (i >= 0 && i < N) tmp[j * N + i] = acc / cnt; } }
      for (let i = 0; i < N; i++) { let acc = 0, cnt = 0; for (let j = -r; j < N + r; j++) { if (j + r < N) { acc += tmp[(j + r) * N + i]; cnt++; } if (j - r - 1 >= 0) { acc -= tmp[(j - r - 1) * N + i]; cnt--; } if (j >= 0 && j < N) out[j * N + i] = acc / cnt; } }
      return out;
    };
    const Hc = new Float32Array(N * N); for (let k = 0; k < N * N; k++) Hc[k] = Math.max(-0.5, H[k]);
    const Hs = blur(Hc, 2), Hb = blur(Hc, 9);
    const L = [-SUN_DIR.x, -SUN_DIR.y, -SUN_DIR.z];
    const flat = L[1];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i;
      const gx = (Hs[j * N + Math.min(N - 1, i + 3)] - Hs[j * N + Math.max(0, i - 3)]) / 6;
      const gz = (Hs[Math.min(N - 1, j + 3) * N + i] - Hs[Math.max(0, j - 3) * N + i]) / 6;
      const ex = 3.4, nx = -gx * ex, nz = -gz * ex, nl = Math.hypot(nx, 1, nz);
      const lam = Math.max(0.42, (nx * L[0] + L[1] + nz * L[2]) / nl / flat);
      const cav = Math.max(0.55, Math.min(1.12, 1 - (Hb[k] - Hs[k]) * 0.09));
      const steep = Math.min(1, Math.hypot(gx, gz) * 1.4);
      let rel = Math.pow(lam, 0.75) * cav * (1 - steep * 0.08);
      if (H[k] < 0.3) rel = 1 + (rel - 1) * Math.max(0, (H[k] + 1.5) / 1.8);
      D[k * 4 + 3] = Math.max(0, Math.min(1, rel / 2)) * 255;
    }
  }
  const mk = (d: Uint8Array) => {
    const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; return t;
  };
  splatCache = { A, B, C, D, E, F, texA: mk(A), texB: mk(B), texC: mk(C), texD: mk(D), texE: mk(E), texF: mk(F) };
  return splatCache;
}

/** bilinear CPU splat lookup, returns channel value 0..1 */
/** render-time grounding stamp (shrubs / bushes placed by vegetation.ts): dark AO skirt + soil ring */
export function stampGround(cx: number, cz: number, r: number, kk = 1) {
  const s = buildSplat(), F = s.F;
  for (let z = Math.floor(cz - r); z <= Math.ceil(cz + r); z++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
    const i = x + EXT, j = z + EXT; if (i < 0 || j < 0 || i >= SN || j >= SN) continue;
    const d = Math.hypot(x - cx, z - cz) / r; if (d >= 1) continue;
    const kx = (j * SN + i) * 4 + 2; F[kx] = Math.max(F[kx], kk * smooth(1, 0.45, d) * 255);
  }
  s.texF.needsUpdate = true;
}
/** foot trail / dirt-path weight (keep decor off) */
export function pathAt(x: number, z: number) { return Math.max(splatAt('A', x, z, 1), splatAt('F', x, z, 1)); }
export function splatAt(tex: 'A' | 'B' | 'C' | 'D' | 'E' | 'F', x: number, z: number, ch: number): number {
  const s = buildSplat(); const d = s[tex];
  const fx = x + EXT, fz = z + EXT;
  const i = Math.max(0, Math.min(SN - 2, Math.floor(fx))), j = Math.max(0, Math.min(SN - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - i)), tz = Math.max(0, Math.min(1, fz - j));
  const g = (a: number, b: number) => d[(b * SN + a) * 4 + ch] / 255;
  const a = g(i, j), b = g(i + 1, j), c = g(i, j + 1), e = g(i + 1, j + 1);
  return a + (b - a) * tx + (c - a) * tz + (a - b - c + e) * tx * tz;
}
/** weight of plain grass at a point (0..1) */
export function grassAt(x: number, z: number): number {
  const s = splatAt('A', x, z, 0) + splatAt('A', x, z, 1) + splatAt('A', x, z, 2) + splatAt('A', x, z, 3) + splatAt('B', x, z, 1) + splatAt('B', x, z, 2) + splatAt('C', x, z, 0);
  return Math.max(0, 1 - s);
}

// palette (sRGB hex, converted to linear by THREE.Color)
export const PAL = {
  grass1: 0x5a8526, grass2: 0x7fa137, dry: 0xa7a04c, dirt: 0x86705a, sand: 0xdcc28e, wetSand: 0x9c8a66,
  rock: 0xa89d8b, rock2: 0x82786a, gravel: 0x958b7c, cobble: 0x9e917e, concrete: 0x8f8b83,
  meadow: 0x93ad48, clover: 0x47712a, moss: 0x6e8a3a, mortar: 0x5f564b,
  stubble: 0xc9ad5a, crop: 0x5f8a2a, wheat: 0xd8b456, mud: 0x5e4a36,
  litter: 0x7c6c42, litter2: 0x5f5a32, trail: 0xb39066, leafOr: 0xa4622e, leafYe: 0xc29a46, worn: 0x9c9152, soil: 0x5a4330,
};

export function terrainMaterial(q: Quality = 'high'): THREE.MeshStandardMaterial {
  const s = buildSplat();
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });
  const u: Record<string, THREE.IUniform> = {
    tA: { value: s.texA }, tB: { value: s.texB }, tC: { value: s.texC }, tD: { value: s.texD }, tE: { value: s.texE }, tF: { value: s.texF }, uNoise: shared.uNoise,
  };
  for (const [k, v] of Object.entries(PAL)) u['c_' + k] = { value: new THREE.Color(v) };
  shared.uNoise.value = noiseTexture().tex;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;\nvWNrm = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWPos; varying vec3 vWNrm;
uniform sampler2D tA, tB, tC, tD, tE, tF, uNoise;
${Object.keys(PAL).map((k) => `uniform vec3 c_${k};`).join('\n')}
${GLSL_COMMON}
float tRough = 0.95; float tBump = 0.0; vec3 tEmis = vec3(0.0);
`)
      .replace('#include <map_fragment>', `
{
  vec2 p = vWPos.xz;
  vec2 suv = (p + ${(EXT + 0.5).toFixed(1)}) / ${SN.toFixed(1)};
  vec4 A = texture2D(tA, suv); vec4 B = texture2D(tB, suv); vec4 C = texture2D(tC, suv); vec4 Dm = texture2D(tD, suv); vec4 E = texture2D(tE, suv); vec4 Fm = texture2D(tF, suv);
  float nF = texture2D(uNoise, p * 0.19).r;
  float nM = texture2D(uNoise, p * 0.014).g;
  float nD = texture2D(uNoise, p * 0.83).a;
  float nX = texture2D(uNoise, p * 2.9).a;
  float cel = texture2D(uNoise, p * 0.31).b;
  float cel2 = texture2D(uNoise, p * 1.3).b;
  float aaF = clamp(1.4 - length(fwidth(p)) * 2.2, 0.0, 1.0);
  float wn = (nF - 0.5) * 0.55 + (nD - 0.5) * 0.3;
  // grass base: two tones + meadow/clover patches + dry patches + fine clumps (mid/high-frequency so
  // no large brown/lime camouflage blotches, on every preset)
  float nP = texture2D(uNoise, p * 0.037 + 0.21).g;
  float nP2 = texture2D(uNoise, p * 0.061 + 0.57).r;
  vec3 g = mix(c_grass1, c_grass2, smoothstep(0.2, 0.8, nM * 0.5 + nP * 0.5 + (nF - 0.5) * 0.35));
  ${q === 'low' ? `g = mix(c_grass1, c_grass2, smoothstep(0.25, 0.75, nM)); // low: smooth two-tone, no mottle` : `g = mix(g, c_meadow, smoothstep(0.6, 0.85, nP2 + (nD - 0.5) * 0.35) * 0.32);
  g = mix(g, c_clover, smoothstep(0.64, 0.82, nP + (nF - 0.5) * 0.3) * (1.0 - smoothstep(0.5, 0.8, nP2)) * 0.5);
  g = mix(g, c_dry, smoothstep(0.62, 0.95, C.a + (nF - 0.5) * 0.4) * 0.26);`}
  // macro colour variation (two very low frequencies, warm-yellow vs cool-blue greens) so the
  // meadows never read as one repeating tile from the overview
  float mac1 = texture2D(uNoise, p * 0.0047 + 0.33).g, mac2 = texture2D(uNoise, p.yx * 0.0093 + 0.71).r;
  g *= mix(vec3(1.07, 1.03, 0.84), vec3(0.86, 1.0, 1.04), smoothstep(0.25, 0.75, mac1)); // large-scale warm/cool hue drift
  g *= 0.9 + 0.2 * smoothstep(0.2, 0.8, mac2);
  g = mix(g, c_dry * 0.95, smoothstep(0.62, 0.85, mac2 * 0.6 + nP * 0.4) * 0.14);
  ${q === 'low' ? '' : `g *= 0.86 + 0.24 * nD * mix(1.0, nX, 0.5 * aaF);
  g *= mix(1.0, 0.86 + 0.22 * smoothstep(0.1, 0.6, cel2), 0.55 * aaF);`}
  // woodland glades: sunnier, lighter meadow floor
  g = mix(g, mix(c_meadow, c_grass2, 0.5) * (0.98 + 0.12 * nF), smoothstep(0.1, 0.8, Fm.r) * 0.45);
  vec3 col = g; float bump = nD * 0.5 + nX * 0.4 * aaF; tRough = 0.93;
  // worn / trampled grass (door aprons, verges, trail and track edges): dry flattened grass with bare
  // earth breaking through in patches
  float worn = smoothstep(0.18, 0.7, E.b + (nF - 0.5) * 0.45 + (nD - 0.5) * 0.25);
  if (worn > 0.001) {
    float bare = smoothstep(0.5, 0.85, E.b * 0.7 + nD * 0.35 + nX * 0.25 * aaF);
    vec3 wc = mix(c_worn * (0.85 + 0.25 * nF), c_dirt * (0.8 + 0.3 * nD), bare * 0.85);
    col = mix(col, wc, worn * 0.8); bump = mix(bump, nX * 0.5 + cel2 * 0.4, worn * bare);
  }
  // forest floor: leaf litter (brown / olive, orange and yellow leaf speckles), moss and grass poking through
  float lit = ${q === 'low' ? '0.0' : 'smoothstep(0.22, 0.68, E.r + (nF - 0.5) * 0.4 + (nD - 0.5) * 0.2)'};
  if (lit > 0.001) {
    float lf = texture2D(uNoise, p * 1.9 + 0.13).b, lf2 = texture2D(uNoise, p * 3.7 + 0.71).b, lm = texture2D(uNoise, p * 0.08 + 0.45).r;
    vec3 lc = mix(c_litter, c_litter2, smoothstep(0.3, 0.75, nD * 0.6 + lm * 0.5));
    lc = mix(lc, c_leafOr, smoothstep(0.78, 0.95, lf) * 0.55 * aaF);
    lc = mix(lc, c_leafYe, smoothstep(0.82, 0.97, lf2) * 0.4 * aaF);
    lc = mix(lc, c_moss * 0.85, smoothstep(0.55, 0.85, lm + (nX - 0.5) * 0.3) * 0.45);
    lc = mix(lc, g * 0.85, smoothstep(0.6, 0.9, nX * 0.6 + nF * 0.5) * 0.4);
    lc *= 0.82 + 0.28 * nF;
    col = mix(col, lc, lit * ${q === 'low' ? '0.3' : '0.92'}); bump = mix(bump, lf * 0.6 + lf2 * 0.3 + nX * 0.3, lit);
  }
  // foot trails: packed earth with leaf litter in the middle, flattened grass feathering out
  float trl = Fm.g;
  if (trl > 0.01) {
    float tv = trl + (nF - 0.5) * 0.22 + (nD - 0.5) * 0.1;
    float core = smoothstep(0.5, 0.5 + ${q === 'low' ? '0.25' : '0.04'} + fwidth(tv) * 1.5, tv); // crisp, slightly irregular edge (soft on low)
    float edge = smoothstep(0.32, 0.5, tv) * (1.0 - core) * 0.6;
    float lf = texture2D(uNoise, p * 1.9 + 0.13).b;
    vec3 tc = c_trail * (0.88 + 0.16 * nD) * mix(1.0, 0.92 + 0.12 * cel2, aaF);
    tc = mix(tc, c_litter * 1.1, smoothstep(0.8, 0.95, lf) * 0.35 * aaF);
    col = mix(col, mix(col, c_worn * (0.9 + 0.2 * nF), 0.75), edge * 0.85);
    col = mix(col, tc, core * 0.92);
    bump = mix(bump, cel2 * 0.5 + nX * 0.3, core);
  }
  // fields
  float fld = smoothstep(0.35, 0.65, C.r);
  if (fld > 0.001) {
    float ft = C.g * 2.0;
    vec3 fc;
    float fin = Fm.a * 8.0;
    // mown swaths (3.2 m) across hay / stubble: alternate cut stubble with fine rows and a raked windrow
    float sw = p.x / 3.2, swI = floor(sw), swF = fract(sw);
    float mown = step(wHash(swI * 3.7 + floor(p.y / 40.0)), 0.5);
    float wind = 1.0 - smoothstep(0.06, 0.16, abs(swF - 0.5));
    float fine = 0.5 + 0.5 * sin(p.x * 11.0 + nF * 2.0);
    if (ft < 0.5) { float row = 0.5 + 0.5 * sin(p.y * 4.2); fc = c_stubble * (0.8 + 0.25 * row) * (0.85 + 0.25 * nD); fc = mix(fc, c_wheat * 0.95, wind * mown * 0.6); bump += row * 0.8 + wind * mown; }
    else if (ft < 1.5) {
      float sr = sin(p.x * 3.4); float row = smoothstep(-0.25, 0.15, sr);
      float rowI = floor((p.x * 3.4 - 1.5708) / 6.2832 + 0.5);
      float gap = step(0.86, wHash(rowI * 7.1 + floor(p.y / 2.5) * 3.3)); // missing plants
      float head = 1.0 - smoothstep(1.1, 1.6, fin);                         // headland strip (row ends)
      row *= (1.0 - head) * (1.0 - gap * 0.7);
      fc = mix(c_mud * (0.8 + 0.3 * nX), c_crop * (0.75 + 0.4 * nD), row);
      fc = mix(fc, mix(c_soil, c_worn, 0.35) * (0.85 + 0.25 * nD), head * 0.85);
      bump += row * 1.2 + (1.0 - row) * nX * 0.6;
    }
    else {
      fc = c_wheat * (0.78 + 0.3 * nD + 0.15 * nX); fc = mix(fc, c_dry, nM * 0.3);
      vec3 cut = c_stubble * (0.85 + 0.15 * fine) * (0.88 + 0.2 * nD);
      cut = mix(cut, c_wheat * 1.02, wind * 0.75);
      fc = mix(fc, cut, max(mown, 1.0 - smoothstep(0.4, 1.8, fin + (nF - 0.5) * 0.8)));
      bump += nX * 1.2 * (1.0 - mown) + (fine * 0.5 + wind) * mown;
    }
    col = mix(col, fc, fld);
  }
  // dirt
  float dirt = smoothstep(0.35, 0.65, A.g + wn * 0.8);
  vec3 dc = c_dirt * (0.78 + 0.3 * nD) * mix(1.0, 0.85 + 0.25 * cel2, aaF);
  dc *= mix(vec3(1.06, 1.0, 0.9), vec3(0.88, 0.9, 0.92), smoothstep(0.3, 0.7, mac1)) * (0.92 + 0.14 * nP2); // macro tone
  dc = mix(dc, c_gravel * (0.8 + 0.3 * cel2), smoothstep(0.7, 0.9, nX * 0.6 + nD * 0.5) * 0.35 * aaF); // stones in the dirt
  col = mix(col, dc, dirt); bump = mix(bump, cel2 * 0.6 + nX * 0.3, dirt);
  // tire tracks: two ruts 1.7 m apart from the baked distance field, broken where grass recovers
  {
    float td = E.a * 4.0;
    if (td < 3.5) {
      float fw = fwidth(td) + 0.04;
      float rut = 1.0 - smoothstep(0.2, 0.2 + fw * 1.5, abs(td - 0.85));
      float lip = (1.0 - smoothstep(0.06, 0.06 + fw * 1.5, abs(abs(td - 0.85) - 0.27))) * 0.5; // pressed-up lip
      float brk = 0.75 + 0.25 * smoothstep(0.2, 0.5, nF);
      col = mix(col, col * 1.12 + vec3(0.02, 0.015, 0.0), lip * (1.0 - fld));
      float mid = (1.0 - smoothstep(0.35, 0.6, td)) * smoothstep(0.45, 0.7, nD + nF * 0.3);
      col = mix(col, mix(col, c_worn * 0.95, 0.5), mid * 0.5 * (1.0 - fld));
      rut *= 1.0 - fld; mid *= 1.0 - fld;
      col = mix(col, c_dirt * (0.55 + 0.2 * nD), rut * brk * 0.85);
      bump = mix(bump, -0.6 + nX * 0.3, rut * brk);
    }
  }
  // mud: dark wet earth (barn yards, farmyard, dirt-track hollows) with glossy puddles
  float mudK = smoothstep(0.28, 0.7, E.g + (nF - 0.5) * 0.5 + (nD - 0.5) * 0.25);
  float pud = 0.0;
  if (mudK > 0.001) {
    vec3 mc = c_mud * (0.72 + 0.32 * nD) * mix(1.0, 0.85 + 0.25 * cel2, aaF);
    col = mix(col, mc, mudK * 0.88); bump = mix(bump, cel2 * 0.5 + nX * 0.5, mudK);
    pud = smoothstep(0.66, 0.74, E.g * 0.55 + texture2D(uNoise, p * 0.11 + 0.4).r * 0.6) * mudK;
    col = mix(col, c_mud * 0.38 + vec3(0.02, 0.03, 0.045), pud * 0.85); bump *= 1.0 - pud;
  }
  // sand / wet sand
  float sand = smoothstep(0.35, 0.65, A.r + wn * 0.6);
  vec3 sc = mix(c_wetSand, c_sand, smoothstep(0.05, 0.6, vWPos.y)) * (0.9 + 0.14 * nD);
  col = mix(col, sc, sand); bump = mix(bump, nX * 0.3 + 0.2 * sin(p.x * 2.0 + p.y * 1.3 + nF * 4.0), sand);
  // gravel
  float grv = smoothstep(0.35, 0.65, A.a + wn * 0.5);
  col = mix(col, c_gravel * (0.86 + 0.16 * cel2 * aaF) * (0.9 + 0.14 * nD) * (0.94 + 0.12 * nF), grv); bump = mix(bump, cel2 * 0.8 * aaF + nD * 0.4, grv);
  {
    // quarry floor: ochre spoil, dark wet hollows and crossing haul-truck tyre tracks (all non-radial)
    vec2 qd = p - vec2(98.0, 92.0);
    float qk = (1.0 - smoothstep(18.0, 22.0, length(qd))) * grv;
    if (qk > 0.01) {
      float sp = smoothstep(0.45, 0.7, texture2D(uNoise, p * 0.045 + 0.2).g + (nF - 0.5) * 0.3);
      col = mix(col, vec3(0.62, 0.45, 0.3) * (0.85 + 0.25 * nD), sp * 0.55 * qk);
      float wet = smoothstep(0.68, 0.82, texture2D(uNoise, p * 0.07 + 0.55).r);
      col = mix(col, col * 0.62, wet * 0.6 * qk);
      vec2 tdir = normalize(vec2(0.62, 0.78));
      float along = dot(qd, tdir), acr = dot(qd, vec2(-tdir.y, tdir.x)) + sin(along * 0.18) * 2.2;
      float tr = (1.0 - smoothstep(0.12, 0.3, abs(abs(acr) - 0.9))) * step(abs(along), 20.0);
      float acr2 = dot(qd, vec2(0.95, -0.3)) - 4.0 + sin(dot(qd, vec2(0.3, 0.95)) * 0.21) * 3.0;
      tr = max(tr, (1.0 - smoothstep(0.12, 0.3, abs(abs(acr2) - 0.9))) * 0.8);
      col = mix(col, col * 0.7, tr * qk * 0.7 * aaF);
    }
  }
  // concrete pads (seams every 4 m)
  float conc = smoothstep(0.4, 0.6, B.b + wn * 0.3);
  if (conc > 0.001) {
    vec2 fp = fract(p / 4.0);
    float seam = smoothstep(0.0, 0.01, fp.x) * smoothstep(0.0, 0.01, fp.y) * smoothstep(1.0, 0.99, fp.x) * smoothstep(1.0, 0.99, fp.y);
    float crack = 1.0 - smoothstep(0.0, 0.035, texture2D(uNoise, p * 0.045).b);
    float slab = wHash(floor(p.x / 4.0) * 17.0 + floor(p.y / 4.0) * 31.0);
    vec3 cc = c_concrete * (0.88 + 0.12 * slab) * (0.86 + 0.16 * nD) * (1.0 - smoothstep(0.55, 0.9, nM) * 0.3) * mix(0.72, 1.0, mix(1.0, seam, aaF));
    cc *= 1.0 - crack * 0.35 * aaF;
    // macro variation: 12 m pour zones in warm/cool tones, weathered darker bands, patch repairs
    float zh = wHash(floor(p.x / 12.0 + 0.5) * 7.3 + floor(p.y / 12.0 + 0.5) * 13.9);
    cc *= mix(vec3(1.05, 1.02, 0.95), vec3(0.9, 0.93, 0.97), zh) * (0.92 + 0.12 * wHash(zh * 91.0));
    cc *= 1.0 - smoothstep(0.5, 0.8, texture2D(uNoise, p * 0.012 + 0.4).g) * 0.16;
    float rep = step(0.86, wHash(floor(p.x / 2.0) * 5.1 + floor(p.y / 2.0) * 3.3)) * (1.0 - smoothstep(0.6, 0.9, texture2D(uNoise, p * 0.11).b));
    cc = mix(cc, c_concrete * 0.72, rep * 0.5 * aaF);
    cc = mix(cc, cc * 0.55, smoothstep(0.78, 0.92, texture2D(uNoise, p * 0.07 + 0.3).r) * 0.6); // oil stains
    col = mix(col, cc, conc); bump = mix(bump, seam * 0.6 + nX * 0.15 - crack * 0.5, conc); tRough = mix(tRough, 0.9, conc);
  }
  // paving: rectangular stone setts in running bond (low contrast, per-stone tone + rare odd
  // stones), a darker curb course along the paved edge, then edge decals: dirt spill, moss in the
  // joints and grass tufts creeping in, plus big soft grime / puddle stains so it never tiles.
  float cobRaw = B.g + wn * 0.45;
  float cob = smoothstep(0.42, 0.6, cobRaw);
  float cobEdge = smoothstep(0.25, 0.42, cobRaw) * (1.0 - cob);
  col = mix(col, c_dirt * (0.8 + 0.25 * nD), cobEdge * 0.75);
  if (cob > 0.001) {
    // sett size + bond direction vary per 9 m block so no single pattern repeats across a town
    vec2 blk = floor(p / 9.0);
    float bk = wHash(blk.x * 5.3 + blk.y * 11.7);
    vec2 pp = bk > 0.5 ? p : p.yx;
    vec2 tp = pp / mix(vec2(0.62, 0.4), vec2(0.78, 0.5), bk);
    float rowI = floor(tp.y);
    tp.x += mod(rowI, 2.0) * 0.5;
    vec2 ti = floor(tp), tf = fract(tp);
    float jx = min(tf.x, 1.0 - tf.x) * 0.7, jy = min(tf.y, 1.0 - tf.y) * 0.45;
    float joint = 1.0 - smoothstep(0.012, 0.03, min(jx, jy));
    float th = wHash(ti.x * 13.1 + ti.y * 71.7);
    float odd = step(0.93, wHash(ti.x * 3.7 + ti.y * 19.3));
    vec3 cc = c_cobble * (0.95 + 0.07 * th + 0.05 * nD) * mix(vec3(1.0), vec3(1.06, 0.99, 0.9), nF * 0.7 + bk * 0.3) * mix(vec3(1.0), vec3(1.03, 0.97, 0.9), smoothstep(0.3, 0.7, texture2D(uNoise, p * 0.03).g));
    cc = mix(cc, cc * vec3(0.86, 0.88, 0.9), odd * 0.7);
    // edge stone course + wear toward the edge
    float edgeK = 1.0 - smoothstep(0.42, 0.52, cobRaw);
    cc = mix(cc, c_cobble * vec3(0.78, 0.76, 0.74) * (0.92 + 0.1 * th), edgeK * 0.75);
    // grime, puddle-dark patches (macro) and moss/grass in the joints near the edge
    cc *= 1.0 - smoothstep(0.55, 0.85, texture2D(uNoise, p * 0.06 + 0.17).r) * 0.14;
    cc *= 1.0 - smoothstep(0.7, 0.9, texture2D(uNoise, p * 0.021 + 0.61).g) * 0.12;
    vec3 jc = mix(c_mortar * (0.85 + 0.25 * nD), c_moss * 0.8, clamp(edgeK * 1.4 + smoothstep(0.55, 0.8, nM) * 0.4, 0.0, 1.0));
    cc = mix(cc, jc, joint * aaF * 0.38);
    float tuft = smoothstep(0.72, 0.9, nX * 0.6 + nD * 0.5) * edgeK;
    cc = mix(cc, c_grass1 * (0.9 + 0.3 * nD), tuft * 0.8);
    col = mix(col, cc, cob); bump = mix(bump, (1.0 - joint) * 0.9 + th * 0.15, cob);
  }
  // rock: splat + steepness from the interpolated mesh normal, so cliff faces are always rock.
  // Triplanar noise (no cell pattern), horizontal strata, crevices, moss on up-facing ledges.
  vec3 tn = normalize(vWNrm);
  // grass lip: noisy, slightly overhanging threshold so cliff tops never show a clean sawtooth seam
  float lipN = (nF - 0.5) * 0.16 + (nD - 0.5) * 0.08;
  float steep = 1.0 - smoothstep(0.56 + lipN, 0.74 + lipN, tn.y);
  steep *= 1.0 - Dm.r * 0.9; // carved river banks are earth + grass, not cliff rock
  float rock = max(smoothstep(0.4, 0.62, A.b + wn * 0.7), steep);
  // river bank: wet mud at the water, a pebbly bar, then grass with exposed-earth streaks
  if (Dm.r > 0.01) {
    float wy = vWPos.y;
    float slopeB = 1.0 - smoothstep(0.7, 0.95, tn.y);
    vec3 earth = mix(c_mud * 1.15, c_dirt * 0.95, smoothstep(-0.2, 1.2, wy)) * (0.85 + 0.25 * nD);
    float bare = (1.0 - sand * 0.85) * Dm.r * clamp(slopeB * (0.6 + 0.7 * smoothstep(0.35, 0.7, nF + (nX - 0.5) * 0.4)) + (1.0 - smoothstep(0.15, 0.9, wy)), 0.0, 1.0);
    col = mix(col, earth, bare * 0.9);
    float peb = Dm.r * smoothstep(-0.1, 0.15, wy) * (1.0 - smoothstep(0.4, 0.9, wy)) * smoothstep(0.35, 0.6, nD + nF * 0.3);
    col = mix(col, c_gravel * (0.75 + 0.45 * cel2), peb * 0.75);
    bump = mix(bump, cel2 * 0.9 + nX * 0.4, max(bare, peb));
  }
  if (rock > 0.001) {
    vec3 an = abs(tn); vec3 bw = an * an * an * an; bw /= (bw.x + bw.y + bw.z);
    vec3 wp3 = vWPos;
    float r1 = texture2D(uNoise, wp3.zy * 0.12).r * bw.x + texture2D(uNoise, wp3.xz * 0.12).r * bw.y + texture2D(uNoise, wp3.xy * 0.12).r * bw.z;
    float r2 = texture2D(uNoise, wp3.zy * 0.55).a * bw.x + texture2D(uNoise, wp3.xz * 0.55).a * bw.y + texture2D(uNoise, wp3.xy * 0.55).a * bw.z;
    float r0 = texture2D(uNoise, wp3.zy * 0.045).g * bw.x + texture2D(uNoise, wp3.xz * 0.045).g * bw.y + texture2D(uNoise, wp3.xy * 0.045).g * bw.z;
    float strata = 0.5 + 0.5 * sin(wp3.y * 4.6 + r1 * 3.0 + r0 * 4.0);
    float inQ = 1.0 - smoothstep(22.0, 26.0, length(p - vec2(98.0, 92.0)));
    strata = mix(0.5, strata, steep);
    float crev = smoothstep(0.86, 0.98, 1.0 - abs(r0 * 2.0 - 1.0)) * steep;
    vec3 rc = mix(c_rock2, c_rock, smoothstep(0.2, 0.8, r0 * 0.55 + r1 * 0.45)) * (0.72 + 0.42 * r1) * (0.9 + 0.14 * r2) * (1.0 - 0.55 * crev);
    // crisp sedimentary courses on steep faces (per-band tone, dark crevice seams between them),
    // so cliffs read as layered stone rather than a smeared texture
    {
      float by = wp3.y * 1.35 + r0 * 0.9 + r1 * 0.25;
      float bi = floor(by), bf = fract(by);
      float bh = wHash(bi * 7.13 + 3.1);
      vec3 bandC = mix(vec3(0.86, 0.82, 0.76), vec3(1.08, 1.0, 0.9), bh) * mix(1.0, 0.82, step(0.78, bh));
      float seam = 1.0 - smoothstep(0.0, 0.09, bf) * smoothstep(1.0, 0.86, bf);
      float vcrack = smoothstep(0.93, 0.995, 1.0 - abs(texture2D(uNoise, vec2(dot(wp3.xz, vec2(0.71, 0.71)) * 0.35, bi * 0.37)).r * 2.0 - 1.0));
      rc *= mix(vec3(1.0), bandC * (1.0 - 0.42 * seam) * (1.0 - 0.45 * vcrack), steep * (1.0 - inQ));
      // darker, cooler base of the cliff (wet / shaded) and a warm sunlit crown
      rc *= mix(1.0, mix(0.7, 1.08, smoothstep(0.0, 4.5, wp3.y)), steep * (1.0 - inQ));
    }
    rc *= mix(vec3(1.0), mix(0.78, 1.08, strata) * mix(vec3(1.0, 0.96, 0.9), vec3(0.95, 0.98, 1.03), step(0.5, fract(wp3.y * 0.37 + r0))), steep);
    rc *= mix(vec3(0.97, 0.98, 1.02), vec3(1.05, 1.0, 0.93), nM);
    if (inQ > 0.01) {
      // quarry cut faces: bold sedimentary bands (cream / ochre / grey / rust), drill marks, pale ledge lips
      float qw = texture2D(uNoise, wp3.xz * 0.06 + 0.3).r * 2.0 - 1.0;
      float bandY = wp3.y * 2.1 + r0 * 1.2 + r1 * 0.35 + qw * 0.9; // noise-warped strata: no perfect rings
      float bi = floor(bandY);
      float bh = wHash(bi * 3.71 + 1.3);
      vec3 bc = bh < 0.3 ? vec3(0.74, 0.66, 0.54) : bh < 0.55 ? vec3(0.72, 0.52, 0.34) : bh < 0.8 ? vec3(0.52, 0.51, 0.5) : vec3(0.58, 0.38, 0.27);
      float bandEdge = smoothstep(0.0, 0.08, fract(bandY)) * smoothstep(1.0, 0.92, fract(bandY));
      vec3 qc = bc * (0.7 + 0.32 * r1) * mix(0.68, 1.0, bandEdge);
      qc *= 1.0 - 0.18 * smoothstep(0.6, 0.9, texture2D(uNoise, vec2(dot(wp3.xz, vec2(0.7, 0.7)) * 1.8, wp3.y * 0.15)).r) * steep; // vertical drill streaks
      float lip = smoothstep(0.55, 0.75, tn.y) * (1.0 - smoothstep(0.85, 0.95, tn.y));
      qc = mix(qc, vec3(0.86, 0.8, 0.7), lip * 0.35);
      rc = mix(rc, qc, inQ * max(steep, lip));
      strata = mix(strata, 0.5, inQ);
    }
    float moss = smoothstep(0.55, 0.8, tn.y) * smoothstep(0.45, 0.7, nM + (r2 - 0.5) * 0.5);
    rc = mix(rc, c_moss * (0.6 + 0.35 * r2), moss * 0.5);
    tEmis = rc * 0.1 * steep * rock; // bounce/sky fill so shadowed cliff faces keep their colour
    col = mix(col, rc, rock); bump = mix(bump, r1 * 1.2 + r2 * 0.8 + strata * 0.6 - crev * 1.2, rock); tRough = mix(tRough, 0.88, rock);
  }
  // shoreline: wet-sand rim (darker, glossy) on beaches, damp dark band elsewhere
  float wetRim = (1.0 - smoothstep(0.1, 0.75 + nF * 0.35, vWPos.y)) * step(-0.6, vWPos.y);
  col = mix(col, col * vec3(0.62, 0.62, 0.64), wetRim * mix(0.5, 1.0, Dm.b));
  col = mix(col, col * 0.85, (1.0 - smoothstep(0.7, 1.0, abs(vWPos.y - 0.85 - (nF - 0.5) * 0.3) * 6.0)) * Dm.b * 0.6); // tide line
  tRough = mix(tRough, 0.35, wetRim * Dm.b);
  col *= mix(0.8, 1.0, smoothstep(-0.1, 0.25, vWPos.y));
  // grounding: small, soft contact shadow under rocks / shrubs / stumps (strength varies per stamp)
  ${q === 'low' ? '' : 'col *= 1.0 - smoothstep(0.3, 0.95, Fm.b + (nF - 0.5) * 0.1) * 0.32;'}
  // waterline: wet sand / dark mud gradient up the bank
  {
    float wy = vWPos.y;
    float wet = (1.0 - smoothstep(0.1, 0.5 + nF * 0.15, wy)) * step(-0.8, wy) * (1.0 - steep * 0.25);
    col = mix(col, col * mix(vec3(0.5, 0.48, 0.46), vec3(0.68, 0.64, 0.6), smoothstep(-0.3, 0.3, wy)), wet * 0.75);
    tRough = mix(tRough, 0.18, wet);
  }
  // macro relief (baked exaggerated sun-facing + cavity) and elevation tint: highlands warmer /
  // brighter, valley floors slightly deeper, so Radar Peak and the cliff ring read from the overview
  col *= mix(1.0, Dm.a * 2.0, ${q === 'low' ? '0.45' : '0.7'} * (1.0 - Dm.r * 0.75));
  col *= mix(vec3(0.96, 0.98, 0.95), vec3(1.1, 1.05, 0.95), smoothstep(3.0, 26.0, vWPos.y));
  // baked contact AO
  col *= mix(${q === 'low' ? '0.92' : '0.4'}, 1.0, B.a);
  tRough = mix(tRough, 0.14, pud);
  diffuseColor.rgb = col;
  tBump = bump;
}
`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = tRough;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = wBumpN(-vViewPosition, normal, tBump * 0.03);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += tEmis;\n{ float rimF = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0); float sl = 1.0 - smoothstep(0.55, 0.97, normalize(vWNrm).y); totalEmissiveRadiance += vec3(1.0, 0.72, 0.45) * rimF * sl * 0.22 * diffuseColor.rgb * 3.0; }');
  };
  mat.customProgramCacheKey = () => 'terrain' + q;
  return mat;
}

/** Chunked terrain mesh. Skips chunks entirely below the sea (water is opaque). */
export function buildTerrain(q: Quality, parent: THREE.Object3D): THREE.Mesh[] {
  const step = q === 'low' ? 2 : 1;
  const chunks = 8, cs = (EXT * 2) / chunks;
  const mat = terrainMaterial(q);
  const out: THREE.Mesh[] = [];
  for (let cz = 0; cz < chunks; cz++) for (let cx = 0; cx < chunks; cx++) {
    const x0 = -EXT + cx * cs, z0 = -EXT + cz * cs;
    const n = Math.round(cs / step) + 1;
    const pos = new Float32Array(n * n * 3), nrm = new Float32Array(n * n * 3);
    let maxH = -99;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = x0 + i * step, z = z0 + j * step, h = heightAt(x, z);
      maxH = Math.max(maxH, h);
      const k = (j * n + i) * 3;
      pos[k] = x; pos[k + 1] = h; pos[k + 2] = z;
      const gx = heightAt(x + 1, z) - heightAt(x - 1, z), gz = heightAt(x, z + 1) - heightAt(x, z - 1);
      const l = Math.hypot(gx, 2, gz);
      nrm[k] = -gx / l; nrm[k + 1] = 2 / l; nrm[k + 2] = -gz / l;
    }
    if (maxH < -0.6) continue;
    const idx: number[] = [];
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      // skip quads fully under deep water
      if (pos[a * 3 + 1] < -1.2 && pos[b * 3 + 1] < -1.2 && pos[c * 3 + 1] < -1.2 && pos[d * 3 + 1] < -1.2) continue;
      // coast ring + quarry pit are drawn by dedicated polar meshes (crisp cliff / terrace edges)
      if (ringCovers(pos[a * 3], pos[a * 3 + 2]) && ringCovers(pos[b * 3], pos[b * 3 + 2]) && ringCovers(pos[c * 3], pos[c * 3 + 2]) && ringCovers(pos[d * 3], pos[d * 3 + 2])) continue;
      const qx = (pos[a * 3] + pos[d * 3]) / 2 - 98, qz = (pos[a * 3 + 2] + pos[d * 3 + 2]) / 2 - 92;
      if (qx * qx + qz * qz < 25 * 25) continue;
      idx.push(a, c, b, b, c, d);
    }
    if (!idx.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setIndex(idx);
    g.computeBoundingSphere(); g.computeBoundingBox();
    const m = new THREE.Mesh(g, mat);
    m.name = 'terrain'; m.receiveShadow = q !== 'low'; m.castShadow = q === 'high';
    m.matrixAutoUpdate = false; m.updateMatrix();
    parent.add(m); out.push(m);
  }
  // polar meshes: the radial cliff / beach profile and the quarry terraces are radial functions, so
  // a polar lattice follows them exactly (no grid-aliased sawtooth). Drawn with a polygon offset so
  // the regular grid wins wherever the two overlap at the seam.
  const pmat = terrainMaterial(q);
  pmat.polygonOffset = true; pmat.polygonOffsetFactor = 1; pmat.polygonOffsetUnits = 2;
  const angN = q === 'low' ? 700 : q === 'medium' ? 1100 : 1400;
  const tN = q === 'low' ? 36 : 64;
  const geos: THREE.BufferGeometry[] = [];
  const SEC = 20;
  for (let s = 0; s < SEC; s++) geos.push(polarMesh(Math.round((s * angN) / SEC), Math.round(((s + 1) * angN) / SEC), tN, (ai, ti) => {
    const th = (ai / angN) * Math.PI * 2, t = RING_T0 + (ti / (tN - 1)) * (1.07 - RING_T0), r = t * coastRadius(th);
    return [Math.cos(th) * r, Math.sin(th) * r];
  }));
  const qa = q === 'low' ? 140 : 240, qr = q === 'low' ? 60 : 96;
  geos.push(polarMesh(0, qa, qr, (ai, ri) => {
    const th = (ai / qa) * Math.PI * 2, r = (ri / (qr - 1)) * 26.5;
    return [98 + Math.cos(th) * r, 92 + Math.sin(th) * r];
  }));
  for (const g of geos) {
    const m = new THREE.Mesh(g, pmat);
    m.name = 'terrain-polar'; m.receiveShadow = q !== 'low'; m.castShadow = q === 'high';
    m.matrixAutoUpdate = false; m.updateMatrix();
    parent.add(m); out.push(m);
  }
  return out;
}

const RING_T0 = 0.84;
function ringCovers(x: number, z: number) { return Math.hypot(x, z) / coastRadius(Math.atan2(z, x)) > RING_T0 + 0.025; }

/** closed-in-angle polar lattice; vertex positions from `at`, heights from the exact map height */
function polarMesh(a0: number, a1: number, radN: number, at: (ai: number, ri: number) => [number, number]): THREE.BufferGeometry {
  const AN = a1 - a0 + 1;
  const pos = new Float32Array(AN * radN * 3);
  for (let a = 0; a < AN; a++) for (let r = 0; r < radN; r++) {
    const [x, z] = at(a0 + a, r), k = (a * radN + r) * 3;
    pos[k] = x; pos[k + 1] = rawHeight(x, z); pos[k + 2] = z;
  }
  const idx: number[] = [];
  for (let a = 0; a < AN - 1; a++) {
    const a2 = a + 1;
    for (let r = 0; r < radN - 1; r++) {
      const i0 = a * radN + r, i1 = a * radN + r + 1, j0 = a2 * radN + r, j1 = a2 * radN + r + 1;
      if (pos[i0 * 3 + 1] < -1.2 && pos[i1 * 3 + 1] < -1.2 && pos[j0 * 3 + 1] < -1.2 && pos[j1 * 3 + 1] < -1.2) continue;
      idx.push(i0, i1, j0, i1, j1, j0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // winding: make sure normals point up
  const n = g.attributes.normal as THREE.BufferAttribute;
  let up = 0; for (let i = 0; i < n.count; i += 97) up += n.getY(i);
  if (up < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } g.setIndex(idx); g.computeVertexNormals(); }
  g.computeBoundingSphere(); g.computeBoundingBox();
  return g;
}

// ---------------------------------------------------------------- roads
function fillet(pts: { x: number; z: number }[], rad: number): { x: number; z: number }[] {
  if (pts.length < 3) return pts.slice();
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], p = pts[i], b = pts[i + 1];
    const l1 = Math.hypot(p.x - a.x, p.z - a.z), l2 = Math.hypot(b.x - p.x, b.z - p.z);
    const r = Math.min(rad, l1 * 0.45, l2 * 0.45);
    const s = { x: p.x + (a.x - p.x) / l1 * r, z: p.z + (a.z - p.z) / l1 * r };
    const e = { x: p.x + (b.x - p.x) / l2 * r, z: p.z + (b.z - p.z) / l2 * r };
    for (let k = 0; k <= 6; k++) {
      const t = k / 6, u = 1 - t;
      out.push({ x: u * u * s.x + 2 * u * t * p.x + t * t * e.x, z: u * u * s.z + 2 * u * t * p.z + t * t * e.z });
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}
function resample(pts: { x: number; z: number }[], stepLen: number) {
  const out: { x: number; z: number; s: number }[] = [];
  let acc = 0;
  out.push({ ...pts[0], s: 0 });
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(l / stepLen));
    for (let k = 1; k <= n; k++) out.push({ x: a.x + (b.x - a.x) * k / n, z: a.z + (b.z - a.z) * k / n, s: acc + l * k / n });
    acc += l;
  }
  return out;
}

export function roadMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const rects = MAP.buildings.map((b) => new THREE.Vector4(b.x, b.z, b.w / 2 + 0.25, b.d / 2 + 0.25));
  const u = { uRects: { value: rects }, uNoise: shared.uNoise, cAsph: { value: new THREE.Color(0x56575a) }, cLine: { value: new THREE.Color(0xe8e2d0) }, cYel: { value: new THREE.Color(0xe0b54a) }, cDirt: { value: new THREE.Color(0x8a6844) }, cGrass: { value: new THREE.Color(0x7c9433) } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aRoad;\nvarying vec3 vRoad;\nvarying vec3 vWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvRoad = aRoad;\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vRoad; varying vec3 vWPos;
uniform sampler2D uNoise; uniform vec3 cAsph, cLine, cYel, cDirt, cGrass;
uniform vec4 uRects[${MAP.buildings.length}];
${GLSL_COMMON}
float rBump = 0.0;`)
      .replace('#include <map_fragment>', `{
  float u = vRoad.x; float s = vRoad.y; float kind = vRoad.z;
  vec2 p = vWPos.xz;
  float nD = texture2D(uNoise, p * 0.9).a; float nF = texture2D(uNoise, p * 0.17).r; float cel = texture2D(uNoise, p * 0.6).b;
  float aa = clamp(1.4 - length(fwidth(p)) * 2.0, 0.0, 1.0);
  vec3 col; float a = 1.0;
  if (kind < 0.5) {
    col = cAsph * (0.82 + 0.22 * nD + 0.12 * nF);
    float patchy = step(0.8, wHash(floor(s / 6.0) + floor(u * 2.0) * 7.0));
    col *= mix(1.0, 0.82, patchy * smoothstep(0.15, 0.25, u) * smoothstep(0.85, 0.75, u));
    col *= mix(1.0, mix(0.7, 1.0, smoothstep(0.0, 0.06, cel)), aa * 0.8);
    float e1 = 1.0 - smoothstep(0.012, 0.022, abs(u - 0.07));
    float e2 = 1.0 - smoothstep(0.012, 0.022, abs(u - 0.93));
    float cl = (1.0 - smoothstep(0.01, 0.02, abs(u - 0.5))) * step(0.45, fract(s / 4.5));
    float wear = smoothstep(0.25, 0.6, nF + nD * 0.4);
    col = mix(col, cLine, max(e1, e2) * 0.85 * wear * aa);
    col = mix(col, cYel, cl * 0.8 * wear * aa);
    col *= 0.85 + 0.15 * smoothstep(0.0, 0.05, min(u, 1.0 - u));
    // crumbling edge: dust / soil blown onto the outer 30 cm of asphalt, patchy
    col = mix(col, cDirt * (0.7 + 0.3 * nD), (1.0 - smoothstep(0.0, 0.05 + nF * 0.03, min(u, 1.0 - u))) * smoothstep(0.35, 0.7, nF + nD * 0.3) * 0.55);
    a = smoothstep(0.0, 0.02 + nD * 0.03, u) * smoothstep(1.0, 0.98 - nD * 0.03, u);
    rBump = nD * 0.6 + cel * 0.4;
  } else {
    col = cDirt * (0.8 + 0.3 * nD);
    float rut = 1.0 - smoothstep(0.03, 0.09, min(abs(u - 0.3), abs(u - 0.7)));
    col *= 1.0 - rut * 0.18;
    float mid = (1.0 - smoothstep(0.06, 0.13, abs(u - 0.5))) * smoothstep(0.35, 0.6, nD + nF * 0.4);
    col = mix(col, cGrass * (0.8 + 0.3 * nD), mid * 0.8);
    a = smoothstep(0.0, 0.22, u + (nD - 0.5) * 0.12) * smoothstep(1.0, 0.78, u - (nD - 0.5) * 0.12);
    a *= smoothstep(0.0, 1.0, (kind - 1.0) * 1.3 - (nD - 0.5) * 0.5);
    rBump = cel * 0.8 + nD * 0.5 - rut * 0.8;
  }
  float bd = 99.0;
  for (int i = 0; i < ${MAP.buildings.length}; i++) { vec2 q = abs(p - uRects[i].xy) - uRects[i].zw; bd = min(bd, length(max(q, 0.0)) + min(max(q.x, q.y), 0.0)); }
  a *= smoothstep(0.0, 1.2 + nD * 0.8, bd);
  diffuseColor.rgb = col; diffuseColor.a = a;
}`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = wBumpN(-vViewPosition, normal, rBump * 0.02);');
  };
  mat.customProgramCacheKey = () => 'road';
  return mat;
}

export function buildRoads(parent: THREE.Object3D, q: Quality): THREE.Mesh {
  const pos: number[] = [], nrm: number[] = [], rd: number[] = [], idx: number[] = [], bad: boolean[] = [];
  // the map's road polylines pass through a few buildings: never draw asphalt inside a footprint
  const inBuilding = (x: number, z: number) => MAP.buildings.some((b) => Math.abs(x - b.x) < b.w / 2 - 0.2 && Math.abs(z - b.z) < b.d / 2 - 0.2);
  MAP.roads.forEach((road, ri) => {
    const pts = resample(fillet(road.pts, road.kind === 'road' ? 7 : 5), 1.0);
    const across = road.kind === 'road' ? 6 : 4;
    const lift = 0.07 + ri * 0.004;
    let strip = -1; // vertex index of the previous row, -1 = not in a strip
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k];
      const pa = pts[Math.max(0, k - 1)], pb = pts[Math.min(pts.length - 1, k + 1)];
      let tx = pb.x - pa.x, tz = pb.z - pa.z; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
      const nx = -tz, nz = tx;
      const valid = !onBridge(p.x, p.z) && heightAt(p.x, p.z) > 0.25;
      if (!valid) { strip = -1; continue; }
      const row = pos.length / 3;
      for (let a = 0; a <= across; a++) {
        const u = a / across, off = (u - 0.5) * road.width;
        const x = p.x + nx * off, z = p.z + nz * off;
        const h = Math.max(heightAt(x, z), 0.05);
        pos.push(x, h + lift, z);
        const gx = heightAt(x + 1, z) - heightAt(x - 1, z), gz = heightAt(x, z + 1) - heightAt(x, z - 1), l = Math.hypot(gx, 2, gz);
        nrm.push(-gx / l, 2 / l, -gz / l);
        const L = pts[pts.length - 1].s, ef = road.kind === 'dirt' ? Math.min(1, Math.min(p.s, L - p.s) / 6) : 1;
        rd.push(u, p.s, road.kind === 'road' ? 0 : 1 + ef);
        bad.push(inBuilding(x, z));
      }
      if (strip >= 0) for (let a = 0; a < across; a++) {
        const i0 = strip + a, i1 = strip + a + 1, j0 = row + a, j1 = row + a + 1;
        if (bad[i0] || bad[i1] || bad[j0] || bad[j1]) continue;
        idx.push(i0, i1, j0, i1, j1, j0);
      }
      strip = row;
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('aRoad', new THREE.Float32BufferAttribute(rd, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, roadMaterial());
  m.name = 'roads'; m.receiveShadow = q !== 'low'; m.renderOrder = 1;
  m.matrixAutoUpdate = false; m.updateMatrix();
  parent.add(m);
  return m;
}
