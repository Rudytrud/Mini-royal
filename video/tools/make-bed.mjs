// Original 30s bed. Synthesized here — not a recording of anyone else's track.
import { writeFileSync } from 'fs';

const SR = 44100;
const DUR = 30;
const N = SR * DUR;
const L = new Float32Array(N);
const R = new Float32Array(N);
const BPM = 140;
const BEAT = 60 / BPM;

const kick = (start) => {
  const i0 = Math.floor(start * SR);
  for (let i = 0; i < SR * 0.28 && i0 + i < N; i++) {
    const t = i / SR;
    const env = Math.exp(-t * 14);
    const f = 140 * Math.exp(-t * 18) + 48;
    const s = Math.sin(2 * Math.PI * f * t) * env * 0.85;
    L[i0 + i] += s;
    R[i0 + i] += s;
  }
};
const snare = (start) => {
  const i0 = Math.floor(start * SR);
  let n = 1;
  for (let i = 0; i < SR * 0.16 && i0 + i < N; i++) {
    const t = i / SR;
    n = (n * 16807) % 2147483647;
    const noise = (n / 2147483647) * 2 - 1;
    const env = Math.exp(-t * 22);
    const tone = Math.sin(2 * Math.PI * 180 * t) * Math.exp(-t * 30);
    const s = (noise * 0.45 + tone * 0.35) * env;
    L[i0 + i] += s * 0.9;
    R[i0 + i] += s;
  }
};
const hat = (start) => {
  const i0 = Math.floor(start * SR);
  let n = 7;
  for (let i = 0; i < SR * 0.04 && i0 + i < N; i++) {
    const t = i / SR;
    n = (n * 48271) % 2147483647;
    const noise = (n / 2147483647) * 2 - 1;
    const s = noise * Math.exp(-t * 80) * 0.18;
    L[i0 + i] += s * 0.7;
    R[i0 + i] += s;
  }
};
const bass = (start, freq, len) => {
  const i0 = Math.floor(start * SR);
  const span = Math.floor(len * SR);
  for (let i = 0; i < span && i0 + i < N; i++) {
    const t = i / SR;
    const env = Math.min(1, t * 40) * Math.exp(-t * 3.2);
    const s = Math.sin(2 * Math.PI * freq * t) * env * 0.28;
    L[i0 + i] += s;
    R[i0 + i] += s * 0.92;
  }
};

const notes = [55, 55, 65.41, 49]; // A1, A1, C2, G1
for (let t = 0; t < DUR - 0.05; t += BEAT) {
  const beat = Math.round(t / BEAT);
  const bar = Math.floor(beat / 4);
  const step = beat % 4;
  if (t < 27.2) {
    if (step === 0 || step === 2) kick(t);
    if (step === 1 || step === 3) snare(t);
    hat(t);
    hat(t + BEAT * 0.5);
    if (step === 0 || step === 2) bass(t, notes[bar % notes.length], BEAT * 0.9);
  }
}
// rising tick into the end card, then silence under the card
for (let i = 0; i < 8; i++) hat(20 + i * 0.12);

let peak = 0;
for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
const gain = peak > 0 ? 0.9 / peak : 1;

const header = Buffer.alloc(44);
header.write('RIFF', 0);
header.writeUInt32LE(36 + N * 4, 4);
header.write('WAVE', 8);
header.write('fmt ', 12);
header.writeUInt32LE(16, 16);
header.writeUInt16LE(1, 20);
header.writeUInt16LE(2, 22);
header.writeUInt32LE(SR, 24);
header.writeUInt32LE(SR * 4, 28);
header.writeUInt16LE(4, 32);
header.writeUInt16LE(16, 34);
header.write('data', 36);
header.writeUInt32LE(N * 4, 40);
const pcm = Buffer.alloc(N * 4);
for (let i = 0; i < N; i++) {
  const l = Math.max(-1, Math.min(1, L[i] * gain));
  const r = Math.max(-1, Math.min(1, R[i] * gain));
  pcm.writeInt16LE((l * 32767) | 0, i * 4);
  pcm.writeInt16LE((r * 32767) | 0, i * 4 + 2);
}
writeFileSync('/workspace/video/public/audio/bed.wav', Buffer.concat([header, pcm]));
console.log('bed', (header.length + pcm.length) / 1024 / 1024, 'MB', 'peak', peak.toFixed(2));
