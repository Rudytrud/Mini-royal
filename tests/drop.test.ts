import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BALANCE } from '../src/shared/balance';
import { coastRadius, surfaceY } from '../src/shared/map';
import { currentMap, setMap } from '../src/shared/theme';
import { createFlight } from '../src/sim/drop';
import { terrainOk, overlapsCollider } from '../src/sim/geom';
import { MatchController } from '../src/sim/match';
import { EMPTY_INPUT } from '../src/sim/simulation';
import { loadProfile, saveProfile } from '../src/ui/store';
import { fighterMeta, TINTS } from '../src/ui/fighters';
import { FIGHTER_BY_ID } from '../src/render/actors/fighters';
import { DropView } from '../src/render/drop';

const D = BALANCE.drop;
const saved = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => saved.get(key) ?? null,
  setItem: (key: string, value: string) => saved.set(key, value),
} });
assert.equal(loadProfile().map, 'winter');
assert.equal(currentMap(), 'winter');
assert.equal(fighterMeta('ranger').name, 'Ranger · Winter Scout Elf');
const winterCostume = FIGHTER_BY_ID.ranger.costume;
saveProfile({ ...loadProfile(), map: 'classic' });
assert.equal(loadProfile().map, 'classic');
setMap(loadProfile().map);
assert.equal(fighterMeta('ranger').name, 'Ranger');
assert.equal(TINTS[0].name, 'Original');
assert.notEqual(FIGHTER_BY_ID.ranger.costume, winterCostume);
const game = new MatchController(825, { lobby: 0 });
game.join('pilot', loadProfile());
assert.equal(game.snapshot().map, 'classic');
saved.set('miniroyale.profile.v1', '{"map":"bad"}');
assert.equal(loadProfile().map, 'winter');
const fallback = new MatchController(1, { lobby: 0 });
fallback.join('guest', { ...loadProfile(), map: 'bad' as never });
fallback.step();
assert.equal(fallback.snapshot().map, 'winter');
assert.equal(new MatchController(1, { map: 'classic' }).snapshot().map, 'classic');
delete (globalThis as any).localStorage;

assert.notDeepEqual(createFlight(21), createFlight(22));
for (let seed = 0; seed < 80; seed++) {
  const line = createFlight(seed);
  assert.deepEqual(line, createFlight(seed));
  assert.ok(line.duration >= 12 && line.duration <= 18);
  const dx = line.end.x - line.start.x, dz = line.end.z - line.start.z;
  assert.ok(Math.abs(line.start.x * dz - line.start.z * dx) / Math.hypot(dx, dz) <= D.maxOffset);
  assert.ok(line.start.x * line.end.x + line.start.z * line.end.z < 0);
  for (const p of [line.start, line.end]) assert.ok(Math.hypot(p.x,p.z) > coastRadius(Math.atan2(p.z,p.x)));
}

while (game.phase !== 'deploy') game.step();
const sim = game.sim!, id = game.fighterOf('pilot')!, me = sim.fighters[id];
assert.equal(game.snapshot().map, 'classic');
const scene = new THREE.Group(), view = new DropView(scene);
const snap = game.snapshot();
for (const map of ['classic', 'winter', 'classic'] as const) {
  setMap(map);
  view.sync(snap, snap, 1);
  view.update(0.5);
  assert.equal(scene.children.length, 3);
  assert.ok(scene.getObjectByName(map === 'winter' ? 'Santa sleigh' : 'Transport plane'));
  scene.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.computeBoundingSphere();
    assert.ok(Number.isFinite(o.geometry.boundingSphere!.radius));
  });
}
let seq = 0;
function tick(jump = false, fire = false, moveX = 0) {
  game.input('pilot', { ...EMPTY_INPUT, seq: ++seq, jump, fire, moveX });
  return game.step();
}
for (let i = 0; i < 80; i++) tick();
assert.deepEqual(me.pos, sim.flight.pos);
assert.equal(me.spawnProtectT, 0);
assert.equal(me.drop, 'ship');
tick(true);
assert.equal(me.drop, 'freefall');
const x = me.pos.x;
game.input('pilot', { ...EMPTY_INPUT, seq, jump: true });
tick(false, true, 1);
assert.equal(me.drop, 'freefall');
assert.ok(me.pos.x > x && me.vy === -D.freefallSpeed);
assert.equal(me.weapons[0]!.mag, BALANCE.weapons.pistol.magSize);
sim.damage(me, null, 200, [], true);
assert.equal(me.hp, BALANCE.fighter.maxHp);
tick(true);
assert.equal(me.drop, 'chute');
tick(true);
assert.equal(me.drop, 'freefall');
for (let i = 0; i < 80 && me.drop === 'freefall'; i++) tick();
assert.equal(me.drop, 'chute');
assert.ok(Math.abs(me.y - surfaceY(me.pos.x,me.pos.z) - D.autoPull) < 3);
for (let i = 0; i < 10; i++) tick();
tick(true);
assert.equal(me.drop, 'chute');
for (let i = 0; i < 100 && me.drop !== 'landed'; i++) tick();
assert.equal(me.drop, 'landed');
assert.equal(me.spawnProtectT, BALANCE.fighter.spawnProtect);
assert.equal(game.phase, 'deploy');
assert.ok(tick(false, true).some(e => e.t === 'shot' && e.shooter === id));
assert.equal(me.spawnProtectT, 0);
assert.equal(sim.time, 0);
assert.equal(sim.zone.state.timeToNext, BALANCE.zone.stages[0].wait);

const late = new MatchController(90, { lobby: 0 });
late.join('late', { ...loadProfile(), control: 'manual' });
while (late.phase !== 'deploy') late.step();
const match = late.sim!, human = match.fighterByClient('late')!;
const jumped = new Map<number,number>(), landed = new Set<number>();
const lastSpeeds = new Float64Array(BALANCE.fighters);
for (let i = 0; i < 600 && landed.size < BALANCE.fighters; i++) {
  late.input('late', { ...EMPTY_INPUT, seq: i + 1 });
  late.step();
  if (late.phase === 'deploy') assert.equal(human.drop, 'ship');
  if (i + 1 === Math.round(match.flight.duration * BALANCE.tickRate)) {
    assert.equal(late.phase, 'battle');
    assert.equal(human.drop, 'freefall');
    assert.equal(match.time, 0);
    const battle = late.snapshot();
    view.sync(snap, battle, 1);
    assert.equal(scene.children.length, 2);
  }
  for (const f of match.fighters) {
    if (f.drop !== 'ship' && !jumped.has(f.id)) jumped.set(f.id, i);
    if (f.drop === 'landed' && !landed.has(f.id)) {
      assert.equal(lastSpeeds[f.id], -D.chuteSpeed);
      assert.equal(f.vy, 0);
      assert.equal(f.spawnProtectT, BALANCE.fighter.spawnProtect);
      assert.ok(terrainOk(f.pos.x,f.pos.z) && !overlapsCollider(f.pos.x,f.pos.z,BALANCE.fighter.radius));
      landed.add(f.id);
    }
    lastSpeeds[f.id] = f.vy;
  }
}
assert.equal(landed.size, BALANCE.fighters);
jumped.delete(human.id);
assert.ok(new Set(jumped.values()).size > 10);
assert.ok(match.zone.state.timeToNext < BALANCE.zone.stages[0].wait);
for (let i = 0; i < (BALANCE.match.hardLimit + 1) * BALANCE.tickRate && !match.ended; i++) late.step();
assert.ok(match.ended && match.winner !== null);
console.log('Map, transport, flight, input, landing and match checks passed');
