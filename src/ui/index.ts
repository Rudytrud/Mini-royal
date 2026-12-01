/**
 * Mini Royale UI entry — DOM screens over the WebGL canvas, input, and audio.
 *
 *   import { createUI } from './ui';
 *   const ui = createUI({
 *     root,                         // full-viewport element ABOVE the canvas (UI sets pointer-events itself)
 *     link,                         // ArenaLink (net/local.ts now)
 *     screenToGround: (x, y) => camera.screenToGround(x, y, fighterPlaneY),   // clientX/Y → ground Vec2
 *     mountFighterPreview: (el, cosmetics) => ({ update(c) {...}, dispose() {...} }), // rotating 3D fighter in el
 *     onQualityChange: (q) => setQuality(q),       // fired once at start with the saved preset, then on change
 *     getMinimapFocus: () => cameraFocusXZ,        // spectating: minimap centre (optional)
 *     getFeaturedFighter: () => director.current,  // broadcast/auto-spectate featured fighter id (optional)
 *     onScreenChange: (s) => camera.setMode(s === 'hud' ? 'player' : s === 'spectate' ? 'spectate' : s === 'broadcast' ? 'broadcast' : 'menu'),
 *     onSpectateTarget: (id) => { followId = id },  // null = director decides
 *     mode: 'game' | 'broadcast' | 'training',     // broadcast.html passes 'broadcast'; ?training=1 passes 'training'
 *     onStartTraining: () => location.assign('?training=1'),          // menu / How to Play / first-run "Training"
 *     onExitTraining: (next) => location.assign(next === 'play' ? '?play=1' : './'), // training Exit / complete panel
 *     worldToScreen: (v) => camera.worldToScreen(v),  // ground point → {x, y, visible} in client px (training marker)
 *   });
 *
 * Training (mode 'training' or isTrainingLink(link)): no menu/lobby/results flow — the UI opens straight on the
 * HUD with the step card (top-centre), step list, Skip, Exit, a marker ring / edge arrow toward link.marker()
 * (needs worldToScreen), and a completion panel (Play a real match → onExitTraining('play'), Replay → link.restart()).
 * Any attempt to leave the HUD in training (dead panel "Menu") calls onExitTraining('menu').
 * How to Play is screen 'howto' (menu "How to Play"). The first-run offer on the menu is shown once per browser
 * (store.ts isFirstRun / markIntroSeen).
 *
 * Flow (game mode): menu → (Play: joins with saved profile | My Fighter) lobby → match starts with your
 * fighter → hud → eliminated: spectate → results (auto) → lobby (auto-rejoins if enabled).
 * Input is sampled at BALANCE.tickRate and sent through link.sendInput only while the HUD is active and the
 * local fighter is alive and manual. Settings/map overlays never pause the match.
 * The UI runs its own requestAnimationFrame loop reading link.latest(); it allocates no per-frame DOM.
 */
import '../styles/fonts.css';
import '../styles/ui.css';
import type { GameEvent, MatchSnapshot } from '../shared/types';
import { AudioManager } from '../audio/audio';
import { GameAudio } from '../audio/game-audio';
import { h, frag, toggle } from './dom';
import { ICON } from './icons';
import { InputController } from './input';
import { HUD, noteElims } from './hud';
import { fighterById } from './feed';
import { loadProfile, loadSettings, saveProfile, saveSettings, sanitizeName } from './store';
import type { Ctx, Screen } from './screen';
import type { ScreenId, UIHandle, UIOptions } from './types';
import { createMenu } from './screens/menu';
import { createLobby } from './screens/lobby';
import { createLeaderboard } from './screens/leaderboard';
import { createSettings } from './screens/settings';
import { createResults } from './screens/results';
import { createSpectate, createBroadcast } from './screens/spectate';
import { createHowTo } from './screens/howto';
import { TrainingOverlay } from './training';
import { isTrainingLink } from '../net/training-types';
import { markIntroSeen } from './store';

export type { UIOptions, UIHandle, ScreenId } from './types';

export function createUI(opts: UIOptions): UIHandle {
  const { link } = opts;
  const training = opts.mode === 'training' || isTrainingLink(link);
  const mode = opts.mode === 'broadcast' ? 'broadcast' : 'game';
  if (training) markIntroSeen();
  const settings = loadSettings();
  const profile = loadProfile();
  const audio = new AudioManager();
  audio.setVolumes(settings);
  const touch = opts.inputMode === 'touch' || (opts.inputMode !== 'desktop' && matchMedia('(pointer: coarse)').matches);

  ensureFavicon();
  document.documentElement.classList.add('mr-doc');
  const root = h('div', { class: 'mr-ui' + (touch ? ' is-touch' : '') + (mode === 'broadcast' ? ' is-broadcast' : '') + (training ? ' is-training' : '') });
  opts.root.append(root);

  let current: ScreenId = 'menu';
  let settingsOpen = false;
  let deadAt = -1;
  let wasPlaying = false; // took part in the current/last match
  let watching = false; // came to results from spectating

  const ctx: Ctx = {
    link, opts, settings, profile, audio, touch,
    go: (s) => show(s),
    openSettings: () => toggleSettings(true),
    saveProfile: () => saveProfile(profile),
    saveSettings: () => saveSettings(settings),
    join: () => {
      profile.name = sanitizeName(profile.name) || profile.name;
      link.join({ name: profile.name, cosmetics: { ...profile.cosmetics }, personality: profile.personality, control: profile.control });
      ctx.queued = true;
    },
    queued: false,
    startTraining: () => { markIntroSeen(); if (opts.onStartTraining) opts.onStartTraining(); else location.assign('?training=1'); },
    follow: null,
    setFollow: (id) => { if (ctx.follow === id) return; ctx.follow = id; opts.onSpectateTarget?.(id); },
  };

  const input = new InputController({
    link, screenToGround: opts.screenToGround, settings: () => settings,
    onAction: (a) => {
      if (mode === 'broadcast') return;
      if (a === 'menu' && current === 'howto') return; // How to Play handles Esc itself (back to menu)
      if (a === 'menu') { if (hud.mapOpen) hud.toggleMap(false); else toggleSettings(); }
      else if (a === 'map' && current === 'hud') hud.toggleMap();
      else if (a === 'toggleAI' && current === 'hud') toggleAI();
    },
  });
  const hud = new HUD(link, input, () => settings);
  hud.setTouch(touch);
  hud.onToggleAI = toggleAI;
  hud.onSettings = () => toggleSettings(true);
  hud.onSpectate = () => show('spectate');
  hud.onMenu = () => show('menu');
  const hudScreen: Screen = { el: hud.el, update: (dt, s) => hud.update(dt, s), onEvents: (e, s) => hud.onEvents(e, s), enter: () => audio.setMusic('match') };

  const screens: Record<Exclude<ScreenId, 'settings'>, Screen> = {
    menu: createMenu(ctx), lobby: createLobby(ctx), hud: hudScreen, results: createResults(ctx),
    spectate: createSpectate(ctx), broadcast: createBroadcast(ctx), leaderboard: createLeaderboard(ctx),
    howto: createHowTo(ctx),
  };
  for (const s of Object.values(screens)) { s.el.classList.add('is-hidden'); root.append(s.el); }
  const settingsUI = createSettings(ctx, () => toggleSettings(false));
  const trainingUI = training && isTrainingLink(link) ? new TrainingOverlay(link, opts, touch, audio) : null;
  if (trainingUI) root.append(trainingUI.el); // above the HUD, below settings / rotate
  root.append(settingsUI.el);
  const rotate = h('div', { class: 'mr-rotate' }, frag(ICON.rotate), h('b', null, 'Rotate your device'), h('span', null, 'Mini Royale plays in landscape.'));
  if (mode === 'game') root.append(rotate);
  const gameAudio = new GameAudio(audio, () => (current === 'spectate' ? ctx.follow ?? opts.getFeaturedFighter?.() ?? null : current === 'broadcast' ? opts.getFeaturedFighter?.() ?? null : link.localFighterId));

  function show(s: ScreenId) {
    if (s === 'settings') { toggleSettings(true); return; }
    if (mode === 'broadcast') s = 'broadcast';
    if (training && s !== 'hud') { exitTraining('menu'); return; }
    const prev = screens[current as Exclude<ScreenId, 'settings'>];
    if (current === s && !prev.el.classList.contains('is-hidden')) return;
    prev.leave?.(); prev.el.classList.add('is-hidden');
    current = s;
    const nx = screens[s];
    nx.el.classList.remove('is-hidden');
    nx.enter?.();
    root.dataset.screen = s;
    toggle(root, 'is-playing', s === 'hud');
    trainingUI?.setVisible(s === 'hud');
    input.setActive(s === 'hud' && !settingsOpen);
    if (s !== 'hud' && hud.mapOpen) hud.toggleMap(false);
    if (s === 'spectate') watching = true;
    if (s === 'menu' || s === 'lobby') watching = false;
    opts.onScreenChange?.(s);
  }
  function exitTraining(next: 'menu' | 'play') {
    if (opts.onExitTraining) opts.onExitTraining(next); else location.assign(location.pathname);
  }
  function toggleSettings(open = !settingsOpen) {
    settingsOpen = open;
    if (open) settingsUI.render();
    toggle(settingsUI.el, 'is-open', open);
    input.setActive(current === 'hud' && !open);
    audio.uiClick();
  }
  function toggleAI() {
    const me = fighterById(link.latest(), link.localFighterId);
    if (!me || !me.alive) return;
    link.setControl(me.control === 'ai' ? 'manual' : 'ai');
    audio.uiConfirm();
  }

  // ---- match flow driven by the authoritative snapshot
  function flow(s: MatchSnapshot) {
    if (mode === 'broadcast' || training) return; // training: no lobby/results flow, the scenario owns the match
    const me = fighterById(s, link.localFighterId);
    const running = s.phase === 'prep' || s.phase === 'deploy' || s.phase === 'battle' || s.phase === 'final';
    const over = s.phase === 'complete' || s.phase === 'results';
    if (running && me && ctx.queued) { ctx.queued = false; wasPlaying = true; if (current === 'lobby' || current === 'menu') show('hud'); }
    if (running && me && wasPlaying && me.alive && (current === 'lobby')) show('hud');
    if (current === 'hud') {
      if (over) { show('results'); return; }
      if (me && !me.alive) {
        if (deadAt < 0) deadAt = performance.now();
        const left = 8 - (performance.now() - deadAt) / 1000;
        hud.setDeadCountdown(left);
        if (left <= 0) { ctx.setFollow(null); show('spectate'); }
      } else deadAt = -1;
      if (!me && !running) show('lobby');
    }
    if (current === 'spectate' && over && s.winner !== null) show('results');
    if (current === 'results' && s.phase === 'lobby') {
      const rejoin = wasPlaying && profile.autoRequeue;
      wasPlaying = false; deadAt = -1;
      if (rejoin) { ctx.join(); show('lobby'); } else show(watching ? 'spectate' : 'lobby');
    }
  }

  link.onEvents((evs: GameEvent[], s: MatchSnapshot) => {
    noteElims(evs);
    gameAudio.onEvents(evs, s);
    const sc = screens[current as Exclude<ScreenId, 'settings'>];
    sc.onEvents?.(evs, s);
    if (current !== 'hud') hud.feed.onEvents(evs, s, link.localFighterId); // keep feed warm for re-entry
  });

  // ---- prevent page scroll / zoom / selection during play
  const block = (e: Event) => { if (current === 'hud' || current === 'broadcast') e.preventDefault(); };
  document.addEventListener('gesturestart', block);
  document.addEventListener('touchmove', block, { passive: false });
  const dbl = (e: Event) => e.preventDefault();
  document.addEventListener('dblclick', dbl);
  // UI click sound for any button
  root.addEventListener('pointerdown', (e) => { const b = (e.target as Element).closest?.('button'); if (b && !b.closest('.mr-touch')) audio.uiClick(); });

  let raf = 0, last = performance.now();
  const loop = (t: number) => {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.1, (t - last) / 1000); last = t;
    const s = link.latest();
    flow(s);
    screens[current as Exclude<ScreenId, 'settings'>].update?.(dt, s);
    gameAudio.update(dt, s);
    trainingUI?.update();
  };
  raf = requestAnimationFrame(loop);

  opts.onQualityChange?.(settings.quality);
  show(mode === 'broadcast' ? 'broadcast' : training ? 'hud' : opts.initialScreen ?? 'menu');
  if (mode === 'broadcast') { input.setActive(false); }

  return {
    get screen() { return current; },
    show,
    toggleSettings,
    get followedFighter() { return current === 'hud' ? link.localFighterId : ctx.follow ?? opts.getFeaturedFighter?.() ?? null; },
    destroy() {
      cancelAnimationFrame(raf); trainingUI?.destroy(); input.destroy(); audio.destroy(); root.remove();
      document.removeEventListener('gesturestart', block); document.removeEventListener('touchmove', block); document.removeEventListener('dblclick', dbl);
      document.documentElement.classList.remove('mr-doc');
    },
  };
}

function ensureFavicon() {
  if (document.querySelector('link[rel="icon"]')) return;
  document.head.append(h('link', { rel: 'icon', type: 'image/svg+xml', href: 'brand/favicon.svg' }));
}
