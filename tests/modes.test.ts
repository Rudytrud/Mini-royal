import { MAP } from '../src/shared/map';
import assert from 'node:assert/strict';
import { setModePreviewForTests } from '../src/shared/features';
import { BALANCE } from '../src/shared/balance';
import { MatchController } from '../src/sim/match';
import { terrainOk, overlapsCollider } from '../src/sim/geom';
import { Simulation, EMPTY_INPUT } from '../src/sim/simulation';
import { ArenaHost } from '../src/net/host';
import type { GameMode } from '../src/shared/types';

function match(mode: GameMode, human = false) {
  const mc = new MatchController(321, { lobby: 0, mode });
  if (human) mc.join('player', { name: 'Test', control: 'manual', personality: 'balanced',
    cosmetics: { character: 'boss', tint: 0, backpack: 0 } });
  mc.step();
  return mc.sim!;
}

const solo = match('solo');
assert.equal(new Set(solo.fighters.map(f => f.teamId)).size, 32);
for (const mode of ['squads', 'apocalypse'] as const) {
  const locked = match(mode);
  assert.equal(locked.mode, 'solo');
  assert.deepEqual(locked.fighters, solo.fighters);
  assert.equal(new Simulation({ seed: 1, matchNumber: 1, mode, roster: solo.fighters }).mode, 'solo');
  const host = new ArenaHost(() => {}, 1);
  host.handle({ t: 'mode', mode });
  assert.equal(host.mc.snapshot().mode, 'solo');
}

setModePreviewForTests(true);
// Combat-only fixtures start after touchdown.
function grounded(mode: GameMode, human = false) {
  const sim = match(mode, human);
  sim.flight.elapsed = sim.flight.duration;
  for (const f of sim.fighters) {
    f.drop = 'landed';
    f.pos = { ...MAP.spawns[f.id] };
    f.spawnProtectT = BALANCE.fighter.spawnProtect;
  }
  sim.fighters[0].pos = { x: 60, z: 30 };
  return sim;
}

const drop = match('squads');
const landings = new Map<number, { x: number; z: number }>();
for (let tick = 0; tick < 600 && landings.size < 32; tick++) {
  drop.step();
  for (const f of drop.fighters) {
    assert.equal(f.drop === 'ship', drop.fighters[f.teamId * 4].drop === 'ship');
    if (f.drop !== 'landed' || landings.has(f.id)) continue;
    assert.ok(terrainOk(f.pos.x, f.pos.z) && !overlapsCollider(f.pos.x, f.pos.z, BALANCE.fighter.radius));
    landings.set(f.id, { ...f.pos });
  }
}
assert.equal(landings.size, 32);
for (const [id, p] of landings) {
  const anchor = landings.get(id - id % 4)!;
  assert.ok(Math.hypot(p.x - anchor.x, p.z - anchor.z) < 3);
}

const squads = grounded('squads', true);
const fs = squads.fighters;
assert.equal(squads.fighterByClient('player')?.teamId, 0);
for (let i = 0; i < 8; i++) assert.equal(fs.filter(f => f.teamId === i).length, 4);
fs[1].spawnProtectT = 0;
squads.damage(fs[1], fs[0], 20, [], false);
assert.equal(fs[1].hp, 100);
squads.damage(fs[1], fs[4], 20, [], false);
assert.equal(fs[1].hp, 80);
for (const f of fs.slice(3)) squads.damage(f, null, 1000, [], true);
squads.step();
assert.equal(squads.winnerTeam, 0);
assert.equal(squads.results().filter(r => r.placement === 1).length, 4);

// A whole shotgun burst passes through the ally and hits the enemy behind them.
const fire = grounded('squads', true);
const [shooter, ally, , , enemy] = fire.fighters;
shooter.weapons[0] = { kind: 'shotgun', mag: 3, rarity: 'common' };
for (const [i, target] of [ally, enemy].entries()) {
  target.pos = { x: shooter.pos.x + i + 1, z: shooter.pos.z };
  target.spawnProtectT = 0;
}
fire.submitInput(0, { ...EMPTY_INPUT, seq: 1, fire: true });
fire.step();
assert.equal(ally.hp, 100);
assert.ok(enemy.hp < 100);

const storm = grounded('apocalypse', true);
storm.zone.state.radius = 0;
storm.submitInput(0, { ...EMPTY_INPUT, seq: 1, moveX: 1 });
storm.step();
assert.ok(storm.fighters[0].hp < 100);
assert.ok(Math.abs(storm.fighters[0].vel.x - BALANCE.fighter.speed * BALANCE.apocalypse.blizzardSpeedMul) < 1e-6);
assert.equal(storm.fighters[8].hp, 45);

const bite = grounded('apocalypse', true);
for (const f of bite.fighters) if (f.id !== 0 && f.id !== 8) f.alive = false;
const survivor = bite.fighters[0], infected = bite.fighters[8];
survivor.spawnProtectT = 0;
infected.pos = { x: survivor.pos.x + 1.3, z: survivor.pos.z };
bite.step();
assert.equal(survivor.hp, 100 - BALANCE.apocalypse.biteDamage);
bite.step();
assert.equal(survivor.hp, 100 - BALANCE.apocalypse.biteDamage);

const ap = grounded('apocalypse', true);
assert.equal(ap.fighters.filter(f => f.faction === 'survivor').length, 8);
assert.equal(ap.fighters.filter(f => f.role === 'horde' && !f.weapons.some(Boolean)).length, 24);
const victim = ap.fighters[0];
ap.damage(victim, null, 200, [], true);
ap.step();
for (let i = 1; i < 60; i++) ap.step();
assert.equal(victim.alive, false);
ap.step();
assert.equal(victim.role, 'horde');
assert.equal(victim.hp, 45);
for (const sim of [ap, match('squads'), match('apocalypse')]) {
  while (!sim.ended && sim.time < BALANCE.match.hardLimit + 1) sim.step();
  assert.ok(sim.ended && sim.winnerTeam !== null);
  assert.equal(sim.fighters[sim.winner!].teamId, sim.winnerTeam);
  if (sim.mode === 'apocalypse') assert.ok(sim.time <= BALANCE.apocalypse.durationSeconds + 0.01);
  console.log(sim.mode, sim.time.toFixed(1), 'seconds, team', sim.winnerTeam);
}
for (const losingTeam of [0, 1]) {
  const wipe = grounded('apocalypse');
  for (const f of wipe.fighters) if (f.teamId === losingTeam) wipe.damage(f, null, 200, [], true);
  wipe.step();
  assert.equal(wipe.winnerTeam, 1 - losingTeam);
}
const timeout = grounded('apocalypse');
timeout.time = BALANCE.apocalypse.durationSeconds - 0.05;
timeout.step();
assert.equal(timeout.winnerTeam, 0);
setModePreviewForTests(false);
console.log('Mode checks passed');
