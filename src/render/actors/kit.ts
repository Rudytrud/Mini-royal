// Costume-part authoring kit. Parts are authored in the base character's MODEL space
// (rest pose, glTF units: feet at y=0, front = +Z, ~2.2 units tall) and tagged with the bone
// they should follow. The template builder later converts them to bone-local space and merges
// all parts of one bone into a single vertex-colored mesh (1 draw call per bone).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export type V3 = [number, number, number];
export interface Xf { p?: V3; r?: V3; s?: V3 | number }
export type Glow = boolean | 'halo';
export interface Part { bone: string; geo: THREE.BufferGeometry; glow: boolean; halo?: boolean; noOutline?: boolean }

/** darkest allowed albedo (sRGB HSL lightness) and the hue/saturation dark values get tinted toward */
export const DARK_FLOOR = 0.2;
const _dark = { h: 0.62, s: 0.18 };
/** set the per-fighter hue that near-black values are lifted into (charcoal-blue, deep violet, gunmetal...) */
export function setDarkTint(h: number, s: number) { _dark.h = h; _dark.s = s; }
const _hsl = { h: 0, s: 0, l: 0 };
/** no pure black: lift any color darker than DARK_FLOOR to the floor, hue-tinted */
export function liftDark(hex: number): number {
  _c.setHex(hex, THREE.SRGBColorSpace); _c.getHSL(_hsl, THREE.SRGBColorSpace);
  if (_hsl.l >= DARK_FLOOR) return hex;
  const k = _hsl.l / DARK_FLOOR; // keep a little of the original ordering among darks
  const sat = _hsl.s > 0.3 ? _hsl.s : _dark.s, h = _hsl.s > 0.3 ? _hsl.h : _dark.h;
  _c.setHSL(h, sat, DARK_FLOOR + k * 0.03, THREE.SRGBColorSpace);
  return _c.getHex(THREE.SRGBColorSpace);
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
const _c = new THREE.Color();

export function xfMatrix(t?: Xf, out = new THREE.Matrix4()): THREE.Matrix4 {
  const p = t?.p ?? [0, 0, 0], r = t?.r ?? [0, 0, 0];
  const s = t?.s === undefined ? [1, 1, 1] : typeof t.s === 'number' ? [t.s, t.s, t.s] : t.s;
  _e.set(r[0], r[1], r[2]); _q.setFromEuler(_e);
  return out.compose(_v.set(p[0], p[1], p[2]), _q, _s.set(s[0], s[1], s[2]));
}

/** normalize a geometry to non-indexed position/normal/color only */
export function prep(geo: THREE.BufferGeometry, color: number, m?: THREE.Matrix4): THREE.BufferGeometry {
  let g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  if (m) g.applyMatrix4(m);
  _c.set(liftDark(color)); // hex → linear working space
  const n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.groups.length = 0;
  return g;
}

export class Kit {
  parts: Part[] = [];
  /** while true, added parts get no inverted-hull outline (feathers, fringes) */
  noOutline = false;
  add(bone: string, geo: THREE.BufferGeometry, color: number, t?: Xf, glow: Glow = false): this {
    const g = prep(geo, color, xfMatrix(t, _m));
    g.computeBoundingSphere();
    // tiny accessories (buttons, pupils, buckles) read cleaner without a hull
    const tiny = g.boundingSphere!.radius < 0.075;
    this.parts.push({ bone, geo: g, glow: glow === true, halo: glow === 'halo', noOutline: this.noOutline || tiny });
    return this;
  }
  /** build parts without outlines */
  bare(fn: () => void) { const o = this.noOutline; this.noOutline = true; fn(); this.noOutline = o; return this; }
  box(bone: string, w: number, h: number, d: number, color: number, t?: Xf, rad = 0.035, glow = false) {
    const r = Math.min(rad, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3);
    return this.add(bone, r > 0.004 ? new RoundedBoxGeometry(w, h, d, r > 0.05 ? 2 : 1, r) : new THREE.BoxGeometry(w, h, d), color, t, glow);
  }
  sphere(bone: string, r: number, color: number, t?: Xf, seg = 14, glow = false, phi?: [number, number], theta?: [number, number]) {
    return this.add(bone, new THREE.SphereGeometry(r, seg, Math.max(6, Math.round(seg * 0.7)), phi?.[0] ?? 0, phi?.[1] ?? Math.PI * 2, theta?.[0] ?? 0, theta?.[1] ?? Math.PI), color, t, glow);
  }
  cyl(bone: string, rt: number, rb: number, h: number, color: number, t?: Xf, seg = 12, open = false, glow = false) {
    return this.add(bone, new THREE.CylinderGeometry(rt, rb, h, seg, 1, open), color, t, glow);
  }
  cone(bone: string, r: number, h: number, color: number, t?: Xf, seg = 10) {
    return this.add(bone, new THREE.ConeGeometry(r, h, seg), color, t);
  }
  capsule(bone: string, r: number, len: number, color: number, t?: Xf, seg = 8) {
    return this.add(bone, new THREE.CapsuleGeometry(r, len, 3, seg), color, t);
  }
  torus(bone: string, R: number, r: number, color: number, t?: Xf, arc = Math.PI * 2, seg = 20) {
    return this.add(bone, new THREE.TorusGeometry(R, r, 7, seg, arc), color, t);
  }
  lathe(bone: string, pts: [number, number][], color: number, t?: Xf, seg = 16, glow = false) {
    return this.add(bone, new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg), color, t, glow);
  }
  /** extruded 2D outline (x,y) with depth along z, centered on z */
  extrude(bone: string, pts: [number, number][], depth: number, color: number, t?: Xf, bevel = 0.015, glow: Glow = false) {
    const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 6 });
    g.translate(0, 0, -depth / 2);
    return this.add(bone, g, color, t, glow);
  }
  /** both sides: calls fn(sign) with sign = +1 (left, +x) and -1 (right, -x) */
  sym(fn: (s: 1 | -1, side: 'l' | 'r') => void) { fn(1, 'l'); fn(-1, 'r'); return this; }
}
