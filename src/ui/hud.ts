import { surfaceY } from '../shared/map';
import { teamStatus } from './modes';
// In-match HUD (brief §23): minimal, dark translucent, gold accents. The 3D view dominates.
import type { ArenaLink } from '../render/contracts';
import type { FighterState, GameEvent, LootItem, MatchSnapshot, WeaponKind } from '../shared/types';
import { BALANCE } from '../shared/balance';
import { h, frag, setText, setStyle, toggle, fmtTime } from './dom';
import { ICON, weaponSvg } from './icons';
import { Feed, fighterById } from './feed';
import { drawMap } from './minimap';
import { ZoneTimer } from './zone';
import type { InputController } from './input';
import { keyLabel, type Settings } from './store';

const RARITY_NAME = { common: 'Common', uncommon: 'Uncommon', rare: 'Rare', epic: 'Epic', legendary: 'Legendary' } as const;

export class HUD {
  readonly el: HTMLElement;
  readonly feed = new Feed(4, 5.5);
  private zone = new ZoneTimer();
  private mini: HTMLCanvasElement;
  private bigMap: HTMLCanvasElement; private bigWrap: HTMLElement;
  private n: Record<string, HTMLElement> = {};
  private slots: HTMLElement[] = [];
  private lastSlotKey = ['', ''];
  private flash = 0; private hitT = 0; private mapT = 0;
  private deadShown = false;
  mapOpen = false;
  touch = false;
  onToggleAI: () => void = () => {};
  onSettings: () => void = () => {};
  onSpectate: () => void = () => {};
  onMenu: () => void = () => {};

  constructor(private link: ArenaLink, private input: InputController, private settings: () => Settings) {
    const n = this.n;
    const ico = (s: string) => frag(s);
    // ---- top-right cluster: counters, minimap, zone
    n.alive = h('b'); n.kills = h('b');
    const counters = h('div', { class: 'mr-hud-counters' },
      h('div', { class: 'mr-chip', title: 'Fighters remaining' }, ico(ICON.users), n.alive, h('span', null, 'alive')),
      (n.killChip = h('div', { class: 'mr-chip mr-chip-kills', title: 'Your eliminations' }, ico(ICON.skull), n.kills, h('span', null, 'elims'))));
    this.mini = h('canvas', { class: 'mr-minimap-cv', width: 360, height: 360 });
    n.zone = this.zone.el;
    const gear = h('button', { class: 'mr-iconbtn mr-hud-gear', type: 'button', 'aria-label': 'Settings (match keeps running)', onclick: () => this.onSettings() }); gear.append(ico(ICON.gear));
    const mapBtn = h('button', { class: 'mr-minimap', type: 'button', 'aria-label': 'Open island map', onclick: () => this.toggleMap() }, this.mini, h('span', { class: 'mr-minimap-n' }, 'N'));
    const tr = h('div', { class: 'mr-hud-tr' }, h('div', { class: 'mr-hud-row' }, counters, gear), mapBtn, n.zone, (n.teams = h('div', { class: 'mr-team-status' })));

    // ---- top-left: feed (+ vitals on touch)
    n.ctrl = h('button', { class: 'mr-ctrl', type: 'button', onclick: () => this.onToggleAI() });
    // ---- vitals
    n.armorV = h('b'); n.hpV = h('b'); n.armorFill = h('i'); n.hpFill = h('i'); n.hpGhost = h('i', { class: 'mr-ghost' });
    const vitals = h('div', { class: 'mr-vitals' },
      h('div', { class: 'mr-bar mr-bar-armor' }, ico(ICON.shieldFill), n.armorV, h('div', { class: 'mr-bar-track' }, n.armorFill)),
      h('div', { class: 'mr-bar mr-bar-hp' }, ico(ICON.plus), n.hpV, h('div', { class: 'mr-bar-track' }, n.hpGhost, n.hpFill)));
    const tl = h('div', { class: 'mr-hud-tl' }, this.feed.el);
    const bl = h('div', { class: 'mr-hud-bl' }, n.ctrl, vitals);

    // ---- bottom-centre: weapon + inventory
    n.wName = h('span', { class: 'mr-wname' }); n.mag = h('b', { class: 'mr-mag' }); n.reserve = h('span', { class: 'mr-reserve' });
    n.reload = h('div', { class: 'mr-reloading' }, h('span', null, 'Reloading'), h('div', { class: 'mr-reload-track' }, (n.reloadFill = h('i'))));
    const ammo = h('div', { class: 'mr-ammo' }, n.wName, h('div', { class: 'mr-ammo-n' }, n.mag, h('span', { class: 'mr-sep' }, '/'), n.reserve), n.reload);
    for (let i = 0; i < BALANCE.inventory.weaponSlots; i++) {
      const s = h('button', { class: 'mr-slot', type: 'button', 'data-slot': i, onclick: () => this.input.selectSlot(i) });
      this.slots.push(s);
    }
    n.med = h('b'); n.shd = h('b');
    n.medBtn = h('button', { class: 'mr-slot mr-slot-item', type: 'button', 'aria-label': 'Use medkit', onclick: () => this.input.pulse('heal') }, ico(ICON.medkit), n.med, (n.medKey = h('kbd')));
    n.shdBtn = h('button', { class: 'mr-slot mr-slot-item mr-slot-shield', type: 'button', 'aria-label': 'Use shield', onclick: () => this.input.pulse('shield') }, ico(ICON.potion), n.shd, (n.shdKey = h('kbd')));
    const inv = h('div', { class: 'mr-inv' }, ...this.slots, h('div', { class: 'mr-inv-gap' }), n.medBtn, n.shdBtn);
    n.prompt = h('button', { class: 'mr-prompt', type: 'button', onclick: () => this.input.pulse('interact') });
    const bc = h('div', { class: 'mr-hud-bc' }, n.prompt, h('div', { class: 'mr-hud-weapon' }, ammo, inv));

    // ---- centre messages
    n.center = h('div', { class: 'mr-hud-center' });
    n.banner = h('div', { class: 'mr-hud-banner' });
    n.vignette = h('div', { class: 'mr-vignette' });
    n.hitmark = h('div', { class: 'mr-hitmark' });
    n.dead = h('div', { class: 'mr-dead mr-interactive' });

    this.bigMap = h('canvas', { width: 900, height: 900 });
    this.bigWrap = h('div', { class: 'mr-bigmap mr-interactive', onclick: () => this.toggleMap(false) },
      h('div', { class: 'mr-bigmap-inner mr-panel' }, h('div', { class: 'mr-bigmap-head' }, h('h3', { class: 'mr-h3' }, 'Island map'), h('span', null, 'Opponents are not shown')), this.bigMap));

    n.altitude = h('b');
    n.gauge = h('i');
    n.jump = h('button', { type: 'button', onclick: () => input.pulse('jump') });
    n.steer = h('small');
    n.drop = h('div', { class: 'mr-drop mr-panel' }, h('div', null, n.altitude, h('div', { class: 'mr-alt-track' }, n.gauge)), n.jump, n.steer);
    this.el = h('div', { class: 'mr-screen mr-hud' }, n.drop, n.vignette, tl, tr, bl, bc, n.banner, n.center, n.hitmark, n.dead, this.bigWrap, input.touchLayer);
    input.interactGate = () => this.gateInteract();
  }

  // ---- swap confirm: with both slots full, the first interact press arms the swap, the second performs it
  private cand = -1; private swapMode: 'pick' | 'swap' | null = null; private armedId = -1; private armedUntil = 0;
  private gateInteract(): boolean {
    if (this.swapMode !== 'swap') return true;
    const now = performance.now();
    if (this.armedId === this.cand && now < this.armedUntil) { this.armedId = -1; return true; }
    this.armedId = this.cand; this.armedUntil = now + 2200;
    return false;
  }

  setTouch(on: boolean) { this.touch = on; toggle(this.el, 'is-touch', on); this.feed.setMax(on ? 3 : 4); }
  toggleMap(open = !this.mapOpen) { this.mapOpen = open; toggle(this.bigWrap, 'is-open', open); toggle(this.el, 'is-map', open); this.mapT = 0; }

  onEvents(evs: GameEvent[], snap: MatchSnapshot) {
    const me = this.link.localFighterId;
    this.feed.onEvents(evs, snap, me);
    for (const e of evs) {
      if (e.t === 'damage' && e.target === me) this.flash = Math.min(1, this.flash + (e.hpDmg + e.armorDmg) / 35 + 0.25);
      if (e.t === 'shot' && e.shooter === me && e.hit !== null) this.hitT = 0.18;
      if (e.t === 'pickup' && e.fighter === me) {
        const i = e.loot.kind === 'weapon' ? -1 : -2;
        const el = i === -1 ? this.slots[fighterById(snap, me)?.activeSlot ?? 0] : e.loot.kind === 'medkit' ? this.n.medBtn : e.loot.kind === 'shield' ? this.n.shdBtn : null;
        if (el) { el.classList.remove('is-pop'); void el.offsetWidth; el.classList.add('is-pop'); }
      }
      if (e.t === 'phase' && e.phase === 'lobby') this.deadShown = false;
      // the elimination event can land after the HUD already saw us dead: re-render so the killer is named
      if (e.t === 'elim' && e.victim === me && this.deadShown) { const f = fighterById(snap, me); if (f) this.showDead(snap, f); }
    }
  }

  update(dt: number, snap: MatchSnapshot) {
    const n = this.n;
    const me = fighterById(snap, this.link.localFighterId);
    this.feed.update(dt);
    setText(n.teams, teamStatus(snap));
    setText(n.alive, String(snap.aliveCount));
    setText(n.kills, String(me?.kills ?? 0));
    const pre = !!me && me.drop !== 'landed';
    if (pre) {
      const height = me.drop === 'ship' ? me.y : Math.max(0, me.y - surfaceY(me.pos.x, me.pos.z));
      const locked = me.drop === 'chute' && height <= BALANCE.drop.autoPull;
      const disabled = locked || me.control === 'ai' || snap.phase === 'prep';
      const action = snap.phase === 'prep' ? 'BOARDING' : me.drop === 'ship' ? 'JUMP'
        : me.drop === 'freefall' ? 'PULL CHUTE' : locked ? 'GLIDING' : 'CUT CHUTE';
      setText(n.altitude, Math.ceil(height) + ' m');
      setStyle(n.gauge, 'transform', 'scaleX(' + Math.min(1, height / BALANCE.drop.altitude) + ')');
      setText(n.jump, (this.touch || disabled ? '' : 'SPACE · ') + action);
      const button = n.jump as HTMLButtonElement;
      if (button.disabled !== disabled) button.disabled = disabled;
      setText(n.steer, me.drop === 'ship' ? Math.ceil(snap.phaseTime) + (snap.phase === 'prep' ? 's to takeoff' : 's to auto-jump')
        : this.touch ? 'Steer with left stick' : 'WASD to steer');
    }
    toggle(this.el, 'is-pre', pre);
    toggle(this.el, 'is-dead', !!me && !me.alive);

    // zone
    const z = snap.zone;
    this.zone.update(z, snap.mode === 'apocalypse');
    const outside = !pre && !!me && me.alive && me.role !== 'horde' && Math.hypot(me.pos.x - z.center.x, me.pos.z - z.center.z) > z.radius;

    // minimap (≈12 Hz is plenty)
    this.mapT -= dt;
    if (this.mapT <= 0) {
      this.mapT = 1 / 12;
      const focus = me ? me.pos : z.center;
      drawMap(this.mini, { center: pre ? z.center : focus, span: pre ? 420 : 130, flight: snap.flight, zone: z, me, allies: snap.mode === 'solo' ? undefined : snap.fighters, labels: 'near' });
      if (this.mapOpen) drawMap(this.bigMap, { center: { x: 0, z: 0 }, span: 420, flight: snap.flight, zone: z, me, allies: snap.mode === 'solo' ? undefined : snap.fighters, labels: 'all' });
    }

    // control
    const ai = me?.control === 'ai';
    const ctrlKey = this.ctrlHtml(ai) + `<kbd>${keyLabel(this.settings().bindings.toggleAI)}</kbd>`;
    if (n.ctrl.dataset.k !== ctrlKey) { n.ctrl.dataset.k = ctrlKey; n.ctrl.innerHTML = ctrlKey; }
    toggle(n.ctrl, 'is-ai', ai);

    // vitals
    const hp = me ? Math.max(0, me.hp) : 0, ar = me ? Math.max(0, me.armor) : 0;
    setText(n.hpV, String(Math.ceil(hp))); setText(n.armorV, String(Math.ceil(ar)));
    setStyle(n.hpFill, 'transform', `scaleX(${hp / (me?.role === 'horde' ? BALANCE.apocalypse.hordeHp : BALANCE.fighter.maxHp)})`);
    setStyle(n.hpGhost, 'transform', `scaleX(${hp / (me?.role === 'horde' ? BALANCE.apocalypse.hordeHp : BALANCE.fighter.maxHp)})`);
    setStyle(n.armorFill, 'transform', `scaleX(${ar / BALANCE.fighter.maxArmor})`);
    toggle(n.hpV.parentElement!, 'is-low', hp > 0 && hp <= 30);

    // weapon + inventory
    const w = me ? me.weapons[me.activeSlot] : null;
    const def = w ? BALANCE.weapons[w.kind] : null;
    setText(n.wName, w && def ? `${RARITY_NAME[w.rarity]} ${def.label}` : me?.role === 'horde' ? 'Bite · Fire up close' : 'Unarmed');
    setStyle(n.wName, '--rar', w ? BALANCE.rarity[w.rarity].color : '#94A3B8');
    setText(n.mag, w ? String(w.mag) : '–');
    setText(n.reserve, w && def && me ? String(me.ammo[def.ammo]) : '–');
    toggle(n.mag, 'is-empty', !!w && w.mag === 0);
    const reloading = !!me && me.reloadT > 0 && !!def;
    toggle(n.reload, 'is-on', reloading);
    if (reloading && def && w) setStyle(n.reloadFill, 'transform', `scaleX(${1 - me!.reloadT / (def.reload * BALANCE.rarity[w.rarity].reloadMul)})`);
    for (let i = 0; i < this.slots.length; i++) {
      const sw = me ? me.weapons[i] : null, active = !!me && me.activeSlot === i;
      const key = sw ? `${sw.kind}|${sw.rarity}|${sw.mag}|${active}|${this.touch}` : `empty|${active}|${this.touch}`;
      if (key !== this.lastSlotKey[i]) {
        this.lastSlotKey[i] = key;
        const s = this.slots[i];
        s.style.setProperty('--rar', sw ? BALANCE.rarity[sw.rarity].color : 'rgba(148,163,184,.4)');
        s.innerHTML = (sw ? weaponSvg(sw.kind) + `<span class="mr-slot-mag">${sw.mag}</span>` : '<span class="mr-slot-empty">Empty</span>') + (this.touch ? '' : `<kbd>${i + 1}</kbd>`);
        s.setAttribute('aria-label', sw ? `Slot ${i + 1}: ${RARITY_NAME[sw.rarity]} ${BALANCE.weapons[sw.kind].label}` : `Slot ${i + 1}: empty`);
        toggle(s, 'is-active', active); toggle(s, 'is-filled', !!sw);
      }
    }
    setText(n.med, String(me?.medkits ?? 0)); setText(n.shd, String(me?.shields ?? 0));
    const b = this.settings().bindings;
    setText(n.medKey, this.touch ? '' : keyLabel(b.heal)); setText(n.shdKey, this.touch ? '' : keyLabel(b.shield));
    toggle(n.medBtn, 'is-zero', !me?.medkits); toggle(n.shdBtn, 'is-zero', !me?.shields);
    toggle(n.medBtn, 'is-using', me?.healKind === 'medkit'); toggle(n.shdBtn, 'is-using', me?.healKind === 'shield');

    // contextual prompt: the weapon `interact` would take (sim's swapCandidate), swap needs a second press
    const cand = me && me.role !== 'horde' && me.alive && !ai ? weaponCandidate(me, snap.loot) : null;
    const full = !!me && me.weapons.every((x) => !!x);
    this.cand = cand ? cand.id : -1;
    this.swapMode = cand ? (full ? 'swap' : 'pick') : null;
    const armed = this.swapMode === 'swap' && this.armedId === this.cand && performance.now() < this.armedUntil;
    const mode: 'pick' | 'swap' | 'confirm' | null = armed ? 'confirm' : this.swapMode;
    const keyName = keyLabel(b.interact);
    let prompt: string | null = null;
    if (cand && cand.weapon && me) {
      const nm = `${RARITY_NAME[cand.weapon.rarity]} ${BALANCE.weapons[cand.weapon.kind].label}`;
      const cur = me.weapons[me.activeSlot];
      const curNm = cur ? `${RARITY_NAME[cur.rarity]} ${BALANCE.weapons[cur.kind].label}` : '';
      const key = this.touch ? '' : `<kbd>${keyName}</kbd>`;
      const item = `<span class="mr-prompt-item">${nm}</span>`;
      if (mode === 'pick') prompt = `${key}<span class="mr-prompt-verb">Pick up</span>${item}`;
      else if (mode === 'swap') prompt = `${key}<span class="mr-prompt-verb">Swap</span>${item}<small>Drops your ${curNm}</small>`;
      else prompt = `${key}<span class="mr-prompt-verb">Confirm swap</span>${item}<small>${this.touch ? 'Tap Confirm' : `Press ${keyName}`} again to drop your ${curNm}</small>`;
      // touch: the card itself is the button; its action pill sits inside the card (no floating button to overlap)
      if (this.touch) {
        const act = mode === 'pick' ? `${ICON.hand}<span>Pick up</span>` : mode === 'swap' ? `${ICON.swap}<span>Swap</span>` : `${ICON.check}<span>Confirm</span>`;
        prompt = `<span class="mr-prompt-txt">${prompt}</span><span class="mr-prompt-act">${act}</span>`;
      }
    }
    const pk = prompt ? `${mode}|${prompt}` : '';
    if (n.prompt.dataset.k !== pk) {
      n.prompt.dataset.k = pk;
      n.prompt.innerHTML = prompt ?? '';
      n.prompt.dataset.mode = mode ?? '';
      if (cand?.weapon) n.prompt.style.setProperty('--rar', BALANCE.rarity[cand.weapon.rarity].color); else n.prompt.style.removeProperty('--rar');
    }
    toggle(n.prompt, 'is-on', !!prompt);
    this.input.setContext({ reload: !!w && !!def && !!me && w.mag < def.magSize && me.ammo[def.ammo] > 0 && !reloading, reloadUrgent: !!w && w.mag === 0, interact: prompt, interactMode: mode });

    // centre / banners
    let center = '', banner = '';
    if (snap.phase === 'lobby') center = `<span>Match starts in</span><b>${Math.ceil(snap.phaseTime)}</b>`;
    if (outside && snap.mode === 'apocalypse') banner = `${ICON.warn}<span>Whiteout Blizzard · Slowed and taking damage</span>`;
    else if (outside) banner = `${ICON.warn}<span>You are outside the zone. Move to safety.</span>`;
    else if (ai && me?.alive) banner = `${ICON.bot}<span>AI is controlling your fighter. Press ${keyLabel(b.toggleAI)} or tap Manual to take over.</span>`;
    if (this.touch && ai && !outside && me?.alive) banner = `${ICON.bot}<span>AI is controlling your fighter</span>`;
    if (n.center.dataset.k !== center) { n.center.dataset.k = center; n.center.innerHTML = center; }
    toggle(n.center, 'is-on', !!center);
    if (n.banner.dataset.k !== banner) { n.banner.dataset.k = banner; n.banner.innerHTML = banner; }
    toggle(n.banner, 'is-on', !!banner); toggle(n.banner, 'is-danger', outside);

    // feedback
    this.flash = Math.max(0, this.flash - dt * 1.8);
    setStyle(n.vignette, 'opacity', (this.flash * 0.9 + (me && me.alive && hp <= 30 ? 0.25 : 0) + (outside ? 0.25 : 0)).toFixed(3));
    toggle(n.vignette, 'is-zone', outside && this.flash < 0.1);
    this.hitT -= dt; toggle(n.hitmark, 'is-on', this.hitT > 0);

    // eliminated
    if (me && !me.alive && !this.deadShown) { this.deadShown = true; this.showDead(snap, me); }
    if (me && me.alive) this.deadShown = false;
    toggle(n.dead, 'is-on', !!me && !me.alive);
  }

  private ctrlHtml(ai: boolean) {
    return ai ? `${ICON.bot}<span><b>AI</b> control</span>` : `${ICON.hand}<span><b>Manual</b> control</span>`;
  }
  private showDead(snap: MatchSnapshot, me: FighterState) {
    const info = killerMemo.get(me.id);
    const k = fighterById(snap, info?.killer ?? null);
    const place = me.placement || snap.aliveCount + 1;
    const how = k
      ? `Eliminated by ${k.name}${info?.weapon === 'bite' ? ' (bite)' : info?.weapon && info.weapon !== 'zone' ? ` with ${/^[aeiou]/i.test(BALANCE.weapons[info.weapon].label) ? 'an' : 'a'} ${BALANCE.weapons[info.weapon].label}` : ''}`
      : 'Caught outside the zone';
    const survived = me.eliminatedAt >= 0 ? me.eliminatedAt : snap.time;
    this.n.dead.innerHTML = '';
    this.deadCount = this.n.deadCount = h('span');
    this.n.dead.append(
      h('div', { class: 'mr-dead-inner' },
        h('div', { class: 'mr-dead-banner' }, h('span', null, me.faction === 'survivor' ? 'Infected' : 'Eliminated')),
        snap.mode === 'solo' && h('div', { class: 'mr-dead-place' }, h('b', null, `#${place}`), h('span', null, `of ${snap.fighters.length}`)),
        h('p', { class: 'mr-dead-how' }, how),
        h('dl', { class: 'mr-stats mr-dead-stats' },
          h('div', null, h('dt', null, 'Eliminations'), h('dd', null, String(me.kills))),
          h('div', null, h('dt', null, 'Survived'), h('dd', null, fmtTime(survived))),
          h('div', null, h('dt', null, 'Damage'), h('dd', null, me.damageDealt >= 1 ? String(Math.round(me.damageDealt)) : '–'))),
        h('div', { class: 'mr-dead-actions' },
          h('button', { class: 'mr-slab mr-slab-xl', type: 'button', onclick: () => this.onSpectate() }, h('span', { class: 'mr-slab-in' }, frag(ICON.eye), h('span', null, 'Spectate'))),
          h('button', { class: 'mr-btn mr-btn-xl', type: 'button', onclick: () => this.onMenu() }, 'Main menu')),
        h('p', { class: 'mr-dead-auto' }, me.faction === 'survivor' ? 'You rise with the horde in ' : 'The match keeps running. Spectating in ', this.n.deadCount, 's')));
  }
  deadCount: HTMLElement | null = null;
  /** seconds left before auto-spectate (index.ts drives it) */
  setDeadCountdown(sec: number) { if (this.deadCount) setText(this.deadCount, String(Math.max(0, Math.ceil(sec)))); }
  lastKiller: number | null = null;
}

let killerMemo = new Map<number, { killer: number | null; weapon: WeaponKind | 'zone' | 'bite' }>();
/** Track killers from events so the eliminated screen can name them. */
export function noteElims(evs: GameEvent[]) {
  for (const e of evs) { if (e.t === 'elim') killerMemo.set(e.victim, { killer: e.killer, weapon: e.weapon }); if (e.t === 'phase' && e.phase === 'lobby') killerMemo = new Map(); }
}

/** The weapon loot `interact` would take: the sim's swapCandidate when present, else the nearest weapon in reach. */
export function weaponCandidate(me: FighterState, loot: LootItem[]): LootItem | null {
  if (me.swapCandidate !== undefined) {
    if (me.swapCandidate === null) return null;
    for (const l of loot) if (l.id === me.swapCandidate && l.kind === 'weapon') return l;
    return null;
  }
  let best: LootItem | null = null, bd = BALANCE.fighter.pickupRadius;
  for (const l of loot) {
    if (l.kind !== 'weapon') continue;
    const d = Math.hypot(l.pos.x - me.pos.x, l.pos.z - me.pos.z);
    if (d <= bd) { bd = d; best = l; }
  }
  return best;
}
