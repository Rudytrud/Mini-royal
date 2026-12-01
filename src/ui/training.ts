// Training overlay (HUD stays as is): compact step card, step list, marker ring / edge arrow, completion panel.
// Driven by a TrainingLink (src/net/training-types.ts). The card re-renders only on link.onStep; the marker
// pointer is the only per-frame work (two transforms, no allocation beyond worldToScreen's return value).
import type { TrainingLink, TrainingStepState } from '../net/training-types';
import type { AudioManager } from '../audio/audio';
import { h, frag, setText, setStyle, toggle } from './dom';
import { ICON } from './icons';
import { fighterById } from './feed';
import type { UIOptions } from './types';

const CHECK_MS = 1150;
// Touch fire auto-aims (aim assist), so the touch wording for the shooting steps says so.
const TOUCH_TEXT: Partial<Record<TrainingStepState['id'], (scenario: string) => string>> = {
  shoot_dummies: (t) => 'Hold the fire button. Aim assist turns you toward the nearest target dummy.' + (/(Eliminate[^.]*\.)/.exec(t)?.[1] ? ' ' + /(Eliminate[^.]*\.)/.exec(t)![1] : ''),
  bots: (t) => t.replace(/Eliminate all (\d+)!?/, 'Hold fire and aim assist tracks them. Eliminate all $1!'),
}; // how long a finished step's check stays before the next step slides in

export class TrainingOverlay {
  readonly el: HTMLElement;
  private card: HTMLElement; private badge: HTMLElement; private title: HTMLElement; private text: HTMLElement;
  private progress: HTMLElement; private progFill: HTMLElement; private progText: HTMLElement;
  private list: HTMLElement; private listBtn: HTMLElement; private skipBtn: HTMLButtonElement;
  private done: HTMLElement;
  private ring: HTMLElement; private arrow: HTMLElement; private dist: HTMLElement;
  private prevStatus = new Map<string, TrainingStepState['status']>();
  private holdUntil = 0; private holdTimer = 0;
  private listOpen = false;
  private visible = false;

  constructor(private link: TrainingLink, private opts: UIOptions, private touch: boolean, private audio: AudioManager) {
    this.badge = h('span', { class: 'mr-tr-badge' });
    this.title = h('h2', { class: 'mr-tr-title' });
    this.text = h('p', { class: 'mr-tr-text' });
    this.progFill = h('i'); this.progText = h('span');
    this.progress = h('div', { class: 'mr-tr-prog' }, h('div', { class: 'mr-tr-progbar' }, this.progFill), this.progText);
    this.skipBtn = h('button', { class: 'mr-tr-skip', type: 'button', onclick: () => { this.audio.uiClick(); this.link.skipStep(); } }, 'Skip step');
    this.listBtn = h('button', { class: 'mr-iconbtn mr-iconbtn-sm mr-tr-listbtn', type: 'button', 'aria-label': 'Show all steps', 'aria-expanded': 'false', onclick: () => this.toggleList() }, frag(ICON.list));
    const exit = h('button', { class: 'mr-tr-exit', type: 'button', 'aria-label': 'Exit training', onclick: () => this.exit('menu') }, frag(ICON.close), h('span', null, 'Exit'));
    const check = h('div', { class: 'mr-tr-check', 'aria-hidden': 'true', html: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="20"/><path d="m14 24.5 7 7L34.5 17"/></svg>' });
    this.card = h('section', { class: 'mr-tr-card mr-panel mr-interactive', 'aria-live': 'polite', 'aria-label': 'Training step' },
      h('div', { class: 'mr-tr-top' }, this.badge, h('div', { class: 'mr-tr-tools' }, this.listBtn, exit)),
      h('div', { class: 'mr-tr-body' }, check, h('div', { class: 'mr-tr-copy' }, this.title, this.text)),
      h('div', { class: 'mr-tr-foot' }, this.progress, this.skipBtn));
    this.list = h('ol', { class: 'mr-tr-list mr-panel mr-interactive', 'aria-label': 'Training steps' });

    this.done = h('div', { class: 'mr-tr-done mr-interactive', role: 'dialog', 'aria-label': 'Training complete' },
      h('div', { class: 'mr-tr-done-card mr-panel' },
        h('div', { class: 'mr-tr-done-badge', html: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="20"/><path d="m14 24.5 7 7L34.5 17"/></svg>' }),
        h('h2', { class: 'mr-title' }, 'Training complete'),
        h('p', null, 'You know the basics. A real match drops you in with 31 other fighters, humans and AI.'),
        h('div', { class: 'mr-tr-done-actions' },
          h('button', { class: 'mr-slab mr-slab-xl', type: 'button', onclick: () => { this.audio.uiConfirm(); this.exit('play'); } }, h('span', { class: 'mr-slab-in' }, frag(ICON.play), h('span', null, 'Play a real match'))),
          h('button', { class: 'mr-btn', type: 'button', onclick: () => { this.audio.uiClick(); this.link.restart(); } }, frag(ICON.loop), h('span', null, 'Replay training'))),
        h('button', { class: 'mr-tr-menu', type: 'button', onclick: () => this.exit('menu') }, 'Back to menu')));

    this.ring = h('div', { class: 'mr-tr-ring', 'aria-hidden': 'true' }, h('i'), h('i'));
    this.dist = h('b');
    this.arrow = h('div', { class: 'mr-tr-arrow', 'aria-hidden': 'true' }, h('span', { class: 'mr-tr-arrow-head', html: '<svg viewBox="0 0 24 24"><path d="M4 12h13M12 5.5 18.5 12 12 18.5"/></svg>' }), this.dist);

    this.el = h('div', { class: 'mr-tr' + (touch ? ' is-touch' : '') }, this.ring, this.arrow, h('div', { class: 'mr-tr-dock' }, this.card, this.list), this.done);
    link.onStep(() => this.onStep());
    this.onStep(true);
  }

  setVisible(on: boolean) { this.visible = on; toggle(this.el, 'is-on', on); }

  private exit(next: 'menu' | 'play') {
    if (this.opts.onExitTraining) this.opts.onExitTraining(next);
    else location.assign(location.pathname); // no orchestrator hook: back to the plain game page
  }
  private toggleList(open = !this.listOpen) {
    this.listOpen = open;
    toggle(this.list, 'is-open', open); toggle(this.listBtn, 'is-on', open);
    this.listBtn.setAttribute('aria-expanded', String(open));
    this.audio.uiClick();
  }

  private finished(steps: TrainingStepState[], cur: number) {
    return this.link.finished || cur >= steps.length || steps[cur]?.id === 'done';
  }

  private onStep(first = false) {
    const steps = this.link.steps(), cur = this.link.current();
    // a step that just turned 'done' (not skipped) gets the check moment before the next one shows
    let justDone: TrainingStepState | null = null;
    for (const s of steps) {
      const was = this.prevStatus.get(s.id);
      if (!first && s.status === 'done' && was && was !== 'done' && s.id !== 'done') justDone = s;
      this.prevStatus.set(s.id, s.status);
    }
    this.renderList(steps, cur);
    const fin = this.finished(steps, cur);
    if (justDone) {
      this.showStep(justDone, steps, steps.indexOf(justDone));
      toggle(this.card, 'is-complete', false); void this.card.offsetWidth; toggle(this.card, 'is-complete', true);
      setText(this.progText, 'Done'); setStyle(this.progFill, 'transform', 'scaleX(1)'); toggle(this.progress, 'is-hidden', false);
      this.audio.uiConfirm();
      this.holdUntil = performance.now() + CHECK_MS;
      clearTimeout(this.holdTimer);
      this.holdTimer = window.setTimeout(() => this.settle(), CHECK_MS);
      return;
    }
    if (performance.now() < this.holdUntil) return; // settle() will render the latest state
    this.settle(fin);
  }
  private settle(fin?: boolean) {
    const steps = this.link.steps(), cur = this.link.current();
    if (fin === undefined) fin = this.finished(steps, cur);
    const wasComplete = this.card.classList.contains('is-complete');
    toggle(this.card, 'is-complete', false);
    toggle(this.el, 'is-finished', fin);
    if (fin) { if (this.listOpen) this.toggleList(false); return; }
    const s = steps[cur];
    if (!s) return;
    this.showStep(s, steps, cur);
    if (wasComplete) { toggle(this.card, 'is-enter', false); void this.card.offsetWidth; toggle(this.card, 'is-enter', true); }
  }
  private showStep(s: TrainingStepState, steps: TrainingStepState[], idx: number) {
    const total = steps.filter((x) => x.id !== 'done').length;
    setText(this.badge, `Step ${Math.min(idx + 1, total)} / ${total}`);
    setText(this.title, s.title);
    setText(this.text, this.touch ? (TOUCH_TEXT[s.id]?.(s.touch) ?? s.touch) : s.desktop);
    const p = s.progress ?? '';
    toggle(this.progress, 'is-hidden', !p);
    setText(this.progText, p);
    // "1/2 dummies" → fill the little bar; anything else shows as text only
    const m = /(\d+)\s*\/\s*(\d+)/.exec(p);
    setStyle(this.progFill, 'transform', `scaleX(${m ? Math.min(1, +m[1] / Math.max(1, +m[2])) : 0})`);
    toggle(this.progress, 'has-bar', !!m);
  }
  private renderList(steps: TrainingStepState[], cur: number) {
    this.list.innerHTML = '';
    let n = 0;
    for (const [i, s] of steps.entries()) {
      if (s.id === 'done') continue;
      n++;
      const mark = s.status === 'done' ? frag(ICON.check) : s.status === 'skipped' ? h('span', null, '–') : h('span', null, String(n));
      this.list.append(h('li', { class: `mr-tr-li is-${s.status}${i === cur ? ' is-cur' : ''}` }, h('i', null, mark), h('span', null, s.title),
        s.status === 'skipped' ? h('small', null, 'Skipped') : null));
    }
  }

  /** Per frame: marker ring when the target is on screen, edge-clamped arrow when it is not. */
  update() {
    const w2s = this.opts.worldToScreen;
    const target = this.visible && w2s && !this.el.classList.contains('is-finished') ? this.link.marker() : null;
    if (!target || !w2s) { toggle(this.ring, 'is-on', false); toggle(this.arrow, 'is-on', false); return; }
    const p = w2s(target);
    const W = innerWidth, H = innerHeight, m = 56;
    const onScreen = p.visible && p.x > m && p.x < W - m && p.y > m && p.y < H - m;
    toggle(this.ring, 'is-on', onScreen); toggle(this.arrow, 'is-on', !onScreen);
    if (onScreen) { setStyle(this.ring, 'transform', `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`); return; }
    // direction from screen centre; when behind the camera the projection flips, so mirror it
    const cx = W / 2, cy = H / 2;
    let dx = p.x - cx, dy = p.y - cy;
    if (!p.visible && Math.hypot(dx, dy) < Math.min(W, H) * 0.3) { dx = -dx; dy = -dy; }
    if (Math.abs(dx) < 1e-3 && Math.abs(dy) < 1e-3) dy = 1;
    // keep clear of the step card (top), the minimap cluster (right) and the hotbar / thumbs (bottom)
    const left = this.touch ? 70 : 64, right = this.touch ? 190 : 300, top = this.touch ? 96 : 170, bottom = this.touch ? 110 : 170;
    const kx = dx > 0 ? (W - right - cx) / dx : (left - cx) / dx;
    const ky = dy > 0 ? (H - bottom - cy) / dy : (top - cy) / dy;
    const k = Math.min(Math.abs(kx), Math.abs(ky));
    const ax = cx + dx * k, ay = cy + dy * k, ang = Math.atan2(dy, dx);
    setStyle(this.arrow, 'transform', `translate(${ax.toFixed(1)}px, ${ay.toFixed(1)}px)`);
    setStyle(this.arrow, '--a', `${ang.toFixed(3)}rad`);
    const me = fighterById(this.link.latest(), this.link.localFighterId);
    setText(this.dist, me ? `${Math.round(Math.hypot(target.x - me.pos.x, target.z - me.pos.z))} m` : '');
  }

  destroy() { clearTimeout(this.holdTimer); this.el.remove(); }
}
