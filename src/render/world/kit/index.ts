// Prop kit: one model for every PropKind in src/shared/props.ts, fitted EXACTLY to its collider
// footprint (w along local X, d along Z, top = ground + h; rot 0 or PI/2 swaps w/d), sunk slightly
// into the terrain with baked contact AO. Models are cached per kind+variant and merged into the
// spatial chunks of the shared uber material:
//   - big/cover props + vehicles -> the main static chunks (cast shadows, zero extra draw calls)
//   - small props (bins, planters, stumps, logs, campfires, poles) -> a no-shadow chunk set
// Camo nets (decor, no collider) are draped from each camo_net pole over neighbouring trucks/tents.
import * as THREE from 'three';
import { MAP, heightAt, type Obstacle } from '../../../shared/map';
import { PROP_SPECS, type PropKind } from '../../../shared/props';
import type { Quality } from '../../contracts';
import { ChunkedParts, Parts, M, h1, groundAO, noise3 } from '../geom';
import { fitTo } from './util';
import { VEHICLES, sedan } from './vehicles';
import { ITEMS } from './items';
import { preloadCars, carGeo } from './cars';
import { buildDressing } from './dressing';
import { buildDecals } from './decals';

export const KIT_KINDS = Object.keys(PROP_SPECS) as PropKind[];
const isKit = (k: string): k is PropKind => k in PROP_SPECS;

/** shadow casters (vehicles, tents, structures, cover); everything else is drawn without shadows */
const CAST = new Set<PropKind>(['car', 'pickup', 'van', 'dumpster', 'barrier', 'gardenwall', 'elecbox', 'mil_truck', 'jeep', 'tent', 'guardpost', 'ammo_stack', 'fuel_drums',
  'forklift', 'delivery_truck', 'pallet_stack', 'rack', 'shed_small', 'generator', 'boat_beached', 'cargo_net', 'tractor', 'rock_cluster', 'woodpile']);
const SINK: Partial<Record<PropKind, number>> = { rock_cluster: 0.12, log: 0.08, stump: 0.06, campfire_site: 0.03, boat_beached: 0.1, gardenwall: 0.08, tent: 0.03 };

export function preloadKit(): Promise<void> { return preloadCars(); }

const cache = new Map<string, THREE.BufferGeometry>();
/** fitted local-frame model for an obstacle-like spec (cached) */
export function kitModel(kind: PropKind, variant: number, id: number, detail: boolean): THREE.BufferGeometry {
  const sp = PROP_SPECS[kind];
  let key = kind + ':' + variant + ':' + (detail ? 1 : 0);
  let car: [number, number, boolean, number] | null = null;
  if (kind === 'car') {
    const damaged = variant >= 4 || h1(id * 2.7 + 0.3) < 0.3;
    car = [variant % 4, (id * 3 + variant * 5 + Math.floor(h1(id * 0.37) * 2)) % 8, damaged, damaged ? id % 3 : 0];
    key = 'car:' + car.join(':');
  }
  let g = cache.get(key);
  if (g) return g;
  const sink = SINK[kind] ?? 0.05;
  if (car) {
    const cg = carGeo(car[0], car[1], car[2], car[3]);
    if (cg) g = cg;
  }
  if (!g) {
    const P = new Parts();
    const fn = (VEHICLES as Record<string, (P: Parts, v: number, d: boolean) => void>)[kind] ?? (ITEMS as Record<string, (P: Parts, v: number, d: boolean) => void>)[kind] ?? (kind === 'car' ? sedan : null);
    if (fn) fn(P, variant, detail);
    else P.box(-sp.w / 2, sp.w / 2, 0, sp.h, -sp.d / 2, sp.d / 2, 0xff00ff, M.plain); // unknown kind: loud placeholder
    g = P.merge()!;
  }
  fitTo(g, sp.w, sp.d, sp.h + sink);
  cache.set(key, g);
  return g;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _up = new THREE.Vector3(0, 1, 0);
/** world transform for an obstacle (footprint centre on the ground, rot + optional 180° flip) */
export function kitMatrix(o: Obstacle, out = new THREE.Matrix4()): THREE.Matrix4 {
  const kind = o.kind as PropKind;
  const sink = SINK[kind] ?? 0.05;
  const flip = h1(o.id * 0.917 + 0.13) > 0.5 ? Math.PI : 0;
  _q.setFromAxisAngle(_up, (Math.abs(Math.sin(o.rot)) > 0.5 ? Math.PI / 2 : 0) + flip);
  return out.compose(_p.set(o.x, heightAt(o.x, o.z) - sink, o.z), _q, _s);
}

/** Render every PropKind obstacle in MAP.obstacles. Big ones merge into `stat` (built later by the
 *  caller with shadows); small ones + camo nets go into their own chunks, built here. */
export function buildKit(stat: ChunkedParts, parent: THREE.Object3D, mat: THREE.Material, q: Quality, shadows: boolean) {
  if (typeof location !== 'undefined' && location.search.includes('nokit')) return 0; // debug: measure without the kit
  const detail = q !== 'low';
  const small = new ChunkedParts(48);
  let n = 0;
  for (const o of MAP.obstacles) {
    if (!isKit(o.kind)) continue;
    const kind = o.kind;
    const g = kitModel(kind, o.variant ?? 0, o.id, detail);
    kitMatrix(o, _m);
    const P = (CAST.has(kind) ? stat : small).at(o.x, o.z);
    const added = P.add(g, _m, -1 as any, 0);
    const ground = heightAt(o.x, o.z);
    groundAO([added], ground, Math.min(1.4, PROP_SPECS[kind].h * 0.6), kind === 'rock_cluster' ? 0.2 : 0.34);
    n++;
  }
  if (detail) { buildDressing(parent, mat); }
  if (detail) camoNets(parent);
  buildDecals(parent); // soft contact shadows (+ oil stains on medium/high), all qualities
  small.build(mat, parent, false, 'kit-small');
  return n;
}

// ------------------------------------------------------------------ camo nets (decor)
interface Sup { x0: number; x1: number; z0: number; z1: number; y: number }
const NET_TRIS: number[] = [], NET_COL: number[] = [];
function netTexture(): THREE.Texture {
  // clean woodland camo: large soft-edged blobs in 3 tones (~60% alpha) over a faint net (~15%), no dots/dither
  const N = 256, cv = document.createElement('canvas'); cv.width = cv.height = N;
  const c = cv.getContext('2d')!;
  c.fillStyle = 'rgba(96,104,70,0.16)'; c.fillRect(0, 0, N, N);
  const tones = ['rgba(92,102,62,0.62)', 'rgba(140,124,86,0.6)', 'rgba(64,74,46,0.64)'];
  for (let k = 0; k < 26; k++) {
    const x = h1(k * 3.1 + 0.4) * N, y = h1(k * 7.7 + 0.2) * N, R = 18 + h1(k * 1.3) * 26, tone = tones[k % 3];
    c.fillStyle = tone;
    for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) {
      c.beginPath();
      for (let j = 0; j <= 14; j++) { const a = (j / 14) * Math.PI * 2, rr = R * (0.65 + 0.35 * h1(k * 11 + j)); const px = x + ox + Math.cos(a) * rr * 1.3, py = y + oy + Math.sin(a) * rr * 0.8; if (j) c.lineTo(px, py); else c.moveTo(px, py); }
      c.closePath(); c.fill();
    }
  }
  c.strokeStyle = 'rgba(50,56,38,0.35)'; c.lineWidth = 1.5;
  for (let i = -N; i < N * 2; i += 16) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + N, N); c.stroke(); c.beginPath(); c.moveTo(i, N); c.lineTo(i + N, 0); c.stroke(); }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function camoNets(parent: THREE.Object3D) {
  NET_TRIS.length = 0; NET_COL.length = 0;
  camoNetGeo();
  if (!NET_TRIS.length) return;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(NET_TRIS, 3));
  g.computeVertexNormals();
  g.setAttribute('color', new THREE.Float32BufferAttribute(NET_COL, 3));
  g.setAttribute('aMat', new THREE.BufferAttribute(new Float32Array(NET_TRIS.length / 3).fill(M.card), 1));
  const uv: number[] = []; for (let i = 0; i < NET_TRIS.length; i += 3) uv.push(NET_TRIS[i] * 0.16, NET_TRIS[i + 2] * 0.16);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeBoundingSphere();
  const nm = new THREE.MeshStandardMaterial({ map: netTexture(), vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.95 });
  const mesh = new THREE.Mesh(g, nm);
  mesh.name = 'camo-nets'; mesh.castShadow = false; mesh.receiveShadow = true; mesh.renderOrder = 2;
  parent.add(mesh);
}
function camoNetGeo() {
  const poles = MAP.obstacles.filter((o) => o.kind === 'camo_net');
  const done = new Set<number>();
  for (const p of poles) {
    if (done.has(p.id)) continue;
    // support set: this pole, other poles within 10 m, trucks/tents/jeeps/guardposts/crates within 7 m of any pole
    // variant 1 poles = one shared motor-pool net (all of them); otherwise poles within 10 m
    const group = (p.variant ?? 0) === 1 ? poles.filter((o) => (o.variant ?? 0) === 1) : poles.filter((o) => (o.variant ?? 0) !== 1 && Math.hypot(o.x - p.x, o.z - p.z) < 10);
    group.forEach((o) => done.add(o.id));
    const sups: Sup[] = group.map((o) => ({ x0: o.x, x1: o.x, z0: o.z, z1: o.z, y: heightAt(o.x, o.z) + 3.05 }));
    const near = MAP.obstacles.filter((o) => (o.kind === 'mil_truck' || o.kind === 'tent' || o.kind === 'jeep' || o.kind === 'guardpost' || o.kind === 'ammo_stack') && group.some((g) => Math.hypot(o.x - g.x, o.z - g.z) < 7.5));
    for (const o of near) {
      const rotd = Math.abs(Math.sin(o.rot)) > 0.5, w = rotd ? o.d : o.w, d = rotd ? o.w : o.d;
      sups.push({ x0: o.x - w / 2 + 0.2, x1: o.x + w / 2 - 0.2, z0: o.z - d / 2 + 0.2, z1: o.z + d / 2 - 0.2, y: heightAt(o.x, o.z) + o.h + 0.3 });
    }
    // net outline: convex hull of the POLES (vehicles/tents under it only lift the sheet), grown 0.8 m
    const pts: [number, number][] = group.map((o) => [o.x, o.z]);
    if (pts.length < 3) { const o = group[0], ex = pts.length === 2 ? 0 : 2.8; for (const [dx, dz] of [[-ex - 0.01, -2.2], [ex + 0.01, -2.2], [ex, 2.2], [-ex, 2.2]]) pts.push([o.x + dx, o.z + dz]); }
    const hull = convexHull(pts);
    const cx = hull.reduce((a, b) => a + b[0], 0) / hull.length, cz = hull.reduce((a, b) => a + b[1], 0) / hull.length;
    const grown = hull.map(([x, z]) => { const dx = x - cx, dz = z - cz, l = Math.hypot(dx, dz) || 1; return [x + (dx / l) * 0.8, z + (dz / l) * 0.8] as [number, number]; });
    drape(grown, cx, cz, sups, p.id, group.length >= 3 ? 0.16 : 0.32);
  }
}
function convexHull(p: [number, number][]): [number, number][] {
  const s = [...p].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [], up: [number, number][] = [];
  for (const q of s) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = s.length - 1; i >= 0; i--) { const q = s[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
function inPoly(x: number, z: number, poly: [number, number][]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
function drape(poly: [number, number][], cx: number, cz: number, sups: Sup[], seed: number, sag: number) {
  const H = (x: number, z: number, edge: number) => {
    let y = -1e9;
    for (const s of sups) { const dx = Math.max(s.x0 - x, 0, x - s.x1), dz = Math.max(s.z0 - z, 0, z - s.z1); y = Math.max(y, s.y - Math.hypot(dx, dz) * sag); }
    y = Math.max(y, heightAt(x, z) + 2.7) - edge * 0.3; // headroom for fighters; the hem hangs a little
    return y + noise3(x * 0.9 + seed, z * 0.9, 0.5) * 0.12;
  };
  const cols = [new THREE.Color(0x4a5634), new THREE.Color(0x5d6440), new THREE.Color(0x6b5f40), new THREE.Color(0x3c4a2e)];
  const c = new THREE.Color();
  const tris: number[] = [], col: number[] = [];
  // radial mesh: rings from the centre to the exact hull outline (clean edges), boundary subdivided
  const bnd: [number, number][] = [];
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % poly.length], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.6));
    for (let k = 0; k < n; k++) bnd.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  const R = 10;
  const vp = (i: number, r: number): number[] => { const [bx, bz] = bnd[i % bnd.length], t = r / R; const x = cx + (bx - cx) * t, z = cz + (bz - cz) * t; return [x, H(x, z, r === R ? 1 : 0), z]; };
  const push = (p: number[]) => { tris.push(p[0], p[1], p[2]); const k = noise3(p[0] * 0.5 + seed * 3, p[2] * 0.5, 1.7) * 0.5 + 0.5; const f = 0.82 + k * 0.3; c.setRGB(f, f * (0.97 + h1(p[0] * 13.1 + p[2] * 7.7) * 0.06), f * 0.95); col.push(c.r, c.g, c.b); };
  for (let i = 0; i < bnd.length; i++) for (let r = 0; r < R; r++) {
    const a0 = vp(i, r), a1 = vp(i, r + 1), b0 = vp(i + 1, r), b1 = vp(i + 1, r + 1);
    // orient upward
    const up = (p: number[], q: number[], w: number[]) => ((q[2] - p[2]) * (w[0] - p[0]) - (q[0] - p[0]) * (w[2] - p[2])) >= 0;
    if (up(a0, a1, b1)) { push(a0); push(a1); push(b1); } else { push(a0); push(b1); push(a1); }
    if (r > 0) { if (up(a0, b1, b0)) { push(a0); push(b1); push(b0); } else { push(a0); push(b0); push(b1); } }
  }
  for (const v of tris) NET_TRIS.push(v);
  for (const v of col) NET_COL.push(v);
}
