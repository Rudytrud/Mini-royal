// Automated broadcast director: scores fighters by how interesting they are right now
// (active fights, nearby opponents, recent eliminations, final circle, winner) and picks one to
// follow, honoring a minimum hold time so the camera does not flicker between fighters.
import type { GameEvent, MatchSnapshot } from '../shared/types';

export interface DirectorConfig {
  minHold: number; // seconds a shot is held before a normal switch
  switchMargin: number; // a challenger must beat the current score by this factor
  elimLinger: number; // seconds to stay on the scene after the followed fighter is eliminated
  decay: number; // per-second decay of event heat
}
export const DEFAULT_DIRECTOR: DirectorConfig = { minHold: 6, switchMargin: 1.35, elimLinger: 2.2, decay: 0.55 };

/** event priorities (heat added) */
export const PRIORITY = { shot: 0.6, hitDealt: 2.2, hitTaken: 1.6, elim: 9, elimVictimSide: 3, winner: 1000 };

export interface Director {
  /** feed new events (call before update) */
  events(ev: GameEvent[]): void;
  /** returns the fighter id to follow (or null before anyone exists) */
  update(snap: MatchSnapshot, dt: number): number | null;
  readonly current: number | null;
  /** short human-readable reason for the current shot (for overlays/debug) */
  readonly reason: string;
  /** force a fighter (e.g. spectator clicked); held for minHold */
  force(id: number): void;
  config: DirectorConfig;
}

export function createDirector(cfg: Partial<DirectorConfig> = {}): Director {
  const config = { ...DEFAULT_DIRECTOR, ...cfg };
  const heat = new Map<number, number>();
  let current: number | null = null, reason = 'start', held = 0, lingerT = -1, nextAfterLinger: number | null = null;
  let winner: number | null = null;
  const add = (id: number | null | undefined, v: number) => { if (id === null || id === undefined || id < 0) return; heat.set(id, (heat.get(id) ?? 0) + v); };

  function score(snap: MatchSnapshot, id: number): number {
    const f = snap.fighters.find((x) => x.id === id);
    if (!f || !f.alive) return -1;
    if (f.drop === 'ship') return 0;
    if (f.drop !== 'landed') return 5;
    let s = (heat.get(id) ?? 0);
    // nearby opponents (potential fights)
    let near = 0;
    for (const o of snap.fighters) {
      if (!o.alive || o.drop !== 'landed' || o.id === id) continue;
      const d = Math.hypot(o.pos.x - f.pos.x, o.pos.z - f.pos.z);
      if (d < 30) near += 1 - d / 30;
    }
    s += near * 1.4;
    s += f.kills * 0.5;
    if (snap.aliveCount <= 6) s += 2; // everyone matters in the final circle
    if (f.owner === 'human') s += 0.3; // slight preference for real players
    // fighters standing in the storm are dramatic too
    const dz = Math.hypot(f.pos.x - snap.zone.center.x, f.pos.z - snap.zone.center.z);
    if (dz > snap.zone.radius) s += 0.8;
    return s;
  }

  const dir: Director = {
    config,
    get current() { return current; },
    get reason() { return reason; },
    force(id) { current = id; held = 0; reason = 'manual'; lingerT = -1; },
    events(ev) {
      for (const e of ev) {
        if (e.t === 'shot') { add(e.shooter, PRIORITY.shot); if (e.hit !== null) add(e.hit, PRIORITY.shot); }
        else if (e.t === 'damage') { add(e.source, PRIORITY.hitDealt); add(e.target, PRIORITY.hitTaken); }
        else if (e.t === 'elim') {
          add(e.killer, PRIORITY.elim);
          if (e.victim === current) { lingerT = 0; nextAfterLinger = e.killer; reason = 'elimination'; }
        } else if (e.t === 'winner') { winner = e.fighter; add(e.fighter, PRIORITY.winner); }
        else if (e.t === 'phase' && e.phase === 'lobby') { heat.clear(); winner = null; current = null; }
      }
    },
    update(snap, dt) {
      const k = Math.exp(-config.decay * dt);
      for (const [id, v] of heat) { const nv = v * k; if (nv < 0.01) heat.delete(id); else heat.set(id, nv); }
      held += dt;
      if (snap.winner !== null && snap.winner !== undefined) winner = snap.winner;
      if (winner !== null && snap.fighters.some((f) => f.id === winner)) { if (current !== winner) { current = winner; held = 0; } reason = 'winner'; return current; }
      // after our fighter falls, linger on the scene, then cut to the killer if alive
      if (lingerT >= 0) {
        lingerT += dt;
        if (lingerT < config.elimLinger) return current;
        lingerT = -1;
        const kf = nextAfterLinger !== null ? snap.fighters.find((f) => f.id === nextAfterLinger && f.alive) : undefined;
        if (kf) { current = kf.id; held = 0; reason = 'following the eliminator'; return current; }
        current = null;
      }
      // Stay aboard for the opening shot, then follow a fresh jump through landing.
      if (snap.phase === 'deploy' && current !== null && reason !== 'manual') {
        const f = snap.fighters[current];
        if (f?.drop === 'ship') {
          if ((snap.flight?.elapsed ?? 0) < 3) return current;
          const jumper = snap.fighters.find(o => o.drop === 'freefall' && o.y > 60);
          if (jumper) { current = jumper.id; held = 0; reason = 'jump'; }
          return current;
        }
        if (f?.alive && f.drop !== 'landed') return current;
      }
      const curScore = current !== null ? score(snap, current) : -1;
      let best: number | null = null, bestS = -1;
      for (const f of snap.fighters) { if (!f.alive) continue; const s = score(snap, f.id); if (s > bestS) { bestS = s; best = f.id; } }
      if (best === null) return current;
      if (current === null || curScore < 0) { current = best; held = 0; reason = 'new focus'; return current; }
      if (best !== current && held >= config.minHold && bestS > curScore * config.switchMargin + 0.5) {
        current = best; held = 0;
        reason = snap.aliveCount <= 6 ? 'final circle' : (heat.get(best) ?? 0) > 4 ? 'active fight' : 'nearby opponents';
      }
      return current;
    },
  };
  return dir;
}
