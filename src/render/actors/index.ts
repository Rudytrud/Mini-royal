// ActorsView implementation: pooled fighter rigs (snapshot interpolation + animation), ground
// loot, combat FX and survival-zone visuals.
import * as THREE from 'three';
import type { ActorsView, RenderContext } from '../contracts';
import type { FighterState, GameEvent, MatchSnapshot } from '../../shared/types';
import { BALANCE } from '../../shared/balance';
import { surfaceY } from '../../shared/map';
import { loadBaseAssets, type BaseAssets } from './assets';
import { getTemplate, instantiate, templateKey } from './template';
import { FighterRig, NATURAL_SPEED } from './rig';
import { FIGHTER_BY_ID } from './fighters';
import { currentMap } from '../../shared/theme';
import { DropView } from '../drop';
import { LootView } from './loot';
import { Effects } from '../fx/effects';
import { ZoneView } from '../fx/zone';

export { FIGHTERS, FIGHTER_BY_ID } from './fighters';

const _tc = new THREE.Color(), _rc = new THREE.Color();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();
/** per weapon class: saturated tracer color + bolt width (m) so classes read apart in live play */
const TRACER: Record<string, [number, number]> = { pistol: [0xffc83a, 0.13], smg: [0xff8a2a, 0.11], shotgun: [0xff4f2e, 0.1], rifle: [0x4fd8ff, 0.17] };

/** soft ring texture for the fighter foot rings */
function footRingTexture(): THREE.Texture {
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d')!, h = S / 2;
  const gr = g.createRadialGradient(h, h, 0, h, h, h);
  gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.0)');
  gr.addColorStop(0.68, 'rgba(255,255,255,0.35)'); gr.addColorStop(0.78, 'rgba(255,255,255,1)');
  gr.addColorStop(0.86, 'rgba(255,255,255,1)'); gr.addColorStop(0.95, 'rgba(255,255,255,0.25)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const RING_LOCAL = new THREE.Color(0x46ff5a), RING_OTHER = new THREE.Color(0xff5848);
const _rm = new THREE.Matrix4(), _rq = new THREE.Quaternion(), _rs = new THREE.Vector3(), _rp = new THREE.Vector3(), _rcol = new THREE.Color();

function lerpAngle(a: number, b: number, t: number) { let d = b - a; d = Math.atan2(Math.sin(d), Math.cos(d)); return a + d * t; }

/** measure each locomotion clip's ground speed from foot motion so run speed matches the sim (no sliding) */
function measureSpeeds(assets: BaseAssets, model: THREE.Object3D) {
  const mixer = new THREE.AnimationMixer(model);
  const foot = model.getObjectByName('footl')!, root = model;
  for (const name of Object.keys(NATURAL_SPEED)) {
    const clip = assets.clips.full.get(name); if (!clip) continue;
    const a = mixer.clipAction(clip); a.reset().play(); a.setEffectiveWeight(1);
    const N = 48, dt = clip.duration / N, ps: THREE.Vector3[] = [];
    for (let i = 0; i <= N; i++) {
      mixer.setTime(i * dt); model.updateMatrixWorld(true);
      ps.push(root.worldToLocal(foot.getWorldPosition(new THREE.Vector3())));
    }
    a.stop();
    let lo = 1; for (let i = 1; i < N; i++) if (ps[i].y < ps[lo].y) lo = i;
    const v = Math.hypot(ps[lo + 1].x - ps[lo - 1].x, ps[lo + 1].z - ps[lo - 1].z) / (2 * dt);
    if (v > 0.3 && v < 12) NATURAL_SPEED[name] = v;
  }
  mixer.uncacheRoot(model);
}

export async function createActors(ctx: RenderContext): Promise<ActorsView> {
  const assets = await loadBaseAssets();
  const scene = ctx.scene;
  const group = new THREE.Group(); group.name = 'actors'; scene.add(group);
  const drop = new DropView(group);
  const fx = new Effects({ camera: ctx.camera, renderer: ctx.renderer, quality: ctx.quality });
  // foot rings: one instanced draw for every fighter (green = local player, subtle red = others)
  const ringGeo = new THREE.PlaneGeometry(1, 1); ringGeo.rotateX(-Math.PI / 2);
  const rings = new THREE.InstancedMesh(ringGeo, new THREE.MeshBasicMaterial({ map: footRingTexture(), transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 64);
  rings.instanceMatrix.setUsage(THREE.DynamicDrawUsage); rings.setColorAt(0, _rcol.set(0)); rings.count = 0;
  rings.frustumCulled = false; rings.renderOrder = 3; rings.name = 'footRings';
  group.add(rings);
  let localId: number | null = null;
  const zone = new ZoneView(ctx.quality);
  const loot = new LootView();
  scene.add(fx.group, zone.group, loot.group);
  {
    const probe = instantiate(getTemplate(assets, 'ranger', 0, 0));
    measureSpeeds(assets, probe);
  }

  let map = currentMap();
  const active = new Map<number, FighterRig>();
  const free = new Map<string, FighterRig[]>();
  const prevById: (FighterState | undefined)[] = [];
  let lastSnap: MatchSnapshot | null = null;
  const shotSeen = new Map<number, number>(); // shooter → time of last muzzle flash
  let clock = 0;

  function acquire(f: FighterState): FighterRig {
    const key = templateKey(f.cosmetics.character, f.cosmetics.tint, f.cosmetics.backpack);
    const list = free.get(key);
    let rig = list?.pop();
    if (!rig) {
      rig = new FighterRig(instantiate(getTemplate(assets, f.cosmetics.character, f.cosmetics.tint, f.cosmetics.backpack)), key, assets);
      rig.onDissolve = (p) => fx.elimBurst(p);
    }
    rig.reset(f, '#' + FIGHTER_BY_ID[f.cosmetics.character].accent.toString(16).padStart(6, '0'));
    group.add(rig.root);
    return rig;
  }
  function release(rig: FighterRig) {
    group.remove(rig.root);
    let l = free.get(rig.key); if (!l) free.set(rig.key, (l = [])); l.push(rig);
  }

  const seen = new Set<number>();
  fx.posOf = (id) => { const r = active.get(id); return r && r.root.visible && r.deadT < 0 ? r.root.position : null; };
  const view: ActorsView & { fx: Effects; zone: ZoneView; loot: LootView; rigs: Map<number, FighterRig>; setLocalFighter(id: number | null): void } = {
    fx, zone, loot, rigs: active,
    /** the orchestrator marks the human's fighter (green foot ring); null = spectating */
    setLocalFighter(id) { localId = id; },
    sync(prev, next, alpha) {
      if (map !== currentMap()) {
        map = currentMap();
        for (const rig of active.values()) rig.dispose();
        for (const list of free.values()) for (const rig of list) rig.dispose();
        active.clear(); free.clear();
      }
      drop.sync(prev, next, alpha);
      prevById.length = 0;
      for (const f of prev.fighters) prevById[f.id] = f;
      seen.clear();
      for (const f of next.fighters) {
        if (f.drop === 'ship') continue;
        seen.add(f.id);
        let rig = active.get(f.id);
        if (rig && lastSnap !== next && rig.key !== templateKey(f.cosmetics.character, f.cosmetics.tint, f.cosmetics.backpack)) {
          release(rig); active.delete(f.id); rig = undefined;
        }
        if (!rig) { rig = acquire(f); active.set(f.id, rig); }
        const p = prevById[f.id] ?? f;
        const a = prev === next ? 1 : alpha;
        const x = p.pos.x + (f.pos.x - p.pos.x) * a, z = p.pos.z + (f.pos.z - p.pos.z) * a;
        const aim = lerpAngle(p.aim, f.aim, a);
        const y = f.drop === 'landed' ? surfaceY(x, z) : p.y + (f.y - p.y) * a;
        rig.apply(f, x, y, z, aim, f.vel.x, f.vel.z);
        if (f.drop === 'chute') drop.canopy(rig.root.position, aim, FIGHTER_BY_ID[f.cosmetics.character].accent);
      }
      for (const [id, rig] of active) if (!seen.has(id)) { release(rig); active.delete(id); }
      loot.set(next.loot);
      zone.set(next.zone, next.mode === 'apocalypse');
      lastSnap = next;
    },
    onEvents(events: GameEvent[], snap: MatchSnapshot) {
      for (const e of events) {
        switch (e.t) {
          case 'shot': {
            const rig = active.get(e.shooter);
            if (rig) rig.muzzle(_a); else _a.set(e.from.x, surfaceY(e.from.x, e.from.z) + 1.1, e.from.z);
            const tgt = e.hit !== null ? active.get(e.hit) : undefined;
            if (tgt) _b.set(e.to.x, tgt.root.position.y + 1.0 + (Math.random() - 0.5) * 0.3, e.to.z);
            else _b.set(e.to.x, Math.max(surfaceY(e.to.x, e.to.z) + 0.15, _a.y - 0.15), e.to.z);
            const rar = rig?.rarity;
            const tr = TRACER[e.weapon] ?? [0xffd060, 0.12];
            _tc.set(tr[0]); if (rar && rar !== 'common') _tc.lerp(_rc.set(BALANCE.rarity[rar].color), 0.25);
            fx.tracer(_a, _b, _tc.getHex(), tr[1]);
            const last = shotSeen.get(e.shooter) ?? -1;
            if (clock - last > 0.04) { fx.muzzle(_a, e.weapon === 'shotgun' ? 1.35 : e.weapon === 'pistol' ? 0.8 : 1); shotSeen.set(e.shooter, clock); rig?.shot(); }
            _d.subVectors(_b, _a).normalize();
            if (!tgt) fx.impact(_b, _d, false);
            break;
          }
          case 'damage': {
            const rig = active.get(e.target);
            const armor = e.armorDmg > 0;
            if (rig) {
              rig.hit(armor && e.hpDmg <= 0);
              _a.copy(rig.root.position); _a.y += 1.0;
              _d.set(e.at.x - _a.x, 0, e.at.z - _a.z).normalize();
              fx.impact(_a, _d, true, armor);
              _a.y += 1.35;
              if (e.armorDmg > 0) fx.damageNumber(e.target, _a, e.armorDmg, true);
              if (e.hpDmg > 0) fx.damageNumber(e.target, _a, e.hpDmg, false);
            }
            break;
          }
          case 'elim': { const rig = active.get(e.victim); if (rig && rig.deadT < 0) rig.kill(); break; }
          case 'pickup': {
            const rig = active.get(e.fighter);
            if (rig) {
              const col = e.loot.kind === 'weapon' && e.loot.weapon ? new THREE.Color(BALANCE.rarity[e.loot.weapon.rarity].color).getHex() : e.loot.kind === 'shield' ? 0x58b4ff : e.loot.kind === 'medkit' ? 0x7dff9a : 0xf2d27a;
              fx.pickup(rig.root.position, col);
              if (e.loot.kind === 'weapon') rig.playOverlay('PickUp', 0.6, 1.6);
            }
            break;
          }
          case 'heal': { const rig = active.get(e.fighter); if (rig) fx.healBurst(rig.root.position, e.kind === 'shield'); break; }
          case 'dodge': {
            const f = snap.fighters.find((x) => x.id === e.fighter); const rig = active.get(e.fighter);
            if (f && rig) { const s = Math.hypot(f.vel.x, f.vel.z) || 1; fx.dodgeDust(rig.root.position, f.vel.x / s, f.vel.z / s); }
            break;
          }
          case 'winner': { const rig = active.get(e.fighter); if (rig) fx.confetti(rig.root.position); break; }
        }
      }
    },
    update(dt) {
      clock += dt;
      drop.update(clock);
      const cam = ctx.camera.position;
      for (const rig of active.values()) {
        if (!rig.root.visible) continue;
        const d2 = rig.root.position.distanceToSquared(cam);
        // far rigs (rarely on screen at the gameplay camera) animate at half rate
        if (d2 > 90 * 90 && ((rig.id + Math.floor(clock * 60)) & 1)) continue;
        rig.update(d2 > 90 * 90 ? dt * 2 : dt);
      }
      if (lastSnap) for (const f of lastSnap.fighters) if (f.alive && f.healT > 0) {
        const r = active.get(f.id); if (r) fx.healTick(r.root.position, f.healKind === 'shield', dt);
      }
      let rn = 0;
      for (const rig of active.values()) {
        if (lastSnap?.fighters[rig.id]?.drop !== 'landed' || !rig.root.visible || rig.deadT >= 0 || rn >= 64) continue;
        const me = rig.id === localId;
        const ally = !me && localId !== null && lastSnap?.fighters[localId]?.teamId === lastSnap?.fighters[rig.id]?.teamId;
        if (rig.label.userData.ally !== ally) {
          rig.label.userData.ally = ally;
          (rig.label.material as THREE.SpriteMaterial).color.set(ally ? 0x32ffdb : 0xffffff);
        }
        const sz = me || ally ? 1.75 : 1.25;
        _rm.compose(_rp.copy(rig.root.position).setY(rig.root.position.y + 0.05), _rq, _rs.set(sz, 1, sz));
        rings.setMatrixAt(rn, _rm);
        rings.setColorAt(rn, me ? _rcol.copy(RING_LOCAL) : ally ? _rcol.set(0x32ffdb) : _rcol.copy(RING_OTHER).multiplyScalar(0.55));
        rn++;
      }
      rings.count = rn;
      if (rn) { rings.instanceMatrix.needsUpdate = true; rings.instanceColor!.needsUpdate = true; }
      loot.update(dt);
      fx.update(dt);
      zone.update(dt);
    },
    fighterPos(id) {
      if (lastSnap?.fighters[id]?.drop === 'ship') return drop.position;
      const r = active.get(id);
      return r?.root.visible ? r.root.position : null;
    },
  };
  return view;
}
