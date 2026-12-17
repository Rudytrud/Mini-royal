// Island renderer entry point. Builds everything from src/shared/map.ts (the single source of truth).
import * as THREE from 'three';
import type { RenderContext, WorldView } from '../contracts';
import { buildSky } from './sky';
import { buildTerrain, buildRoads } from './terrain';
import { buildWater } from './water';
import { ChunkedParts } from './geom';
import { makeUber, shared } from './uber';
import { buildBuildings } from './buildings';
import { buildProps, buildRocks, buildBoats } from './props';
import { buildVegetation } from './vegetation';
import { buildCrates } from './crates';
import { setupPost } from './post';
import { buildBlobShadows } from './blobs';
import { buildIslets } from './islets';
import { buildDecor } from './decor';
import { buildClutter } from './clutter';
import { buildScenery } from './scenery';

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const PROF = typeof location !== 'undefined' && location.search.includes('prof');
let _t = 0; const lap = (n: string) => { if (PROF) { const t = performance.now(); console.log('[world]', n, Math.round(t - _t), 'ms'); _t = t; } };

type Island = WorldView & { dispose(): void };

// Yield between boot stages for the loader. A live swap runs the same stages
// atomically so a second selection cannot interleave two sets of builders.
export async function createWorld(ctx: RenderContext): Promise<Island> {
  const stages = build(ctx);
  let stage = stages.next();
  while (!stage.done) { await tick(); stage = stages.next(); }
  if (ctx.quality === 'high') setupPost(ctx);
  try { await ctx.renderer.compileAsync(ctx.scene, ctx.camera); } catch { /* optional */ }
  return stage.value;
}

export function replaceWorld(ctx: RenderContext, previous: Island): Island {
  previous.dispose();
  const stages = build(ctx);
  let stage = stages.next();
  while (!stage.done) stage = stages.next();
  return stage.value;
}

function* build(ctx: RenderContext): Generator<void, Island> {
  const { scene, camera, quality: q } = ctx;
  const shadows = q !== 'low';
  shared.a2c = q !== 'low'; // MSAA on medium/high -> soft alpha-to-coverage occlusion cutout
  const root = new THREE.Group(); root.name = 'world';
  scene.add(root);

  _t = performance.now();
  const sky = buildSky(ctx, root); lap('sky');
  yield;
  buildTerrain(q, root); lap('terrain');
  buildRoads(root, q);
  buildWater(root, q); lap('roads+water');
  yield;
  const mat = makeUber();
  const stat = new ChunkedParts(48);
  const fades = buildBuildings(stat, () => makeUber(), root, shadows);
  buildProps(stat);
  lap('buildings+props'); buildClutter(stat); lap('clutter');
  buildScenery(stat, q); lap('scenery');
  stat.build(mat, root, shadows, 'static'); lap('merge');
  buildRocks(root, mat, shadows);
  buildIslets(root, mat, shadows);
  yield;
  const veg = buildVegetation(root, q, shadows); lap('vegetation');
  buildDecor(root, mat, q, shadows);
  const boats = buildBoats(root, mat, shadows);
  const crates = buildCrates(root, mat, shadows);
  if (q === 'low') buildBlobShadows(root, ctx.sunDir);
  lap('rest');

  // ------------------------------------------------ per-frame state (preallocated)
  const sun = sky.sun;
  const sunDir = ctx.sunDir.clone().normalize();
  const lRight = new THREE.Vector3().crossVectors(sunDir, new THREE.Vector3(0, 1, 0)).normalize();
  const lUp = new THREE.Vector3().crossVectors(lRight, sunDir).normalize();
  const snapped = new THREE.Vector3();
  let curExt = sky.shadowExtent;
  let time = 0;

  const view: Island = {
    dispose() {
      root.removeFromParent();
      sky.dispose();
      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      root.traverse(o => {
        if (!(o instanceof THREE.Mesh)) return;
        if (o instanceof THREE.InstancedMesh) o.dispose();
        geometries.add(o.geometry);
        if (Array.isArray(o.material)) for (const m of o.material) materials.add(m);
        else materials.add(o.material);
      });
      for (const g of geometries) g.dispose();
      for (const m of materials) {
        if (m instanceof THREE.MeshBasicMaterial) m.map?.dispose();
        m.dispose();
      }
    },
    setRoofFade(id: number) { for (const [bid, f] of fades) f.target = bid === id ? 0 : 1; },
    setCrateOpen(id: number, open: boolean) { crates.setOpen(id, open); },
    update(dt: number, focus: THREE.Vector3) {
      time += dt;
      shared.uTime.value = time;
      shared.uFocus.value.copy(focus);
      sky.dome.position.copy(camera.position);
      const dist = camera.position.distanceTo(focus);
      // shadow camera follows the focus, snapped to shadow texels (no shimmer)
      if (sun.castShadow) {
        const want = Math.max(sky.shadowExtent, Math.min(230, dist * 0.75));
        if (Math.abs(want - curExt) > curExt * 0.1) {
          curExt = want;
          const c = sun.shadow.camera; c.left = -want; c.right = want; c.top = want; c.bottom = -want; c.far = 300 + want * 2; c.updateProjectionMatrix();
        }
        const texel = (2 * curExt) / sun.shadow.mapSize.x;
        const r = focus.dot(lRight), u = focus.dot(lUp);
        snapped.copy(focus).addScaledVector(lRight, Math.round(r / texel) * texel - r).addScaledVector(lUp, Math.round(u / texel) * texel - u);
        sun.target.position.copy(snapped);
        sun.position.copy(snapped).addScaledVector(sunDir, -(150 + curExt));
        sun.target.updateMatrixWorld();
      }
      // distance haze scales with camera distance
      const far = Math.min(1150, 420 + dist * 2.6);
      sky.fog.far = far; sky.fog.near = Math.min(far * 0.55, 60 + dist * 0.9);
      // roof fades
      for (const f of fades.values()) {
        if (f.value === f.target) continue;
        f.value = f.target < f.value ? Math.max(f.target, f.value - dt * 3.2) : Math.min(f.target, f.value + dt * 3.2);
        f.mat.opacity = f.value;
        f.mat.depthWrite = f.value > 0.97;
        f.mesh.visible = f.value > 0.01;
        f.mesh.castShadow = shadows && f.value > 0.5;
      }
      veg.update(focus);
      boats.update(time);
      crates.update(dt);
    },
  };
  return view;
}
