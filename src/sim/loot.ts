// Seeded, region-balanced loot generation.
import { BALANCE } from '../shared/balance';
import { MAP } from '../shared/map';
import { Rng } from '../shared/rng';
import type { AmmoKind, LootItem, LootKind, Rarity, Vec2, WeaponKind } from '../shared/types';
import { SIM } from './config';
import { getNav } from './nav';

export class LootFactory {
  private nextId = 1;
  constructor(private rng: Rng) {}
  id() { return this.nextId++; }
  weapon(pos: Vec2, rarity: Rarity, kind?: WeaponKind, fromCrate = false): LootItem {
    const k = kind ?? this.rng.weighted(BALANCE.loot.weaponWeights);
    return { id: this.id(), kind: 'weapon', pos, weapon: { kind: k, rarity, mag: BALANCE.weapons[k].magSize }, amount: 1, fromCrate };
  }
  ammo(pos: Vec2, ak: AmmoKind, fromCrate = false, mul = 1): LootItem {
    return { id: this.id(), kind: 'ammo', pos, ammoKind: ak, amount: Math.round(BALANCE.loot.ammoPickup[ak] * mul), fromCrate };
  }
  simple(pos: Vec2, kind: 'armor' | 'medkit' | 'shield', fromCrate = false): LootItem {
    return { id: this.id(), kind, pos, amount: kind === 'armor' ? BALANCE.loot.armorPickup : 1, fromCrate };
  }
  /** position offset around p on walkable ground */
  scatter(p: Vec2, i: number, n: number, r = 0.9): Vec2 {
    const a = (i / Math.max(1, n)) * Math.PI * 2 + this.rng.range(-0.3, 0.3);
    const q = { x: p.x + Math.cos(a) * r, z: p.z + Math.sin(a) * r };
    const nav = getNav();
    if (nav.walkableAt(q.x, q.z)) return q;
    return { x: p.x, z: p.z };
  }
}

/** Generate the floor loot for one match. Every region is guaranteed some weapons. */
export function generateFloorLoot(rng: Rng, fac: LootFactory): LootItem[] {
  const items: LootItem[] = [];
  const byRegion = new Map<string, number[]>();
  const kinds: (LootKind | null)[] = [];
  MAP.lootSpots.forEach((s, i) => {
    const k = rng.next() < BALANCE.loot.spotFillChance ? (rng.weighted(SIM.floorKindWeights) as LootKind) : null;
    kinds.push(k);
    if (!byRegion.has(s.region)) byRegion.set(s.region, []);
    byRegion.get(s.region)!.push(i);
  });
  // balance: each region needs >= 40% of its spots as weapons (min 1) and at most one legendary
  for (const [, idx] of byRegion) {
    const need = Math.max(1, Math.round(idx.length * 0.4));
    let have = idx.filter((i) => kinds[i] === 'weapon').length;
    const order = rng.shuffle(idx.slice());
    for (const i of order) { if (have >= need) break; if (kinds[i] !== 'weapon') { kinds[i] = 'weapon'; have++; } }
  }
  const legendaryInRegion = new Set<string>();
  MAP.lootSpots.forEach((s, i) => {
    const k = kinds[i]; if (!k) return;
    const p = { x: s.pos.x, z: s.pos.z };
    if (k === 'weapon') {
      let rar = rng.weighted(BALANCE.loot.floorRarityWeights);
      if (rar === 'legendary') { if (legendaryInRegion.has(s.region)) rar = 'epic'; else legendaryInRegion.add(s.region); }
      const w = fac.weapon(p, rar);
      items.push(w);
      items.push(fac.ammo(fac.scatter(p, 0, 1, 0.8), BALANCE.weapons[w.weapon!.kind].ammo));
    } else if (k === 'ammo') {
      items.push(fac.ammo(p, rng.weighted(BALANCE.loot.ammoPickup as Record<AmmoKind, number>)));
    } else items.push(fac.simple(p, k as 'armor' | 'medkit' | 'shield'));
  });
  return items;
}

/** Items spilled when a crate is opened (higher rarity table). */
export function crateLoot(rng: Rng, fac: LootFactory, pos: Vec2): LootItem[] {
  const out: LootItem[] = [];
  const n = 2 + SIM.crateExtras;
  const w = fac.weapon(fac.scatter(pos, 0, n, 1.1), rng.weighted(BALANCE.loot.crateRarityWeights), undefined, true);
  out.push(w);
  out.push(fac.ammo(fac.scatter(pos, 1, n, 1.1), BALANCE.weapons[w.weapon!.kind].ammo, true, 1.5));
  const extras: ('armor' | 'medkit' | 'shield')[] = ['armor', 'medkit', 'shield'];
  for (let i = 0; i < SIM.crateExtras; i++) out.push(fac.simple(fac.scatter(pos, 2 + i, n, 1.1), rng.pick(extras), true));
  return out;
}
