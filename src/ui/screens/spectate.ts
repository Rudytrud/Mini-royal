import { teamStatus } from '../modes';
// Spectator overlay (brief §24) and the 16:9 broadcast overlay (§25). Both read-only: no combat input.
import type { FighterState, GameEvent, MatchSnapshot } from '../../shared/types';
import { BALANCE } from '../../shared/balance';
import { h, frag, setText, setStyle, toggle, fmtTime } from '../dom';
import { ICON, weaponSvg } from '../icons';
import { fighterMeta } from '../fighters';
import { portraitSvg } from '../portraits';
import { Feed, fighterById } from '../feed';
import { drawMap } from '../minimap';
import { ZoneTimer } from '../zone';
import type { Ctx, Screen } from '../screen';

const RARITY_NAME = { common: 'Common', uncommon: 'Uncommon', rare: 'Rare', epic: 'Epic', legendary: 'Legendary' } as const;

/** Fighter card with HP/armor, weapon, kills. Shared by spectate + broadcast. */
class FighterCard {
  el: HTMLElement; private n: Record<string, HTMLElement> = {}; private key = '';
  constructor(cls = '') {
    const n = this.n;
    n.port = h('div', { class: 'mr-fc-port' }); n.name = h('b', { class: 'mr-fc-name' }); n.sub = h('span', { class: 'mr-fc-sub' });
    n.hp = h('i'); n.ar = h('i'); n.hpV = h('span'); n.arV = h('span'); n.kills = h('b'); n.wpn = h('div', { class: 'mr-fc-wpn' }); n.wName = h('span', { class: 'mr-fc-wname' }); n.ammo = h('span', { class: 'mr-fc-ammo' });
    this.el = h('div', { class: 'mr-fcard-live mr-panel ' + cls },
      n.port,
      h('div', { class: 'mr-fc-main' }, n.name, n.sub,
        h('div', { class: 'mr-fc-bars' },
          h('div', { class: 'mr-minibar is-armor' }, h('div', null, n.ar), n.arV),
          h('div', { class: 'mr-minibar is-hp' }, h('div', null, n.hp), n.hpV))),
      h('div', { class: 'mr-fc-side' }, h('div', { class: 'mr-fc-kills', title: 'Eliminations' }, frag(ICON.skull), n.kills, h('small', null, 'elims')), n.wpn, n.wName, n.ammo));
  }
  set(f: FighterState | null) {
    const n = this.n;
    toggle(this.el, 'is-empty', !f);
    if (!f) return;
    const m = fighterMeta(f.cosmetics.character);
    const w = f.weapons[f.activeSlot];
    const k = `${m.name}|${f.name}|${f.id}|${f.control}|${w?.kind}|${w?.rarity}|${f.alive}`;
    if (k !== this.key) {
      this.key = k;
      this.el.style.setProperty('--fc', m.color); this.el.style.setProperty('--fa', m.accent);
      n.port.innerHTML = portraitSvg(f.cosmetics.character);
      setText(n.name, f.name);
      n.sub.innerHTML = `${m.name} <span class="mr-badge ${f.owner === 'human' ? 'is-human' : 'is-ai'}">${f.owner === 'human' ? (f.control === 'ai' ? 'Human · AI' : 'Human') : 'AI'}</span>${f.alive ? '' : ' <span class="mr-badge is-out">Out</span>'}`;
      n.wpn.innerHTML = w ? weaponSvg(w.kind) : '';
      n.wpn.style.color = w ? BALANCE.rarity[w.rarity].color : '';
      setText(n.wName, w ? `${RARITY_NAME[w.rarity]} ${BALANCE.weapons[w.kind].label}` : f.role === 'horde' ? 'Bite' : 'Unarmed');
      n.wName.style.color = w ? BALANCE.rarity[w.rarity].color : '';
    }
    setText(n.ammo, w ? `${w.mag} / ${f.ammo[BALANCE.weapons[w.kind].ammo]}` : '');
    setStyle(n.hp, 'transform', `scaleX(${Math.max(0, f.hp) / (f.role === 'horde' ? BALANCE.apocalypse.hordeHp : BALANCE.fighter.maxHp)})`);
    setStyle(n.ar, 'transform', `scaleX(${Math.max(0, f.armor) / BALANCE.fighter.maxArmor})`);
    setText(n.hpV, String(Math.ceil(Math.max(0, f.hp)))); setText(n.arV, String(Math.ceil(Math.max(0, f.armor))));
    setText(n.kills, String(f.kills));
  }
}

function pickInteresting(s: MatchSnapshot): number | null {
  let best: FighterState | null = null;
  for (const f of s.fighters) if (f.alive && (!best || f.kills > best.kills || (f.kills === best.kills && f.damageDealt > best.damageDealt))) best = f;
  return best ? best.id : null;
}

export function createSpectate(c: Ctx): Screen {
  const feed = new Feed(5, 6);
  const card = new FighterCard('mr-spec-card');
  const cv = h('canvas', { class: 'mr-minimap-cv', width: 360, height: 360 });
  const zone = new ZoneTimer();
  const n = { timer: h('b'), alive: h('b'), match: h('span'), autoBtn: h('button', { class: 'mr-chipbtn', type: 'button' }) };
  let auto = true; let mapT = 0;
  const cycle = (d: number) => () => {
    const s = c.link.latest();
    const alive = s.fighters.filter((f) => f.alive);
    if (!alive.length) return;
    const cur = alive.findIndex((f) => f.id === c.follow);
    const nx = alive[(cur + d + alive.length) % alive.length];
    auto = false; c.setFollow(nx.id); c.audio.uiClick();
  };
  const prev = h('button', { class: 'mr-iconbtn', type: 'button', 'aria-label': 'Previous fighter', onclick: cycle(-1) }); prev.append(frag(ICON.prev));
  const next = h('button', { class: 'mr-iconbtn', type: 'button', 'aria-label': 'Next fighter', onclick: cycle(1) }); next.append(frag(ICON.next));
  n.autoBtn.addEventListener('click', () => { auto = !auto; if (auto) c.setFollow(null); c.audio.uiClick(); });
  const joinLabel = h('span', null, 'Join next match');
  const join = h('button', { class: 'mr-slab mr-slab-sm', type: 'button', onclick: () => { c.join(); c.go('lobby'); } }, h('span', { class: 'mr-slab-in' }, frag(ICON.play), joinLabel));
  const menu = h('button', { class: 'mr-btn', type: 'button', onclick: () => c.go('menu') }, 'Menu');
  const el = h('section', { class: 'mr-screen mr-spec' },
    h('div', { class: 'mr-spec-top mr-panel' }, h('span', { class: 'mr-spec-tag' }, frag(ICON.eye), 'Spectating'), n.match, h('span', { class: 'mr-spec-stat' }, frag(ICON.clock), n.timer), h('span', { class: 'mr-spec-stat' }, frag(ICON.users), n.alive)),
    h('div', { class: 'mr-hud-tl' }, feed.el),
    h('div', { class: 'mr-spec-map' }, h('div', { class: 'mr-minimap' }, cv, h('span', { class: 'mr-minimap-n' }, 'N')), zone.el),
    h('div', { class: 'mr-spec-bottom' }, h('div', { class: 'mr-spec-switch' }, prev, card.el, next), h('div', { class: 'mr-row mr-spec-actions' }, n.autoBtn, join, menu)),
  );
  const keys = (e: KeyboardEvent) => {
    if (e.code === 'ArrowLeft') cycle(-1)(); else if (e.code === 'ArrowRight') cycle(1)();
  };
  return {
    el,
    enter() { window.addEventListener('keydown', keys); auto = c.follow === null; c.audio.setMusic('match'); },
    leave() { window.removeEventListener('keydown', keys); },
    onEvents(evs: GameEvent[], s: MatchSnapshot) {
      feed.onEvents(evs, s, c.link.localFighterId);
      // followed fighter died: move to its killer (smooth camera is the orchestrator's job)
      for (const e of evs) if (e.t === 'elim' && e.victim === c.follow && !auto) {
        const k = fighterById(s, e.killer);
        c.setFollow(k && k.alive ? k.id : pickInteresting(s));
      }
    },
    update(dt: number, s: MatchSnapshot) {
      feed.update(dt);
      const featured = c.opts.getFeaturedFighter?.() ?? null;
      // auto + director present → follow null (director drives the camera); otherwise we pick and report a target.
      let id = auto && featured !== null ? featured : c.follow;
      let f = fighterById(s, id);
      const over = s.phase === 'results' || s.phase === 'complete';
      if (!f || (!f.alive && !over)) { id = pickInteresting(s); f = fighterById(s, id); }
      if (auto && featured !== null) { if (c.follow !== null) c.setFollow(null); }
      else if (id !== c.follow) c.setFollow(id);
      card.set(f);
      join.disabled = c.queued || c.rooms?.canPlay === false;
      setText(joinLabel, c.queued ? 'Queued for next match' : 'Join next match');
      setText(n.match, (c.link.offline ? '' : 'Live arena · Online · ') + 'Match ' + s.matchNumber); setText(n.timer, fmtTime(s.time)); setText(n.alive, teamStatus(s) || s.aliveCount + ' alive');
      const ak = auto ? 'on' : 'off';
      if (n.autoBtn.dataset.k !== ak) { n.autoBtn.dataset.k = ak; n.autoBtn.innerHTML = auto ? `${ICON.radio}<span>Auto camera</span>` : `${ICON.eye}<span>Free camera</span>`; n.autoBtn.setAttribute('aria-pressed', String(auto)); }
      toggle(n.autoBtn, 'is-on', auto);
      zone.update(s.zone, s.mode === 'apocalypse');
      mapT -= dt;
      if (mapT <= 0) {
        mapT = 1 / 10;
        const focus = c.opts.getMinimapFocus?.() ?? f?.pos ?? s.zone.center;
        drawMap(cv, { center: s.phase === 'deploy' ? s.zone.center : focus, span: s.phase === 'deploy' ? 420 : 170, flight: s.flight, zone: s.zone, others: s.fighters, highlight: f?.id, labels: 'near' });
      }
    },
  };
}

export function createBroadcast(c: Ctx): Screen {
  const feed = new Feed(4, 6, 'mr-feed-bc');
  const card = new FighterCard('mr-bc-card');
  const cv = h('canvas', { class: 'mr-minimap-cv', width: 320, height: 320 });
  const zone = new ZoneTimer('mr-zone-bc');
  const n = { live: h('div', { class: 'mr-bc-live' }), match: h('b'), alive: h('b'), timer: h('b'), winner: h('div', { class: 'mr-bc-winner' }), phase: h('div', { class: 'mr-bc-phase' }) };
  const fs = h('button', { class: 'mr-iconbtn mr-bc-fs', type: 'button', 'aria-label': 'Toggle fullscreen', onclick: () => {
    if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.();
  } }); fs.append(frag(ICON.fullscreen));
  const el = h('section', { class: 'mr-screen mr-bc' },
    h('div', { class: 'mr-bc-tl' }, h('img', { class: 'mr-bc-logo', src: 'brand/logo.svg', alt: 'Zero Sum' }), h('div', { class: 'mr-bc-meta' }, n.live, h('div', { class: 'mr-bc-matchline' }, h('span', null, 'Match'), n.match))),
    h('div', { class: 'mr-bc-tr' },
      h('div', { class: 'mr-bc-stats mr-panel' },
        h('div', null, h('span', null, 'Alive'), n.alive), h('div', null, h('span', null, 'Time'), n.timer)),
      h('div', { class: 'mr-minimap mr-bc-map' }, cv), zone.el, feed.el),
    h('div', { class: 'mr-bc-bl' }, h('div', { class: 'mr-bc-label' }, 'Featured fighter'), card.el),
    n.phase, n.winner, fs);
  let mapT = 0, wKey = '';
  return {
    el,
    enter() { c.audio.setMusic('match'); },
    onEvents(evs, s) { feed.onEvents(evs, s, null); },
    update(dt: number, s: MatchSnapshot) {
      feed.update(dt);
      const liveKey = c.link.offline ? 'off' : 'on';
      if (n.live.dataset.k !== liveKey) { n.live.dataset.k = liveKey; n.live.innerHTML = c.link.offline ? '<i class="mr-dot is-off"></i><span>Offline arena</span>' : '<i class="mr-dot is-live"></i><span>Live arena · Online</span>'; toggle(n.live, 'is-live', !c.link.offline); }
      setText(n.match, '#' + s.matchNumber); setText(n.alive, String(s.aliveCount)); setText(n.timer, fmtTime(s.time));
      zone.update(s.zone, s.mode === 'apocalypse');
      const id = c.opts.getFeaturedFighter?.() ?? pickInteresting(s);
      const f = fighterById(s, id);
      card.set(f);
      mapT -= dt;
      if (mapT <= 0) { mapT = 1 / 8; drawMap(cv, { center: { x: 0, z: 0 }, span: 420, flight: s.flight, zone: s.zone, others: s.fighters, highlight: f?.id, labels: 'none' }); }
      // phase card + winner banner
      const ph = s.phase === 'lobby' ? `Next match starts in <b>${Math.ceil(s.phaseTime)}</b>` : s.phase === 'prep' ? 'Fighters boarding' : '';
      if (n.phase.dataset.k !== ph) { n.phase.dataset.k = ph; n.phase.innerHTML = ph; toggle(n.phase, 'is-on', !!ph); }
      const done = (s.phase === 'complete' || s.phase === 'results') && s.winner !== null;
      const w = done ? fighterById(s, s.winner) : null;
      const wk = w ? `${s.matchNumber}|${w.id}` : '';
      if (wk !== wKey) {
        wKey = wk; n.winner.innerHTML = '';
        if (w) {
          const m = fighterMeta(w.cosmetics.character);
          n.winner.style.setProperty('--fc', m.color); n.winner.style.setProperty('--fa', m.accent);
          n.winner.append(h('div', { class: 'mr-bc-w-port', html: portraitSvg(w.cosmetics.character) }),
            h('div', null, h('div', { class: 'mr-res-kicker' }, frag(ICON.crown), h('span', null, `Match ${s.matchNumber} winner`)),
              h('div', { class: 'mr-bc-w-name' }, w.name),
              h('div', { class: 'mr-res-meta', html: `<span class="mr-res-char">${m.name}</span><span class="mr-badge ${w.owner === 'human' ? 'is-human' : 'is-ai'}">${w.owner === 'human' ? 'Human' : 'AI fighter'}</span>` }),
              h('dl', { class: 'mr-stats' },
                h('div', null, h('dt', null, 'Eliminations'), h('dd', null, String(w.kills))),
                h('div', null, h('dt', null, 'Survived'), h('dd', null, fmtTime(w.eliminatedAt >= 0 ? w.eliminatedAt : s.time))),
                h('div', null, h('dt', null, 'Damage'), h('dd', null, w.damageDealt >= 1 ? String(Math.round(w.damageDealt)) : '–')))));
        }
        toggle(n.winner, 'is-on', !!w);
      }
    },
  };
}
