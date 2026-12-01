// Training scenario (offline, private, ONE human). Implements TrainingLink (see training-types.ts) on top of
// the real authoritative Simulation, run on the main thread at the tick rate. It never touches the continuous
// public arena (no MatchController), stats or leaderboards.
//
// Layout: the open Farmland fields east of the barn, around the real Farmland supply chest (MAP crate in region
// 'farmland'). All points are verified walkable/reachable by tests/training.test.ts.
import type { AmmoKind, ControlMode, Cosmetics, FighterInput, GameEvent, LootItem, MatchResult, MatchSnapshot, Personality, Vec2, WeaponInstance } from '../shared/types';
import { CHARACTER_IDS, PERSONALITIES } from '../shared/types';
import { BALANCE } from '../shared/balance';
import { MAP, segmentBlocked, isWater, insideBuilding } from '../shared/map';
import { Simulation } from '../sim/simulation';
import type { RosterEntry } from '../sim/simulation';
import type { BrainTuning } from '../sim/ai/brain';
import { getNav } from '../sim/nav';
import { sanitizeName } from '../sim/names';
import { emptySnapshot } from '../sim/match';
import type { TrainingLink, TrainingStepId, TrainingStepState } from './training-types';

const DT = 1 / BALANCE.tickRate;
const W = BALANCE.weapons;
const HUMAN = 0;

// ------------------------------------------------------------------------------------------- layout
// the outdoor Farmland chest (the barn has its own indoor one)
const CHEST = MAP.crates.find((c) => c.region === 'farmland' && insideBuilding(c.pos.x, c.pos.z) < 0)!;
export const TRAINING_LAYOUT = {
  chestId: CHEST.id,
  chest: { x: CHEST.pos.x, z: CHEST.pos.z } as Vec2,
  spawn: { x: 126, z: 34 } as Vec2,
  /** step 1 target (~10 m from spawn) */
  moveMarker: { x: 136, z: 32 } as Vec2,
  moveRadius: 1.6,
  /** uncommon SMG, a few metres from spawn */
  weapon: { x: 129, z: 31 } as Vec2,
  ammo: { x: 128, z: 17.5 } as Vec2,
  armor: { x: 128.5, z: 14 } as Vec2,
  medkit: { x: 126.5, z: 11.5 } as Vec2,
  /** target dummies: a row ~16 m east of the chest */
  dummies: [{ x: 140, z: 8 }, { x: 140, z: 11.5 }, { x: 140, z: 15 }, { x: 140, z: 18.5 }, { x: 140, z: 22 }] as Vec2[],
  /** easy bots wait out of sight (quarry, > 55 m away) until the final step */
  parking: [{ x: 98, z: 90 }, { x: 101, z: 93 }, { x: 95, z: 94 }] as Vec2[],
  botRing: 25,
  dummiesToKill: 2,
  healHp: 55,
  respawnDelay: 3,
};
const L = TRAINING_LAYOUT;
const DUMMY_IDS = L.dummies.map((_, i) => 1 + i);
const BOT_IDS = [0, 1, 2].map((i) => 1 + L.dummies.length + i);

/** handicap for the three final-step bots (real matches never use tuning) */
export const EASY_BOT: BrainTuning = { reactionMul: 2.6, aimErrorMul: 3, fireGap: 1.0, leash: 30, onlyTargets: [HUMAN], simple: true };

interface StepDef { id: TrainingStepId; title: string; touch: string; desktop: string }
const STEPS: StepDef[] = [
  { id: 'move', title: 'Move',
    desktop: 'Use W A S D to walk to the glowing marker.',
    touch: 'Drag the left joystick to walk to the glowing marker.' },
  { id: 'pickup_weapon', title: 'Pick up a weapon',
    desktop: 'Walk up to the glowing SMG and press E to pick it up.',
    touch: 'Walk up to the glowing SMG and tap the Pick up card.' },
  { id: 'open_chest', title: 'Open the chest',
    desktop: 'Walk to the supply chest and press E to open it. Chests hold better loot.',
    touch: 'Walk to the supply chest and tap the Open card. Chests hold better loot.' },
  { id: 'collect', title: 'Grab the supplies',
    desktop: 'Walk over the ammo, armor and medkit by the chest. They are picked up automatically.',
    touch: 'Walk over the ammo, armor and medkit by the chest. They are picked up automatically.' },
  { id: 'shoot_dummies', title: 'Shoot the targets',
    desktop: 'Aim with the mouse and hold left click to fire. Eliminate 2 target dummies.',
    touch: 'Face a target dummy and hold the fire button. Eliminate 2 target dummies.' },
  { id: 'reload', title: 'Reload',
    desktop: 'Press R to reload your weapon. You also reload automatically when the magazine runs dry.',
    touch: 'Tap the reload button to reload your weapon. You also reload automatically when the magazine runs dry.' },
  { id: 'dodge', title: 'Dodge',
    desktop: 'Press Space to dodge-roll in the direction you are moving. Use it to escape incoming fire.',
    touch: 'Tap the dodge button to roll in the direction you are moving. Use it to escape incoming fire.' },
  { id: 'heal', title: 'Heal up',
    desktop: 'You are hurt! Press Q to use a medkit and wait for it to finish (shooting or dodging cancels it). F drinks a shield potion for armor.',
    touch: 'You are hurt! Tap the medkit slot and wait for it to finish (shooting or dodging cancels it). The shield slot restores armor.' },
  { id: 'ai_mode', title: 'Let the AI play',
    desktop: 'Press T to hand control to your AI. It moves, loots and fights for you. Press T again to take back control.',
    touch: 'Tap the AI toggle to hand control to your AI. It moves, loots and fights for you. Tap it again to take back control.' },
  { id: 'bots', title: 'Beat the bots',
    desktop: 'Three easy bots are coming for you. Eliminate all 3! If you go down, you respawn right here.',
    touch: 'Three easy bots are coming for you. Eliminate all 3! If you go down, you respawn right here.' },
  { id: 'done', title: 'Training complete',
    desktop: 'Nice work, you are ready for the arena. Head back to the menu and press Play.',
    touch: 'Nice work, you are ready for the arena. Head back to the menu and tap Play.' },
];

function dist(a: Vec2, b: Vec2) { return Math.hypot(a.x - b.x, a.z - b.z); }

export interface TrainingOptions {
  /** start the 20 Hz clock immediately (default true; tests drive tick() by hand) */
  autoStart?: boolean;
  seed?: number;
}

export class TrainingArena implements TrainingLink {
  readonly training = true as const;
  readonly offline = true;
  /** always runs on the main thread (the scenario is tiny) */
  readonly mode = 'main' as const;
  sim!: Simulation;
  private cfg = { name: 'Player', cosmetics: { character: 'ranger', tint: 0, backpack: 1 } as Cosmetics, personality: 'balanced' as Personality };
  private seed: number;
  private snap: MatchSnapshot = emptySnapshot(1, 'battle', 0, 1);
  private prevSnap: MatchSnapshot = this.snap;
  private cbs: ((ev: GameEvent[], snap: MatchSnapshot) => void)[] = [];
  private stepCbs: (() => void)[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private acc = 0;
  private last = 0;
  private lastSeq = 0;
  private gotFirst = false;
  private _tickMs = 0;
  // step state
  private st: TrainingStepState[] = [];
  private cur = 0;
  private scripted: { weapon: number; ammo: number; armor: number; medkit: number } = { weapon: -1, ammo: -1, armor: -1, medkit: -1 };
  private dummyKills = 0;
  private botKills = 0;
  private sawAi = false;
  private prevHealT = 0;
  private prevHealKind: 'medkit' | 'shield' | null = null;
  private respawnAt = -1;
  private deathPos: Vec2 | null = null;
  private deathKit: { weapons: (WeaponInstance | null)[]; activeSlot: number; ammo: Record<'light' | 'shells' | 'medium', number>; medkits: number; shields: number; armor: number } | null = null;
  private botsActive = false;
  /** stats for tests / debugging */
  readonly counters = { humanDeaths: 0, botShots: 0, botHitsOnHuman: 0 };

  constructor(opts: TrainingOptions = {}) {
    this.seed = (opts.seed ?? (Date.now() ^ 0x7a11)) >>> 0;
    getNav();
    this.build();
    if (opts.autoStart !== false) this.start();
  }

  // ------------------------------------------------------------------ ArenaLink
  get localFighterId(): number | null { return HUMAN; }
  latest(): MatchSnapshot { return this.snap; }
  previous(): MatchSnapshot { return this.prevSnap; }
  results(): MatchResult[] | null { return null; }
  get ready(): boolean { return this.gotFirst; }
  get tickMs(): number { return this._tickMs; }
  join(cfg: { name: string; cosmetics: Cosmetics; personality: Personality; control: ControlMode }): void {
    // harmless: adopt the player's look and (re)start the clock; the scenario itself keeps going
    this.cfg = {
      name: sanitizeName(cfg?.name),
      cosmetics: {
        character: CHARACTER_IDS.includes(cfg?.cosmetics?.character) ? cfg.cosmetics.character : 'ranger',
        tint: Math.max(0, Math.min(7, Math.floor(Number(cfg?.cosmetics?.tint) || 0))),
        backpack: Math.max(0, Math.min(7, Math.floor(Number(cfg?.cosmetics?.backpack) || 0))),
      },
      personality: PERSONALITIES.includes(cfg?.personality) ? cfg.personality : 'balanced',
    };
    const h = this.sim.fighters[HUMAN];
    h.name = this.cfg.name; h.cosmetics = { ...this.cfg.cosmetics };
    this.start();
  }
  leave(): void { this.restart(); }
  sendInput(input: FighterInput): void {
    const seq = Math.max(Number.isFinite(input.seq) ? input.seq : 0, this.lastSeq + 1);
    this.lastSeq = seq;
    this.sim.submitInput(HUMAN, { ...input, seq });
  }
  setControl(mode: ControlMode): void {
    if (mode === 'ai') {
      const h = this.sim.fighters[HUMAN];
      // the AI fights for you: targets are the dummies and bots near where you handed over
      this.sim.brainOf(HUMAN).setTuning({ simple: true, home: { x: h.pos.x, z: h.pos.z }, leash: 26, onlyTargets: [...DUMMY_IDS, ...BOT_IDS] });
    }
    this.sim.setControl(HUMAN, mode);
  }
  onEvents(cb: (ev: GameEvent[], snap: MatchSnapshot) => void): void { this.cbs.push(cb); }

  // ------------------------------------------------------------------ TrainingLink
  steps(): TrainingStepState[] { return this.st.map((s) => ({ ...s })); }
  current(): number { return this.cur; }
  get finished(): boolean { return this.cur >= this.st.length; }
  onStep(cb: () => void): void { this.stepCbs.push(cb); }
  marker(): Vec2 | null {
    if (this.finished) return null;
    const id = this.st[this.cur].id, sim = this.sim, h = sim.fighters[HUMAN];
    const lootPos = (lid: number) => { const it = sim.loot.find((l) => l.id === lid); return it ? { x: it.pos.x, z: it.pos.z } : null; };
    const nearest = (ids: number[]) => {
      let best: Vec2 | null = null, bd = Infinity;
      for (const i of ids) { const f = sim.fighters[i]; if (!f.alive) continue; const d = dist(f.pos, h.pos); if (d < bd) { bd = d; best = { x: f.pos.x, z: f.pos.z }; } }
      return best;
    };
    switch (id) {
      case 'move': return { ...L.moveMarker };
      case 'pickup_weapon': return lootPos(this.scripted.weapon);
      case 'open_chest': return { ...L.chest };
      case 'collect': {
        let best: Vec2 | null = null, bd = Infinity;
        const want = [h.ammo.light < 30 ? this.scripted.ammo : -1, h.armor <= 0 ? this.scripted.armor : -1, h.medkits <= 0 ? this.scripted.medkit : -1];
        for (const lid of want) { const p = lid >= 0 ? lootPos(lid) : null; if (p && dist(p, h.pos) < bd) { bd = dist(p, h.pos); best = p; } }
        return best;
      }
      case 'shoot_dummies': return nearest(DUMMY_IDS);
      case 'bots': return nearest(BOT_IDS);
      default: return null;
    }
  }
  skipStep(): void {
    if (this.finished) return;
    this.st[this.cur].status = 'skipped';
    this.advance();
  }
  restart(): void {
    this.build();
    this.emitStep();
  }

  // ------------------------------------------------------------------ clock
  start() {
    if (this.timer) return;
    const step = 1000 / BALANCE.tickRate;
    this.last = now();
    this.timer = setInterval(() => {
      const t = now();
      this.acc += t - this.last; this.last = t;
      if (this.acc > step * 5) this.acc = step * 5;
      while (this.acc >= step) { this.acc -= step; this.tick(); }
    }, step / 2);
  }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }
  dispose() { this.stop(); this.cbs.length = 0; this.stepCbs.length = 0; }

  /** advance exactly one tick (also used by tests) */
  tick(): GameEvent[] {
    const t0 = now();
    const sim = this.sim, h = sim.fighters[HUMAN];
    const lootBefore = new Set(sim.loot.map((l) => l.id));
    const kitBefore = h.alive ? { weapons: h.weapons.map((w) => (w ? { ...w } : null)), activeSlot: h.activeSlot, ammo: { ...h.ammo }, medkits: h.medkits, shields: h.shields, armor: h.armor } : null;
    const ev = sim.step(DT).slice();
    // dummies never move (fighter separation could nudge them)
    for (let i = 0; i < DUMMY_IDS.length; i++) {
      const f = sim.fighters[DUMMY_IDS[i]], p = L.dummies[i];
      if (f.alive && (f.pos.x !== p.x || f.pos.z !== p.z)) { f.pos.x = p.x; f.pos.z = p.z; f.vel.x = f.vel.z = 0; }
    }
    for (const e of ev) {
      if (e.t === 'shot' && BOT_IDS.includes(e.shooter)) this.counters.botShots++;
      if (e.t === 'damage' && e.target === HUMAN && BOT_IDS.includes(e.source)) this.counters.botHitsOnHuman++;
      if (e.t === 'elim') {
        if (DUMMY_IDS.includes(e.victim)) this.dummyKills++;
        if (BOT_IDS.includes(e.victim) && this.botsActive) this.botKills++;
        if (e.victim === HUMAN) {
          this.counters.humanDeaths++;
          this.respawnAt = sim.time + L.respawnDelay; this.deathPos = { x: h.pos.x, z: h.pos.z };
          // keep the player's kit: take back what was dropped and restore it on respawn
          const dropped = sim.loot.filter((l) => !lootBefore.has(l.id) && dist(l.pos, h.pos) < 3).map((l) => l.id);
          sim.takeLoot(dropped);
          this.deathKit = kitBefore;
        }
      }
    }
    if (!h.alive && this.respawnAt >= 0 && sim.time >= this.respawnAt) {
      sim.revive(HUMAN, this.deathPos ?? L.spawn, h.aim);
      if (this.deathKit) sim.setLoadout(HUMAN, this.deathKit);
      this.respawnAt = -1; this.deathKit = null;
    }
    this.progress(ev);
    this.prevHealT = h.healT; this.prevHealKind = h.healKind;
    this.prevSnap = this.snap;
    this.snap = sim.snapshot('battle', 0, 1);
    this.gotFirst = true;
    this._tickMs = now() - t0;
    for (const cb of this.cbs) cb(ev, this.snap);
    return ev;
  }

  // ------------------------------------------------------------------ scenario
  private build() {
    const roster: RosterEntry[] = [];
    const towardChest = (p: Vec2) => Math.atan2(L.chest.z - p.z, L.chest.x - p.x);
    roster.push({
      name: this.cfg.name, owner: 'human', control: 'manual', personality: this.cfg.personality, cosmetics: { ...this.cfg.cosmetics },
      spawnAt: { ...L.spawn }, facing: -Math.PI / 2, weapons: [null, null], ammo: { light: 0, shells: 0, medium: 0 },
    });
    L.dummies.forEach((p, i) => roster.push({
      name: `Target Dummy ${i + 1}`, owner: 'filler', control: 'manual', personality: 'balanced',
      cosmetics: { character: 'boss', tint: 0, backpack: 0 }, spawnAt: { ...p }, facing: towardChest(p), weapons: [null, null], ammo: { light: 0, shells: 0, medium: 0 },
    }));
    const botChars = ['rogue', 'cluck', 'hopper'] as const;
    L.parking.forEach((p, i) => roster.push({
      name: `Rookie Bot ${i + 1}`, owner: 'filler', control: 'manual', personality: 'balanced',
      cosmetics: { character: botChars[i], tint: i + 1, backpack: 1 }, spawnAt: { ...p }, facing: 0,
      weapons: [{ kind: 'pistol', rarity: 'common', mag: W.pistol.magSize }, null], ammo: { light: 48, shells: 0, medium: 0 },
    }));
    this.sim = new Simulation({ seed: this.seed, matchNumber: 1, roster, floorLoot: false, zoneFrozen: true, endless: true, disconnectTimeout: Infinity });
    // scripted loot (the chest itself is the real, unopened MAP crate)
    const [w, a, ar, m] = this.sim.spawnLoot([
      { kind: 'weapon', pos: L.weapon, weapon: { kind: 'smg', rarity: 'uncommon', mag: W.smg.magSize }, amount: 1, fromCrate: false },
      { kind: 'ammo', pos: L.ammo, ammoKind: 'light', amount: 90, fromCrate: false },
      { kind: 'armor', pos: L.armor, amount: BALANCE.loot.armorPickup, fromCrate: false },
      { kind: 'medkit', pos: L.medkit, amount: 1, fromCrate: false },
    ] as Omit<LootItem, 'id'>[]);
    this.scripted = { weapon: w.id, ammo: a.id, armor: ar.id, medkit: m.id };
    this.st = STEPS.map((s, i) => ({ ...s, status: i === 0 ? 'active' : 'pending' }));
    this.cur = 0; this.dummyKills = 0; this.botKills = 0; this.sawAi = false; this.botsActive = false;
    this.respawnAt = -1; this.deathKit = null; this.deathPos = null; this.prevHealT = 0; this.prevHealKind = null;
    this.lastSeq = 0;
    this.counters.humanDeaths = 0; this.counters.botShots = 0; this.counters.botHitsOnHuman = 0;
    this.setProgress();
    this.prevSnap = this.snap = this.sim.snapshot('battle', 0, 1);
  }

  private get h() { return this.sim.fighters[HUMAN]; }

  /** per-tick completion checks for the active step */
  private progress(ev: GameEvent[]) {
    if (this.finished) return;
    const s = this.st[this.cur], h = this.h, sim = this.sim;
    let done = false;
    switch (s.id) {
      case 'move': done = dist(h.pos, L.moveMarker) <= L.moveRadius; break;
      case 'pickup_weapon': done = h.weapons.some((x) => x !== null); break;
      case 'open_chest': done = sim.openedCrates.includes(L.chestId); break;
      case 'collect': done = h.armor > 0 && h.medkits > 0; break;
      case 'shoot_dummies': done = this.dummyKills >= L.dummiesToKill; break;
      case 'reload': done = ev.some((e) => e.t === 'reload' && e.fighter === HUMAN); break;
      case 'dodge': done = ev.some((e) => e.t === 'dodge' && e.fighter === HUMAN); break;
      case 'heal': {
        // a medkit heal ran to completion (not cancelled): last tick of the timer, then cleared
        done = this.prevHealKind === 'medkit' && this.prevHealT > 0 && this.prevHealT <= DT + 1e-6 && h.healT === 0;
        if (!done && h.alive && h.healT <= 0) {
          // keep it completable: a cancelled heal still leaves you hurt with a medkit to use
          if (h.medkits <= 0) sim.setLoadout(HUMAN, { medkits: 1 });
          if (h.hp >= BALANCE.fighter.maxHp - 1) sim.setHp(HUMAN, L.healHp);
        }
        break;
      }
      case 'ai_mode':
        if (h.control === 'ai') this.sawAi = true;
        done = this.sawAi && h.control === 'manual';
        break;
      case 'bots': done = this.botKills >= BOT_IDS.length; break;
      case 'done': done = true; break;
    }
    const before = s.progress;
    this.setProgress();
    if (done) { s.status = 'done'; this.advance(); }
    else if (s.progress !== before) this.emitStep();
  }

  private setProgress() {
    if (this.finished) return;
    const s = this.st[this.cur];
    if (s.id === 'shoot_dummies') s.progress = `${Math.min(L.dummiesToKill, this.dummyKills)}/${L.dummiesToKill}`;
    else if (s.id === 'bots') s.progress = `${Math.min(BOT_IDS.length, this.botKills)}/${BOT_IDS.length}`;
    else if (s.id === 'collect') {
      const h = this.h; const n = (h.ammo.light >= 30 ? 1 : 0) + (h.armor > 0 ? 1 : 0) + (h.medkits > 0 ? 1 : 0);
      s.progress = `${n}/3`;
    }
  }

  private advance() {
    this.cur++;
    if (this.cur < this.st.length) {
      this.st[this.cur].status = 'active';
      this.enter(this.st[this.cur].id);
      this.setProgress();
      if (this.st[this.cur].id === 'done') { this.st[this.cur].status = 'done'; this.cur = this.st.length; this.finish(); }
    }
    this.emitStep();
  }

  private ensureWeapon(minAmmo: number) {
    const h = this.h, sim = this.sim;
    if (!h.weapons.some((x) => x !== null)) {
      sim.takeLoot([this.scripted.weapon]);
      sim.setLoadout(HUMAN, { weapons: [{ kind: 'smg', rarity: 'uncommon', mag: W.smg.magSize }, null], activeSlot: 0 });
    } else if (!h.weapons[h.activeSlot]) sim.setLoadout(HUMAN, { activeSlot: h.weapons.findIndex((x) => x !== null) });
    const w = h.weapons[h.activeSlot]!;
    const k = W[w.kind].ammo;
    if (h.ammo[k] < minAmmo) sim.setLoadout(HUMAN, { ammo: { [k]: minAmmo } as Partial<Record<AmmoKind, number>> });
  }

  /** setup for a step that just became active (also makes skipped prerequisites good) */
  private enter(id: TrainingStepId) {
    const sim = this.sim, h = this.h;
    switch (id) {
      case 'open_chest': this.ensureWeapon(0); break;
      case 'shoot_dummies': {
        this.ensureWeapon(30);
        // skipped collecting: hand the supplies over
        if (h.armor <= 0 || h.medkits <= 0) {
          sim.takeLoot([this.scripted.armor, this.scripted.medkit, this.scripted.ammo]);
          sim.setLoadout(HUMAN, { armor: Math.max(h.armor, BALANCE.loot.armorPickup), medkits: Math.max(1, h.medkits) });
        }
        // need enough living targets
        let alive = DUMMY_IDS.filter((d) => sim.fighters[d].alive).length;
        for (let i = 0; i < DUMMY_IDS.length && alive < L.dummiesToKill - Math.min(this.dummyKills, L.dummiesToKill); i++) {
          if (!sim.fighters[DUMMY_IDS[i]].alive) { this.reviveDummy(i); alive++; }
        }
        break;
      }
      case 'reload': {
        this.ensureWeapon(30);
        const w = h.weapons[h.activeSlot]!;
        if (w.mag >= W[w.kind].magSize) w.mag = Math.max(0, W[w.kind].magSize - 10); // something to reload
        break;
      }
      case 'heal':
        if (h.medkits <= 0) sim.setLoadout(HUMAN, { medkits: 1 });
        h.healT = 0; h.healKind = null;
        sim.setHp(HUMAN, L.healHp);
        break;
      case 'ai_mode':
        // fresh targets so the AI has something to fight
        DUMMY_IDS.forEach((d, i) => { if (!sim.fighters[d].alive) this.reviveDummy(i); });
        break;
      case 'bots': this.startBots(); break;
      default: break;
    }
  }

  private reviveDummy(i: number) {
    const p = L.dummies[i];
    this.sim.revive(DUMMY_IDS[i], p, Math.atan2(L.chest.z - p.z, L.chest.x - p.x));
    this.sim.setLoadout(DUMMY_IDS[i], { weapons: [null, null], ammo: { light: 0, shells: 0, medium: 0 }, medkits: 0, shields: 0, armor: 0 });
  }

  private startBots() {
    const sim = this.sim, h = this.h;
    if (!h.alive) { sim.revive(HUMAN, this.deathPos ?? h.pos, h.aim); if (this.deathKit) sim.setLoadout(HUMAN, this.deathKit); this.respawnAt = -1; this.deathKit = null; }
    if (h.control === 'ai') sim.setControl(HUMAN, 'manual', true);
    this.ensureWeapon(90);
    sim.setHp(HUMAN, BALANCE.fighter.maxHp);
    const spots = ringSpots(h.pos, L.botRing, BOT_IDS.length);
    BOT_IDS.forEach((id, i) => {
      const p = spots[i];
      sim.revive(id, p, Math.atan2(h.pos.z - p.z, h.pos.x - p.x));
      sim.setLoadout(id, { weapons: [{ kind: 'pistol', rarity: 'common', mag: W.pistol.magSize }, null], activeSlot: 0, ammo: { light: 48, shells: 0, medium: 0 }, medkits: 0, shields: 0, armor: 0 });
      sim.brainOf(id).setTuning({ ...EASY_BOT, home: { x: p.x, z: p.z } });
      sim.setControl(id, 'ai', true);
    });
    this.botKills = 0; this.botsActive = true;
  }

  private finish() {
    // bots stand down once training is over
    for (const id of BOT_IDS) { const f = this.sim.fighters[id]; this.sim.brainOf(id).setTuning({ simple: true, home: { x: f.pos.x, z: f.pos.z }, leash: 0, onlyTargets: [] }); }
    this.botsActive = false;
  }

  private emitStep() { for (const cb of this.stepCbs) cb(); }
}

/**
 * n walkable spots on a ring around c (radius r), spread out, preferring line of sight to c and a walkable
 * path. Falls back to nearer rings if the terrain is crowded.
 */
export function ringSpots(c: Vec2, r: number, n: number): Vec2[] {
  const nav = getNav();
  const cands: { p: Vec2; a: number; s: number }[] = [];
  for (const rr of [r, r - 4, r + 4, r - 8]) {
    for (let k = 0; k < 36; k++) {
      const a = (k / 36) * Math.PI * 2;
      const q = nav.nearestPoint(c.x + Math.cos(a) * rr, c.z + Math.sin(a) * rr, 3);
      if (!q || isWater(q.x, q.z) || !nav.walkableAt(q.x, q.z)) continue;
      const d = dist(q, c); if (d < 15 || d > r + 7) continue;
      const los = segmentBlocked(q.x, q.z, c.x, c.z) < 0;
      cands.push({ p: q, a, s: (los ? 2 : 0) - Math.abs(d - r) * 0.05 + (rr === r ? 0.2 : 0) });
    }
    if (cands.filter((x) => x.s > 1).length >= n * 3) break;
  }
  cands.sort((x, y) => y.s - x.s);
  const out: { p: Vec2; a: number }[] = [];
  for (const sep of [Math.PI / 2, Math.PI / 4, 0.3, 0]) {
    for (const cd of cands) {
      if (out.length >= n) break;
      if (out.some((o) => Math.abs(Math.atan2(Math.sin(o.a - cd.a), Math.cos(o.a - cd.a))) < sep || dist(o.p, cd.p) < 3)) continue;
      out.push(cd);
    }
    if (out.length >= n) break;
  }
  while (out.length < n) out.push({ p: { x: c.x + (out.length - 1) * 2, z: c.z - r }, a: 0 }); // never happens on this island
  return out.map((o) => o.p);
}

function now(): number { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }

/** Create the private offline training scenario (ArenaLink + TrainingLink). */
export function createTrainingArena(opts: TrainingOptions = {}): TrainingArena {
  return new TrainingArena(opts);
}
