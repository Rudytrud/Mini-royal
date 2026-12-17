import { loadProfile } from './ui/store';
import { winter, setMap, currentMap, onMapChange } from './shared/theme';
import { createSnow } from './render/fx/snow';
// Game entry: wires the selected arena, renderer modules and UI.
// index.html → mode 'game'; broadcast.html → mode 'broadcast' (16:9 auto-directed capture view).
import * as THREE from 'three';
import { createRenderContext, detectQuality } from './render/core';
import { createWorld, replaceWorld } from './render/world/index';
import { createActors } from './render/actors/index';
import { createGameCamera } from './render/camera';
import { createDirector } from './render/director';
import { SwitchableArena } from './net/switch';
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
  setMap(loadProfile().map);
  const link = new SwitchableArena(currentMap());
  let awaitingMap = true;
  setLoad(0.25, 'Building island');
  let world = await createWorld(ctx);
  setLoad(0.65, 'Suiting up fighters');
  const actors = await createActors(ctx);
  let snow = winter ? createSnow(ctx) : null;
  const camera = createGameCamera(ctx);
  const director = createDirector();
  camera.setMode(mode === 'broadcast' ? 'broadcast' : 'menu');

  // ---- per-tick events from the arena
  const pendingEvents: GameEvent[] = [];
  // ---- snapshot buffer + steady render clock.
  // Each arena message is one 20 Hz tick. On slow devices ticks can arrive late or in bursts, so we
  // play them back at a steady pace ~2 ticks behind the newest one instead of timing off arrival.
  const TICK = 1 / 20, DELAY = 2.2 * TICK;
  const buf: { st: number; snap: MatchSnapshot }[] = [];
  let tickNo = 0, renderT = 0;
  link.onEvents((ev, snap) => {
    // Ignore in-flight ticks from before a local selection. Once acknowledged,
    // use the arena's map for spectators and broadcast as well as players.
    if (!link.offline) setMap(snap.map);
    else if (snap.map === currentMap()) awaitingMap = false;
    else if (!awaitingMap) setMap(snap.map);
    if (ev.length) pendingEvents.push(...ev);
    tickNo++;
    buf.push({ st: tickNo * TICK, snap });
    if (buf.length > 24) buf.shift();
  });
  function sampleSnapshots(dt: number): { prev: MatchSnapshot; next: MatchSnapshot; alpha: number } {
    if (buf.length === 0) { const l = link.latest(); return { prev: l, next: l, alpha: 1 }; }
    const newest = buf[buf.length - 1].st;
    const target = newest - DELAY;
    renderT += dt;
    const err = target - renderT;
    if (Math.abs(err) > 0.5) renderT = target; // big stall or tab was backgrounded: resync
    else renderT += err * Math.min(1, dt * 3); // gentle catch-up / slow-down, no jumps
    if (renderT <= buf[0].st) return { prev: buf[0].snap, next: buf[0].snap, alpha: 1 };
    for (let i = buf.length - 1; i > 0; i--) {
      const a = buf[i - 1], b = buf[i];
      if (renderT >= a.st) return { prev: a.snap, next: b.snap, alpha: Math.min(1, (renderT - a.st) / (b.st - a.st)) };
    }
    const l = buf[buf.length - 1].snap;
    return { prev: l, next: l, alpha: 1 };
  }

  let followId: number | null = null; // spectator manual pick
  let uiScreen = mode === 'broadcast' ? 'broadcast' : 'menu';
  let roofFade = -1;
  let lastLocal: number | null = -2;
  const crateOpen = new Set<number>();
  const focus = new THREE.Vector3();
  link.onReset(() => {
    buf.length = pendingEvents.length = 0;
    tickNo = renderT = 0;
    awaitingMap = link.offline;
    followId = null;
    director.events([{ t: 'phase', phase: 'lobby' }]);
    for (const id of crateOpen) world.setCrateOpen(id, false);
    crateOpen.clear();
  });

  onMapChange(id => {
    if (link.offline && (link.latest().map !== id || awaitingMap)) {
      awaitingMap = true;
      link.selectMap(id);
    }
    snow?.dispose();
    world = replaceWorld(ctx, world);
    snow = winter ? createSnow(ctx) : null;
    roofFade = -1;
    crateOpen.clear();
  });

  ctx.onFrame((dt) => {
    const snap = link.latest();
    const smp = sampleSnapshots(dt);
    actors.sync(smp.prev, smp.next, smp.alpha);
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
    const tracked = target === null ? undefined : smp.next.fighters[target];
    camera.setDrop(tracked?.drop === 'ship', tracked && tracked.drop !== 'landed' && p ? p.y - surfaceY(p.x, p.z) : 0);
    camera.setAim(uiScreen === 'hud' && me?.alive && me.drop === 'landed' ? me.aim : null);
    camera.update(dt);

    // roof fade for the followed fighter
    const tf = target !== null ? snap.fighters.find((f) => f.id === target) : undefined;
    const b = tf ? tf.inBuilding : -1;
    if (b !== roofFade) { roofFade = b; world.setRoofFade(b); }
    world.update(dt, camera.focus);
    snow?.setWhiteout(snap.mode === 'apocalypse');
    snow?.update(dt, camera.focus);
  });

  let qInit = false;
  setLoad(0.9, 'Entering island');
  const asked = new URLSearchParams(location.search).get('screen');
  const ui = createUI({
    root: document.getElementById('ui')!,
    link, arena: link,
    onGameMode: (mode) => link.selectMode(mode),
    mode,
    initialScreen: mode === 'game' && asked === 'spectate' ? 'spectate' : undefined,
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
  window.__game = { link, ctx, camera, director, ui, get world() { return world; }, actors };
}
