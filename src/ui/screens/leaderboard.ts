// Leaderboard (brief §28). No fictional players. Ranked boards need saved profiles (one muted "coming soon"
// line); live standings come straight from the arena snapshot. Top 3 get podium rows; your row is pinned.
import type { FighterState, MatchSnapshot } from '../../shared/types';
import { h, frag, setText } from '../dom';
import { ICON } from '../icons';
import { fighterMeta } from '../fighters';
import { portraitSvg } from '../portraits';
import type { Ctx, Screen } from '../screen';


export function createLeaderboard(c: Ctx): Screen {
  const ranked = h('p', { class: 'mr-ranked-soon' }, frag(ICON.trophy), h('span', null, 'Ranked boards coming soon. Until then, here is the live match.'));
  const title = h('h3', { class: 'mr-h3' }, 'Match standings');
  const sub = h('span', { class: 'mr-board-sub' });
  const podium = h('div', { class: 'mr-podium' });
  const rows = h('tbody');
  const table = h('table', { class: 'mr-table mr-table-lb' },
    h('thead', null, h('tr', null, h('th', null, '#'), h('th', null, 'Fighter'), h('th', { class: 'is-num' }, 'Eliminations'), h('th', { class: 'is-num' }, 'Damage'))), rows);
  const back = h('button', { class: 'mr-back', type: 'button', onclick: () => c.go('menu') }); back.append(frag(ICON.back), h('span', null, 'Menu'));
  const el = h('section', { class: 'mr-screen mr-board' },
    h('div', { class: 'mr-lobby-scrim' }),
    h('header', { class: 'mr-lobby-head' }, back, h('h1', { class: 'mr-title' }, 'Leaderboard')),
    h('div', { class: 'mr-board-body' }, ranked,
      h('div', { class: 'mr-panel mr-board-live' }, h('div', { class: 'mr-board-head' }, title, sub),
        h('div', { class: 'mr-board-scroll' }, podium, table))));

  const badge = (f: FighterState) => h('span', { class: 'mr-badge ' + (f.owner === 'human' ? 'is-human' : 'is-ai') }, f.owner === 'human' ? 'Human' : 'AI');
  const outTag = (f: FighterState) => (f.alive ? null : h('span', { class: 'mr-lb-out' }, 'Eliminated'));
  let last = '';
  return {
    el,
    update(_dt: number, s: MatchSnapshot) {
      // Standings: alive fighters by eliminations then damage; eliminated fighters by final placement (rank = placement).
      const list = [...s.fighters].sort((a, b) => Number(b.alive) - Number(a.alive) || (a.alive ? b.kills - a.kills || b.damageDealt - a.damageDealt : (a.placement || 99) - (b.placement || 99)));
      const k = `${s.matchNumber}|${s.phase === 'lobby'}|` + list.map((f) => `${f.id}:${f.kills}:${f.alive}:${Math.round(f.damageDealt / 10)}`).join(',');
      if (k === last) return; last = k;
      setText(title, `Match ${s.matchNumber} standings`);
      setText(sub, s.phase === 'lobby' ? 'Next match is about to start' : `${s.aliveCount} of ${s.fighters.length} alive. Live, not saved.`);
      rows.innerHTML = ''; podium.innerHTML = '';
      if (s.phase === 'lobby') { rows.append(h('tr', null, h('td', { colspan: 4, class: 'mr-td-empty' }, 'Standings appear when the match starts.'))); return; }
      // podium: 2nd, 1st, 3rd
      for (const i of [1, 0, 2]) {
        const f = list[i]; if (!f) continue;
        const m = fighterMeta(f.cosmetics.character);
        const me = f.id === c.link.localFighterId;
        podium.append(h('div', { class: `mr-pod is-p${i + 1}` + (me ? ' is-me' : '') + (f.alive ? '' : ' is-dead'), style: `--fc:${m.color};--fa:${m.accent}` },
          h('span', { class: 'mr-pod-medal' }, i === 0 ? frag(ICON.crown) : null, h('b', null, String(i + 1))),
          h('span', { class: 'mr-pod-port', html: portraitSvg(f.cosmetics.character) }),
          h('div', { class: 'mr-pod-id' },
            h('b', { class: 'mr-pod-name' }, f.name),
            h('div', { class: 'mr-pod-tags' }, badge(f), me ? h('em', { class: 'mr-you' }, 'You') : null, outTag(f))),
          h('dl', { class: 'mr-pod-stats' },
            h('div', null, h('dt', null, 'Elims'), h('dd', null, String(f.kills))),
            h('div', null, h('dt', null, 'Damage'), h('dd', null, String(Math.round(f.damageDealt)))))));
      }
      list.slice(3).forEach((f, j) => {
        const i = j + 3;
        const m = fighterMeta(f.cosmetics.character);
        const me = f.id === c.link.localFighterId;
        rows.append(h('tr', { class: (me ? 'is-me ' : '') + (f.alive ? '' : 'is-dead') },
          h('td', { class: 'mr-td-rank' }, h('span', { class: 'mr-rank' }, h('b', null, String(i + 1)))),
          h('td', null, h('div', { class: 'mr-td-fighter' },
            h('span', { class: 'mr-td-f', style: `--fc:${m.color};--fa:${m.accent}`, html: portraitSvg(f.cosmetics.character) }),
            h('span', { class: 'mr-td-who' },
              h('span', { class: 'mr-td-nameline' }, h('b', null, f.name), badge(f), me ? h('em', { class: 'mr-you' }, 'You') : null, outTag(f)),
              h('small', null, m.name)))),
          h('td', { class: 'is-num' }, h('b', null, String(f.kills))),
          h('td', { class: 'is-num mr-td-dmg' }, String(Math.round(f.damageDealt)))));
      });
    },
  };
}
