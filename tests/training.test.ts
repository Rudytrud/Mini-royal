// Headless training-scenario tests. Run: npx tsx tests/training.test.ts
// Drives the TrainingArena with scripted inputs (like a player would) through every step.
import { BALANCE } from '../src/shared/balance';
import { MAP, isWalkable, isWater, segmentBlocked } from '../src/shared/map';
import type { FighterInput, FighterState, GameEvent, Vec2 } from '../src/shared/types';
import { EMPTY_INPUT, Simulation } from '../src/sim/simulation';
import { Brain } from '../src/sim/ai/brain';
import { getNav } from '../src/sim/nav';
import { createTrainingArena, TRAINING_LAYOUT as L, TrainingArena } from '../src/net/training';
import { isTrainingLink } from '../src/net/training-types';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) pass++; else fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}
const nav = getNav();
const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z);
const DUMMIES = L.dummies.map((_, i) => 1 + i);
const BOTS = [6, 7, 8];

// ------------------------------------------------------------------ layout sanity
{
  const chest = MAP.crates.find((c) => c.id === L.chestId)!;
  check('chest is a real outdoor MAP crate in Farmland', !!chest && chest.region === 'farmland' && dist(chest.pos, L.chest) < 1e-9 && dist(chest.pos, { x: 124.1, z: 15.6 }) < 1);
  const pts: [string, Vec2][] = [['spawn', L.spawn], ['move', L.moveMarker], ['weapon', L.weapon], ['ammo', L.ammo], ['armor', L.armor], ['medkit', L.medkit], ['chest', L.chest], ...L.dummies.map((d, i) => [`dummy${i + 1}`, d] as [string, Vec2]), ...L.parking.map((d, i) => [`park${i + 1}`, d] as [string, Vec2])];
  const bad = pts.filter(([, p]) => !isWalkable(p.x, p.z, 0.5) || isWater(p.x, p.z) || !nav.findPath(L.spawn.x, L.spawn.z, p.x, p.z));
  check('all scenario points walkable, dry and reachable from spawn', bad.length === 0, bad.map(([n]) => n).join(','));
  const mv = dist(L.spawn, L.moveMarker);
  check('move marker ~10 m from spawn', mv > 8.5 && mv < 12, mv.toFixed(1));
  const dd = L.dummies.map((d) => dist(d, L.chest));
  check('dummies 12–18 m from the chest with clear line of sight', dd.every((d) => d >= 12 && d <= 18) && L.dummies.every((d) => segmentBlocked(L.chest.x, L.chest.z, d.x, d.z) < 0), dd.map((d) => d.toFixed(1)).join(','));
  check('bots parked out of sight (> 50 m)', L.parking.every((p) => dist(p, L.spawn) > 50 && dist(p, L.chest) > 50));
}

// ------------------------------------------------------------------ real-game defaults unchanged
{
  const b = new Brain(3, 'balanced', 99);
  check('Brain has no tuning by default', b.tuning === null);
  const sim = new Simulation({ seed: 5, matchNumber: 1, roster: Array.from({ length: 4 }, (_, i) => ({ name: `B${i}`, owner: 'filler', control: 'ai', personality: 'balanced', cosmetics: { character: 'ranger', tint: 0, backpack: 0 } })) });
  check('Simulation defaults: zone live, match can end, floor loot, start pistol', !sim.zoneFrozen && !sim.endless && sim.loot.length > 50 && sim.fighters.every((f) => f.weapons[0]?.kind === 'pistol' && f.ammo.light === BALANCE.loot.startAmmo.light));
  check('Simulation default brains untuned', sim.fighters.every((f) => sim.brainOf(f.id).tuning === null));
}

// ------------------------------------------------------------------ scripted player
class Player {
  seq = 1;
  path: Vec2[] | null = null; pathTo: Vec2 | null = null; pi = 0;
  constructor(public a: TrainingArena) {}
  get me(): FighterState { return this.a.sim.fighters[0]; }
  steer(target: Vec2, arrive = 0.6): { x: number; z: number } {
    const me = this.me;
    if (dist(me.pos, target) < arrive) return { x: 0, z: 0 };
    if (!this.path || !this.pathTo || dist(this.pathTo, target) > 1) { this.path = nav.findPath(me.pos.x, me.pos.z, target.x, target.z); this.pathTo = { ...target }; this.pi = 0; }
    if (!this.path) return { x: target.x - me.pos.x, z: target.z - me.pos.z };
    while (this.pi < this.path.length - 1 && dist(me.pos, this.path[this.pi]) < 0.6) this.pi++;
    const wp = this.pi >= this.path.length - 1 ? target : this.path[this.pi];
    const dx = wp.x - me.pos.x, dz = wp.z - me.pos.z, l = Math.hypot(dx, dz) || 1;
    return { x: dx / l, z: dz / l };
  }
  send(p: Partial<FighterInput>) { this.a.sendInput({ ...EMPTY_INPUT, aim: this.me.aim, ...p, seq: this.seq++ }); }
}

function runUntil(a: TrainingArena, cond: () => boolean, maxSec: number, each: () => void): number {
  const t0 = a.sim.time;
  while (!cond() && a.sim.time - t0 < maxSec) { each(); a.tick(); }
  return a.sim.time - t0;
}

// ------------------------------------------------------------------ full scripted run
{
  const a = createTrainingArena({ autoStart: false, seed: Number(process.env.SEED ?? 42) });
  check('createTrainingArena returns a TrainingLink', isTrainingLink(a) && a.offline === true && a.results() === null && a.localFighterId === 0);
  let stepEvents = 0; a.onStep(() => stepEvents++);
  let tickCbs = 0; a.onEvents(() => tickCbs++);
  const p = new Player(a);
  a.join({ name: 'Trainee', cosmetics: { character: 'cluck', tint: 1, backpack: 0 }, personality: 'balanced', control: 'manual' });
  a.stop();
  a.tick();
  const s0 = a.latest();
  check('starts in battle phase, human alive, no weapon, zone frozen', s0.phase === 'battle' && s0.fighters[0].alive && s0.fighters[0].weapons.every((w) => w === null) && s0.zone.radius >= 1000 && s0.fighters[0].name === 'Trainee');
  check('5 target dummies (filler, manual) + 3 bots in roster', s0.fighters.filter((f) => f.name.startsWith('Target Dummy') && f.owner === 'filler' && f.control === 'manual').length === 5 && s0.fighters.length === 9);
  check('steps(): 11 steps, first active', a.steps().length === 11 && a.steps()[0].status === 'active' && a.current() === 0 && a.steps().every((s) => s.title && s.touch && s.desktop));
  const chestUnopened = !s0.openedCrates.includes(L.chestId);
  check('chest starts unopened', chestUnopened);

  const dummyStart = DUMMIES.map((id) => ({ ...a.sim.fighters[id].pos }));
  let dummyMoved = 0, zoneEvents = 0, zoneElims = 0;
  a.onEvents((ev: GameEvent[], snap) => {
    for (const id of DUMMIES) { const f = snap.fighters[id]; if (f.alive && dist(f.pos, dummyStart[id - 1]) > 1e-9) dummyMoved++; }
    for (const e of ev) { if (e.t === 'zone') zoneEvents++; if (e.t === 'elim' && e.weapon === 'zone') zoneElims++; }
  });
  const times: Record<string, string> = {};
  const stepId = () => a.steps()[a.current()]?.id;
  const markerChecks: string[] = [];

  // 1 move
  if (!a.marker() || dist(a.marker()!, L.moveMarker) > 0.01) markerChecks.push('move');
  times.move = runUntil(a, () => stepId() !== 'move', 20, () => { const m = p.steer(L.moveMarker, 0.3); p.send({ moveX: m.x, moveZ: m.z }); }).toFixed(1);
  check('step move completes', a.steps()[0].status === 'done', `${times.move}s`);
  // 2 pickup
  const wm = a.marker(); if (!wm || dist(wm, L.weapon) > 0.01) markerChecks.push('pickup_weapon');
  times.pickup = runUntil(a, () => stepId() !== 'pickup_weapon', 20, () => {
    const near = dist(p.me.pos, L.weapon) < 1.0; const m = p.steer(L.weapon, 0.5);
    p.send({ moveX: m.x, moveZ: m.z, interact: near && a.sim.time % 0.5 < 0.06 });
  }).toFixed(1);
  check('step pickup_weapon completes (SMG in a slot)', a.steps()[1].status === 'done' && p.me.weapons.some((w) => w?.kind === 'smg'), `${times.pickup}s`);
  // 3 chest
  const cm = a.marker(); if (!cm || dist(cm, L.chest) > 0.01) markerChecks.push('open_chest');
  let crateEv = false; a.onEvents((ev) => { if (ev.some((e) => e.t === 'crate' && e.crateId === L.chestId)) crateEv = true; });
  times.chest = runUntil(a, () => stepId() !== 'open_chest', 25, () => {
    const near = dist(p.me.pos, L.chest) < 1.6; const m = p.steer(L.chest, 1.2);
    p.send({ moveX: m.x, moveZ: m.z, interact: near && a.sim.time % 0.5 < 0.06 });
  }).toFixed(1);
  check('step open_chest completes via a real crate event', a.steps()[2].status === 'done' && crateEv, `${times.chest}s`);
  // 4 collect (walk over the scripted items; marker leads the way)
  times.collect = runUntil(a, () => stepId() !== 'collect', 30, () => {
    const mk = a.marker(); if (!mk) { p.send({}); return; }
    const m = p.steer(mk, 0.1); p.send({ moveX: m.x, moveZ: m.z });
  }).toFixed(1);
  check('step collect completes (armor > 0, medkits > 0)', a.steps()[3].status === 'done' && p.me.armor > 0 && p.me.medkits > 0, `${times.collect}s armor=${p.me.armor} med=${p.me.medkits} light=${p.me.ammo.light}`);
  // 5 shoot dummies
  check('shoot_dummies progress starts at 0/2', a.steps()[4].progress === '0/2');
  const progSeen = new Set<string>();
  times.shoot = runUntil(a, () => stepId() !== 'shoot_dummies', 40, () => {
    progSeen.add(a.steps()[4].progress ?? '');
    const mk = a.marker(); if (!mk) { p.send({}); return; }
    const d = dist(mk, p.me.pos);
    const aim = Math.atan2(mk.z - p.me.pos.z, mk.x - p.me.pos.x);
    const los = segmentBlocked(p.me.pos.x, p.me.pos.z, mk.x, mk.z) < 0;
    if (d > 9 || !los) { const m = p.steer(mk, 8); p.send({ moveX: m.x, moveZ: m.z, aim }); }
    else p.send({ aim, fire: true });
  }).toFixed(1);
  check('step shoot_dummies completes (2 dummies eliminated, progress 1/2 seen)', a.steps()[4].status === 'done' && DUMMIES.filter((id) => !a.sim.fighters[id].alive).length >= 2 && progSeen.has('1/2'), `${times.shoot}s`);
  // 6 reload
  check('reload step: weapon has room to reload', (() => { const w = p.me.weapons[p.me.activeSlot]!; return w.mag < BALANCE.weapons[w.kind].magSize && p.me.ammo.light > 0; })());
  times.reload = runUntil(a, () => stepId() !== 'reload', 5, () => p.send({ reload: true })).toFixed(1);
  check('step reload completes on a reload event', a.steps()[5].status === 'done', `${times.reload}s`);
  // 7 dodge
  times.dodge = runUntil(a, () => stepId() !== 'dodge', 5, () => p.send({ moveX: 1, dodge: true })).toFixed(1);
  check('step dodge completes on a dodge event', a.steps()[6].status === 'done', `${times.dodge}s`);
  // 8 heal
  check('heal step sets hp to ~55 authoritatively', Math.abs(p.me.hp - L.healHp) < 1, `hp=${p.me.hp.toFixed(1)}`);
  let healCancelTried = false;
  times.heal = runUntil(a, () => stepId() !== 'heal', 20, () => {
    // first start a heal and cancel it with a dodge (must NOT complete), then heal properly
    if (!healCancelTried && p.me.healT > 1) { healCancelTried = true; p.send({ dodge: true, moveX: -1 }); return; }
    p.send({ heal: p.me.healT <= 0 && p.me.dodgeT <= 0 && p.me.dodgeCooldown <= 0.0 || (healCancelTried && p.me.healT <= 0) });
  }).toFixed(1);
  check('step heal completes only after a full medkit heal (cancel did not count)', a.steps()[7].status === 'done' && healCancelTried && p.me.hp > 90, `${times.heal}s hp=${p.me.hp.toFixed(0)}`);
  // 9 ai mode
  check('ai_mode marker is null', a.marker() === null);
  let aiSeconds = 0; let aiShots = 0;
  a.onEvents((ev) => { for (const e of ev) if (e.t === 'shot' && e.shooter === 0 && p.me.control === 'ai') aiShots++; });
  a.setControl('ai');
  times.ai = runUntil(a, () => stepId() !== 'ai_mode', 30, () => {
    if (p.me.control === 'ai') aiSeconds += 1 / BALANCE.tickRate;
    if (aiSeconds > 8 && p.me.control === 'ai') a.setControl('manual');
  }).toFixed(1);
  check('step ai_mode completes after AI and back to manual', a.steps()[8].status === 'done' && p.me.control === 'manual', `${times.ai}s`);
  check('AI mode fought for the player (shot at targets)', aiShots > 0, `${aiShots} shots in ${aiSeconds.toFixed(1)}s`);
  // 10 bots
  const humanStart = { ...p.me.pos };
  const botPos = BOTS.map((id) => a.sim.fighters[id]);
  const ring = botPos.map((b) => dist(b.pos, humanStart));
  check('bots teleported into a ~25 m ring, alive with pistols only, under AI', botPos.every((b) => b.alive && b.control === 'ai' && b.weapons[0]?.kind === 'pistol' && !b.weapons[1]) && ring.every((d) => d > 15 && d < 33), ring.map((d) => d.toFixed(1)).join(','));
  check('bots progress 0/3', a.steps()[9].progress === '0/3');
  check('bots marker points at a bot', (() => { const m = a.marker(); return !!m && BOTS.some((id) => dist(a.sim.fighters[id].pos, m) < 0.01); })());
  const hpLost = { v: 0 };
  a.onEvents((ev) => { for (const e of ev) if (e.t === 'damage' && e.target === 0) hpLost.v += e.hpDmg + e.armorDmg; });
  times.bots = runUntil(a, () => stepId() !== 'bots', 120, () => {
    const mk = a.marker(); if (!mk) { p.send({}); return; }
    const me = p.me; if (!me.alive) { p.send({}); return; }
    const d = dist(mk, me.pos);
    const aim = Math.atan2(mk.z - me.pos.z, mk.x - me.pos.x);
    const los = segmentBlocked(me.pos.x, me.pos.z, mk.x, mk.z) < 0;
    if (me.medkits > 0 && me.hp < 45 && me.healT <= 0) { p.send({ heal: true, aim }); return; }
    if (d > 11 || !los) { const m = p.steer(mk, 10); p.send({ moveX: m.x, moveZ: m.z, aim, fire: los && d < 20 }); }
    else p.send({ aim, fire: true });
  }).toFixed(1);
  const c = a.counters;
  check('step bots completes: all 3 easy bots eliminated (beatable)', a.steps()[9].status === 'done', `${times.bots}s, human deaths ${c.humanDeaths}`);
  check('bots shoot back at an attacking player', c.botShots > 3, `shots ${c.botShots}, hits ${c.botHitsOnHuman}, dmg ${hpLost.v.toFixed(0)}`);
  check('training finished: current() === steps().length, done step done', a.finished && a.current() === a.steps().length && a.steps()[10].status === 'done' && a.marker() === null);
  check('dummies never moved (alive ticks)', dummyMoved === 0);
  check('nothing to do with the zone (no zone events / zone elims, radius unchanged)', zoneEvents === 0 && zoneElims === 0 && a.latest().zone.radius >= 1000);
  check('markers matched step targets', markerChecks.length === 0, markerChecks.join(','));
  check('onStep fired on changes; onEvents every tick', stepEvents >= 11 && tickCbs > 100, `${stepEvents} step cbs, ${tickCbs} ticks`);
  check('time counts up, phase stays battle', a.latest().phase === 'battle' && a.latest().time > 30, `t=${a.latest().time.toFixed(1)}s`);
  console.log('    step times (s):', JSON.stringify(times));
  a.dispose();
}

// ------------------------------------------------------------------ passive human in the bots step: easy bots, respawn
{
  const a = createTrainingArena({ autoStart: false, seed: Number(process.env.SEED ?? 7) });
  const p = new Player(a);
  for (let i = 0; i < 9; i++) a.skipStep();
  check('skipStep reaches the bots step with a weapon + ammo', a.steps()[a.current()].id === 'bots' && a.steps().slice(0, 9).every((s) => s.status === 'skipped') && p.me.weapons.some(Boolean) && p.me.ammo.light >= 30);
  let elimHuman = 0, respawned = false, kitKept = false;
  const t0 = a.sim.time;
  let firstHitAt = -1, firstDeathAt = -1;
  runUntil(a, () => respawned && a.sim.time - t0 > 5, 180, () => {
    p.send({ aim: p.me.aim });
    if (firstHitAt < 0 && a.counters.botHitsOnHuman > 0) firstHitAt = a.sim.time - t0;
    if (!p.me.alive) { elimHuman++; if (firstDeathAt < 0) firstDeathAt = a.sim.time; }
    else if (elimHuman > 0 && !respawned) { respawned = true; kitKept = p.me.weapons.some((w) => w?.kind === 'smg') && p.me.hp === BALANCE.fighter.maxHp; }
  });
  const c = a.counters;
  const deadTicks = elimHuman / BALANCE.tickRate;
  check('idle human: easy bots hit and eventually eliminate them (they do fight)', c.humanDeaths >= 1 && c.botHitsOnHuman > 0, `first hit after ${firstHitAt.toFixed(1)}s, first death at ${(firstDeathAt - t0).toFixed(0)}s, shots ${c.botShots}, hits ${c.botHitsOnHuman}`);
  check('respawn in place after ~3 s with full hp and kit; step kept', respawned && kitKept && Math.abs(deadTicks - L.respawnDelay) < 0.2 && a.steps()[a.current()].id === 'bots', `dead ${deadTicks.toFixed(2)}s`);
  const hitRate = c.botHitsOnHuman / Math.max(1, c.botShots);
  check('easy bots: modest hit rate', hitRate < 0.5, `${(hitRate * 100).toFixed(0)}% of ${c.botShots} shots`);
  // leash: bots never wander far from their ring spots
  check('bots stay near their spots (no long chases)', BOTS.every((id) => { const b = a.sim.fighters[id]; return !b.alive || dist(b.pos, p.me.pos) < 45; }));
  a.skipStep();
  check('skipping the last step finishes training', a.finished && a.steps()[9].status === 'skipped');
  // restart
  let fired = 0; a.onStep(() => fired++);
  a.restart();
  check('restart() rebuilds the scenario', fired > 0 && a.current() === 0 && a.steps()[0].status === 'active' && a.sim.fighters[0].weapons.every((w) => w === null) && a.sim.time === 0 && !a.sim.openedCrates.includes(L.chestId));
  a.leave();
  check('leave() is harmless (restarts)', a.current() === 0 && a.latest().phase === 'battle');
  a.dispose();
}

// ------------------------------------------------------------------ the real clock (setInterval) works
{
  const a = createTrainingArena({ seed: 3 });
  let n = 0; a.onEvents(() => n++);
  setTimeout(() => {
    a.dispose(); check('20 Hz clock ticks on its own', a.ready && n >= 8 && n <= 13, `${n} ticks in 0.55 s`);
    console.log(`\n${pass} passed, ${fail} failed`);
    if (fail) process.exit(1);
  }, 550);
}
