import { createFlight, advanceFlight, descend, planDrop } from './drop';
import { resolveMap, type MapId } from '../shared/theme';
import { HORDE_TINT, type GameMode } from '../shared/types';
import { resolveMode } from '../shared/features';
// Authoritative fixed-step simulation of ONE match (flight and battle). Pure TS, no DOM — runs in Node or a Worker.
// Lifecycle (lobby/prep/results...) lives in match.ts.
import { BALANCE } from '../shared/balance';
import { MAP, segmentBlocked, insideBuilding, surfaceY } from '../shared/map';
import { Rng } from '../shared/rng';
import type {
  AmmoKind, Cosmetics, ControlMode, FighterInput, FighterState, GameEvent, LootItem, MatchPhase,
  MatchResult, MatchSnapshot, OwnerKind, Personality, Vec2, WeaponInstance, ZoneState,
} from '../shared/types';
import { SIM } from './config';
import { moveDisc, rayCircle } from './geom';
import { LootFactory, generateFloorLoot, crateLoot } from './loot';
import { Zone } from './zone';
import { Brain } from './ai/brain';
import { PathContext } from './nav';
import type { AiWorld, HeardShot } from './ai/world';
import { sanitizeName } from './names';

const A = BALANCE.apocalypse;
const F = BALANCE.fighter;
const W = BALANCE.weapons;
const RAR = BALANCE.rarity;
const DT = 1 / BALANCE.tickRate;
const AMMO_KINDS: AmmoKind[] = ['light', 'shells', 'medium'];

export interface RosterEntry {
  name: string;
  owner: OwnerKind;
  control: ControlMode;
  personality: Personality;
  cosmetics: Cosmetics;
  clientId?: string;
}

/**
 * Extra per-fighter field (not in the frozen FighterState type yet): loot id of the weapon that
 * `interact` would pick up right now (nearest weapon within pickupRadius), else null. If the fighter
 * has no empty weapon slot, interacting swaps it with the ACTIVE weapon — the UI should confirm.
 * Read as `(f as SimFighterState).swapCandidate` from snapshot fighters.
 */
export type SimFighterState = FighterState & { swapCandidate: number | null };

export const EMPTY_INPUT: FighterInput = { seq: 0, moveX: 0, moveZ: 0, aim: 0, fire: false, jump: false, reload: false, dodge: false, interact: false, heal: false, shield: false, switchSlot: -1 };

interface Runtime {
  plan: ReturnType<typeof planDrop>;
  pending: FighterInput | null;
  hold: FighterInput; // continuous part of the last manual input (move/aim/fire)
  lastSeq: number;
  lastInputAt: number;
  disconnectedAt?: number;
  autoTakeover: boolean;
  controlCd: number;
  interactCd: number;
  emptyCd: number;
  lastFireAt: number;
  dropId: number; dropAt: number; infectAt: number;
  dodgeX: number; dodgeZ: number;
  brain: Brain;
  clientId?: string;
}

export interface SimStats {
  ticks: number;
  tickMsTotal: number;
  tickMsMax: number;
  aiMs: number;
  zoneElims: number;
  elims: number;
  endedBy: 'last-alive' | 'hard-limit' | null;
}

function finite(v: unknown, d = 0): number { return typeof v === 'number' && Number.isFinite(v) ? v : d; }

export class Simulation {
  map: MapId;
  readonly flight: ReturnType<typeof createFlight>;
  // Combat timers run during flight. Zone and match limits use battle time.
  private get clock() { return this.flight.elapsed + this.time; }
  readonly mode: GameMode;
  winnerTeam: number | null = null;
  readonly seed: number;
  readonly matchNumber: number;
  readonly fighters: FighterState[] = [];
  loot: LootItem[] = [];
  lootVersion = 1;
  readonly openedCrates: number[] = [];
  readonly zone: Zone;
  time = 0;
  ended = false;
  winner: number | null = null;
  readonly stats: SimStats = { ticks: 0, tickMsTotal: 0, tickMsMax: 0, aiMs: 0, zoneElims: 0, elims: 0, endedBy: null };
  /** per-tick tick durations (ms) for percentile reporting; optional */
  tickSamples: number[] | null = null;
  /** events produced during the last step() */
  events: GameEvent[] = [];
  private rt: Runtime[] = [];
  private rng: Rng;
  private fac: LootFactory;
  private shots: HeardShot[] = [];
  private world: AiWorld;
  private crateOpen = new Set<number>();
  private deathCause = new Map<number, number>();

  constructor(opts: { map?: MapId; mode?: GameMode; seed: number; matchNumber: number; roster: RosterEntry[] }) {
    this.map = resolveMap(opts.map);
    this.flight = createFlight(opts.seed);
    this.mode = resolveMode(opts.mode);
    this.seed = opts.seed >>> 0;
    this.matchNumber = opts.matchNumber;
    this.rng = new Rng(this.seed ^ 0x9e3779b9);
    const lootRng = new Rng(this.seed ^ 0x51ed270b);
    this.fac = new LootFactory(lootRng);
    this.loot = generateFloorLoot(lootRng, this.fac);
    this.zone = new Zone(new Rng(this.seed ^ 0x2545f491), this.mode === 'apocalypse' ? A.firstWait : undefined);
    // A caller can also supply an unsorted roster directly, outside MatchController.
    const roster = this.mode === 'solo' ? opts.roster : [...opts.roster].sort((a, b) => Number(b.owner === 'human') - Number(a.owner === 'human'));
    roster.forEach((r, id) => {
      const squad = Math.floor(id / 4);
      const apocalypse = this.mode === 'apocalypse';
      const teamId = this.mode === 'squads' ? squad : apocalypse ? Number(id >= A.survivors) : id;
      const sp = this.flight.start;
      const plan = this.mode === 'squads' && id % 4 ? this.rt[id - id % 4].plan : planDrop(this.flight, this.seed, this.mode === 'squads' ? squad : id);
      const sw = BALANCE.loot.startWeapon;
      const weapons: (WeaponInstance | null)[] = new Array(BALANCE.inventory.weaponSlots).fill(null);
      weapons[0] = { kind: sw.kind, rarity: sw.rarity, mag: W[sw.kind].magSize };
      const face = Math.atan2(-sp.z, -sp.x);
      this.fighters.push({
        drop: 'ship', y: BALANCE.drop.altitude, vy: 0,
        teamId, role: 'fighter', faction: apocalypse ? 'survivor' : null,
        id, name: r.owner === 'human' ? sanitizeName(r.name) : r.name, owner: r.owner, control: r.control,
        personality: r.personality, cosmetics: { ...r.cosmetics },
        pos: { x: sp.x, z: sp.z }, vel: { x: 0, z: 0 }, facing: face, aim: face,
        hp: F.maxHp, armor: 0, alive: true, weapons, activeSlot: 0,
        ammo: { ...BALANCE.loot.startAmmo }, medkits: 0, shields: 0,
        kills: 0, damageDealt: 0, placement: 0, eliminatedAt: -1,
        reloadT: 0, fireCooldown: 0, dodgeT: 0, dodgeCooldown: 0, healT: 0, healKind: null,
        spawnProtectT: 0, hitFlashT: 0, anim: 'idle', inBuilding: insideBuilding(sp.x, sp.z),
        swapCandidate: null,
      } as SimFighterState);
      if (apocalypse && teamId === 1) this.infect(this.fighters[id]);
      this.rt.push({
        plan, pending: null, hold: { ...EMPTY_INPUT, aim: face }, lastSeq: 0, lastInputAt: 0, autoTakeover: false,
        controlCd: 0, interactCd: 0, emptyCd: 0, lastFireAt: -10, dropId: -1, dropAt: -10, infectAt: Infinity, dodgeX: 0, dodgeZ: 0,
        brain: new Brain(id, r.personality, (this.seed * 31 + id * 7919) >>> 0), clientId: r.clientId,
      });
    });
    this.world = { mode: this.mode, time: 0, self: this.fighters[0], fighters: this.fighters, loot: this.loot, openedCrates: this.crateOpen, zone: this.zone.state, shots: this.shots, events: [], paths: new PathContext() };
  }

  private infect(f: FighterState) {
    f.role = f.faction = 'horde';
    f.teamId = 1;
    f.alive = true;
    f.hp = A.hordeHp;
    f.armor = f.fireCooldown = f.dodgeT = f.placement = 0;
    f.eliminatedAt = -1;
    f.weapons.fill(null);
    f.ammo = { light: 0, shells: 0, medium: 0 };
    f.cosmetics = { character: f.id % 2 ? 'ranger' : 'rogue', tint: HORDE_TINT, backpack: 0 };
    if (f.owner === 'filler') f.name = (f.id % 2 ? 'Cursed Elf ' : 'Gingerbread ') + (f.id + 1);
  }

  get aliveCount(): number { let n = 0; for (const f of this.fighters) if (f.alive) n++; return n; }
  fighterByClient(clientId: string): FighterState | null {
    const i = this.rt.findIndex((r) => r.clientId === clientId); return i < 0 ? null : this.fighters[i];
  }
  brainOf(id: number): Brain { return this.rt[id].brain; }
  stuckRecoveries(): number { let n = 0; for (const r of this.rt) n += r.brain.stuckRecoveries; return n; }

  // ------------------------------------------------------------------ client-facing (validated)
  /** Queue one input from a manual controller. Invalid / stale / AI-controlled inputs are ignored. */
  submitInput(fighterId: number, input: FighterInput): boolean {
    const f = this.fighters[fighterId]; const r = this.rt[fighterId];
    if (!f || !r || !input || typeof input !== 'object') return false;
    const seq = finite(input.seq, -1);
    if (seq <= r.lastSeq) return false; // replay / out-of-order protection
    r.lastSeq = seq;
    r.lastInputAt = this.time;
    if (r.autoTakeover && f.control === 'ai') { f.control = 'manual'; r.autoTakeover = false; r.brain.reset(); } // reconnect reclaims
    if (!f.alive || f.control !== 'manual') return false;
    let mx = finite(input.moveX), mz = finite(input.moveZ);
    const m = Math.hypot(mx, mz); if (m > 1) { mx /= m; mz /= m; }
    const slot = Number.isInteger(input.switchSlot) && input.switchSlot >= 0 && input.switchSlot < BALANCE.inventory.weaponSlots ? input.switchSlot : -1;
    const clean: FighterInput = {
      seq, moveX: mx, moveZ: mz, aim: Number.isFinite(input.aim) ? input.aim : f.aim, fire: !!input.fire,
      jump: !!input.jump, reload: !!input.reload, dodge: !!input.dodge, interact: !!input.interact, heal: !!input.heal, shield: !!input.shield, switchSlot: slot,
    };
    const p = r.pending;
    if (p) { // merge: latest continuous state, OR one-shot flags so none are lost within a tick
      clean.jump ||= p.jump; clean.reload ||= p.reload; clean.dodge ||= p.dodge; clean.interact ||= p.interact; clean.heal ||= p.heal; clean.shield ||= p.shield;
      if (clean.switchSlot < 0) clean.switchSlot = p.switchSlot;
    }
    r.pending = clean;
    return true;
  }

  /** Switch control mode. Rate limited unless forced (server-side takeover). No state is reset. */
  setControl(fighterId: number, mode: ControlMode, force = false): boolean {
    const f = this.fighters[fighterId]; const r = this.rt[fighterId];
    if (!f || !r || (mode !== 'manual' && mode !== 'ai')) return false;
    if (f.control === mode) { r.autoTakeover = false; return true; }
    if (!force && r.controlCd > 0) return false;
    if (mode === 'manual' && f.owner !== 'human') return false;
    f.control = mode; r.autoTakeover = false; r.controlCd = force ? 0 : SIM.controlSwitchCooldown;
    r.pending = null; r.hold = { ...EMPTY_INPUT, aim: f.aim }; r.lastInputAt = this.time;
    if (mode === 'ai') r.brain.reset();
    return true;
  }
  setConnected(id: number, connected: boolean) {
    const r = this.rt[id];
    r.disconnectedAt = connected ? undefined : this.clock;
    if (connected) {
      r.lastInputAt = this.time;
      if (r.autoTakeover) this.setControl(id, 'manual', true);
    }
  }

  /** mark a fighter's client as gone: AI takes over immediately (leave) */
  release(fighterId: number) {
    const f = this.fighters[fighterId]; if (!f) return;
    this.setControl(fighterId, 'ai', true);
    this.rt[fighterId].clientId = undefined;
  }

  // ------------------------------------------------------------------ tick
  step(dt = DT): GameEvent[] {
    const t0 = now();
    const ev: GameEvent[] = (this.events = []);
    if (this.ended) return ev;
    const flying = this.flight.elapsed < this.flight.duration;
    if (flying) advanceFlight(this.flight, dt);
    else this.time += dt;
    if (!flying && this.zone.step(dt)) ev.push({ t: 'zone', stage: this.zone.state.stage, shrinking: this.zone.state.shrinking });
    // drop old heard shots
    while (this.shots.length && this.clock - this.shots[0].time > 1.2) this.shots.shift();

    if (this.mode === 'apocalypse') {
      for (const f of this.fighters) {
        if (f.alive || f.faction !== 'survivor' || this.clock + 1e-8 < this.rt[f.id].infectAt) continue;
        this.infect(f);
        const r = this.rt[f.id];
        r.pending = null;
        r.hold = { ...EMPTY_INPUT, aim: f.aim };
        r.brain.reset();
      }
    }

    // 1. gather inputs (all AI sees the same start-of-tick state)
    const inputs: FighterInput[] = [];
    const ta = now();
    this.world.paths.newTick();
    this.world.time = this.clock;
    this.world.loot = this.loot;
    for (let i = 0; i < this.fighters.length; i++) {
      const f = this.fighters[i], r = this.rt[i];
      r.controlCd = Math.max(0, r.controlCd - dt); r.interactCd = Math.max(0, r.interactCd - dt); r.emptyCd = Math.max(0, r.emptyCd - dt);
      if (!f.alive) { inputs.push(EMPTY_INPUT); continue; }
      // Battle time is frozen during flight, but a lost connection still times out.
      const idle = r.disconnectedAt === undefined ? this.time - r.lastInputAt : this.clock - r.disconnectedAt;
      if (f.control === 'manual' && f.owner === 'human' && idle > SIM.disconnectTimeout) {
        f.control = 'ai'; r.autoTakeover = true; r.brain.reset();
      }
      if (f.control === 'ai' && f.drop !== 'landed') { inputs.push(EMPTY_INPUT); continue; }
      if (f.control === 'ai') {
        this.world.self = f;
        inputs.push(r.brain.update(this.world, dt));
      } else {
        const p = r.pending;
        if (p) { r.hold = { ...p, jump: false, reload: false, dodge: false, interact: false, heal: false, shield: false, switchSlot: -1 }; r.pending = null; inputs.push(p); }
        else inputs.push(r.hold);
      }
    }
    this.stats.aiMs += now() - ta;
    this.world.events = ev;

    // 2. apply
    for (let i = 0; i < this.fighters.length; i++) if (this.fighters[i].alive) this.apply(this.fighters[i], this.rt[i], inputs[i], dt, ev);

    // 3. fighter separation
    const fs = this.fighters, minD = F.radius * 2;
    for (let i = 0; i < fs.length; i++) {
      const a = fs[i]; if (!a.alive || a.drop !== 'landed') continue;
      for (let j = i + 1; j < fs.length; j++) {
        const b = fs[j]; if (!b.alive || b.drop !== 'landed') continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d2 = dx * dx + dz * dz;
        if (d2 >= minD * minD) continue;
        const d = Math.sqrt(d2) || 0.01, p = (minD - d) / 2, ux = d2 > 0 ? dx / d : 1, uz = d2 > 0 ? dz / d : 0;
        moveDisc(a.pos, -ux * p, -uz * p, F.radius); moveDisc(b.pos, ux * p, uz * p, F.radius);
      }
    }

    // 4. pickups, zone damage, timers
    for (const f of fs) {
      if (!f.alive || f.drop !== 'landed') continue;
      f.y = surfaceY(f.pos.x, f.pos.z);
      if (f.role !== 'horde') {
        this.autoPickup(f, ev);
        if (!flying && this.zone.outside(f.pos)) this.damage(f, null, this.zone.state.dps * dt, ev, true);
        (f as SimFighterState).swapCandidate = this.weaponInReach(f)?.id ?? null;
      }
      f.inBuilding = insideBuilding(f.pos.x, f.pos.z);
      f.hitFlashT = Math.max(0, f.hitFlashT - dt);
    }

    // 5. eliminations (batched, so simultaneous deaths resolve deterministically)
    this.resolveDeaths(ev);
    if (this.mode !== 'solo') this.checkTeams(ev);
    if (!this.ended && this.time >= BALANCE.match.hardLimit) this.hardLimit(ev);
    for (const f of fs) { f.anim = this.animOf(f); if (!f.alive) (f as SimFighterState).swapCandidate = null; }
    for (const e of ev) if (e.t === 'shot') this.shots.push({ time: this.clock, shooter: e.shooter, from: e.from, to: e.to });

    const ms = now() - t0;
    this.stats.ticks++; this.stats.tickMsTotal += ms; if (ms > this.stats.tickMsMax) this.stats.tickMsMax = ms;
    if (this.tickSamples) this.tickSamples.push(ms);
    return ev;
  }

  private apply(f: FighterState, r: Runtime, inp: FighterInput, dt: number, ev: GameEvent[]) {
    if (f.drop !== 'landed') {
      const leader = this.mode === 'squads' && f.id % 4 ? this.fighters[f.id - f.id % 4] : undefined;
      descend(f, inp, dt, this.flight, r.plan, leader);
      return;
    }
    f.fireCooldown = Math.max(0, f.fireCooldown - dt);
    f.dodgeCooldown = Math.max(0, f.dodgeCooldown - dt);
    f.spawnProtectT = Math.max(0, f.spawnProtectT - dt);
    // validate again (AI inputs go through the same gate as humans)
    let mx = finite(inp.moveX), mz = finite(inp.moveZ);
    const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
    if (Number.isFinite(inp.aim)) f.aim = Math.atan2(Math.sin(inp.aim), Math.cos(inp.aim));
    f.facing = f.aim;

    if (f.role === 'horde') {
      const speed = F.speed * A.hordeSpeedMul;
      f.vel.x = mx * speed; f.vel.z = mz * speed;
      moveDisc(f.pos, f.vel.x * dt, f.vel.z * dt, F.radius);
      if (inp.fire && f.fireCooldown <= 0) {
        let victim: FighterState | undefined, range: number = A.biteRange;
        for (const o of this.fighters) {
          if (!o.alive || o.drop !== 'landed' || o.teamId === f.teamId) continue;
          const dx = o.pos.x - f.pos.x, dz = o.pos.z - f.pos.z, d = Math.hypot(dx, dz);
          if (d > range || dx * Math.cos(f.aim) + dz * Math.sin(f.aim) < 0) continue;
          if (segmentBlocked(f.pos.x, f.pos.z, o.pos.x, o.pos.z) >= 0) continue;
          victim = o; range = d;
        }
        if (victim) {
          this.damage(victim, f, A.biteDamage, ev, false);
          f.fireCooldown = A.biteInterval; r.lastFireAt = this.clock;
        }
      }
      return;
    }

    // timers: reload
    if (f.reloadT > 0) {
      f.reloadT -= dt;
      if (f.reloadT <= 0) {
        f.reloadT = 0;
        const w = f.weapons[f.activeSlot];
        if (w) { const k = W[w.kind].ammo; const take = Math.min(W[w.kind].magSize - w.mag, f.ammo[k]); w.mag += take; f.ammo[k] -= take; }
      }
    }
    // heal over time
    if (f.healT > 0) {
      const tot = f.healKind === 'medkit' ? BALANCE.heal.medkitTime : BALANCE.heal.shieldTime;
      const step = Math.min(dt, f.healT);
      if (f.healKind === 'medkit') f.hp = Math.min(F.maxHp, f.hp + (BALANCE.heal.medkitHp * step) / tot);
      else f.armor = Math.min(F.maxArmor, f.armor + (BALANCE.heal.shieldArmor * step) / tot);
      f.healT -= step;
      if (f.healT <= 1e-6) { f.healT = 0; f.healKind = null; }
    }

    // weapon switch
    const slot = inp.switchSlot;
    if (Number.isInteger(slot) && slot >= 0 && slot < f.weapons.length && slot !== f.activeSlot && f.weapons[slot]) {
      f.activeSlot = slot; f.reloadT = 0; f.fireCooldown = Math.max(f.fireCooldown, SIM.swapDelay);
    }
    // dodge
    if (inp.dodge && f.dodgeT <= 0 && f.dodgeCooldown <= 0) {
      let dx = mx, dz = mz; const l = Math.hypot(dx, dz);
      if (l < 0.2) { dx = Math.cos(f.aim); dz = Math.sin(f.aim); } else { dx /= l; dz /= l; }
      r.dodgeX = dx; r.dodgeZ = dz; f.dodgeT = F.dodgeDuration; f.dodgeCooldown = F.dodgeCooldown;
      if (f.healT > 0) { f.healT = 0; f.healKind = null; }
      ev.push({ t: 'dodge', fighter: f.id });
    }
    const w = f.weapons[f.activeSlot];
    // reload
    if (inp.reload && w && f.reloadT <= 0 && w.mag < W[w.kind].magSize && f.ammo[W[w.kind].ammo] > 0) this.startReload(f, w, ev);
    // heal / shield items
    if (inp.heal && f.healT <= 0 && f.medkits > 0 && f.hp < F.maxHp && f.dodgeT <= 0) {
      f.medkits--; f.healT = BALANCE.heal.medkitTime; f.healKind = 'medkit'; ev.push({ t: 'heal', fighter: f.id, kind: 'medkit' });
    } else if (inp.shield && f.healT <= 0 && f.shields > 0 && f.armor < F.maxArmor && f.dodgeT <= 0) {
      f.shields--; f.healT = BALANCE.heal.shieldTime; f.healKind = 'shield'; ev.push({ t: 'heal', fighter: f.id, kind: 'shield' });
    }
    // interact
    if (inp.interact && r.interactCd <= 0) { r.interactCd = SIM.interactCooldown; this.interact(f, ev); }
    // fire
    const moving = ml > 0.15 || f.dodgeT > 0;
    if (inp.fire && w && f.dodgeT <= 0 && f.reloadT <= 0 && f.fireCooldown <= 0) {
      if (w.mag > 0) { this.shoot(f, w, moving, ev); r.lastFireAt = this.clock; }
      else {
        if (r.emptyCd <= 0) { ev.push({ t: 'empty', fighter: f.id }); r.emptyCd = 0.6; }
        if (f.ammo[W[w.kind].ammo] > 0) this.startReload(f, w, ev);
      }
    }

    // movement
    let vx: number, vz: number;
    if (f.dodgeT > 0) {
      const step = Math.min(dt, f.dodgeT); f.dodgeT -= step;
      vx = r.dodgeX * F.dodgeSpeed; vz = r.dodgeZ * F.dodgeSpeed;
      moveDisc(f.pos, vx * step, vz * step, F.radius);
      if (step < dt) moveDisc(f.pos, mx * F.speed * (dt - step), mz * F.speed * (dt - step), F.radius);
      if (f.dodgeT <= 1e-6) f.dodgeT = 0;
    } else {
      let sp = F.speed;
      if (f.faction === 'survivor' && this.zone.outside(f.pos)) sp *= A.blizzardSpeedMul;
      if (inp.fire && w) sp *= F.aimMoveSpeedMul;
      if (f.healT > 0) sp *= BALANCE.heal.moveMul;
      vx = mx * sp; vz = mz * sp;
      const ox = f.pos.x, oz = f.pos.z;
      moveDisc(f.pos, vx * dt, vz * dt, F.radius);
      vx = (f.pos.x - ox) / dt; vz = (f.pos.z - oz) / dt;
    }
    f.vel.x = vx; f.vel.z = vz;
  }

  private startReload(f: FighterState, w: WeaponInstance, ev: GameEvent[]) {
    f.reloadT = W[w.kind].reload * RAR[w.rarity].reloadMul;
    ev.push({ t: 'reload', fighter: f.id });
  }

  private shoot(f: FighterState, w: WeaponInstance, moving: boolean, ev: GameEvent[]) {
    const def = W[w.kind], rar = RAR[w.rarity];
    w.mag--;
    f.fireCooldown = def.fireInterval;
    f.spawnProtectT = 0; // firing cancels spawn protection
    if (f.healT > 0) { f.healT = 0; f.healKind = null; }
    const spread = def.spread * rar.spreadMul * (moving ? def.moveSpreadMul : 1);
    const ox = f.pos.x + Math.cos(f.aim) * 0.3, oz = f.pos.z + Math.sin(f.aim) * 0.3;
    let firstHit: number | null = null, firstHitD = Infinity, endX = 0, endZ = 0;
    const dmgBy = new Map<number, number>();
    for (let p = 0; p < def.pellets; p++) {
      const ang = f.aim + (this.rng.next() + this.rng.next() - 1) * spread;
      const ux = Math.cos(ang), uz = Math.sin(ang);
      const bx = ox + ux * def.range, bz = oz + uz * def.range;
      const wall = segmentBlocked(ox, oz, bx, bz);
      const maxD = wall < 0 ? def.range : wall;
      let hit = -1, hd = maxD;
      for (const o of this.fighters) {
        if (!o.alive || o.drop !== 'landed' || o.teamId === f.teamId) continue;
        const t = rayCircle(ox, oz, ux, uz, hd, o.pos.x, o.pos.z, F.radius);
        if (t < hd) { hd = t; hit = o.id; }
      }
      if (p === 0) { endX = ox + ux * hd; endZ = oz + uz * hd; }
      if (hit >= 0) {
        const k = hd <= def.falloffStart ? 1 : 1 - (1 - SIM.falloffMin) * Math.min(1, (hd - def.falloffStart) / Math.max(0.01, def.range - def.falloffStart));
        dmgBy.set(hit, (dmgBy.get(hit) ?? 0) + def.damage * rar.damageMul * k);
        if (hd < firstHitD) { firstHitD = hd; firstHit = hit; endX = ox + ux * hd; endZ = oz + uz * hd; }
      }
    }
    ev.push({ t: 'shot', shooter: f.id, from: { x: ox, z: oz }, to: { x: endX, z: endZ }, weapon: w.kind, hit: firstHit });
    for (const [id, d] of dmgBy) this.damage(this.fighters[id], f, d, ev, false);
  }

  /** armor absorbs before health (except zone damage, which ignores armor) */
  damage(t: FighterState, src: FighterState | null, amount: number, ev: GameEvent[], zone: boolean): void {
    if (!zone && src && src.teamId === t.teamId && this.mode !== 'solo') return;
    if (t.drop !== 'landed' || !t.alive || t.hp <= 0 || amount <= 0) return;
    if (!zone && t.spawnProtectT > 0) return;
    let armorDmg = 0;
    if (!(zone && SIM.zoneIgnoresArmor)) { armorDmg = Math.min(t.armor, amount); t.armor -= armorDmg; }
    const hpDmg = Math.min(t.hp, amount - armorDmg);
    t.hp -= hpDmg;
    if (src) { src.damageDealt += armorDmg + hpDmg; t.hitFlashT = 0.15; }
    if (t.hp <= 1e-6) { t.hp = 0; this.deathCause.set(t.id, src ? src.id : -1); }
    if (!zone) ev.push({ t: 'damage', target: t.id, source: src ? src.id : -1, armorDmg, hpDmg, at: { x: t.pos.x, z: t.pos.z } });
  }

  private resolveDeaths(ev: GameEvent[]) {
    const dying = this.fighters.filter((f) => f.alive && f.hp <= 0);
    if (!dying.length) return;
    let alive = this.aliveCount;
    if (dying.length >= alive) {
      // everyone left would die this tick: the deterministic tiebreak survives at 1 hp
      dying.sort(rankCmp);
      // A simultaneous faction wipe leaves no survivor to win the race against infection.
      const horde = this.mode === 'apocalypse' ? dying.findIndex(f => f.role === 'horde') : -1;
      const keep = dying.splice(Math.max(0, horde), 1)[0]; keep.hp = 1; this.deathCause.delete(keep.id);
    }
    // worst ranked eliminated first (gets the lower placement)
    dying.sort(rankCmp).reverse();
    for (const v of dying) {
      const cause = this.deathCause.get(v.id) ?? -1; this.deathCause.delete(v.id);
      const killer = cause >= 0 ? this.fighters[cause] : null;
      v.alive = false; v.placement = alive--; v.eliminatedAt = this.time; v.healT = 0; v.healKind = null; v.reloadT = 0; v.vel.x = v.vel.z = 0;
      if (v.faction === 'survivor') this.rt[v.id].infectAt = this.clock + A.infectDelay;
      if (killer && killer.id !== v.id) killer.kills++;
      const kw = killer ? killer.weapons[killer.activeSlot] : null;
      ev.push({ t: 'elim', victim: v.id, killer: killer && killer.id !== v.id ? killer.id : null, weapon: killer?.role === 'horde' ? 'bite' : killer ? (kw ? kw.kind : 'pistol') : 'zone' });
      this.stats.elims++; if (!killer) this.stats.zoneElims++;
      this.dropAll(v);
    }
    if (this.mode === 'solo' && alive <= 1) {
      const w = this.fighters.find((f) => f.alive)!;
      this.finish(w, ev, 'last-alive');
    }
  }

  private checkTeams(ev: GameEvent[]) {
    let first: FighterState | undefined, survivor: FighterState | undefined, mixed = false;
    for (const f of this.fighters) {
      if (!f.alive) continue;
      first ??= f;
      if (f.teamId !== first.teamId) mixed = true;
      if (f.faction === 'survivor') survivor = f;
    }
    if (first && !mixed) this.finish(first, ev, 'last-alive');
    else if (survivor && this.time + 1e-8 >= A.durationSeconds) this.finish(survivor, ev, 'hard-limit');
  }

  private hardLimit(ev: GameEvent[]) {
    const alive = this.fighters.filter((f) => f.alive).sort(rankCmp);
    alive.forEach((f, i) => { f.placement = i + 1; });
    this.finish(alive[0], ev, 'hard-limit');
  }

  private finish(w: FighterState, ev: GameEvent[], how: 'last-alive' | 'hard-limit') {
    this.ended = true; this.winner = w.id; w.placement = 1; this.stats.endedBy = how;
    this.winnerTeam = w.teamId;
    if (this.mode !== 'solo') {
      // Rank squads by their last elimination. Break a timeout tie with the best living member.
      const order = [...this.fighters].sort((a, b) => Number(b.alive) - Number(a.alive)
        || b.eliminatedAt - a.eliminatedAt || rankCmp(a, b));
      const teams = new Set([w.teamId]);
      for (const f of order) teams.add(f.teamId);
      const ranking = [...teams];
      for (const f of this.fighters) f.placement = ranking.indexOf(f.teamId) + 1;
    }
    ev.push({ t: 'winner', fighter: w.id });
  }

  private dropAll(v: FighterState) {
    const items: LootItem[] = [];
    const p = v.pos;
    for (const w of v.weapons) if (w) items.push({ id: this.fac.id(), kind: 'weapon', pos: p, weapon: { ...w }, amount: 1, fromCrate: false });
    for (const k of AMMO_KINDS) if (v.ammo[k] > 0) items.push({ id: this.fac.id(), kind: 'ammo', pos: p, ammoKind: k, amount: v.ammo[k], fromCrate: false });
    if (v.medkits > 0) items.push({ id: this.fac.id(), kind: 'medkit', pos: p, amount: v.medkits, fromCrate: false });
    if (v.shields > 0) items.push({ id: this.fac.id(), kind: 'shield', pos: p, amount: v.shields, fromCrate: false });
    items.forEach((it, i) => { it.pos = this.fac.scatter(p, i, items.length, 0.9); });
    v.weapons = v.weapons.map(() => null); v.ammo = { light: 0, shells: 0, medium: 0 }; v.medkits = 0; v.shields = 0;
    if (items.length) { this.loot = this.loot.concat(items); this.lootVersion++; }
  }

  private removeLoot(id: number) { this.loot = this.loot.filter((l) => l.id !== id); this.lootVersion++; }

  private autoPickup(f: FighterState, ev: GameEvent[]) {
    const R2 = F.autoPickupRadius * F.autoPickupRadius;
    const inv = BALANCE.inventory;
    for (let i = 0; i < this.loot.length; i++) {
      const it = this.loot[i];
      if (it.kind === 'weapon') continue;
      const dx = it.pos.x - f.pos.x, dz = it.pos.z - f.pos.z;
      if (dx * dx + dz * dz > R2) continue;
      let take = 0;
      if (it.kind === 'ammo' && it.ammoKind) { take = Math.min(it.amount, inv.maxAmmo[it.ammoKind] - f.ammo[it.ammoKind]); if (take > 0) f.ammo[it.ammoKind] += take; }
      else if (it.kind === 'medkit') { take = Math.min(it.amount, inv.maxMedkits - f.medkits); if (take > 0) f.medkits += take; }
      else if (it.kind === 'shield') { take = Math.min(it.amount, inv.maxShields - f.shields); if (take > 0) f.shields += take; }
      else if (it.kind === 'armor') { take = Math.min(it.amount, Math.floor(F.maxArmor - f.armor)); if (take > 0) f.armor += take; }
      if (take <= 0) continue;
      ev.push({ t: 'pickup', fighter: f.id, loot: { ...it, amount: take } });
      if (take >= it.amount) { this.removeLoot(it.id); i--; }
      else { this.loot = this.loot.map((l) => (l.id === it.id ? { ...l, amount: l.amount - take } : l)); this.lootVersion++; }
    }
  }

  private interact(f: FighterState, ev: GameEvent[]) {
    // crates first
    for (const c of MAP.crates) {
      if (this.crateOpen.has(c.id)) continue;
      if (Math.hypot(c.pos.x - f.pos.x, c.pos.z - f.pos.z) > SIM.crateRadius) continue;
      this.crateOpen.add(c.id); this.openedCrates.push(c.id);
      this.loot = this.loot.concat(crateLoot(this.rng, this.fac, c.pos)); this.lootVersion++;
      ev.push({ t: 'crate', crateId: c.id });
      return;
    }
    // nearest weapon in reach
    const r = this.rt[f.id];
    const best = this.weaponInReach(f);
    if (!best || !best.weapon) return;
    const wpn: WeaponInstance = { ...best.weapon };
    let slot = f.weapons.findIndex((x) => x === null);
    this.removeLoot(best.id);
    if (slot < 0) {
      slot = f.activeSlot;
      const old = f.weapons[slot]!;
      const drop: LootItem = { id: this.fac.id(), kind: 'weapon', pos: { x: best.pos.x, z: best.pos.z }, weapon: { ...old }, amount: 1, fromCrate: false };
      this.loot = this.loot.concat([drop]);
      r.dropId = drop.id; r.dropAt = this.clock;
    }
    f.weapons[slot] = wpn; f.activeSlot = slot; f.reloadT = 0; f.fireCooldown = Math.max(f.fireCooldown, SIM.swapDelay);
    ev.push({ t: 'pickup', fighter: f.id, loot: best });
  }

  /** the weapon `interact` would take: nearest within pickupRadius, never the one just dropped */
  private weaponInReach(f: FighterState): LootItem | null {
    const r = this.rt[f.id];
    let best: LootItem | null = null, bd = F.pickupRadius;
    for (const it of this.loot) {
      if (it.kind !== 'weapon' || !it.weapon) continue;
      if (it.id === r.dropId && this.clock - r.dropAt < 0.8) continue; // a double-press must not undo the swap
      const d = Math.hypot(it.pos.x - f.pos.x, it.pos.z - f.pos.z);
      if (d <= bd) { bd = d; best = it; }
    }
    return best;
  }

  private animOf(f: FighterState): FighterState['anim'] {
    if (!f.alive) return 'dead';
    if (this.ended && f.teamId === this.winnerTeam) return 'victory';
    if (f.dodgeT > 0) return 'dodge';
    if (f.reloadT > 0) return 'reload';
    if (f.healT > 0) return 'heal';
    const r = this.rt[f.id];
    if (this.clock - r.lastFireAt < 0.15) return 'shoot';
    if (f.hitFlashT > 0.1) return 'hit';
    const sp = Math.hypot(f.vel.x, f.vel.z);
    if (sp < 0.4) return this.clock - r.lastFireAt < 1 ? 'aim' : 'idle';
    let rel = Math.atan2(f.vel.z, f.vel.x) - f.facing;
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    if (Math.abs(rel) < Math.PI / 4) return 'run';
    if (Math.abs(rel) > (3 * Math.PI) / 4) return 'back';
    return rel > 0 ? 'strafe_r' : 'strafe_l';
  }

  // ------------------------------------------------------------------ output
  snapshot(phase: MatchPhase, phaseTime: number, humanCount: number): MatchSnapshot {
    const z = this.zone.state;
    return {
      map: this.map, flight: { ...this.flight, pos: { ...this.flight.pos } },
      mode: this.mode, winnerTeam: this.winnerTeam, matchNumber: this.matchNumber, phase, phaseTime, time: this.time,
      fighters: this.fighters.map(copyFighter),
      loot: this.loot, // replaced (never mutated) when it changes — safe to share
      openedCrates: this.openedCrates.slice(),
      zone: copyZone(z),
      aliveCount: this.aliveCount, humanCount, winner: this.winner,
    };
  }

  results(): MatchResult[] {
    return this.fighters.map((f) => ({
      teamId: f.teamId, fighterId: f.id, name: f.name, character: f.cosmetics.character, owner: f.owner, control: f.control,
      placement: f.placement || 1, kills: f.kills, survived: f.eliminatedAt >= 0 ? f.eliminatedAt : this.time, damage: Math.round(f.damageDealt),
    })).sort((a, b) => a.placement - b.placement);
  }
}


/** hard-limit ordering: highest hp+armor, then kills, then damage, then lowest id */
export function rankCmp(a: FighterState, b: FighterState): number {
  return (b.hp + b.armor) - (a.hp + a.armor) || b.kills - a.kills || b.damageDealt - a.damageDealt || a.id - b.id;
}

export function copyFighter(f: FighterState): FighterState {
  return { ...f, pos: { x: f.pos.x, z: f.pos.z }, vel: { x: f.vel.x, z: f.vel.z }, cosmetics: { ...f.cosmetics }, weapons: f.weapons.map((w) => (w ? { ...w } : null)), ammo: { ...f.ammo } };
}
export function copyZone(z: ZoneState): ZoneState {
  return { ...z, center: { x: z.center.x, z: z.center.z }, nextCenter: { x: z.nextCenter.x, z: z.nextCenter.z } };
}
function now(): number { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }
export type { Vec2 };
