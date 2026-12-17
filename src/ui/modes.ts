import { ICON } from './icons';
import { MODE_RELEASE, isModePlayable, modeMeta } from '../shared/features';
import { BALANCE } from '../shared/balance';
import type { GameMode, MatchSnapshot } from '../shared/types';
import { h, frag, fmtTime } from './dom';
import type { Ctx } from './screen';

export function modeCards(c: Ctx) {
  const el = h('div', { class: 'mr-modes', role: 'group', 'aria-label': 'Game mode' });
  const buttons = new Map<GameMode, HTMLButtonElement>();
  for (const mode of Object.keys(modeMeta) as GameMode[]) {
    const playable = isModePlayable(mode);
    if (!playable && MODE_RELEASE[mode] === 'hidden') continue;
    const meta = modeMeta[mode];
    const button = h('button', {
      type: 'button', disabled: !playable, title: meta.description,
      onclick: () => {
        if (!isModePlayable(mode) || c.gameMode === mode) return;
        if (!c.queued) c.link.leave();
        c.gameMode = mode;
        c.opts.onGameMode?.(mode);
        sync();
      },
    }, h('b', null, meta.name), h('small', null, playable ? '' : frag(ICON.lock), playable ? '' : meta.tag));
    buttons.set(mode, button);
    el.append(button);
  }
  function sync() {
    for (const [mode, b] of buttons) {
      b.setAttribute('aria-pressed', String(mode === c.gameMode));
      if (!b.disabled) b.lastElementChild!.textContent = mode === c.gameMode ? 'Selected' : 'Select';
    }
  }
  sync();
  return { el, sync };
}

export function teamStatus(s: MatchSnapshot): string {
  if (s.mode === 'solo') return '';
  let teams = 0, count = 0, survivors = 0;
  for (const f of s.fighters) {
    if (!f.alive) continue;
    const bit = 1 << f.teamId;
    if (!(teams & bit)) { count++; teams |= bit; }
    if (f.faction === 'survivor') survivors++;
  }
  if (s.mode === 'squads') return 'Squads left ' + count;
  const time = fmtTime(Math.ceil(BALANCE.apocalypse.durationSeconds - s.time));
  return `Survivors ${survivors} · Infected ${s.aliveCount - survivors} · ${time}`;
}
