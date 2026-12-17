// What an AI brain is allowed to read. Brains must only *use* other fighters through perception
// (range + line of sight / hearing) — see brain.ts. They never mutate any of this.
import type { PathContext } from '../nav';
import type { GameMode, FighterState, GameEvent, LootItem, Vec2, ZoneState } from '../../shared/types';

export interface HeardShot { time: number; shooter: number; from: Vec2; to: Vec2 }

export interface AiWorld {
  mode: GameMode;
  time: number;
  self: FighterState;
  fighters: readonly FighterState[];
  loot: readonly LootItem[];
  openedCrates: ReadonlySet<number>;
  zone: ZoneState; // public information (shown on every player's HUD)
  shots: readonly HeardShot[]; // recent gunshots (brains only use those within hearRange)
  events: readonly GameEvent[];
  paths: PathContext; // shared path cache/budget for this match (not game information) // previous tick's events (brains only use damage to themselves + visible shots)
}
