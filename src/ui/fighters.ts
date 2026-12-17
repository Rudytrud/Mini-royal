import { winter, onMapChange } from '../shared/theme';
// Fighter + personality presentation data used by the UI (names, one-liners, colours).
import type { CharacterId, Personality } from '../shared/types';

export interface FighterMeta { id: CharacterId; name: string; line: string; color: string; accent: string }
const classic: FighterMeta[] = [
  { id: 'ranger', name: 'Ranger', line: 'Tactical adventurer. Olive kit, steady hands.', color: '#6B7F3A', accent: '#A3B86C' },
  { id: 'rogue', name: 'Rogue', line: 'Streetwear fighter with purple flair.', color: '#6D28D9', accent: '#A855F7' },
  { id: 'cluck', name: 'Cluck', line: 'A chicken costume with tactical pockets.', color: '#E0A800', accent: '#FFD54F' },
  { id: 'phantom', name: 'Phantom', line: 'Armored mercenary in black and orange.', color: '#C2410C', accent: '#FB923C' },
  { id: 'boss', name: 'Boss', line: 'Sharp suit, dark shades, red tie.', color: '#334155', accent: '#EF4444' },
  { id: 'hopper', name: 'Hopper', line: 'Frog hoodie, fresh sneakers, big grin.', color: '#15803D', accent: '#4ADE80' },
];
const festive = classic.map(f => ({ ...f }));
{
  const outfits = {
    ranger: ['Winter Scout Elf', '#29b77b'], rogue: ['Gingerbread Outlaw', '#e99552'],
    cluck: ['Festive Cluck', '#ffd553'], phantom: ['Midnight Frost', '#56eaff'],
    boss: ['Santa Commander', '#ff4855'], hopper: ['Reindeer Courier', '#ffb055'],
  };
  for (const fighter of festive) {
    const [outfit, accent] = outfits[fighter.id];
    fighter.name += ' · ' + outfit;
    fighter.accent = accent;
    fighter.line = '';
  }
}
export const fighterMeta = (id: CharacterId) => FIGHTERS.find((f) => f.id === id) ?? FIGHTERS[0];

/** Outfit tint variants (index = Cosmetics.tint). Swatches are UI hints; the renderer owns the actual materials. */
const holidayTints = [
  { name: 'Christmas', swatch: 'conic-gradient(#cb1735 0 33%, #ffce56 0 66%, #14744a 0)' },
  { name: 'Candy Cane', swatch: 'repeating-linear-gradient(45deg,#e82b40 0 5px,#fff 5px 10px)' },
  { name: 'Evergreen', swatch: '#14744a' },
  { name: 'Snowfall', swatch: '#c7e5ff' },
];
const originalTints = [
  { name: 'Original', swatch: 'conic-gradient(#FFC107 0 25%, #1E3A8A 0 50%, #10B981 0 75%, #EF4444 0)' },
  { name: 'Midnight', swatch: '#1E293B' },
  { name: 'Desert', swatch: '#C8A26B' },
  { name: 'Arctic', swatch: '#E2E8F0' },
];
export let FIGHTERS = winter ? festive : classic;
export let TINTS = winter ? holidayTints : originalTints;
onMapChange(() => {
  FIGHTERS = winter ? festive : classic;
  TINTS = winter ? holidayTints : originalTints;
});
/** Backpack variants (index = Cosmetics.backpack, 0 = none). */
export const BACKPACKS = ['None', 'Scout pack', 'Supply pack', 'Crown pack'];

export const PERSONA: Record<Personality, { name: string; line: string; icon: 'flame' | 'shield' | 'heart' | 'scope' | 'pack' | 'scale' }> = {
  aggressive: { name: 'Aggressive', line: 'Hunts for fights and pushes opponents.' , icon: 'flame' },
  tactical: { name: 'Tactical', line: 'Holds cover and picks favorable angles.' , icon: 'shield' },
  survivor: { name: 'Survivor', line: 'Avoids risk and stays ahead of the zone.' , icon: 'heart' },
  opportunist: { name: 'Opportunist', line: 'Strikes weakened fighters nearby.' , icon: 'scope' },
  scavenger: { name: 'Scavenger', line: 'Loots first: weapons, armor, supplies.' , icon: 'pack' },
  balanced: { name: 'Balanced', line: 'Adapts between looting, fighting and surviving.' , icon: 'scale' },
};
