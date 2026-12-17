// Centralized game balance. ALL combat/match tuning lives here — never hardcode elsewhere.
import type { AmmoKind, Rarity, WeaponKind, Personality } from './types';

export interface WeaponDef {
  kind: WeaponKind;
  label: string;
  ammo: AmmoKind;
  damage: number; // per pellet
  pellets: number;
  fireInterval: number; // seconds between shots
  magSize: number;
  reload: number; // seconds
  range: number; // meters, damage falls to 0 past this
  falloffStart: number; // meters, full damage until here
  spread: number; // radians (half-angle) base inaccuracy
  moveSpreadMul: number; // spread multiplier while moving
  automatic: boolean;
}

export const BALANCE = {
  tickRate: 20,
  fighters: 32,
  drop: {
    altitude: 70, shipSpeed: 24, coastMargin: 2, maxOffset: 28,
    freefallSpeed: 27, chuteSpeed: 6, steerSpeed: 10, glideSpeed: 14,
    autoPull: 18, aiPullMax: 34, targetRange: 54,
  },
  apocalypse: {
    survivors: 8, hordeSpeedMul: 1.35, hordeHp: 45, biteDamage: 16, biteRange: 1.55,
    biteInterval: 0.8, infectDelay: 3, durationSeconds: 240, firstWait: 5, blizzardSpeedMul: 0.68,
  },
  fighter: {
    maxHp: 100,
    maxArmor: 50,
    radius: 0.45,
    speed: 5.2, // m/s, identical for every character and cosmetic
    aimMoveSpeedMul: 0.82, // while firing
    dodgeSpeed: 11,
    dodgeDuration: 0.28,
    dodgeCooldown: 2.2,
    spawnProtect: 3, // seconds; cancelled the moment the fighter fires
    pickupRadius: 1.6,
    autoPickupRadius: 1.2, // ammo/meds/shields are collected automatically
  },
  inventory: { weaponSlots: 2, maxMedkits: 3, maxShields: 3, maxAmmo: { light: 180, shells: 30, medium: 150 } as Record<AmmoKind, number> },
  heal: { medkitHp: 50, medkitTime: 3.0, shieldArmor: 25, shieldTime: 2.0, movingAllowed: true, moveMul: 0.5 },
  weapons: {
    pistol:  { kind: 'pistol',  label: 'Pistol',  ammo: 'light',  damage: 18, pellets: 1, fireInterval: 0.28, magSize: 12, reload: 1.2, range: 32, falloffStart: 16, spread: 0.035, moveSpreadMul: 1.6, automatic: false },
    smg:     { kind: 'smg',     label: 'SMG',     ammo: 'light',  damage: 11, pellets: 1, fireInterval: 0.085, magSize: 30, reload: 1.9, range: 26, falloffStart: 10, spread: 0.07, moveSpreadMul: 1.3, automatic: true },
    shotgun: { kind: 'shotgun', label: 'Shotgun', ammo: 'shells', damage: 9,  pellets: 8, fireInterval: 0.9,  magSize: 5,  reload: 2.6, range: 14, falloffStart: 5,  spread: 0.14, moveSpreadMul: 1.15, automatic: false },
    rifle:   { kind: 'rifle',   label: 'Assault Rifle', ammo: 'medium', damage: 19, pellets: 1, fireInterval: 0.14, magSize: 30, reload: 2.2, range: 48, falloffStart: 26, spread: 0.03, moveSpreadMul: 2.0, automatic: true },
  } as Record<WeaponKind, WeaponDef>,
  /** Rarity gives modest improvements only. */
  rarity: {
    common:    { damageMul: 1.0,  reloadMul: 1.0,  spreadMul: 1.0,  color: '#9ca3af' },
    uncommon:  { damageMul: 1.05, reloadMul: 0.96, spreadMul: 0.96, color: '#22c55e' },
    rare:      { damageMul: 1.1,  reloadMul: 0.92, spreadMul: 0.92, color: '#3b82f6' },
    epic:      { damageMul: 1.15, reloadMul: 0.88, spreadMul: 0.88, color: '#a855f7' },
    legendary: { damageMul: 1.2,  reloadMul: 0.85, spreadMul: 0.85, color: '#f5b301' },
  } as Record<Rarity, { damageMul: number; reloadMul: number; spreadMul: number; color: string }>,
  loot: {
    floorRarityWeights: { common: 46, uncommon: 30, rare: 16, epic: 6, legendary: 2 } as Record<Rarity, number>,
    crateRarityWeights: { common: 10, uncommon: 30, rare: 32, epic: 20, legendary: 8 } as Record<Rarity, number>,
    weaponWeights: { pistol: 22, smg: 28, shotgun: 24, rifle: 26 } as Record<WeaponKind, number>,
    ammoPickup: { light: 36, shells: 8, medium: 30 } as Record<AmmoKind, number>,
    armorPickup: 25,
    spotFillChance: 0.75,
    startWeapon: { kind: 'pistol', rarity: 'common' } as { kind: WeaponKind; rarity: Rarity },
    startAmmo: { light: 36, shells: 0, medium: 0 } as Record<AmmoKind, number>,
  },
  match: {
    lobby: 15, prep: 3, results: 12,
    hardLimit: 330, // deterministic end: at limit, highest (hp+armor), then kills, then damage, then lowest id wins
  },
  /** Zone schedule: wait then shrink, per stage. radius in meters. */
  zone: {
    initialRadius: 190,
    stages: [
      { wait: 50, shrink: 30, radius: 120, dps: 1 },
      { wait: 35, shrink: 25, radius: 75, dps: 2 },
      { wait: 30, shrink: 20, radius: 42, dps: 4 },
      { wait: 25, shrink: 18, radius: 20, dps: 7 },
      { wait: 20, shrink: 15, radius: 6, dps: 11 },
      { wait: 12, shrink: 10, radius: 0, dps: 16 },
    ],
  },
  ai: {
    reactionMin: 0.22, reactionMax: 0.55, // seconds before engaging a newly seen enemy
    aimErrorBase: 0.09, // radians, applied on top of weapon spread
    aimTrackLag: 0.18, // seconds of smoothing on target tracking
    viewRange: 38, // meters; LOS required (same rules a human sees on screen)
    hearRange: 22, // gunshots within this range reveal shooter direction
    thinkInterval: 0.25,
  },
  /** Utility weights per personality (multipliers on base scores). No stat bonuses. */
  personalities: {
    aggressive:  { fight: 1.6, loot: 0.8, heal: 0.7, retreat: 0.5, zone: 0.9, cover: 0.7, chase: 1.5 },
    tactical:    { fight: 1.1, loot: 1.0, heal: 1.1, retreat: 1.0, zone: 1.1, cover: 1.7, chase: 0.8 },
    survivor:    { fight: 0.6, loot: 1.0, heal: 1.5, retreat: 1.6, zone: 1.5, cover: 1.3, chase: 0.4 },
    opportunist: { fight: 1.0, loot: 1.0, heal: 1.0, retreat: 1.1, zone: 1.0, cover: 1.0, chase: 1.3, weakBias: 2.0 },
    scavenger:   { fight: 0.8, loot: 1.8, heal: 1.1, retreat: 1.1, zone: 1.0, cover: 1.0, chase: 0.6 },
    balanced:    { fight: 1.0, loot: 1.0, heal: 1.0, retreat: 1.0, zone: 1.0, cover: 1.0, chase: 1.0 },
  } as Record<Personality, Record<string, number>>,
};
