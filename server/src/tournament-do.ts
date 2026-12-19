import {
  TOURNAMENT_ID, TOURNAMENT_NAME, TOURNAMENT_REGISTRATION_DEADLINE, TOURNAMENT_SCORING_TIERS, TOURNAMENT_TOTAL_GAMES,
  TOURNAMENT_MAX_PLAYERS_PER_MATCH, computeEntryScores, normalizeDisplayName,
  normalizeXHandle, pointsForPlacement, sortTournamentEntries, validateSolanaWallet,
  type PublicTournamentEntry, type TournamentApiResponse,
} from '../../src/shared/tournament';

type StoredTournamentEntry = Pick<PublicTournamentEntry,
  'id' | 'displayName' | 'xHandle' | 'registeredAt' | 'games'> & { wallet: string | null };

function publicEntry({ id, displayName, xHandle, registeredAt, games }: StoredTournamentEntry): PublicTournamentEntry {
  return { id, displayName, xHandle, registeredAt, games, ...computeEntryScores(games) };
}

const leaderboard = (entries: StoredTournamentEntry[]) => sortTournamentEntries(entries.map(publicEntry));
const error = (message: string, status = 400) => Response.json({ error: message }, { status });
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export class TournamentDO {
  constructor(private state: DurableObjectState, private env: Env) {}

  private async load() {
    return await this.state.storage.get<StoredTournamentEntry[]>('entries') ?? [];
  }

  async fetch(req: Request): Promise<Response> {
    const { pathname } = new URL(req.url);
    // Registration is open unless explicitly closed with TOURNAMENT_REGISTRATION_OPEN = 'false'.
    const registrationOpen = this.env.TOURNAMENT_REGISTRATION_OPEN !== 'false';
    if (pathname === '/api/tournament' && req.method === 'GET') {
      const entries = leaderboard(await this.load());
      const played = Array.from({ length: TOURNAMENT_TOTAL_GAMES }, (_, i) =>
        entries.some(entry => entry.games[i] !== null));
      const status = played.every(Boolean) ? 'completed' : played.some(Boolean) ? 'live'
        : registrationOpen ? 'registration_open' : 'coming_soon';
      return Response.json({
        id: TOURNAMENT_ID, name: TOURNAMENT_NAME, status, registrationOpen,
        registrationDeadline: TOURNAMENT_REGISTRATION_DEADLINE,
        totalGames: TOURNAMENT_TOTAL_GAMES, scoring: TOURNAMENT_SCORING_TIERS,
        totalRegistered: entries.length, entries,
      } satisfies TournamentApiResponse);
    }

    const register = pathname === '/api/tournament/register';
    const record = pathname === '/api/tournament/record-game';
    const remove = pathname.match(/^\/api\/tournament\/entries\/([^/]+)$/);
    if (!register && !record && !remove && pathname !== '/api/tournament') return error('Not found', 404);
    if (pathname === '/api/tournament' || req.method !== (remove ? 'DELETE' : 'POST')) {
      return error('Method not allowed', 405);
    }

    if (register) {
      if (!registrationOpen) return error('Tournament registration is not open yet', 403);
    } else {
      const secret = this.env.TOURNAMENT_ADMIN_SECRET;
      if (!secret) return error('Tournament admin is not configured', 503);
      if (req.headers.get('Authorization') !== 'Bearer ' + secret &&
          req.headers.get('X-Tournament-Admin') !== secret) return error('Unauthorized', 401);
    }

    if (remove) {
      const entries = await this.load();
      const remaining = entries.filter(entry => entry.id !== remove[1]);
      if (remaining.length === entries.length) return error('Entry not found', 404);
      await this.state.storage.put('entries', remaining);
      return Response.json({ ok: true, totalRegistered: remaining.length });
    }

    // Finish request I/O before the storage read/write pair so DO input gates serialize edits.
    const body: unknown = await req.json().catch(() => null);
    if (!isObject(body)) return error('Expected a JSON object');
    if (register) return this.register(body);
    return this.recordGame(body.gameNumber, body.placements);
  }

  private async register(body: Record<string, unknown>) {
    if (typeof body.displayName !== 'string') return error('Player name is required');
    if (body.xHandle != null && typeof body.xHandle !== 'string') return error('Invalid X handle');
    if (body.wallet != null && typeof body.wallet !== 'string') return error('Invalid wallet address');
    let displayName, xHandle, wallet;
    try {
      displayName = normalizeDisplayName(body.displayName);
      xHandle = normalizeXHandle(body.xHandle);
      wallet = validateSolanaWallet(body.wallet);
    } catch (e) {
      return error(e instanceof Error ? e.message : 'Invalid registration');
    }

    const entries = await this.load();
    if (entries.some(e => e.displayName.toLowerCase() === displayName.toLowerCase())) {
      return error('Player name already registered', 409);
    }
    if (xHandle && entries.some(e => e.xHandle?.toLowerCase() === xHandle.toLowerCase())) {
      return error('X handle already registered', 409);
    }
    const entry: StoredTournamentEntry = {
      id: crypto.randomUUID(), displayName, xHandle, wallet, registeredAt: new Date().toISOString(),
      games: Array(TOURNAMENT_TOTAL_GAMES).fill(null),
    };
    entries.push(entry);
    await this.state.storage.put('entries', entries);
    return Response.json({ ok: true, entry: publicEntry(entry), totalRegistered: entries.length }, { status: 201 });
  }

  private async recordGame(gameNumber: unknown, placements: unknown) {
    if (typeof gameNumber !== 'number' || !Number.isInteger(gameNumber) ||
        gameNumber < 1 || gameNumber > TOURNAMENT_TOTAL_GAMES) return error('Invalid game number');
    if (!Array.isArray(placements) || !placements.length || placements.length > TOURNAMENT_MAX_PLAYERS_PER_MATCH) {
      return error('Provide 1–32 placements');
    }
    const entries = await this.load();
    const updates = new Map<string, number>();
    for (const item of placements) {
      if (!isObject(item) || typeof item.rank !== 'number' || !pointsForPlacement(item.rank)) {
        return error('Rank must be an integer from 1 to 32');
      }
      const name = typeof item.displayName === 'string' ? item.displayName.trim().replace(/ +/g, ' ').toLowerCase() : '';
      const entry = entries.find(e => item.entryId != null ? e.id === item.entryId : e.displayName.toLowerCase() === name);
      if (!entry) return error('Unknown tournament entry');
      if (updates.has(entry.id)) return error('Duplicate player in placements');
      updates.set(entry.id, item.rank);
    }
    const index = gameNumber - 1;
    const ranks = new Set<number>();
    for (const entry of entries) {
      const rank = updates.get(entry.id) ?? entry.games[index];
      if (rank === null) continue;
      if (ranks.has(rank)) return error('Duplicate rank in game');
      ranks.add(rank);
    }
    for (const entry of entries) entry.games[index] = updates.get(entry.id) ?? entry.games[index];
    await this.state.storage.put('entries', entries);
    return Response.json({ ok: true, gameNumber, updatedCount: updates.size, entries: leaderboard(entries) });
  }
}
