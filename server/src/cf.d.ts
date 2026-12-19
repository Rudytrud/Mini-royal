interface DurableObjectState {
  storage: {
    get<T>(key: string): Promise<T | undefined>;
    put(key: string, value: unknown): Promise<void>;
  };
}
interface Env {
  TOURNAMENT: Env['ROOMS'];
  TOURNAMENT_REGISTRATION_OPEN?: string;
  TOURNAMENT_ADMIN_SECRET?: string;
  ROOMS: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(req: Request): Promise<Response> };
  };
}
interface ResponseInit { webSocket?: WebSocket }
declare class WebSocketPair {
  0: WebSocket;
  1: WebSocket & { accept(): void };
}
