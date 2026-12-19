import { BALANCE } from '../shared/balance';
import { isMultiplayerEnabled } from '../shared/features';
import { setMap } from '../shared/theme';
import { createPrivateRoom, quickMatch } from '../net/online';
import { inviteLink, isRoomCode, normalizeRoom } from '../net/protocol';
import type { SwitchableArena } from '../net/switch';
import type { Ctx } from './screen';
import { h, frag, setText } from './dom';
import { ICON } from './icons';

export class Rooms {
  busy = false;
  notice = '';
  private generation = 0;

  constructor(private c: Ctx, readonly arena: SwitchableArena) {
    arena.onStatus(status => {
      if (status === 'error') this.offline(arena.online?.lastError);
      if (status === 'online') this.url(arena.online!.roomId);
    });
  }

  init() {
    if (!isMultiplayerEnabled()) {
      // Locked: stay offline vs AI and drop any invite-link room from the URL.
      if (this.c.profile.online || !this.arena.offline || new URL(location.href).searchParams.has('room')) this.offline();
      return;
    }
    const room = normalizeRoom(new URL(location.href).searchParams.get('room') ?? '');
    if (room) void this.connect(room);
  }
  private url(room?: string) {
    const url = new URL(location.href);
    if (room) url.searchParams.set('room', room);
    else url.searchParams.delete('room');
    history.replaceState(history.state, '', url);
  }
  select() {
    if (!isMultiplayerEnabled() || this.c.profile.online) return;
    if (this.c.queued) this.arena.leave();
    this.c.queued = false;
    this.c.profile.online = true;
    this.notice = '';
    this.c.saveProfile();
  }
  offline(reason?: string) {
    this.generation++;
    this.busy = false;
    this.notice = reason ? reason + ' — playing offline vs AI' : '';
    this.c.profile.online = false;
    this.c.saveProfile();
    this.url();
    if (!this.arena.offline) this.arena.switchTo(null, this.c.profile.map);
    setMap(this.c.profile.map);
    if (reason) this.c.go('menu');
  }
  async connect(target: string) {
    if (!isMultiplayerEnabled()) return;
    this.select();
    const request = ++this.generation;
    this.busy = true;
    this.notice = '';
    const map = this.c.profile.map;
    try {
      const id = target === 'quick' ? await quickMatch(map)
        : target === 'create' ? (await createPrivateRoom(map)).room : target;
      if (request !== this.generation) return;
      this.busy = false;
      this.arena.switchTo(id, map);
    } catch {
      if (request === this.generation) this.offline('Server unreachable');
    }
  }

  get canPlay() { return !this.c.profile.online || this.arena.status === 'online'; }

  panel() {
    const button = (text: string, onclick: () => void) => h('button', { type: 'button', onclick }, text);
    const local = button('Offline vs AI', () => this.offline());
    const locked = !isMultiplayerEnabled();
    const online = locked
      ? h('button', { type: 'button', class: 'mp-locked', disabled: true, 'aria-disabled': 'true', title: 'Online Multiplayer — Coming Soon' },
          h('span', null, 'Online Multiplayer'), h('small', null, frag(ICON.lock), 'Coming Soon'))
      : button('Online Multiplayer', () => this.select());
    const input = h('input', { 'aria-label': 'Private room code', placeholder: 'Code', maxlength: 6,
      autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
    const join = () => {
      const code = input.value.trim();
      if (!isRoomCode(code)) { this.notice = 'Enter a valid six-character room code'; input.focus(); return; }
      void this.connect(code.toUpperCase());
    };
    input.addEventListener('keydown', e => { if (e.key === 'Enter') join(); });
    const actions = h('div', { class: 'mp-actions' },
      button('Quick Match', () => void this.connect('quick')),
      h('small', null, 'Private Room'),
      h('div', null, button('Create Room', () => void this.connect('create')), input, button('Join', join)));
    const code = h('strong');
    const copy = button('Copy Invite Link', async () => {
      const link = inviteLink(code.textContent!);
      try { await navigator.clipboard.writeText(link); }
      catch { prompt('Copy invite link', link); return; }
      setText(copy, 'Copied!');
      setTimeout(() => setText(copy, 'Copy Invite Link'), 1800);
    });
    const invite = h('div', { class: 'mp-invite' }, code, copy);
    const badge = h('b');
    const leave = button('Leave room', () => this.offline());
    const live = h('div', { class: 'mp-live' }, badge, leave);
    const status = h('span', { role: 'status' });
    const el = h('div', { class: 'mr-mp mr-panel' },
      h('div', { role: 'group', 'aria-label': 'Connection' }, local, online), actions, invite, live, status);
    let key = '';
    const update = () => {
      const a = this.arena.online;
      const selected = !locked && this.c.profile.online;
      const count = !a?.ready ? undefined : a.latest().phase === 'lobby' ? a.queued : a.humans;
      const next = [selected, this.busy, this.notice, a?.roomId, a?.status, count, a?.ping].join('|');
      if (key === next) return;
      key = next;
      local.setAttribute('aria-pressed', String(!selected));
      online.setAttribute('aria-pressed', String(selected));
      actions.hidden = !selected || !!a || this.busy;
      live.hidden = !a;
      invite.hidden = !a || !isRoomCode(a.roomId) || a.status !== 'online';
      setText(code, a?.roomId ?? '');
      setText(badge, count === undefined ? '' : count + (count === 1 ? ' player · ' : ' players · ') + (BALANCE.fighters - count) + ' AI');
      const line = a?.status === 'online' ? 'Online · room ' + a.roomId + (a.ping === null ? '' : ' · ' + a.ping + ' ms')
        : a?.status === 'reconnecting' ? 'Reconnecting…' : this.busy || a ? 'Connecting…' : this.notice;
      status.hidden = !line;
      setText(status, line);
    };
    return { el, update };
  }
}
