// Original inline SVG icons (24px grid, stroke style) and weapon silhouettes. No emoji, no icon fonts.
import type { WeaponKind } from '../shared/types';

const s = (body: string, extra = '') =>
  `<svg class="mr-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${body}</svg>`;
const f = (body: string) => `<svg class="mr-ico" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${body}</svg>`;

export const ICON = {
  play: f('<path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5Z"/>'),
  crown: f('<path d="M3 8.5 7.5 12 12 4l4.5 8L21 8.5 19.4 18H4.6L3 8.5Z"/><rect x="4.6" y="19" width="14.8" height="2.2" rx="1"/>'),
  fighter: s('<circle cx="12" cy="7.5" r="3.5"/><path d="M5 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2"/>'),
  users: s('<circle cx="9" cy="8" r="3.2"/><path d="M3 20v-1.5A4.5 4.5 0 0 1 7.5 14h3A4.5 4.5 0 0 1 15 18.5V20"/><path d="M16 4.6a3.2 3.2 0 0 1 0 6.3M18 14.2a4.5 4.5 0 0 1 3 4.3V20"/>'),
  eye: s('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>'),
  trophy: s('<path d="M8 4h8v5a4 4 0 0 1-8 0V4Z"/><path d="M8 6H4.5v1.5A3.5 3.5 0 0 0 8 11M16 6h3.5v1.5A3.5 3.5 0 0 1 16 11M12 13v4M8.5 20h7M9.5 17h5"/>'),
  gear: s('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.6 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>'),
  wallet: s('<path d="M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a1 1 0 0 1-1-1V7Z"/><path d="M4 7V6a2 2 0 0 1 2-2h10v3M16 13.5h.01"/>'),
  clock: s('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  loop: s('<path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/>'),
  bot: s('<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01M9.5 17h5"/>'),
  hand: s('<path d="M7 11V5.5a1.5 1.5 0 0 1 3 0V10M10 9.5V4a1.5 1.5 0 0 1 3 0v6M13 10V5.5a1.5 1.5 0 0 1 3 0V12M16 8.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1.5a6 6 0 0 1-4.6-2.2L4 15.2a1.6 1.6 0 0 1 2.4-2.1L7 14"/>'),
  skull: s('<path d="M12 3a8 8 0 0 0-5 14.2V20a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-2.8A8 8 0 0 0 12 3Z"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><path d="M10.5 21v-2.5M13.5 21v-2.5"/>'),
  target: s('<circle cx="12" cy="12" r="7.5"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>'),
  shield: s('<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6L12 3Z"/>'),
  shieldFill: f('<path d="M12 2.5 4 5.7v5.8c0 4.9 3.4 8.8 8 10 4.6-1.2 8-5.1 8-10V5.7L12 2.5Z"/>'),
  plus: f('<path d="M9.5 3h5v6.5H21v5h-6.5V21h-5v-6.5H3v-5h6.5V3Z"/>'),
  medkit: s('<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M12 10.5v6M9 13.5h6"/>'),
  potion: s('<path d="M9.5 3h5M10 3v4.2L5.6 15a4 4 0 0 0 3.5 6h5.8a4 4 0 0 0 3.5-6L14 7.2V3"/><path d="M7.5 14h9"/>'),
  reload: s('<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4v5h-5"/>'),
  dodge: s('<circle cx="15" cy="4.5" r="2"/><path d="M8 21l3-5 3 2 1-6-4-2-4 3M14 12l3 3 3-1M3 10h4M2 14h3"/>'),
  swap: s('<path d="M4 8h13l-3-3M20 16H7l3 3"/>'),
  map: s('<path d="M9 4 3 6.5v13.5L9 17.5l6 2.5 6-2.5V4l-6 2.5L9 4Z"/><path d="M9 4v13.5M15 6.5V20"/>'),
  fullscreen: s('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  prev: s('<path d="m15 5-7 7 7 7"/>', 'stroke-width="2.6"'),
  next: s('<path d="m9 5 7 7-7 7"/>', 'stroke-width="2.6"'),
  close: s('<path d="M6 6l12 12M18 6 6 18"/>', 'stroke-width="2.4"'),
  back: s('<path d="M15 5l-7 7 7 7"/>', 'stroke-width="2.4"'),
  zone: s('<circle cx="12" cy="12" r="8.5" stroke-dasharray="3 2.4"/><circle cx="12" cy="12" r="3.5"/>'),
  warn: s('<path d="M12 3.5 2.5 20h19L12 3.5Z"/><path d="M12 10v4.5M12 17.5h.01"/>'),
  rotate: s('<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M2.5 12a9.5 9.5 0 0 0 4 7.7M21.5 12a9.5 9.5 0 0 0-4-7.7"/>'),
  bullet: f('<path d="M10 2.5c-1.4 1.3-2 3-2 5V20h4V7.5c0-2-.6-3.7-2-5ZM15 6c-1 1-1.5 2.3-1.5 3.8V20h3V9.8c0-1.5-.5-2.8-1.5-3.8Z"/>'),
  radio: f('<circle cx="12" cy="12" r="4"/>'),
  flame: s('<path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.4 1.2-3.8 2.4-5 .2 1.6.9 2.6 2 3 0-3 .2-5.5.6-8Z"/>'),
  heart: s('<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10C19.5 15.4 12 20 12 20Z"/>'),
  pack: s('<path d="M7 8a5 5 0 0 1 10 0v11a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 19V8Z"/><path d="M10 4.5V3.5h4v1M7 13h10M10.5 16h3"/>'),
  scale: s('<path d="M12 4v16M8 20h8M5 7h14M5 7l-2.5 6a2.5 2.5 0 0 0 5 0L5 7ZM19 7l-2.5 6a2.5 2.5 0 0 0 5 0L19 7Z"/>'),
  edit: s('<path d="M4 20h4L19 9a2.1 2.1 0 0 0-4-4L4 16v4Z"/><path d="M13.5 6.5l4 4"/>'),
  book: s('<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5v-13ZM20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5v-13Z"/>'),
  flag: s('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>'),
  phone: s('<rect x="2.5" y="6.5" width="19" height="11" rx="2.5"/><path d="M18.5 10.5v3"/>'),
  monitor: s('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M9 20h6M12 16v4"/>'),
  list: s('<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>', 'stroke-width="2.4"'),
  check: s('<path d="m5 12.5 4.5 4.5L19 7.5"/>', 'stroke-width="2.6"'),
  download: s('<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>'),
  scope: s('<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>'),
};

/** Side-view weapon silhouettes, 64x24 viewBox, filled. Original simple shapes. */
const W: Record<WeaponKind, string> = {
  pistol: '<rect x="18" y="7" width="28" height="5.5" rx="1"/><rect x="20" y="12" width="22" height="3"/><path d="M22 14h7.5l-2.2 9h-7.3Z"/><path d="M29 14.5h7v2.2h-6Z"/><rect x="43" y="5.6" width="2" height="2"/>',
  smg: '<path d="M3 8.5h11v2H6.2v3H14v2H3Z"/><rect x="14" y="8" width="24" height="6.2" rx="1"/><rect x="38" y="9.4" width="11" height="2.6"/><rect x="16" y="6.3" width="18" height="1.7"/><rect x="28" y="14" width="4.2" height="9" rx="1"/><path d="M17 14h5.5l-1.2 6.5h-5.6Z"/>',
  shotgun: '<path d="M1 10.2 14 8h5v6.2h-5L1 17.4Z"/><rect x="18" y="8" width="15" height="5.8" rx="1"/><rect x="32" y="8.4" width="30" height="2.6"/><rect x="32" y="11.4" width="22" height="2"/><rect x="38" y="10.8" width="12" height="4.4" rx="1.2"/><path d="M20 13.5h5.2l-2 6.2h-5.4Z"/>',
  rifle: '<path d="M1 8.2h9.5l3.2 2v4.6l-3.2 1.4H3.2L1 14.2Z"/><rect x="13" y="8" width="26" height="6.4" rx="1"/><rect x="38" y="8.6" width="13" height="4.6" rx="1"/><rect x="51" y="9.6" width="11" height="2.4"/><rect x="58" y="7" width="1.8" height="3"/><rect x="19" y="4.6" width="13" height="3.4" rx="1"/><path d="M26.5 14.2h6.2l2.6 8.2h-6Z"/><path d="M16.5 14.2h5.3l-1.3 7h-5.3Z"/>',
};
export function weaponSvg(kind: WeaponKind, cls = 'mr-wpn'): string {
  return `<svg class="${cls}" viewBox="0 0 64 24" fill="currentColor" aria-hidden="true">${W[kind]}</svg>`;
}
