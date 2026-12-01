// Palette-texture repaint. KayKit textures are an 8x4 grid of gradient swatches; meshes
// sample one swatch per material region. We repaint swatches per fighter/tint while keeping
// each swatch's original light→dark shading (luminance ratio), at a reduced 256² size.
import * as THREE from 'three';

/** cell index (row*8+col) → color. number = keep original shading; [top,bottom] = explicit gradient. */
export type CellPaint = Record<number, number | [number, number]>;

const SIZE = 256, CW = SIZE / 8, CH = SIZE / 4;
const cache = new Map<string, THREE.Texture>();
const baseData = new WeakMap<object, ImageData>();

function baseImageData(img: CanvasImageSource & { width: number; height: number }): ImageData {
  let d = baseData.get(img as object);
  if (!d) {
    const c = document.createElement('canvas'); c.width = c.height = SIZE;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, SIZE, SIZE);
    d = g.getImageData(0, 0, SIZE, SIZE);
    baseData.set(img as object, d);
  }
  return d;
}
const hexRgb = (h: number) => ({ r: ((h >> 16) & 255) / 255, g: ((h >> 8) & 255) / 255, b: (h & 255) / 255 });
const lum = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

/** paint + lift every pixel above a hue-tinted dark floor (no pure black anywhere on a fighter) */
export function paintTexture(base: THREE.Texture, paint: CellPaint, key: string, floor = 0x262a33): THREE.Texture {
  const ck = (base.uuid) + '|' + key + '|' + floor;
  const hit = cache.get(ck); if (hit) return hit;
  const src = baseImageData(base.image as any);
  const out = new ImageData(new Uint8ClampedArray(src.data), SIZE, SIZE);
  const d = out.data;
  for (const k in paint) {
    const cell = +k, cx = (cell % 8) * CW, cy = Math.floor(cell / 8) * CH;
    const p = paint[cell];
    if (Array.isArray(p)) {
      const a = hexRgb(p[0]), b = hexRgb(p[1]);
      for (let y = 0; y < CH; y++) {
        const t = y / (CH - 1);
        const r = (a.r + (b.r - a.r) * t) * 255, g = (a.g + (b.g - a.g) * t) * 255, bl = (a.b + (b.b - a.b) * t) * 255;
        for (let x = 0; x < CW; x++) { const i = ((cy + y) * SIZE + cx + x) * 4; d[i] = r; d[i + 1] = g; d[i + 2] = bl; d[i + 3] = 255; }
      }
    } else {
      const tc = hexRgb(p);
      // reference luminance: the swatch at ~30% height, left side
      const ri = ((cy + Math.floor(CH * 0.3)) * SIZE + cx + 4) * 4;
      const ref = Math.max(8, lum(src.data[ri], src.data[ri + 1], src.data[ri + 2]));
      for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
        const i = ((cy + y) * SIZE + cx + x) * 4;
        // soften the original contrast a little so recolors stay saturated toward the bottom
        let k2 = lum(src.data[i], src.data[i + 1], src.data[i + 2]) / ref; k2 = 0.35 + 0.65 * k2;
        d[i] = Math.min(255, tc.r * 255 * k2); d[i + 1] = Math.min(255, tc.g * 255 * k2); d[i + 2] = Math.min(255, tc.b * 255 * k2); d[i + 3] = 255;
      }
    }
  }
  { const F = hexRgb(floor), fr = F.r * 255, fg = F.g * 255, fb = F.b * 255;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = fr + d[i] * (1 - F.r); d[i + 1] = fg + d[i + 1] * (1 - F.g); d[i + 2] = fb + d[i + 2] * (1 - F.b);
    } }
  const c = document.createElement('canvas'); c.width = c.height = SIZE;
  c.getContext('2d')!.putImageData(out, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  cache.set(ck, tex);
  return tex;
}
