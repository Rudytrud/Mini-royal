export const TOURNAMENT_ID = 'overrun-series-1';
export const TOURNAMENT_NAME = 'OVERRUN 5-Game Tournament';
export const TOURNAMENT_TOTAL_GAMES = 5;
export const TOURNAMENT_MAX_PLAYERS_PER_MATCH = 32;
export const TOURNAMENT_REGISTRATION_DEADLINE = 'Monday, Dec 21 (12/21)';

export const TOURNAMENT_SCORING_TIERS = [
  { from: 1, to: 1, points: 25 },
  { from: 2, to: 2, points: 18 },
  { from: 3, to: 3, points: 15 },
  { from: 4, to: 4, points: 12 },
  { from: 5, to: 5, points: 10 },
  { from: 6, to: 6, points: 8 },
  { from: 7, to: 7, points: 6 },
  { from: 8, to: 8, points: 5 },
  { from: 9, to: 12, points: 3 },
  { from: 13, to: 16, points: 2 },
  { from: 17, to: TOURNAMENT_MAX_PLAYERS_PER_MATCH, points: 1 },
] as const;

export const TOURNAMENT_SCORING: Readonly<Record<number, number>> = Object.fromEntries(
  TOURNAMENT_SCORING_TIERS.flatMap(({ from, to, points }) =>
    Array.from({ length: to - from + 1 }, (_, i) => [from + i, points])),
);

export function pointsForPlacement(rank: number | null | undefined): number {
  return rank != null && Number.isInteger(rank) ? TOURNAMENT_SCORING[rank] ?? 0 : 0;
}

export function normalizeDisplayName(raw: string): string {
  const name = typeof raw === 'string' ? raw.trim().replace(/ +/g, ' ') : '';
  if (!/^[A-Za-z0-9 _.\-]{2,24}$/.test(name)) {
    throw new Error('Player name must be 2–24 characters using letters, numbers, spaces, _, - or .');
  }
  return name;
}

export function normalizeXHandle(raw?: string | null): string | null {
  if (raw == null || (typeof raw === 'string' && !raw.trim())) return null;
  const handle = typeof raw === 'string' ? raw.trim().replace(/^@/, '') : '';
  if (!/^[A-Za-z0-9_]{1,15}$/.test(handle)) {
    throw new Error('X handle must contain 1–15 letters, numbers or underscores.');
  }
  return handle;
}

export function validateSolanaWallet(raw?: string | null): string | null {
  if (raw == null || (typeof raw === 'string' && !raw.trim())) return null;
  const wallet = typeof raw === 'string' ? raw.trim() : '';
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) {
    throw new Error('Enter a valid Solana wallet address (32–44 base58 characters).');
  }
  return wallet;
}

export interface PublicTournamentEntry {
  id: string;
  displayName: string;
  xHandle: string | null;
  registeredAt: string;
  games: (number | null)[];
  pointsByGame: number[];
  totalPoints: number;
  bestFinish: number | null;
}

export function computeEntryScores(games: (number | null)[]) {
  const pointsByGame = Array.from({ length: TOURNAMENT_TOTAL_GAMES }, (_, i) => pointsForPlacement(games[i]));
  const totalPoints = pointsByGame.reduce((sum, points) => sum + points, 0);
  const finishes = games.filter((_, i) => pointsByGame[i] > 0) as number[];
  return { pointsByGame, totalPoints, bestFinish: finishes.length ? Math.min(...finishes) : null };
}

export function sortTournamentEntries(entries: PublicTournamentEntry[]) {
  return [...entries].sort((a, b) =>
    b.totalPoints - a.totalPoints ||
    (a.bestFinish ?? Infinity) - (b.bestFinish ?? Infinity) ||
    a.registeredAt.localeCompare(b.registeredAt));
}

export interface TournamentApiResponse {
  id: string;
  name: string;
  status: 'coming_soon' | 'registration_open' | 'live' | 'completed';
  registrationOpen: boolean;
  registrationDeadline?: string;
  totalGames: typeof TOURNAMENT_TOTAL_GAMES;
  scoring: typeof TOURNAMENT_SCORING_TIERS;
  totalRegistered: number;
  entries: PublicTournamentEntry[];
}
