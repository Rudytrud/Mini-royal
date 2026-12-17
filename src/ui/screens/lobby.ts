import { mapCards } from '../maps';
import { modeCards } from '../modes';
// My Fighter / pre-match lobby (brief §11, §22). Simple: pick fighter, cosmetics, name, control, personality, enter.
import type { MatchSnapshot, Personality } from '../../shared/types';
import { PERSONALITIES } from '../../shared/types';
import { BALANCE } from '../../shared/balance';
import { h, frag, setText, toggle, fmtTime } from '../dom';
import { ICON } from '../icons';
import { FIGHTERS, TINTS, BACKPACKS, PERSONA, fighterMeta } from '../fighters';
import { portraitSvg, mountPlaceholder } from '../portraits';
import { sanitizeName } from '../store';
import type { Ctx, Screen } from '../screen';
import type { FighterPreviewHandle } from '../types';

export function createLobby(c: Ctx): Screen {
  const p = c.profile;
  let preview: FighterPreviewHandle | void = undefined;
  const changed = () => { c.saveProfile(); if (c.queued) c.join(); preview?.update(p.cosmetics); render(); };

  // --- roster
  const cards = FIGHTERS.map((f) => {
    const b = h('button', { class: 'mr-fcard', type: 'button', style: `--fc:${f.color};--fa:${f.accent}`, 'aria-label': f.name,
      onclick: () => { c.audio.uiClick(); p.cosmetics.character = f.id; changed(); } });
    b.append(frag(portraitSvg(f.id)), h('span', null, f.name.split(' · ')[0]));
    return b;
  });
  const roster = h('div', { class: 'mr-roster' }, ...cards);

  // --- preview + cosmetics
  const previewEl = h('div', { class: 'mr-lobby-preview' });
  const fName = h('h2', { class: 'mr-fname' }); const fLine = h('p', { class: 'mr-fline' });
  const tints = TINTS.map((t, i) => h('button', { class: 'mr-swatch', type: 'button', title: t.name, 'aria-label': `Outfit: ${t.name}`, style: `--sw:${t.swatch}`,
    onclick: () => { c.audio.uiClick(); p.cosmetics.tint = i; changed(); } }));
  const tintName = h('span', { class: 'mr-dim' });
  const bpName = h('b');
  const bpStep = (d: number) => () => { c.audio.uiClick(); p.cosmetics.backpack = (p.cosmetics.backpack + d + BACKPACKS.length) % BACKPACKS.length; changed(); };
  const bpPrev = h('button', { class: 'mr-iconbtn mr-iconbtn-sm', type: 'button', 'aria-label': 'Previous backpack', onclick: bpStep(-1) }); bpPrev.append(frag(ICON.prev));
  const bpNext = h('button', { class: 'mr-iconbtn mr-iconbtn-sm', type: 'button', 'aria-label': 'Next backpack', onclick: bpStep(1) }); bpNext.append(frag(ICON.next));
  const cosm = h('div', { class: 'mr-cosm mr-panel' },
    h('div', { class: 'mr-cosm-row' }, h('label', null, 'Outfit', tintName), h('div', { class: 'mr-swatches' }, ...tints)),
    h('div', { class: 'mr-cosm-row' }, h('label', null, 'Backpack'), h('div', { class: 'mr-stepper' }, bpPrev, bpName, bpNext)),
    h('small', { class: 'mr-dim mr-helper' }, 'Cosmetic only. Every fighter has identical speed, health and hitbox.'));
  const centre = h('div', { class: 'mr-lobby-centre' }, h('div', { class: 'mr-pedestal' }), previewEl, h('div', { class: 'mr-lobby-id' }, fName, fLine), cosm);

  // --- config column: name plate (tap the pencil to edit), control tiles, personality tiles
  const nameText = h('b', { class: 'mr-np-name' });
  const nameIn = h('input', { class: 'mr-input mr-np-input', type: 'text', maxlength: 16, autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Display name' }) as HTMLInputElement;
  const nameHint = h('small', { class: 'mr-np-hint' }, '2–16 letters, numbers, space, _ - .');
  const editBtn = h('button', { class: 'mr-np-edit', type: 'button', 'aria-label': 'Edit display name' }); editBtn.append(frag(ICON.edit));
  const plate = h('div', { class: 'mr-nameplate' }, h('span', { class: 'mr-np-tag' }, 'Display name'), h('div', { class: 'mr-np-row' }, nameText, nameIn, editBtn), nameHint);
  let editing = false;
  const setEditing = (on: boolean) => {
    editing = on; toggle(plate, 'is-editing', on);
    editBtn.innerHTML = ''; editBtn.append(frag(on ? ICON.check : ICON.edit));
    editBtn.setAttribute('aria-label', on ? 'Save display name' : 'Edit display name');
    if (on) { nameIn.value = p.name; nameIn.focus(); nameIn.select(); }
    else { nameIn.value = p.name; toggle(nameIn, 'is-bad', false); setText(nameText, p.name); setText(nameHint, '2–16 letters, numbers, space, _ - .'); }
  };
  editBtn.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus so blur does not fire first
  editBtn.addEventListener('click', () => { c.audio.uiClick(); setEditing(!editing); });
  nameText.addEventListener('click', () => { if (!editing) setEditing(true); });
  nameIn.addEventListener('input', () => {
    const clean = nameIn.value.replace(/[^A-Za-z0-9 _.-]/g, '').slice(0, 16);
    if (clean !== nameIn.value) nameIn.value = clean;
    const ok = sanitizeName(clean);
    toggle(nameIn, 'is-bad', !ok); setText(nameHint, ok ? '2–16 letters, numbers, space, _ - .' : 'Use at least 2 allowed characters');
    if (ok) { p.name = ok; c.saveProfile(); }
  });
  nameIn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); setEditing(false); } });
  nameIn.addEventListener('blur', () => { if (editing) setEditing(false); });

  const seg = (val: 'manual' | 'ai', icon: string, label: string, sub: string) => {
    const b = h('button', { class: 'mr-ctile', type: 'button', role: 'radio', onclick: () => { c.audio.uiClick(); p.control = val; changed(); } },
      h('span', { class: 'mr-ctile-ico' }, frag(icon)), h('b', null, label), h('small', null, sub));
    b.dataset.v = val; return b;
  };
  const ctrlHint = h('small', { class: 'mr-dim mr-ctrl-hint' });
  const ctrl = h('div', { class: 'mr-ctiles', role: 'radiogroup', 'aria-label': 'Control mode' }, seg('manual', ICON.hand, 'Manual', 'You play'), seg('ai', ICON.bot, 'Autonomous', 'AI plays for you'));
  const persona = h('div', { class: 'mr-pchips', role: 'radiogroup', 'aria-label': 'AI personality' },
    ...PERSONALITIES.map((k: Personality) => {
      const b = h('button', { class: 'mr-pchip', type: 'button', role: 'radio', title: PERSONA[k].name, 'aria-label': PERSONA[k].name, onclick: () => { c.audio.uiClick(); p.personality = k; changed(); } },
        h('span', { class: 'mr-pchip-ico' }, frag(ICON[PERSONA[k].icon])), h('span', { class: 'mr-pchip-name' }, PERSONA[k].name));
      b.dataset.v = k; return b;
    }));
  const personaDesc = h('p', { class: 'mr-pdesc' });
  const enter = h('button', { class: 'mr-slab mr-enter', type: 'button', onclick: () => {
    if (c.queued) { c.link.leave(); c.queued = false; c.audio.uiClick(); }
    else { c.join(); c.audio.uiConfirm(); }
    render();
  } }, h('span', { class: 'mr-slab-in' }));
  const requeue = h('input', { type: 'checkbox' }) as HTMLInputElement;
  requeue.addEventListener('change', () => { p.autoRequeue = requeue.checked; c.saveProfile(); });

  const rooms = c.rooms?.panel();
  const modes = modeCards(c);
  const maps = mapCards(c, () => { preview?.update(p.cosmetics); render(); });
  const config = h('div', { class: 'mr-lobby-config mr-panel' }, rooms?.el, maps.el, modes.el,
    plate,
    h('div', { class: 'mr-field' }, h('span', null, 'Control mode'), ctrl, ctrlHint),
    h('div', { class: 'mr-field' }, h('span', null, 'AI personality'), persona, personaDesc),
  );

  // --- header + match bar
  const back = h('button', { class: 'mr-back', type: 'button', onclick: () => { c.audio.uiClick(); c.go('menu'); } }); back.append(frag(ICON.back), h('span', null, 'Menu'));
  const cd = h('b', { class: 'mr-cd' }); const cdLabel = h('span');
  const humans = h('b'); let humansLbl: HTMLElement; const filled = h('b'); const queueState = h('span', { class: 'mr-queue' });
  const matchbar = h('div', { class: 'mr-matchbar mr-panel' },
    h('div', { class: 'mr-mb-cd' }, cdLabel, cd),
    h('div', { class: 'mr-mb-stat mr-mb-help' }, frag(ICON.users), humans, (humansLbl = h('span', null, 'humans confirmed'))),
    h('div', { class: 'mr-mb-stat mr-mb-help' }, frag(ICON.bot), filled, h('span', null, 'AI fighters fill the rest')),
    queueState);
  const foot = h('div', { class: 'mr-lobby-foot' }, enter, h('label', { class: 'mr-check' }, requeue, h('span', null, 'Join every next match automatically')));

  const el = h('section', { class: 'mr-screen mr-lobby' },
    h('div', { class: 'mr-lobby-scrim' }),
    h('header', { class: 'mr-lobby-head' }, back, h('h1', { class: 'mr-title' }, 'My Fighter'), matchbar),
    h('div', { class: 'mr-lobby-body' }, h('div', { class: 'mr-lobby-roster mr-panel' }, h('h3', { class: 'mr-h3' }, 'Fighter'), roster), centre, config),
    foot);

  function render() {
    const m = fighterMeta(p.cosmetics.character);
    cards.forEach((b, i) => {
      b.setAttribute('aria-label', FIGHTERS[i].name);
      b.style.setProperty('--fa', FIGHTERS[i].accent);
      toggle(b, 'is-sel', FIGHTERS[i].id === m.id);
      b.setAttribute('aria-pressed', String(FIGHTERS[i].id === m.id));
    });
    setText(fName, m.name); setText(fLine, m.line);
    el.style.setProperty('--fc', m.color); el.style.setProperty('--fa', m.accent);
    tints.forEach((b, i) => {
      toggle(b, 'is-sel', i === p.cosmetics.tint);
      b.title = TINTS[i].name;
      b.setAttribute('aria-label', 'Outfit: ' + b.title);
      b.style.setProperty('--sw', TINTS[i].swatch);
    });
    setText(tintName, TINTS[p.cosmetics.tint]?.name ?? ''); setText(bpName, BACKPACKS[p.cosmetics.backpack] ?? 'None');
    setText(ctrlHint, p.control === 'ai' ? 'AI plays your fighter. Take over any time in the match.' : 'You play. Hand over to AI any time in the match.');
    ctrl.querySelectorAll<HTMLElement>('.mr-ctile').forEach((b) => { const on = b.dataset.v === p.control; toggle(b, 'is-sel', on); b.setAttribute('aria-checked', String(on)); });
    persona.querySelectorAll<HTMLElement>('.mr-pchip').forEach((b) => { const on = b.dataset.v === p.personality; toggle(b, 'is-sel', on); b.setAttribute('aria-checked', String(on)); });
    personaDesc.innerHTML = `<b>${PERSONA[p.personality].name}</b> ${PERSONA[p.personality].line}`;
    const inner = enter.firstElementChild as HTMLElement;
    inner.innerHTML = c.queued ? `${ICON.close}<span>Leave queue</span>` : `${ICON.play}<span>Enter next match</span>`;
    toggle(enter, 'is-queued', c.queued);
    requeue.checked = p.autoRequeue;
    if (!editing) { setText(nameText, p.name); nameIn.value = p.name; }
  }

  let lastKey = '';
  return {
    el,
    enter() {
      modes.sync(); maps.sync();
      render();
      if (!preview) preview = (c.opts.mountFighterPreview ?? mountPlaceholder)(previewEl, p.cosmetics);
      else preview.update(p.cosmetics);
      c.audio.setMusic('menu');
    },
    update(_dt: number, s: MatchSnapshot) {
      rooms?.update();
      maps.sync();
      enter.disabled = c.rooms?.canPlay === false;
      if (enter.classList.contains('is-queued') !== c.queued) render();
      const inLobby = s.phase === 'lobby';
      const k = `${s.phase}|${Math.ceil(s.phaseTime)}|${s.humanCount}|${s.aliveCount}|${c.queued}`;
      if (k === lastKey) return; lastKey = k;
      if (inLobby) { setText(cdLabel, `Match ${s.matchNumber} starts in`); setText(cd, fmtTime(s.phaseTime)); }
      else if (s.phase === 'prep' || s.phase === 'deploy') { setText(cdLabel, `Match ${s.matchNumber}`); setText(cd, 'Deploying'); }
      else if (s.phase === 'battle' || s.phase === 'final') { setText(cdLabel, `Match ${s.matchNumber} in progress`); setText(cd, `${s.aliveCount} alive`); }
      else { setText(cdLabel, 'Next match in'); setText(cd, fmtTime(s.phaseTime + BALANCE.match.lobby)); }
      // Counts only from the snapshot: during lobby they are the confirmed participants for the next match.
      const hc = s.humanCount;
      setText(humans, inLobby ? String(hc) : '–'); setText(humansLbl, inLobby && hc === 1 ? 'human confirmed' : 'humans confirmed'); setText(filled, inLobby ? String(BALANCE.fighters - hc) : '–');
      const qk = `${c.queued}|${inLobby}`;
      if (queueState.dataset.k !== qk) {
        queueState.dataset.k = qk;
        queueState.innerHTML = c.queued
          ? `<i></i><span class="mr-q-long">${inLobby ? 'Queued for this match' : 'Queued for the next match'}</span><span class="mr-q-short">Queued</span>`
          : '<span class="mr-q-long">Not queued</span><span class="mr-q-short">Not queued</span>';
      }
      toggle(queueState, 'is-on', c.queued);
    },
  };
}
