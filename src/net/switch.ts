import type { ArenaLink } from '../render/contracts';
import type { MapId } from '../shared/theme';
import type { ControlMode, FighterInput, GameMode } from '../shared/types';
import type { JoinConfig } from '../sim/match';
import { LocalArena } from './local';
import { OnlineArena, type Status } from './online';

export class SwitchableArena implements ArenaLink {
  private link: LocalArena | OnlineArena;
  private events = new Set<Parameters<ArenaLink['onEvents']>[0]>();
  private changes = new Set<(status: Status) => void>();
  private resets = new Set<() => void>();

  constructor(map: MapId = 'winter') {
    this.link = new LocalArena();
    this.link.selectMap(map);
    this.listen();
  }

  private listen() {
    this.link.onEvents((ev, snap) => { for (const cb of this.events) cb(ev, snap); });
    const online = this.online;
    online?.onStatus(s => {
      if (online === this.link) for (const cb of this.changes) cb(s);
    });
  }
  switchTo(room: string | null, map: MapId) {
    const next = room ? new OnlineArena({ room, map }) : new LocalArena();
    if (next.offline) next.selectMap(map);
    const old = this.link;
    this.link = next;
    old.leave();
    old.dispose();
    this.listen();
    for (const cb of this.resets) cb();
    for (const cb of this.changes) cb(this.status);
  }

  get online() { return this.link.offline ? null : this.link; }
  get status() { return this.online?.status ?? 'closed'; }
  get offline() { return this.link.offline; }
  get localFighterId() { return this.link.localFighterId; }
  get tickMs() { return this.link.tickMs; }
  get ready() { return this.link.ready; }
  latest() { return this.link.latest(); }
  previous() { return this.link.previous(); }
  results() { return this.link.results(); }
  join(cfg: JoinConfig) { this.link.join(cfg); }
  leave() { this.link.leave(); }
  setControl(mode: ControlMode) { this.link.setControl(mode); }
  selectMode(mode: GameMode) { this.link.selectMode(mode); }
  selectMap(map: MapId) { this.link.selectMap(map); }
  sendInput(input: FighterInput) { this.link.sendInput(input); }
  onEvents(cb: Parameters<ArenaLink['onEvents']>[0]) { this.events.add(cb); }
  onStatus(cb: (status: Status) => void) { this.changes.add(cb); }
  onReset(cb: () => void) { this.resets.add(cb); }
  dispose() { this.link.dispose(); this.events.clear(); this.changes.clear(); this.resets.clear(); }
}
