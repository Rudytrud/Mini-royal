// The single source of truth for the island layout. Both the simulation (collision, LOS,
// spawns, loot) and the renderer (meshes) read this. It is deterministic (fixed MAP_SEED).
// Coordinates: meters, island centered at (0,0), north = -z, east = +x. Water level y = 0.
//
// FROZEN API (other modules depend on these names/shapes):
//   MAP, heightAt, isWater, onBridge, isWalkable, blockersNear, segmentBlocked,
//   buildingWalls, insideBuilding, distToRoad, coastRadius, Aabb, Building, Obstacle, Region.

import { Rng, fbm } from './rng';
import type { Vec2 } from './types';
import { PROP_SPECS, type PropKind } from './props';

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
export type ObstacleKind = 'container' | 'crates' | 'wall' | 'fence' | 'rock' | 'tree' | 'pine' | 'hay' | 'barrel' | 'sandbags' | 'crane' | 'silo' | 'tank' | PropKind;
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
/** Harbor quay deck (concrete platform built along the west harbor waterfront): fighters/loot stand on it. */
export const QUAY_DECK_Y = 1.78;
const QUAY_Z0 = 94, QUAY_Z1 = 134.5;
const quayShore = new Map<number, number>();
function quayShoreX(z: number): number {
  const k = Math.round(z * 2);
  let v = quayShore.get(k);
  if (v === undefined) { v = NaN; for (let x = 34; x > -12; x -= 0.1) if (heightAt(x, k / 2) < 0.05) { v = x + 0.05; break; } quayShore.set(k, v); }
  return v;
}
export function onQuay(x: number, z: number): boolean {
  if (z < QUAY_Z0 || z > QUAY_Z1) return false;
  const sx = quayShoreX(z);
  return !isNaN(sx) && x >= sx - 0.2 && x <= sx + 7.5 && heightAt(x, z) < QUAY_DECK_Y;
}
export function surfaceY(x: number, z: number): number {
  const b = onBridge(x, z); const h = heightAt(x, z);
  if (b) return Math.max(h, b.deckY);
  if (onQuay(x, z)) return QUAY_DECK_Y;
  return Math.max(h, WATER_Y - 0.2);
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
box('sandbags', 'military', 90, -79, 6, 1.2, 1.1); box('sandbags', 'military', 100, -78, 1.2, 6, 1.1);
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
box('wall', 'coastal', -98, 98, 8, 0.6, 1.4, 0, true, 0xa79f8f); box('crates', 'coastal', -70, 81, 2.0, 2.0, 1.2);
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

// ================================================================ ENVIRONMENT DRESSING (enrichment update)
// Curated, region-specific compositions of SOLID props (see src/shared/props.ts for footprints/classes).
// Placed AFTER the natural scatter and with their own RNG so existing trees/rocks keep their positions.
// Decorative (no-collision) detail lives in the renderer, not here.
/** Place a solid prop from PROP_SPECS. rot must be 0 or PI/2. Returns false if the spot is not clear. */
export function prop(kind: PropKind, region: string, x: number, z: number, rot = 0, variant = 0, color?: number): boolean {
  const sp = PROP_SPECS[kind];
  O.push({ kind, region, x, z, w: sp.w, d: sp.d, r: 0, h: sp.h, rot, los: sp.los, color, variant });
  return true;
}
// --- DRESSING START (layout agent owns everything between these markers) ---
// Layout agent. Every placement goes through put(), which only accepts a spot that is on dry land,
// inside the island, off bridges and driving lanes (parked vehicles may use the outer ~1.2 m of the
// road), outside every door approach (3.5 m), and either flush (<=0.3 m, sealed) or >= 2.2 m away
// from every other collider/building (no fighter traps). Rejected spots are recorded, not placed.
const DR = new Rng(MAP_SEED + 7); // dedicated RNG: never touches the shared `rng`
export const DRESSING_REJECTS: { kind: PropKind; region: string; x: number; z: number; why: string }[] = [];
const VEHICLES = new Set<string>(['car', 'pickup', 'van', 'delivery_truck', 'jeep', 'mil_truck']);
let LAST: DrBox | null = null; // footprint of the last placed prop (for flush attachments)
const DR_GAP = 2.2, DR_FLUSH = 0.3, DR_ROAD_PARK = 1.2, DR_DOOR = 3.5;
type DrBox = { x0: number; x1: number; z0: number; z1: number };
function drFoot(kind: PropKind, x: number, z: number, rot: number): DrBox {
  const sp = PROP_SPECS[kind]; const t = Math.abs(Math.sin(rot)) > 0.5;
  const w = t ? sp.d : sp.w, d = t ? sp.w : sp.d;
  return { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 };
}
function drBoxGap(a: DrBox, b: DrBox): number {
  const dx = Math.max(a.x0 - b.x1, b.x0 - a.x1), dz = Math.max(a.z0 - b.z1, b.z0 - a.z1);
  if (dx < 0 && dz < 0) return Math.max(dx, dz); // overlap (negative)
  return Math.hypot(Math.max(0, dx), Math.max(0, dz));
}
function drObsBox(o: Omit<Obstacle, 'id'>): DrBox {
  const t = Math.abs(Math.sin(o.rot)) > 0.5; const w = t ? o.d : o.w, d = t ? o.w : o.d;
  return { x0: o.x - w / 2, x1: o.x + w / 2, z0: o.z - d / 2, z1: o.z + d / 2 };
}
/** Door approach box (3.5 m deep, door width + 2 m) of an accessible building. */
export function doorApproach(b: Building): DrBox {
  const hw = b.doorW / 2 + 1;
  if (b.door === 'n') return { x0: b.x - hw, x1: b.x + hw, z0: b.z - b.d / 2 - DR_DOOR, z1: b.z - b.d / 2 };
  if (b.door === 's') return { x0: b.x - hw, x1: b.x + hw, z0: b.z + b.d / 2, z1: b.z + b.d / 2 + DR_DOOR };
  if (b.door === 'w') return { x0: b.x - b.w / 2 - DR_DOOR, x1: b.x - b.w / 2, z0: b.z - hw, z1: b.z + hw };
  return { x0: b.x + b.w / 2, x1: b.x + b.w / 2 + DR_DOOR, z0: b.z - hw, z1: b.z + hw };
}
function drSamples(f: DrBox, step = 0.6): [number, number][] {
  const out: [number, number][] = [];
  const nx = Math.max(1, Math.ceil((f.x1 - f.x0) / step)), nz = Math.max(1, Math.ceil((f.z1 - f.z0) / step));
  for (let i = 0; i <= nx; i++) for (let k = 0; k <= nz; k++) out.push([f.x0 + ((f.x1 - f.x0) * i) / nx, f.z0 + ((f.z1 - f.z0) * k) / nz]);
  return out;
}
const DRESSING_START_LEN = O.length;
/** Mirrors the orchestrator fix-up after DRESSING END (scatter trees under the camo net / on the quay are removed). */
function doomedTree(o: Omit<Obstacle, 'id'>): boolean {
  if (o.kind !== 'tree' && o.kind !== 'pine') return false;
  return (o.x > 65 && o.x < 86 && o.z > -68 && o.z < -49) || (Math.hypot(o.x - 22, o.z - 122) < 26 && heightAt(o.x, o.z) < 2.4);
}
/** While >= 0, gaps to obstacles from this index on (the current cluster) are not checked — the cluster is
 *  re-checked as a whole by cluster(), where a narrow gap is fine only if another member fills it. */
let DR_GROUP = -1;
function cluster(region: string, build: () => void): void {
  const n0 = O.length; DR_GROUP = n0; build(); DR_GROUP = -1;
  for (let i = n0; i < O.length; i++) {
    const a = drObsBox(O[i]);
    for (let k = n0; k < O.length; k++) {
      if (k === i) continue;
      const b = drObsBox(O[k]), g = drBoxGap(a, b);
      const stacked = O[i].kind === 'container' && O[k].kind === 'container' && a.x0 === b.x0 && a.z0 === b.z0;
      if (g < 0.02 && !stacked) { DRESSING_REJECTS.push({ kind: O[i].kind as PropKind, region, x: O[i].x, z: O[i].z, why: 'cluster overlap' }); O.length = n0; return; }
      if (g > DR_FLUSH && g < DR_GAP && !drGapFilled(a, b)) { DRESSING_REJECTS.push({ kind: O[i].kind as PropKind, region, x: O[i].x, z: O[i].z, why: `cluster gap ${g.toFixed(2)} to ${O[k].kind}` }); O.length = n0; return; }
    }
  }
}
/** Paved plazas/lanes checked against the 50° camera shots (cobble that the distance rule below misses). */
const PAVED: DrBox[] = [
  { x0: -100, x1: -58, z0: 77.5, z1: 83.5 }, { x0: -81, x1: -75, z0: 83, z1: 100 }, { x0: -64, x1: -56, z0: 80.5, z1: 91 }, // Coastal Town
  { x0: -97, x1: -80, z0: -77, z1: -70.5 }, // Industrial yard parking bays
];
const STREET_CARS = new Set<string>(['car', 'pickup', 'van']);
/** Cars/pickups/vans must sit on a road shoulder or a paved driveway (within 4.5 m of a house) — never on a lawn. */
export function carOnPavement(f: DrBox): boolean {
  let road = Infinity; for (const [sx, sz] of drSamples(f)) road = Math.min(road, distToRoad(sx, sz));
  if (road <= 0.3) return true;
  if (PAVED.some((p) => f.x0 >= p.x0 && f.x1 <= p.x1 && f.z0 >= p.z0 && f.z1 <= p.z1)) return true;
  // driveway: the whole footprint within 4.5 m of a house wall (town cobble reaches ~3–5 m out)
  for (const b of BUILDINGS) {
    if (b.style !== 'house') continue;
    const far = Math.max(Math.abs(f.x0 - b.x), Math.abs(f.x1 - b.x)) - b.w / 2, farZ = Math.max(Math.abs(f.z0 - b.z), Math.abs(f.z1 - b.z)) - b.d / 2;
    if (drBoxGap(f, { x0: b.x - b.w / 2, x1: b.x + b.w / 2, z0: b.z - b.d / 2, z1: b.z + b.d / 2 }) <= 2.5 && Math.max(far, farZ) <= 4.5) return true;
  }
  return false;
}
/** Mid-point of the shortest segment between two boxes. */
function drGapMid(a: DrBox, b: DrBox): [number, number] {
  const ax = (lo0: number, hi0: number, lo1: number, hi1: number) => hi0 < lo1 ? (hi0 + lo1) / 2 : hi1 < lo0 ? (hi1 + lo0) / 2 : (Math.max(lo0, lo1) + Math.min(hi0, hi1)) / 2;
  return [ax(a.x0, a.x1, b.x0, b.x1), ax(a.z0, a.z1, b.z0, b.z1)];
}
/** A narrow gap between a and b is not a trap if a third collider (box) fills its middle. */
function drGapFilled(a: DrBox, b: DrBox): boolean {
  const [mx, mz] = drGapMid(a, b), m = { x0: mx, x1: mx, z0: mz, z1: mz };
  for (const o of O) if (o.r === 0 && drBoxGap(m, drObsBox(o)) <= DR_FLUSH) { const q = drObsBox(o); if (drBoxGap(q, a) <= DR_FLUSH && drBoxGap(q, b) <= DR_FLUSH) return true; }
  return false;
}
/** Why a footprint box cannot go here (or null). `veh`: may use the outer road shoulder. */
function drWhyBox(f: DrBox, veh: boolean, opts: { bank?: boolean; skip?: (o: Omit<Obstacle, 'id'>) => boolean } = {}): string | null {
  let hMin = Infinity, hMax = -Infinity, road = Infinity;
  for (const [sx, sz] of drSamples(f)) {
    if (Math.hypot(sx, sz) > coastRadius(Math.atan2(sz, sx)) - 2) return 'outside island';
    if (onBridge(sx, sz)) return 'bridge';
    const h = heightAt(sx, sz);
    if (isWater(sx, sz) || h < (opts.bank ? 0.2 : 0.5)) return 'water';
    hMin = Math.min(hMin, h); hMax = Math.max(hMax, h);
    road = Math.min(road, distToRoad(sx, sz));
  }
  if (hMax - hMin > (veh ? 0.9 : 1.3)) return 'slope';
  if (road < (veh ? -DR_ROAD_PARK : 0.4)) return 'road';
  for (const b of BUILDINGS) {
    const g = drBoxGap(f, { x0: b.x - b.w / 2, x1: b.x + b.w / 2, z0: b.z - b.d / 2, z1: b.z + b.d / 2 });
    if (g < 0.02) return 'building';
    if (g > DR_FLUSH && g < DR_GAP) return 'gap-building';
    if (b.accessible && drBoxGap(f, doorApproach(b)) < 0.02) return 'door';
  }
  for (let i = 0; i < O.length; i++) {
    const o = O[i];
    if (doomedTree(o)) continue;
    if (DR_GROUP >= 0 && i >= DR_GROUP && o.r === 0) { if (drBoxGap(f, drObsBox(o)) < 0.02) return 'overlap ' + o.kind; continue; }
    let g: number;
    if (o.r > 0) {
      const r = o.kind === 'tree' || o.kind === 'pine' ? Math.min(o.r, 0.5) : o.r;
      const qx = Math.max(f.x0, Math.min(o.x, f.x1)), qz = Math.max(f.z0, Math.min(o.z, f.z1));
      g = Math.hypot(o.x - qx, o.z - qz) - r;
    } else g = drBoxGap(f, drObsBox(o));
    if (g < 0.02) return 'overlap ' + o.kind;
    if (g > DR_FLUSH && g < DR_GAP && !(o.r === 0 && drGapFilled(f, drObsBox(o)))) return 'gap ' + o.kind;
  }
  return null;
}
function drWhy(kind: PropKind, x: number, z: number, rot: number, opts: { bank?: boolean } = {}): string | null {
  const f = drFoot(kind, x, z, rot);
  if (STREET_CARS.has(kind) && !carOnPavement(f)) return 'car on lawn';
  return drWhyBox(f, VEHICLES.has(kind), opts);
}
/** Shipping container (2.5 x 6.1, along z if alongZ), optionally stacked 2-high using the
 *  original harbor convention: a second entry with the SAME footprint, variant 1, h 5.2. */
function container(region: string, x: number, z: number, alongZ: boolean, two: boolean, color: number, color2 = color): boolean {
  const w = alongZ ? 2.5 : 6.1, d = alongZ ? 6.1 : 2.5;
  const f = { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 };
  const why = drWhyBox(f, false);
  if (why) { DRESSING_REJECTS.push({ kind: 'pallet_stack', region, x, z, why: 'container: ' + why }); return false; }
  box('container', region, x, z, w, d, 2.6, 0, true, color);
  if (two) box('container', region, x, z, w, d, 5.2, 0, true, color2, 1);
  LAST = f; return true;
}
/** Sandbag wall segment (existing 'sandbags' kind, h 1.1) — used to ring the ammo pile. */
function sandbags(region: string, x: number, z: number, w: number, d: number): boolean {
  const f = { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 };
  const why = drWhyBox(f, false);
  if (why) { DRESSING_REJECTS.push({ kind: 'ammo_stack', region, x, z, why: 'sandbags: ' + why }); return false; }
  box('sandbags', region, x, z, w, d, 1.1); LAST = f; return true;
}
/** Place if the spot passes every rule; otherwise record the reject. */
function place(kind: PropKind, region: string, x: number, z: number, rot: number, variant: number): boolean {
  LAST = drFoot(kind, x, z, rot); return prop(kind, region, x, z, rot, variant);
}
function put(kind: PropKind, region: string, x: number, z: number, rot = 0, variant = 0, opts: { bank?: boolean } = {}): boolean {
  const why = drWhy(kind, x, z, rot, opts);
  if (why) { DRESSING_REJECTS.push({ kind, region, x, z, why }); return false; }
  return place(kind, region, x, z, rot, variant);
}
/** Footprint box of the building whose centre is (x,z) — anchor for flush placements. */
function bld(x: number, z: number): DrBox {
  const b = BUILDINGS.find((q) => q.x === x && q.z === z)!;
  return { x0: b.x - b.w / 2, x1: b.x + b.w / 2, z0: b.z - b.d / 2, z1: b.z + b.d / 2 };
}
/** Place flush (0.1 m) against `ref` (default: last placed) on side s; `along` shifts along that face. */
function att(kind: PropKind, region: string, s: 'n' | 's' | 'e' | 'w', along = 0, rot = 0, ref: DrBox | null = LAST, variant = 0): boolean {
  if (!ref) return false;
  const f = drFoot(kind, 0, 0, rot), hw = f.x1, hd = f.z1;
  const cx = (ref.x0 + ref.x1) / 2, cz = (ref.z0 + ref.z1) / 2;
  const x = s === 'e' ? ref.x1 + 0.1 + hw : s === 'w' ? ref.x0 - 0.1 - hw : cx + along;
  const z = s === 's' ? ref.z1 + 0.1 + hd : s === 'n' ? ref.z0 - 0.1 - hd : cz + along;
  return put(kind, region, x, z, rot, variant);
}
/** Try the exact spot, then up to `tries` jittered spots within `rad` m (seeded). */
function putNear(kind: PropKind, region: string, x: number, z: number, rot: number, rad: number, tries = 40, variant = 0, opts: { bank?: boolean } = {}): boolean {
  if (!drWhy(kind, x, z, rot, opts)) return place(kind, region, x, z, rot, variant);
  for (let i = 0; i < tries; i++) {
    const a = DR.next() * Math.PI * 2, d = rad * Math.sqrt(DR.next());
    const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
    if (!drWhy(kind, px, pz, rot, opts)) return place(kind, region, px, pz, rot, variant);
  }
  DRESSING_REJECTS.push({ kind, region, x, z, why: drWhy(kind, x, z, rot, opts) ?? 'no spot' }); return false;
}
/** Parked vehicle: slide from (x,z) along (dx,dz) (unit, axis-aligned) until it sits on the outer road shoulder. */
function park(kind: PropKind, region: string, x: number, z: number, dx: number, dz: number, variant = 0): boolean {
  const r = dx !== 0 ? Math.PI / 2 : 0; // sliding across x => the road runs along z => car length along z
  for (let s = 0; s < 60; s++) {
    const px = x + dx * s * 0.1, pz = z + dz * s * 0.1;
    const f = drFoot(kind, px, pz, r);
    let road = Infinity; for (const [sx, sz] of drSamples(f)) road = Math.min(road, distToRoad(sx, sz));
    if (road >= -1.1) return put(kind, region, px, pz, r, variant);
  }
  DRESSING_REJECTS.push({ kind, region, x, z, why: 'no shoulder' }); return false;
}
const H = Math.PI / 2;


/** Dumpster flush against a building face at `along`, with `bins` trash bins flush beside it (sign = side). */
function dumpBins(region: string, b: DrBox, side: 'n' | 's' | 'e' | 'w', along: number, bins: number): void {
  const rot = side === 'e' || side === 'w' ? H : 0;
  if (!att('dumpster', region, side, along, rot, b)) return;
  for (let k = 0; k < Math.abs(bins); k++) att('bin', region, side, along + (k % 2 ? -1 : 1) * Math.sign(bins) * (1.0 + 0.1 + 0.35), 0, b, k);
}

// ---------------- River Town
// main street (x = -12): cars parallel-parked on both shoulders; north road (z = -45) curb lane
park('car', 'rivertown', -12, -3.5, -1, 0, 0); park('car', 'rivertown', -12, -10.5, -1, 0, 2); park('car', 'rivertown', -12, -17.5, -1, 0, 3);
park('pickup', 'rivertown', -12, -19, 1, 0); park('car', 'rivertown', -12, -1.5, 1, 0, 1);
park('car', 'rivertown', -2, -45, 0, -1, 1); park('van', 'rivertown', 5, -45, 0, -1);
// delivery van in the corner-house driveway, unloading pallets
put('van', 'rivertown', 3.3, -36, H, 0); att('pallet_stack', 'rivertown', 's', 0, 0);
// side alleys: dumpster + bins against the street-facing (south) walls, clear of the doors
dumpBins('rivertown', bld(-26, -12), 's', -2, -1); dumpBins('rivertown', bld(-22, -32), 's', -3.2, -1); dumpBins('rivertown', bld(-2, -10), 's', 1, 1);
att('elecbox', 'rivertown', 'e', -2.5, H, bld(-22, -32));
// T-junction checkpoint (main street meets the north road): jersey barriers on the corners
putNear('barrier', 'rivertown', -9.5, -49.2, 0, 1.5); att('barrier', 'rivertown', 'w', 0, 0);
putNear('barrier', 'rivertown', -15.6, -39.5, H, 1.5);
// garden at the south house: low wall + firewood
att('gardenwall', 'rivertown', 's', 0, 0, bld(-24, 4)); att('woodpile', 'rivertown', 'w', 0, H, bld(-24, 4));

// ---------------- Coastal Town (all on the south/street side of the houses, in view of the 50° camera)
park('car', 'coastal', -83, 64.5, -1, 0, 1);                              // parallel on the approach road
put('pickup', 'coastal', -96, 82.25, 0, 0);                                  // plaza strip in front of house A
put('car', 'coastal', -79, 95.2, H, 2);                                     // parked along the cobbled lane past house D
put('van', 'coastal', -59.5, 86, H, 0); att('pallet_stack', 'coastal', 's', 0, 0); // van unloading behind the plaza
// HERO VIGNETTE (centre of the coastal-street camera): café terrace / barricade across the plaza lawn —
// a delivery van parked on the cobbles in front of house B, and two staggered barrier pairs with planter
// ends on the lawn, giving the open plaza real mid-field cover with ≥2.2 m lanes between pieces
put('van', 'coastal', -76.3, 80.7, 0, 1);
put('barrier', 'coastal', -88.0, 89, 0); att('barrier', 'coastal', 'e', 0, 0); att('planter', 'coastal', 'e', 0, H);
att('planter', 'coastal', 'w', 0, H, drFoot('barrier', -88.0, 89, 0));
put('barrier', 'coastal', -81.2, 86.5, 0); att('barrier', 'coastal', 'e', 0, 0);
// curb clusters per house
dumpBins('coastal', bld(-58, 76), 's', 2, -1); dumpBins('coastal', bld(-84, 104), 'n', 0, 2); dumpBins('coastal', bld(-106, 106), 'e', -2, 1);
att('planter', 'coastal', 's', -2, 0, bld(-92, 74)); att('planter', 'coastal', 'e', 0);
att('planter', 'coastal', 's', -2.5, 0, bld(-70, 88));
att('dumpster', 'coastal', 's', 2.6, 0, bld(-70, 88)); att('bin', 'coastal', 's', 1.15, 0, bld(-70, 88));
att('planter', 'coastal', 's', 3.2, 0, bld(-76, 72));
att('elecbox', 'coastal', 'w', 0, H, bld(-84, 104)); att('woodpile', 'coastal', 'n', 0, 0, bld(-106, 106));

// ---------------- Military Base — three vignettes (all inside the military camera's view except the motor pool)
// (a) west-gate checkpoint: guard posts on both gate jambs, a barrier pair beside the inbound lane,
//     and a cargo truck waiting on the lane's shoulder inside the gate
put('guardpost', 'military', 67.5, -87); put('guardpost', 'military', 67.5, -69.8);
put('barrier', 'military', 69.0, -87.0, H); att('barrier', 'military', 'n', 0, H);
put('mil_truck', 'military', 72.05, -72.0, H, 1);
// (b) ammo dump east of the helipad: ammo stacks + pallet stacks packed inside a sandbag ring
//     (existing sandbags form the east side; new walls N, W, S)
cluster('military', () => {
  sandbags('military', 97.9, -81.7, 5.4, 1.2); sandbags('military', 95.8, -78.525, 1.2, 4.95); sandbags('military', 97.25, -75.35, 4.1, 1.2);
  put('ammo_stack', 'military', 98.675, -79.8, H); put('ammo_stack', 'military', 98.675, -77.3, H);
  for (const pz of [-80.35, -79.1, -77.85, -76.6]) put('pallet_stack', 'military', 97.25, pz, 0);
});
// tent row beside the ammo dump: 3 tents, an ammo stack in front of each
for (const tx of [104.9, 111.15, 117.4]) { put('tent', 'military', tx, -81.8, H); att('ammo_stack', 'military', 's', 0, 0); }
// (c) motor pool: jeep + two trucks lined up nose-out (fronts aligned on z = -62.5) under a camo net
//     held by 4 poles (variant 1 = net group 1), fuel drums at the first truck's tail
put('jeep', 'military', 69.5, -60.5, H); put('mil_truck', 'military', 74.0, -59, H); att('fuel_drums', 'military', 's', 0);
put('mil_truck', 'military', 79.0, -59, H);
put('camo_net', 'military', 69.5, -64.9, 0, 1); put('camo_net', 'military', 81.4, -64.9, 0, 1);
put('camo_net', 'military', 69.5, -53.1, 0, 1); put('camo_net', 'military', 81.4, -53.1, 0, 1);
// south road entry: guard post + barriers
put('guardpost', 'military', 98.0, -56.5); put('barrier', 'military', 96.5, -56.5, H);
put('barrier', 'military', 88.2, -54, H); att('barrier', 'military', 's', 0, H);

// ---------------- Industrial
// box trucks backed up beside the loading doors
// (both >= 1 m clear of the overhead pipe racks drawn by clutter.ts)
att('delivery_truck', 'industrial', 's', 6.5, H, bld(-96, -86)); att('delivery_truck', 'industrial', 's', -4, H, bld(-70, -92));
// staff car in a painted bay (bays: lines x = -96..-81 step 3, z -76.5..-71.5), clear of the loading door
put('car', 'industrial', -94.5, -73.3, H, 3);
// forklift working a pallet stack + netted cargo, against the 2-high container east of the bays (off the stall paint)
const IC = { x0: -83.05, x1: -76.95, z0: -71.25, z1: -68.75 };
att('pallet_stack', 'industrial', 's', 2.0, 0, IC); att('forklift', 'industrial', 'w', 0, 0);
// alley between warehouse 1 and the container row: second forklift + pallets
put('forklift', 'industrial', -104, -97, 0); put('pallet_stack', 'industrial', -95, -97.0); att('pallet_stack', 'industrial', 'e', 0);
// storage racks + dumpster along the warehouse walls
att('rack', 'industrial', 'e', 1.6, H, bld(-96, -86)); att('rack', 'industrial', 's', 0, H);
att('rack', 'industrial', 'e', -5.5, H, bld(-70, -92)); att('dumpster', 'industrial', 'w', -3, H, bld(-70, -92));
att('generator', 'industrial', 'w', -4, H, bld(-96, -86));
// office: generator + electrical cabinet against its walls; tool shed + firewood; drums against the tank
att('generator', 'industrial', 's', 0, 0, bld(-104, -62)); att('elecbox', 'industrial', 'e', 2, 0, bld(-104, -62));
put('shed_small', 'industrial', -116, -68, 0); att('woodpile', 'industrial', 'e', 0, H);
put('fuel_drums', 'industrial', -113.5, -80.5, 0);
// container stacks south of the yard: two staggered 2-high stacks (one colour each) forming a lane
container('industrial', -95.5, -65.8, true, true, CONTAINER_COLORS[3], CONTAINER_COLORS[3]);
container('industrial', -90.7, -64.5, true, true, CONTAINER_COLORS[1], CONTAINER_COLORS[1]);
// staff parking on the north curb of the yard road (z = -58)
park('car', 'industrial', -62, -58, 0, -1, 0); park('pickup', 'industrial', -72, -58, 0, -1); park('car', 'industrial', -56, -58, 0, 1, 2);

// ---------------- Harbor quay
// container block between the cranes: two 2-high stacks; fuel drums against it
container('harbor', 45.55, 123.6, false, true, CONTAINER_COLORS[2], CONTAINER_COLORS[2]);
container('harbor', 45.55, 121.0, false, true, CONTAINER_COLORS[2], CONTAINER_COLORS[2]);
att('fuel_drums', 'harbor', 'e', 0.2, 0);
// quay stack by the pier head, with a forklift loading a pallet pair beside it
container('harbor', 48.65, 135.5, false, true, CONTAINER_COLORS[5], CONTAINER_COLORS[5]);
const QB = LAST;
att('pallet_stack', 'harbor', 's', -2, 0, QB); att('pallet_stack', 'harbor', 'e', 0); att('forklift', 'harbor', 'e', 0, 0);
// container yard north of the bay outline: two staggered rows of stacks (one colour per row) forming
// zig-zag lanes and flanking routes toward the warehouse; a forklift with pallets works the east row
container('harbor', 16.5, 114.5, true, true, CONTAINER_COLORS[1], CONTAINER_COLORS[1]);   // west row
container('harbor', 23.0, 110.0, true, true, CONTAINER_COLORS[0], CONTAINER_COLORS[0]);   // east row, staggered
const HE1 = LAST;
container('harbor', 23.0, 119.5, true, false, CONTAINER_COLORS[0]);
att('pallet_stack', 'harbor', 'e', -1.5, H, HE1); att('forklift', 'harbor', 'e', 0, 0);
// harbour van parked at the end of the access road, by the container yard
park('van', 'harbor', 14.0, 99, 1, 0, 2);
// west quay: forklift with pallets, cargo-net piles
put('forklift', 'harbor', 21, 135.5, 0); att('pallet_stack', 'harbor', 'e', 0); att('pallet_stack', 'harbor', 'e', 0); att('pallet_stack', 'harbor', 'n', 0);
put('cargo_net', 'harbor', 29.5, 137.2); att('cargo_net', 'harbor', 'e', 0);
put('cargo_net', 'harbor', 52, 133.0); att('cargo_net', 'harbor', 'n', 0);
// box truck backed up to the warehouse (rear against the north wall)
att('delivery_truck', 'harbor', 'n', -1.7, H, bld(40, 112));
// shed: pallets against its wall; warehouse: rack against its east wall
att('pallet_stack', 'harbor', 'e', 1, H, bld(57, 108)); att('pallet_stack', 'harbor', 'n', 0, H);
att('rack', 'harbor', 'e', 2, H, bld(40, 112));

// beached rowboats on the muddy banks (river mouth, harbor bay, coves)
function beach(region: string, x: number, z: number, rad: number, n: number): void {
  for (let k = 0; k < n; k++) {
    let ok = false;
    for (let i = 0; i < 300 && !ok; i++) {
      const a = DR.next() * Math.PI * 2, d = rad * Math.sqrt(DR.next());
      const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      const rot = DR.next() < 0.5 ? 0 : H;
      if (heightAt(px, pz) > 1.6) continue;
      if (onQuay(px, pz) || (pz > 92 && pz < 136 && px > 0 && px < 34)) continue; // quay deck / quay boat fix-up zone
      let wet = false; for (let q = 0; q < 8 && !wet; q++) { const b = (q / 8) * Math.PI * 2; if (isWater(px + Math.cos(b) * 4.5, pz + Math.sin(b) * 4.5)) wet = true; }
      if (!wet) continue;
      if (!drWhy('boat_beached', px, pz, rot, { bank: true })) { place('boat_beached', region, px, pz, rot, k); ok = true; }
    }
    if (!ok) DRESSING_REJECTS.push({ kind: 'boat_beached', region, x, z, why: 'no bank spot' });
  }
}
beach('harbor', 60, 152, 14, 1); beach('coastal', -110, 125, 18, 1); beach('bridge', 4, 62, 12, 1); beach('wild', -40, 155, 25, 1);

// ---------------- Farmland: tractor by the fields, shed, woodpile, farm pickup on the road shoulder
put('tractor', 'farmland', 100, 40, 0); put('tractor', 'farmland', 70, 12, H);
putNear('shed_small', 'farmland', 124, 10, H, 4); att('woodpile', 'farmland', 'w', 0, H, bld(84, 2));
att('woodpile', 'farmland', 'e', -1.2, H, bld(118, 22)); att('fuel_drums', 'farmland', 'e', 1.1, 0, bld(118, 22));
park('pickup', 'farmland', 92.3, -10, -1, 0); att('generator', 'farmland', 'n', 3, 0, bld(104, -2));

// ---------------- Woodlands: fallen logs, stumps, rock formations, one campsite in a clearing
{
  const W = R('woodlands');
  // campsite: first seeded clearing where the whole composition fits (fire ring, tent, woodpile, sitting log)
  const parts: [PropKind, number, number, number][] = [['campfire_site', 0, 0, 0], ['tent', 5.1, -0.5, H], ['woodpile', -0.6, 3.5, 0]];
  let camped = false;
  for (let i = 0; i < 800 && !camped; i++) {
    const a = DR.next() * Math.PI * 2, d = W.radius * 1.2 * Math.sqrt(DR.next());
    const cx = W.center.x + Math.cos(a) * d, cz = W.center.z + Math.sin(a) * d;
    if (distToRoad(cx, cz) < 8) continue;
    const n0 = O.length; let ok = true;
    for (const [k, ox, oz, r] of parts) { if (drWhy(k, cx + ox, cz + oz, r)) { ok = false; break; } place(k, 'woodlands', cx + ox, cz + oz, r, 0); }
    if (ok) camped = true; else O.length = n0; // roll back a partial composition
  }
  if (!camped) DRESSING_REJECTS.push({ kind: 'campfire_site', region: 'woodlands', x: W.center.x, z: W.center.z, why: 'no clearing' });
  const want: [PropKind, number][] = [['log', 10], ['stump', 14], ['rock_cluster', 6]];
  for (const [kind, n] of want) {
    let got = 0;
    for (let i = 0; i < 600 && got < n; i++) {
      const a = DR.next() * Math.PI * 2, d = W.radius * 1.05 * Math.sqrt(DR.next());
      const x = W.center.x + Math.cos(a) * d, z = W.center.z + Math.sin(a) * d, rot = DR.next() < 0.5 ? 0 : H;
      if (!drWhy(kind, x, z, rot)) { place(kind, 'woodlands', x, z, rot, DR.int(0, 3)); got++; }
    }
    if (got < n) DRESSING_REJECTS.push({ kind, region: 'woodlands', x: W.center.x, z: W.center.z, why: `only ${got}/${n}` });
  }
}

// ---------------- open fields: sparse storytelling only (keep long sight-lines open, brief §7)
park('pickup', 'wild', 94.5, -36, 1, 0, 1);         // abandoned on the farm–base road shoulder
putNear('rock_cluster', 'wild', -45, 14, 0, 6, 40, 1); putNear('shed_small', 'wild', -58, 32, 0, 6); att('woodpile', 'wild', 'e', 0, H);
putNear('rock_cluster', 'wild', 52, 70, H, 6, 40, 2);
park('car', 'wild', -96, -32, 1, 0, 2);            // broken-down car on the west ring road
putNear('rock_cluster', 'wild', 140, -40, 0, 6); putNear('rock_cluster', 'wild', -60, -124, H, 6, 40, 1);
putNear('shed_small', 'wild', 140, 60, 0, 6); putNear('rock_cluster', 'wild', -140, 80, H, 6);
// Radar Peak service: generator against the radar housing, fuel drums against the generator
att('generator', 'radar', 'e', 0, H, bld(5, -130)); att('fuel_drums', 'radar', 'e', 2.1, 0, bld(5, -130));
// quarry: forklift + pallets, generator
putNear('forklift', 'quarry', 86, 72, 0, 5); att('pallet_stack', 'quarry', 'w', 0); putNear('generator', 'quarry', 106, 72, 0, 5);
// Central Bridge approaches: jersey-barrier checkpoint on the east shoulders
putNear('barrier', 'bridge', 31, 35.5, 0, 2.5); putNear('barrier', 'bridge', 31, 45.5, 0, 2.5);
/** Number of obstacles this section added: they are the LAST DRESSING_COUNT entries of OBSTACLES
 *  (later fix-ups only remove scatter trees that come before this section). */
export const DRESSING_COUNT = O.length - DRESSING_START_LEN;
/** Identity keys of every obstacle this section added (robust to later fix-ups that splice O). */
export const DRESSING_KEYS = new Set(O.slice(DRESSING_START_LEN).map((o) => dressingKey(o)));
export function dressingKey(o: { kind: string; x: number; z: number; h: number }): string { return `${o.kind}@${o.x.toFixed(3)},${o.z.toFixed(3)},${o.h}`; }
// --- DRESSING END ---
// Orchestrator fix-up: drop original-scatter trees that ended up under the motor-pool camo net or on the harbor quay concrete.
for (let i = O.length - 1; i >= 0; i--) {
  const o = O[i];
  if (o.kind !== 'tree' && o.kind !== 'pine') continue;
  const underNet = o.x > 65 && o.x < 86 && o.z > -68 && o.z < -49;
  const onQuayConcrete = Math.hypot(o.x - 22, o.z - 122) < 26 && heightAt(o.x, o.z) < 2.4;
  if (underNet || onQuayConcrete) O.splice(i, 1);
}
// beached boats must not sit on the quay deck
for (let i = O.length - 1; i >= 0; i--) if (O[i].kind === 'boat_beached' && O[i].z > 92 && O[i].z < 136 && O[i].x > -14 && O[i].x < 34 && heightAt(O[i].x, O[i].z) > -0.5 && O[i].x > 0) O.splice(i, 1);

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
