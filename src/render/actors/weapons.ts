// Four original procedural guns (shared geometry + materials). Authored in character model
// units with the grip at the origin and the barrel along +Z (matches the KayKit handslot).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Rarity, WeaponKind } from '../../shared/types';
import { RARITIES } from '../../shared/types';
import { BALANCE } from '../../shared/balance';
import { Kit } from './kit';

// two-tone: light receiver/body (picks up the rarity tint) + dark gunmetal furniture, never pure black
const BODY = 0xe4e6ea, BODY2 = 0xc4c8d0, DARK = 0x6b7486, GRIP = 0x5c6476, WHITE = 0xffffff;

// Chunky, bevelled, class-distinct silhouettes; the rarity stripe (emissive) runs along the TOP so it
// reads from the 50° camera. Grip at the origin, barrel along +Z (matches the KayKit handslot).
function build(kind: WeaponKind): Kit {
  const k = new Kit(), b = 'w';
  const acc = () => { k.parts.at(-1)!.glow = true; };
  const grip = (z = -0.03, h = 0.24) => k.box(b, 0.13, h, 0.15, GRIP, { p: [0, -0.07, z], r: [-0.28, 0, 0] }, 0.05);
  const stripe = (len: number, z: number, y: number, w: number) => { k.box(b, w, 0.05, len, WHITE, { p: [0, y, z] }, 0.02); acc(); };
  if (kind === 'pistol') { // compact & boxy: fat slide, squared frame, top stripe
    k.box(b, 0.19, 0.17, 0.44, BODY, { p: [0, 0.12, 0.12] }, 0.06);
    k.box(b, 0.17, 0.09, 0.34, DARK, { p: [0, 0.02, 0.1] }, 0.04);
    k.box(b, 0.12, 0.12, 0.08, DARK, { p: [0, 0.12, 0.37] }, 0.035);
    grip(-0.03, 0.27);
    stripe(0.36, 0.12, 0.215, 0.11);
  } else if (kind === 'smg') { // short body, long straight magazine, stubby shroud, folded stock
    k.box(b, 0.2, 0.21, 0.5, BODY, { p: [0, 0.12, 0.1] }, 0.07);
    k.box(b, 0.15, 0.15, 0.22, DARK, { p: [0, 0.13, 0.44] }, 0.05);
    k.box(b, 0.12, 0.4, 0.15, DARK, { p: [0, -0.16, 0.2], r: [0.12, 0, 0] }, 0.05);
    k.box(b, 0.13, 0.07, 0.16, WHITE, { p: [0, -0.34, 0.22], r: [0.12, 0, 0] }, 0.02); acc();
    grip(-0.08, 0.22);
    k.box(b, 0.1, 0.15, 0.26, BODY2, { p: [0, 0.1, -0.28] }, 0.045);
    stripe(0.42, 0.1, 0.235, 0.12);
  } else if (kind === 'shotgun') { // fat single barrel over a tube mag, chunky pump, heavy stock
    k.box(b, 0.24, 0.22, 0.44, BODY, { p: [0, 0.11, 0.02] }, 0.07);
    k.cyl(b, 0.085, 0.085, 0.76, DARK, { p: [0, 0.17, 0.6], r: [Math.PI / 2, 0, 0] }, 14);
    k.cyl(b, 0.065, 0.065, 0.62, DARK, { p: [0, 0.03, 0.54], r: [Math.PI / 2, 0, 0] }, 12);
    k.box(b, 0.22, 0.15, 0.3, BODY2, { p: [0, 0.06, 0.52] }, 0.06);
    k.box(b, 0.18, 0.24, 0.46, BODY2, { p: [0, 0.04, -0.36], r: [0.12, 0, 0] }, 0.08);
    k.box(b, 0.19, 0.08, 0.1, DARK, { p: [0, 0.0, -0.58], r: [0.12, 0, 0] }, 0.03);
    grip(-0.07, 0.2);
    stripe(0.38, 0.02, 0.235, 0.14);
    k.box(b, 0.23, 0.05, 0.12, WHITE, { p: [0, 0.145, 0.52] }, 0.02); acc();
  } else { // long rifle: long receiver, handguard, barrel, scope with glowing lens, curved mag
    k.box(b, 0.19, 0.21, 0.6, BODY, { p: [0, 0.11, 0.1] }, 0.07);
    k.box(b, 0.17, 0.17, 0.44, BODY2, { p: [0, 0.11, 0.6] }, 0.06);
    k.cyl(b, 0.05, 0.05, 0.36, DARK, { p: [0, 0.12, 0.98], r: [Math.PI / 2, 0, 0] }, 10);
    k.box(b, 0.09, 0.09, 0.1, DARK, { p: [0, 0.12, 1.18] }, 0.03);
    k.box(b, 0.12, 0.32, 0.15, DARK, { p: [0, -0.14, 0.24], r: [0.35, 0, 0] }, 0.05);
    k.box(b, 0.15, 0.22, 0.46, DARK, { p: [0, 0.06, -0.42], r: [0.06, 0, 0] }, 0.07);
    grip(-0.06, 0.22);
    k.cyl(b, 0.07, 0.07, 0.34, DARK, { p: [0, 0.31, 0.12], r: [Math.PI / 2, 0, 0] }, 12);
    k.cyl(b, 0.075, 0.075, 0.04, WHITE, { p: [0, 0.31, 0.3], r: [Math.PI / 2, 0, 0] }, 12); acc();
    stripe(0.32, 0.5, 0.215, 0.11);
  }
  return k;
}

export interface WeaponGeo { body: THREE.BufferGeometry; accent: THREE.BufferGeometry; length: number; muzzle: THREE.Vector3 }
const geoCache = new Map<WeaponKind, WeaponGeo>();
/** gun length as a fraction of the 1.8 m character height (render-only). Long guns ~0.6x; the pistol
 *  stays a bit shorter so the four classes keep distinct sizes. */
export const WEAPON_LEN: Record<WeaponKind, number> = { pistol: 0.42, smg: 0.52, shotgun: 0.57, rifle: 0.6 };
const CHAR_H = 1.8;
/** cross-section boost (thick, toy-like bodies that read from above) */
const CHUNK: Record<WeaponKind, number> = { pistol: 1.25, smg: 1.4, shotgun: 1.5, rifle: 1.6 };

/** geometry in fighter-root meters (a held gun divides out the hand bone scale; loot uses it as-is) */
export function weaponGeo(kind: WeaponKind): WeaponGeo {
  let g = geoCache.get(kind);
  if (!g) {
    const k = build(kind);
    // lift darks with the neutral gunmetal tint (Kit applies the floor)
    let body = mergeGeometries(k.parts.filter((p) => !p.glow).map((p) => p.geo))!;
    let accent = mergeGeometries(k.parts.filter((p) => p.glow).map((p) => p.geo))!;
    body.computeBoundingBox();
    const bb = body.boundingBox!, len = bb.max.z - bb.min.z;
    const sc = (WEAPON_LEN[kind] * CHAR_H) / len, chunk = sc * CHUNK[kind];
    body = body.scale(chunk, chunk, sc); accent = accent.scale(chunk, chunk, sc);
    body.computeBoundingSphere(); accent.computeBoundingSphere(); body.computeBoundingBox();
    g = { body, accent, length: WEAPON_LEN[kind] * CHAR_H, muzzle: new THREE.Vector3(0, 0.13 * chunk, bb.max.z * sc) };
    geoCache.set(kind, g);
  }
  return g;
}

/** rim/fresnel light so guns pop from the ground and the high camera */
function addRim(m: THREE.MeshStandardMaterial, rim: THREE.Color, k = 0.9) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWRim = { value: rim };
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uWRim;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += uWRim * ${k.toFixed(2)} * pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 2.5);`);
  };
  m.customProgramCacheKey = () => 'mr-wrim';
  return m;
}
const rc = (r: Rarity) => new THREE.Color(BALANCE.rarity[r].color);
/** body tinted by rarity (vertex greys × rarity tint) with a light rim in the rarity color */
export const weaponBodyMats = Object.fromEntries(RARITIES.map((r) => {
  const tint = new THREE.Color(0xffffff).lerp(rc(r), r === 'common' ? 0.06 : 0.32);
  return [r, addRim(new THREE.MeshStandardMaterial({ vertexColors: true, color: tint, roughness: 0.45, metalness: 0.2 }), rc(r).lerp(new THREE.Color(1, 1, 1), 0.4))];
})) as Record<Rarity, THREE.MeshStandardMaterial>;
export const weaponBodyMat = weaponBodyMats.common;
export const accentMats = Object.fromEntries(RARITIES.map((r) => {
  const c = rc(r);
  return [r, new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: r === 'common' ? 0.5 : 1.25, roughness: 0.35, metalness: 0.1 })];
})) as Record<Rarity, THREE.MeshStandardMaterial>;

/** a weapon model (2 meshes) for a hand or for display */
export function makeWeapon(kind: WeaponKind, rarity: Rarity): THREE.Group {
  const g = weaponGeo(kind), grp = new THREE.Group();
  const a = new THREE.Mesh(g.body, weaponBodyMats[rarity]), b = new THREE.Mesh(g.accent, accentMats[rarity]);
  a.castShadow = true; grp.add(a, b);
  grp.userData.kind = kind; grp.userData.rarity = rarity;
  return grp;
}
export function setWeaponRarity(grp: THREE.Group, rarity: Rarity) {
  (grp.children[0] as THREE.Mesh).material = weaponBodyMats[rarity];
  (grp.children[1] as THREE.Mesh).material = accentMats[rarity]; grp.userData.rarity = rarity;
}
