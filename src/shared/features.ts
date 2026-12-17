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

export const modeMeta = {
  solo: { name: 'Solo Royale', description: '32 fighters. Last one standing wins.', tag: '' },
  squads: { name: 'Team Games', description: 'Eight squads of four fight for the island.', tag: 'Coming Soon' },
  apocalypse: { name: 'Christmas Apocalypse', description: 'Eight survivors face the horde in a four-minute blizzard.', tag: 'Coming Soon' },
};
