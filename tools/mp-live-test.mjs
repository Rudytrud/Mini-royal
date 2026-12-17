// Node 24. Usage: node tools/mp-live-test.mjs [https://your-worker.example]
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { inflateRawSync } from 'node:zlib';

const base = new URL(process.argv[2] || 'https://zerosum-mp.rudytrud-hive.workers.dev');
base.protocol = base.protocol.replace('ws', 'http');
const sockets = [];
const sizes = [];
let failure;
let room;
async function get(path) {
  const res = await fetch(new URL(path, base), { signal: AbortSignal.timeout(6000) });
  assert.ok(res.ok, path + ' returned ' + res.status);
  return res.json();
}
async function waitFor(test, description, ms = 6000) {
  const until = Date.now() + ms;
  while (!test()) {
    if (failure) throw failure;
    if (Date.now() > until) throw Error('Timed out waiting for ' + description);
    await sleep(20);
  }
}

function connect(name, token) {
  const url = new URL('/ws', base);
  url.protocol = url.protocol.replace('http', 'ws');
  url.search = new URLSearchParams({ room, map: 'winter' }).toString();
  const ws = new WebSocket(url);
  sockets.push(ws);
  ws.binaryType = 'arraybuffer';
  const c = { id: null, ticks: 0, seq: 0, ws, seen: new Map() };
  const send = msg => ws.send(JSON.stringify(msg));
  ws.onopen = () => send({ t: 'hello', token });
  ws.onerror = () => { failure = Error(name + ' socket error'); };
  ws.onclose = e => { if (!c.closing) failure = Error(name + ' closed ' + e.code); };
  ws.onmessage = ({ data }) => {
    try {
      if (typeof data === 'string') {
        const m = JSON.parse(data);
        if (m.t === 'error') throw Error(m.message);
        if (m.t === 'welcome') {
          assert.equal(m.protocol, 1);
          assert.equal(m.room, room);
          c.welcome = m;
          send({ t: 'join', cfg: { name, map: 'winter', cosmetics: { character: 'ranger', tint: 0, backpack: 1 },
            personality: 'balanced', control: 'manual' } });
          send({ t: 'ping', c: performance.now() });
        }
        if (m.t === 'me') c.id = m.id;
        if (m.t === 'pong') c.ping = Math.round(performance.now() - m.c);
        return;
      }
      const tick = JSON.parse(inflateRawSync(new Uint8Array(data)).toString());
      const s = tick.snap;
      c.tick = tick;
      c.ticks++;
      c.start ??= performance.now();
      c.last = performance.now();
      if (s.phase !== 'deploy' || c.id === null || c.closing) return;
      sizes.push(data.byteLength);
      const jump = name === 'PilotA' && c.jumped === undefined && s.fighters[c.id].drop === 'ship';
      if (jump) c.jumped = s.flight.elapsed;
      send({ t: 'input', input: { seq: ++c.seq, jump, moveX: name === 'PilotA' ? 1 : -1, moveZ: 0, aim: 0,
        fire: false, reload: false, interact: false, dodge: false, heal: false, shield: false, switchSlot: -1 } });
      c.seen.set(s.flight.elapsed, s.fighters);
    } catch (e) { failure = e; }
  };
  return c;
}

try {
  assert.deepEqual(await get('/health'), { ok: true, service: 'zerosum-mp', protocol: 1 });
  ({ room } = await get('/private?map=winter'));
  const a = connect('PilotA'), b = connect('PilotB');
  await waitFor(() => a.id !== null && b.id !== null, 'fighter assignment', 45000);
  assert.notEqual(a.id, b.id);
  assert.notEqual(a.welcome.playerId, b.welcome.playerId);
  await waitFor(() => a.jumped !== undefined && a.seen.size >= 12 && b.seen.size >= 12 &&
    a.ping !== undefined && b.ping !== undefined, 'deployment', 15000);
  await waitFor(() => [...a.seen].some(([t, fighters]) => {
    if (t <= a.jumped || fighters[a.id].drop !== 'freefall' || !b.seen.has(t)) return false;
    assert.equal(fighters.length, 32);
    assert.equal(fighters.filter(f => f.owner === 'filler' && f.control === 'ai').length, 30);
    assert.equal(fighters[a.id].owner, 'human');
    assert.equal(fighters[b.id].owner, 'human');
    assert.equal(fighters[b.id].drop, 'ship');
    assert.deepEqual(b.seen.get(t), fighters);
    return true;
  }), 'shared jump snapshot');
  b.closing = true;
  b.ws.close();
  await waitFor(() => a.tick.humans === 1 && a.tick.snap.fighters[b.id]?.control === 'ai', 'AI takeover', 10000);
  assert.equal(a.tick.snap.fighters[b.id].name, 'PilotB');
  const back = connect('PilotB', b.welcome.token);
  await waitFor(() => back.id !== null && a.tick.humans === 2 && back.tick?.snap.fighters[back.id]?.control === 'manual',
    'reconnection');
  assert.equal(back.welcome.playerId, b.welcome.playerId);
  assert.equal(back.id, b.id);
  sizes.sort((x, y) => x - y);
  console.log(JSON.stringify({ ok: true, room, fighters: [a.id, b.id], humans: 2, ai: 30, reconnected: back.id,
    medianDeployBytes: sizes[Math.floor(sizes.length / 2)], ticksPerSecond: +((a.ticks - 1) * 1000 / (a.last - a.start)).toFixed(2),
    pingMs: [a.ping, b.ping] }));
} catch (error) {
  console.error(JSON.stringify({ ok: false, error: String(error) }));
  process.exitCode = 1;
} finally {
  for (const ws of sockets) ws.close();
}
