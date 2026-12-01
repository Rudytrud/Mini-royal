import { CONTRACT_ADDRESS } from './config';
import type { CharacterId } from '../shared/types';

const ROUTES: Record<string, string> = {
  '/': 'home',
  '/index.html': 'home',
  '/how-it-works': 'how',
  '/fighters': 'fighters',
  '/spectate': 'spectate',
  '/about': 'about',
};
const TITLES: Record<string, string> = {
  home: 'Zero Sum — Everyone enters. One remains.',
  how: 'How it works — Zero Sum',
  fighters: 'Fighters — Zero Sum',
  spectate: 'Spectate — Zero Sum',
  about: 'About — Zero Sum',
};

const MODES: Record<string, { title: string; copy: string; img: string; alt: string }> = {
  manual: {
    title: 'Manual',
    copy: 'Take direct control. Move, aim, shoot, dodge, and loot. On desktop that is keyboard and mouse. On a phone, touch controls, in landscape.',
    img: '/site/gameplay/combat.webp',
    alt: 'Manual play: a fighter firing across open grass.',
  },
  auto: {
    title: 'Autonomous',
    copy: 'Pick a personality and let the fighter loot, move, and fight. It uses the same actions you can. Hand it the match, or take the controls back while the round is live.',
    img: '/site/gameplay/woods.webp',
    alt: 'A fighter moving through the woods under autonomous or manual control.',
  },
  watch: {
    title: 'Spectate',
    copy: 'Watch without controlling a fighter. The view follows the action, or you pick someone. You see who is alive, the clock, and the zone. Open it with Spectate now.',
    img: '/site/gameplay/spectate.webp',
    alt: 'Spectator view of several fighters fighting around a building.',
  },
};

const JOURNEY = [
  { title: 'Woodlands', body: 'Pines, rocks, and the coast. One of the quieter approaches onto the island.' },
  { title: 'Roads and fields', body: 'Dirt tracks, fences, and farmland. The island is stitched together by roads, not by a second map.' },
  { title: 'When it breaks', body: 'Weapons on the ground, tracers in the air. Pistol, SMG, shotgun, or rifle — whoever is holding them.' },
  { title: 'The ring decides', body: 'Buildings, a road, and the shrinking zone. Stay inside it. The spectator view is this same island, with the HUD telling you who is left.' },
];

const PACKS = ['None', 'Scout pack', 'Supply pack', 'Crown pack'];

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;

let page = 'home';
let tint = 0;
let backpack = 0;
let preview: { update(c: { character: CharacterId; tint: number; backpack: number }): void; dispose(): void } | null = null;

function selectedFighter(): CharacterId {
  const btn = document.querySelector<HTMLElement>('[data-page="fighters"] .pick.is-on');
  return (btn?.dataset.id as CharacterId) || 'ranger';
}

function $(sel: string, root: ParentNode = document) { return root.querySelector(sel); }
function $all(sel: string, root: ParentNode = document) { return [...root.querySelectorAll(sel)]; }

function activeArticle() {
  return document.querySelector<HTMLElement>(`[data-page="${page}"]`);
}

function show(path: string, animate: boolean, push = false) {
  const next = ROUTES[path] ?? 'home';
  const wipe = document.querySelector('.wipe');
  const clean = path === '/index.html' ? '/' : (ROUTES[path] ? path : '/');
  const go = () => {
    page = next;
    for (const el of $all('[data-page]')) {
      const on = (el as HTMLElement).dataset.page === next;
      el.classList.toggle('is-active', on);
    }
    document.title = TITLES[next] ?? TITLES.home;
    for (const a of $all('.nav-links a')) {
      const on = a.getAttribute('data-page') === next;
      a.classList.toggle('is-active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    closeNav();
    window.scrollTo(0, 0);
    if (push && location.pathname !== clean) history.pushState({}, '', clean);
    bindReveals();
    if (next !== 'fighters') dropPreview();
    else void syncModel();
  };
  if (animate && !reduce && next !== page) {
    wipe?.classList.remove('is-on');
    void (wipe as HTMLElement | null)?.offsetWidth;
    wipe?.classList.add('is-on');
    window.setTimeout(go, 160);
  } else go();
}

function closeNav() {
  document.querySelector('.nav')?.classList.remove('is-open');
  document.body.classList.remove('nav-open');
  document.querySelector('.nav-toggle')?.setAttribute('aria-expanded', 'false');
}

function bindReveals() {
  const root = activeArticle();
  if (!root) return;
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) e.target.classList.add('is-in');
  }, { threshold: 0.25 });
  for (const el of $all('.reveal', root)) io.observe(el);
}

function setupCast(root: ParentNode) {
  const art = $('.stage-art', root) as HTMLElement | null;
  const img = $('[data-portrait]', root) as HTMLImageElement | null;
  const name = $('[data-fname]', root) as HTMLElement | null;
  const copy = $('[data-fcopy]', root) as HTMLElement | null;
  const picks = $all('.pick', root);
  const select = (btn: HTMLElement) => {
    picks.forEach((p) => {
      const on = p === btn;
      p.classList.toggle('is-on', on);
      p.setAttribute('aria-selected', String(on));
    });
    if (art) art.style.setProperty('--stage', btn.dataset.accent || '#E7E1D4');
    if (name) {
      name.classList.add('is-swap');
      window.setTimeout(() => {
        const span = name.querySelector('span');
        if (span) span.textContent = btn.dataset.name || '';
        name.classList.remove('is-swap');
      }, reduce ? 0 : 180);
    }
    if (copy) copy.textContent = btn.dataset.copy || '';
    if (img) {
      img.classList.add('is-swap');
      window.setTimeout(() => {
        img.src = `/site/fighters/${btn.dataset.id}.webp`;
        img.alt = btn.dataset.copy || btn.dataset.name || '';
        img.classList.remove('is-swap');
      }, reduce ? 0 : 160);
    }
    if (page === 'fighters') void syncModel();
  };
  picks.forEach((btn) => btn.addEventListener('click', () => select(btn as HTMLElement)));
  const scroller = $('.picks', root);
  scroller?.addEventListener('keydown', (e) => {
    const ev = e as KeyboardEvent;
    if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
    ev.preventDefault();
    const i = picks.findIndex((p) => p.classList.contains('is-on'));
    const n = (i + (ev.key === 'ArrowRight' ? 1 : -1) + picks.length) % picks.length;
    (picks[n] as HTMLElement).focus();
    select(picks[n] as HTMLElement);
  });
  let x0 = 0;
  art?.addEventListener('touchstart', (e) => { x0 = (e as TouchEvent).changedTouches[0].clientX; }, { passive: true });
  art?.addEventListener('touchend', (e) => {
    const dx = (e as TouchEvent).changedTouches[0].clientX - x0;
    if (Math.abs(dx) < 48) return;
    const i = picks.findIndex((p) => p.classList.contains('is-on'));
    const n = (i + (dx < 0 ? 1 : -1) + picks.length) % picks.length;
    select(picks[n] as HTMLElement);
  });
}

function setupModes() {
  const root = document.querySelector('[data-modes]');
  if (!root) return;
  const img = $('[data-mode-img]', root) as HTMLImageElement;
  const title = $('[data-mode-title]', root)!;
  const copy = $('[data-mode-copy]', root)!;
  for (const tab of $all('.mode-tab', root)) {
    tab.addEventListener('click', () => {
      const id = (tab as HTMLElement).dataset.mode || 'manual';
      const data = MODES[id];
      $all('.mode-tab', root).forEach((t) => {
        const on = t === tab;
        t.classList.toggle('is-on', on);
        t.setAttribute('aria-selected', String(on));
      });
      img.style.opacity = '0';
      window.setTimeout(() => {
        img.src = data.img; img.alt = data.alt; img.style.opacity = '';
        title.textContent = data.title; copy.textContent = data.copy;
      }, reduce ? 0 : 160);
    });
  }
}

function setupPersonas() {
  const root = document.querySelector('[data-personas]');
  if (!root) return;
  for (const btn of $all('.persona', root)) {
    btn.addEventListener('click', () => {
      $all('.persona', root).forEach((b) => b.classList.toggle('is-on', b === btn));
      const accent = (btn as HTMLElement).dataset.accent;
      (btn as HTMLElement).style.setProperty('--accent', accent || '#D5E88B');
    });
  }
}

function setupFaq() {
  for (const item of $all('.faq-item')) {
    const button = item.querySelector('button')!;
    button.addEventListener('click', () => {
      const open = item.classList.toggle('is-open');
      button.setAttribute('aria-expanded', String(open));
    });
  }
}

function setupJourney() {
  const root = document.querySelector<HTMLElement>('[data-journey]');
  if (!root) return;
  const frames = $all('img', root.querySelector('.journey-frames')!);
  const title = root.querySelector('[data-j-title]')!;
  const body = root.querySelector('[data-j-body]')!;
  const dots = root.querySelector('[data-j-dots]')!;
  dots.innerHTML = JOURNEY.map((_, i) => `<i${i === 0 ? ' class="is-on"' : ''}></i>`).join('');
  const marks = $all('i', dots);
  let last = 0;
  const onScroll = () => {
    const rect = root.getBoundingClientRect();
    const total = root.offsetHeight - window.innerHeight;
    const passed = Math.min(Math.max(-rect.top, 0), total);
    const p = total > 0 ? passed / total : 0;
    const i = Math.min(JOURNEY.length - 1, Math.floor(p * JOURNEY.length));
    if (i === last) return;
    last = i;
    frames.forEach((img, n) => img.classList.toggle('is-on', n === i));
    marks.forEach((d, n) => d.classList.toggle('is-on', n === i));
    title.textContent = JOURNEY[i].title;
    body.textContent = JOURNEY[i].body;
  };
  window.addEventListener('scroll', onScroll, { passive: true });
}

function setupParallax() {
  if (!fine || reduce) return;
  const media = document.querySelector<HTMLElement>('[data-parallax]');
  const img = media?.querySelector('img');
  if (!media || !img) return;
  media.addEventListener('pointermove', (e) => {
    const r = media.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    img.style.transform = `scale(1.06) translate(${x * -12}px, ${y * -8}px)`;
  });
  media.addEventListener('pointerleave', () => { img.style.transform = 'scale(1.04)'; });
}

function setupContract() {
  const value = document.getElementById('ca-value');
  const button = document.getElementById('ca-copy') as HTMLButtonElement | null;
  if (!value || !button) return;
  if (!CONTRACT_ADDRESS) {
    value.textContent = 'Coming soon';
    value.classList.add('is-empty');
    button.disabled = true;
    return;
  }
  value.textContent = CONTRACT_ADDRESS;
  value.classList.remove('is-empty');
  button.disabled = false;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(CONTRACT_ADDRESS);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = CONTRACT_ADDRESS;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-999px';
      document.body.append(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    const prev = button.textContent;
    button.textContent = 'Copied';
    button.classList.add('is-copied');
    window.setTimeout(() => {
      button.textContent = prev;
      button.classList.remove('is-copied');
    }, 1600);
  });
}

function setupTints() {
  const name = document.querySelector('[data-tint-name]');
  for (const btn of $all('[data-tint]')) {
    btn.addEventListener('click', () => {
      tint = Number((btn as HTMLElement).dataset.tint || 0);
      $all('[data-tint]').forEach((b) => {
        const on = b === btn;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-checked', String(on));
      });
      if (name) name.textContent = (btn as HTMLElement).dataset.label || '';
      void syncModel();
    });
  }
  const label = document.querySelector('[data-bp-name]');
  for (const btn of $all('[data-bp]')) {
    btn.addEventListener('click', () => {
      const d = Number((btn as HTMLElement).dataset.bp || 0);
      backpack = (backpack + d + PACKS.length) % PACKS.length;
      if (label) label.textContent = PACKS[backpack];
      void syncModel();
    });
  }
}

function dropPreview() {
  preview?.dispose();
  preview = null;
  document.querySelector('[data-model]')?.setAttribute('hidden', '');
}

async function syncModel() {
  const stage = document.querySelector<HTMLElement>('[data-stage]');
  const box = document.querySelector<HTMLElement>('[data-model]');
  if (!stage || !box || page !== 'fighters') return;
  if (window.innerWidth < 960) return;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (conn?.saveData || conn?.effectiveType === '2g' || conn?.effectiveType === 'slow-2g') return;
  const cos = { character: selectedFighter(), tint, backpack };
  try {
    if (!preview) {
      const { mountFighterPreview } = await import('../fighter-preview');
      if (page !== 'fighters') return;
      preview = mountFighterPreview(stage, cos);
      box.hidden = false;
    } else preview.update(cos);
  } catch {
    dropPreview();
  }
}

function rememberFighter() {
  const key = 'miniroyale.profile.v1';
  let saved: { cosmetics?: { character?: string; tint?: number; backpack?: number } } = {};
  try { saved = JSON.parse(localStorage.getItem(key) || '{}'); } catch { /* keep defaults */ }
  saved.cosmetics = { ...(saved.cosmetics || {}), character: selectedFighter(), tint, backpack };
  try { localStorage.setItem(key, JSON.stringify(saved)); } catch { /* private mode */ }
}

function setupNav() {
  document.body.addEventListener('click', (e) => {
    const play = (e.target as Element).closest?.('a[data-play-fighter]') as HTMLAnchorElement | null;
    if (play) { rememberFighter(); return; }
    const a = (e.target as Element).closest?.('a[data-nav]') as HTMLAnchorElement | null;
    if (!a) return;
    const url = new URL(a.href, location.origin);
    if (url.origin !== location.origin) return;
    if (!ROUTES[url.pathname]) return;
    e.preventDefault();
    show(url.pathname, true, true);
  });
  window.addEventListener('popstate', () => show(location.pathname, true, false));
  const toggle = document.querySelector('.nav-toggle');
  toggle?.addEventListener('click', () => {
    const nav = document.querySelector('.nav')!;
    const open = nav.classList.toggle('is-open');
    document.body.classList.toggle('nav-open', open);
    toggle.setAttribute('aria-expanded', String(open));
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeNav(); });
}

function playIntro() {
  const intro = document.getElementById('intro');
  if (!intro || document.documentElement.classList.contains('zs-skip-intro')) {
    intro?.remove();
    return;
  }
  window.setTimeout(() => {
    intro.classList.add('is-out');
    window.setTimeout(() => intro.remove(), 400);
    try { sessionStorage.setItem('zs-intro', '1'); } catch { /* private mode */ }
  }, 780);
}

setupNav();
setupContract();
setupModes();
setupPersonas();
setupFaq();
setupJourney();
setupParallax();
setupTints();
for (const cast of $all('[data-cast]')) setupCast(cast);
show(location.pathname, false);
playIntro();
bindReveals();

const modelWatch = document.querySelector('[data-model]');
if (modelWatch && 'IntersectionObserver' in window) {
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) void syncModel();
  }, { rootMargin: '200px' });
  io.observe(modelWatch);
}
