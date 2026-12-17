// Player input → FighterInput at BALANCE.tickRate via ArenaLink.sendInput.
// Desktop: rebindable keys (see store.ts), mouse aim through screenToGround, LMB fire.
// Touch: floating left joystick, fire button with assisted aim (nearest VISIBLE enemy in a modest cone),
// dodge, contextual reload/interact; inventory slots + AI toggle live in the HUD and call the same actions.
import type { ArenaLink } from '../render/contracts';
import type { FighterInput, FighterState, MatchSnapshot, Vec2 } from '../shared/types';
import { BALANCE } from '../shared/balance';
import { segmentBlocked } from '../shared/map';
import type { Action, Settings } from './store';
import { h, frag } from './dom';
import { ICON } from './icons';

export type UIAction = 'map' | 'menu' | 'toggleAI';
type Pulse = 'jump' | 'reload' | 'dodge' | 'interact' | 'heal' | 'shield';

export interface InputOptions {
  link: ArenaLink;
  screenToGround: (px: number, py: number) => Vec2 | null;
  settings: () => Settings;
  onAction: (a: UIAction) => void;
}

export class InputController {
  readonly touchLayer: HTMLElement;
  private active = false;
  private keys = new Set<string>();
  private pulses = new Set<Pulse>();
  private slot = -1;
  private mouse = { x: -1, y: -1, down: false, moved: false };
  private seq = 0;
  private timer = 0;
  private lastAim = 0;
  // touch state
  private joy = { id: -1, ox: 0, oy: 0, x: 0, y: 0 };
  private fire = { id: -1, ox: 0, oy: 0, dx: 0, dy: 0, down: false };
  private joyBase!: HTMLElement; private joyKnob!: HTMLElement;
  private reloadBtn!: HTMLElement; private interactBtn!: HTMLElement; private fireBtn!: HTMLElement;
  /** last assisted target (for HUD reticle), -1 none */
  assistTarget = -1;
  private disposers: (() => void)[] = [];

  constructor(private o: InputOptions) {
    this.touchLayer = this.buildTouch();
    const on = <K extends keyof WindowEventMap>(t: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      window.addEventListener(t, fn as EventListener, opts); this.disposers.push(() => window.removeEventListener(t, fn as EventListener, opts));
    };
    on('keydown', (e) => this.onKey(e, true));
    on('keyup', (e) => this.onKey(e, false));
    on('blur', () => { this.keys.clear(); this.mouse.down = false; });
    on('mousemove', (e) => { this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.moved = true; });
    on('mousedown', (e) => { if (!this.active || this.isUiTarget(e.target)) return; this.keys.add('Mouse' + e.button); if (e.button === 0) this.mouse.down = true; });
    on('mouseup', (e) => { this.keys.delete('Mouse' + e.button); if (e.button === 0) this.mouse.down = false; });
    on('contextmenu', (e) => { if (this.active) e.preventDefault(); });
    this.timer = window.setInterval(() => this.tick(), 1000 / BALANCE.tickRate);
  }

  setActive(on: boolean) {
    if (this.active === on) return;
    this.active = on;
    if (!on) { this.keys.clear(); this.pulses.clear(); this.mouse.down = false; this.endJoy(); this.fire.down = false; this.fire.id = -1; }
  }
  /** HUD buttons call these (touch slots, medkit, shield, pick-up prompt). */
  pulse(p: Pulse) {
    if (p === 'interact' && this.interactGate && !this.interactGate()) return;
    this.pulses.add(p);
  }
  /** HUD-owned confirm step for interact (swap when both slots are full). Return false to swallow the press. */
  interactGate: (() => boolean) | null = null;
  selectSlot(i: number) { this.slot = i; }

  private isUiTarget(t: EventTarget | null) {
    return t instanceof Element && !!t.closest('button, input, select, a, .mr-interactive, .mr-modal');
  }
  private actionOf(code: string): Action | null {
    const b = this.o.settings().bindings;
    for (const k in b) if (b[k as Action] === code) return k as Action;
    return null;
  }
  private onKey(e: KeyboardEvent, down: boolean) {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    if ((e.target as Element | null)?.closest?.('[data-rebinding]')) return;
    if (this.active && e.code === 'Space' && this.me(this.o.link.latest())?.drop !== 'landed') {
      e.preventDefault();
      if (down && !e.repeat) this.pulse('jump');
      return;
    }
    const a = this.actionOf(e.code);
    if (!a) return;
    if (a === 'menu' || a === 'map' || a === 'toggleAI') {
      if (down && !e.repeat) { e.preventDefault(); this.o.onAction(a); }
      return;
    }
    if (!this.active) return;
    if (a === 'dodge') e.preventDefault();
    if (down && !e.repeat) {
      if (!this.keys.has(e.code)) {
        if (a === 'reload' || a === 'dodge' || a === 'interact' || a === 'heal' || a === 'shield') this.pulse(a);
        if (a === 'slot1') this.slot = 0;
        if (a === 'slot2') this.slot = 1;
      }
      this.keys.add(e.code);
    } else if (!down) this.keys.delete(e.code);
  }
  private held(a: Action) { return this.keys.has(this.o.settings().bindings[a]); }

  /** Camera-relative basis: world direction of screen-up and screen-right. */
  private basis(): { ux: number; uz: number; rx: number; rz: number } {
    const cx = innerWidth / 2, cy = innerHeight / 2;
    const a = this.o.screenToGround(cx, cy), b = this.o.screenToGround(cx, cy - 120);
    if (a && b) {
      let ux = b.x - a.x, uz = b.z - a.z; const l = Math.hypot(ux, uz);
      if (l > 1e-3) { ux /= l; uz /= l; return { ux, uz, rx: -uz, rz: ux }; }
    }
    return { ux: 0, uz: -1, rx: 1, rz: 0 }; // north-up
  }

  me(snap: MatchSnapshot): FighterState | null {
    const id = this.o.link.localFighterId;
    if (id === null) return null;
    const f = snap.fighters[id]?.id === id ? snap.fighters[id] : snap.fighters.find((x) => x.id === id);
    return f ?? null;
  }

  private tick() {
    if (!this.active) return;
    const snap = this.o.link.latest();
    const me = this.me(snap);
    if (!me || !me.alive || me.control !== 'manual') { this.pulses.clear(); return; }
    const B = this.basis();
    // movement (screen space → world)
    let sx = 0, sy = 0;
    if (this.joy.id >= 0) {
      const sens = this.o.settings().touchSensitivity, R = 52 / sens;
      sx = (this.joy.x - this.joy.ox) / R; sy = -(this.joy.y - this.joy.oy) / R;
      const m = Math.hypot(sx, sy); if (m > 1) { sx /= m; sy /= m; } if (m < 0.12) { sx = 0; sy = 0; }
    } else {
      sx = (this.held('right') ? 1 : 0) - (this.held('left') ? 1 : 0);
      sy = (this.held('up') ? 1 : 0) - (this.held('down') ? 1 : 0);
      const m = Math.hypot(sx, sy); if (m > 1) { sx /= m; sy /= m; }
    }
    const moveX = sx * B.rx + sy * B.ux, moveZ = sx * B.rz + sy * B.uz;

    // aim
    let aim = this.lastAim || me.aim;
    let fire = false;
    const touching = this.fire.down;
    if (touching) {
      fire = true;
      const dragged = Math.hypot(this.fire.dx, this.fire.dy) > 18;
      if (dragged) {
        const ax = this.fire.dx / 1, ay = -this.fire.dy;
        aim = Math.atan2(ax * B.rz + ay * B.uz, ax * B.rx + ay * B.ux);
        this.assistTarget = -1;
      } else {
        const base = Math.hypot(moveX, moveZ) > 0.2 ? Math.atan2(moveZ, moveX) : me.facing;
        const t = assistedTarget(me, snap, base, this.o.settings().aimAssist);
        this.assistTarget = t ? t.id : -1;
        aim = t ? Math.atan2(t.pos.z - me.pos.z, t.pos.x - me.pos.x) : base;
      }
    } else {
      this.assistTarget = -1;
      if (this.mouse.moved && this.joy.id < 0) {
        const g = this.o.screenToGround(this.mouse.x, this.mouse.y);
        if (g && Math.hypot(g.x - me.pos.x, g.z - me.pos.z) > 0.3) aim = Math.atan2(g.z - me.pos.z, g.x - me.pos.x);
      } else if (Math.hypot(moveX, moveZ) > 0.2) aim = Math.atan2(moveZ, moveX);
      fire = this.held('fire') || (this.o.settings().bindings.fire === 'Mouse0' && this.mouse.down);
    }
    this.lastAim = aim;

    const inp: FighterInput = {
      jump: this.pulses.has('jump'), seq: ++this.seq, moveX, moveZ, aim, fire,
      reload: this.pulses.has('reload'), dodge: this.pulses.has('dodge'), interact: this.pulses.has('interact'),
      heal: this.pulses.has('heal'), shield: this.pulses.has('shield'), switchSlot: this.slot,
    };
    this.pulses.clear(); this.slot = -1;
    this.o.link.sendInput(inp);
  }

  // ------------------------------------------------------------------ touch layer
  private buildTouch(): HTMLElement {
    const joyZone = h('div', { class: 'mr-joyzone' });
    this.joyBase = h('div', { class: 'mr-joy' }, (this.joyKnob = h('div', { class: 'mr-joy-knob' })));
    joyZone.append(this.joyBase);
    const btn = (cls: string, icon: string, label: string) => {
      const b = h('button', { class: 'mr-tbtn ' + cls, 'aria-label': label, type: 'button' });
      b.append(frag(icon)); return b;
    };
    this.fireBtn = btn('mr-tbtn-fire', ICON.target, 'Fire');
    const dodge = btn('mr-tbtn-dodge', ICON.dodge, 'Dodge');
    this.reloadBtn = btn('mr-tbtn-reload', ICON.reload, 'Reload');
    this.interactBtn = btn('mr-tbtn-interact', ICON.hand, 'Pick up');
    this.interactBtn.append(h('span', null, 'Pick up'));
    const layer = h('div', { class: 'mr-touch' }, joyZone, this.fireBtn, dodge, this.reloadBtn, this.interactBtn);

    joyZone.addEventListener('pointerdown', (e) => {
      if (this.joy.id >= 0) return;
      e.preventDefault(); try { joyZone.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
      const r = joyZone.getBoundingClientRect();
      const x = Math.max(r.left + 70, Math.min(r.right - 70, e.clientX)), y = Math.max(r.top + 70, Math.min(r.bottom - 70, e.clientY));
      this.joy = { id: e.pointerId, ox: x, oy: y, x: e.clientX, y: e.clientY };
      this.joyBase.classList.add('is-on');
      this.joyBase.style.left = x - r.left + 'px'; this.joyBase.style.top = y - r.top + 'px';
      this.placeKnob();
    });
    joyZone.addEventListener('pointermove', (e) => { if (e.pointerId !== this.joy.id) return; this.joy.x = e.clientX; this.joy.y = e.clientY; this.placeKnob(); });
    const endJ = (e: PointerEvent) => { if (e.pointerId === this.joy.id) this.endJoy(); };
    joyZone.addEventListener('pointerup', endJ); joyZone.addEventListener('pointercancel', endJ);

    this.fireBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault(); try { this.fireBtn.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
      this.fire = { id: e.pointerId, ox: e.clientX, oy: e.clientY, dx: 0, dy: 0, down: true };
      this.fireBtn.classList.add('is-down');
    });
    this.fireBtn.addEventListener('pointermove', (e) => { if (e.pointerId !== this.fire.id) return; this.fire.dx = e.clientX - this.fire.ox; this.fire.dy = e.clientY - this.fire.oy; });
    const endF = (e: PointerEvent) => { if (e.pointerId !== this.fire.id) return; this.fire.down = false; this.fire.id = -1; this.fireBtn.classList.remove('is-down'); };
    this.fireBtn.addEventListener('pointerup', endF); this.fireBtn.addEventListener('pointercancel', endF);
    const tap = (el: HTMLElement, p: Pulse) => el.addEventListener('pointerdown', (e) => { e.preventDefault(); this.pulse(p); el.classList.add('is-down'); setTimeout(() => el.classList.remove('is-down'), 120); });
    tap(dodge, 'dodge'); tap(this.reloadBtn, 'reload'); tap(this.interactBtn, 'interact');
    return layer;
  }
  private placeKnob() {
    const R = 52, dx = this.joy.x - this.joy.ox, dy = this.joy.y - this.joy.oy, m = Math.hypot(dx, dy), k = m > R ? R / m : 1;
    this.joyKnob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
  }
  private endJoy() {
    this.joy.id = -1; this.joyBase.classList.remove('is-on');
    this.joyKnob.style.transform = ''; this.joyBase.style.left = ''; this.joyBase.style.top = '';
  }
  /** HUD tells us when contextual buttons should show. */
  setContext(c: { reload: boolean; reloadUrgent: boolean; interact: string | null; interactMode?: 'pick' | 'swap' | 'confirm' | null }) {
    this.reloadBtn.classList.toggle('is-shown', c.reload);
    this.reloadBtn.classList.toggle('is-urgent', c.reloadUrgent);
    this.interactBtn.classList.toggle('is-shown', !!c.interact);
    const mode = c.interact ? c.interactMode ?? 'pick' : null;
    if (mode && this.interactBtn.dataset.mode !== mode) {
      this.interactBtn.dataset.mode = mode;
      const label = mode === 'confirm' ? 'Confirm' : mode === 'swap' ? 'Swap' : 'Pick up';
      this.interactBtn.innerHTML = (mode === 'pick' ? ICON.hand : ICON.swap) + `<span>${label}</span>`;
      this.interactBtn.setAttribute('aria-label', mode === 'confirm' ? 'Tap again to swap weapons' : mode === 'swap' ? 'Swap weapon' : 'Pick up weapon');
    }
  }

  destroy() { clearInterval(this.timer); for (const d of this.disposers) d(); this.touchLayer.remove(); }
}

/**
 * Touch aim assistance: nearest enemy that is alive, within weapon range (capped by AI view range),
 * inside a cone around the base direction, and with clear line of sight. Strength 0 disables it.
 * Cone 14°..34° half-angle — "reasonable competitive limits".
 */
export function assistedTarget(me: FighterState, snap: MatchSnapshot, baseDir: number, strength: number): FighterState | null {
  if (strength <= 0.01) return null;
  const w = me.weapons[me.activeSlot];
  const range = Math.min(BALANCE.ai.viewRange, w ? BALANCE.weapons[w.kind].range : 30) * (0.7 + 0.3 * strength);
  const cone = ((14 + 20 * strength) * Math.PI) / 180;
  let best: FighterState | null = null, bestScore = Infinity;
  for (const f of snap.fighters) {
    if (!f.alive || f.drop !== 'landed' || f.teamId === me.teamId) continue;
    const dx = f.pos.x - me.pos.x, dz = f.pos.z - me.pos.z, d = Math.hypot(dx, dz);
    if (d > range || d < 0.01) continue;
    let da = Math.atan2(dz, dx) - baseDir; da = Math.atan2(Math.sin(da), Math.cos(da));
    if (Math.abs(da) > cone) continue;
    if (segmentBlocked(me.pos.x, me.pos.z, f.pos.x, f.pos.z) >= 0) continue; // must be visible
    const score = d / range + Math.abs(da) / cone;
    if (score < bestScore) { bestScore = score; best = f; }
  }
  return best;
}
