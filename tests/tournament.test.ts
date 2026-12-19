import assert from 'node:assert/strict';
import worker, { TournamentDO } from '../server/src/worker';
import { isTournamentEnabled, setTournamentPreviewForTests } from '../src/shared/features';
import {
  TOURNAMENT_ID, TOURNAMENT_SCORING_TIERS, computeEntryScores, normalizeDisplayName,
  normalizeXHandle, pointsForPlacement, sortTournamentEntries, validateSolanaWallet,
} from '../src/shared/tournament';

const points = [25, 18, 15, 12, 10, 8, 6, 5, ...Array(4).fill(3), ...Array(4).fill(2), ...Array(16).fill(1)];
points.forEach((value, i) => assert.equal(pointsForPlacement(i + 1), value));
for (const rank of [0, -1, 33, 1.5, NaN, Infinity, null, undefined]) assert.equal(pointsForPlacement(rank), 0);

function entry(id: string, day: number, ...ranks: number[]) {
  const games = Array.from({ length: 5 }, (_, i) => ranks[i] ?? null);
  return { id, displayName: id, xHandle: null, registeredAt: new Date(day * 86400000).toISOString(),
    games, ...computeEntryScores(games) };
}
const sorted = sortTournamentEntries([
  entry('later', 3, 1), entry('two games', 1, 3, 5), entry('early', 2, 1),
  entry('idle', 1), entry('winner', 4, 2, 2),
]);
assert.deepEqual(sorted.map(e => e.id), ['winner', 'early', 'later', 'two games', 'idle']);
assert.equal(sorted[4].bestFinish, null);

assert.equal(normalizeDisplayName('  A_1   B-. '), 'A_1 B-.');
for (const name of ['', ' x ', 'a'.repeat(25), 'bad!', 'a\nb', '☃☃']) assert.throws(() => normalizeDisplayName(name));
assert.equal(normalizeXHandle(' @Ace_2 '), 'Ace_2');
for (const handle of ['@@name', 'bad-name', 'a'.repeat(16)]) assert.throws(() => normalizeXHandle(handle));
const wallet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZ';
assert.equal(validateSolanaWallet(' ' + wallet + ' '), wallet);
for (const bad of ['1'.repeat(31), 'a'.repeat(45), '0'.repeat(32)]) assert.throws(() => validateSolanaWallet(bad));
for (const empty of [null, undefined, ' ']) {
  assert.equal(normalizeXHandle(empty), null);
  assert.equal(validateSolanaWallet(empty), null);
}
// The tournament is released (registration open) by default.
assert.equal(isTournamentEnabled(), true);
setTournamentPreviewForTests(true);
assert.equal(isTournamentEnabled(), true);
setTournamentPreviewForTests(false);

async function integration() {
  const db = new Map<string, unknown>();
  const state = { storage: {
    async get<T>(key: string) { return structuredClone(db.get(key)) as T | undefined; },
    async put(key: string, value: unknown) { db.set(key, structuredClone(value)); },
  } };
  const env = {
    TOURNAMENT: {
      idFromName(name: string) { assert.equal(name, TOURNAMENT_ID); return name; },
      get(id: unknown) {
        assert.equal(id, TOURNAMENT_ID);
        // Recreate the object each time to exercise persistence across restarts.
        return new TournamentDO(state, env);
      },
    },
  } as Env;
  const origin = 'https://overrun.live';
  const bearer = { Authorization: 'Bearer admin' };
  const header = { 'X-Tournament-Admin': 'admin' };
  async function request(method: string, path: string, status: number, body?: unknown, headers = {}) {
    const response = await worker.fetch(new Request('https://worker.test/api/tournament' + path, {
      method, headers: { Origin: origin, 'Content-Type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }), env);
    const text = await response.text();
    assert.equal(response.status, status, method + ' ' + path + ' ' + text);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.doesNotMatch(text, /"wallet":/i);
    assert.ok(!text.includes(wallet));
    if (response.headers.get('Access-Control-Allow-Origin') === null) {
      assert.equal(status, 403);
      assert.deepEqual(headers, { Origin: 'https://overrun.live.evil.test' });
      return;
    }
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
    if (method === 'OPTIONS') {
      assert.equal(response.headers.get('Access-Control-Allow-Methods'), 'GET, POST, DELETE, OPTIONS');
      assert.equal(response.headers.get('Access-Control-Allow-Headers'), 'Content-Type, Authorization, X-Tournament-Admin');
      assert.equal(response.headers.get('Access-Control-Max-Age'), '86400');
      return;
    }
    return JSON.parse(text);
  }
  const get = () => request('GET', '', 200);
  const register = (status: number, body: unknown) => request('POST', '/register', status, body);
  await request('OPTIONS', '/register', 204);
  for (const method of ['OPTIONS', 'GET', 'POST']) {
    await request(method, '/register', 403, undefined, { Origin: 'https://overrun.live.evil.test' });
  }
  // Closed state is still reachable by explicitly setting the flag to 'false'.
  env.TOURNAMENT_REGISTRATION_OPEN = 'false';
  {
    const data = await get();
    assert.equal(data.status, 'coming_soon');
    assert.equal(data.registrationOpen, false);
    assert.deepEqual(data.scoring, TOURNAMENT_SCORING_TIERS);
    assert.equal((await register(403, '{')).error, 'Tournament registration is not open yet');
  }
  // Open by default when the flag is unset, and when explicitly 'true'.
  for (const flag of [undefined, 'true']) {
    env.TOURNAMENT_REGISTRATION_OPEN = flag;
    const data = await get();
    assert.equal(data.status, 'registration_open');
    assert.equal(data.registrationOpen, true);
    assert.equal(data.registrationDeadline, 'Monday, Dec 21 (12/21)');
  }
  for (const invalid of ['{', null, {}, { displayName: 5 }, { displayName: 'A' },
    { displayName: 'Ace', wallet: 'invalid' }, { displayName: 'Ace', xHandle: [] }]) {
    assert.ok((await register(400, invalid)).error);
  }
  const first = await register(201, { displayName: ' Ace ', xHandle: '@Ace1', wallet });
  assert.equal(first.totalRegistered, 1);
  assert.equal(first.entry.xHandle, 'Ace1');
  assert.deepEqual(first.entry.games, Array(5).fill(null));
  assert.ok(JSON.stringify([...db.values()]).includes(wallet));
  await register(409, { displayName: 'aCE' });
  await register(409, { displayName: 'Bob', xHandle: 'ace1' });
  const second = await register(201, { displayName: 'Bob' });
  assert.equal(second.totalRegistered, 2);
  const remove = '/entries/' + second.entry.id;
  for (const [method, path] of [['DELETE', remove], ['POST', '/record-game']]) {
    delete env.TOURNAMENT_ADMIN_SECRET;
    assert.equal((await request(method, path, 503, undefined, bearer)).error, 'Tournament admin is not configured');
    env.TOURNAMENT_ADMIN_SECRET = 'admin';
    assert.equal((await request(method, path, 401)).error, 'Unauthorized');
    await request(method, path, 401, undefined, { Authorization: 'Bearer wrong' });
  }
  const record = (gameNumber: number, placements: unknown[], status = 400) =>
    request('POST', '/record-game', status, { gameNumber, placements }, bearer);
  const ace = { entryId: first.entry.id, rank: 1 };
  await record(6, [ace]);
  await record(1, []);
  await record(1, [ace, { displayName: 'Bob', rank: 1 }]);
  await record(1, [ace, { displayName: 'Bob', rank: 33 }]);
  await record(1, [ace, { displayName: 'Unknown', rank: 2 }]);
  assert.equal((await get()).status, 'registration_open');
  const ranks = [1, 4, 9, 13, 32];
  for (const [i, rank] of ranks.entries()) {
    const result = await record(i + 1, [{ ...ace, rank }, { displayName: 'bob', rank: 2 }], 200);
    assert.equal(result.updatedCount, 2);
    assert.equal(result.gameNumber, i + 1);
    const data = await get();
    assert.equal(data.status, i === 4 ? 'completed' : 'live');
    assert.deepEqual(data.entries, result.entries);
  }
  const [bob, player] = (await get()).entries;
  assert.equal(bob.displayName, 'Bob');
  assert.equal(bob.totalPoints, 90);
  assert.deepEqual(player.games, ranks);
  assert.deepEqual(player.pointsByGame, [25, 12, 3, 2, 1]);
  assert.equal(player.totalPoints, 43);
  assert.equal(player.bestFinish, 1);
  assert.equal((await request('DELETE', remove, 200, undefined, header)).totalRegistered, 1);
  assert.deepEqual((await get()).entries, [player]);
  await request('DELETE', remove, 404, undefined, header);
}

integration().then(() => console.log('Tournament tests passed')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
