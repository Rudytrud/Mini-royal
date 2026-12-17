import { winter, onMapChange } from '../../shared/theme';
// The six original Mini Royale fighters, built on the shared KayKit rig:
// base body parts are mixed across the five CC0 bases, repainted per outfit tint, and dressed
// with original procedural costume parts parented to bones (see kit.ts).
import type { CharacterId } from '../../shared/types';
import type { BaseName } from './assets';
import type { CellPaint } from './paint';
import { Kit } from './kit';
import * as THREE from 'three';
import { Color, LinearSRGBColorSpace } from 'three';

export type Slot = 'Head' | 'Body' | 'Arm' | 'Leg';
export interface Tint {
  name: string;
  paint: Partial<Record<Slot, CellPaint>>;
  /** costume palette */
  c: Record<string, number>;
}
export interface FighterDef {
  id: CharacterId;
  label: string;
  /** which base provides each skinned slot; null = slot hidden (e.g. Phantom's helmet replaces the head) */
  mix: Record<Slot, BaseName | null>;
  /** UI accent color */
  accent: number;
  tints: Tint[];
  infected?: Tint;
  costume(k: Kit, c: Record<string, number>): void;
  /** shoulder width factor (moves the arm joints outward) */
  shoulders?: number;
  roughness?: number; metalness?: number;
  /** visual-only scale (Boss reads bigger; collider/stats unchanged) */
  visualScale?: number;
  /** character-signature back silhouettes for backpack 1..3 (falls back to the generic packs) */
  packs?: (k: Kit, kind: number, c: Record<string, number>) => void;
  /** backpack palette keys */
  pack: { main: string; trim: string };
  /** dark floor: [hue, saturation] that near-black costume values lift into, + texture floor color */
  dark: [number, number, number];
  /** render-only body type: chest bone scale [x, z] (colliders/stats unchanged) */
  build?: [number, number];
}

// ------------------------------------------------------------------ landmarks (model units)
// head: center ~ (0,1.70,0), half extents x .54, front z .5, top 2.19; eyes y 1.54–1.67 at z .44
// torso: y .38–1.25, half width .39, front z .34, back z -.33; belt y .51–.64; neck y ~1.24
// arms in rest pose are horizontal along ±x at y ~1.1; legs x ±.17, boots y 0–.22
const SKIN = 0xf2b993, SKIN_TAN = 0xe3a072, SKIN_DEEP = 0xb9784f;

function sunglasses(k: Kit, frame: number, lens: number, y = 1.605, z = 0.462, wide = 1) {
  k.sym((s) => {
    k.box('head', 0.25 * wide, 0.14, 0.05, lens, { p: [s * 0.145 * wide, y, z], r: [0, s * 0.12, 0] }, 0.03);
  });
  k.box('head', 0.13, 0.035, 0.04, frame, { p: [0, y + 0.04, z + 0.02] }, 0.01);
  k.sym((s) => k.box('head', 0.05, 0.035, 0.36, frame, { p: [s * 0.29 * wide, y + 0.04, z - 0.16] }, 0.01));
}
/** thin folded collar (lathe profile with a bevelled hem) instead of a fat torus */
function collar(k: Kit, col: number, y = 1.2, r = 0.3, h = 0.11, bone = 'chest') {
  k.lathe(bone, [[r - 0.06, 0], [r + 0.01, 0.005], [r + 0.035, 0.03], [r + 0.03, h * 0.75], [r - 0.01, h], [r - 0.06, h * 0.95]], col, { p: [0, y, 0], s: [1.08, 1, 1] }, 18);
}
function scarf(k: Kit, col: number, dark: number, big = 1) {
  collar(k, col, 1.18, 0.3 * big, 0.12);
  k.lathe('chest', [[0.27, 0], [0.33, 0.01], [0.335, 0.04], [0.3, 0.055], [0.26, 0.05]], dark, { p: [0, 1.2, 0], s: [1.1, 1, 1], r: [0.12, 0, 0] }, 18);
  // knot + draped tail on the chest
  k.extrude('chest', [[-0.2, 0], [0.2, 0], [0.04, -0.3], [-0.03, -0.33]], 0.05, col, { p: [0.05, 1.2, 0.34], r: [-0.28, 0, 0.12] }, 0.02);
  k.sphere('chest', 0.07 * big, dark, { p: [0.04, 1.2, 0.33], s: [1.2, 0.9, 0.8] }, 10);
}
function pouch(k: Kit, bone: string, x: number, y: number, z: number, col: number, flap: number, w = 0.15, h = 0.17, d = 0.08, ry = 0) {
  k.box(bone, w, h, d, col, { p: [x, y, z], r: [0, ry, 0] }, 0.025);
  k.box(bone, w + 0.012, h * 0.35, d + 0.014, flap, { p: [x, y + h * 0.36, z + 0.004], r: [0, ry, 0] }, 0.02);
}
function glove(k: Kit, col: number, cuff: number) {
  k.sym((s) => {
    const side = s > 0 ? 'l' : 'r';
    k.box(`hand.${side}`, 0.2, 0.2, 0.25, col, { p: [s * 0.885, 1.1, 0.0] }, 0.075);
    k.cyl(`wrist.${side}`, 0.12, 0.12, 0.07, cuff, { p: [s * 0.77, 1.1, 0], r: [0, 0, Math.PI / 2] }, 10);
  });
}
/** rounded teardrop feather card outline (tip at origin, hanging toward -y) */
function teardrop(w: number, L: number): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; pts.push([w * Math.sin(a) * Math.sin(a / 2), -L * (1 - Math.cos(a)) / 2]); }
  return pts;
}
function frogEye(k: Kit, x: number, y: number, z: number, skin: number, white: number, pupil: number, r = 0.17) {
  k.sphere('head', r, skin, { p: [x, y, z] }, 16);
  k.sphere('head', r * 0.78, white, { p: [x * 1.02, y + r * 0.08, z + r * 0.42] }, 14);
  k.sphere('head', r * 0.4, pupil, { p: [x * 1.03, y + r * 0.1, z + r * 0.98] }, 10);
  k.sphere('head', r * 0.12, 0xffffff, { p: [x * 1.03 + 0.03, y + r * 0.28, z + r * 1.2] }, 6);
}

// ------------------------------------------------------------------ the roster
export let FIGHTERS: FighterDef[] = [
  {
    id: 'ranger', label: 'Ranger', accent: 0x5fbf3a, shoulders: 1.2, dark: [0.2, 0.28, 0x2c3324], build: [1.06, 1.02],
    mix: { Head: 'Knight', Body: 'Knight', Arm: 'Knight', Leg: 'Knight' },
    pack: { main: 'pack', trim: 'strap' },
    tints: [
      { name: 'Olive', c: { vest: 0x5f6b37, vest2: 0x48532a, pouch: 0x8c8456, flap: 0x6b6440, scarf: 0x4f8a2e, scarf2: 0x3b6a22, strap: 0x3a3325, pack: 0x6e5a3a, brass: 0xc9a24f },
        paint: { Head: { 0: SKIN_TAN, 1: 0xf5c63a }, Body: { 3: 0x5f6b37, 7: 0x48532a, 6: 0x4a3a28, 8: 0x5f6b37, 9: 0x6c7442, 10: 0xc9a24f, 15: 0x2f3522 },
          Arm: { 3: SKIN_TAN, 7: 0x3b3226, 4: 0x2a2520, 6: 0x5f6b37 }, Leg: { 3: 0x5a4330, 7: 0x3c4428, 6: 0x2e2a22, 15: 0x4c5a30 } } },
      { name: 'Desert', c: { vest: 0x9b8657, vest2: 0x7c6a42, pouch: 0xb39d6a, flap: 0x8c7a4f, scarf: 0xb4532a, scarf2: 0x8a3c1d, strap: 0x4a3a28, pack: 0x8a6f45, brass: 0xc9a24f },
        paint: { Head: { 0: SKIN_TAN, 1: 0xf5c63a }, Body: { 3: 0x9b8657, 7: 0x7c6a42, 6: 0x5a4330, 8: 0x9b8657, 9: 0xa8946a, 10: 0xc9a24f, 15: 0x4e4330 },
          Arm: { 3: SKIN_TAN, 7: 0x5a4330, 4: 0x3a2e22, 6: 0x9b8657 }, Leg: { 3: 0x4a3626, 7: 0x6f6040, 6: 0x3a2e22, 15: 0x857350 } } },
      { name: 'Midnight', c: { vest: 0x3c4a5a, vest2: 0x2c3744, pouch: 0x52606e, flap: 0x3a4652, scarf: 0xd9a03a, scarf2: 0xa8771f, strap: 0x23272d, pack: 0x404a55, brass: 0xd9a03a },
        paint: { Head: { 0: SKIN_TAN, 1: 0xf5c63a }, Body: { 3: 0x3c4a5a, 7: 0x2c3744, 6: 0x23272d, 8: 0x3c4a5a, 9: 0x4a5866, 10: 0xd9a03a, 15: 0x1d232a },
          Arm: { 3: SKIN_TAN, 7: 0x23272d, 4: 0x1b1e22, 6: 0x3c4a5a }, Leg: { 3: 0x2a2622, 7: 0x2c3744, 6: 0x1b1e22, 15: 0x34404d } } },
    ],
    costume(k, c) {
      scarf(k, c.scarf, c.scarf2, 1.08);
      // tactical vest: front plate carrier + magazine pouches
      k.box('chest', 0.62, 0.42, 0.1, c.vest2, { p: [0, 0.98, 0.33] }, 0.04);
      pouch(k, 'chest', -0.2, 0.86, 0.39, c.pouch, c.flap); pouch(k, 'chest', 0, 0.86, 0.4, c.pouch, c.flap); pouch(k, 'chest', 0.2, 0.86, 0.39, c.pouch, c.flap);
      k.sym((s) => k.box('chest', 0.1, 0.05, 0.74, c.strap, { p: [s * 0.22, 1.255, -0.0] }, 0.02));
      // belt kit
      k.box('hips', 0.84, 0.08, 0.74, c.strap, { p: [0, 0.57, 0], s: [1, 1, 1] }, 0.035);
      k.box('hips', 0.13, 0.1, 0.06, c.brass, { p: [0, 0.57, 0.375] }, 0.02);
      pouch(k, 'hips', 0.33, 0.5, 0.2, c.pouch, c.flap, 0.13, 0.16, 0.12, 0.6);
      pouch(k, 'hips', -0.33, 0.5, 0.2, c.pouch, c.flap, 0.13, 0.16, 0.12, -0.6);
      k.box('upperleg.r', 0.09, 0.22, 0.16, c.strap, { p: [-0.3, 0.42, 0.02] }, 0.03); // holster
      // knee pads + boot cuffs
      k.sym((s) => k.box(`lowerleg.${s > 0 ? 'l' : 'r'}`, 0.18, 0.13, 0.07, c.vest2, { p: [s * 0.17, 0.3, 0.15] }, 0.03));
      glove(k, c.strap, c.vest2);
      // olive headband (signature green on the crown) under tall swept spikes, saturated blond
      k.lathe('head', [[0.555, 0], [0.585, 0.01], [0.59, 0.1], [0.56, 0.12]], c.scarf, { p: [0, 1.95, -0.01], s: [1.0, 1, 0.96], r: [-0.1, 0, 0] }, 20);
      k.extrude('head', [[0, 0], [0.16, -0.04], [0.2, -0.3], [0.08, -0.26]], 0.03, c.scarf2, { p: [-0.12, 2.0, -0.58], r: [0.2, 0, 0] }, 0.012);
      ([[-0.26, 2.2, 0.22, 0.4, -0.35], [-0.08, 2.28, 0.3, 0.55, -0.1], [0.12, 2.28, 0.28, 0.55, 0.15], [0.3, 2.2, 0.2, 0.4, 0.4], [-0.16, 2.3, 0.0, 0.25, -0.25], [0.1, 2.32, -0.02, 0.2, 0.2], [0, 2.26, -0.25, -0.3, 0]] as const)
        .forEach(([x, y, z, rx, rz], i) => k.cone('head', 0.13, 0.36, i % 2 ? 0xffd95a : 0xf5c63a, { p: [x, y, z], r: [rx, 0, rz] }, 5));
      // wrist wraps
      k.sym((s) => k.cyl(`lowerarm.${s > 0 ? 'l' : 'r'}`, 0.11, 0.11, 0.1, c.strap, { p: [s * 0.62, 1.1, 0], r: [0, 0, Math.PI / 2] }, 10));
    },
  },
  {
    id: 'rogue', label: 'Rogue', accent: 0x9b4dff, shoulders: 0.86, dark: [0.76, 0.34, 0x2e2240], build: [0.86, 0.9],
    mix: { Head: 'Rogue', Body: 'Rogue', Arm: 'Rogue', Leg: 'Rogue' },
    pack: { main: 'jacket2', trim: 'black' },
    tints: [
      { name: 'Violet', c: { cap: 0x7a3ad6, cap2: 0x52249a, capLogo: 0xe9d4ff, hair: 0x8e3ae0, jacket: 0x6d2fc0, jacket2: 0x4b1f8a, black: 0x1f1c25, sole: 0xf3f0f7, lens: 0x2a1840 },
        paint: { Head: { 1: 0x8e3ae0 }, Body: { 8: 0x2a2433, 9: 0x1f1c25, 5: 0x2a2632, 6: 0x2a2632, 15: 0x1f1c25 },
          Arm: { 8: 0x6d2fc0, 9: 0x1f1c25, 5: 0x4b1f8a, 21: 0x1f1c25 }, Leg: { 15: 0x27232f, 19: 0xece8f2, 0: 0x7a3bd0 } } },
      { name: 'Cyan', c: { cap: 0x1b8fa0, cap2: 0x11606e, capLogo: 0xd8fbff, hair: 0x23bfc9, jacket: 0x177f8f, jacket2: 0x0f5664, black: 0x161c22, sole: 0xf2f6f7, lens: 0x0f2a33 },
        paint: { Head: { 1: 0x23bfc9 }, Body: { 8: 0x1d2a33, 9: 0x161c22, 5: 0x202830, 6: 0x202830, 15: 0x161c22 },
          Arm: { 8: 0x177f8f, 9: 0x161c22, 5: 0x0f5664, 21: 0x161c22 }, Leg: { 15: 0x1d242b, 19: 0xeef4f6, 0: 0x23bfc9 } } },
      { name: 'Blush', c: { cap: 0xf1eef2, cap2: 0xd23d86, capLogo: 0xe0428f, hair: 0xf06aa8, jacket: 0xd23d86, jacket2: 0x9c2361, black: 0x2a2228, sole: 0xffffff, lens: 0x401526 },
        paint: { Head: { 1: 0xf06aa8 }, Body: { 8: 0x2a2228, 9: 0x2a2228, 5: 0x2a2228, 6: 0x2a2228, 15: 0x2a2228 },
          Arm: { 8: 0xd23d86, 9: 0x2a2228, 5: 0x9c2361, 21: 0x2a2228 }, Leg: { 15: 0x2e262c, 19: 0xffffff, 0: 0xd23d86 } } },
    ],
    costume(k, c) {
      // signature-hue cap with a bold lightning emblem on the crown (reads from the 50° camera)
      k.sphere('head', 0.57, c.cap, { p: [0, 1.86, -0.02], s: [1, 0.72, 1.02] }, 16, false, undefined, [0, Math.PI / 2]);
      k.cyl('head', 0.58, 0.58, 0.07, c.cap2, { p: [0, 1.87, -0.02], s: [1, 1, 1.02] }, 18);
      k.box('head', 0.64, 0.06, 0.42, c.cap2, { p: [0, 1.87, 0.62], r: [0.3, 0, 0] }, 0.025);
      k.sphere('head', 0.06, c.cap2, { p: [0, 2.27, -0.02] }, 8);
      // emblem: ring + bolt lying on the cap dome, tilted to follow the curve
      k.torus('head', 0.25, 0.035, c.capLogo, { p: [0, 2.215, 0.08], r: [Math.PI / 2 - 0.35, 0, 0] }, Math.PI * 2, 24);
      k.extrude('head', [[0.02, 0.2], [-0.12, -0.01], [-0.01, -0.01], [-0.05, -0.2], [0.12, 0.03], [0.01, 0.03]], 0.04, c.capLogo, { p: [0, 2.23, 0.08], r: [-Math.PI / 2 + 0.35, 0, 0.35] }, 0.012);
      k.torus('head', 0.52, 0.03, c.black, { p: [0, 2.06, -0.02], r: [Math.PI / 2 - 0.25, 0, 0], s: [1.05, 1, 1] }, Math.PI * 2, 20);
      k.sym((s) => {
        k.cyl('head', 0.12, 0.12, 0.08, c.black, { p: [s * 0.16, 2.1, 0.43], r: [Math.PI / 2 - 0.7, 0, 0] }, 14);
        k.cyl('head', 0.095, 0.095, 0.09, c.lens, { p: [s * 0.16, 2.105, 0.445], r: [Math.PI / 2 - 0.7, 0, 0] }, 14);
      });
      // ponytail: overlapping chain rooted inside the hair (no floating tubes)
      ([[0, 2.02, -0.4, 0.2], [0, 1.9, -0.56, 0.17], [0, 1.74, -0.66, 0.15], [0, 1.58, -0.7, 0.13], [0, 1.44, -0.68, 0.1]] as const)
        .forEach(([x, y, z, r]) => k.sphere('head', r, c.hair, { p: [x, y, z] }, 10));
      k.torus('head', 0.13, 0.04, c.capLogo, { p: [0, 1.96, -0.48], r: [0.9, 0, 0] }, Math.PI * 2, 12);
      // cropped jacket over a dark top: a shell hugging back + sides, open at the front, hem at the ribs
      k.add('chest', new THREE.CylinderGeometry(0.42, 0.44, 0.42, 18, 1, true, 0.5, Math.PI * 2 - 1.0), c.jacket, { p: [0, 1.05, -0.01], s: [1, 1, 0.9] });
      k.add('chest', new THREE.CylinderGeometry(0.445, 0.445, 0.05, 18, 1, true, 0.5, Math.PI * 2 - 1.0), c.capLogo, { p: [0, 0.86, -0.01], s: [1, 1, 0.9] });
      k.add('chest', new THREE.CylinderGeometry(0.3, 0.42, 0.08, 18, 1, false, 0.5, Math.PI * 2 - 1.0), c.jacket, { p: [0, 1.27, -0.01], s: [1, 1, 0.9] });
      collar(k, c.jacket2, 1.2, 0.31, 0.14);
      k.sym((s) => k.box(`upperarm.${s > 0 ? 'l' : 'r'}`, 0.05, 0.23, 0.23, c.capLogo, { p: [s * 0.42, 1.1, 0] }, 0.02));
      // utility belt + thigh holster + pants stripes
      k.box('hips', 0.82, 0.07, 0.72, c.black, { p: [0, 0.56, 0] }, 0.03);
      pouch(k, 'hips', 0.3, 0.5, 0.22, c.black, c.jacket2, 0.13, 0.14, 0.1, 0.6);
      k.box('upperleg.r', 0.1, 0.2, 0.17, c.black, { p: [-0.29, 0.42, 0.03] }, 0.03);
      k.sym((s) => k.box(`upperleg.${s > 0 ? 'l' : 'r'}`, 0.025, 0.24, 0.07, c.jacket, { p: [s * 0.285, 0.4, 0] }, 0.01));
    },
  },
  {
    id: 'cluck', label: 'Cluck', accent: 0xffc21a, shoulders: 1.12, dark: [0.07, 0.34, 0x3a2a20], build: [1.14, 1.12],
    mix: { Head: 'Rogue_Hooded', Body: 'Barbarian', Arm: 'Barbarian', Leg: 'Barbarian' },
    pack: { main: 'strap', trim: 'feather2' },
    tints: [
      { name: 'Sunny', c: { feather: 0xf6c21d, feather2: 0xfde27a, comb: 0xe02a2a, beak: 0xf28a1c, beakD: 0xd96d12, eyeW: 0xffffff, pupil: 0x18161a, strap: 0x4a3626, bandana: 0xd0302a, lens: 0x17171c, frame: 0x2a2a30, red: 0xc23a2a, green: 0x5e7d3a },
        paint: { Head: { 9: 0xf6c21d, 1: 0xf0b414 }, Body: { 3: 0x4a3626, 6: 0xf6c21d, 7: 0xfde27a, 8: 0xf3bb17, 10: 0xe9ad12, 15: 0x4a3626 },
          Arm: { 3: 0xd9d4cc, 6: 0x4a3626, 9: 0xf6c21d, 10: 0xfde27a, 23: 0x3a3530 }, Leg: { 10: 0x4a3626, 15: 0xf0b414, 19: 0x6b4a2e } } },
      { name: 'Snow Hen', c: { feather: 0xf3efe6, feather2: 0xffffff, comb: 0xe0302e, beak: 0xf2a81c, beakD: 0xd98a12, eyeW: 0xffffff, pupil: 0x18161a, strap: 0x5a4632, bandana: 0x2e66b8, lens: 0x17171c, frame: 0x2a2a30, red: 0xc23a2a, green: 0x5e7d3a },
        paint: { Head: { 9: 0xf3efe6, 1: 0xe8e2d3 }, Body: { 3: 0x5a4632, 6: 0xf3efe6, 7: 0xffffff, 8: 0xebe5d7, 10: 0xe2dccb, 15: 0x5a4632 },
          Arm: { 3: 0xd9d4cc, 6: 0x5a4632, 9: 0xf3efe6, 10: 0xffffff, 23: 0x3a3530 }, Leg: { 10: 0x5a4632, 15: 0xe8e2d3, 19: 0xd98a1a } } },
      { name: 'Marigold', c: { feather: 0xf59a1e, feather2: 0xffc54a, comb: 0xd61f3a, beak: 0xffd23a, beakD: 0xe0a81a, eyeW: 0xffffff, pupil: 0x18161a, strap: 0x3a2a20, bandana: 0x2a2a30, lens: 0x17171c, frame: 0xd6a73c, red: 0xc23a2a, green: 0x5e7d3a },
        paint: { Head: { 9: 0xf59a1e, 1: 0xffc54a }, Body: { 3: 0x3a2a20, 6: 0xf59a1e, 7: 0xffc54a, 8: 0xef9218, 10: 0xe08612, 15: 0x3a2a20 },
          Arm: { 3: 0xd9d4cc, 6: 0x3a2a20, 9: 0xf59a1e, 10: 0xffc54a, 23: 0x2a2420 }, Leg: { 10: 0x3a2a20, 15: 0xe08612, 19: 0x5a3a24 } } },
      { name: 'Lemon', c: { feather: 0xf7e46a, feather2: 0xfff6b8, comb: 0xff4a6a, beak: 0xff9a2a, beakD: 0xe07a12, eyeW: 0xffffff, pupil: 0x18161a, strap: 0x2f4a6e, bandana: 0x3a8ad6, lens: 0x1a2a40, frame: 0xffffff, red: 0xc23a2a, green: 0x5e7d3a },
        paint: { Head: { 9: 0xf7e46a, 1: 0xf0d84a }, Body: { 3: 0x2f4a6e, 6: 0xf7e46a, 7: 0xfff6b8, 8: 0xf2dc5a, 10: 0xeed24a, 15: 0x2f4a6e },
          Arm: { 3: 0xd9d4cc, 6: 0x2f4a6e, 9: 0xf7e46a, 10: 0xfff6b8, 23: 0x2f4a6e }, Leg: { 10: 0x2f4a6e, 15: 0xeed24a, 19: 0xf4f4f0 } } },
    ],
    costume(k, c) {
      // oversized chicken hood: crown dome over the stock hood, comb, eyes, beak
      k.sphere('head', 0.6, c.feather, { p: [0, 1.86, -0.04], s: [1.02, 0.78, 1.0] }, 16, false, undefined, [0, Math.PI * 0.55]);
      // big three-lobe comb running front-to-back: a red crest line along the top from above
      k.sphere('head', 0.16, c.comb, { p: [0, 2.37, 0.28], s: [0.6, 1, 1] }, 12);
      k.sphere('head', 0.2, c.comb, { p: [0, 2.47, 0.04], s: [0.6, 1, 1] }, 12);
      k.sphere('head', 0.16, c.comb, { p: [0, 2.4, -0.22], s: [0.6, 1, 1] }, 12);
      k.sphere('head', 0.12, c.comb, { p: [0, 2.3, -0.4], s: [0.6, 1, 1] }, 10);
      k.sym((s) => {
        k.sphere('head', 0.16, c.eyeW, { p: [s * 0.23, 2.12, 0.42] }, 12);
        k.sphere('head', 0.075, c.pupil, { p: [s * 0.23, 2.13, 0.56] }, 8);
      });
      k.cone('head', 0.21, 0.4, c.beak, { p: [0, 1.96, 0.68], r: [Math.PI / 2, 0, 0], s: [1.3, 1, 0.72] }, 10);
      k.cone('head', 0.15, 0.24, c.beakD, { p: [0, 1.87, 0.62], r: [Math.PI / 2 + 0.25, 0, 0], s: [1.15, 1, 0.6] }, 10);
      k.sphere('head', 0.08, c.comb, { p: [0, 1.8, 0.62], s: [0.7, 1.2, 0.6] }, 8); // wattle
      sunglasses(k, c.frame, c.lens);
      // round feathered belly (~1.3x torso bulk)
      k.sphere('spine', 0.4, c.feather, { p: [0, 0.74, 0.04], s: [1.1, 0.95, 0.95] }, 16);
      k.sphere('spine', 0.26, c.feather2, { p: [0, 0.7, 0.24], s: [1.1, 1.1, 0.6] }, 12);
      // bandana
      collar(k, c.bandana, 1.18, 0.31, 0.12);
      k.extrude('chest', [[-0.2, 0], [0.2, 0], [0, -0.26]], 0.05, c.bandana, { p: [0, 1.22, 0.36], r: [-0.3, 0, 0] }, 0.02);
      // jagged feather fringes: wrists, hem, shins, shoulders, tail
      const card = teardrop(0.075, 0.24);
      const fringe = (bone: string, cx: number, cy: number, cz: number, R: number, n: number, axis: 'y' | 'x', col: number, len = 0.16) => {
        const sc = len / 0.18;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2, colr = i % 2 ? col : c.feather;
          if (axis === 'y') k.extrude(bone, card, 0.018, colr, { p: [cx + Math.sin(a) * R, cy + 0.06, cz + Math.cos(a) * R], r: [0, a, 0], s: sc }, 0.008);
          else k.extrude(bone, card, 0.018, colr, { p: [cx, cy + Math.cos(a) * R, cz + Math.sin(a) * R], r: [-a, 0, cx > 0 ? Math.PI / 2 : -Math.PI / 2], s: sc }, 0.008);
        }
      };
      k.noOutline = true; // feather cards: no hull (it reads as black noise from above)
      fringe('hips', 0, 0.42, 0.04, 0.4, 14, 'y', c.feather2, 0.18);
      k.sym((s) => {
        const side = s > 0 ? 'l' : 'r';
        fringe(`lowerarm.${side}`, s * 0.7, 1.1, 0, 0.12, 7, 'x', c.feather2, 0.14);
        fringe(`lowerleg.${side}`, s * 0.17, 0.24, 0.02, 0.13, 7, 'y', c.feather2, 0.14);
        k.cone(`upperarm.${side}`, 0.11, 0.26, c.feather2, { p: [s * 0.3, 1.28, 0], r: [0, 0, -s * 0.6] }, 6);
      });
      for (let i = -1; i <= 1; i++) k.cone('hips', 0.11, 0.46, i === 0 ? c.feather2 : c.feather, { p: [i * 0.15, 0.8, -0.46], r: [-0.75, 0, i * 0.35], s: [1, 1, 0.45] }, 6);
      k.noOutline = false;
      // tactical rig over the costume
      k.box('chest', 0.09, 1.0, 0.05, c.strap, { p: [0, 0.92, 0.42], r: [0, 0, 0.72] }, 0.02);
      k.box('hips', 0.96, 0.09, 0.86, c.strap, { p: [0, 0.56, 0] }, 0.035);
      pouch(k, 'hips', -0.2, 0.52, 0.45, c.green, 0x48602c, 0.14, 0.15, 0.08);
      pouch(k, 'hips', 0.2, 0.52, 0.45, c.green, 0x48602c, 0.14, 0.15, 0.08);
      k.cyl('hips', 0.06, 0.06, 0.15, c.red, { p: [0.42, 0.52, 0.26] }, 8);
    },
  },
  {
    id: 'phantom', label: 'Phantom', accent: 0xff7a1a, shoulders: 1.15, roughness: 0.45, metalness: 0.12, dark: [0.6, 0.12, 0x30343c], build: [1.04, 1.0],
    mix: { Head: null, Body: 'Knight', Arm: 'Knight', Leg: 'Knight' },
    pack: { main: 'armor2', trim: 'accent' },
    tints: [
      { name: 'Ember', c: { armor: 0x666e7c, armor2: 0x7a8291, accent: 0xf07020, glow: 0xff9a2a, core: 0xfff0b0, halo: 0x7a3008, under: 0x16171b },
        paint: { Body: { 3: 0x5c6370, 7: 0x666d7a, 6: 0x747b88, 8: 0xff8a1e, 9: 0xf07020, 10: 0xf07020, 15: 0x363b45 },
          Arm: { 3: 0x5c6370, 7: 0xf07020, 4: 0x4a505c, 6: 0x747b88 }, Leg: { 3: 0x5c6370, 7: 0xf07020, 6: 0x4a505c, 15: 0x505663 } } },
      { name: 'Frost', c: { armor: 0xdfe3e8, armor2: 0xaab3bd, accent: 0x2e8fd6, glow: 0x46dcff, core: 0xe8fbff, halo: 0x0a4a66, under: 0x2a3038 },
        paint: { Body: { 3: 0xdfe3e8, 7: 0x2e8fd6, 6: 0xaab3bd, 8: 0x46dcff, 9: 0x2e8fd6, 10: 0x2e8fd6, 15: 0x2a3038 },
          Arm: { 3: 0xdfe3e8, 7: 0x2e8fd6, 4: 0x2a3038, 6: 0xaab3bd }, Leg: { 3: 0x3a424c, 7: 0x2e8fd6, 6: 0x2a3038, 15: 0x2a3038 } } },
      { name: 'Crimson', c: { armor: 0x666b73, armor2: 0x7a8088, accent: 0xc2262a, glow: 0xff4a3a, core: 0xffe0d0, halo: 0x6a0a0a, under: 0x1c1d20 },
        paint: { Body: { 3: 0x3b3f45, 7: 0xc2262a, 6: 0x52575e, 8: 0xff3b3b, 9: 0xc2262a, 10: 0xc2262a, 15: 0x1c1d20 },
          Arm: { 3: 0x3b3f45, 7: 0xc2262a, 4: 0x1c1d20, 6: 0x52575e }, Leg: { 3: 0x2a2c31, 7: 0xc2262a, 6: 0x1c1d20, 15: 0x1c1d20 } } },
    ],
    costume(k, c) {
      glove(k, c.armor2, c.accent);
      // single-piece helmet shell with a glowing chevron visor (+ additive halo)
      k.sphere('head', 0.6, c.armor, { p: [0, 1.7, -0.01], s: [0.98, 0.95, 1.0] }, 18);
      k.torus('head', 0.585, 0.025, c.armor2, { p: [0, 1.7, -0.01], r: [0, Math.PI / 2, 0], s: [1, 0.96, 1] }, Math.PI, 28); // panel seam
      // tall swept crest fin in the signature accent, front-to-back along the helmet top
      k.extrude('head', [[0.42, -0.02], [0.3, 0.14], [0.02, 0.3], [-0.36, 0.42], [-0.62, 0.36], [-0.44, 0.1], [-0.2, -0.04]], 0.11, c.accent, { p: [0, 2.2, -0.04], r: [0, -Math.PI / 2, 0] }, 0.03);
      k.extrude('head', [[0.3, 0.08], [0.02, 0.24], [-0.36, 0.34], [-0.5, 0.3], [-0.2, 0.12]], 0.13, c.glow, { p: [0, 2.21, -0.04], r: [0, -Math.PI / 2, 0] }, 0.012);
      k.box('head', 0.22, 0.08, 0.9, c.armor2, { p: [0, 2.24, -0.04], r: [0.08, 0, 0] }, 0.035);
      k.extrude('head', [[-0.42, 0.09], [0.42, 0.09], [0.36, -0.06], [0.09, -0.06], [0, -0.15], [-0.09, -0.06], [-0.36, -0.06]], 0.08, c.glow, { p: [0, 1.66, 0.5], r: [-0.05, 0, 0] }, 0.012, true);
      k.extrude('head', [[-0.36, 0.035], [0.36, 0.035], [0.3, -0.02], [-0.3, -0.02]], 0.04, c.core, { p: [0, 1.68, 0.555], r: [-0.05, 0, 0] }, 0.006, true);
      k.sym((s) => {
        k.cyl('head', 0.12, 0.12, 0.1, c.accent, { p: [s * 0.57, 1.66, -0.02], r: [0, 0, Math.PI / 2] }, 14);
        k.cyl('head', 0.06, 0.06, 0.12, c.glow, { p: [s * 0.6, 1.66, -0.02], r: [0, 0, Math.PI / 2] }, 10, false, true);
      });
      collar(k, c.armor2, 1.18, 0.27, 0.14); // neck seal
      // angled chest plates (break the boxy silhouette)
      k.sym((s) => {
        k.extrude('chest', [[0, 0.2], [s * 0.34, 0.14], [s * 0.36, -0.08], [s * 0.06, -0.2], [0, -0.16]], 0.07, c.armor2, { p: [0, 1.02, 0.34], r: [0.12, s * 0.28, 0] }, 0.02);
        k.extrude('chest', [[s * 0.04, 0.03], [s * 0.3, 0.0], [s * 0.26, -0.05], [s * 0.04, -0.02]], 0.03, c.accent, { p: [0, 1.06, 0.4], r: [0.12, s * 0.28, 0] }, 0.008);
      });
      // continuous accent stripes: shoulder → chest → belt, down the upper arms, shins
      k.sym((s) => {
        k.extrude('chest', [[s * 0.36, 0.28], [s * 0.3, 0.3], [s * 0.04, -0.2], [s * 0.1, -0.22]], 0.04, c.accent, { p: [0, 1.0, 0.4], r: [0.1, s * 0.22, 0] }, 0.01);
        k.box(`upperarm.${s > 0 ? 'l' : 'r'}`, 0.26, 0.05, 0.06, c.accent, { p: [s * 0.36, 1.2, 0.1] }, 0.015);
        k.box(`lowerleg.${s > 0 ? 'l' : 'r'}`, 0.06, 0.26, 0.04, c.accent, { p: [s * 0.17, 0.18, 0.2] }, 0.015);
      });
      k.box('chest', 0.3, 0.1, 0.08, c.armor2, { p: [0, 0.8, 0.33] }, 0.03);
      k.box('chest', 0.26, 0.09, 0.08, c.armor2, { p: [0, 0.69, 0.33] }, 0.03);
      // layered pauldrons flaring up and out
      k.sym((s) => {
        const side = s > 0 ? 'l' : 'r';
        k.box(`upperarm.${side}`, 0.42, 0.14, 0.46, c.accent, { p: [s * 0.32, 1.32, 0], r: [0, 0, -s * 0.45] }, 0.06);
        k.box(`upperarm.${side}`, 0.36, 0.1, 0.42, c.armor, { p: [s * 0.4, 1.22, 0], r: [0, 0, -s * 0.6] }, 0.04);
        k.box(`upperarm.${side}`, 0.12, 0.2, 0.08, c.accent, { p: [s * 0.25, 1.44, 0], r: [0, 0, -s * 0.2] }, 0.03);
        k.box(`lowerarm.${side}`, 0.24, 0.26, 0.26, c.armor2, { p: [s * 0.62, 1.1, 0] }, 0.06);
        k.box(`lowerleg.${side}`, 0.2, 0.17, 0.1, c.accent, { p: [s * 0.17, 0.32, 0.15], r: [0.25, 0, 0] }, 0.035);
        k.box(`upperleg.${side}`, 0.08, 0.26, 0.2, c.accent, { p: [s * 0.29, 0.42, 0] }, 0.02);
      });
      k.box('hips', 0.84, 0.1, 0.74, c.under, { p: [0, 0.56, 0] }, 0.035);
      k.box('hips', 0.16, 0.1, 0.06, c.glow, { p: [0, 0.56, 0.38] }, 0.02, true);
    },
  },
  {
    id: 'boss', label: 'Boss', accent: 0xe0313a, shoulders: 1.42, visualScale: 1.07, roughness: 0.6, metalness: 0.08, dark: [0.6, 0.24, 0x2c3242], build: [1.2, 1.1],
    mix: { Head: 'Knight', Body: 'Mage', Arm: 'Mage', Leg: 'Mage' },
    pack: { main: 'suit2', trim: 'tie' },
    tints: [
      { name: 'Classic', c: { suit: 0x4a546c, suit2: 0x3c455c, shirt: 0xf2f2f0, tie: 0xc81f2a, hair: 0x56637f, hairHi: 0xa9bde0, lens: 0x202838, frame: 0x353b4a, gold: 0xd6a73c },
        paint: { Head: { 1: 0x56637f, 0: SKIN }, Body: { 8: 0x4a546c, 15: 0x404960, 3: 0x4a546c, 4: 0x444d64, 5: 0x343b4e, 16: 0x4a546c, 18: 0x4a546c },
          Arm: { 8: 0x4a546c, 4: 0xf2f2f0, 23: 0x3c455c }, Leg: { 15: 0x3c455c, 19: 0x343b4e } } },
      { name: 'Navy', c: { suit: 0x24345a, suit2: 0x1c2a4a, shirt: 0xeef1f6, tie: 0xd9a33a, hair: 0x5a3a24, hairHi: 0x8a6040, lens: 0x202838, frame: 0xd6a73c, gold: 0xd6a73c },
        paint: { Head: { 1: 0x3a2618, 0: SKIN_DEEP }, Body: { 8: 0x1f2c4a, 15: 0x152038, 3: 0x1f2c4a, 4: 0x18233c, 5: 0x101828, 16: 0x1f2c4a, 18: 0x1f2c4a },
          Arm: { 8: 0x1f2c4a, 4: 0xeef1f6, 23: SKIN_DEEP }, Leg: { 15: 0x1a2440, 19: 0x3a2618 } } },
      { name: 'Ivory', c: { suit: 0xe9e4d8, suit2: 0xcfc8b8, shirt: 0x3a3f4c, tie: 0xb0202a, hair: 0x3a4152, hairHi: 0x67728a, lens: 0x202838, frame: 0x2b2b30, gold: 0xd6a73c },
        paint: { Head: { 1: 0x3a4152, 0: SKIN_TAN }, Body: { 8: 0xe9e4d8, 15: 0xcfc8b8, 3: 0xe9e4d8, 4: 0xdcd6c8, 5: 0x2b2b30, 16: 0xe9e4d8, 18: 0xe9e4d8 },
          Arm: { 8: 0xe9e4d8, 4: 0x24242a, 23: SKIN_TAN }, Leg: { 15: 0xe0dacd, 19: 0x6a4a2e } } },
    ],
    costume(k, c) {
      // white collar wings + bold red tie (readable from the high camera)
      k.sym((s) => k.extrude('chest', [[0, 0], [s * 0.2, 0.02], [s * 0.1, -0.14]], 0.04, c.shirt, { p: [0, 1.27, 0.26], r: [-0.9, 0, 0] }, 0.012));
      k.box('chest', 0.18, 0.12, 0.08, c.tie, { p: [0, 1.2, 0.33], r: [-0.4, 0, 0] }, 0.03);
      k.extrude('chest', [[-0.08, 0], [0.08, 0], [0.12, -0.42], [0, -0.52], [-0.12, -0.42]], 0.05, c.tie, { p: [0, 1.15, 0.385], r: [-0.12, 0, 0] }, 0.012);
      sunglasses(k, c.frame, c.lens, 1.605, 0.465, 1.06);
      glove(k, c.suit2, c.shirt);
      // slicked-back pompadour: a raised quiff dome with a bright combed highlight streak (distinct top shape)
      k.sphere('head', 0.58, c.hair, { p: [0, 1.93, -0.05], s: [1.0, 0.55, 1.06] }, 18);
      k.sphere('head', 0.29, c.hair, { p: [0, 2.15, 0.3], s: [1.45, 0.78, 1.0], r: [0.35, 0, 0] }, 14);
      // combed sheen: one long lighter lock along the side part, embedded in the dome
      k.sphere('head', 0.3, c.hairHi, { p: [0.16, 2.19, -0.02], s: [0.36, 0.2, 1.2], r: [0.12, 0, -0.12] }, 14);
      // broad squared shoulder pads in the suit color
      k.sym((s) => k.box('chest', 0.32, 0.13, 0.46, c.suit, { p: [s * 0.34, 1.29, 0], r: [0, 0, -s * 0.14] }, 0.06));
      // white shirt front, collar, tie, lapels, pocket square
      k.extrude('chest', [[-0.17, 0.0], [0.17, 0.0], [0.0, -0.5]], 0.04, c.shirt, { p: [0, 1.2, 0.345], r: [-0.08, 0, 0] }, 0.01);
      k.extrude('chest', [[-0.2, 0.05], [0.2, 0.05], [0.0, -0.12]], 0.05, c.shirt, { p: [0, 1.22, 0.31], r: [-0.2, 0, 0] }, 0.015);
      k.sym((s) => k.extrude('chest', [[0, 0.1], [s * 0.06, 0.12], [s * 0.2, -0.16], [s * 0.14, -0.4], [s * 0.04, -0.04]], 0.04, c.suit2, { p: [s * 0.1, 1.15, 0.36] }, 0.012));
      k.box('chest', 0.09, 0.05, 0.03, c.shirt, { p: [0.24, 0.98, 0.36] }, 0.01);
      // wristwatch
      k.cyl('lowerarm.l', 0.11, 0.11, 0.06, c.gold, { p: [0.68, 1.1, 0], r: [0, 0, Math.PI / 2] }, 12);
      k.box('hips', 0.82, 0.07, 0.72, c.suit2, { p: [0, 0.52, 0] }, 0.03);
      k.box('hips', 0.1, 0.07, 0.05, c.gold, { p: [0, 0.52, 0.37] }, 0.015);
    },
  },
  {
    id: 'hopper', label: 'Hopper', accent: 0x3fcf4a, dark: [0.36, 0.28, 0x24322a],
    mix: { Head: 'Rogue_Hooded', Body: 'Mage', Arm: 'Mage', Leg: 'Mage' },
    pack: { main: 'hood2', trim: 'black' },
    tints: [
      { name: 'Lime', c: { hood: 0x8fd13a, hood2: 0x5ea72a, belly: 0xf7f8ee, white: 0xffffff, pupil: 0x141414, black: 0x23262a, mouth: 0x2f6a1c, sole: 0xf4f4f0, cheek: 0xff8fa0, pants: 0x3a3f45 },
        paint: { Head: { 9: 0x8fd13a, 1: 0x3a2618 }, Body: { 8: 0x8fd13a, 15: 0x5ea72a, 3: 0x5ea72a, 4: 0x5ea72a, 5: 0x23262a, 16: 0x8fd13a, 18: 0x8fd13a },
          Arm: { 8: 0x8fd13a, 4: 0xf7f8ee, 23: 0x23262a }, Leg: { 15: 0x4f8a2a, 19: 0xf4f4f0 } } },
      { name: 'Mint', c: { hood: 0x52d6a2, hood2: 0x2fa77a, belly: 0xf3fff9, white: 0xffffff, pupil: 0x141414, black: 0x1f2a28, mouth: 0x1d5e46, sole: 0xffffff, cheek: 0xff9fb0, pants: 0x2a3a36 },
        paint: { Head: { 9: 0x52d6a2, 1: 0x2a1a10 }, Body: { 8: 0x52d6a2, 15: 0x2fa77a, 3: 0x2fa77a, 4: 0x2fa77a, 5: 0x1f2a28, 16: 0x52d6a2, 18: 0x52d6a2 },
          Arm: { 8: 0x52d6a2, 4: 0xf3fff9, 23: 0x1f2a28 }, Leg: { 15: 0x2a3a36, 19: 0xffffff } } },
      { name: 'Tree Frog', c: { hood: 0x5fd04a, hood2: 0xf07a2a, belly: 0xfff4c8, white: 0xffffff, pupil: 0xb01818, black: 0x1f2424, mouth: 0x24702e, sole: 0xf07a2a, cheek: 0xffa060, pants: 0x2a6fb8 },
        paint: { Head: { 9: 0x5fd04a, 1: 0x2a1a10 }, Body: { 8: 0x5fd04a, 15: 0x3f9a3a, 3: 0xf07a2a, 4: 0xf07a2a, 5: 0x1f2424, 16: 0x5fd04a, 18: 0x5fd04a },
          Arm: { 8: 0x5fd04a, 4: 0xf07a2a, 23: 0x1f2424 }, Leg: { 15: 0x2a6fb8, 19: 0xf4f4f0 } } },
      { name: 'Golden', c: { hood: 0xf2c530, hood2: 0xd08f1a, belly: 0xfffbe8, white: 0xffffff, pupil: 0x141414, black: 0x2a241c, mouth: 0x8a5a12, sole: 0xffffff, cheek: 0xff8f70, pants: 0x3a3226 },
        paint: { Head: { 9: 0xf2c530, 1: 0x3a2618 }, Body: { 8: 0xf2c530, 15: 0xd08f1a, 3: 0xd08f1a, 4: 0xd08f1a, 5: 0x2a241c, 16: 0xf2c530, 18: 0xf2c530 },
          Arm: { 8: 0xf2c530, 4: 0xfffbe8, 23: 0x2a241c }, Leg: { 15: 0x3a3226, 19: 0xffffff } } },
    ],
    costume(k, c) {
      // frog hood: dome + two big eyes + wide smile on the brim
      k.sphere('head', 0.6, c.hood, { p: [0, 1.84, -0.04], s: [1.04, 0.76, 1.0] }, 16, false, undefined, [0, Math.PI * 0.55]);
      frogEye(k, 0.3, 2.22, 0.2, c.hood, c.white, c.pupil, 0.2);
      frogEye(k, -0.3, 2.22, 0.2, c.hood, c.white, c.pupil, 0.2);
      k.torus('head', 0.5, 0.028, c.mouth, { p: [0, 2.02, 0.12], r: [Math.PI / 2 - 0.25, 0, 0] }, Math.PI, 18);
      k.sym((s) => k.sphere('head', 0.06, c.cheek, { p: [s * 0.44, 1.98, 0.3] }, 8));
      // hoodie: bright belly panel (separates from grass), pocket, drawstrings, collar
      k.sphere('chest', 0.25, c.belly, { p: [0, 0.84, 0.3], s: [1.05, 1.15, 0.35] }, 14);
      k.box('chest', 0.42, 0.14, 0.07, c.hood2, { p: [0, 0.66, 0.38] }, 0.04);
      k.sym((s) => k.cyl('chest', 0.02, 0.02, 0.14, c.hood2, { p: [s * 0.1, 1.17, 0.38] }, 6));
      k.sym((s) => k.sphere('chest', 0.035, c.hood2, { p: [s * 0.1, 1.1, 0.385] }, 6));
      collar(k, c.hood2, 1.19, 0.3, 0.1);
      k.sym((s) => {
        const side = s > 0 ? 'l' : 'r';
        k.box(`foot.${side}`, 0.25, 0.045, 0.4, c.sole, { p: [s * 0.17, 0.02, 0.065] }, 0.02);
        k.box(`lowerleg.${side}`, 0.18, 0.12, 0.07, c.hood2, { p: [s * 0.17, 0.36, 0.15] }, 0.03);
      });
    },
  },
];

// ------------------------------------------------------------------ 4th outfit variant: hue-shifted recolor of the default
const KEEP = new Set([SKIN, SKIN_TAN, SKIN_DEEP, 0xffffff]);
function hueShift(t: Tint, deg: number, name: string): Tint {
  const c = new Color();
  const f = (hex: number) => {
    if (KEEP.has(hex)) return hex;
    c.setHex(hex, LinearSRGBColorSpace);
    const hsl = { h: 0, s: 0, l: 0 }; c.getHSL(hsl, LinearSRGBColorSpace);
    if (hsl.s < 0.18) return hex; // keep neutrals (blacks, greys, whites)
    c.setHSL((hsl.h + deg / 360 + 1) % 1, hsl.s, hsl.l, LinearSRGBColorSpace);
    return c.getHex(LinearSRGBColorSpace);
  };
  const paint: Tint['paint'] = {};
  for (const [slot, cells] of Object.entries(t.paint)) {
    const out: CellPaint = {};
    for (const [k, v] of Object.entries(cells!)) out[+k] = Array.isArray(v) ? [f(v[0]), f(v[1])] : f(v);
    paint[slot as Slot] = out;
  }
  return { name, paint, c: Object.fromEntries(Object.entries(t.c).map(([k, v]) => [k, f(v)])) };
}
const EXTRA: Record<CharacterId, [number, string]> = {
  ranger: [165, 'Glacier'], rogue: [-75, 'Crimson'], cluck: [-150, 'Bluebird'], phantom: [110, 'Toxic'], boss: [-90, 'Royal'], hopper: [150, 'Grape'],
};
for (const f of FIGHTERS) if (f.tints.length < 4) f.tints.push(hueShift(f.tints[0], EXTRA[f.id][0], EXTRA[f.id][1]));

// ------------------------------------------------------------------ signature backpacks (1 = compact, 2 = large, 3 = alt)
const straps = (k: Kit, col: number) => k.sym((s) => k.box('chest', 0.08, 0.06, 0.6, col, { p: [s * 0.18, 1.255, -0.12] }, 0.02));
const PACKS: Partial<Record<CharacterId, (k: Kit, kind: number, c: Record<string, number>) => void>> = {
  rogue(k, kind, c) {
    if (kind === 1) { // diagonal sling bag
      k.box('chest', 0.09, 1.0, 0.05, c.black, { p: [0, 0.95, -0.37], r: [0, 0, -0.72] }, 0.02);
      k.box('chest', 0.42, 0.26, 0.16, c.jacket, { p: [-0.12, 0.8, -0.45], r: [0, 0, -0.3] }, 0.07);
    } else if (kind === 2) { // skateboard on the back
      k.box('chest', 0.3, 1.05, 0.04, c.jacket2, { p: [0, 1.0, -0.48] }, 0.02);
      k.box('chest', 0.26, 0.95, 0.02, c.capLogo, { p: [0, 1.0, -0.505] }, 0.01);
      for (const y of [0.62, 1.38]) k.sym((s) => k.cyl('chest', 0.045, 0.045, 0.06, 0xf2f2f2, { p: [s * 0.12, y, -0.43], r: [Math.PI / 2, 0, 0] }, 8));
      straps(k, c.black);
    } else { k.sphere('chest', 0.26, c.jacket, { p: [0, 0.98, -0.47], s: [1, 1.1, 0.7] }, 12); straps(k, c.black); }
  },
  cluck(k, kind, c) {
    if (kind === 1) { k.sphere('chest', 0.28, 0xfbf6ea, { p: [0, 0.98, -0.5], s: [0.9, 1.15, 0.8] }, 14); straps(k, c.strap); } // egg pack
    else if (kind === 2) { // nest basket with eggs
      k.cyl('chest', 0.32, 0.26, 0.36, 0x8a6236, { p: [0, 0.95, -0.55] }, 12);
      k.torus('chest', 0.31, 0.05, 0x6e4a26, { p: [0, 1.13, -0.55], r: [Math.PI / 2, 0, 0] }, Math.PI * 2, 14);
      k.sphere('chest', 0.11, 0xfbf6ea, { p: [-0.09, 1.16, -0.52], s: [0.9, 1.2, 0.9] }, 8);
      k.sphere('chest', 0.1, 0xf4e2c8, { p: [0.1, 1.15, -0.6], s: [0.9, 1.2, 0.9] }, 8);
      straps(k, c.strap);
    } else k.sym((s) => k.cone('chest', 0.16, 0.6, c.feather2, { p: [s * 0.25, 1.05, -0.45], r: [-0.4, 0, -s * 1.0], s: [1, 1, 0.35] }, 6)); // little wings
  },
  phantom(k, kind, c) {
    if (kind === 1 || kind === 2) { // jet module
      const big = kind === 2 ? 1.25 : 1;
      k.box('chest', 0.5 * big, 0.5 * big, 0.2, c.armor2, { p: [0, 0.98, -0.44] }, 0.06);
      k.sym((s) => {
        k.cyl('chest', 0.11 * big, 0.13 * big, 0.5 * big, c.armor, { p: [s * 0.2 * big, 0.95, -0.56] }, 12);
        k.cyl('chest', 0.08 * big, 0.08 * big, 0.04, c.glow, { p: [s * 0.2 * big, 0.95 - 0.27 * big, -0.56] }, 10, false, true);
      });
      k.box('chest', 0.06, 0.4, 0.06, c.accent, { p: [0, 1.0, -0.56] }, 0.02);
    } else k.sym((s) => k.box('chest', 0.06, 0.55, 0.28, c.accent, { p: [s * 0.16, 1.15, -0.45], r: [-0.3, 0, -s * 0.25] }, 0.02)); // dorsal fins
  },
  boss(k, kind, c) {
    if (kind === 1 || kind === 2) { // hard-shell case strapped on
      const big = kind === 2 ? 1.2 : 1;
      k.box('chest', 0.62 * big, 0.44 * big, 0.14, kind === 2 ? 0xbfc4ca : 0x2a2622, { p: [0, 0.96, -0.44] }, 0.04);
      k.box('chest', 0.2, 0.05, 0.05, c.gold, { p: [0, 0.96 + 0.24 * big, -0.44] }, 0.02);
      k.sym((s) => k.box('chest', 0.05, 0.06, 0.03, c.gold, { p: [s * 0.2 * big, 0.96 + 0.12 * big, -0.52] }, 0.01));
      straps(k, 0x18181c);
    } else { k.box('chest', 0.09, 0.95, 0.05, 0x18181c, { p: [0, 0.95, -0.36], r: [0, 0, 0.6] }, 0.02); k.box('chest', 0.16, 0.24, 0.1, 0x18181c, { p: [0.18, 0.78, -0.42] }, 0.03); }
  },
  hopper(k, kind, c) {
    if (kind === 1) { // lily-pad pack
      k.cyl('chest', 0.34, 0.34, 0.06, c.hood2, { p: [0, 1.0, -0.42], r: [Math.PI / 2, 0, 0] }, 16);
      k.sphere('chest', 0.09, 0xff8fb8, { p: [0.12, 1.1, -0.47] }, 8);
      straps(k, c.black);
    } else if (kind === 2) { // frog-face backpack
      k.sphere('chest', 0.32, c.hood, { p: [0, 0.98, -0.5], s: [1, 0.95, 0.8] }, 14);
      k.sym((s) => { k.sphere('chest', 0.1, c.white, { p: [s * 0.14, 1.24, -0.6] }, 8); k.sphere('chest', 0.05, c.pupil, { p: [s * 0.14, 1.26, -0.69] }, 6); });
      k.torus('chest', 0.16, 0.02, c.mouth, { p: [0, 1.0, -0.74], r: [0, 0, Math.PI] }, Math.PI, 10);
      straps(k, c.black);
    }
    else { k.cyl('chest', 0.16, 0.16, 0.58, c.hood2, { p: [0, 1.25, -0.42], r: [0, 0, Math.PI / 2] }, 12); straps(k, c.black); } // duffel roll
  },
};
for (const f of FIGHTERS) if (PACKS[f.id]) f.packs = PACKS[f.id];

const cream = 0xfff7e7, berry = 0xce1834, fir = 0x13724d, honey = 0xffbd39, ice = 0x56eaff;

function winterHat(k: Kit, color: number, trim: number, santa: boolean) {
  // Bend a tapered crown to one side, keeping the opening flush with the fur brim.
  const hat = new THREE.ConeGeometry(0.56, 0.83, 18, 8);
  const p = hat.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / 0.83 + 0.5;
    p.setXYZ(i, p.getX(i) + t * t * (santa ? 0.63 : 0.29),
      1.94 + t * 0.83 - (santa ? 0.55 : 0.09) * t ** 3, p.getZ(i));
  }
  hat.computeVertexNormals();
  k.add('head', hat, color);
  collar(k, trim, 1.87, 0.52, 0.18, 'head');
  k.sphere('head', santa ? 0.16 : 0.12, cream, { p: santa ? [0.63, 2.2, 0] : [0.29, 2.68, 0] }, 10);
}

function cape(k: Kit, col: number, trim: number, length: number) {
  k.extrude('chest', [[-0.32, 0], [0.32, 0], [0.54, -length], [0, -length + 0.06], [-0.54, -length]],
    0.05, col, { p: [0, 1.22, -0.3], r: [0.29, 0, 0] }, 0.03);
  collar(k, trim, 1.15, 0.38, 0.15);
  k.sphere('chest', 0.085, honey, { p: [0, 1.19, 0.41] }, 8);
}

function holidayOutfit(f: FighterDef) {
  const base = f.tints[0], original = f.costume;
  const main = { ranger: fir, rogue: 0xb45c2e, cluck: 0xffd650, phantom: 0x173769, boss: berry, hopper: 0x99522e }[f.id];
  f.tints = ['Christmas', 'Candy Cane', 'Evergreen', 'Snowfall'].map((name, i): Tint => {
    const coat = [main, 0xe82b40, 0x14744a, 0xc7e5ff][i], trim = [berry, cream, honey, 0x3166aa][i];
    const skin = f.id === 'rogue' ? 0xbe6a36 : SKIN_TAN;
    const c = { ...base.c, coat, trim, armor: coat, armor2: 0x254574, accent: ice, glow: ice,
      core: 0xdfffff, halo: 0x075e89, feather: coat, feather2: cream, bandana: trim, hood: coat };
    const head: CellPaint = f.id === 'cluck' || f.id === 'hopper' ? { 9: coat, 1: 0x603120 } : { 0: skin, 1: f.id === 'boss' ? cream : 0x773924 };
    return { name, c, paint: {
      Head: head,
      Body: { ...base.paint.Body, 3: coat, 4: coat, 5: coat, 6: coat, 7: coat, 8: coat, 9: coat, 15: coat, 16: coat, 18: coat },
      Arm: { ...base.paint.Arm, 6: coat, 8: coat, 9: coat, 15: coat }, Leg: base.paint.Leg,
    } };
  });
  // The courier's gift replaces the stock frog bags. Add straps and change wrapping by pack.
  if (f.id === 'hopper') f.packs = (k, kind) => {
    straps(k, 0x50301f);
    k.box('chest', 0.64, 0.18, 0.44, [berry, fir, ice, honey][kind], { p: [0, 1.13, -0.49] });
  };
  f.costume = (k, c) => {
    switch (f.id) {
      case 'ranger':
        winterHat(k, c.coat, c.trim, false);
        k.sym(s => k.cone('head', 0.14, 0.4, SKIN_TAN, { p: [s * 0.56, 1.66, 0], r: [0, 0, -s * 1.05] }));
        cape(k, c.coat, c.trim, 0.65);
        glove(k, c.coat, honey);
        break;
      case 'rogue':
        scarf(k, c.trim, 0x822339, 1.25);
        glove(k, 0xa85329, cream);
        collar(k, cream, 0.54, 0.38, 0.06, 'spine');
        for (let i = 0; i < 21; i++) {
          const a = i * Math.PI * 2 / 21;
          k.sphere('head', 0.09, cream, { p: [0.49 * Math.sin(a), 1.96 + Math.cos(7 * a) * 0.045, 0.47 * Math.cos(a)] }, 7);
        }
        [fir, honey, berry].forEach((col, i) => k.sphere('spine', 0.072, col, { p: [0, 0.98 - i * 0.16, 0.38] }, 10));
        break;
      case 'cluck':
        original(k, c);
        k.sym(s => k.extrude('head', [[0, 0], [0.09, 0.14], [0.19, 0.1], [0.36, 0.24], [0.31, 0.02], [0.15, -0.06]],
          0.06, fir, { p: [s * 0.02, 2.32, 0.36], r: [0, s < 0 ? Math.PI : 0, 0] }));
        collar(k, c.trim, 1.11, 0.39, 0.17);
        k.sphere('chest', 0.11, honey, { p: [0, 1.02, 0.46] }, 12);
        k.box('chest', 0.13, 0.02, 0.025, 0x553315, { p: [0, 0.99, 0.56] }, 0.005);
        break;
      case 'phantom':
        original(k, c);
        cape(k, 0x102a55, ice, 1.04);
        k.torus('head', 0.56, 0.045, ice, { p: [0, 2.1, 0], r: [Math.PI / 2, 0, 0] });
        for (let i = 0; i < 9; i++) {
          const a = i * Math.PI * 2 / 9;
          k.add('head', new THREE.OctahedronGeometry(0.12), i % 2 ? ice : 0xceffff,
            { p: [Math.sin(a) * 0.56, 2.22, Math.cos(a) * 0.56], s: [1, i % 2 ? 1.7 : 2.6, 1] }, true);
        }
        break;
      case 'boss':
        winterHat(k, c.coat, cream, true);
        sunglasses(k, honey, 0x18243a);
        glove(k, 0x231e27, cream);
        k.box('chest', 0.11, 0.64, 0.08, cream, { p: [0, 0.94, 0.36] });
        collar(k, cream, 0.42, 0.41, 0.1, 'spine');
        collar(k, 0x161622, 0.59, 0.41, 0.15, 'spine');
        k.box('spine', 0.26, 0.2, 0.09, honey, { p: [0, 0.67, 0.44] });
        k.box('spine', 0.14, 0.1, 0.05, 0x231e27, { p: [0, 0.67, 0.49] });
        for (let i = -3; i <= 3; i++) k.sphere('head', 0.18, cream,
          { p: [i * 0.112, 1.24 + Math.abs(i) * 0.066, 0.42 - i * i * 0.014], s: [1, 1.4, 0.8] }, 10);
        break;
      case 'hopper':
        k.sym(s => {
          k.extrude('head', [[-0.06, 0], [-0.05, 0.57], [0.03, 0.57], [0.05, 0.32], [0.17, 0.43],
            [0.2, 0.66], [0.28, 0.65], [0.27, 0.38], [0.08, 0.19], [0.07, 0]],
            0.1, 0x743b22, { p: [s * 0.29, 2.02, 0], r: [0, s < 0 ? Math.PI : 0, -s * 0.27] });
          k.sphere('head', 0.18, c.coat, { p: [s * 0.52, 1.96, 0], s: [1.3, 0.65, 0.7], r: [0, 0, s * 0.4] });
        });
        k.sphere('head', 0.14, berry, { p: [0, 1.53, 0.53] }, 12, true);
        scarf(k, c.trim, fir);
        k.box('chest', 0.6, 0.58, 0.4, berry, { p: [0, 0.91, -0.49] });
        k.box('chest', 0.11, 0.61, 0.43, honey, { p: [0, 0.91, -0.49] });
        k.box('chest', 0.63, 0.1, 0.43, honey, { p: [0, 0.91, -0.49] });
        k.sym(s => k.torus('chest', 0.09, 0.03, honey, { p: [s * 0.09, 1.28, -0.49] }));
    }
  };
}

// Reserved infection tint, also available when playing Apocalypse on the classic island.
function addHorde(f: FighterDef) {
  const elf = f.id === 'ranger', skin = elf ? 0x7b9981 : 0x976044;
  const normal = f.costume;
  f.infected = { name: elf ? 'Cursed Elf' : 'Gingerbread Horde', c: { infected: 1 },
    paint: { Head: { 0: skin, 1: 0x394135 }, Body: { 3: skin, 7: skin, 8: skin, 9: skin, 15: skin } } };
  f.costume = (k, c) => {
    if (!c.infected) return normal(k, c);
    winterHat(k, elf ? 0x355343 : 0x78262e, 0x272032, false);
    k.sym(s => k.sphere('head', 0.088, 0xff321d, { p: [s * 0.17, 1.61, 0.48], s: [1.2, 0.75, 0.5] }, 10, true));
    scarf(k, 0x61142e, 0x341e32);
    glove(k, skin, elf ? fir : cream);
    if (!elf) for (let i = 0; i < 3; i++) k.sphere('spine', 0.067, cream, { p: [0, 0.96 - i * 0.16, 0.37] }, 8);
  };
}

const originals = FIGHTERS;
const festive = originals.map(base => {
  const f = { ...base };
  holidayOutfit(f);
  return f;
});
for (const f of [...originals, ...festive]) if (f.id === 'ranger' || f.id === 'rogue') addHorde(f);

export const FIGHTER_BY_ID = {} as Record<CharacterId, FighterDef>;
function selectOutfits() {
  FIGHTERS = winter ? festive : originals;
  for (const f of FIGHTERS) FIGHTER_BY_ID[f.id] = f;
}
selectOutfits();
onMapChange(selectOutfits);

/** backpacks: 0 none, 1 compact daypack, 2 large expedition pack with bedroll, 3 tactical radio pack */
export function buildBackpack(k: Kit, kind: number, main: number, trim: number) {
  if (kind <= 0) return;
  if (kind === 1) {
    k.box('chest', 0.5, 0.52, 0.24, main, { p: [0, 0.94, -0.45] }, 0.08);
    k.box('chest', 0.42, 0.18, 0.08, trim, { p: [0, 0.82, -0.58] }, 0.03);
    k.box('chest', 0.52, 0.14, 0.27, trim, { p: [0, 1.15, -0.46] }, 0.05);
  } else if (kind === 3) {
    // tactical rig: slim plate pack, side radio with antenna, rolled mat underneath
    k.box('chest', 0.56, 0.6, 0.18, trim, { p: [0, 0.95, -0.42] }, 0.06);
    k.box('chest', 0.44, 0.42, 0.1, main, { p: [0, 0.98, -0.54] }, 0.04);
    k.box('chest', 0.12, 0.24, 0.1, 0x2b2e33, { p: [0.26, 1.08, -0.52] }, 0.03);
    k.cyl('chest', 0.012, 0.012, 0.55, 0x1c1d20, { p: [0.29, 1.45, -0.52] }, 5);
    k.cyl('chest', 0.1, 0.1, 0.6, main, { p: [0, 0.6, -0.48], r: [0, 0, Math.PI / 2] }, 10);
  } else {
    k.box('chest', 0.62, 0.7, 0.32, main, { p: [0, 0.98, -0.5] }, 0.1);
    k.box('chest', 0.5, 0.24, 0.1, trim, { p: [0, 0.82, -0.68] }, 0.04);
    k.cyl('chest', 0.12, 0.12, 0.68, trim, { p: [0, 1.4, -0.5], r: [0, 0, Math.PI / 2] }, 12);
    k.sym((s) => k.box('chest', 0.12, 0.34, 0.22, trim, { p: [s * 0.37, 0.9, -0.5] }, 0.04));
    k.box('chest', 0.16, 0.12, 0.03, 0xd9a83a, { p: [0, 1.12, -0.67] }, 0.015);
  }
  k.sym((s) => k.box('chest', 0.08, 0.06, 0.6, trim, { p: [s * 0.18, 1.255, -0.12] }, 0.02));
}
