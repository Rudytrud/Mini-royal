// Layout validator for the environment-enrichment SOLID props (kinds from src/shared/props.ts).
// Usage: npx tsx tools/validate-layout.ts   (exit 1 on any failure). Also used by tests/env-layout.test.ts.
// Rules: dry land inside the island, off bridges, no overlap with buildings/colliders, off driving
// lanes (parked vehicles: <= 1.2 m into the outer shoulder), door approaches clear (3.5 m), gaps to
// other colliders either sealed (<= 0.3 m) or >= 2.2 m, nav reachability of loot/crates/spawns/
// building interiors on the sim's own walkable grid, no new isolated pockets next to props,
// spawns >= 48, loot spots within 10% of the pre-update baseline.
import { MAP, BUILDINGS, OBSTACLES, isWater, onBridge, heightAt, distToRoad, coastRadius, DRESSING_REJECTS, DRESSING_KEYS, dressingKey, doorApproach, carOnPavement, type Obstacle } from '../src/shared/map';
import { PROP_SPECS, type PropKind } from '../src/shared/props';
import { getNav } from '../src/sim/nav';

export const BASELINE = { loot: 140, crates: 27, spawns: 56 }; // measured before any dressing (empty DRESSING section)
const VEHICLES = new Set(['car', 'pickup', 'van', 'delivery_truck', 'jeep', 'mil_truck']);
const STREET = new Set(['car', 'pickup', 'van']);
const GAP = 2.2, FLUSH = 0.3, PARK = 1.2;
type Box = { x0: number; x1: number; z0: number; z1: number };
// everything the DRESSING section added: PropKinds plus extra containers (2-high stacks) / sandbags
const isProp = (o: Obstacle) => DRESSING_KEYS.has(dressingKey(o));
const sameBox = (a: Box, b: Box) => Math.abs(a.x0 - b.x0) + Math.abs(a.x1 - b.x1) + Math.abs(a.z0 - b.z0) + Math.abs(a.z1 - b.z1) < 1e-6;
/** a narrow gap is sealed (not a trap) when a third box collider flush to both fills its middle */
function gapFilled(a: Box, b: Box): boolean {
  const ax = (lo0: number, hi0: number, lo1: number, hi1: number) => hi0 < lo1 ? (hi0 + lo1) / 2 : hi1 < lo0 ? (hi1 + lo0) / 2 : (Math.max(lo0, lo1) + Math.min(hi0, hi1)) / 2;
  const mx = ax(a.x0, a.x1, b.x0, b.x1), mz = ax(a.z0, a.z1, b.z0, b.z1), m = { x0: mx, x1: mx, z0: mz, z1: mz };
  for (const o of OBSTACLES) { if (o.r > 0) continue; const q = boxOf(o); if (gapBB(m, q) <= FLUSH && gapBB(q, a) <= FLUSH && gapBB(q, b) <= FLUSH) return true; }
  return false;
}
function boxOf(o: { x: number; z: number; w: number; d: number; rot: number }): Box {
  const t = Math.abs(Math.sin(o.rot)) > 0.5; const w = t ? o.d : o.w, d = t ? o.w : o.d;
  return { x0: o.x - w / 2, x1: o.x + w / 2, z0: o.z - d / 2, z1: o.z + d / 2 };
}
function gapBB(a: Box, b: Box) {
  const dx = Math.max(a.x0 - b.x1, b.x0 - a.x1), dz = Math.max(a.z0 - b.z1, b.z0 - a.z1);
  if (dx < 0 && dz < 0) return Math.max(dx, dz);
  return Math.hypot(Math.max(0, dx), Math.max(0, dz));
}
function gapObs(a: Box, o: Obstacle) {
  if (o.r > 0) {
    const r = o.kind === 'tree' || o.kind === 'pine' ? Math.min(o.r, 0.5) : o.r;
    const qx = Math.max(a.x0, Math.min(o.x, a.x1)), qz = Math.max(a.z0, Math.min(o.z, a.z1));
    return Math.hypot(o.x - qx, o.z - qz) - r;
  }
  return gapBB(a, boxOf(o));
}
function samples(f: Box, step = 0.5): [number, number][] {
  const out: [number, number][] = [];
  const nx = Math.max(1, Math.ceil((f.x1 - f.x0) / step)), nz = Math.max(1, Math.ceil((f.z1 - f.z0) / step));
  for (let i = 0; i <= nx; i++) for (let k = 0; k <= nz; k++) out.push([f.x0 + ((f.x1 - f.x0) * i) / nx, f.z0 + ((f.z1 - f.z0) * k) / nz]);
  return out;
}

export interface LayoutReport { ok: boolean; errors: string[]; warnings: string[]; lines: string[]; total: number; byRegion: Record<string, number>; byKind: Record<string, number> }

export function validateLayout(): LayoutReport {
  const errors: string[] = [], warnings: string[] = [], lines: string[] = [];
  const props = OBSTACLES.filter(isProp);
  const tag = (o: Obstacle) => `#${o.id} ${o.kind}@${o.region}(${o.x.toFixed(1)},${o.z.toFixed(1)})`;
  let minGap = Infinity, minGapWho = '';
  for (const o of props) {
    const sp = PROP_SPECS[o.kind as PropKind];
    if (sp && STREET.has(o.kind) && !carOnPavement(boxOf(o))) errors.push(`${tag(o)} parked on a lawn (needs road shoulder or house driveway)`);
    if (sp && (o.w !== sp.w || o.d !== sp.d || o.h !== sp.h || o.los !== sp.los || o.r !== 0)) errors.push(`${tag(o)} footprint differs from PROP_SPECS`);
    if (!(o.rot === 0 || Math.abs(o.rot - Math.PI / 2) < 1e-9)) errors.push(`${tag(o)} rot must be 0 or PI/2`);
    const f = boxOf(o);
    let road = Infinity, wet = false, out = false, bridge = false;
    for (const [x, z] of samples(f)) {
      if (Math.hypot(x, z) > coastRadius(Math.atan2(z, x)) - 1) out = true;
      if (isWater(x, z) || heightAt(x, z) < 0.15) wet = true;
      if (onBridge(x, z)) bridge = true;
      road = Math.min(road, distToRoad(x, z));
    }
    if (out) errors.push(`${tag(o)} outside the island`);
    if (wet) errors.push(`${tag(o)} in water`);
    if (bridge) errors.push(`${tag(o)} on a bridge`);
    if (VEHICLES.has(o.kind)) { if (road < -PARK - 1e-6) errors.push(`${tag(o)} parked ${(-road).toFixed(2)} m into the road (max ${PARK})`); }
    else if (road < 0) errors.push(`${tag(o)} on a road lane`);
    for (const b of BUILDINGS) {
      const g = gapBB(f, { x0: b.x - b.w / 2, x1: b.x + b.w / 2, z0: b.z - b.d / 2, z1: b.z + b.d / 2 });
      if (g < 0.01) errors.push(`${tag(o)} intersects building ${b.id}`);
      else if (g > FLUSH && g < GAP) errors.push(`${tag(o)} leaves a ${g.toFixed(2)} m gap to building ${b.id}`);
      if (g >= 0.01 && g < minGap) { minGap = g > FLUSH ? g : minGap; if (g > FLUSH && g <= minGap) minGapWho = `${tag(o)} ↔ building ${b.id}`; }
    }
    for (const q of OBSTACLES) {
      if (q === o) continue;
      if (isProp(q) && q.id < o.id) continue; // each prop pair once
      if (q.r === 0 && sameBox(f, boxOf(q)) && q.kind === 'container') continue; // 2-high stack: same footprint
      const g = gapObs(f, q);
      if (g < 0.01) errors.push(`${tag(o)} intersects ${tag(q)}`);
      else if (g > FLUSH && g < GAP && !(q.r === 0 && gapFilled(f, boxOf(q)))) errors.push(`${tag(o)} leaves a ${g.toFixed(2)} m gap to ${tag(q)}`);
      if (g > FLUSH && g < minGap && !(q.r === 0 && gapFilled(f, boxOf(q)))) { minGap = g; minGapWho = `${tag(o)} ↔ ${tag(q)}`; }
    }
  }
  // door approaches: nothing (new or old) within 3.5 m in front of an accessible door
  for (const b of BUILDINGS) {
    if (!b.accessible) continue;
    const a = doorApproach(b);
    for (const q of OBSTACLES) if (gapObs(a, q) < 0.01) (isProp(q) ? errors : warnings).push(`door of building ${b.id} (${b.style} ${b.region}) blocked by ${tag(q)}${isProp(q) ? '' : ' (pre-existing)'}`);
  }
  // ---- navigation on the sim's own walkable grid
  const nav = getNav();
  const DIM = 385, ORIGIN = -192;
  const start = nav.nearest(-12, -20, 6);
  const comp = new Int32Array(DIM * DIM).fill(-1);
  const flood = (s: number, id: number) => {
    const st = [s]; comp[s] = id; let n = 0;
    while (st.length) {
      const c = st.pop()!; n++;
      const cx = Math.floor(c / DIM), cz = c % DIM;
      for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
        if (!ox && !oz) continue;
        const nx = cx + ox, nz = cz + oz; if (nx < 0 || nz < 0 || nx >= DIM || nz >= DIM) continue;
        const ni = nx * DIM + nz;
        if (!nav.walk[ni] || comp[ni] >= 0) continue;
        if (ox && oz && (!nav.walk[c + ox * DIM] || !nav.walk[c + oz])) continue;
        comp[ni] = id; st.push(ni);
      }
    }
    return n;
  };
  const mainN = flood(start, 0);
  let isolated = 0; let id = 1;
  const pockets: { n: number; x: number; z: number }[] = [];
  for (let i = 0; i < DIM * DIM; i++) if (nav.walk[i] && comp[i] < 0) { const n = flood(i, id++); isolated += n; pockets.push({ n, x: nav.cx(i), z: nav.cz(i) }); }
  const reach = (x: number, z: number, r = 10) => { const i = nav.nearest(x, z, r); return i >= 0 && comp[i] === 0; };
  const unLoot = MAP.lootSpots.filter((l) => !reach(l.pos.x, l.pos.z)).length;
  const unCrate = MAP.crates.filter((c) => !reach(c.pos.x, c.pos.z)).length;
  const unSpawn = MAP.spawns.filter((s) => !reach(s.x, s.z)).length;
  if (unLoot) errors.push(`${unLoot} loot spots unreachable`);
  if (unCrate) errors.push(`${unCrate} crates unreachable`);
  if (unSpawn) errors.push(`${unSpawn} spawns unreachable`);
  let unB = 0;
  for (const b of BUILDINGS) if (b.accessible && !reach(b.x, b.z, 3)) { unB++; errors.push(`interior of building ${b.id} (${b.style} ${b.region}) unreachable`); }
  // pockets: any isolated walkable cell within 3 m of a new prop is a trap we created
  for (const p of pockets) {
    const near = props.find((o) => gapBB(boxOf(o), { x0: p.x, x1: p.x, z0: p.z, z1: p.z }) < 3);
    if (near) errors.push(`isolated walkable pocket (${p.n} cells) at (${p.x},${p.z}) next to ${tag(near)}`);
  }
  if (MAP.spawns.length < 48) errors.push(`only ${MAP.spawns.length} spawns (need >= 48)`);
  if (MAP.lootSpots.length < BASELINE.loot * 0.9) errors.push(`loot spots dropped to ${MAP.lootSpots.length} (baseline ${BASELINE.loot})`);
  // ---- counts
  const byRegion: Record<string, number> = {}, byKind: Record<string, number> = {};
  for (const o of props) { byRegion[o.region] = (byRegion[o.region] ?? 0) + 1; byKind[o.kind] = (byKind[o.kind] ?? 0) + 1; }
  lines.push(`solid props: ${props.length}`);
  lines.push('by region: ' + Object.entries(byRegion).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
  lines.push('by kind  : ' + Object.entries(byKind).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
  lines.push(`loot spots ${MAP.lootSpots.length} (baseline ${BASELINE.loot}), crates ${MAP.crates.length} (baseline ${BASELINE.crates}), spawns ${MAP.spawns.length} (baseline ${BASELINE.spawns})`);
  lines.push(`nav: main component ${mainN} cells, ${pockets.length} isolated pockets (${isolated} cells, pre-existing unless flagged); unreachable loot ${unLoot}, crates ${unCrate}, spawns ${unSpawn}, interiors ${unB}`);
  lines.push(`narrowest open gap prop↔collider: ${minGap === Infinity ? '-' : minGap.toFixed(2) + ' m'} (${minGapWho})`);
  lines.push(`placement rejects inside map.ts (skipped, not placed): ${DRESSING_REJECTS.length}`);
  return { ok: errors.length === 0, errors, warnings, lines, total: props.length, byRegion, byKind };
}

if (process.argv[1] && /validate-layout/.test(process.argv[1])) {
  const r = validateLayout();
  for (const l of r.lines) console.log(l);
  if (process.argv.includes('-v')) for (const j of DRESSING_REJECTS) console.log(`  reject ${j.kind}@${j.region} (${j.x.toFixed(1)},${j.z.toFixed(1)}): ${j.why}`);
  for (const w of r.warnings) console.log('WARN ', w);
  for (const e of r.errors) console.log('FAIL ', e);
  console.log(r.ok ? 'LAYOUT OK' : `LAYOUT FAILED (${r.errors.length} errors)`);
  process.exit(r.ok ? 0 : 1);
}
