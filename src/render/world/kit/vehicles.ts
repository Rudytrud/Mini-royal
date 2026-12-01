// Procedural static vehicles (pickup, van, jeep, military truck, box truck, forklift, tractor).
// Built in a local frame with the nose toward +X (length along X, width along Z, ground y=0);
// kit/index.ts fits every model exactly onto its PROP_SPECS footprint.
// Bodies are extruded side profiles with wheel-arch cut-outs + bevelled silhouettes; separate
// narrower greenhouse (shoulder line), glazed windscreens/side windows, bumpers, grille, lights,
// mirrors, door seams + handles, wheel wells, dust/dirt weathering.
import * as THREE from 'three';
import { Parts, M, h1, VGLASS_MAT, rbox, rb, extrude, panel, inset, arch, slab, wheel, wheelWell, weather, sh, pick } from './util';

/** vehicle glazing: glossy dark paint (M.glass has the building 'lit window' blotches) */
const VGLASS = VGLASS_MAT;
const GLASS = 0x2a3a4a, DARK = 0x232426, CHROME = 0xb9bcbf, LAMP = 0xfff0c8, TAIL = 0x8a1e14, OLIVE = 0x646e48, OLIVE_D = 0x50583b;
const DUST = 0x8c7a5c;

interface Cab {
  L: number; W: number; r: number; tw: number; wheels: number[]; c: number; hood: number; belt: number; roof: number;
  nose: number; rearX: number; xws: number; xwt: number; xrb: number; xbb: number;
  col: number; trim?: number; rim?: number; bed?: number; open?: boolean; dual?: boolean; noRearLights?: boolean; sideGlass?: [number, number][]; gw?: number;
}

/** lower body profile with arches (side view), nose at +X */
function lowerProfile(s: Cab): [number, number][] {
  const pts: [number, number][] = [];
  const ws = s.wheels.filter((x) => x > s.rearX + 0.1 && x < s.nose - 0.1).sort((a, b) => a - b);
  pts.push([s.rearX, s.c + 0.08], [s.rearX + 0.06, s.c]);
  for (const wx of ws) {
    const ra = s.r + 0.08, k = Math.max(-0.95, Math.min(0.95, (s.c - s.r) / ra));
    const a0 = Math.PI - Math.asin(k), a1 = Math.asin(k);
    for (let i = 0; i <= 9; i++) { const a = a0 + (a1 - a0) * (i / 9); pts.push([wx + Math.cos(a) * ra, s.r + Math.sin(a) * ra]); }
  }
  pts.push([s.nose - 0.06, s.c], [s.nose, s.c + 0.1], [s.nose, s.hood - 0.12], [s.nose - 0.14, s.hood]);
  pts.push([s.xws, s.belt]);
  if (s.bed !== undefined) { pts.push([s.xbb, s.belt], [s.xbb, s.bed], [s.rearX, s.bed]); }
  else pts.push([s.rearX + 0.1, s.belt], [s.rearX, s.belt - 0.1]);
  return pts;
}

function cabVehicle(P: Parts, s: Cab, detail: boolean, seed: number) {
  const W = s.W, hw = W / 2, trim = s.trim ?? DARK, rim = s.rim ?? 0x9da2a6;
  const gw = s.gw ?? W - 0.2;
  // underbody + wheel wells
  rb(P, s.rearX + 0.2, s.nose - 0.25, 0.18, s.c + 0.06, -hw + 0.18, hw - 0.18, 0.02, DARK, M.metal);
  for (const wx of s.wheels) if (wx > s.rearX && wx < s.nose) wheelWell(P, wx, s.r + 0.08, 0, W - 0.06, s.r);
  // lower body (bevelled extrusion)
  extrude(P, lowerProfile(s), W, 0.09, s.col, M.metal);
  // greenhouse: narrower upper cab, glazed
  const gh: [number, number][] = [[s.xws, s.belt - 0.01], [s.xwt, s.roof], [s.xrb, s.roof], [s.xbb, s.belt - 0.01]];
  if (s.open) {
    // open top: windscreen frame only
    slab(P, s.xws, s.belt, s.xwt, s.roof, 0.06, W - 0.12, trim, M.metal);
    slab(P, s.xws, s.belt + 0.05, s.xwt + 0.02, s.roof - 0.06, 0.02, W - 0.3, GLASS, VGLASS, 0, 0.035);
  } else {
    extrude(P, gh, gw, 0.075, s.col, M.metal);
    // windscreen + rear window (slabs proud of the sloped faces)
    slab(P, s.xws - 0.03, s.belt + 0.06, s.xwt + 0.03, s.roof - 0.05, 0.02, gw - 0.16, GLASS, VGLASS, 0, 0.012);
    if (s.xbb - s.xrb < -0.01 || s.bed !== undefined) slab(P, s.xrb - 0.02, s.roof - 0.06, s.xbb + 0.01, s.belt + 0.08, 0.02, gw - 0.2, GLASS, VGLASS, 0, 0.012);
    // side glass
    const sg = s.sideGlass ?? inset(gh, 0.09);
    for (const sd of [-1, 1]) panel(P, sg, sd * (gw / 2 + 0.001), 0.012, GLASS, VGLASS);
    // B pillar
    const bx = s.sideGlass ? 99 : (s.xwt + s.xrb) / 2;
    if (bx < 90) for (const sd of [-1, 1]) P.box(bx - 0.05, bx + 0.05, s.belt, s.roof - 0.03, sd * (gw / 2) - 0.012, sd * (gw / 2) + 0.012, sh(s.col, 0.8), M.metal);
    // roof drip rails
    for (const sd of [-1, 1]) P.box(s.xrb, s.xwt, s.roof - 0.04, s.roof + 0.01, sd * (gw / 2) - 0.03, sd * (gw / 2) + 0.01 * sd, sh(s.col, 0.85), M.metal);
  }
  // front end: grille, headlights, bumper, plate
  const gy0 = s.c + 0.22, gy1 = s.hood - 0.16;
  P.box(s.nose - 0.02, s.nose + 0.02, gy0, gy1, -hw + 0.42, hw - 0.42, 0x1f2022, M.plain);
  if (detail) for (let i = 1; i < 4; i++) { const y = gy0 + ((gy1 - gy0) * i) / 4; P.box(s.nose + 0.01, s.nose + 0.035, y - 0.015, y + 0.015, -hw + 0.44, hw - 0.44, trim === DARK ? 0x5a5d60 : trim, M.metal); }
  for (const sd of [-1, 1]) {
    rbox(P, s.nose + 0.01, s.hood - 0.26, sd * (hw - 0.27), 0.09, 0.22, 0.38, 0.035, LAMP, M.lamp);
    if (!s.noRearLights) rbox(P, s.rearX - 0.01, s.belt - 0.3, sd * (hw - 0.2), 0.08, 0.3, 0.24, 0.03, TAIL, M.lamp);
  }
  rb(P, s.nose - 0.1, s.nose + 0.18, s.c - 0.06, s.c + 0.26, -hw + 0.01, hw - 0.01, 0.08, trim, M.metal);
  rb(P, s.rearX - 0.16, s.rearX + 0.1, s.c - 0.06, s.c + 0.24, -hw + 0.03, hw - 0.03, 0.08, trim, M.metal);
  // two-tone: dark lower lip under both bumpers + a light rub strip on top
  P.box(s.nose - 0.06, s.nose + 0.15, s.c - 0.12, s.c - 0.04, -hw + 0.1, hw - 0.1, 0x18191a, M.plain);
  P.box(s.rearX - 0.13, s.rearX + 0.06, s.c - 0.12, s.c - 0.04, -hw + 0.1, hw - 0.1, 0x18191a, M.plain);
  P.box(s.nose - 0.02, s.nose + 0.185, s.c + 0.2, s.c + 0.26, -hw + 0.06, hw - 0.06, trim === CHROME ? 0x3a3c3f : 0xb9bcbf, M.metal);
  // bevelled wheel-arch flares (half torus around every arch, both sides)
  for (const wx of s.wheels) if (wx > s.rearX && wx < s.nose) for (const sd of [-1, 1]) {
    const ra = s.r + 0.1, k = Math.max(-0.9, Math.min(0.9, (s.c - s.r) / ra)), a0 = Math.asin(k);
    const t = new THREE.TorusGeometry(ra, 0.085, 5, 14, Math.PI - 2 * a0); t.rotateZ(a0); t.translate(wx, s.r, sd * (hw - 0.015));
    P.add(t, null, sh(s.col, 0.5), M.metal); t.dispose();
  }
  P.box(s.nose + 0.18, s.nose + 0.2, s.c + 0.03, s.c + 0.17, -0.22, 0.22, 0xece6d2, M.paint);
  P.box(s.rearX - 0.18, s.rearX - 0.16, s.c + 0.03, s.c + 0.17, -0.22, 0.22, 0xece6d2, M.paint);
  // door seams + handles, mirrors
  for (const sd of [-1, 1]) {
    const zf = sd * hw;
    const seams = s.bed !== undefined || s.sideGlass ? [s.xws - 0.06, s.xbb + 0.04] : [s.xws - 0.06, (s.xwt + s.xrb) / 2, s.xbb + 0.06];
    if (detail) for (const x of seams) if (x < s.nose - 0.2 && x > s.rearX + 0.2) P.box(x - 0.012, x + 0.012, s.c + 0.1, s.belt - 0.02, zf - 0.008, zf + 0.008, sh(s.col, 0.55), M.plain);
    const hx = (seams[0] + seams[1]) / 2 - 0.25;
    P.box(hx - 0.1, hx + 0.1, s.belt - 0.16, s.belt - 0.12, zf - 0.02, zf + 0.02, CHROME, M.metal);
    // mirror arm + head
    const mx = s.xws - 0.08, mz = sd * (hw + 0.1);
    P.box(mx - 0.03, mx + 0.03, s.belt + 0.04, s.belt + 0.08, sd > 0 ? hw - 0.02 : mz, sd > 0 ? mz : -hw + 0.02, DARK, M.metal);
    rbox(P, mx, s.belt + 0.14, mz, 0.08, 0.17, 0.14, 0.025, s.col, M.metal);
    P.box(mx - 0.045, mx - 0.04, s.belt + 0.08, s.belt + 0.2, mz - 0.055, mz + 0.055, GLASS, VGLASS);
  }
  // wheels
  for (const wx of s.wheels) for (const sd of [-1, 1]) {
    wheel(P, wx, sd * (hw - s.tw / 2 - 0.03), s.r, s.tw, rim, 14, s.r, detail);
    if (s.dual && wx < 0) wheel(P, wx, sd * (hw - s.tw * 1.5 - 0.05), s.r, s.tw, rim, 12, s.r, false);
  }
  void seed;
}

// ------------------------------------------------------------------ pickup 5.2 x 2.1 x 1.9
export function pickup(P: Parts, v: number, detail: boolean) {
  const g0 = P.geos.length;
  const col = [0xb8352c, 0x2e5f8a, 0xe6e2d8, 0x7a5236, 0x3f5d48][v % 5];
  const s: Cab = { L: 5.2, W: 2.0, r: 0.43, tw: 0.3, wheels: [-1.55, 1.6], c: 0.46, hood: 1.12, belt: 1.2, roof: 1.9, nose: 2.6, rearX: -2.6, xws: 0.95, xwt: 0.38, xrb: -0.5, xbb: -0.62, col, bed: 0.82, trim: v % 5 === 2 ? 0x55585c : CHROME };
  cabVehicle(P, s, detail, v);
  // bed: liner floor, side walls, tailgate, wheel tubs
  const hw = s.W / 2, x0 = -2.6, x1 = -0.66;
  P.box(x0 + 0.05, x1, 0.8, 0.84, -hw + 0.08, hw - 0.08, 0x2c2d2f, M.corrX);
  for (const sd of [-1, 1]) rb(P, x0, x1, 0.8, 1.22, sd > 0 ? hw - 0.09 : -hw, sd > 0 ? hw : -hw + 0.09, 0.03, col, M.metal);
  rb(P, x0 - 0.02, x0 + 0.09, 0.62, 1.2, -hw + 0.02, hw - 0.02, 0.03, col, M.metal);
  for (const sd of [-1, 1]) rb(P, -1.95, -1.15, 0.84, 1.05, sd * (hw - 0.3) - 0.2, sd * (hw - 0.3) + 0.2, 0.06, 0x2c2d2f, M.plain);
  rb(P, x1 - 0.06, x1 + 0.04, 1.2, 1.3, -hw + 0.02, hw - 0.02, 0.02, sh(col, 0.8), M.metal); // bed cap rail
  for (const sd of [-1, 1]) P.box(-0.68, -0.6, 0.5, 1.2, sd * hw - 0.012, sd * hw + 0.012, 0x141415, M.plain); // cab / bed break
  // cargo: tarp mound / tyre / jerry cans
  const k = v % 3;
  if (k === 0) { const g = new THREE.SphereGeometry(0.7, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2); g.scale(1.0, 0.45, 0.85); g.translate(-1.7, 0.84, 0); P.add(g, null, 0x55613f, M.cloth); g.dispose(); }
  else if (k === 1) { const t = new THREE.TorusGeometry(0.33, 0.12, 6, 14); t.rotateX(Math.PI / 2); t.translate(-1.2, 0.96, 0.3); P.add(t, null, 0x1f2022, M.plain); t.dispose(); rb(P, -2.3, -1.7, 0.84, 1.25, -0.6, 0.0, 0.03, 0xa27a4c, M.vplanks); }
  else for (let i = 0; i < 3; i++) rb(P, -2.4 + i * 0.3, -2.18 + i * 0.3, 0.84, 1.3, 0.3, 0.75, 0.02, i === 1 ? 0xb8352c : 0x56603f, M.metal);
  weather(P, g0, 0.0, 1.0, DUST, 0.42, 0.06);
}

// ------------------------------------------------------------------ van 5.0 x 2.1 x 2.3
export function van(P: Parts, v: number, detail: boolean) {
  const g0 = P.geos.length;
  const col = [0xeeeae0, 0x9fb9cc, 0xe2c25a, 0x46604e][v % 4];
  const s: Cab = { L: 5.0, W: 2.0, r: 0.4, tw: 0.28, wheels: [-1.6, 1.55], c: 0.42, hood: 1.08, belt: 1.2, roof: 2.3, nose: 2.5, rearX: -2.5, xws: 1.55, xwt: 0.95, xrb: -2.42, xbb: -2.5, col, trim: 0x4a4d50, gw: 1.9,
    sideGlass: [[1.48, 1.3], [0.98, 2.16], [0.32, 2.16], [0.32, 1.3]] };
  cabVehicle(P, s, detail, v);
  const hw = 0.95;
  // sliding-door seam + rail, rear doors with windows, roof rack, livery stripe
  for (const sd of [-1, 1]) {
    const zf = sd * hw;
    if (detail) { for (const x of [-0.95, 0.22]) P.box(x - 0.012, x + 0.012, 0.5, 2.15, zf - 0.008, zf + 0.008, sh(col, 0.55), M.plain); P.box(-1.3, 0.2, 1.72, 1.75, zf - 0.01, zf + 0.01, sh(col, 0.6), M.metal); }
    P.box(-2.3, 1.2, 0.86, 1.02, zf - 0.006, zf + 0.006, v % 4 === 0 ? 0x2e6fa8 : v % 4 === 1 ? 0xf2f0ea : 0x7a2a22, M.paint);
  }
  P.box(-2.52, -2.5, 0.55, 2.15, -0.012, 0.012, sh(col, 0.55), M.plain);
  for (const sd of [-1, 1]) P.box(-2.53, -2.5, 1.45, 2.0, sd * 0.45 - 0.32, sd * 0.45 + 0.32, GLASS, VGLASS);
  if (detail) {
    for (const x of [-2.0, -0.9, 0.2]) P.box(x - 0.03, x + 0.03, 2.3, 2.38, -0.85, 0.85, 0x3a3c3f, M.metal);
    for (const sd of [-1, 1]) P.box(-2.1, 0.3, 2.36, 2.4, sd * 0.85 - 0.03, sd * 0.85 + 0.03, 0x3a3c3f, M.metal);
  }
  weather(P, g0, 0.0, 1.1, DUST, 0.4, 0.05);
}

// ------------------------------------------------------------------ jeep 4.0 x 2.0 x 1.8 (military, open top / canvas top)
export function jeep(P: Parts, v: number, detail: boolean) {
  const g0 = P.geos.length;
  const col = v % 3 === 2 ? 0x7d7459 : OLIVE;
  const s: Cab = { L: 3.9, W: 1.8, r: 0.43, tw: 0.32, wheels: [-1.25, 1.3], c: 0.55, hood: 1.05, belt: 1.08, roof: 1.62, nose: 1.95, rearX: -1.95, xws: 0.48, xwt: 0.42, xrb: -1.7, xbb: -1.75, col, trim: OLIVE_D, rim: OLIVE_D, open: true };
  cabVehicle(P, s, detail, v);
  const hw = 0.9;
  // tub interior: dark floor, seats, roll bar
  P.box(-1.75, 0.4, 1.081, 1.09, -hw + 0.09, hw - 0.09, 0x2a2c24, M.plain);
  for (const z of [-0.42, 0.42]) { rb(P, -0.25, 0.25, 1.09, 1.28, z - 0.25, z + 0.25, 0.06, 0x3a3326, M.cloth); rb(P, -0.32, -0.18, 1.09, 1.7, z - 0.24, z + 0.24, 0.05, 0x3a3326, M.cloth); }
  rb(P, -1.5, -0.8, 1.09, 1.3, -0.7, 0.7, 0.06, 0x3a3326, M.cloth);
  if (v % 2 === 1) {
    // canvas soft top over the rear
    rb(P, -1.85, 0.4, 1.58, 1.8, -hw + 0.02, hw - 0.02, 0.08, 0x5a5f45, M.cloth);
    for (const sd of [-1, 1]) P.box(-1.8, -0.3, 1.18, 1.6, sd * (hw - 0.03) - 0.02, sd * (hw - 0.03) + 0.02, 0x50563d, M.cloth);
  } else {
    for (const sd of [-1, 1]) P.beam(-1.0, 1.08, sd * (hw - 0.08), -1.0, 1.72, sd * (hw - 0.12), 0.07, 0x2f3328, M.metal);
    P.beam(-1.0, 1.72, -hw + 0.1, -1.0, 1.72, hw - 0.1, 0.07, 0x2f3328, M.metal);
  }
  // fender flares, spare wheel, jerry can, steering wheel, hood star, antenna
  for (const wx of s.wheels) for (const sd of [-1, 1]) rb(P, wx - 0.6, wx + 0.6, 1.0, 1.1, sd * hw - 0.12, sd * hw + 0.04 * sd, 0.03, OLIVE_D, M.metal);
  { const t = new THREE.CylinderGeometry(0.4, 0.4, 0.26, 14); t.rotateZ(Math.PI / 2); t.translate(-2.05, 0.95, 0.3); P.add(t, null, 0x1e1f21, M.plain); t.dispose(); const r = new THREE.CylinderGeometry(0.24, 0.24, 0.28, 12); r.rotateZ(Math.PI / 2); r.translate(-2.06, 0.95, 0.3); P.add(r, null, OLIVE_D, M.metal); r.dispose(); }
  rb(P, -2.1, -1.95, 0.6, 1.05, -0.62, -0.28, 0.02, 0x4f5a3a, M.metal);
  { const t = new THREE.TorusGeometry(0.16, 0.025, 4, 12); t.rotateY(Math.PI / 2); t.rotateZ(-0.4); t.translate(0.2, 1.38, 0.42); P.add(t, null, 0x1e1f21, M.plain); t.dispose(); }
  if (detail) {
    const star: number[] = [];
    const cx = 1.25, cz = 0, y = s.hood + 0.008, R = 0.26, r2 = 0.1;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2, b = a + Math.PI / 5, c = a - Math.PI / 5;
      star.push(cx, y, cz, cx + Math.cos(c) * r2, y, cz + Math.sin(c) * r2, cx + Math.cos(a) * R, y, cz + Math.sin(a) * R);
      star.push(cx, y, cz, cx + Math.cos(a) * R, y, cz + Math.sin(a) * R, cx + Math.cos(b) * r2, y, cz + Math.sin(b) * r2);
    }
    // ensure upward-facing winding
    for (let i = 0; i < star.length; i += 9) { const ax = star[i + 3] - star[i], az = star[i + 5] - star[i + 2], bx = star[i + 6] - star[i], bz = star[i + 8] - star[i + 2]; if (az * bx - ax * bz < 0) { for (let k = 0; k < 3; k++) { const t = star[i + 3 + k]; star[i + 3 + k] = star[i + 6 + k]; star[i + 6 + k] = t; } } }
    P.tris(star, 0xe8e4d4, M.paint);
    P.beam(-1.85, 1.1, -0.8, -1.95, 2.3, -0.8, 0.02, 0x222222, M.metal);
  }
  weather(P, g0, 0.0, 1.0, DUST, 0.5, 0.06);
}

// ------------------------------------------------------------------ military cargo truck 7.0 x 2.5 x 3.0
function extrudeX(P: Parts, pts: [number, number][], x0: number, x1: number, bev: number, col: number, mat: number) {
  const shp = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  const depth = Math.max(0.01, x1 - x0 - 2 * bev);
  const g = new THREE.ExtrudeGeometry(shp, { depth, bevelEnabled: bev > 0, bevelThickness: bev, bevelSize: bev, bevelSegments: 1, curveSegments: 6 });
  g.rotateY(Math.PI / 2); // shape x -> -z, extrusion z -> x
  g.translate(x0 + bev, 0, 0);
  P.add(g, null, col, mat); g.dispose();
}
export function milTruck(P: Parts, v: number, detail: boolean) {
  const g0 = P.geos.length;
  const col = v % 3 === 1 ? 0x6e6a4c : OLIVE, canvas = v % 3 === 1 ? 0x7a7356 : 0x646b4a;
  const s: Cab = { L: 7.0, W: 2.4, r: 0.56, tw: 0.42, wheels: [2.72, -1.4, -2.65], c: 0.8, hood: 1.8, belt: 1.82, roof: 2.92, nose: 3.5, rearX: 1.82, xws: 3.38, xwt: 3.2, xrb: 1.98, xbb: 1.92, col, trim: OLIVE_D, rim: OLIVE_D, noRearLights: true }; // cab-forward
  cabVehicle(P, s, detail, v);
  const hw = 1.2;
  // chassis rails + flatbed + side boards
  for (const sd of [-1, 1]) P.box(-3.4, 3.2, 0.62, 0.9, sd * 0.55 - 0.1, sd * 0.55 + 0.1, 0x2b2e26, M.metal);
  rb(P, -3.5, 1.72, 0.95, 1.2, -hw, hw, 0.03, sh(col, 0.85), M.planks);
  for (const sd of [-1, 1]) rb(P, -3.5, 1.72, 1.2, 1.62, sd > 0 ? hw - 0.07 : -hw, sd > 0 ? hw : -hw + 0.07, 0.02, col, M.vplanks);
  P.box(1.72, 1.84, 0.95, 2.6, -hw + 0.1, hw - 0.1, 0x16171a, M.plain); // cab / body break
  // canvas cover: rounded-top cross-section extruded along X, bows as raised bands
  const sec: [number, number][] = [[-hw + 0.04, 1.6]];
  for (let i = 0; i <= 8; i++) { const a = Math.PI - (i / 8) * Math.PI; sec.push([Math.cos(a) * (hw - 0.04), 2.45 + Math.sin(a) * 0.52]); }
  sec.push([hw - 0.04, 1.6]);
  extrudeX(P, sec, -3.45, 1.66, 0.06, canvas, M.cloth);
  if (detail) for (let x = -3.0; x < 1.6; x += 0.95) {
    const band: [number, number][] = [[-hw + 0.01, 1.6]];
    for (let i = 0; i <= 8; i++) { const a = Math.PI - (i / 8) * Math.PI; band.push([Math.cos(a) * (hw - 0.01), 2.45 + Math.sin(a) * 0.55]); }
    band.push([hw - 0.01, 1.6]);
    extrudeX(P, band, x - 0.05, x + 0.05, 0, sh(canvas, 0.8), M.cloth);
  }
  // tie-down ropes along the canvas hem, rear flap rolled up with dark load space
  for (const sd of [-1, 1]) for (let x = -3.3; x < 1.55; x += 0.45) P.beam(x, 1.62, sd * (hw + 0.005), x + 0.08, 1.75, sd * (hw + 0.005), 0.025, 0xc9b48a, M.cloth);
  P.box(-3.52, -3.45, 1.62, 2.7, -hw + 0.12, hw - 0.12, 0x17181a, M.plain);
  P.hcyl(-3.52, 2.75, 0, 0.14, 2.2, 8, 'z', sh(canvas, 0.9), M.cloth);
  // fuel tank, steps, spare wheel behind the cab, exhaust, bumper stencil, mud flaps
  P.hcyl(0.1, 0.78, hw - 0.3, 0.26, 1.1, 12, 'x', 0x3a3f30, M.metal);
  for (const sd of [-1, 1]) for (const y of [0.5, 0.95]) P.box(1.88, 2.14, y, y + 0.05, sd * (hw - 0.05) - 0.12, sd * (hw - 0.05) + 0.12, 0x2b2e26, M.metal);
  P.cyl(1.78, 1.85, -hw + 0.22, 0.07, 0.07, 1.3, 8, 0x2a2a2a, M.metal);
  if (detail) {
    P.box(3.62, 3.625, 0.82, 0.92, 0.35, 0.95, 0xe8e4d4, M.paint);
    for (const sd of [-1, 1]) P.box(-3.5, -3.45, 0.2, 0.75, sd * (hw - 0.35) - 0.25, sd * (hw - 0.35) + 0.25, 0x1e1f21, M.plain);
    // headlight guards
    for (const sd of [-1, 1]) P.box(3.52, 3.56, s.hood - 0.36, s.hood - 0.1, sd * (hw - 0.24) - 0.18, sd * (hw - 0.24) + 0.18, 0x2b2e26, M.metal);
  }
  weather(P, g0, 0.0, 1.4, DUST, 0.5, 0.05);
}

// ------------------------------------------------------------------ box delivery truck 7.5 x 2.5 x 3.2
export function deliveryTruck(P: Parts, v: number, detail: boolean) {
  const g0 = P.geos.length;
  const cab = [0xb8352c, 0x2e5f8a, 0xeeeae0, 0x3f6a4a][v % 4];
  const box = [0xf0eee8, 0xe8e2d2, 0xd9dcdf, 0xf2efe6][v % 4];
  const s: Cab = { L: 7.5, W: 2.3, r: 0.5, tw: 0.32, wheels: [2.75, -2.25], c: 0.68, hood: 1.5, belt: 1.62, roof: 2.75, nose: 3.75, rearX: 1.3, xws: 2.95, xwt: 2.55, xrb: 1.45, xbb: 1.4, col: cab, trim: 0x3a3c3f, noRearLights: true, dual: true };
  cabVehicle(P, s, detail, v);
  const hw = 1.25;
  // chassis + box body with corner posts, rub rails, roll-up rear door, livery
  for (const sd of [-1, 1]) P.box(-3.6, 3.3, 0.6, 0.85, sd * 0.5 - 0.09, sd * 0.5 + 0.09, 0x2b2d30, M.metal);
  rb(P, -3.75, 1.15, 0.92, 3.2, -hw, hw, 0.06, box, M.plain);
  for (const x of [-3.72, 1.12]) for (const sd of [-1, 1]) P.box(x - 0.05, x + 0.05, 0.9, 3.2, sd * hw - 0.05, sd * hw + 0.05, 0xb9bcbf, M.metal);
  for (const sd of [-1, 1]) {
    P.box(-3.75, 1.15, 0.9, 1.05, sd * hw - 0.04, sd * hw + 0.04 * sd, 0x8a8d90, M.metal);
    P.box(-3.75, 1.15, 3.08, 3.2, sd * hw - 0.03, sd * hw + 0.03, 0xb9bcbf, M.metal);
    const lc = [0xb8352c, 0x2e5f8a, 0xe0a52a, 0x3f6a4a][(v + 1) % 4];
    P.box(-3.3, 0.9, 1.35, 1.6, sd * hw - 0.005, sd * hw + 0.005 * sd + 0.005, lc, M.paint);
    if (detail) { P.box(-2.2, -0.2, 1.9, 2.7, sd * hw - 0.004, sd * hw + 0.008 * sd, sh(lc, 1.0), M.paint); P.box(-2.05, -0.35, 2.05, 2.55, sd * hw - 0.003, sd * hw + 0.012 * sd, 0xf6f2ea, M.paint); }
  }
  P.box(-3.79, -3.74, 1.0, 3.05, -hw + 0.12, hw - 0.12, 0xc9ccce, M.planks);
  if (detail) { P.box(-3.82, -3.78, 1.0, 1.12, -0.25, 0.25, 0x3a3c3f, M.metal); for (const sd of [-1, 1]) rbox(P, -3.8, 0.95, sd * (hw - 0.2), 0.05, 0.2, 0.14, 0.01, TAIL, M.lamp); }
  // under-run bar, side guards, fuel tank, exhaust stack, deflector
  P.box(-3.7, -3.55, 0.45, 0.6, -hw + 0.15, hw - 0.15, 0x3a3c3f, M.metal);
  for (const sd of [-1, 1]) P.box(-1.6, 2.1, 0.5, 0.56, sd * (hw - 0.06) - 0.03, sd * (hw - 0.06) + 0.03, 0x8a8d90, M.metal);
  P.hcyl(1.6, 0.75, -hw + 0.32, 0.24, 0.9, 12, 'x', 0xb9bcbf, M.metal);
  P.cyl(1.32, 1.4, hw - 0.18, 0.06, 0.06, 1.6, 8, 0x555555, M.metal);
  weather(P, g0, 0.0, 1.3, DUST, 0.42, 0.04);
}

// ------------------------------------------------------------------ forklift 2.6 x 1.3 x 2.2 (forks toward +X)
export function forklift(P: Parts, v: number, detail: boolean) {
  const g0 = P.geos.length;
  const Y = [0xe3a62a, 0xd8862a, 0xc9b13a][v % 3], BLK = 0x222325;
  const hw = 0.6;
  // chassis + counterweight (rounded rear) + engine cover
  rb(P, -1.0, 0.55, 0.22, 0.75, -hw, hw, 0.06, Y, M.paint);
  rb(P, -1.25, -0.6, 0.18, 1.05, -hw + 0.02, hw - 0.02, 0.14, sh(Y, 0.78), M.metal);
  rb(P, -0.75, 0.15, 0.75, 0.98, -hw + 0.08, hw - 0.08, 0.08, Y, M.paint);
  for (let i = 0; i < 4; i++) P.box(-1.26, -1.25, 0.32 + i * 0.16, 0.4 + i * 0.16, -hw + 0.1, hw - 0.1, i % 2 ? BLK : 0xf0c040, M.paint);
  // seat, steering column + wheel
  rb(P, -0.6, -0.2, 0.98, 1.12, -0.25, 0.25, 0.05, 0x2a2a2a, M.cloth); rb(P, -0.66, -0.56, 1.05, 1.5, -0.25, 0.25, 0.05, 0x2a2a2a, M.cloth);
  P.beam(0.25, 0.95, 0, 0.12, 1.35, 0, 0.05, BLK, M.metal);
  { const t = new THREE.TorusGeometry(0.15, 0.02, 4, 12); t.rotateX(Math.PI / 2); t.rotateZ(0.5); t.translate(0.12, 1.37, 0); P.add(t, null, BLK, M.plain); t.dispose(); }
  // overhead guard: 4 posts + roof grid
  for (const x of [-0.85, 0.32]) for (const sd of [-1, 1]) P.box(x - 0.04, x + 0.04, 0.75, 2.12, sd * (hw - 0.05) - 0.04, sd * (hw - 0.05) + 0.04, BLK, M.metal);
  rb(P, -0.92, 0.4, 2.1, 2.18, -hw + 0.0, hw - 0.0, 0.02, BLK, M.metal);
  if (detail) for (let i = 1; i < 5; i++) { const x = -0.92 + (1.32 * i) / 5; P.box(x - 0.015, x + 0.015, 2.17, 2.2, -hw + 0.05, hw - 0.05, 0x3a3b3d, M.metal); }
  // mast (two channels + crossbars), carriage, forks
  for (const sd of [-1, 1]) { P.box(0.6, 0.72, 0.1, 2.2, sd * 0.32 - 0.05, sd * 0.32 + 0.05, 0x3c3e41, M.metal); P.box(0.62, 0.7, 0.1, 2.15, sd * 0.24 - 0.03, sd * 0.24 + 0.03, 0x55585c, M.metal); }
  for (const y of [0.9, 1.6, 2.12]) P.box(0.6, 0.72, y - 0.04, y + 0.04, -0.37, 0.37, 0x3c3e41, M.metal);
  P.box(0.72, 0.8, 0.12, 0.78, -0.42, 0.42, 0x2f3134, M.metal);
  for (let i = 0; i < 5; i++) P.box(0.73, 0.79, 0.34 + i * 0.1, 0.36 + i * 0.1, -0.4, 0.4, 0x55585c, M.metal);
  for (const z of [-0.26, 0.26]) { P.box(0.8, 1.3, 0.04, 0.1, z - 0.06, z + 0.06, 0x2a2b2d, M.metal); P.box(0.8, 0.86, 0.04, 0.72, z - 0.06, z + 0.06, 0x2a2b2d, M.metal); }
  if (v === 1) { // pallet + boxes on the forks
    P.box(0.86, 1.3, 0.12, 0.24, -0.5, 0.5, 0xa98456, M.planks);
    rb(P, 0.88, 1.28, 0.24, 0.7, -0.46, 0.46, 0.02, 0xb89a6a, M.card);
  }
  // wheels (front drive larger), warning beacon, lights
  for (const sd of [-1, 1]) { wheel(P, 0.32, sd * (hw - 0.12), 0.3, 0.24, 0x3a3c3f, 12, 0.3, detail); wheel(P, -0.85, sd * (hw - 0.11), 0.24, 0.22, 0x3a3c3f, 12, 0.24, detail); }
  P.cyl(-0.3, 2.18, 0, 0.07, 0.07, 0.1, 8, 0xe86a1a, M.lamp);
  for (const sd of [-1, 1]) rbox(P, 0.36, 2.0, sd * (hw - 0.06), 0.06, 0.08, 0.1, 0.01, LAMP, M.lamp);
  weather(P, g0, 0.0, 0.8, 0x6e6556, 0.35, 0.05);
}

// ------------------------------------------------------------------ tractor 3.8 x 2.0 x 2.6 (front toward +X)
export function tractor(P: Parts, v: number, detail: boolean) {
  const g0 = P.geos.length;
  const col = [0xb8352c, 0x3f7a3a, 0x2e5f8a][v % 3], rim = v % 3 === 1 ? 0xe0b030 : 0xd9d6cc, roofC = v % 3 === 1 ? 0xe0b030 : 0xeeeae0;
  // rear big wheels + front wheels
  for (const sd of [-1, 1]) {
    wheel(P, -0.85, sd * 0.76, 0.82, 0.46, rim, 16, 0.82, detail);
    wheel(P, 1.25, sd * 0.66, 0.44, 0.26, rim, 14, 0.44, detail);
    // lugged tread hint: raised ribs on rear tyres
    if (detail) for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; P.cbox(-0.85 + Math.cos(a) * 0.82, 0.82 + Math.sin(a) * 0.82, sd * 0.76, 0.12, 0.05, 0.44, 0x18191a, M.plain, 0); }
  }
  // chassis, engine hood with grille, front weights
  rb(P, -1.1, 1.6, 0.55, 0.85, -0.38, 0.38, 0.04, 0x2a2b2d, M.metal);
  const hood: [number, number][] = [[-0.25, 0.8], [1.8, 0.8], [1.9, 0.95], [1.9, 1.32], [1.75, 1.45], [-0.25, 1.52]];
  extrude(P, hood, 0.82, 0.07, col, M.metal);
  P.box(1.9, 1.93, 0.9, 1.35, -0.3, 0.3, 0x1e1f21, M.plain);
  if (detail) for (let i = 0; i < 4; i++) P.box(1.92, 1.95, 0.95 + i * 0.1, 0.98 + i * 0.1, -0.3, 0.3, 0x6a6d70, M.metal);
  for (const sd of [-1, 1]) rbox(P, 1.84, 1.3, sd * 0.33, 0.06, 0.12, 0.12, 0.02, LAMP, M.lamp);
  for (let i = 0; i < 3; i++) rb(P, 1.95, 2.05, 0.62 + i * 0.1, 0.7 + i * 0.1, -0.35, 0.35, 0.02, 0x2a2b2d, M.metal);
  // cab: floor, four posts, glazing, roof, seat, steering wheel
  rb(P, -1.55, -0.15, 1.05, 1.2, -0.62, 0.62, 0.03, 0x2a2b2d, M.metal);
  for (const x of [-1.5, -0.25]) for (const sd of [-1, 1]) P.box(x - 0.04, x + 0.04, 1.2, 2.5, sd * 0.58 - 0.04, sd * 0.58 + 0.04, 0x2a2b2d, M.metal);
  rb(P, -1.62, -0.12, 2.44, 2.6, -0.7, 0.7, 0.05, roofC, M.paint);
  P.box(-0.27, -0.24, 1.55, 2.4, -0.55, 0.55, GLASS, VGLASS);
  P.box(-1.52, -1.49, 1.6, 2.4, -0.55, 0.55, GLASS, VGLASS);
  for (const sd of [-1, 1]) P.box(-1.46, -0.3, 1.6, 2.4, sd * 0.58 - 0.012, sd * 0.58 + 0.012, GLASS, VGLASS);
  rb(P, -1.25, -0.85, 1.2, 1.4, -0.25, 0.25, 0.05, 0x2a2a2a, M.cloth); rb(P, -1.32, -1.2, 1.3, 1.85, -0.25, 0.25, 0.04, 0x2a2a2a, M.cloth);
  { const t = new THREE.TorusGeometry(0.17, 0.02, 4, 12); t.rotateX(Math.PI / 2); t.rotateZ(0.6); t.translate(-0.45, 1.62, 0); P.add(t, null, 0x1e1f21, M.plain); t.dispose(); }
  // rear fenders over the big wheels (curved, extruded arc)
  for (const sd of [-1, 1]) {
    const fen: [number, number][] = [];
    const R = 0.96, R2 = 0.9;
    for (let i = 0; i <= 8; i++) { const a = Math.PI * 0.15 + (i / 8) * Math.PI * 0.7; fen.push([-0.85 + Math.cos(a) * R, 0.82 + Math.sin(a) * R]); }
    for (let i = 8; i >= 0; i--) { const a = Math.PI * 0.15 + (i / 8) * Math.PI * 0.7; fen.push([-0.85 + Math.cos(a) * R2, 0.82 + Math.sin(a) * R2]); }
    extrude(P, fen, 0.5, 0.02, col, M.metal, sd * 0.76);
  }
  // exhaust stack + air intake, rear hitch
  P.cyl(0.35, 1.45, -0.28, 0.05, 0.06, 1.05, 8, 0x2a2a2a, M.metal);
  P.cyl(0.35, 2.5, -0.28, 0.06, 0.05, 0.08, 8, 0x1a1a1a, M.metal);
  P.cyl(0.55, 1.45, 0.28, 0.06, 0.06, 0.5, 8, sh(col, 0.8), M.metal);
  P.box(-1.75, -1.1, 0.45, 0.55, -0.35, 0.35, 0x2a2b2d, M.metal);
  for (const sd of [-1, 1]) P.beam(-1.1, 0.75, sd * 0.25, -1.75, 0.5, sd * 0.32, 0.06, 0x3a3b3d, M.metal);
  weather(P, g0, 0.0, 1.2, 0x7a6448, 0.55, 0.07);
}

// ------------------------------------------------------------------ procedural sedan (fallback if the KayKit cars fail to load)
export function sedan(P: Parts, v: number, detail: boolean) {
  const g0 = P.geos.length;
  const col = [0x5f80a0, 0xc23b2e, 0xe6e2d8, 0xd9a441][v % 4];
  const s: Cab = { L: 4.3, W: 1.8, r: 0.34, tw: 0.24, wheels: [-1.35, 1.3], c: 0.34, hood: 0.86, belt: 0.92, roof: 1.45, nose: 2.15, rearX: -2.15, xws: 0.85, xwt: 0.25, xrb: -0.85, xbb: -1.45, col, trim: CHROME };
  cabVehicle(P, s, detail, v);
  weather(P, g0, 0.0, 0.8, DUST, 0.35, 0.05);
}

export const VEHICLES = { pickup, van, jeep, mil_truck: milTruck, delivery_truck: deliveryTruck, forklift, tractor };
export { h1, pick };
