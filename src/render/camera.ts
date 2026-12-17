// Angled top-down gameplay camera: fixed yaw, ~50° pitch, critically-damped follow, limited
// zoom, slight look-ahead toward aim/motion, cinematic easing for spectate/broadcast/menu.
import * as THREE from 'three';
import type { GameCamera, RenderContext } from './contracts';
import type { Vec2 } from '../shared/types';

export interface CameraConfig {
  pitchDeg: number; // downward angle
  yawDeg: number; // fixed; 0 = camera south of target looking north (-z)
  distance: number; // meters from focus
  minDistance: number; maxDistance: number;
  lookAhead: number; // meters toward aim
  fov: number;
}
export const DEFAULT_CAMERA: CameraConfig = { pitchDeg: 50, yawDeg: 0, distance: 23.5, minDistance: 16, maxDistance: 35, lookAhead: 2.6, fov: 38 };

type Mode = 'player' | 'spectate' | 'menu' | 'broadcast';
/** smoothing time constants (s) per mode — larger = slower, more cinematic */
const SMOOTH: Record<Mode, number> = { player: 0.12, spectate: 0.45, broadcast: 0.7, menu: 1.2 };

export interface GameCameraExt extends GameCamera {
  config: CameraConfig;
  /** optional: aim direction (world radians, atan2(z,x)) for look-ahead; null to disable */
  setDrop(aboard: boolean, clearance: number): void;
  setAim(angle: number | null): void;
  /** snap immediately (e.g. on match start) */
  snap(): void;
  readonly focus: THREE.Vector3;
}

export function createGameCamera(ctx: RenderContext, cfg: Partial<CameraConfig> = {}): GameCameraExt {
  const config: CameraConfig = { ...DEFAULT_CAMERA, ...cfg };
  const cam = ctx.camera;
  cam.fov = config.fov; cam.updateProjectionMatrix();
  let mode: Mode = 'player';
  const target = new THREE.Vector3();
  let hasTarget = false;
  const focus = new THREE.Vector3(); // smoothed focus point
  const vel = new THREE.Vector3(); // spring velocity
  const lastTarget = new THREE.Vector3();
  const motion = new THREE.Vector3(); // smoothed target velocity
  const ahead = new THREE.Vector3();
  let aim: number | null = null;
  let aerial = 0, aerialGoal = 0, aboard = false;
  let dist = config.distance, distT = config.distance;
  let orbit = 0;
  let snapNext = true;
  const _off = new THREE.Vector3(), _goal = new THREE.Vector3(), _tmp = new THREE.Vector3();
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  function offset(out: THREE.Vector3, yawExtra = 0) {
    const p = THREE.MathUtils.degToRad(config.pitchDeg + 20 * aerial), y = THREE.MathUtils.degToRad(config.yawDeg) + yawExtra;
    return out.set(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)).multiplyScalar(dist);
  }

  const api: GameCameraExt = {
    config, focus,
    setMode(m) { if (m !== mode) { mode = m; if (m !== 'menu') orbit = 0; } },
    setTarget(pos) {
      if (!pos) { hasTarget = false; return; }
      if (!hasTarget || pos.distanceToSquared(target) > 60 * 60) {
        // big jump (new target in spectate/broadcast): ease there, or snap in player mode
        if (mode === 'player' || !hasTarget) snapNext = true;
      }
      target.copy(pos); hasTarget = true;
    },
    setDrop(ship, clearance) {
      aboard = ship;
      aerialGoal = ship ? 0.48 : Math.min(1, Math.max(0, clearance / 24));
    },
    setAim(a) { aim = a; },
    zoom(delta) { distT = THREE.MathUtils.clamp(distT + delta, config.minDistance, config.maxDistance); },
    snap() { snapNext = true; },
    update(dt) {
      if (dt <= 0) return;
      dt = Math.min(dt, 0.1);
      // target motion (for lead) — smoothed
      _tmp.subVectors(target, lastTarget).divideScalar(dt);
      if (_tmp.lengthSq() > 400) _tmp.set(0, 0, 0); // teleport
      motion.lerp(_tmp, 1 - Math.exp(-dt * 3));
      lastTarget.copy(target);
      // look-ahead: aim direction if known, else motion direction (player mode only, subtle otherwise)
      const lead = mode === 'player' ? config.lookAhead : mode === 'menu' ? 0 : config.lookAhead * 0.5;
      _goal.set(0, 0, 0);
      if (aim !== null && mode === 'player') _goal.set(Math.cos(aim), 0, Math.sin(aim)).multiplyScalar(lead);
      else if (motion.lengthSq() > 0.5) _goal.set(motion.x, 0, motion.z).normalize().multiplyScalar(lead * 0.7);
      ahead.lerp(_goal, 1 - Math.exp(-dt * 2.2));
      _goal.copy(target).add(ahead);
      // critically damped spring toward goal
      const T = aerialGoal > 0 ? Math.min(0.14, SMOOTH[mode]) : SMOOTH[mode];
      aerial += (aerialGoal - aerial) * (snapNext ? 1 : 1 - Math.exp(-dt * 6));
      if (snapNext) { focus.copy(_goal); vel.set(0, 0, 0); snapNext = false; }
      else {
        const w = 2 / T, x = w * dt, exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
        _tmp.subVectors(focus, _goal);
        const cx = (vel.x + w * _tmp.x) * dt, cy = (vel.y + w * _tmp.y) * dt, cz = (vel.z + w * _tmp.z) * dt;
        vel.set((vel.x - w * cx) * exp, (vel.y - w * cy) * exp, (vel.z - w * cz) * exp);
        focus.set(_goal.x + (_tmp.x + cx) * exp, _goal.y + (_tmp.y + cy) * exp, _goal.z + (_tmp.z + cz) * exp);
      }
      // zoom easing; menu mode slowly orbits and pulls back a little
      const dGoal = aboard ? 48 : aerialGoal > 0 ? distT + 14 * aerialGoal : mode === 'menu' ? Math.min(config.maxDistance, distT + 6) : mode === 'broadcast' ? Math.min(config.maxDistance, distT + 2) : distT;
      dist += (dGoal - dist) * (1 - Math.exp(-dt * 4));
      if (mode === 'menu') orbit += dt * 0.05;
      offset(_off, orbit);
      cam.position.copy(focus).add(_off);
      cam.lookAt(focus.x, focus.y + 0.6, focus.z);
    },
    screenToGround(px, py, planeY): Vec2 | null {
      const r = ctx.renderer.domElement.getBoundingClientRect();
      ndc.set(((px - r.left) / r.width) * 2 - 1, -((py - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, cam);
      plane.constant = -planeY;
      const hit = ray.ray.intersectPlane(plane, _tmp);
      return hit ? { x: hit.x, z: hit.z } : null;
    },
  };
  return api;
}
