// Persisted local settings + guest profile (localStorage). Not a server profile.
import type { Quality } from '../render/contracts';
import type { Cosmetics, ControlMode, Personality } from '../shared/types';
import { CHARACTER_IDS, PERSONALITIES } from '../shared/types';

export type Action = 'up' | 'down' | 'left' | 'right' | 'fire' | 'reload' | 'dodge' | 'interact' | 'slot1' | 'slot2' | 'heal' | 'shield' | 'map' | 'menu' | 'toggleAI';
export const ACTION_LABEL: Record<Action, string> = {
  up: 'Move up', down: 'Move down', left: 'Move left', right: 'Move right', fire: 'Fire',
  reload: 'Reload', dodge: 'Dodge', interact: 'Pick up / interact', slot1: 'Weapon slot 1', slot2: 'Weapon slot 2',
  heal: 'Use medkit', shield: 'Use shield', map: 'Island map', menu: 'Settings', toggleAI: 'Toggle AI control',
};
export const DEFAULT_BINDINGS: Record<Action, string> = {
  up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', fire: 'Mouse0', reload: 'KeyR', dodge: 'Space',
  interact: 'KeyE', slot1: 'Digit1', slot2: 'Digit2', heal: 'KeyQ', shield: 'KeyF', map: 'Tab', menu: 'Escape', toggleAI: 'KeyT',
};
export function keyLabel(code: string): string {
  if (code === 'Mouse0') return 'Left click';
  if (code === 'Mouse2') return 'Right click';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'Escape') return 'Esc';
  if (code.startsWith('Arrow')) return code.slice(5) + ' arrow';
  return code.replace(/(Left|Right)$/, ' $1');
}

export interface Settings {
  quality: Quality;
  master: number; music: number; sfx: number; ui: number; // 0..1
  aimAssist: number; // 0..1
  touchSensitivity: number; // 0.5..1.5
  bindings: Record<Action, string>;
}
export interface Profile {
  name: string;
  cosmetics: Cosmetics;
  personality: Personality;
  control: ControlMode;
  autoRequeue: boolean;
}

const SKEY = 'miniroyale.settings.v1', PKEY = 'miniroyale.profile.v1';
function load<T>(k: string): Partial<T> { try { return JSON.parse(localStorage.getItem(k) || '{}'); } catch { return {}; } }
function save(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } }

export function defaultSettings(): Settings {
  return { quality: 'medium', master: 0.8, music: 0.45, sfx: 0.8, ui: 0.6, aimAssist: 0.5, touchSensitivity: 1, bindings: { ...DEFAULT_BINDINGS } };
}
export function loadSettings(): Settings {
  const d = defaultSettings(), s = load<Settings>(SKEY);
  return { ...d, ...s, bindings: { ...d.bindings, ...(s.bindings || {}) } };
}
export const saveSettings = (s: Settings) => save(SKEY, s);

/** Display-name sanitizer: letters, digits, space, _ - . only; 2..16 chars; collapses whitespace. */
export function sanitizeName(raw: string): string {
  const v = raw.normalize('NFKC').replace(/[^A-Za-z0-9 _.-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16).trim();
  return v.length >= 2 ? v : '';
}
export function guestName(): string { return 'Guest' + Math.floor(1000 + Math.random() * 9000); }

export function loadProfile(): Profile {
  const p = load<Profile>(PKEY);
  const c = p.cosmetics;
  return {
    name: sanitizeName(p.name || '') || guestName(),
    cosmetics: {
      character: c && CHARACTER_IDS.includes(c.character) ? c.character : 'ranger',
      tint: c && Number.isInteger(c.tint) ? Math.max(0, Math.min(3, c.tint)) : 0,
      backpack: c && Number.isInteger(c.backpack) ? Math.max(0, Math.min(3, c.backpack)) : 1,
    },
    personality: p.personality && PERSONALITIES.includes(p.personality) ? p.personality : 'balanced',
    control: p.control === 'ai' ? 'ai' : 'manual',
    autoRequeue: p.autoRequeue !== false,
  };
}
export const saveProfile = (p: Profile) => save(PKEY, p);

// First-launch offer ("New here?") — shown on the very first visit only; any choice sets the flag for good.
const IKEY = 'miniroyale.intro.v1';
export function isFirstRun(): boolean { try { return !localStorage.getItem(IKEY); } catch { return false; } }
export function markIntroSeen() { try { localStorage.setItem(IKEY, '1'); } catch { /* private mode */ } }
