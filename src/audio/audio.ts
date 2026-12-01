// WebAudio manager: master → {music, sfx, ui} buses, unlocked on first user gesture.
// Every sound is synthesized procedurally at runtime (original, no samples).
import type { WeaponKind } from '../shared/types';

export type Bus = 'music' | 'sfx' | 'ui';
export interface Spatial { pan: number; gain: number } // pan -1..1, gain 0..1

const GUN: Record<WeaponKind, { dur: number; lp: number; bp: number; q: number; thump: number; thumpHz: number; gain: number; crack: number }> = {
  pistol: { dur: 0.16, lp: 6500, bp: 1800, q: 0.9, thump: 0.55, thumpHz: 150, gain: 0.55, crack: 0.5 },
  smg: { dur: 0.09, lp: 7500, bp: 2400, q: 1.1, thump: 0.35, thumpHz: 180, gain: 0.42, crack: 0.45 },
  shotgun: { dur: 0.42, lp: 3200, bp: 900, q: 0.6, thump: 0.9, thumpHz: 85, gain: 0.75, crack: 0.3 },
  rifle: { dur: 0.2, lp: 5200, bp: 1400, q: 0.8, thump: 0.7, thumpHz: 110, gain: 0.6, crack: 0.6 },
};

export class AudioManager {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private buses!: Record<Bus, GainNode>;
  private noise!: AudioBuffer;
  private vol = { master: 0.8, music: 0.45, sfx: 0.8, ui: 0.6 };
  private musicNodes: { stop(): void } | null = null;
  private musicKind: 'menu' | 'match' | null = null;
  private wantMusic: 'menu' | 'match' | null = null;
  private onUnlock = () => this.unlock();

  constructor() {
    window.addEventListener('pointerdown', this.onUnlock, { capture: true });
    window.addEventListener('keydown', this.onUnlock, { capture: true });
  }
  get ready() { return !!this.ctx && this.ctx.state === 'running'; }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;
      this.master = ctx.createGain();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
      this.master.connect(comp).connect(ctx.destination);
      this.buses = { music: ctx.createGain(), sfx: ctx.createGain(), ui: ctx.createGain() };
      for (const b of Object.values(this.buses)) b.connect(this.master);
      const len = ctx.sampleRate * 1.5;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.applyVolumes();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    if (this.wantMusic && this.musicKind !== this.wantMusic) this.setMusic(this.wantMusic);
  }

  setVolumes(v: { master: number; music: number; sfx: number; ui: number }) { this.vol = { ...v }; this.applyVolumes(); }
  private applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.vol.master, t, 0.03);
    this.buses.music.gain.setTargetAtTime(this.vol.music * 0.5, t, 0.03);
    this.buses.sfx.gain.setTargetAtTime(this.vol.sfx, t, 0.03);
    this.buses.ui.gain.setTargetAtTime(this.vol.ui * 0.7, t, 0.03);
  }

  // ------------------------------------------------------------ building blocks
  private out(bus: Bus, sp?: Spatial): AudioNode {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.value = sp ? sp.gain : 1;
    if (sp && sp.pan !== 0 && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, sp.pan));
      g.connect(p).connect(this.buses[bus]);
    } else g.connect(this.buses[bus]);
    return g;
  }
  private noiseSrc(dur: number, rate = 1) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.playbackRate.value = rate;
    src.start(ctx.currentTime, Math.random() * 0.8, dur + 0.05);
    return src;
  }
  private env(node: GainNode, t: number, a: number, peak: number, dur: number) {
    node.gain.setValueAtTime(0.0001, t);
    node.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    node.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  private tone(type: OscillatorType, f0: number, f1: number, dur: number, peak: number, dest: AudioNode, delay = 0, attack = 0.005) {
    const ctx = this.ctx!, t = ctx.currentTime + delay;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    this.env(g, t, attack, peak, dur);
    o.connect(g).connect(dest); o.start(t); o.stop(t + dur + 0.05);
  }
  private burst(dur: number, filterType: BiquadFilterType, freq: number, q: number, peak: number, dest: AudioNode, delay = 0, rate = 1, freqEnd?: number) {
    const ctx = this.ctx!, t = ctx.currentTime + delay;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.playbackRate.value = rate;
    const fl = ctx.createBiquadFilter(); fl.type = filterType; fl.frequency.setValueAtTime(freq, t); fl.Q.value = q;
    if (freqEnd) fl.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    const g = ctx.createGain(); this.env(g, t, 0.002, peak, dur);
    src.connect(fl).connect(g).connect(dest);
    src.start(t, Math.random() * 0.8, dur + 0.05);
  }

  // ------------------------------------------------------------ game sounds
  gunshot(kind: WeaponKind, sp?: Spatial) {
    if (!this.ready) return;
    const p = GUN[kind], o = this.out('sfx', sp);
    const r = 0.94 + Math.random() * 0.12;
    this.burst(0.03, 'highpass', 2500, 0.7, p.crack, o, 0, r);
    this.burst(p.dur, 'bandpass', p.bp * r, p.q, p.gain, o, 0.002, r, p.bp * 0.4);
    this.burst(p.dur * 1.4, 'lowpass', p.lp, 0.5, p.gain * 0.5, o, 0.004, 0.7, 300);
    this.tone('sine', p.thumpHz * 1.6, p.thumpHz * 0.5, p.dur * 0.9, p.thump, o);
    if (kind === 'shotgun') this.burst(0.5, 'lowpass', 900, 0.4, 0.18, o, 0.08, 0.5, 120); // tail
  }
  dryFire(sp?: Spatial) { if (!this.ready) return; const o = this.out('sfx', sp); this.burst(0.025, 'bandpass', 3800, 3, 0.25, o); }
  reload(sp?: Spatial) {
    if (!this.ready) return;
    const o = this.out('sfx', sp);
    this.burst(0.04, 'bandpass', 2200, 4, 0.35, o, 0);
    this.tone('square', 420, 380, 0.03, 0.05, o, 0.01);
    this.burst(0.05, 'bandpass', 1500, 5, 0.4, o, 0.32);
    this.burst(0.035, 'bandpass', 3000, 6, 0.45, o, 0.5);
  }
  pickup(rarityBoost = 0, sp?: Spatial) {
    if (!this.ready) return;
    const o = this.out('sfx', sp), base = 620 + rarityBoost * 90;
    this.tone('triangle', base, base, 0.09, 0.22, o);
    this.tone('triangle', base * 1.5, base * 1.5, 0.12, 0.2, o, 0.07);
    if (rarityBoost >= 3) this.tone('sine', base * 2, base * 2, 0.25, 0.14, o, 0.14);
  }
  hit(sp?: Spatial, onArmor = false) {
    if (!this.ready) return;
    const o = this.out('sfx', sp);
    if (onArmor) { this.tone('triangle', 1400, 900, 0.07, 0.18, o); this.burst(0.05, 'highpass', 4000, 1, 0.2, o); }
    else { this.burst(0.08, 'lowpass', 900, 1, 0.5, o, 0, 0.6); this.tone('sine', 160, 70, 0.1, 0.4, o); }
  }
  hitMarker() { if (!this.ready) return; const o = this.out('sfx'); this.tone('square', 2100, 1900, 0.035, 0.07, o); }
  armorBreak(sp?: Spatial) {
    if (!this.ready) return;
    const o = this.out('sfx', sp);
    this.burst(0.35, 'highpass', 3000, 0.8, 0.45, o, 0, 1.3, 7000);
    this.tone('sawtooth', 1200, 240, 0.32, 0.12, o);
    this.tone('sine', 2600, 2400, 0.4, 0.06, o, 0.03);
  }
  footstep(sp?: Spatial) {
    if (!this.ready) return;
    const o = this.out('sfx', sp);
    this.burst(0.06, 'lowpass', 520 + Math.random() * 300, 1.2, 0.22, o, 0, 0.5 + Math.random() * 0.2);
  }
  dodge(sp?: Spatial) { if (!this.ready) return; const o = this.out('sfx', sp); this.burst(0.25, 'bandpass', 700, 0.8, 0.3, o, 0, 1, 2200); }
  heal(kind: 'medkit' | 'shield', sp?: Spatial) {
    if (!this.ready) return;
    const o = this.out('sfx', sp), f = kind === 'shield' ? 880 : 520;
    [0, 0.08, 0.16].forEach((d, i) => this.tone('sine', f * [1, 1.25, 1.5][i], f * [1, 1.25, 1.5][i], 0.22, 0.12, o, d, 0.02));
  }
  zoneWarning() {
    if (!this.ready) return;
    const o = this.out('sfx');
    for (let i = 0; i < 2; i++) { this.tone('sawtooth', 220, 196, 0.5, 0.08, o, i * 0.62, 0.05); this.tone('sine', 110, 98, 0.55, 0.18, o, i * 0.62, 0.05); }
  }
  zoneTick() { if (!this.ready) return; const o = this.out('sfx'); this.tone('sine', 300, 180, 0.12, 0.12, o); }
  elimination(byYou: boolean, sp?: Spatial) {
    if (!this.ready) return;
    const o = this.out('sfx', byYou ? undefined : sp);
    if (byYou) {
      this.tone('square', 660, 660, 0.08, 0.07, o);
      this.tone('triangle', 990, 990, 0.18, 0.14, o, 0.07);
      this.tone('sine', 1320, 1320, 0.3, 0.1, o, 0.14);
    } else { this.tone('triangle', 520, 260, 0.25, 0.1, o); }
  }
  eliminatedSelf() {
    if (!this.ready) return;
    const o = this.out('sfx');
    this.tone('sawtooth', 300, 60, 0.9, 0.12, o); this.tone('sine', 150, 40, 1.0, 0.3, o);
  }
  victory() {
    if (!this.ready) return;
    const o = this.out('music');
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => this.tone('triangle', n, n, 0.5, 0.25, o, i * 0.11, 0.01));
    [523.25, 659.25, 783.99].forEach((n) => this.tone('sawtooth', n / 2, n / 2, 1.6, 0.05, o, 0.48, 0.05));
    this.tone('sine', 1046.5, 1046.5, 1.4, 0.18, o, 0.48, 0.02);
  }
  matchEnd() {
    if (!this.ready) return;
    const o = this.out('music');
    [392, 493.88, 587.33].forEach((n, i) => this.tone('triangle', n, n, 0.7, 0.16, o, i * 0.14, 0.02));
  }
  uiClick() { if (!this.ready) return; const o = this.out('ui'); this.tone('sine', 880, 660, 0.06, 0.25, o); this.burst(0.012, 'highpass', 5000, 1, 0.08, o); }
  uiHover() { if (!this.ready) return; const o = this.out('ui'); this.tone('sine', 1500, 1500, 0.03, 0.04, o); }
  uiConfirm() { if (!this.ready) return; const o = this.out('ui'); this.tone('triangle', 660, 660, 0.08, 0.2, o); this.tone('triangle', 990, 990, 0.14, 0.2, o, 0.07); }
  countdownTick(final = false) { if (!this.ready) return; const o = this.out('ui'); const f = final ? 1175 : 784; this.tone('sine', f, f, final ? 0.35 : 0.12, 0.2, o); }

  // ------------------------------------------------------------ music / ambience
  /** 'menu' = soft pad + arpeggio loop; 'match' = wind + distant birds bed; null = silence. */
  setMusic(kind: 'menu' | 'match' | null) {
    this.wantMusic = kind;
    if (!this.ctx || this.musicKind === kind) return;
    this.musicNodes?.stop(); this.musicNodes = null; this.musicKind = kind;
    if (kind === 'menu') this.musicNodes = this.menuLoop();
    else if (kind === 'match') this.musicNodes = this.ambience();
  }
  private menuLoop() {
    const ctx = this.ctx!, out = ctx.createGain(); out.gain.value = 0; out.connect(this.buses.music);
    out.gain.setTargetAtTime(0.5, ctx.currentTime, 1.5);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100; lp.Q.value = 0.4; lp.connect(out);
    // I–vi–IV–V in D major, slow
    const chords = [[146.83, 220, 293.66, 369.99], [123.47, 185, 246.94, 293.66], [98, 146.83, 196, 246.94], [110, 164.81, 220, 277.18]];
    const bar = 3.2; let stopped = false; let next = ctx.currentTime + 0.1; let i = 0;
    const schedule = () => {
      if (stopped) return;
      while (next < ctx.currentTime + 1.5) {
        const ch = chords[i % 4];
        for (const f of ch) for (const det of [-6, 6]) {
          const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
          g.gain.setValueAtTime(0.0001, next); g.gain.linearRampToValueAtTime(0.018, next + 0.9); g.gain.linearRampToValueAtTime(0.0001, next + bar + 0.6);
          o.connect(g).connect(lp); o.start(next); o.stop(next + bar + 0.7);
        }
        // pluck arpeggio
        for (let k = 0; k < 8; k++) {
          const f = ch[(k * 3) % 4] * 2, t = next + k * (bar / 8);
          const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'triangle'; o.frequency.value = f;
          g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.035, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
          o.connect(g).connect(out); o.start(t); o.stop(t + 0.4);
        }
        next += bar; i++;
      }
    };
    schedule(); const iv = window.setInterval(schedule, 500);
    return { stop: () => { stopped = true; clearInterval(iv); out.gain.setTargetAtTime(0, ctx.currentTime, 0.4); setTimeout(() => out.disconnect(), 2000); } };
  }
  private ambience() {
    const ctx = this.ctx!, out = ctx.createGain(); out.gain.value = 0; out.connect(this.buses.music);
    out.gain.setTargetAtTime(0.6, ctx.currentTime, 2);
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 420; bp.Q.value = 0.6;
    const lfo = ctx.createOscillator(), lfoG = ctx.createGain(); lfo.frequency.value = 0.07; lfoG.gain.value = 180;
    lfo.connect(lfoG).connect(bp.frequency);
    const g = ctx.createGain(); g.gain.value = 0.16;
    src.connect(bp).connect(g).connect(out); src.start(); lfo.start();
    let stopped = false;
    const chirp = () => {
      if (stopped) return;
      const t = ctx.currentTime, f = 2600 + Math.random() * 1600, n = 2 + Math.floor(Math.random() * 3);
      const p = ctx.createStereoPanner(); p.pan.value = Math.random() * 1.6 - 0.8; p.connect(out);
      for (let k = 0; k < n; k++) {
        const o = ctx.createOscillator(), gg = ctx.createGain(); o.type = 'sine';
        o.frequency.setValueAtTime(f, t + k * 0.12); o.frequency.exponentialRampToValueAtTime(f * 1.3, t + k * 0.12 + 0.06);
        gg.gain.setValueAtTime(0.0001, t + k * 0.12); gg.gain.exponentialRampToValueAtTime(0.02, t + k * 0.12 + 0.01); gg.gain.exponentialRampToValueAtTime(0.0001, t + k * 0.12 + 0.08);
        o.connect(gg).connect(p); o.start(t + k * 0.12); o.stop(t + k * 0.12 + 0.1);
      }
      to = window.setTimeout(chirp, 3000 + Math.random() * 6000);
    };
    let to = window.setTimeout(chirp, 2000);
    return { stop: () => { stopped = true; clearTimeout(to); out.gain.setTargetAtTime(0, ctx.currentTime, 0.4); setTimeout(() => { src.stop(); lfo.stop(); out.disconnect(); }, 2000); } };
  }
  destroy() {
    window.removeEventListener('pointerdown', this.onUnlock, { capture: true });
    window.removeEventListener('keydown', this.onUnlock, { capture: true });
    this.musicNodes?.stop(); void this.ctx?.close();
  }
}

/** Distance/direction attenuation from listener (XZ plane). pan uses screen-right ≈ +x. */
export function spatial(lx: number, lz: number, sx: number, sz: number, maxDist = 60): Spatial | null {
  const dx = sx - lx, dz = sz - lz, d = Math.hypot(dx, dz);
  if (d > maxDist) return null;
  const gain = Math.min(1, 1 / (1 + d / 10)) * (1 - d / maxDist);
  return { pan: Math.max(-0.9, Math.min(0.9, dx / 22)), gain };
}
