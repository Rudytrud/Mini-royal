// previews/fighters.html — ?scene=lineup | gameplay&n=32 [&freezeAt=6] [&cam=broadcast] | gameplay | closeup&c=<id>  (+ &tint=0..2 &bp=0..2 &anim=<clip> &view=back|side)
// Preview-only ground + lighting (the island agent owns the real world).
import * as THREE from 'three';
import { createRenderContext } from '../core';
import { loadBaseAssets } from './assets';
import { getTemplate, instantiate, templateKey } from './template';
import { FighterRig } from './rig';
import { FIGHTERS, FIGHTER_BY_ID } from './fighters';
import { createActors } from './index';
import { createGameCamera } from '../camera';
import { createDirector } from '../director';
import { CHARACTER_IDS, RARITIES, type CharacterId, type FighterAnim, type FighterState, type GameEvent, type LootItem, type MatchSnapshot, type WeaponInstance, type WeaponKind } from '../../shared/types';
import { BALANCE } from '../../shared/balance';
import { heightAt, surfaceY } from '../../shared/map';
import { fbm } from '../../shared/rng';

const q = new URLSearchParams(location.search);
const sceneName = q.get('scene') ?? 'lineup';
const ctx = createRenderContext(document.getElementById('app')!);
const { scene, renderer } = ctx;

// ------------------------------------------------------------------ preview look
function skyTexture(top: string, mid: string, bottom: string) {
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const g = c.getContext('2d')!, gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, top); gr.addColorStop(0.55, mid); gr.addColorStop(1, bottom);
  g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function lights(center: THREE.Vector3, span: number) {
  scene.add(new THREE.HemisphereLight(0xfff2e0, 0x6a5a40, 1.55));
  scene.add(new THREE.AmbientLight(0xffffff, 0.35)); // lifts shadows to ~35% opacity
  const sun = new THREE.DirectionalLight(0xffe6c4, 2.2);
  sun.position.copy(center).addScaledVector(ctx.sunDir, -60);
  sun.target.position.copy(center); scene.add(sun.target);
  sun.castShadow = ctx.quality !== 'low';
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = sc.bottom = -span; sc.right = sc.top = span; sc.near = 1; sc.far = 160;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  scene.add(sun);
}
/** terrain patch matching the real island heights so fighters stand on it */
function terrainPatch(cx: number, cz: number, size: number, seg: number) {
  const g = new THREE.PlaneGeometry(size, size, seg, seg); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + cx, z = p.getZ(i) + cz;
    p.setXYZ(i, x, surfaceY(x, z), z);
    const n = fbm(x / 9, z / 9, 3, 5), n2 = fbm(x / 2.5, z / 2.5, 2, 9);
    const path = Math.max(0, 1 - Math.abs(z - cz - 2 - Math.sin((x - cx) / 9) * 3) / 2.6);
    c.setHSL(0.25 + n * 0.04, 0.5 + n2 * 0.1, 0.2 + n * 0.06 + n2 * 0.03);
    if (path > 0) c.lerp(new THREE.Color(0x7a6448), Math.min(1, path * 1.6));
    if (heightAt(x, z) < 0.2) c.set(0x3f7e8f);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  m.receiveShadow = true; scene.add(m);
  // grass tufts + pebbles (instanced) for texture
  const tuft = new THREE.ConeGeometry(0.06, 0.32, 4); tuft.translate(0, 0.16, 0);
  const tm = new THREE.InstancedMesh(tuft, new THREE.MeshStandardMaterial({ color: 0x5f8a34, roughness: 1 }), 2600);
  const rock = new THREE.DodecahedronGeometry(0.35, 0);
  const rm = new THREE.InstancedMesh(rock, new THREE.MeshStandardMaterial({ color: 0x8d8a80, roughness: 0.9, flatShading: true }), 60);
  const mm = new THREE.Matrix4(), qq = new THREE.Quaternion(), e = new THREE.Euler();
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < tm.count; i++) {
    const x = cx + (rnd() - 0.5) * size, z = cz + (rnd() - 0.5) * size, s = 0.6 + rnd() * 0.9;
    e.set((rnd() - 0.5) * 0.4, rnd() * 6, (rnd() - 0.5) * 0.4); qq.setFromEuler(e);
    mm.compose(new THREE.Vector3(x, surfaceY(x, z), z), qq, new THREE.Vector3(s, s, s)); tm.setMatrixAt(i, mm);
    tm.setColorAt(i, new THREE.Color().setHSL(0.22 + rnd() * 0.06, 0.45, 0.3 + rnd() * 0.12));
  }
  for (let i = 0; i < rm.count; i++) {
    const x = cx + (rnd() - 0.5) * size, z = cz + (rnd() - 0.5) * size, s = 0.4 + rnd() * 1.6;
    e.set(rnd() * 3, rnd() * 3, rnd() * 3); qq.setFromEuler(e);
    mm.compose(new THREE.Vector3(x, surfaceY(x, z) + 0.05, z), qq, new THREE.Vector3(s, s * 0.6, s)); rm.setMatrixAt(i, mm);
  }
  tm.receiveShadow = true; rm.castShadow = rm.receiveShadow = true;
  scene.add(tm, rm);
}

// ------------------------------------------------------------------ mock fighter states
let nextLootId = 1;
function mkFighter(id: number, character: CharacterId, x: number, z: number, opts: Partial<FighterState> = {}): FighterState {
  return {
    id, teamId: id, role: 'fighter', faction: null, name: opts.name ?? FIGHTER_BY_ID[character].label, owner: id === 0 ? 'human' : 'filler', control: id === 0 ? 'manual' : 'ai', personality: 'balanced',
    cosmetics: { character, tint: 0, backpack: 0, ...(opts.cosmetics ?? {}) },
    pos: { x, z }, vel: { x: 0, z: 0 }, facing: Math.PI / 2, aim: Math.PI / 2, hp: 100, armor: 50, alive: true,
    weapons: [{ kind: 'rifle', rarity: 'epic', mag: 30 }, null], activeSlot: 0, ammo: { light: 60, shells: 10, medium: 90 }, medkits: 1, shields: 1,
    kills: 0, damageDealt: 0, placement: 0, eliminatedAt: -1, reloadT: 0, fireCooldown: 0, dodgeT: 0, dodgeCooldown: 0, healT: 0, healKind: null,
    y: 0, vy: 0, drop: 'landed', spawnProtectT: 0, hitFlashT: 0, anim: 'idle', inBuilding: -1, ...opts,
  } as FighterState;
}
function mkSnap(fighters: FighterState[], loot: LootItem[], zone: MatchSnapshot['zone'], time: number): MatchSnapshot {
  return { map: 'winter', flight: null, mode: 'solo', winnerTeam: null, matchNumber: 1, phase: 'battle', phaseTime: 0, time, fighters, loot, openedCrates: [], zone, aliveCount: fighters.filter((f) => f.alive).length, humanCount: 1, winner: null };
}
const clone = (s: MatchSnapshot): MatchSnapshot => JSON.parse(JSON.stringify(s));

// ------------------------------------------------------------------ scenes
async function lineup(single: CharacterId | null) {
  const assets = await loadBaseAssets();
  scene.background = skyTexture('#2c4a7a', '#7d9cc4', '#d9c7a6');
  scene.fog = new THREE.Fog(0xc9bfa8, 14, 40);
  // stone plaza disc
  const g = new THREE.CircleGeometry(60, 64); g.rotateX(-Math.PI / 2);
  const cv = document.createElement('canvas'); cv.width = cv.height = 512; const gg = cv.getContext('2d')!;
  gg.fillStyle = '#5d5a55'; gg.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 32) for (let x = (y / 32) % 2 ? 16 : 0; x < 512; x += 64) {
    const l = 30 + Math.random() * 14; gg.fillStyle = `hsl(30,6%,${l}%)`; gg.fillRect(x + 1, y + 1, 62, 30);
  }
  const tex = new THREE.CanvasTexture(cv); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(26, 26); tex.colorSpace = THREE.SRGBColorSpace;
  const ground = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.05 }));
  ground.receiveShadow = true; scene.add(ground);
  lights(new THREE.Vector3(0, 0, 0), 10);
  // cinematic backdrop: distant low-poly hills + warm rim light
  for (let i = 0; i < 3; i++) {
    const hills = new THREE.Mesh(new THREE.CylinderGeometry(130 + i * 40, 130 + i * 40, 1, 48, 1, true), new THREE.MeshBasicMaterial({ color: [0x51708f, 0x6d88a3, 0x8aa0b5][i], side: THREE.BackSide, fog: false }));
    const pg = hills.geometry.attributes.position;
    for (let k = 0; k < pg.count; k++) { const a = Math.atan2(pg.getZ(k), pg.getX(k)); if (pg.getY(k) > 0) pg.setY(k, 4 + i * 7 + Math.abs(Math.sin(a * (3 + i) + i)) * (7 + i * 5) + Math.sin(a * 11) * 1.5); else pg.setY(k, -1); }
    hills.position.z = -10; hills.renderOrder = -1; scene.add(hills);
  }
  const rim = new THREE.DirectionalLight(0xffc98a, 2.2); rim.position.set(-6, 5, -10); scene.add(rim);
  const ids = single ? [single] : CHARACTER_IDS;
  const tint = +(q.get('tint') ?? 0), bp = +(q.get('bp') ?? 0);
  const anim = (q.get('anim') ?? 'idle') as FighterAnim;
  const rigs: FighterRig[] = [];
  ids.forEach((id, i) => {
    const rig = new FighterRig(instantiate(getTemplate(assets, id, tint, bp)), templateKey(id, tint, bp), assets);
    const x = (i - (ids.length - 1) / 2) * 2.0;
    const f = mkFighter(i, id, x, 0, { weapons: q.get('gun') ? [{ kind: q.get('gun') as WeaponKind, rarity: 'legendary', mag: 1 }, null] : [null, null], anim, cosmetics: { character: id, tint, backpack: bp } });
    const view = q.get('view');
    const facing = view === 'back' ? -Math.PI / 2 : view === 'side' ? 0 : Math.PI / 2;
    f.facing = f.aim = facing;
    rig.reset(f, '#ffffff');
    rig.label.visible = false;
    rig.apply(f, x, 0, Math.abs(x) * -0.12, facing, 0, 0);
    if (q.get('clip')) rig.playFull(q.get('clip')!, 1e9);
    rig.update(0.5 + i * 0.37);
    scene.add(rig.root); rigs.push(rig);
  });
  const cam = ctx.camera;
  if (single) { cam.fov = 30; cam.position.set(1.7, 2.0, 5.8); cam.lookAt(0, 1.2, 0); }
  else { cam.fov = 30; cam.position.set(0, 2.1, 11.6); cam.lookAt(0, 1.15, 0); }
  if (q.get('cam') === 'top') { cam.fov = 30; cam.position.set(0, 10.5, single ? 6 : 9.5); cam.lookAt(0, 0.9, 0); } // ~50° gameplay angle
  cam.updateProjectionMatrix();
  ctx.onFrame((dt) => { for (const r of rigs) r.update(dt); });
}

async function gameplay() {
  const C = new THREE.Vector3(98, surfaceY(98, 12), 12);
  scene.background = skyTexture('#5b7fb0', '#a9c2d8', '#e8d2b0');
  scene.fog = new THREE.Fog(0xcdd5d8, 60, 160);
  terrainPatch(C.x, C.z, 150, 150);
  lights(C, 45);
  const actors = await createActors(ctx);
  (actors as any).setLocalFighter?.(0);
  const camera = createGameCamera(ctx);
  const director = createDirector({ minHold: 4 });
  const broadcast = q.get('cam') === 'broadcast';
  (window as any).__camera = camera;
  (window as any).__dbg = () => ({ tr: (actors as any).fx.tracers.filter((t: any) => t.active).map((t: any) => [t.len.toFixed(1), t.t.toFixed(3), t.dur.toFixed(3)]), fl: (actors as any).fx.flashes.filter((f: any) => f.active).length });

  const zone = { center: { x: 98, z: 12 + 86 }, radius: +(q.get('zr') ?? 100), nextCenter: { x: 96, z: 12 + 40 }, nextRadius: 46, stage: 1, shrinking: false, timeToNext: 20, dps: 1 };
  // loot: one of every kind, weapons across all rarities
  const loot: LootItem[] = [];
  const kinds: WeaponKind[] = ['pistol', 'smg', 'shotgun', 'rifle'];
  RARITIES.forEach((r, i) => loot.push({ id: nextLootId++, kind: 'weapon', pos: { x: C.x - 9 + i * 4.2, z: C.z + 7.5 }, weapon: { kind: kinds[i % 4], rarity: r, mag: 10 }, amount: 1, fromCrate: false }));
  loot.push({ id: nextLootId++, kind: 'weapon', pos: { x: C.x + 12, z: C.z - 2 }, weapon: { kind: 'rifle', rarity: 'legendary', mag: 10 }, amount: 1, fromCrate: false });
  (['light', 'shells', 'medium'] as const).forEach((a, i) => loot.push({ id: nextLootId++, kind: 'ammo', ammoKind: a, pos: { x: C.x - 12 + i * 1.6, z: C.z - 4 }, amount: 30, fromCrate: false }));
  loot.push({ id: nextLootId++, kind: 'medkit', pos: { x: C.x - 7, z: C.z - 6.5 }, amount: 1, fromCrate: false });
  loot.push({ id: nextLootId++, kind: 'shield', pos: { x: C.x - 5.2, z: C.z - 6.8 }, amount: 1, fromCrate: false });
  loot.push({ id: nextLootId++, kind: 'armor', pos: { x: C.x - 3.2, z: C.z - 6.4 }, amount: 25, fromCrate: false });

  const W = (kind: WeaponKind, rarity: WeaponInstance['rarity']): (WeaponInstance | null)[] => [{ kind, rarity, mag: 30 }, null];
  const fighters: FighterState[] = [
    mkFighter(0, 'ranger', C.x, C.z + 1, { name: 'You', weapons: W('rifle', 'legendary') }),
    mkFighter(1, 'rogue', C.x - 6, C.z - 5, { name: 'Viper', weapons: W('smg', 'epic'), cosmetics: { character: 'rogue', tint: 0, backpack: 1 } }),
    mkFighter(2, 'cluck', C.x + 5, C.z + 4, { name: 'Clucky', weapons: W('shotgun', 'rare') }),
    mkFighter(3, 'phantom', C.x + 7, C.z - 6, { name: 'Titan', weapons: W('rifle', 'rare'), cosmetics: { character: 'phantom', tint: 0, backpack: 2 } }),
    mkFighter(4, 'boss', C.x - 3, C.z + 5, { name: 'Mesa', weapons: W('shotgun', 'uncommon') }),
    mkFighter(5, 'hopper', C.x + 1, C.z - 8, { name: 'Ribbit', weapons: W('pistol', 'common'), cosmetics: { character: 'hopper', tint: 0, backpack: 1 } }),
    mkFighter(6, 'ranger', C.x - 10, C.z + 2, { name: 'Dummy', weapons: W('pistol', 'common'), cosmetics: { character: 'ranger', tint: 1, backpack: 2 } }),
  ];
  const extra = Math.max(0, +(q.get('n') ?? 7) - fighters.length);
  for (let i = 0; i < extra; i++) {
    const id = fighters.length, ch = CHARACTER_IDS[i % 6];
    const a = (i / extra) * Math.PI * 2, r = 14 + (i % 4) * 5;
    fighters.push(mkFighter(id, ch, C.x + Math.cos(a) * r, C.z + Math.sin(a) * r * 0.7, { name: 'Bot ' + id, weapons: W(kinds[i % 4], RARITIES[i % 5]), cosmetics: { character: ch, tint: i % 3, backpack: i % 3 } }));
  }
  let prev = mkSnap(fighters, loot, zone, 0), next = clone(prev);
  const tick = 1 / BALANCE.tickRate;
  let simT = 0, acc = 0, elapsed = 0;
  const pending: GameEvent[] = [];
  const fire = (s: FighterState, target: FighterState, weapon: WeaponKind, hitChance: number) => {
    const pellets = weapon === 'shotgun' ? 5 : 1;
    for (let p = 0; p < pellets; p++) {
      const hit = Math.random() < hitChance && target.alive;
      const spread = (Math.random() - 0.5) * (weapon === 'shotgun' ? 2.4 : 1.2);
      const to = hit ? { x: target.pos.x, z: target.pos.z } : { x: target.pos.x + spread + (Math.random() - 0.5) * 2, z: target.pos.z + spread + 1.5 };
      pending.push({ t: 'shot', shooter: s.id, from: { ...s.pos }, to, weapon, hit: hit ? target.id : null });
      if (hit) {
        const dmg = BALANCE.weapons[weapon].damage;
        const armorDmg = target.armor > 0 ? Math.min(target.armor, dmg) : 0;
        target.armor -= armorDmg;
        pending.push({ t: 'damage', target: target.id, source: s.id, armorDmg, hpDmg: dmg - armorDmg, at: { ...s.pos } });
        if (target.armor <= 0) target.armor = 50;
      }
    }
    s.fireCooldown = BALANCE.weapons[weapon].fireInterval;
  };
  const face = (s: FighterState, t: FighterState) => { s.aim = s.facing = Math.atan2(t.pos.z - s.pos.z, t.pos.x - s.pos.x); };
  const setVel = (s: FighterState, vx: number, vz: number) => { s.vel.x = vx; s.vel.z = vz; s.pos.x += vx * tick; s.pos.z += vz * tick; };

  function step() {
    simT += tick;
    const f = fighters;
    const [ranger, rogue, cluck, phantom, boss, hopper, dummy] = f;
    // Ranger: runs a loop around the plaza, aiming where he runs, firing at the dummy now and then
    { const a = simT * 0.45, r = 5; const tx = C.x + Math.cos(a) * r, tz = C.z + Math.sin(a) * r * 0.6;
      setVel(ranger, (tx - ranger.pos.x) / tick * 0.2, (tz - ranger.pos.z) / tick * 0.2);
      const sp = Math.hypot(ranger.vel.x, ranger.vel.z); if (sp > 0.1) { const k = Math.min(1, BALANCE.fighter.speed / sp); ranger.vel.x *= k; ranger.vel.z *= k; }
      ranger.facing = Math.atan2(ranger.vel.z, ranger.vel.x);
      if (dummy.alive && Math.floor(simT * 2) % 6 < 2) { face(ranger, dummy); ranger.anim = 'shoot'; if (ranger.fireCooldown <= 0) fire(ranger, dummy, 'rifle', 0.7); }
      else { ranger.aim = ranger.facing; ranger.anim = 'run'; } }
    // Rogue strafes while spraying Phantom
    { const vx = Math.sin(simT * 1.3) > 0 ? 4.2 : -4.2; setVel(rogue, vx, 0); face(rogue, phantom); rogue.anim = 'shoot'; if (rogue.fireCooldown <= 0) fire(rogue, phantom, 'smg', 0.55); }
    // Phantom holds position: shoot bursts, reload
    { face(phantom, rogue); setVel(phantom, 0, 0);
      const ph = simT % 5;
      if (ph < 3.2) { phantom.anim = 'shoot'; if (phantom.fireCooldown <= 0) fire(phantom, rogue, 'rifle', 0.6); }
      else { phantom.anim = 'reload'; phantom.reloadT = Math.max(0.01, 5 - ph); } }
    // Boss backpedals from Cluck, shotgun blasts
    { face(boss, cluck); const d = { x: boss.pos.x - cluck.pos.x, z: boss.pos.z - cluck.pos.z }; const l = Math.hypot(d.x, d.z) || 1;
      const dir = Math.sin(simT * 0.5) > 0 ? 1 : -1;
      setVel(boss, (d.x / l) * 2.6 * dir, (d.z / l) * 2.6 * dir); boss.anim = dir > 0 ? 'back' : 'aim';
      if (boss.fireCooldown <= 0 && Math.random() < 0.3) fire(boss, cluck, 'shotgun', 0.8); }
    // Cluck chases Boss, dodging periodically
    { face(cluck, boss); const d = { x: boss.pos.x - cluck.pos.x, z: boss.pos.z - cluck.pos.z }; const l = Math.hypot(d.x, d.z) || 1;
      const ph = simT % 4;
      if (ph < 0.3) { if (cluck.anim !== 'dodge') pending.push({ t: 'dodge', fighter: 2 }); cluck.anim = 'dodge'; setVel(cluck, (-d.z / l) * 9, (d.x / l) * 9); }
      else { const sp = l > 3.5 ? 4 : -1.5; setVel(cluck, (d.x / l) * sp, (d.z / l) * sp); cluck.anim = 'run'; if (cluck.fireCooldown <= 0 && Math.random() < 0.2) fire(cluck, boss, 'shotgun', 0.7); } }
    // Hopper: heals, then idles with pistol
    { setVel(hopper, 0, 0); const ph = simT % 7; hopper.facing = hopper.aim = Math.PI / 2 + 0.4;
      if (ph < 3) { hopper.anim = 'heal'; hopper.healT = 3 - ph; hopper.healKind = 'medkit'; if (ph < tick) pending.push({ t: 'heal', fighter: 5, kind: 'medkit' }); }
      else { hopper.anim = 'idle'; hopper.healT = 0; } }
    // dummy: eliminated every ~9 s, respawned 4 s later
    { const ph = simT % 9;
      if (ph > 5 && dummy.alive) { dummy.alive = false; dummy.anim = 'dead'; pending.push({ t: 'elim', victim: 6, killer: 0, weapon: 'rifle' }); }
      else if (ph < 5 && !dummy.alive) { dummy.alive = true; dummy.anim = 'idle'; dummy.pos = { x: C.x - 10, z: C.z + 2 }; }
      if (dummy.alive) { face(dummy, ranger); dummy.anim = 'aim'; } }
    for (let i = 7; i < f.length; i++) {
      const s = f[i], a = simT * 0.25 + i, tgt = f[(i * 7) % f.length];
      setVel(s, Math.cos(a) * 4.5, Math.sin(a * 1.3) * 4.5); s.facing = Math.atan2(s.vel.z, s.vel.x);
      if (Math.sin(simT * 0.7 + i) > 0.3 && tgt !== s) { face(s, tgt); s.anim = 'shoot'; if (s.fireCooldown <= 0) fire(s, tgt, s.weapons[0]!.kind, 0.4); } else { s.aim = s.facing; s.anim = 'run'; }
    }
    for (const s of f) s.fireCooldown = Math.max(0, s.fireCooldown - tick);
    prev = next; next = mkSnap(f.map((x) => ({ ...x, pos: { ...x.pos }, vel: { ...x.vel } })), loot, zone, simT);
  }
  step(); step();
  const freezeAt = q.get('freezeAt') ? +q.get('freezeAt')! : -1;
  let frozen = false;
  const wall0 = performance.now();
  ctx.onFrame((dt) => {
    if (frozen) { camera.update(dt); return; }
    if (freezeAt >= 0 && (performance.now() - wall0) / 1000 >= freezeAt) {
      // capture-friendly still: everyone fires one volley, effects advance ~40 ms, then time stops
      const f = fighters;
      for (let i = 0; i < f.length; i++) { const s0 = f[i]; if (!s0.alive || i === 5) continue; const t = f[(i + 3) % f.length]; if (t === s0) continue; face(s0, t); s0.anim = 'shoot'; s0.fireCooldown = 0; fire(s0, t, s0.weapons[0]!.kind, 0.6); }
      next = mkSnap(f.map((x) => ({ ...x, pos: { ...x.pos }, vel: { ...x.vel } })), loot, zone, simT); prev = next;
      actors.sync(prev, next, 1); actors.onEvents(pending.splice(0), next);
      actors.update(0.05);
      frozen = true; camera.update(dt); return;
    }
    elapsed += dt; acc += dt;
    let n = 0;
    while (acc >= tick && n++ < 4) {
      acc -= tick; step();
      if (pending.length) { const ev = pending.splice(0); director.events(ev); actors.onEvents(ev, next); }
    }
    actors.sync(prev, next, Math.min(1, acc / tick));
    actors.update(dt);
    if (broadcast) {
      camera.setMode('broadcast');
      const id = director.update(next, dt);
      const p = id !== null ? actors.fighterPos(id) : null;
      camera.setTarget(p ?? C);
      (window as any).__director = { id, reason: director.reason };
    } else camera.setTarget(C);
    camera.update(dt);
    frames++; ft += dt;
    if (ft > 1) { (window as any).__stats = { fps: frames / ft, calls: renderer.info.render.calls, tris: renderer.info.render.triangles, geos: renderer.info.memory.geometries, tex: renderer.info.memory.textures, programs: renderer.info.programs?.length }; frames = 0; ft = 0; }
  });
  let frames = 0, ft = 0;
  camera.setTarget(C); camera.snap(); camera.update(0.016);
}

async function anims(id: CharacterId) {
  const assets = await loadBaseAssets();
  scene.background = skyTexture('#2c4a7a', '#7d9cc4', '#d9c7a6');
  const g = new THREE.PlaneGeometry(40, 40); g.rotateX(-Math.PI / 2);
  const ground = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x6b7350 })); ground.receiveShadow = true; scene.add(ground);
  lights(new THREE.Vector3(0, 0, 0), 12);
  const states: [FighterAnim, number, number, string][] = [
    ['idle', 0, 0, 'idle'], ['aim', 0, 0, 'aim'], ['run', 0, 5.2, 'run'], ['strafe_l', 5.2, 0, 'strafe L'], ['back', 0, -3, 'back'], ['reload', 0, 0, 'reload'],
    ['heal', 0, 0, 'heal'], ['pickup', 0, 0, 'pickup'], ['dodge', 0, 9, 'dodge'], ['shoot', 0, 0, 'hit'], ['dead', 0, 0, 'dead'], ['victory', 0, 0, 'victory'],
  ];
  const rigs: { rig: FighterRig; f: FighterState; x: number; z: number }[] = [];
  const gun = (q.get('gun') ?? 'rifle') as WeaponKind;
  states.forEach(([anim, vx, vz, label], i) => {
    const rig = new FighterRig(instantiate(getTemplate(assets, id, 0, 1)), templateKey(id, 0, 1), assets);
    const x = ((i % 6) - 2.5) * 2.0, z = Math.floor(i / 6) * -2.6;
    const f = mkFighter(i, id, x, z, { name: label, weapons: [{ kind: gun, rarity: 'legendary', mag: 1 }, null], cosmetics: { character: id, tint: 0, backpack: 1 } });
    f.facing = f.aim = Math.PI / 2 + 0.5;
    rig.reset(f, '#ffffff');
    f.anim = anim; f.vel = { x: vx, z: vz }; if (anim === 'reload') f.reloadT = 2; if (anim === 'heal') f.healT = 3;
    scene.add(rig.root); rigs.push({ rig, f, x, z });
    if (anim === 'dead') { f.alive = false; f.anim = 'dead'; }
    if (label === 'hit') rig.hit(false);
  });
  (window as any).__rigs = rigs;
  const t0 = +(q.get('t') ?? 0.45);
  for (let k = 0; k < Math.round(t0 / 0.05); k++) for (const r of rigs) { r.rig.apply(r.f, r.x, 0, r.z, r.f.aim, r.f.vel.x, r.f.vel.z); r.rig.update(0.05); if (r.f.anim === 'shoot' && k === Math.round(t0 / 0.05) - 4) r.rig.hit(false); }
  const cam = ctx.camera; cam.fov = 32; cam.position.set(0, 7, 11); cam.lookAt(0, 0.6, -1.3); cam.updateProjectionMatrix();
  if (q.get('play')) ctx.onFrame((dt) => { for (const r of rigs) { r.rig.apply(r.f, r.x, 0, r.z, r.f.aim, r.f.vel.x, r.f.vel.z); r.rig.update(dt); } });
}

const single = sceneName === 'closeup' ? ((q.get('c') ?? 'ranger') as CharacterId) : null;
(sceneName === 'gameplay' ? gameplay() : sceneName === 'anims' ? anims((q.get('c') ?? 'ranger') as CharacterId) : lineup(single)).then(() => {
  requestAnimationFrame(() => requestAnimationFrame(() => ((window as any).__ready = true)));
}).catch((e) => { console.error(e); });
void FIGHTERS; void renderer;
