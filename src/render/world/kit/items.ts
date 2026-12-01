// Procedural non-vehicle kit models: urban street furniture, military dressing, industrial /
// harbour props and field/woodland props. Each builder draws in a local frame sized to its
// PROP_SPECS footprint (w along X, d along Z, ground y=0, top y=h) — kit/index.ts then fits the
// bounding box exactly onto the collider. Bevelled edges, wear tints, stencils and small details.
import * as THREE from 'three';
import { Parts, M, h1, rbox, rb, extrude, wheel, weather, sh, pick } from './util';
import { facetedRock, displace } from '../geom';

/** sandbag: squashed sphere 0.64 x 0.3 x 0.46, centred */
const sandbagGeo = (() => { const g = new THREE.SphereGeometry(0.5, 8, 5); g.scale(0.64, 0.3, 0.46); return g; })();
const STEEL = 0x5b6166, DARK = 0x232426, OLIVE = 0x56603f, OLIVE_D = 0x454d33, WOOD = 0x9a7448, CONC = 0xb3aea4;

// ------------------------------------------------------------------ shared sub-assemblies
function pallet(P: Parts, x: number, y: number, z: number, w = 1.2, d = 1.0, col = 0xa98456) {
  const fr = sh(col, 0.8);
  for (const zz of [-d / 2 + 0.06, 0, d / 2 - 0.06]) P.box(x - w / 2, x + w / 2, y, y + 0.09, z + zz - 0.05, z + zz + 0.05, fr, M.planks);
  const n = 7;
  for (let i = 0; i < n; i++) { const xx = x - w / 2 + 0.05 + ((w - 0.1) * i) / (n - 1); P.box(xx - 0.055, xx + 0.055, y + 0.09, y + 0.13, z - d / 2, z + d / 2, sh(col, 0.9 + h1(i * 3.1 + x) * 0.2), M.planks); }
  for (const xx of [-w / 2 + 0.06, w / 2 - 0.06]) P.box(x + xx - 0.05, x + xx + 0.05, y + 0.0, y + 0.03, z - d / 2, z + d / 2, fr, M.planks);
}
function drum(P: Parts, x: number, y: number, z: number, r: number, h: number, col: number, detail: boolean, dent = 0) {
  P.cyl(x, y, z, r, r * (1 - dent), h, 14, col, M.metal);
  const rim = sh(col, 0.7);
  for (const t of [0.0, 0.33, 0.66, 1.0]) P.cyl(x, y + h * t - 0.025, z, r + 0.012, r + 0.012, 0.05, 14, rim, M.metal);
  if (detail) { P.cyl(x + r * 0.45, y + h, z + r * 0.2, 0.045, 0.045, 0.03, 8, 0x4a4a4a, M.metal); P.cyl(x - r * 0.5, y + h, z - r * 0.1, 0.03, 0.03, 0.02, 6, 0x4a4a4a, M.metal); }
  // rust ring at the base
  P.cyl(x, y, z, r + 0.004, r + 0.004, h * 0.12, 14, 0x6a3a22, M.metal);
}
function militaryCrate(P: Parts, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, col: number, seed: number, detail: boolean) {
  rb(P, x0, x1, y0, y1, z0, z1, 0.035, col, M.vplanks);
  const fr = sh(col, 0.72);
  // end battens + lid rim
  for (const x of [x0, x1 - 0.06]) P.box(x - 0.005, x + 0.065, y0, y1, z0 - 0.01, z1 + 0.01, fr, M.planks);
  P.box(x0, x1, y1 - 0.05, y1 + 0.005, z0 - 0.008, z1 + 0.008, fr, M.planks);
  if (detail) {
    // rope handles on the ends, yellow stencil band + text blocks
    for (const x of [x0 - 0.02, x1 + 0.0]) P.box(x, x + 0.02, (y0 + y1) / 2 - 0.03, (y0 + y1) / 2 + 0.03, (z0 + z1) / 2 - 0.12, (z0 + z1) / 2 + 0.12, 0x2a2b2d, M.metal);
    const zf = z1 + 0.004, cx = (x0 + x1) / 2;
    P.box(cx - (x1 - x0) * 0.3, cx + (x1 - x0) * 0.3, y1 - 0.16, y1 - 0.12, zf - 0.002, zf + 0.002, 0xe0c060, M.paint);
    for (let k = 0; k < 3; k++) { const w = 0.06 + h1(seed + k) * 0.1, xs = cx - 0.25 + k * 0.18; P.box(xs, xs + w, y0 + 0.12, y0 + 0.2, zf - 0.002, zf + 0.002, 0xe8e2c8, M.paint); }
  }
}
function woodCrate(P: Parts, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, seed: number) {
  const col = pick([0xa27a4c, 0x94703f, 0xb08654], seed), fr = sh(col, 0.7), t = 0.07;
  P.box(x0 + 0.04, x1 - 0.04, y0 + 0.04, y1 - 0.04, z0 + 0.04, z1 - 0.04, col, M.vplanks);
  for (const y of [y0, y1 - t]) { P.box(x0, x1, y, y + t, z0, z0 + t, fr, M.planks); P.box(x0, x1, y, y + t, z1 - t, z1, fr, M.planks); P.box(x0, x0 + t, y, y + t, z0, z1, fr, M.planks); P.box(x1 - t, x1, y, y + t, z0, z1, fr, M.planks); }
  for (const x of [x0, x1 - t]) for (const z of [z0, z1 - t]) P.box(x, x + t, y0, y1, z, z + t, fr, M.planks);
  P.beam(x0 + t, y0 + t, z1 - 0.025, x1 - t, y1 - t, z1 - 0.025, 0.07, fr, M.planks, 0.04);
  P.beam(x0 + t, y0 + t, z0 + 0.025, x1 - t, y1 - t, z0 + 0.025, 0.07, fr, M.planks, 0.04);
}
function sack(P: Parts, x: number, y: number, z: number, sx: number, sy: number, sz: number, col: number, rot = 0) {
  const g = new THREE.SphereGeometry(0.5, 8, 5); g.scale(sx, sy, sz); g.rotateY(rot); g.translate(x, y + sy * 0.45, z); P.add(g, null, col, M.cloth); g.dispose();
}

/** flip triangles so their normal points away from (sgn=1) / toward (sgn=-1) the axis line y=yRef, z=0 */
function orient(t: number[], yRef: number, sgn: number) {
  for (let i = 0; i < t.length; i += 9) {
    const ax = t[i + 3] - t[i], ay = t[i + 4] - t[i + 1], az = t[i + 5] - t[i + 2], bx = t[i + 6] - t[i], by = t[i + 7] - t[i + 1], bz = t[i + 8] - t[i + 2];
    const ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const cy = (t[i + 1] + t[i + 4] + t[i + 7]) / 3 - yRef, cz = (t[i + 2] + t[i + 5] + t[i + 8]) / 3;
    if ((ny * cy + nz * cz) * sgn < 0) for (let k = 0; k < 3; k++) { const q = t[i + 3 + k]; t[i + 3 + k] = t[i + 6 + k]; t[i + 6 + k] = q; }
  }
}

// ------------------------------------------------------------------ URBAN
export function dumpster(P: Parts, v: number, detail: boolean) {
  const col = [0x3f6a4a, 0x2e5f8a, 0x7a4a2e, 0x55585c][v % 4], g0 = P.geos.length;
  // tapered steel body: wider at the top
  const prof: [number, number][] = [[-0.88, 0.16], [0.88, 0.16], [0.98, 1.2], [-0.98, 1.2]];
  extrude(P, prof, 1.12, 0.04, col, M.metal);
  // top rim + lift pockets + side ribs + casters
  rb(P, -1.0, 1.0, 1.16, 1.24, -0.58, 0.58, 0.02, sh(col, 0.75), M.metal);
  for (const sd of [-1, 1]) { P.box(-0.9, 0.9, 0.55, 0.72, sd * 0.56 - 0.04, sd * 0.56 + 0.04, sh(col, 0.65), M.metal); }
  for (const x of [-0.45, 0.45]) for (const sd of [-1, 1]) P.box(x - 0.04, x + 0.04, 0.2, 1.14, sd * 0.565 - 0.02, sd * 0.565 + 0.02, sh(col, 0.85), M.metal);
  for (const x of [-0.72, 0.72]) for (const z of [-0.4, 0.4]) { P.cyl(x, 0.0, z, 0.07, 0.07, 0.16, 8, DARK, M.plain); P.box(x - 0.05, x + 0.05, 0.14, 0.17, z - 0.05, z + 0.05, 0x3a3a3a, M.metal); }
  // lids: one closed, one propped open (variant)
  const open = v % 2 === 1;
  rb(P, -0.98, 0.0, 1.24, 1.32, -0.58, 0.58, 0.02, 0x2a2b2d, M.plain);
  if (open) { P.add(new THREE.BoxGeometry(0.98, 0.06, 1.16), new THREE.Matrix4().makeRotationZ(-1.1).setPosition(0.28, 1.62, 0), 0x2a2b2d, M.plain); }
  else rb(P, 0.0, 0.98, 1.24, 1.4, -0.58, 0.58, 0.02, 0x2a2b2d, M.plain);
  if (open) { P.box(-0.85, 0.85, 1.05, 1.18, -0.5, 0.5, 0x3a3226, M.plain); sack(P, 0.4, 1.05, 0.1, 0.5, 0.35, 0.45, 0x2a2a2a); sack(P, 0.1, 1.05, -0.2, 0.4, 0.3, 0.4, 0x3d4a5a); }
  if (detail) P.box(-0.3, 0.3, 0.8, 1.0, 0.595, 0.6, 0xe8e2d0, M.paint);
  weather(P, g0, 0.0, 0.6, 0x5a4a38, 0.35, 0.03);
}

export function barrier(P: Parts, v: number, detail: boolean) {
  // jersey profile (cross-section in Z/Y) extruded along X
  const prof: [number, number][] = [[-0.3, 0], [0.3, 0], [0.3, 0.08], [0.2, 0.32], [0.1, 1.0], [-0.1, 1.0], [-0.2, 0.32], [-0.3, 0.08]];
  const shp = new THREE.Shape(prof.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(shp, { depth: 1.96, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.015, bevelSegments: 1 });
  g.rotateY(Math.PI / 2); g.translate(-0.98, 0, 0);
  const col = v % 3 === 2 ? 0xc8c2b4 : CONC;
  P.add(g, null, col, M.concrete); g.dispose();
  // stripes on the upper faces (red/white or yellow/black), forklift slots, chipped corners
  const stripe = v % 3 === 1 ? [0xe0b030, 0x222222] : [0xc23b2e, 0xeeeae0];
  const n = 6;
  for (let i = 0; i < n; i++) {
    const x0 = -0.98 + (1.96 * i) / n, x1 = x0 + 1.96 / n;
    for (const sd of [-1, 1]) {
      const g2 = new THREE.BoxGeometry(x1 - x0, 0.22, 0.012);
      const ang = Math.atan2(0.1, 0.68); // slope of the upper face
      g2.rotateX(sd * ang); g2.translate((x0 + x1) / 2, 0.82, sd * (0.122 + 0.006));
      P.add(g2, null, stripe[i % 2], M.paint); g2.dispose();
    }
  }
  for (const x of [-0.55, 0.55]) P.box(x - 0.14, x + 0.14, 0.0, 0.07, -0.31, 0.31, 0x3a3833, M.plain);
  if (detail) { P.box(-0.98, -0.9, 0.9, 1.0, -0.1, 0.1, 0x9a958b, M.concrete); P.box(-0.06, 0.06, 0.995, 1.01, -0.03, 0.03, 0x6a6a6a, M.metal); }
}

export function planter(P: Parts, v: number, detail: boolean) {
  const stone = v % 2 ? 0x9e9a90 : 0xb9ab94;
  rb(P, -0.8, 0.8, 0, 0.5, -0.4, 0.4, 0.04, stone, v % 2 ? M.concrete : M.stone);
  rb(P, -0.82, 0.82, 0.46, 0.52, -0.42, 0.42, 0.02, sh(stone, 0.9), M.concrete);
  P.box(-0.72, 0.72, 0.5, 0.53, -0.32, 0.32, 0x4a3524, M.plain);
  // shrubs + flowers (fit takes care of the 0.8 m top)
  for (let i = 0; i < 3; i++) {
    let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(0.26 + h1(v * 3 + i) * 0.06, 1);
    g = displace(g, 0.22, 2.6, v * 5 + i, true); g.scale(1.1, 0.75, 1.0); g.translate(-0.48 + i * 0.48, 0.62, (h1(i + v) - 0.5) * 0.15);
    P.add(g, null, pick([0x4f7a2a, 0x5a8a30, 0x45702a], v + i), M.leaf); g.dispose();
  }
  if (detail) for (let i = 0; i < 7; i++) rbox(P, -0.6 + i * 0.2, 0.76 + h1(i * 3) * 0.04, (h1(i * 7 + v) - 0.5) * 0.4, 0.07, 0.06, 0.07, 0.015, pick([0xd8413a, 0xf0c13a, 0xe46aa0, 0xf2efe6], i + v), M.leaf);
}

export function bin(P: Parts, v: number, detail: boolean) {
  const col = [0x3d5a46, 0x55585c, 0x2e5f8a, 0x7a3a2a][v % 4];
  // wheelie bin: tapered body, overhanging lid, rear axle + wheels, handle
  const prof: [number, number][] = [[-0.28, 0.06], [0.28, 0.06], [0.33, 0.98], [-0.33, 0.98]];
  extrude(P, prof, 0.64, 0.03, col, M.plain);
  rb(P, -0.36, 0.36, 0.98, 1.06, -0.35, 0.35, 0.02, sh(col, 0.8), M.plain);
  P.box(-0.34, -0.31, 0.88, 1.02, -0.25, 0.25, sh(col, 0.7), M.plain); // handle bar (rear)
  for (const sd of [-1, 1]) wheel(P, -0.25, sd * 0.27, 0.09, 0.06, 0x2a2a2a, 10, 0.09, false);
  if (detail) { P.box(0.0, 0.05, 0.4, 0.7, -0.322, -0.318, 0xe8e2d0, M.paint); P.box(0.28, 0.3, 0.15, 0.9, -0.15, 0.15, sh(col, 0.85), M.plain); }
  if (v % 3 === 2) { sack(P, 0.0, 1.0, 0.0, 0.45, 0.22, 0.4, 0x2a2a2a); }
}

export function elecbox(P: Parts, v: number, detail: boolean) {
  const col = v % 2 ? 0x7d8a7a : 0x9aa0a0, g0 = P.geos.length;
  rb(P, -0.5, 0.5, 0, 0.16, -0.3, 0.3, 0.02, CONC, M.concrete);
  rb(P, -0.46, 0.46, 0.16, 1.3, -0.25, 0.25, 0.03, col, M.metal);
  rb(P, -0.5, 0.5, 1.3, 1.4, -0.29, 0.29, 0.03, sh(col, 0.85), M.metal); // rain hood
  // double doors, hinges, handle, louvres, hazard sticker, conduit into the ground
  P.box(-0.004, 0.004, 0.22, 1.24, 0.25, 0.256, sh(col, 0.55), M.plain);
  for (const x of [-0.4, 0.4]) for (const y of [0.35, 1.05]) P.box(x - 0.02, x + 0.02, y, y + 0.08, 0.25, 0.262, 0x3a3a3a, M.metal);
  P.box(0.04, 0.07, 0.65, 0.8, 0.25, 0.27, 0x2a2a2a, M.metal);
  if (detail) {
    for (let i = 0; i < 5; i++) { const y = 0.3 + i * 0.05; for (const x of [-0.3, 0.2]) P.box(x, x + 0.14, y, y + 0.02, 0.25, 0.258, sh(col, 0.6), M.plain); }
    const tri = [-0.18, 1.05, 0.262, -0.02, 1.05, 0.262, -0.1, 1.19, 0.262];
    P.tris(tri, 0xf0c13a, M.paint);
    P.box(-0.105, -0.095, 1.08, 1.15, 0.263, 0.265, 0x222222, M.paint);
  }
  P.cyl(0.3, 0.0, -0.18, 0.05, 0.05, 0.25, 8, 0x3a3a3a, M.metal);
  weather(P, g0, 0.1, 0.6, 0x6a5a44, 0.3, 0.04);
}

export function gardenwall(P: Parts, v: number, detail: boolean) {
  // dry-stone wall: rough body + individual capstones + a few proud stones; v odd = rendered + brick coping
  const stone = [0xa79f8f, 0x9b9184, 0xb3a48c][v % 3];
  if (v % 2 === 1) {
    rb(P, -2.0, 2.0, 0, 0.95, -0.22, 0.22, 0.03, 0xe2d6bd, M.plaster);
    rb(P, -2.02, 2.02, 0.95, 1.1, -0.25, 0.25, 0.02, 0x9a5a3e, M.brick);
    rb(P, -2.0, 2.0, 0, 0.18, -0.24, 0.24, 0.02, 0xa79f8f, M.stone);
    return;
  }
  rb(P, -2.0, 2.0, 0, 0.92, -0.23, 0.23, 0.05, stone, M.stone);
  const n = 8;
  for (let i = 0; i < n; i++) {
    const a = -2.0 + (4.0 * i) / n, b = a + 4.0 / n, hh = 0.13 + h1(v * 13 + i) * 0.05;
    rb(P, a + 0.02, b - 0.02, 0.9, 0.92 + hh, -0.25, 0.25, 0.04, sh(stone, 0.82 + h1(i + v) * 0.3), M.stone);
  }
  if (detail) for (let i = 0; i < 10; i++) {
    const x = -1.8 + h1(i * 5.3 + v) * 3.6, y = 0.12 + h1(i * 2.1) * 0.65, sd = h1(i * 9.7) > 0.5 ? 1 : -1;
    rbox(P, x, y, sd * 0.235, 0.22 + h1(i) * 0.15, 0.13 + h1(i * 3) * 0.06, 0.04, 0.015, sh(stone, 0.75 + h1(i * 4) * 0.35), M.stone);
  }
  // moss at the foot
  P.box(-2.0, 2.0, 0.0, 0.12, -0.24, 0.24, 0x5f6a3a, M.stone);
}

// ------------------------------------------------------------------ MILITARY
export function tent(P: Parts, v: number, detail: boolean) {
  // ridge tent (ridge along X): low side walls + pitched roof, end walls, door flap, guy ropes + pegs
  const can = [0x646b4a, 0x6e6a4c, 0x59603f][v % 3], dk = sh(can, 0.78), g0 = P.geos.length;
  const L = 4.5, Wb = 3.4, wall = 1.15, ridge = 2.6;
  const prof: [number, number][] = [[-Wb / 2, 0], [Wb / 2, 0], [Wb / 2, wall], [0.06, ridge], [-0.06, ridge], [-Wb / 2, wall]];
  const shp = new THREE.Shape(prof.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(shp, { depth: L, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 1 });
  g.rotateY(Math.PI / 2); g.translate(-L / 2, 0, 0);
  P.add(g, null, can, M.cloth); g.dispose();
  // roof sag panels (slightly darker strips) + ridge pole ends + side wall seams
  for (const sd of [-1, 1]) {
    for (let i = 1; i < 4; i++) {
      const x = -L / 2 + (L * i) / 4;
      P.beam(x, wall + 0.02, sd * (Wb / 2 + 0.02), x, ridge + 0.02, sd * 0.07, 0.06, dk, M.cloth, 0.03);
      P.box(x - 0.03, x + 0.03, 0.05, wall, sd * (Wb / 2 + 0.012) - 0.01, sd * (Wb / 2 + 0.012) + 0.01, dk, M.cloth);
    }
  }
  for (const x of [-L / 2 - 0.12, L / 2 + 0.12]) { P.cyl(x, ridge - 0.05, 0, 0.04, 0.04, 0.3, 6, 0x4a3a28, M.bark); }
  // door: dark opening + rolled flap on the +X end
  P.box(L / 2 + 0.035, L / 2 + 0.05, 0.0, 1.8, -0.5, 0.5, 0x1a1b16, M.plain);
  P.hcyl(L / 2 + 0.1, 1.85, 0, 0.1, 1.1, 8, 'z', dk, M.cloth);
  // guy ropes from the eaves to pegs inside the footprint
  for (const x of [-L / 2 + 0.2, 0, L / 2 - 0.2]) for (const sd of [-1, 1]) {
    const pz = sd * 1.98, py = 0.0;
    P.beam(x, wall - 0.05, sd * (Wb / 2 + 0.03), x, py + 0.12, pz, 0.018, 0xc9b48a, M.cloth);
    P.box(x - 0.03, x + 0.03, py - 0.05, py + 0.14, pz - 0.03, pz + 0.03, 0x6a5a40, M.bark);
  }
  for (const sd of [-1, 1]) { P.beam(-L / 2 - 0.1, ridge - 0.05, 0, -2.48, 0.1, sd * 0.6, 0.018, 0xc9b48a, M.cloth); P.beam(L / 2 + 0.1, ridge - 0.05, 0, 2.48, 0.1, sd * 0.6, 0.018, 0xc9b48a, M.cloth); }
  if (detail) { // stencilled unit marking + a crate at the door
    P.box(-0.6, 0.6, 0.45, 0.75, -Wb / 2 - 0.05, -Wb / 2 - 0.042, 0xe0dcc8, M.paint);
    militaryCrate(P, 1.6, 2.15, 0.0, 0.42, 0.85, 1.35, OLIVE, v + 3, false);
  }
  // muddy hem
  weather(P, g0, 0.0, 0.5, 0x6a5a40, 0.25, 0);
}

export function guardpost(P: Parts, v: number, detail: boolean) {
  // ring of sandbags (door gap on -Z), four timber posts, corrugated roof with overhang
  const S = 1.1, layers = 5, lh = 0.25;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const bag = (x: number, y: number, z: number, rot: number, k: number) => {
    q.setFromAxisAngle(up, rot + (h1(k) - 0.5) * 0.12); s.set(0.62 / 0.64, (lh / 0.3) * 1.15, 0.44 / 0.46);
    p.set(x, y, z); m.compose(p, q, s);
    P.add(sandbagGeo, m, sh(0xc2ad80, 0.85 + h1(k * 3.3) * 0.25), M.cloth);
  };
  let k = 0;
  for (let l = 0; l < layers; l++) {
    const y = lh * (l + 0.5), off = l % 2 ? 0.3 : 0;
    for (let a = -S + 0.3 - off * 0.5; a <= S - 0.2; a += 0.5) {
      bag(a, y, S - 0.21, 0, k++);            // +Z wall
      bag(S - 0.21, y, a, Math.PI / 2, k++);  // +X wall
      bag(-S + 0.21, y, a, Math.PI / 2, k++); // -X wall
      if (Math.abs(a) > 0.5) bag(a, y, -S + 0.21, 0, k++); // -Z wall with a door gap
    }
  }
  const post = 0x5e4a33;
  for (const x of [-S + 0.12, S - 0.12]) for (const z of [-S + 0.12, S - 0.12]) P.box(x - 0.07, x + 0.07, 0, 2.6, z - 0.07, z + 0.07, post, M.bark);
  // roof: sloped corrugated sheet + timber frame + a sandbag row on top
  const roof = new THREE.BoxGeometry(2.2, 0.06, 2.2); roof.rotateX(0.08); roof.translate(0, 2.68, 0); P.add(roof, null, v % 2 ? 0x6b7350 : 0x8a8f86, M.corrZ); roof.dispose();
  for (const x of [-S + 0.12, S - 0.12]) P.box(x - 0.06, x + 0.06, 2.5, 2.62, -S, S, post, M.planks);
  if (detail) for (let i = 0; i < 3; i++) bag(-0.6 + i * 0.6, 2.82, 0.2, 0, 99 + i);
  // camo scrim on the front
  if (detail) P.box(-S + 0.1, S - 0.1, 2.2, 2.5, S - 0.02, S + 0.02, 0x4f5a3a, M.cloth);
}

export function camoPole(P: Parts, v: number, _detail: boolean) {
  P.box(-0.2, 0.2, 0, 0.06, -0.2, 0.2, 0x6a5a40, M.planks);
  P.cyl(0, 0, 0, 0.07, 0.09, 2.9, 8, v % 2 ? 0x5e4a33 : 0x4a4f3a, v % 2 ? M.bark : M.metal);
  P.cyl(0, 2.85, 0, 0.16, 0.05, 0.15, 8, 0x3a3d30, M.metal); // spreader cap
  for (const a of [0.4, 2.5, 4.4]) P.beam(0, 0.6, 0, Math.cos(a) * 0.19, 0.02, Math.sin(a) * 0.19, 0.02, 0xc9b48a, M.cloth);
}

export function ammoStack(P: Parts, v: number, detail: boolean) {
  pallet(P, 0, 0, 0, 2.4, 1.4, 0x8a7048);
  const col = [OLIVE, 0x5f6a45, 0x4f5a3a][v % 3];
  // bottom row: 3 long crates, top row: 2 crates + a small ammo box
  for (let i = 0; i < 3; i++) militaryCrate(P, -1.15 + i * 0.78, -0.42 + i * 0.78, 0.13, 0.62, -0.66, 0.66, sh(col, 0.92 + h1(i + v) * 0.16), v * 7 + i, detail);
  militaryCrate(P, -1.05, -0.05, 0.62, 1.05, -0.6, 0.6, col, v * 7 + 4, detail);
  militaryCrate(P, 0.05, 0.95, 0.62, 1.05, -0.6, 0.15, sh(col, 1.08), v * 7 + 5, detail);
  rb(P, 0.15, 0.6, 1.05, 1.3, -0.5, -0.15, 0.02, OLIVE_D, M.metal);
  if (detail) { // cargo strap over the stack
    P.box(-0.25, -0.2, 0.13, 1.07, -0.67, 0.67, 0xd0a030, M.cloth);
    P.box(-0.25, -0.2, 1.05, 1.07, -0.67, 0.67, 0xd0a030, M.cloth);
  }
}

export function fuelDrums(P: Parts, v: number, detail: boolean) {
  pallet(P, 0, 0, 0, 1.8, 1.8, 0x8a7048);
  const cols = v % 2 ? [0x3f7a4a, 0x56603f, 0xb03a2e, 0x2e5f8a] : [0x56603f, 0x56603f, 0x5f6a45, 0xb03a2e];
  const r = 0.36;
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    const x = -0.44 + i * 0.88, z = -0.44 + j * 0.88;
    drum(P, x, 0.13, z, r, 0.95, cols[(i * 2 + j + v) % 4], detail, i === 1 && j === 0 ? 0.04 : 0);
  }
  if (detail) { // jerry can wedged on top + hazard label
    rb(P, -0.2, 0.15, 1.08, 1.2, -0.12, 0.12, 0.02, 0x56603f, M.metal);
    P.box(0.3, 0.55, 0.55, 0.8, 0.44 + r - 0.004, 0.44 + r + 0.004, 0xe0a52a, M.paint);
  }
}

// ------------------------------------------------------------------ INDUSTRIAL / HARBOUR
export function palletStack(P: Parts, v: number, detail: boolean) {
  const k = v % 3;
  if (k === 0) { // stack of empty pallets, slightly misaligned
    for (let i = 0; i < 8; i++) pallet(P, (h1(i * 3.1 + v) - 0.5) * 0.06, i * 0.145, (h1(i * 5.7) - 0.5) * 0.05, 1.32, 1.12, pick([0xa98456, 0x9c7a4c, 0xb39060], i + v));
  } else if (k === 1) { // shrink-wrapped cartons on a pallet
    pallet(P, 0, 0, 0, 1.4, 1.2);
    rb(P, -0.66, 0.66, 0.13, 1.18, -0.56, 0.56, 0.03, 0xb89a6a, M.card);
    for (const y of [0.48, 0.83]) P.box(-0.67, 0.67, y - 0.006, y + 0.006, -0.57, 0.57, 0x8a6e48, M.plain);
    if (detail) { for (const x of [-0.33, 0.33]) P.box(x - 0.006, x + 0.006, 0.13, 1.185, -0.57, 0.57, 0x8a6e48, M.plain); P.box(-0.08, 0.08, 1.18, 1.19, -0.57, 0.57, 0xd8c49a, M.paint); P.box(0.2, 0.45, 0.7, 0.85, 0.565, 0.572, 0xf2efe6, M.paint); }
  } else { // sacks on a pallet
    pallet(P, 0, 0, 0, 1.4, 1.2);
    for (let l = 0; l < 3; l++) for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) sack(P, -0.32 + i * 0.64, 0.13 + l * 0.34, -0.28 + j * 0.56, 0.68, 0.38, 0.54, sh(0xcdb88c, 0.88 + h1(l * 4 + i * 2 + j) * 0.2), (l % 2) * 0.2);
  }
}

export function rack(P: Parts, v: number, detail: boolean) {
  const up = v % 2 ? 0x2e5f8a : 0x3d5a8a, beam = 0xd8762a;
  const levels = [0.12, 0.95, 1.75];
  for (const x of [-1.46, 0, 1.46]) for (const sd of [-1, 1]) {
    P.box(x - 0.04, x + 0.04, 0, 2.4, sd * 0.42 - 0.04, sd * 0.42 + 0.04, up, M.metal);
    if (detail) for (let y = 0.3; y < 2.3; y += 0.45) P.beam(x, y, -0.42, x, y + 0.4, 0.42, 0.02, up, M.metal);
  }
  for (const y of [...levels, 2.36]) for (const sd of [-1, 1]) P.box(-1.5, 1.5, y, y + 0.1, sd * 0.42 - 0.03, sd * 0.42 + 0.03, beam, M.paint);
  for (const y of levels) P.box(-1.48, 1.48, y + 0.08, y + 0.1, -0.4, 0.4, 0x8a8f94, M.metal);
  // goods on the shelves
  levels.forEach((y, li) => {
    for (let b = 0; b < 2; b++) {
      const cx = -0.73 + b * 1.46, s = v * 11 + li * 3 + b, r = h1(s);
      if (r < 0.3) { pallet(P, cx, y + 0.1, 0, 1.2, 0.8); rb(P, cx - 0.55, cx + 0.55, y + 0.23, y + 0.75, -0.38, 0.38, 0.03, 0xb89a6a, M.card); }
      else if (r < 0.55) { for (let i = 0; i < 3; i++) drum(P, cx - 0.42 + i * 0.42, y + 0.1, 0, 0.19, 0.6, pick([0xb03a2e, 0x2e6fa8, 0x3f7a4a, 0xd4892a], s + i), false); }
      else if (r < 0.85) { woodCrate(P, cx - 0.6, cx - 0.02, y + 0.1, y + 0.62, -0.32, 0.32, s); rb(P, cx + 0.05, cx + 0.6, y + 0.1, y + 0.45, -0.3, 0.3, 0.03, 0xc4a77a, M.card); }
      // else: empty bay
    }
  });
}

export function shedSmall(P: Parts, v: number, detail: boolean) {
  const wood = [0x8b6b4a, 0x9c4a34, 0x7a8a8e][v % 3], trim = 0xe8e2d4, roofC = v % 3 === 2 ? 0x5f6b73 : 0x6b4a3a;
  const w = 3.0, d = 2.4, wall = 2.0;
  rb(P, -w / 2 - 0.05, w / 2 + 0.05, 0, 0.12, -d / 2 - 0.05, d / 2 + 0.05, 0.02, CONC, M.concrete);
  rb(P, -w / 2, w / 2, 0.12, wall, -d / 2, d / 2, 0.02, wood, M.vplanks);
  // gable ends + pitched roof (ridge along X)
  for (const sd of [-1, 1]) {
    const x = sd * (w / 2 - 0.005);
    const tri = sd < 0 ? [x, wall, -d / 2, x, wall, d / 2, x, 2.5, 0] : [x, wall, d / 2, x, wall, -d / 2, x, 2.5, 0];
    P.tris(tri, wood, M.vplanks);
  }
  const pitch = Math.atan2(0.5, d / 2);
  for (const sd of [-1, 1]) {
    const g = new THREE.BoxGeometry(w + 0.2, 0.06, Math.hypot(0.5, d / 2) + 0.15);
    g.rotateX(sd * pitch); g.translate(0, wall + 0.27, sd * (d / 4 + 0.04));
    P.add(g, null, roofC, v % 3 === 2 ? M.corr : M.tiles); g.dispose();
  }
  P.box(-w / 2 - 0.1, w / 2 + 0.1, 2.5, 2.56, -0.05, 0.05, sh(roofC, 0.8), M.metal);
  // door (+Z side), frame, hinges, padlock; window with cross bars (-X end)
  P.box(-0.5, 0.5, 0.14, 1.9, d / 2, d / 2 + 0.04, sh(wood, 0.85), M.vplanks);
  P.box(-0.56, 0.56, 1.9, 1.98, d / 2, d / 2 + 0.05, trim, M.paint);
  for (const x of [-0.56, 0.5]) P.box(x, x + 0.06, 0.14, 1.98, d / 2, d / 2 + 0.05, trim, M.paint);
  P.beam(-0.45, 0.25, d / 2 + 0.045, 0.45, 1.8, d / 2 + 0.045, 0.06, trim, M.paint, 0.01);
  if (detail) { P.box(0.3, 0.36, 0.95, 1.05, d / 2 + 0.04, d / 2 + 0.07, 0x3a3a3a, M.metal); for (const y of [0.4, 1.6]) P.box(-0.48, -0.3, y, y + 0.05, d / 2 + 0.04, d / 2 + 0.06, 0x3a3a3a, M.metal); }
  P.box(-w / 2 - 0.04, -w / 2, 1.0, 1.6, -0.4, 0.4, 0x34505e, M.glass);
  P.box(-w / 2 - 0.06, -w / 2, 1.28, 1.32, -0.42, 0.42, trim, M.paint); P.box(-w / 2 - 0.06, -w / 2, 0.96, 1.64, -0.02, 0.02, trim, M.paint);
  // corner boards
  for (const x of [-w / 2, w / 2 - 0.08]) for (const z of [-d / 2, d / 2 - 0.08]) P.box(x - 0.01, x + 0.09, 0.12, wall, z - 0.01, z + 0.09, trim, M.paint);
  if (detail) { woodCrate(P, w / 2 - 0.55, w / 2 - 0.05, 0.12, 0.6, d / 2 + 0.02, d / 2 + 0.2 - 0.02 + 0.0, v); }
}

export function generator(P: Parts, v: number, detail: boolean) {
  const col = [0xe0a52a, 0x3f6a4a, 0x55606a][v % 3], g0 = P.geos.length;
  // skid base / fuel tank, acoustic canopy with louvres, exhaust stack, control panel, lifting eyes
  rb(P, -1.0, 1.0, 0.0, 0.28, -0.6, 0.6, 0.03, 0x2b2d30, M.metal);
  rb(P, -0.95, 0.95, 0.28, 1.3, -0.56, 0.56, 0.06, col, M.metal);
  rb(P, -0.98, 0.98, 1.28, 1.36, -0.58, 0.58, 0.03, sh(col, 0.8), M.metal);
  for (const sd of [-1, 1]) {
    if (detail) for (let i = 0; i < 6; i++) { const y = 0.5 + i * 0.1; P.box(-0.7, -0.05, y, y + 0.04, sd * 0.565 - 0.01, sd * 0.565 + 0.01, sh(col, 0.55), M.plain); }
    P.box(0.1, 0.12, 0.35, 1.22, sd * 0.562 - 0.008, sd * 0.562 + 0.008, sh(col, 0.6), M.plain);
    P.box(0.6, 0.7, 0.8, 0.86, sd * 0.57 - 0.01, sd * 0.57 + 0.01, 0x2a2a2a, M.metal);
  }
  P.box(0.96, 0.99, 0.6, 1.1, -0.35, 0.35, 0x2a2b2d, M.plain);
  if (detail) { P.box(0.99, 1.0, 0.95, 1.05, -0.28, -0.12, 0x6ad06a, M.lamp); P.box(0.99, 1.0, 0.95, 1.05, 0.12, 0.28, 0xd04a3a, M.paint); P.box(0.99, 1.0, 0.68, 0.82, -0.2, 0.2, 0xe8e2d0, M.paint); }
  P.cyl(-0.6, 1.36, 0.25, 0.07, 0.07, 0.14, 8, 0x3a3a3a, M.metal);
  for (const x of [-0.7, 0.7]) { const t = new THREE.TorusGeometry(0.06, 0.015, 4, 8); t.translate(x, 1.42, 0); P.add(t, null, 0x3a3a3a, M.metal); t.dispose(); }
  // cable coil on the ground side
  if (detail) { const t = new THREE.TorusGeometry(0.2, 0.04, 4, 12); t.rotateX(Math.PI / 2); t.translate(0.8, 0.04, -0.7 + 0.18); P.add(t, null, 0x1e1f21, M.plain); t.dispose(); }
  weather(P, g0, 0.0, 0.7, 0x5a4a38, 0.35, 0.04);
}

export function boatBeached(P: Parts, v: number, detail: boolean) {
  // clinker rowboat lofted from cross-sections, sitting on the sand with a slight list; oars, thwarts
  const col = [0xf0ece0, 0x2e6fa8, 0xb8352c, 0x3f6a4a][v % 4], inside = 0x8a6a48;
  const L = 4.8, B = 1.7, D = 0.72, secs = 14;
  const half = (t: number) => { const u = t * 2 - 1; return Math.max(0.03, Math.pow(1 - Math.pow(Math.abs(u), u > 0 ? 1.7 : 2.6), 0.6)) * (u < -0.85 ? 0.85 : 1); };
  const sheer = (t: number) => D + Math.pow(Math.abs(t * 2 - 1), 2.2) * 0.25;
  const ring = [[1, 1], [0.97, 0.6], [0.8, 0.25], [0.45, 0.05], [0, 0]];
  const out: number[] = [], inn: number[] = [];
  const pt = (t: number, k: number, sd: number, s: number): number[] => { const hw = half(t) * B / 2 * s; const r = ring[k]; return [(t - 0.5) * L, r[1] * sheer(t) + (1 - s) * 0.8 * (1 - r[1]), sd * r[0] * hw]; };
  for (let i = 0; i < secs; i++) {
    const t0 = i / secs, t1 = (i + 1) / secs;
    for (let k = 0; k < ring.length - 1; k++) for (const sd of [-1, 1]) {
      const a0 = pt(t0, k, sd, 1), a1 = pt(t0, k + 1, sd, 1), b0 = pt(t1, k, sd, 1), b1 = pt(t1, k + 1, sd, 1);
      const quad = sd > 0 ? [...a0, ...b0, ...b1, ...a0, ...b1, ...a1] : [...a0, ...b1, ...b0, ...a0, ...a1, ...b1];
      out.push(...quad);
      const c0 = pt(t0, k, sd, 0.93), c1 = pt(t0, k + 1, sd, 0.93), d0 = pt(t1, k, sd, 0.93), d1 = pt(t1, k + 1, sd, 0.93);
      inn.push(...(sd > 0 ? [...c0, ...d1, ...d0, ...c0, ...c1, ...d1] : [...c0, ...d0, ...d1, ...c0, ...d1, ...c1]));
    }
  }
  orient(out, D * 0.9, 1); orient(inn, D * 0.9, -1);
  P.tris(out, col, M.paint);
  P.tris(inn, inside, M.planks);
  // clinker strakes (thin dark lines), gunwale, keel, transom, thwarts, oars
  if (detail) for (const k of [0.35, 0.62]) for (const sd of [-1, 1]) for (let i = 0; i < secs; i++) {
    const t0 = i / secs, t1 = (i + 1) / secs, y0 = sheer(t0) * k, y1 = sheer(t1) * k;
    const hz0 = half(t0) * B / 2 * (0.72 + k * 0.3), hz1 = half(t1) * B / 2 * (0.72 + k * 0.3);
    P.beam((t0 - 0.5) * L, y0, sd * (hz0 + 0.008), (t1 - 0.5) * L, y1, sd * (hz1 + 0.008), 0.02, sh(col, 0.7), M.plain);
  }
  for (const sd of [-1, 1]) for (let i = 0; i < secs; i++) {
    const t0 = i / secs, t1 = (i + 1) / secs;
    P.beam((t0 - 0.5) * L, sheer(t0), sd * half(t0) * B / 2, (t1 - 0.5) * L, sheer(t1), sd * half(t1) * B / 2, 0.07, 0x6a4a30, M.planks, 0.06);
  }
  P.box(-L / 2 + 0.02, -L / 2 + 0.08, 0.05, sheer(0.02), -half(0.02) * B / 2 * 0.9, half(0.02) * B / 2 * 0.9, sh(col, 0.85), M.planks);
  for (const t of [0.3, 0.52, 0.75]) P.box((t - 0.5) * L - 0.12, (t - 0.5) * L + 0.12, D * 0.62, D * 0.68, -half(t) * B / 2 * 0.9, half(t) * B / 2 * 0.9, 0x9a7448, M.planks);
  P.box(-L / 2 + 0.2, L / 2 - 0.1, 0.0, 0.05, -0.04, 0.04, 0x5a3e28, M.planks);
  P.beam(-1.2, D * 0.7, -0.3, 1.0, D * 0.75, 0.15, 0.06, 0xb08a5a, M.planks);
  P.box(0.95, 1.4, D * 0.72, D * 0.76, 0.08, 0.24, 0xb08a5a, M.planks);
  // sand piled against the hull
  if (v < 10) { const g = new THREE.SphereGeometry(1, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2); g.scale(1.9, 0.14, 0.62); g.translate(0.1, 0, 0); P.add(g, null, 0xd7c49a, M.plain); g.dispose(); } // sand only when beached (v >= 10: afloat)
}

export function cargoNet(P: Parts, v: number, detail: boolean) {
  pallet(P, 0, 0, 0, 2.2, 2.2, 0x8a7048);
  // goods: crates + sacks under a net
  woodCrate(P, -0.95, 0.0, 0.13, 0.95, -0.95, 0.0, v * 3);
  woodCrate(P, 0.05, 0.95, 0.13, 0.85, -0.9, -0.05, v * 3 + 1);
  rb(P, -0.9, 0.9, 0.13, 0.9, 0.05, 0.95, 0.04, 0xb89a6a, M.card);
  for (let i = 0; i < 3; i++) sack(P, -0.55 + i * 0.55, 0.9, 0.35 + (i % 2) * 0.2, 0.62, 0.4, 0.5, sh(0xcdb88c, 0.9 + h1(i + v) * 0.2), i * 0.4);
  rb(P, -0.5, 0.4, 0.95, 1.5, -0.7, 0.1, 0.04, 0xa27a4c, M.vplanks);
  // draped net: a lattice of ropes over a soft dome hugging the load
  const netC = v % 2 ? 0x4f6a5a : 0x6a5a3a;
  const hgt = (x: number, z: number) => { const r = Math.max(Math.abs(x), Math.abs(z)); return 0.15 + 1.42 * Math.pow(Math.max(0, 1 - Math.pow(r / 1.08, 3.0)), 0.55); };
  const n = detail ? 9 : 5;
  for (let i = 0; i <= n; i++) {
    const a = -1.08 + (2.16 * i) / n;
    for (let j = 0; j < n; j++) {
      const b0 = -1.08 + (2.16 * j) / n, b1 = -1.08 + (2.16 * (j + 1)) / n;
      P.beam(a, hgt(a, b0) + 0.02, b0, a, hgt(a, b1) + 0.02, b1, 0.035, netC, M.cloth);
      P.beam(b0, hgt(b0, a) + 0.02, a, b1, hgt(b1, a) + 0.02, a, 0.035, netC, M.cloth);
    }
  }
  // lifting ring on top + corner hooks
  const t = new THREE.TorusGeometry(0.14, 0.035, 4, 10); t.translate(0, 1.6, 0); P.add(t, null, 0xe0a52a, M.metal); t.dispose();
}

// ------------------------------------------------------------------ FIELDS / WOODS
export function log(P: Parts, v: number, detail: boolean) {
  const r = 0.34, L = 3.9;
  let g: THREE.BufferGeometry = new THREE.CylinderGeometry(r * 0.92, r, L, 12, 4);
  g = displace(g, 0.05, 1.2, v * 7 + 1, true);
  g.rotateZ(Math.PI / 2); g.translate(0, r, 0);
  P.add(g, null, v % 2 ? 0x6a5440 : 0x5e4a36, M.bark); g.dispose();
  // cut ends (light wood with rings), broken branch stubs, moss patches, slight sink
  for (const sd of [-1, 1]) {
    const e = new THREE.CircleGeometry(sd > 0 ? r * 0.86 : r * 0.94, 12); e.rotateY(sd * Math.PI / 2); e.translate(sd * (L / 2 + 0.005), r, 0);
    P.add(e, null, 0xc8a878, M.plain); e.dispose();
    if (detail) { const ri = new THREE.RingGeometry(r * 0.45, r * 0.5, 12); ri.rotateY(sd * Math.PI / 2); ri.translate(sd * (L / 2 + 0.008), r, 0); P.add(ri, null, 0xa88a5e, M.plain); ri.dispose(); }
  }
  P.beam(0.6, r * 1.5, 0.15, 0.85, r * 1.75, 0.3, 0.09, 0x5e4a36, M.bark);
  P.beam(-0.9, r * 1.2, -0.25, -1.1, r * 1.3, -0.33, 0.07, 0x5e4a36, M.bark);
  if (detail) { const m = new THREE.SphereGeometry(0.4, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2); m.scale(1.4, 0.35, 0.6); m.translate(-0.4, r * 1.85, 0); P.add(m, null, 0x4a6a2a, M.leaf); m.dispose(); }
}

export function stump(P: Parts, v: number, detail: boolean) {
  let g: THREE.BufferGeometry = new THREE.CylinderGeometry(0.28, 0.36, 0.5, 12, 2);
  g = displace(g, 0.06, 2.2, v * 3 + 2, true); g.translate(0, 0.25, 0);
  P.add(g, null, 0x5e4a36, M.bark); g.dispose();
  const top = new THREE.CircleGeometry(0.27, 12); top.rotateX(-Math.PI / 2); top.translate(0, 0.505, 0); P.add(top, null, 0xc0a070, M.plain); top.dispose();
  if (detail) { const ri = new THREE.RingGeometry(0.1, 0.13, 12); ri.rotateX(-Math.PI / 2); ri.translate(0, 0.51, 0); P.add(ri, null, 0x9a7a52, M.plain); ri.dispose(); }
  // flared roots
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + v; P.beam(Math.cos(a) * 0.18, 0.18, Math.sin(a) * 0.18, Math.cos(a) * 0.4, 0.0, Math.sin(a) * 0.4, 0.1, 0x564432, M.bark); }
}

export function rockCluster(P: Parts, v: number, _detail: boolean) {
  // one big faceted boulder + 2-3 smaller ones, filling 3.0 x 2.4 x 1.4
  const tint = [0x948a7c, 0x8a857c, 0x9c9282][v % 3];
  const rocks: [number, number, number, number, number, number][] = [[-0.35, 0.1, 1.05, 1.4, 0.95, 0], [0.95, -0.4, 0.55, 0.85, 0.6, 1], [0.85, 0.65, 0.45, 0.55, 0.45, 2], [-1.15, -0.75, 0.32, 0.4, 0.32, 3]];
  for (const [x, z, rx, hy, rz, k] of rocks) {
    const g = facetedRock(v * 11 + k * 3.7 + 5, k === 0 ? 0 : k === 1 ? 3 : 2);
    g.rotateY(h1(v + k) * 6.28);
    g.scale(rx, hy, rz); g.translate(x, -0.04, z);
    const c = new THREE.Color(tint).multiplyScalar(0.85 + h1(k * 3 + v) * 0.25);
    const col = g.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < col.count; i++) col.setXYZ(i, col.getX(i) * c.r, col.getY(i) * c.g, col.getZ(i) * c.b);
    P.add(g, null, -1 as any, M.rock); g.dispose();
  }
}

export function woodpile(P: Parts, v: number, detail: boolean) {
  // split logs stacked between end stakes, on two sleepers, with a lean-to cover on some
  P.box(-1.2, 1.2, 0, 0.08, -0.5, -0.38, 0x5e4a36, M.bark); P.box(-1.2, 1.2, 0, 0.08, 0.38, 0.5, 0x5e4a36, M.bark);
  for (const x of [-1.17, 1.17]) for (const z of [-0.45, 0.45]) P.box(x - 0.04, x + 0.04, 0, 1.05, z - 0.04, z + 0.04, 0x6a5440, M.bark);
  const r = 0.11, rows = 4;
  for (let l = 0; l < rows; l++) {
    const n = 10 - (l === rows - 1 ? 2 : 0);
    for (let i = 0; i < n; i++) {
      const x = -1.1 + r + ((2.2 - 2 * r) * i) / (n - 1) + (l % 2 ? r * 0.5 : 0) * (i < n - 1 ? 1 : 0);
      const y = 0.08 + r + l * r * 1.85;
      const len = 0.95 + h1(l * 13 + i + v) * 0.1;
      const g = new THREE.CylinderGeometry(r * (0.9 + h1(i * 3 + l) * 0.2), r, len, 6);
      g.rotateX(Math.PI / 2); g.rotateZ(h1(i + l * 7) * 3); g.translate(x, y, (h1(i * 5 + l) - 0.5) * 0.05);
      P.add(g, null, sh(0x8a6a48, 0.85 + h1(i * 2 + l) * 0.3), M.bark); g.dispose();
      if (detail) { const e = new THREE.CircleGeometry(r * 0.92, 6); e.translate(x, y, len / 2 + 0.003); P.add(e, null, 0xc8a878, M.plain); e.dispose(); }
    }
  }
  if (v % 2 === 1) { rb(P, -1.2, 1.2, 0.98, 1.1, -0.55, 0.55, 0.02, 0x6a7a7e, M.corrX); }
  void WOOD;
}

export function campfire(P: Parts, v: number, detail: boolean) {
  // ring of stones, charred logs teepee, ash bed, a cooking stone
  const ash = new THREE.CircleGeometry(0.42, 12); ash.rotateX(-Math.PI / 2); ash.translate(0, 0.02, 0); P.add(ash, null, 0x3a3632, M.plain); ash.dispose();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2, g = facetedRock(v * 5 + i, 3);
    g.scale(0.13 + h1(i) * 0.05, 0.17 + h1(i * 3) * 0.06, 0.12); g.rotateY(a); g.translate(Math.cos(a) * 0.5, -0.02, Math.sin(a) * 0.5);
    P.add(g, null, -1 as any, M.rock); g.dispose();
  }
  for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.4; P.beam(Math.cos(a) * 0.32, 0.03, Math.sin(a) * 0.32, Math.cos(a) * 0.04, 0.36, Math.sin(a) * 0.04, 0.07, i % 2 ? 0x2a2420 : 0x4a3a2a, M.bark); }
  if (detail) { for (let i = 0; i < 5; i++) rbox(P, (h1(i) - 0.5) * 0.3, 0.04, (h1(i * 3) - 0.5) * 0.3, 0.06, 0.04, 0.06, 0.01, 0x8a3a1a, M.plain); }
}

export const ITEMS = {
  dumpster, barrier, planter, bin, elecbox, gardenwall, tent, guardpost, camo_net: camoPole, ammo_stack: ammoStack,
  fuel_drums: fuelDrums, pallet_stack: palletStack, rack, shed_small: shedSmall, generator, boat_beached: boatBeached,
  cargo_net: cargoNet, log, stump, rock_cluster: rockCluster, woodpile, campfire_site: campfire,
};
export { pallet, drum, woodCrate, militaryCrate, sack };
void STEEL; void wheel;
