import { palette, winter } from '../../shared/theme';
// Buildings: real geometry per style, generated from MAP.buildings. Wall slabs of accessible
// buildings are exactly the buildingWalls() collider boxes; inaccessible buildings fill exactly their
// footprint. Everything above the cut height of an accessible building (upper walls, roof,
// chimney...) goes into a per-building "fade" mesh so setRoofFade() can reveal the interior.
import * as THREE from 'three';
import { MAP, heightAt, buildingWalls, distToRoad, type Building } from '../../shared/map';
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
const ROOFS = [0xb5562f, 0x60656b, 0x3e7f7b, 0xb98f45];
const WALLS = [0xf1e4cf, 0xebe5da, 0xead7a2, 0xe8bea4, 0xcdd6d6];
const AWNINGS = [0xb8352c, 0x2e6fa8, 0x3f7f5a, 0xd9a13a];

export interface FadeEntry { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; value: number; target: number }

class BB {
  t: number; x0: number; x1: number; z0: number; z1: number; f: number; gmin: number; cut: number; oOff: number;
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
    const c = this.cut;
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
    else this.P.box(this.x0, this.x1, y0, Math.min(top, this.cut), this.z0, this.z1, col, mat);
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
  window(s: Side, a: number, y0: number, y1: number, w: number, o: { frame: number; sill?: number; shutter?: number; flower?: boolean; mull?: boolean; inner?: boolean }) {
    const O = this.oOff;
    this.side(s, a - w / 2, a + w / 2, y0, y1, O, O + 0.02, C.glass, M.glass);
    const fw = 0.08;
    this.side(s, a - w / 2 - fw, a - w / 2, y0 - fw, y1 + fw, O, O + 0.07, o.frame, M.plain);
    this.side(s, a + w / 2, a + w / 2 + fw, y0 - fw, y1 + fw, O, O + 0.07, o.frame, M.plain);
    this.side(s, a - w / 2, a + w / 2, y1, y1 + fw, O, O + 0.07, o.frame, M.plain);
    this.side(s, a - w / 2 - 0.12, a + w / 2 + 0.12, y0 - 0.12, y0, O, O + 0.15, o.sill ?? o.frame, M.plain);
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
    P.box(Math.min(pa[0], pb[0]) - 0.03, Math.max(pa[0], pb[0]) + 0.03, e[1] - thick - 0.06, e[1], Math.min(pa[2], pb[2]) - 0.03, Math.max(pa[2], pb[2]) + 0.03, underCol, M.planks);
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
  const t = 0.16;
  P.box(cx - (along === 'x' ? L : S) / 2 - 0.02, cx + (along === 'x' ? L : S) / 2 + 0.02, y0 - t, y0 + 0.02, cz - (along === 'x' ? S : L) / 2 - 0.02, cz - (along === 'x' ? S : L) / 2 + 0.06, under, M.planks);
  P.box(cx - (along === 'x' ? L : S) / 2 - 0.02, cx + (along === 'x' ? L : S) / 2 + 0.02, y0 - t, y0 + 0.02, cz + (along === 'x' ? S : L) / 2 - 0.06, cz + (along === 'x' ? S : L) / 2 + 0.02, under, M.planks);
  P.box(cx - (along === 'x' ? L : S) / 2 - 0.02, cx - (along === 'x' ? L : S) / 2 + 0.06, y0 - t, y0 + 0.02, cz - (along === 'x' ? S : L) / 2, cz + (along === 'x' ? S : L) / 2, under, M.planks);
  P.box(cx + (along === 'x' ? L : S) / 2 - 0.06, cx + (along === 'x' ? L : S) / 2 + 0.02, y0 - t, y0 + 0.02, cz - (along === 'x' ? S : L) / 2, cz + (along === 'x' ? S : L) / 2, under, M.planks);
  // ridge + hip caps (rounded tiles)
  const capC = new THREE.Color(col).multiplyScalar(0.82).getHex();
  P.beam(R0[0], Y + 0.04, R0[2], R1[0], Y + 0.04, R1[2], 0.2, capC, M.tiles, 0.14);
  for (const [c, r] of [[A, R0], [Dd, R0], [B, R1], [Cc, R1]] as [P3, P3][]) P.beam(c[0], c[1] + 0.06, c[2], r[0], r[1] + 0.06, r[2], 0.16, capC, M.tiles, 0.1);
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
  // iron brackets
  for (const al of [a - w / 2 + 0.05, a + w / 2 - 0.05]) { const p0 = pt(al, O, y - 0.5), p1 = pt(al, O + depth, y - drop); T.beam(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], 0.035, 0x2f3336, M.metal); }
}
/** low garden strip (flower bed + kerb + short picket fence) along a non-door wall, only where
 *  the strip is clear of roads, colliders, crates and other buildings (purely cosmetic, < 0.7 m) */
function garden(bb: BB, s: Side, seed: number) {
  const b = bb.b; const [r0, r1] = bb.range(s);
  const a0 = r0 + 0.4, a1 = r1 - 0.4, d0 = bb.oOff + 0.25, d1 = bb.oOff + 1.5;
  const pt = (al: number, d: number): [number, number] => (s === 'n' ? [al, bb.z0 - d] : s === 's' ? [al, bb.z1 + d] : s === 'w' ? [bb.x0 - d, al] : [bb.x1 + d, al]);
  for (let al = a0; al <= a1; al += 0.7) for (const d of [d0, (d0 + d1) / 2, d1 + 0.3]) {
    const [x, z] = pt(al, d);
    if (distToRoad(x, z) < 0.6 || heightAt(x, z) < 0.5) return;
    if (MAP.aabbs.some((q) => x > q.minX - 0.4 && x < q.maxX + 0.4 && z > q.minZ - 0.4 && z < q.maxZ + 0.4 && q.src !== -1 - b.id)) return;
    if (MAP.circles.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 0.6)) return;
    if (MAP.crates.some((c) => Math.hypot(c.pos.x - x, c.pos.z - z) < 1.8)) return;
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
}

// ------------------------------------------------------------------ styles
function house(bb: BB) {
  const { b, f, oOff } = bb;
  // 1-2 storey visual variants (footprint + colliders unchanged; upper floor fades with the roof)
  const tall = !b.accessible || h1(b.id * 2.3 + 1) > 0.5;
  const top = f + (tall ? 6.1 : b.h);
  const seed = b.id * 13.7;
  const shutter = SHUTTERS[Math.floor(h1(seed) * SHUTTERS.length)];
  bb.walls(b.color, M.plaster, top);
  // stone plinth band
  for (const s of SIDES) { const [a0, a1] = bb.range(s); bb.side(s, a0 - oOff - 0.06, a1 + oOff + 0.06, bb.gmin - 0.3, f + 0.45, oOff - 0.01, oOff + 0.06, C.stone, M.stone); }
  if (b.accessible) { // no plinth across the door opening
    // re-cover the threshold with a stone step that is flush with the floor
    const m = bb.mid(b.door), g = b.doorW / 2;
    bb.side(b.door, m - g, m + g, bb.gmin - 0.2, f + 0.06, -bb.t / 2, bb.t / 2 + 0.06, C.stoneDark, M.stone);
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
      bb.window(s, a, f + 1.05, f + 2.3, 0.95, { frame: C.trim, sill: C.stone, shutter: !aw && h1(seed + a) > 0.25 ? shutter : undefined, flower: h1(seed * 3 + a) > 0.4, mull: true });
      if (aw) awning(bb, s, a, 1.5, f + 2.55, 0.85, AWNINGS[Math.floor(h1(seed * 11 + a) * AWNINGS.length)]);
    }
    if (tall) {
      const [a0, a1] = bb.range(s);
      bb.side(s, a0 - oOff - 0.06, a1 + oOff + 0.06, f + 3.05, f + 3.25, oOff, oOff + 0.08, C.trim, M.plain); // string course
      for (const a of bb.slots(s, 2.7, 1.3, -10)) bb.window(s, a, f + 3.85, f + 5.05, 0.9, { frame: C.trim, sill: C.stone, shutter: h1(seed + a * 2) > 0.3 ? shutter : undefined, flower: h1(seed * 5 + a) > 0.6, mull: true });
    }
  }
  const ds = b.door, dm = bb.mid(ds), dg = Math.max(b.doorW, 1.2) / 2;
  bb.doorHeader(f + 2.3, top, b.color, M.plaster);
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
  // downpipe
  bb.box(bb.x1 + oOff, bb.x1 + oOff + 0.1, f + 0.4, top, bb.z1 + oOff - 0.1, bb.z1 + oOff, 0x6e6a62, M.metal);
  // roof: hip (default) or gable with plaster gable ends
  const ov = 0.55;
  const W = b.w + oOff * 2 + ov * 2, D = b.d + oOff * 2 + ov * 2;
  const rise = Math.min(W, D) * 0.36;
  let R: { Y: number };
  if (b.id % 3 === 1) {
    const axis: 'x' | 'z' = b.w >= b.d ? 'x' : 'z';
    const L = (axis === 'x' ? b.w : b.d) + oOff * 2, Wd = (axis === 'x' ? b.d : b.w) + oOff * 2, rs = Wd * 0.42;
    profileRoof(bb.U, b.x, b.z, axis, L + ov * 2, [[-(Wd / 2 + ov), top - ov * 0.42], [0, top + rs], [Wd / 2 + ov, top - ov * 0.42]], b.roofColor, M.tiles, 0.14, C.woodDark);
    for (const sgn of [-1, 1]) gableEnd(bb.U, b.x, b.z, axis, sgn * (L / 2 - 0.01), [[-Wd / 2, top], [0, top + rs - 0.05], [Wd / 2, top]], sgn * 0.5, b.color, M.plaster);
    R = { Y: top + rs };
  } else R = hipRoof(bb.U, b.x, b.z, W, D, top + 0.02, rise, b.roofColor, M.tiles, C.woodDark);
  // chimney
  const chx = b.x + (h1(seed + 1) > 0.5 ? 1 : -1) * b.w * 0.22, chz = b.z + (h1(seed + 2) > 0.5 ? 1 : -1) * b.d * 0.18;
  bb.U.box(chx - 0.36, chx + 0.36, top, R.Y + 0.55, chz - 0.36, chz + 0.36, 0x9c6b52, M.brick);
  bb.U.box(chx - 0.44, chx + 0.44, R.Y + 0.55, R.Y + 0.68, chz - 0.44, chz + 0.44, C.stoneDark, M.stone);
  bb.U.box(chx - 0.2, chx + 0.2, R.Y + 0.68, R.Y + 0.85, chz - 0.2, chz + 0.2, 0x5b5550, M.metal);
  // small garden on one or two non-door sides
  for (const s2 of SIDES) if (s2 !== b.door && h1(seed * 5 + s2.charCodeAt(0)) > 0.45) garden(bb, s2, seed + s2.charCodeAt(0));
  if (b.accessible) houseInterior(bb);
}

function interiorBack(bb: BB): Side { return ({ n: 's', s: 'n', e: 'w', w: 'e' } as Record<Side, Side>)[bb.b.door]; }
function sideNeighbours(s: Side): Side[] { return s === 'n' || s === 's' ? ['e', 'w'] : ['n', 's']; }

function houseInterior(bb: BB) {
  const { b, f } = bb;
  const I = -bb.t / 2;
  bb.floor(0x9a6f45, M.planks);
  const back = interiorBack(bb);
  const [a0, a1] = bb.range(back);
  // shelf unit against the back wall
  const sa = a0 + 0.6, sb = Math.min(a1 - 0.6, sa + 1.8);
  bb.side(back, sa, sb, f, f + 1.9, I - 0.45, I, C.woodDark, M.planks);
  for (let k = 0; k < 4; k++) {
    const y = f + 0.35 + k * 0.42;
    bb.side(back, sa + 0.05, sb - 0.05, y, y + 0.04, I - 0.47, I - 0.02, C.wood, M.planks);
    for (let j = 0; j < 4; j++) {
      const c = [0x8a3b2c, 0x3d5d7a, 0xc9a86a, 0x55704a][(k + j) % 4];
      const xa = sa + 0.15 + j * ((sb - sa - 0.3) / 4);
      bb.side(back, xa, xa + 0.22, y + 0.04, y + 0.2 + h1(k * 4 + j + b.id) * 0.12, I - 0.38, I - 0.1, c, M.plain);
    }
  }
  // table + benches against a side wall (stay within 0.7 m of the wall)
  const sides = sideNeighbours(back);
  const sw = sides[b.id % 2];
  const [c0, c1] = bb.range(sw);
  const backFar = back === 'n' || back === 'w';
  const ta = backFar ? c0 + 0.7 : c1 - 2.1, tb = ta + 1.4;
  bb.side(sw, ta, tb, f + 0.72, f + 0.78, I - 0.7, I - 0.05, C.wood, M.planks);
  for (const la of [ta + 0.08, tb - 0.14]) for (const ld of [I - 0.65, I - 0.15]) bb.side(sw, la, la + 0.06, f, f + 0.72, ld, ld + 0.06, C.woodDark, M.plain);
  bb.side(sw, ta + 0.3, ta + 0.42, f + 0.78, f + 1.0, I - 0.45, I - 0.33, 0xd9d2c0, M.plain);  // jug
  bb.side(sw, ta + 0.7, ta + 0.95, f + 0.78, f + 0.83, I - 0.5, I - 0.25, 0xc8a24a, M.metal); // plate
  // crates + barrel in the other back corner
  const other = sides[(b.id + 1) % 2];
  const [o0, o1] = bb.range(other);
  const oa = backFar ? o0 + 0.25 : o1 - 0.95;
  bb.side(other, oa, oa + 0.7, f, f + 0.7, I - 0.7, I - 0.02, 0x9a7448, M.vplanks);
  bb.side(other, oa + 0.05, oa + 0.6, f + 0.7, f + 1.15, I - 0.62, I - 0.08, 0x8a6440, M.vplanks);
  // rug
  const rx = (bb.x0 + bb.x1) / 2, rz = (bb.z0 + bb.z1) / 2;
  bb.P.box(rx - b.w * 0.25, rx + b.w * 0.25, heightAt(rx, rz) + 0.04, heightAt(rx, rz) + 0.06, rz - b.d * 0.22, rz + b.d * 0.22, 0x8e3a2e, M.cloth);
  bb.P.box(rx - b.w * 0.2, rx + b.w * 0.2, heightAt(rx, rz) + 0.06, heightAt(rx, rz) + 0.065, rz - b.d * 0.17, rz + b.d * 0.17, 0xc6964a, M.cloth);
  // picture frame on the side wall
  bb.side(other, (o0 + o1) / 2 - 0.4, (o0 + o1) / 2 + 0.4, f + 1.5, f + 2.1, I - 0.04, I, 0x6b4a2a, M.plain);
  bb.side(other, (o0 + o1) / 2 - 0.32, (o0 + o1) / 2 + 0.32, f + 1.57, f + 2.03, I - 0.05, I - 0.04, 0x7f9fb0, M.plain);
  // ceiling beams (upper / fade group)
  const top = f + b.h;
  const along: 'x' | 'z' = b.w >= b.d ? 'z' : 'x';
  const n = Math.floor((along === 'z' ? b.w : b.d) / 1.6);
  for (let i = 1; i < n; i++) {
    if (along === 'z') { const x = bb.x0 + (b.w * i) / n; bb.U.box(x - 0.1, x + 0.1, top - 0.35, top - 0.1, bb.z0, bb.z1, C.woodDark, M.planks); }
    else { const z = bb.z0 + (b.d * i) / n; bb.U.box(bb.x0, bb.x1, top - 0.35, top - 0.1, z - 0.1, z + 0.1, C.woodDark, M.planks); }
  }
  // ceiling (under-roof board, part of the fade group)
  bb.U.box(bb.x0, bb.x1, top - 0.1, top, bb.z0, bb.z1, 0xd9cdb4, M.planks);
}

function warehouse(bb: BB) {
  const { b, f, oOff } = bb;
  const military = b.region === 'military';
  const top = f + b.h;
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
    profileRoof(bb.U, b.x, b.z, axis, L + ov * 2, prof, b.roofColor, axis === 'x' ? M.corrX : M.corrZ, 0.12, 0x4a4f45);
    // hangar silhouette: raised arch ribs every ~2.2 m + big end-frame arches + roof vents on the crown
    const ribC = new THREE.Color(b.roofColor).multiplyScalar(0.72).getHex();
    const nR = Math.max(2, Math.round((L + ov * 2) / 2.2));
    for (let i = 0; i <= nR; i++) {
      const al = -(L + ov * 2) / 2 + ((L + ov * 2) * i) / nR;
      const big = i === 0 || i === nR;
      for (let k = 0; k < prof.length - 1; k++) {
        const [c0, y0] = prof[k], [c1, y1] = prof[k + 1], s0 = big ? 1.03 : 1.012;
        const A = axis === 'x' ? [b.x + al, top - 0.15 + (y0 - top + 0.15) * s0 + 0.04, b.z + c0 * s0] : [b.x + c0 * s0, top - 0.15 + (y0 - top + 0.15) * s0 + 0.04, b.z + al];
        const B2 = axis === 'x' ? [b.x + al, top - 0.15 + (y1 - top + 0.15) * s0 + 0.04, b.z + c1 * s0] : [b.x + c1 * s0, top - 0.15 + (y1 - top + 0.15) * s0 + 0.04, b.z + al];
        bb.U.beam(A[0], A[1], A[2], B2[0], B2[1], B2[2], big ? 0.34 : 0.14, big ? 0x4a4f45 : ribC, M.metal, big ? 0.3 : 0.1);
      }
    }
    for (let i = 1; i < 4; i++) { const al = -L / 2 + (L * i) / 4; const vx = axis === 'x' ? b.x + al : b.x, vz = axis === 'x' ? b.z : b.z + al; bb.U.cyl(vx, top + rise - 0.1, vz, 0.32, 0.42, 0.55, 10, 0x8d9296, M.metal); bb.U.cyl(vx, top + rise + 0.45, vz, 0.4, 0.35, 0.18, 10, 0x6d7378, M.metal); }
  } else {
    const rise = Wd * 0.13;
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
  // hanging lights (fade group)
  const top = f + b.h;
  for (let i = 0; i < 3; i++) {
    const x = bb.x0 + (b.w * (i + 1)) / 4, z = b.z;
    bb.U.box(x - 0.02, x + 0.02, top - 1.2, top, z - 0.02, z + 0.02, C.black, M.metal);
    bb.U.cyl(x, top - 1.45, z, 0.1, 0.35, 0.25, 10, 0x4b5257, M.metal);
    bb.U.cyl(x, top - 1.47, z, 0.28, 0.28, 0.02, 10, C.lamp, M.lamp);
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
  const top = f + b.h;
  bb.walls(b.color, M.planks, top);
  for (const s of SIDES) { const [a0, a1] = bb.range(s); bb.side(s, a0 - oOff - 0.08, a1 + oOff + 0.08, bb.gmin - 0.3, f + 0.55, oOff - 0.01, oOff + 0.08, C.concrete, M.concrete); }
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
  profileRoof(bb.U, b.x, b.z, axis, L + ov * 2, qp, b.roofColor, axis === 'x' ? M.corrX : M.corrZ, 0.12, 0x3d4232);
  for (const sgn of [-1, 1]) gableEnd(bb.U, b.x, b.z, axis, sgn * (L / 2 - 0.01), qe, sgn * 0.5, b.color, M.planks);
  {
    const nR = Math.max(2, Math.round((L + ov * 2) / 2.0)), ribC = new THREE.Color(b.roofColor).multiplyScalar(0.7).getHex();
    for (let i = 0; i <= nR; i++) {
      const al = -(L + ov * 2) / 2 + ((L + ov * 2) * i) / nR;
      for (let k = 0; k < qp.length - 1; k++) {
        const [c0, y0] = qp[k], [c1, y1] = qp[k + 1];
        const A = axis === 'x' ? [b.x + al, y0 + 0.05, b.z + c0 * 1.01] : [b.x + c0 * 1.01, y0 + 0.05, b.z + al];
        const B2 = axis === 'x' ? [b.x + al, y1 + 0.05, b.z + c1 * 1.01] : [b.x + c1 * 1.01, y1 + 0.05, b.z + al];
        bb.U.beam(A[0], A[1], A[2], B2[0], B2[1], B2[2], 0.12, ribC, M.metal, 0.08);
      }
    }
    // roof vent cowls on the crown
    for (const f of [-0.3, 0.3]) { const vx = axis === 'x' ? b.x + L * f : b.x, vz = axis === 'x' ? b.z : b.z + L * f; bb.U.cyl(vx, top + rise - 0.1, vz, 0.22, 0.3, 0.5, 10, 0x8d9296, M.metal); bb.U.cyl(vx, top + rise + 0.4, vz, 0.32, 0.26, 0.14, 10, 0x6d7378, M.metal); }
  }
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
    bb.U.box(bb.x0, bb.x1, top - 0.1, top, bb.z0, bb.z1, 0x9aa08a, M.planks);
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
  else bb.P.box(bb.x0, bb.x1, bb.gmin - 0.3, top, bb.z0, bb.z1, b.color, wallMat);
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
    bb.U.box(bb.x0, bb.x1, top - 0.08, top, bb.z0, bb.z1, 0x9c8a6a, M.planks);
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
  P.box(bb.x0, bb.x1, bb.gmin - 0.3, top, bb.z0, bb.z1, b.color, M.concrete);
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
  P.box(bb.x0, bb.x1, bb.gmin - 0.5, top, bb.z0, bb.z1, b.color, M.concrete);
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

// ------------------------------------------------------------------ entry
// Merge porch ornaments into the building's existing static and roof-fade batches.
function decoratePorch(bb: BB) {
  const { P, U, b, f } = bb;
  const ns = b.door === 's' || b.door === 'n';
  const sign = b.door === 's' || b.door === 'e' ? 1 : -1;
  const point = (along: number, out: number) => ({
    x: b.x + (ns ? along : sign * (b.w / 2 + out)),
    z: b.z + (ns ? sign * (b.d / 2 + out) : along),
  });
  const red = 0xc92238, green = 0x146044, gold = 0xffc044, iron = 0x25313d;
  const offset = Math.min((ns ? b.w : b.d) / 2 - 0.65, bb.doorHalf() + 1.1);
  const wall = point(-offset, bb.oOff + 0.22);
  const wreath = new THREE.TorusGeometry(0.41, 0.13, 6, 16);
  if (!ns) wreath.rotateY(Math.PI / 2);
  U.add(wreath.translate(wall.x, f + 1.94, wall.z), null, green, M.leaf);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    const p = point(-offset + Math.sin(a) * 0.41, bb.oOff + 0.35);
    U.cbox(p.x, f + 1.94 + Math.cos(a) * 0.41, p.z, 0.13, 0.13, 0.13, i % 2 ? gold : red, M.gold);
  }
  for (const side of [-1, 1]) {
    const p = point(-offset + side * 0.13, bb.oOff + 0.38);
    U.cbox(p.x, f + 1.53, p.z, ns ? 0.27 : 0.13, 0.21, ns ? 0.13 : 0.27, red, M.cloth);
  }
  const { x, z } = point(offset, 0.72);
  P.cyl(x, f - 0.65, z, 0.07, 0.12, 2.35, 8, iron, M.metal);
  P.cyl(x, f + 1.64, z, 0.28, 0.18, 0.13, 6, iron, M.metal);
  P.cyl(x, f + 1.77, z, 0.23, 0.19, 0.43, 6, 0xffb34b, M.lamp);
  P.cyl(x, f + 2.2, z, 0.07, 0.34, 0.23, 6, red, M.metal);
  P.cyl(x, f + 2.28, z, 0.05, 0.27, 0.18, 6, palette.snow.surface, M.plain);

  // Little paired parcels, tied crosswise with gold ribbon. No pickup glow or rarity beam.
  for (const i of [0, 1]) {
    const p = point(-offset + i * 0.62, 0.72 + i * 0.24);
    const r = i ? 0.42 : 0.67, y = heightAt(p.x, p.z) + r / 2;
    P.cbox(p.x, y, p.z, r, r, r, i ? green : red, M.cloth);
    P.cbox(p.x, y, p.z, 0.1, r + 0.02, r + 0.02, gold, M.gold);
    P.cbox(p.x, y, p.z, r + 0.02, r + 0.02, 0.1, gold, M.gold);
    for (const s of [-1, 1]) P.add(new THREE.TorusGeometry(0.09, 0.027, 4, 8)
      .translate(p.x + s * 0.09, y + r / 2 + 0.08, p.z), null, gold, M.gold);
  }
  const cane = point(offset + 0.52, 0.79);
  for (let i = 0; i < 10; i++) P.cyl(cane.x, f - 0.3 + i * 0.16, cane.z, 0.078, 0.078, 0.16, 8, i % 2 ? red : 0xfffafa, M.paint);
  for (let i = 0; i < 8; i++) {
    const arc = new THREE.TorusGeometry(0.23, 0.078, 6, 3, Math.PI / 8);
    arc.rotateZ(i * Math.PI / 8).translate(cane.x - 0.23, f + 1.3, cane.z);
    P.add(arc, null, i % 2 ? red : 0xfffafa, M.paint);
  }
}

export function buildBuildings(stat: ChunkedParts, makeFadeMat: () => THREE.MeshStandardMaterial, parent: THREE.Object3D, shadows: boolean): Map<number, FadeEntry> {
  const fades = new Map<number, FadeEntry>();
  for (let b of MAP.buildings) {
    const P = stat.at(b.x, b.z);
    const U = b.accessible ? new Parts() : P;
    if (b.style === 'barracks' || (b.style === 'warehouse' && b.region === 'military')) b = { ...b, roofColor: new THREE.Color(b.roofColor).multiplyScalar(1.45).getHex() };
    if (b.style === 'house') b = { ...b, color: WALLS[Math.floor(h1(b.id * 3.7 + 0.5) * WALLS.length)], roofColor: ROOFS[[0, 0, 1, 2, 3, 0, 1, 2, 0, 3][Math.floor(h1(b.id * 1.9 + 0.3) * 10)]] };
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
    if (winter && b.style !== 'lighthouse' && b.style !== 'radar') decoratePorch(bb);
    if (b.style !== 'lighthouse') groundAO(P.geos.slice(p0), bb.gmin + (bb.f - bb.gmin) * 0.5, 2.6, 0.34);
    if (b.accessible) {
      const g = U.merge();
      if (g) {
        const mat = makeFadeMat();
        mat.transparent = true;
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
