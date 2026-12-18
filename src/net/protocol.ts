import type { HostCommand, TickMessage } from './host';
import type { MapId } from '../shared/theme';

export type ClientMessage = Exclude<HostCommand, { t: 'stop' }>
  | { t: 'hello'; token?: string }
  | { t: 'ping'; c: number };

export type ServerMessage =
  | { t: 'welcome'; playerId: string; token: string; room: string; map: MapId; owner: boolean; protocol: 1 }
  | { t: 'me'; id: number | null }
  | { t: 'pong'; c: number }
  | { t: 'error'; code: string; message: string };

export type TickPayload = Omit<TickMessage, 't' | 'localFighterId'> & { humans: number; queued: number };

export const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const codePattern = new RegExp('^[' + CODE_CHARS + ']{6}$', 'i');
export function isRoomCode(value: unknown): value is string {
  return typeof value === 'string' && codePattern.test(value);
}
export function publicMap(room: string): MapId | undefined {
  return /^pub-(winter|classic)-solo-([1-9]|[1-4]\d|50)$/.exec(room)?.[1] as MapId | undefined;
}
export function normalizeRoom(room: string) {
  return isRoomCode(room) ? room.toUpperCase() : publicMap(room) ? room : null;
}
export function inviteLink(code: string) {
  const origin = (globalThis as { location?: { origin: string } }).location?.origin ?? 'https://overrun.live';
  return origin + '/play.html?room=' + encodeURIComponent(normalizeRoom(code) ?? code);
}

function rounded(key: string, value: unknown) {
  if (typeof value !== 'number' || Number.isInteger(value)) return value;
  const scale = key === 'aim' || key === 'facing' ? 1000 : 100;
  return Math.round(value * scale) / scale;
}
export function roundForWire<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, rounded));
}

export async function encodeTick(payload: TickPayload): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Response(JSON.stringify(payload, rounded)).body!
    .pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
export async function decodeTick(bytes: Uint8Array | ArrayBuffer): Promise<TickPayload> {
  const stream = new Response(bytes as BodyInit).body!.pipeThrough(new DecompressionStream('deflate-raw'));
  return await new Response(stream).json() as TickPayload;
}
