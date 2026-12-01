import { Rng } from '../shared/rng';
import { SIM } from './config';

// Server-owned filler AI get clearly bot-style names ("Bot ..."), never fake human handles.
const WORDS = [
  'Acorn', 'Anvil', 'Basalt', 'Beacon', 'Biscuit', 'Bolt', 'Bramble', 'Brick', 'Button', 'Cinder', 'Clover', 'Cobble',
  'Comet', 'Copper', 'Cricket', 'Dynamo', 'Ember', 'Fennel', 'Flint', 'Gadget', 'Gizmo', 'Granite', 'Gravel', 'Hazel',
  'Juniper', 'Kettle', 'Lantern', 'Maple', 'Marble', 'Mortar', 'Nugget', 'Nutmeg', 'Oxide', 'Pebble', 'Pepper', 'Pickle',
  'Piston', 'Pixel', 'Pretzel', 'Quartz', 'Radish', 'Rivet', 'Rocket', 'Rusty', 'Sprocket', 'Sputnik', 'Thistle', 'Tinker',
  'Toggle', 'Turnip', 'Walnut', 'Widget', 'Willow', 'Zinc', 'Sparkplug', 'Gearbox', 'Waffle', 'Dumpling', 'Socket', 'Ratchet',
];

export function botNames(rng: Rng, n: number): string[] {
  const pool = rng.shuffle(WORDS.slice());
  const out: string[] = [];
  for (let i = 0; i < n; i++) out.push(i < pool.length ? `Bot ${pool[i]}` : `Bot ${pool[i % pool.length]}-${Math.floor(i / pool.length) + 1}`);
  return out;
}

/** Strip markup/control characters, collapse whitespace, cap length, forbid impersonating bots. */
export function sanitizeName(raw: unknown): string {
  let s = typeof raw === 'string' ? raw : '';
  s = s.normalize('NFKC').replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, '');
  s = s.replace(/<[^>]*>/g, ' ').replace(/[<>&"'`\\/{}[\]]/g, '').replace(/\s+/g, ' ').trim();
  if (/^bot\b/i.test(s)) s = s.replace(/^bot\b\s*/i, '').trim();
  s = Array.from(s).slice(0, SIM.nameMax).join('').trim();
  return s.length >= 2 ? s : 'Player';
}
