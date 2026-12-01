// Maps simulation events to sounds, spatialised around a listener fighter (local player or spectate target).
import type { GameEvent, MatchSnapshot, FighterState } from '../shared/types';
import { RARITIES } from '../shared/types';
import { AudioManager, spatial } from './audio';

export class GameAudio {
  private stepT = new Map<number, number>();
  private lastStage = -1;
  private lastCountdown = -1;
  constructor(private a: AudioManager, private listener: () => number | null) {}

  private lpos(snap: MatchSnapshot): FighterState | null {
    const id = this.listener();
    if (id === null) return null;
    return snap.fighters[id] && snap.fighters[id].id === id ? snap.fighters[id] : snap.fighters.find((f) => f.id === id) ?? null;
  }
  private sp(snap: MatchSnapshot, x: number, z: number) {
    const l = this.lpos(snap);
    if (!l) return { pan: 0, gain: 0.35 };
    return spatial(l.pos.x, l.pos.z, x, z);
  }

  onEvents(evs: GameEvent[], snap: MatchSnapshot) {
    const me = this.listener();
    const fpos = (id: number) => (snap.fighters[id]?.id === id ? snap.fighters[id] : snap.fighters.find((f) => f.id === id));
    let shots = 0;
    for (const e of evs) {
      switch (e.t) {
        case 'shot': {
          if (++shots > 6 && e.shooter !== me) break; // cap simultaneous distant gunfire per batch
          const s = e.shooter === me ? undefined : this.sp(snap, e.from.x, e.from.z);
          if (s !== null) this.a.gunshot(e.weapon, s);
          if (e.shooter === me && e.hit !== null) this.a.hitMarker();
          break;
        }
        case 'damage': {
          const t = fpos(e.target); if (!t) break;
          const s = e.target === me ? undefined : this.sp(snap, e.at.x, e.at.z);
          if (s === null) break;
          if (e.armorDmg > 0 && t.armor <= 0) this.a.armorBreak(s);
          else this.a.hit(s, e.armorDmg > 0 && e.hpDmg === 0);
          break;
        }
        case 'elim': {
          const v = fpos(e.victim);
          if (e.victim === me) this.a.eliminatedSelf();
          else if (e.killer === me && me !== null) this.a.elimination(true);
          else if (v) { const s = this.sp(snap, v.pos.x, v.pos.z); if (s) this.a.elimination(false, s); }
          break;
        }
        case 'pickup': {
          const f = fpos(e.fighter); if (!f) break;
          const s = e.fighter === me ? undefined : this.sp(snap, f.pos.x, f.pos.z);
          if (s === null) break;
          const r = e.loot.weapon ? RARITIES.indexOf(e.loot.weapon.rarity) : 0;
          this.a.pickup(r, s ? { pan: s.pan, gain: s.gain * 0.5 } : undefined);
          break;
        }
        case 'reload': { const f = fpos(e.fighter); if (!f) break; const s = e.fighter === me ? undefined : this.sp(snap, f.pos.x, f.pos.z); if (s !== null) this.a.reload(s ? { pan: s.pan, gain: s.gain * 0.6 } : undefined); break; }
        case 'empty': if (e.fighter === me) this.a.dryFire(); break;
        case 'heal': { const f = fpos(e.fighter); if (!f) break; const s = e.fighter === me ? undefined : this.sp(snap, f.pos.x, f.pos.z); if (s !== null) this.a.heal(e.kind, s ? { pan: s.pan, gain: s.gain * 0.5 } : undefined); break; }
        case 'dodge': { const f = fpos(e.fighter); if (!f) break; const s = e.fighter === me ? undefined : this.sp(snap, f.pos.x, f.pos.z); if (s !== null) this.a.dodge(s ?? undefined); break; }
        case 'zone': if (e.shrinking && e.stage !== this.lastStage) { this.lastStage = e.stage; this.a.zoneWarning(); } break;
        case 'winner': if (e.fighter === me && me !== null) this.a.victory(); else this.a.matchEnd(); break;
        case 'phase': if (e.phase === 'lobby') { this.lastStage = -1; this.stepT.clear(); } break;
      }
    }
  }

  /** Per-frame: footsteps for the listener and the 3 nearest moving fighters, lobby countdown ticks. */
  update(dt: number, snap: MatchSnapshot) {
    if (!this.a.ready) return;
    if (snap.phase === 'prep' || snap.phase === 'deploy') {
      const c = Math.ceil(snap.phaseTime);
      if (c !== this.lastCountdown && c <= 3 && c >= 1) this.a.countdownTick(false);
      this.lastCountdown = c;
    } else this.lastCountdown = -1;
    if (snap.phase !== 'battle' && snap.phase !== 'final') return;
    const l = this.lpos(snap);
    if (!l) return;
    let heard = 0;
    for (const f of snap.fighters) {
      if (!f.alive) continue;
      const sp = Math.hypot(f.vel.x, f.vel.z);
      if (sp < 1.2) continue;
      const self = f.id === l.id;
      if (!self && (heard >= 3 || Math.hypot(f.pos.x - l.pos.x, f.pos.z - l.pos.z) > 16)) continue;
      if (!self) heard++;
      let t = (this.stepT.get(f.id) ?? 0) - dt;
      if (t <= 0) {
        t = 1.6 / Math.max(sp, 2.5);
        const s = self ? { pan: 0, gain: 0.55 } : spatial(l.pos.x, l.pos.z, f.pos.x, f.pos.z, 16);
        if (s) this.a.footstep(s);
      }
      this.stepT.set(f.id, t);
    }
  }
}
