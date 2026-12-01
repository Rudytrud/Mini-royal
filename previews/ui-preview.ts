// UI preview harness. Everything here is MOCK data for screenshots — never shipped in the game.
// ?screen=menu|lobby|hud|hud-mobile|results|spectate|broadcast|settings|leaderboard|howto|training
//   &online=1 (LIVE pill)  &winner=1 (broadcast winner)  &prep=1  &dead=1  &ai=1  &map=1  &pick=1  &lowhp=1  &outside=1
//   &touch=1 (touch controls)  &firstrun=1 (menu: first-visit offer)  &page=N (howto page, 1-based)
//   training: &step=N (active step index)  &done=1 (completion panel)  &list=1 (step list open)
//             &offscreen=1 (marker off-screen → edge arrow)  &check=MS (complete the active step after MS)
//
// ONE coherent mock match (Match 12). A fixed elimination log drives every screen, so placements, alive counts,
// kills and damage always agree:
//   battle  (20 alive) = first 12 eliminations — you alive with 3 kills
//   dead / spectate    = first 29 eliminations — you go out #4 of 32 with 5 kills, 3 alive
//   results            = all 31 eliminations   — Juniper wins with 7 kills
//   prep               = nobody eliminated, no kills, no feed
import { createUI } from '../src/ui/index';
import { drawMap } from '../src/ui/minimap';
import { mountFighterPreview } from '../src/fighter-preview';
import type { ArenaLink } from '../src/render/contracts';
import type { TrainingLink, TrainingStepState } from '../src/net/training-types';
import type { Vec2 } from '../src/shared/types';
import type { FighterState, GameEvent, MatchSnapshot, FighterInput, LootItem, MatchPhase, CharacterId, Personality, WeaponKind } from '../src/shared/types';
import { CHARACTER_IDS, PERSONALITIES } from '../src/shared/types';
import { BALANCE } from '../src/shared/balance';

const q = new URLSearchParams(location.search);
// ONE identity everywhere: the saved guest profile IS the human fighter of Match 12 (menu, lobby, HUD, feed, boards).
const PLAYER_NAME = 'Captain Kay';
try {
  const k = 'miniroyale.profile.v1';
  const p = JSON.parse(localStorage.getItem(k) || '{}');
  localStorage.setItem(k, JSON.stringify({ ...p, name: PLAYER_NAME, cosmetics: { character: CHARACTER_IDS[0], tint: 0, backpack: 0 } }));
} catch { /* private mode */ }
const screen = (q.get('screen') || 'menu') as string;
// first-run offer only when asked for, so the existing menu shots stay as they were
try { if (q.get('firstrun') === '1') localStorage.removeItem('miniroyale.intro.v1'); else localStorage.setItem('miniroyale.intro.v1', '1'); } catch { /* private mode */ }
const NAMES = ['Viper', 'Mesa', 'Titan', 'Juniper', 'Bolt', 'Nova', 'Quill', 'Rook', 'Ember', 'Moss', 'Kestrel', 'Pike', 'Sable', 'Drift', 'Onyx', 'Fable', 'Vale', 'Brick', 'Cinder', 'Wren', 'Atlas', 'Pebble', 'Rune', 'Scout', 'Tango', 'Hollow', 'Mint', 'Comet', 'Gale', 'Ridge', 'Echo'];
const ME = 0, WINNER = 4; // Juniper

// [victim, killer | null (zone), weapon] in elimination order. Death k gets placement 33 - k.
type Elim = [number, number | null, WeaponKind | 'zone'];
const LOG: Elim[] = [
  [31, 9, 'smg'], [30, null, 'zone'], [29, 4, 'rifle'], [28, 0, 'rifle'], [27, 11, 'shotgun'], [26, 4, 'rifle'],
  [25, 7, 'shotgun'], [24, 0, 'shotgun'], [23, 2, 'smg'], [22, null, 'zone'], [21, 4, 'rifle'], [20, 0, 'rifle'],
  // ---- 20 alive (battle snapshot)
  [19, 7, 'shotgun'], [18, 9, 'smg'], [17, 0, 'rifle'], [16, 2, 'smg'], [15, null, 'zone'], [14, 11, 'shotgun'],
  [13, 4, 'rifle'], [12, 7, 'shotgun'], [11, 3, 'pistol'], [10, 0, 'shotgun'], [9, 7, 'shotgun'], [8, 2, 'smg'],
  [6, 5, 'rifle'], [5, 3, 'smg'], [3, 1, 'shotgun'], [1, 7, 'shotgun'],
  [0, 4, 'rifle'], // you: #4 (Juniper's active weapon on every card is the Epic Assault Rifle)
  [2, 4, 'rifle'], [7, 4, 'rifle'], // Juniper wins
];
const tOf = (k: number) => 24 + k * 8.4; // match time of death k (1-based)

function fighter(id: number): FighterState {
  const human = id === ME; // Captain Kay is the one human in Match 12 on every screen (local player only when withMe)
  const a = (id / 32) * Math.PI * 2, r = 18 + (id % 5) * 9;
  return {
    id, name: human ? PLAYER_NAME : NAMES[(id - 1 + NAMES.length) % NAMES.length], owner: human ? 'human' : 'filler', control: human ? 'manual' : 'ai',
    personality: PERSONALITIES[id % 6] as Personality, cosmetics: { character: CHARACTER_IDS[id % 6] as CharacterId, tint: id % 4, backpack: id % 4 },
    pos: { x: -14 + Math.cos(a) * r, z: -20 + Math.sin(a) * r }, vel: { x: 0, z: 0 }, facing: -0.6, aim: -0.6,
    hp: 100 - ((id * 17) % 45), armor: (id * 11) % 50, alive: true,
    weapons: [{ kind: (['pistol', 'smg', 'shotgun', 'rifle'] as WeaponKind[])[id % 4], rarity: (['common', 'uncommon', 'rare', 'epic', 'legendary'] as const)[(id * 3) % 5], mag: 8 + (id % 9) }, null],
    activeSlot: 0, ammo: { light: 72, shells: 10, medium: 60 }, medkits: 1, shields: 1,
    kills: 0, damageDealt: 0, placement: 0, eliminatedAt: -1, reloadT: 0, fireCooldown: 0, dodgeT: 0, dodgeCooldown: 0, healT: 0, healKind: null,
    spawnProtectT: 0, hitFlashT: 0, anim: 'idle', inBuilding: -1, swapCandidate: null,
  };
}

/** Apply the first n eliminations to a fresh roster. Kills/placements/damage all come from the log. */
function buildMatch(n: number): { fighters: FighterState[]; time: number } {
  const fs = Array.from({ length: 32 }, (_, i) => fighter(i));
  for (let k = 1; k <= n; k++) {
    const [v, killer] = LOG[k - 1];
    fs[v].alive = false; fs[v].placement = 33 - k; fs[v].eliminatedAt = tOf(k); fs[v].hp = 0; fs[v].armor = 0;
    if (killer !== null) fs[killer].kills++;
  }
  const frac = n / LOG.length;
  for (const f of fs) {
    // each kill took a full health bar plus some armor; some fighters also chipped others
    const chip = f.id % 3 === 0 && f.id !== ME ? 0 : Math.round(((f.id * 53) % 140) * frac);
    f.damageDealt = f.kills * 125 + chip;
  }
  fs[WINNER].weapons = [{ kind: 'rifle', rarity: 'epic', mag: 22 }, { kind: 'shotgun', rarity: 'rare', mag: 4 }];
  fs[WINNER].ammo = { light: 0, shells: 12, medium: 84 };
  // the featured fighter's vitals change through the match (cards read them from this snapshot)
  if (fs[WINNER].alive) { if (n >= 29) { fs[WINNER].hp = 58; fs[WINNER].armor = 15; fs[WINNER].weapons[0]!.mag = 9; } else { fs[WINNER].hp = 86; fs[WINNER].armor = 40; } }
  const time = n >= LOG.length ? tOf(n) + 4 : tOf(n) + 6;
  if (n >= LOG.length) fs[WINNER].placement = 1;
  return { fighters: fs, time };
}

class MockLink implements ArenaLink {
  readonly offline = q.get('online') !== '1';
  localFighterId: number | null = null;
  private snap: MatchSnapshot;
  private cbs: ((ev: GameEvent[], s: MatchSnapshot) => void)[] = [];
  private t = 0;
  constructor(phase: MatchPhase, elims: number, withMe: boolean, feedFrom: number) {
    const { fighters, time } = buildMatch(elims);
    let loot: LootItem[] = [];
    if (withMe) {
      this.localFighterId = ME;
      const me = fighters[ME];
      me.pos = { x: -14, z: -22 };
      if (phase === 'prep') {
        me.hp = 100; me.armor = 0; me.medkits = 0; me.shields = 0;
        me.weapons = [{ kind: 'pistol', rarity: 'common', mag: 12 }, null]; me.ammo = { light: 48, shells: 0, medium: 0 };
      } else if (me.alive) {
        me.hp = 72; me.armor = 30; me.medkits = 2; me.shields = 0;
        me.weapons = [{ kind: 'rifle', rarity: 'epic', mag: 24 }, q.get('pick') === '1' ? null : { kind: 'shotgun', rarity: 'rare', mag: 5 }];
        me.ammo = { light: 48, shells: 14, medium: 96 };
        loot = [{ id: 900, kind: 'weapon', pos: { x: -13.2, z: -22.4 }, weapon: { kind: 'smg', rarity: 'legendary', mag: 30 }, amount: 1, fromCrate: true }];
        me.swapCandidate = 900;
      }
    }
    if (phase === 'prep') for (const f of fighters) { f.hp = 100; f.armor = 0; f.kills = 0; f.damageDealt = 0; }
    const over = phase === 'results';
    this.snap = {
      matchNumber: phase === 'lobby' ? 13 : 12, phase, phaseTime: phase === 'lobby' ? 12.4 : phase === 'results' ? 9.2 : phase === 'prep' ? 2.6 : 0,
      time: phase === 'prep' ? 0 : time,
      fighters, loot, openedCrates: [],
      zone: elims > 20
        ? { center: { x: -16, z: -26 }, radius: 22, nextCenter: { x: -15, z: -24 }, nextRadius: 10, stage: 4, shrinking: false, timeToNext: 14, dps: 6 }
        : { center: { x: -10, z: -20 }, radius: 74, nextCenter: { x: -18, z: -28 }, nextRadius: 42, stage: 2, shrinking: false, timeToNext: 21, dps: 2 },
      aliveCount: fighters.filter((f) => f.alive).length, humanCount: phase === 'lobby' ? 0 : 1, winner: over ? WINNER : null,
    };
    setInterval(() => this.step(), 1000 / 20);
    // replay the most recent eliminations so the feed shows real history (none in prep / lobby)
    if (feedFrom < elims) {
      const replay = () => this.emit(LOG.slice(feedFrom, elims).map(([victim, killer, weapon]) => ({ t: 'elim', victim, killer, weapon }) as GameEvent));
      setTimeout(replay, 400);
      setInterval(replay, 5000); // mock only: keep the recent history on screen for long screenshot waits
    }
  }
  emit(ev: GameEvent[]) { for (const c of this.cbs) c(ev, this.snap); }
  private step() {
    this.t += 0.05;
    const s = this.snap;
    if (s.phase === 'lobby' || s.phase === 'results') { s.phaseTime -= 0.05; if (s.phaseTime < 1) s.phaseTime = s.phase === 'lobby' ? 15 : 12; }
    if (s.phase === 'battle') { s.time += 0.05; s.zone.timeToNext -= 0.05; if (s.zone.timeToNext < 0) s.zone.timeToNext = 25; }
    for (const f of s.fighters) {
      if (!f.alive || f.id === this.localFighterId || s.phase !== 'battle') continue;
      const a = this.t * 0.3 + f.id;
      f.vel = { x: Math.cos(a) * 2, z: Math.sin(a) * 2 }; f.pos.x += f.vel.x * 0.05; f.pos.z += f.vel.z * 0.05; f.facing = a;
    }
  }
  latest() { return this.snap; }
  private joined = false;
  join() { if (!this.joined && this.snap.phase === 'lobby') { this.joined = true; this.snap.humanCount++; } }
  leave() { if (this.joined) { this.joined = false; this.snap.humanCount--; } }
  sendInput(i: FighterInput) { const me = this.localFighterId !== null ? this.snap.fighters[this.localFighterId] : null; if (me && me.alive) { me.facing = i.aim; me.pos.x += i.moveX * 0.26; me.pos.z += i.moveZ * 0.26; } }
  setControl(m: 'manual' | 'ai') { const me = this.localFighterId !== null ? this.snap.fighters[this.localFighterId] : null; if (me) me.control = m; }
  onEvents(cb: (ev: GameEvent[], s: MatchSnapshot) => void) { this.cbs.push(cb); }
}

// MOCK training scenario: fixed step list, statuses from the URL. The real one is src/net/training.ts.
const T_STEPS: Omit<TrainingStepState, 'status'>[] = [
  { id: 'move', title: 'Walk to the marker', touch: 'Drag on the left side of the screen to walk to the gold ring.', desktop: 'Use W A S D to walk to the gold ring.' },
  { id: 'pickup_weapon', title: 'Pick up a weapon', touch: 'Walk up to the glowing rifle and tap the Pick up card.', desktop: 'Walk up to the glowing rifle and press E.' },
  { id: 'open_chest', title: 'Open the loot chest', touch: 'Walk up to the chest and tap Open.', desktop: 'Walk up to the chest and press E.' },
  { id: 'collect', title: 'Grab the loot', touch: 'Walk over the ammo, medkit and armor that spilled out.', desktop: 'Walk over the ammo, medkit and armor that spilled out.', progress: '2/3' },
  { id: 'shoot_dummies', title: 'Hit the dummies', touch: 'Face a target dummy and hold the fire button. Eliminate 2 target dummies.', desktop: 'Aim with the mouse and click to shoot both dummies.', progress: '1/2' },
  { id: 'reload', title: 'Reload', touch: 'Tap the Reload button next to Fire.', desktop: 'Press R to reload.' },
  { id: 'dodge', title: 'Dodge', touch: 'Tap the Dodge button to roll.', desktop: 'Press Space to roll.' },
  { id: 'heal', title: 'Heal up', touch: 'Tap the medkit slot and wait for it to finish.', desktop: 'Press Q to use a medkit and wait for it to finish.' },
  { id: 'ai_mode', title: 'Try AI mode', touch: 'Tap the control button (top left) to let the AI fight, then tap again.', desktop: 'Press T to let the AI fight, then press T again.' },
  { id: 'bots', title: 'Beat the practice bots', touch: 'Three easy bots are coming for you. Eliminate all 3! If you go down, you respawn right here.', desktop: 'Three easy bots are coming for you. Eliminate all 3! If you go down, you respawn right here.', progress: '0/3' },
  { id: 'done', title: 'Done', touch: '', desktop: '' },
];
class MockTrainingLink extends MockLink implements TrainingLink {
  readonly training = true as const;
  private st: TrainingStepState[];
  private cur: number;
  private stepCbs: (() => void)[] = [];
  constructor(start: number, private offscreen: boolean) {
    super('battle', 0, true, 0);
    this.cur = start;
    const me = this.latest().fighters[0]; me.swapCandidate = null; this.latest().loot = [];
    this.st = T_STEPS.map((x, i) => ({ ...x, status: i < start ? (i === 2 ? 'skipped' : 'done') : i === start ? 'active' : 'pending' }));
  }
  get finished() { return this.cur >= this.st.length - 1; }
  steps() { return this.st; }
  current() { return this.cur; }
  marker(): Vec2 | null { return this.finished ? null : this.offscreen ? { x: 46, z: -64 } : { x: -6, z: -15 }; }
  onStep(cb: () => void) { this.stepCbs.push(cb); }
  private fire() { for (const c of this.stepCbs) c(); }
  complete(skip = false) {
    if (this.finished) return;
    this.st[this.cur].status = skip ? 'skipped' : 'done';
    this.cur++;
    this.st[this.cur].status = this.st[this.cur].id === 'done' ? 'done' : 'active';
    this.fire();
  }
  skipStep() { this.complete(true); }
  restart() { this.cur = 0; this.st.forEach((x, i) => { x.status = i === 0 ? 'active' : 'pending'; }); this.fire(); }
}

// static diorama-ish background from the shared map (NOT the 3D world)
// Flat canvas with a 2D scanline perspective (no CSS 3D transforms — those break headless compositing).
const world = document.getElementById('world') as HTMLCanvasElement;
function paintWorld() {
  const W = (world.width = innerWidth), H = (world.height = innerHeight);
  const src = document.createElement('canvas'); src.width = src.height = 1400;
  drawMap(src, { center: { x: -14, z: -44 }, span: 230, zone: null, labels: 'none' });
  const g = world.getContext('2d')!;
  const hz = Math.round(H * 0.2);
  const sky = g.createLinearGradient(0, 0, 0, hz); sky.addColorStop(0, '#6fa8d6'); sky.addColorStop(1, '#cfe6f2');
  g.fillStyle = sky; g.fillRect(0, 0, W, hz);
  for (let y = hz; y < H; y++) {
    const t = (y - hz) / (H - hz);
    const v = 1 - (1 / (t + 0.25) - 1 / 1.25) / (1 / 0.25 - 1 / 1.25);
    const w = Math.min(1400, 1400 * 0.42 * (1.25 / (t + 0.25)) * 0.55);
    g.drawImage(src, 700 - w / 2, v * 1399, w, 1, 0, y, W, 1.5);
  }
  const haze = g.createLinearGradient(0, hz, 0, hz + H * 0.25); haze.addColorStop(0, 'rgba(207,230,242,.85)'); haze.addColorStop(1, 'rgba(207,230,242,0)');
  g.fillStyle = haze; g.fillRect(0, hz, W, H * 0.25);
}
paintWorld();

// ---- pick the moment of the match each screen shows
const dead = q.get('dead') === '1';
const prep = q.get('prep') === '1';
const isHud = screen === 'hud' || screen === 'hud-mobile';
const phase: MatchPhase = screen === 'lobby' ? 'lobby' : screen === 'results' || (screen === 'broadcast' && q.get('winner') === '1') ? 'results' : prep ? 'prep' : 'battle';
let elims = 12, feedFrom = 8;
if (phase === 'lobby' || phase === 'prep') { elims = 0; feedFrom = 0; }
else if (phase === 'results') { elims = LOG.length; feedFrom = LOG.length - 3; }
else if (screen === 'spectate' || ((isHud || screen === 'leaderboard') && dead)) { elims = 29; feedFrom = isHud ? 28 : 26; }
const withMe = isHud || screen === 'results' || screen === 'spectate' || screen === 'leaderboard';
const isTraining = screen === 'training';
const link = isTraining
  ? new MockTrainingLink(q.get('done') === '1' ? T_STEPS.length - 1 : +(q.get('step') ?? 4), q.get('offscreen') === '1')
  : new MockLink(phase, elims, withMe, feedFrom);
const mode = screen === 'broadcast' ? 'broadcast' : isTraining ? 'training' : 'game';
const ui = createUI({
  root: document.getElementById('ui')!, link,
  screenToGround: (px, py) => ({ x: -14 + (px - innerWidth / 2) / 14, z: -22 + (py - innerHeight / 2) / 10 }),
  mountFighterPreview, // the real rotating 3D fighter (src/fighter-preview.ts), same hook the game wires
  onQualityChange: (qq) => console.log('quality', qq),
  getFeaturedFighter: () => (screen === 'broadcast' || screen === 'spectate' ? WINNER : null),
  inputMode: screen === 'hud-mobile' || q.get('touch') === '1' ? 'touch' : 'desktop',
  mode,
  onStartTraining: () => location.assign('?screen=training&step=0' + (q.get('touch') === '1' ? '&touch=1' : '')),
  onExitTraining: (next) => { console.log('exit training →', next ?? 'menu'); location.assign(next === 'play' ? '?screen=lobby' : '?screen=menu'); },
  // inverse of screenToGround above (mock camera)
  worldToScreen: (v) => {
    const x = innerWidth / 2 + (v.x + 14) * 14, y = innerHeight / 2 + (v.z + 22) * 10;
    return { x, y, visible: x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight };
  },
});
if (screen === 'settings') { ui.show('menu'); ui.toggleSettings(true); }
else if (screen === 'hud-mobile') ui.show('hud');
else if (screen === 'howto') { ui.show('howto'); for (let n = 1; n < +(q.get('page') ?? 1); n++) window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight' })); }
else if (isTraining) {
  if (q.get('list') === '1') setTimeout(() => (document.querySelector('.mr-tr-listbtn') as HTMLElement | null)?.click(), 300);
  if (q.get('check')) setTimeout(() => (link as MockTrainingLink).complete(), +q.get('check')!);
}
else if (screen !== 'broadcast') ui.show(screen as 'menu');
(window as unknown as { __ui: unknown; __link: unknown }).__ui = ui; (window as unknown as { __link: unknown }).__link = link;
void BALANCE;
{
  const s = link.latest(); const me = link.localFighterId !== null ? s.fighters[link.localFighterId] : null;
  if (me && q.get('ai') === '1') me.control = 'ai';
  if (me && q.get('outside') === '1') me.pos = { x: s.zone.center.x + s.zone.radius + 6, z: s.zone.center.z };
  if (me && q.get('lowhp') === '1') { me.hp = 22; me.armor = 0; me.weapons[0]!.mag = 0; me.reloadT = 1.1; }
  if (q.get('map') === '1') setTimeout(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Tab' })), 500);
}
