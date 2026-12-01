// Settings overlay. Opening it never pauses the shared match.
import type { Quality } from '../../render/contracts';
import { h, frag, setText, toggle } from '../dom';
import { ICON } from '../icons';
import { ACTION_LABEL, DEFAULT_BINDINGS, keyLabel, defaultSettings, type Action } from '../store';
import type { Ctx } from '../screen';

export function createSettings(c: Ctx, onClose: () => void) {
  const s = c.settings;
  const apply = () => { c.audio.setVolumes(s); c.saveSettings(); };

  const q = (v: Quality, label: string, sub: string) => {
    const b = h('button', { class: 'mr-seg-btn', type: 'button', role: 'radio', onclick: () => { s.quality = v; c.opts.onQualityChange?.(v); apply(); c.audio.uiClick(); render(); } }, h('span', null, h('b', null, label), h('small', null, sub)));
    b.dataset.v = v; return b;
  };
  const quality = h('div', { class: 'mr-seg mr-seg-3', role: 'radiogroup', 'aria-label': 'Graphics preset' },
    q('low', 'Low', 'Phones, older laptops'), q('medium', 'Medium', 'Balanced'), q('high', 'High', 'Shadows, detail'));

  const sliders: { key: keyof typeof s; out: HTMLElement; input: HTMLInputElement; fmt: (v: number) => string }[] = [];
  const slider = (key: 'master' | 'music' | 'sfx' | 'ui' | 'aimAssist' | 'touchSensitivity', label: string, min: number, max: number, step: number, fmt: (v: number) => string) => {
    const input = h('input', { type: 'range', min, max, step, 'aria-label': label }) as HTMLInputElement;
    const out = h('output');
    input.addEventListener('input', () => { (s[key] as number) = +input.value; setText(out, fmt(+input.value)); input.style.setProperty('--p', String((+input.value - min) / (max - min))); apply(); });
    input.addEventListener('change', () => c.audio.uiClick());
    sliders.push({ key, out, input, fmt });
    return h('label', { class: 'mr-slider' }, h('span', null, label), input, out);
  };
  const pct = (v: number) => Math.round(v * 100) + '%';
  // aim assist: four clear steps instead of a slider (stored as the same 0..1 strength the input layer reads)
  const ASSIST: [number, string][] = [[0, 'Off'], [0.25, 'Low'], [0.5, 'Standard'], [0.85, 'High']];
  const assist = h('div', { class: 'mr-seg mr-seg-4 mr-seg-assist', role: 'radiogroup', 'aria-label': 'Aim assist (touch)' },
    ...ASSIST.map(([v, label]) => {
      const b = h('button', { class: 'mr-seg-btn', type: 'button', role: 'radio', onclick: () => { s.aimAssist = v; apply(); c.audio.uiClick(); render(); } }, h('b', null, label));
      b.dataset.v = String(v); return b;
    }));
  const assistSel = () => ASSIST.reduce((best, a) => (Math.abs(a[0] - s.aimAssist) < Math.abs(best[0] - s.aimAssist) ? a : best))[0];

  const binds = h('div', { class: 'mr-binds' });
  let rebinding: Action | null = null;
  const onKey = (e: KeyboardEvent | MouseEvent) => {
    if (!rebinding) return;
    e.preventDefault(); e.stopPropagation();
    const code = e instanceof KeyboardEvent ? e.code : 'Mouse' + e.button;
    if (!(e instanceof KeyboardEvent && code === 'Escape' && rebinding !== 'menu')) {
      for (const k in s.bindings) if (s.bindings[k as Action] === code) s.bindings[k as Action] = '';
      s.bindings[rebinding] = code;
    }
    rebinding = null; apply(); renderBinds();
    window.removeEventListener('keydown', onKey, true); window.removeEventListener('mousedown', onKey, true);
  };
  function renderBinds() {
    binds.innerHTML = '';
    (Object.keys(ACTION_LABEL) as Action[]).forEach((a) => {
      const btn = h('button', { class: 'mr-key' + (rebinding === a ? ' is-wait' : '') + (!s.bindings[a] ? ' is-unset' : ''), type: 'button', 'data-rebinding': rebinding === a ? '1' : null,
        onclick: (ev: Event) => {
          ev.stopPropagation(); rebinding = a; renderBinds();
          setTimeout(() => { window.addEventListener('keydown', onKey, true); window.addEventListener('mousedown', onKey, true); }, 0);
        } }, rebinding === a ? 'Press a key' : s.bindings[a] ? keyLabel(s.bindings[a]) : 'Unbound');
      binds.append(h('div', { class: 'mr-bind' }, h('span', null, ACTION_LABEL[a]), btn));
    });
  }

  const close = h('button', { class: 'mr-iconbtn', type: 'button', 'aria-label': 'Close settings', onclick: () => onClose() }); close.append(frag(ICON.close));
  const reset = h('button', { class: 'mr-btn', type: 'button', onclick: () => { const d = defaultSettings(); Object.assign(s, d, { bindings: { ...DEFAULT_BINDINGS } }); c.opts.onQualityChange?.(s.quality); apply(); render(); } }, 'Reset to defaults');
  const note = h('p', { class: 'mr-settings-note' }, frag(ICON.clock), h('span', null, 'The match keeps running while this is open.'));

  const panel = h('div', { class: 'mr-settings mr-panel mr-interactive', role: 'dialog', 'aria-label': 'Settings' },
    h('header', null, h('h2', { class: 'mr-title' }, 'Settings'), note, close),
    h('div', { class: 'mr-settings-body' },
      h('section', { class: 'mr-panel mr-set-card' },
        h('h3', { class: 'mr-h3' }, 'Graphics'), quality,
        h('h3', { class: 'mr-h3' }, 'Aim and touch'),
        h('div', { class: 'mr-set-row' }, h('span', null, 'Aim assist (touch)'), assist),
        slider('touchSensitivity', 'Joystick sensitivity', 0.5, 1.5, 0.05, (v) => v.toFixed(2) + '×')),
      h('section', { class: 'mr-panel mr-set-card' },
        h('h3', { class: 'mr-h3' }, 'Audio'),
        slider('master', 'Master', 0, 1, 0.01, pct), slider('music', 'Music', 0, 1, 0.01, pct), slider('sfx', 'Effects', 0, 1, 0.01, pct), slider('ui', 'Interface', 0, 1, 0.01, pct), reset),
      h('section', { class: 'mr-panel mr-set-card mr-binds-sec' }, h('h3', { class: 'mr-h3' }, 'Key bindings'), h('p', { class: 'mr-dim mr-binds-hint' }, 'Click a key, then press the new one.'), binds)));
  const el = h('div', { class: 'mr-modal', onclick: (e: Event) => { if (e.target === el) onClose(); } }, panel);

  function render() {
    quality.querySelectorAll<HTMLElement>('.mr-seg-btn').forEach((b) => { const on = b.dataset.v === s.quality; toggle(b, 'is-sel', on); b.setAttribute('aria-checked', String(on)); });
    const av = assistSel();
    assist.querySelectorAll<HTMLElement>('.mr-seg-btn').forEach((b) => { const on = +b.dataset.v! === av; toggle(b, 'is-sel', on); b.setAttribute('aria-checked', String(on)); });
    for (const sl of sliders) {
      const v = s[sl.key] as number; sl.input.value = String(v); setText(sl.out, sl.fmt(v));
      sl.input.style.setProperty('--p', String((v - +sl.input.min) / (+sl.input.max - +sl.input.min)));
    }
    renderBinds();
  }
  return { el, render };
}
