// Headless simulation tests + soak. Run: npx tsx tests/sim.test.ts   (MATCHES=20 by default)
import { BALANCE } from '../src/shared/balance';
import { MAP, BUILDINGS, segmentBlocked, isWater } from '../src/shared/map';
import { Rng } from '../src/shared/rng';
import { PERSONALITIES, CHARACTER_IDS } from '../src/shared/types';
import type { FighterInput, FighterState, GameEvent, Personality } from '../src/shared/types';
import { Simulation, EMPTY_INPUT } from '../src/sim/simulation';
import type { RosterEntry, SimFighterState } from '../src/sim/simulation';
import { MatchController } from '../src/sim/match';
import { getNav } from '../src/sim/nav';
import { sanitizeName } from '../src/sim/names';
import { SIM } from '../src/sim/config';
import { Zone } from '../src/sim/zone';
import { overlapsCollider } from '../src/sim/geom';

const DT = 1 / BALANCE.tickRate;
let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) pass++; else fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}

function roster(humanAt: number[] = [], cosmeticsSeed = 1): RosterEntry[] {
  const r = new Rng(cosmeticsSeed);
  return Array.from({ length: BALANCE.fighters }, (_, i) => ({
    name: humanAt.includes(i) ? 'Tester' : `Bot T${i}`,
    owner: humanAt.includes(i) ? 'human' : 'filler',
    control: humanAt.includes(i) ? 'manual' : 'ai',
    personality: PERSONALITIES[i % PERSONALITIES.length],
    cosmetics: { character: r.pick(CHARACTER_IDS), tint: r.int(0, 3), backpack: r.int(0, 2) },
  }) as RosterEntry);
}
let seqN = 1;
function inp(p: Partial<FighterInput>): FighterInput { return { ...EMPTY_INPUT, ...p, seq: seqN++ }; }
/** freeze everyone except the listed fighters far away so unit checks are isolated */
function isolate(sim: Simulation, keep: number[]) {
  sim.fighters.forEach((f, i) => { if (!keep.includes(i)) { f.alive = false; f.hp = 0; f.placement = 99; } });
}

// ======================================================================= unit checks
console.log('--- unit checks');
{
  // armor before health (direct damage call + real shot)
  const sim = new Simulation({ seed: 11, matchNumber: 1, roster: roster([0, 1]) });
  isolate(sim, [0, 1]);
  const [a, b] = sim.fighters;
  b.armor = 20; b.spawnProtectT = 0;
  const ev: GameEvent[] = [];
  sim.damage(b, a, 30, ev, false);
  check('armor absorbs damage before health', b.armor === 0 && b.hp === 90, `armor=${b.armor} hp=${b.hp}`);
  b.armor = 50; b.hp = 100;
  sim.damage(b, a, 5, ev, false);
  check('small hit only touches armor', b.armor === 45 && b.hp === 100);
}
{
  // fire-rate enforcement (spam fire + many inputs per tick)
  const sim = new Simulation({ seed: 12, matchNumber: 1, roster: roster([0]) });
  isolate(sim, [0]);
  const f = sim.fighters[0];
  f.ammo.light = 999;
  let shots = 0;
  const ticks = 2 * BALANCE.tickRate;
  for (let t = 0; t < ticks; t++) {
    for (let k = 0; k < 10; k++) sim.submitInput(0, inp({ fire: true, aim: 0 }));
    for (const e of sim.step(DT)) if (e.t === 'shot') shots++;
  }
  const maxShots = Math.ceil(2 / BALANCE.weapons.pistol.fireInterval) + 1;
  check('fire interval enforced server-side', shots <= maxShots && shots >= maxShots - 3, `${shots} shots in 2 s (max ${maxShots}) incl. reloads`);
  const stale = sim.submitInput(0, { ...EMPTY_INPUT, seq: 1, fire: true });
  check('stale/replayed input sequence rejected', !stale);
}
{
  // input validation: oversized move vector, NaN aim, bogus slot
  const sim = new Simulation({ seed: 13, matchNumber: 1, roster: roster([0]) });
  isolate(sim, [0]);
  const f = sim.fighters[0]; f.spawnProtectT = 0;
  const x0 = f.pos.x, z0 = f.pos.z, aim0 = f.aim;
  let maxStep = 0;
  for (let t = 0; t < 20; t++) {
    const px = f.pos.x, pz = f.pos.z;
    sim.submitInput(0, inp({ moveX: 40, moveZ: -30, aim: NaN, switchSlot: 7 }));
    sim.step(DT);
    maxStep = Math.max(maxStep, Math.hypot(f.pos.x - px, f.pos.z - pz));
  }
  check('move vector clamped (no speed hack)', maxStep <= BALANCE.fighter.speed * DT * 1.001 + 1e-9, `max step ${maxStep.toFixed(3)} m/tick`);
  check('NaN aim ignored, invalid slot ignored', Math.abs(f.aim - aim0) < 1e-9 && f.activeSlot === 0 && Number.isFinite(f.pos.x + f.pos.z) && (f.pos.x !== x0 || f.pos.z !== z0), `aim ${f.aim} vs ${aim0}, slot ${f.activeSlot}, moved ${(Math.hypot(f.pos.x - x0, f.pos.z - z0)).toFixed(2)} m from (${x0.toFixed(1)},${z0.toFixed(1)})`);
}
{
  // no damage through walls: shoot across the closed office block in the Industrial District
  const office = BUILDINGS.find((b) => b.style === 'office')!;
  const sim = new Simulation({ seed: 14, matchNumber: 1, roster: roster([0, 1]) });
  isolate(sim, [0, 1]);
  const [a, b] = sim.fighters;
  a.pos = { x: office.x - office.w / 2 - 2, z: office.z }; b.pos = { x: office.x + office.w / 2 + 2, z: office.z };
  b.spawnProtectT = 0; a.weapons[1] = { kind: 'rifle', rarity: 'legendary', mag: 30 }; a.activeSlot = 1; a.ammo.medium = 150;
  let shots = 0;
  for (let t = 0; t < 40; t++) { sim.submitInput(0, inp({ fire: true, aim: 0 })); for (const e of sim.step(DT)) if (e.t === 'shot') shots++; }
  check('bullets stop at walls (no damage through buildings)', shots > 5 && b.hp === 100, `${shots} shots, target hp ${b.hp}`);
  // and the same shot in the open does hit
  a.pos = { x: 60, z: 30 }; b.pos = { x: 68, z: 30 };
  let hits = 0;
  for (let t = 0; t < 40; t++) { sim.submitInput(0, inp({ fire: true, aim: 0 })); for (const e of sim.step(DT)) if (e.t === 'damage') hits++; }
  check('same weapon hits in the open', hits > 0 && (b.hp < 100 || !b.alive), `${hits} hits`);
  // low cover (h<1) does not block LOS
  const low = MAP.aabbs.find((x) => x.h < 1.0 && x.los);
  if (low) {
    const cz = (low.minZ + low.maxZ) / 2, cx = (low.minX + low.maxX) / 2;
    const wide = low.maxX - low.minX > low.maxZ - low.minZ;
    const blocked = wide ? segmentBlocked(cx, cz - 3, cx, cz + 3) : segmentBlocked(cx - 3, cz, cx + 3, cz);
    check('low cover (h<1) does not block bullets', blocked < 0);
  }
}
{
  // hybrid switch preserves state + rate limit
  const sim = new Simulation({ seed: 15, matchNumber: 1, roster: roster([3]) });
  for (let t = 0; t < 60; t++) { sim.submitInput(3, inp({ moveX: 1, aim: 0 })); sim.step(DT); }
  const f = sim.fighters[3];
  const before = JSON.stringify({ pos: f.pos, hp: f.hp, armor: f.armor, weapons: f.weapons, ammo: f.ammo, med: f.medkits, sh: f.shields, kills: f.kills });
  const ok1 = sim.setControl(3, 'ai');
  const after = JSON.stringify({ pos: f.pos, hp: f.hp, armor: f.armor, weapons: f.weapons, ammo: f.ammo, med: f.medkits, sh: f.shields, kills: f.kills });
  const ok2 = sim.setControl(3, 'manual'); // too soon: rate limited
  check('manual→AI keeps position/health/inventory/ammo', ok1 && before === after && f.control === 'ai');
  check('control switch is rate limited', !ok2 && f.control === 'ai');
  for (let t = 0; t < 40; t++) { sim.submitInput(3, inp({ moveX: -1 })); sim.step(DT); } // ignored while AI drives
  const mid = JSON.stringify({ hp: f.hp, weapons: f.weapons, ammo: f.ammo, pos: f.pos });
  const ok3 = sim.setControl(3, 'manual');
  check('AI→manual hands back the same fighter (no reset)', ok3 && f.control === 'manual' && mid === JSON.stringify({ hp: f.hp, weapons: f.weapons, ammo: f.ammo, pos: f.pos }));
  check('fillers cannot be switched to manual', !sim.setControl(4, 'manual'));
}
{
  // cosmetics/characters never change stats: same seed, different cosmetics → identical simulation
  const run = (cs: number) => {
    const sim = new Simulation({ seed: 77, matchNumber: 1, roster: roster([], cs) });
    for (let t = 0; t < 1800; t++) sim.step(DT);
    return sim.fighters.map((f) => `${f.pos.x.toFixed(4)},${f.pos.z.toFixed(4)},${f.hp.toFixed(3)},${f.armor},${f.kills},${f.alive}`).join('|');
  };
  const h1 = run(1), h2 = run(999);
  check('cosmetics/characters never change outcomes (90 s identical)', h1 === h2);
}
{
  // disconnect → AI takeover after timeout, reconnect reclaims
  const mc = new MatchController(5, { lobby: 0.1 });
  mc.join('h1', { name: '  <b>Ann</b>​ ', cosmetics: { character: 'cluck', tint: 1, backpack: 0 }, personality: 'tactical', control: 'manual' });
  while (mc.phase !== 'battle') mc.step();
  const id = mc.fighterOf('h1')!;
  const f = mc.sim!.fighters[id];
  check('human gets a fighter in the next match', id !== null && f.owner === 'human' && f.control === 'manual');
  check('display name sanitized', f.name === 'Ann', JSON.stringify(f.name));
  for (let t = 0; t < 40; t++) { mc.input('h1', inp({ moveX: 0.5, aim: 1 })); mc.step(); }
  mc.disconnect('h1');
  const tAt = mc.sim!.time;
  let tookOver = -1;
  for (let t = 0; t < (SIM.disconnectTimeout + 1) * BALANCE.tickRate; t++) { mc.step(); if (f.control === 'ai' && tookOver < 0) tookOver = mc.sim!.time - tAt; }
  check('disconnect → AI takes over after timeout', f.control === 'ai' && tookOver >= SIM.disconnectTimeout - 0.2 && tookOver <= SIM.disconnectTimeout + 0.3, `after ${tookOver.toFixed(2)} s`);
  mc.reconnect('h1'); mc.input('h1', inp({ moveX: 1 })); mc.step();
  check('reconnect reclaims manual control (same fighter)', f.control === 'manual' && mc.fighterOf('h1') === id);
  check('humanCount counts only connected humans', mc.snapshot().humanCount === 1);
  mc.leave('h1');
  check('leave → AI keeps playing the fighter', f.control === 'ai' && f.alive === f.alive);
  const late = new MatchController(6, { lobby: 0.1 });
  while (late.phase !== 'battle') late.step();
  late.join('h2', { name: 'Late', cosmetics: { character: 'ranger', tint: 0, backpack: 0 }, personality: 'balanced', control: 'manual' });
  check('player joining mid-match is queued, not spawned', late.fighterOf('h2') === null && late.sim!.fighters.every((x) => x.owner === 'filler'));
}
{
  // swap candidate exposed for UI confirmation; interact swaps the active weapon and drops the old one
  const sim = new Simulation({ seed: 33, matchNumber: 1, roster: roster([0]) });
  isolate(sim, [0]);
  const f = sim.fighters[0];
  f.weapons[1] = { kind: 'smg', rarity: 'common', mag: 30 };
  sim.loot = sim.loot.concat([{ id: 99999, kind: 'weapon', pos: { x: f.pos.x + 0.8, z: f.pos.z }, weapon: { kind: 'rifle', rarity: 'epic', mag: 30 }, amount: 1, fromCrate: false }]);
  sim.submitInput(0, inp({})); sim.step(DT);
  const snapF = sim.snapshot('battle', 0, 1).fighters[0] as SimFighterState;
  const cand = snapF.swapCandidate;
  sim.submitInput(0, inp({ interact: true })); sim.step(DT);
  const dropped = sim.loot.find((l) => l.kind === 'weapon' && l.weapon?.kind === 'pistol' && Math.hypot(l.pos.x - f.pos.x, l.pos.z - f.pos.z) < 2);
  check('swapCandidate names the weapon interact will take; swap drops the active weapon', cand === 99999 && f.weapons[0]?.kind === 'rifle' && f.weapons[1]?.kind === 'smg' && !!dropped, `cand=${cand}`);
}
{
  // deterministic hard limit: highest hp+armor, then kills, damage, lowest id
  const sim = new Simulation({ seed: 31, matchNumber: 1, roster: roster() });
  isolate(sim, [4, 9, 12]);
  const [a, b, c] = [sim.fighters[4], sim.fighters[9], sim.fighters[12]];
  a.hp = 80; a.armor = 10; b.hp = 60; b.armor = 30; b.kills = 2; c.hp = 90; c.armor = 0; c.kills = 2; c.damageDealt = 5; b.damageDealt = 5;
  sim.time = BALANCE.match.hardLimit - DT / 2;
  // freeze them so the AI can't change the numbers in the last tick
  for (const f of [a, b, c]) { f.weapons = [null, null]; f.pos = { ...sim.zone.state.center }; }
  sim.fighters.forEach((f) => { if (f.alive) sim.setControl(f.id, 'ai', true); });
  sim.step(DT);
  check('hard limit picks winner by hp+armor → kills → damage → lowest id', sim.ended && sim.stats.endedBy === 'hard-limit' && sim.winner === 9 && b.placement === 1 && c.placement === 2 && a.placement === 3, `winner ${sim.winner}`);
  // simultaneous final deaths: the tiebreak survivor lives on 1 hp
  const s2 = new Simulation({ seed: 32, matchNumber: 1, roster: roster() });
  isolate(s2, [1, 2]);
  s2.fighters[1].kills = 3; s2.fighters[1].hp = 0.5; s2.fighters[2].hp = 0.5; s2.fighters[1].spawnProtectT = 0; s2.fighters[2].spawnProtectT = 0;
  const ev: GameEvent[] = [];
  s2.damage(s2.fighters[1], s2.fighters[2], 5, ev, false); s2.damage(s2.fighters[2], s2.fighters[1], 5, ev, false);
  s2.step(DT);
  check('mutual kill on the last tick resolves deterministically', s2.ended && s2.winner === 1 && s2.fighters[1].hp === 1 && s2.fighters[2].placement === 2);
}
{
  check('names: markup stripped, bots cannot be impersonated', sanitizeName('<b>Ann</b>') === 'Ann' && sanitizeName('<img src=x onerror=alert(1)>') === 'Player' && !/^bot/i.test(sanitizeName('Bot Pebble')) && sanitizeName('') === 'Player');
  // doors & bridges
  const nav = getNav();
  let doorsOk = 0, doors = 0;
  for (const b of BUILDINGS) {
    if (!b.accessible) continue; doors++;
    const dx = b.door === 'e' ? 1 : b.door === 'w' ? -1 : 0, dz = b.door === 's' ? 1 : b.door === 'n' ? -1 : 0;
    const inside = nav.nearestPoint(b.x, b.z, 3);
    if (!inside) continue;
    const p = nav.findPath(b.x + dx * (b.w / 2 + 5), b.z + dz * (b.d / 2 + 5), inside.x, inside.z);
    if (p && Math.hypot(p[p.length - 1].x - inside.x, p[p.length - 1].z - inside.z) < 1.5) doorsOk++;
  }
  check('every accessible building is enterable through its door', doorsOk === doors, `${doorsOk}/${doors}`);
  let bridgesOk = 0;
  for (const br of MAP.bridges) {
    const p = nav.findPath(br.x - br.w / 2 - 3, br.z, br.x + br.w / 2 + 3, br.z);
    if (p && p.every((q) => !isWater(q.x, q.z))) bridgesOk++;
  }
  check('bridges are walkable river crossings', bridgesOk === MAP.bridges.length, `${bridgesOk}/${MAP.bridges.length}`);
  // spawns
  const sim = new Simulation({ seed: 21, matchNumber: 1, roster: roster() });
  const ps = sim.fighters.map((f) => f.pos);
  let minSep = Infinity; for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) minSep = Math.min(minSep, Math.hypot(ps[i].x - ps[j].x, ps[i].z - ps[j].z));
  check('32 ground spawns, separated, walkable, equal start kit', ps.length === 32 && minSep >= 14 && ps.every((p) => nav.walkableAt(p.x, p.z) || nav.nearest(p.x, p.z, 1) >= 0) && sim.fighters.every((f) => f.weapons[0]?.kind === 'pistol' && f.ammo.light === BALANCE.loot.startAmmo.light), `min sep ${minSep.toFixed(1)} m`);
  // zone centers: inside previous circle, final on walkable land
  let zoneBad = 0;
  for (let s = 1; s <= 60; s++) {
    const z = new Zone(new Rng(s));
    let prevC = { ...z.state.center }, prevR = z.state.radius;
    for (let k = 0; k < 2000 && !z.done; k++) {
      const st = z.state.stage, nc = { ...z.state.nextCenter }, nr = z.state.nextRadius;
      if (Math.hypot(nc.x - prevC.x, nc.z - prevC.z) > prevR - nr + 0.01) zoneBad++;
      z.step(0.5);
      if (z.state.stage !== st || z.done) { prevC = nc; prevR = nr; }
    }
    if (!nav.walkableAt(z.state.center.x, z.state.center.z)) zoneBad++;
  }
  check('zone: every circle inside the previous, final center on walkable land (60 seeds)', zoneBad === 0, `${zoneBad} violations`);
}

// ======================================================================= soak
const MATCHES = Number(process.env.MATCHES ?? 20);
console.log(`\n--- soak: ${MATCHES} matches, 32 AI each (headless, fast-forward)`);
const gc = (globalThis as { gc?: () => void }).gc;
gc?.();
const heap0 = process.memoryUsage().heapUsed;
const heapAfter: number[] = [];
const nav = getNav();
const nav0 = { ms: nav.stats.searchMs, n: nav.stats.searches, hits: nav.stats.cacheHits };
const mc = new MatchController(Number(process.env.SEED ?? 20261130), { lobby: 0.05 });
const durations: number[] = [];
const killsPer: number[] = [];
let lastAlive = 0, hardLimit = 0, zoneElims = 0, elims = 0, stuck = 0, completed = 0;
const pers: Record<string, { place: number; kills: number; n: number; wins: number }> = {};
for (const p of PERSONALITIES) pers[p] = { place: 0, kills: 0, n: 0, wins: 0 };
const tickMs: number[] = [];
const firstMinute: number[] = [];
const aliveAt: Record<number, number[]> = { 60: [], 120: [], 180: [], 240: [] };
let maxTick = 0;
mc.onMatchEnd = (sim) => {
  completed++;
  durations.push(sim.time);
  if (sim.stats.endedBy === 'last-alive') lastAlive++; else hardLimit++;
  zoneElims += sim.stats.zoneElims; elims += sim.stats.elims;
  killsPer.push(sim.fighters.reduce((a, f) => a + f.kills, 0));
  stuck += sim.stuckRecoveries();
  firstMinute.push(sim.fighters.filter((f) => f.eliminatedAt >= 0 && f.eliminatedAt < 60).length);
  for (const t of [60, 120, 180, 240]) aliveAt[t].push(sim.fighters.filter((f) => f.eliminatedAt < 0 || f.eliminatedAt > t).length);
  for (const f of sim.fighters) { const p = pers[f.personality as Personality]; p.place += f.placement; p.kills += f.kills; p.n++; if (f.placement === 1) p.wins++; }
  if (gc && completed % 5 === 0) { gc(); heapAfter.push(process.memoryUsage().heapUsed / 1048576); }
  if (sim.tickSamples) { for (const v of sim.tickSamples) tickMs.push(v); maxTick = Math.max(maxTick, sim.stats.tickMsMax); }
};
const wall0 = performance.now();
let started = 0, lastMatch = -1;
const guard = (BALANCE.match.hardLimit + 60) * BALANCE.tickRate * (MATCHES + 1);
const evCount: Record<string, number> = {};
let weaponSwaps = 0, posSamples = 0, inWater = 0, wallHug = 0, moving = 0;
for (let i = 0; i < guard && completed < MATCHES; i++) {
  for (const e of mc.step()) { evCount[e.t] = (evCount[e.t] ?? 0) + 1; if (e.t === 'pickup' && e.loot.kind === 'weapon') weaponSwaps++; }
  if (i % 20 === 0 && mc.sim && (mc.phase === 'battle' || mc.phase === 'final')) {
    for (const f of mc.sim.fighters) {
      if (!f.alive) continue;
      posSamples++;
      if (isWater(f.pos.x, f.pos.z)) inWater++;
      if (Math.hypot(f.vel.x, f.vel.z) > 1 && overlapsCollider(f.pos.x, f.pos.z, BALANCE.fighter.radius + 0.12)) { wallHug++; }
      if (Math.hypot(f.vel.x, f.vel.z) > 1) moving++;
    }
  }
  if (mc.sim && mc.sim.matchNumber !== lastMatch) { lastMatch = mc.sim.matchNumber; mc.sim.tickSamples = []; started++; }
}
const wall = (performance.now() - wall0) / 1000;
gc?.();
const heap1 = process.memoryUsage().heapUsed;
const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
tickMs.sort((a, b) => a - b);
const p99 = tickMs[Math.floor(tickMs.length * 0.99)] ?? 0;
const ns = nav.stats.searches - nav0.n, nms = nav.stats.searchMs - nav0.ms;
console.log(`completion rate      : ${completed}/${started} matches completed (${((100 * completed) / Math.max(1, started)).toFixed(0)}%), wall ${wall.toFixed(1)} s`);
console.log(`match duration (s)   : min ${Math.min(...durations).toFixed(0)}  avg ${avg(durations).toFixed(0)}  max ${Math.max(...durations).toFixed(0)}  (battle time, excl. lobby/prep/deploy/results)`);
console.log(`endings              : last alive ${lastAlive}, hard limit ${hardLimit}`);
console.log(`kills per match      : avg ${avg(killsPer).toFixed(1)} (eliminations ${(elims / completed).toFixed(1)})`);
console.log(`first-minute elims   : avg ${avg(firstMinute).toFixed(1)}`);
console.log(`alive at 1/2/3/4 min : ${[60, 120, 180, 240].map((t) => avg(aliveAt[t]).toFixed(1)).join(' / ')}`);
const per = (k: string) => ((evCount[k] ?? 0) / Math.max(1, completed)).toFixed(0);
console.log(`AI actions / match   : shots ${per('shot')}, reloads ${per('reload')}, heals ${per('heal')}, dodges ${per('dodge')}, crates ${per('crate')}, weapon pickups ${(weaponSwaps / Math.max(1, completed)).toFixed(0)}, pickups ${per('pickup')}`);
console.log(`positions            : ${inWater} of ${posSamples} samples in water; moving fighters touching a wall/obstacle ${((100 * wallHug) / Math.max(1, moving)).toFixed(1)}% of moving samples`);
console.log(`elims by zone        : ${((100 * zoneElims) / Math.max(1, elims)).toFixed(1)}%`);
console.log(`stuck recoveries     : ${stuck} total, ${(stuck / completed).toFixed(0)} per match (${(stuck / completed / 32).toFixed(1)} per fighter)`);
console.log(`AI pathfinding       : ${ns} A* searches, ${nms.toFixed(0)} ms total, ${(nms / Math.max(1, ns)).toFixed(3)} ms/search, ${(nms / completed).toFixed(0)} ms/match; cache hits ${nav.stats.cacheHits - nav0.hits}; grid build ${nav.stats.buildMs.toFixed(0)} ms (once)`);
console.log(`tick cost (battle)   : avg ${avg(tickMs).toFixed(3)} ms, p99 ${p99.toFixed(3)} ms, max ${maxTick.toFixed(2)} ms over ${tickMs.length} ticks (budget ${(1000 / BALANCE.tickRate).toFixed(0)} ms)`);
console.log(`memory               : heap ${(heap0 / 1048576).toFixed(1)} MB → ${(heap1 / 1048576).toFixed(1)} MB after run${gc ? ' (after GC)' : ' (no --expose-gc: includes garbage)'}, rss ${(process.memoryUsage().rss / 1048576).toFixed(0)} MB${heapAfter.length ? `; heap every 5 matches: ${heapAfter.map((h) => h.toFixed(1)).join(', ')} MB` : ''}`);
console.log('personality          : avg placement / avg kills / wins');
for (const p of PERSONALITIES) { const s = pers[p]; console.log(`  ${p.padEnd(12)} ${(s.place / s.n).toFixed(1).padStart(5)} / ${(s.kills / s.n).toFixed(2)} / ${s.wins}   (n=${s.n})`); }
check('all started matches completed', completed === MATCHES);
check('no fighter ever stands in water', inWater === 0);
check('few hard-limit endings', hardLimit <= Math.ceil(MATCHES * 0.15));
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
