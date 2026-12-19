import type { GameMode } from './types';

export type ModeRelease = 'hidden' | 'teaser' | 'enabled';
export const MODE_RELEASE: Record<GameMode, ModeRelease> = {
  solo: 'enabled',
  squads: 'teaser',
  apocalypse: 'teaser',
};

const env = (import.meta as ImportMeta & { env?: Record<string, string> }).env ?? {};
let preview = env.VITE_ENABLE_MODE_PREVIEW === 'true';
export function setModePreviewForTests(on: boolean) { preview = on; }

export function isModePlayable(mode: GameMode): boolean {
  return typeof mode === 'string' && Object.hasOwn(MODE_RELEASE, mode) && (preview || MODE_RELEASE[mode] === 'enabled');
}
export function resolveMode(mode?: GameMode): GameMode {
  return mode && isModePlayable(mode) ? mode : 'solo';
}

// Online Multiplayer release gate. 'teaser' keeps the connection panel visible but locks
// "Online Multiplayer" as a Coming Soon button and forces offline-vs-AI play everywhere.
export const MULTIPLAYER_RELEASE: ModeRelease = 'teaser';
let multiplayerPreview = env.VITE_ENABLE_MULTIPLAYER_PREVIEW === 'true';
export function setMultiplayerPreviewForTests(on: boolean) { multiplayerPreview = on; }
export function isMultiplayerEnabled(): boolean {
  return multiplayerPreview || MULTIPLAYER_RELEASE === 'enabled';
}

export const modeMeta = {
  solo: { name: 'Solo Royale', description: '32 fighters. Last one standing wins.', tag: '' },
  squads: { name: 'Team Games', description: 'Eight squads of four fight for the island.', tag: 'Coming Soon' },
  apocalypse: { name: 'Christmas Apocalypse', description: 'Eight survivors face the horde in a four-minute blizzard.', tag: 'Coming Soon' },
};

export const TOURNAMENT_RELEASE: ModeRelease = 'enabled';
let tournamentPreview = env.VITE_ENABLE_TOURNAMENT_PREVIEW === 'true';
export function setTournamentPreviewForTests(on: boolean) { tournamentPreview = on; }
export function isTournamentEnabled(): boolean {
  return tournamentPreview || TOURNAMENT_RELEASE === 'enabled';
}
