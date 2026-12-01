// Vegetation: instanced broadleaf trees + pines (vertex wind sway) on MAP tree/pine colliders,
// decorative bushes (low, walk-through), and a near-camera window of instanced grass tufts,
// wheat and wildflowers that is refilled only when the focus crosses a cell boundary.
import * as THREE from 'three';
import { lawnLayout, lawnOK } from './lawn';
import { MAP, heightAt, onBridge, isWater, distToRiver, riverHalfAt, doorApproach, onQuay } from '../../shared/map';
import { Rng } from '../../shared/rng';
import type { Quality } from '../contracts';
import { Parts, M, h1, displace, cellInstances } from './geom';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeUber } from './uber';
import { splatAt, grassAt, PAL, EXT, SN, PLOTS, treeDistAt, forestAt, glades, stampGround, pathAt } from './terrain';
import { sampleNoise } from './noise';
import { ISLET_PINES } from './islets';

const _c = new THREE.Color(), _c2 = new THREE.Color();
const nearNet = (x: number, z: number) => MAP.obstacles.some((o) => /camo/.test(String(o.kind)) && Math.hypot(o.x - x, o.z - z) < 9);
const smoothstepJS = (e0: number, e1: number, x: number) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

function colorize(g: THREE.BufferGeometry, fn: (x: number, y: number, z: number, nx: number, ny: number, nz: number) => THREE.Color, mat: number): THREE.BufferGeometry {
  let ng = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(ng.attributes)) if (k !== 'position' && k !== 'normal') ng.deleteAttribute(k);
  const p = ng.attributes.position as THREE.BufferAttribute, n = ng.attributes.normal as THREE.BufferAttribute;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const c = fn(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i)); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  ng.setAttribute('aMat', new THREE.BufferAttribute(new Float32Array(p.count).fill(mat), 1));
  return ng;
}

const LEAF_DARK = new THREE.Color(0x263d14), LEAF_LIGHT = new THREE.Color(0x86a238);
const PINE_DARK = new THREE.Color(0x2b4d26), PINE_LIGHT = new THREE.Color(0x6a9248); // mid ~#3F6E34
const BIRCH_DARK = new THREE.Color(0x3d5a1c), BIRCH_LIGHT = new THREE.Color(0xa9bf52);

/** leaf-cluster atlas: left 28% opaque white (solids), right part = alpha-cut leaf cluster */
let leafTex: THREE.CanvasTexture | null = null;
function leafTexture(): THREE.CanvasTexture {
  if (leafTex) return leafTex;
  const S = 512, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, S * 0.28, S);
  // a clean leaf cluster: a few lobed clumps of medium-size leaves with a soft top-lit gradient
  // (large shapes -> crisp alpha-tested silhouettes without grainy speckle at distance)
  const x0 = S * 0.3, w = S * 0.7, cx = x0 + w / 2, cy = S / 2, R = Math.min(w, S) * 0.44;
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const clumps: [number, number, number][] = [[cx, cy, R * 0.55]];
  for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2 + rnd() * 0.5; clumps.push([cx + Math.cos(a) * R * 0.52, cy + Math.sin(a) * R * 0.52, R * (0.36 + rnd() * 0.1)]); }
  for (const pass of [0, 1]) for (const [ux, uy, ur] of clumps) {
    const n = pass === 0 ? 26 : 16;
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * ur * (pass === 0 ? 0.95 : 0.6);
      const x = ux + Math.cos(a) * d, y = uy + Math.sin(a) * d;
      // light from the top-left, darker toward the clump's lower edge
      const lit = Math.max(0, Math.min(1, 0.55 - ((y - uy) / ur) * 0.35 - ((x - ux) / ur) * 0.15 + (pass ? 0.25 : 0) + (rnd() - 0.5) * 0.15));
      const l = Math.round(150 + lit * 105);
      g.save(); g.translate(x, y); g.rotate(a + (rnd() - 0.5) * 0.8);
      g.fillStyle = `rgb(${l - 6},${l},${l - 28})`;
      const L = 15 + rnd() * 9, W = 7 + rnd() * 3;
      g.beginPath(); g.moveTo(-L, 0); g.quadraticCurveTo(0, -W, L, 0); g.quadraticCurveTo(0, W, -L, 0); g.fill();
      g.restore();
    }
  }
  leafTex = new THREE.CanvasTexture(cv);
  leafTex.colorSpace = THREE.SRGBColorSpace; leafTex.anisotropy = 4; leafTex.minFilter = THREE.LinearMipmapLinearFilter;
  return leafTex;
}

function withUv(g: THREE.BufferGeometry, u = 0.1, v = 0.5): THREE.BufferGeometry {
  const n = g.attributes.position.count, uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { uv[i * 2] = u; uv[i * 2 + 1] = v; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

const _ta = new THREE.Vector3(), _tb = new THREE.Vector3(), _tq = new THREE.Quaternion(), _tm = new THREE.Matrix4(), _tup = new THREE.Vector3(0, 1, 0);
/** tapered limb (5-sided cone frustum) from a (radius r0) to b (radius r1) */
export function taper(P: Parts, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r0: number, r1: number, color: number, mat: number, seg = 5) {
  _ta.set(bx - ax, by - ay, bz - az); const len = _ta.length(); if (len < 1e-3) return;
  const g = new THREE.CylinderGeometry(r1, r0, len, seg, 1, true);
  _tq.setFromUnitVectors(_tup, _ta.multiplyScalar(1 / len));
  _tm.compose(_tb.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), _tq, new THREE.Vector3(1, 1, 1));
  P.add(g, _tm, color, mat); g.dispose();
}
/** exposed roots flaring out of the trunk base and diving into the ground (baked dark toward the soil) */
function roots(P: Parts, seed: number, n: number, len: number, r: number, barkC: number) {
  for (let k = 0; k < n; k++) {
    const a = seed * 0.7 + (k / n) * Math.PI * 2 + (h1(seed + k * 3.7) - 0.5) * 0.8, l = len * (0.65 + h1(seed * 2 + k) * 0.6);
    const ca = Math.cos(a), sa = Math.sin(a), mx = ca * l * 0.45, mz = sa * l * 0.45;
    const c = new THREE.Color(barkC).multiplyScalar(1.05).getHex();
    taper(P, ca * r * 0.35, 0.38, sa * r * 0.35, mx, 0.05, mz, r * 0.6, r * 0.36, c, M.bark);
    taper(P, mx, 0.05, mz, ca * l, -0.1, sa * l, r * 0.36, r * 0.12, new THREE.Color(barkC).multiplyScalar(0.85).getHex(), M.bark);
  }
}

/** broadleaf silhouettes: 0 lobed oak, 1 round ball crown (lime), 2 slim birch/poplar, 3 wide umbrella crown */
function broadleaf(seed: number, detail: number, kindArg: boolean | number = false): THREE.BufferGeometry {
  const kind = typeof kindArg === 'boolean' ? (kindArg ? 2 : 0) : kindArg;
  const poplar = kind === 2;
  const P = new Parts();
  const trunkH = poplar ? 2.2 + h1(seed) * 0.5 : 3.2 + h1(seed) * 0.8;
  const barkC = poplar ? 0xcfc6b4 : 0x56402e;
  const tr = new THREE.CylinderGeometry(poplar ? 0.11 : 0.16, poplar ? 0.2 : 0.3, trunkH + (poplar ? 3.4 : 0.4), 8, 3);
  const tp = tr.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < tp.count; i++) { const y = tp.getY(i) + trunkH / 2 + 0.2; tp.setX(i, tp.getX(i) + Math.sin(y * 0.8 + seed) * (poplar ? 0.05 : 0.12) * (y / trunkH)); }
  tr.translate(0, (trunkH + (poplar ? 3.4 : 0.4)) / 2 - 0.4, 0); tr.computeVertexNormals();
  P.add(tr, null, barkC, M.bark);
  if (detail > 0) roots(P, seed, poplar ? 3 : 4 + Math.floor(h1(seed * 1.3) * 2), poplar ? 0.6 : 0.85, poplar ? 0.2 : 0.3, poplar ? 0x7a7062 : barkC);
  const blobs: [number, number, number, number][] = [];
  if (poplar) {
    for (let k = 0; k < 4; k++) {
      const y = trunkH + 0.6 + k * 1.35, rr = 1.45 * Math.sin(Math.PI * (0.2 + 0.72 * (k / 3))) + 0.4;
      const a = seed + k * 2.3;
      blobs.push([Math.cos(a) * 0.35, y, Math.sin(a) * 0.35, rr * (0.9 + h1(seed + k) * 0.25)]);
    }
  } else if (kind === 1) {
    // round ball: one big central lobe ringed by 5 large lobes (very clean silhouette)
    blobs.push([0, trunkH + 1.9, 0, 2.4]);
    for (let k = 0; k < 3; k++) {
      const a = seed + (k / 3) * Math.PI * 2;
      blobs.push([Math.cos(a) * 1.45, trunkH + 1.4 + (k % 2) * 0.7, Math.sin(a) * 1.45, 1.45 + h1(seed + k) * 0.25]);
    }
    blobs.push([0, trunkH + 3.2, 0, 1.5]);
  } else if (kind === 3) {
    // umbrella: wide, flat-topped crown on a taller bare trunk
    for (let k = 0; k < 3; k++) { const a = seed + k * 2.1, y0 = trunkH * 0.85; P.beam(0, y0, 0, Math.cos(a) * 1.8, y0 + 1.2, Math.sin(a) * 1.8, 0.11, barkC, M.bark); }
    blobs.push([0, trunkH + 1.6, 0, 1.8]);
    for (let k = 0; k < 4; k++) {
      const a = seed * 0.7 + (k / 4) * Math.PI * 2, rr = 2.0 + h1(seed + k) * 0.4;
      blobs.push([Math.cos(a) * rr, trunkH + 1.3 + h1(seed * 2 + k) * 0.4, Math.sin(a) * rr, 1.75 + h1(seed * 5 + k) * 0.25]);
    }
  } else {
    for (let k = 0; k < 4; k++) {
      const a = seed * 2.1 + k * 1.7, y0 = trunkH * (0.5 + k * 0.1);
      P.beam(0, y0, 0, Math.cos(a) * 1.5, y0 + 1.5, Math.sin(a) * 1.5, 0.12, barkC, M.bark);
    }
    // 4 big lobes round a central crown lobe: clean, chunky silhouette
    blobs.push([0, trunkH + 2.0, 0, 2.3]);
    for (let k = 0; k < 4; k++) {
      const a = seed * 1.3 + (k / 4) * Math.PI * 2 + (h1(seed + k) - 0.5) * 0.5, rr = 1.55 + h1(seed + k) * 0.3;
      blobs.push([Math.cos(a) * rr, trunkH + 1.0 + h1(seed * 3 + k) * 1.2, Math.sin(a) * rr, 1.55 + h1(seed * 7 + k) * 0.3]);
    }
  }
  const top = poplar ? trunkH + 5.8 : kind === 3 ? trunkH + 2.8 : trunkH + 4.4, ctr = new THREE.Vector3(0, poplar ? trunkH + 2.8 : trunkH + 1.8, 0);
  const PAL_D = [0x2c5c14, 0x3a6e1a, 0x47681a, 0x285418], PAL_L = [0x8cc232, 0xaad448, 0xbfd65a, 0x7cb43a];
  const LD = _c2.setHex(PAL_D[kind]).clone(), LL = _c2.setHex(PAL_L[kind]).clone();
  void BIRCH_DARK; void BIRCH_LIGHT; void LEAF_DARK; void LEAF_LIGHT;
  const tint = (y: number, ny: number, nx: number, jit: number) => _c.copy(LD).lerp(LL, Math.max(0, Math.min(1, 0.2 + ny * 0.35 + ((y - trunkH) / (top - trunkH)) * 0.45 + nx * 0.08 + jit)));
  for (const [bx, by, bz, br] of blobs) {
    let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail);
    g = displace(g, 0.12, 1.1, seed * 5 + bx * 3 + by, true); // smooth, chunky lobes
    g.scale(br * 0.74, br * (kind === 3 ? 0.5 : 0.66), br * 0.74); g.translate(bx, by, bz);
    P.geos.push(colorize(g, (x, y, z, nx, ny) => tint(y, ny, nx, (h1(x * 13 + z * 7 + y) - 0.5) * 0.12).multiplyScalar(0.92), M.leaf));
  }
  const solids = withUv(P.merge()!);
  // alpha-cut leaf cards scattered over the blob surfaces
  const pos: number[] = [], nrm: number[] = [], col: number[] = [], uv: number[] = [], am: number[] = [];
  const nCards = poplar ? (detail > 0 ? 12 : 6) : (detail > 0 ? 16 : 8); // a hint of leafy fringe only: lobes stay clean
  const d = new THREE.Vector3(), t = new THREE.Vector3(), bt = new THREE.Vector3(), p = new THREE.Vector3(), n = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < nCards; i++) {
    const [bx, by, bz, br] = blobs[i % blobs.length];
    const th = h1(seed * 31 + i) * Math.PI * 2, yy = -0.35 + h1(seed * 17 + i * 3) * 1.35;
    d.set(Math.cos(th) * Math.sqrt(Math.max(0, 1 - yy * yy)), Math.min(1, yy), Math.sin(th) * Math.sqrt(Math.max(0, 1 - yy * yy))).normalize();
    p.set(bx, by, bz).addScaledVector(d, br * 0.72);
    n.copy(d).add(t.set(h1(i * 5.1) - 0.5, h1(i * 2.3) - 0.5, h1(i * 7.7) - 0.5).multiplyScalar(0.9)).normalize();
    t.crossVectors(Math.abs(n.y) > 0.95 ? t.set(1, 0, 0) : up, n).normalize();
    bt.crossVectors(n, t).normalize();
    const rot = h1(i * 3.3 + seed) * Math.PI * 2, cr = Math.cos(rot), sr = Math.sin(rot);
    const sz = (1.9 + h1(i * 9.1) * 0.9) * (poplar ? 0.5 : 0.66);
    const cn = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const uvq = [[0.3, 0], [1, 0], [1, 1], [0.3, 1]];
    const vn = new THREE.Vector3().subVectors(p, ctr).normalize().lerp(d, 0.5).normalize();
    const verts = cn.map(([a, b]) => { const ua = a * cr - b * sr, ub = a * sr + b * cr; return new THREE.Vector3().copy(p).addScaledVector(t, ua * sz).addScaledVector(bt, ub * sz); });
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const v = verts[k];
      pos.push(v.x, v.y, v.z); nrm.push(vn.x, vn.y, vn.z); uv.push(uvq[k][0], uvq[k][1]); am.push(M.card);
      const c = tint(v.y, vn.y, vn.x, (h1(i * 1.9) - 0.5) * 0.2);
      col.push(c.r, c.g, c.b);
    }
  }
  const cards = new THREE.BufferGeometry();
  cards.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  cards.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  cards.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  cards.setAttribute('aMat', new THREE.Float32BufferAttribute(am, 1));
  cards.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const out = mergeGeometries([solids, cards])!;
  out.computeBoundingSphere();
  return out;
}

/** pine species: 0 = classic layered pine, 1 = tall slim spruce, 2 = short broad fir */
function pine(seed: number, kind = 0, detail = 1): THREE.BufferGeometry {
  const P = new Parts();
  const layers = kind === 1 ? 7 : kind === 2 ? 4 : 5;
  const rBase = kind === 1 ? 1.75 : kind === 2 ? 2.75 : 2.3, rTop = kind === 1 ? 0.35 : kind === 2 ? 0.9 : 0.7;
  const dy = kind === 1 ? 1.12 : kind === 2 ? 1.05 : 1.25, y0 = kind === 2 ? 1.1 : 1.6;
  P.cyl(0, -0.4, 0, 0.1, kind === 2 ? 0.26 : 0.22, kind === 1 ? 4.2 : 3.2, 7, kind === 1 ? 0x5a3e2a : 0x4e3a29, M.bark);
  if (detail > 0) roots(P, seed, 4, kind === 2 ? 0.75 : 0.65, 0.22, 0x5a4430);
  // stylized stacked tiers (bright, clean ledges with a dark underside), not faceted cones
  const DK = _c2.setHex(kind === 1 ? 0x285c2e : kind === 2 ? 0x356c22 : 0x2d6426).clone();
  const LT = _c2.setHex(kind === 1 ? 0x67a852 : kind === 2 ? 0x8ec44c : 0x78b848).clone();
  void PINE_DARK; void PINE_LIGHT;
  for (let k = 0; k < layers; k++) {
    const t = k / (layers - 1);
    const r = rBase - t * (rBase - rTop) + h1(seed + k) * 0.15, h = (kind === 1 ? 1.35 : 1.55) - t * 0.3, y = y0 + k * dy;
    let g: THREE.BufferGeometry = new THREE.ConeGeometry(r, h, 20, 3, true);
    // jagged, drooping skirt
    const p = g.attributes.position as THREE.BufferAttribute;
    const lobes = kind === 2 ? 7 : 5;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), yy = p.getY(i), z = p.getZ(i);
      if (yy < -h / 2 + 0.01) { const a = Math.atan2(z, x); const j = 1 + 0.04 * Math.sin(a * lobes + seed + k); p.setXYZ(i, x * j, yy - 0.1, z * j); }
    }
    g.computeVertexNormals();
    g.translate((h1(seed * 3 + k) - 0.5) * 0.12, y + h / 2, (h1(seed * 5 + k) - 0.5) * 0.12);
    const cg = colorize(g, (x, yy, z, nx, ny) => {
      const kk = Math.max(0, Math.min(1, 0.3 + (yy - y) / h * 0.6 + ny * 0.25 + nx * 0.12));
      return _c.copy(DK).lerp(LT, kk);
    }, M.leaf);
    P.geos.push(cg);
    // underside (cones are open): a darker disc so we never see through
    const d = new THREE.CircleGeometry(r * 0.95, 10); d.rotateX(Math.PI / 2); d.translate(0, y + 0.05, 0);
    P.add(d, null, DK.getHex(), M.leaf);
  }
  return withUv(P.merge()!);
}

function bushGeo(seed: number, wide = false): THREE.BufferGeometry {
  const P = new Parts();
  const n = wide ? 5 : 3 + Math.floor(h1(seed) * 2);
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + seed, rr = k === 0 ? 0 : wide ? 0.62 : 0.45;
    let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 1);
    g = displace(g, wide ? 0.38 : 0.3, wide ? 2.6 : 2.0, seed * 3 + k, true);
    const r = k === 0 ? (wide ? 0.55 : 0.62) : 0.45 + h1(seed + k) * 0.15;
    g.scale(r, r * (wide ? 0.62 : 0.8), r); g.translate(Math.cos(a) * rr, r * (wide ? 0.45 : 0.6), Math.sin(a) * rr);
    const D = wide ? _c2.setHex(0x2c4a1c).clone() : LEAF_DARK, L = wide ? _c2.setHex(0x6f9a3a).clone() : LEAF_LIGHT;
    P.geos.push(colorize(g, (x, y, z, nx, ny) => _c.copy(D).lerp(L, Math.max(0, Math.min(1, 0.3 + ny * 0.35 + y * 0.35))), M.leaf));
  }
  if (wide) {
    // small red berries / blossoms dotted over the top
    for (let k = 0; k < 14; k++) {
      const a = h1(seed * 5 + k) * Math.PI * 2, d = 0.2 + h1(seed * 7 + k * 1.3) * 0.75;
      const b = new THREE.OctahedronGeometry(0.06, 0); b.translate(Math.cos(a) * d, 0.48 + (1 - d) * 0.22, Math.sin(a) * d);
      P.add(b, null, k % 3 ? 0xb0302a : 0xe8d8c0, M.plain); b.dispose();
    }
  }
  return withUv(P.merge()!);
}

// ---------------------------------------------------------------- occupancy (colliders + roads) at 1 m
let occ: Uint8Array | null = null;
export function occupancy(): Uint8Array {
  if (occ) return occ;
  occ = new Uint8Array(SN * SN);
  const mark = (x0: number, x1: number, z0: number, z1: number) => {
    for (let z = Math.floor(z0); z <= Math.ceil(z1); z++) for (let x = Math.floor(x0); x <= Math.ceil(x1); x++) {
      const i = x + EXT, j = z + EXT; if (i >= 0 && j >= 0 && i < SN && j < SN) occ![j * SN + i] = 1;
    }
  };
  for (const b of MAP.buildings) mark(b.x - b.w / 2 - 0.4, b.x + b.w / 2 + 0.4, b.z - b.d / 2 - 0.4, b.z + b.d / 2 + 0.4);
  for (const a of MAP.aabbs) mark(a.minX - 0.2, a.maxX + 0.2, a.minZ - 0.2, a.maxZ + 0.2);
  for (const c of MAP.circles) mark(c.x - c.r, c.x + c.r, c.z - c.r, c.z + c.r);
  for (const b of MAP.bridges) mark(b.x - b.w / 2, b.x + b.w / 2, b.z - b.d / 2, b.z + b.d / 2);
  for (const c of MAP.crates) mark(c.pos.x - 1, c.pos.x + 1, c.pos.z - 1, c.pos.z + 1);
  // keep every door approach clear of decor (bushes, grass clumps, stones, saplings)
  for (const b of MAP.buildings) { const f = doorApproach(b); mark(f.x0 - 0.3, f.x1 + 0.3, f.z0 - 0.3, f.z1 + 0.3); }
  return occ;
}
function occupied(x: number, z: number) { const i = Math.round(x) + EXT, j = Math.round(z) + EXT; return i < 0 || j < 0 || i >= SN || j >= SN || occupancy()[j * SN + i] === 1; }
function roadNear(x: number, z: number) {
  // main asphalt roads are drawn as ribbons; keep vegetation off them
  for (const r of MAP.roads) {
    for (let i = 0; i < r.pts.length - 1; i++) {
      const a = r.pts[i], b = r.pts[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
      if (Math.hypot(a.x + dx * t - x, a.z + dz * t - z) < r.width / 2 + 0.6) return true;
    }
  }
  return false;
}

/** approximate terrain grass colour at a point (mirrors the terrain shader) */
const G1 = new THREE.Color(PAL.grass1), G2 = new THREE.Color(PAL.grass2), GD = new THREE.Color(PAL.dry);
function grassColor(x: number, z: number, out: THREE.Color) {
  const nM = sampleNoise(x * 0.014, z * 0.014, 1), nF = sampleNoise(x * 0.19, z * 0.19, 0);
  const t = Math.max(0, Math.min(1, (nM + (nF - 0.5) * 0.3 - 0.25) / 0.5));
  out.copy(G1).lerp(G2, t * t * (3 - 2 * t));
  const dry = Math.max(0, Math.min(1, (splatAt('C', x, z, 3) + (nF - 0.5) * 0.4 - 0.45) / 0.4));
  out.lerp(GD, dry * 0.4);
  return out;
}

export interface Vegetation { update(focus: THREE.Vector3): void; meshes: THREE.Object3D[] }

export function buildVegetation(parent: THREE.Object3D, q: Quality, shadows: boolean): Vegetation {
  const meshes: THREE.Object3D[] = [];
  const foliage = makeUber({ wind: 0.0035, cards: leafTexture() });
  const detail = q === 'low' ? 0 : 1;
  const m = new THREE.Matrix4(), quat = new THREE.Quaternion(), s = new THREE.Vector3(), pv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  // ---- trees
  const trees = MAP.obstacles.filter((o) => o.kind === 'tree');
  const pines = MAP.obstacles.filter((o) => o.kind === 'pine');
  const TV = 4; // 0 oak, 1 round ball, 2 poplar/birch, 3 umbrella
  const hsl = { h: 0, s: 0, l: 0 };
  const hueJitter = (id: number, out: THREE.Color) => { out.getHSL(hsl); out.setHSL(hsl.h + (h1(id * 9.7) - 0.5) * 0.075, hsl.s * (0.86 + h1(id * 4.1) * 0.26), hsl.l * (0.84 + h1(id * 6.3) * 0.3)); return out; };
  // species mix: in the Woodlands (and ~15% elsewhere) some broadleaf colliders are drawn as pines so
  // the forest reads as mixed (oak / round oak / birch-poplar / pine); collider radius is identical.
  const wood = MAP.regions.find((r) => r.id === 'woodlands')!;
  const asPine = (o: { id: number; x: number; z: number }) => h1(o.id * 2.17 + 0.3) < (Math.hypot(o.x - wood.center.x, o.z - wood.center.z) < wood.radius * 1.15 ? 0.3 : 0.12);
  const pineLike = trees.filter(asPine);
  const broad = trees.filter((o) => !asPine(o));
  // decorative grove trees on open lawns (lawn.ts layout; cosmetic, no colliders, kept small)
  const lawn = lawnLayout();
  const groveTrees: { x: number; z: number; id: number; sc: number }[] = [];
  for (const f of lawn.features) {
    if (f.kind !== 'grove') continue;
    const n = 1 + Math.floor(h1(f.seed * 1.9) * 3);
    for (let k = 0; k < n; k++) {
      const a = h1(f.seed + k * 2.3) * Math.PI * 2, d = k === 0 ? 0.5 : 2.2 + h1(f.seed * 3.1 + k) * 1.6;
      const x = f.x + Math.cos(a) * d, z = f.z + Math.sin(a) * d;
      if (!lawnOK(x, z, 0.5)) continue;
      groveTrees.push({ x, z, id: 90000 + Math.floor(f.seed % 5000) * 7 + k, sc: 0.55 + h1(f.seed * 7.7 + k) * 0.3 });
    }
  }
  for (let v = 0; v < TV; v++) {
    const list = broad.filter((o) => o.id % TV === v);
    const mats: THREE.Matrix4[] = [], cols: THREE.Color[] = [];
    const im = { setMatrixAt: (_: number, mm: THREE.Matrix4) => mats.push(mm.clone()), setColorAt: (_: number, c: THREE.Color) => cols.push(c.clone()) };
    list.forEach((o, i) => {
      // dense woods: smaller crowns (render only, trunk/collider unchanged) so the canopy breaks up into
      // clumps with gaps and fighters stay readable; trees under camo nets are drawn as small saplings
      const fo = forestAt(o.x, o.z);
      let sc = (0.7 + h1(o.id * 3.1) * 0.6) * (1 - 0.3 * fo); // 0.7 .. 1.3 (open) -> 0.49 .. 0.91 (dense)
      if (nearNet(o.x, o.z)) sc = 0.45;
      quat.setFromAxisAngle(up, h1(o.id) * Math.PI * 2);
      m.compose(pv.set(o.x, heightAt(o.x, o.z), o.z), quat, s.set(sc, sc * (0.9 + h1(o.id * 7) * 0.2), sc));
      im.setMatrixAt(i, m);
      const r = h1(o.id * 5.3);
      if (r < 0.06 && v !== 2) _c.setRGB(1.5, 1.08, 0.42);      // golden autumn tree (like the concept art)
      else if (r < 0.12) _c.setRGB(1.18, 1.0, 0.62);
      else _c.setRGB(0.95, 0.97, 0.92);
      im.setColorAt(i, hueJitter(o.id, _c));
    });
    for (const t of groveTrees) {
      if (t.id % TV !== v) continue;
      quat.setFromAxisAngle(up, h1(t.id) * Math.PI * 2);
      m.compose(pv.set(t.x, heightAt(t.x, t.z) - 0.05, t.z), quat, s.set(t.sc, t.sc * (0.9 + h1(t.id * 7) * 0.25), t.sc));
      im.setMatrixAt(0, m); im.setColorAt(0, hueJitter(t.id, _c.setRGB(0.95, 0.97, 0.92)));
    }
    meshes.push(...cellInstances(broadleaf(v * 17 + 3, detail, v), foliage, mats, cols, 80, parent, 'trees' + v, shadows));
  }
  for (let v = 0; v < 3; v++) {
    const list = [...pines, ...pineLike].filter((o) => o.id % 3 === v);
    const mats: THREE.Matrix4[] = [], cols: THREE.Color[] = [];
    const im = { setMatrixAt: (_: number, mm: THREE.Matrix4) => mats.push(mm.clone()), setColorAt: (_: number, c: THREE.Color) => cols.push(c.clone()) };
    list.forEach((o, i) => {
      let sc = (0.7 + h1(o.id * 3.1) * 0.6) * (1 - 0.22 * forestAt(o.x, o.z));
      if (nearNet(o.x, o.z)) sc = 0.4;
      // pines: yaw + slight lean jitter
      quat.setFromEuler(new THREE.Euler((h1(o.id * 1.7) - 0.5) * 0.12, h1(o.id) * Math.PI * 2, (h1(o.id * 2.9) - 0.5) * 0.12));
      m.compose(pv.set(o.x, heightAt(o.x, o.z), o.z), quat, s.set(sc, sc * (0.95 + h1(o.id * 7) * 0.25), sc));
      im.setMatrixAt(i, m);
      im.setColorAt(i, hueJitter(o.id + 7, _c.setRGB(1, 1, 1)));
    });
    // decorative pines on the offshore islets
    ISLET_PINES.forEach(([x, y, z], k) => {
      if (k % 3 !== v) return;
      const sc = 0.6 + h1(k * 3.3) * 0.5;
      quat.setFromAxisAngle(up, h1(k) * 6.28);
      m.compose(pv.set(x, y, z), quat, s.set(sc, sc, sc)); im.setMatrixAt(0, m);
      im.setColorAt(0, hueJitter(k + 91, _c.setRGB(1, 1, 1)));
    });
    meshes.push(...cellInstances(pine(v * 11 + 5, v, detail), foliage, mats, cols, 80, parent, 'pines' + v, shadows));
  }
  // ---- bushes (decorative, low)
  const rng = new Rng(MAP.seed ^ 0x51f);
  const nb = q === 'low' ? 220 : q === 'medium' ? 480 : 750;
  const spots: { x: number; z: number; s: number }[] = [];
  const tryAdd = (x: number, z: number, sc: number) => {
    if (heightAt(x, z) < 0.5 || isWater(x, z) || onBridge(x, z) || occupied(x, z) || roadNear(x, z)) return false;
    if (splatAt('C', x, z, 0) > 0.3 || splatAt('B', x, z, 2) > 0.5 || pathAt(x, z) > 0.3 || splatAt('A', x, z, 3) > 0.4) return false;
    spots.push({ x, z, s: sc }); return true;
  };
  // hug building walls
  for (const b of MAP.buildings) {
    if (b.style === 'lighthouse' || b.style === 'tower') continue;
    for (let k = 0; k < 6; k++) {
      const side = rng.int(0, 3), t = rng.range(0.1, 0.9);
      let x = b.x, z = b.z;
      if (side === 0) { x = b.x - b.w / 2 + b.w * t; z = b.z - b.d / 2 - 1.0; } else if (side === 1) { x = b.x - b.w / 2 + b.w * t; z = b.z + b.d / 2 + 1.0; }
      else if (side === 2) { x = b.x - b.w / 2 - 1.0; z = b.z - b.d / 2 + b.d * t; } else { x = b.x + b.w / 2 + 1.0; z = b.z - b.d / 2 + b.d * t; }
      const doorSide = ['n', 's', 'w', 'e'][side];
      if (doorSide === b.door && Math.abs((side < 2 ? x - b.x : z - b.z)) < b.doorW / 2 + 1.5) continue;
      // bypass building occupancy pad for wall hugging spots
      if (heightAt(x, z) < 0.5 || roadNear(x, z)) continue;
      if (MAP.aabbs.some((a) => x > a.minX - 0.6 && x < a.maxX + 0.6 && z > a.minZ - 0.6 && z < a.maxZ + 0.6 && a.src >= 0)) continue;
      if (MAP.crates.some((c) => Math.hypot(c.pos.x - x, c.pos.z - z) < 1.6)) continue;
      if (MAP.circles.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 0.9)) continue;
      if (MAP.buildings.some((bb) => { const f = doorApproach(bb); return x > f.x0 - 0.9 && x < f.x1 + 0.9 && z > f.z0 - 0.9 && z < f.z1 + 0.9; })) continue;
      spots.push({ x, z, s: 0.6 + rng.next() * 0.35 });
    }
  }
  // around tree trunks / woods edges and scattered
  // shrub ring around woodland glades
  for (const g of glades()) for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2 + rng.next() * 0.4, d = Math.max(4.5, g.r) + rng.next() * 2.5;
    tryAdd(g.x + Math.cos(a) * d, g.z + Math.sin(a) * d, 0.6 + rng.next() * 0.5);
  }
  for (const o of trees) if (rng.next() < 0.55) { const a = rng.next() * 6.28, d = 1.4 + rng.next() * 1.8; tryAdd(o.x + Math.cos(a) * d, o.z + Math.sin(a) * d, 0.6 + rng.next() * 0.5); }
  let guard = 0;
  while (spots.length < nb && guard++ < nb * 30) {
    const a = rng.next() * Math.PI * 2, d = Math.sqrt(rng.next()) * MAP.radius * 0.95;
    tryAdd(Math.cos(a) * d, Math.sin(a) * d, 0.55 + rng.next() * 0.55);
  }
  {
    const geo = bushGeo(7);
    const mats: THREE.Matrix4[] = [], cols: THREE.Color[] = [];
    const im = { setMatrixAt: (_: number, mm: THREE.Matrix4) => mats.push(mm.clone()), setColorAt: (_: number, c: THREE.Color) => cols.push(c.clone()) };
    for (const p of spots) stampGround(p.x, p.z, 0.8 * p.s + 0.3, 0.45 + 0.45 * h1(p.x * 3.1 + p.z));
    spots.forEach((p, i) => {
      quat.setFromAxisAngle(up, h1(p.x * 3 + p.z) * 6.28);
      m.compose(pv.set(p.x, heightAt(p.x, p.z) - 0.08, p.z), quat, s.set(p.s * (0.9 + h1(p.z) * 0.3), p.s, p.s * (0.9 + h1(p.x) * 0.3)));
      im.setMatrixAt(i, m);
      grassColor(p.x, p.z, _c2); _c.setRGB(0.75, 0.8, 0.7).lerp(_c2.multiplyScalar(1.6), 0.4);
      if (h1(p.x * 1.7) < 0.12) _c.setRGB(1.2, 0.95, 0.5);
      im.setColorAt(i, _c);
    });
    // hedgerows (cheap elongated blobs, own instanced mesh) + grove undergrowth (lawn.ts layout)
    const hm: THREE.Matrix4[] = [], hc: THREE.Color[] = [];
    for (const f of lawn.features) {
      if (f.kind === 'hedge') {
        const tx = Math.cos(f.rot), tz = Math.sin(f.rot);
        const gapAt = h1(f.seed * 4.1) < 0.4 ? (h1(f.seed * 5.3) - 0.5) * f.len * 0.6 : 1e9;
        for (let d = -f.len / 2 + 0.9; d <= f.len / 2 - 0.5; d += 1.25) {
          if (Math.abs(d - gapAt) < 1.6) continue;
          const x = f.x + tx * d + (h1(f.seed + d * 3.3) - 0.5) * 0.25, z = f.z + tz * d + (h1(f.seed - d * 2.1) - 0.5) * 0.25;
          // hedgerow = a row of individual, varied shrubs (both bush shapes, sizes, small gaps)
          if (h1(f.seed * 2.3 + d * 1.9) < 0.12) continue;
          const sc = 0.75 + h1(f.seed + d * 7.1) * 0.55;
          quat.setFromAxisAngle(up, h1(x * 3 + z) * 6.28);
          m.compose(pv.set(x, heightAt(x, z) - 0.1, z), quat, s.set(sc * (0.95 + h1(d) * 0.3), sc * (0.85 + h1(d + f.seed) * 0.4), sc));
          mats.push(m.clone());
          cols.push(_c.setRGB(0.68 + h1(d * 1.7 + f.seed) * 0.2, 0.78 + h1(d * 2.9) * 0.15, 0.55).clone());
        }
      } else if (f.kind === 'grove') {
        for (let k = 0; k < 5; k++) {
          const a = h1(f.seed * 1.1 + k * 5.5) * Math.PI * 2, d = 1.2 + h1(f.seed * 2.7 + k) * 3.4;
          const x = f.x + Math.cos(a) * d, z = f.z + Math.sin(a) * d;
          if (!lawnOK(x, z, 0.5)) continue;
          const sc = 0.55 + h1(f.seed + k * 9.1) * 0.5;
          quat.setFromAxisAngle(up, a * 3.1);
          m.compose(pv.set(x, heightAt(x, z) - 0.08, z), quat, s.set(sc, sc * 0.9, sc));
          mats.push(m.clone());
          grassColor(x, z, _c2); cols.push(_c.setRGB(0.75, 0.8, 0.7).lerp(_c2.multiplyScalar(1.6), 0.4).clone());
        }
      }
    }
    // two bush shapes (round shrub / lower, wider berry shrub) so repeated bushes do not read as clones
    const ma: THREE.Matrix4[] = [], ca: THREE.Color[] = [], mb: THREE.Matrix4[] = [], cb: THREE.Color[] = [];
    mats.forEach((mm, i) => { if (h1(i * 3.71 + 0.2) < 0.6) { ma.push(mm); ca.push(cols[i]); } else { mb.push(mm); cb.push(cols[i].clone().multiplyScalar(0.92)); } });
    meshes.push(...cellInstances(geo, foliage, ma, ca, 80, parent, 'bushes', shadows && q === 'high'));
    meshes.push(...cellInstances(bushGeo(23, true), foliage, mb, cb, 80, parent, 'bushes2', shadows && q === 'high'));
    if (hm.length) {
      const P = new Parts();
      for (let k = 0; k < 2; k++) {
        let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 1);
        g = displace(g, 0.22, 1.6, 31 + k * 7, true);
        g.scale(0.95, 0.7, 0.62); g.translate(k ? 0.35 : -0.35, 0.62 - k * 0.06, (k - 0.5) * 0.1);
        P.geos.push(colorize(g, (x, y, z, nx, ny) => _c.copy(LEAF_DARK).lerp(LEAF_LIGHT, Math.max(0, Math.min(1, 0.25 + ny * 0.35 + y * 0.3))), M.leaf));
      }
      meshes.push(...cellInstances(withUv(P.merge()!), foliage, hm, hc, q === 'low' ? 200 : 80, parent, 'hedges', shadows && q === 'high'));
    }
  }

  // ---- woodland understory: ferns + extra low shrubs around trunks (decorative, never on colliders)
  {
    const fernGeo = (() => {
      const pos: number[] = [], col: number[] = [];
      const fr = 9;
      for (let f = 0; f < fr; f++) {
        const a = (f / fr) * Math.PI * 2 + h1(f * 3.3) * 0.4, len = 0.75 + h1(f * 1.9) * 0.45, up = 0.45 + h1(f * 5.1) * 0.25;
        const ca = Math.cos(a), sa = Math.sin(a), seg = 4;
        let px = 0, py = 0.05, pz = 0;
        for (let k = 0; k < seg; k++) {
          const t1 = (k + 1) / seg;
          const nx = ca * len * t1, nz = sa * len * t1, ny = 0.05 + Math.sin(t1 * Math.PI * 0.85) * up;
          const w0 = 0.16 * (1 - k / seg) + 0.02, w1 = 0.16 * (1 - t1) + 0.02;
          const v = [[px - sa * w0, py, pz + ca * w0], [px + sa * w0, py, pz - ca * w0], [nx + sa * w1, ny, nz - ca * w1], [nx - sa * w1, ny, nz + ca * w1]];
          const sh = [0.45 + k * 0.15, 0.45 + k * 0.15, 0.6 + k * 0.15, 0.6 + k * 0.15];
          for (const [i, j, l] of [[0, 1, 2], [0, 2, 3]]) for (const n of [i, j, l]) { pos.push(v[n][0], v[n][1], v[n][2]); col.push(sh[n], sh[n], sh[n]); }
          px = nx; py = ny; pz = nz;
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      const nrm = new Float32Array(pos.length); for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
      g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setAttribute('aMat', new THREE.BufferAttribute(new Float32Array(pos.length / 3).fill(M.plain), 1));
      return g;
    })();
    const fm: THREE.Matrix4[] = [], fc: THREE.Color[] = [], bm: THREE.Matrix4[] = [], bc: THREE.Color[] = [];
    const fr = new Rng(MAP.seed ^ 0xfe12);
    const per = q === 'low' ? 1 : q === 'medium' ? 3 : 5;
    for (const o of trees) {
      const inWood = Math.hypot(o.x - wood.center.x, o.z - wood.center.z) < wood.radius * 1.25;
      const n = inWood ? per : (fr.next() < 0.35 ? 1 : 0);
      for (let k = 0; k < n; k++) {
        const a = fr.next() * 6.28, d = 0.9 + fr.next() * 2.6, x = o.x + Math.cos(a) * d, z = o.z + Math.sin(a) * d;
        if (heightAt(x, z) < 0.6 || occupied(x, z) || roadNear(x, z) || onBridge(x, z)) continue;
        if (pathAt(x, z) > 0.3 || splatAt('F', x, z, 0) > 0.5) continue; // keep trails and glade centres clear
        const sc = 0.7 + fr.next() * 0.7;
        quat.setFromAxisAngle(up, fr.next() * 6.28);
        m.compose(pv.set(x, heightAt(x, z) - 0.04, z), quat, s.set(sc, sc * (0.8 + fr.next() * 0.4), sc));
        if (fr.next() < 0.72) { fm.push(m.clone()); fc.push(_c.setRGB(0.1 + fr.next() * 0.06, 0.22 + fr.next() * 0.1, 0.05 + fr.next() * 0.03).clone()); }
        else { m.compose(pv.set(x, heightAt(x, z) - 0.08, z), quat, s.set(sc * 0.75, sc * 0.6, sc * 0.75)); bm.push(m.clone()); bc.push(_c.setRGB(0.55 + fr.next() * 0.2, 0.7 + fr.next() * 0.15, 0.45).clone()); }
      }
    }
    const fernMat = makeUber({ occlude: false, wind: 0.1, grass: true, side: THREE.DoubleSide });
    if (fm.length) meshes.push(...cellInstances(fernGeo, fernMat, fm, fc, 80, parent, 'ferns', false));
    if (bm.length) meshes.push(...cellInstances(bushGeo(19), foliage, bm, bc, 80, parent, 'understory', shadows && q === 'high'));
  }

  // ---- saplings / young trees (decorative, walk-through): clustered at the edges of tree groups and
  // around trunks, never in clearings (> 7 m from any trunk) or on trails, so the woods read as
  // natural clumps with open glades between them.
  if (q !== 'low') {
    const sr = new Rng(MAP.seed ^ 0x5a91);
    const want = q === 'high' ? 150 : 90;
    const sm: THREE.Matrix4[][] = [[], [], []], sc: THREE.Color[][] = [[], [], []];
    let n = 0;
    for (let k = 0; k < want * 40 && n < want; k++) {
      const a = sr.next() * Math.PI * 2, d = Math.sqrt(sr.next()) * MAP.radius * 0.92;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      const fo = forestAt(x, z), td = treeDistAt(x, z);
      if (fo < 0.12 || td < 1.8 || td > 7) continue;
      const gl = splatAt('F', x, z, 0);
      const wd = MAP.regions.find((r) => r.id === 'woodlands')!;
      const inWood = Math.hypot(x - wd.center.x, z - wd.center.z) < wd.radius * 1.3;
      const edge = Math.max(gl > 0.12 && gl < 0.6 ? 1 : 0, inWood && fo > 0.35 && fo < 0.7 ? 0.5 : 0); // glade rims + woodland margins only (open fields stay open)
      if (sr.next() > edge * 0.8) continue;
      if (heightAt(x, z) < 0.6 || occupied(x, z) || occupied(x + 1, z) || occupied(x - 1, z) || occupied(x, z + 1) || occupied(x, z - 1) || roadNear(x, z) || onBridge(x, z)) continue;
      if (nearNet(x, z) || pathAt(x, z) > 0.2 || splatAt('A', x, z, 2) > 0.5 || splatAt('C', x, z, 0) > 0.3 || splatAt('E', x, z, 2) > 0.4) continue;
      const kind = sr.next() < 0.45 ? 1 : sr.next() < 0.7 ? 0 : 2; // 0 young oak, 1 young pine, 2 young birch
      const scl = kind === 1 ? 0.26 + sr.next() * 0.2 : 0.3 + sr.next() * 0.2;
      quat.setFromAxisAngle(up, sr.next() * 6.28);
      m.compose(pv.set(x, heightAt(x, z) - 0.05, z), quat, s.set(scl, scl * (0.9 + sr.next() * 0.3), scl));
      sm[kind].push(m.clone());
      sc[kind].push(hueJitter(n * 13 + 5, _c.setRGB(1.02, 1.04, 0.95)).clone());
      n++;
    }
    const geos = [broadleaf(29, 0), pine(41, 0, 0), broadleaf(37, 0, true)];
    geos.forEach((g, k) => { if (sm[k].length) meshes.push(...cellInstances(g, foliage, sm[k], sc[k], 80, parent, 'saplings' + k, shadows && q === 'high')); });
  }

  // ---- near-camera grass / wheat / flowers
  if (q === 'low') return { update: () => {}, meshes };
  const CELL = 16, WIN = 2; // window radius in cells (5x5 cells = 80 m square)
  const spacing = q === 'high' ? 0.7 : 1.05;
  type Key = 'grass' | 'wheat' | 'flower' | 'tall' | 'crop' | 'reed' | 'lily' | 'lilyF';
  type Cell = Record<Key, number[]>;
  const KEYS: Key[] = ['grass', 'wheat', 'flower', 'tall', 'crop', 'reed', 'lily', 'lilyF'];
  const cells = new Map<number, Cell>();
  const ck = (cx: number, cz: number) => (cx + 64) * 256 + (cz + 64);
  const push = (key: Key, px: number, y: number, pz: number, rot: number, sc: number) => {
    const k = ck(Math.floor(px / CELL), Math.floor(pz / CELL));
    let c = cells.get(k); if (!c) { c = { grass: [], wheat: [], flower: [], tall: [], crop: [], reed: [], lily: [], lilyF: [] }; cells.set(k, c); }
    c[key].push(px, y, pz, rot, sc);
  };
  const r2 = new Rng(MAP.seed ^ 0x9e37);
  const ROW = (2 * Math.PI) / 3.4; // crop row pitch (matches the terrain shader's furrows)
  for (let z = -EXT + 10; z < EXT - 10; z += spacing) for (let x = -EXT + 10; x < EXT - 10; x += spacing) {
    let px = x + (r2.next() - 0.5) * spacing, pz = z + (r2.next() - 0.5) * spacing;
    const hr = r2.next(), rot = r2.next(), sc = r2.next();
    const h = heightAt(px, pz);
    if (h < 0.45 || occupied(px, pz) || onBridge(px, pz)) continue;
    const field = splatAt('C', px, pz, 0);
    let kind: Key | null = null;
    if (field > 0.6) {
      const ft = Math.round(splatAt('C', px, pz, 1) * 2);
      const fin = splatAt('F', px, pz, 3) * 8;
      const mown = h1(Math.floor(px / 3.2) * 3.7 + Math.floor(pz / 40)) < 0.5; // same swaths as the terrain shader
      if (ft === 2) { if (!mown || hr < 0.12) kind = 'wheat'; }
      else if (ft === 1) {
        // vegetable rows: plants snapped onto the furrow ridges; headland strip and gaps stay bare
        const rowI = Math.floor((px * 3.4 - Math.PI / 2) / (2 * Math.PI) + 0.5);
        const gap = h1(rowI * 7.1 + Math.floor(pz / 2.5) * 3.3) > 0.86;
        if (fin > 1.7 && !gap && Math.sin(px * 3.4) > 0.3 && hr < 0.9) { px = (Math.round((px * 3.4 - Math.PI / 2) / (2 * Math.PI)) * 2 * Math.PI + Math.PI / 2) / 3.4 + (sc - 0.5) * 0.08; kind = 'crop'; }
        void ROW;
      } else if (hr < 0.18) kind = 'wheat';
    } else {
      const g = grassAt(px, pz);
      if (g < 0.55 || roadNear(px, pz) || onQuay(px, pz)) continue;
      if (sampleNoise(px * 0.02 + 0.77, pz * 0.02 + 0.31, 3) > 0.55 && hr < 0.4) continue; // calm, sparser patches (~-40%)
      const tk = splatAt('E', px, pz, 3) * 4, worn = splatAt('E', px, pz, 2), lit = splatAt('E', px, pz, 0);
      if (tk > 0.55 && tk < 1.2 && hr < 0.85) continue;      // keep tire ruts readable
      if (worn > 0.45 && hr < worn * 1.1) continue;            // trampled grass is sparse
      if (lit > 0.45 && hr < lit * 0.8) continue;              // forest floor: litter, not lawn
      const trl = splatAt('F', px, pz, 1), grd = splatAt('F', px, pz, 2);
      if (trl > 0.25 && hr < trl * 1.2) continue;              // foot trails: sparse blades only at the edges
      if (grd > 0.5) continue;                                 // nothing growing through rocks / shrubs / stumps
      if (grd > 0.15) { if (h1(px * 1.3 + pz * 2.1) < 0.35) push('tall', px, h - 0.03, pz, rot * Math.PI * 2, 0.7 + sc * 0.4); continue; } // occasional grass skirt
      if (hr > g * 0.95) continue;
      // wildflower patches (low-frequency mask) + rare singles; tall meadow grass in patches,
      // woodland glades, along river banks and field margins, never on worn paths / tracks
      const fp = smoothstepJS(0.6, 0.78, sampleNoise(px * 0.045 + 0.13, pz * 0.045 + 0.61, 3));
      const td = treeDistAt(px, pz), fo = forestAt(px, pz);
      const glade = fo > 0.3 && td > 5 ? 1 : 0;
      const tp = Math.max(smoothstepJS(0.64, 0.8, sampleNoise(px * 0.03 + 0.4, pz * 0.03 + 0.9, 1)), glade * 0.6,
        smoothstepJS(riverHalfAt(px, pz) + 6, riverHalfAt(px, pz) + 2.5, distToRiver(px, pz)) * 0.7 * (Math.hypot(px - 22, pz - 122) < 42 ? 0 : 1)) * (worn < 0.25 && tk > 2.2 ? 1 : 0);
      const u = r2.next();
      if (u < 0.04 + fp * 0.3 + glade * 0.12) kind = 'flower';
      else if (u < 0.04 + fp * 0.3 + glade * 0.12 + tp * 0.4) kind = 'tall';
      else kind = 'grass';
    }
    if (!kind) continue;
    push(kind, px, h - 0.03, pz, rot * Math.PI * 2, 0.75 + sc * 0.6);
  }
  // reeds at the river margins + lily pads in the calm shallows along the banks
  {
    const rr = new Rng(MAP.seed ^ 0x7eed);
    for (let z = -EXT + 10; z < EXT - 10; z += 0.9) for (let x = -EXT + 10; x < EXT - 10; x += 0.9) {
      const px = x + (rr.next() - 0.5) * 0.9, pz = z + (rr.next() - 0.5) * 0.9, u = rr.next(), rot = rr.next() * 6.28, sc = rr.next();
      const h = heightAt(px, pz);
      if (h > 0.7 || h < -1.6) continue;
      if (pz > 96 || Math.hypot(px, pz) > 150 || splatAt('D', px, pz, 0) < 0.3 || splatAt('B', px, pz, 2) > 0.2) continue; // fresh river water only (never the sea / harbour) // river only: not the sea coast / harbour quays
      const dr = distToRiver(px, pz), rh = riverHalfAt(px, pz);
      if (dr > rh + 6 || onBridge(px, pz) || roadNear(px, pz)) continue;
      if (MAP.bridges.some((b) => Math.abs(px - b.x) < b.w / 2 + 3 && Math.abs(pz - b.z) < b.d / 2 + 3)) continue;
      const patch = sampleNoise(px * 0.07 + 0.31, pz * 0.07 + 0.77, 1);
      if (h > -0.35) {
        // reed beds: explicit clumps of 7-14 stems packed within ~1.1 m, separated by open bank
        if (u < smoothstepJS(0.4, 0.65, patch) * 0.022) {
          const n = 7 + Math.floor(sc * 8);
          for (let i = 0; i < n; i++) {
            const a = h1(px * 3.1 + i * 1.7) * 6.28, d = Math.sqrt(h1(pz * 2.3 + i * 2.9)) * 1.1;
            const qx = px + Math.cos(a) * d, qz = pz + Math.sin(a) * d, qh = heightAt(qx, qz);
            if (qh < -0.4 || qh > 0.7 || onQuay(qx, qz)) continue;
            push('reed', qx, qh - 0.08, qz, h1(i * 5.3 + px) * 6.28, 0.75 + h1(i + pz) * 0.6);
          }
        }
      } else if (h < -0.5) {
        const calm = smoothstepJS(0.55, 0.72, sampleNoise(px * 0.05 + 0.9, pz * 0.05 + 0.15, 3));
        if (u < calm * 0.45) push(u < calm * 0.07 ? 'lilyF' : 'lily', px, 0.015 + sc * 0.01, pz, rot, 0.95 + sc * 0.9);
      }
    }
  }
  // geometries
  const bladeTuft = (blades: number, hMin: number, hMax: number, wid: number, seed: number, head: boolean) => {
    const pos: number[] = [], col: number[] = [];
    for (let b = 0; b < blades; b++) {
      const a = (b / blades) * Math.PI * 2 + h1(seed + b) * 0.8, lean = 0.25 + h1(seed * 3 + b) * 0.35;
      const hh = hMin + h1(seed * 7 + b) * (hMax - hMin);
      const ox = Math.cos(a) * 0.08, oz = Math.sin(a) * 0.08;
      const tx = -Math.sin(a) * wid, tz = Math.cos(a) * wid;
      const mx = ox + Math.cos(a) * lean * hh * 0.4, mz = oz + Math.sin(a) * lean * hh * 0.4;
      const ex = ox + Math.cos(a) * lean * hh, ez = oz + Math.sin(a) * lean * hh;
      const v = [[ox - tx, 0, oz - tz, 0.35], [ox + tx, 0, oz + tz, 0.35], [mx + tx * 0.6, hh * 0.55, mz + tz * 0.6, 0.75], [mx - tx * 0.6, hh * 0.55, mz - tz * 0.6, 0.75], [ex, hh, ez, 1.15]];
      const tri = (i: number, j: number, k: number) => { for (const n of [i, j, k]) { pos.push(v[n][0], v[n][1], v[n][2]); col.push(v[n][3], v[n][3], v[n][3]); } };
      tri(0, 1, 2); tri(0, 2, 3); tri(3, 2, 4);
      if (head) {
        const hs = 0.05;
        const hv = [[ex - hs, hh - 0.12, ez], [ex + hs, hh - 0.12, ez], [ex, hh + 0.06, ez], [ex, hh - 0.12, ez - hs], [ex, hh - 0.12, ez + hs]];
        for (const [i, j] of [[0, 1], [3, 4]]) { for (const n of [i, j, 2]) { pos.push(hv[n][0], hv[n][1], hv[n][2]); col.push(1.25, 1.2, 1.0); } }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const nrm = new Float32Array(pos.length); for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('aMat', new THREE.BufferAttribute(new Float32Array(pos.length / 3).fill(M.plain), 1));
    return g;
  };
  const flowerGeo = (() => {
    const g = bladeTuft(2, 0.25, 0.35, 0.012, 3, false);
    const P = new Parts(); P.geos.push(g);
    const c = (x: number, y: number, z: number, r: number) => { const s = new THREE.OctahedronGeometry(r, 0); s.translate(x, y, z); P.add(s, null, 0xffffff, M.plain); s.dispose(); };
    c(0.12, 0.33, 0.0, 0.06); c(-0.08, 0.27, 0.08, 0.05); c(0.02, 0.3, -0.1, 0.055);
    // darken stems (vertex colour) so the instance tint mostly reads on the petals
    const merged = P.merge()!; const cc = merged.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < cc.count; i++) if (cc.getX(i) < 1.0) cc.setXYZ(i, cc.getX(i) * 0.22, cc.getY(i) * 0.35, cc.getZ(i) * 0.12);
    const nn = merged.attributes.normal as THREE.BufferAttribute; for (let i = 0; i < nn.count; i++) nn.setXYZ(i, 0, 1, 0);
    return merged;
  })();
  const grassMat = makeUber({ occlude: false, wind: 0.22, grass: true, side: THREE.DoubleSide });
  // vegetable rosette (cabbage / lettuce): cupped broad leaves around a dense heart
  const cropGeo = (() => {
    const pos: number[] = [], col: number[] = [];
    const L = 8;
    for (let k = 0; k < L; k++) {
      const a = (k / L) * Math.PI * 2 + h1(k * 2.1) * 0.4, ca = Math.cos(a), sa = Math.sin(a), len = 0.26 + h1(k * 1.7) * 0.08, w = 0.13;
      const v = [[0, 0.04, 0, 0.55], [ca * len * 0.5 - sa * w, 0.16, sa * len * 0.5 + ca * w, 0.85], [ca * len, 0.2 + h1(k) * 0.05, sa * len, 1.1], [ca * len * 0.5 + sa * w, 0.16, sa * len * 0.5 - ca * w, 0.85]];
      for (const t of [[0, 1, 2], [0, 2, 3]]) for (const n of t) { pos.push(v[n][0], v[n][1], v[n][2]); col.push(v[n][3], v[n][3], v[n][3]); }
    }
    const P = new Parts();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('aMat', new THREE.BufferAttribute(new Float32Array(pos.length / 3).fill(M.plain), 1));
    P.geos.push(g);
    const heart = new THREE.IcosahedronGeometry(0.11, 0); heart.scale(1, 0.85, 1); heart.translate(0, 0.14, 0); P.add(heart, null, 0xd8e8b0, M.plain); heart.dispose();
    const out = P.merge()!; const nn = out.attributes.normal as THREE.BufferAttribute; for (let i = 0; i < nn.count; i++) nn.setXYZ(i, 0, 1, 0);
    return out;
  })();
  // reed clump: tall stiff blades + a few brown cattail heads
  const reedGeo = (() => {
    const g = bladeTuft(11, 0.9, 1.5, 0.025, 13, false);
    const P = new Parts(); P.geos.push(g);
    for (let k = 0; k < 3; k++) {
      const a = k * 2.1 + 0.4, d = 0.1 + k * 0.05, hh = 1.25 + k * 0.12;
      const st = new THREE.CylinderGeometry(0.012, 0.015, hh, 3); st.translate(Math.cos(a) * d, hh / 2, Math.sin(a) * d); P.add(st, null, 0x3e5a24, M.plain); st.dispose();
      const hd = new THREE.CylinderGeometry(0.04, 0.04, 0.2, 5); hd.translate(Math.cos(a) * d, hh - 0.12, Math.sin(a) * d); P.add(hd, null, 0x3a2416, M.plain); hd.dispose();
    }
    const out = P.merge()!; const nn = out.attributes.normal as THREE.BufferAttribute; for (let i = 0; i < nn.count; i++) nn.setXYZ(i, 0, 1, 0);
    return out;
  })();
  // lily pads: notched discs (+ variant with a white/pink flower)
  const lilyGeo = (flower: boolean) => {
    const P = new Parts();
    const pad = new THREE.CircleGeometry(0.32, 11, 0.35, Math.PI * 2 - 0.35); pad.rotateX(-Math.PI / 2);
    P.add(pad, null, 0x3f6a26, M.plain); pad.dispose();
    const pad2 = new THREE.CircleGeometry(0.2, 9, 2.4, Math.PI * 2 - 0.4); pad2.rotateX(-Math.PI / 2); pad2.translate(0.42, 0.004, 0.18);
    P.add(pad2, null, 0x4f7a2c, M.plain); pad2.dispose();
    if (flower) for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2, b = new THREE.ConeGeometry(0.05, 0.14, 3); b.rotateZ(-0.7); b.rotateY(-a); b.translate(Math.cos(a) * 0.06, 0.07, Math.sin(a) * 0.06);
      P.add(b, null, k % 2 ? 0xf6eef0 : 0xeab8cc, M.plain); b.dispose();
    }
    const out = P.merge()!; const nn = out.attributes.normal as THREE.BufferAttribute; for (let i = 0; i < nn.count; i++) nn.setXYZ(i, 0, 1, 0);
    return out;
  };
  const kinds: { geo: THREE.BufferGeometry; cap: number; key: Key }[] = [
    { geo: bladeTuft(7, 0.38, 0.68, 0.045, 1, false), cap: q === 'high' ? 11000 : 5000, key: 'grass' },
    { geo: bladeTuft(7, 0.6, 0.95, 0.03, 5, true), cap: q === 'high' ? 6000 : 3000, key: 'wheat' },
    { geo: flowerGeo, cap: q === 'high' ? 3000 : 1400, key: 'flower' },
    { geo: bladeTuft(9, 0.75, 1.15, 0.035, 9, true), cap: q === 'high' ? 2600 : 1200, key: 'tall' },
    { geo: cropGeo.scale(1.35, 1.3, 1.35), cap: q === 'high' ? 2400 : 1200, key: 'crop' },
    { geo: reedGeo, cap: q === 'high' ? 1400 : 700, key: 'reed' },
    { geo: lilyGeo(false), cap: q === 'high' ? 700 : 350, key: 'lily' },
    { geo: lilyGeo(true), cap: q === 'high' ? 120 : 60, key: 'lilyF' },
  ];
  void KEYS;
  const ims = kinds.map((k) => {
    const im = new THREE.InstancedMesh(k.geo, grassMat, k.cap);
    im.count = 0; im.frustumCulled = false; im.receiveShadow = true; im.castShadow = false; im.name = 'grass-' + k.key;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.setColorAt(0, _c.set(1, 1, 1));
    parent.add(im); meshes.push(im);
    return im;
  });
  const FLOWER_C = [0xf4f0e6, 0xf2c94a, 0xd86aa8, 0x9a7ae0, 0xe0583a, 0x6a9ae8].map((c) => new THREE.Color(c));
  const WHEAT = new THREE.Color(PAL.wheat), CROP = new THREE.Color(PAL.crop), STUB = new THREE.Color(PAL.stubble);
  let lastCx = 1e9, lastCz = 1e9;
  const update = (focus: THREE.Vector3) => {
    const cx = Math.floor(focus.x / CELL), cz = Math.floor(focus.z / CELL);
    if (cx === lastCx && cz === lastCz) return;
    lastCx = cx; lastCz = cz;
    const cnt = kinds.map(() => 0);
    for (let dz = -WIN; dz <= WIN; dz++) for (let dx = -WIN; dx <= WIN; dx++) {
      const c = cells.get(ck(cx + dx, cz + dz)); if (!c) continue;
      kinds.forEach((k, ki) => {
        const arr = c[k.key], im = ims[ki];
        for (let i = 0; i < arr.length && cnt[ki] < k.cap; i += 5) {
          const x = arr[i], y = arr[i + 1], z = arr[i + 2], sc = arr[i + 4];
          quat.setFromAxisAngle(up, arr[i + 3]);
          const sy = k.key === 'wheat' || k.key === 'reed' ? 1 : k.key === 'lily' || k.key === 'lilyF' ? 1 : 0.85 + (sc - 0.75) * 0.6;
          m.compose(pv.set(x, y, z), quat, s.set(sc, sc * sy, sc));
          im.setMatrixAt(cnt[ki], m);
          if (k.key === 'grass') { grassColor(x, z, _c); _c.multiplyScalar(1.05); }
          else if (k.key === 'tall') { grassColor(x, z, _c); _c.lerp(GD, 0.25 + h1(x * 1.3 + z) * 0.3).multiplyScalar(1.12); }
          else if (k.key === 'wheat') { const ft = Math.round(splatAt('C', x, z, 1) * 2); _c.copy(ft === 2 ? WHEAT : ft === 1 ? CROP : STUB).multiplyScalar(0.85 + h1(x * 3 + z) * 0.3); }
          else if (k.key === 'crop') {
            // one vegetable per plot (cabbage blue-green / lettuce lime / leek dark), slight per-plant variation
            const pid = Math.floor(h1(Math.floor(x / 14) * 3.1 + Math.floor(z / 9) * 7.7) * 3);
            _c.setHex(pid === 0 ? 0x7da86a : pid === 1 ? 0x9cc24a : 0x5f8a3a).multiplyScalar(0.85 + h1(x * 5.3 + z * 1.1) * 0.3);
          } else if (k.key === 'reed') _c.setRGB(0.62 + h1(x * 2.2) * 0.2, 0.7 + h1(z * 1.7) * 0.15, 0.42);
          else if (k.key === 'lily' || k.key === 'lilyF') _c.setRGB(0.9 + h1(x * 3.3) * 0.25, 0.95 + h1(z * 2.9) * 0.2, 0.8);
          else {
            // wildflower patches are dominated by one colour (9 m cells), with ~30% strays
            const pc = Math.floor(h1(Math.floor(x / 9) * 7.3 + Math.floor(z / 9) * 13.1) * FLOWER_C.length);
            _c.copy(FLOWER_C[h1(x * 7.1 + z * 3.3) < 0.7 ? pc : Math.floor(h1(x * 3.9 + z * 5.3) * FLOWER_C.length)]);
          }
          im.setColorAt(cnt[ki], _c);
          cnt[ki]++;
        }
      });
    }
    ims.forEach((im, i) => { im.count = cnt[i]; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; });
  };
  void PLOTS;
  // distance culling of the small decorative instanced cells (saplings, ferns, understory shrubs):
  // hidden once the whole cell is beyond ~80 m (high) / 60 m (medium) of the followed fighter
  const cullR = q === 'high' ? 80 : 60;
  const culled = meshes.filter((o) => /^(saplings|ferns|understory|bushes2)/.test(o.name)) as THREE.InstancedMesh[];
  let lfx = 1e9, lfz = 1e9;
  const cullUpdate = (focus: THREE.Vector3) => {
    update(focus);
    if (Math.abs(focus.x - lfx) + Math.abs(focus.z - lfz) < 4) return;
    lfx = focus.x; lfz = focus.z;
    for (const im of culled) { const b = im.boundingSphere!; im.visible = Math.hypot(b.center.x - focus.x, b.center.z - focus.z) - b.radius < cullR; }
  };
  return { update: cullUpdate, meshes };
}
