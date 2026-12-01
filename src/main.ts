// Game entry: wires the local arena (authoritative sim in a Worker), renderer modules and UI.
// index.html → mode 'game'; broadcast.html → mode 'broadcast' (16:9 auto-directed capture view).
import * as THREE from 'three';
import { createRenderContext, detectQuality } from './render/core';
import { createWorld } from './render/world/index';
import { createActors } from './render/actors/index';
import { createGameCamera } from './render/camera';
import { createDirector } from './render/director';
import { createLocalArena } from './net/local';
import { createUI } from './ui/index';
import { mountFighterPreview } from './fighter-preview';
import { surfaceY } from './shared/map';
import type { Quality } from './render/contracts';
import type { GameEvent, MatchSnapshot } from './shared/types';

declare global { interface Window { __ready?: boolean; __game?: unknown } }

export async function boot(mode: 'game' | 'broadcast') {
  const app = document.getElementById('app')!;
  const loader = document.getElementById('loader');
  const setLoad = (p: number, label: string) => {
    const bar = document.getElementById('loader-bar'); if (bar) bar.style.width = `${Math.round(p * 100)}%`;
    const t = document.getElementById('loader-text'); if (t) t.textContent = label;
  };

  const savedQ = (() => { try { return JSON.parse(localStorage.getItem('mr.settings') || '{}').quality as Quality | undefined; } catch { return undefined; } })();
  const quality: Quality = new URLSearchParams(location.search).get('q') as Quality || savedQ || detectQuality();
  const ctx = createRenderContext(app, quality);

  setLoad(0.1, 'Starting arena');
  const link = createLocalArena();

  setLoad(0.25, 'Building island');
  const world = await createWorld(ctx);
  setLoad(0.65, 'Suiting up fighters');
  const actors = await createActors(ctx);
  const camera = createGameCamera(ctx);
  const director = createDirector();
  camera.setMode(mode === 'broadcast' ? 'broadcast' : 'menu');

  // ---- per-tick events from the arena
  const pendingEvents: GameEvent[] = [];
  link.onEvents((ev) => { if (ev.length) pendingEvents.push(...ev); });

  // ---- interpolation clock: snapshots arrive at 20 Hz; render between previous and latest
  let lastSnap: MatchSnapshot = link.latest();
  let snapArrived = performance.now();
  const tickMs = 1000 / 20;

  let followId: number | null = null; // spectator manual pick
  let uiScreen = mode === 'broadcast' ? 'broadcast' : 'menu';
  let roofFade = -1;
  let lastLocal: number | null = -2;
  const crateOpen = new Set<number>();
  const focus = new THREE.Vector3();

  ctx.onFrame((dt) => {
    const snap = link.latest();
    if (snap !== lastSnap) { lastSnap = snap; snapArrived = performance.now(); }
    const prev = link.previous();
    const alpha = Math.min(1, (performance.now() - snapArrived) / tickMs);
    actors.sync(prev, snap, alpha);
    if (pendingEvents.length) {
      actors.onEvents(pendingEvents, snap);
      director.events(pendingEvents);
      pendingEvents.length = 0;
    }
    actors.update(dt);

    // crates
    for (const id of snap.openedCrates) if (!crateOpen.has(id)) { crateOpen.add(id); world.setCrateOpen(id, true); }
    if (snap.openedCrates.length === 0 && crateOpen.size) { for (const id of crateOpen) world.setCrateOpen(id, false); crateOpen.clear(); }

    // who does the camera look at?
    const featured = director.update(snap, dt);
    const local = link.localFighterId;
    if (local !== lastLocal) { lastLocal = local; (actors as { setLocalFighter?: (id: number | null) => void }).setLocalFighter?.(local); }
    const me = local !== null ? snap.fighters.find((f) => f.id === local) : undefined;
    let target: number | null = null;
    if (mode === 'broadcast') target = featured;
    else if (uiScreen === 'hud' && me?.alive) target = me.id;
    else if (uiScreen === 'hud' || uiScreen === 'spectate' || uiScreen === 'results') target = followId ?? (me?.alive ? me.id : featured);
    else target = featured; // menus: slow cinematic drift over live action
    const p = target !== null ? actors.fighterPos(target) : null;
    if (p) camera.setTarget(p);
    else if (snap.fighters.length === 0) camera.setTarget(focus.set(Math.sin(performance.now() / 20000) * 60, 3, Math.cos(performance.now() / 20000) * 60));
    if (uiScreen === 'hud' && me?.alive) camera.setAim(me.aim); else camera.setAim(null);
    camera.update(dt);

    // roof fade for the followed fighter
    const tf = target !== null ? snap.fighters.find((f) => f.id === target) : undefined;
    const b = tf ? tf.inBuilding : -1;
    if (b !== roofFade) { roofFade = b; world.setRoofFade(b); }
    world.update(dt, camera.focus);
  });

  let qInit = false;
  setLoad(0.9, 'Entering island');
  const ui = createUI({
    root: document.getElementById('ui')!,
    link,
    mode,
    screenToGround: (x, y) => {
      const local = link.localFighterId;
      const f = local !== null ? link.latest().fighters.find((q) => q.id === local) : undefined;
      const planeY = f ? surfaceY(f.pos.x, f.pos.z) + 1.1 : 2;
      return camera.screenToGround(x, y, planeY);
    },
    mountFighterPreview,
    onQualityChange: (q) => {
      // fired once at start with the saved preset (ignore), then on every user change → reload with that preset
      if (!qInit) { qInit = true; return; }
      if (q === ctx.quality) return;
      const u = new URL(location.href); u.searchParams.set('q', q); location.replace(u.toString());
    },
    getMinimapFocus: () => ({ x: camera.focus.x, z: camera.focus.z }),
    getFeaturedFighter: () => director.current,
    onScreenChange: (s) => {
      uiScreen = s;
      camera.setMode(s === 'hud' ? 'player' : s === 'spectate' || s === 'results' ? 'spectate' : s === 'broadcast' ? 'broadcast' : 'menu');
      if (s === 'hud') camera.snap();
    },
    onSpectateTarget: (id) => { followId = id; if (id !== null) director.force(id); },
  });

  loader?.classList.add('done');
  setTimeout(() => loader?.remove(), 900);
  window.__ready = true;
  window.__game = { link, ctx, camera, director, ui, world, actors };
}
