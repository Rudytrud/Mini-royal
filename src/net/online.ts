import type { ArenaLink } from '../render/contracts';
import { BALANCE } from '../shared/balance';
import type { MapId } from '../shared/theme';
import type { ControlMode, FighterInput, GameMode, MatchResult, MatchSnapshot } from '../shared/types';
import { emptySnapshot, type JoinConfig } from '../sim/match';
import { decodeTick, isRoomCode, normalizeRoom, publicMap, type ClientMessage, type ServerMessage } from './protocol';

const env = (import.meta as ImportMeta & { env?: Record<string, string> }).env;
export const MP_URL = (env?.VITE_MP_URL || 'wss://zerosum-mp.rudytrud-hive.workers.dev').replace(/\/$/, '');
export const MP_HTTP_URL = MP_URL.replace(/^ws/, 'http');
export type Status = 'connecting' | 'online' | 'reconnecting' | 'error' | 'closed';
type Events = Parameters<ArenaLink['onEvents']>[0];

async function requestRoom(path: 'quick' | 'private', map: MapId) {
  try {
    const res = await fetch(MP_HTTP_URL + '/' + path + '?map=' + map, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw Error('HTTP ' + res.status);
    const data = await res.json();
    if (typeof data.room !== 'string' || (path === 'quick' ? publicMap(data.room) !== map
      : !isRoomCode(data.room) || typeof data.invite !== 'string')) throw Error('Invalid room response');
    return data as { room: string; invite: string };
  } catch (e) {
    throw Error('Cannot reach matchmaking server (' + (e instanceof Error ? e.message : 'network error') + ')');
  }
}
export async function quickMatch(map: MapId): Promise<string> { return (await requestRoom('quick', map)).room; }
export function createPrivateRoom(map: MapId) { return requestRoom('private', map); }

export class OnlineArena implements ArenaLink {
  readonly offline = false;
  readonly roomId: string;
  private url: URL;
  private socket?: WebSocket;
  private token?: string;
  private attempts = 0;
  private retry?: ReturnType<typeof setTimeout>;
  private heartbeat?: ReturnType<typeof setInterval>;
  private deadline?: ReturnType<typeof setTimeout>;
  private callbacks = new Set<Events>();
  private listeners = new Set<(s: Status) => void>();
  private snap: MatchSnapshot;
  private prev: MatchSnapshot;
  private standings: MatchResult[] | null = null;
  private lastJoin?: JoinConfig;
  private lastControl?: ControlMode;
  private lastMap?: MapId;
  private lastMode?: GameMode;
  private seq = 0;
  status: Status = 'connecting';
  lastError = '';
  localFighterId: number | null = null;
  humans = 0;
  queued = 0;
  ping: number | null = null;
  owner = false;
  ready = false;
  tickMs = 0;

  constructor({ url = MP_URL, room, map = 'winter' }: { url?: string; room: string; map?: MapId }) {
    const id = normalizeRoom(room);
    if (!id) throw Error('Invalid room');
    this.roomId = id;
    this.url = new URL('/ws', url.replace(/^http/, 'ws'));
    this.url.searchParams.set('room', id);
    this.url.searchParams.set('map', publicMap(id) ?? map);
    this.snap = this.prev = emptySnapshot(1, 'lobby', BALANCE.match.lobby, 0, 'solo', publicMap(id) ?? map);
    try { this.token = sessionStorage.getItem('mp.' + id) ?? undefined; } catch { /* storage disabled */ }
    this.connect();
  }

  latest() { return this.snap; }
  previous() { return this.prev; }
  results() { return this.standings; }
  onEvents(cb: Events) { this.callbacks.add(cb); }
  onStatus(cb: (s: Status) => void) { this.listeners.add(cb); return () => this.listeners.delete(cb); }
  private change(s: Status) {
    this.status = s;
    for (const cb of this.listeners) cb(s);
  }
  private send(msg: ClientMessage) {
    if (this.socket?.readyState === WebSocket.OPEN && (msg.t === 'hello' || this.status === 'online')) {
      this.socket.send(JSON.stringify(msg));
    }
  }
  join(cfg: JoinConfig) {
    this.lastJoin = cfg;
    this.lastControl = cfg.control;
    this.send({ t: 'join', cfg });
  }
  leave() {
    this.lastJoin = undefined;
    this.lastControl = undefined;
    this.send({ t: 'leave' });
  }
  setControl(mode: ControlMode) {
    this.lastControl = mode;
    this.send({ t: 'control', mode });
  }
  selectMode(mode: GameMode) {
    this.lastMode = mode;
    this.send({ t: 'mode', mode });
  }
  selectMap(map: MapId) {
    this.lastMap = map;
    this.send({ t: 'map', map });
  }
  sendInput(input: FighterInput) {
    this.seq = Math.max(this.seq + 1, Number.isFinite(input.seq) ? input.seq : 0);
    this.send({ t: 'input', input: { ...input, seq: this.seq } });
  }

  private connect() {
    const ws = this.socket = new WebSocket(this.url);
    ws.binaryType = 'arraybuffer';
    let queue = Promise.resolve();
    const watchdog = () => {
      clearTimeout(this.deadline);
      this.deadline = setTimeout(() => this.lost(ws), 6000);
    };
    watchdog();
    ws.onopen = () => this.send({ t: 'hello', token: this.token });
    ws.onmessage = e => {
      queue = queue.then(async () => {
        if (ws !== this.socket) return;
        if (typeof e.data === 'string') return this.receive(JSON.parse(e.data));
        const tick = await decodeTick(e.data);
        if (ws !== this.socket) return;
        watchdog();
        this.attempts = 0;
        this.ready = true;
        this.prev = this.snap;
        this.snap = { ...tick.snap, loot: tick.snap.loot ?? this.snap.loot };
        this.humans = tick.humans;
        this.queued = tick.queued;
        this.tickMs = tick.tickMs;
        if (tick.results) this.standings = tick.results;
        for (const cb of this.callbacks) cb(tick.events, this.snap);
      }).catch(() => this.lost(ws));
    };
    ws.onclose = e => this.lost(ws, e.code === 4001 ? 'Session replaced' : '');
    ws.onerror = () => this.lost(ws);
  }

  private receive(m: ServerMessage) {
    switch (m.t) {
      case 'welcome': {
        if (m.protocol !== 1) return this.lost(this.socket!, 'Incompatible server');
        this.token = m.token;
        this.owner = m.owner;
        try { sessionStorage.setItem('mp.' + this.roomId, m.token); } catch { /* memory only */ }
        this.lastError = '';
        this.change('online');
        if (this.owner && this.lastMap) this.selectMap(this.lastMap);
        if (this.lastMode) this.selectMode(this.lastMode);
        if (this.lastJoin) this.send({ t: 'join', cfg: this.lastJoin });
        if (this.lastControl) this.setControl(this.lastControl);
        const ping = () => this.send({ t: 'ping', c: performance.now() });
        ping();
        this.heartbeat = setInterval(ping, 3000);
        break;
      }
      case 'me': this.localFighterId = m.id; break;
      case 'pong': this.ping = Math.round(performance.now() - m.c); break;
      case 'error': this.lost(this.socket!, m.message); break;
    }
  }

  private detach() {
    clearTimeout(this.deadline);
    clearTimeout(this.retry);
    clearInterval(this.heartbeat);
    const ws = this.socket;
    this.socket = undefined;
    ws?.close();
  }
  private lost(ws: WebSocket, fatal = '') {
    if (this.socket !== ws) return;
    this.detach();
    this.lastError = fatal || 'Server unreachable';
    if (fatal || this.attempts >= 5) return this.change('error');
    this.retry = setTimeout(() => this.connect(), Math.min(4000, 300 * 2 ** this.attempts++));
    this.change('reconnecting');
  }
  dispose() {
    this.detach();
    this.change('closed');
    this.listeners.clear();
    this.callbacks.clear();
  }
}
