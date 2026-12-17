import type { GameMode } from '../shared/types';
// Offline local arena (ArenaLink). The authoritative simulation runs in a dedicated Web Worker;
// the main thread only receives snapshots + events at the tick rate and renders.
// This is NOT online multiplayer: `offline` is always true.
import type { ArenaLink } from '../render/contracts';
import type { ControlMode, Cosmetics, FighterInput, GameEvent, MatchResult, MatchSnapshot, Personality } from '../shared/types';
import { ArenaHost } from './host';
import type { HostCommand, TickMessage } from './host';
import { emptySnapshot } from '../sim/match';
import { BALANCE } from '../shared/balance';

export type ArenaMode = 'worker' | 'main';
export interface LocalArenaOptions {
  /** 'worker' (default) or 'main' (run the same sim on the main thread, e.g. no Worker support) */
  mode?: ArenaMode;
  seed?: number;
}

export class LocalArena implements ArenaLink {
  readonly offline = true;
  private _mode: ArenaMode;
  private opts: LocalArenaOptions;
  private lastMap: HostCommand | null = null;
  private lastMode: HostCommand | null = null;
  private lastJoin: HostCommand | null = null;
  private lastControl: HostCommand | null = null;
  private _localId: number | null = null;
  private snap: MatchSnapshot = emptySnapshot(1, 'lobby', BALANCE.match.lobby, 0);
  private prevSnap: MatchSnapshot = this.snap;
  private cbs: ((ev: GameEvent[], snap: MatchSnapshot) => void)[] = [];
  private worker: Worker | null = null;
  private host: ArenaHost | null = null;
  private lastSeq = 0;
  private _results: MatchResult[] | null = null;
  private _tickMs = 0;
  private gotFirst = false;

  constructor(opts: LocalArenaOptions = {}) {
    this.opts = opts;
    this._mode = opts.mode === 'main' || typeof Worker === 'undefined' ? 'main' : 'worker';
    if (this._mode === 'worker') {
      try {
        this.worker = new Worker(new URL('./arena.worker.ts', import.meta.url), { type: 'module' });
        this.worker.onmessage = (e: MessageEvent<TickMessage>) => this.receive(e.data);
        this.worker.onerror = () => { if (!this.gotFirst) this.fallbackToMain(); };
        this.worker.postMessage({ t: 'init', seed: opts.seed });
        setTimeout(() => { if (!this.gotFirst && this.worker) this.fallbackToMain(); }, 8000);
      } catch { this.fallbackToMain(); }
    } else this.startMain();
  }

  /** 'worker' or 'main' (main-thread fallback) */
  get mode(): ArenaMode { return this._mode; }

  private startMain() {
    this._mode = 'main';
    this.host = new ArenaHost((m) => this.receive(m), this.opts.seed);
    this.host.start();
  }
  /** worker failed to boot: run the identical simulation on the main thread, same object */
  private fallbackToMain() {
    this.worker?.terminate(); this.worker = null;
    this.startMain();
    if (this.lastMode) this.host!.handle(this.lastMode);
    if (this.lastJoin) this.host!.handle(this.lastJoin);
    if (this.lastMap) this.host!.handle(this.lastMap);
    if (this.lastControl) this.host!.handle(this.lastControl);
  }

  get localFighterId(): number | null { return this._localId; }
  /** latest authoritative snapshot */
  latest(): MatchSnapshot { return this.snap; }
  /** the snapshot before latest() (for renderer interpolation) */
  previous(): MatchSnapshot { return this.prevSnap; }
  /** final standings of the most recent completed match, or null */
  results(): MatchResult[] | null { return this._results; }
  /** host cost of the last tick (ms) */
  get tickMs(): number { return this._tickMs; }
  /** true once the first tick arrived (worker booted) */
  get ready(): boolean { return this.gotFirst; }

  join(cfg: { map?: import('../shared/theme').MapId; name: string; cosmetics: Cosmetics; personality: Personality; control: ControlMode }): void { this.send({ t: 'join', cfg }); }
  selectMap(map: import('../shared/theme').MapId) {
    this.lastMap = { t: 'map', map };
    this.send(this.lastMap);
  }
  selectMode(mode: GameMode) {
    this.lastMode = { t: 'mode', mode };
    this.send(this.lastMode);
  }
  leave(): void { this.send({ t: 'leave' }); }
  sendInput(input: FighterInput): void {
    // the authoritative side rejects non-increasing sequence numbers; normalize here so a UI that
    // forgets to bump seq still works locally
    const seq = Math.max(Number.isFinite(input.seq) ? input.seq : 0, this.lastSeq + 1);
    this.lastSeq = seq;
    this.send({ t: 'input', input: { ...input, seq } });
  }
  setControl(mode: ControlMode): void { this.send({ t: 'control', mode }); }
  /** called once per tick (events may be empty) with the new snapshot */
  onEvents(cb: (ev: GameEvent[], snap: MatchSnapshot) => void): void { this.cbs.push(cb); }

  dispose() {
    this.worker?.terminate(); this.worker = null;
    this.host?.stop(); this.host = null;
    this.cbs.length = 0;
  }

  private send(c: HostCommand) {
    if (c.t === 'join') this.lastJoin = c;
    if (c.t === 'leave') this.lastJoin = null;
    if (c.t === 'control') this.lastControl = c;
    if (this.worker) this.worker.postMessage(c);
    else this.host?.handle(c);
  }

  private receive(m: TickMessage) {
    if (m.t !== 'tick') return;
    this.gotFirst = true;
    const loot = m.snap.loot ?? this.snap.loot;
    this.prevSnap = this.snap;
    this.snap = { ...m.snap, loot } as MatchSnapshot;
    this._localId = m.localFighterId;
    this._tickMs = m.tickMs;
    if (m.results) this._results = m.results;
    for (const cb of this.cbs) cb(m.events, this.snap);
  }

}

/** Create the local arena (Worker by default, transparent main-thread fallback). */
export function createLocalArena(opts: LocalArenaOptions = {}): LocalArena {
  return new LocalArena(opts);
}
