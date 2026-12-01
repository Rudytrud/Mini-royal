import { splatAt } from './terrain';
// Decorative set pieces + street clutter. Everything here is COSMETIC: it adds no colliders, is
// merged into the static chunk geometry (no extra draw calls) and is placed so it never sits in a
// door approach, on a road, on a bridge, on a loot crate or inside a narrow gap between colliders.
//  - scatter: barrels, pallets, crates, dumpsters, tyres, cones, rubble, benches, bins, planters
//    hugging building walls / perimeter walls, along town roads and on the pier decks
//  - industrial: overhead pipe racks (>= 4.6 m clearance, slim legs), cooling units, ground pipes
//  - military: parked trucks / jeep against the north wall, floodlight masts, apron markings,
//    hazard stripes, chain-link fence panels on top of the perimeter walls, flag pole
//  - quarry: inclined conveyor, crawler crane, haul truck, spoil heaps, generator hut
//  - farmland: post-and-rail fence runs along the field plots (with gaps), water trough, tractor
import * as THREE from 'three';
import { MAP, heightAt, isWater, onBridge, distToRoad, doorApproach, type Building } from '../../shared/map';
import { ChunkedParts, Parts, M, h1, displace, groundAO } from './geom';
import { PIERS } from './props';
import { PLOTS } from './terrain';

type Pt = { x: number; z: number };
const STEEL = 0x5b6166, YEL = 0xe0a52a, CONC = 0xb3aea4, OLIVE = 0x5d6648, WOOD = 0x9a7448;

// ------------------------------------------------------------------ placement rules
const doorZones = MAP.buildings.filter((b) => b.accessible).map((b) => {
  // approach rectangle in front of the door: doorW + 3 wide, 4.5 m deep
  const hw = b.doorW / 2 + 1.6, dep = 4.5;
  if (b.door === 'n') return { x0: b.x - hw, x1: b.x + hw, z0: b.z - b.d / 2 - dep, z1: b.z - b.d / 2 + 0.5 };
  if (b.door === 's') return { x0: b.x - hw, x1: b.x + hw, z0: b.z + b.d / 2 - 0.5, z1: b.z + b.d / 2 + dep };
  if (b.door === 'w') return { x0: b.x - b.w / 2 - dep, x1: b.x - b.w / 2 + 0.5, z0: b.z - hw, z1: b.z + hw };
  return { x0: b.x + b.w / 2 - 0.5, x1: b.x + b.w / 2 + dep, z0: b.z - hw, z1: b.z + hw };
});
const doorZones2 = MAP.buildings.filter((b) => b.accessible).map((b) => doorApproach(b));
/** painted helipad in the military compound (props.ts decal): keep it clear */
const HELI = { x: 92, z: -86, r: 5.0 };
function inDoorZone(x: number, z: number, r: number) {
  return doorZones.some((d) => x + r > d.x0 && x - r < d.x1 && z + r > d.z0 && z - r < d.z1)
    || doorZones2.some((d) => x + r > d.x0 && x - r < d.x1 && z + r > d.z0 && z - r < d.z1);
}
/** true if a decor item of radius r at (x,z) would sit inside any collider footprint / door approach / the helipad */
export function decorBlocked(x: number, z: number, r: number): boolean {
  if (Math.hypot(x - HELI.x, z - HELI.z) < HELI.r + r) return true;
  for (const a of MAP.aabbs) if (x + r > a.minX && x - r < a.maxX && z + r > a.minZ && z - r < a.maxZ) return true;
  for (const c of MAP.circles) if (Math.hypot(c.x - x, c.z - z) < c.r + r) return true;
  return inDoorZone(x, z, r * 0.5);
}
/** distance from a point to the nearest collider, ignoring the collider(s) with src in `ignore` */
function colliderDist(x: number, z: number, ignore: (src: number) => boolean): number {
  let m = 1e9;
  for (const a of MAP.aabbs) {
    if (ignore(a.src)) continue;
    const dx = Math.max(a.minX - x, 0, x - a.maxX), dz = Math.max(a.minZ - z, 0, z - a.maxZ);
    m = Math.min(m, Math.hypot(dx, dz));
  }
  for (const c of MAP.circles) { if (ignore(c.src)) continue; m = Math.min(m, Math.hypot(c.x - x, c.z - z) - c.r); }
  return m;
}
const taken: { x: number; z: number; r: number }[] = [];
/** generic test: on land, not road / bridge / door approach / crate / other clutter, and either
 *  hugging (within `hugSrc`) or with >= `gap` m to every other collider so no path narrows. */
function canPlace(x: number, z: number, r: number, gap: number, ignore: (src: number) => boolean = () => false): boolean {
  if (heightAt(x, z) < 0.45 || isWater(x, z) || onBridge(x, z)) return false;
  if (distToRoad(x, z) < r + 0.4) return false;
  if (inDoorZone(x, z, r)) return false;
  if (Math.hypot(x - HELI.x, z - HELI.z) < HELI.r + r) return false;
  if (MAP.crates.some((c) => Math.hypot(c.pos.x - x, c.pos.z - z) < r + 1.8)) return false;
  if (MAP.buildings.some((b) => Math.abs(x - b.x) < b.w / 2 + r + 0.05 && Math.abs(z - b.z) < b.d / 2 + r + 0.05)) return false;
  if (taken.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + r + 0.15)) return false;
  if (colliderDist(x, z, ignore) < r + gap) return false;
  // the spot itself must not overlap a collider we hug either
  if (colliderDist(x, z, () => false) < r - 0.05) return false;
  return true;
}
function take(x: number, z: number, r: number) { taken.push({ x, z, r }); }

// ------------------------------------------------------------------ item geometry (local, y=0 ground)
function mk(f: (P: Parts) => void): THREE.BufferGeometry { const P = new Parts(); f(P); return P.merge()!; }
const BARREL_C = [0xb03a2e, 0x2e6fa8, 0x3f7a4a, 0xd4892a, 0x5d6648];
const barrelGeo = BARREL_C.map((c) => mk((P) => {
  P.cyl(0, 0, 0, 0.29, 0.29, 0.9, 12, c, M.metal);
  for (const y of [0.22, 0.66]) P.cyl(0, y - 0.025, 0, 0.305, 0.305, 0.05, 12, new THREE.Color(c).multiplyScalar(0.7).getHex(), M.metal);
  P.cyl(0, 0.9, 0, 0.27, 0.27, 0.015, 12, new THREE.Color(c).multiplyScalar(0.8).getHex(), M.metal);
  P.cyl(0.12, 0.9, 0.05, 0.04, 0.04, 0.03, 6, 0x555555, M.metal);
}));
const palletGeo = [0, 1, 2].map((v) => mk((P) => {
  const c = [0xb08a5a, 0x9c7a4c, 0x8a6c44][v];
  for (const z of [-0.45, 0, 0.45]) P.box(-0.6, 0.6, 0, 0.09, z - 0.05, z + 0.05, new THREE.Color(c).multiplyScalar(0.8).getHex(), M.planks);
  for (let i = 0; i < 7; i++) { const x = -0.55 + i * 0.183; P.box(x - 0.06, x + 0.06, 0.09, 0.13, -0.5, 0.5, c, M.planks); }
  if (v === 1) { // sacks on top
    for (let i = 0; i < 4; i++) { const g = new THREE.SphereGeometry(0.5, 8, 5); g.scale(0.5, 0.22, 0.34); g.translate(i % 2 ? 0.25 : -0.25, 0.22 + Math.floor(i / 2) * 0.2, i < 2 ? -0.2 : 0.18); P.add(g, null, 0xcdb88c, M.cloth); g.dispose(); }
  } else if (v === 2) { // shrink-wrapped boxes
    P.box(-0.55, 0.55, 0.13, 0.85, -0.45, 0.45, 0xb89a6a, M.plain);
    P.box(-0.56, 0.56, 0.45, 0.5, -0.46, 0.46, 0xd8cfc0, M.plain);
  }
}));
const crateGeo = [0, 1].map((v) => mk((P) => {
  const s = v ? 0.9 : 0.65, c = v ? 0xa27a4c : 0xb08654, fr = new THREE.Color(c).multiplyScalar(0.7).getHex();
  P.box(-s / 2 + 0.03, s / 2 - 0.03, 0.03, s - 0.03, -s / 2 + 0.03, s / 2 - 0.03, c, M.vplanks);
  for (const y of [0, s - 0.07]) { P.box(-s / 2, s / 2, y, y + 0.07, -s / 2, -s / 2 + 0.07, fr, M.planks); P.box(-s / 2, s / 2, y, y + 0.07, s / 2 - 0.07, s / 2, fr, M.planks); P.box(-s / 2, -s / 2 + 0.07, y, y + 0.07, -s / 2, s / 2, fr, M.planks); P.box(s / 2 - 0.07, s / 2, y, y + 0.07, -s / 2, s / 2, fr, M.planks); }
  for (const x of [-s / 2, s / 2 - 0.07]) for (const z of [-s / 2, s / 2 - 0.07]) P.box(x, x + 0.07, 0, s, z, z + 0.07, fr, M.planks);
}));
const dumpsterGeo = [0x3f6a4a, 0x2e5f8a].map((c) => mk((P) => {
  P.box(-0.9, 0.9, 0.15, 1.15, -0.55, 0.55, c, M.metal);
  P.box(-0.95, 0.95, 1.15, 1.22, -0.6, 0.6, new THREE.Color(c).multiplyScalar(0.75).getHex(), M.metal);
  for (const x of [-0.75, 0.75]) for (const z of [-0.4, 0.4]) P.cyl(x, 0, z, 0.08, 0.08, 0.15, 8, 0x222222, M.plain);
  P.box(-0.95, 0.95, 0.85, 0.9, -0.6, -0.55, new THREE.Color(c).multiplyScalar(0.7).getHex(), M.metal);
}));
/** barrels are never loose singles: 3-4 drums grouped on a pallet (0 mixed, 1 farm red/orange, 2 olive military, 3 three + a jerry can) */
const barrelPallet = [0, 1, 2, 3, 4, 5].map((v) => mk((P) => {
  const pc = 0x9c7a4c, fr = new THREE.Color(pc).multiplyScalar(0.8).getHex();
  for (const z of [-0.5, 0, 0.5]) P.box(-0.62, 0.62, 0, 0.09, z - 0.05, z + 0.05, fr, M.planks);
  for (let i = 0; i < 7; i++) { const x = -0.57 + i * 0.19; P.box(x - 0.06, x + 0.06, 0.09, 0.13, -0.6, 0.6, pc, M.planks); }
  const cols = v === 2 ? [0x5d6648, 0x56603f, 0x5d6648, 0x4f5a3a] : v === 1 ? [0xb03a2e, 0xd4892a, 0xb03a2e, 0x3f7a4a] : [0xb03a2e, 0x2e6fa8, 0x3f7a4a, 0xd4892a];
  const spots: [number, number][] = [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]];
  spots.forEach(([x, z], i) => {
    if (v === 3 && i === 3) { P.box(x - 0.16, x + 0.16, 0.13, 0.58, z - 0.1, z + 0.1, 0x5d6648, M.metal); return; }
    if ((v === 4 && i >= 2) || (v === 5 && i === 0)) return; // gaps: 2 or 3 drums

    const c = cols[(i + v) % 4];
    P.cyl(x, 0.13, z, 0.28, 0.28, 0.88, 12, c, M.metal);
    for (const y of [0.35, 0.78]) P.cyl(x, 0.13 + y - 0.025, z, 0.295, 0.295, 0.05, 12, new THREE.Color(c).multiplyScalar(0.7).getHex(), M.metal);
    P.cyl(x + 0.1, 1.01, z + 0.05, 0.04, 0.04, 0.03, 6, 0x555555, M.metal);
  });
  if (v === 4) { P.hcyl(0.15, 0.29, 0.95, 0.28, 0.88, 12, 'x', 0x2e6fa8, M.metal); P.hcyl(0.15, 0.29, 0.95, 0.295, 0.05, 12, 'x', 0x1f4a70, M.metal); } // one tipped over beside the pallet
  if (v === 5) { const t = new THREE.TorusGeometry(0.3, 0.11, 6, 12); t.rotateX(Math.PI / 2); t.translate(-0.3, 0.24, -0.3); P.add(t, null, 0x1e1f21, M.plain); t.dispose(); } // tyre on the free corner
}));
const tyreGeo = mk((P) => { for (let k = 0; k < 3; k++) { const g = new THREE.TorusGeometry(0.32, 0.12, 6, 14); g.rotateX(Math.PI / 2); g.translate(k === 2 ? 0.1 : 0, 0.12 + k * 0.24, 0); P.add(g, null, 0x2a2a2c, M.plain); g.dispose(); } });
const coneGeo = mk((P) => { P.box(-0.2, 0.2, 0, 0.04, -0.2, 0.2, 0xd8642a, M.plain); P.cyl(0, 0.04, 0, 0.03, 0.15, 0.5, 10, 0xe2702e, M.plain); P.cyl(0, 0.25, 0, 0.09, 0.1, 0.08, 10, 0xf2f0ea, M.paint); });
const benchGeo = mk((P) => {
  for (const x of [-0.75, 0.75]) { P.box(x - 0.04, x + 0.04, 0, 0.42, -0.2, 0.2, 0x2f3336, M.metal); P.box(x - 0.04, x + 0.04, 0.42, 0.85, 0.16, 0.22, 0x2f3336, M.metal); }
  for (let i = 0; i < 3; i++) P.box(-0.95, 0.95, 0.42, 0.47, -0.22 + i * 0.13, -0.12 + i * 0.13, 0x9a6a3e, M.planks);
  for (let i = 0; i < 2; i++) P.box(-0.95, 0.95, 0.56 + i * 0.16, 0.66 + i * 0.16, 0.2, 0.24, 0x9a6a3e, M.planks);
});
const binGeo = mk((P) => { P.cyl(0, 0, 0, 0.24, 0.21, 0.85, 10, 0x3d5a46, M.metal); P.cyl(0, 0.85, 0, 0.26, 0.26, 0.05, 10, 0x2f3336, M.metal); });
const planterGeo = mk((P) => {
  P.box(-0.45, 0.45, 0, 0.45, -0.45, 0.45, 0xb9ab94, M.stone);
  P.box(-0.4, 0.4, 0.45, 0.48, -0.4, 0.4, 0x4a3524, M.plain);
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(0.42, 1); g = displace(g, 0.25, 2.3, 4, true); g.scale(1, 0.8, 1); g.translate(0, 0.75, 0);
  P.add(g, null, 0x4f7a2a, M.leaf); g.dispose();
  for (let i = 0; i < 5; i++) P.box(-0.3 + i * 0.15, -0.22 + i * 0.15, 0.95 + h1(i) * 0.1, 1.05 + h1(i) * 0.1, -0.05 + (i % 2) * 0.2, 0.05 + (i % 2) * 0.2, [0xd8413a, 0xf0c13a, 0xe46aa0][i % 3], M.leaf);
});
const rubbleGeo = [0, 1, 2].map((v) => mk((P) => {
  for (let i = 0; i < 9; i++) {
    const a = h1(v * 31 + i) * 6.28, d = h1(v * 7 + i * 3) * 0.9, s = 0.12 + h1(v + i * 5) * 0.28;
    let g: THREE.BufferGeometry = new THREE.DodecahedronGeometry(s, 0); g = displace(g, 0.25, 3, v * 3 + i);
    g.rotateY(h1(i * 9 + v) * 6); g.translate(Math.cos(a) * d, s * 0.5, Math.sin(a) * d);
    P.add(g, null, [0xa8a296, 0x8f8a80, 0xb7a58c, 0x7d6a58][(i + v) % 4], i % 3 === 0 ? M.brick : M.concrete); g.dispose();
  }
  P.box(-0.3, 0.6, 0.0, 0.08, -0.5, 0.1, 0x6a5440, M.planks); // broken plank
}));
const ropeGeo = mk((P) => { const g = new THREE.TorusGeometry(0.28, 0.08, 6, 14); g.rotateX(Math.PI / 2); g.translate(0, 0.08, 0); P.add(g, null, 0xc9b48a, M.cloth); g.dispose(); const g2 = g.clone(); void g2; });
const netGeo = mk((P) => { const g = new THREE.SphereGeometry(0.6, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2); g.scale(1, 0.35, 0.8); P.add(g, null, 0x4f6a5a, M.cloth); g.dispose(); P.cyl(0.4, 0.15, 0.3, 0.12, 0.12, 0.06, 8, 0xe0a52a, M.plain); });

// ------------------------------------------------------------------ helpers
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
function put(stat: ChunkedParts, geo: THREE.BufferGeometry, x: number, z: number, rot: number, y?: number, sc = 1, tilt = 0) {
  if (y === undefined && decorBlocked(x, z, 0.3 * sc)) return; // ground decor never inside a footprint / door lane / helipad
  const g = y ?? heightAt(x, z) - 0.02;
  _q.setFromAxisAngle(_up, rot);
  if (tilt) _q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), tilt));
  _m.compose(_p.set(x, g, z), _q, _s.set(sc, sc, sc));
  const added = stat.at(x, z).add(geo, _m, -1 as any, 0);
  groundAO([added], g, 0.55 * sc, 0.38); // contact darkening at the foot of every clutter item
}
type Kit = 'yard' | 'town' | 'dock' | 'military' | 'farm';
/** a small cluster of items around (x,z) facing `rot` (the wall normal) */
function cluster(stat: ChunkedParts, kit: Kit, x: number, z: number, rot: number, seed: number) {
  const r = h1(seed);
  const tx = Math.cos(rot), tz = -Math.sin(rot); // along the wall
  const along = (d: number) => [x + tx * d, z + tz * d] as const;
  if (kit === 'town') {
    if (r < 0.35) { put(stat, binGeo, x, z, rot); }
    else if (r < 0.65) put(stat, planterGeo, x, z, rot);
    else { put(stat, crateGeo[0], x, z, rot + 0.3); const [a, b] = along(1.05); put(stat, barrelPallet[Math.floor(h1(seed * 3) * 4)], a, b, rot); }
    return;
  }
  if (kit === 'military') {
    if (r < 0.4) { put(stat, barrelPallet[2], x, z, rot); }
    else if (r < 0.7) { put(stat, crateGeo[1], x, z, rot); const [a, b] = along(0.95); put(stat, crateGeo[0], a, b, rot + 0.2); put(stat, crateGeo[0], x, z, rot + 0.1, heightAt(x, z) + 0.88); }
    else { put(stat, palletGeo[1], x, z, rot); }
    return;
  }
  if (kit === 'farm') {
    if (r < 0.5) { put(stat, palletGeo[0], x, z, rot); put(stat, crateGeo[0], x, z, rot + 0.2, heightAt(x, z) + 0.12); }
    else { put(stat, barrelPallet[1], x, z, rot); }
    return;
  }
  // yard / dock
  if (r < 0.22) { put(stat, barrelPallet[[0, 3, 4, 5][Math.floor(h1(seed * 5) * 4)]], x, z, rot + (h1(seed * 9) - 0.5) * 0.5); }
  else if (r < 0.44) { const n = 1 + Math.floor(h1(seed * 7) * 3); for (let k = 0; k < n; k++) put(stat, palletGeo[k === n - 1 ? Math.floor(h1(seed * 2) * 3) : 0], x, z, rot + (h1(seed + k) - 0.5) * 0.2, heightAt(x, z) + k * 0.135); }
  else if (r < 0.6) { put(stat, crateGeo[1], x, z, rot); const [a, b] = along(1.0); put(stat, crateGeo[0], a, b, rot + 0.4); }
  else if (r < 0.72 && kit === 'yard') put(stat, dumpsterGeo[Math.floor(h1(seed * 3) * 2)], x, z, rot);
  else if (r < 0.82) { put(stat, tyreGeo, x, z, 0); const [a, b] = along(0.8); put(stat, coneGeo, a, b, 0); }
  else if (kit === 'dock') { put(stat, ropeGeo, x, z, 0); const [a, b] = along(0.9); put(stat, netGeo, a, b, rot); }
  else put(stat, rubbleGeo[Math.floor(h1(seed * 9) * 3)], x, z, h1(seed) * 6);
}
const kitFor = (region: string): Kit => region === 'military' ? 'military' : region === 'coastal' || region === 'rivertown' ? 'town' : region === 'farmland' ? 'farm' : region === 'harbor' ? 'dock' : 'yard';

// ------------------------------------------------------------------ wall-hugging scatter
function wallScatter(stat: ChunkedParts) {
  for (const b of MAP.buildings) {
    if (b.style === 'tower' || b.style === 'lighthouse' || b.style === 'radar') continue;
    const kit = kitFor(b.region);
    const n = kit === 'town' ? 8 : b.w * b.d > 120 ? 13 : 8; // ~2x density
    const self = (src: number) => src === -1 - b.id;
    let placed = 0;
    for (let k = 0; k < n * 8 && placed < n; k++) {
      const seed = b.id * 101 + k * 7.3;
      const side = Math.floor(h1(seed) * 4), t = 0.12 + h1(seed * 1.7) * 0.76;
      const off = 0.75;
      let x = b.x, z = b.z, rot = 0;
      if (side === 0) { x = b.x - b.w / 2 + b.w * t; z = b.z - b.d / 2 - off; rot = 0; }
      else if (side === 1) { x = b.x - b.w / 2 + b.w * t; z = b.z + b.d / 2 + off; rot = Math.PI; }
      else if (side === 2) { x = b.x - b.w / 2 - off; z = b.z - b.d / 2 + b.d * t; rot = Math.PI / 2; }
      else { x = b.x + b.w / 2 + off; z = b.z - b.d / 2 + b.d * t; rot = -Math.PI / 2; }
      // hugging: only this building may be near; everything else must leave a 2.4 m lane
      const sideBuf = 0.62;
      if (heightAt(x, z) < 0.45 || isWater(x, z) || onBridge(x, z) || distToRoad(x, z) < 1.2 || inDoorZone(x, z, 1.4)) continue;
      if (MAP.crates.some((c) => Math.hypot(c.pos.x - x, c.pos.z - z) < 2.4)) continue;
      if (decorBlocked(x, z, 1.2)) continue;
      if (taken.some((q) => Math.hypot(q.x - x, q.z - z) < 1.9)) continue;
      if (colliderDist(x, z, self) < 2.2 + sideBuf) continue;
      if (MAP.buildings.some((o) => o.id !== b.id && Math.abs(x - o.x) < o.w / 2 + 2.8 && Math.abs(z - o.z) < o.d / 2 + 2.8)) continue;
      cluster(stat, kit, x, z, rot, seed);
      take(x, z, 1.2); placed++;
    }
  }
  // perimeter walls of the military base + industrial / harbour container rows get clutter too
  for (const o of MAP.obstacles) {
    if (o.kind !== 'wall' && o.kind !== 'container') continue;
    if (o.kind === 'container' && o.variant === 1) continue;
    const rotd = Math.abs(Math.sin(o.rot)) > 0.5, w = rotd ? o.d : o.w, d = rotd ? o.w : o.d;
    const alongX = w > d, L = alongX ? w : d;
    const n = Math.floor(L / 5.5);
    for (let i = 0; i < Math.max(1, n); i++) for (const sd of [-1, 1]) {
      const seed = o.id * 53 + i * 11 + sd;
      if (h1(seed * 1.3) < 0.18) continue;
      const a = (alongX ? o.x - w / 2 : o.z - d / 2) + L * ((i + 0.5) / Math.max(1, n)) + (h1(seed) - 0.5) * 3;
      const off = (alongX ? d : w) / 2 + 0.75;
      const x = alongX ? a : o.x + sd * off, z = alongX ? o.z + sd * off : a;
      const self = (src: number) => src === o.id;
      if (!canPlace(x, z, 1.0, 2.6, self)) continue;
      cluster(stat, kitFor(o.region), x, z, alongX ? (sd > 0 ? Math.PI : 0) : (sd > 0 ? -Math.PI / 2 : Math.PI / 2), seed);
      take(x, z, 1.2);
    }
  }
}

// ------------------------------------------------------------------ street furniture along town roads
function streetFurniture(stat: ChunkedParts) {
  const towns = MAP.regions.filter((r) => r.id === 'coastal' || r.id === 'rivertown' || r.id === 'harbor');
  let n = 0;
  for (const road of MAP.roads) {
    if (road.kind !== 'road') continue;
    for (let i = 0; i < road.pts.length - 1; i++) {
      const a = road.pts[i], b = road.pts[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z);
      const tx = (b.x - a.x) / L, tz = (b.z - a.z) / L;
      for (let s = 4; s < L - 4; s += 4.5) {
        n++;
        const side = n % 2 ? 1 : -1;
        const off = road.width / 2 + 1.3;
        const x = a.x + tx * s - tz * off * side, z = a.z + tz * s + tx * off * side;
        if (!towns.some((r) => Math.hypot(x - r.center.x, z - r.center.z) < r.radius)) continue;
        if (h1(n * 3.1) < 0.12) continue;
        if (!canPlace(x, z, 0.9, 2.2)) continue;
        const rot = Math.atan2(-tx * side, -tz * side) + Math.PI; // bench back to the verge, facing the road
        const k = h1(n * 7.7);
        if (k < 0.45) put(stat, benchGeo, x, z, Math.atan2(-tz * side, tx * side)); // backrest (+z local) toward the verge
        else if (k < 0.7) put(stat, binGeo, x, z, rot);
        else put(stat, planterGeo, x, z, rot);
        take(x, z, 1.0);
      }
    }
  }
}

// ------------------------------------------------------------------ pier deck clutter
function dockClutter(stat: ChunkedParts) {
  PIERS.forEach((p, pi) => {
    const deck = p.kind === 'concrete' ? 1.5 : 1.1;
    const step = p.kind === 'concrete' ? 3.4 : 4.2;
    for (let a = 3; a < p.len - 2; a += step) {
      const seed = pi * 37 + a;
      if (h1(seed) < 0.4) continue;
      const sd = h1(seed * 3) > 0.5 ? 1 : -1;
      const c = sd * (p.w / 2 - (p.kind === 'concrete' ? 1.0 : 0.45));
      const x = p.x + p.dx * a + p.dz * c, z = p.z + p.dz * a - p.dx * c;
      const rot = Math.atan2(p.dx, p.dz);
      const r = h1(seed * 5);
      const y = Math.max(deck, heightAt(x, z)) - 0.01;
      if (p.kind === 'wood') { put(stat, r < 0.4 ? ropeGeo : r < 0.7 ? crateGeo[0] : barrelPallet[3], x, z, rot, y, r < 0.7 ? 0.9 : 0.8); }
      else {
        if (r < 0.3) { put(stat, palletGeo[2], x, z, rot, y); }
        else if (r < 0.55) { put(stat, barrelPallet[0], x, z, rot, y); }
        else if (r < 0.8) put(stat, netGeo, x, z, rot, y);
        else { put(stat, crateGeo[1], x, z, rot, y); put(stat, ropeGeo, x + p.dx * 1.1, z + p.dz * 1.1, 0, y); }
      }
    }
  });
}

// ------------------------------------------------------------------ industrial set pieces
function pipeRack(stat: ChunkedParts, pts: Pt[], y: number, nPipes = 3) {
  const cols = [0xb8352c, 0x8e9499, 0xd4a03a, 0x3f6f9a];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z);
    const tx = (b.x - a.x) / L, tz = (b.z - a.z) / L, nx = -tz, nz = tx;
    const P = stat.at((a.x + b.x) / 2, (a.z + b.z) / 2);
    for (let k = 0; k < nPipes; k++) {
      const o = (k - (nPipes - 1) / 2) * 0.42;
      P.beam(a.x + nx * o, y + 0.25, a.z + nz * o, b.x + nx * o, y + 0.25, b.z + nz * o, 0.24 - k * 0.03, cols[k % 4], M.metal);
    }
    // supports every ~6 m (slim legs + cross beam)
    const ns = Math.max(1, Math.round(L / 6));
    for (let s = 0; s <= ns; s++) {
      if (i > 0 && s === 0) continue;
      const px = a.x + (b.x - a.x) * (s / ns), pz = a.z + (b.z - a.z) * (s / ns);
      const g = heightAt(px, pz);
      for (const sd of [-1, 1]) {
        const lx = px + nx * sd * 0.75, lz = pz + nz * sd * 0.75;
        if (decorBlocked(lx, lz, 0.2)) continue; // never put a rack leg through a solid prop
        P.box(lx - 0.09, lx + 0.09, g - 0.2, y, lz - 0.09, lz + 0.09, STEEL, M.metal);
        P.box(lx - 0.2, lx + 0.2, g - 0.05, g + 0.12, lz - 0.2, lz + 0.2, CONC, M.concrete);
      }
      P.beam(px - nx * 0.85, y, pz - nz * 0.85, px + nx * 0.85, y, pz + nz * 0.85, 0.16, STEEL, M.metal);
    }
  }
}
function industrial(stat: ChunkedParts) {
  // pipe racks: tank -> big warehouse west wall, office -> warehouse, along the container row
  pipeRack(stat, [{ x: -114.2, z: -78 }, { x: -110, z: -78 }, { x: -110, z: -84 }, { x: -107.4, z: -84 }], 5.2, 3);
  pipeRack(stat, [{ x: -104, z: -66.4 }, { x: -104, z: -72 }, { x: -100, z: -72 }, { x: -100, z: -78.6 }], 5.6, 2);
  pipeRack(stat, [{ x: -84.6, z: -88 }, { x: -78.4, z: -88 }], 5.0, 3);
  // ground pipes + valve wheels next to the tank bund (low, < 0.6 m)
  const g = heightAt(-118, -73);
  const P = stat.at(-118, -73);
  P.hcyl(-118, g + 0.35, -73.6, 0.22, 6.5, 10, 'x', 0x8e9499, M.metal);
  P.hcyl(-118, g + 0.35, -73.0, 0.16, 6.5, 10, 'x', 0xb8352c, M.metal);
  for (const x of [-120.5, -115.5]) { P.box(x - 0.08, x + 0.08, g, g + 0.35, -73.9, -72.7, STEEL, M.metal); P.cyl(x, g + 0.62, -73.6, 0.04, 0.04, 0.2, 6, 0x333333, M.metal); const t = new THREE.TorusGeometry(0.18, 0.03, 4, 12); t.translate(x, g + 0.84, -73.6); t.rotateX(0); P.add(t, null, 0xb8352c, M.metal); t.dispose(); }
}

// ------------------------------------------------------------------ military set pieces
const truckGeo = mk((P) => {
  // 6.4 m canvas-backed cargo truck along +z (cab at +z)
  for (const z of [-2.2, -1.0, 2.0]) for (const x of [-1.0, 1.0]) { const t = new THREE.CylinderGeometry(0.48, 0.48, 0.36, 12); t.rotateZ(Math.PI / 2); t.translate(x, 0.48, z); P.add(t, null, 0x232425, M.plain); t.dispose(); }
  P.box(-1.15, 1.15, 0.75, 1.0, -3.1, 3.0, 0x3a3d33, M.metal);
  P.box(-1.2, 1.2, 1.0, 1.55, -3.1, 1.0, OLIVE, M.planks);
  const arch = new THREE.CylinderGeometry(1.2, 1.2, 4.0, 12, 1, false, -Math.PI / 2, Math.PI); arch.rotateX(Math.PI / 2); arch.scale(1, 0.85, 1); arch.translate(0, 1.55, -1.05); P.add(arch, null, 0x6b7350, M.cloth); arch.dispose();
  P.box(-1.15, 1.15, 1.0, 2.55, 1.15, 3.0, OLIVE, M.metal);
  P.box(-1.0, 1.0, 1.9, 2.4, 2.98, 3.02, 0x34505e, M.glass);
  P.box(-1.18, 1.18, 0.7, 1.0, 2.95, 3.15, 0x2f3328, M.metal);
  P.box(-0.9, -0.6, 1.2, 1.35, 3.05, 3.1, 0xffe8b0, M.lamp); P.box(0.6, 0.9, 1.2, 1.35, 3.05, 3.1, 0xffe8b0, M.lamp);
  P.box(-0.5, 0.5, 1.8, 1.85, 3.0, 3.02, 0xe8e2c8, M.paint);
});
const jeepGeo = mk((P) => {
  for (const z of [-1.2, 1.2]) for (const x of [-0.85, 0.85]) { const t = new THREE.CylinderGeometry(0.4, 0.4, 0.3, 12); t.rotateZ(Math.PI / 2); t.translate(x, 0.4, z); P.add(t, null, 0x232425, M.plain); t.dispose(); }
  P.box(-0.95, 0.95, 0.5, 1.15, -1.9, 1.9, OLIVE, M.metal);
  P.box(-0.9, 0.9, 1.15, 1.2, 0.2, 1.9, 0x4a5240, M.metal);
  P.box(-0.9, 0.9, 1.15, 1.75, 0.15, 0.2, 0x34505e, M.glass);
  P.box(-0.8, 0.8, 1.15, 1.55, -1.6, -0.2, 0x3a3d33, M.cloth);
  P.cyl(0, 1.15, -1.95, 0.35, 0.35, 0.2, 10, 0x2a2b2d, M.plain);
  P.box(-0.4, 0.4, 0.8, 1.0, 1.9, 1.95, 0x2a2b2d, M.metal);
});
function floodMast(P: Parts, x: number, z: number, h: number, face: number) {
  const g = heightAt(x, z);
  P.box(x - 0.3, x + 0.3, g - 0.1, g + 0.2, z - 0.3, z + 0.3, CONC, M.concrete);
  P.cyl(x, g + 0.2, z, 0.08, 0.13, h, 8, 0x6c7176, M.metal);
  const cx = Math.sin(face) * 0.35, cz = Math.cos(face) * 0.35;
  P.cbox(x + cx * 0.3, g + h, z + cz * 0.3, 1.4, 0.12, 0.2, 0x4b5257, M.metal, face);
  for (const s of [-0.45, 0.45]) {
    const lx = x + Math.cos(face) * s + cx, lz = z - Math.sin(face) * s + cz;
    P.cbox(lx, g + h + 0.22, lz, 0.4, 0.34, 0.2, 0x3a3f43, M.metal, face);
    P.cbox(lx + cx * 0.3, g + h + 0.22, lz + cz * 0.3, 0.34, 0.26, 0.03, 0xfff0c0, M.lamp, face);
  }
}
function military(stat: ChunkedParts) {
  const P = stat.at(92, -100);
  // parked vehicles, nose to the north wall (inside), clear of the barracks lane
  // (decor trucks/jeep removed: static vehicles are now SOLID kit props placed in map.ts)
  const parks: [number, number, 'truck' | 'jeep'][] = [];
  for (const [x, z, k] of parks) {
    const self = () => false;
    void self;
    put(stat, k === 'truck' ? truckGeo : jeepGeo, x, z, Math.PI, heightAt(x, z) - 0.02);
    // bay lines
    const y = heightAt(x, z) + 0.035;
    for (const sx of [-1.75, 1.75]) P.box(x + sx - 0.06, x + sx + 0.06, y, y + 0.01, z - 3.4, z + 3.4, 0xe8e2d0, M.paint);
  }
  // fuel depot hugging the east wall: two horizontal tanks on saddles + jerry-can rack (decor)
  for (const z of [-93.0, -88.0]) {
    const x = 119.6, g = heightAt(x, z);
    for (const dz of [-1.2, 1.2]) P.box(x - 0.8, x + 0.8, g - 0.1, g + 0.55, z + dz - 0.2, z + dz + 0.2, CONC, M.concrete);
    P.hcyl(x, g + 1.25, z, 0.85, 3.6, 16, 'z', 0x6b7350, M.metal);
    for (const dz of [-1.8, 1.8]) { const d = new THREE.SphereGeometry(0.85, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2); d.scale(1, 0.35, 1); d.rotateX(dz > 0 ? Math.PI / 2 : -Math.PI / 2); d.translate(x, g + 1.25, z + dz); P.add(d, null, 0x6b7350, M.metal); d.dispose(); }
    P.box(x - 0.5, x + 0.5, g + 0.6, g + 1.4, z - 0.02 - 1.0, z + 0.02 - 1.0, 0xe0c060, M.paint);
    P.cyl(x, g + 2.1, z + 0.8, 0.12, 0.12, 0.3, 8, 0x3a3d33, M.metal);
  }
  for (let i = 0; i < 6; i++) { const x = 120.9, z = -84.4 + i * 0.4, g = heightAt(x, z); P.box(x - 0.18, x + 0.18, g, g + 0.5, z - 0.12, z + 0.12, i % 2 ? 0x4f5a3a : 0x5d6648, M.metal); }
  // comms mast with dish + antennas beside the west barracks
  {
    const x = 69.0, z = -100.5, g = heightAt(x, z);
    P.box(x - 0.6, x + 0.6, g - 0.1, g + 0.2, z - 0.6, z + 0.6, CONC, M.concrete);
    for (const [dx, dz] of [[-0.35, -0.35], [0.35, -0.35], [0.35, 0.35], [-0.35, 0.35]]) P.beam(x + dx, g + 0.2, z + dz, x + dx * 0.25, g + 12, z + dz * 0.25, 0.06, 0xd0d0cc, M.metal);
    for (let y = g + 1.5; y < g + 11; y += 1.6) { const k = 1 - (y - g) / 13; P.box(x - 0.36 * k, x + 0.36 * k, y, y + 0.05, z - 0.36 * k, z + 0.36 * k, 0xb8352c, M.paint); }
    const dish = new THREE.SphereGeometry(0.9, 14, 6, 0, Math.PI * 2, 0, Math.PI * 0.32); dish.rotateX(-Math.PI / 2); dish.rotateY(0.6); dish.translate(x + 0.3, g + 8.5, z + 0.3); P.add(dish, null, 0xe8e6de, M.paint); dish.dispose();
    P.box(x - 0.02, x + 0.02, g + 12, g + 14.5, z - 0.02, z + 0.02, 0x6b6f70, M.metal);
    P.cyl(x, g + 14.5, z, 0.08, 0.08, 0.15, 6, 0xff5a3a, M.lamp);
  }
  // floodlight masts in the compound corners (slim, against walls)
  floodMast(P, 68.0, -110.0, 8.5, Math.PI * 0.75);
  floodMast(P, 120.2, -101.0, 8.5, -Math.PI * 0.75);
  floodMast(stat.at(68, -64), 68.0, -64.0, 8.5, Math.PI * 0.25);
  // flag pole beside the helipad
  {
    const x = 84.5, z = -79.5, g = heightAt(x, z);
    P.box(x - 0.5, x + 0.5, g - 0.1, g + 0.25, z - 0.5, z + 0.5, CONC, M.concrete);
    P.cyl(x, g + 0.25, z, 0.05, 0.07, 9.0, 8, 0xd9d6cc, M.metal);
    P.cyl(x, g + 9.25, z, 0.1, 0.1, 0.12, 8, YEL, M.gold);
    P.box(x + 0.05, x + 2.2, g + 7.6, g + 8.9, z - 0.02, z + 0.02, 0x4f6a3a, M.cloth);
    P.box(x + 0.7, x + 1.5, g + 8.0, g + 8.5, z - 0.03, z + 0.03, 0xe0c060, M.cloth);
  }
  // apron markings: taxi line from the hangar door, hazard chevrons at the door, parking grid
  const line = (x0: number, x1: number, z0: number, z1: number, c: number) => { const y = heightAt((x0 + x1) / 2, (z0 + z1) / 2) + 0.035; P.box(x0, x1, y, y + 0.012, z0, z1, c, M.paint); };
  line(76, 97, -66.15, -65.85, 0xe0b54a); // taxi line to the hangar door (west side)
  for (let x = 78; x < 96; x += 4) line(x, x + 1.6, -64.2, -63.9, 0xe8e2d0);
  for (let i = 0; i < 6; i++) { const z = -70.6 + i * 0.9; line(95.6, 96.6, z, z + 0.45, i % 2 ? 0x2a2b2d : 0xe0b54a); }
  // concrete repair patches / darker asphalt apron in front of the hangar
  { const y = heightAt(90, -66) + 0.025; P.box(78, 96.8, y, y + 0.01, -72.5, -59.5, 0x5f6063, M.asphalt); }
  { const y = heightAt(90, -66) + 0.04; for (const z of [-72.4, -59.6]) P.box(78, 96.8, y, y + 0.01, z - 0.08, z + 0.08, 0xe8e2d0, M.paint); }
  // stencilled bay numbers on the barracks forecourt
  for (const x of [76, 80]) line(x, x + 1.4, -83.6, -83.3, 0xe8e2d0);
  // chain-link fence panels on top of every concrete perimeter wall (no new collider footprint)
  for (const o of MAP.obstacles) {
    if (o.kind !== 'wall' || o.region !== 'military') continue;
    const alongX = o.w > o.d, L = alongX ? o.w : o.d, top = heightAt(o.x, o.z) + o.h;
    const Q = stat.at(o.x, o.z);
    const n = Math.max(1, Math.round(L / 3));
    for (let i = 0; i < n; i++) {
      const a0 = (alongX ? o.x - o.w / 2 : o.z - o.d / 2) + (L * i) / n + 0.15, a1 = a0 + L / n - 0.3;
      // chain-link: diagonal wire lattice between a top rail and the wall cap
      const W = (a: number, y: number): [number, number, number] => alongX ? [a, top + y, o.z] : [o.x, top + y, a];
      const r0 = W(a0, 1.25), r1 = W(a1, 1.25);
      Q.beam(r0[0], r0[1], r0[2], r1[0], r1[1], r1[2], 0.05, 0x7d8386, M.metal);
      for (let u = a0; u < a1 - 0.05; u += 0.42) {
        const p0 = W(u, 0.15), p1 = W(Math.min(a1, u + 0.42 * 2.5), 1.22), p2 = W(Math.max(a0, u + 0.42 * 2.5 - 1.05 * 1.0), 0.15);
        Q.beam(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], 0.018, 0x9aa0a4, M.metal);
        const q0 = W(Math.min(a1, u + 0.42), 0.15), q1 = W(Math.max(a0, u + 0.42 - 0.42 * 2.5), 1.22);
        Q.beam(q0[0], q0[1], q0[2], q1[0], q1[1], q1[2], 0.018, 0x9aa0a4, M.metal);
        void p2;
      }
    }
  }
}

// ------------------------------------------------------------------ quarry machinery
function quarry(stat: ChunkedParts) {
  const P = stat.at(98, 92);
  // inclined conveyor from the pit floor up and over the north-east rim, on A-frame legs
  const a = { x: 101.5, z: 88.0 }, b = { x: 110.5, z: 80.0 };
  const ya = heightAt(a.x, a.z) + 2.6;
  let yb = heightAt(b.x, b.z) + 3.4;
  for (let t = 0.1; t <= 1.0; t += 0.05) { const h = heightAt(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t) + 2.4; yb = Math.max(yb, ya + (h - ya) / t); }
  yb = Math.min(yb, ya + 9);
  const L = Math.hypot(b.x - a.x, b.z - a.z), tx = (b.x - a.x) / L, tz = (b.z - a.z) / L, nx = -tz, nz = tx;
  for (const s of [-0.55, 0.55]) P.beam(a.x + nx * s, ya, a.z + nz * s, b.x + nx * s, yb, b.z + nz * s, 0.12, YEL, M.paint);
  P.beam(a.x, ya + 0.12, a.z, b.x, yb + 0.12, b.z, 0.08, 0x2a2b2d, M.plain, 0.9); // belt
  for (let t = 0.05; t < 1; t += 0.08) { const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, y = ya + (yb - ya) * t; P.beam(x - nx * 0.55, y, z - nz * 0.55, x + nx * 0.55, y, z + nz * 0.55, 0.05, YEL, M.paint); }
  for (let t = 0.2; t < 1; t += 0.27) {
    const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, y = ya + (yb - ya) * t, g = heightAt(x, z);
    for (const s of [-0.6, 0.6]) P.beam(x + nx * s, g - 0.1, z + nz * s, x + nx * s * 0.9, y, z + nz * s * 0.9, 0.1, 0x6c7176, M.metal);
  }
  // hopper at the bottom + gravel heap under the head
  P.cyl(a.x - tx * 0.6, ya - 0.1, a.z - tz * 0.6, 1.0, 0.45, 1.2, 4, 0x8a8f94, M.metal);
  const heap = (x: number, z: number, r: number, h: number, c: number) => { let g: THREE.BufferGeometry = new THREE.ConeGeometry(r, h, 14, 3); g = displace(g, 0.08, 1.6, x + z); g.translate(x, heightAt(x, z) + h / 2 - 0.15, z); P.add(g, null, c, M.rock); g.dispose(); };
  heap(b.x + tx * 2.2, b.z + tz * 2.2, 3.0, 2.2, 0xb39a7c);
  // spoil heaps on the terraces (low, decorative)
  heap(88.0, 98.5, 1.6, 0.9, 0xa48d74); heap(108.5, 101.0, 1.8, 1.0, 0x9c9488); heap(92.0, 80.5, 1.3, 0.7, 0xb7a084);
  // crawler crane on the upper terrace (south-west), boom over the pit
  {
    const x = 86.0, z = 102.0, g = heightAt(x, z);
    for (const s of [-1.1, 1.1]) P.box(x - 1.8, x + 1.8, g, g + 0.7, z + s - 0.35, z + s + 0.35, 0x2f3336, M.metal);
    P.box(x - 1.3, x + 1.3, g + 0.7, g + 2.0, z - 1.0, z + 1.0, YEL, M.paint);
    P.box(x + 0.4, x + 1.3, g + 2.0, g + 3.0, z - 1.0, z - 0.1, YEL, M.paint);
    P.box(x + 0.42, x + 1.32, g + 2.2, g + 2.8, z - 1.02, z - 0.08, 0x34505e, M.glass);
    const bx = x + 9, bz = z - 7, by = g + 11;
    for (const s of [-0.35, 0.35]) { P.beam(x + 0.6, g + 2.0, z + s, bx, by, bz + s * 0.5, 0.14, YEL, M.paint); }
    for (let t = 0.1; t < 1; t += 0.12) { const px = x + 0.6 + (bx - x - 0.6) * t, pz = z + (bz - z) * t, py = g + 2 + (by - g - 2) * t; P.beam(px, py, pz - 0.35, px + 0.5, py + 0.5, pz + 0.35, 0.05, YEL, M.paint); }
    P.beam(x - 1.0, g + 2.0, z, bx, by, bz, 0.03, 0x2a2a2a, M.metal);
    P.box(bx - 0.02, bx + 0.02, g + 4.0, by, bz - 0.02, bz + 0.02, 0x2a2a2a, M.metal);
    P.cbox(bx, g + 3.7, bz, 0.9, 0.6, 0.9, 0x6c7176, M.metal, 0.4);
  }
  // haul truck parked on the mid terrace
  {
    const x = 106.0, z = 86.0, g = heightAt(x, z), rot = 0.9;
    const Q = new Parts();
    for (const zz of [-1.6, 1.4]) for (const xx of [-1.2, 1.2]) { const t = new THREE.CylinderGeometry(0.75, 0.75, 0.6, 12); t.rotateZ(Math.PI / 2); t.translate(xx, 0.75, zz); Q.add(t, null, 0x232425, M.plain); t.dispose(); }
    Q.box(-1.3, 1.3, 1.0, 1.4, -2.6, 2.6, 0x3a3d40, M.metal);
    Q.tris([-1.4, 1.4, -2.7, 1.4, 1.4, -2.7, 1.4, 3.0, -2.9, -1.4, 1.4, -2.7, 1.4, 3.0, -2.9, -1.4, 3.0, -2.9], YEL, M.paint);
    Q.box(-1.4, 1.4, 1.4, 2.9, -2.6, 0.9, YEL, M.paint);
    Q.box(-1.25, 1.25, 2.9, 3.05, -2.4, 0.7, 0xa48d74, M.rock);
    Q.box(-1.2, 0.2, 1.4, 3.0, 1.1, 2.6, YEL, M.paint);
    Q.box(-1.15, 0.15, 2.2, 2.85, 2.58, 2.62, 0x34505e, M.glass);
    const qg = Q.merge()!; _q.setFromAxisAngle(_up, rot); _m.compose(_p.set(x, g - 0.02, z), _q, _s.set(1, 1, 1)); P.add(qg, _m, -1 as any, 0); qg.dispose();
  }
  // generator hut + cable drum near the rim road
  { const x = 111.0, z = 104.5, g = heightAt(x, z); P.box(x - 0.9, x + 0.9, g - 0.1, g + 1.1, z - 0.55, z + 0.55, 0x5d7a8c, M.metal); P.box(x - 0.95, x + 0.95, g + 1.1, g + 1.18, z - 0.6, z + 0.6, 0x3f525e, M.metal); P.cyl(x + 0.5, g + 1.18, z, 0.07, 0.07, 0.6, 6, 0x333333, M.metal); P.hcyl(x + 1.7, g + 0.5, z, 0.5, 0.45, 14, 'z', 0x8b6a45, M.planks); }
  // rubble scatter on the floor
  for (let i = 0; i < 10; i++) { const a = h1(i * 3.3) * 6.28, d = 3 + h1(i * 7.1) * 15; const x = 98 + Math.cos(a) * d, z = 92 + Math.sin(a) * d; if (canPlace(x, z, 0.9, 1.2)) { put(stat, rubbleGeo[i % 3], x, z, a, undefined, 1.2); take(x, z, 0.9); } }
}

// ------------------------------------------------------------------ farmland fence runs
function farm(stat: ChunkedParts) {
  for (const p of PLOTS) {
    const edges: [number, number, number, number][] = [[p.x0, p.z0, p.x1, p.z0], [p.x1, p.z0, p.x1, p.z1], [p.x1, p.z1, p.x0, p.z1], [p.x0, p.z1, p.x0, p.z0]];
    edges.forEach(([ax, az, bx, bz], ei) => {
      if (h1(p.x0 * 3 + ei) < 0.4) return; // not every edge is fenced
      const L = Math.hypot(bx - ax, bz - az), n = Math.floor(L / 2.5);
      const P = stat.at((ax + bx) / 2, (az + bz) / 2);
      for (let i = 0; i < n; i++) {
        if (i === Math.floor(n / 2) || i === Math.floor(n / 2) + 1) continue; // field gate gap
        const t0 = i / n, t1 = (i + 1) / n;
        const x0 = ax + (bx - ax) * t0 - (bz - az) / L * 0.5 * 0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1;
        if (distToRoad(x0, z0) < 1 || distToRoad(x1, z1) < 1 || heightAt(x0, z0) < 0.5) continue;
        if (MAP.aabbs.some((q) => x0 > q.minX - 1 && x0 < q.maxX + 1 && z0 > q.minZ - 1 && z0 < q.maxZ + 1)) continue;
        const g0 = heightAt(x0, z0), g1 = heightAt(x1, z1);
        P.box(x0 - 0.06, x0 + 0.06, g0 - 0.2, g0 + 0.95, z0 - 0.06, z0 + 0.06, 0x8a7a62, M.bark);
        for (const y of [0.4, 0.8]) P.beam(x0, g0 + y, z0, x1, g1 + y, z1, 0.07, 0x9a7a52, M.planks, 0.05);
      }
    });
  }
  // (decor tractor removed: tractors are now SOLID kit props placed in map.ts)
}

// ------------------------------------------------------------------ open-pad scatter (POI density)
// low, cosmetic items on the open concrete / yard areas of the hard POIs; each keeps >= 2.8 m from
// every collider and other clutter, so no lane narrows and doors / roads / crates stay clear.
function fieldMask(x: number, z: number): number {
  try { return splatAt('C', x, z, 0); } catch { return 0; }
}
function padScatter(stat: ChunkedParts) {
  // hard POIs: fewer items, each tucked against a wall / container / vehicle (0.3-0.9 m gap), free rotation;
  // soft POIs keep the open scatter. Nothing within 10 m of the military flagpole (authored cluster there).
  const ids: [string, number, boolean][] = [['harbor', 12, true], ['industrial', 10, true], ['military', 9, true], ['farmland', 16, false], ['quarry', 8, false]];
  for (const [id, want, hug] of ids) {
    const r = MAP.regions.find((g) => g.id === id)!;
    const kit = kitFor(id);
    let placed = 0;
    for (let k = 0; k < want * 60 && placed < want; k++) {
      const seed = k * 17.13 + id.length * 101;
      const a = h1(seed) * Math.PI * 2, d = Math.sqrt(h1(seed * 1.7)) * r.radius * 0.95;
      const x = r.center.x + Math.cos(a) * d, z = r.center.z + Math.sin(a) * d;
      if (id === 'quarry' && Math.hypot(x - 98, z - 92) < 21) continue;
      if (id === 'farmland' && fieldMask(x, z) > 0.3) continue; // keep decor out of crop rows
      if (id === 'military' && Math.hypot(x - 84.5, z + 79.5) < 10) continue;
      if (hug) {
        const cd = colliderDist(x, z, () => false);
        if (cd < 1.0 || cd > 1.6 || !canPlace(x, z, 0.8, 0.15)) continue;
      } else if (!canPlace(x, z, 1.0, 2.8)) continue;
      let sd = seed;
      if (kit !== 'town' && kit !== 'farm') while (h1(sd) > 0.6 && !(h1(sd) > 0.85 && placed % 4 === 0)) sd += 0.37;
      cluster(stat, kit, x, z, hug ? h1(seed * 3.3) * Math.PI * 2 : Math.round(h1(seed * 3.3) * 4) * (Math.PI / 2) + (h1(seed * 5.1) - 0.5) * 0.4, sd);
      take(x, z, 1.3); placed++;
    }
  }
  // military: one authored supply cluster by the flagpole (pallet of olive drums + stacked crates)
  { const x = 87.2, z = -76.6; if (canPlace(x, z, 1.0, 0.3)) { put(stat, barrelPallet[2], x, z, 0.15); put(stat, crateGeo[1], x + 1.25, z + 0.1, 0.1); put(stat, crateGeo[0], x + 1.25, z + 0.1, 0.35, heightAt(x + 1.25, z + 0.1) + 0.88); take(x, z, 1.8); } }
}

export function buildClutter(stat: ChunkedParts) {
  industrial(stat);
  military(stat);
  quarry(stat);
  farm(stat);
  dockClutter(stat);
  streetFurniture(stat);
  wallScatter(stat);
  padScatter(stat);
}
export type { Building };
