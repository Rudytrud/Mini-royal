// Public option/handle types for the Mini Royale UI layer (src/ui). See index.ts for wiring notes.
import type { ArenaLink, Quality } from '../render/contracts';
import type { GameMode, Cosmetics, Vec2 } from '../shared/types';

export type ScreenId =
  | 'menu' | 'lobby' | 'hud' | 'results' | 'spectate' | 'broadcast' | 'settings' | 'leaderboard';

/** Returned (optionally) by mountFighterPreview so the UI can push cosmetic changes / clean up. */
export interface FighterPreviewHandle {
  update(cosmetics: Cosmetics): void;
  dispose(): void;
}

export interface UIOptions {
  /** Element the UI mounts into. Should sit above the WebGL canvas (position: relative/fixed, full-viewport). */
  root: HTMLElement;
  /** Match connection. Previews may supply just the base ArenaLink. */
  link: ArenaLink;
  arena?: import('../net/switch').SwitchableArena;
  onGameMode?: (mode: GameMode) => void;
  /** Screen pixel (clientX/Y) → ground point on the island, or null. Used for mouse aim and camera-relative WASD. */
  screenToGround: (px: number, py: number) => Vec2 | null;
  /**
   * Mount a live rotating 3D fighter preview into `el` (lobby, menu, results winner card).
   * Called once per container; may return a handle to receive cosmetic updates. Optional.
   */
  mountFighterPreview?: (el: HTMLElement, cosmetics: Cosmetics) => FighterPreviewHandle | void;
  /** Graphics preset changed in Settings (also fired once at start with the saved value). */
  onQualityChange?: (q: Quality) => void;
  /** World point the minimap should centre on when spectating (camera focus). Defaults to the followed fighter. */
  getMinimapFocus?: () => Vec2 | null;
  /** 'game' (default) = menu → lobby → match flow. 'broadcast' = 16:9 capture overlay only, no input. */
  mode?: 'game' | 'broadcast';
  /** Fighter the automated director/camera is featuring (broadcast + auto spectate). */
  getFeaturedFighter?: () => number | null;
  /** UI changed screen — the orchestrator should switch camera mode (menu / player / spectate / broadcast). */
  onScreenChange?: (screen: ScreenId) => void;
  /** Spectator picked a fighter to follow (null = let the director choose). */
  onSpectateTarget?: (fighterId: number | null) => void;
  /** 'auto' detects coarse pointers. Preview pages force 'touch' / 'desktop'. */
  inputMode?: 'auto' | 'touch' | 'desktop';
  /** Initial screen (default 'menu', or 'broadcast' in broadcast mode). */
  initialScreen?: ScreenId;
}

export interface UIHandle {
  readonly screen: ScreenId;
  show(screen: ScreenId): void;
  /** Open/close the settings overlay without leaving the current screen (match keeps running). */
  toggleSettings(open?: boolean): void;
  /** Fighter currently followed by spectate UI (or local fighter in a match). */
  readonly followedFighter: number | null;
  destroy(): void;
}
