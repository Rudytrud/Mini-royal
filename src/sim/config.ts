// Simulation-internal parameters that are not (yet) in src/shared/balance.ts.
// These are server/AI plumbing knobs, not combat stats. Candidates to move into BALANCE
// are listed in the simulation agent's report under "Requests".
export const SIM = {
  /** seconds the 'complete' phase lasts (winner celebration) before 'results' */
  completeTime: 3,
  /** manual fighter that sends no input for this long is taken over by AI */
  disconnectTimeout: 5,
  /** minimum seconds between control-mode switches per fighter */
  controlSwitchCooldown: 1.0,
  /** delay after switching weapon slots before the new weapon can fire */
  swapDelay: 0.25,
  /** minimum seconds between interact actions */
  interactCooldown: 0.3,
  /** max name length after sanitizing */
  nameMax: 16,
  /** loot category weights for floor spots */
  floorKindWeights: { weapon: 38, ammo: 30, armor: 11, medkit: 11, shield: 10 },
  /** items spilled by an opened crate (weapon + ammo + this many extra) */
  crateExtras: 2,
  /** crate interact radius (crate is a ~1.2 m box) */
  crateRadius: 2.0,
  /** damage multiplier at max range (linear falloff from falloffStart) */
  falloffMin: 0.45,
  /** zone damage ignores armor (classic BR rule) */
  zoneIgnoresArmor: true,
};
