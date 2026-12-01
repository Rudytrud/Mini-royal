// Contract between the training scenario (src/net/training.ts, sim side) and the UI overlay (src/ui/**).
// Training runs as its own page mode: index.html?training=1 → main.ts creates a TrainingArena instead of the
// LocalArena and passes mode 'training' to the UI. It is a private, offline, single-human scenario on the real
// island. It never touches the continuous public arena, stats, or leaderboards.
import type { ArenaLink } from '../render/contracts';
import type { Vec2 } from '../shared/types';

export type TrainingStepId =
  | 'move' | 'pickup_weapon' | 'open_chest' | 'collect' | 'shoot_dummies' | 'reload'
  | 'dodge' | 'heal' | 'ai_mode' | 'bots' | 'done';

export interface TrainingStepState {
  id: TrainingStepId;
  title: string; // short, e.g. "Pick up a weapon"
  /** instruction text; the UI picks the variant for the current input mode */
  touch: string; // e.g. "Walk up to the glowing rifle and tap the Pick up card."
  desktop: string; // e.g. "Walk up to the glowing rifle and press E."
  /** optional live progress, e.g. "1/2 dummies" */
  progress?: string;
  status: 'pending' | 'active' | 'done' | 'skipped';
}

export interface TrainingLink extends ArenaLink {
  readonly training: true;
  steps(): TrainingStepState[];
  /** index into steps() of the active step (steps().length when finished) */
  current(): number;
  /** world-space target to highlight for the active step (move marker, weapon, chest, dummies...) or null */
  marker(): Vec2 | null;
  /** fires whenever the step list/progress changes */
  onStep(cb: () => void): void;
  skipStep(): void;
  restart(): void;
  readonly finished: boolean;
}

export function isTrainingLink(l: ArenaLink): l is TrainingLink {
  return (l as Partial<TrainingLink>).training === true;
}
