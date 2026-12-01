// Original flat bust silhouettes for fighter cards (UI-only stand-ins; the 3D preview is the real model).
import type { CharacterId } from '../shared/types';

const INK = '#0B1222';
const skin = '#E8B58C';
const shoulders = (c: string) => `<path d="M8 64c1-12 9-18 24-18s23 6 24 18Z" fill="${c}" stroke="${INK}" stroke-width="2"/>`;
const head = (c = skin) => `<ellipse cx="32" cy="30" rx="11" ry="12.5" fill="${c}" stroke="${INK}" stroke-width="2"/>`;

const P: Record<CharacterId, string> = {
  ranger: shoulders('#5E6E36') + `<path d="M20 48l12 8 12-8-4-4H24Z" fill="#7D8F45" stroke="${INK}" stroke-width="2"/>` + head() +
    `<path d="M20 27c-1-9 6-15 13-14 7 0 12 5 11 13-2-4-5-6-9-6-6 0-11 2-15 7Z" fill="#E7C35A" stroke="${INK}" stroke-width="2"/>` +
    `<path d="M27 32h3M34 32h3" stroke="${INK}" stroke-width="2"/>`,
  rogue: shoulders('#3B2363') + `<path d="M16 58l8-10M48 58l-8-10" stroke="#A855F7" stroke-width="3"/>` + head() +
    `<path d="M20 24c0-8 6-12 12-12s12 4 12 12Z" fill="#2B2B3A" stroke="${INK}" stroke-width="2"/><path d="M20 24h28l-2 3H20Z" fill="#2B2B3A" stroke="${INK}" stroke-width="2"/>` +
    `<path d="M43 26c6 2 8 10 5 18-2-5-4-8-7-10Z" fill="#9333EA" stroke="${INK}" stroke-width="2"/><path d="M27 33h3M34 33h3" stroke="${INK}" stroke-width="2"/>`,
  cluck: shoulders('#F2C230') + `<ellipse cx="32" cy="31" rx="14" ry="15" fill="#FFD23F" stroke="${INK}" stroke-width="2"/>` +
    `<path d="M26 16c0-5 3-7 5-4 1-4 5-4 6 0 2-3 6-1 4 4Z" fill="#E53935" stroke="${INK}" stroke-width="2"/>` +
    `<path d="M29 34l3 6 3-6Z" fill="#FF8F00" stroke="${INK}" stroke-width="2"/><rect x="22" y="27" width="20" height="6" rx="3" fill="#111827" stroke="${INK}" stroke-width="1.5"/>`,
  phantom: shoulders('#1F2937') + `<path d="M12 56c3-6 6-8 10-9l-2 10ZM52 56c-3-6-6-8-10-9l2 10Z" fill="#F97316" stroke="${INK}" stroke-width="2"/>` +
    `<path d="M20 30c0-11 6-17 12-17s12 6 12 17c0 7-4 12-12 12s-12-5-12-12Z" fill="#27272A" stroke="${INK}" stroke-width="2"/>` +
    `<path d="M23 28h18l-2 6H25Z" fill="#FB923C" stroke="${INK}" stroke-width="1.5"/><path d="M32 13v8" stroke="#F97316" stroke-width="2.5"/>`,
  boss: shoulders('#1F2937') + `<path d="M26 46l6 6 6-6" fill="#F8FAFC" stroke="${INK}" stroke-width="2"/><path d="M31 50h2l2 10-3 3-3-3Z" fill="#DC2626" stroke="${INK}" stroke-width="1.5"/>` + head() +
    `<path d="M21 26c0-9 5-13 11-13 7 0 12 4 11 13-3-5-7-6-11-6s-8 1-11 6Z" fill="#1F1A17" stroke="${INK}" stroke-width="2"/>` +
    `<path d="M22 30h20v3c0 2-2 3-4 3h-3l-3-3-3 3h-3c-2 0-4-1-4-3Z" fill="#0F172A"/>`,
  hopper: shoulders('#22A447') + `<path d="M18 30c0-11 6-17 14-17s14 6 14 17v6H18Z" fill="#2FB352" stroke="${INK}" stroke-width="2"/>` +
    `<circle cx="22" cy="15" r="6" fill="#2FB352" stroke="${INK}" stroke-width="2"/><circle cx="42" cy="15" r="6" fill="#2FB352" stroke="${INK}" stroke-width="2"/>` +
    `<circle cx="22" cy="15" r="2.5" fill="${INK}"/><circle cx="42" cy="15" r="2.5" fill="${INK}"/>` +
    `<ellipse cx="32" cy="34" rx="9" ry="9.5" fill="${skin}" stroke="${INK}" stroke-width="2"/><path d="M28 37c2 2 6 2 8 0" stroke="${INK}" stroke-width="2" fill="none"/>`,
};

export function portraitSvg(id: CharacterId): string {
  return `<svg class="mr-portrait" viewBox="0 0 64 64" aria-hidden="true">${P[id]}</svg>`;
}

const HEADWEAR: Record<CharacterId, string> = {
  ranger: '<path d="M36 22c2-10 10-14 18-12 7 2 11 7 11 13-6-5-16-6-29-1Z"/>',
  rogue: '<path d="M33 22c0-9 8-14 17-14s17 5 17 14Z"/><path d="M64 26c10 4 12 16 8 26-3-8-6-12-10-15Z"/>',
  cluck: '<circle cx="44" cy="9" r="6"/><circle cx="53" cy="6" r="6.5"/><circle cx="61" cy="10" r="5.5"/><path d="M48 32l8 0-4 9Z"/>',
  phantom: '<path d="M33 30c0-14 8-21 17-21s17 7 17 21c0 6-4 11-17 11S33 36 33 30Z"/><path d="M48 2h4v12h-4Z"/>',
  boss: '<path d="M35 22c0-9 7-13 15-13s16 4 15 13c-5-4-10-5-15-5s-10 1-15 5Z"/>',
  hopper: '<circle cx="38" cy="12" r="8"/><circle cx="62" cy="12" r="8"/><path d="M32 30c0-12 8-18 18-18s18 6 18 18Z"/>',
};
/** Full-body silhouette (100x200) with the character's headwear outline. */
export function silhouetteSvg(id: CharacterId): string {
  return `<svg class="mr-sil" viewBox="0 0 100 200" aria-hidden="true"><g fill="currentColor">
    <circle cx="50" cy="28" r="15"/><rect x="44" y="40" width="12" height="10" rx="3"/>
    <path d="M28 52Q50 44 72 52L78 112H22Z"/><path d="M29 54 15 102l7 5 14-42Z"/><path d="M71 54l14 48-7 5-14-42Z"/>
    <path d="M25 108h50l-6 84H54l-4-62-4 62H31Z"/>${HEADWEAR[id]}</g></svg>`;
}
/** Placeholder until a 3D preview is mounted: the fighter's silhouette with a rim glow (no text). */
export function mountPlaceholder(el: HTMLElement, cos: { character: CharacterId }) {
  const box = document.createElement('div');
  box.className = 'mr-silhouette';
  const set = (c: { character: CharacterId }) => { box.innerHTML = silhouetteSvg(c.character); };
  set(cos); el.append(box);
  return { update: set, dispose: () => box.remove() };
}
