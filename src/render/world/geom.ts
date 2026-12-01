// Geometry accumulation helpers: every static part is converted to a non-indexed geometry with
// position / normal / color / aMat attributes so whole regions can be merged into one draw call
// that uses the shared "uber" material (see uber.ts for the aMat pattern codes).
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
export { mergeVertices };

/** aMat pattern codes understood by the uber shader. */
export const M = {
  plain: 0, plaster: 1, planks: 2, tiles: 3, corr: 4, stone: 5, brick: 6, concrete: 7, metal: 8,
  gold: 9, vplanks: 10, glass: 11, leaf: 12, asphalt: 13, cloth: 14, hay: 15, corrX: 16, corrZ: 17,
  lamp: 18, rock: 19, bark: 20, paint: 21, card: 22,
  /** weathered variants (buildings): plaster with rain streaks / damp patches / spalls, roof tiles with
   *  per-tile tone + grime runs, the same with moss, rubber/plastic (matte dark) */
  plasterW: 23, tilesW: 24, tilesMoss: 25, rubber: 26,
} as const;

const _c = new THREE.Color();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

const unitBox = new THREE.BoxGeometry(1, 1, 1);

/** Prepare a geometry: non-indexed, only position/normal + color + aMat. */
/** color = -1 keeps the geometry's existing color + aMat attributes */
export function prep(g: THREE.BufferGeometry, color: number | THREE.Color, mat: number, shade = 0): THREE.BufferGeometry {
  let ng = g.index ? g.toNonIndexed() : g.clone();
  for (const k of Object.keys(ng.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color' && k !== 'aMat') ng.deleteAttribute(k);
  if (!ng.attributes.normal) ng.computeVertexNormals();
  const n = ng.attributes.position.count;
  if (!(color === -1 && ng.attributes.color)) {
    const col = new Float32Array(n * 3);
    _c.set(color as any);
    const pos = ng.attributes.position.array as Float32Array;
    for (let i = 0; i < n; i++) {
      let k = 1;
      if (shade) k = 1 - shade + shade * Math.min(1, Math.max(0, pos[i * 3 + 1])); // darker toward local y=0
      col[i * 3] = _c.r * k; col[i * 3 + 1] = _c.g * k; col[i * 3 + 2] = _c.b * k;
    }
    ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  if (!(color === -1 && ng.attributes.aMat)) ng.setAttribute('aMat', new THREE.BufferAttribute(new Float32Array(n).fill(mat), 1));
  return ng;
}

export class Parts {
  geos: THREE.BufferGeometry[] = [];
  /** add a geometry transformed by matrix */
  add(g: THREE.BufferGeometry, m: THREE.Matrix4 | null, color: number | THREE.Color, mat: number, shade = 0) {
    const p = prep(g, color, mat, shade);
    if (m) p.applyMatrix4(m);
    this.geos.push(p);
    return p;
  }
  /** axis-aligned box from min/max */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: number | THREE.Color, mat: number) {
    if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4 || z1 - z0 < 1e-4) return;
    _m.makeScale(x1 - x0, y1 - y0, z1 - z0).setPosition((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    this.add(unitBox, _m, color, mat);
  }
  /** centered box with optional Y rotation */
  cbox(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number | THREE.Color, mat: number, rotY = 0) {
    _q.setFromAxisAngle(_up, rotY);
    _m.compose(_v.set(x, y, z), _q, _s.set(sx, sy, sz));
    this.add(unitBox, _m, color, mat);
  }
  /** box beam between two points with square cross-section t (or t x t2) */
  beam(ax: number, ay: number, az: number, bx: number, by: number, bz: number, t: number, color: number | THREE.Color, mat: number, t2 = t) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return;
    _v.set(dx / len, dy / len, dz / len);
    _q.setFromUnitVectors(_up, _v);
    _m.compose(_s.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), _q, new THREE.Vector3(t, len, t2));
    this.add(unitBox, _m, color, mat);
  }
  /** cylinder centred at x,z with base at y0 */
  cyl(x: number, y0: number, z: number, rTop: number, rBot: number, h: number, seg: number, color: number | THREE.Color, mat: number, open = false) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open);
    g.translate(x, y0 + h / 2, z);
    this.add(g, null, color, mat);
    g.dispose();
  }
  /** horizontal cylinder along axis 'x' or 'z' */
  hcyl(x: number, y: number, z: number, r: number, len: number, seg: number, axis: 'x' | 'z', color: number | THREE.Color, mat: number) {
    const g = new THREE.CylinderGeometry(r, r, len, seg);
    if (axis === 'x') g.rotateZ(Math.PI / 2); else g.rotateX(Math.PI / 2);
    g.translate(x, y, z);
    this.add(g, null, color, mat);
    g.dispose();
  }
  /** arbitrary triangle list (flat), points as [x,y,z,...] */
  tris(pts: number[], color: number | THREE.Color, mat: number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    g.computeVertexNormals();
    this.add(g, null, color, mat);
  }
  quad(a: number[], b: number[], c: number[], d: number[], color: number | THREE.Color, mat: number) {
    this.tris([...a, ...b, ...c, ...a, ...c, ...d], color, mat);
  }
  merge(): THREE.BufferGeometry | null {
    if (!this.geos.length) return null;
    const g = mergeGeometries(this.geos, false);
    for (const x of this.geos) x.dispose();
    this.geos = [];
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

/** Spatially bucketed parts (for frustum culling of merged static geometry). */
export class ChunkedParts {
  chunks = new Map<string, Parts>();
  constructor(public size = 48) {}
  at(x: number, z: number): Parts {
    const k = Math.floor(x / this.size) + ',' + Math.floor(z / this.size);
    let p = this.chunks.get(k);
    if (!p) { p = new Parts(); this.chunks.set(k, p); }
    return p;
  }
  build(material: THREE.Material, parent: THREE.Object3D, shadows: boolean, name: string): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const [k, p] of this.chunks) {
      const g = p.merge(); if (!g) continue;
      const mesh = new THREE.Mesh(g, material);
      mesh.name = name + ':' + k;
      mesh.castShadow = shadows; mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false; mesh.updateMatrix();
      parent.add(mesh); out.push(mesh);
    }
    return out;
  }
}

/** Deterministic hash in [0,1). */
export function h1(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Displace a geometry's vertices radially using smooth 3D noise (for rocks, foliage blobs). */
export function displace(g: THREE.BufferGeometry, amt: number, freq: number, seed: number, smooth = false): THREE.BufferGeometry {
  if (smooth) { g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g); }
  const pos = g.attributes.position as THREE.BufferAttribute;
  // weld-aware: same position -> same offset, since noise is a function of position
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const l = Math.hypot(x, y, z) || 1;
    const n = noise3(x * freq + seed, y * freq - seed * 0.7, z * freq + seed * 1.3) * 0.7 + noise3(x * freq * 2.3, y * freq * 2.3 + seed, z * freq * 2.3) * 0.3;
    const k = 1 + n * amt;
    pos.setXYZ(i, x * k, y * k, z * k);
    void l;
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

function hash3(x: number, y: number, z: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (((h ^ (h >>> 16)) >>> 0) / 4294967296) * 2 - 1;
}
export function noise3(x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(hash3(xi, yi, zi), hash3(xi + 1, yi, zi), u), l(hash3(xi, yi + 1, zi), hash3(xi + 1, yi + 1, zi), u), v),
    l(l(hash3(xi, yi, zi + 1), hash3(xi + 1, yi, zi + 1), u), l(hash3(xi, yi + 1, zi + 1), hash3(xi + 1, yi + 1, zi + 1), u), v),
    w,
  );
}

/** Split instances into spatial cells so frustum culling (main + shadow pass) works per cell. */
export function cellInstances(geo: THREE.BufferGeometry, mat: THREE.Material, mats: THREE.Matrix4[], cols: THREE.Color[] | null, cell: number, parent: THREE.Object3D, name: string, cast: boolean): THREE.InstancedMesh[] {
  const groups = new Map<string, number[]>();
  const v = new THREE.Vector3();
  mats.forEach((m, i) => { v.setFromMatrixPosition(m); const k = Math.floor(v.x / cell) + ',' + Math.floor(v.z / cell); let g = groups.get(k); if (!g) groups.set(k, (g = [])); g.push(i); });
  const out: THREE.InstancedMesh[] = [];
  for (const [k, ids] of groups) {
    const im = new THREE.InstancedMesh(geo, mat, ids.length);
    ids.forEach((id, j) => { im.setMatrixAt(j, mats[id]); if (cols) im.setColorAt(j, cols[id]); });
    im.name = name + ':' + k; im.castShadow = cast; im.receiveShadow = true;
    im.computeBoundingSphere(); im.computeBoundingBox();
    parent.add(im); out.push(im);
  }
  return out;
}

/** Darken vertex colours toward a ground height (cheap baked AO / grounding). */
export function groundAO(geos: THREE.BufferGeometry[], ground: number, span = 2.4, k = 0.32) {
  for (const g of geos) {
    const p = g.attributes.position as THREE.BufferAttribute, c = g.attributes.color as THREE.BufferAttribute;
    if (!c) continue;
    for (let i = 0; i < p.count; i++) {
      const t = Math.max(0, Math.min(1, (p.getY(i) - ground) / span));
      const f = 1 - k * (1 - t * t * (3 - 2 * t));
      c.setXYZ(i, c.getX(i) * f, c.getY(i) * f, c.getZ(i) * f);
    }
  }
}

/**
 * Faceted, cleaved rock (flat-shaded): a lumpy icosphere whose vertices are clamped onto 5–7 random
 * cleavage planes (big flat facets + sharp edges), a near-flat top cut, flattened base.
 * Normalised so the base sits at y = 0, height = 1 and horizontal radius ~= 1. Vertex colour is
 * pre-darkened toward the base (baked contact AO); aMat = rock (triplanar strata + moss).
 * shape: 0 blocky, 1 tall slab, 2 low flat slab, 3 rounded boulder
 */
export function facetedRock(seed: number, shape = 0): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 1);
  g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g);
  const p = g.attributes.position as THREE.BufferAttribute;
  const sc = shape === 1 ? [0.75, 1.35, 0.6] : shape === 2 ? [1.25, 0.5, 1.0] : shape === 3 ? [1.0, 0.85, 0.95] : [1.0, 0.85, 0.85];
  const cuts: [THREE.Vector3, number][] = [];
  const nc = shape === 3 ? 4 : 6 + Math.floor(h1(seed * 3.3) * 2);
  for (let k = 0; k < nc; k++) {
    const a = h1(seed * 13 + k * 1.7) * Math.PI * 2, e = (h1(seed * 7 + k * 3.1) - 0.35) * 1.3;
    cuts.push([new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)).normalize(), (shape === 3 ? 0.78 : 0.6) + h1(seed + k * 5.3) * 0.22]);
  }
  cuts.push([new THREE.Vector3((h1(seed * 2.1) - 0.5) * 0.5, 1, (h1(seed * 4.3) - 0.5) * 0.5).normalize(), 0.55 + h1(seed * 9.1) * 0.2]);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    v.multiplyScalar(1 + noise3(v.x * 1.7 + seed, v.y * 1.7, v.z * 1.7 - seed) * 0.22);
    for (const [n, d] of cuts) { const pr = v.dot(n); if (pr > d) v.addScaledVector(n, -(pr - d)); }
    v.set(v.x * sc[0], v.y * sc[1], v.z * sc[2]);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g = g.toNonIndexed();
  const q = g.attributes.position as THREE.BufferAttribute;
  let minY = 1e9, maxY = -1e9, mr = 0;
  for (let i = 0; i < q.count; i++) { minY = Math.min(minY, q.getY(i)); maxY = Math.max(maxY, q.getY(i)); }
  const base = minY + (maxY - minY) * 0.18;
  for (let i = 0; i < q.count; i++) { if (q.getY(i) < base) q.setY(i, base - (base - q.getY(i)) * 0.25); mr = Math.max(mr, Math.hypot(q.getX(i), q.getZ(i))); }
  minY = 1e9; maxY = -1e9; for (let i = 0; i < q.count; i++) { minY = Math.min(minY, q.getY(i)); maxY = Math.max(maxY, q.getY(i)); }
  for (let i = 0; i < q.count; i++) q.setXYZ(i, q.getX(i) / mr, (q.getY(i) - minY) / (maxY - minY), q.getZ(i) / mr);
  g.computeVertexNormals();
  const out = prep(g, 0xffffff, M.rock);
  const c = out.attributes.color as THREE.BufferAttribute, pp = out.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < c.count; i++) { const k = 0.62 + 0.38 * Math.min(1, pp.getY(i) / 0.45); c.setXYZ(i, k, k, k); }
  return out;
}
