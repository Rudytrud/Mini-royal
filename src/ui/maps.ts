import { setMap } from '../shared/theme';
import { h } from './dom';
import type { Ctx } from './screen';

export function mapCards(c: Ctx, refresh: () => void) {
  const el = h('div', { class: 'mr-maps', role: 'group', 'aria-label': 'Map' }, h('b', null, 'Map'));
  const buttons = (['winter', 'classic'] as const).map(id => {
    const label = id === 'winter' ? 'Winter · Christmas Edition' : 'Classic';
    const button = h('button', {
      type: 'button', 'aria-label': label, 'data-map': id,
      onclick: () => {
        if (c.profile.map === id) return;
        c.profile.map = id;
        c.saveProfile();
        setMap(id);
        if (c.queued) c.join();
        sync();
        refresh();
      },
    }, h('strong', null, id === 'winter' ? 'Winter' : 'Classic'),
    h('small', null, id === 'winter' ? 'Christmas Edition' : 'Golden hour'));
    el.append(button);
    return button;
  });
  function sync() {
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.map === c.profile.map));
  }
  return { el, sync };
}
