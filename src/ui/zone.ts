// Zone timer: ONE component used by the HUD, spectate and broadcast so all three read identically.
import type { ZoneState } from '../shared/types';
import { BALANCE } from '../shared/balance';
import { h, frag, setText, setStyle, toggle, fmtTime } from './dom';
import { ICON } from './icons';

export class ZoneTimer {
  readonly el: HTMLElement;
  private label = h('span', { class: 'mr-zone-label' });
  private time = h('b', { class: 'mr-zone-time' });
  private bar = h('i');
  constructor(extra = '') {
    this.el = h('div', { class: 'mr-zone ' + extra }, frag(ICON.zone), this.label, this.time, h('div', { class: 'mr-zone-bar' }, this.bar));
  }
  update(z: ZoneState, blizzard = false) {
    setText(this.label, blizzard ? (z.shrinking ? 'Whiteout Blizzard' : 'Blizzard in') : z.shrinking ? 'Zone closing' : z.nextRadius < z.radius - 0.5 ? 'Zone moves in' : 'Final zone');
    setText(this.time, fmtTime(z.timeToNext));
    const st = BALANCE.zone.stages[Math.min(z.stage, BALANCE.zone.stages.length - 1)];
    const total = z.shrinking ? st.shrink : blizzard && z.stage === 0 ? BALANCE.apocalypse.firstWait : st.wait;
    setStyle(this.bar, 'transform', `scaleX(${total > 0 ? Math.max(0, Math.min(1, 1 - z.timeToNext / total)) : 1})`);
    toggle(this.el, 'is-warn', z.shrinking || z.timeToNext < 10);
  }
}
