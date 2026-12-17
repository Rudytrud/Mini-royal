import { mapCards } from '../maps';
import { winter } from '../../shared/theme';
import { modeCards } from '../modes';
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
  const previewEl = h('div', { class: 'mr-menu-preview' });
  const plateName = h('b'); const plateLine = h('span');
  const plate = h('button', { class: 'mr-plate', type: 'button', onclick: () => c.go('lobby') }, plateName, plateLine, h('em', null, 'Change fighter'));

  const rooms = c.rooms?.panel();
  const modes = modeCards(c);
  const maps = mapCards(c, refresh);
  const edition = h('b', { class: 'mr-edition' }, 'Christmas Edition');

  const el = h('section', { class: 'mr-screen mr-menu' },
    h('div', { class: 'mr-menu-scrim' }),
    h('div', { class: 'mr-menu-left' },
      h('img', { class: 'mr-logo', src: 'brand/logo.svg', alt: 'Zero Sum', draggable: 'false' }),
      h('div', { class: 'mr-menu-nav' },
        rooms?.el, maps.el, play, who,
        h('nav', { class: 'mr-navgrid mr-navtiles', 'aria-label': 'More' },
          nav(ICON.fighter, 'My Fighter', () => c.go('lobby')),
          nav(ICON.eye, 'Watch Live', () => c.go('spectate')),
          nav(ICON.trophy, 'Leaderboard', () => c.go('leaderboard')),
          nav(ICON.gear, 'Settings', () => c.openSettings())),
      ),
    ),
    h('div', { class: 'mr-menu-top' }, edition, status),
    h('div', { class: 'mr-pedestal mr-menu-pedestal' }), previewEl, plate, modes.el,
  );

  let preview: FighterPreviewHandle | void = undefined;
  function refresh() {
    edition.hidden = !winter;
    const m = fighterMeta(c.profile.cosmetics.character);
    setText(plateName, m.name); setText(plateLine, m.line);
    setText(who, `Playing as ${c.profile.name}, ${m.name}, ${c.profile.control === 'ai' ? 'autonomous' : 'manual'} control`);
    if (!preview) preview = (c.opts.mountFighterPreview ?? mountPlaceholder)(previewEl, c.profile.cosmetics);
    else preview.update(c.profile.cosmetics);
    el.style.setProperty('--fa', m.accent);
  }
  let lastStatus = '';
  return {
    el,
    enter() {
      modes.sync();
      maps.sync(); refresh();
      c.audio.setMusic('menu');
    },
    update(_dt: number, s: MatchSnapshot) {
      rooms?.update();
      maps.sync();
      play.disabled = c.rooms?.canPlay === false;
      status.hidden = !!c.rooms && c.profile.online && c.rooms.arena.status !== 'online';
      const st = arenaStatus(c.link, s);
      const key = st.parts.join('|');
      if (key === lastStatus) return;
      lastStatus = key;
      status.innerHTML = '';
      status.append(h('i', { class: 'mr-dot ' + (st.live ? 'is-live' : 'is-off') }), h('b', { class: 'mr-status-main' }, st.parts[0]), h('span', null, st.parts.slice(1).join(' · ')));
    },
  };
}
