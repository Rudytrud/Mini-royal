// Public option/handle types for the Mini Royale UI layer (src/ui). See index.ts for wiring notes.
import type { ArenaLink, Quality } from '../render/contracts';
import type { Cosmetics, Vec2 } from '../shared/types';

export type ScreenId =
  | 'menu' | 'lobby' | 'hud' | 'results' | 'spectate' | 'broadcast' | 'settings' | 'leaderboard' | 'howto';

/** Returned (optionally) by mountFighterPreview so the UI can push cosmetic changes / clean up. */
export interface FighterPreviewHandle {
  update(cosmetics: Cosmetics): void;
  dispose(): void;
}

export interface UIOptions {
  /** Element the UI mounts into. Should sit above the WebGL canvas (position: relative/fixed, full-viewport). */
  root: HTMLElement;
  /** Match connection (local offline arena now, server later). */
  link: ArenaLink;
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
  /**
   * 'game' (default) = menu → lobby → match flow. 'broadcast' = 16:9 capture overlay only, no input.
   * 'training' = straight to the HUD with the training step card (also implied when isTrainingLink(link)).
   */
  mode?: 'game' | 'broadcast' | 'training';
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
  /**
   * Menu / How to Play / first-run offer "Training" buttons call this. The orchestrator reloads with ?training=1.
   * Fallback when absent: navigate to `?training=1` on the current page.
   */
  onStartTraining?: () => void;
  /**
   * Training overlay: Exit Training ('menu'), the completion panel's "Play a real match" ('play') and
   * "Back to menu" ('menu'). Fallback when absent: navigate to the page without query string.
   */
  onExitTraining?: (next?: 'menu' | 'play') => void;
  /**
   * World point → viewport pixels (clientX/Y space) with `visible` = in front of the camera and inside the
   * viewport. Training uses it for the on-screen marker ring / edge arrow. Optional: no pointer without it.
   */
  worldToScreen?: (v: Vec2) => { x: number; y: number; visible: boolean };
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
