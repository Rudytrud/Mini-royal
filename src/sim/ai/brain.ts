// Behavioral AI: perception -> utility decision (every thinkInterval, staggered) -> FSM execution.
// Outputs exactly the FighterInput a human controller would; never touches simulation state.
import { BALANCE } from '../../shared/balance';
import { MAP, segmentBlocked } from '../../shared/map';
import { Rng } from '../../shared/rng';
import type { FighterInput, FighterState, LootItem, Personality, Vec2, WeaponInstance, WeaponKind } from '../../shared/types';
import { RARITIES } from '../../shared/types';
import { getNav } from '../nav';
import type { AiWorld } from './world';

const AI = BALANCE.ai;
const F = BALANCE.fighter;
const W = BALANCE.weapons;
const INV = BALANCE.inventory;

type GoalKind = 'hold' | 'explore' | 'loot' | 'zone' | 'engage' | 'chase' | 'cover' | 'retreat' | 'heal';
interface Goal { kind: GoalKind; pos: Vec2 | null; lootId?: number; crateId?: number; target?: number; until?: number }
interface Mem { x: number; z: number; t: number; hp: number; visible: boolean; firstSeen: number; reactAt: number; roll: number }

/** static points of interest (map knowledge any player learns): loot spots, crates, region centers */
const POI: Vec2[] = [...MAP.lootSpots.map((s) => s.pos), ...MAP.crates.map((c) => c.pos)];

/** doorway centers of accessible buildings (for yielding) */
const DOORS: Vec2[] = MAP.buildings.filter((b) => b.accessible).map((b) => ({
  x: b.x + (b.door === 'e' ? b.w / 2 : b.door === 'w' ? -b.w / 2 : 0),
  z: b.z + (b.door === 's' ? b.d / 2 : b.door === 'n' ? -b.d / 2 : 0),
}));

const KIND_VALUE: Record<WeaponKind, number> = { pistol: 0.3, smg: 0.72, shotgun: 0.68, rifle: 0.82 };
const PREF_RANGE: Record<WeaponKind, number> = { pistol: 13, smg: 10, shotgun: 5, rifle: 20 };
export function weaponValue(w: WeaponInstance | null | undefined): number {
  if (!w) return 0;
  return KIND_VALUE[w.kind] * (1 + RARITIES.indexOf(w.rarity) * 0.07);
}
/** how well a weapon suits a distance (0..1) */
function suit(kind: WeaponKind, d: number): number {
  const def = W[kind];
  if (d > def.range * 0.95) return 0.05;
  if (kind === 'shotgun') return d < 7 ? 1.25 : d < 11 ? 0.7 : 0.2;
  if (kind === 'smg') return d < 16 ? 1.05 : d < 22 ? 0.7 : 0.3;
  if (kind === 'rifle') return d < 8 ? 0.8 : 1.0;
  return d < 20 ? 0.55 : 0.4; // pistol
}
function angDiff(a: number, b: number) { const d = a - b; return Math.atan2(Math.sin(d), Math.cos(d)); }
function dist(a: Vec2, b: Vec2) { return Math.hypot(a.x - b.x, a.z - b.z); }

export class Brain {
  stuckRecoveries = 0;
  static trace = false;
  static onStuck: ((b: Brain, me: FighterState, info: string) => void) | null = null;
  why = '';
  readonly personality: Personality;
  private w: Record<string, number>;
  private rng: Rng;
  private thinkT: number;
  private goal: Goal = { kind: 'explore', pos: null };
  private path: Vec2[] | null = null;
  private pathI = 0;
  private pathDest: Vec2 | null = null;
  private pathAge = 0;
  private mem = new Map<number, Mem>();
  private visible: number[] = [];
  private target = -1;
  private aimCur = 0;
  private aimErr = 0;
  private aimErrTarget = 0;
  private aimErrT = 0;
  private strafe = 1;
  private strafeT = 0;
  private stuckX = 0; private stuckZ = 0; private stuckT = 0; private stuckN = 0;
  private yieldT = 0;
  private stuckDest: Vec2 | null = null; private stuckD = 0;
  private sideT = 0; private sideX = 0; private sideZ = 0;
  private holdSettled = false; private settledHold = false;
  private hurtAt = -10;
  private hurtBy = -1;
  private lastShotAt = -10;
  private visited = new Set<number>();
  private seq = 0;
  private visCheckT = 0;
  private lastLootScan = -1;
  private knownLoot: LootItem[] = [];
  private failedLoot = new Set<number>();
  private wantSwapFor = -1;
  private initialized = false;
  private heatOffset = 0;
  private initiateAt = 0;
  private unprovoked = false;

  constructor(readonly id: number, personality: Personality, seed: number) {
    this.personality = personality;
    this.w = BALANCE.personalities[personality];
    this.rng = new Rng(seed);
    this.heatOffset = this.rng.range(-20, 20);
    this.thinkT = ((id % 10) / 10) * AI.thinkInterval; // stagger thinking across fighters
  }

  /** forget plans (used on control hand-over); fighter state is never touched */
  reset() { this.path = null; this.pathDest = null; this.goal = { kind: 'explore', pos: null }; this.target = -1; this.initialized = false; this.stuckN = 0; }

  private hunt(world: AiWorld): FighterInput {
    const me = world.self;
    let prey: FighterState | undefined, nearest = Infinity;
    for (const o of world.fighters) {
      if (!o.alive || o.drop !== 'landed' || o.teamId === me.teamId) continue;
      const d = dist(me.pos, o.pos);
      if (d < nearest) { nearest = d; prey = o; }
    }
    this.target = prey?.id ?? -1;
    const dx = prey ? prey.pos.x - me.pos.x : 0, dz = prey ? prey.pos.z - me.pos.z : 0;
    const direct = prey && getNav().lineWalkable(me.pos.x, me.pos.z, prey.pos.x, prey.pos.z);
    const dir = prey && !direct ? this.follow(me, prey.pos, world.paths) : null;
    return {
      jump: false, seq: ++this.seq, moveX: dir?.x ?? dx / (nearest || 1), moveZ: dir?.z ?? dz / (nearest || 1),
      aim: Math.atan2(dz, dx), fire: nearest <= BALANCE.apocalypse.biteRange + 0.4,
      reload: false, dodge: false, interact: false, heal: false, shield: false, switchSlot: -1,
    };
  }

  update(world: AiWorld, dt: number): FighterInput {
    const me = world.self;
    if (me.role === 'horde') return this.hunt(world);
    if (!this.initialized) { this.aimCur = me.aim; this.stuckX = me.pos.x; this.stuckZ = me.pos.z; this.stuckT = world.time; this.initialized = true; }
    this.senseEvents(world);
    this.visCheckT -= dt;
    if (this.target >= 0 && this.visCheckT <= 0) { this.visCheckT = 0.15; this.refreshTarget(world); }
    this.thinkT -= dt;
    if (this.thinkT <= 0) { this.thinkT += AI.thinkInterval; this.perceive(world); this.think(world); }
    return this.act(world, dt);
  }

  // ---------------------------------------------------------------- perception
  private canSee(me: FighterState, o: FighterState): boolean {
    const dx = o.pos.x - me.pos.x, dz = o.pos.z - me.pos.z;
    if (dx * dx + dz * dz > AI.viewRange * AI.viewRange) return false;
    return segmentBlocked(me.pos.x, me.pos.z, o.pos.x, o.pos.z) < 0;
  }
  private perceive(world: AiWorld) {
    const me = world.self;
    this.visible.length = 0;
    for (const o of world.fighters) {
      if (o.teamId === me.teamId || !o.alive || o.drop !== 'landed') continue;
      if (!this.canSee(me, o)) { const m = this.mem.get(o.id); if (m) m.visible = false; continue; }
      this.see(o, world.time);
      this.visible.push(o.id);
    }
    for (const [id, m] of this.mem) if (world.time - m.t > 20 || !world.fighters[id].alive) this.mem.delete(id);
  }
  private see(o: FighterState, t: number) {
    let m = this.mem.get(o.id);
    if (!m) {
      m = { x: o.pos.x, z: o.pos.z, t, hp: o.hp + o.armor, visible: true, firstSeen: t, reactAt: t + this.rng.range(AI.reactionMin, AI.reactionMax), roll: this.rng.next() };
      this.mem.set(o.id, m);
    } else if (t - m.t > 2.5) { m.firstSeen = t; m.reactAt = t + this.rng.range(AI.reactionMin, AI.reactionMax); }
    m.x = o.pos.x; m.z = o.pos.z; m.t = t; m.hp = o.hp + o.armor; m.visible = true;
  }
  private refreshTarget(world: AiWorld) {
    const o = world.fighters[this.target];
    if (!o || !o.alive || o.drop !== 'landed') { this.target = -1; return; }
    if (this.canSee(world.self, o)) this.see(o, world.time);
    else { const m = this.mem.get(o.id); if (m) m.visible = false; }
  }
  private senseEvents(world: AiWorld) {
    const me = world.self;
    for (const e of world.events) {
      if (e.t === 'damage' && e.target === me.id && e.source >= 0) {
        this.hurtAt = world.time; this.hurtBy = e.source;
      } else if (e.t === 'shot' && world.fighters[e.shooter].teamId !== me.teamId) {
        // hear shots nearby; being shot at reveals the shooter's position (tracer)
        const d = dist(e.from, me.pos);
        // A teammate hit by a tracer calls out its origin, even beyond hearing range.
        const callout = world.mode === 'squads' && e.hit !== null && world.fighters[e.hit].teamId === me.teamId;
        if (d < AI.hearRange || e.hit === me.id || callout) {
          let m = this.mem.get(e.shooter);
          if (!m) { m = { x: e.from.x, z: e.from.z, t: world.time, hp: 150, visible: false, firstSeen: world.time, reactAt: world.time + this.rng.range(AI.reactionMin, AI.reactionMax) + 0.15, roll: this.rng.next() }; this.mem.set(e.shooter, m); }
          else if (!m.visible) { m.x = e.from.x; m.z = e.from.z; m.t = world.time; }
        }
      }
    }
  }

  // ---------------------------------------------------------------- decision
  private strength(me: FighterState): number {
    let best = 0;
    for (const w of me.weapons) if (w && w.mag + me.ammo[W[w.kind].ammo] > 0) best = Math.max(best, weaponValue(w));
    return best;
  }
  /** 0..1 appetite for unprovoked fights over the match (first minute ≈ looting) */
  private heat(t: number): number { const h = Math.max(0, Math.min(1, (t + this.heatOffset - 45) / 290)); return Math.pow(h, 1.8); }
  private bestRange(me: FighterState): number {
    let r = 0; for (const w of me.weapons) if (w && w.mag + me.ammo[W[w.kind].ammo] > 0) r = Math.max(r, W[w.kind].range); return r;
  }
  private hasAmmo(me: FighterState): boolean {
    for (const w of me.weapons) if (w && w.mag + me.ammo[W[w.kind].ammo] > 0) return true;
    return false;
  }

  private think(world: AiWorld) {
    const me = world.self, t = world.time, z = world.zone, w = this.w;
    const hpTot = me.hp + me.armor;
    const str = this.strength(me);
    const ammoOk = this.hasAmmo(me);
    const early = t < 55;
    const recentlyHurt = t - this.hurtAt < 1.6;

    // --- zone pressure
    const dc = dist(me.pos, z.center), dn = dist(me.pos, z.nextCenter);
    let zoneU = 0, zonePos: Vec2 | null = null;
    const outsideNow = dc > z.radius - 1.5;
    const tLeft = z.shrinking ? z.timeToNext : z.timeToNext + (BALANCE.zone.stages[z.stage]?.shrink ?? 10);
    const needN = Math.max(0, dn - z.nextRadius * 0.7) / F.speed;
    if (outsideNow) zoneU = 1.6 + z.dps * 0.12;
    else if (dn > z.nextRadius * 0.85) zoneU = Math.min(1.5, (needN * 1.6) / Math.max(3, tLeft)) + (z.shrinking ? 0.2 : 0);
    if (zoneU > 0) {
      // enter the next circle a bit, along my bearing (keeps fighters spread on arrival)
      const ang = Math.atan2(me.pos.z - z.nextCenter.z, me.pos.x - z.nextCenter.x) + this.rng.range(-0.4, 0.4);
      const r = z.nextRadius * this.rng.range(0.25, 0.6);
      zonePos = { x: z.nextCenter.x + Math.cos(ang) * r, z: z.nextCenter.z + Math.sin(ang) * r };
      if (outsideNow && dn > z.radius) zonePos = { x: z.center.x + (z.nextCenter.x - z.center.x) * 0.5, z: z.center.z + (z.nextCenter.z - z.center.z) * 0.5 };
    }
    zoneU *= w.zone;

    // --- target selection among visible enemies
    let bestT = -1, bestTS = -Infinity;
    for (const id of this.visible) {
      const m = this.mem.get(id)!; const d = Math.hypot(m.x - me.pos.x, m.z - me.pos.z);
      let s = 1 - d / AI.viewRange;
      if (id === this.hurtBy && recentlyHurt) s += 0.6;
      if (id === this.target) s += 0.7;
      if (m.hp < 60) s += 0.3 * (w.weakBias ?? 1);
      if (s > bestTS) { bestTS = s; bestT = id; }
    }
    // whoever is shooting me takes priority (turn toward them even if unseen)
    if (recentlyHurt && this.mem.has(this.hurtBy) && world.fighters[this.hurtBy].alive) bestT = this.hurtBy;
    this.target = bestT;

    let engageU = 0, coverU = 0, retreatU = 0;
    const tm = bestT >= 0 ? this.mem.get(bestT) : undefined;
    const td = tm ? Math.hypot(tm.x - me.pos.x, tm.z - me.pos.z) : Infinity;
    if (tm && ammoOk) {
      const adv = (hpTot - tm.hp) / 150;
      engageU = (0.55 + adv * 0.5 + (str - 0.5) * 0.6 + (1 - td / AI.viewRange) * 0.35) * w.fight;
      if (tm.hp < 55) engageU *= 1 + ((w.weakBias ?? 1) - 1) * 0.5;
      // match heat: the first minute is mostly looting; unprovoked fights ramp up over time
      const heat = this.heat(t);
      const provoked = t - this.hurtAt < 4 && this.hurtBy === bestT;
      // unprovoked: each sighting gets one roll against the current heat, so fight starts spread out over the match
      if (!provoked) {
        const p = Math.min(1, (0.015 + heat * 0.9) * w.fight * (tm.hp < 60 ? (w.weakBias ?? 1) : 1));
        if (tm.roll > p) engageU = 0;
        // pick fights you can win: decent gun, not clearly behind on health, target within reach
        if (str < 0.5 && tm.hp > 60) engageU *= 0.3;
        if (adv < -0.25) engageU *= 0.4;
        // never start a fight hurt when a heal is in the bag, or out of effective range
        if (hpTot < 75 && (me.medkits > 0 || me.shields > 0)) engageU *= 0.15;
        if (hpTot < 50) engageU *= 0.3;
        if (t < this.initiateAt && this.goal.kind !== 'engage') engageU = 0; // picked a fight recently: cool down
      }
      this.unprovoked = !provoked;
      if (!provoked && early && str < 0.5 && td > 10) engageU *= 0.4;
      // only start fights I can reach with my best gun
      const reach = this.bestRange(me);
      if (!provoked && td > reach * 0.85) engageU *= 0.45;
      if (provoked) engageU += 0.2;
      // shot from out of my reach, or clearly outgunned: break line of sight instead of trading
      const outgunned = adv + (str - 0.5) * 0.5 < -0.2 && this.personality !== 'aggressive';
      const provokedBadly = provoked && (td > reach * 0.9 || outgunned);
      const reloading = me.reloadT > 0;
      const inFight = provoked || this.goal.kind === 'engage' || this.goal.kind === 'cover' || this.lastShotAt > t - 3;
      coverU = (provokedBadly ? 0.45 : 0) + (!inFight ? 0 :  ((recentlyHurt ? 0.35 : 0) + (reloading ? 0.35 : 0) + (hpTot < 70 ? 0.25 : 0) + (td > 12 ? 0.1 : -0.2))) * w.cover;
      retreatU = Math.max(0, (0.6 - hpTot / 150) * 2.2 + (adv < -0.25 ? 0.3 : 0)) * Math.max(w.retreat, 0.9) * (inFight ? 1 : 0.5);
      // losing badly: everyone (even aggressive) tries to break contact
      if (hpTot < 45 && tm.hp > hpTot + 20) retreatU += 0.6;
      if (provoked && early && str < 0.5) retreatU += 0.45 * w.retreat; // caught with a pistol early: break contact
      if (z.radius < 25) retreatU *= 0.4; // nowhere to run in the final circles
    } else if (tm && !ammoOk) {
      retreatU = 0.9 * w.retreat;
    }

    // --- chase remembered enemies
    let chaseU = 0, chasePos: Vec2 | null = null;
    if (bestT < 0 && ammoOk) {
      let bm: Mem | null = null, bs = 0;
      for (const [, m] of this.mem) {
        const age = t - m.t; if (age > 7) continue;
        const d = Math.hypot(m.x - me.pos.x, m.z - me.pos.z);
        const s = (1 - age / 7) * (1 - Math.min(1, d / 45)) * (m.hp < 60 ? 1 + ((w.weakBias ?? 1) - 1) * 0.5 : 1);
        if (s > bs) { bs = s; bm = m; }
      }
      const heatC = this.heat(t);
      if (bm) { chaseU = bs * 0.75 * w.chase * (0.2 + 0.8 * heatC) * (early && str < 0.5 ? 0.4 : 1) * (hpTot < 60 ? 0.5 : 1) * (hpTot < 80 && (me.medkits > 0 || me.shields > 0) ? 0.3 : 1); chasePos = { x: bm.x, z: bm.z }; }
    }

    // --- heal
    let healU = 0;
    const canMed = me.medkits > 0 && me.hp < F.maxHp - 15;
    const canSh = me.shields > 0 && me.armor < F.maxArmor - 12;
    if (canMed || canSh) {
      healU = (canMed ? (1 - me.hp / F.maxHp) * 1.3 : 0) + (canSh ? (1 - me.armor / F.maxArmor) * 0.6 : 0);
      if (tm && tm.visible) healU *= td < 20 ? 0.15 : 0.45;
      healU *= Math.max(w.heal, 1);
      if (me.healT > 0) healU += 0.6; // finish what we started
    }

    // --- loot
    const lt = this.bestLoot(world, me);
    let lootU = lt ? lt.score * w.loot * (early ? 1.4 : 1) : 0;
    if (!ammoOk) lootU *= 2;

    // --- explore (default)
    const exploreU = 0.25;
    // hold: camp a good spot when there is nothing to loot (keeps the field spread out)
    const HOLD: Record<Personality, number> = { aggressive: 0.08, tactical: 0.34, survivor: 0.38, opportunist: 0.3, scavenger: 0.2, balanced: 0.28 };
    let holdU = t > 30 && !lt && zoneU < 0.2 ? HOLD[this.personality] : -1;
    if (holdU > 0 && this.goal.kind === 'hold' && (this.goal.until ?? 0) < t) holdU = 0.1; // time to move on

    const cur = this.goal.kind;
    const H = 0.12; // hysteresis
    const cand: [GoalKind, number][] = [
      ['zone', zonePos ? zoneU + (cur === 'zone' ? H : 0) : -1],
      ['engage', tm ? engageU + (cur === 'engage' && (recentlyHurt || t - this.lastShotAt < 2.5) ? H : 0) : -1],
      ['cover', tm ? coverU + (cur === 'cover' ? H : 0) : -1],
      ['retreat', tm ? retreatU + (cur === 'retreat' ? H : 0) : -1],
      ['chase', chasePos ? chaseU + (cur === 'chase' ? H : 0) : -1],
      ['heal', healU > 0 ? healU + (cur === 'heal' ? H : 0) : -1],
      ['loot', lt ? lootU + (cur === 'loot' ? H : 0) : -1],
      ['explore', exploreU],
      ['hold', holdU + (cur === 'hold' && holdU > 0.15 ? H : 0)],
    ];
    // small noise so bots don't look robotic
    let pick: GoalKind = 'explore', ps = -Infinity;
    for (const [k, s] of cand) { const v = s + this.rng.range(0, 0.05); if (v > ps) { ps = v; pick = k; } }

    if (me.faction === 'survivor' && tm && this.hasAmmo(me) && pick !== 'zone') pick = 'engage';
    if (pick === 'engage' && this.unprovoked && cur !== 'engage') {
      const heat = this.heat(t);
      this.initiateAt = t + ((18 + 95 * (1 - heat)) / w.fight) * this.rng.range(0.7, 1.3);
    }
    if (Brain.trace) this.why = cand.map(([k, v]) => `${k}:${v.toFixed(2)}`).join(' ');
    const g: Goal = { kind: pick, pos: null };
    switch (pick) {
      case 'zone': g.pos = zonePos; break;
      case 'engage': g.target = bestT; g.pos = tm ? { x: tm.x, z: tm.z } : null; break;
      case 'chase': g.pos = chasePos; break;
      case 'cover': g.target = bestT; g.pos = this.findCover(me, tm!) ?? this.awayPoint(me, tm!, world, 8); break;
      case 'retreat': g.target = bestT; g.pos = tm ? (this.findCover(me, tm, 14) ?? this.awayPoint(me, tm, world, 16)) : zonePos; break;
      case 'heal': g.pos = null; break;
      case 'hold':
        if (cur === 'hold' && this.goal.pos) { g.pos = this.goal.pos; g.until = this.goal.until; }
        else { g.pos = this.holdPoint(world, me); g.until = t + this.rng.range(12, 26); }
        break;
      case 'loot': g.pos = lt!.pos; g.lootId = lt!.lootId; g.crateId = lt!.crateId; break;
      case 'explore': g.pos = this.goal.kind === 'explore' && this.goal.pos && dist(this.goal.pos, me.pos) > 3 ? this.goal.pos : this.explorePoint(world, me); break;
    }
    if (world.mode === 'squads' && bestT < 0 && (pick === 'explore' || pick === 'hold' || pick === 'loot')) {
      let x = 0, z = 0, n = 0;
      for (const ally of world.fighters) if (ally.alive && ally.drop === 'landed' && ally.teamId === me.teamId) {
        x += ally.pos.x; z += ally.pos.z; n++;
      }
      const center = { x: x / n, z: z / n };
      if (dist(me.pos, center) > 12) { g.kind = 'explore'; g.pos = center; }
    }
    // keep a stable cover/retreat spot instead of re-rolling every think
    if ((pick === 'cover' || pick === 'retreat') && cur === pick && this.goal.pos && (this.goal.until ?? 0) > t) { g.pos = this.goal.pos; g.until = this.goal.until; }
    else if (pick === 'cover' || pick === 'retreat') g.until = t + 2.5;
    this.goal = g;
  }

  /** best visible/known loot or crate; score already distance-discounted */
  private bestLoot(world: AiWorld, me: FighterState): { pos: Vec2; score: number; lootId?: number; crateId?: number } | null {
    const t = world.time;
    if (t - this.lastLootScan > 0.7) {
      this.lastLootScan = t;
      this.knownLoot.length = 0;
      for (const it of world.loot) { const dx = it.pos.x - me.pos.x, dz = it.pos.z - me.pos.z; if (dx * dx + dz * dz < 26 * 26) this.knownLoot.push(it); }
    }
    const z = world.zone;
    let best: { pos: Vec2; score: number; lootId?: number; crateId?: number } | null = null;
    const emptySlot = me.weapons.some((x) => x === null);
    let worst = Infinity;
    for (const x of me.weapons) worst = Math.min(worst, weaponValue(x));
    const ownKinds = me.weapons.filter(Boolean).map((x) => x!.kind);
    for (const it of this.knownLoot) {
      if (this.failedLoot.has(it.id)) continue;
      if (!world.loot.includes(it)) continue;
      if (dist(it.pos, z.nextCenter) > z.nextRadius + 4 && dist(it.pos, z.center) > z.radius - 4) continue;
      let v = 0;
      switch (it.kind) {
        case 'weapon': {
          const wv = weaponValue(it.weapon);
          const dup = ownKinds.includes(it.weapon!.kind) ? 0.2 : 0;
          v = emptySlot ? wv - dup : wv - worst - 0.06 - dup;
          if (it.weapon && me.ammo[W[it.weapon.kind].ammo] + it.weapon.mag === 0) v -= 0.1;
          v *= 1.5;
          break;
        }
        case 'ammo': {
          const k = it.ammoKind!; const uses = me.weapons.some((x) => x && W[x.kind].ammo === k);
          if (!uses || me.ammo[k] >= INV.maxAmmo[k]) break;
          v = 0.5 * (1 - me.ammo[k] / INV.maxAmmo[k]) + (me.ammo[k] < 20 ? 0.3 : 0);
          break;
        }
        case 'armor': v = me.armor < F.maxArmor - 5 ? 0.6 * (1 - me.armor / F.maxArmor) + 0.15 : 0; break;
        case 'medkit': v = me.medkits < INV.maxMedkits ? 0.32 + (me.hp < 70 ? 0.25 : 0) - me.medkits * 0.06 : 0; break;
        case 'shield': v = me.shields < INV.maxShields ? 0.28 - me.shields * 0.05 : 0; break;
      }
      if (v <= 0.02) continue;
      const d = dist(it.pos, me.pos);
      let contested = false;
      for (const id of this.visible) { const m = this.mem.get(id); if (m && (Math.hypot(m.x - it.pos.x, m.z - it.pos.z) < d - 1 || Math.hypot(m.x - it.pos.x, m.z - it.pos.z) < 6)) { contested = true; break; } }
      if (contested) v *= 0.25;
      const s = v / (1 + d / 14);
      if (!best || s > best.score) best = { pos: it.pos, score: s, lootId: it.id };
    }
    // unopened crates (map knowledge)
    for (const c of MAP.crates) {
      if (world.openedCrates.has(c.id) || this.visited.has(-1 - c.id)) continue;
      const d = dist(c.pos, me.pos); if (d > 45) continue;
      if (dist(c.pos, z.nextCenter) > z.nextRadius) continue;
      const s = (0.5 + (this.personality === 'scavenger' ? 0.15 : 0)) / (1 + d / 14);
      if (!best || s > best.score) best = { pos: c.pos, score: s, crateId: c.id };
    }
    return best;
  }

  private explorePoint(world: AiWorld, me: FighterState): Vec2 {
    const z = world.zone;
    // anything within ~22 m has been "looked at" already (we can see loot there)
    for (let i = 0; i < POI.length; i++) if (!this.visited.has(i) && dist(POI[i], me.pos) < 22) this.visited.add(i);
    let best: Vec2 | null = null, bs = -Infinity, bi = -1;
    for (let i = 0; i < POI.length; i++) {
      if (this.visited.has(i)) continue;
      const p = POI[i];
      if (dist(p, z.nextCenter) > z.nextRadius * 0.92) continue;
      const d = dist(p, me.pos);
      if (d > 110) continue;
      let crowd = 0;
      for (const [, m] of this.mem) if (world.time - m.t < 8 && Math.hypot(m.x - p.x, m.z - p.z) < 20) crowd++;
      const s = -d + this.rng.range(0, 35) - crowd * 35;
      if (s > bs) { bs = s; best = p; bi = i; }
    }
    if (best) { this.visited.add(bi); return best; }
    // nothing left to check: drift to a random spot inside the next circle, away from known enemies
    const a = this.rng.next() * Math.PI * 2, r = this.rng.next() * z.nextRadius * 0.7;
    return { x: z.nextCenter.x + Math.cos(a) * r, z: z.nextCenter.z + Math.sin(a) * r };
  }

  private holdPoint(world: AiWorld, me: FighterState): Vec2 {
    const z = world.zone;
    let best: Vec2 | null = null, bd = Infinity;
    for (const b of MAP.buildings) {
      if (!b.accessible) continue;
      const p = { x: b.x, z: b.z };
      const d = dist(p, me.pos);
      if (d > 40 || dist(p, z.nextCenter) > z.nextRadius * 0.9) continue;
      let crowd = false;
      for (const [, m] of this.mem) if (world.time - m.t < 10 && Math.hypot(m.x - p.x, m.z - p.z) < 14) crowd = true;
      if (crowd) continue;
      if (d < bd) { bd = d; best = p; }
    }
    if (best) {
      for (let k = 0; k < 6; k++) {
        const q = getNav().nearestPoint(best.x + this.rng.range(-2, 2), best.z + this.rng.range(-2, 2), 4);
        if (q && DOORS.every((d) => Math.hypot(d.x - q.x, d.z - q.z) > 2.6)) return q;
      }
      return best;
    }
    return { x: me.pos.x, z: me.pos.z };
  }

  private findCover(me: FighterState, tm: Mem, maxR = 9): Vec2 | null {
    const nav = getNav();
    let best: Vec2 | null = null, bd = Infinity;
    const base = Math.atan2(me.pos.z - tm.z, me.pos.x - tm.x);
    for (let k = 0; k < 10; k++) {
      const a = base + ((k - 4.5) / 4.5) * 2.2;
      for (let r = 3; r <= maxR; r += 3) {
        const x = me.pos.x + Math.cos(a) * r, z = me.pos.z + Math.sin(a) * r;
        if (!nav.walkableAt(x, z)) continue;
        if (segmentBlocked(x, z, tm.x, tm.z) < 0) continue;
        const d = r + (Math.hypot(x - tm.x, z - tm.z) < 6 ? 10 : 0);
        if (d < bd) { bd = d; best = { x, z }; }
        break;
      }
    }
    return best;
  }
  private awayPoint(me: FighterState, tm: Mem, world: AiWorld, len: number): Vec2 {
    const z = world.zone;
    let ax = me.pos.x - tm.x, az = me.pos.z - tm.z; const l = Math.hypot(ax, az) || 1; ax /= l; az /= l;
    // bias toward the safe zone
    let zx = z.nextCenter.x - me.pos.x, zz = z.nextCenter.z - me.pos.z; const zl = Math.hypot(zx, zz) || 1; zx /= zl; zz /= zl;
    const bx = ax + zx * 0.6, bz = az + zz * 0.6, bl = Math.hypot(bx, bz) || 1;
    const p = { x: me.pos.x + (bx / bl) * len, z: me.pos.z + (bz / bl) * len };
    return getNav().nearestPoint(p.x, p.z, 6) ?? p;
  }

  // ---------------------------------------------------------------- execution
  private act(world: AiWorld, dt: number): FighterInput {
    const me = world.self, t = world.time, nav = getNav();
    const inp: FighterInput = { jump: false, seq: ++this.seq, moveX: 0, moveZ: 0, aim: this.aimCur, fire: false, reload: false, dodge: false, interact: false, heal: false, shield: false, switchSlot: -1 };
    const g = this.goal; this.settledHold = false;
    const tm = this.target >= 0 ? this.mem.get(this.target) : undefined;
    const tf = this.target >= 0 ? world.fighters[this.target] : undefined;
    const tVisible = !!(tm && tm.visible && tf && tf.alive && t - tm.t < 0.4);
    const td = tm ? Math.hypot(tm.x - me.pos.x, tm.z - me.pos.z) : Infinity;
    const active = me.weapons[me.activeSlot];

    // ---- movement
    let mx = 0, mz = 0, wantMove = false, destD = 0, dest: Vec2 | null = null;
    const goTo = (p: Vec2, arrive = 0.8) => {
      const d = dist(me.pos, p); destD = d; dest = p; if (d < arrive) return;
      const dir = this.follow(me, p, world.paths);
      if (dir) { mx = dir.x; mz = dir.z; wantMove = true; }
    };
    switch (g.kind) {
      case 'zone': case 'chase': case 'explore':
        if (g.pos) goTo(g.pos, g.kind === 'chase' ? 3 : 1.2);
        if (g.kind === 'chase' && g.pos && dist(me.pos, g.pos) < 3.5) this.mem.forEach((m) => { if (Math.hypot(m.x - g.pos!.x, m.z - g.pos!.z) < 4) m.t -= 10; });
        if (g.kind === 'explore' && g.pos && dist(me.pos, g.pos) < 1.5) g.pos = this.explorePoint(world, me);
        break;
      case 'loot': {
        if (!g.pos) break;
        const d = dist(me.pos, g.pos);
        if (g.crateId !== undefined) {
          if (world.openedCrates.has(g.crateId)) { this.visited.add(-1 - g.crateId); this.thinkT = 0; break; }
          if (d < 1.7) inp.interact = true; else goTo(g.pos, 1.2);
          if (this.stuckN >= 3) { this.visited.add(-1 - g.crateId); this.stuckN = 0; }
        } else {
          const it = world.loot.find((l) => l.id === g.lootId);
          if (!it) { this.thinkT = Math.min(this.thinkT, 0.05); break; }
          if (it.kind === 'weapon') {
            // only press interact when *this* item is the closest weapon in reach (the server picks the nearest)
            let nearestOther = Infinity;
            for (const l of world.loot) if (l.kind === 'weapon' && l.id !== it.id) nearestOther = Math.min(nearestOther, dist(l.pos, me.pos));
            if (d < F.pickupRadius * 0.75 && d < nearestOther) {
              const empty = me.weapons.findIndex((x) => x === null);
              if (empty < 0) {
                let ws = 0, wv = Infinity; me.weapons.forEach((x, i) => { const v = weaponValue(x); if (v < wv) { wv = v; ws = i; } });
                if (me.activeSlot !== ws) inp.switchSlot = ws; else inp.interact = true;
              } else inp.interact = true;
              this.wantSwapFor = it.id;
            } else goTo(it.pos, 0.3);
          } else goTo(it.pos, 0.2);
          if (this.stuckN >= 3) { this.failedLoot.add(g.lootId!); this.stuckN = 0; this.thinkT = 0; }
        }
        break;
      }
      case 'engage': {
        if (!tm) break;
        const kind = active ? active.kind : 'pistol';
        const pref = PREF_RANGE[kind] * (this.personality === 'aggressive' ? 0.9 : this.personality === 'tactical' ? 1.15 : 1);
        const tp = { x: tm.x, z: tm.z };
        const opening = t - this.hurtAt > 4 && t - this.lastShotAt > 3;
        if (!tVisible || td > pref + 4 || (opening && active && td > W[active.kind].falloffStart * 1.1)) goTo(tp, 2);
        else {
          // strafe around preferred range
          this.strafeT -= dt;
          if (this.strafeT <= 0) { this.strafe = this.rng.next() < 0.5 ? -1 : 1; this.strafeT = this.rng.range(0.7, 1.8); }
          let ux = (tm.x - me.pos.x) / (td || 1), uz = (tm.z - me.pos.z) / (td || 1);
          const radial = td < pref - 3 ? -0.7 : td > pref + 1 ? 0.4 : 0;
          let sx = -uz * this.strafe + ux * radial, sz = ux * this.strafe + uz * radial;
          if (!nav.walkableAt(me.pos.x + sx * 1.6, me.pos.z + sz * 1.6)) { this.strafe *= -1; sx = -uz * this.strafe + ux * radial; sz = ux * this.strafe + uz * radial; }
          if (nav.walkableAt(me.pos.x + sx * 1.2, me.pos.z + sz * 1.2)) { const l = Math.hypot(sx, sz) || 1; mx = sx / l; mz = sz / l; }
          ux = 0; uz = 0;
        }
        break;
      }
      case 'cover': case 'retreat':
        if (g.pos) goTo(g.pos, 0.8);
        if (g.kind === 'retreat' && tVisible && (mx || mz)) {
          // zig-zag while breaking contact
          const zz = Math.sin(t * 5 + this.id) * 0.7; const px = -mz, pz = mx;
          const nx = mx + px * zz, nz = mz + pz * zz;
          if (nav.walkableAt(me.pos.x + nx, me.pos.z + nz)) { const l = Math.hypot(nx, nz) || 1; mx = nx / l; mz = nz / l; }
        }
        if (g.kind === 'cover' && g.pos && dist(me.pos, g.pos) < 1.2 && !tVisible) {
          // safe behind cover: reload / heal
          if (active && active.mag < W[active.kind].magSize * 0.6) inp.reload = true;
        }
        break;
      case 'heal': break;
      case 'hold':
        // Hysteresis around the 1.5 m "at my hold spot" radius: once there, stay settled until pushed/drifted
        // clearly away (> 2.4 m). Otherwise personal-space drift nudges the bot just past 1.5 m, it walks back
        // inside, gets nudged out again... every tick (visible jitter).
        if (g.pos) {
          const hd = dist(me.pos, g.pos);
          if (this.holdSettled) { if (hd > 2.4) this.holdSettled = false; }
          else if (hd <= 1.5) this.holdSettled = true;
          if (!this.holdSettled) goTo(g.pos, 1.0);
          else { this.settledHold = true; if (!tm) this.aimCur += dt * 0.6 * (this.id % 2 ? 1 : -1); }
        }
        break;
    }

    // ---- healing (any time it's safe-ish)
    const safe = !tVisible || td > 24;
    if (me.healT <= 0 && safe && (g.kind === 'heal' || g.kind === 'cover' || !tVisible)) {
      if (me.medkits > 0 && me.hp < (g.kind === 'heal' ? F.maxHp - 15 : 55)) inp.heal = true;
      else if (me.shields > 0 && me.armor < (g.kind === 'heal' ? F.maxArmor - 12 : 20)) inp.shield = true;
    }
    if (g.kind === 'heal' && !inp.heal && !inp.shield && me.healT <= 0) this.thinkT = Math.min(this.thinkT, 0.05);

    // ---- doorway etiquette: if someone is already in/at the door I'm heading through, wait a moment
    let holdingDoor = false;
    if (wantMove && g.kind !== 'retreat' && g.kind !== 'engage' && !(t - this.hurtAt < 2)) {
      let yieldNow = false;
      for (const d of DOORS) {
        const dm = Math.hypot(d.x - me.pos.x, d.z - me.pos.z);
        // Hysteresis: once waiting at a door, keep considering it until a bit farther out (3.8 m). Without it a
        // waiting bot that drifts a few cm past 3.2 m stops waiting, walks back in, waits again... every tick.
        if (dm > (this.yieldT > 0 ? 3.8 : 3.2) || dm < 0.6) continue;
        // am I moving toward this door?
        if ((d.x - me.pos.x) * mx + (d.z - me.pos.z) * mz < 0) continue;
        for (const o of world.fighters) {
          if (o.id === me.id || !o.alive || o.drop !== 'landed') continue;
          const od = Math.hypot(d.x - o.pos.x, d.z - o.pos.z);
          if (od < 1.4 && od < dm - 0.2) { yieldNow = true; break; }
        }
        if (yieldNow) break;
      }
      if (yieldNow && this.yieldT < 1.5) { this.yieldT += dt; mx = 0; mz = 0; wantMove = false; holdingDoor = true; this.stuckT = t; }
      else if (!yieldNow) this.yieldT = Math.max(0, this.yieldT - dt * 2);
    }
    // ---- stuck detection & recovery
    if (this.sideT > 0) { this.sideT -= dt; mx = this.sideX; mz = this.sideZ; wantMove = true; }
    const dd = dest as Vec2 | null;
    const sameDest = !!dd && !!this.stuckDest && Math.hypot(dd.x - this.stuckDest.x, dd.z - this.stuckDest.z) < 2;
    if (!sameDest && this.sideT <= 0) { this.stuckX = me.pos.x; this.stuckZ = me.pos.z; this.stuckT = t; this.stuckDest = dd ? { x: dd.x, z: dd.z } : null; this.stuckD = destD; }
    else if (t - this.stuckT > 1.0) {
      // no progress toward the same destination for a second (legit turn-arounds don't count)
      const moved = Math.max(Math.hypot(me.pos.x - this.stuckX, me.pos.z - this.stuckZ) * 0.5, this.stuckD - destD);
      if (wantMove && moved < 0.9 && me.healT <= 0 && destD < 4 && this.sideT <= 0) {
        // blocked right next to the destination (usually another fighter on the spot): call it arrived
        if (g.kind === 'hold' || g.kind === 'cover') g.pos = { x: me.pos.x, z: me.pos.z };
        else if (g.kind === 'explore') g.pos = this.explorePoint(world, me);
      } else if (wantMove && moved < 0.9 && me.healT <= 0) {
        this.stuckN++; this.stuckRecoveries++;
        if (Brain.onStuck) Brain.onStuck(this, me, `goal=${g.kind} dest=${g.pos ? g.pos.x.toFixed(1) + ',' + g.pos.z.toFixed(1) : '-'} destD=${destD.toFixed(1)} moved=${moved.toFixed(2)} path=${this.path ? this.pathI + '/' + this.path.length + ' wp=' + this.path[this.pathI]?.x + ',' + this.path[this.pathI]?.z : 'null'} mv=${mx.toFixed(2)},${mz.toFixed(2)} side=${this.sideT.toFixed(2)} heal=${me.healT.toFixed(1)} vel=${Math.hypot(me.vel.x, me.vel.z).toFixed(1)}`);
        this.path = null; this.pathDest = null; // repath
        if (this.stuckN >= 2) {
          const a = this.rng.next() * Math.PI * 2; this.sideX = Math.cos(a); this.sideZ = Math.sin(a); this.sideT = 0.6;
        }
      } else if (moved > 2) this.stuckN = 0;
      this.stuckX = me.pos.x; this.stuckZ = me.pos.z; this.stuckT = t; this.stuckD = destD;
    }

    // ---- early-game personal space: drift away from nearby enemies we're not fighting
    // (not while deliberately waiting at a doorway: the push would shove the waiting bot back out of range)
    if (!holdingDoor && !this.settledHold && g.kind !== 'engage' && g.kind !== 'chase' && !(t - this.hurtAt < 3) && (t < 60 || this.personality !== 'aggressive')) {
      let ax = 0, az = 0;
      for (const id of this.visible) {
        const m = this.mem.get(id); if (!m) continue;
        const dx = me.pos.x - m.x, dz = me.pos.z - m.z, d = Math.hypot(dx, dz);
        if (d < 9 && d > 0.01) { ax += (dx / d) * (9 - d) / 9; az += (dz / d) * (9 - d) / 9; }
      }
      if (ax || az) {
        if (wantMove) {
          // travelling: steer around them instead of backing off (backing off would stall the trip)
          const along = ax * mx + az * mz;
          if (along < 0) { ax -= along * mx; az -= along * mz; }
          mx += ax * 0.9; mz += az * 0.9;
        } else { mx += ax * 1.2; mz += az * 1.2; }
        const l = Math.hypot(mx, mz) || 1; mx /= l; mz /= l;
      }
    }
    // ---- local avoidance (fighters within 1.6 m)
    if (mx !== 0 || mz !== 0) {
      let ax = 0, az = 0;
      for (const o of world.fighters) {
        if (o.id === me.id || !o.alive || o.drop !== 'landed') continue;
        const dx = me.pos.x - o.pos.x, dz = me.pos.z - o.pos.z, d2 = dx * dx + dz * dz;
        if (d2 > 2.6 || d2 < 1e-6) continue;
        const d = Math.sqrt(d2); ax += (dx / d) * (1.6 - d); az += (dz / d) * (1.6 - d);
      }
      if (ax || az) { mx += ax * 0.8; mz += az * 0.8; const l = Math.hypot(mx, mz) || 1; mx /= l; mz /= l; }
    }
    inp.moveX = mx; inp.moveZ = mz;

    // ---- combat: weapon choice, aim, fire, reload
    const canFire = tVisible && t >= tm!.reactAt && me.healT <= 0;
    const hostile = g.kind === 'engage' || g.kind === 'chase' || (t - this.hurtAt < 3 && this.target === this.hurtBy) || (td < 3 && t > 90);
    if (tm && hostile && (tVisible || t - this.hurtAt < 1.2 || g.kind === 'engage')) {
      // choose weapon for the range
      if (tVisible && me.fireCooldown <= 0.05) {
        let bs = -1, bslot = me.activeSlot;
        me.weapons.forEach((x, i) => {
          if (!x) return;
          const ammo = x.mag + me.ammo[W[x.kind].ammo]; if (ammo <= 0) return;
          let s = suit(x.kind, td) * (1 + RARITIES.indexOf(x.rarity) * 0.05) + (i === me.activeSlot ? 0.15 : 0);
          if (x.mag === 0) s *= 0.55; // empty: prefer the other gun over reloading mid-fight
          if (s > bs) { bs = s; bslot = i; }
        });
        if (bslot !== me.activeSlot && inp.switchSlot < 0) inp.switchSlot = bslot;
      }
      // aim with tracking lag + error
      const desired = Math.atan2(tm.z - me.pos.z, tm.x - me.pos.x);
      const k = 1 - Math.exp(-dt / AI.aimTrackLag);
      this.aimCur += angDiff(desired, this.aimCur) * k;
      this.aimErrT -= dt;
      if (this.aimErrT <= 0) {
        this.aimErrT = this.rng.range(0.25, 0.55);
        const tMoving = tf ? Math.hypot(tf.vel.x, tf.vel.z) > 1 : false;
        const sMoving = Math.hypot(mx, mz) > 0.2;
        this.aimErrTarget = (this.rng.next() + this.rng.next() + this.rng.next() - 1.5) * 2 * AI.aimErrorBase * (tMoving ? 1.25 : 1) * (sMoving ? 1.15 : 1);
      }
      // drift toward the new error instead of snapping (no visible twitch, same accuracy statistics)
      this.aimErr += (this.aimErrTarget - this.aimErr) * (1 - Math.exp(-dt / 0.12));
      inp.aim = this.aimCur + this.aimErr;
      const wnow = me.weapons[me.activeSlot];
      if (canFire && wnow && inp.switchSlot < 0) {
        const def = W[wnow.kind];
        const fireRange = Math.min(def.range * 0.95, def.falloffStart + (def.range - def.falloffStart) * 0.5);
        // opening shot on an unaware target: close in first so the first volley counts
        const opening = t - this.hurtAt > 4 && t - this.lastShotAt > 3;
        const inRange = td < (opening ? fireRange * 0.7 : fireRange);
        const onTarget = Math.abs(angDiff(desired, this.aimCur)) < Math.max(0.07, Math.atan2(1.1, td));
        if (inRange && onTarget) { inp.fire = true; this.lastShotAt = t; }
        if (wnow.mag === 0 && me.reloadT <= 0) inp.reload = true;
      }
      // dodge when being hit hard
      if (t - this.hurtAt < 0.1 && me.dodgeCooldown <= 0 && this.rng.next() < 0.25 + (1 - me.hp / 100) * 0.3) {
        const a = desired + (this.rng.next() < 0.5 ? Math.PI / 2 : -Math.PI / 2);
        const dx = Math.cos(a), dz = Math.sin(a);
        if (nav.walkableAt(me.pos.x + dx * 3, me.pos.z + dz * 3)) { inp.dodge = true; inp.moveX = dx; inp.moveZ = dz; }
      }
    } else {
      // look where we're going
      if (mx || mz) { const a = Math.atan2(mz, mx); this.aimCur += angDiff(a, this.aimCur) * 0.25; }
      inp.aim = this.aimCur;
      // tactical reload when nothing is around
      const wn = me.weapons[me.activeSlot];
      if (wn && me.reloadT <= 0 && wn.mag < W[wn.kind].magSize * 0.5 && me.ammo[W[wn.kind].ammo] > 0) inp.reload = true;
      // carry the best gun out of combat
      if (me.fireCooldown <= 0 && inp.switchSlot < 0 && !inp.interact) {
        let bv = -1, bslot = me.activeSlot;
        me.weapons.forEach((x, i) => { if (x && x.mag + me.ammo[W[x.kind].ammo] > 0) { const v = weaponValue(x) + (i === me.activeSlot ? 0.05 : 0); if (v > bv) { bv = v; bslot = i; } } });
        if (bslot !== me.activeSlot && g.kind !== 'loot') inp.switchSlot = bslot;
      }
    }
    return inp;
  }

  /** path following toward p: returns unit move vector or null */
  private follow(me: FighterState, p: Vec2, paths: AiWorld['paths']): Vec2 | null {
    const nav = getNav();
    this.pathAge += 1;
    // A cached path can end short of the current destination: e.g. the bot reached a loot item and the
    // goal switched to another item < 2.5 m away, so pathDest barely moved and the old path (ending on the
    // spot where the bot now stands) was kept. Following that stale end point makes the bot stand still,
    // get nudged away by avoidance, walk back, and repeat every tick — visible as rapid jitter/rubber-banding.
    // If we are at the end of the path but still meaningfully away from the destination, repath.
    const staleEnd = !!this.path && this.path.length > 0 && this.pathI >= this.path.length - 1
      && dist(me.pos, this.path[this.path.length - 1]) < 0.7 && dist(this.path[this.path.length - 1], p) > 0.45 && dist(me.pos, p) > 0.45;
    const need = !this.path || !this.pathDest || dist(this.pathDest, p) > 2.5 || this.pathAge > 200 || staleEnd;
    if (need && !paths.hasBudget) {
      // over this tick's pathfinding budget: keep the old path, or head straight there if the way is clear
      if (!this.path) { if (!nav.lineWalkable(me.pos.x, me.pos.z, p.x, p.z)) return null; const dx = p.x - me.pos.x, dz = p.z - me.pos.z, l = Math.hypot(dx, dz) || 1; return { x: dx / l, z: dz / l }; }
    } else if (need) {
      this.path = nav.findPath(me.pos.x, me.pos.z, p.x, p.z, paths);
      this.pathI = 0; this.pathDest = { x: p.x, z: p.z }; this.pathAge = 0;
      if (!this.path) {
        // unreachable: give up on this goal at next think
        this.thinkT = Math.min(this.thinkT, 0.05);
        if (this.goal.kind === 'loot' && this.goal.lootId !== undefined) this.failedLoot.add(this.goal.lootId);
        if (this.goal.kind === 'loot' && this.goal.crateId !== undefined) this.visited.add(-1 - this.goal.crateId);
        if (this.goal.kind === 'explore') this.goal.pos = null;
        return null;
      }
    }
    if (!this.path) return null;
    while (this.pathI < this.path.length - 1 && dist(me.pos, this.path[this.pathI]) < 0.7) this.pathI++;
    const wp = this.path[this.pathI];
    const dx = wp.x - me.pos.x, dz = wp.z - me.pos.z, l = Math.hypot(dx, dz);
    if (l < 0.05) return null;
    return { x: dx / l, z: dz / l };
  }

  /** debug info for tests / broadcast overlays */
  debug() { return { goal: this.goal.kind, target: this.target }; }
}
