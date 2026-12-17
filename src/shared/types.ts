// Shared, render-agnostic data contracts. NO three.js / DOM imports in src/shared or src/sim.
// The simulation is authoritative and runs on the XZ plane (y = up, north = -z).
// It is written so it can later be moved unchanged into a Node authoritative server.

export type GameMode = 'solo' | 'squads' | 'apocalypse';
/** The arena reserves this variant outside the normal join configuration range (0..7). */
export const HORDE_TINT = 8;

export interface Vec2 { x: number; z: number }

export type CharacterId = 'ranger' | 'rogue' | 'cluck' | 'phantom' | 'boss' | 'hopper';
export const CHARACTER_IDS: CharacterId[] = ['ranger', 'rogue', 'cluck', 'phantom', 'boss', 'hopper'];

export type Personality = 'aggressive' | 'tactical' | 'survivor' | 'opportunist' | 'scavenger' | 'balanced';
export const PERSONALITIES: Personality[] = ['aggressive', 'tactical', 'survivor', 'opportunist', 'scavenger', 'balanced'];

export type ControlMode = 'manual' | 'ai';
/** 'human' = a connected player's fighter; 'filler' = server-owned bot. Never count filler as a player. */
export type OwnerKind = 'human' | 'filler';

export type WeaponKind = 'pistol' | 'smg' | 'shotgun' | 'rifle';
export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
export const RARITIES: Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
export type AmmoKind = 'light' | 'shells' | 'medium';

export interface WeaponInstance {
  kind: WeaponKind;
  rarity: Rarity;
  mag: number; // rounds currently loaded
}

export type LootKind = 'weapon' | 'ammo' | 'armor' | 'medkit' | 'shield';
export interface LootItem {
  id: number;
  kind: LootKind;
  pos: Vec2;
  weapon?: WeaponInstance;
  ammoKind?: AmmoKind;
  amount: number; // ammo count / armor points / item count
  fromCrate: boolean;
}

export type FighterAnim =
  | 'idle' | 'run' | 'strafe_l' | 'strafe_r' | 'back' | 'aim' | 'shoot' | 'reload'
  | 'dodge' | 'pickup' | 'heal' | 'hit' | 'dead' | 'victory';

export interface Cosmetics {
  character: CharacterId;
  tint: number; // index into outfit color variants (0 = default)
  backpack: number; // 0 = none
}

export type DropState = 'ship' | 'freefall' | 'chute' | 'landed';
export interface Flight {
  start: Vec2;
  end: Vec2;
  pos: Vec2;
  elapsed: number;
  duration: number;
}

export interface FighterState {
  drop: DropState;
  y: number; // world elevation
  vy: number; // m/s, negative when descending
  teamId: number;
  faction: 'survivor' | 'horde' | null;
  role: 'fighter' | 'horde';
  id: number;
  name: string;
  owner: OwnerKind;
  control: ControlMode;
  personality: Personality;
  cosmetics: Cosmetics;
  pos: Vec2;
  vel: Vec2;
  facing: number; // radians, 0 = +x, PI/2 = +z (atan2(z,x))
  aim: number; // radians, same convention
  hp: number;
  armor: number;
  alive: boolean;
  weapons: (WeaponInstance | null)[]; // length = BALANCE.inventory.weaponSlots
  activeSlot: number;
  ammo: Record<AmmoKind, number>;
  medkits: number;
  shields: number;
  kills: number;
  damageDealt: number;
  placement: number; // 0 until eliminated / match end
  eliminatedAt: number; // match time (s) or -1
  // transient action timers (seconds remaining)
  reloadT: number;
  fireCooldown: number;
  dodgeT: number;
  dodgeCooldown: number;
  healT: number;
  healKind: 'medkit' | 'shield' | null;
  spawnProtectT: number;
  hitFlashT: number;
  anim: FighterAnim;
  inBuilding: number; // building index or -1 (render uses this for roof fading)
  /** loot id of the weapon `interact` would take right now, or null (UI asks to confirm a swap when slots are full) */
  swapCandidate?: number | null;
}

/** One tick of input from a controller (human device or AI brain). Same shape for both. */
export interface FighterInput {
  jump: boolean;
  seq: number;
  moveX: number; // -1..1 world-space
  moveZ: number;
  aim: number; // radians world-space
  fire: boolean;
  reload: boolean;
  dodge: boolean;
  interact: boolean; // pick up / swap weapon
  heal: boolean; // use medkit
  shield: boolean; // use shield item
  switchSlot: number; // -1 none, else slot index
}

export type MatchPhase = 'lobby' | 'prep' | 'deploy' | 'battle' | 'final' | 'complete' | 'results';

export interface ZoneState {
  center: Vec2;
  radius: number;
  nextCenter: Vec2;
  nextRadius: number;
  stage: number; // index into BALANCE.zone.stages
  shrinking: boolean;
  timeToNext: number; // seconds until next wait/shrink transition
  dps: number;
}

export type GameEvent =
  | { t: 'shot'; shooter: number; from: Vec2; to: Vec2; weapon: WeaponKind; hit: number | null }
  | { t: 'damage'; target: number; source: number; armorDmg: number; hpDmg: number; at: Vec2 }
  | { t: 'elim'; victim: number; killer: number | null; weapon: WeaponKind | 'zone' | 'bite' }
  | { t: 'pickup'; fighter: number; loot: LootItem }
  | { t: 'reload'; fighter: number }
  | { t: 'empty'; fighter: number }
  | { t: 'heal'; fighter: number; kind: 'medkit' | 'shield' }
  | { t: 'dodge'; fighter: number }
  | { t: 'crate'; crateId: number }
  | { t: 'zone'; stage: number; shrinking: boolean }
  | { t: 'phase'; phase: MatchPhase }
  | { t: 'winner'; fighter: number };

export interface MatchSnapshot {
  map: import('./theme').MapId;
  flight: Flight | null;
  mode: GameMode;
  winnerTeam: number | null;
  matchNumber: number;
  phase: MatchPhase;
  phaseTime: number; // seconds remaining in current phase (lobby/prep/deploy/results), else 0
  time: number; // seconds since battle start
  fighters: FighterState[];
  loot: LootItem[];
  openedCrates: number[]; // crate ids from MAP.crates
  zone: ZoneState;
  aliveCount: number;
  humanCount: number; // genuine connected humans only
  winner: number | null;
}

export interface MatchResult {
  teamId: number;
  fighterId: number;
  name: string;
  character: CharacterId;
  owner: OwnerKind;
  control: ControlMode;
  placement: number;
  kills: number;
  survived: number; // seconds
  damage: number;
}
