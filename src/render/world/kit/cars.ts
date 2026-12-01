// Parked civilian cars from the CC0 KayKit City Builder Bits pack (public/assets/props/car_*.gltf).
// The glTF palette texture is baked into vertex colours at load time so the cars merge into the
// shared uber material (no extra draw calls, no texture binds). Per instance we pick a model
// (variant), a repaint (deterministic), abandonment dust, and optionally damage (flat tyre lean,
// shattered side window, extra grime).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { M, h1 } from '../geom';
import { VGLASS_MAT, wheel, Parts } from './util';

const MODELS = ['car_sedan', 'car_taxi', 'car_hatchback', 'car_stationwagon'];
const BASE = '/assets/props/';
const GLASS = new THREE.Color(0x2a3a4a);
const PAINT = [-1, 0xb8352c, 0xe6e2d8, 0x2e6fa8, 0x4f7a5a, 0xd9a441, 0x7a7f86, 0x9fb7c9];
const DUST = new THREE.Color(0xb3a585); // light road dust, low on the body only

interface RawCar { pos: Float32Array; nrm: Float32Array; col: Float32Array; mat: Float32Array; body: Uint8Array; glass: Uint8Array }
const raw: (RawCar | null)[] = [null, null, null, null];
let loading: Promise<void> | null = null;

function pixels(img: CanvasImageSource & { width: number; height: number }): { d: Uint8ClampedArray; w: number; h: number } {
  const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
  const cx = cv.getContext('2d', { willReadFrequently: true })!; cx.drawImage(img, 0, 0);
  return { d: cx.getImageData(0, 0, cv.width, cv.height).data, w: cv.width, h: cv.height };
}

async function loadOne(i: number, loader: GLTFLoader) {
  const gltf = await loader.loadAsync(BASE + MODELS[i] + '.gltf');
  gltf.scene.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  gltf.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  const tex = (meshes[0].material as THREE.MeshStandardMaterial).map!;
  const px = pixels(tex.image as any);
  // body paint cells: the most used palette cell on the body mesh (excluding dark/grey trim columns)
  const bodyMesh = meshes.find((m) => !/wheel/i.test(m.name)) ?? meshes[meshes.length - 1];
  const cnt = new Map<string, number>();
  { const uv = bodyMesh.geometry.attributes.uv as THREE.BufferAttribute; for (let k = 0; k < uv.count; k++) { const key = Math.floor(uv.getX(k) * 8) + ',' + Math.floor(uv.getY(k) * 8); if (!/^4,[01]$|^2,[01]$/.test(key)) cnt.set(key, (cnt.get(key) ?? 0) + 1); } }
  const best = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number);
  const isBody = (c: number, r: number) => c === best[0] && Math.floor(r / 2) === Math.floor(best[1] / 2);
  const P: number[] = [], N: number[] = [], C: number[] = [], Mt: number[] = [], B: number[] = [], Gl: number[] = [];
  const c = new THREE.Color(), v = new THREE.Vector3(), nm = new THREE.Matrix3();
  const wheels: { c: THREE.Vector3; r: number; w: number }[] = [];
  for (const m of meshes) {
    const wheelMesh = /wheel/i.test(m.name);
    if (wheelMesh) {
      // replaced by chunky lathed tyres (the KayKit ones are 8-sided): keep centre + size only
      const bb = new THREE.Box3().setFromObject(m);
      const c = bb.getCenter(new THREE.Vector3());
      wheels.push({ c: new THREE.Vector3(c.z, c.y, -c.x), r: (bb.max.y - bb.min.y) / 2, w: bb.max.x - bb.min.x });
      continue;
    }
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    const p = g.attributes.position as THREE.BufferAttribute, n = g.attributes.normal as THREE.BufferAttribute, uv = g.attributes.uv as THREE.BufferAttribute;
    nm.getNormalMatrix(m.matrixWorld);
    for (let k = 0; k < p.count; k++) {
      v.fromBufferAttribute(p, k).applyMatrix4(m.matrixWorld);
      // KayKit cars face +Z; kit convention is nose toward +X: (x,y,z) -> (z,y,-x)
      P.push(v.z, v.y, -v.x);
      v.fromBufferAttribute(n, k).applyMatrix3(nm).normalize(); N.push(v.z, v.y, -v.x);
      const u = uv.getX(k), w = uv.getY(k), cc = Math.floor(u * 8), rr = Math.floor(w * 8);
      const ix = Math.min(px.w - 1, Math.max(0, Math.floor(u * px.w))), iy = Math.min(px.h - 1, Math.max(0, Math.floor(w * px.h)));
      const o = (iy * px.w + ix) * 4;
      c.setRGB(px.d[o] / 255, px.d[o + 1] / 255, px.d[o + 2] / 255, THREE.SRGBColorSpace);
      let mat: number = M.paint, body = 0, gl = 0;
      if (wheelMesh) mat = cc === 4 ? M.plain : M.metal;
      else if ((cc === 4 && rr < 2) || (cc <= 1 && rr >= 6)) { mat = VGLASS_MAT; gl = 1; c.copy(GLASS); }
      else if (cc === 1 && rr < 2) { mat = M.lamp; c.setHex(0xfff0c8).multiplyScalar(0.55); }   // headlights
      else if (cc === 6 && rr >= 4 && rr < 6) { mat = M.lamp; c.setHex(0xc0301e).multiplyScalar(0.45); } // tail lights
      else if (cc === 2 && rr >= 6) { mat = M.lamp; c.setHex(0xe8902a).multiplyScalar(0.45); }        // indicators
      else if (cc === 2 && rr < 2) mat = M.metal;
      else if (isBody(cc, rr)) { mat = M.metal; body = 1; }
      C.push(c.r, c.g, c.b); Mt.push(mat); B.push(body); Gl.push(gl);
    }
    g.dispose();
  }
  // chunky wheels built in metre scale then shrunk to the model's scale
  const S = 4.6;
  for (const wl of wheels) {
    const WP = new Parts();
    wheel(WP, 0, Math.sign(wl.c.z) * 1e-4, wl.r * S * 1.04, wl.w * S * 0.95, 0xb9bcbf, 18, 0, true);
    const g = WP.merge()!; g.scale(1 / S, 1 / S, 1 / S); g.translate(wl.c.x, wl.c.y, wl.c.z);
    const gp = g.attributes.position as THREE.BufferAttribute, gn = g.attributes.normal as THREE.BufferAttribute, gc = g.attributes.color as THREE.BufferAttribute, gm = g.attributes.aMat as THREE.BufferAttribute;
    for (let k = 0; k < gp.count; k++) { P.push(gp.getX(k), gp.getY(k), gp.getZ(k)); N.push(gn.getX(k), gn.getY(k), gn.getZ(k)); C.push(gc.getX(k), gc.getY(k), gc.getZ(k)); Mt.push(gm.getX(k)); B.push(0); Gl.push(0); }
    g.dispose();
  }
  raw[i] = { pos: new Float32Array(P), nrm: new Float32Array(N), col: new Float32Array(C), mat: new Float32Array(Mt), body: new Uint8Array(B), glass: new Uint8Array(Gl) };
}

/** Load (once) the four KayKit car models. Resolves even on failure (procedural fallback then). */
export function preloadCars(): Promise<void> {
  if (!loading) {
    const loader = new GLTFLoader();
    loading = Promise.all(MODELS.map((_, i) => loadOne(i, loader).catch((e) => console.warn('[kit] car model failed', MODELS[i], e)))).then(() => undefined);
  }
  return loading;
}
export const carsReady = () => raw.every((r) => r !== null);

/** Car geometry in the kit's local frame (nose +X, ground y≈0), unfitted. */
export function carGeo(model: number, paint: number, damaged: boolean, seed: number): THREE.BufferGeometry | null {
  const r = raw[model % 4];
  if (!r) return null;
  const n = r.pos.length / 3, isGlass = r.glass;
  const pos = new Float32Array(r.pos), nrm = new Float32Array(r.nrm), col = new Float32Array(r.col), mat = new Float32Array(r.mat);
  // repaint (taxi keeps its livery): keep the palette gradient by scaling with sample luminance
  const pc = model % 4 === 1 ? -1 : PAINT[paint % PAINT.length];
  let minY = 1e9, maxY = -1e9;
  for (let i = 0; i < n; i++) { minY = Math.min(minY, pos[i * 3 + 1]); maxY = Math.max(maxY, pos[i * 3 + 1]); }
  const tgt = new THREE.Color(pc < 0 ? 0 : pc);
  let lumAvg = 0, nb = 0;
  for (let i = 0; i < n; i++) if (r.body[i]) { lumAvg += col[i * 3] * 0.3 + col[i * 3 + 1] * 0.55 + col[i * 3 + 2] * 0.15; nb++; }
  lumAvg = nb ? lumAvg / nb : 1;
  for (let i = 0; i < n; i++) {
    if (pc >= 0 && r.body[i]) {
      const l = (col[i * 3] * 0.3 + col[i * 3 + 1] * 0.55 + col[i * 3 + 2] * 0.15) / lumAvg;
      const k = 0.75 + 0.25 * Math.min(1.4, l);
      col[i * 3] = tgt.r * k; col[i * 3 + 1] = tgt.g * k; col[i * 3 + 2] = tgt.b * k;
    }
    // abandoned: a subtle lighter dust tint low on the body only (no blotches, glass/lamps untouched)
    const t = (pos[i * 3 + 1] - minY) / (maxY - minY);
    const dust = mat[i] === M.lamp || isGlass[i] ? 0 : (damaged ? 0.32 : 0.2) * Math.pow(Math.max(0, 1 - t / 0.32), 2);
    col[i * 3] += (DUST.r - col[i * 3]) * dust; col[i * 3 + 1] += (DUST.g - col[i * 3 + 1]) * dust; col[i * 3 + 2] += (DUST.b - col[i * 3 + 2]) * dust;
  }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aMat', new THREE.BufferAttribute(mat, 1));
  if (damaged) {
    const side = h1(seed * 3.1) > 0.5 ? 1 : -1;
    // flat tyre: lean toward one corner (roll about the long axis + slight pitch)
    g.rotateX(side * 0.055);
    g.rotateZ((h1(seed * 5.7) - 0.5) * 0.05);
  }
  return g;
}

function mergeTwo(a: THREE.BufferGeometry, b: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'color', 'aMat']) {
    const A = a.attributes[k] as THREE.BufferAttribute, Bt = b.attributes[k] as THREE.BufferAttribute;
    const arr = new Float32Array(A.array.length + Bt.array.length); arr.set(A.array as Float32Array); arr.set(Bt.array as Float32Array, A.array.length);
    out.setAttribute(k, new THREE.BufferAttribute(arr, A.itemSize));
  }
  return out;
}
