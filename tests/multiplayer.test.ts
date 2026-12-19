// Multiplayer release gate: locked by default, falls back to offline vs AI, modes stay teasers.
import assert from 'node:assert/strict';
import {
  MODE_RELEASE, MULTIPLAYER_RELEASE, isModePlayable, isMultiplayerEnabled,
  setModePreviewForTests, setMultiplayerPreviewForTests,
} from '../src/shared/features';
import { loadProfile } from '../src/ui/store';

// Minimal DOM so the rooms panel can be built and inspected in Node.
class El {
  tagName: string; attrs = new Map<string, string>(); children: (El | Text)[] = [];
  className = ''; hidden = false; disabled = false; value = '';
  listeners = new Map<string, ((e: unknown) => void)[]>();
  constructor(tag: string) { this.tagName = tag.toUpperCase(); }
  setAttribute(k: string, v: string) { this.attrs.set(k, v); if (k === 'disabled') this.disabled = true; }
  getAttribute(k: string) { return this.attrs.get(k) ?? null; }
  addEventListener(t: string, f: (e: unknown) => void) { this.listeners.set(t, [...(this.listeners.get(t) ?? []), f]); }
  click() { if (!this.disabled) for (const f of this.listeners.get('click') ?? []) f({}); }
  appendChild(c: El | Text) { this.children.push(c); return c; }
  append(...cs: (El | Text)[]) { this.children.push(...cs); }
  svg = '';
  content = { firstElementChild: null as El | null };
  set innerHTML(v: string) {
    const child = new El('svg'); child.svg = v; child.textContent = v.replace(/<[^>]+>/g, '');
    this.children = [child]; this.content.firstElementChild = child;
  }
  get textContent(): string { return this.children.map(c => c.textContent).join(''); }
  set textContent(v: string) { this.children = [new Text(v)]; }
  get lastElementChild() { return this.children[this.children.length - 1]; }
  all(): El[] { return this.children.flatMap(c => c instanceof El ? [c, ...c.all()] : []); }
}
class Text { svg = ''; constructor(public data: string) {} get textContent() { return this.data; } }
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  document: {
    createElement: (tag: string) => new El(tag),
    createTextNode: (t: string) => new Text(t),
    createElementNS: (_ns: string, tag: string) => new El(tag),
    createDocumentFragment: () => new El('#fragment'),
  },
});

const saved = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (k: string) => saved.get(k) ?? null,
  setItem: (k: string, v: string) => saved.set(k, v),
} });
let href = 'https://overrun.live/play.html?room=ABC234';
Object.assign(g, {
  location: { get href() { return href; } },
  history: { state: null, replaceState: (_s: unknown, _t: string, u: URL) => { href = String(u); } },
});

async function main() {
  const { Rooms } = await import('../src/ui/rooms');
  const { modeCards } = await import('../src/ui/modes');

  function setup(online: boolean) {
    saved.set('miniroyale.profile.v1', JSON.stringify({ online, map: 'winter', name: 'Pilot' }));
    const profile = loadProfile();
    let saves = 0;
    const switches: (string | null)[] = [];
    const arena = {
      offline: true, online: null, status: 'closed',
      onStatus() {}, switchTo(room: string | null) { switches.push(room); this.offline = room === null; },
    };
    const c = { profile, queued: false, saveProfile: () => { saves++; }, go() {} };
    const rooms = new Rooms(c as never, arena as never);
    return { rooms, c, arena, switches, saves: () => saves };
  }

  // Release gates: multiplayer and the extra modes are locked teasers by default.
  assert.equal(MULTIPLAYER_RELEASE, 'teaser');
  assert.equal(isMultiplayerEnabled(), false);
  assert.equal(MODE_RELEASE.solo, 'enabled');
  assert.equal(MODE_RELEASE.squads, 'teaser');
  assert.equal(MODE_RELEASE.apocalypse, 'teaser');
  assert.equal(isModePlayable('solo'), true);
  assert.equal(isModePlayable('squads'), false);
  assert.equal(isModePlayable('apocalypse'), false);

  // Saved online preference is ignored while locked.
  {
    const t = setup(true);
    assert.equal(t.c.profile.online, false, 'saved profile.online=true must fall back to offline');
    href = 'https://overrun.live/play.html?room=ABC234';
    t.rooms.init();
    assert.equal(new URL(href).searchParams.has('room'), false, '?room= invite must be ignored and cleared');
    t.rooms.select();
    await t.rooms.connect('quick');
    await t.rooms.connect('create');
    await t.rooms.connect('ABC234');
    assert.equal(t.c.profile.online, false);
    assert.deepEqual(t.switches, [], 'must never switch to an online arena');
    assert.equal(t.rooms.canPlay, true, 'offline play stays available');

    const panel = t.rooms.panel();
    panel.update();
    const group = panel.el.children[0] as unknown as El;
    const [local, online] = group.children as El[];
    assert.equal(local.textContent, 'Offline vs AI');
    assert.equal(local.getAttribute('aria-pressed'), 'true');
    assert.equal(online.disabled, true);
    assert.match(online.textContent, /Online Multiplayer/);
    assert.match(online.textContent, /Coming Soon/);
    const small = online.all().find(e => e.tagName === 'SMALL');
  assert.ok(small, 'Coming Soon label present');
  assert.ok(small!.all().some(e => e.tagName === 'SVG' && /mr-ico/.test(e.svg)), 'lock icon shown');
    assert.notEqual(online.getAttribute('aria-pressed'), 'true');
    online.click();
    assert.equal(t.c.profile.online, false);
    const [, actions, invite, live, status] = panel.el.children as El[];
    assert.equal(actions.hidden, true);
    assert.equal(invite.hidden, true);
    assert.equal(live.hidden, true);
    assert.equal(status.hidden, true);

    const modes = modeCards(t.c as never).el as unknown as El;
    const cards = modes.children as El[];
    assert.equal(cards.length, 3);
    assert.equal(cards[0].disabled, false);
    for (const card of cards.slice(1)) {
      assert.equal(card.disabled, true);
      assert.match(card.textContent, /Coming Soon/);
    }
  }

  // Preview switch restores multiplayer behaviour for later re-enabling.
  {
    setMultiplayerPreviewForTests(true);
    assert.equal(isMultiplayerEnabled(), true);
    const t = setup(true);
    assert.equal(t.c.profile.online, true);
    setMultiplayerPreviewForTests(false);
  }
  setModePreviewForTests(false);
  console.log('Multiplayer lock checks passed');

}
main().catch(err => { console.error(err); process.exit(1); });
