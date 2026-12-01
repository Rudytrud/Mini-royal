// Buildings: real geometry per style, generated from MAP.buildings. Wall slabs of accessible
// buildings are exactly the buildingWalls() collider boxes; inaccessible buildings fill exactly their
// footprint. Everything above the cut height of an accessible building (upper walls, roof,
// chimney...) goes into a per-building "fade" mesh so setRoofFade() can reveal the interior.
import * as THREE from 'three';
import { MAP, heightAt, buildingWalls, distToRoad, polyDist, onBridge, distToRiver, type Building } from '../../shared/map';
import { ChunkedParts, Parts, M, h1, displace, groundAO } from './geom';

type Side = 'n' | 's' | 'e' | 'w';
const SIDES: Side[] = ['n', 's', 'e', 'w'];

const C = {
  trim: 0xf1ead9, stone: 0xb7aa94, stoneDark: 0x8c8172, woodDark: 0x5e4129, wood: 0x8a6440, glass: 0x34505e,
  concrete: 0xb3aea4, steel: 0x5b6166, yellow: 0xe0a52a, olive: 0x5d6648, rope: 0xc9b48a, lamp: 0xffd48a,
  sand: 0xc8b48a, hay: 0xd6b656, red: 0xb8352c, white: 0xf2f0ea, black: 0x2a2b2d,
};
const SHUTTERS = [0x4d7a66, 0x3d6a8e, 0x8a5c3a, 0x9c3f30, 0x6f7f52];
const FLOWERS = [0xd8413a, 0xf0c13a, 0xe46aa0, 0xf4f0e8, 0x9c5ad0];
/** town variety: 4 roof colours (terracotta, slate, teal, ochre) x 5 wall tints */
const ROOFS = [0xb5562f, 0x60656b, 0x3e7f7b, 0xb98f45, 0xc4643a, 0x9a3f2a, 0x55606c];
const WALLS = [0xf1e4cf, 0xebe5da, 0xead7a2, 0xe8bea4, 0xcdd6d6];
const AWNINGS = [0xb8352c, 0x2e6fa8, 0x3f7f5a, 0xd9a13a];

/** decor light pools (x, y, z, radius, strength) and kerb segments (x, z, rot, roadSideX, roadSideZ) collected while
 *  building; blobs.ts turns them into additive ground glows and gutter AO strips */
export const LIGHT_POOLS: [number, number, number, number, number][] = [];
export const KERBS: [number, number, number, number, number][] = [];
export const AWN_SHADOWS: [number, number, number, number][] = [];
export interface FadeEntry { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; value: number; target: number }

class BB {
  vtop = 0; t: number; x0: number; x1: number; z0: number; z1: number; f: number; gmin: number; cut: number; oOff: number;
  constructor(public b: Building, public P: Parts, public U: Parts) {
    const walls = buildingWalls(b);
    const w0 = walls[0];
    this.t = b.accessible ? Math.min(w0.maxX - w0.minX, w0.maxZ - w0.minZ) : 0.35;
    this.x0 = b.x - b.w / 2; this.x1 = b.x + b.w / 2; this.z0 = b.z - b.d / 2; this.z1 = b.z + b.d / 2;
    let mn = 1e9, mx = -1e9;
    for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) {
      const h = heightAt(this.x0 + (b.w * i) / 6, this.z0 + (b.d * j) / 6); mn = Math.min(mn, h); mx = Math.max(mx, h);
    }
    this.gmin = mn; this.f = Math.max(mx, 0.2);
    this.cut = b.accessible ? this.f + 1.35 : 1e9;
    this.oOff = b.accessible ? this.t / 2 : 0;
  }
  /** box routed to static or fade part depending on the cut height */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, col: number, mat: number) {
    const c = this.cut, sp = this.f + 0.7;
    if (y0 < sp - 0.05 && y1 > sp + 0.3 && y1 - y0 > 1.2) { this.box(x0, x1, y0, sp, z0, z1, col, mat); this.box(x0, x1, sp, y1, z0, z1, col, mat); return; }
    if (y1 <= c + 1e-4) this.P.box(x0, x1, y0, y1, z0, z1, col, mat);
    else if (y0 >= c - 1e-4) this.U.box(x0, x1, y0, y1, z0, z1, col, mat);
    else { this.P.box(x0, x1, y0, c, z0, z1, col, mat); this.U.box(x0, x1, c, y1, z0, z1, col, mat); }
  }
  /** box relative to a wall side: a = along (world x for n/s, z for e/w), d = outward offset from wall centre plane */
  side(s: Side, a0: number, a1: number, y0: number, y1: number, d0: number, d1: number, col: number, mat: number) {
    const { x0, x1, z0, z1 } = this;
    if (s === 'n') this.box(a0, a1, y0, y1, z0 - d1, z0 - d0, col, mat);
    else if (s === 's') this.box(a0, a1, y0, y1, z1 + d0, z1 + d1, col, mat);
    else if (s === 'w') this.box(x0 - d1, x0 - d0, y0, y1, a0, a1, col, mat);
    else this.box(x1 + d0, x1 + d1, y0, y1, a0, a1, col, mat);
  }
  range(s: Side): [number, number] { return s === 'n' || s === 's' ? [this.x0, this.x1] : [this.z0, this.z1]; }
  mid(s: Side) { return s === 'n' || s === 's' ? this.b.x : this.b.z; }
  /** evenly spaced slots along a side, skipping the door opening */
  slots(s: Side, spacing: number, margin: number, doorPad = 0.9): number[] {
    const [a0, a1] = this.range(s); const len = a1 - a0 - margin * 2;
    const n = Math.max(0, Math.floor(len / spacing) + 1);
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = n === 1 ? (a0 + a1) / 2 : a0 + margin + (len * i) / (n - 1);
      if (this.hasDoor(s) && Math.abs(a - this.mid(s)) < this.doorHalf() + doorPad) continue;
      out.push(a);
    }
    return out;
  }
  hasDoor(s: Side) { return this.b.door === s; }
  doorHalf() { return Math.max(this.b.doorW, 1.2) / 2; }
  /** main wall slabs: exact collider boxes for accessible buildings, the footprint otherwise */
  walls(col: number, mat: number, top: number, bottomPad = 0.4) {
    const y0 = this.gmin - bottomPad;
    if (this.b.accessible) for (const a of buildingWalls(this.b)) this.box(a.minX, a.maxX, y0, top, a.minZ, a.maxZ, col, mat);
    else this.box(this.x0, this.x1, y0, Math.min(top, this.cut), this.z0, this.z1, col, mat);
  }
  /** fill above a door opening (lintel wall) from y up to top */
  doorHeader(y: number, top: number, col: number, mat: number) {
    if (!this.b.accessible) return;
    const s = this.b.door, m = this.mid(s), g = this.b.doorW / 2;
    this.side(s, m - g, m + g, y, top, -this.t / 2, this.t / 2, col, mat);
  }
  /** interior floor following the terrain (players walk on heightAt) */
  floor(col: number, mat: number, fixedY?: number) {
    const x0 = this.x0 - this.t / 2, x1 = this.x1 + this.t / 2, z0 = this.z0 - this.t / 2, z1 = this.z1 + this.t / 2;
    const nx = Math.max(2, Math.ceil((x1 - x0) / 0.75)), nz = Math.max(2, Math.ceil((z1 - z0) / 0.75));
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, nx, nz);
    g.rotateX(-Math.PI / 2); g.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) p.setY(i, fixedY ?? heightAt(p.getX(i), p.getZ(i)) + 0.04);
    g.computeVertexNormals();
    this.P.add(g, null, col, mat); g.dispose();
  }
  /** dirty rain streak running down from a sill: wall colour darkened at the top, fading out below */
  streak(s: Side, a: number, w: number, yTop: number, len: number, wall: number) {
    const T = yTop - len >= this.cut - 1e-4 ? this.U : this.P;
    if (T === this.P && yTop > this.cut) yTop = this.cut;
    const n0 = T.geos.length;
    const O = this.oOff, [x0, x1, z0, z1] = sideRect(this, s, a - w / 2, a + w / 2, O, O + 0.008);
    T.box(x0, x1, yTop - len, yTop, z0, z1, wall, M.plasterW);
    const base = new THREE.Color(wall);
    for (const g of T.geos.slice(n0)) {
      const p = g.attributes.position as THREE.BufferAttribute, c = g.attributes.color as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) { const k = p.getY(i) > yTop - len / 2 ? 0.72 : 0.97; c.setXYZ(i, base.r * k, base.g * k * 0.98, base.b * k * 0.95); }
    }
  }
  window(s: Side, a: number, y0: number, y1: number, w: number, o: { frame: number; sill?: number; shutter?: number; flower?: boolean; mull?: boolean; inner?: boolean; streak?: number }) {
    const O = this.oOff;
    if (o.streak !== undefined) this.streak(s, a + (h1(a * 3.1 + y0) - 0.5) * 0.2, w * (0.55 + h1(a + y0) * 0.35), y0 - 0.12, 0.7 + h1(a * 7 + y0) * 0.6, o.streak);
    this.side(s, a - w / 2, a + w / 2, y0, y1, O, O + 0.02, C.glass, M.glass);
    const fw = 0.08;
    for (const [p0, p1, q0, q1] of [[a - w / 2, a - w / 2 + 0.06, y0, y1], [a + w / 2 - 0.06, a + w / 2, y0, y1], [a - w / 2, a + w / 2, y1 - 0.07, y1]] as const) this.side(s, p0, p1, q0, q1, O, O + 0.025, 0x2a2622, M.plain); // shadowed reveal
    this.side(s, a - w / 2 - fw, a - w / 2, y0 - fw, y1 + fw, O, O + 0.18, o.frame, M.plain);
    this.side(s, a + w / 2, a + w / 2 + fw, y0 - fw, y1 + fw, O, O + 0.18, o.frame, M.plain);
    this.side(s, a - w / 2 - fw, a + w / 2 + fw, y1, y1 + fw + 0.04, O, O + 0.2, o.frame, M.plain);
    this.side(s, a - w / 2 - 0.14, a + w / 2 + 0.14, y0 - 0.14, y0, O, O + 0.24, o.sill ?? o.frame, M.plain);
    this.side(s, a - w / 2 - 0.1, a + w / 2 + 0.1, y0 - 0.2, y0 - 0.14, O, O + 0.2, 0x5a5248, M.plain); // sill shadow line
    if (o.mull) {
      this.side(s, a - 0.025, a + 0.025, y0, y1, O, O + 0.05, o.frame, M.plain);
      this.side(s, a - w / 2, a + w / 2, (y0 + y1) / 2 - 0.025, (y0 + y1) / 2 + 0.025, O, O + 0.05, o.frame, M.plain);
    }
    if (o.shutter !== undefined) {
      const sw = w * 0.5;
      this.side(s, a - w / 2 - fw - sw, a - w / 2 - fw, y0, y1, O, O + 0.045, o.shutter, M.vplanks);
      this.side(s, a + w / 2 + fw, a + w / 2 + fw + sw, y0, y1, O, O + 0.045, o.shutter, M.vplanks);
    }
    if (o.flower) {
      this.side(s, a - w / 2, a + w / 2, y0 - 0.42, y0 - 0.14, O, O + 0.26, C.woodDark, M.planks);
      for (let i = 0; i < 5; i++) {
        const fa = a - w / 2 + 0.1 + (i / 4) * (w - 0.2);
        const fc = FLOWERS[Math.floor(h1(a * 7.3 + i) * FLOWERS.length)];
        this.side(s, fa - 0.08, fa + 0.08, y0 - 0.14, y0 + 0.02 + h1(a + i) * 0.08, O + 0.06, O + 0.22, h1(i + a) > 0.4 ? fc : 0x4f7a2a, M.leaf);
      }
    }
    if (this.b.accessible && o.inner !== false) {
      const I = -this.t / 2;
      this.side(s, a - w / 2, a + w / 2, y0, y1, I - 0.02, I, C.glass, M.glass);
      this.side(s, a - w / 2 - 0.08, a + w / 2 + 0.08, y0 - 0.06, y0, I - 0.12, I, o.frame, M.plain);
    }
  }
}

// ------------------------------------------------------------------ roofs
type P3 = [number, number, number];
function trisOut(P: Parts, pts: P3[], center: P3, col: number, mat: number) {
  const out: number[] = [];
  for (let i = 0; i < pts.length; i += 3) {
    const a = pts[i], b = pts[i + 1], c = pts[i + 2];
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const cx = (a[0] + b[0] + c[0]) / 3 - center[0], cy = (a[1] + b[1] + c[1]) / 3 - center[1], cz = (a[2] + b[2] + c[2]) / 3 - center[2];
    if (n[0] * cx + n[1] * cy + n[2] * cz < 0) out.push(...a, ...c, ...b); else out.push(...a, ...b, ...c);
  }
  P.tris(out, col, mat);
}
/** Profile roof extruded along an axis. prof = [across, y] from one eave over the top to the other. */
function profileRoof(P: Parts, cx: number, cz: number, axis: 'x' | 'z', L: number, prof: [number, number][], col: number, mat: number, thick = 0.14, underCol = 0x6b5038) {
  const W = (al: number, ac: number, y: number): P3 => (axis === 'x' ? [cx + al, y, cz + ac] : [cx + ac, y, cz + al]);
  const top: P3[] = [], bot: P3[] = [];
  const yMid = Math.min(...prof.map((p) => p[1])) - 5;
  for (let i = 0; i < prof.length - 1; i++) {
    const [a0, y0] = prof[i], [a1, y1] = prof[i + 1];
    const q = [W(-L / 2, a0, y0), W(L / 2, a0, y0), W(L / 2, a1, y1), W(-L / 2, a1, y1)];
    top.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    const qb = q.map((p) => [p[0], p[1] - thick, p[2]] as P3);
    bot.push(qb[0], qb[1], qb[2], qb[0], qb[2], qb[3]);
  }
  trisOut(P, top, axis === 'x' ? [cx, yMid, cz] : [cx, yMid, cz], col, mat);
  trisOut(P, bot, [cx, 1e4, cz], underCol, M.planks);
  // eave fascia + gable-end verge boards
  const e0 = prof[0], e1 = prof[prof.length - 1];
  for (const e of [e0, e1]) {
    const pa = W(-L / 2, e[0], e[1]), pb = W(L / 2, e[0], e[1]);
    P.box(Math.min(pa[0], pb[0]) - 0.03, Math.max(pa[0], pb[0]) + 0.03, e[1] - thick - 0.16, e[1], Math.min(pa[2], pb[2]) - 0.03, Math.max(pa[2], pb[2]) + 0.03, underCol, M.planks);
  }
  for (const al of [-L / 2, L / 2]) for (let i = 0; i < prof.length - 1; i++) {
    const a = W(al, prof[i][0], prof[i][1] - thick * 0.5), b = W(al, prof[i + 1][0], prof[i + 1][1] - thick * 0.5);
    P.beam(a[0], a[1], a[2], b[0], b[1], b[2], 0.2, underCol, M.planks, 0.2);
  }
}
/** gable end wall polygon (fan) at along = al, from profile points (convex) */
function gableEnd(P: Parts, cx: number, cz: number, axis: 'x' | 'z', al: number, prof: [number, number][], outward: number, col: number, mat: number) {
  const W = (ac: number, y: number): P3 => (axis === 'x' ? [cx + al, y, cz + ac] : [cx + ac, y, cz + al]);
  const pts: P3[] = [];
  const base = W(0, prof[0][1]);
  for (let i = 0; i < prof.length - 1; i++) pts.push(base, W(prof[i][0], prof[i][1]), W(prof[i + 1][0], prof[i + 1][1]));
  const ctr: P3 = axis === 'x' ? [cx + al - outward, prof[0][1], cz] : [cx, prof[0][1], cz + al - outward];
  trisOut(P, pts, ctr, col, mat);
  const ctr2: P3 = axis === 'x' ? [cx + al + outward, prof[0][1], cz] : [cx, prof[0][1], cz + al + outward];
  trisOut(P, pts, ctr2, col, mat); // inner side as well (visible when roof fades)
}
/** stepped tile course lips on a gable roof (beams along the ridge axis every ~0.42 m of slope) */
function tileCourses(P: Parts, cx: number, cz: number, axis: 'x' | 'z', L: number, E: number, yE: number, yR: number, col: number) {
  const slope = Math.hypot(E, yR - yE), n = Math.floor(slope / 0.42), lc = new THREE.Color(col).multiplyScalar(0.72).getHex();
  for (const sg of [-1, 1]) for (let i = 1; i < n; i++) {
    const t = i / n, c = sg * E * (1 - t), y = yE + (yR - yE) * t + 0.015;
    if (axis === 'x') P.beam(cx - L / 2, y, cz + c, cx + L / 2, y, cz + c, 0.055, lc, M.tiles, 0.055);
    else P.beam(cx + c, y, cz - L / 2, cx + c, y, cz + L / 2, 0.055, lc, M.tiles, 0.055);
  }
}
function hipRoof(P: Parts, cx: number, cz: number, W: number, D: number, y0: number, rise: number, col: number, mat: number, under: number) {
  const along = W >= D ? 'x' : 'z';
  const L = Math.max(W, D), S = Math.min(W, D), rh = (L - S) / 2, Y = y0 + rise;
  const p = (a: number, c: number, y: number): P3 => (along === 'x' ? [cx + a, y, cz + c] : [cx + c, y, cz + a]);
  const A = p(-L / 2, -S / 2, y0), B = p(L / 2, -S / 2, y0), Cc = p(L / 2, S / 2, y0), Dd = p(-L / 2, S / 2, y0), R0 = p(-rh, 0, Y), R1 = p(rh, 0, Y);
  const pts: P3[] = [Dd, Cc, R1, Dd, R1, R0, B, A, R0, B, R0, R1, Cc, B, R1, A, Dd, R0];
  trisOut(P, pts, [cx, y0 - 3, cz], col, mat);
  // soffit
  trisOut(P, [A, B, Cc, A, Cc, Dd], [cx, y0 + 3, cz], under, M.planks);
  // fascia
  const t = 0.3;
  P.box(cx - (along === 'x' ? L : S) / 2 - 0.02, cx + (along === 'x' ? L : S) / 2 + 0.02, y0 - t, y0 + 0.02, cz - (along === 'x' ? S : L) / 2 - 0.02, cz - (along === 'x' ? S : L) / 2 + 0.06, under, M.planks);
  P.box(cx - (along === 'x' ? L : S) / 2 - 0.02, cx + (along === 'x' ? L : S) / 2 + 0.02, y0 - t, y0 + 0.02, cz + (along === 'x' ? S : L) / 2 - 0.06, cz + (along === 'x' ? S : L) / 2 + 0.02, under, M.planks);
  P.box(cx - (along === 'x' ? L : S) / 2 - 0.02, cx - (along === 'x' ? L : S) / 2 + 0.06, y0 - t, y0 + 0.02, cz - (along === 'x' ? S : L) / 2, cz + (along === 'x' ? S : L) / 2, under, M.planks);
  P.box(cx + (along === 'x' ? L : S) / 2 - 0.06, cx + (along === 'x' ? L : S) / 2 + 0.02, y0 - t, y0 + 0.02, cz - (along === 'x' ? S : L) / 2, cz + (along === 'x' ? S : L) / 2, under, M.planks);
  // ridge + hip caps (rounded tiles)
  const capC = new THREE.Color(col).multiplyScalar(0.82).getHex();
  P.beam(R0[0], Y + 0.05, R0[2], R1[0], Y + 0.05, R1[2], 0.3, capC, M.tiles, 0.22);
  for (const [c, r] of [[A, R0], [Dd, R0], [B, R1], [Cc, R1]] as [P3, P3][]) P.beam(c[0], c[1] + 0.08, c[2], r[0], r[1] + 0.08, r[2], 0.24, capC, M.tiles, 0.16);
  if (mat === M.tilesW || mat === M.tilesMoss) { // stepped tile courses (real lips), horizontal rings shrinking toward the ridge
    const slope = Math.hypot(S / 2, rise), n = Math.floor(slope / 0.42), lc = new THREE.Color(col).multiplyScalar(0.72).getHex();
    for (let i = 1; i < n; i++) {
      const t = i / n, y = y0 + rise * t, hl = L / 2 - (S / 2) * t, hs = S / 2 - (S / 2) * t;
      const q = [p(-hl, -hs, y), p(hl, -hs, y), p(hl, hs, y), p(-hl, hs, y)];
      for (let k = 0; k < 4; k++) { const a = q[k], bq = q[(k + 1) % 4]; P.beam(a[0], a[1] + 0.015, a[2], bq[0], bq[1] + 0.015, bq[2], 0.055, lc, M.tiles, 0.055); }
    }
  }
  return { Y, along, L, S };
}

// ------------------------------------------------------------------ town decor
/** striped cloth awning sloping out from a wall (routed to the fade group when above the cut) */
function awning(bb: BB, s: Side, a: number, w: number, y: number, depth: number, col: number) {
  const O = bb.oOff, drop = 0.42, n = 6;
  const T = y > bb.cut ? bb.U : bb.P;
  const pt = (al: number, d: number, yy: number): number[] => {
    if (s === 'n') return [al, yy, bb.z0 - d]; if (s === 's') return [al, yy, bb.z1 + d];
    if (s === 'w') return [bb.x0 - d, yy, al]; return [bb.x1 + d, yy, al];
  };
  for (let i = 0; i < n; i++) {
    const a0 = a - w / 2 + (w * i) / n, a1 = a - w / 2 + (w * (i + 1)) / n, c = i % 2 ? 0xf2ede2 : col;
    const p = [pt(a0, O, y), pt(a1, O, y), pt(a1, O + depth, y - drop), pt(a0, O + depth, y - drop)];
    T.quad(p[0], p[1], p[2], p[3], c, M.cloth); T.quad(p[0], p[3], p[2], p[1], c, M.cloth);
    // scalloped valance
    const v = [pt(a0, O + depth, y - drop), pt(a1, O + depth, y - drop), pt(a1, O + depth, y - drop - 0.22), pt(a0, O + depth, y - drop - 0.16)];
    T.quad(v[0], v[1], v[2], v[3], c, M.cloth); T.quad(v[0], v[3], v[2], v[1], c, M.cloth);
  }
  if (y < bb.cut + 2) AWN_SHADOWS.push(sideRect(bb, s, a - w / 2, a + w / 2, O, O + depth + 0.35));
  // iron brackets
  for (const al of [a - w / 2 + 0.05, a + w / 2 - 0.05]) { const p0 = pt(al, O, y - 0.5), p1 = pt(al, O + depth, y - drop); T.beam(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], 0.035, 0x2f3336, M.metal); }
}
/** low garden strip (flower bed + kerb + short picket fence) along a non-door wall, only where
 *  the strip is clear of roads, colliders, crates and other buildings (purely cosmetic, < 0.7 m) */
function garden(bb: BB, s: Side, seed: number): boolean {
  const b = bb.b; const [r0, r1] = bb.range(s);
  const a0 = r0 + 0.4, a1 = r1 - 0.4, d0 = bb.oOff + 0.25, d1 = bb.oOff + 1.5;
  const pt = (al: number, d: number): [number, number] => (s === 'n' ? [al, bb.z0 - d] : s === 's' ? [al, bb.z1 + d] : s === 'w' ? [bb.x0 - d, al] : [bb.x1 + d, al]);
  for (let al = a0; al <= a1; al += 0.7) for (const d of [d0, (d0 + d1) / 2, d1 + 0.3]) {
    const [x, z] = pt(al, d);
    if (distToRoad(x, z) < 0.6 || heightAt(x, z) < 0.5) return false;
    if (MAP.aabbs.some((q) => x > q.minX - 0.4 && x < q.maxX + 0.4 && z > q.minZ - 0.4 && z < q.maxZ + 0.4 && q.src !== -1 - b.id)) return false;
    if (MAP.circles.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 0.6)) return false;
    if (MAP.crates.some((c) => Math.hypot(c.pos.x - x, c.pos.z - z) < 1.8)) return false;
  }
  const P = bb.P;
  const box = (al0: number, al1: number, dd0: number, dd1: number, y0: number, y1: number, col: number, mat: number) => {
    const [xa, za] = pt(al0, dd0), [xb, zb] = pt(al1, dd1);
    const g = heightAt((xa + xb) / 2, (za + zb) / 2);
    P.box(Math.min(xa, xb), Math.max(xa, xb), g + y0, g + y1, Math.min(za, zb), Math.max(za, zb), col, mat);
  };
  // soil bed + stone kerb
  box(a0, a1, d0, d1, -0.1, 0.12, 0x4a3524, M.plain);
  box(a0, a1, d1, d1 + 0.14, -0.1, 0.2, C.stone, M.stone);
  // flowers / shrubs
  for (let al = a0 + 0.25; al < a1 - 0.1; al += 0.42) {
    const fc = h1(seed + al * 3.1) > 0.35 ? FLOWERS[Math.floor(h1(seed * 2 + al) * FLOWERS.length)] : 0x4f7a2a;
    const dd = d0 + 0.2 + h1(al * 7 + seed) * (d1 - d0 - 0.4), hh = 0.22 + h1(al + seed) * 0.2;
    box(al - 0.13, al + 0.13, dd - 0.13, dd + 0.13, 0.08, hh, 0x3f6a24, M.leaf);
    box(al - 0.1, al + 0.1, dd - 0.1, dd + 0.1, hh, hh + 0.08, fc, M.leaf);
  }
  // short white picket fence just outside the kerb
  const fd = d1 + 0.3;
  box(a0, a1, fd - 0.03, fd + 0.03, 0.32, 0.38, 0xf2ede2, M.paint);
  for (let al = a0; al <= a1 + 1e-3; al += 0.3) box(al - 0.035, al + 0.035, fd - 0.025, fd + 0.025, 0, 0.62, 0xf2ede2, M.paint);
  return true;
}

// ------------------------------------------------------------------ styles
function house(bb: BB) {
  const { b, f, oOff } = bb;
  // 1-2 storey visual variants (footprint + colliders unchanged; upper floor fades with the roof)
  const tall = !b.accessible || h1(b.id * 2.3 + 1) > 0.5;
  const top = f + (tall ? 7.1 : b.h * 1.4); // visual wall height (colliders keep b.h)
  bb.vtop = top;
  const seed = b.id * 13.7;
  const shutter = SHUTTERS[Math.floor(h1(seed) * SHUTTERS.length)];
  const wallM = M.plasterW, roofM = h1(seed * 1.7 + 3) > 0.55 ? M.tilesMoss : M.tilesW;
  bb.walls(b.color, wallM, top);
  // stone plinth band
  for (const s of SIDES) { const [a0, a1] = bb.range(s); bb.side(s, a0 - oOff - 0.1, a1 + oOff + 0.1, bb.gmin - 0.3, f + 0.62, oOff - 0.01, oOff + 0.1, C.stone, M.stone); bb.side(s, a0 - oOff - 0.12, a1 + oOff + 0.12, f + 0.58, f + 0.68, oOff - 0.01, oOff + 0.13, 0xcfc4ae, M.stone); }
  if (b.accessible) { // no plinth across the door opening
    // re-cover the threshold with a stone step that is flush with the floor
    const m = bb.mid(b.door), g = b.doorW / 2;
    bb.side(b.door, m - g, m + g, bb.gmin - 0.2, f + 0.06, -bb.t / 2, bb.t / 2 + 0.06, C.stoneDark, M.stone);
  }
  skirting(bb, 0x4b433a);
  { // porch step (decor) in front of the door
    const m = bb.mid(b.door), g = Math.max(b.doorW, 1.2) / 2;
    bb.side(b.door, m - g - 0.35, m + g + 0.35, bb.gmin - 0.2, f + 0.13, oOff, oOff + 0.55, C.stoneDark, M.stone);
    bb.side(b.door, m - g - 0.37, m + g + 0.37, f + 0.1, f + 0.15, oOff + 0.5, oOff + 0.58, 0xcfc4ae, M.stone);
  }
  // corner quoins
  const corners: [number, number, number, number][] = [[bb.x0, bb.z0, -1, -1], [bb.x1, bb.z0, 1, -1], [bb.x1, bb.z1, 1, 1], [bb.x0, bb.z1, -1, 1]];
  for (const [cx, cz, sx, sz] of corners) {
    const ox = cx + sx * oOff, oz = cz + sz * oOff;
    for (let r = 0, y = f + 0.45; y < top - 0.3; r++, y += 0.36) {
      const la = r % 2 ? 0.55 : 0.32, lb = r % 2 ? 0.32 : 0.55, e = 0.05;
      const xa = ox - sx * la, xb = ox + sx * e, za = oz - sz * lb, zb = oz + sz * e;
      bb.box(Math.min(xa, xb), Math.max(xa, xb), y, y + 0.32, Math.min(oz, zb), Math.max(oz, zb), C.stone, M.stone);
      bb.box(Math.min(ox, xb), Math.max(ox, xb), y, y + 0.32, Math.min(za, zb), Math.max(za, zb), C.stone, M.stone);
    }
  }
  // cornice
  for (const s of SIDES) { const [a0, a1] = bb.range(s); bb.side(s, a0 - oOff - 0.12, a1 + oOff + 0.12, top - 0.28, top, oOff, oOff + 0.12, C.trim, M.plain); }
  // windows + door
  for (const s of SIDES) {
    for (const a of bb.slots(s, 2.7, 1.3)) {
      const aw = s !== b.door && h1(seed * 7 + a * 1.3) > 0.62;
      bb.window(s, a, f + 1.05, f + 2.3, 0.95, { frame: C.trim, sill: C.stone, shutter: !aw && h1(seed + a) > 0.25 ? shutter : undefined, flower: h1(seed * 3 + a) > 0.4, mull: true, streak: b.color });
      if (aw) awning(bb, s, a, 1.5, f + 2.55, 0.85, AWNINGS[Math.floor(h1(seed * 11 + a) * AWNINGS.length)]);
    }
    if (tall) {
      const [a0, a1] = bb.range(s);
      bb.side(s, a0 - oOff - 0.06, a1 + oOff + 0.06, f + 3.05, f + 3.25, oOff, oOff + 0.08, C.trim, M.plain); // string course
      for (const a of bb.slots(s, 2.7, 1.3, -10)) bb.window(s, a, f + 3.85, f + 5.05, 0.9, { frame: C.trim, sill: C.stone, shutter: h1(seed + a * 2) > 0.3 ? shutter : undefined, flower: h1(seed * 5 + a) > 0.6, mull: true, streak: b.color });
    }
  }
  const ds = b.door, dm = bb.mid(ds), dg = Math.max(b.doorW, 1.2) / 2;
  bb.doorHeader(f + 2.3, top, b.color, wallM);
  // door frame (stone surround) + lintel
  bb.side(ds, dm - dg - 0.18, dm - dg, f, f + 2.42, oOff - 0.02, oOff + 0.08, C.stone, M.stone);
  bb.side(ds, dm + dg, dm + dg + 0.18, f, f + 2.42, oOff - 0.02, oOff + 0.08, C.stone, M.stone);
  bb.side(ds, dm - dg - 0.18, dm + dg + 0.18, f + 2.3, f + 2.55, oOff - 0.02, oOff + 0.1, C.stone, M.stone);
  if (b.accessible) {
    // open door leaf folded against the outer wall
    bb.side(ds, dm + dg + 0.2, dm + dg + 0.2 + b.doorW * 0.55, f + 0.05, f + 2.2, oOff, oOff + 0.06, shutter, M.vplanks);
  } else {
    bb.side(ds, dm - dg, dm + dg, f, f + 2.3, oOff, oOff + 0.05, shutter, M.vplanks);
    bb.side(ds, dm + dg - 0.3, dm + dg - 0.2, f + 1.0, f + 1.15, oOff + 0.05, oOff + 0.1, C.yellow, M.metal);
  }
  // small tiled door canopy + lamp
  bb.side(ds, dm - dg - 0.4, dm + dg + 0.4, f + 2.62, f + 2.72, oOff, oOff + 0.75, C.woodDark, M.planks);
  bb.side(ds, dm - dg - 0.45, dm + dg + 0.45, f + 2.72, f + 2.8, oOff, oOff + 0.8, b.roofColor, M.tiles);
  bb.side(ds, dm - dg - 0.5, dm - dg - 0.3, f + 2.0, f + 2.25, oOff, oOff + 0.18, C.lamp, M.lamp);
  // roof: hip (default) or gable with plaster gable ends
  const ov = 0.55;
  const W = b.w + oOff * 2 + ov * 2, D = b.d + oOff * 2 + ov * 2;
  const rise = Math.min(W, D) * 0.26;
  let R: { Y: number };
  const roofType = [0, 1, 2, 1, 0, 2][Math.floor(h1(b.id * 4.7 + 1.3) * 6)]; // 0 hip, 1 gable, 2 gable + dormer
  if (roofType > 0) {
    const axis: 'x' | 'z' = b.w >= b.d ? 'x' : 'z';
    const L = (axis === 'x' ? b.w : b.d) + oOff * 2, Wd = (axis === 'x' ? b.d : b.w) + oOff * 2, rs = Wd * 0.3;
    profileRoof(bb.U, b.x, b.z, axis, L + ov * 2, [[-(Wd / 2 + ov), top - ov * 0.42], [0, top + rs], [Wd / 2 + ov, top - ov * 0.42]], b.roofColor, roofM, 0.2, 0x3e2c1e);
    for (const sgn of [-1, 1]) gableEnd(bb.U, b.x, b.z, axis, sgn * (L / 2 - 0.01), [[-Wd / 2, top], [0, top + rs - 0.05], [Wd / 2, top]], sgn * 0.5, b.color, wallM);
    // ridge cap tiles
    const capC = new THREE.Color(b.roofColor).multiplyScalar(0.8).getHex();
    if (axis === 'x') bb.U.hcyl(b.x, top + rs + 0.04, b.z, 0.17, L + ov * 2 + 0.1, 8, 'x', capC, M.tiles);
    else bb.U.hcyl(b.x, top + rs + 0.04, b.z, 0.17, L + ov * 2 + 0.1, 8, 'z', capC, M.tiles);
    tileCourses(bb.U, b.x, b.z, axis, L + ov * 2, Wd / 2 + ov, top - ov * 0.42, top + rs, b.roofColor);
    if (roofType === 2) dormer(bb, axis, L, Wd, rs, ov, top, wallM, roofM);
    R = { Y: top + rs, gable: axis, eaveY: top - ov * 0.42, ov } as any;
  } else R = { ...hipRoof(bb.U, b.x, b.z, W, D, top + 0.02, rise, b.roofColor, roofM, 0x3e2c1e), eaveY: top + 0.02, ov } as any;
  // chimney
  const chx = b.x + (h1(seed + 1) > 0.5 ? 1 : -1) * b.w * 0.22, chz = b.z + (h1(seed + 2) > 0.5 ? 1 : -1) * b.d * 0.18;
  bb.U.box(chx - 0.36, chx + 0.36, top, R.Y + 0.55, chz - 0.36, chz + 0.36, 0x9c6b52, M.brick);
  bb.U.box(chx - 0.44, chx + 0.44, R.Y + 0.55, R.Y + 0.68, chz - 0.44, chz + 0.44, C.stoneDark, M.stone);
  bb.U.box(chx - 0.2, chx + 0.2, R.Y + 0.68, R.Y + 0.85, chz - 0.2, chz + 0.2, 0x5b5550, M.metal);
  // small garden on one or two non-door sides
  const gardens = new Set<Side>();
  for (const s2 of SIDES) if (s2 !== b.door && h1(seed * 5 + s2.charCodeAt(0)) > 0.45 && garden(bb, s2, seed + s2.charCodeAt(0))) gardens.add(s2);
  houseExtras(bb, top, tall, R as any, gardens, shutter);
  if (b.accessible) houseInterior(bb);
}


// ------------------------------------------------------------------ exterior extras (decor only, no colliders)
/** world rect of a side-relative box (same mapping as BB.side) */
function sideRect(bb: BB, s: Side, a0: number, a1: number, d0: number, d1: number): [number, number, number, number] {
  if (s === 'n') return [a0, a1, bb.z0 - d1, bb.z0 - d0];
  if (s === 's') return [a0, a1, bb.z1 + d0, bb.z1 + d1];
  if (s === 'w') return [bb.x0 - d1, bb.x0 - d0, a0, a1];
  return [bb.x1 + d0, bb.x1 + d1, a0, a1];
}
/** an exterior decor footprint is free of roads, colliders (other than this building) and loot */
function outsideFree(bb: BB, r: [number, number, number, number], pad = 0.15): boolean {
  const [x0, x1, z0, z1] = r, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [cx, cz]]) {
    if (distToRoad(x, z) < 0.3 || heightAt(x, z) < 0.3) return false;
  }
  if (MAP.aabbs.some((q) => q.src !== -1 - bb.b.id && x1 > q.minX - pad && x0 < q.maxX + pad && z1 > q.minZ - pad && z0 < q.maxZ + pad)) return false;
  if (MAP.circles.some((c) => Math.hypot(Math.max(x0, Math.min(c.x, x1)) - c.x, Math.max(z0, Math.min(c.z, z1)) - c.z) < c.r + pad)) return false;
  if (MAP.crates.some((c) => Math.hypot(Math.max(x0, Math.min(c.pos.x, x1)) - c.pos.x, Math.max(z0, Math.min(c.pos.z, z1)) - c.pos.z) < 0.9)) return false;
  return true;
}
const sideLen = (bb: BB, s: Side) => { const [a, b] = bb.range(s); return b - a; };
/** cast-iron wall lantern: bracket arm, dark housing, warm glass */
function pool(bb: BB, s: Side, a: number, out: number, r: number, k: number) {
  const [x, , z] = sidePt(bb, s, a, bb.oOff + out);
  LIGHT_POOLS.push([x, Math.max(heightAt(x, z), bb.b.region === 'harbor' && bb.b.style === 'shed' ? bb.f : -9), z, r, k]);
}
function wallLantern(bb: BB, s: Side, a: number, y: number) {
  const O = bb.oOff;
  pool(bb, s, a, 0.9, 2.0, 0.8);
  bb.side(s, a - 0.05, a + 0.05, y + 0.1, y + 0.42, O, O + 0.04, 0x26292b, M.metal);
  bb.side(s, a - 0.025, a + 0.025, y + 0.36, y + 0.4, O, O + 0.3, 0x26292b, M.metal);
  bb.side(s, a - 0.1, a + 0.1, y - 0.12, y + 0.14, O + 0.16, O + 0.36, 0xffd88f, M.lamp);
  bb.side(s, a - 0.13, a + 0.13, y + 0.14, y + 0.22, O + 0.13, O + 0.39, 0x26292b, M.metal);
  bb.side(s, a - 0.07, a + 0.07, y - 0.18, y - 0.12, O + 0.19, O + 0.33, 0x26292b, M.metal);
}
/** downpipe at a footprint corner (sx, sz = -1/+1), with a swan-neck to the gutter at gx/gz */
function downpipe(bb: BB, sx: number, sz: number, yTop: number, gOut: number, alongX: boolean, col: number) {
  const O = bb.oOff, f = bb.f;
  const px = (sx < 0 ? bb.x0 : bb.x1) + sx * (O + 0.09), pz = (sz < 0 ? bb.z0 : bb.z1) + sz * (O + 0.09);
  bb.box(px - 0.055, px + 0.055, f + 0.18, yTop - 0.45, pz - 0.055, pz + 0.055, col, M.metal);
  for (let y = f + 0.9; y < yTop - 0.6; y += 1.2) bb.box(px - 0.07, px + 0.07, y, y + 0.05, pz - 0.07, pz + 0.07, col, M.metal); // brackets
  bb.P.beam(px, f + 0.22, pz, px + (alongX ? 0 : sx * 0.22), f + 0.04, pz + (alongX ? sz * 0.22 : 0), 0.1, col, M.metal); // shoe
  // swan neck out to the gutter line
  const gx = alongX ? px : (sx < 0 ? bb.x0 : bb.x1) + sx * gOut, gz = alongX ? (sz < 0 ? bb.z0 : bb.z1) + sz * gOut : pz;
  bb.U.beam(px, yTop - 0.47, pz, gx, yTop + 0.02, gz, 0.1, col, M.metal);
}
function potPlant(P: Parts, x: number, z: number, seed: number) {
  const g = heightAt(x, z);
  P.cyl(x, g - 0.05, z, 0.27, 0.2, 0.5, 10, 0xb0603a, M.plain);
  P.cyl(x, g + 0.4, z, 0.3, 0.3, 0.07, 10, 0x9a5232, M.plain);
  const leaf = new THREE.IcosahedronGeometry(0.34, 1);
  leaf.scale(1, 0.9 + h1(seed) * 0.4, 1); leaf.translate(x, g + 0.72, z);
  P.add(leaf, null, h1(seed * 3) > 0.5 ? 0x4f7a2a : 0x5c8a34, M.leaf); leaf.dispose();
  if (h1(seed * 5) > 0.4) for (let i = 0; i < 3; i++) {
    const a = i * 2.1 + seed, fl = new THREE.IcosahedronGeometry(0.09, 0);
    fl.translate(x + Math.cos(a) * 0.24, g + 0.88 + h1(seed + i) * 0.1, z + Math.sin(a) * 0.24);
    P.add(fl, null, FLOWERS[Math.floor(h1(seed * 7 + i) * FLOWERS.length)], M.leaf); fl.dispose();
  }
}
/** ground AC condenser against a wall (grille + fan + pipe into the wall) */
function acUnit(bb: BB, s: Side, a: number, y: number) {
  const O = bb.oOff;
  bb.side(s, a - 0.45, a + 0.45, y, y + 0.66, O + 0.08, O + 0.46, 0xc9cbc6, M.metal);
  bb.side(s, a - 0.47, a + 0.47, y + 0.66, y + 0.7, O + 0.06, O + 0.48, 0xa9aba6, M.metal);
  bb.side(s, a - 0.3, a + 0.2, y + 0.1, y + 0.56, O + 0.46, O + 0.47, 0x3a3d3f, M.metal); // fan grille
  for (let k = 0; k < 4; k++) bb.side(s, a - 0.3, a + 0.2, y + 0.16 + k * 0.11, y + 0.18 + k * 0.11, O + 0.47, O + 0.48, 0x8d9092, M.metal);
  bb.side(s, a + 0.3, a + 0.38, y + 0.5, y + 1.1, O + 0.02, O + 0.1, 0x6e6a62, M.metal); // refrigerant pipe up into the wall
}
function houseExtras(bb: BB, top: number, tall: boolean, R: { Y: number; gable?: 'x' | 'z'; eaveY: number; ov: number }, gardens: Set<Side>, shutter: number) {
  const { b, f, oOff, U } = bb, seed = b.id * 13.7;
  const ds = b.door, dm = bb.mid(ds), dg = Math.max(b.doorW, 1.2) / 2;
  const GUT = 0x6a665e;
  // gutters along the eaves (fade group)
  const half = (ax: 'x' | 'z') => (ax === 'x' ? b.w : b.d) / 2 + oOff;
  const eaveSides: ('x' | 'z')[] = R.gable ? [R.gable] : ['x', 'z']; // 'x' => gutters running along x (on n/s)
  const gOut = oOff + R.ov + 0.13;
  const gy = R.gable ? R.eaveY - 0.16 : R.eaveY - 0.08;
  for (const ax of eaveSides) for (const sg of [-1, 1]) {
    const run = half(ax) + R.ov + 0.02, off = (ax === 'x' ? b.d : b.w) / 2 + gOut;
    if (ax === 'x') { U.box(b.x - run, b.x + run, gy - 0.2, gy, b.z + sg * off - 0.11, b.z + sg * off + 0.11, GUT, M.metal); U.box(b.x - run, b.x + run, gy - 0.02, gy + 0.02, b.z + sg * (off + 0.1) - 0.02, b.z + sg * (off + 0.1) + 0.02, 0xb8b2a6, M.metal); }
    else { U.box(b.x + sg * off - 0.11, b.x + sg * off + 0.11, gy - 0.2, gy, b.z - run, b.z + run, GUT, M.metal); U.box(b.x + sg * (off + 0.1) - 0.02, b.x + sg * (off + 0.1) + 0.02, gy - 0.02, gy + 0.02, b.z - run, b.z + run, 0xb8b2a6, M.metal); }
  }
  const pAx = eaveSides[0] === 'x';
  downpipe(bb, -1, -1, gy, gOut, pAx, GUT);
  downpipe(bb, 1, 1, gy, gOut, pAx, GUT);
  // door: lantern, house number, flanking pots
  wallLantern(bb, ds, dm - dg - 0.42, f + 2.05);
  bb.side(ds, dm - dg - 0.62, dm - dg - 0.28, f + 1.45, f + 1.7, oOff, oOff + 0.03, 0xf2f0ea, M.paint);
  bb.side(ds, dm - dg - 0.58, dm - dg - 0.32, f + 1.48, f + 1.67, oOff + 0.03, oOff + 0.04, 0x2e5f9a, M.paint);
  bb.side(ds, dm - dg - 0.48, dm - dg - 0.42, f + 1.52, f + 1.63, oOff + 0.04, oOff + 0.045, 0xf2f0ea, M.paint);
  for (const sg of [-1, 1]) {
    const a = dm + sg * (dg + (sg > 0 && b.accessible ? 1.45 : 0.55));
    const r = sideRect(bb, ds, a - 0.3, a + 0.3, oOff + 0.15, oOff + 0.75);
    if (h1(seed + sg) > 0.3 && outsideFree(bb, r)) potPlant(bb.P, (r[0] + r[1]) / 2, (r[2] + r[3]) / 2, seed + sg * 3);
  }
  // AC condenser on a quiet side wall (not the door side, not over a garden bed)
  const acSides = SIDES.filter((s2) => s2 !== ds && !gardens.has(s2) && sideLen(bb, s2) > 5);
  if (acSides.length && h1(seed * 2.9) > 0.35) {
    const s2 = acSides[Math.floor(h1(seed * 4.1) * acSides.length)];
    const [a0, a1] = bb.range(s2), a = h1(seed) > 0.5 ? a0 + 2.6 : a1 - 2.6;
    if (outsideFree(bb, sideRect(bb, s2, a - 0.5, a + 0.5, oOff, oOff + 0.6))) acUnit(bb, s2, a, sidePt(bb, s2, a, oOff + 0.3)[1]);
  }
  // balcony on one upper window of 2-storey visuals (fade group: everything is above the cut)
  if (tall) {
    let best: Side | null = null, bs = -1;
    for (const s2 of SIDES) { const n = bb.slots(s2, 2.7, 1.3, -10).length; const sc = n + (s2 === ds ? -0.5 : 0) + h1(seed + s2.charCodeAt(0)) * 0.4; if (n && sc > bs) { bs = sc; best = s2; } }
    if (best) {
      const sl = bb.slots(best, 2.7, 1.3, -10);
      const a = sl.reduce((p, c) => (Math.abs(c - bb.mid(best!)) < Math.abs(p - bb.mid(best!)) ? c : p));
      const y = f + 3.28, w = 0.95, dep = 0.85;
      bb.side(best, a - w, a + w, y - 0.14, y, oOff, oOff + dep, C.stone, M.stone);
      for (const sg of [-0.7, 0.7]) bb.side(best, a + sg * w - 0.07, a + sg * w + 0.07, y - 0.5, y - 0.14, oOff, oOff + 0.35, C.stone, M.stone);
      // french door below the window
      bb.side(best, a - 0.45, a + 0.45, y, f + 3.85, oOff, oOff + 0.02, C.glass, M.glass);
      bb.side(best, a - 0.03, a + 0.03, y, f + 3.85, oOff, oOff + 0.06, C.trim, M.plain);
      // wrought-iron railing
      const RC = 0x2a2d2f;
      bb.side(best, a - w, a + w, y + 0.92, y + 0.97, oOff + dep - 0.06, oOff + dep, RC, M.metal);
      bb.side(best, a - w, a + w, y + 0.12, y + 0.16, oOff + dep - 0.05, oOff + dep - 0.01, RC, M.metal);
      for (let k = 0; k <= 12; k++) { const aa = a - w + 0.04 + (2 * w - 0.08) * (k / 12); bb.side(best, aa - 0.015, aa + 0.015, y, y + 0.92, oOff + dep - 0.045, oOff + dep - 0.015, RC, M.metal); }
      for (const sg of [-1, 1]) {
        bb.side(best, a + sg * w - (sg > 0 ? 0.05 : 0), a + sg * w + (sg < 0 ? 0.05 : 0), y + 0.92, y + 0.97, oOff, oOff + dep, RC, M.metal);
        for (let k = 1; k < 5; k++) { const d = oOff + (dep * k) / 5; bb.side(best, a + sg * w - 0.02, a + sg * w + 0.02, y, y + 0.92, d - 0.015, d + 0.015, RC, M.metal); }
      }
      // planter on the balcony
      bb.side(best, a + 0.4, a + 0.85, y, y + 0.22, oOff + dep - 0.32, oOff + dep - 0.08, 0xb0603a, M.plain);
      bb.side(best, a + 0.43, a + 0.82, y + 0.22, y + 0.42, oOff + dep - 0.3, oOff + dep - 0.1, 0x4f7a2a, M.leaf);
    }
  }
  // tv antenna on some roofs
  if (h1(seed * 6.1) > 0.55) {
    const x = b.x, z = b.z, y = R.Y + 0.05, AC = 0x6f7275;
    U.box(x - 0.03, x + 0.03, y - 0.3, y + 1.9, z - 0.03, z + 0.03, AC, M.metal);
    for (let k = 0; k < 3; k++) {
      const yy = y + 1.2 + k * 0.28, hl = 0.7 - k * 0.17;
      if (b.w >= b.d) U.box(x - 0.015, x + 0.015, yy, yy + 0.03, z - hl, z + hl, AC, M.metal); else U.box(x - hl, x + hl, yy, yy + 0.03, z - 0.015, z + 0.015, AC, M.metal);
    }
    U.box(x - 0.4, x + 0.4, y + 1.84, y + 1.86, z - 0.012, z + 0.012, AC, M.metal);
  }
  void shutter;
}


/** angled LED floodlight on a short wall arm, aimed down-out */
function floodlight(bb: BB, s: Side, a: number, y: number) {
  const O = bb.oOff, FC = 0x2b2f32;
  pool(bb, s, a, 1.8, 3.2, 1.0);
  bb.side(s, a - 0.08, a + 0.08, y - 0.12, y + 0.12, O, O + 0.06, FC, M.metal);
  bb.side(s, a - 0.03, a + 0.03, y - 0.03, y + 0.03, O, O + 0.32, FC, M.metal);
  const p0 = sidePt(bb, s, a, O + 0.28), p1 = sidePt(bb, s, a, O + 0.5);
  const T = y > bb.cut ? bb.U : bb.P;
  T.beam(p0[0], y + 0.08, p0[2], p1[0], y - 0.12, p1[2], 0.42, FC, M.metal, 0.12);
  T.beam(p0[0], y + 0.02, p0[2], p1[0], y - 0.18, p1[2], 0.34, 0xfff2cf, M.lamp, 0.1);
}
function elecBox(bb: BB, s: Side, a: number, y: number, top: number) {
  const O = bb.oOff;
  bb.side(s, a - 0.32, a + 0.32, y, y + 0.8, O, O + 0.22, 0x9aa09c, M.metal);
  bb.side(s, a - 0.28, a + 0.28, y + 0.04, y + 0.76, O + 0.22, O + 0.23, 0x8a908c, M.metal);
  bb.side(s, a - 0.07, a + 0.07, y + 0.52, y + 0.64, O + 0.23, O + 0.235, C.yellow, M.paint); // hazard label
  bb.side(s, a + 0.12, a + 0.18, y + 0.8, top - 0.3, O, O + 0.06, 0x6e7173, M.metal); // conduit
}
function warehouseExtras(bb: BB, top: number, doorTop: number, long: Side[], rise: number) {
  const { b, f, oOff } = bb, military = b.region === 'military';
  const ds = b.door, dm = bb.mid(ds), dg = b.doorW / 2;
  if (!military) {
    // eave gutters on the long sides + downpipes
    const axis: 'x' | 'z' = b.w >= b.d ? 'x' : 'z', ov = 0.35;
    const gy = top - ov * 0.26 - 0.16, gOut = oOff + ov + 0.06, run = (axis === 'x' ? b.w : b.d) / 2 + oOff + ov;
    for (const sg of [-1, 1]) {
      const off = (axis === 'x' ? b.d : b.w) / 2 + gOut;
      if (axis === 'x') bb.U.box(b.x - run, b.x + run, gy - 0.16, gy, b.z + sg * off - 0.09, b.z + sg * off + 0.09, 0x6d7378, M.metal);
      else bb.U.box(b.x + sg * off - 0.09, b.x + sg * off + 0.09, gy - 0.16, gy, b.z - run, b.z + run, 0x6d7378, M.metal);
    }
    downpipe(bb, -1, -1, gy, gOut, axis === 'x', 0x6d7378);
    downpipe(bb, 1, 1, gy, gOut, axis === 'x', 0x6d7378);
    // rooftop: antenna mast + mushroom vents
    const ax = b.x - (axis === 'x' ? b.w * 0.36 : 0), az = b.z - (axis === 'z' ? b.d * 0.36 : 0);
    bb.U.box(ax - 0.04, ax + 0.04, top + rise - 0.2, top + rise + 3.2, az - 0.04, az + 0.04, 0x6f7275, M.metal);
    bb.U.cyl(ax, top + rise + 3.2, az, 0.06, 0.06, 0.12, 6, 0xff5a3a, M.lamp);
  }
  // floodlights over the door and at the long-wall corners
  for (const sg of [-1, 1]) floodlight(bb, ds, dm + sg * (dg + 0.7), Math.min(doorTop + 0.55, top - 0.5));
  for (const s of long) { const [a0, a1] = bb.range(s); for (const a of [a0 + 0.6, a1 - 0.6]) if (!(s === ds && Math.abs(a - dm) < dg + 1.4)) floodlight(bb, s, a, top - 0.75); }
  if (b.accessible) {
    // rubber dock bumpers + partially lowered roller curtain inside the opening (above head height)
    for (const sg of [-1, 1]) {
      const a = dm + sg * (dg + 0.47);
      bb.side(ds, a - 0.17, a + 0.17, f + 0.2, f + 0.82, oOff, oOff + 0.22, 0x1f2022, M.rubber);
      bb.side(ds, a - 0.12, a + 0.12, f + 0.86, f + 1.0, oOff, oOff + 0.12, C.yellow, M.paint);
    }
    bb.side(ds, dm - dg, dm + dg, doorTop - 0.55, doorTop, -0.03, 0.03, military ? 0x5d6a52 : 0x8d9296, M.planks);
    bb.side(ds, dm - dg, dm + dg, doorTop - 0.6, doorTop - 0.55, -0.04, 0.04, 0x3a3f43, M.metal);
  }
  // electrical box + conduit on a short wall, exit sign light over the personnel door
  const shorts: Side[] = long[0] === 'n' ? ['e', 'w'] : ['n', 's'];
  for (const s of shorts) if (s !== ds) { elecBox(bb, s, bb.mid(s) - 1.6, f + 1.0, top); bb.side(s, bb.mid(s) + 0.9, bb.mid(s) + 1.5, f + 2.42, f + 2.62, oOff, oOff + 0.08, 0x3fbf6a, M.lamp); }
  if (military) {
    // stencilled bay number next to the closed roller door
    for (const s of long) if (s !== ds) { const m = bb.mid(s); bb.side(s, m + 2.6, m + 3.6, f + 2.2, f + 3.2, oOff, oOff + 0.02, 0xd6d0b8, M.paint); bb.side(s, m + 2.85, m + 3.35, f + 2.4, f + 3.0, oOff + 0.02, oOff + 0.03, 0x3d4232, M.paint); }
  }
}
function barracksExtras(bb: BB, top: number, rise: number) {
  const { b, f, oOff } = bb;
  const ds = b.door, dm = bb.mid(ds), dg = b.doorW / 2;
  // caged bulkhead lamp under the porch + fire extinguisher cabinet
  bb.side(ds, dm - 0.16, dm + 0.16, f + 2.36, f + 2.56, oOff, oOff + 0.14, 0xfff0c8, M.lamp);
  bb.side(ds, dm - 0.19, dm + 0.19, f + 2.33, f + 2.36, oOff, oOff + 0.17, 0x2f3328, M.metal);
  bb.side(ds, dm - dg - 0.62, dm - dg - 0.3, f + 0.85, f + 1.45, oOff, oOff + 0.18, 0xc0392b, M.paint);
  bb.side(ds, dm - dg - 0.58, dm - dg - 0.34, f + 0.9, f + 1.4, oOff + 0.18, oOff + 0.19, 0xe8e2d0, M.glass);
  // floodlights high on the gable ends
  const axis: 'x' | 'z' = b.w >= b.d ? 'x' : 'z';
  const ends: Side[] = axis === 'x' ? ['e', 'w'] : ['n', 's'];
  for (const s of ends) floodlight(bb, s, bb.mid(s), top + rise * 0.55);
  // unit sign board on two posts beside the entrance
  const a = dm - dg - 2.6, d0 = oOff + 1.2;
  const r = sideRect(bb, ds, a - 0.85, a + 0.85, d0 - 0.1, d0 + 0.1);
  if (outsideFree(bb, r, 0.3)) {
    const P = bb.P, [x0, x1, z0, z1] = r, g = heightAt((x0 + x1) / 2, (z0 + z1) / 2), alongX = ds === 'n' || ds === 's';
    for (const t of [0.08, 0.92]) {
      const px = alongX ? x0 + (x1 - x0) * t : (x0 + x1) / 2, pz = alongX ? (z0 + z1) / 2 : z0 + (z1 - z0) * t;
      P.box(px - 0.05, px + 0.05, g - 0.1, g + 1.9, pz - 0.05, pz + 0.05, 0x4c533c, M.planks);
    }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hw = 0.8;
    if (alongX) { P.box(cx - hw, cx + hw, g + 1.0, g + 1.85, cz - 0.04, cz + 0.04, 0x3d4a32, M.paint); P.box(cx - hw + 0.08, cx + hw - 0.08, g + 1.62, g + 1.74, cz - 0.05, cz + 0.05, 0xe8e2c8, M.paint); P.box(cx - hw + 0.08, cx + 0.2, g + 1.3, g + 1.4, cz - 0.05, cz + 0.05, 0xe8e2c8, M.paint); P.box(cx - 0.25, cx + 0.25, g + 1.08, g + 1.2, cz - 0.05, cz + 0.05, 0xd9a13a, M.paint); }
    else { P.box(cx - 0.04, cx + 0.04, g + 1.0, g + 1.85, cz - hw, cz + hw, 0x3d4a32, M.paint); P.box(cx - 0.05, cx + 0.05, g + 1.62, g + 1.74, cz - hw + 0.08, cz + hw - 0.08, 0xe8e2c8, M.paint); P.box(cx - 0.05, cx + 0.05, g + 1.3, g + 1.4, cz - hw + 0.08, cz + 0.2, 0xe8e2c8, M.paint); P.box(cx - 0.05, cx + 0.05, g + 1.08, g + 1.2, cz - 0.25, cz + 0.25, 0xd9a13a, M.paint); }
  }
  elecBox(bb, ends[0], bb.mid(ends[0]) - 1.6, f + 0.9, f + 2.6);
}
function officeExtras(bb: BB, top: number) {
  const { b, f, P } = bb;
  // water tank on a steel stand
  const tx = bb.x1 - 1.6, tz = bb.z1 - 1.6;
  for (const [dx, dz] of [[-0.6, -0.6], [0.6, -0.6], [0.6, 0.6], [-0.6, 0.6]]) P.box(tx + dx - 0.06, tx + dx + 0.06, top, top + 1.3, tz + dz - 0.06, tz + dz + 0.06, 0x50575c, M.metal);
  P.box(tx - 0.8, tx + 0.8, top + 1.3, top + 1.4, tz - 0.8, tz + 0.8, 0x50575c, M.metal);
  P.cyl(tx, top + 1.4, tz, 0.95, 0.95, 1.7, 16, 0x8aa0a8, M.corrX);
  P.cyl(tx, top + 3.1, tz, 0.15, 1.0, 0.35, 16, 0x7d9098, M.metal);
  // satellite dish + antenna
  const dx = bb.x0 + 1.4, dz = bb.z1 - 1.3;
  P.box(dx - 0.05, dx + 0.05, top, top + 0.9, dz - 0.05, dz + 0.05, 0x6f7275, M.metal);
  const dish = new THREE.SphereGeometry(0.55, 14, 6, 0, Math.PI * 2, 0, Math.PI * 0.32);
  dish.rotateX(-1.1); dish.rotateY(0.9); dish.translate(dx, top + 1.05, dz); P.add(dish, null, 0xe9ecee, M.metal); dish.dispose();
  P.box(bb.x1 - 0.8 - 0.04, bb.x1 - 0.8 + 0.04, top, top + 4.2, bb.z0 + 1.0 - 0.04, bb.z0 + 1.0 + 0.04, 0x6f7275, M.metal);
  // wall lights on the door side + AC boxes on a side wall
  const ds = b.door, dm = bb.mid(ds);
  for (const sg of [-1, 1]) floodlight(bb, ds, dm + sg * 2.0, f + 2.8);
  const s2 = sideNeighbours(ds)[1], [a0, a1] = bb.range(s2);
  for (const a of [a0 + 2.0, a1 - 2.0]) { bb.side(s2, a - 0.4, a + 0.4, f + 3.3, f + 3.75, 0.0, 0.42, 0xc9cbc6, M.metal); bb.side(s2, a - 0.3, a + 0.2, f + 3.36, f + 3.7, 0.42, 0.43, 0x3a3d3f, M.metal); }
}

/** dark grime skirting band where walls meet the ground (skips the door gap) */
function skirting(bb: BB, col: number) {
  const { b, oOff } = bb;
  for (const s of SIDES) {
    const [a0, a1] = bb.range(s), m = bb.mid(s), g = Math.max(b.doorW, 1.2) / 2 + 0.05;
    const runs: [number, number][] = b.accessible && bb.hasDoor(s) ? [[a0 - oOff - 0.08, m - g], [m + g, a1 + oOff + 0.08]] : [[a0 - oOff - 0.08, a1 + oOff + 0.08]];
    for (const [p, q] of runs) bb.side(s, p, q, bb.gmin - 0.3, bb.f + 0.16, oOff + 0.06, oOff + 0.1, col, M.concrete);
  }
}
/** gable dormer on the slope facing the door (or a seeded side) of a gable roof */
function dormer(bb: BB, axis: 'x' | 'z', L: number, Wd: number, rs: number, ov: number, top: number, wallM: number, roofM: number) {
  const { b, U } = bb;
  const ds = b.door, across: Side[] = axis === 'x' ? ['n', 's'] : ['w', 'e'];
  const sg = across.includes(ds) ? (ds === 'n' || ds === 'w' ? -1 : 1) : (h1(b.id * 3.3) > 0.5 ? 1 : -1);
  const E = Wd / 2 + ov, yAt = (c: number) => top - ov * 0.42 + (rs + ov * 0.42) * (1 - Math.abs(c) / E);
  const cf = sg * (Wd / 2 - 0.3), cb = sg * 0.4, y0 = yAt(cf) - 0.05, yT = y0 + 1.3;
  if (yT + 0.6 > top + rs - 0.15 || L < 5) return;
  const al0 = -0.8, al1 = 0.8, W = (al: number, c: number, y: number): [number, number, number] => (axis === 'x' ? [b.x + al, y, b.z + c] : [b.x + c, y, b.z + al]);
  const bx = (a0: number, a1: number, c0: number, c1: number, ya: number, yb: number, col: number, mat: number) => {
    const p = W(a0, c0, 0), q = W(a1, c1, 0);
    U.box(Math.min(p[0], q[0]), Math.max(p[0], q[0]), ya, yb, Math.min(p[2], q[2]), Math.max(p[2], q[2]), col, mat);
  };
  bx(al0, al1, Math.min(cf, cb), Math.max(cf, cb), y0, yT, b.color, wallM);
  // window with deep frame + sill
  bx(-0.42, 0.42, cf, cf + sg * 0.03, y0 + 0.25, yT - 0.15, C.glass, M.glass);
  for (const a of [-0.5, 0.42]) bx(a, a + 0.08, cf, cf + sg * 0.12, y0 + 0.2, yT - 0.1, C.trim, M.plain);
  bx(-0.5, 0.5, cf, cf + sg * 0.12, yT - 0.18, yT - 0.1, C.trim, M.plain);
  bx(-0.55, 0.55, cf, cf + sg * 0.2, y0 + 0.12, y0 + 0.24, C.stone, M.stone);
  bx(-0.025, 0.025, cf, cf + sg * 0.06, y0 + 0.25, yT - 0.15, C.trim, M.plain);
  // little gable roof running across the main slope
  const a2: 'x' | 'z' = axis === 'x' ? 'z' : 'x';
  const cm = (cf + cb) / 2 + sg * 0.15, len = Math.abs(cf - cb) + 0.3;
  const [cx, , cz] = W(0, cm, 0);
  profileRoof(U, cx, cz, a2, len, [[-1.05, yT - 0.12], [0, yT + 0.62], [1.05, yT - 0.12]], b.roofColor, roofM, 0.16, 0x3e2c1e);
  const fr = W(0, cf, 0), alF = a2 === 'z' ? fr[2] - cz : fr[0] - cx;
  gableEnd(U, cx, cz, a2, alF, [[-0.8, yT], [0, yT + 0.55], [0.8, yT]], -sg * 0.5, b.color, wallM);
  // side cheeks down to the roof
  for (const a of [al0, al1]) bx(a - 0.02, a + 0.02, Math.min(cf, cb), Math.max(cf, cb), y0, yT, b.color, wallM);
}
function interiorBack(bb: BB): Side { return ({ n: 's', s: 'n', e: 'w', w: 'e' } as Record<Side, Side>)[bb.b.door]; }
function sideNeighbours(s: Side): Side[] { return s === 'n' || s === 's' ? ['e', 'w'] : ['n', 's']; }

// ------------------------------------------------------------------ interiors (decor only, no colliders)
type Rect = [number, number, number, number];
/** Interior layout helper: pieces hug the walls, stay >= 2.5 m from the door gap, never overlap each
 *  other and keep clear of indoor loot spots / crates (so loot stays visible and the room centre open). */
class Room {
  rects: Rect[] = [];
  door: [number, number][] = [];
  loot: { x: number; z: number; r: number }[] = [];
  I: number;
  constructor(public bb: BB) {
    const b = bb.b, m = bb.mid(b.door), g = b.doorW / 2;
    this.I = -bb.t / 2;
    for (let k = 0; k <= 4; k++) { const p = sidePt(bb, b.door, m - g + (2 * g * k) / 4, 0); this.door.push([p[0], p[2]]); }
    for (const l of MAP.lootSpots) if (l.indoor && Math.abs(l.pos.x - b.x) < b.w / 2 && Math.abs(l.pos.z - b.z) < b.d / 2) this.loot.push({ x: l.pos.x, z: l.pos.z, r: 0.45 });
    for (const c of MAP.crates) if (Math.abs(c.pos.x - b.x) < b.w / 2 && Math.abs(c.pos.z - b.z) < b.d / 2) this.loot.push({ x: c.pos.x, z: c.pos.z, r: 0.85 });
  }
  /** rect for along [a0,a1] on side s, from the inner wall face d0..d1 metres into the room */
  rect(s: Side, a0: number, a1: number, d0: number, d1: number): Rect { return sideRect(this.bb, s, a0, a1, this.I - d1, this.I - d0); }
  ok(r: Rect, pad = 0.12): boolean {
    const [x0, x1, z0, z1] = r, bb = this.bb, inset = bb.t / 2 - 0.02;
    if (x0 < bb.x0 + inset || x1 > bb.x1 - inset || z0 < bb.z0 + inset || z1 > bb.z1 - inset) return false;
    const dr = (x: number, z: number) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
    if (this.door.some(([x, z]) => dr(x, z) < 2.5)) return false;
    if (this.loot.some((l) => dr(l.x, l.z) < l.r)) return false;
    return !this.rects.some((q) => x1 > q[0] - pad && x0 < q[1] + pad && z1 > q[2] - pad && z0 < q[3] + pad);
  }
  reserve(s: Side, a0: number, a1: number, depth: number) { this.rects.push(this.rect(s, a0, a1, 0, depth)); }
  /** find a free slot of length len along side s (corners first); returns the start or null */
  find(s: Side, len: number, depth: number, from: 'any' | 'lo' | 'hi' = 'any'): number | null {
    const [r0, r1] = this.bb.range(s), lo = r0 + this.bb.t / 2 + 0.05, hi = r1 - this.bb.t / 2 - 0.05 - len;
    const c: number[] = [];
    for (let k = 0; lo + k * 0.25 <= hi + 1e-6; k++) { if (from !== 'hi') c.push(lo + k * 0.25); if (from !== 'lo') c.push(hi - k * 0.25); }
    if (from === 'any') c.sort((p, q) => Math.min(p - lo, hi - p) - Math.min(q - lo, hi - q));
    for (const a of c) { const r = this.rect(s, a, a + len, 0, depth); if (this.ok(r)) { this.rects.push(r); return a; } }
    return null;
  }
  /** furniture box in wall-relative coords (drawn whole into the static part, not split by the cut) */
  box(s: Side, a0: number, a1: number, y0: number, y1: number, d0: number, d1: number, col: number, mat: number) {
    const [x0, x1, z0, z1] = this.rect(s, a0, a1, d0, d1);
    this.bb.P.box(x0, x1, this.bb.f + y0, this.bb.f + y1, z0, z1, col, mat);
  }
  /** first side in the list with room for the piece; draws it with fn(side, start) */
  put(sides: Side[], len: number, depth: number, fn: (s: Side, a: number) => void): boolean {
    for (const s of sides) { const a = this.find(s, len, depth); if (a !== null) { fn(s, a); return true; } }
    return false;
  }
}
const WOODS = [0x8a6440, 0x6e4c2e, 0xa07a4e, 0x5e4129];
function fTable(R: Room, s: Side, a: number, len: number, dep: number, h: number, top: number, leg: number, d0 = 0) {
  R.box(s, a, a + len, h - 0.06, h, d0 + 0.02, d0 + dep, top, M.planks);
  for (const la of [a + 0.06, a + len - 0.12]) for (const ld of [d0 + 0.06, d0 + dep - 0.12]) R.box(s, la, la + 0.06, 0, h - 0.06, ld, ld + 0.06, leg, M.plain);
}
function fChair(R: Room, s: Side, a: number, d: number, col: number, backAt: 'lo' | 'hi' | 'near' | 'far') {
  R.box(s, a, a + 0.42, 0.42, 0.47, d, d + 0.42, col, M.planks);
  for (const la of [a + 0.02, a + 0.36]) for (const ld of [d + 0.02, d + 0.36]) R.box(s, la, la + 0.04, 0, 0.42, ld, ld + 0.04, col, M.plain);
  if (backAt === 'near' || backAt === 'far') { const bd = backAt === 'near' ? d : d + 0.38; R.box(s, a + 0.02, a + 0.4, 0.47, 0.95, bd, bd + 0.04, col, M.planks); return; }
  const ba = backAt === 'lo' ? a : a + 0.38;
  R.box(s, ba, ba + 0.04, 0.47, 0.95, d + 0.02, d + 0.4, col, M.planks);
}
function fCrates(R: Room, s: Side, a: number, seed: number) {
  R.box(s, a, a + 0.7, 0, 0.7, 0.02, 0.7, 0x9a7448, M.vplanks);
  R.box(s, a - 0.01, a + 0.71, 0.3, 0.38, 0.01, 0.71, 0x6e5232, M.planks);
  if (h1(seed) > 0.3) R.box(s, a + 0.08, a + 0.62, 0.7, 1.12, 0.1, 0.62, 0x8a6440, M.vplanks);
}
function fBarrel(R: Room, s: Side, a: number, d: number, col: number) {
  const [x0, x1, z0, z1] = R.rect(s, a, a + 0.6, d, d + 0.6);
  const x = (x0 + x1) / 2, z = (z0 + z1) / 2, P = R.bb.P, f = R.bb.f;
  P.cyl(x, f, z, 0.27, 0.27, 0.9, 12, col, M.metal);
  for (const y of [0.15, 0.72]) P.cyl(x, f + y, z, 0.285, 0.285, 0.05, 12, 0x3a3f43, M.metal);
}
function houseInterior(bb: BB) {
  const { b } = bb;
  bb.floor(0x9a6f45, M.planks);
  const R = new Room(bb), back = interiorBack(bb), sides = sideNeighbours(back);
  const sw = sides[b.id % 2], other = sides[(b.id + 1) % 2], seed = b.id * 7.7;
  const all: Side[] = [back, sw, other, b.door];
  { // decor partition wall out from the back wall (no collider), kept off the door path and loot
    const roomD = (back === 'n' || back === 's' ? b.d : b.w) - bb.t, dep = roomD * 0.42, [r0, r1] = bb.range(back);
    for (const u of [0.38, 0.62, 0.3, 0.7]) {
      const a = r0 + (r1 - r0) * u, r = R.rect(back, a - 0.07, a + 0.07, 0, dep);
      if (!R.ok(r, 0.9)) continue;
      R.rects.push(R.rect(back, a - 0.55, a + 0.55, 0, dep + 0.3));
      bb.side(back, a - 0.07, a + 0.07, bb.f, bb.vtop || bb.f + b.h, R.I - dep, R.I, b.color, M.plasterW);
      bb.side(back, a - 0.09, a + 0.09, bb.f, bb.f + 0.12, R.I - dep - 0.02, R.I, 0x6b4a2a, M.planks); // skirting
      break;
    }
  }
  // bookshelf / dresser unit
  R.put([back, other], 1.8, 0.45, (s, a) => {
    R.box(s, a, a + 1.8, 0, 1.9, 0, 0.45, C.woodDark, M.planks);
    for (let k = 0; k < 4; k++) {
      const y = 0.35 + k * 0.42;
      R.box(s, a + 0.05, a + 1.75, y, y + 0.04, 0.0, 0.47, C.wood, M.planks);
      for (let j = 0; j < 4; j++) { const c = [0x8a3b2c, 0x3d5d7a, 0xc9a86a, 0x55704a][(k + j) % 4], xa = a + 0.15 + j * 0.37; R.box(s, xa, xa + 0.22, y + 0.04, y + 0.2 + h1(k * 4 + j + b.id) * 0.12, 0.1, 0.38, c, M.plain); }
    }
  });
  // bed with headboard, blanket, pillow + nightstand
  R.put([back, sw, other], 2.55, 1.0, (s, a) => {
    const blanket = [0x9c3f30, 0x3d6a8e, 0x6f7f52, 0xc8a24a][b.id % 4];
    R.box(s, a, a + 2.0, 0, 0.32, 0.02, 1.0, C.woodDark, M.planks);
    R.box(s, a + 0.04, a + 1.96, 0.32, 0.5, 0.05, 0.97, 0xeeeae0, M.cloth);
    R.box(s, a + 0.55, a + 1.97, 0.5, 0.54, 0.04, 0.98, blanket, M.cloth);
    R.box(s, a + 0.55, a + 1.97, 0.18, 0.54, 0.98, 1.0, blanket, M.cloth);
    R.box(s, a + 0.1, a + 0.45, 0.5, 0.62, 0.15, 0.85, 0xf6f3ec, M.cloth);
    R.box(s, a - 0.02, a + 0.06, 0, 0.95, 0.02, 1.0, C.woodDark, M.planks);
    R.box(s, a + 2.1, a + 2.55, 0, 0.55, 0.02, 0.45, C.wood, M.planks);
    R.box(s, a + 2.25, a + 2.4, 0.55, 0.62, 0.15, 0.3, 0x2f3336, M.metal);
    R.box(s, a + 2.22, a + 2.43, 0.62, 0.8, 0.12, 0.33, 0xf2d79a, M.lamp);
  });
  // kitchen run (counter, stove, upper cabinets) ...
  R.put([other, sw, back], 2.0, 0.62, (s, a) => {
    R.box(s, a, a + 2.0, 0, 0.88, 0, 0.6, 0xe8e2d4, M.paint);
    R.box(s, a - 0.02, a + 2.02, 0.88, 0.93, 0, 0.62, 0x8c8172, M.stone);
    for (let k = 0; k < 3; k++) R.box(s, a + 0.08 + k * 0.64, a + 0.6 + k * 0.64, 0.1, 0.8, 0.6, 0.61, 0xd8d0be, M.paint);
    R.box(s, a + 1.3, a + 1.9, 0.93, 0.95, 0.08, 0.52, 0x2a2b2d, M.metal);
    R.box(s, a + 0.2, a + 0.7, 0.9, 0.94, 0.12, 0.48, 0x9aa0a4, M.metal);
    R.box(s, a + 0.1, a + 1.2, 1.45, 2.05, 0, 0.35, 0xe8e2d4, M.paint);
  });
  // ... dining zone: freestanding table with four chairs
  R.put([other, sw, back], 1.9, 2.3, (s, a) => {
    fTable(R, s, a + 0.25, 1.4, 0.85, 0.76, C.wood, C.woodDark, 0.72);
    for (const ca of [a + 0.4, a + 1.1]) { fChair(R, s, ca, 0.22, C.wood, 'near'); fChair(R, s, ca, 1.65, C.wood, 'far'); }
    R.box(s, a + 0.75, a + 0.87, 0.76, 0.98, 1.05, 1.17, 0xd9d2c0, M.plain);
    R.box(s, a + 1.1, a + 1.35, 0.76, 0.8, 1.0, 1.25, 0xc8a24a, M.metal);
  });
  // living zone: rug, sofa against the wall, coffee table, armchair
  R.put([sw, other, back], 3.0, 2.3, (s, a) => {
    const c = [0x6f7f52, 0x3d5d7a, 0x9c5a3a, 0x7a6a8e][b.id % 4], c2 = new THREE.Color(c).multiplyScalar(1.2).getHex();
    R.box(s, a - 0.05, a + 2.75, 0.045, 0.06, 0.35, 2.25, 0x8e3a2e, M.cloth);
    R.box(s, a + 0.15, a + 2.55, 0.06, 0.066, 0.55, 2.05, 0xc6964a, M.cloth);
    R.box(s, a + 0.1, a + 2.1, 0.0, 0.42, 0.02, 0.85, c, M.cloth);
    R.box(s, a + 0.1, a + 2.1, 0.42, 0.85, 0.02, 0.24, c, M.cloth);
    for (const e of [a + 0.1, a + 1.92]) R.box(s, e, e + 0.18, 0.42, 0.62, 0.02, 0.85, c, M.cloth);
    R.box(s, a + 0.35, a + 1.05, 0.42, 0.52, 0.26, 0.75, c2, M.cloth);
    R.box(s, a + 1.15, a + 1.85, 0.42, 0.52, 0.26, 0.75, c2, M.cloth);
    fTable(R, s, a + 0.6, 1.0, 0.55, 0.42, C.woodDark, C.woodDark, 1.15); // coffee table
    R.box(s, a + 2.25, a + 2.95, 0, 0.42, 1.05, 1.75, c2, M.cloth); // armchair
    R.box(s, a + 2.25, a + 2.95, 0.42, 0.85, 1.05, 1.2, c2, M.cloth);
    R.box(s, a + 2.25, a + 2.4, 0.42, 0.6, 1.2, 1.75, c2, M.cloth);
    R.box(s, a + 2.8, a + 2.95, 0.42, 0.6, 1.2, 1.75, c2, M.cloth);
  });
  R.put([other, sw, back], 1.1, 0.6, (s, a) => {
    R.box(s, a, a + 1.1, 0, 1.95, 0, 0.58, C.woodDark, M.vplanks);
    R.box(s, a + 0.53, a + 0.57, 0.1, 1.85, 0.58, 0.6, 0x3a2a1a, M.plain);
    R.box(s, a + 0.44, a + 0.5, 1.0, 1.1, 0.6, 0.64, 0xc8a24a, M.metal);
  });
  R.put(all, 0.75, 0.72, (s, a) => fCrates(R, s, a, seed));
  R.put(all, 0.6, 0.62, (s, a) => { const [x0, x1, z0, z1] = R.rect(s, a, a + 0.6, 0.05, 0.6); potPlant(bb.P, (x0 + x1) / 2, (z0 + z1) / 2, seed + 9); });
  // picture frames
  const rx = (bb.x0 + bb.x1) / 2, rz = (bb.z0 + bb.z1) / 2;
  for (const s of [other, back]) {
    const [o0, o1] = bb.range(s), m = (o0 + o1) / 2 + (s === back ? 0.9 : 0);
    if (bb.slots(s, 2.7, 1.3).some((w) => Math.abs(w - m) < 1.0)) continue;
    R.box(s, m - 0.4, m + 0.4, 1.5, 2.1, 0, 0.04, 0x6b4a2a, M.plain);
    R.box(s, m - 0.32, m + 0.32, 1.57, 2.03, 0.04, 0.05, s === back ? 0xc98a5a : 0x7f9fb0, M.plain);
  }
  // ceiling beams (upper / fade group)
  const top = Math.min(bb.vtop || bb.f + b.h, bb.f + b.h * 1.4);
  const along: 'x' | 'z' = b.w >= b.d ? 'z' : 'x';
  const n = Math.floor((along === 'z' ? b.w : b.d) / 1.6);
  for (let i = 1; i < n; i++) {
    if (along === 'z') { const x = bb.x0 + (b.w * i) / n; bb.U.box(x - 0.1, x + 0.1, top - 0.35, top - 0.1, bb.z0, bb.z1, C.woodDark, M.planks); }
    else { const z = bb.z0 + (b.d * i) / n; bb.U.box(bb.x0, bb.x1, top - 0.35, top - 0.1, z - 0.1, z + 0.1, C.woodDark, M.planks); }
  }
  bb.U.box(bb.x0, bb.x1, top - 0.1, top, bb.z0, bb.z1, 0xd9cdb4, M.planks);
  bb.U.box(rx - 0.015, rx + 0.015, top - 0.9, top - 0.1, rz - 0.015, rz + 0.015, 0x2a2b2d, M.metal);
  bb.U.cyl(rx, top - 1.12, rz, 0.08, 0.3, 0.22, 10, 0x3d5d4a, M.metal);
  bb.U.cyl(rx, top - 1.13, rz, 0.24, 0.24, 0.02, 10, C.lamp, M.lamp);
  LIGHT_POOLS.push([rx, heightAt(rx, rz) + 0.07, rz, 2.4, 0.7]);
}

function warehouse(bb: BB) {
  const { b, f, oOff } = bb;
  const military = b.region === 'military';
  const top = f + b.h;
  skirting(bb, 0x3c3e3f);
  bb.walls(b.color, M.corr, top);
  // concrete base band
  for (const s of SIDES) { const [a0, a1] = bb.range(s); bb.side(s, a0 - oOff - 0.08, a1 + oOff + 0.08, bb.gmin - 0.3, f + 0.9, oOff - 0.01, oOff + 0.08, C.concrete, M.concrete); }
  // steel columns
  for (const s of SIDES) {
    const [a0, a1] = bb.range(s);
    const n = Math.max(1, Math.round((a1 - a0) / 4.5));
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      if (bb.hasDoor(s) && Math.abs(a - bb.mid(s)) < b.doorW / 2 + 0.3) continue;
      bb.side(s, a - 0.14, a + 0.14, f + 0.9, top, oOff, oOff + 0.1, C.steel, M.metal);
    }
    bb.side(s, a0 - oOff - 0.1, a1 + oOff + 0.1, top - 0.3, top, oOff, oOff + 0.1, C.steel, M.metal);
  }
  // high strip windows on long walls
  const long: Side[] = b.w >= b.d ? ['n', 's'] : ['e', 'w'];
  for (const s of long) for (const a of bb.slots(s, 3.2, 2.0, 0.6)) bb.window(s, a, top - 1.5, top - 0.6, 1.8, { frame: C.steel, mull: true, inner: true });
  // door: roller door rolled up, hazard posts, drum
  const ds = b.door, dm = bb.mid(ds), dg = b.doorW / 2;
  const doorTop = f + Math.min(b.h - 1.2, 4.4);
  bb.doorHeader(doorTop, top, b.color, M.corr);
  if (b.accessible) {
    bb.side(ds, dm - dg - 0.25, dm - dg, f, doorTop + 0.2, oOff - 0.02, oOff + 0.16, C.yellow, M.paint);
    bb.side(ds, dm + dg, dm + dg + 0.25, f, doorTop + 0.2, oOff - 0.02, oOff + 0.16, C.yellow, M.paint);
    bb.side(ds, dm - dg - 0.1, dm + dg + 0.1, doorTop, doorTop + 0.55, oOff, oOff + 0.5, 0x7c8186, M.metal);
    // stripes on the posts
    for (let y = f + 0.2; y < doorTop; y += 0.6) for (const sgn of [-1, 1]) {
      const pa = sgn < 0 ? dm - dg - 0.26 : dm + dg - 0.01;
      bb.side(ds, pa, pa + 0.27, y, y + 0.22, oOff + 0.16, oOff + 0.17, C.black, M.paint);
    }
    bb.floor(0x9d9a92, M.concrete);
    warehouseInterior(bb);
  }
  // closed roller doors on the other long side(s)
  for (const s of long) {
    if (s === ds) continue;
    const m = bb.mid(s), g = Math.min(2.2, (bb.range(s)[1] - bb.range(s)[0]) * 0.18);
    bb.side(s, m - g, m + g, f + 0.05, f + 3.6, oOff, oOff + 0.06, military ? 0x5d6a52 : 0x8d9296, M.planks);
    bb.side(s, m - g - 0.12, m + g + 0.12, f + 3.6, f + 3.85, oOff, oOff + 0.3, 0x6c7176, M.metal);
  }
  // personnel door on a short side
  const shorts: Side[] = long[0] === 'n' ? ['e', 'w'] : ['n', 's'];
  for (const s of shorts) if (s !== ds) {
    const m = bb.mid(s) + 1.2;
    bb.side(s, m - 0.5, m + 0.5, f, f + 2.15, oOff, oOff + 0.05, 0x4e5a63, M.metal);
    bb.side(s, m - 0.7, m + 0.7, f + 2.25, f + 2.35, oOff, oOff + 0.6, C.steel, M.metal);
    bb.side(s, m + 0.7, m + 0.95, f + 2.0, f + 2.25, oOff, oOff + 0.2, C.lamp, M.lamp);
  }
  // roof
  const axis: 'x' | 'z' = b.w >= b.d ? 'x' : 'z';
  const L = (axis === 'x' ? b.w : b.d) + oOff * 2;
  const Wd = (axis === 'x' ? b.d : b.w) + oOff * 2;
  const ov = 0.35;
  let prof: [number, number][];
  let endProf: [number, number][];
  if (military) {
    const rise = Wd * 0.28;
    prof = []; endProf = [];
    for (let i = 0; i <= 14; i++) { const th = Math.PI - (Math.PI * i) / 14; prof.push([Math.cos(th) * (Wd / 2 + ov), top - 0.15 + Math.sin(th) * (rise + 0.1)]); endProf.push([Math.cos(th) * Wd / 2, top + Math.sin(th) * rise]); }
    profileRoof(bb.U, b.x, b.z, axis, L + ov * 2, prof, b.roofColor, M.paint, 0.12, 0x4a4f45);
    // hangar silhouette: raised arch ribs every ~2.2 m + big end-frame arches + roof vents on the crown
    const ribC = new THREE.Color(b.roofColor).multiplyScalar(0.72).getHex();
    const nR = Math.max(2, Math.round((L + ov * 2) / 0.75));
    for (let i = 0; i <= nR; i++) {
      const al = -(L + ov * 2) / 2 + ((L + ov * 2) * i) / nR;
      const big = i === 0 || i === nR, mid = i % 4 === 0;
      for (let k = 0; k < prof.length - 1; k++) {
        const [c0, y0] = prof[k], [c1, y1] = prof[k + 1], s0 = big ? 1.03 : 1.012;
        const A = axis === 'x' ? [b.x + al, top - 0.15 + (y0 - top + 0.15) * s0 + 0.04, b.z + c0 * s0] : [b.x + c0 * s0, top - 0.15 + (y0 - top + 0.15) * s0 + 0.04, b.z + al];
        const B2 = axis === 'x' ? [b.x + al, top - 0.15 + (y1 - top + 0.15) * s0 + 0.04, b.z + c1 * s0] : [b.x + c1 * s0, top - 0.15 + (y1 - top + 0.15) * s0 + 0.04, b.z + al];
        bb.U.beam(A[0], A[1], A[2], B2[0], B2[1], B2[2], big ? 0.34 : mid ? 0.16 : 0.07, big ? 0x4a4f45 : ribC, M.paint, big ? 0.3 : mid ? 0.1 : 0.05);
      }
    }
    for (let i = 1; i < 4; i++) { const al = -L / 2 + (L * i) / 4; const vx = axis === 'x' ? b.x + al : b.x, vz = axis === 'x' ? b.z : b.z + al; bb.U.cyl(vx, top + rise - 0.1, vz, 0.32, 0.42, 0.55, 10, 0x8d9296, M.metal); bb.U.cyl(vx, top + rise + 0.45, vz, 0.4, 0.35, 0.18, 10, 0x6d7378, M.metal); }
  } else {
    const rise = Wd * 0.1;
    prof = [[-(Wd / 2 + ov), top - ov * 0.26], [0, top + rise], [Wd / 2 + ov, top - ov * 0.26]];
    endProf = [[-Wd / 2, top], [0, top + rise - 0.05], [Wd / 2, top]];
    profileRoof(bb.U, b.x, b.z, axis, L + ov * 2, prof, b.roofColor, M.corr, 0.12, 0x4f5459);
    // ridge vent + skylight strips
    const vx = axis === 'x' ? [b.x - L * 0.3, b.x + L * 0.3] : [b.x - 0.4, b.x + 0.4];
    const vz = axis === 'x' ? [b.z - 0.4, b.z + 0.4] : [b.z - L * 0.3, b.z + L * 0.3];
    bb.U.box(vx[0], vx[1], top + rise - 0.05, top + rise + 0.35, vz[0], vz[1], 0x6d7378, M.corr);
    // skylight strips on both slopes, turbine vents along the ridge, AC units
    const half = Wd / 2;
    const roofY = (c: number) => top + rise * (1 - Math.abs(c) / half) + 0.06;
    const WP = (al: number, c: number): [number, number, number] => axis === 'x' ? [b.x + al, roofY(c), b.z + c] : [b.x + c, roofY(c), b.z + al];
    const nS = Math.max(2, Math.floor(L / 3.4));
    for (let i = 0; i < nS; i++) {
      const al0 = -L / 2 + 1.2 + ((L - 2.4) * i) / nS, al1 = al0 + Math.min(1.8, (L - 2.4) / nS - 0.6);
      for (const sg of [-1, 1]) {
        const c0 = sg * half * 0.28, c1 = sg * half * 0.7;
        const q = [WP(al0, c0), WP(al1, c0), WP(al1, c1), WP(al0, c1)];
        bb.U.quad(q[0], q[1], q[2], q[3], 0x9fc4d0, M.glass); bb.U.quad(q[0], q[3], q[2], q[1], 0x9fc4d0, M.glass);
        // frame
        const f0 = WP(al0 - 0.08, c0), f1 = WP(al1 + 0.08, c0), f2 = WP(al0 - 0.08, c1), f3 = WP(al1 + 0.08, c1);
        bb.U.beam(f0[0], f0[1] + 0.03, f0[2], f1[0], f1[1] + 0.03, f1[2], 0.1, 0x6d7378, M.metal); bb.U.beam(f2[0], f2[1] + 0.03, f2[2], f3[0], f3[1] + 0.03, f3[2], 0.1, 0x6d7378, M.metal);
      }
    }
    for (let i = 0; i < 4; i++) {
      const al = -L / 2 + (L * (i + 0.5)) / 4 + 0.8;
      const [x, y, z] = WP(al, 0);
      bb.U.cyl(x, y - 0.05, z, 0.22, 0.22, 0.5, 10, 0x8d9296, M.metal);
      bb.U.cyl(x, y + 0.45, z, 0.38, 0.28, 0.42, 12, 0xb7bcbf, M.corr);
      bb.U.cyl(x, y + 0.87, z, 0.06, 0.32, 0.1, 12, 0x8d9296, M.metal);
    }
    for (const sg of [-1, 1]) { const [x, y, z] = WP(L * 0.32 * sg, half * 0.82 * sg); bb.U.box(x - 0.7, x + 0.7, y - 0.25, y + 0.75, z - 0.55, z + 0.55, 0xa9aeb1, M.metal); bb.U.cyl(x, y + 0.75, z, 0.4, 0.4, 0.06, 12, 0x3a3f43, M.metal); }
    if (b.region === 'industrial' && b.w >= 20) {
      // landmark brick chimney rising from the roof (red / white bands, service platform, ladder)
      const [cx, cy, cz] = WP(-L / 2 + 2.2, -half * 0.55);
      const H = 20;
      for (let i = 0; i < 8; i++) P_cyl(bb.U, cx, cy - 0.4 + (H / 8) * i, cz, 1.05 - i * 0.05, 1.1 - i * 0.05, H / 8, i % 2 ? 0xf2efe6 : 0xb03a2e, M.brick);
      bb.U.cyl(cx, cy - 0.4 + H, cz, 0.75, 0.75, 0.5, 18, 0x2f2f30, M.metal);
      bb.U.cyl(cx, cy + H * 0.62, cz, 1.35, 1.35, 0.1, 18, 0x5b6166, M.metal);
      const tr = new THREE.TorusGeometry(1.3, 0.04, 4, 20); tr.rotateX(Math.PI / 2); tr.translate(cx, cy + H * 0.62 + 0.9, cz); bb.U.add(tr, null, 0x5b6166, M.metal); tr.dispose();
      for (let y = cy; y < cy + H - 0.5; y += 0.4) bb.U.box(cx - 0.25, cx + 0.25, y, y + 0.04, cz + 1.12 - 0.05 * (y - cy) / (H / 8) - 0.02, cz + 1.18 - 0.05 * (y - cy) / (H / 8), 0x5b6166, M.metal);
    }
  }
  for (const sgn of [-1, 1]) gableEnd(bb.U, b.x, b.z, axis, sgn * (L / 2 - 0.01), endProf, sgn * 0.5, b.color, M.corr);
  // roof-top equipment
  bb.U.box(b.x - 0.6 + b.w * 0.2, b.x + 0.6 + b.w * 0.2, top + 0.2, top + 1.2, b.z - 0.5, b.z + 0.5, 0x9aa0a4, M.metal);
  warehouseExtras(bb, top, doorTop, long, military ? 0 : Wd * 0.1);
  // signage band on the door side
  if (!military) bb.side(ds, dm - dg, dm + dg, doorTop + 0.7, doorTop + 1.3, oOff, oOff + 0.05, b.id % 2 ? 0x2e6fa8 : 0xb03a2e, M.paint);
  else bb.side(ds, dm - 0.8, dm + 0.8, doorTop + 0.6, doorTop + 1.3, oOff, oOff + 0.04, 0xd6d0b8, M.paint);
}

function P_cyl(P: Parts, x: number, y0: number, z: number, rT: number, rB: number, h: number, col: number, mat: number) { P.cyl(x, y0, z, rT, rB, h, 18, col, mat); }

function warehouseInterior(bb: BB) {
  const { b, f } = bb;
  const I = -bb.t / 2;
  const back = interiorBack(bb);
  const [a0, a1] = bb.range(back);
  // pallet racking against the back wall
  const len = a1 - a0 - 1.6, bays = Math.max(1, Math.floor(len / 2.6));
  for (let i = 0; i <= bays; i++) {
    const a = a0 + 0.8 + (len * i) / bays;
    bb.side(back, a - 0.05, a + 0.05, f, f + 3.4, I - 0.7, I - 0.6, 0x2f62a0, M.metal);
    bb.side(back, a - 0.05, a + 0.05, f, f + 3.4, I - 0.1, I - 0.02, 0x2f62a0, M.metal);
  }
  for (const y of [f + 0.15, f + 1.5, f + 2.85]) {
    bb.side(back, a0 + 0.8, a0 + 0.8 + len, y, y + 0.1, I - 0.7, I - 0.62, C.yellow, M.metal);
    bb.side(back, a0 + 0.8, a0 + 0.8 + len, y, y + 0.1, I - 0.1, I - 0.02, C.yellow, M.metal);
    for (let i = 0; i < bays; i++) {
      const a = a0 + 0.8 + (len * (i + 0.5)) / bays;
      if (h1(b.id * 9 + i + y) < 0.2) continue;
      bb.side(back, a - 0.9, a + 0.9, y + 0.1, y + 0.22, I - 0.68, I - 0.04, 0xa07a4a, M.planks);
      bb.side(back, a - 0.8, a + 0.8, y + 0.22, y + 0.22 + 0.5 + h1(i + y) * 0.5, I - 0.66, I - 0.06, [0xb89a6a, 0x8a6b45, 0x6d7f8a][(i + Math.round(y)) % 3], M.plain);
    }
  }
  // pallet stacks + drums along a side wall
  const sw = sideNeighbours(back)[b.id % 2];
  const [c0, c1] = bb.range(sw);
  for (let i = 0; i < 2; i++) {
    const a = c0 + 1.2 + i * 1.5;
    if (a > c1 - 1.2) break;
    for (let k = 0; k < 4 + i; k++) bb.side(sw, a - 0.6, a + 0.6, f + k * 0.16, f + k * 0.16 + 0.13, I - 0.7, I - 0.05, 0xa98258, M.planks);
  }
  const da = c1 - 1.0;
  for (let k = 0; k < 2; k++) bb.P.cyl(...sidePt(bb, sw, da - k * 0.75, I - 0.38), 0.3, 0.3, 0.95, 12, k ? 0x2e6fa8 : 0xb03a2e, M.metal);
  {
    const R = new Room(bb), other = sideNeighbours(back)[(b.id + 1) % 2];
    R.reserve(back, a0 + 0.7, a0 + 0.9 + len, 0.72);
    R.reserve(sw, c0 + 0.55, Math.min(c1 - 0.5, c0 + 3.4), 0.72);
    R.reserve(sw, c1 - 2.1, c1 - 0.65, 0.65);
    const mil = b.region === 'military';
    // workbench with vise + pegboard of tools
    R.put([other, sw], 2.4, 0.85, (s, a) => {
      fTable(R, s, a, 2.4, 0.8, 0.9, 0x8a6440, 0x3a3f43);
      R.box(s, a + 0.05, a + 2.35, 0.18, 0.22, 0.08, 0.72, 0x6e5232, M.planks); // lower shelf
      R.box(s, a + 0.2, a + 0.45, 0.9, 1.08, 0.5, 0.75, 0x2e6fa8, M.metal); // vise
      R.box(s, a + 1.4, a + 1.9, 0.9, 1.05, 0.25, 0.55, 0xb03a2e, M.metal); // toolbox
      R.box(s, a + 0.1, a + 2.3, 1.15, 2.05, 0, 0.03, 0xb89a6a, M.plain); // pegboard
      for (let k = 0; k < 7; k++) R.box(s, a + 0.25 + k * 0.29, a + 0.31 + k * 0.29, 1.35 + h1(k + b.id) * 0.3, 1.8, 0.03, 0.06, [0x3a3f43, 0xb03a2e, 0x8d9296, C.yellow][k % 4], M.metal);
    });
    // tool cabinet, cardboard box stacks, gas bottles, pallet of sacks
    R.put([other, sw, back, b.door], 0.95, 0.55, (s, a) => {
      R.box(s, a, a + 0.95, 0, 1.45, 0, 0.55, mil ? 0x5d6a52 : 0xb03a2e, M.metal);
      for (let k = 0; k < 5; k++) R.box(s, a + 0.05, a + 0.9, 0.12 + k * 0.26, 0.14 + k * 0.26, 0.55, 0.57, 0x2b2f32, M.metal);
    });
    for (let i = 0; i < 2; i++) R.put([b.door, other, sw], 1.3, 1.0, (s, a) => {
      for (let k = 0; k < 3; k++) { const o = h1(b.id * 3 + i * 5 + k) * 0.12; R.box(s, a + 0.05 + o, a + 0.6 + o, k * 0.45, k * 0.45 + 0.44, 0.05, 0.6, mil ? 0x6f7864 : 0xb89a6a, M.plain); }
      R.box(s, a + 0.7, a + 1.25, 0, 0.5, 0.35, 0.95, mil ? 0x4f5a40 : 0xa98258, M.plain);
    });
    R.put([b.door, other, sw], 1.2, 0.5, (s, a) => { for (let k = 0; k < 3; k++) { const [x0, x1, z0, z1] = R.rect(s, a + k * 0.4, a + k * 0.4 + 0.36, 0.05, 0.41); bb.P.cyl((x0 + x1) / 2, f, (z0 + z1) / 2, 0.16, 0.16, 1.2, 10, mil ? 0x5d6a52 : [0x2e6fa8, 0x3f7f5a, 0xd9a13a][k], M.metal); bb.P.cyl((x0 + x1) / 2, f + 1.2, (z0 + z1) / 2, 0.06, 0.16, 0.16, 10, 0x8d9296, M.metal); } });
    R.put([b.door, sw, other], 1.3, 1.3, (s, a) => {
      R.box(s, a, a + 1.2, 0, 0.14, 0.05, 1.25, 0xa98258, M.planks);
      for (let k = 0; k < 6; k++) R.box(s, a + 0.05 + (k % 2) * 0.57, a + 0.6 + (k % 2) * 0.57, 0.14 + Math.floor(k / 2) * 0.2, 0.32 + Math.floor(k / 2) * 0.2, 0.1 + (k % 3) * 0.38, 0.45 + (k % 3) * 0.38, 0xd8c8a0, M.cloth);
    });
  }
  // hanging lights (fade group)
  const top = f + b.h;
  for (let i = 0; i < 3; i++) {
    const x = bb.x0 + (b.w * (i + 1)) / 4, z = b.z;
    bb.U.box(x - 0.02, x + 0.02, top - 1.2, top, z - 0.02, z + 0.02, C.black, M.metal);
    bb.U.cyl(x, top - 1.45, z, 0.1, 0.35, 0.25, 10, 0x4b5257, M.metal);
    bb.U.cyl(x, top - 1.47, z, 0.28, 0.28, 0.02, 10, C.lamp, M.lamp);
    LIGHT_POOLS.push([x, heightAt(x, z) + 0.04, z, 3.4, 0.9]);
  }
}
/** returns [x, y0, z] for a point at along a, offset d from the wall plane of side s (y = floor at that point) */
function sidePt(bb: BB, s: Side, a: number, d: number): [number, number, number] {
  let x: number, z: number;
  if (s === 'n') { x = a; z = bb.z0 - d; } else if (s === 's') { x = a; z = bb.z1 + d; } else if (s === 'w') { x = bb.x0 - d; z = a; } else { x = bb.x1 + d; z = a; }
  return [x, Math.max(bb.f, heightAt(x, z) + 0.03), z];
}

function barracks(bb: BB) {
  const { b, f, oOff } = bb;
  const top = f + b.h * 1.15;
  skirting(bb, 0x3a3d33);
  bb.walls(b.color, M.vplanks, top);
  for (const s of SIDES) { const [a0, a1] = bb.range(s); bb.side(s, a0 - oOff - 0.08, a1 + oOff + 0.08, bb.gmin - 0.3, f + 0.55, oOff - 0.01, oOff + 0.08, C.concrete, M.concrete); }
  {
    const dark = new THREE.Color(b.color).multiplyScalar(0.74).getHex(), lite = new THREE.Color(b.color).multiplyScalar(1.18).getHex();
    for (const s of SIDES) {
      const [a0, a1] = bb.range(s);
      const dz = (a: number, w: number) => bb.hasDoor(s) && Math.abs(a - bb.mid(s)) < b.doorW / 2 + w;
      // darker wainscot + light belt rail
      for (const [p, q] of (bb.hasDoor(s) ? [[a0 - oOff, bb.mid(s) - b.doorW / 2 - 0.12], [bb.mid(s) + b.doorW / 2 + 0.12, a1 + oOff]] : [[a0 - oOff, a1 + oOff]])) {
        bb.side(s, p, q, f + 0.55, f + 0.95, oOff, oOff + 0.025, dark, M.vplanks);
        bb.side(s, p, q, f + 0.95, f + 1.05, oOff, oOff + 0.05, lite, M.paint);
        bb.side(s, p, q, top - 0.25, top - 0.12, oOff, oOff + 0.05, lite, M.paint);
      }
      for (let a = a0 + 1.2; a < a1 - 0.6; a += 1.2) if (!dz(a, 0.3)) bb.side(s, a - 0.04, a + 0.04, f + 1.05, top - 0.25, oOff, oOff + 0.035, dark, M.planks);
    }
  }
  // corner posts
  for (const s of SIDES) { const [a0, a1] = bb.range(s); for (const a of [a0 - oOff, a1 + oOff - 0.16]) bb.side(s, a, a + 0.16, f + 0.55, top, oOff, oOff + 0.06, 0x4c533c, M.plain); }
  for (const s of SIDES) for (const a of bb.slots(s, 2.6, 1.4)) bb.window(s, a, f + 1.1, f + 2.2, 1.1, { frame: 0x3d4232, mull: true, sill: 0x3d4232 });
  const ds = b.door, dm = bb.mid(ds), dg = b.doorW / 2;
  bb.doorHeader(f + 2.3, top, b.color, M.planks);
  bb.side(ds, dm - dg - 0.12, dm - dg, f, f + 2.4, oOff, oOff + 0.08, 0x3d4232, M.plain);
  bb.side(ds, dm + dg, dm + dg + 0.12, f, f + 2.4, oOff, oOff + 0.08, 0x3d4232, M.plain);
  bb.side(ds, dm - dg - 0.12, dm + dg + 0.12, f + 2.3, f + 2.42, oOff, oOff + 0.08, 0x3d4232, M.plain);
  bb.side(ds, dm + dg + 0.15, dm + dg + 0.15 + b.doorW * 0.5, f + 0.05, f + 2.25, oOff, oOff + 0.05, 0x3f4636, M.metal);
  // porch roof over the door + concrete step + number plate
  bb.side(ds, dm - dg - 0.8, dm + dg + 0.8, f + 2.6, f + 2.72, oOff, oOff + 1.1, b.roofColor, M.corr);
  bb.side(ds, dm - dg - 0.6, dm + dg + 0.6, bb.gmin - 0.2, f + 0.12, oOff, oOff + 0.7, C.concrete, M.concrete);
  bb.side(ds, dm - dg - 1.4, dm - dg - 0.5, f + 1.9, f + 2.3, oOff, oOff + 0.03, 0xe8e2c8, M.paint);
  // sandbag rows hugging the long wall opposite the door side (decorative, < 1 m tall)
  const back = interiorBack(bb);
  {
    const [a0, a1] = bb.range(back);
    for (let r = 0; r < 3; r++) {
      const y = f + r * 0.27;
      for (let a = a0 + 0.3 + (r % 2) * 0.3; a < a1 - 0.6; a += 0.62) {
        if (h1(a * 3 + r + b.id) < 0.15 && r === 2) continue;
        const [x, , z] = sidePt(bb, back, a + 0.3, oOff + 0.25);
        const along = back === 'n' || back === 's';
        bb.P.add(sandbagGeo, new THREE.Matrix4().makeRotationY(along ? 0 : Math.PI / 2).setPosition(x, y + 0.13, z), C.sand, M.cloth);
      }
    }
  }
  // AC unit + antenna
  bb.side(sideNeighbours(ds)[0], b.z - 0.5, b.z + 0.5, f + 1.6, f + 2.3, oOff, oOff + 0.5, 0xa9ada6, M.metal);
  const axis: 'x' | 'z' = b.w >= b.d ? 'x' : 'z';
  const L = (axis === 'x' ? b.w : b.d) + oOff * 2, Wd = (axis === 'x' ? b.d : b.w) + oOff * 2, ov = 0.45, rise = Wd * 0.36;
  // Quonset-style arched roof (reads as a military hut from the overview), ribs + end arches
  const qp: [number, number][] = [], qe: [number, number][] = [];
  for (let i = 0; i <= 12; i++) { const th = Math.PI - (Math.PI * i) / 12; qp.push([Math.cos(th) * (Wd / 2 + ov), top - 0.3 + Math.sin(th) * (rise + 0.3)]); qe.push([Math.cos(th) * Wd / 2, top + Math.sin(th) * rise]); }
  profileRoof(bb.U, b.x, b.z, axis, L + ov * 2, qp, b.roofColor, M.paint, 0.12, 0x3d4232);
  for (const sgn of [-1, 1]) gableEnd(bb.U, b.x, b.z, axis, sgn * (L / 2 - 0.01), qe, sgn * 0.5, b.color, M.planks);
  {
    const nR = Math.max(2, Math.round((L + ov * 2) / 0.7)), ribC = new THREE.Color(b.roofColor).multiplyScalar(0.78).getHex();
    for (let i = 0; i <= nR; i++) {
      const al = -(L + ov * 2) / 2 + ((L + ov * 2) * i) / nR;
      for (let k = 0; k < qp.length - 1; k++) {
        const [c0, y0] = qp[k], [c1, y1] = qp[k + 1];
        const A = axis === 'x' ? [b.x + al, y0 + 0.05, b.z + c0 * 1.01] : [b.x + c0 * 1.01, y0 + 0.05, b.z + al];
        const B2 = axis === 'x' ? [b.x + al, y1 + 0.05, b.z + c1 * 1.01] : [b.x + c1 * 1.01, y1 + 0.05, b.z + al];
        bb.U.beam(A[0], A[1], A[2], B2[0], B2[1], B2[2], i % 3 === 0 ? 0.13 : 0.06, ribC, M.paint, i % 3 === 0 ? 0.09 : 0.045);
      }
    }
    // roof vent cowls on the crown
    for (const f of [-0.3, 0.3]) { const vx = axis === 'x' ? b.x + L * f : b.x, vz = axis === 'x' ? b.z : b.z + L * f; bb.U.cyl(vx, top + rise - 0.1, vz, 0.22, 0.3, 0.5, 10, 0x8d9296, M.metal); bb.U.cyl(vx, top + rise + 0.4, vz, 0.32, 0.26, 0.14, 10, 0x6d7378, M.metal); }
  }
  barracksExtras(bb, top, rise);
  const ax = b.x + (axis === 'x' ? L * 0.35 : 0), az = b.z + (axis === 'z' ? L * 0.35 : 0);
  bb.U.box(ax - 0.04, ax + 0.04, top, top + rise + 3.0, az - 0.04, az + 0.04, 0x6b6f70, M.metal);
  if (b.accessible) {
    bb.floor(0x8f8a7c, M.concrete);
    const I = -bb.t / 2;
    const [a0, a1] = bb.range(back);
    // bunk beds along the back wall
    for (let a = a0 + 0.5; a + 2.0 < a1 - 0.4; a += 2.6) {
      for (const y of [f + 0.35, f + 1.4]) {
        bb.side(back, a, a + 2.0, y, y + 0.12, I - 0.7, I - 0.05, 0x5a6044, M.metal);
        bb.side(back, a + 0.05, a + 1.95, y + 0.12, y + 0.26, I - 0.68, I - 0.07, 0x7d8466, M.cloth);
        bb.side(back, a + 0.1, a + 0.5, y + 0.26, y + 0.36, I - 0.6, I - 0.15, 0xe8e2d0, M.cloth);
      }
      for (const la of [a, a + 1.94]) for (const ld of [I - 0.7, I - 0.11]) bb.side(back, la, la + 0.06, f, f + 1.9, ld, ld + 0.06, 0x3d4232, M.metal);
    }
    // lockers along a side wall
    const sw = sideNeighbours(back)[b.id % 2];
    const [c0, c1] = bb.range(sw);
    const start = back === 'n' || back === 'w' ? c0 + 0.6 : c1 - 3.0;
    for (let i = 0; i < 4; i++) {
      bb.side(sw, start + i * 0.6, start + i * 0.6 + 0.56, f, f + 1.9, I - 0.5, I - 0.02, 0x6c7560, M.metal);
      bb.side(sw, start + i * 0.6 + 0.1, start + i * 0.6 + 0.46, f + 1.55, f + 1.7, I - 0.51, I - 0.5, 0x2f3328, M.plain);
    }
    {
      const R = new Room(bb), other = sideNeighbours(back)[(b.id + 1) % 2];
      R.reserve(back, a0 + 0.45, a1 - 0.35, 0.72);
      R.reserve(sw, start - 0.05, start + 2.45, 0.52);
      // footlockers at the foot of each bunk
      for (let a = a0 + 0.5; a + 2.0 < a1 - 0.4; a += 2.6) {
        const r = R.rect(back, a + 0.5, a + 1.5, 0.78, 1.2);
        if (R.ok(r, 0.02)) { R.rects.push(r); R.box(back, a + 0.5, a + 1.5, 0, 0.42, 0.78, 1.2, 0x4f5a40, M.planks); R.box(back, a + 0.48, a + 1.52, 0.42, 0.46, 0.76, 1.22, 0x3d4232, M.metal); R.box(back, a + 0.95, a + 1.05, 0.25, 0.38, 1.2, 1.22, 0xc8a24a, M.metal); }
      }
      // mess table + benches, weapons rack, radio desk
      // mess zone: table running out from the wall with a bench either side
      R.put([other, sw], 2.0, 2.4, (s, a) => {
        R.box(s, a + 0.55, a + 1.45, 0.7, 0.76, 0.05, 2.3, 0x7d8466, M.planks);
        for (const la of [a + 0.62, a + 1.32]) for (const ld of [0.15, 2.1]) R.box(s, la, la + 0.06, 0, 0.7, ld, ld + 0.06, 0x3d4232, M.metal);
        for (const ba of [a + 0.05, a + 1.65]) { R.box(s, ba, ba + 0.3, 0.4, 0.45, 0.15, 2.25, 0x6c7560, M.planks); for (const ld of [0.25, 2.05]) R.box(s, ba + 0.12, ba + 0.18, 0, 0.4, ld, ld + 0.05, 0x3d4232, M.metal); }
        R.box(s, a + 0.7, a + 1.0, 0.76, 0.86, 0.4, 0.7, 0x5a6044, M.metal); // ammo can
        R.box(s, a + 0.75, a + 1.3, 0.76, 0.79, 1.3, 1.8, 0xe8e2d0, M.paint); // map sheet
        R.box(s, a + 0.85, a + 1.15, 0.76, 0.84, 1.95, 2.15, 0x3d4232, M.metal); // mess tins
      });
      R.put([other, sw, b.door], 1.4, 0.4, (s, a) => {
        R.box(s, a, a + 1.4, 0, 0.12, 0, 0.38, 0x3d4232, M.metal);
        R.box(s, a, a + 1.4, 1.45, 1.55, 0, 0.3, 0x3d4232, M.metal);
        for (const e of [a, a + 1.34]) R.box(s, e, e + 0.06, 0, 1.55, 0, 0.38, 0x3d4232, M.metal);
        for (let k = 0; k < 4; k++) R.box(s, a + 0.2 + k * 0.3, a + 0.26 + k * 0.3, 0.12, 1.4, 0.12, 0.2, 0x2b2b2a, M.metal);
      });
      R.put([other, sw, b.door], 1.3, 0.7, (s, a) => {
        fTable(R, s, a, 1.3, 0.65, 0.76, 0x6c7560, 0x3d4232);
        R.box(s, a + 0.15, a + 0.75, 0.76, 1.1, 0.08, 0.45, 0x4f5a40, M.metal);
        R.box(s, a + 0.2, a + 0.4, 0.95, 1.0, 0.45, 0.46, 0x3fbf6a, M.lamp);
        R.box(s, a + 0.65, a + 0.68, 1.1, 1.6, 0.25, 0.28, 0x2b2b2a, M.metal);
      });
    }
    bb.U.box(bb.x0, bb.x1, top - 0.1, top, bb.z0, bb.z1, 0x9aa08a, M.planks);
    const nL = Math.max(2, Math.round(Math.max(b.w, b.d) / 6));
    for (let i = 0; i < nL; i++) {
      const u = (i + 0.5) / nL, x = b.w >= b.d ? bb.x0 + b.w * u : b.x, z = b.w >= b.d ? b.z : bb.z0 + b.d * u;
      bb.U.box(x - 0.5, x + 0.5, top - 0.22, top - 0.1, z - 0.09, z + 0.09, 0x3d4232, M.metal);
      bb.U.box(x - 0.45, x + 0.45, top - 0.25, top - 0.22, z - 0.06, z + 0.06, 0xfff4d8, M.lamp);
      LIGHT_POOLS.push([x, heightAt(x, z) + 0.04, z, 3.0, 0.9]);
    }
  }
}
const sandbagGeo = (() => { const g = new THREE.SphereGeometry(0.5, 8, 5); g.scale(0.64, 0.3, 0.46); return g; })();
export { sandbagGeo };

function barn(bb: BB) {
  const { b, f, oOff } = bb;
  const top = f + b.h * 0.62; // eave height (gambrel roof above)
  bb.walls(b.color, M.vplanks, top);
  for (const s of SIDES) { const [a0, a1] = bb.range(s); bb.side(s, a0 - oOff - 0.06, a1 + oOff + 0.06, bb.gmin - 0.3, f + 0.35, oOff - 0.01, oOff + 0.06, C.stoneDark, M.stone); }
  // white trim: corners + eave band
  for (const s of SIDES) {
    const [a0, a1] = bb.range(s);
    for (const a of [a0 - oOff, a1 + oOff - 0.2]) bb.side(s, a, a + 0.2, f + 0.35, top, oOff, oOff + 0.06, C.white, M.paint);
    bb.side(s, a0 - oOff, a1 + oOff, top - 0.22, top, oOff, oOff + 0.06, C.white, M.paint);
  }
  const ds = b.door, dm = bb.mid(ds), dg = b.doorW / 2;
  const doorTop = f + Math.min(3.6, top - f - 0.4);
  bb.doorHeader(doorTop, top, b.color, M.vplanks);
  // door frame trim + sliding doors slid open along the outer wall (X-braced)
  bb.side(ds, dm - dg - 0.2, dm - dg, f, doorTop + 0.2, oOff, oOff + 0.07, C.white, M.paint);
  bb.side(ds, dm + dg, dm + dg + 0.2, f, doorTop + 0.2, oOff, oOff + 0.07, C.white, M.paint);
  bb.side(ds, dm - dg - 0.2, dm + dg + 0.2, doorTop, doorTop + 0.2, oOff, oOff + 0.07, C.white, M.paint);
  bb.side(ds, dm - dg - 0.4, dm + dg + 2.4, doorTop + 0.25, doorTop + 0.35, oOff, oOff + 0.12, C.steel, M.metal);
  const slide = (a0: number, a1: number) => {
    bb.side(ds, a0, a1, f + 0.05, doorTop, oOff + 0.07, oOff + 0.13, b.color, M.vplanks);
    bb.side(ds, a0, a0 + 0.14, f + 0.05, doorTop, oOff + 0.13, oOff + 0.16, C.white, M.paint);
    bb.side(ds, a1 - 0.14, a1, f + 0.05, doorTop, oOff + 0.13, oOff + 0.16, C.white, M.paint);
    bb.side(ds, a0, a1, f + 0.05, f + 0.2, oOff + 0.13, oOff + 0.16, C.white, M.paint);
    bb.side(ds, a0, a1, doorTop - 0.15, doorTop, oOff + 0.13, oOff + 0.16, C.white, M.paint);
    // diagonal brace drawn as beam in world space
    const p0 = sidePt(bb, ds, a0 + 0.1, oOff + 0.15), p1 = sidePt(bb, ds, a1 - 0.1, oOff + 0.15);
    bb.P.beam(p0[0], f + 0.2, p0[2], p1[0], Math.min(doorTop - 0.15, bb.cut - 0.01), p1[2], 0.12, C.white, M.paint, 0.03);
  };
  if (b.accessible) { slide(dm + dg + 0.05, dm + dg + 0.05 + dg * 1.0); slide(dm - dg - 0.05 - dg * 1.0, dm - dg - 0.05); bb.floor(0xa08a5e, M.planks); }
  else slide(dm - dg, dm + dg);
  // small windows with white trim on the long sides
  for (const s of SIDES) {
    if (s === ds) continue;
    for (const a of bb.slots(s, 3.2, 1.6, 1.2)) bb.window(s, a, f + 1.3, f + 2.2, 0.8, { frame: C.white, mull: true });
  }
  // gambrel roof along the axis through the door side
  const axis: 'x' | 'z' = ds === 'e' || ds === 'w' ? 'x' : 'z';
  const L = (axis === 'x' ? b.w : b.d) + oOff * 2, Wd = (axis === 'x' ? b.d : b.w) + oOff * 2, ov = 0.4;
  const rise = b.h - (top - f) + 1.4;
  const prof: [number, number][] = [[-(Wd / 2 + ov), top - 0.35], [-Wd * 0.3, top + rise * 0.62], [0, top + rise], [Wd * 0.3, top + rise * 0.62], [Wd / 2 + ov, top - 0.35]];
  profileRoof(bb.U, b.x, b.z, axis, L + ov * 1.6, prof, b.roofColor, M.tiles, 0.12, C.white);
  const endProf: [number, number][] = [[-Wd / 2, top], [-Wd * 0.3 + 0.02, top + rise * 0.62 - 0.05], [0, top + rise - 0.1], [Wd * 0.3 - 0.02, top + rise * 0.62 - 0.05], [Wd / 2, top]];
  for (const sgn of [-1, 1]) {
    gableEnd(bb.U, b.x, b.z, axis, sgn * (L / 2 - 0.01), endProf, sgn * 0.5, b.color, M.vplanks);
    // hayloft door with white trim
    const al = sgn * (L / 2 + 0.04);
    const pc = axis === 'x' ? [b.x + al, b.z] : [b.x, b.z + al];
    const w = 1.0, y0 = top + 0.3, y1 = top + 1.6;
    if (axis === 'x') { bb.U.box(pc[0] - 0.05, pc[0] + 0.05, y0, y1, pc[1] - w, pc[1] + w, C.white, M.paint); bb.U.box(pc[0] - 0.07, pc[0] + 0.07, y0 + 0.12, y1 - 0.12, pc[1] - w + 0.12, pc[1] + w - 0.12, 0x8a2a22, M.vplanks); }
    else { bb.U.box(pc[0] - w, pc[0] + w, y0, y1, pc[1] - 0.05, pc[1] + 0.05, C.white, M.paint); bb.U.box(pc[0] - w + 0.12, pc[0] + w - 0.12, y0 + 0.12, y1 - 0.12, pc[1] - 0.07, pc[1] + 0.07, 0x8a2a22, M.vplanks); }
  }
  // cupola + weather vane
  const Y = top + rise;
  bb.U.box(b.x - 0.7, b.x + 0.7, Y - 0.3, Y + 1.0, b.z - 0.7, b.z + 0.7, C.white, M.vplanks);
  hipRoof(bb.U, b.x, b.z, 1.9, 1.9, Y + 1.0, 0.8, b.roofColor, M.tiles, C.white);
  bb.U.box(b.x - 0.03, b.x + 0.03, Y + 1.8, Y + 2.6, b.z - 0.03, b.z + 0.03, 0x3a3a3a, M.metal);
  bb.U.box(b.x - 0.4, b.x + 0.4, Y + 2.4, Y + 2.46, b.z - 0.02, b.z + 0.02, 0x3a3a3a, M.metal);
  wallLantern(bb, ds, dm - dg - 0.55, doorTop - 0.2);
  if (b.accessible) {
    const I = -bb.t / 2;
    const back = interiorBack(bb);
    const [a0, a1] = bb.range(back);
    for (let a = a0 + 0.4; a < a1 - 1.6; a += 1.25) for (let k = 0; k < (h1(a) > 0.5 ? 3 : 2); k++) bb.side(back, a, a + 1.15, f + k * 0.55, f + k * 0.55 + 0.52, I - 0.7, I - 0.04, C.hay, M.hay);
    const sw = sideNeighbours(back)[0];
    const [c0, c1] = bb.range(sw);
    for (let a = c0 + 1.5; a < c1 - 1.5; a += 2.2) {
      bb.side(sw, a - 0.06, a + 0.06, f, f + 1.3, I - 0.7, I - 0.6, C.woodDark, M.planks);
      bb.side(sw, a - 1.1, a + 1.1, f + 1.1, f + 1.22, I - 0.7, I - 0.6, C.wood, M.planks);
    }
    const R = new Room(bb), other = sideNeighbours(back)[1];
    R.reserve(back, a0 + 0.35, a1 - 0.4, 0.72); R.reserve(sw, c0 + 0.35, c1 - 0.35, 0.72);
    R.put([other], 2.2, 0.8, (s, a) => { fTable(R, s, a, 2.2, 0.75, 0.88, C.wood, C.woodDark); R.box(s, a + 0.2, a + 0.8, 0.88, 1.1, 0.2, 0.5, 0x8d9296, M.metal); R.box(s, a + 0.1, a + 2.1, 1.2, 1.9, 0, 0.03, C.woodDark, M.vplanks); for (let k = 0; k < 5; k++) R.box(s, a + 0.3 + k * 0.38, a + 0.35 + k * 0.38, 1.0, 1.75, 0.03, 0.06, k % 2 ? 0x8d9296 : C.wood, M.metal); });
    R.put([other, b.door], 1.6, 0.8, (s, a) => { for (let k = 0; k < 5; k++) R.box(s, a + (k % 3) * 0.52, a + (k % 3) * 0.52 + 0.5, Math.floor(k / 3) * 0.3, Math.floor(k / 3) * 0.3 + 0.3, 0.05, 0.75, 0xd8c8a0, M.cloth); });
    R.put([other, b.door], 0.6, 0.6, (s, a) => fBarrel(R, s, a, 0, 0x6e4c2e));
  }
}

function shed(bb: BB) {
  const { b, oOff } = bb;
  const harbor = b.region === 'harbor';
  const fl = harbor ? Math.max(bb.f, 1.6) : bb.f;
  bb.f = fl; bb.cut = b.accessible ? fl + 1.35 : 1e9;
  const top = fl + b.h;
  if (harbor) {
    // stilts + plank deck (the shed straddles the river bank)
    for (let i = 0; i <= 3; i++) for (let j = 0; j <= 2; j++) {
      const x = bb.x0 - 0.1 + ((b.w + 0.2) * i) / 3, z = bb.z0 - 0.1 + ((b.d + 0.2) * j) / 2;
      bb.P.box(x - 0.12, x + 0.12, -2.2, fl, z - 0.12, z + 0.12, 0x5a4330, M.bark);
    }
    bb.P.box(bb.x0 - 0.3, bb.x1 + 0.3, fl - 0.25, fl + 0.02, bb.z0 - 0.3, bb.z1 + 0.3, 0x8b6a47, M.planks);
  }
  const wallMat = harbor ? M.corr : M.vplanks;
  if (b.accessible) for (const a of buildingWalls(b)) bb.box(a.minX, a.maxX, harbor ? fl : bb.gmin - 0.3, top, a.minZ, a.maxZ, b.color, wallMat);
  else bb.box(bb.x0, bb.x1, bb.gmin - 0.3, top, bb.z0, bb.z1, b.color, wallMat);
  for (const s of SIDES) { const [a0, a1] = bb.range(s); for (const a of [a0 - oOff, a1 + oOff - 0.14]) bb.side(s, a, a + 0.14, harbor ? fl : bb.gmin, top, oOff, oOff + 0.05, harbor ? 0x3f525e : C.woodDark, M.planks); }
  for (const s of SIDES) for (const a of bb.slots(s, 3, 1.3, 0.8)) bb.window(s, a, fl + 1.1, fl + 1.9, 0.8, { frame: harbor ? C.white : C.woodDark, mull: true });
  const ds = b.door, dm = bb.mid(ds), dg = Math.max(b.doorW, 1.2) / 2;
  bb.doorHeader(fl + 2.2, top, b.color, wallMat);
  if (!b.accessible) bb.side(ds, dm - dg, dm + dg, fl, fl + 2.1, oOff, oOff + 0.05, C.woodDark, M.vplanks);
  else bb.side(ds, dm + dg + 0.1, dm + dg + 0.1 + b.doorW * 0.5, fl + 0.05, fl + 2.1, oOff, oOff + 0.05, 0x2e5a7a, M.vplanks);
  bb.side(ds, dm - dg - 0.1, dm - dg, fl, fl + 2.25, oOff, oOff + 0.06, C.white, M.paint);
  bb.side(ds, dm + dg, dm + dg + 0.1, fl, fl + 2.25, oOff, oOff + 0.06, C.white, M.paint);
  const axis: 'x' | 'z' = b.w >= b.d ? 'x' : 'z';
  const L = (axis === 'x' ? b.w : b.d) + oOff * 2, Wd = (axis === 'x' ? b.d : b.w) + oOff * 2, ov = 0.35, rise = Wd * 0.22;
  profileRoof(bb.U, b.x, b.z, axis, L + ov * 2, [[-(Wd / 2 + ov), top - ov * 0.44], [0, top + rise], [Wd / 2 + ov, top - ov * 0.44]], b.roofColor, M.corr, 0.1, C.woodDark);
  for (const sgn of [-1, 1]) gableEnd(bb.U, b.x, b.z, axis, sgn * (L / 2 - 0.01), [[-Wd / 2, top], [0, top + rise - 0.05], [Wd / 2, top]], sgn * 0.5, b.color, wallMat);
  if (b.accessible) {
    bb.floor(0x8b6a47, M.planks, harbor ? fl + 0.03 : undefined);
    const I = -bb.t / 2, back = interiorBack(bb), [a0, a1] = bb.range(back);
    // nets, buoys and crates along the walls
    bb.side(back, a0 + 0.4, a0 + 1.9, fl + 0.02, fl + 0.6, I - 0.7, I - 0.05, 0x7a8a6a, M.cloth);
    bb.side(back, a1 - 1.2, a1 - 0.4, fl + 0.02, fl + 0.8, I - 0.7, I - 0.05, 0x9a7448, M.vplanks);
    bb.side(back, a0 + 0.5, a1 - 0.5, fl + 1.6, fl + 1.64, I - 0.4, I, C.wood, M.planks);
    for (let k = 0; k < 4; k++) { const [x, , z] = sidePt(bb, back, a0 + 0.8 + k * 0.8, I - 0.2); bb.P.add(new THREE.SphereGeometry(0.16, 8, 6), new THREE.Matrix4().makeTranslation(x, fl + 1.85, z), k % 2 ? C.red : C.white, M.paint); }
    const R = new Room(bb), sd = sideNeighbours(back);
    R.reserve(back, a0 + 0.35, a1 - 0.35, 0.72);
    R.put(sd, 1.8, 0.75, (s, a) => { fTable(R, s, a, 1.8, 0.7, 0.88, C.wood, C.woodDark); R.box(s, a + 0.2, a + 0.9, 0.88, 0.98, 0.15, 0.55, 0x7a8a6a, M.cloth); R.box(s, a + 1.1, a + 1.6, 0.88, 1.1, 0.2, 0.45, 0x2e5a7a, M.metal); });
    R.put(sd, 0.6, 0.6, (s, a) => fBarrel(R, s, a, 0, 0x2e5a7a));
    R.put(sd, 0.75, 0.72, (s, a) => fCrates(R, s, a, b.id));
    bb.U.box(bb.x0, bb.x1, top - 0.08, top, bb.z0, bb.z1, 0x9c8a6a, M.planks);
  }
  wallLantern(bb, ds, dm - dg - 0.35, fl + 1.95);
  if (harbor) { // life ring + rope coil on the wall
    const s2 = sideNeighbours(ds)[0], [a0, a1] = bb.range(s2), a = (a0 + a1) / 2 + 1.4;
    const [x, , z] = sidePt(bb, s2, a, oOff + 0.06);
    const ring = new THREE.TorusGeometry(0.34, 0.08, 6, 16);
    if (s2 === 'e' || s2 === 'w') ring.rotateY(Math.PI / 2);
    ring.translate(x, fl + 1.5, z); bb.P.add(ring, null, 0xe8532e, M.paint); ring.dispose();
    for (const k of [0, 1, 2, 3]) { const t = new THREE.TorusGeometry(0.348, 0.083, 6, 3, 0.35); t.rotateZ(k * Math.PI / 2 + 0.6); if (s2 === 'e' || s2 === 'w') t.rotateY(Math.PI / 2); t.translate(x, fl + 1.5, z); bb.P.add(t, null, 0xf2f0ea, M.paint); t.dispose(); }
  }
}

function tower(bb: BB) {
  const { b, P } = bb;
  const g0 = bb.gmin - 0.3, plat = bb.f + 5.0, top = bb.f + b.h;
  const wood = b.color, dark = b.roofColor;
  const lx = [bb.x0 + 0.15, bb.x1 - 0.15], lz = [bb.z0 + 0.15, bb.z1 - 0.15];
  for (const x of lx) for (const z of lz) P.box(x - 0.15, x + 0.15, g0, plat, z - 0.15, z + 0.15, wood, M.bark);
  // concrete footings
  for (const x of lx) for (const z of lz) P.box(x - 0.3, x + 0.3, g0, bb.f + 0.25, z - 0.3, z + 0.3, C.concrete, M.concrete);
  // X bracing on all sides at two levels
  for (const [ya, yb] of [[bb.f + 0.4, bb.f + 2.6], [bb.f + 2.6, plat - 0.1]]) {
    for (const z of lz) { P.beam(lx[0], ya, z, lx[1], yb, z, 0.1, dark, M.planks); P.beam(lx[1], ya, z, lx[0], yb, z, 0.1, dark, M.planks); }
    for (const x of lx) { P.beam(x, ya, lz[0], x, yb, lz[1], 0.1, dark, M.planks); P.beam(x, ya, lz[1], x, yb, lz[0], 0.1, dark, M.planks); }
    for (const z of lz) P.box(lx[0], lx[1], yb - 0.08, yb + 0.08, z - 0.08, z + 0.08, dark, M.planks);
    for (const x of lx) P.box(x - 0.08, x + 0.08, yb - 0.08, yb + 0.08, lz[0], lz[1], dark, M.planks);
  }
  // ladder on the south side
  const lzz = bb.z1 + 0.02;
  P.box(b.x - 0.3, b.x - 0.25, bb.f, plat + 1, lzz, lzz + 0.06, dark, M.planks); P.box(b.x + 0.25, b.x + 0.3, bb.f, plat + 1, lzz, lzz + 0.06, dark, M.planks);
  for (let y = bb.f + 0.3; y < plat + 0.8; y += 0.35) P.box(b.x - 0.25, b.x + 0.25, y, y + 0.04, lzz, lzz + 0.05, dark, M.planks);
  // cabin
  const ox = 0.3;
  P.box(bb.x0 - ox, bb.x1 + ox, plat, plat + 0.2, bb.z0 - ox, bb.z1 + ox, dark, M.planks);
  for (const s of SIDES) {
    const [a0, a1] = bb.range(s);
    bb.side(s, a0 - ox, a1 + ox, plat + 0.2, plat + 1.1, ox - 0.08, ox, wood, M.planks);
  }
  for (const x of [bb.x0 - ox + 0.06, bb.x1 + ox - 0.06]) for (const z of [bb.z0 - ox + 0.06, bb.z1 + ox - 0.06]) P.box(x - 0.07, x + 0.07, plat, top - 1.2, z - 0.07, z + 0.07, wood, M.bark);
  // sandbags inside the parapet + searchlight
  P.cyl(bb.x1 - 0.2, plat + 1.1, bb.z1 - 0.2, 0.22, 0.26, 0.4, 10, C.steel, M.metal);
  P.cyl(bb.x1 - 0.2, plat + 1.5, bb.z1 - 0.2, 0.18, 0.18, 0.03, 10, C.lamp, M.lamp);
  hipRoof(P, b.x, b.z, b.w + ox * 2 + 0.5, b.d + ox * 2 + 0.5, top - 1.2, 1.2, 0x4e5a3a, M.corr, dark);
  // sandbag ring on the parapet, camo-net skirt, radio mast with a pennant, siren horn
  for (const s of SIDES) {
    const [a0, a1] = bb.range(s);
    for (let a = a0 - ox + 0.35; a < a1 + ox - 0.2; a += 0.55) {
      const [x, , z] = sidePt(bb, s, a, ox - 0.2);
      P.add(sandbagGeo, new THREE.Matrix4().makeRotationY(s === 'n' || s === 's' ? 0 : Math.PI / 2).setPosition(x, plat + 1.22, z), C.sand, M.cloth);
    }
    bb.side(s, a0 - ox - 0.05, a1 + ox + 0.05, plat - 0.7, plat + 0.2, ox, ox + 0.04, 0x5a6240, M.cloth);
  }
  const mx = bb.x0 - ox + 0.1, mz = bb.z0 - ox + 0.1;
  P.box(mx - 0.035, mx + 0.035, plat, top + 3.2, mz - 0.035, mz + 0.035, 0x6b6f70, M.metal);
  P.box(mx + 0.03, mx + 1.1, top + 2.4, top + 3.0, mz - 0.015, mz + 0.015, 0xb8352c, M.cloth);
  for (const y of [top + 0.8, top + 1.6]) P.box(mx - 0.3, mx + 0.3, y, y + 0.03, mz - 0.015, mz + 0.015, 0x6b6f70, M.metal);
  P.cyl(bb.x0 - 0.1, plat + 1.3, bb.z1 + 0.1, 0.1, 0.22, 0.35, 8, 0x8d9296, M.metal);
}

function office(bb: BB) {
  const { b, f, P } = bb;
  const top = f + b.h;
  bb.box(bb.x0, bb.x1, bb.gmin - 0.3, top, bb.z0, bb.z1, b.color, M.concrete);
  for (const s of SIDES) {
    const [a0, a1] = bb.range(s);
    bb.side(s, a0 - 0.05, a1 + 0.05, bb.gmin - 0.3, f + 0.6, 0, 0.06, 0x8d8a83, M.concrete);
    bb.side(s, a0 - 0.08, a1 + 0.08, f + 3.0, f + 3.25, 0, 0.1, 0x8e9499, M.metal);
    for (const y0 of [f + 1.0, f + 3.8]) {
      bb.side(s, a0 + 0.5, a1 - 0.5, y0, y0 + 1.4, 0, 0.02, C.glass, M.glass);
      for (let a = a0 + 0.5; a <= a1 - 0.45; a += 1.25) bb.side(s, a - 0.05, a + 0.05, y0, y0 + 1.4, 0, 0.07, 0x50575c, M.metal);
      bb.side(s, a0 + 0.45, a1 - 0.45, y0 - 0.1, y0, 0, 0.12, 0x50575c, M.metal);
      bb.side(s, a0 + 0.45, a1 - 0.45, y0 + 1.4, y0 + 1.48, 0, 0.08, 0x50575c, M.metal);
    }
  }
  // entrance canopy + sign
  const ds = b.door, dm = bb.mid(ds);
  bb.side(ds, dm - 0.6, dm + 0.6, f, f + 2.2, 0, 0.04, 0x3c4246, M.glass);
  bb.side(ds, dm - 1.4, dm + 1.4, f + 2.5, f + 2.65, 0, 1.4, 0x50575c, M.metal);
  bb.side(ds, dm - 2.2, dm + 2.2, top - 0.9, top - 0.2, 0, 0.08, 0xd4892a, M.paint);
  // parapet + roof gear + smokestack
  for (const s of SIDES) { const [a0, a1] = bb.range(s); bb.side(s, a0, a1, top, top + 0.6, -0.25, 0, b.roofColor, M.concrete); }
  P.box(bb.x0 + 0.25, bb.x1 - 0.25, top, top + 0.05, bb.z0 + 0.25, bb.z1 - 0.25, b.roofColor, M.concrete);
  P.box(b.x - 1.8, b.x - 0.2, top, top + 1.0, b.z - 0.6, b.z + 0.8, 0xa3a8ab, M.metal);
  P.cyl(b.x + 2.4, top, b.z - 1.8, 0.45, 0.45, 0.8, 12, 0x7d8386, M.metal);
  const sx = bb.x0 + 1.2, sz = bb.z0 + 1.2;
  for (let i = 0; i < 6; i++) P.cyl(sx, top + i * 2.2, sz, 0.62 - i * 0.03, 0.65 - i * 0.03, 2.2, 16, i % 2 ? C.white : 0xb8352c, M.brick);
  P.cyl(sx, top + 13.2, sz, 0.6, 0.5, 0.4, 16, 0x3a3a3a, M.metal);
  officeExtras(bb, top);
}

function lighthouse(bb: BB, rocks: Parts) {
  const { b, P } = bb;
  // stands on the coastal headland now: plinth sits on the highest ground under the footprint
  let gmax = -9;
  for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) gmax = Math.max(gmax, heightAt(bb.x0 + (b.w * i) / 4, bb.z0 + (b.d * j) / 4));
  const base = Math.max(1.2, gmax + 0.35);
  // a few weathered rocks hugging the plinth (inside / just at the collider footprint)
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + h1(i) * 0.5, d = 2.4 + h1(i * 3) * 0.6;
    let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 2);
    g = displace(g, 0.3, 1.3, i * 3.3, true);
    const s = 0.7 + h1(i * 7) * 0.6;
    g.scale(s * 1.2, s * (0.6 + h1(i) * 0.4), s);
    const x = b.x + Math.cos(a) * d, z = b.z + Math.sin(a) * d;
    g.translate(x, heightAt(x, z) - 0.15, z);
    rocks.add(g, null, 0x8d8475, M.rock); g.dispose();
  }
  P.box(bb.x0 + 0.3, bb.x1 - 0.3, Math.min(bb.gmin, 0) - 1.5, base, bb.z0 + 0.3, bb.z1 - 0.3, C.stone, M.stone);
  P.box(bb.x0 - 0.1, bb.x1 + 0.1, base - 0.1, base + 0.15, bb.z0 - 0.1, bb.z1 + 0.1, C.stoneDark, M.stone);
  const H = 12.6, r0 = 2.5, r1 = 1.75, bands = 6;
  for (let i = 0; i < bands; i++) {
    const ya = base + (H * i) / bands, ra = r0 + (r1 - r0) * (i / bands), rb = r0 + (r1 - r0) * ((i + 1) / bands);
    P.cyl(b.x, ya, b.z, rb, ra, H / bands, 24, i % 2 ? b.roofColor : b.color, M.plaster);
  }
  // door + small windows
  P.box(b.x - 0.45, b.x + 0.45, base, base + 2.0, b.z + r0 - 0.2, b.z + r0 + 0.08, 0x3f5a6a, M.vplanks);
  for (const y of [base + 4.5, base + 8.5]) P.box(b.x - 0.25, b.x + 0.25, y, y + 0.8, b.z + r0 * 0.82 - 0.2, b.z + r0 * 0.82 + 0.06, C.glass, M.glass);
  const gy = base + H;
  P.cyl(b.x, gy, b.z, 2.35, 2.2, 0.3, 24, 0x2f3336, M.metal);
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; P.box(b.x + Math.cos(a) * 2.2 - 0.03, b.x + Math.cos(a) * 2.2 + 0.03, gy + 0.3, gy + 1.1, b.z + Math.sin(a) * 2.2 - 0.03, b.z + Math.sin(a) * 2.2 + 0.03, 0x2f3336, M.metal); }
  const ring = new THREE.TorusGeometry(2.2, 0.04, 4, 32); ring.rotateX(Math.PI / 2); ring.translate(b.x, gy + 1.1, b.z); P.add(ring, null, 0x2f3336, M.metal); ring.dispose();
  P.cyl(b.x, gy + 0.3, b.z, 1.25, 1.25, 1.7, 16, 0xffe2a8, M.lamp);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; P.box(b.x + Math.cos(a) * 1.27 - 0.05, b.x + Math.cos(a) * 1.27 + 0.05, gy + 0.3, gy + 2.0, b.z + Math.sin(a) * 1.27 - 0.05, b.z + Math.sin(a) * 1.27 + 0.05, 0x2f3336, M.metal); }
  P.cyl(b.x, gy + 2.0, b.z, 0.2, 1.55, 1.3, 24, b.roofColor, M.metal);
  P.cyl(b.x, gy + 3.3, b.z, 0.05, 0.05, 0.6, 6, 0x2f3336, M.metal);
}

function radar(bb: BB) {
  const { b, f, P } = bb;
  const top = f + b.h;
  bb.box(bb.x0, bb.x1, bb.gmin - 0.5, top, bb.z0, bb.z1, b.color, M.concrete);
  for (const s of SIDES) {
    const [a0, a1] = bb.range(s);
    bb.side(s, a0 - 0.06, a1 + 0.06, bb.gmin - 0.5, f + 0.5, 0, 0.06, 0x9aa0a3, M.concrete);
    bb.side(s, a0, a1, top - 0.35, top, 0, 0.1, 0xb03a2e, M.paint);
    for (const a of bb.slots(s, 2.6, 1.6, 1.0)) bb.side(s, a - 0.6, a + 0.6, f + 1.7, f + 2.3, 0, 0.03, C.glass, M.glass);
  }
  bb.side(b.door, bb.mid(b.door) - 0.6, bb.mid(b.door) + 0.6, f, f + 2.2, 0, 0.05, 0x55606a, M.metal);
  // dish on a turret
  P.cyl(b.x - 1, top, b.z, 1.1, 1.3, 0.9, 16, b.roofColor, M.metal);
  P.cyl(b.x - 1, top + 0.9, b.z, 0.35, 0.45, 1.5, 12, b.roofColor, M.metal);
  const prof: THREE.Vector2[] = [];
  for (let i = 0; i <= 10; i++) { const r = (i / 10) * 3.0; prof.push(new THREE.Vector2(r, r * r * 0.11)); }
  const dish = new THREE.LatheGeometry(prof, 28);
  const inner = dish.clone(); inner.scale(0.98, 1, 0.98); inner.translate(0, 0.05, 0);
  const mtx = new THREE.Matrix4().makeRotationX(-0.95).premultiply(new THREE.Matrix4().makeRotationY(0.7)).setPosition(b.x - 1, top + 3.0, b.z);
  P.add(dish, mtx, 0xe9ecee, M.metal);
  const invert = inner.index ? inner.toNonIndexed() : inner; // flip winding so the inside shows
  const pa = invert.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pa.count; i += 3) { const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i); pa.setXYZ(i, pa.getX(i + 1), pa.getY(i + 1), pa.getZ(i + 1)); pa.setXYZ(i + 1, x, y, z); }
  invert.computeVertexNormals();
  P.add(invert, mtx, 0xd5d9dc, M.metal);
  P.add(new THREE.CylinderGeometry(0.05, 0.05, 2.0, 6).translate(0, 1.0, 0), mtx, 0x777d80, M.metal);
  P.add(new THREE.SphereGeometry(0.2, 10, 8).translate(0, 2.0, 0), mtx, 0x777d80, M.metal);
  dish.dispose(); inner.dispose();
  // radome
  const dome = new THREE.SphereGeometry(1.6, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.6);
  dome.translate(b.x + 2.3, top + 0.6, b.z + 2.0);
  P.add(dome, null, 0xf1f1ee, M.plaster); dome.dispose();
  P.cyl(b.x + 2.3, top, b.z + 2.0, 1.55, 1.55, 0.7, 20, 0xcfd3d4, M.concrete);
  // lattice mast with beacon
  const mx = bb.x1 - 0.8, mz = bb.z0 + 0.8, mh = 11;
  const c: [number, number][] = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
  for (let i = 0; i < 4; i++) {
    const [ax, az] = c[i], [bx2, bz2] = c[(i + 1) % 4];
    P.beam(mx + ax, top, mz + az, mx + ax * 0.3, top + mh, mz + az * 0.3, 0.07, 0xb03a2e, M.metal);
    for (let k = 0; k < 6; k++) {
      const t0 = k / 6, t1 = (k + 1) / 6, s0 = 1 - 0.7 * t0, s1 = 1 - 0.7 * t1;
      P.beam(mx + ax * s0, top + mh * t0, mz + az * s0, mx + bx2 * s1, top + mh * t1, mz + bz2 * s1, 0.04, k % 2 ? 0xf2f0ea : 0xb03a2e, M.metal);
    }
  }
  P.cyl(mx, top + mh, mz, 0.15, 0.15, 0.3, 8, 0xff5a3a, M.lamp);
}

// ------------------------------------------------------------------ street furniture (decor, thin, no colliders)
/** point is clear of buildings (+ door aprons), colliders, loot crates, water and other roads */
function streetFree(x: number, z: number, r: number, ownRoad: number): boolean {
  if (heightAt(x, z) < 0.6 || onBridge(x, z) || distToRiver(x, z) < MAP.riverHalfWidth + 2.5) return false;
  for (let i = 0; i < MAP.roads.length; i++) if (i !== ownRoad && polyDist(x, z, MAP.roads[i].pts) - MAP.roads[i].width / 2 < r + 0.4) return false;
  for (const b of MAP.buildings) {
    if (Math.abs(x - b.x) < b.w / 2 + r + 1.2 && Math.abs(z - b.z) < b.d / 2 + r + 1.2) return false;
    const dx = b.door === 'e' ? b.w / 2 : b.door === 'w' ? -b.w / 2 : 0, dz = b.door === 's' ? b.d / 2 : b.door === 'n' ? -b.d / 2 : 0;
    if (Math.hypot(x - b.x - dx, z - b.z - dz) < 4.5) return false;
  }
  if (MAP.aabbs.some((q) => x > q.minX - r - 0.6 && x < q.maxX + r + 0.6 && z > q.minZ - r - 0.6 && z < q.maxZ + r + 0.6)) return false;
  if (MAP.circles.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + r + 0.6)) return false;
  if (MAP.crates.some((c) => Math.hypot(c.pos.x - x, c.pos.z - z) < 2)) return false;
  return true;
}
const inRegion = (x: number, z: number, ids: string[]) => MAP.regions.some((g) => ids.includes(g.id) && Math.hypot(x - g.center.x, z - g.center.z) < g.radius);
const kerbBevel = new THREE.BoxGeometry(0.06, 0.06, 1.16), _km = new THREE.Matrix4(), _kr = new THREE.Matrix4();
function buildStreetFurniture(stat: ChunkedParts) {
  const WOODP = 0x6b5038, WIRE = 0x1c1d1f;
  // ---- utility poles + sagging wires along the main roads
  MAP.roads.forEach((road, ri) => {
    if (road.kind !== 'road') return;
    const off = road.width / 2 + 2.3;
    let prev: { top: THREE.Vector3[] } | null = null, acc = 14;
    for (let i = 0; i < road.pts.length - 1; i++) {
      const a = road.pts[i], b = road.pts[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z);
      const tx = (b.x - a.x) / l, tz = (b.z - a.z) / l, nx = -tz, nz = tx;
      for (let t = 0; t < l; t += 1) {
        acc += 1; if (acc < 24) continue;
        const x = a.x + tx * t + nx * off, z = a.z + tz * t + nz * off;
        if (polyDist(x, z, road.pts) < off - 0.5 || inRegion(x, z, ['military']) || !streetFree(x, z, 0.3, ri)) { if (acc > 40) prev = null; continue; }
        // break the wire run if the straight span would leave the roadside (bends) or cross a building
        if (prev) {
          const A = prev.top[1];
          for (let k = 1; k < 8; k++) {
            const u = k / 8, sx = A.x + (x - A.x) * u, sz = A.z + (z - A.z) * u;
            if (polyDist(sx, sz, road.pts) > off + 2.5 || polyDist(sx, sz, road.pts) < road.width / 2 + 0.5 || MAP.buildings.some((bd) => Math.abs(sx - bd.x) < bd.w / 2 + 0.8 && Math.abs(sz - bd.z) < bd.d / 2 + 0.8)) { prev = null; break; }
          }
        }
        acc = 0;
        const g = heightAt(x, z), P = stat.at(x, z), H = 7.6;
        P.cyl(x, g - 0.3, z, 0.12, 0.16, H + 0.3, 8, WOODP, M.bark);
        P.beam(x - nx * 0.85, g + H - 0.45, z - nz * 0.85, x + nx * 0.85, g + H - 0.45, z + nz * 0.85, 0.12, WOODP, M.planks, 0.1);
        P.beam(x, g + H - 1.15, z, x + nx * 0.6, g + H - 0.5, z + nz * 0.6, 0.06, WOODP, M.planks); // brace
        const tops: THREE.Vector3[] = [];
        for (const k of [-0.7, 0, 0.7]) { const px = x + nx * k, pz = z + nz * k, py = g + H - 0.39 + (k === 0 ? 0.25 : 0); P.cyl(px, py - 0.02, pz, 0.04, 0.06, 0.16, 6, 0x8fb6a0, M.glass); tops.push(new THREE.Vector3(px, py + 0.12, pz)); }
        if (h1(x * 0.37 + z) > 0.72) { P.cyl(x + tx * 0.32, g + H - 2.4, z + tz * 0.32, 0.26, 0.26, 0.75, 10, 0x8d9296, M.metal); P.cyl(x + tx * 0.32, g + H - 1.65, z + tz * 0.32, 0.12, 0.28, 0.08, 10, 0x6d7378, M.metal); }
        if (prev) {
          for (let w = 0; w < 3; w++) {
            const A = prev.top[w], B = tops[w], span = A.distanceTo(B); if (span > 40) break;
            const sag = 0.025 * span, n = 6;
            let q = A.clone();
            for (let k = 1; k <= n; k++) {
              const u = k / n, c = new THREE.Vector3().lerpVectors(A, B, u); c.y -= sag * 4 * u * (1 - u);
              stat.at(c.x, c.z).beam(q.x, q.y, q.z, c.x, c.y, c.z, 0.028, WIRE, M.metal); q = c;
            }
          }
        }
        prev = { top: tops };
      }
    }
  });
  // ---- traffic signs where a road ends on another road (stop / give way), street name plate
  MAP.roads.forEach((road, ri) => {
    if (road.kind !== 'road') return;
    for (const end of [0, road.pts.length - 1]) {
      const p = road.pts[end], q = road.pts[end === 0 ? 1 : end - 1];
      if (!MAP.roads.some((o, oi) => oi !== ri && polyDist(p.x, p.z, o.pts) < 1.5)) continue;
      const l = Math.hypot(q.x - p.x, q.z - p.z), tx = (q.x - p.x) / l, tz = (q.z - p.z) / l; // pointing away from the junction
      // right-hand side for traffic approaching the junction (driving toward -t)
      const nx = tz, nz = -tx;
      for (const back of [7, 9.5, 12]) {
        const x = p.x + tx * back + nx * (road.width / 2 + 0.9), z = p.z + tz * back + nz * (road.width / 2 + 0.9);
        if (!streetFree(x, z, 0.4, ri)) continue;
        const g = heightAt(x, z), P = stat.at(x, z), stop = (ri + end) % 2 === 0;
        P.cyl(x, g - 0.2, z, 0.045, 0.045, 2.6, 6, 0x9aa0a4, M.metal);
        const face = Math.atan2(-tx, -tz); // face the approaching traffic
        const sg = new THREE.CylinderGeometry(0.36, 0.36, 0.04, stop ? 8 : 3);
        sg.rotateX(Math.PI / 2); if (stop) sg.rotateZ(Math.PI / 8); else sg.rotateZ(Math.PI);
        sg.rotateY(face); sg.translate(x, g + 2.2, z);
        P.add(sg, null, stop ? 0xc0392b : 0xf2f0ea, M.paint); sg.dispose();
        const inner = new THREE.CylinderGeometry(stop ? 0.3 : 0.24, stop ? 0.3 : 0.24, 0.045, stop ? 8 : 3);
        inner.rotateX(Math.PI / 2); if (stop) inner.rotateZ(Math.PI / 8); else inner.rotateZ(Math.PI);
        inner.rotateY(face); inner.translate(x + tx * 0.03, g + 2.2 + (stop ? 0 : 0.02), z + tz * 0.03);
        P.add(inner, null, stop ? 0xd9473a : 0xe8b030, M.paint); inner.dispose();
        if (stop) P.cbox(x + tx * 0.06, g + 2.2, z + tz * 0.06, 0.4, 0.09, 0.01, 0xf2f0ea, M.paint, face);
        P.cbox(x, g + 2.72, z, 0.9, 0.18, 0.03, 0x2e6f4a, M.paint, face + Math.PI / 2); // street name plate
        P.cbox(x, g + 2.72, z, 0.8, 0.06, 0.035, 0xf2f0ea, M.paint, face + Math.PI / 2);
        break;
      }
    }
  });
  // ---- kerbs along the roads through the towns / port
  const towns = ['coastal', 'rivertown', 'harbor', 'industrial'];
  MAP.roads.forEach((road, ri) => {
    if (road.kind !== 'road') return;
    for (let i = 0; i < road.pts.length - 1; i++) {
      const a = road.pts[i], b = road.pts[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z);
      const tx = (b.x - a.x) / l, tz = (b.z - a.z) / l, rot = Math.atan2(tx, tz);
      for (const sg of [-1, 1]) for (let t = 0.6; t < l - 0.6; t += 1.2) {
        const o = road.width / 2 + 0.11;
        const x = a.x + tx * t - tz * o * sg, z = a.z + tz * t + tx * o * sg;
        if (!inRegion(x, z, towns) || heightAt(x, z) < 0.5 || onBridge(x, z) || distToRiver(x, z) < MAP.riverHalfWidth + 1) continue;
        if (polyDist(x, z, road.pts) < road.width / 2 - 0.05) continue; // inside a bend
        if (MAP.roads.some((r2, oi) => oi !== ri && polyDist(x, z, r2.pts) < r2.width / 2 + 0.8)) continue;
        if (MAP.buildings.some((bd) => Math.abs(x - bd.x) < bd.w / 2 + 0.3 && Math.abs(z - bd.z) < bd.d / 2 + 0.3)) continue;
        const g = heightAt(x, z), P = stat.at(x, z);
        const rx = tz * sg, rz = -tx * sg; // unit vector from the kerb toward the road centre
        P.cbox(x, g + 0.03, z, 0.26, 0.3, 1.16, 0xb9b3a5, M.concrete, rot); // top at g + 0.18
        _km.makeRotationZ(Math.PI / 4).premultiply(_kr.makeRotationY(rot)).setPosition(x + rx * 0.11, g + 0.16, z + rz * 0.11);
        P.add(kerbBevel, _km, 0xece6da, M.concrete);
        P.cbox(x - rx * 0.02, g + 0.181, z - rz * 0.02, 0.2, 0.006, 1.12, 0xe2ddd2, M.concrete, rot); // light top face
        // smooth pavement slab behind the kerb (1.6 m), skipped where it would meet a building / other road / water
        const sx = x - rx * 0.95, sz = z - rz * 0.95, ox = x - rx * 1.8, oz = z - rz * 1.8;
        if (heightAt(ox, oz) > 0.5 && !MAP.roads.some((r2, oi) => oi !== ri && polyDist(ox, oz, r2.pts) < r2.width / 2 + 0.3) &&
            !MAP.buildings.some((bd) => Math.abs(ox - bd.x) < bd.w / 2 + 0.45 && Math.abs(oz - bd.z) < bd.d / 2 + 0.45)) {
          P.cbox(sx, g + 0.01, sz, 1.62, 0.26, 1.18, 0xc6c0b2, M.concrete, rot); // top at g + 0.14
          P.cbox(sx, g + 0.142, sz - 0, 1.6, 0.004, 0.03, 0x8f897d, M.concrete, rot); // joint line
        }
        KERBS.push([x, z, rot, rx, rz]);
      }
    }
  });
}

/** grime / splash band: darken only near-vertical faces in the bottom `span` metres above `ground` */
function wallBaseAO(geos: THREE.BufferGeometry[], ground: number, span: number, k: number) {
  for (const g of geos) {
    const p = g.attributes.position as THREE.BufferAttribute, n = g.attributes.normal as THREE.BufferAttribute, c = g.attributes.color as THREE.BufferAttribute;
    if (!c || !n) continue;
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(n.getY(i)) > 0.3) continue;
      const t = Math.max(0, Math.min(1, (p.getY(i) - ground) / span)), f = 1 - k * (1 - t * t * (3 - 2 * t));
      c.setXYZ(i, c.getX(i) * f, c.getY(i) * f * 0.99, c.getZ(i) * f * 0.97);
    }
  }
}

// ------------------------------------------------------------------ entry
export function buildBuildings(stat: ChunkedParts, makeFadeMat: () => THREE.MeshStandardMaterial, parent: THREE.Object3D, shadows: boolean, quality: 'low' | 'medium' | 'high' = 'high'): Map<number, FadeEntry> {
  const fades = new Map<number, FadeEntry>();
  LIGHT_POOLS.length = 0; KERBS.length = 0; AWN_SHADOWS.length = 0;
  if (quality !== 'low') buildStreetFurniture(stat);
  for (let b of MAP.buildings) {
    const P = stat.at(b.x, b.z);
    const U = b.accessible ? new Parts() : P;
    if (b.style === 'barracks' || (b.style === 'warehouse' && b.region === 'military')) b = { ...b, roofColor: new THREE.Color(b.roofColor).multiplyScalar(1.45).getHex() };
    if (b.style === 'house') b = { ...b, color: WALLS[Math.floor(h1(b.id * 3.7 + 0.5) * WALLS.length)], roofColor: ROOFS[[0, 4, 1, 2, 3, 5, 6, 4, 0, 3][Math.floor(h1(b.id * 1.9 + 0.3) * 10)]] };
    if (['house', 'warehouse', 'barracks', 'shed', 'barn'].includes(b.style)) {
      const c = new THREE.Color(b.color).offsetHSL((h1(b.id * 5.3) - 0.5) * 0.03, (h1(b.id * 2.1) - 0.5) * 0.1, (h1(b.id * 8.9) - 0.5) * 0.11);
      b = { ...b, color: c.getHex() };
    }
    if (b.style === 'warehouse' && b.region === 'industrial') b = { ...b, roofColor: b.w >= 20 ? 0x3f6996 : 0x5d6b7a };
    if (b.style === 'warehouse' && b.region === 'harbor') b = { ...b, roofColor: 0x4d7189 };
    if (b.style === 'office') b = { ...b, roofColor: 0x5a6672 };
    if (b.style === 'house') { const c = new THREE.Color(b.roofColor), hsl = { h: 0, s: 0, l: 0 }; c.getHSL(hsl); c.setHSL(hsl.h + (h1(b.id * 6.1) - 0.5) * 0.03, hsl.s * (0.75 + h1(b.id * 2.7) * 0.15), Math.min(0.8, hsl.l * (0.94 + h1(b.id * 9.3) * 0.16) + 0.02)); c.lerp(new THREE.Color(0xc08a5a), 0.08); b = { ...b, roofColor: c.getHex() }; }
    const bb = new BB(b, P, U);
    const p0 = P.geos.length;
    switch (b.style) {
      case 'house': house(bb); break;
      case 'warehouse': warehouse(bb); break;
      case 'barracks': barracks(bb); break;
      case 'barn': barn(bb); break;
      case 'shed': shed(bb); break;
      case 'tower': tower(bb); break;
      case 'office': office(bb); break;
      case 'lighthouse': lighthouse(bb, P); break;
      case 'radar': radar(bb); break;
    }
    if (b.style !== 'lighthouse') { groundAO(P.geos.slice(p0), bb.gmin + (bb.f - bb.gmin) * 0.5, 2.6, 0.3); wallBaseAO(P.geos.slice(p0), bb.f - 0.05, 0.75, 0.32); }
    if (b.accessible && bb.cut < 1e8) {
      const capC = b.style === 'house' ? 0xe9e1cf : b.style === 'barracks' ? 0x9aa08a : 0xb9b6ae;
      for (const a of buildingWalls(b)) P.box(a.minX + 0.008, a.maxX - 0.008, bb.cut - 0.01, bb.cut + 0.006, a.minZ + 0.008, a.maxZ - 0.008, capC, M.concrete); // hidden inside the wall until the roof group fades
    }
    if (b.accessible) {
      const g = U.merge();
      if (g) {
        const mat = makeFadeMat();
        mat.transparent = true; mat.alphaToCoverage = false; // smooth alpha, not a coverage dither
        const mesh = new THREE.Mesh(g, mat);
        mesh.name = 'roof:' + b.id; mesh.castShadow = shadows; mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false; mesh.updateMatrix();
        parent.add(mesh);
        fades.set(b.id, { mesh, mat, value: 1, target: 1 });
      }
    }
  }
  return fades;
}
