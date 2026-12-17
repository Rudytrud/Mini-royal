// Survival zone: schedule from BALANCE.zone, centers always inside the previous circle and on land.
import { BALANCE } from '../shared/balance';
import { MAP, isWater } from '../shared/map';
import { Rng } from '../shared/rng';
import type { Vec2, ZoneState } from '../shared/types';
import { getNav } from './nav';

const STAGES = BALANCE.zone.stages;

export class Zone {
  readonly state: ZoneState;
  /** precomputed circle centers per stage (index i = center after stage i shrinks) */
  private centers: Vec2[] = [];
  private startCenter: Vec2 = { x: 0, z: 0 };
  private startRadius = BALANCE.zone.initialRadius;
  private stageT = 0; // time inside current stage
  done = false;

  constructor(rng: Rng, private firstWait: number = STAGES[0].wait) {
    const nav = getNav();
    const target = rng.pick(MAP.zoneCenters);
    let c: Vec2 = { x: 0, z: 0 }, R = BALANCE.zone.initialRadius;
    for (let i = 0; i < STAGES.length; i++) {
      const r = STAGES[i].radius;
      const maxOff = Math.max(0, R - r);
      let best: Vec2 = c, bestS = -Infinity;
      for (let k = 0; k < 18; k++) {
        // move toward the final target, with jitter, never leaving the previous circle
        const tx = target.x - c.x, tz = target.z - c.z, td = Math.hypot(tx, tz);
        const ang = (td > 0.01 ? Math.atan2(tz, tx) : rng.next() * Math.PI * 2) + rng.range(-1.1, 1.1);
        const d = Math.min(maxOff, td * rng.range(0.4, 1.0) + rng.range(0, maxOff * 0.25)) * (k === 0 ? 0 : 1);
        let p = { x: c.x + Math.cos(ang) * d, z: c.z + Math.sin(ang) * d };
        if (Math.hypot(p.x - c.x, p.z - c.z) > maxOff) continue;
        if (r < 1) { const q = nav.nearestPoint(p.x, p.z, 10); if (!q || Math.hypot(q.x - c.x, q.z - c.z) > maxOff + 0.01) continue; p = q; }
        const s = landScore(p, Math.max(r, 3), rng) * 3 - Math.hypot(p.x - target.x, p.z - target.z) / Math.max(30, R) + (nav.walkableAt(p.x, p.z) ? 0.6 : 0);
        if (s > bestS) { bestS = s; best = p; }
      }
      this.centers.push(best);
      c = best; R = r;
    }
    this.state = {
      center: { ...this.startCenter }, radius: this.startRadius,
      nextCenter: { ...this.centers[0] }, nextRadius: STAGES[0].radius,
      stage: 0, shrinking: false, timeToNext: this.firstWait, dps: STAGES[0].dps,
    };
  }

  /** advance; returns true when a wait/shrink transition happened */
  step(dt: number): boolean {
    if (this.done) return false;
    const z = this.state, st = STAGES[z.stage];
    const wait = z.stage === 0 ? this.firstWait : st.wait;
    this.stageT += dt;
    let changed = false;
    if (!z.shrinking) {
      z.timeToNext = Math.max(0, wait - this.stageT);
      if (this.stageT >= wait) { z.shrinking = true; changed = true; z.timeToNext = st.shrink; }
    }
    if (z.shrinking) {
      const k = Math.min(1, (this.stageT - wait) / st.shrink);
      const from = z.stage === 0 ? this.startCenter : this.centers[z.stage - 1];
      const fromR = z.stage === 0 ? this.startRadius : STAGES[z.stage - 1].radius;
      const to = this.centers[z.stage];
      z.center.x = from.x + (to.x - from.x) * k; z.center.z = from.z + (to.z - from.z) * k;
      z.radius = fromR + (st.radius - fromR) * k;
      z.timeToNext = Math.max(0, wait + st.shrink - this.stageT);
      if (k >= 1) {
        if (z.stage < STAGES.length - 1) {
          z.stage++; this.stageT = 0; z.shrinking = false;
          const ns = STAGES[z.stage];
          z.nextCenter.x = this.centers[z.stage].x; z.nextCenter.z = this.centers[z.stage].z;
          z.nextRadius = ns.radius; z.dps = ns.dps; z.timeToNext = ns.wait;
        } else { this.done = true; z.timeToNext = 0; }
        changed = true;
      }
    }
    return changed;
  }

  outside(p: Vec2): boolean { const z = this.state; return Math.hypot(p.x - z.center.x, p.z - z.center.z) > z.radius; }
  get lastStage(): boolean { return this.state.stage >= STAGES.length - 1; }
}

function landScore(c: Vec2, r: number, rng: Rng): number {
  let land = 0; const n = 24;
  for (let i = 0; i < n; i++) {
    const a = rng.next() * Math.PI * 2, d = Math.sqrt(rng.next()) * r;
    if (!isWater(c.x + Math.cos(a) * d, c.z + Math.sin(a) * d) && Math.hypot(c.x + Math.cos(a) * d, c.z + Math.sin(a) * d) < 165) land++;
  }
  return land / n;
}
