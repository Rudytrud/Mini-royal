// How to Play: illustrated card pages. Swipe (touch) or arrows / A-D (keyboard); dots jump to a page.
// Controls shown follow the detected input mode, with a Phone / Computer toggle to read the other set.
// Every number on these cards comes from BALANCE, so the guide can't drift from the game.
import { BALANCE } from '../../shared/balance';
import type { Rarity } from '../../shared/types';
import { h, frag, toggle } from '../dom';
import { ICON } from '../icons';
import { keyLabel, type Action } from '../store';
import type { Ctx, Screen } from '../screen';

type Mode = 'touch' | 'desktop';
interface Page { id: string; title: string; art: (m: Mode) => string; lines: (m: Mode) => string[] }

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const RARITIES: [Rarity, string][] = [['common', 'Common'], ['uncommon', 'Uncommon'], ['rare', 'Rare'], ['epic', 'Epic'], ['legendary', 'Legendary']];
const pct = (m: number) => Math.round((m - 1) * 100);

// ---------------------------------------------------------------- illustrations (original inline SVG + HUD look-alikes)
const SVG = (body: string, vb = '0 0 280 180') => `<svg class="mr-ht-svg" viewBox="${vb}" preserveAspectRatio="xMidYMax meet" aria-hidden="true">${body}</svg>`;
const keycap = (x: number, y: number, w: number, label: string, hot = false) =>
  `<g transform="translate(${x} ${y})"><rect y="4" width="${w}" height="34" rx="7" fill="${hot ? '#B86A00' : '#64748B'}"/>` +
  `<rect width="${w}" height="34" rx="7" fill="${hot ? '#FFC107' : '#E2E8F0'}" stroke="#0B1222" stroke-width="3"/>` +
  `<text x="${w / 2}" y="24" text-anchor="middle" class="mr-ht-svgkey">${esc(label)}</text></g>`;

function artGoal(): string {
  let dots = '';
  for (let i = 0; i < 31; i++) {
    const a = (i / 31) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 66 : 54;
    const x = 140 + Math.cos(a) * r * 1.45, y = 104 + Math.sin(a) * r * 0.62;
    const col = i % 3 === 0 ? '#22D3EE' : '#A855F7';
    dots += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="6.5" fill="${col}" opacity=".5" stroke="#0B1222" stroke-width="2"/>`;
  }
  return SVG(`${dots}
    <ellipse cx="140" cy="122" rx="34" ry="9" fill="#0B1222" opacity=".35"/>
    <circle cx="140" cy="104" r="17" fill="#FFC107" stroke="#0B1222" stroke-width="3.5"/>
    <circle cx="140" cy="104" r="9" fill="#FFE38A"/>
    <path d="M118 74 126 82 140 62 154 82 162 74 158 92H122Z" fill="#FFC107" stroke="#0B1222" stroke-width="3.5" stroke-linejoin="round"/>
    <circle cx="140" cy="78" r="3" fill="#22D3EE" stroke="#0B1222" stroke-width="1.5"/>`);
}
function artMove(m: Mode, k: (a: Action) => string): string {
  if (m === 'touch') return SVG(`
    <rect x="14" y="26" width="252" height="132" rx="20" fill="#0B1222"/>
    <rect x="24" y="34" width="232" height="116" rx="12" fill="#3E7D4A"/>
    <path d="M24 112c40-10 70 8 110-2s70-24 122-10v38a12 12 0 0 1-12 12H36a12 12 0 0 1-12-12Z" fill="#35703F"/>
    <path d="M150 34c-6 30 10 50 4 116" stroke="#3AA6D0" stroke-width="12" fill="none" opacity=".75"/>
    <circle cx="70" cy="110" r="27" fill="rgba(255,255,255,.18)" stroke="rgba(255,255,255,.7)" stroke-width="2.5"/>
    <circle cx="82" cy="100" r="12" fill="#fff" stroke="#0B1222" stroke-width="2.5"/>
    <path d="M70 76v-6M70 150v-6M36 110h6M104 110h-6" stroke="#fff" stroke-width="2.5" stroke-linecap="round" opacity=".7"/>
    <circle cx="216" cy="112" r="24" fill="#FFC107" stroke="#0B1222" stroke-width="3.5"/>
    <circle cx="216" cy="112" r="9" fill="none" stroke="#0B1222" stroke-width="2.5"/><path d="M216 98v7M216 119v7M202 112h7M223 112h7" stroke="#0B1222" stroke-width="2.5"/>
    <path d="M128 78 178 56" stroke="#FFC107" stroke-width="3" stroke-dasharray="6 5"/>
    <circle cx="126" cy="80" r="8" fill="#FFC107" stroke="#0B1222" stroke-width="2.5"/>
    <circle cx="182" cy="54" r="7" fill="#EF4444" stroke="#0B1222" stroke-width="2.5"/>
    <circle cx="182" cy="54" r="13" fill="none" stroke="#FFC107" stroke-width="2"/>`);
  return SVG(`
    ${keycap(64, 40, 38, k('up'))}${keycap(22, 84, 38, k('left'))}${keycap(64, 84, 38, k('down'))}${keycap(106, 84, 38, k('right'))}
    <g transform="translate(184 34)">
      <rect x="0" y="0" width="64" height="104" rx="32" fill="#E2E8F0" stroke="#0B1222" stroke-width="3.5"/>
      <path d="M0 40V32A32 32 0 0 1 32 0v40Z" fill="#FFC107" stroke="#0B1222" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M32 0v40M0 40h64" stroke="#0B1222" stroke-width="3.5"/>
      <rect x="28" y="12" width="8" height="16" rx="4" fill="#94A3B8" stroke="#0B1222" stroke-width="2"/>
    </g>
    <g transform="translate(150 26)" stroke="#FFC107" stroke-width="3" fill="none"><circle cx="0" cy="0" r="10"/><path d="M0-17v8M0 9v8M-17 0h8M9 0h8"/></g>`);
}
function artPickup(m: Mode, k: (a: Action) => string): string {
  const it = (icon: string, cls: string, label: string) => `<div class="mr-ht-item ${cls}"><i>${icon}</i><span>${label}</span></div>`;
  const key = m === 'touch' ? '' : `<kbd>${esc(k('interact'))}</kbd>`;
  const act = m === 'touch' ? `<span class="mr-ht-act">${ICON.hand}<span>Pick up</span></span>` : '';
  return `<div class="mr-ht-pick">
    <div class="mr-ht-items">${it(ICON.bullet, 'is-ammo', 'Ammo')}${it(ICON.medkit, 'is-med', 'Medkits')}${it(ICON.potion, 'is-shd', 'Shields')}${it(ICON.shieldFill, 'is-arm', 'Armor')}</div>
    <div class="mr-ht-auto">${ICON.check}<span>Automatic: walk over them</span></div>
    <div class="mr-ht-prompt" style="--rar:${BALANCE.rarity.rare.color}">${key}<span class="mr-ht-verb">Pick up</span><span class="mr-ht-pitem">Rare Shotgun</span>${act}</div>
  </div>`;
}
function artChest(): string {
  const gem = (x: number, y: number, c: string, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})"><circle r="16" fill="${c}" opacity=".35"/><rect x="-8" y="-8" width="16" height="16" rx="3" transform="rotate(45)" fill="${c}" stroke="#0B1222" stroke-width="3"/></g>`;
  return SVG(`
    <ellipse cx="140" cy="156" rx="78" ry="12" fill="#0B1222" opacity=".35"/>
    <ellipse cx="140" cy="96" rx="64" ry="26" fill="#FFC107" opacity=".28"/>
    <path d="M86 96 94 58h92l8 38Z" fill="#9A6230" stroke="#0B1222" stroke-width="4" stroke-linejoin="round"/>
    <path d="M100 62h80" stroke="#FFC107" stroke-width="5"/>
    <rect x="84" y="96" width="112" height="56" rx="6" fill="#B8783A" stroke="#0B1222" stroke-width="4"/>
    <path d="M84 112h112" stroke="#0B1222" stroke-width="3"/>
    <rect x="100" y="96" width="10" height="56" fill="#FFC107" stroke="#0B1222" stroke-width="3"/>
    <rect x="170" y="96" width="10" height="56" fill="#FFC107" stroke="#0B1222" stroke-width="3"/>
    <rect x="130" y="104" width="20" height="18" rx="3" fill="#FFC107" stroke="#0B1222" stroke-width="3"/>
    <path d="M118 88c-12-22-26-34-42-40M140 86c0-26 0-40 2-54M162 88c12-22 26-34 42-40" stroke="#fff" stroke-width="2.5" stroke-dasharray="4 6" fill="none" opacity=".7"/>
    ${gem(74, 46, BALANCE.rarity.rare.color)}${gem(142, 28, BALANCE.rarity.epic.color, 1.1)}${gem(208, 46, BALANCE.rarity.legendary.color, 1.2)}`);
}
function artRarity(): string {
  return `<div class="mr-ht-rar">${RARITIES.map(([r, name], i) => {
    const d = BALANCE.rarity[r];
    return `<div class="mr-ht-tier" style="--rar:${d.color};--i:${i}"><i></i><b>${name}</b><span>${i ? `+${pct(d.damageMul)}% dmg` : 'Base'}</span></div>`;
  }).join('')}</div>`;
}
function artHealth(m: Mode, k: (a: Action) => string): string {
  const H = BALANCE.heal;
  const tag = (a: Action) => (m === 'touch' ? `<span class="mr-ht-tap">${ICON.hand}</span>` : `<kbd>${esc(k(a))}</kbd>`);
  return `<div class="mr-ht-health">
    <div class="mr-ht-vitals">
      <div class="mr-ht-bar is-armor">${ICON.shieldFill}<b>40</b><div><i style="--v:.4"></i></div></div>
      <div class="mr-ht-bar is-hp">${ICON.plus}<b>72</b><div><i style="--v:.72"></i></div></div>
      <p class="mr-ht-note">Hits drain the blue bar first</p>
    </div>
    <div class="mr-ht-heals">
      <div class="mr-ht-heal is-med">${ICON.medkit}<b>+${H.medkitHp} HP</b><span>${H.medkitTime} s</span>${tag('heal')}</div>
      <div class="mr-ht-heal is-shd">${ICON.potion}<b>+${H.shieldArmor} armor</b><span>${H.shieldTime} s</span>${tag('shield')}</div>
    </div>
  </div>`;
}
function artDodge(m: Mode, k: (a: Action) => string): string {
  const cap = (a: Action) => (m === 'touch' ? '<em>Tap</em>' : `<kbd>${esc(k(a))}</kbd>`);
  return `<div class="mr-ht-pair">
    <div class="mr-ht-round"><i class="is-dodge">${ICON.dodge}</i><b>Dodge</b>${cap('dodge')}</div>
    <div class="mr-ht-round"><i>${ICON.reload}</i><b>Reload</b>${cap('reload')}</div>
  </div>`;
}
function artZone(): string {
  return SVG(`
    <defs><radialGradient id="mrhtz" cx="50%" cy="50%" r="50%"><stop offset="70%" stop-color="#FF7A2F" stop-opacity="0"/><stop offset="100%" stop-color="#FF7A2F" stop-opacity=".55"/></radialGradient></defs>
    <clipPath id="mrhtisl"><path d="M38 92c-6-36 30-66 92-70 64-4 112 20 114 60 3 44-40 78-104 80-58 2-96-30-102-70Z"/></clipPath>
    <path d="M38 92c-6-36 30-66 92-70 64-4 112 20 114 60 3 44-40 78-104 80-58 2-96-30-102-70Z" fill="#E8D49A" stroke="#0B1222" stroke-width="3"/>
    <path d="M48 92c-4-30 28-56 84-60 58-3 100 18 102 52 2 38-36 66-94 68-52 2-88-26-92-60Z" fill="#4E9A55"/>
    <path clip-path="url(#mrhtisl)" d="M0 0h280v180H0Z M120 90m-74 0a74 62 0 1 0 148 0a74 62 0 1 0-148 0Z" fill="#FF7A2F" fill-opacity=".38" fill-rule="evenodd"/>
    <ellipse cx="120" cy="90" rx="74" ry="62" fill="url(#mrhtz)" stroke="#FF7A2F" stroke-width="6"/>
    <ellipse cx="112" cy="96" rx="36" ry="30" fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="8 6"/>
    <circle cx="226" cy="58" r="15" fill="#EF4444" opacity=".35"/>
    <circle cx="226" cy="58" r="8" fill="#FFC107" stroke="#0B1222" stroke-width="2.5"/>
    <path d="M214 64 186 78" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/><path d="m186 78 11 1M186 78l6-9" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/>`);
}
function artAI(m: Mode, k: (a: Action) => string): string {
  return `<div class="mr-ht-ai">
    <div class="mr-ht-toggle"><span>${ICON.hand}Manual</span><span class="is-sel">${ICON.bot}AI</span></div>
    <div class="mr-ht-ctrl">${m === 'touch' ? `${ICON.hand}<span>Tap the control button</span>` : `<kbd>${esc(k('toggleAI'))}</kbd><span>switches either way</span>`}</div>
  </div>`;
}
function artWatch(): string {
  return `<div class="mr-ht-watch">${SVG(`
    <rect x="16" y="20" width="248" height="140" rx="14" fill="#3E7D4A" stroke="#0B1222" stroke-width="4"/>
    <path d="M20 120c50-14 90 6 130-4s80-22 110-12v42a10 10 0 0 1-10 10H30a10 10 0 0 1-10-10Z" fill="#35703F"/>
    <circle cx="92" cy="96" r="7" fill="#A855F7" stroke="#0B1222" stroke-width="2.5"/>
    <circle cx="196" cy="118" r="7" fill="#22D3EE" stroke="#0B1222" stroke-width="2.5"/>
    <circle cx="146" cy="84" r="9" fill="#FFC107" stroke="#0B1222" stroke-width="2.5"/>
    <path d="M126 70v-8h8M166 70v-8h-8M126 98v8h8M166 98v8h-8" stroke="#fff" stroke-width="3" fill="none"/>
    <rect x="30" y="32" width="56" height="22" rx="11" fill="#EF4444" stroke="#0B1222" stroke-width="2.5"/>
    <circle cx="43" cy="43" r="4" fill="#fff"/><text x="51" y="49" class="mr-ht-svglive">LIVE</text>`)}</div>`;
}

// ---------------------------------------------------------------- pages
function pages(k: (a: Action) => string): Page[] {
  const K = (a: Action) => `<kbd>${esc(k(a))}</kbd>`;
  const t = (m: Mode, touch: string, desk: string) => (m === 'touch' ? touch : desk);
  return [
    { id: 'goal', title: 'Be the last one standing', art: () => artGoal(), lines: () => [
      '32 fighters drop onto one island: real players and AI, mixed together.',
      'A match lasts about 5 minutes.',
      'Outlast everyone else to take the crown.'] },
    { id: 'move', title: 'Move and shoot', art: (m) => artMove(m, k), lines: (m) => m === 'touch' ? [
      'Drag on the left half of the screen to move.',
      'Hold the gold fire button to shoot. Aim assist turns you to the nearest enemy you can see.',
      'Drag the fire button to aim by hand.'] : [
      `${K('up')}${K('left')}${K('down')}${K('right')} to move.`,
      'Aim with the mouse.',
      `${K('fire')} to shoot.`] },
    { id: 'pickup', title: 'Pick things up', art: (m) => artPickup(m, k), lines: (m) => [
      'Ammo, medkits, shield potions and armor are automatic. Just walk over them.',
      t(m, 'Weapons: walk up and tap the Pick up card.', `Weapons: walk up and press ${K('interact')}.`),
      t(m, 'You carry two. With both slots full, Swap needs a second tap to confirm.', `You carry two. With both slots full, Swap needs a second ${K('interact')} to confirm.`)] },
    { id: 'chest', title: 'Open loot chests', art: () => artChest(), lines: (m) => [
      t(m, 'Walk up to a chest and tap Open.', `Walk up to a chest and press ${K('interact')}.`),
      'The loot spills out around it.',
      'Chests roll better rarities than loot lying on the ground.'] },
    { id: 'rarity', title: 'Rarity', art: () => artRarity(), lines: () => [
      'Gray, green, blue, purple, gold. Each step is a small upgrade.',
      `Up to +${pct(BALANCE.rarity.legendary.damageMul)}% damage, plus faster reloads and tighter spread. Aim still matters more.`] },
    { id: 'health', title: 'Health, armor, healing', art: (m) => artHealth(m, k), lines: (m) => [
      'Armor soaks damage before your health does.',
      t(m, 'Tap the medkit or shield slot next to your weapons to heal.', `${K('heal')} uses a medkit, ${K('shield')} a shield potion.`),
      'Healing takes a few seconds and slows you down. Shooting or dodging cancels it.'] },
    { id: 'dodge', title: 'Dodge and reload', art: (m) => artDodge(m, k), lines: (m) => [
      t(m, 'Tap Dodge to roll out of fire.', `${K('dodge')} rolls you out of fire.`) + ` It recharges in ${BALANCE.fighter.dodgeCooldown} s.`,
      t(m, 'Tap Reload when it shows up next to Fire.', `${K('reload')} reloads.`),
      'An empty magazine reloads by itself, but do it behind cover when you can.'] },
    { id: 'zone', title: 'Stay inside the zone', art: () => artZone(), lines: () => [
      'The orange wall shrinks as the match goes on.',
      'Outside it you lose health every second, and later walls hurt more.',
      'The dashed white ring on the map shows where it closes next.'] },
    { id: 'ai', title: 'Manual or AI', art: (m) => artAI(m, k), lines: (m) => [
      t(m, 'Tap the control button (top left) to hand your fighter to the AI.', `Press ${K('toggleAI')} to hand your fighter to the AI.`),
      'The AI moves, loots and fights for you.',
      'Take back control any time. You keep everything you picked up.'] },
    { id: 'watch', title: 'Watching', art: () => artWatch(), lines: () => [
      'Knocked out? Keep watching the fighters still standing.',
      'Watch Live from the menu any time. No fighter needed.',
      'Ready? Training walks you through all of this on the real island.'] },
  ];
}

export function createHowTo(c: Ctx): Screen {
  let mode: Mode = c.touch ? 'touch' : 'desktop';
  let i = 0;
  const k = (a: Action) => keyLabel(c.settings.bindings[a]);
  let list = pages(k);

  const track = h('div', { class: 'mr-ht-track' });
  const viewport = h('div', { class: 'mr-ht-viewport', 'aria-roledescription': 'carousel', 'aria-label': 'How to play' }, track);
  const dots = h('div', { class: 'mr-ht-dots', role: 'tablist', 'aria-label': 'Pages' });
  const prev = h('button', { class: 'mr-iconbtn mr-ht-prev', type: 'button', 'aria-label': 'Previous page', onclick: () => go(i - 1) }, frag(ICON.prev));
  const next = h('button', { class: 'mr-iconbtn mr-ht-next', type: 'button', 'aria-label': 'Next page', onclick: () => go(i + 1) }, frag(ICON.next));
  const cta = h('button', { class: 'mr-slab mr-slab-sm mr-ht-cta', type: 'button', onclick: () => { c.audio.uiConfirm(); c.startTraining(); } },
    h('span', { class: 'mr-slab-in' }, frag(ICON.flag), h('span', null, 'Start Training')));
  const modeBtn = (m: Mode, icon: string, label: string) => {
    const b = h('button', { class: 'mr-ht-mode', type: 'button', role: 'radio', onclick: () => { if (mode !== m) { mode = m; c.audio.uiClick(); render(); } } }, frag(icon), h('span', null, label));
    b.dataset.m = m; return b;
  };
  const modes = h('div', { class: 'mr-ht-modes', role: 'radiogroup', 'aria-label': 'Show controls for' }, modeBtn('touch', ICON.phone, 'Phone'), modeBtn('desktop', ICON.monitor, 'Computer'));
  const back = h('button', { class: 'mr-back', type: 'button', onclick: () => c.go('menu') }, frag(ICON.back), h('span', null, 'Menu'));

  const el = h('section', { class: 'mr-screen mr-howto', 'aria-label': 'How to play' },
    h('div', { class: 'mr-lobby-scrim' }),
    h('header', { class: 'mr-ht-head' }, back, h('h1', { class: 'mr-title' }, 'How to play'), modes),
    viewport,
    h('nav', { class: 'mr-ht-nav' }, prev, dots, next, cta));

  function render() {
    list = pages(k);
    track.innerHTML = ''; dots.innerHTML = '';
    list.forEach((p, n) => {
      const slide = h('article', { class: 'mr-ht-slide', 'aria-roledescription': 'slide', 'aria-label': `${n + 1} of ${list.length}: ${p.title}` },
        h('div', { class: 'mr-ht-card mr-panel' },
          h('div', { class: 'mr-ht-stage', 'data-art': p.id }, h('div', { class: 'mr-ht-plate' }), h('div', { class: 'mr-ht-art', html: p.art(mode) })),
          h('div', { class: 'mr-ht-copy' },
            h('span', { class: 'mr-ht-count' }, `${n + 1} / ${list.length}`),
            h('h2', { class: 'mr-ht-title' }, p.title),
            h('ul', { class: 'mr-ht-lines' }, ...p.lines(mode).map((l) => h('li', { html: l }))))));
      track.append(slide);
      dots.append(h('button', { class: 'mr-ht-dot', type: 'button', role: 'tab', 'aria-label': `Page ${n + 1}: ${p.title}`, onclick: () => go(n) }));
    });
    for (const b of modes.children) { const on = (b as HTMLElement).dataset.m === mode; toggle(b, 'is-sel', on); b.setAttribute('aria-checked', String(on)); }
    toggle(el, 'is-touchview', mode === 'touch');
    go(i, true);
  }
  function go(n: number, instant = false) {
    const prevI = i;
    i = Math.max(0, Math.min(list.length - 1, n));
    if (i !== prevI && !instant) c.audio.uiClick();
    track.style.transition = instant ? 'none' : '';
    track.style.transform = `translateX(${-i * 100}%)`;
    [...dots.children].forEach((d, n2) => { toggle(d, 'is-sel', n2 === i); d.setAttribute('aria-selected', String(n2 === i)); });
    [...track.children].forEach((d, n2) => { toggle(d, 'is-cur', n2 === i); d.setAttribute('aria-hidden', String(n2 !== i)); });
    (prev as HTMLButtonElement).disabled = i === 0;
    const last = i === list.length - 1;
    toggle(next, 'is-gone', last); toggle(cta, 'is-gone', !last);
  }

  // swipe: horizontal drag on the card moves the track with the finger; a short flick or 18% of the width flips
  let drag: { id: number; x: number; y: number; t: number; w: number; dx: number; lock: 0 | 1 | 2 } | null = null;
  viewport.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), w: viewport.clientWidth, dx: 0, lock: 0 };
  });
  viewport.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.lock && Math.hypot(dx, dy) > 8) { drag.lock = Math.abs(dx) > Math.abs(dy) ? 1 : 2; if (drag.lock === 1) viewport.setPointerCapture(e.pointerId); }
    if (drag.lock !== 1) return;
    const edge = (i === 0 && dx > 0) || (i === list.length - 1 && dx < 0) ? 0.3 : 1; // rubber-band at the ends
    drag.dx = dx * edge;
    track.style.transition = 'none';
    track.style.transform = `translateX(calc(${-i * 100}% + ${drag.dx}px))`;
  });
  const end = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null;
    if (d.lock !== 1) return;
    const v = Math.abs(d.dx) / Math.max(1, performance.now() - d.t);
    go(Math.abs(d.dx) > d.w * 0.18 || (v > 0.5 && Math.abs(d.dx) > 24) ? i + (d.dx < 0 ? 1 : -1) : i);
  };
  viewport.addEventListener('pointerup', end);
  viewport.addEventListener('pointercancel', end);

  const onKey = (e: KeyboardEvent) => {
    if (e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'PageDown') { go(i + 1); e.preventDefault(); }
    else if (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'PageUp') { go(i - 1); e.preventDefault(); }
    else if (e.code === 'Home') go(0);
    else if (e.code === 'End') go(list.length - 1);
    else if (e.code === 'Escape' || e.code === 'Backspace') { c.go('menu'); e.preventDefault(); }
  };

  render();
  return {
    el,
    enter() { i = 0; mode = c.touch ? 'touch' : 'desktop'; render(); window.addEventListener('keydown', onKey); c.audio.setMusic('menu'); },
    leave() { window.removeEventListener('keydown', onKey); },
  };
}
