// Prop-kit modelling helpers: bevelled boxes, extruded side profiles (vehicle bodies), wheels,
// weathering + exact footprint fitting. Everything writes into a geom.ts `Parts` accumulator
// (position / normal / color / aMat) so finished models merge into the shared uber material.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Parts, M, h1 } from '../geom';

export { Parts, M, h1 };
export type Col = number;
/** aMat code for vehicle glazing (uber.ts final branch, code 30: glossy dark glass + sky-reflection strip) */
export const VGLASS_MAT = 30; // (23-26 are taken by the buildings agent)

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
const UP = new THREE.Vector3(0, 1, 0);

/** chamfered ("bevelled") box centred at (x,y,z) of size sx,sy,sz with edge radius r */
export function rbox(P: Parts, x: number, y: number, z: number, sx: number, sy: number, sz: number, r: number, col: Col, mat: number, rotY = 0) {
  r = Math.min(r, sx / 2 - 1e-3, sy / 2 - 1e-3, sz / 2 - 1e-3);
  if (r <= 0.004) { P.cbox(x, y, z, sx, sy, sz, col, mat, rotY); return; }
  const g = new RoundedBoxGeometry(sx, sy, sz, 1, r);
  _q.setFromAxisAngle(UP, rotY);
  _m.compose(_v.set(x, y, z), _q, _s.set(1, 1, 1));
  P.add(g, _m, col, mat); g.dispose();
}
/** rbox from min/max corners */
export function rb(P: Parts, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, r: number, col: Col, mat: number) {
  rbox(P, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, r, col, mat);
}

/** Extrude a side profile (points in X/Y, any winding) across Z, centred on z=zc, total width W.
 *  The flat side faces carry the exact profile; the bevel rounds the silhouette by `bev`. */
export function extrude(P: Parts, pts: [number, number][], W: number, bev: number, col: Col, mat: number, zc = 0, curve = 6) {
  const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const depth = Math.max(0.005, W - 2 * bev);
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: bev > 0, bevelThickness: bev, bevelSize: bev, bevelSegments: 1, curveSegments: curve });
  g.translate(0, 0, zc - depth / 2);
  P.add(g, null, col, mat); g.dispose();
}
/** a flat polygon panel (e.g. window) on a side face at z = zf, extruded `t` outward (sign of zf) */
export function panel(P: Parts, pts: [number, number][], zf: number, t: number, col: Col, mat: number) {
  const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(sh, { depth: t, bevelEnabled: false });
  g.translate(0, 0, zf >= 0 ? zf : zf - t);
  P.add(g, null, col, mat); g.dispose();
}
/** shrink a polygon toward its centroid by absolute inset (approximate, for convex outlines) */
export function inset(pts: [number, number][], d: number): [number, number][] {
  let cx = 0, cy = 0; for (const [x, y] of pts) { cx += x; cy += y; } cx /= pts.length; cy /= pts.length;
  return pts.map(([x, y]) => { const dx = x - cx, dy = y - cy, l = Math.hypot(dx, dy) || 1; return [x - (dx / l) * d, y - (dy / l) * d]; });
}
/** semicircular arch points (for wheel-arch cut-outs in a bottom edge), from x+r to x-r over the top */
export function arch(cx: number, cy: number, r: number, n = 8, reverse = false): [number, number][] {
  const o: [number, number][] = [];
  for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI; o.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
  return reverse ? o.reverse() : o;
}
/** slab lying on the segment A->B in the X/Y plane (thickness t, width along Z), e.g. a windscreen */
export function slab(P: Parts, ax: number, ay: number, bx: number, by: number, t: number, wz: number, col: Col, mat: number, zc = 0, off = 0) {
  const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy);
  const nx = dy / l, ny = -dx / l; // right-hand normal of A->B
  P.beam(ax + nx * off, ay + ny * off, zc, bx + nx * off, by + ny * off, zc, t, col, mat, wz);
}

/** chunky toy-like wheel: lathed tyre with rounded shoulders (smooth normals), dished rim + hub; axis along Z, centre (x, y, z) */
export function wheel(P: Parts, x: number, z: number, r: number, tw: number, rimCol: Col = 0x9da2a6, seg = 18, y = r, detail = true) {
  tw *= 1.12;
  const side = Math.sign(z) || 1, hw = tw / 2, ri = r * 0.6, sh2 = Math.min(r * 0.22, hw * 0.55);
  const prof: THREE.Vector2[] = [];
  // cross-section (radius, axial) from inner bead on one side, around the rounded tread, to the other bead
  prof.push(new THREE.Vector2(ri, -hw * 0.92));
  for (let i = 0; i <= 4; i++) { const t = (i / 4) * Math.PI / 2; prof.push(new THREE.Vector2(r - sh2 + sh2 * Math.sin(t), -hw + sh2 - sh2 * Math.cos(t))); }
  for (let i = 0; i <= 4; i++) { const t = (i / 4) * Math.PI / 2; prof.push(new THREE.Vector2(r - sh2 + sh2 * Math.cos(t), hw - sh2 + sh2 * Math.sin(t))); }
  prof.push(new THREE.Vector2(ri, hw * 0.92));
  const g = new THREE.LatheGeometry(prof, seg); // axis Y
  g.rotateX(Math.PI / 2); g.translate(x, y, z);
  P.add(g, null, 0x1e1f21, M.plain); g.dispose();
  // sidewall disc (outer) slightly recessed + dished rim + hub
  const sw = new THREE.CylinderGeometry(ri * 1.02, ri * 1.02, tw * 0.9, seg); sw.rotateX(Math.PI / 2); sw.translate(x, y, z); P.add(sw, null, 0x2a2b2e, M.plain); sw.dispose();
  const rim = new THREE.CylinderGeometry(r * 0.5, r * 0.56, 0.04, seg); rim.rotateX(Math.PI / 2); rim.translate(x, y, z + side * (tw * 0.45 + 0.005)); P.add(rim, null, rimCol, M.metal); rim.dispose();
  if (detail) {
    const hub = new THREE.CylinderGeometry(r * 0.18, r * 0.24, 0.06, 10); hub.rotateX(Math.PI / 2); hub.translate(x, y, z + side * (tw * 0.45 + 0.03)); P.add(hub, null, new THREE.Color(rimCol).multiplyScalar(0.6).getHex(), M.metal); hub.dispose();
  }
}
/** dark wheel-well liner (half tube) so arches read as cut-outs and not see-through */
export function wheelWell(P: Parts, x: number, r: number, zc: number, W: number, y = r) {
  P.box(x - r * 0.98, x + r * 0.98, y - r * 0.2, y + r * 1.02, zc - W / 2, zc + W / 2, 0x141415, M.plain);
}

/** weathering: lower dust band + overall slight desaturation toward `dust` */
export function weather(P: Parts, from: number, y0: number, y1: number, dust: Col, amt: number, overall = 0) {
  const dc = new THREE.Color(dust);
  for (let gi = from; gi < P.geos.length; gi++) {
    const g = P.geos[gi], p = g.attributes.position as THREE.BufferAttribute, c = g.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const t = Math.max(0, Math.min(1, (p.getY(i) - y0) / (y1 - y0)));
      const k = amt * (1 - t) * (1 - t) + overall;
      c.setXYZ(i, c.getX(i) + (dc.r - c.getX(i)) * k, c.getY(i) + (dc.g - c.getY(i)) * k, c.getZ(i) + (dc.b - c.getZ(i)) * k);
    }
  }
}

/** Scale + translate a finished model so its bounding box is exactly x∈[-w/2,w/2], y∈[0,h], z∈[-d/2,d/2]. */
export function fitTo(g: THREE.BufferGeometry, w: number, d: number, h: number): THREE.BufferGeometry {
  g.computeBoundingBox();
  const b = g.boundingBox!;
  const sx = w / (b.max.x - b.min.x), sy = h / (b.max.y - b.min.y), sz = d / (b.max.z - b.min.z);
  g.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
  g.scale(sx, sy, sz);
  // non-uniform scale: renormalise
  if (Math.abs(sx - sy) > 1e-3 || Math.abs(sx - sz) > 1e-3) {
    const n = g.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < n.count; i++) { _v.set(n.getX(i) / sx, n.getY(i) / sy, n.getZ(i) / sz).normalize(); n.setXYZ(i, _v.x, _v.y, _v.z); }
  }
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

/** shade a colour by k (multiplicative) */
export const sh = (c: Col, k: number) => new THREE.Color(c).multiplyScalar(k).getHex();
/** deterministic pick */
export const pick = <T,>(arr: T[], s: number) => arr[Math.floor(h1(s) * arr.length) % arr.length];
