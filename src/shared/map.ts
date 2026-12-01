// The single source of truth for the island layout. Both the simulation (collision, LOS,
// spawns, loot) and the renderer (meshes) read this. It is deterministic (fixed MAP_SEED).
// Coordinates: meters, island centered at (0,0), north = -z, east = +x. Water level y = 0.
//
// FROZEN API (other modules depend on these names/shapes):
//   MAP, heightAt, isWater, onBridge, isWalkable, blockersNear, segmentBlocked,
//   buildingWalls, insideBuilding, distToRoad, coastRadius, Aabb, Building, Obstacle, Region.

import { Rng, fbm } from './rng';
import type { Vec2 } from './types';

export const MAP_SEED = 20261130;
export const ISLAND_R = 175; // nominal coastline radius
export const WATER_Y = 0;

export interface Region { id: string; name: string; center: Vec2; radius: number; flatH?: number }
export type BuildingStyle = 'house' | 'barracks' | 'warehouse' | 'barn' | 'shed' | 'tower' | 'office' | 'lighthouse' | 'radar';
export interface Building {
  id: number; region: string; style: BuildingStyle;
  x: number; z: number; w: number; d: number; h: number; // footprint center + size (axis-aligned), wall height
  accessible: boolean; door: 'n' | 's' | 'e' | 'w'; doorW: number;
  color: number; roofColor: number;
}
export type ObstacleKind = 'container' | 'crates' | 'wall' | 'fence' | 'rock' | 'tree' | 'pine' | 'hay' | 'barrel' | 'sandbags' | 'crane' | 'silo' | 'tank';
export interface Obstacle {
  id: number; kind: ObstacleKind; region: string;
  x: number; z: number; w: number; d: number; r: number; h: number; rot: number; // rot = 0 or PI/2 (boxes); r>0 = circle collider
  los: boolean; // blocks line of sight / bullets
  color?: number; variant?: number;
}
export interface Aabb { minX: number; maxX: number; minZ: number; maxZ: number; h: number; los: boolean; src: number }
export interface Circle { x: number; z: number; r: number; h: number; los: boolean; src: number }
export interface Road { pts: Vec2[]; width: number; kind: 'road' | 'dirt' }
export interface Bridge { x: number; z: number; w: number; d: number; deckY: number; axis: 'x' | 'z'; name: string }
export interface Crate { id: number; pos: Vec2; region: string }

// ---------------------------------------------------------------- regions
const REGIONS: Region[] = [
  { id: 'radar', name: 'Radar Peak', center: { x: 5, z: -128 }, radius: 26 },
  { id: 'industrial', name: 'Industrial District', center: { x: -88, z: -78 }, radius: 34, flatH: 3.2 },
  { id: 'military', name: 'Military Base', center: { x: 92, z: -82 }, radius: 34, flatH: 4.0 },
  { id: 'woodlands', name: 'Woodlands', center: { x: -112, z: 8 }, radius: 40 },
  { id: 'rivertown', name: 'River Town', center: { x: -12, z: -22 }, radius: 24, flatH: 2.6 },
  { id: 'farmland', name: 'Farmland', center: { x: 98, z: 12 }, radius: 40, flatH: 2.8 },
  { id: 'coastal', name: 'Coastal Town', center: { x: -82, z: 88 }, radius: 34, flatH: 2.2 },
  { id: 'bridge', name: 'Central Bridge', center: { x: 14, z: 42 }, radius: 14 },
  { id: 'harbor', name: 'Harbor', center: { x: 22, z: 122 }, radius: 32, flatH: 1.8 },
  { id: 'quarry', name: 'Quarry', center: { x: 98, z: 92 }, radius: 26 },
];

// ---------------------------------------------------------------- river (flows NE → S into harbor bay)
const RIVER_CTRL: Vec2[] = [
  { x: 60, z: -175 }, { x: 46, z: -146 }, { x: 58, z: -118 }, { x: 40, z: -96 }, { x: 30, z: -78 }, { x: 22, z: -45 },
  { x: 34, z: -28 }, { x: 20, z: -8 }, { x: 32, z: 10 }, { x: 18, z: 28 }, { x: 12, z: 45 },
  { x: 0, z: 72 }, { x: -6, z: 98 }, { x: 0, z: 125 }, { x: 10, z: 190 },
];
/** Catmull-Rom densified river centerline (~1 point per 4 m); passes through every control point. */
function catmull(pts: Vec2[], step = 4): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const n = Math.max(1, Math.ceil(Math.hypot(p2.x - p1.x, p2.z - p1.z) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), z: f(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}
const RIVER: Vec2[] = catmull(RIVER_CTRL);
const RIVER_HALF = 6.5;

function segDist(px: number, pz: number, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x, dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((px - a.x) * dx + (pz - a.z) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  const qx = a.x + dx * t - px, qz = a.z + dz * t - pz;
  return Math.sqrt(qx * qx + qz * qz);
}
export function polyDist(px: number, pz: number, pts: Vec2[]): number {
  let m = Infinity;
  for (let i = 0; i < pts.length - 1; i++) m = Math.min(m, segDist(px, pz, pts[i], pts[i + 1]));
  return m;
}
export function distToRiver(x: number, z: number) { return polyDist(x, z, RIVER); }
/** River half-width varies along its course (5–8 m) and widens toward the harbor mouth. */
export function riverHalfAt(x: number, z: number): number {
  return RIVER_HALF + 1.4 * fbm(x / 40 + 3, z / 40 + 3, 2, 57) + 2.0 * smooth(112, 140, z);
}

// ---------------------------------------------------------------- terrain
export function coastRadius(theta: number): number {
  // harbor bay notch to the south, irregular elsewhere
  const n = fbm(Math.cos(theta) * 2.2 + 5, Math.sin(theta) * 2.2 + 5, 3, 77) * 16;
  return ISLAND_R + n;
}
function smooth(e0: number, e1: number, x: number) { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }

const hCache = new Map<number, number>();
/** Ground height (meters). <0 means under water. Cached on a 0.5m lattice for speed. */
export function heightAt(x: number, z: number): number {
  const qx = Math.round(x * 2), qz = Math.round(z * 2);
  const key = qx * 100003 + qz;
  const c = hCache.get(key);
  if (c !== undefined) return c;
  const v = rawHeight(qx / 2, qz / 2);
  if (hCache.size < 600000) hCache.set(key, v);
  return v;
}
export function rawHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const th = Math.atan2(z, x);
  const coast = coastRadius(th);
  const t = r / coast;
  let h = 2.4 + fbm(x / 55, z / 55, 4, 11) * 3.2 + Math.max(0, fbm(x / 28, z / 28, 3, 23)) * 2.0;
  // Radar Peak mountain (ridged) + northern ridge
  const dp = Math.hypot(x - 5, z + 130);
  const ridged = 1 - Math.abs(fbm(x / 22, z / 22, 3, 41));
  h += 24 * Math.exp(-(dp * dp) / (2 * 30 * 30)) * (0.75 + 0.35 * ridged);
  h += 6 * Math.exp(-((z + 150) * (z + 150)) / 900) * (0.6 + 0.6 * ridged);
  // quarry: 3-step terraced pit with a raised rim (floor stays above water)
  const dq = Math.hypot(x - 98, z - 92);
  if (dq < 21) {
    const step = Math.min(3, Math.floor(dq / 6.5));
    const lip = smooth(step * 6.5 + 5.2, step * 6.5 + 6.5, dq); // short ramp between terraces
    h = 1.2 + step * 2.4 + lip * 2.4;
  }
  h += 2.5 * Math.exp(-((dq - 23) * (dq - 23)) / 30);
  // region plateaus
  for (const g of REGIONS) {
    if (g.flatH === undefined) continue;
    const d = Math.hypot(x - g.center.x, z - g.center.z);
    const k = 1 - smooth(g.radius * 0.75, g.radius * 1.15, d);
    h = h * (1 - k) + g.flatH * k;
  }
  // coast: rocky cliff bands on ~60% of the shoreline, sandy coves elsewhere
  const cliff = smooth(-0.08, 0.12, fbm(Math.cos(th) * 3.1 + 9, Math.sin(th) * 3.1 + 9, 3, 91));
  const beachH = h * (1 - smooth(0.86, 1.0, t)) + (-3.5) * smooth(0.95, 1.06, t);
  const beach = t > 0.9 && t <= 1.0 ? Math.min(beachH, 0.9 + (1.0 - t) * 25) : beachH;
  const cliffTop = Math.max(h, 3.2 + fbm(x / 9, z / 9, 2, 61) * 1.2);
  const cliffH = t < 0.965 ? h * (1 - smooth(0.88, 0.95, t)) + cliffTop * smooth(0.88, 0.95, t) : cliffTop * (1 - smooth(0.965, 0.99, t)) + (-3.5) * smooth(0.965, 0.99, t);
  h = beach * (1 - cliff) + cliffH * cliff;
  // river channel
  const dr = distToRiver(x, z);
  const half = riverHalfAt(x, z);
  if (dr < half + 7) {
    const bank = smooth(half - 1.5, half + 7, dr);
    h = h * bank + (-1.8) * (1 - bank);
  }
  return h;
}

// ---------------------------------------------------------------- roads & bridges
export const ROADS: Road[] = [
  // ring-ish main road linking regions
  { kind: 'road', width: 6, pts: [{ x: -82, z: 78 }, { x: -83, z: 64 }, { x: -60, z: 56 }, { x: -30, z: 48 }, { x: 0, z: 44 }, { x: 28, z: 40 }, { x: 60, z: 30 }, { x: 88, z: 16 }] },
  { kind: 'road', width: 6, pts: [{ x: 88, z: 16 }, { x: 96, z: -20 }, { x: 92, z: -62 }] },
  { kind: 'road', width: 6, pts: [{ x: 92, z: -62 }, { x: 70, z: -82 }, { x: 48, z: -62 }, { x: 40, z: -50 }, { x: 25, z: -50 }, { x: 10, z: -45 }, { x: -12, z: -45 }] },
  { kind: 'road', width: 6, pts: [{ x: -12, z: -45 }, { x: -50, z: -58 }, { x: -86, z: -58 }] },
  { kind: 'road', width: 6, pts: [{ x: -86, z: -58 }, { x: -96, z: -40 }, { x: -96, z: 20 }, { x: -86, z: 60 }, { x: -82, z: 78 }] },
  { kind: 'road', width: 6, pts: [{ x: 0, z: 44 }, { x: -12, z: 62 }, { x: -15, z: 80 }, { x: -14, z: 86 }, { x: 8, z: 86 }, { x: 18, z: 108 }] },
  { kind: 'road', width: 5, pts: [{ x: -12, z: -45 }, { x: -12, z: 0 }, { x: -6, z: 30 }, { x: 0, z: 44 }] },
  { kind: 'dirt', width: 4, pts: [{ x: 60, z: 30 }, { x: 80, z: 60 }, { x: 96, z: 82 }] },
  { kind: 'dirt', width: 4, pts: [{ x: 10, z: -45 }, { x: 6, z: -82 }, { x: 8, z: -118 }] },
];
// bridges where roads cross the river (Central Bridge is the big one; two alternates)
export const BRIDGES: Bridge[] = [
  { name: 'Central Bridge', x: 14, z: 42, w: 26, d: 9, deckY: 2.4, axis: 'x' },
  { name: 'North Crossing', x: 26, z: -50, w: 24, d: 7, deckY: 2.6, axis: 'x' },
  { name: 'South Footbridge', x: -3, z: 86, w: 22, d: 4, deckY: 2.0, axis: 'x' },
];
export function onBridge(x: number, z: number): Bridge | null {
  for (const b of BRIDGES) if (Math.abs(x - b.x) <= b.w / 2 && Math.abs(z - b.z) <= b.d / 2) return b;
  return null;
}
export function distToRoad(x: number, z: number): number {
  let m = Infinity; for (const r of ROADS) m = Math.min(m, polyDist(x, z, r.pts) - r.width / 2); return m;
}
/** Surface height including bridge decks — use this to place fighters/props. */
export function surfaceY(x: number, z: number): number {
  const b = onBridge(x, z); const h = heightAt(x, z);
  return b ? Math.max(h, b.deckY) : Math.max(h, WATER_Y - 0.2);
}
export function isWater(x: number, z: number): boolean { return heightAt(x, z) < 0.15 && !onBridge(x, z); }

// ---------------------------------------------------------------- hand-designed structures
const B: Omit<Building, 'id'>[] = [];
const house = (region: string, x: number, z: number, w: number, d: number, door: Building['door'], accessible = true, color = 0xe8dcc4, roof = 0xb5562f): void => {
  B.push({ region, style: 'house', x, z, w, d, h: 3.4, accessible, door, doorW: 1.8, color, roofColor: roof });
};
// Coastal Town — narrow streets, courtyards, stone walls
house('coastal', -92, 74, 9, 8, 'e'); house('coastal', -76, 72, 8, 7, 's', true, 0xf1e4cf, 0x9c4a2b);
house('coastal', -98, 90, 8, 9, 'e', true, 0xdccfb2); house('coastal', -70, 88, 9, 8, 'w', true, 0xece0c8, 0xa34f2c);
house('coastal', -84, 104, 8, 7, 'n', false, 0xd8c9a8); house('coastal', -62, 102, 7, 7, 'n', true, 0xf3ead6, 0x8f3f26);
house('coastal', -106, 106, 7, 8, 'e', false, 0xe2d4b6); house('coastal', -58, 76, 7, 8, 'w', false, 0xdfd1b4, 0xb05a33);
B.push({ region: 'coastal', style: 'lighthouse', x: -95, z: 131, w: 6, d: 6, h: 16, accessible: false, door: 's', doorW: 0, color: 0xf2f2f2, roofColor: 0xc0392b });
// River Town
house('rivertown', -22, -32, 9, 8, 's', true, 0xe9dcc0, 0xa8512d); house('rivertown', -4, -36, 8, 8, 's', true, 0xf0e3c9, 0x93432a);
house('rivertown', -26, -12, 8, 9, 'e', true, 0xdcccad); house('rivertown', -2, -10, 7, 7, 'w', false, 0xe4d7bb, 0xb3592f);
house('rivertown', -24, 4, 7, 7, 'n', false, 0xebe0c7);
// Industrial District — warehouses, containers
B.push({ region: 'industrial', style: 'warehouse', x: -96, z: -86, w: 22, d: 14, h: 7, accessible: true, door: 's', doorW: 5, color: 0x8e9aa3, roofColor: 0x5f6b73 });
B.push({ region: 'industrial', style: 'warehouse', x: -70, z: -92, w: 16, d: 12, h: 6, accessible: true, door: 'e', doorW: 4, color: 0xa58a6a, roofColor: 0x6b5a48 });
B.push({ region: 'industrial', style: 'office', x: -104, z: -62, w: 10, d: 8, h: 6.5, accessible: false, door: 'e', doorW: 0, color: 0xc9c2b4, roofColor: 0x50575c });
// Military Base — barracks, storage, watchtowers
B.push({ region: 'military', style: 'barracks', x: 82, z: -92, w: 18, d: 8, h: 3.6, accessible: true, door: 's', doorW: 2, color: 0x7c8466, roofColor: 0x4f5643 });
B.push({ region: 'military', style: 'barracks', x: 104, z: -92, w: 14, d: 8, h: 3.6, accessible: true, door: 's', doorW: 2, color: 0x7a8264, roofColor: 0x4d5441 });
B.push({ region: 'military', style: 'warehouse', x: 104, z: -66, w: 14, d: 12, h: 5.5, accessible: true, door: 'w', doorW: 4, color: 0x6f7864, roofColor: 0x4a5244 });
B.push({ region: 'military', style: 'tower', x: 70, z: -108, w: 4, d: 4, h: 9, accessible: false, door: 's', doorW: 0, color: 0x6b5a45, roofColor: 0x4a3e30 });
B.push({ region: 'military', style: 'tower', x: 118, z: -56, w: 4, d: 4, h: 9, accessible: false, door: 's', doorW: 0, color: 0x6b5a45, roofColor: 0x4a3e30 });
// Farmland — barns
B.push({ region: 'farmland', style: 'barn', x: 104, z: -2, w: 14, d: 10, h: 5.5, accessible: true, door: 'w', doorW: 4, color: 0xa3332b, roofColor: 0x5b4636 });
B.push({ region: 'farmland', style: 'house', x: 84, z: 2, w: 8, d: 7, h: 3.4, accessible: true, door: 's', doorW: 1.8, color: 0xf0e6d2, roofColor: 0x6e4b35 });
B.push({ region: 'farmland', style: 'shed', x: 118, z: 22, w: 6, d: 5, h: 3, accessible: false, door: 'w', doorW: 0, color: 0x8b6b4a, roofColor: 0x5b4636 });
// Harbor — storage buildings
B.push({ region: 'harbor', style: 'warehouse', x: 40, z: 112, w: 16, d: 11, h: 6, accessible: true, door: 'w', doorW: 4, color: 0x9b7458, roofColor: 0x5e4a3c });
B.push({ region: 'harbor', style: 'shed', x: 57, z: 108, w: 8, d: 6, h: 3.2, accessible: true, door: 'w', doorW: 1.8, color: 0x5d7a8c, roofColor: 0x3f525e });
// Radar Peak
B.push({ region: 'radar', style: 'radar', x: 5, z: -130, w: 8, d: 8, h: 4, accessible: false, door: 's', doorW: 0, color: 0xd9dde0, roofColor: 0x8a9399 });

export const BUILDINGS: Building[] = B.map((b, i) => ({ ...b, id: i }));

// ---------------------------------------------------------------- props / obstacles
const O: Omit<Obstacle, 'id'>[] = [];
const box = (kind: ObstacleKind, region: string, x: number, z: number, w: number, d: number, h: number, rot = 0, los = true, color?: number, variant?: number) =>
  O.push({ kind, region, x, z, w, d, r: 0, h, rot, los, color, variant });
const circ = (kind: ObstacleKind, region: string, x: number, z: number, r: number, h: number, los: boolean, variant = 0) =>
  O.push({ kind, region, x, z, w: r * 2, d: r * 2, r, h, rot: 0, los, variant });

const CONTAINER_COLORS = [0xb03a2e, 0x2e6fa8, 0x2f8f5b, 0xd4892a, 0x6b4ea0, 0x8a8f94];
// Industrial containers & crates
for (let i = 0; i < 6; i++) box('container', 'industrial', -110 + i * 6.5, -104, 2.5, 6.1, 2.6, 0, true, CONTAINER_COLORS[i % 6]);
box('container', 'industrial', -80, -70, 6.1, 2.5, 2.6, 0, true, CONTAINER_COLORS[1]);
box('container', 'industrial', -80, -70, 6.1, 2.5, 5.2, 0, true, CONTAINER_COLORS[3], 1);
box('crates', 'industrial', -86, -64, 2.4, 2.4, 2.2); box('crates', 'industrial', -62, -76, 2.4, 2.4, 1.2);
box('tank', 'industrial', -118, -78, 7, 7, 8, 0, true); box('barrel', 'industrial', -66, -80, 1.6, 1.6, 1.2);
// Military: sandbags, crates, perimeter walls with gaps
box('sandbags', 'military', 80, -84, 6, 1.2, 1.1); box('sandbags', 'military', 100, -78, 1.2, 6, 1.1);
box('crates', 'military', 92, -70, 2.4, 2.4, 2.4); box('crates', 'military', 88, -100, 2.4, 2.4, 1.2);
box('wall', 'military', 92, -112, 50, 0.6, 2.4); box('wall', 'military', 66, -96, 0.6, 26, 2.4); box('wall', 'military', 66, -62, 0.6, 18, 2.4);
box('wall', 'military', 122, -88, 0.6, 30, 2.4);
// Harbor: containers, crane, docks
for (let i = 0; i < 5; i++) box('container', 'harbor', 14 + i * 3.2, 128, 2.5, 6.1, 2.6, 0, true, CONTAINER_COLORS[(i + 2) % 6]);
box('container', 'harbor', 20.4, 128, 2.5, 6.1, 5.2, 0, true, CONTAINER_COLORS[4], 1);
box('container', 'harbor', 36, 132, 6.1, 2.5, 2.6, 0, true, CONTAINER_COLORS[0]);
box('crane', 'harbor', 52, 128, 3, 3, 18, 0, true); box('crane', 'harbor', 30, 122, 3, 3, 16, 0, true);
box('crates', 'harbor', 30, 104, 2.4, 2.4, 2.4); box('barrel', 'harbor', 8, 104, 1.6, 1.6, 1.2);
// Coastal town stone walls / courtyard
box('wall', 'coastal', -84, 82, 10, 0.6, 1.4, 0, true, 0xa79f8f); box('wall', 'coastal', -66, 95, 0.6, 8, 1.4, 0, true, 0xa79f8f);
box('wall', 'coastal', -98, 98, 8, 0.6, 1.4, 0, true, 0xa79f8f); box('crates', 'coastal', -74, 80, 2.0, 2.0, 1.2);
// Farmland: hay bales, fences, silos
box('silo', 'farmland', 116, -6, 5, 5, 10); box('silo', 'farmland', 116, 2, 4, 4, 8);
for (let i = 0; i < 6; i++) box('hay', 'farmland', 74 + (i % 3) * 7, 30 + Math.floor(i / 3) * 8, 2.2, 1.4, 1.4, (i % 2) * Math.PI / 2);
box('fence', 'farmland', 96, 44, 36, 0.3, 1.1, 0, false); box('fence', 'farmland', 78, 26, 0.3, 30, 1.1, 0, false);
// River town crates/walls
box('wall', 'rivertown', -21, -22, 8, 0.6, 1.3, 0, true, 0xa79f8f); box('crates', 'rivertown', -5.5, -24, 2.0, 2.0, 1.2);

// Scatter natural props deterministically: trees in woodlands, pines on the ridge, rocks on Radar Peak/quarry.
const rng = new Rng(MAP_SEED);
function clearOf(x: number, z: number, pad: number): boolean {
  if (isWater(x, z) || heightAt(x, z) < 0.6) return false;
  if (distToRoad(x, z) < pad) return false;
  if (onBridge(x, z)) return false;
  for (const b of BUILDINGS) if (Math.abs(x - b.x) < b.w / 2 + pad + 1 && Math.abs(z - b.z) < b.d / 2 + pad + 1) return false;
  for (const o of O) if (Math.hypot(x - o.x, z - o.z) < Math.max(o.w, o.d) / 2 + o.r + pad) return false;
  return true;
}
function scatter(kind: ObstacleKind, region: Region | null, count: number, rMin: number, rMax: number, los: boolean, minPad: number) {
  let placed = 0, tries = 0;
  while (placed < count && tries < count * 40) {
    tries++;
    let x: number, z: number;
    if (region) { const a = rng.next() * Math.PI * 2, d = Math.sqrt(rng.next()) * region.radius * 1.1; x = region.center.x + Math.cos(a) * d; z = region.center.z + Math.sin(a) * d; }
    else { const a = rng.next() * Math.PI * 2, d = Math.sqrt(rng.next()) * ISLAND_R * 0.92; x = Math.cos(a) * d; z = Math.sin(a) * d; }
    const r = rng.range(rMin, rMax);
    if (!clearOf(x, z, minPad + r)) continue;
    circ(kind, region ? region.id : 'wild', x, z, r, kind === 'rock' ? r * 1.2 : 8, los, rng.int(0, 3));
    placed++;
  }
}
const R = (id: string) => REGIONS.find((r) => r.id === id)!;
scatter('tree', R('woodlands'), 150, 0.45, 0.6, false, 2.2);
scatter('rock', R('woodlands'), 16, 0.9, 2.0, true, 1.5);
scatter('pine', R('radar'), 46, 0.4, 0.55, false, 2.5);
scatter('rock', R('radar'), 16, 1.0, 2.6, true, 1.5);
scatter('rock', R('quarry'), 22, 1.0, 3.0, true, 1.2);
scatter('tree', null, 175, 0.4, 0.6, false, 3.0);
scatter('rock', null, 30, 0.7, 1.8, true, 2.0);

export const OBSTACLES: Obstacle[] = O.map((o, i) => ({ ...o, id: i }));

// ---------------------------------------------------------------- collision geometry
const WALL_T = 0.35;
/** Collision boxes for a building. Accessible buildings get 4 walls with a door gap. */
export function buildingWalls(b: Building): Aabb[] {
  const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2;
  const mk = (minX: number, maxX: number, minZ: number, maxZ: number): Aabb => ({ minX, maxX, minZ, maxZ, h: b.h, los: true, src: -1 - b.id });
  if (!b.accessible) return [mk(x0, x1, z0, z1)];
  const out: Aabb[] = [];
  const g = b.doorW / 2;
  const side = (s: 'n' | 's' | 'e' | 'w') => {
    if (s === 'n' || s === 's') {
      const z = s === 'n' ? z0 : z1;
      if (b.door === s) { out.push(mk(x0, b.x - g, z - WALL_T / 2, z + WALL_T / 2)); out.push(mk(b.x + g, x1, z - WALL_T / 2, z + WALL_T / 2)); }
      else out.push(mk(x0, x1, z - WALL_T / 2, z + WALL_T / 2));
    } else {
      const x = s === 'w' ? x0 : x1;
      if (b.door === s) { out.push(mk(x - WALL_T / 2, x + WALL_T / 2, z0, b.z - g)); out.push(mk(x - WALL_T / 2, x + WALL_T / 2, b.z + g, z1)); }
      else out.push(mk(x - WALL_T / 2, x + WALL_T / 2, z0, z1));
    }
  };
  side('n'); side('s'); side('e'); side('w');
  return out;
}
export function insideBuilding(x: number, z: number): number {
  for (const b of BUILDINGS) if (b.accessible && Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2) return b.id;
  return -1;
}

const AABBS: Aabb[] = [];
const CIRCLES: Circle[] = [];
for (const b of BUILDINGS) AABBS.push(...buildingWalls(b));
for (const o of OBSTACLES) {
  if (o.r > 0) CIRCLES.push({ x: o.x, z: o.z, r: o.kind === 'tree' || o.kind === 'pine' ? Math.min(o.r, 0.5) : o.r, h: o.h, los: o.los, src: o.id });
  else {
    const rotd = Math.abs(Math.sin(o.rot)) > 0.5;
    const w = rotd ? o.d : o.w, d = rotd ? o.w : o.d;
    AABBS.push({ minX: o.x - w / 2, maxX: o.x + w / 2, minZ: o.z - d / 2, maxZ: o.z + d / 2, h: o.h, los: o.los, src: o.id });
  }
}

// spatial hash
const CELL = 8;
const grid = new Map<number, { a: Aabb[]; c: Circle[] }>();
const gk = (cx: number, cz: number) => cx * 4096 + cz;
function cellOf(cx: number, cz: number) { let g = grid.get(gk(cx, cz)); if (!g) { g = { a: [], c: [] }; grid.set(gk(cx, cz), g); } return g; }
for (const a of AABBS) for (let cx = Math.floor(a.minX / CELL); cx <= Math.floor(a.maxX / CELL); cx++) for (let cz = Math.floor(a.minZ / CELL); cz <= Math.floor(a.maxZ / CELL); cz++) cellOf(cx, cz).a.push(a);
for (const c of CIRCLES) for (let cx = Math.floor((c.x - c.r) / CELL); cx <= Math.floor((c.x + c.r) / CELL); cx++) for (let cz = Math.floor((c.z - c.r) / CELL); cz <= Math.floor((c.z + c.r) / CELL); cz++) cellOf(cx, cz).c.push(c);

/** All colliders whose cells overlap a square of half-size `rad` around (x,z). */
export function blockersNear(x: number, z: number, rad: number): { a: Aabb[]; c: Circle[] } {
  const aS = new Set<Aabb>(), cS = new Set<Circle>();
  for (let cx = Math.floor((x - rad) / CELL); cx <= Math.floor((x + rad) / CELL); cx++)
    for (let cz = Math.floor((z - rad) / CELL); cz <= Math.floor((z + rad) / CELL); cz++) {
      const g = grid.get(gk(cx, cz)); if (!g) continue;
      for (const a of g.a) aS.add(a); for (const c of g.c) cS.add(c);
    }
  return { a: [...aS], c: [...cS] };
}

/** True if a disc of radius r at (x,z) is free to stand on (land/bridge, no colliders). */
export function isWalkable(x: number, z: number, r = 0.45): boolean {
  if (Math.hypot(x, z) > coastRadius(Math.atan2(z, x)) + 2) return false;
  if (isWater(x, z)) return false;
  const n = blockersNear(x, z, r + 0.5);
  for (const a of n.a) if (x + r > a.minX && x - r < a.maxX && z + r > a.minZ && z - r < a.maxZ) return false;
  for (const c of n.c) if (Math.hypot(x - c.x, z - c.z) < c.r + r) return false;
  return true;
}

/**
 * Line-of-sight / bullet test. Returns distance along the segment to the first LOS-blocking
 * collider, or -1 if clear. Low covers (h < 1.0) do not block.
 */
export function segmentBlocked(ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
  if (len < 1e-4) return -1;
  const steps = Math.ceil(len / CELL) + 1;
  const aS = new Set<Aabb>(), cS = new Set<Circle>();
  for (let i = 0; i <= steps; i++) {
    const px = ax + (dx * i) / steps, pz = az + (dz * i) / steps;
    const cx = Math.floor(px / CELL), cz = Math.floor(pz / CELL);
    for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) { const g = grid.get(gk(cx + ox, cz + oz)); if (g) { for (const a of g.a) aS.add(a); for (const c of g.c) cS.add(c); } }
  }
  let best = Infinity;
  const ux = dx / len, uz = dz / len;
  for (const a of aS) {
    if (!a.los || a.h < 1.0) continue;
    // slab test
    let t0 = 0, t1 = len;
    if (Math.abs(ux) < 1e-9) { if (ax < a.minX || ax > a.maxX) continue; } else { let ta = (a.minX - ax) / ux, tb = (a.maxX - ax) / ux; if (ta > tb) [ta, tb] = [tb, ta]; t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); }
    if (Math.abs(uz) < 1e-9) { if (az < a.minZ || az > a.maxZ) continue; } else { let ta = (a.minZ - az) / uz, tb = (a.maxZ - az) / uz; if (ta > tb) [ta, tb] = [tb, ta]; t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); }
    if (t0 <= t1 && t0 < best) best = t0;
  }
  for (const c of cS) {
    if (!c.los || c.h < 1.0) continue;
    const fx = ax - c.x, fz = az - c.z;
    const b = fx * ux + fz * uz, cc = fx * fx + fz * fz - c.r * c.r;
    const disc = b * b - cc; if (disc < 0) continue;
    const t = -b - Math.sqrt(disc);
    if (t >= 0 && t <= len && t < best) best = t;
  }
  return best === Infinity ? -1 : best;
}

// ---------------------------------------------------------------- loot crates, loot spots, spawns
function findNear(x: number, z: number, r: number, tries = 30): Vec2 | null {
  for (let i = 0; i < tries; i++) {
    const a = rng.next() * Math.PI * 2, d = rng.next() * r;
    const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
    if (isWalkable(px, pz, 0.8)) return { x: px, z: pz };
  }
  return null;
}
const crates: Crate[] = [];
const lootSpots: { pos: Vec2; region: string; indoor: boolean }[] = [];
for (const b of BUILDINGS) {
  if (!b.accessible) continue;
  const n = b.w * b.d > 120 ? 4 : 2;
  for (let i = 0; i < n; i++) {
    const px = b.x + (rng.next() - 0.5) * (b.w - 2.4), pz = b.z + (rng.next() - 0.5) * (b.d - 2.4);
    if (isWalkable(px, pz, 0.5)) lootSpots.push({ pos: { x: px, z: pz }, region: b.region, indoor: true });
  }
  const cp = { x: b.x + (rng.next() - 0.5) * (b.w - 3), z: b.z + (rng.next() - 0.5) * (b.d - 3) };
  if (isWalkable(cp.x, cp.z, 0.7)) crates.push({ id: crates.length, pos: cp, region: b.region });
}
for (const g of REGIONS) {
  const n = g.id === 'military' || g.id === 'industrial' || g.id === 'harbor' ? 7 : 5;
  for (let i = 0; i < n; i++) { const p = findNear(g.center.x, g.center.z, g.radius); if (p) lootSpots.push({ pos: p, region: g.id, indoor: false }); }
  const c = findNear(g.center.x, g.center.z, g.radius * 0.8); if (c) crates.push({ id: crates.length, pos: c, region: g.id });
}
// wilderness loot so nobody spawns far from a weapon
for (let i = 0; i < 40; i++) {
  const a = rng.next() * Math.PI * 2, d = Math.sqrt(rng.next()) * ISLAND_R * 0.85;
  const p = findNear(Math.cos(a) * d, Math.sin(a) * d, 6, 8); if (p) lootSpots.push({ pos: p, region: 'wild', indoor: false });
}
// spawn points: ring-balanced, > 32, minimum separation 14m
const spawns: Vec2[] = [];
for (let tries = 0; tries < 6000 && spawns.length < 56; tries++) {
  const a = rng.next() * Math.PI * 2, d = 25 + Math.sqrt(rng.next()) * (ISLAND_R * 0.82 - 25);
  const x = Math.cos(a) * d, z = Math.sin(a) * d;
  if (!isWalkable(x, z, 1.0) || insideBuilding(x, z) >= 0 || heightAt(x, z) < 0.8) continue;
  if (spawns.some((s) => Math.hypot(s.x - x, s.z - z) < 14)) continue;
  spawns.push({ x, z });
}

export const MAP = {
  seed: MAP_SEED,
  radius: ISLAND_R,
  regions: REGIONS,
  river: RIVER,
  riverHalfWidth: RIVER_HALF,
  roads: ROADS,
  bridges: BRIDGES,
  buildings: BUILDINGS,
  obstacles: OBSTACLES,
  aabbs: AABBS,
  circles: CIRCLES,
  crates,
  lootSpots,
  spawns,
  /** Valid zone end-centers: land, not water, reachable. */
  zoneCenters: REGIONS.filter((r) => r.id !== 'radar').map((r) => r.center),
};
