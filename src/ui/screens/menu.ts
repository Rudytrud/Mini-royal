// Main menu (brief §21). World stays visible behind; Play is the dominant element.
import type { MatchSnapshot } from '../../shared/types';
import { h, frag, setText } from '../dom';
import { ICON } from '../icons';
import { fighterMeta } from '../fighters';
import { mountPlaceholder } from '../portraits';
import { arenaStatus, type Ctx, type Screen } from '../screen';
import type { FighterPreviewHandle } from '../types';

export function createMenu(c: Ctx): Screen {
  const status = h('div', { class: 'mr-status' });
  const who = h('span', { class: 'mr-play-sub' });
  const play = h('button', { class: 'mr-slab mr-play', type: 'button', onclick: () => { c.audio.uiConfirm(); c.join(); c.go('lobby'); } },
    h('span', { class: 'mr-slab-in' }, frag(ICON.play), h('span', { class: 'mr-play-label' }, 'Play')));
  const nav = (icon: string, label: string, on: () => void, extra = '') =>
    h('button', { class: 'mr-navbtn ' + extra, type: 'button', onclick: () => { c.audio.uiClick(); on(); }, onmouseenter: () => c.audio.uiHover() }, frag(icon), h('span', null, label));
  const wallet = h('button', { class: 'mr-wallet', type: 'button', 'aria-disabled': 'true', title: 'Connect wallet: coming soon. Guests can play without one.', 'aria-label': 'Connect wallet (coming soon)' },
    frag(ICON.wallet), h('em', null, 'Soon'));

  const previewEl = h('div', { class: 'mr-menu-preview' });
  const plateName = h('b'); const plateLine = h('span');
  const plate = h('button', { class: 'mr-plate', type: 'button', onclick: () => c.go('lobby') }, plateName, plateLine, h('em', null, 'Change fighter'));

  const facts = h('ul', { class: 'mr-facts mr-facts-strip' },
    h('li', null, frag(ICON.users), h('b', null, '32'), h('span', null, 'fighters a match')),
    h('li', null, frag(ICON.clock), h('b', null, '5 min'), h('span', null, 'per match')),
    h('li', null, frag(ICON.bot), h('b', null, 'Humans + AI'), h('span', null, 'in every match')));

  const el = h('section', { class: 'mr-screen mr-menu' },
    h('div', { class: 'mr-menu-scrim' }),
    h('div', { class: 'mr-menu-left' },
      h('img', { class: 'mr-logo', src: 'brand/logo.svg', alt: 'Mini Royale', draggable: 'false' }),
      h('div', { class: 'mr-menu-nav' },
        play, who,
        h('nav', { class: 'mr-navgrid mr-navtiles', 'aria-label': 'More' },
          nav(ICON.fighter, 'My Fighter', () => c.go('lobby')),
          nav(ICON.eye, 'Watch Live', () => c.go('spectate')),
          nav(ICON.trophy, 'Leaderboard', () => c.go('leaderboard')),
          nav(ICON.gear, 'Settings', () => c.openSettings())),
      ),
    ),
    h('div', { class: 'mr-menu-top' }, status, wallet),
    h('div', { class: 'mr-pedestal mr-menu-pedestal' }), previewEl, plate, facts,
  );

  let preview: FighterPreviewHandle | void = undefined;
  let lastStatus = '';
  return {
    el,
    enter() {
      const m = fighterMeta(c.profile.cosmetics.character);
      setText(plateName, m.name); setText(plateLine, m.line);
      setText(who, `Playing as ${c.profile.name}, ${m.name}, ${c.profile.control === 'ai' ? 'autonomous' : 'manual'} control`);
      if (!preview) preview = (c.opts.mountFighterPreview ?? mountPlaceholder)(previewEl, c.profile.cosmetics);
      else preview.update(c.profile.cosmetics);
      el.style.setProperty('--fa', m.accent);
      c.audio.setMusic('menu');
    },
    update(_dt: number, s: MatchSnapshot) {
      const st = arenaStatus(c.link, s);
      const key = st.parts.join('|');
      if (key === lastStatus) return;
      lastStatus = key;
      status.innerHTML = '';
      status.append(h('i', { class: 'mr-dot ' + (st.live ? 'is-live' : 'is-off') }), h('b', { class: 'mr-status-main' }, st.parts[0]), h('span', null, st.parts.slice(1).join(' · ')));
    },
  };
}
