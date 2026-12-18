import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { OnlineArena } from '../src/net/online';
import { RoomHost } from '../server/src/room-host';
import worker from '../server/src/worker';
import { decodeTick, encodeTick, inviteLink, normalizeRoom, roundForWire, type ServerMessage } from '../src/net/protocol';
import { EMPTY_INPUT } from '../src/sim/simulation';
import { BALANCE } from '../src/shared/balance';
import { SIM } from '../src/sim/config';

let now = 0;
const options = { roomId: 'ABC234', map: 'winter' as const, isPublic: false, seed: 825, now: () => now };
const host = new RoomHost(options);
const cfg = { map: 'classic', name: 'Pilot', control: 'manual', cosmetics: { character: 'boss' }, personality: 'balanced' };

function connect(h: RoomHost, token?: string) {
  const messages: ServerMessage[] = [];
  const frames: Uint8Array[] = [];
  const conn = h.addSocket({
    send(data) { if (typeof data === 'string') messages.push(JSON.parse(data)); else frames.push(data); },
    close() { h.removeSocket(conn); },
  });
  const send = (msg: unknown) => h.handleMessage(conn, JSON.stringify(msg));
  send({ t: 'hello', token });
  const welcome = messages[0];
  assert.ok(welcome.t === 'welcome' && welcome.protocol === 1 && welcome.token.length >= 24);
  assert.equal(messages[1].t, 'me');
  const me = () => messages.filter(m => m.t === 'me').at(-1)!.id;
  const input = (data = {}) => send({ t: 'input', input: { ...EMPTY_INPUT, ...data } });
  return { conn, messages, frames, send, input, welcome, me, join: () => send({ t: 'join', cfg }) };
}
function tick() { now += 50; return host.tick(); }
function until(phase: string) {
  for (let i = 0; i < 1000 && host.info().phase !== phase; i++) tick();
  assert.equal(host.info().phase, phase);
}

// Run the browser link against the host without a listening TCP port.
async function testClient() {
  const original = globalThis.WebSocket;
  const room = new RoomHost(options);
  const sockets: LoopSocket[] = [];
  class LoopSocket {
    static OPEN = 1;
    readyState = 1;
    onmessage!: (e: { data: string | ArrayBuffer }) => void;
    onopen!: () => void;
    onclose!: (e: { code: number }) => void;
    conn = room.addSocket({
      send: data => queueMicrotask(() => this.onmessage({ data: typeof data === 'string' ? data : data.buffer })),
      close: () => this.close(),
    });
    constructor() {
      sockets.push(this);
      queueMicrotask(() => this.onopen());
    }
    send(raw: string) { room.handleMessage(this.conn, raw); }
    close() {
      if (this.readyState === 3) return;
      this.readyState = 3;
      room.removeSocket(this.conn);
      this.onclose({ code: 1000 });
    }
  }
  globalThis.WebSocket = LoopSocket as unknown as typeof WebSocket;
  const client = new OnlineArena({ room: 'abc234' });
  const seen: (number | null)[] = [];
  const status: string[] = [];
  client.onStatus(s => status.push(s));
  client.onEvents(() => seen.push(client.localFighterId));
  const wait = async (done: () => boolean) => {
    for (let i = 0; i < 200 && !done(); i++) await new Promise(r => setTimeout(r, 10));
    assert.ok(done());
  };
  try {
    client.join({ ...cfg, control: 'manual', map: 'winter', personality: 'balanced',
      cosmetics: { character: 'boss', tint: 0, backpack: 1 } });
    client.selectMap('classic');
    await wait(() => room.info().connected === 1);
    assert.ok(client.owner);
    assert.equal(room.info().map, 'classic');
    room.mc.phaseTime = 0.1;
    const lobby = await encodeTick(room.tick());
    // Deliver binary, me, binary in one burst. A premature me would affect the lobby callback.
    sockets[0].onmessage({ data: lobby.buffer });
    const prep = await encodeTick(room.tick());
    sockets[0].onmessage({ data: prep.buffer });
    const next = await encodeTick(room.tick());
    sockets[0].onmessage({ data: next.buffer });
    await wait(() => seen.length === 3);
    const id = client.localFighterId;
    assert.ok(id !== null);
    assert.deepEqual(seen, [null, id, id]);
    assert.ok(client.latest().loot.length > 0);
    assert.equal(client.latest().loot, client.previous().loot);
    client.setControl('ai');
    sockets[0].close();
    await wait(() => sockets.length === 2 && room.info().connected === 1);
    assert.deepEqual(status, ['online', 'reconnecting', 'online']);
    assert.equal(client.localFighterId, id);
    assert.equal(room.mc.sim!.fighters[id].control, 'ai');
    client.leave();
    await wait(() => client.localFighterId === null);
    assert.equal(room.info().connected, 0);
  } finally {
    client.dispose();
    globalThis.WebSocket = original;
  }
}

async function test() {
  await testClient();
  const a = connect(host), b = connect(host);
  assert.notEqual(a.welcome.playerId, b.welcome.playerId);
  assert.notEqual(a.welcome.token, b.welcome.token);
  assert.ok(a.welcome.owner && !b.welcome.owner);
  a.join(); b.join();
  assert.equal(host.info().map, 'winter');
  b.send({ t: 'map', map: 'classic' });
  assert.equal(host.info().map, 'winter');
  a.send({ t: 'map', map: 'classic' });
  assert.equal(host.info().map, 'classic');
  for (const client of [a, b]) for (const mode of ['squads', 'apocalypse']) {
    client.send({ t: 'mode', mode });
    assert.equal(host.mc.mode, 'solo');
  }
  const pub = new RoomHost({ ...options, isPublic: true, roomId: 'pub-winter-solo-1' });
  const users = Array.from({ length: 33 }, () => connect(pub));
  users.forEach(u => u.join());
  const full = users[32].messages.at(-1);
  assert.ok(full?.t === 'error' && full.code === 'full');
  users[0].send({ t: 'map', map: 'classic' });
  users[0].send({ t: 'mode', mode: 'squads' });
  assert.equal(pub.mc.mode, 'solo');
  assert.equal(pub.info().map, 'winter');
  assert.equal(pub.info().connected, 32);
  assert.equal(pub.info().open, false);
  for (let i = 0; i < 310; i++) pub.tick();
  assert.equal(new Set(users.slice(0, 32).map(u => u.me())).size, 32);
  assert.equal(pub.tick().humans, 32);

  assert.equal(a.me(), null);
  until('deploy');
  const x = a.me(), y = b.me();
  assert.ok(x !== null && y !== null && x !== y);
  assert.equal(a.messages.length, 3);
  a.send({ t: 'map', map: 'winter' });
  assert.equal(host.info().map, 'classic');
  const first = tick();
  assert.equal(first.humans, 2);
  assert.equal(first.snap.fighters.length, 32);
  assert.equal(first.snap.fighters.filter(f => f.owner === 'human').length, 2);
  assert.equal(first.snap.fighters.filter(f => f.owner === 'filler' && f.control === 'ai').length, 30);
  assert.equal(first.snap.loot, null);
  host.handleMessage(a.conn, '{');
  host.handleMessage(a.conn, 'null');
  a.send({ t: 'input', input: { jump: true }, padding: '🦊'.repeat(1100) });
  for (let i = 0; i < 80; i++) a.input({ jump: i >= 40 });
  assert.equal(tick().snap.fighters[x].drop, 'ship');
  a.input({ jump: 1, moveX: 5000, moveZ: {}, aim: 'bad' });
  const jump = tick().snap.fighters;
  assert.equal(jump[x].drop, 'freefall');
  assert.equal(jump[x].vel.x, BALANCE.drop.steerSpeed);
  assert.equal(jump[y].drop, 'ship');
  a.input({ jump: true });
  assert.equal(tick().snap.fighters[x].drop, 'chute');

  host.removeSocket(b.conn);
  for (let i = 0; i < SIM.disconnectTimeout * 20 + 2; i++) tick();
  assert.equal(host.info().humans, 1);
  assert.equal(tick().snap.fighters[y].control, 'ai');
  const back = connect(host, b.welcome.token);
  assert.equal(back.welcome.playerId, b.welcome.playerId);
  assert.equal(back.me(), y);
  const resumed = tick().snap;
  assert.ok(resumed.loot?.length);
  assert.equal(resumed.fighters[y].control, 'manual');
  until('battle');
  const late = connect(host);
  late.join();
  assert.equal(late.me(), null);
  assert.equal(host.info().connected, 3);
  const sizes: number[] = [];
  let moved = false;
  for (let i = 0; i < 120; i++) {
    a.input({ moveX: 1, aim: 0.123456 });
    back.input();
    const payload = tick();
    const [fa, fb] = [payload.snap.fighters[x], payload.snap.fighters[y]];
    if (fa.vel.x > 0 && fa.drop === 'landed') moved = true;
    if (fb.drop === 'landed') assert.equal(fb.vel.x, 0);
    const bytes = await encodeTick(payload);
    sizes.push(bytes.length);
    assert.deepEqual(await decodeTick(bytes), roundForWire(payload));
  }
  assert.ok(moved);
  sizes.sort((a,b) => a - b);
  const median = sizes[60];
  console.log('Battle bytes/tick', { samples: sizes.length, min: sizes[0], median, max: sizes.at(-1) });
  assert.ok(median < 8000);
  assert.deepEqual(roundForWire({ x: 1.236, aim: 1.2367, time: 3.456, id: 123 }), { x: 1.24, aim: 1.237, time: 3.46, id: 123 });

  host.removeSocket(back.conn);
  host.mc.sim!.time = BALANCE.match.hardLimit;
  assert.equal(tick().results?.length, 32);
  assert.equal(tick().results, null);
  assert.notEqual(connect(host, back.welcome.token).welcome.playerId, back.welcome.playerId);
  until('lobby');
  assert.equal(a.me(), null);
  until('prep');
  assert.notEqual(late.me(), null);

  const clock = new RoomHost(options);
  const one = connect(clock), two = connect(clock);
  clock.start();
  now += 500;
  for (let i = 0; i < 100 && one.frames.length < 5; i++) await new Promise(r => setTimeout(r, 10));
  clock.removeSocket(one.conn);
  clock.removeSocket(two.conn);
  assert.equal(one.frames.length, 5);
  assert.ok(one.frames.every((frame, i) => frame === two.frames[i]));
  now += 60001;
  assert.notEqual(connect(clock, one.welcome.token).welcome.playerId, one.welcome.playerId);

  assert.equal(normalizeRoom('abc234'), 'ABC234');
  assert.equal(inviteLink('abc234'), 'https://overrun.live/play.html?room=ABC234');
  for (const id of ['ABC0IO', 'pub-winter-solo-51', 'pub-classic-solo-0']) assert.equal(normalizeRoom(id), null);
  const env = { ROOMS: { idFromName: String, get: (room: string) => ({
    fetch: () => Response.json({ connected: room.endsWith('-1') ? 32 : 0, open: !room.endsWith('-1') }),
  }) } };
  const get = (path: string, origin?: string) => worker.fetch(new Request('https://test.local' + path,
    { headers: origin ? { Origin: origin } : {} }), env);
  assert.equal((await get('/health', 'https://zerosum.fun.evil')).status, 403);
  for (const o of ['https://overrun.live', 'https://www.overrun.live', 'https://zerosum.fun', 'https://www.zerosum.fun']) assert.equal((await get('/health', o)).headers.get('Access-Control-Allow-Origin'), o);
  for (const o of ['https://overrun.live.evil', 'https://eviloverrun.live']) assert.equal((await get('/health', o)).status, 403);
  assert.equal((await get('/health', 'https://game.vercel.app')).headers.get('Access-Control-Allow-Origin'), 'https://game.vercel.app');
  assert.deepEqual(await (await get('/quick?map=classic')).json(), { room: 'pub-classic-solo-2' });
  assert.equal((await get('/ws?room=ABCI00')).status, 400);
  execFileSync(process.execPath, ['server/build.mjs'], { stdio: 'inherit' });
  assert.doesNotMatch(readFileSync('server/dist/worker.js', 'utf8'), /document|window|localStorage/);
  console.log('Multiplayer checks passed');
}
test().catch(e => { console.error(e); process.exitCode = 1; });
