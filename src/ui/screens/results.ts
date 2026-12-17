// Match results (brief §26): cinematic winner card, your result, auto-advance countdown. Only real snapshot data.
import type { FighterState, MatchSnapshot } from '../../shared/types';
import { BALANCE } from '../../shared/balance';
import { h, frag, setText, setStyle, fmtTime } from '../dom';
import { ICON } from '../icons';
import { fighterMeta } from '../fighters';
import { mountPlaceholder } from '../portraits';
import { fighterById } from '../feed';
import type { Ctx, Screen } from '../screen';
import type { FighterPreviewHandle } from '../types';

const survived = (f: FighterState, s: MatchSnapshot) => (f.eliminatedAt >= 0 ? f.eliminatedAt : s.time);
const ctrlBadge = (f: FighterState) => f.owner === 'human'
  ? `<span class="mr-badge is-human">${ICON.fighter}Human${f.control === 'ai' ? ' · AI-controlled' : ''}</span>`
  : `<span class="mr-badge is-ai">${ICON.bot}AI fighter</span>`;

export function createResults(c: Ctx): Screen {
  const previewEl = h('div', { class: 'mr-res-preview' });
  const winBox = h('div', { class: 'mr-res-win' });
  const mine = h('div', { class: 'mr-res-mine mr-panel' });
  const cdTime = h('b'); const cdFill = h('i');
  const next = h('button', { class: 'mr-slab mr-res-next', type: 'button', onclick: () => { c.audio.uiConfirm(); c.go('lobby'); } }, h('span', { class: 'mr-slab-in' }, frag(ICON.play), h('span', null, 'Next match')));
  const menu = h('button', { class: 'mr-btn mr-res-sec', type: 'button', onclick: () => c.go('menu') }, frag(ICON.back), h('span', null, 'Main menu'));
  const share = h('button', { class: 'mr-btn mr-res-sec', type: 'button', onclick: () => shareImage() }, frag(ICON.download), h('span', null, 'Save image'));
  const el = h('section', { class: 'mr-screen mr-results' },
    h('div', { class: 'mr-res-scrim' }),
    h('div', { class: 'mr-res-stage' }, h('div', { class: 'mr-res-rays' }), h('div', { class: 'mr-res-confetti' }), h('div', { class: 'mr-pedestal mr-res-pedestal' }), previewEl, winBox),
    h('aside', { class: 'mr-res-side' }, mine,
      h('div', { class: 'mr-res-cd mr-panel' }, h('span', null, 'Next match in'), cdTime, h('div', { class: 'mr-res-track' }, cdFill)),
      next, h('div', { class: 'mr-res-links' }, menu, share)));

  let preview: FighterPreviewHandle | void = undefined;
  let key = '';
  let snapRef: MatchSnapshot | null = null;

  function winnerName(s: MatchSnapshot, name: string) {
    if (s.mode === 'squads') return 'Squad ' + ((s.winnerTeam ?? 0) + 1);
    if (s.mode === 'apocalypse') return s.winnerTeam ? 'Horde' : 'Survivors';
    return name;
  }

  function render(s: MatchSnapshot) {
    const w = fighterById(s, s.winner);
    winBox.innerHTML = '';
    if (w) {
      const m = fighterMeta(w.cosmetics.character);
      el.style.setProperty('--fc', m.color); el.style.setProperty('--fa', m.accent);
      winBox.append(
        h('div', { class: 'mr-res-kicker' }, frag(ICON.crown), h('span', null, `Match ${s.matchNumber} winner`)),
        h('h1', { class: 'mr-res-name' }, winnerName(s, w.name)),
        h('div', { class: 'mr-res-meta', html: `<span class="mr-res-char">${m.name}</span>${ctrlBadge(w)}` }),
        h('dl', { class: 'mr-stats mr-stats-xl' },
          h('div', null, h('dt', null, 'Eliminations'), h('dd', null, String(w.kills))),
          h('div', null, h('dt', null, 'Survived'), h('dd', null, fmtTime(survived(w, s)))),
          h('div', null, h('dt', null, 'Damage'), h('dd', null, String(Math.round(w.damageDealt))))));
      if (s.mode !== 'solo') winBox.append(h('p', { class: 'mr-dim' }, 'Featured fighter · ' + w.name));
      if (s.mode === 'squads') {
        const places = new Array<string>(8);
        for (const f of s.fighters) places[f.placement - 1] = '#' + f.placement + ' Squad ' + (f.teamId + 1);
        winBox.append(h('p', { class: 'mr-standings' }, places.join('  ·  ')));
      }
      if (!preview) preview = (c.opts.mountFighterPreview ?? mountPlaceholder)(previewEl, w.cosmetics); else preview.update(w.cosmetics);
    } else {
      winBox.append(h('div', { class: 'mr-res-kicker' }, h('span', null, `Match ${s.matchNumber}`)), h('h1', { class: 'mr-res-name' }, 'Match over'), h('p', { class: 'mr-dim' }, 'Waiting for the final result.'));
    }
    if (!c.link.offline) winBox.append(h('p', { class: 'mr-dim' }, 'Live arena · Online'));
    const me = fighterById(s, c.link.localFighterId);
    mine.innerHTML = '';
    if (me) {
      const won = me.teamId === s.winnerTeam;
      mine.append(h('h3', { class: 'mr-h3' }, won ? 'You won' : 'Your result'),
        h('div', { class: 'mr-res-place' }, h('b', null, `#${won ? 1 : me.placement || '–'}`), h('span', null, s.mode === 'squads' ? 'of 8 squads' : s.mode === 'apocalypse' ? 'of 2 factions' : `of ${s.fighters.length}`)),
        h('dl', { class: 'mr-stats mr-stats-sm' },
          h('div', null, h('dt', null, 'Elims'), h('dd', null, String(me.kills))),
          h('div', null, h('dt', null, 'Survived'), h('dd', null, fmtTime(survived(me, s)))),
          h('div', null, h('dt', null, 'Damage'), h('dd', null, me.damageDealt >= 1 ? String(Math.round(me.damageDealt)) : '–'))));
    } else {
      mine.append(h('h3', { class: 'mr-h3' }, 'You watched this match'), h('p', { class: 'mr-dim' }, 'Enter the next match from the lobby to get your own result.'));
    }
  }

  function shareImage() {
    const s = snapRef; if (!s) return;
    const w = fighterById(s, s.winner); if (!w) return;
    const cv = document.createElement('canvas'); cv.width = 1200; cv.height = 630;
    const g = cv.getContext('2d')!;
    const gr = g.createLinearGradient(0, 0, 1200, 630); gr.addColorStop(0, '#1E3A8A'); gr.addColorStop(1, '#0F172A');
    g.fillStyle = gr; g.fillRect(0, 0, 1200, 630);
    const logo = new Image();
    logo.onload = () => {
      g.drawImage(logo, 60, 50, 300, 300 * (logo.height / logo.width || 0.62));
      g.fillStyle = '#FFC107'; g.font = '800 40px "Barlow Condensed"'; g.fillText(`MATCH ${s.matchNumber} WINNER`, 60, 330);
      g.fillStyle = '#fff'; g.font = '800 110px "Barlow Condensed"'; g.fillText(winnerName(s, w.name), 60, 440);
      g.fillStyle = '#E2E8F0'; g.font = '600 34px Barlow';
      g.fillText(`${fighterMeta(w.cosmetics.character).name} · ${w.owner === 'human' ? 'Human' : 'AI fighter'} · ${w.kills} eliminations · survived ${fmtTime(survived(w, s))}`, 60, 510);
      g.fillStyle = '#94A3B8'; g.font = '500 24px Barlow'; g.fillText(c.link.offline ? 'Offline arena result' : 'Live arena · Online', 60, 570);
      const a = document.createElement('a'); a.download = `zero-sum-match-${s.matchNumber}.png`; a.href = cv.toDataURL('image/png'); a.click();
    };
    logo.src = 'brand/logo.svg';
  }

  return {
    el,
    enter() { key = ''; c.audio.setMusic(null); },
    update(_dt: number, s: MatchSnapshot) {
      snapRef = s;
      const k = `${s.matchNumber}|${s.winner}|${c.link.localFighterId}`;
      if (k !== key) { key = k; render(s); }
      // the next match starts after the results phase plus the lobby phase
      const total = BALANCE.match.results + BALANCE.match.lobby;
      const t = s.phase === 'results' ? s.phaseTime + BALANCE.match.lobby : total;
      setText(cdTime, fmtTime(t));
      setStyle(cdFill, 'transform', `scaleX(${1 - t / total})`);
    },
  };
}
