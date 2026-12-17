// One animated fighter instance: layered AnimationMixer state machine, aim rotation,
// held weapon, label, hit flash and elimination dissolve.
import * as THREE from 'three';
import type { FighterAnim, FighterState, Rarity, WeaponKind } from '../../shared/types';
import { BALANCE } from '../../shared/balance';
import type { BaseAssets } from './assets';
import { MODEL_SCALE, LEG_LIFT } from './template';
import { makeWeapon, setWeaponRarity, weaponGeo } from './weapons';
import { outlineUniforms } from './template';
import { makeLabel, setLabel } from './labels';
import { patchFighterMaterial, type DissolveUniforms } from './dissolve';

const LOCO = ['Idle', 'Running_A', 'Running_Strafe_Left', 'Running_Strafe_Right', 'Walking_Backwards'] as const;
type Loco = (typeof LOCO)[number];
const OVERLAY = ['2H_Ranged_Aiming', '1H_Ranged_Aiming', '2H_Ranged_Reload', 'Use_Item', 'PickUp', 'Hit_A', 'Hit_B', 'Unarmed_Melee_Attack_Punch_A'] as const;
const FULL = ['Dodge_Forward', 'Dodge_Backward', 'Dodge_Left', 'Dodge_Right', 'Death_A', 'Death_B', 'Cheer', 'Idle'] as const;
const ONCE = new Set(['2H_Ranged_Reload', 'PickUp', 'Hit_A', 'Hit_B', 'Unarmed_Melee_Attack_Punch_A', 'Dodge_Forward', 'Dodge_Backward', 'Dodge_Left', 'Dodge_Right', 'Death_A', 'Death_B']);

/** natural ground speed (m/s at MODEL_SCALE) of each locomotion clip at timeScale 1; measured at load */
export const NATURAL_SPEED: Record<string, number> = { Running_A: 4.2, Running_Strafe_Left: 3.6, Running_Strafe_Right: 3.6, Walking_Backwards: 1.6 };

interface Ch { a: THREE.AnimationAction; w: number; t: number; fade: number }

const _white = new THREE.Color(1, 1, 1);
const _vs = new THREE.Vector3(), _vs2 = new THREE.Vector3(), _vp = new THREE.Vector2();
/** fighters render ~18% larger than their collider-derived 1.8 m for readability at the high camera */
export const RENDER_SCALE = 1.18;
const ONE_HAND: Record<WeaponKind, boolean> = { pistol: true, smg: false, shotgun: false, rifle: false };

export class FighterRig {
  readonly root = new THREE.Group();
  readonly model: THREE.Object3D;
  readonly mixer: THREE.AnimationMixer;
  readonly label: THREE.Sprite;
  readonly mats: { fx: DissolveUniforms }[] = [];
  key: string;
  id = -1;
  private lower = new Map<string, Ch>();
  private upper = new Map<string, Ch>();
  private full = new Map<string, Ch>();
  private loco: Loco = 'Idle';
  private overlay: string | null = null;
  private fullName: string | null = null;
  private fullUntil = 0;
  private overlayUntil = 0;
  private clock = 0;
  private handslot: THREE.Object3D;
  private chest: THREE.Object3D;
  /** unscaled chest twin carrying arms/head when the fighter has a body-type chest scale */
  private chestNS: THREE.Object3D | null;
  /** handslot scale relative to the root: held guns divide it out so every gun has the same world size */
  private handRel = 1;
  private weapon: THREE.Group | null = null;
  private weaponKey = '';
  private yaw = 0;
  private targetYaw = 0;
  private speed = 0;
  private recoil = 0;
  private flinch = 0;
  private outline: THREE.Mesh | null = null;
  private flashK = 0;
  private lastAnim: FighterAnim = 'idle';
  private hasWeapon = false;
  private oneHand = true;
  deadT = -1; // seconds since elimination (-1 = alive)
  dissolve = 0;
  /** called once when the dissolve burst should spawn (world pos) */
  onDissolve: ((p: THREE.Vector3) => void) | null = null;
  private dissolved = false;
  accent = '#ffd24a';

  constructor(model: THREE.Object3D, key: string, private assets: BaseAssets) {
    this.model = model; this.key = key;
    this.root.add(model);
    this.root.scale.setScalar(RENDER_SCALE); // render-only size boost; colliders untouched
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (m.name === 'outline') { this.outline = m; return; }
      m.material = patchFighterMaterial((m.material as THREE.Material).clone());
      this.mats.push((m.material as THREE.Material).userData as any);
    });
    this.handslot = model.getObjectByName('handslotr')!;
    this.chest = model.getObjectByName('chest')!;
    this.chestNS = model.getObjectByName('chestNS') ?? null;
    this.root.updateMatrixWorld(true);
    this.handRel = this.handslot.getWorldScale(_vs).x / this.root.getWorldScale(_vs2).x;
    if (this.outline) this.outline.onBeforeRender = (r) => {
      r.getDrawingBufferSize(_vp);
      outlineUniforms.uViewport.value.copy(_vp);
      outlineUniforms.uOutlinePx.value = Math.max(1.5, Math.min(3.2, _vp.y / 420));
    };
    this.mixer = new THREE.AnimationMixer(model);
    const mk = (map: Map<string, Ch>, clip: THREE.AnimationClip | undefined, fade: number) => {
      if (!clip) return;
      const a = this.mixer.clipAction(clip);
      if (ONCE.has(clip.name.split('#')[0])) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      a.enabled = false; a.setEffectiveWeight(0);
      map.set(clip.name.split('#')[0], { a, w: 0, t: 0, fade });
    };
    for (const n of LOCO) { mk(this.lower, assets.clips.lower.get(n), 0.16); mk(this.upper, assets.clips.upper.get(n), 0.16); }
    for (const n of OVERLAY) mk(this.upper, assets.clips.upper.get(n), 0.12);
    for (const n of FULL) mk(this.full, assets.clips.full.get(n), 0.12);
    this.label = makeLabel();
    this.label.position.y = 2.3;
    this.root.add(this.label);
    this.setTarget(this.lower, 'Idle'); this.setTarget(this.upper, 'Idle');
  }

  private setTarget(map: Map<string, Ch>, name: string | null, restart = false) {
    for (const [n, c] of map) {
      const on = n === name;
      c.t = on ? 1 : 0;
      if (on && (!c.a.enabled || restart)) {
        c.a.enabled = true;
        c.a.reset(); c.a.play();
        if (!restart && map === this.upper) {
          const l = this.lower.get(n); if (l && l.a.enabled) c.a.time = l.a.time;
        }
      }
    }
  }

  /** fresh match / re-use: reset all transient state */
  reset(f: FighterState, accent: string) {
    this.id = f.id; this.accent = accent;
    this.deadT = f.alive ? -1 : 99; this.dissolve = f.alive ? 0 : 1; this.dissolved = !f.alive;
    this.root.visible = f.alive;
    this.fullName = null; this.overlay = null; this.lastAnim = f.anim;
    for (const m of [this.lower, this.upper, this.full]) for (const c of m.values()) { c.w = 0; c.t = 0; c.a.enabled = false; }
    this.setTarget(this.lower, 'Idle'); this.setTarget(this.upper, 'Idle'); this.setTarget(this.full, null);
    for (const m of this.mats) { m.fx.uDissolve.value = this.dissolve; m.fx.uFlashK.value = 0; m.fx.uRim.value.set(accent).lerp(_white, 0.6).multiplyScalar(0.4); }
    this.yaw = this.targetYaw = Math.PI / 2 - f.facing;
    this.model.position.y = 0;
    if (this.outline) this.outline.visible = f.alive;
    setLabel(this.label, f.name, f.owner === 'human', accent);
    this.label.visible = f.alive;
  }

  dispose() {
    this.root.removeFromParent();
    this.mixer.uncacheRoot(this.model);
    this.model.traverse(o => {
      if (!(o instanceof THREE.SkinnedMesh)) return;
      o.skeleton.dispose();
      if (o.name !== 'outline') o.material.dispose();
    });
    this.label.material.map?.dispose();
    this.label.material.dispose();
  }

  private setWeapon(kind: WeaponKind | null, rarity: Rarity | null) {
    const key = kind ? kind + rarity : '';
    if (key === this.weaponKey) return;
    if (this.weapon && (!kind || this.weapon.userData.kind !== kind)) { this.handslot.remove(this.weapon); this.weapon = null; }
    if (kind && rarity) {
      if (!this.weapon) { this.weapon = makeWeapon(kind, rarity); this.weapon.scale.setScalar(1 / this.handRel); this.handslot.add(this.weapon); }
      else setWeaponRarity(this.weapon, rarity);
    }
    this.weaponKey = key; this.hasWeapon = !!kind; this.oneHand = kind ? ONE_HAND[kind] : true;
  }

  get rarity(): Rarity | null { return this.weapon ? this.weapon.userData.rarity : null; }
  /** world-space muzzle position of the held weapon (for tracers/flashes) */
  muzzle(out: THREE.Vector3): THREE.Vector3 {
    if (!this.weapon) return out.copy(this.root.position).setY(this.root.position.y + 1.1);
    const k = this.weapon.userData.kind as WeaponKind;
    out.copy(weaponGeo(k).muzzle);
    return this.weapon.localToWorld(out);
  }

  /** apply interpolated state */
  apply(f: FighterState, x: number, y: number, z: number, aimAngle: number, vx: number, vz: number) {
    this.root.position.set(x, y, z);
    if (f.alive) this.label.visible = f.drop === 'landed';
    this.model.rotation.x = f.drop === 'freefall' ? 1.23 : 0;
    const w = f.drop === 'landed' ? f.weapons[f.activeSlot] : null;
    this.setWeapon(w ? w.kind : null, w ? w.rarity : null);
    this.speed = f.drop === 'landed' ? Math.hypot(vx, vz) : 0;
    const anim = f.anim;
    const combat = anim === 'aim' || anim === 'shoot' || anim === 'reload' || anim === 'strafe_l' || anim === 'strafe_r' || anim === 'back' || f.fireCooldown > 0;
    const ang = combat ? aimAngle : this.speed > 0.6 ? Math.atan2(vz, vx) : f.facing;
    this.targetYaw = Math.PI / 2 - ang;
    if (!f.alive) { if (this.deadT < 0) this.kill(); this.lastAnim = anim; return; }
    if (this.deadT >= 0 && f.alive) { this.reset(f, this.accent); }

    // locomotion from actual velocity relative to body orientation
    let loco: Loco = 'Idle';
    let reverse = false;
    if (this.speed > 0.35) {
      const fx = Math.cos(ang), fz = Math.sin(ang);
      const mx = vx / this.speed, mz = vz / this.speed;
      const fwd = mx * fx + mz * fz, left = mx * fz - mz * fx; // left = up × forward = (sin a, -cos a)
      if (fwd > 0.55) loco = 'Running_A';
      else if (fwd < -0.55) { loco = 'Running_A'; reverse = true; } // backpedal = run clip reversed (keeps the aim pose clean)
      else loco = left > 0 ? 'Running_Strafe_Left' : 'Running_Strafe_Right';
    }
    if (loco !== this.loco) { this.loco = loco; this.setTarget(this.lower, loco); }

    // full-body one-shots
    if (anim !== this.lastAnim) {
      if (anim === 'dodge') this.playFull(this.dodgeClip(ang, vx, vz), 0.5);
      else if (anim === 'victory') this.playFull('Cheer', 1e9);
      else if (anim === 'shoot' && f.role === 'horde') this.playOverlay('Unarmed_Melee_Attack_Punch_A', 0.48, 1.5);
      else if (anim === 'pickup') this.playOverlay('PickUp', 0.7);
      else if (anim === 'reload') {
        const dur = Math.max(0.6, f.reloadT || 1.6);
        this.playOverlay('2H_Ranged_Reload', dur, this.upper.get('2H_Ranged_Reload')!.a.getClip().duration / dur);
      }
      if (this.lastAnim === 'victory' && anim !== 'victory') this.fullUntil = 0;
      this.lastAnim = anim;
    }
    if (anim === 'reload' && this.overlay !== '2H_Ranged_Reload') {
      const dur = Math.max(0.6, f.reloadT || 1.6);
      this.playOverlay('2H_Ranged_Reload', dur, this.upper.get('2H_Ranged_Reload')!.a.getClip().duration / dur);
    }
    // upper layer: one-shot overlay, else heal loop, else hold the weapon ready
    let up: string | null = null;
    if (this.overlay && this.clock < this.overlayUntil) up = this.overlay;
    else {
      this.overlay = null;
      if (anim === 'heal') up = 'Use_Item';
      else if (this.hasWeapon && (combat || loco !== 'Idle')) up = this.oneHand ? '1H_Ranged_Aiming' : '2H_Ranged_Aiming';
      else up = loco;
    }
    this.setUpper(up);

    // speed-matched locomotion
    const lc = this.lower.get(this.loco)!, uc = this.upper.get(this.loco)!;
    const ts = this.loco === 'Idle' ? 1 : THREE.MathUtils.clamp(this.speed / NATURAL_SPEED[this.loco], 0.55, 1.9);
    lc.a.timeScale = reverse ? -ts * 0.9 : ts; uc.a.timeScale = lc.a.timeScale;
  }

  private curUpper: string | null = null;
  private setUpper(name: string) {
    if (name === this.curUpper) return;
    this.curUpper = name; this.setTarget(this.upper, name);
  }
  private dodgeClip(ang: number, vx: number, vz: number): string {
    const s = Math.hypot(vx, vz); if (s < 0.5) return 'Dodge_Forward';
    const fx = Math.cos(ang), fz = Math.sin(ang), mx = vx / s, mz = vz / s;
    const fwd = mx * fx + mz * fz, left = mx * fz - mz * fx;
    if (Math.abs(fwd) >= Math.abs(left)) return fwd > 0 ? 'Dodge_Forward' : 'Dodge_Backward';
    return left > 0 ? 'Dodge_Left' : 'Dodge_Right';
  }
  playFull(name: string, dur: number) {
    const c = this.full.get(name); if (!c) return;
    const clipDur = c.a.getClip().duration;
    c.a.timeScale = dur < 100 ? clipDur / dur : 1;
    this.fullName = name; this.fullUntil = this.clock + dur;
    this.setTarget(this.full, name, true);
  }
  playOverlay(name: string, dur: number, timeScale = 1) {
    const c = this.upper.get(name); if (!c) return;
    c.a.timeScale = timeScale;
    this.overlay = name; this.overlayUntil = this.clock + dur;
    this.curUpper = name;
    this.setTarget(this.upper, name, true);
  }
  shot() { this.recoil = 1; }
  hit(armor: boolean) {
    this.flashK = 0.5;
    for (const m of this.mats) m.fx.uFlash.value.setHex(armor ? 0xe6f4ff : 0xffffff);
    // procedural flinch (keeps the weapon up); full Hit clip only when not holding a weapon
    this.flinch = 1;
    if (!this.hasWeapon && !this.overlay && this.deadT < 0) this.playOverlay(Math.random() < 0.5 ? 'Hit_A' : 'Hit_B', 0.35, 1.6);
  }
  kill() {
    this.deadT = 0; this.label.visible = false;
    this.overlay = null;
    this.playFull(this.id % 2 ? 'Death_A' : 'Death_B', 1e9);
    const c = this.full.get(this.fullName!)!; c.a.timeScale = 1.7;
  }

  update(dt: number) {
    this.clock += dt;
    // yaw smoothing (shortest arc)
    let d = this.targetYaw - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * (1 - Math.exp(-dt * 10));
    this.root.rotation.y = this.yaw;
    if (this.fullName && this.clock >= this.fullUntil && this.deadT < 0) { this.fullName = null; this.setTarget(this.full, null); }

    // weights: lower/upper normalized and scaled by (1 - full)
    let F = 0;
    for (const c of this.full.values()) { step(c, dt); F += c.w; }
    F = Math.min(1, F);
    let sl = 0, su = 0;
    for (const c of this.lower.values()) { step(c, dt); sl += c.w; }
    for (const c of this.upper.values()) { step(c, dt); su += c.w; }
    for (const c of this.full.values()) apply(c, c.w);
    for (const c of this.lower.values()) apply(c, sl > 0 ? (c.w / sl) * (1 - F) : 0);
    for (const c of this.upper.values()) apply(c, su > 0 ? (c.w / su) * (1 - F) : 0);
    this.mixer.update(dt);

    // procedural recoil on the chest (after the mixer)
    if (this.recoil > 0.001) {
      this.chest.rotateX(-0.1 * this.recoil);
      if (this.weapon) this.weapon.position.z = (-0.07 * this.recoil) / this.handRel;
      this.recoil *= Math.exp(-dt * 18);
    } else if (this.weapon) this.weapon.position.z = 0;
    if (this.flinch > 0.001) {
      this.chest.rotateX(0.22 * this.flinch * (1 - this.flinch) * 4);
      this.chest.rotateZ(0.08 * Math.sin(this.flinch * 9));
      this.flinch = Math.max(0, this.flinch - dt * 4.5);
    }
    // body-type twin follows the (animated + recoiled) chest without inheriting its scale
    if (this.chestNS) { this.chestNS.position.copy(this.chest.position); this.chestNS.quaternion.copy(this.chest.quaternion); }
    // knock-down → dissolve
    if (this.deadT >= 0) {
      this.deadT += dt;
      // the longer legs lift the model; settle it back down while lying
      this.model.position.y = -LEG_LIFT * MODEL_SCALE * Math.min(1, this.deadT / 0.8);
      if (this.deadT > 1.45) {
        if (!this.dissolved) { this.dissolved = true; this.onDissolve?.(this.root.position); if (this.outline) this.outline.visible = false; }
        this.dissolve = Math.min(1, (this.deadT - 1.45) / 1.0);
        for (const m of this.mats) m.fx.uDissolve.value = this.dissolve;
        if (this.dissolve >= 1) this.root.visible = false;
      }
    }
    if (this.flashK > 0) {
      this.flashK = Math.max(0, this.flashK - dt * 8); // ~0.08 s
      for (const m of this.mats) m.fx.uFlashK.value = this.flashK;
    }
  }
}

function step(c: Ch, dt: number) {
  const r = dt / c.fade;
  c.w = c.t > c.w ? Math.min(c.t, c.w + r) : Math.max(c.t, c.w - r);
}
function apply(c: Ch, w: number) {
  if (w <= 0.0005 && c.t === 0) { if (c.a.enabled) { c.a.enabled = false; } return; }
  c.a.enabled = true;
  c.a.setEffectiveWeight(w);
}
export { BALANCE };
