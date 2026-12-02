// Isolated promotional capture. Not linked from the site and not part of the game build.
// Quality settings here (resolution, exposure, AA via the high preset's MSAA post chain)
// never change the playable match.
import * as THREE from 'three';
import { createRenderContext } from '../render/core';
import { createWorld } from '../render/world/index';
import { loadBaseAssets } from '../render/actors/assets';
import { getTemplate, instantiate } from '../render/actors/template';
import type { CharacterId } from '../shared/types';

type V = { x: number; y: number; z: number };
type Knot = { p: V; l: V };

/** Continuous forward flight. Each knot looks ahead of the camera; nothing reverses. */
const PATH: Knot[] = [
  { p: { x: 10, y: 150, z: 230 }, l: { x: 0, y: 10, z: 40 } },
  { p: { x: -6, y: 72, z: 110 }, l: { x: -10, y: 6, z: 10 } },
  { p: { x: -16, y: 28, z: 28 }, l: { x: -12, y: 4, z: -22 } },
  { p: { x: 6, y: 22, z: 18 }, l: { x: 14, y: 3, z: 36 } },
  { p: { x: -20, y: 20, z: 78 }, l: { x: -70, y: 4, z: 90 } },
  { p: { x: -55, y: 26, z: 40 }, l: { x: -88, y: 5, z: -20 } },
  { p: { x: -72, y: 18, z: -30 }, l: { x: -90, y: 4, z: -78 } },
  { p: { x: 20, y: 24, z: 8 }, l: { x: 80, y: 4, z: 6 } },
  { p: { x: 78, y: 16, z: 36 }, l: { x: 98, y: 3, z: 12 } },
  { p: { x: 120, y: 36, z: 70 }, l: { x: 70, y: 6, z: 20 } },
];

function catmull(a: V, b: V, c: V, d: V, t: number, out: THREE.Vector3) {
  const t2 = t * t, t3 = t2 * t;
  const f = (p0: number, p1: number, p2: number, p3: number) => 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  return out.set(f(a.x, b.x, c.x, d.x), f(a.y, b.y, c.y, d.y), f(a.z, b.z, c.z, d.z));
}

function sample(t: number, outP: THREE.Vector3, outL: THREE.Vector3) {
  const n = PATH.length;
  const x = Math.min(0.9999, Math.max(0, t)) * (n - 1);
  const i = Math.floor(x);
  const f = x - i;
  const at = (k: number) => PATH[Math.max(0, Math.min(n - 1, k))];
  catmull(at(i - 1).p, at(i).p, at(i + 1).p, at(i + 2).p, f, outP);
  catmull(at(i - 1).l, at(i).l, at(i + 1).l, at(i + 2).l, f, outL);
  outP.y = Math.max(8, outP.y);
}

declare global {
  interface Window {
    __ready?: boolean;
    __promo?: {
      setT: (t: number) => void;
      frames: number;
    };
  }
}

async function placeFighters(scene: THREE.Scene) {
  const assets = await loadBaseAssets('/assets/characters/');
  const cast: { id: CharacterId; x: number; z: number; rot: number; tint: number }[] = [
    { id: 'ranger', x: 92, z: 8, rot: 0.6, tint: 0 },
    { id: 'phantom', x: 104, z: 16, rot: -2.2, tint: 0 },
    { id: 'hopper', x: -78, z: 96, rot: 1.2, tint: 0 },
    { id: 'boss', x: -96, z: -70, rot: 0.4, tint: 1 },
  ];
  for (const c of cast) {
    const model = instantiate(getTemplate(assets, c.id, c.tint, 1));
    model.position.set(c.x, 4.2, c.z);
    model.rotation.y = c.rot;
    scene.add(model);
    const mixer = new THREE.AnimationMixer(model);
    const idle = assets.clips.full.get('Idle') ?? assets.clips.full.get('2H_Melee_Idle');
    if (idle) mixer.clipAction(idle).play();
    mixer.update(0.4);
  }
}

async function main() {
  const app = document.getElementById('app')!;
  const ctx = createRenderContext(app);
  ctx.renderer.setPixelRatio(1);
  ctx.renderer.setSize(window.innerWidth, window.innerHeight, false);
  ctx.camera.aspect = window.innerWidth / window.innerHeight;
  ctx.camera.updateProjectionMatrix();
  ctx.renderer.toneMappingExposure = 1.12;
  const world = await createWorld(ctx);
  try { await placeFighters(ctx.scene); } catch (err) { console.warn('promo fighters skipped', err); }

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(16, 19.5, 72),
    new THREE.MeshBasicMaterial({ color: 0xd5e88b, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(98, 3.4, 12);
  ctx.scene.add(ring);

  const pos = new THREE.Vector3();
  const look = new THREE.Vector3();
  const focus = new THREE.Vector3();
  const setT = (t: number) => {
    sample(t, pos, look);
    ctx.camera.position.copy(pos);
    ctx.camera.lookAt(look);
    focus.copy(look);
    world.update(1 / 30, focus);
    ring.visible = t > 0.68;
    ring.scale.setScalar(1.15 - Math.max(0, t - 0.68) * 0.8);
    const custom = (ctx as { customRender?: () => void }).customRender;
    if (custom) custom();
    else ctx.renderer.render(ctx.scene, ctx.camera);
  };
  setT(0);
  window.__promo = { setT, frames: 72 };
  window.__ready = true;
}

main().catch((e) => { console.error(e); document.body.dataset.fail = String(e); });
