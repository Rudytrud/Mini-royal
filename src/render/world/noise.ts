// Procedural, tileable detail textures generated at startup (no downloads).
//  noise RGBA:  R = fbm (period 8), G = low-freq fbm (period 4), B = cellular edge (stones/leaves), A = fine fbm (period 32)
//  water normals: RGB normal map from a periodic fbm height field.
import * as THREE from 'three';

const SIZE = 256;

function hashI(x: number, y: number, s: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 982451653);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** periodic value noise in [0,1] */
function pnoise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const m = (a: number) => ((a % period) + period) % period;
  const x0 = m(xi), x1 = m(xi + 1), y0 = m(yi), y1 = m(yi + 1);
  const a = hashI(x0, y0, seed), b = hashI(x1, y0, seed), c = hashI(x0, y1, seed), d = hashI(x1, y1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function pfbm(x: number, y: number, period: number, oct: number, seed: number): number {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { s += a * pnoise(x * f, y * f, period * f, seed + i * 31); n += a; f *= 2; a *= 0.5; }
  return s / n;
}
function cellEdge(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  let f1 = 9, f2 = 9;
  for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
    const cx = xi + ox, cy = yi + oy;
    const mx = ((cx % period) + period) % period, my = ((cy % period) + period) % period;
    const px = cx + hashI(mx, my, seed), py = cy + hashI(mx, my, seed + 7);
    const d = Math.hypot(px - x, py - y);
    if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
  }
  return Math.min(1, (f2 - f1) * 1.6);
}

export interface NoiseData { tex: THREE.DataTexture; data: Uint8Array; size: number }

let cached: NoiseData | null = null;
export function noiseTexture(): NoiseData {
  if (cached) return cached;
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const u = x / SIZE, v = y / SIZE, i = (y * SIZE + x) * 4;
    data[i] = pfbm(u * 8, v * 8, 8, 4, 11) * 255;
    data[i + 1] = pfbm(u * 4, v * 4, 4, 5, 23) * 255;
    data[i + 2] = cellEdge(u * 12, v * 12, 12, 5) * 255;
    data[i + 3] = pfbm(u * 32, v * 32, 32, 3, 47) * 255;
  }
  // stretch contrast of the fbm channels (fbm clusters around 0.5)
  for (const ch of [0, 1, 3]) {
    let mn = 255, mx = 0;
    for (let i = ch; i < data.length; i += 4) { mn = Math.min(mn, data[i]); mx = Math.max(mx, data[i]); }
    const k = 255 / Math.max(1, mx - mn);
    for (let i = ch; i < data.length; i += 4) data[i] = (data[i] - mn) * k;
  }
  const tex = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true; tex.anisotropy = 4; tex.needsUpdate = true;
  cached = { tex, data, size: SIZE };
  return cached;
}

/** bilinear CPU sample of the noise texture channel (matches GPU repeat sampling) */
export function sampleNoise(u: number, v: number, ch: number): number {
  const n = noiseTexture();
  const x = u * SIZE - 0.5, y = v * SIZE - 0.5;
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const g = (a: number, b: number) => n.data[((((b % SIZE) + SIZE) % SIZE) * SIZE + (((a % SIZE) + SIZE) % SIZE)) * 4 + ch] / 255;
  const a = g(xi, yi), b = g(xi + 1, yi), c = g(xi, yi + 1), d = g(xi + 1, yi + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

let waterN: THREE.DataTexture | null = null;
export function waterNormalTexture(): THREE.DataTexture {
  if (waterN) return waterN;
  const S = 256, hgt = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    // anisotropic ripples + fbm chop
    hgt[y * S + x] = pfbm(u * 6, v * 6, 6, 5, 91) * 0.7 + pfbm(u * 16, v * 16, 16, 3, 17) * 0.3;
  }
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const hx = hgt[y * S + ((x + 1) % S)] - hgt[y * S + ((x - 1 + S) % S)];
    const hy = hgt[((y + 1) % S) * S + x] - hgt[((y - 1 + S) % S) * S + x];
    const nx = -hx * 6, ny = -hy * 6, nz = 1, l = Math.hypot(nx, ny, nz);
    const i = (y * S + x) * 4;
    data[i] = (nx / l * 0.5 + 0.5) * 255; data[i + 1] = (ny / l * 0.5 + 0.5) * 255; data[i + 2] = (nz / l * 0.5 + 0.5) * 255; data[i + 3] = hgt[y * S + x] * 255;
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  waterN = t;
  return t;
}
