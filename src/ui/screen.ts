// Shared context handed to every screen.
import type { ArenaLink } from '../render/contracts';
import type { GameEvent, MatchSnapshot } from '../shared/types';
import type { AudioManager } from '../audio/audio';
import type { Profile, Settings } from './store';
import type { ScreenId, UIOptions } from './types';

export interface Ctx {
  link: ArenaLink;
  opts: UIOptions;
  settings: Settings;
  profile: Profile;
  audio: AudioManager;
  touch: boolean;
  go(s: ScreenId): void;
  openSettings(): void;
  saveProfile(): void;
  saveSettings(): void;
  /** Queue for the next match with the saved profile. */
  join(): void;
  queued: boolean;
  /** Start the guided training scenario (opts.onStartTraining, or ?training=1). */
  startTraining(): void;
  /** Spectate target (null = director's choice). */
  follow: number | null;
  setFollow(id: number | null): void;
}

export interface Screen {
  el: HTMLElement;
  enter?(): void;
  leave?(): void;
  update?(dt: number, snap: MatchSnapshot): void;
  onEvents?(evs: GameEvent[], snap: MatchSnapshot): void;
}

/** Honest arena status pieces from the snapshot only. */
export function arenaStatus(link: ArenaLink, s: MatchSnapshot): { live: boolean; parts: string[] } {
  const parts: string[] = [link.offline ? 'Offline arena' : 'Live arena'];
  const n = `Match ${s.matchNumber}`;
  switch (s.phase) {
    case 'lobby': parts.push(`${n} starts in ${Math.ceil(s.phaseTime)}s`); break;
    case 'prep': case 'deploy': parts.push(`${n} deploying`); break;
    case 'battle': case 'final': parts.push(n, `${s.aliveCount} alive`); break;
    default: parts.push(`${n} finished`);
  }
  return { live: !link.offline, parts };
}
