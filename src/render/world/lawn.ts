// Layout (pure data, no rendering) for the countryside between points of interest: field patches,
// hedgerows, post-and-rail fence runs, small tool sheds, rock clusters and tree/shrub groves.
// Everything is COSMETIC (no colliders), placed only on open, gently sloped lawn that is clear of
// roads, river banks, POI pads, colliders, bridges and loot crates. Deterministic from the map seed.
import { MAP, heightAt, coastRadius, distToRiver, riverHalfAt, distToRoad, doorApproach } from '../../shared/map';
import { Rng } from '../../shared/rng';

export type LawnKind = 'hedge' | 'fence' | 'shed' | 'rocks' | 'grove';
export interface LawnFeature { kind: LawnKind; x: number; z: number; rot: number; len: number; seed: number }
export interface LawnField { x0: number; x1: number; z0: number; z1: number; type: number }

const E = 220, N = E * 2 + 1;
let grid: Uint8Array | null = null;
/** 1 m grid: bit 1 = any collider (padded 1.2 m), bit 2 = hard structure (building / wall / crate / bridge) */
function occ(): Uint8Array {
  if (grid) return grid;
  grid = new Uint8Array(N * N);
  const mark = (x0: number, x1: number, z0: number, z1: number, v: number) => {
    for (let z = Math.floor(z0); z <= Math.ceil(z1); z++) for (let x = Math.floor(x0); x <= Math.ceil(x1); x++) {
      const i = x + E, j = z + E; if (i >= 0 && j >= 0 && i < N && j < N) grid![j * N + i] |= v;
    }
  };
  const p = 1.2;
  for (const b of MAP.buildings) mark(b.x - b.w / 2 - p - 1.5, b.x + b.w / 2 + p + 1.5, b.z - b.d / 2 - p - 1.5, b.z + b.d / 2 + p + 1.5, 3);
  for (const a of MAP.aabbs) mark(a.minX - p, a.maxX + p, a.minZ - p, a.maxZ + p, 3);
  // trees = soft (bit 1); every other round collider (stumps, rock clusters, barrels...) is hard
  for (const c of MAP.circles) { const o = MAP.obstacles[c.src]; const tree = !!o && (o.kind === 'tree' || o.kind === 'pine'); mark(c.x - c.r - p, c.x + c.r + p, c.z - c.r - p, c.z + c.r + p, tree ? 1 : 3); }
  for (const b of MAP.buildings) { const f = doorApproach(b); mark(f.x0 - p, f.x1 + p, f.z0 - p, f.z1 + p, 3); }
  for (const b of MAP.bridges) mark(b.x - b.w / 2 - 4, b.x + b.w / 2 + 4, b.z - b.d / 2 - 4, b.z + b.d / 2 + 4, 3);
  for (const c of MAP.crates) mark(c.pos.x - 3, c.pos.x + 3, c.pos.z - 3, c.pos.z + 3, 3);
  return grid;
}

/** open lawn test for a point, `clear` m away from roads */
export function lawnOK(x: number, z: number, clear = 1, hardOnly = false): boolean {
  const i = Math.round(x) + E, j = Math.round(z) + E;
  if (i < 0 || j < 0 || i >= N || j >= N || (occ()[j * N + i] & (hardOnly ? 2 : 3))) return false;
  const h = heightAt(x, z);
  if (h < 0.9 || h > 20) return false;
  if (Math.abs(heightAt(x + 1.5, z) - heightAt(x - 1.5, z)) > 1.2 || Math.abs(heightAt(x, z + 1.5) - heightAt(x, z - 1.5)) > 1.2) return false;
  if (Math.hypot(x, z) / coastRadius(Math.atan2(z, x)) > 0.86) return false;
  for (const r of MAP.regions) {
    const pad = r.id === 'woodlands' ? -10 : r.id === 'bridge' ? 4 : r.id === 'radar' ? -6 : 1;
    if (Math.hypot(x - r.center.x, z - r.center.z) < r.radius + pad) return false;
  }
  if (distToRoad(x, z) < 2.5 + clear) return false;
  if (distToRiver(x, z) < riverHalfAt(x, z) + 7) return false;
  return true;
}

let cache: { features: LawnFeature[]; fields: LawnField[] } | null = null;
export function lawnLayout(): { features: LawnFeature[]; fields: LawnField[] } {
  if (cache) return cache;
  const rng = new Rng(MAP.seed ^ 0x1a3f5);
  const features: LawnFeature[] = [];
  const fields: LawnField[] = [];
  const near = (x: number, z: number, d: number) => features.some((f) => Math.hypot(f.x - x, f.z - z) < d + f.len * 0.5)
    || fields.some((f) => x > f.x0 - d && x < f.x1 + d && z > f.z0 - d && z < f.z1 + d);
  /** longest clear run through (x,z) along rot, up to `max` m; returns [centre offset, length] */
  const run = (x: number, z: number, rot: number, max: number): [number, number] => {
    const tx = Math.cos(rot), tz = Math.sin(rot);
    let a = 0, b = 0;
    while (a < max / 2 && lawnOK(x - tx * (a + 1), z - tz * (a + 1), 0.8)) a++;
    while (b < max / 2 && lawnOK(x + tx * (b + 1), z + tz * (b + 1), 0.8)) b++;
    return [(b - a) / 2, a + b];
  };
  // --- field patches (ploughed / crop / wheat) in the larger lawns
  for (let k = 0; k < 900 && fields.length < 7; k++) {
    const a = rng.next() * Math.PI * 2, d = 40 + Math.sqrt(rng.next()) * 105;
    const cx = Math.round(Math.cos(a) * d), cz = Math.round(Math.sin(a) * d);
    const w = 12 + Math.round(rng.next() * 8), dd = 10 + Math.round(rng.next() * 8);
    const f = { x0: cx - w / 2, x1: cx + w / 2, z0: cz - dd / 2, z1: cz + dd / 2, type: rng.next() < 0.5 ? 0 : 2 };
    if (fields.some((o) => Math.hypot((o.x0 + o.x1) / 2 - cx, (o.z0 + o.z1) / 2 - cz) < 34)) continue;
    let ok = true;
    for (let z = f.z0 - 2; z <= f.z1 + 2 && ok; z += 2) for (let x = f.x0 - 2; x <= f.x1 + 2 && ok; x += 2) if (!lawnOK(x, z, 1.5, true)) ok = false;
    if (ok) fields.push(f);
  }
  // --- point features on a jittered grid
  const S = 7;
  for (let gz = -170; gz <= 170; gz += S) for (let gx = -170; gx <= 170; gx += S) {
    const x = gx + (rng.next() - 0.5) * S * 0.8, z = gz + (rng.next() - 0.5) * S * 0.8;
    const roll = rng.next(), rot = rng.next() * Math.PI, seed = Math.floor(rng.next() * 1e6);
    if (!lawnOK(x, z, 1) || near(x, z, 5)) continue;
    if (roll < 0.45) {
      // hedgerow / fence run along the longest clear line through the spot
      const [o, len] = run(x, z, rot, roll < 0.3 ? 22 : 16);
      if (len >= 6) features.push({ kind: roll < 0.3 ? 'hedge' : 'fence', x: x + Math.cos(rot) * o, z: z + Math.sin(rot) * o, rot, len, seed });
    } else if (roll < 0.56) {
      let ok = true;
      for (const [dx, dz] of [[-2.5, -2.5], [2.5, -2.5], [-2.5, 2.5], [2.5, 2.5], [0, 0]]) if (!lawnOK(x + dx, z + dz, 2)) ok = false;
      if (ok) features.push({ kind: 'shed', x, z, rot: Math.round(rot / (Math.PI / 2)) * (Math.PI / 2) + (rng.next() - 0.5) * 0.3, len: 3, seed });
    } else if (roll < 0.78) {
      let ok = true;
      for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; if (!lawnOK(x + Math.cos(a) * 2.5, z + Math.sin(a) * 2.5, 1, true)) ok = false; }
      if (ok) features.push({ kind: 'rocks', x, z, rot, len: 4, seed });
    } else {
      let ok = true;
      for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; if (!lawnOK(x + Math.cos(a) * 4, z + Math.sin(a) * 4, 1, true)) ok = false; }
      if (ok) features.push({ kind: 'grove', x, z, rot, len: 7, seed });
    }
  }
  cache = { features, fields };
  return cache;
}
