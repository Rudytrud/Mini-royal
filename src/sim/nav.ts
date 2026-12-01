// Walkable grid + A* with string-pulling smoothing and a small path cache.
// Built once per process from the frozen MAP (deterministic). Cells are 1 m, centered on integer coords.
import { isWalkable, isWater, BUILDINGS } from '../shared/map';
import type { Vec2 } from '../shared/types';

const ORIGIN = -192;
const DIM = 385; // covers -192..192
const N = DIM * DIM;
const NAV_R = 0.42; // slightly under fighter radius so 1.8 m doors stay open on a 1 m lattice
const SQRT2 = Math.SQRT2;

export interface NavStats { buildMs: number; searches: number; searchMs: number; cacheHits: number; expansions: number; failed: number }

/** Per-simulation path cache + per-tick search budget (kept per sim so matches stay deterministic). */
export class PathContext {
  readonly cache = new Map<number, Vec2[]>();
  used = 0;
  constructor(public budget = 6) {}
  newTick() { this.used = 0; }
  get hasBudget() { return this.used < this.budget; }
}

export class NavGrid {
  readonly walk = new Uint8Array(N);
  /** extra traversal cost near obstacles/water (keeps bots off walls) */
  readonly penalty = new Float32Array(N);
  readonly stats: NavStats = { buildMs: 0, searches: 0, searchMs: 0, cacheHits: 0, expansions: 0, failed: 0 };
  private g = new Float32Array(N);
  private f = new Float32Array(N);
  private parent = new Int32Array(N);
  private seen = new Uint32Array(N);
  private closed = new Uint32Array(N);
  private gen = 1;
  private heap = new Int32Array(N);
  private heapN = 0;


  constructor() {
    const t0 = now();
    for (let cx = 0; cx < DIM; cx++) for (let cz = 0; cz < DIM; cz++) {
      const x = cx + ORIGIN, z = cz + ORIGIN;
      if (x * x + z * z > 192 * 192) continue;
      // conservative on water: every half-meter sample around the cell must be land/bridge,
      // so paths never graze sub-cell shoreline corners that the mover would reject
      this.walk[cx * DIM + cz] = isWalkable(x, z, NAV_R) && !isWater(x - 0.5, z - 0.5) && !isWater(x + 0.5, z - 0.5) && !isWater(x - 0.5, z + 0.5) && !isWater(x + 0.5, z + 0.5) ? 1 : 0;
    }
    // clearance penalty via 2-pass distance (chebyshev) up to 3 cells
    const dist = new Uint8Array(N).fill(3);
    for (let i = 0; i < N; i++) if (!this.walk[i]) dist[i] = 0;
    for (let pass = 0; pass < 3; pass++) {
      for (let cx = 1; cx < DIM - 1; cx++) for (let cz = 1; cz < DIM - 1; cz++) {
        const i = cx * DIM + cz; if (dist[i] === 0) continue;
        let m = dist[i];
        for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) { const d = dist[i + ox * DIM + oz] + 1; if (d < m) m = d; }
        dist[i] = m;
      }
    }
    for (let i = 0; i < N; i++) this.penalty[i] = dist[i] === 1 ? 1.6 : dist[i] === 2 ? 0.5 : 0;
    // door cells: no penalty, so bots happily path through doorways
    for (const b of BUILDINGS) {
      if (!b.accessible) continue;
      const dx = b.door === 'e' ? b.w / 2 : b.door === 'w' ? -b.w / 2 : 0;
      const dz = b.door === 's' ? b.d / 2 : b.door === 'n' ? -b.d / 2 : 0;
      const nx = Math.sign(dx), nz = Math.sign(dz);
      for (let k = -2; k <= 2; k++) {
        const i = this.idx(b.x + dx + nx * k, b.z + dz + nz * k);
        if (i >= 0 && this.walk[i]) this.penalty[i] = Math.min(this.penalty[i], 0.3);
      }
    }
    this.stats.buildMs = now() - t0;
  }

  idx(x: number, z: number): number {
    const cx = Math.round(x - ORIGIN), cz = Math.round(z - ORIGIN);
    if (cx < 0 || cz < 0 || cx >= DIM || cz >= DIM) return -1;
    return cx * DIM + cz;
  }
  cx(i: number) { return Math.floor(i / DIM) + ORIGIN; }
  cz(i: number) { return (i % DIM) + ORIGIN; }
  walkableAt(x: number, z: number): boolean { const i = this.idx(x, z); return i >= 0 && this.walk[i] === 1; }

  /** nearest walkable cell index within maxR cells (spiral rings), or -1 */
  nearest(x: number, z: number, maxR = 8): number {
    const i0 = this.idx(x, z);
    if (i0 >= 0 && this.walk[i0]) return i0;
    const cx = Math.round(x - ORIGIN), cz = Math.round(z - ORIGIN);
    let best = -1, bd = Infinity;
    for (let r = 1; r <= maxR; r++) {
      for (let ox = -r; ox <= r; ox++) for (let oz = -r; oz <= r; oz++) {
        if (Math.max(Math.abs(ox), Math.abs(oz)) !== r) continue;
        const ax = cx + ox, az = cz + oz;
        if (ax < 0 || az < 0 || ax >= DIM || az >= DIM) continue;
        const i = ax * DIM + az;
        if (!this.walk[i]) continue;
        const d = (ax + ORIGIN - x) ** 2 + (az + ORIGIN - z) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
      if (best >= 0) return best;
    }
    return -1;
  }
  nearestPoint(x: number, z: number, maxR = 8): Vec2 | null {
    const i = this.nearest(x, z, maxR); return i < 0 ? null : { x: this.cx(i), z: this.cz(i) };
  }

  /** every sample along the segment lands on a walkable cell */
  lineWalkable(ax: number, az: number, bx: number, bz: number): boolean {
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
    const n = Math.ceil(len / 0.35);
    for (let k = 0; k <= n; k++) {
      const t = n === 0 ? 0 : k / n;
      const i = this.idx(ax + dx * t, az + dz * t);
      if (i < 0 || !this.walk[i]) return false;
    }
    return true;
  }

  private push(i: number) {
    const h = this.heap, f = this.f; let k = this.heapN++;
    h[k] = i;
    while (k > 0) { const p = (k - 1) >> 1; if (f[h[p]] <= f[i]) break; h[k] = h[p]; k = p; }
    h[k] = i;
  }
  private pop(): number {
    const h = this.heap, f = this.f; const top = h[0]; const last = h[--this.heapN];
    let k = 0; const n = this.heapN;
    while (true) {
      let c = 2 * k + 1; if (c >= n) break;
      if (c + 1 < n && f[h[c + 1]] < f[h[c]]) c++;
      if (f[h[c]] >= f[last]) break;
      h[k] = h[c]; k = c;
    }
    if (n > 0) h[k] = last;
    return top;
  }

  /**
   * Smoothed path from a to b as waypoints (excluding the start, including the goal).
   * Returns null if unreachable. Expansions are capped; on cap the partial path to the closest node is returned.
   */
  findPath(ax: number, az: number, bx: number, bz: number, ctx: PathContext | null = null, maxExpand = 24000): Vec2[] | null {
    const t0 = now();
    const s = this.nearest(ax, az, 4), goal = this.nearest(bx, bz, 10);
    if (s < 0 || goal < 0) { this.stats.failed++; return null; }
    // cache keyed by 2 m buckets of start and goal
    const q = (v: number) => Math.floor((v + 200) / 2);
    const key2 = ((q(this.cx(s)) * 256 + q(this.cz(s))) * 256 + q(this.cx(goal))) * 256 + q(this.cz(goal));
    const cached = ctx ? ctx.cache.get(key2) : undefined;
    if (cached && cached.length && this.lineWalkable(ax, az, cached[0].x, cached[0].z)) {
      this.stats.cacheHits++;
      const out = cached.slice(); out[out.length - 1] = { x: bx, z: bz };
      if (!this.walkableAt(bx, bz)) out[out.length - 1] = cached[cached.length - 1];
      return out;
    }
    this.stats.searches++; if (ctx) ctx.used++;
    const gen = ++this.gen;
    const g = this.g, f = this.f, par = this.parent, seen = this.seen, closed = this.closed, walk = this.walk, pen = this.penalty;
    const gx = this.cx(goal), gz = this.cz(goal);
    const W = 1.25; // mildly greedy heuristic: much faster, paths stay near-optimal after smoothing
    const hOf = (i: number) => { const dx = Math.abs(this.cx(i) - gx), dz = Math.abs(this.cz(i) - gz); return W * (dx + dz + (SQRT2 - 2) * Math.min(dx, dz)); };
    this.heapN = 0;
    g[s] = 0; f[s] = hOf(s); par[s] = -1; seen[s] = gen; this.push(s);
    let best = s, bestH = f[s], found = false, exp = 0;
    while (this.heapN > 0) {
      const cur = this.pop();
      if (closed[cur] === gen) continue;
      closed[cur] = gen;
      if (cur === goal) { found = true; break; }
      if (++exp > maxExpand) break;
      const hc = f[cur] - g[cur];
      if (hc < bestH) { bestH = hc; best = cur; }
      const ccx = Math.floor(cur / DIM), ccz = cur % DIM;
      for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
        if (!ox && !oz) continue;
        const nx = ccx + ox, nz = ccz + oz;
        if (nx < 0 || nz < 0 || nx >= DIM || nz >= DIM) continue;
        const ni = nx * DIM + nz;
        if (!walk[ni] || closed[ni] === gen) continue;
        if (ox && oz && (!walk[cur + ox * DIM] || !walk[cur + oz])) continue; // no corner cutting
        const ng = g[cur] + (ox && oz ? SQRT2 : 1) + pen[ni];
        if (seen[ni] === gen && ng >= g[ni]) continue;
        seen[ni] = gen; g[ni] = ng; par[ni] = cur; f[ni] = ng + hOf(ni);
        this.push(ni);
      }
    }
    this.stats.expansions += exp;
    const end = found ? goal : best;
    if (!found && end === s) { this.stats.failed++; this.stats.searchMs += now() - t0; return null; }
    // reconstruct cell path
    const cells: number[] = [];
    for (let c = end; c !== -1; c = par[c]) cells.push(c);
    cells.reverse();
    // string pulling
    const pts: Vec2[] = [];
    let anchorX = ax, anchorZ = az;
    for (let k = 1; k < cells.length; k++) {
      const nx = this.cx(cells[k]), nz = this.cz(cells[k]);
      if (!this.lineWalkable(anchorX, anchorZ, nx, nz)) {
        const px = this.cx(cells[k - 1]), pz = this.cz(cells[k - 1]);
        pts.push({ x: px, z: pz }); anchorX = px; anchorZ = pz;
      }
    }
    const lx = this.cx(end), lz = this.cz(end);
    pts.push(found && this.walkableAt(bx, bz) && this.lineWalkable(lx, lz, bx, bz) ? { x: bx, z: bz } : { x: lx, z: lz });
    if (found && ctx) {
      if (ctx.cache.size > 2048) ctx.cache.clear();
      ctx.cache.set(key2, pts.slice());
    }
    this.stats.searchMs += now() - t0;
    return pts;
  }
}

function now(): number { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }

let shared: NavGrid | null = null;
export function getNav(): NavGrid { return shared ?? (shared = new NavGrid()); }
