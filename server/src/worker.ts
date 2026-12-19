import { CODE_CHARS, inviteLink, normalizeRoom, publicMap } from '../../src/net/protocol';
import { resolveMap, type MapId } from '../../src/shared/theme';
import { RoomHost } from './room-host';

import { TOURNAMENT_ID } from '../../src/shared/tournament';
export { TournamentDO } from './tournament-do';

const upgrading = (req: Request) => req.headers.get('Upgrade')?.toLowerCase() === 'websocket';

export class ArenaRoom {
  private host?: Promise<RoomHost>;
  constructor(private state: DurableObjectState, _env: Env) {}

  private async initialize(roomId: string, url: URL) {
    const fixed = publicMap(roomId);
    let map = fixed ?? await this.state.storage.get<MapId>('map');
    if (!map) {
      map = resolveMap(url.searchParams.get('map'));
      await this.state.storage.put('map', map);
    }
    return new RoomHost({ roomId, map, isPublic: !!fixed, seed: crypto.getRandomValues(new Uint32Array(1))[0] });
  }

  async fetch(req: Request) {
    const url = new URL(req.url);
    const roomId = normalizeRoom(url.searchParams.get('room') ?? '');
    if (url.pathname === '/info' && this.host) return Response.json((await this.host).info());
    if (!roomId) return new Response('Invalid room', { status: 400 });
    const host = await (this.host ??= this.initialize(roomId, url));
    if (url.pathname === '/info') return Response.json(host.info());
    if (!upgrading(req)) return new Response('Expected WebSocket', { status: 426 });
    const { 0: client, 1: server } = new WebSocketPair();
    server.accept();
    const conn = host.addSocket(server);
    server.addEventListener('message', async e => {
      if (typeof e.data !== 'string') return;
      const map = host.mc.map;
      host.handleMessage(conn, e.data);
      if (map !== host.mc.map) await this.state.storage.put('map', host.mc.map);
    });
    const detach = () => {
      host.removeSocket(conn);
      server.close();
    };
    server.addEventListener('close', detach);
    server.addEventListener('error', detach);
    host.start();
    return new Response(null, { status: 101, webSocket: client });
  }
}

const allowed = /^(?:https:\/\/(?:(?:www\.)?(?:zerosum\.fun|overrun\.live)|(?:[a-z0-9-]+\.)+vercel\.app)|https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?)$/i;

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const origin = req.headers.get('Origin');
    if (origin !== null && !allowed.test(origin)) {
      return new Response('Forbidden', { status: 403, headers: { Vary: 'Origin', 'Cache-Control': 'no-store' } });
    }
    const headers = new Headers({ Vary: 'Origin', 'Cache-Control': 'no-store' });
    if (origin) headers.set('Access-Control-Allow-Origin', origin);
    const json = (body: unknown, status = 200) => Response.json(body, { headers, status });
    const url = new URL(req.url);
    if (url.pathname === '/api/tournament' || url.pathname.startsWith('/api/tournament/')) {
      headers.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Tournament-Admin');
      headers.set('Access-Control-Max-Age', '86400');
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
      try {
        const tournament = env.TOURNAMENT.get(env.TOURNAMENT.idFromName(TOURNAMENT_ID));
        const response = await tournament.fetch(req);
        headers.set('Content-Type', 'application/json');
        return new Response(response.body, { status: response.status, headers });
      } catch {
        return json({ error: 'Tournament temporarily unavailable' }, 503);
      }
    }
    const map = resolveMap(url.searchParams.get('map'));
    const stub = (room: string) => env.ROOMS.get(env.ROOMS.idFromName(room));
    if (req.method !== 'GET' && !(req.method === 'POST' && url.pathname === '/private')) {
      return json({ error: 'Method not allowed' }, 405);
    }
    switch (url.pathname) {
      case '/': case '/health': return json({ ok: true, service: 'zerosum-mp', protocol: 1 });
      case '/quick':
        for (let n = 1; n <= 50; n++) {
          const room = 'pub-' + map + '-solo-' + n;
          const res = await stub(room).fetch(new Request(url.origin + '/info?room=' + room));
          const info = await res.json() as ReturnType<RoomHost['info']>;
          if (info.open && info.connected < 32) return json({ room });
        }
        return json({ error: 'All rooms are full' }, 503);
      case '/private': {
        const room = Array.from(crypto.getRandomValues(new Uint8Array(6)), b => CODE_CHARS[b % CODE_CHARS.length]).join('');
        return json({ room, invite: inviteLink(room) });
      }
      case '/ws': {
        const room = normalizeRoom(url.searchParams.get('room') ?? '');
        if (!room) return json({ error: 'Invalid room' }, 400);
        if (!upgrading(req)) return json({ error: 'Expected WebSocket' }, 426);
        return stub(room).fetch(req);
      }
      default: return json({ error: 'Not found' }, 404);
    }
  },
};
