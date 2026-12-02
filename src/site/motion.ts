// Shared motion for everything that is not the scroll-scrubbed flight.
// Timings follow the Phase 2 brief: buttons 150–220ms, pages ~450ms, reveals 600–900ms.
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

const EASE = 'power3.out';

export function refreshMotion() {
  ScrollTrigger.refresh();
}

export function mountMotion() {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.documentElement.classList.add('has-gsap');
  if (reduce) return;

  gsap.from('.nav', { y: -18, opacity: 0, duration: 0.4, ease: 'power2.out' });
  gsap.utils.toArray<HTMLElement>('.hero .line > span').forEach((el, i) => {
    gsap.fromTo(el, { yPercent: 110 }, { yPercent: 0, duration: 0.85, delay: 0.12 + i * 0.08, ease: EASE });
  });
  gsap.from('.hero .kicker, .hero .tagline, .hero .lede', {
    y: 18, opacity: 0, duration: 0.55, stagger: 0.06, delay: 0.35, ease: 'power2.out',
  });
  gsap.from('.hero .btn', { y: 14, opacity: 0, duration: 0.4, stagger: 0.07, delay: 0.55, ease: 'power2.out' });

  const heroImg = document.querySelector('.hero-media img');
  if (heroImg) {
    gsap.to(heroImg, {
      yPercent: 4,
      ease: 'none',
      scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: 0.6 },
    });
  }

  gsap.utils.toArray<HTMLElement>('.frame, .zone-stage, .spec-shot').forEach((el) => {
    gsap.from(el, {
      clipPath: 'polygon(14% 0%, 100% 0%, 100% 100%, 0% 100%)',
      duration: 0.85,
      ease: EASE,
      scrollTrigger: { trigger: el, start: 'top 82%', once: true },
    });
  });

  document.querySelectorAll<HTMLElement>('.btn-lime, .btn-ink').forEach((btn) => {
    if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    btn.addEventListener('pointermove', (e) => {
      const r = btn.getBoundingClientRect();
      const x = (e.clientX - (r.left + r.width / 2)) * 0.22;
      const y = (e.clientY - (r.top + r.height / 2)) * 0.28;
      gsap.to(btn, { x, y, duration: 0.18, ease: 'power2.out', overwrite: 'auto' });
    });
    btn.addEventListener('pointerleave', () => {
      gsap.to(btn, { x: 0, y: 0, duration: 0.2, ease: 'power2.out', overwrite: 'auto' });
    });
  });
}

let worldReady = false;

export async function ensureBattlefield() {
  const el = document.getElementById('battlefield');
  if (!el) return;
  if (!worldReady) {
    worldReady = true;
    const { mountScrollWorld } = await import('./scroll-world.js');
    mountScrollWorld(el, {
      nav: false,
      atmosphere: false,
      hint: 'Scroll to fly',
      diveScroll: 1.15,
      crossfade: 0.08,
      sections: [
        {
          id: 'reveal', label: 'Overview', still: '/site/promo/reveal.webp',
          clip: '/site/promo/vid/reveal.mp4', clipMobile: '/site/promo/vid/reveal-m.mp4',
          accent: '#85936C', scroll: 1.35, linger: 0.35,
          eyebrow: 'The island', title: 'A living battlefield.',
          body: 'One map. Towns, roads, trees and industry, seen from a camera that only moves forward.',
        },
        {
          id: 'roads', label: 'Roads', still: '/site/promo/roads.webp',
          clip: '/site/promo/vid/roads.mp4', clipMobile: '/site/promo/vid/roads-m.mp4',
          accent: '#85936C', scroll: 1.2, linger: 0.2,
          eyebrow: 'The ground', title: 'Roads, roofs, timber.',
          body: 'The flight stays on the real island: river town, the bridge, wooded roads, then the works.',
        },
        {
          id: 'combat', label: 'Combat', still: '/site/promo/combat.webp',
          clip: '/site/promo/vid/combat.mp4', clipMobile: '/site/promo/vid/combat-m.mp4',
          accent: '#C2410C', scroll: 1.25, linger: 0.28,
          eyebrow: 'The fight', title: 'Every move counts.',
          body: 'Fighters on the same ground you play. Manual or autonomous — same speed, same weapons, no extra powers.',
        },
        {
          id: 'survivor', label: 'Survivor', still: '/site/promo/survivor.webp',
          clip: '/site/promo/vid/survivor.mp4', clipMobile: '/site/promo/vid/survivor-m.mp4',
          accent: '#D5E88B', scroll: 1.4, linger: 0.4,
          eyebrow: 'The end', title: 'Everyone enters. One remains.',
          body: 'The ring is on the ground. Stay inside it. One fighter is left.',
          cta: { primary: { label: 'Play now', href: '/play.html' }, secondary: { label: 'Spectate', href: '/play.html?screen=spectate' } },
        },
      ],
      connectors: [],
    });
  }
  requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
}
