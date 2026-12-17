import { BALANCE } from '../shared/balance';
import { coastRadius, MAP, surfaceY } from '../shared/map';
import { Rng } from '../shared/rng';
import type { FighterInput, FighterState, Flight, Vec2 } from '../shared/types';
import { overlapsCollider, terrainOk } from './geom';

const D = BALANCE.drop;

export function createFlight(seed: number): Flight {
  const rng = new Rng(seed ^ 0x1b873593);
  const angle = rng.range(0, 2 * Math.PI), offset = rng.range(-D.maxOffset, D.maxOffset);
  const dx = Math.cos(angle), dz = Math.sin(angle);
  const point = (d: number) => ({ x: dx * d - dz * offset, z: dz * d + dx * offset });
  // Intersect the offset line with each irregular coast. A small margin
  // leaves room to board without a long snap inland on immediate ejection.
  function coast(side: number) {
    let lo = 0, hi = MAP.radius * 1.2;
    for (let i = 0; i < 12; i++) {
      const d = (lo + hi) / 2, p = point(side * d);
      if (Math.hypot(p.x, p.z) < coastRadius(Math.atan2(p.z, p.x))) lo = d;
      else hi = d;
    }
    return point(side * (hi + D.coastMargin));
  }
  const start = coast(-1), end = coast(1);
  const seconds = Math.hypot(end.x - start.x, end.z - start.z) / D.shipSpeed;
  const duration = Math.ceil(seconds * BALANCE.tickRate) / BALANCE.tickRate;
  return { start, end, pos: { ...start }, elapsed: 0, duration };
}

export function advanceFlight(line: Flight, dt: number) {
  line.elapsed = Math.min(line.duration, line.elapsed + dt);
  if (line.duration - line.elapsed < 1e-8) line.elapsed = line.duration;
  const t = line.elapsed / line.duration;
  line.pos.x = line.start.x + (line.end.x - line.start.x) * t;
  line.pos.z = line.start.z + (line.end.z - line.start.z) * t;
}

function valid(x: number, z: number) {
  return terrainOk(x, z) && !overlapsCollider(x, z, BALANCE.fighter.radius);
}

// Expand in half-metre rings, testing the closest ground first.
function settle(p: Vec2) {
  if (valid(p.x, p.z)) return;
  for (let i = 1; i <= 64; i++) {
    for (let j = 0; j < 6 * i; j++) {
      const a = Math.PI * j / (3 * i);
      const x = p.x + i * 0.5 * Math.cos(a), z = p.z + i * 0.5 * Math.sin(a);
      if (valid(x, z)) { p.x = x; p.z = z; return; }
    }
  }
  let best = Infinity, closest = p;
  for (const s of MAP.spawns) {
    const d = Math.hypot(p.x - s.x, p.z - s.z);
    if (d < best && valid(s.x, s.z)) { best = d; closest = s; }
  }
  p.x = closest.x; p.z = closest.z;
}

export function planDrop(line: Flight, seed: number, group: number) {
  const rng = new Rng(seed ^ Math.imul(group + 1, 0x45d9f3b));
  const t = rng.range(0.12, 0.88);
  const x = line.start.x + (line.end.x - line.start.x) * t;
  const z = line.start.z + (line.end.z - line.start.z) * t;
  let count = 0, target = { x, z };
  for (const spot of MAP.lootSpots) {
    const p = spot.pos;
    if (spot.indoor || Math.hypot(p.x - x, p.z - z) >= D.targetRange || !valid(p.x, p.z)) continue;
    // Reservoir sampling gives each nearby loot spot the same chance.
    count++;
    if (rng.next() * count < 1) target = p;
  }
  return { jumpAt: t * line.duration, pull: rng.range(D.autoPull + 2, D.aiPullMax), target };
}

export function descend(f: FighterState, input: FighterInput, dt: number, line: Flight,
  plan: ReturnType<typeof planDrop>, leader?: FighterState) {
  const ai = f.control === 'ai';
  if (f.drop === 'ship') {
    f.pos.x = line.pos.x; f.pos.z = line.pos.z;
    const bail = leader ? leader.drop !== 'ship' : line.elapsed >= plan.jumpAt;
    if (line.elapsed < line.duration && !(ai ? bail : input.jump)) return;
    f.drop = 'freefall';
  } else {
    const clearance = f.y - surfaceY(f.pos.x, f.pos.z);
    if (ai) {
      if (leader?.owner === 'human') f.drop = leader.drop === 'freefall' ? 'freefall' : 'chute';
      else if (clearance <= plan.pull) f.drop = 'chute';
    } else if (input.jump && clearance > D.autoPull) {
      f.drop = f.drop === 'chute' ? 'freefall' : 'chute';
    }
  }

  const speed = f.drop === 'chute' ? D.glideSpeed : D.steerSpeed;
  let mx = input.moveX, mz = input.moveZ;
  if (ai) {
    const p = leader?.owner === 'human' ? leader.pos : plan.target;
    mx = p.x - f.pos.x; mz = p.z - f.pos.z;
    if (leader) {
      const a = f.id % 4 * 2 * Math.PI / 3;
      mx += Math.cos(a) * 1.3; mz += Math.sin(a) * 1.3;
    }
    const scale = Math.max(speed * dt, Math.hypot(mx, mz));
    mx /= scale; mz /= scale;
  }
  f.vel.x = mx * speed; f.vel.z = mz * speed;
  if (mx || mz) f.aim = f.facing = Math.atan2(mz, mx);
  const p = f.pos;
  p.x += f.vel.x * dt; p.z += f.vel.z * dt;
  const r = Math.hypot(p.x, p.z);
  if (r > 150) {
    const bound = coastRadius(Math.atan2(p.z, p.x)) - 2;
    if (r > bound) { p.x *= bound / r; p.z *= bound / r; }
  }
  const ground = surfaceY(p.x, p.z);
  f.vy = -(f.drop === 'chute' ? D.chuteSpeed : D.freefallSpeed);
  if (f.drop === 'freefall' && f.y + f.vy * dt <= ground + D.autoPull) {
    // Split the crossing tick so a snapshot never shows freefall below the pull height.
    const falling = Math.max(0, (f.y - ground - D.autoPull) / D.freefallSpeed);
    f.y += f.vy * falling;
    dt -= falling;
    f.drop = 'chute';
    f.vy = -D.chuteSpeed;
  }
  f.y += f.vy * dt;
  if (f.y > ground) return;
  settle(p);
  f.drop = 'landed';
  f.y = surfaceY(p.x, p.z);
  f.vy = f.vel.x = f.vel.z = 0;
  f.spawnProtectT = BALANCE.fighter.spawnProtect;
}
