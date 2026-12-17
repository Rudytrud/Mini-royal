import { encodeTick, type ClientMessage, type ServerMessage, type TickPayload } from '../../src/net/protocol';
import { BALANCE } from '../../src/shared/balance';
import { resolveMode } from '../../src/shared/features';
import type { MapId } from '../../src/shared/theme';
import type { FighterInput } from '../../src/shared/types';
import { MatchController } from '../../src/sim/match';
import { getNav } from '../../src/sim/nav';

interface Socket {
  send(data: string | Uint8Array<ArrayBuffer>): void;
  close(code?: number, reason?: string): void;
}
interface Connection {
  sock: Socket;
  player?: Player;
  me?: number | null;
  credit: number;
  updated: number;
}
interface Player {
  id: string;
  token: string;
  seq: number;
  conn?: Connection;
  disconnected?: number;
  joined: boolean;
}
interface Options {
  roomId: string;
  map: MapId;
  isPublic: boolean;
  seed: number;
  now?: () => number;
}

function randomId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
}
function clamp(n: number, max = 1) {
  return Number.isFinite(n) ? Math.max(-max, Math.min(max, n)) : 0;
}
function sanitize(p: Player, i: FighterInput): FighterInput {
  p.seq = Math.max(p.seq + 1, Math.trunc(clamp(i.seq, 0xffffffff)));
  return {
    seq: p.seq, moveX: clamp(i.moveX), moveZ: clamp(i.moveZ), aim: clamp(i.aim, Math.PI),
    jump: !!i.jump, fire: !!i.fire, reload: !!i.reload, dodge: !!i.dodge,
    interact: !!i.interact, heal: !!i.heal, shield: !!i.shield,
    switchSlot: Number.isInteger(i.switchSlot) && i.switchSlot >= 0 && i.switchSlot < BALANCE.inventory.weaponSlots ? i.switchSlot : -1,
  };
}

export class RoomHost {
  readonly mc: MatchController;
  private now: () => number;
  private sockets = new Set<Connection>();
  private players = new Map<string, Player>();
  private owner?: Player;
  private timer?: ReturnType<typeof setInterval>;
  private loot?: TickPayload['snap']['loot'];
  private lootPhase = '';
  private resultsSent = -1;

  constructor(private opts: Options) {
    this.now = opts.now ?? Date.now;
    this.mc = new MatchController(opts.seed, { map: opts.map });
    getNav();
  }

  addSocket(sock: Socket): Connection {
    const conn = { sock, credit: 40, updated: this.now() };
    this.sockets.add(conn);
    return conn;
  }

  removeSocket(c: Connection) {
    if (!this.sockets.delete(c)) return;
    const p = c.player;
    if (p && p.conn === c) {
      p.conn = undefined;
      p.disconnected = this.now();
      this.mc.disconnect(p.id);
    }
    if (!this.sockets.size) this.stop();
  }

  private expire(ended = false) {
    for (const p of this.players.values()) {
      if (p.disconnected === undefined) continue;
      const active = this.mc.fighterOf(p.id) !== null && !this.mc.sim?.ended;
      if (!ended && (active || this.now() - p.disconnected < 60000)) continue;
      this.mc.leave(p.id);
      this.players.delete(p.token);
      if (p === this.owner) this.owner = undefined;
    }
  }

  private send(c: Connection, msg: ServerMessage | Uint8Array<ArrayBuffer>) {
    try { c.sock.send(msg instanceof Uint8Array ? msg : JSON.stringify(msg)); }
    catch { this.removeSocket(c); }
  }

  private identify(c: Connection) {
    const id = this.mc.fighterOf(c.player!.id);
    if (c.me === id) return;
    c.me = id;
    this.send(c, { t: 'me', id });
  }

  private hello(c: Connection, token?: string) {
    this.expire();
    let p = token && this.players.get(token);
    if (!p) {
      p = { id: randomId(), token: randomId(), seq: 0, joined: false };
      this.players.set(p.token, p);
    } else {
      const old = p.conn;
      if (old) {
        this.removeSocket(old);
        old.sock.close(4001, 'Session replaced');
      }
      this.mc.reconnect(p.id);
    }
    if (!this.opts.isPublic) this.owner ??= p;
    c.player = p;
    p.conn = c;
    p.disconnected = undefined;
    this.loot = undefined; // bootstrap new readers with the next shared frame
    this.send(c, { t: 'welcome', playerId: p.id, token: p.token, room: this.opts.roomId,
      map: this.mc.map, owner: p === this.owner, protocol: 1 });
    this.identify(c);
  }

  handleMessage(c: Connection, raw: string) {
    if (!this.sockets.has(c) || typeof raw !== 'string') return;
    const now = this.now();
    c.credit = Math.min(40, c.credit + Math.max(0, now - c.updated) * 0.04);
    c.updated = now;
    if (c.credit < 1) return;
    c.credit--;
    if (raw.length > 4096 || new TextEncoder().encode(raw).length > 4096) return;
    let m: ClientMessage;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    const p = c.player;
    if (!p) {
      if (m.t === 'hello') this.hello(c, m.token);
      return;
    }
    switch (m.t) {
      case 'join': {
        if (!m.cfg || typeof m.cfg !== 'object') return;
        if (!p.joined && !this.info().open) {
          this.send(c, { t: 'error', code: 'full', message: 'Room is full' });
          return;
        }
        const cosmetics = m.cfg.cosmetics;
        this.mc.join(p.id, { ...m.cfg, map: this.mc.map, cosmetics: {
          character: cosmetics?.character,
          tint: clamp(cosmetics?.tint, 7), backpack: clamp(cosmetics?.backpack, 7),
        } });
        p.joined = true;
        break;
      }
      case 'leave':
        this.mc.leave(p.id);
        p.joined = false;
        this.identify(c);
        break;
      case 'map':
        if (p === this.owner && this.mc.phase === 'lobby' && (m.map === 'winter' || m.map === 'classic')) this.mc.selectMap(m.map);
        break;
      case 'mode':
        if (p === this.owner) this.mc.selectMode(resolveMode(m.mode));
        break;
      case 'control':
        if (m.mode === 'manual' || m.mode === 'ai') this.mc.setControl(p.id, m.mode);
        break;
      case 'input':
        if (m.input && typeof m.input === 'object') this.mc.input(p.id, sanitize(p, m.input));
        break;
      case 'ping':
        if (Number.isFinite(m.c)) this.send(c, { t: 'pong', c: m.c });
    }
  }

  info() {
    this.expire();
    const { map, phase, matchNumber, humanCount } = this.mc;
    // Reserve disconnected players' seats until their reconnect window ends.
    const seats = [...this.players.values()].filter(p => p.joined).length;
    return { roomId: this.opts.roomId, map, humans: this.mc.humansInMatch(), connected: humanCount,
      phase, matchNumber, open: seats < BALANCE.fighters };
  }

  tick(): TickPayload {
    const start = this.now();
    const events = this.mc.step();
    this.expire(events.some(e => e.t === 'phase' && e.phase === 'complete'));
    const snap = this.mc.snapshot();
    const changed = this.loot !== snap.loot || this.lootPhase !== snap.phase;
    this.loot = snap.loot;
    this.lootPhase = snap.phase;
    let results = null;
    if (snap.phase === 'complete' && this.resultsSent !== snap.matchNumber) {
      results = this.mc.lastResults;
      this.resultsSent = snap.matchNumber;
    }
    for (const c of this.sockets) if (c.player) this.identify(c);
    return { snap: { ...snap, loot: changed ? snap.loot : null }, events, results,
      humans: this.mc.humansInMatch(), queued: snap.humanCount, tickMs: this.now() - start };
  }

  start() {
    if (this.timer !== undefined || !this.sockets.size) return;
    const step = 1000 / BALANCE.tickRate;
    let last = this.now(), acc = 0, busy = false;
    // Serialize catch-up frames so even a slow compressor cannot reorder updates.
    const timer = this.timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const now = this.now();
        acc = Math.min(5 * step, acc + now - last);
        last = now;
        while (acc >= step && timer === this.timer) {
          acc -= step;
          const readers = [...this.sockets].filter(c => c.player);
          const payload = this.tick();
          if (!readers.length) continue;
          const bytes = await encodeTick(payload);
          for (const c of readers) if (this.sockets.has(c)) this.send(c, bytes);
        }
      } catch (error) {
        console.error('Arena tick failed', error);
        this.loot = undefined;
      } finally { busy = false; }
    }, step / 2);
  }

  stop() {
    clearInterval(this.timer);
    this.timer = undefined;
  }
}
