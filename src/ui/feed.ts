// Compact elimination feed: max N lines, each fades after a few seconds. Never stacks across the screen.
import type { FighterState, GameEvent, MatchSnapshot } from '../shared/types';
import { h, frag } from './dom';
import { ICON, weaponSvg } from './icons';

export function fighterById(snap: MatchSnapshot, id: number | null): FighterState | null {
  if (id === null || id < 0) return null;
  const f = snap.fighters[id];
  return f && f.id === id ? f : snap.fighters.find((x) => x.id === id) ?? null;
}

export class Feed {
  readonly el: HTMLElement;
  private items: { el: HTMLElement; t: number }[] = [];
  constructor(public max = 4, private life = 5.5, cls = '') {
    this.el = h('div', { class: 'mr-feed ' + cls, 'aria-live': 'polite' });
  }
  onEvents(evs: GameEvent[], snap: MatchSnapshot, me: number | null) {
    for (const e of evs) {
      if (e.t === 'phase' && e.phase === 'lobby') this.clear();
      if (e.t !== 'elim') continue;
      const v = fighterById(snap, e.victim), k = fighterById(snap, e.killer);
      const name = (f: FighterState | null, cls: string) => h('span', { class: 'mr-feed-name ' + cls + (f && f.id === me ? ' is-me' : '') }, f ? (f.id === me ? 'You' : f.name) : '?');
      const line = h('div', { class: 'mr-feed-line' + (me !== null && (e.victim === me || e.killer === me) ? ' is-mine' : '') });
      if (e.weapon === 'zone' || !k) {
        line.append(name(v, 'is-victim'), h('span', { class: 'mr-feed-verb' }, ' lost to the zone '), frag(ICON.zone));
      } else {
        line.append(name(k, 'is-killer'), e.weapon === 'bite' ? ' bite ' : frag(weaponSvg(e.weapon, 'mr-feed-wpn')), name(v, 'is-victim'));
      }
      this.push(line);
    }
  }
  push(el: HTMLElement) {
    this.el.append(el);
    this.items.push({ el, t: this.life });
    this.trim();
  }
  setMax(n: number) { this.max = n; this.trim(); }
  private trim() { while (this.items.length > this.max) this.items.shift()!.el.remove(); }
  update(dt: number) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i]; it.t -= dt;
      if (it.t < 0.6 && !it.el.classList.contains('is-out')) it.el.classList.add('is-out');
      if (it.t <= 0) { it.el.remove(); this.items.splice(i, 1); }
    }
  }
  clear() { for (const it of this.items) it.el.remove(); this.items.length = 0; }
}
