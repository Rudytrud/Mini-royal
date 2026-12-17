import { resolveMap, type MapId } from '../shared/theme';
import type { GameMode } from '../shared/types';
import { resolveMode } from '../shared/features';
// Continuous match scheduler: lobby → prep → deploy → battle → final → complete → results → next lobby, forever.
// Humans queue with a fighter config; unoccupied slots are filled with server-owned AI ('filler').
import { BALANCE } from '../shared/balance';
import { Rng } from '../shared/rng';
import { CHARACTER_IDS, PERSONALITIES } from '../shared/types';
import type { ControlMode, Cosmetics, FighterInput, GameEvent, MatchPhase, MatchResult, MatchSnapshot, Personality } from '../shared/types';
import { SIM } from './config';
import { botNames, sanitizeName } from './names';
import { Simulation, copyZone } from './simulation';
import type { RosterEntry } from './simulation';

export interface JoinConfig { map?: MapId; name: string; cosmetics: Cosmetics; personality: Personality; control: ControlMode }
interface Client { id: string; cfg: JoinConfig; connected: boolean; fighterId: number | null; matchNumber: number }

const DT = 1 / BALANCE.tickRate;
const M = BALANCE.match;

export class MatchController {
  phase: MatchPhase = 'lobby';
  phaseTime: number = M.lobby;
  matchNumber = 1;
  sim: Simulation | null = null;
  lastResults: MatchResult[] | null = null;
  private clients = new Map<string, Client>();
  private rng: Rng;
  private events: GameEvent[] = [];
  /** called once per finished match (for tests / persistence) */
  onMatchEnd: ((sim: Simulation, results: MatchResult[]) => void) | null = null;

  mode: GameMode;
  map: MapId;

  selectMap(value: unknown) {
    this.map = resolveMap(value);
    if (this.sim) this.sim.map = this.map;
  }

  selectMode(requested: GameMode) {
    const mode = resolveMode(requested);
    if (mode === this.mode) return;
    this.mode = mode;
    this.sim = null;
    this.lastResults = null;
    this.matchNumber++;
    this.phase = 'lobby';
    this.phaseTime = this.opts.lobby ?? M.lobby;
  }

  constructor(seed = 12345, private opts: { lobby?: number; map?: MapId; mode?: GameMode } = {}) {
    this.map = resolveMap(opts.map);
    this.mode = resolveMode(opts.mode);
    this.rng = new Rng(seed);
    this.phaseTime = opts.lobby ?? M.lobby;
  }

  // ---------------------------------------------------------------- clients
  join(clientId: string, cfg: JoinConfig) {
    if (cfg?.map !== undefined) this.selectMap(cfg.map);
    const clean: JoinConfig = {
      name: sanitizeName(cfg?.name),
      cosmetics: {
        character: CHARACTER_IDS.includes(cfg?.cosmetics?.character) ? cfg.cosmetics.character : 'ranger',
        tint: Math.max(0, Math.min(7, Math.floor(Number(cfg?.cosmetics?.tint) || 0))),
        backpack: Math.max(0, Math.min(7, Math.floor(Number(cfg?.cosmetics?.backpack) || 0))),
      },
      personality: PERSONALITIES.includes(cfg?.personality) ? cfg.personality : 'balanced',
      control: cfg?.control === 'ai' ? 'ai' : 'manual',
    };
    const c = this.clients.get(clientId);
    if (c) { c.cfg = clean; c.connected = true; return; }
    this.clients.set(clientId, { id: clientId, cfg: clean, connected: true, fighterId: null, matchNumber: -1 });
  }
  leave(clientId: string) {
    const c = this.clients.get(clientId); if (!c) return;
    if (this.sim && c.fighterId !== null && c.matchNumber === this.matchNumber) this.sim.release(c.fighterId);
    this.clients.delete(clientId);
  }
  /** connection dropped (may reconnect): AI takes over after SIM.disconnectTimeout via missing inputs */
  disconnect(clientId: string) { this.setConnected(clientId, false); }
  reconnect(clientId: string) { this.setConnected(clientId, true); }
  private setConnected(clientId: string, connected: boolean) {
    const c = this.clients.get(clientId);
    if (!c) return;
    c.connected = connected;
    const id = this.fighterOf(clientId);
    if (id !== null) this.sim!.setConnected(id, connected);
  }
  /** fighter id of this client in the current match, else null (queued / spectating) */
  fighterOf(clientId: string): number | null {
    const c = this.clients.get(clientId);
    if (!c || !this.sim || c.matchNumber !== this.matchNumber || c.fighterId === null) return null;
    return c.fighterId;
  }
  input(clientId: string, input: FighterInput) {
    const fid = this.fighterOf(clientId); const c = this.clients.get(clientId);
    if (fid === null || !this.sim || !c || !c.connected) return;
    if (this.phase !== 'deploy' && this.phase !== 'battle' && this.phase !== 'final') return;
    this.sim.submitInput(fid, input);
  }
  setControl(clientId: string, mode: ControlMode): boolean {
    const c = this.clients.get(clientId); if (!c) return false;
    c.cfg.control = mode === 'ai' ? 'ai' : 'manual';
    const fid = this.fighterOf(clientId);
    if (fid === null || !this.sim) return true; // preference for next match
    return this.sim.setControl(fid, c.cfg.control);
  }
  get humanCount(): number { let n = 0; for (const c of this.clients.values()) if (c.connected) n++; return n; }
  humansInMatch(): number {
    let n = 0; for (const c of this.clients.values()) if (c.connected && c.matchNumber === this.matchNumber && c.fighterId !== null) n++; return n;
  }

  // ---------------------------------------------------------------- tick
  /** advance one fixed tick; returns events produced */
  step(): GameEvent[] {
    this.events = [];
    switch (this.phase) {
      case 'lobby':
        this.phaseTime -= DT;
        if (this.phaseTime <= 0) { this.buildMatch(); this.setPhase('prep', M.prep); }
        break;
      case 'prep':
        this.phaseTime -= DT;
        if (this.phaseTime <= 0) this.setPhase('deploy', this.sim!.flight.duration);
        break;
      case 'deploy':
      case 'battle': case 'final': {
        const sim = this.sim!;
        this.events.push(...sim.step(DT));
        if (this.phase === 'deploy') {
          this.phaseTime = sim.flight.duration - sim.flight.elapsed;
          if (this.phaseTime <= 0) this.setPhase('battle', 0);
        }
        if (this.phase === 'battle' && sim.zone.lastStage) this.setPhase('final', 0);
        if (sim.ended) {
          this.lastResults = sim.results();
          this.onMatchEnd?.(sim, this.lastResults);
          this.setPhase('complete', SIM.completeTime);
        }
        break;
      }
      case 'complete':
        this.phaseTime -= DT;
        if (this.phaseTime <= 0) this.setPhase('results', M.results);
        break;
      case 'results':
        this.phaseTime -= DT;
        if (this.phaseTime <= 0) { this.sim = null; this.matchNumber++; this.setPhase('lobby', this.opts.lobby ?? M.lobby); }
        break;
    }
    return this.events;
  }

  private setPhase(p: MatchPhase, t: number) { this.phase = p; this.phaseTime = t; this.events.push({ t: 'phase', phase: p }); }

  private buildMatch() {
    const seed = (this.rng.next() * 0xffffffff) >>> 0;
    const r = new Rng(seed ^ 0xabcdef);
    const humans = [...this.clients.values()].filter((c) => c.connected).slice(0, BALANCE.fighters);
    const roster: RosterEntry[] = [];
    for (const c of humans) roster.push({ name: c.cfg.name, owner: 'human', control: c.cfg.control, personality: c.cfg.personality, cosmetics: { ...c.cfg.cosmetics }, clientId: c.id });
    const names = botNames(r, BALANCE.fighters - roster.length);
    let k = 0;
    while (roster.length < BALANCE.fighters) {
      roster.push({
        name: names[k++], owner: 'filler', control: 'ai', personality: r.pick(PERSONALITIES),
        cosmetics: { character: r.pick(CHARACTER_IDS), tint: r.int(0, 3), backpack: r.int(0, 2) },
      });
    }
    // shuffle so humans don't always get the lowest ids (lowest id wins final tiebreak)
    const order = r.shuffle(roster.map((_, i) => i));
    const shuffled = this.mode === 'solo' ? order.map((i) => roster[i]) : roster;
    this.sim = new Simulation({ seed, map: this.map, matchNumber: this.matchNumber, mode: this.mode, roster: shuffled });
    for (const c of humans) {
      c.matchNumber = this.matchNumber;
      c.fighterId = shuffled.findIndex((e) => e.clientId === c.id);
    }
  }

  snapshot(): MatchSnapshot {
    if (this.sim) return this.sim.snapshot(this.phase, Math.max(0, this.phaseTime), this.humanCount);
    return emptySnapshot(this.matchNumber, this.phase, Math.max(0, this.phaseTime), this.humanCount, this.mode, this.map);
  }
}

export function emptySnapshot(matchNumber: number, phase: MatchPhase, phaseTime: number, humanCount: number, mode: GameMode = 'solo', map: MapId = 'winter'): MatchSnapshot {
  const r = BALANCE.zone.initialRadius, s0 = BALANCE.zone.stages[0];
  return {
    map, flight: null, mode, winnerTeam: null, matchNumber, phase, phaseTime, time: 0, fighters: [], loot: [], openedCrates: [],
    zone: copyZone({ center: { x: 0, z: 0 }, radius: r, nextCenter: { x: 0, z: 0 }, nextRadius: s0.radius, stage: 0, shrinking: false, timeToNext: mode === 'apocalypse' ? BALANCE.apocalypse.firstWait : s0.wait, dps: s0.dps }),
    aliveCount: 0, humanCount, winner: null,
  };
}
