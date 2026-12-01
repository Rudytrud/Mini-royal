// Compact name label + human/AI marker sprite shown above each fighter.
import * as THREE from 'three';

const W = 256, H = 56;

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

/** draws into an existing canvas (labels are re-used across matches) */
export function drawLabel(c: HTMLCanvasElement, name: string, human: boolean, accent: string) {
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, W, H);
  g.font = '700 26px "Barlow Condensed","Arial Narrow",Arial,sans-serif';
  const text = name.length > 14 ? name.slice(0, 13) + '…' : name;
  const tw = Math.min(W - 56, g.measureText(text).width);
  const bw = tw + 50, x0 = (W - bw) / 2;
  g.fillStyle = 'rgba(14,18,28,0.62)'; roundRect(g, x0, 10, bw, 36, 10); g.fill();
  // marker: human = filled person glyph in accent, AI = chip glyph in grey
  const cx = x0 + 20, cy = 28;
  if (human) {
    g.fillStyle = accent;
    g.beginPath(); g.arc(cx, cy - 6, 5.5, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(cx, cy + 8, 9, 6.5, 0, Math.PI, 0); g.fill();
  } else {
    g.strokeStyle = '#c9d1dc'; g.lineWidth = 2.2; g.strokeRect(cx - 7, cy - 7, 14, 14);
    g.fillStyle = '#c9d1dc'; g.fillRect(cx - 3, cy - 3, 6, 6);
    for (let i = -1; i <= 1; i += 2) for (let j = -4; j <= 4; j += 4) { g.fillRect(cx + i * 10 - 1.5, cy + j - 1, 3, 2); g.fillRect(cx + j - 1, cy + i * 10 - 1.5, 2, 3); }
  }
  g.fillStyle = '#ffffff'; g.textBaseline = 'middle';
  g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 3;
  g.fillText(text, x0 + 36, 29, tw);
  g.shadowBlur = 0;
}

export function makeLabel(): THREE.Sprite {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 2;
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, transparent: true, toneMapped: false });
  const s = new THREE.Sprite(mat);
  s.scale.set(1.9, (1.9 * H) / W, 1);
  s.center.set(0.5, 0);
  s.renderOrder = 20;
  s.userData.canvas = c;
  return s;
}
export function setLabel(s: THREE.Sprite, name: string, human: boolean, accent: string) {
  const key = name + '|' + human;
  if (s.userData.key === key) return;
  s.userData.key = key;
  drawLabel(s.userData.canvas, name, human, accent);
  (s.material as THREE.SpriteMaterial).map!.needsUpdate = true;
}
