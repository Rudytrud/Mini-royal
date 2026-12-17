// Builds (and caches) one ready-to-clone Object3D per fighter/tint/backpack combination.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HORDE_TINT, type CharacterId } from '../../shared/types';
import type { BaseAssets } from './assets';
import { FIGHTER_BY_ID, buildBackpack, type Slot } from './fighters';
import { Kit, setDarkTint } from './kit';
import { currentMap, onMapChange } from '../../shared/theme';
import { paintTexture } from './paint';

/** Proportion tweaks applied to every fighter (same rig → same collision/scale for all). */
export const HEAD_SCALE = 1.14; // world-relative head size (1.34x round 3: crowns read from the 50° camera)
export const HAND_SCALE = 1.3;
export const SPINE_SCALE = 1.2;
export const LEG_SCALE = 1.45;
const FOOT_SCALE = 0.8; // local, keeps boots from ballooning with the longer legs
const LEG_LEN = 0.52; // hip joint height in model units
export const LEG_LIFT = LEG_LEN * (LEG_SCALE - 1);
const RAW_HEIGHT = LEG_LEN * LEG_SCALE + (0.598 - LEG_LEN) + (1.242 - 0.598) * SPINE_SCALE + (2.2 - 1.242) * HEAD_SCALE; // ~3.5 heads tall
/** world meters per model unit — every fighter ends up ~1.8 m tall */
export const MODEL_SCALE = 1.8 / RAW_HEIGHT;

export const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
/** inverted hull with near-constant SCREEN width: extruded in clip space along smoothed normals
 *  (attribute `onormal`, averaged across hard edges so boxes don't crack). Dark ink, hue-tinted, not pure black. */
export const outlineUniforms = { uOutlinePx: { value: 2.0 }, uViewport: { value: new THREE.Vector2(1600, 900) } };
export const outlineMat = new THREE.MeshBasicMaterial({ color: 0x161a26, side: THREE.BackSide });
outlineMat.onBeforeCompile = (sh) => {
  Object.assign(sh.uniforms, outlineUniforms);
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uOutlinePx;\nuniform vec2 uViewport;\nattribute vec3 onormal;')
    .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = onormal;')
    .replace('#include <project_vertex>', `#include <project_vertex>
    { vec4 cn = projectionMatrix * vec4(normalize(normalMatrix * objectNormal), 0.0); // unflipped (BackSide flips transformedNormal)
      vec2 px = cn.xy * uViewport;
      float L = length(px);
      if (L > 1e-5) gl_Position.xy += (px / L) * (uOutlinePx * 2.0 / uViewport) * gl_Position.w; }`);
};
outlineMat.customProgramCacheKey = () => 'mr-outline-px';

/** average normals of coincident positions → crack-free hull extrusion */
function smoothNormals(geo: THREE.BufferGeometry): THREE.BufferAttribute {
  const p = geo.attributes.position, n = geo.attributes.normal, cnt = p.count;
  const acc = new Map<string, [number, number, number]>(), keys: string[] = new Array(cnt);
  for (let i = 0; i < cnt; i++) {
    const k = `${Math.round(p.getX(i) * 400)},${Math.round(p.getY(i) * 400)},${Math.round(p.getZ(i) * 400)}`;
    keys[i] = k;
    const a = acc.get(k) ?? [0, 0, 0];
    a[0] += n.getX(i); a[1] += n.getY(i); a[2] += n.getZ(i); acc.set(k, a);
  }
  const out = new Float32Array(cnt * 3);
  for (let i = 0; i < cnt; i++) {
    const a = acc.get(keys[i])!; let L = Math.hypot(a[0], a[1], a[2]);
    if (L < 1e-5) { a[0] = n.getX(i); a[1] = n.getY(i); a[2] = n.getZ(i); L = 1; }
    out[i * 3] = a[0] / L; out[i * 3 + 1] = a[1] / L; out[i * 3 + 2] = a[2] / L;
  }
  return new THREE.BufferAttribute(out, 3);
}
export const haloMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });

const SLOT_MATCH: Record<Slot, (n: string) => boolean> = {
  Head: (n) => n.includes('_Head'),
  Body: (n) => n.endsWith('_Body'),
  Arm: (n) => n.includes('_Arm'),
  Leg: (n) => n.includes('_Leg'),
};

const cache = new Map<string, THREE.Object3D>();

// Instances share the template geometry and atlas. Keep only the current island's set.
onMapChange(() => {
  for (const template of cache.values()) template.traverse(o => {
    if (!(o instanceof THREE.SkinnedMesh)) return;
    o.geometry.dispose();
    if (o.name === 'body') {
      o.material.map?.dispose();
      o.material.dispose();
    }
  });
  cache.clear();
});

function buildAtlas(texs: THREE.Texture[]): THREE.Texture {
  const S = 256, c = document.createElement('canvas'); c.width = S * 3; c.height = S * 2;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
  texs.forEach((t, i) => g.drawImage(t.image as CanvasImageSource, (i % 3) * S, Math.floor(i / 3) * S, S, S));
  g.fillStyle = '#ffffff'; g.fillRect(2 * S, S, S, S); // white cell for vertex-colored costume parts
  const tex = new THREE.CanvasTexture(c);
  tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter;
  return tex;
}

export function templateKey(id: CharacterId, tint: number, backpack: number) {
  const def = FIGHTER_BY_ID[id];
  const variant = tint === HORDE_TINT && def.infected ? HORDE_TINT : ((tint % def.tints.length) + def.tints.length) % def.tints.length;
  return `${id}|${variant}|${Math.max(0, Math.min(3, backpack | 0))}|${currentMap()}`;
}

export function getTemplate(assets: BaseAssets, id: CharacterId, tintIdx: number, backpack: number): THREE.Object3D {
  const key = templateKey(id, tintIdx, backpack);
  const hit = cache.get(key); if (hit) return hit;
  const def = FIGHTER_BY_ID[id];
  const tint = tintIdx === HORDE_TINT && def.infected ? def.infected : def.tints[+key.split('|')[1]];
  const bp = +key.split('|')[2];

  const scene = SkeletonUtils.clone(assets.gltf.Rogue.scene);
  let skeleton: THREE.Skeleton | null = null, rig: THREE.Object3D | null = null;
  const remove: THREE.Object3D[] = [];
  scene.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh && !skeleton) { skeleton = (o as THREE.SkinnedMesh).skeleton; rig = o.parent; }
    if ((o as THREE.Mesh).isMesh) remove.push(o);
  });
  for (const o of remove) o.parent!.remove(o);
  const skel = skeleton! as THREE.Skeleton, rigNode = rig! as THREE.Object3D;
  scene.updateMatrixWorld(true);

  // ---- ONE skinned mesh per fighter: body parts (mixed across bases, repainted, packed into a
  // 3x2 texture atlas) + rigid costume parts skinned 100% to their bone (white atlas cell → vertex color).
  const slotGeos: { geo: THREE.BufferGeometry; tex: THREE.Texture; bind: THREE.Matrix4 }[] = [];
  (Object.keys(def.mix) as Slot[]).forEach((slot) => {
    const base = def.mix[slot]; if (!base) return;
    assets.gltf[base].scene.traverse((o) => {
      const sm = o as THREE.SkinnedMesh;
      if (!sm.isSkinnedMesh || !SLOT_MATCH[slot](sm.name)) return;
      const srcMap = (sm.material as THREE.MeshStandardMaterial).map!;
      const tex = paintTexture(srcMap, tint.paint[slot] ?? {}, `${base}|${JSON.stringify(tint.paint[slot] ?? {})}`, def.dark[2]);
      slotGeos.push({ geo: sm.geometry, tex, bind: sm.bindMatrix });
    });
  });
  const texList = [...new Set(slotGeos.map((g) => g.tex))];
  if (texList.length > 5) throw new Error('too many textures for atlas');
  const atlas = buildAtlas(texList);
  const ref = slotGeos[0].geo;
  const SI = (ref.attributes.skinIndex.array as any).constructor, SW = (ref.attributes.skinWeight.array as any).constructor;
  const siNorm = ref.attributes.skinIndex.normalized, swNorm = ref.attributes.skinWeight.normalized;
  const swOne = swNorm ? (SW === Uint8Array ? 255 : 65535) : 1;
  const parts: THREE.BufferGeometry[] = [], hull: THREE.BufferGeometry[] = [];
  for (const sg of slotGeos) {
    const ti = texList.indexOf(sg.tex), qx = ti % 3, qy = Math.floor(ti / 3);
    const g = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'uv', 'skinIndex', 'skinWeight']) g.setAttribute(k, sg.geo.attributes[k].clone());
    g.setIndex(sg.geo.index!.clone());
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + qx) / 3, (uv.getY(i) + qy) / 2);
    const n = g.attributes.position.count;
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    parts.push(g); hull.push(g);
  }
  const boneIndex = (name: string) => skel.bones.findIndex((b) => b.name === THREE.PropertyBinding.sanitizeNodeName(name));
  const kit = new Kit();
  setDarkTint(def.dark[0], def.dark[1]);
  def.costume(kit, tint.c);
  if (bp > 0 && def.packs) def.packs(kit, bp, tint.c); else buildBackpack(kit, bp, tint.c[def.pack.main], tint.c[def.pack.trim]);
  const glowParts: THREE.BufferGeometry[] = [], haloParts: THREE.BufferGeometry[] = [];
  const WU = (2 + 0.5) / 3, WV = (1 + 0.5) / 2; // centre of the white atlas cell (col 2, row 1)
  for (const p of kit.parts) {
    const bi = boneIndex(p.bone);
    if (bi < 0) { console.warn('missing bone', p.bone); continue; }
    const g = p.geo, n = g.attributes.position.count;
    const si = new SI(n * 4), sw = new SW(n * 4), uv = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { si[i * 4] = bi; sw[i * 4] = swOne; uv[i * 2] = WU; uv[i * 2 + 1] = WV; }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4, siNorm));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4, swNorm));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex([...Array(n).keys()]);
    (p.halo ? haloParts : p.glow ? glowParts : parts).push(g);
    if (!p.halo && !p.glow && !p.noOutline) hull.push(g);
  }
  setDarkTint(0.62, 0.18);
  const bind = slotGeos[0].bind;
  let bodyGeo: THREE.BufferGeometry | null = null;
  const addSkinned = (geos: THREE.BufferGeometry[], mat: THREE.Material, name: string) => {
    const geo = mergeGeometries(geos, false);
    if (name === 'body') bodyGeo = geo;
    if (!geo) throw new Error('merge failed for ' + key);
    const m = new THREE.SkinnedMesh(geo, mat);
    m.name = name; m.castShadow = name === 'body';
    m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.15, 0), 1.75);
    rigNode.add(m);
    m.bind(skel, bind);
  };
  addSkinned(parts, new THREE.MeshStandardMaterial({ map: atlas, vertexColors: true, roughness: def.roughness ?? 0.78, metalness: def.metalness ?? 0 }), 'body');
  void bodyGeo;
  { // inverted-hull outline: body + costume minus feathers/tiny parts, smoothed normals (1 extra draw, no shadow)
    const hg = new THREE.BufferGeometry();
    const mg = mergeGeometries(hull.map((g) => { const c = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'skinIndex', 'skinWeight']) c.setAttribute(k, g.attributes[k]); c.setIndex(g.index); return c; }), false)!;
    for (const k of ['position', 'skinIndex', 'skinWeight']) hg.setAttribute(k, mg.attributes[k]);
    hg.setAttribute('normal', mg.attributes.normal);
    hg.setAttribute('onormal', smoothNormals(mg));
    hg.setIndex(mg.index);
    const o = new THREE.SkinnedMesh(hg, outlineMat);
    o.name = 'outline'; o.castShadow = false; o.receiveShadow = false;
    o.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.15, 0), 1.8);
    rigNode.add(o); o.bind(skel, bind);
  }
  if (glowParts.length) addSkinned(glowParts, glowMat, 'glow');
  if (haloParts.length) addSkinned(haloParts, haloMat, 'halo');

  // ---- proportions
  scene.getObjectByName('spine')!.scale.setScalar(SPINE_SCALE);
  scene.getObjectByName('head')!.scale.setScalar(HEAD_SCALE / SPINE_SCALE);
  for (const sd of ['l', 'r']) {
    scene.getObjectByName('upperleg' + sd)!.scale.setScalar(LEG_SCALE);
    scene.getObjectByName('foot' + sd)!.scale.setScalar(FOOT_SCALE);
    scene.getObjectByName('hand' + sd)!.scale.setScalar(HAND_SCALE);
    scene.getObjectByName('upperarm' + sd)!.position.x *= def.shoulders ?? 1; // per-character shoulder width
  }
  if (def.build) {
    // body type: scale the chest bone (torso + chest-bound costume) and move arms/head under an
    // unscaled twin that mirrors the chest's animated transform each frame (no shear on the limbs)
    const chest = scene.getObjectByName('chest')!, twin = new THREE.Object3D();
    twin.name = 'chestNS';
    twin.position.copy(chest.position); twin.quaternion.copy(chest.quaternion);
    chest.parent!.add(twin);
    for (const c of [...chest.children]) twin.add(c);
    chest.scale.set(def.build[0], 1, def.build[1]);
  }
  const vis = def.visualScale ?? 1; // visual only — collider/stats are identical for everyone
  scene.scale.setScalar(MODEL_SCALE * vis);
  scene.position.y = LEG_LIFT * MODEL_SCALE * vis;
  scene.name = 'model';

  const root = new THREE.Group();
  root.name = key;
  root.add(scene);
  cache.set(key, root);
  return root;
}

/** clone a template into an independent animated instance (own skeleton + own materials). */
export function instantiate(template: THREE.Object3D): THREE.Object3D {
  return SkeletonUtils.clone(template);
}
