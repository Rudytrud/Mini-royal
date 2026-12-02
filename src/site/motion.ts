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

  // The nav stays transform-free. A transform on it would trap the fixed mobile menu.
  // Phones show the hero at full opacity immediately. A from-tween that starts at
  // opacity 0 can stall on iOS and leave the type faded.
  const coarse = matchMedia('(hover: none) and (pointer: coarse)').matches;
  if (coarse) {
    document.querySelectorAll<HTMLElement>('.hero .line > span').forEach((el) => { el.style.transform = 'none'; });
  } else {
    gsap.utils.toArray<HTMLElement>('.hero .line > span').forEach((el, i) => {
      gsap.fromTo(el, { yPercent: 110 }, {
        yPercent: 0, duration: 0.85, delay: 0.12 + i * 0.08, ease: EASE,
        onComplete: () => { el.style.transform = 'none'; },
      });
    });
    gsap.from('.hero .kicker, .hero .tagline, .hero .lede, .hero .btn', {
      y: 16, opacity: 0, duration: 0.5, stagger: 0.05, delay: 0.2, ease: 'power2.out',
      onComplete: () => {
        gsap.set('.hero .kicker, .hero .tagline, .hero .lede, .hero .btn', { clearProps: 'opacity,transform' });
      },
    });
  }

  const heroImg = document.querySelector('.hero-media img');
  if (heroImg) {
    gsap.to(heroImg, {
      yPercent: 4,
      ease: 'none',
      scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: 0.6 },
    });
  }

  // Continuous parallax only. A clip-path "from" tween collapsed these pictures
  // while scrolling and then snapped them back to full size.
  gsap.utils.toArray<HTMLElement>('.frame img, .spec-shot img').forEach((img) => {
    gsap.set(img, { scale: 1.08 });
    gsap.fromTo(img, { yPercent: -2.5 }, {
      yPercent: 2.5,
      ease: 'none',
      scrollTrigger: { trigger: img, start: 'top bottom', end: 'bottom top', scrub: 0.35 },
    });
  });
  if (!coarse) {
    window.setTimeout(() => {
      document.querySelectorAll<HTMLElement>('.hero .line > span').forEach((el) => { el.style.transform = 'none'; });
      gsap.set('.hero .kicker, .hero .tagline, .hero .lede, .hero .btn', { clearProps: 'opacity,transform' });
    }, 1400);
  }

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
          id: 'reveal', label: 'Overview', still: '/site/promo/reveal.webp', stillMobile: '/site/promo/reveal-m.webp',
          accent: '#D5E88B', scroll: 1.15, linger: 0,
          eyebrow: 'The island', title: 'A living battlefield.',
          body: 'One map. Towns, roads, trees and industry, seen from a camera that only moves forward.',
        },
        {
          id: 'roads', label: 'Roads', still: '/site/promo/roads.webp', stillMobile: '/site/promo/roads-m.webp',
          accent: '#D5E88B', scroll: 1.05, linger: 0,
          eyebrow: 'The ground', title: 'Roads, roofs, timber.',
          body: 'The flight stays on the real island: river town, the bridge, wooded roads, then the works.',
        },
        {
          id: 'combat', label: 'Combat', still: '/site/promo/combat.webp', stillMobile: '/site/promo/combat-m.webp',
          accent: '#D5E88B', scroll: 1.05, linger: 0,
          eyebrow: 'The fight', title: 'Every move counts.',
          body: 'Fighters on the same ground you play. Manual or autonomous — same speed, same weapons, no extra powers.',
        },
        {
          id: 'survivor', label: 'Survivor', still: '/site/promo/survivor.webp', stillMobile: '/site/promo/survivor-m.webp',
          accent: '#D5E88B', scroll: 1.15, linger: 0,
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
