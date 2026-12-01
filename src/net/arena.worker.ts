// Dedicated worker that owns the authoritative local arena. The main thread only renders.
import { ArenaHost } from './host';
import type { HostCommand, TickMessage } from './host';

const ctx = self as unknown as { postMessage(m: TickMessage): void; onmessage: ((e: MessageEvent<HostCommand | { t: 'init'; seed?: number }>) => void) | null };
let host: ArenaHost | null = null;

ctx.onmessage = (e) => {
  const m = e.data;
  if (m.t === 'init') {
    if (!host) { host = new ArenaHost((msg) => ctx.postMessage(msg), m.seed); host.start(); }
    return;
  }
  host?.handle(m);
};
