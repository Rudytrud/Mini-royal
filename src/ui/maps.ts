import { setMap } from '../shared/theme';
import { h } from './dom';
import type { Ctx } from './screen';

export function mapCards(c: Ctx, refresh: () => void) {
  const el = h('div', { class: 'mr-maps', role: 'group', 'aria-label': 'Map' }, h('b', null, 'Map'));
  let last = '';
  const buttons = (['winter', 'classic'] as const).map(id => {
    const label = id === 'winter' ? 'Winter · Christmas Edition' : 'Classic';
    const button = h('button', {
      type: 'button', 'aria-label': label, 'data-map': id,
      onclick: () => {
        const online = c.rooms?.arena.online;
        if ((online?.latest().map ?? c.profile.map) === id) return;
        if (online) { online.selectMap(id); return; }
        c.profile.map = id;
        c.saveProfile();
        setMap(id);
        if (c.queued) c.join();
        sync();
      },
    }, h('strong', null, id === 'winter' ? 'Winter' : 'Classic'),
    h('small', null, id === 'winter' ? 'Christmas Edition' : 'Golden hour'));
    el.append(button);
    return button;
  });
  function sync() {
    const a = c.rooms?.arena.online;
    const locked = !!a && (!a.owner || a.latest().phase !== 'lobby');
    const map = a?.latest().map ?? c.profile.map;
    const key = map + locked;
    if (key === last) return;
    last = key;
    for (const b of buttons) {
      b.disabled = locked;
      b.title = locked ? 'Map set by room' : '';
      b.setAttribute('aria-pressed', String(b.dataset.map === map));
    }
    refresh();
  }
  return { el, sync };
}
