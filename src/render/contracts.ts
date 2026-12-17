// Interfaces between the renderer modules, the simulation link and the UI.
// Owners: core.ts (shared), world/* (island agent), actors/* + fx/* + camera.ts (fighters agent),
// ui/* (UI agent), sim/* (simulation agent). Keep these signatures stable.
import type * as THREE from 'three';
import type { GameEvent, MatchSnapshot, FighterInput, ControlMode, Cosmetics, Personality, Vec2 } from '../shared/types';

export type Quality = 'low' | 'medium' | 'high';

export interface RenderContext {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  quality: Quality;
  /** register a per-frame callback (dt seconds, elapsed seconds) */
  onFrame(cb: (dt: number, t: number) => void): void;
  /** sun direction (normalized, pointing FROM sun TO ground) so actors match world lighting */
  sunDir: THREE.Vector3;
}

/** Island (owned by world agent). */
export interface WorldView {
  /** call when the focused fighter enters/leaves a building; -1 = none. Fades that building's roof/upper walls. */
  setRoofFade(buildingId: number): void;
  /** called every frame with the camera focus point (for shadow camera follow, LOD, culling). */
  update(dt: number, focus: THREE.Vector3): void;
  /** show/hide opened loot crates (MAP.crates ids). */
  setCrateOpen(crateId: number, open: boolean): void;
}

/** Fighters, loot, effects and zone visuals (owned by fighters agent). */
export interface ActorsView {
  /** prev/next authoritative snapshots + interpolation alpha 0..1 */
  sync(prev: MatchSnapshot, next: MatchSnapshot, alpha: number): void;
  /** play one-shot effects for events (shots, hits, elims, pickups...) */
  onEvents(events: GameEvent[], snap: MatchSnapshot): void;
  update(dt: number): void;
  /** world-space position of fighter (interpolated), or null */
  fighterPos(id: number): THREE.Vector3 | null;
}

export interface GameCamera {
  /** follow target smoothly; mode 'player' (tight) | 'spectate' (cinematic) | 'menu' (slow orbit) */
  setMode(mode: 'player' | 'spectate' | 'menu' | 'broadcast'): void;
  setTarget(pos: THREE.Vector3 | null): void;
  zoom(delta: number): void; // limited zoom
  update(dt: number): void;
  /** convert screen pixel to ground point on the fighter's plane (for mouse aim) */
  screenToGround(px: number, py: number, planeY: number): Vec2 | null;
}

/** What the UI and input layer talk to. Implemented by net/local.ts now, a Colyseus client later. */
export interface ArenaLink {
  readonly localFighterId: number | null;
  latest(): MatchSnapshot;
  /** queue for the next match with a fighter config (guest allowed) */
  join(cfg: { map?: import('../shared/theme').MapId; name: string; cosmetics: Cosmetics; personality: Personality; control: ControlMode }): void;
  leave(): void;
  sendInput(input: FighterInput): void;
  setControl(mode: ControlMode): void;
  onEvents(cb: (ev: GameEvent[], snap: MatchSnapshot) => void): void;
  /** true = this is an offline local arena (honest label for UI) */
  readonly offline: boolean;
}
