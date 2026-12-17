import type { GameMode } from '../shared/types';
import { resolveMode } from '../shared/features';
// Runs the authoritative MatchController on a fixed-step clock and emits one message per tick.
// Used inside the Web Worker (arena.worker.ts) and, as a fallback, directly on the main thread.
// Pure TS (no DOM) — the same loop can run in Node for a future server.
import { BALANCE } from '../shared/balance';
import type { ControlMode, FighterInput, GameEvent, MatchResult, MatchSnapshot } from '../shared/types';
import { MatchController } from '../sim/match';
import type { JoinConfig } from '../sim/match';
import { getNav } from '../sim/nav';

export type HostCommand =
  | { t: 'map'; map: import('../shared/theme').MapId }
  | { t: 'join'; cfg: JoinConfig }
  | { t: 'mode'; mode: GameMode }
  | { t: 'leave' }
  | { t: 'input'; input: FighterInput }
  | { t: 'control'; mode: ControlMode }
  | { t: 'stop' };

export interface TickMessage {
  t: 'tick';
  /** snapshot; `loot` is null when unchanged since the previous message (receiver keeps its copy) */
  snap: Omit<MatchSnapshot, 'loot'> & { loot: MatchSnapshot['loot'] | null };
  events: GameEvent[];
  localFighterId: number | null;
  /** final standings, sent once when a match completes */
  results: MatchResult[] | null;
  /** host-side cost of this tick in ms (for perf overlays) */
  tickMs: number;
}

const LOCAL = 'local';

export class ArenaHost {
  readonly mc: MatchController;
  private timer: ReturnType<typeof setInterval> | null = null;
  private acc = 0;
  private last = 0;
  private lootRef: unknown = null;
  private lootPhase = '';
  private resultsSent = -1;

  constructor(private emit: (m: TickMessage) => void, seed = (Date.now() ^ 0x5bd1e995) >>> 0) {
    this.mc = new MatchController(seed);
    getNav(); // build the walk grid up front (during the lobby), not at match start
  }

  handle(c: HostCommand) {
    switch (c.t) {
      case 'map': this.mc.selectMap(c.map); break;
      case 'join': this.mc.join(LOCAL, c.cfg); break;
      case 'mode': this.mc.selectMode(resolveMode(c.mode)); break;
      case 'leave': this.mc.leave(LOCAL); break;
      case 'input': this.mc.input(LOCAL, c.input); break;
      case 'control': this.mc.setControl(LOCAL, c.mode); break;
      case 'stop': this.stop(); break;
    }
  }

  start() {
    if (this.timer) return;
    const step = 1000 / BALANCE.tickRate;
    this.last = now();
    this.timer = setInterval(() => {
      const t = now();
      this.acc += t - this.last; this.last = t;
      if (this.acc > step * 5) this.acc = step * 5; // never spiral; drop time instead
      while (this.acc >= step) { this.acc -= step; this.tick(); }
    }, step / 2);
  }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }

  /** advance exactly one tick and emit (also used by tests / manual stepping) */
  tick() {
    const t0 = now();
    const events = this.mc.step();
    const snap = this.mc.snapshot();
    const lootChanged = snap.loot !== this.lootRef || snap.phase !== this.lootPhase;
    this.lootRef = snap.loot; this.lootPhase = snap.phase;
    let results: MatchResult[] | null = null;
    if ((snap.phase === 'complete' || snap.phase === 'results') && this.mc.lastResults && this.resultsSent !== snap.matchNumber) {
      results = this.mc.lastResults; this.resultsSent = snap.matchNumber;
    }
    this.emit({ t: 'tick', snap: { ...snap, loot: lootChanged ? snap.loot : null }, events, localFighterId: this.mc.fighterOf(LOCAL), results, tickMs: now() - t0 });
  }
}

function now(): number { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }
