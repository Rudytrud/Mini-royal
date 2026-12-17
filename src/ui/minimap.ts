import { winter, onMapChange } from '../shared/theme';
// Canvas minimap + full island map. Static base (terrain, coast, river, roads, buildings) is rendered
// once into an offscreen canvas; zone, labels and markers are drawn per frame.
import { MAP, coastRadius, heightAt } from '../shared/map';
import type { FighterState, Vec2, ZoneState } from '../shared/types';

const WORLD = 210;
const COAST: { x: number; z: number }[] = [];
for (let i = 0; i < 120; i++) { const th = (i / 120) * Math.PI * 2, r = coastRadius(th) + 3; COAST.push({ x: Math.cos(th) * r, z: Math.sin(th) * r }); } // half-extent in meters rendered into the base
const PPM = 2; // base pixels per meter
let BASE: HTMLCanvasElement | null = null;
const BASES = new Map<number, HTMLCanvasElement>();

function buildBase(px: number = PPM): HTMLCanvasElement {
  const PPM = px;
  // Painted look (refs/5-island-map.png): soft hill-shaded terrain, glowing shallows, tree canopies, ink-edged roofs.
  const S = WORLD * 2 * PPM;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d')!;
  const X = (x: number) => (x + WORLD) * PPM;
  // sea: deep at the edges, lifting toward the island
  const sea = g.createRadialGradient(S / 2, S / 2, S * 0.28, S / 2, S / 2, S * 0.72);
  sea.addColorStop(0, '#1f7fa8'); sea.addColorStop(0.55, '#155f88'); sea.addColorStop(1, '#0b3352');
  g.fillStyle = sea; g.fillRect(0, 0, S, S);
  const coast = (pad: number) => {
    g.beginPath();
    for (let i = 0; i <= 240; i++) { const th = (i / 240) * Math.PI * 2, r = coastRadius(th) + pad; const x = Math.cos(th) * r, z = Math.sin(th) * r; i ? g.lineTo(X(x), X(z)) : g.moveTo(X(x), X(z)); }
    g.closePath();
  };
  // coastline glow: blurred turquoise shallows, then a crisp lighter lip and sand
  g.save(); g.shadowColor = 'rgba(120,230,255,.85)'; g.shadowBlur = 26 * PPM; coast(12); g.fillStyle = 'rgba(64,182,214,.75)'; g.fill(); g.restore();
  coast(7); g.fillStyle = '#4cc0dc'; g.fill();
  coast(4.5); g.fillStyle = '#8fe0ea'; g.fill();
  coast(2.5); g.fillStyle = '#ecd9a2'; g.fill();
  // terrain: 2 m samples, hill-shaded from the north-west, upscaled smoothly for a painted finish
  const step = 2, N = Math.round((WORLD * 2) / step);
  const small = document.createElement('canvas'); small.width = small.height = N;
  const sg = small.getContext('2d')!;
  const img = sg.createImageData(N, N);
  const hs = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) hs[j * N + i] = heightAt(-WORLD + (i + 0.5) * step, -WORLD + (j + 0.5) * step);
  const mix = (a: number[], b: number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const SAND = [232, 212, 156], LOW = winter ? [220, 228, 230] : [132, 196, 86],
    MID = winter ? [186, 205, 219] : [96, 168, 70], HIGH = winter ? [149, 177, 199] : [70, 134, 62], ROCK = [146, 140, 126], SNOW = [222, 220, 210];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i, hgt = hs[k];
    const o = k * 4;
    if (hgt < 0.2) { img.data[o + 3] = 0; continue; }
    let col: number[];
    if (hgt < 0.9) col = SAND;
    else if (hgt < 1.6) col = mix(SAND, LOW, (hgt - 0.9) / 0.7);
    else if (hgt < 6) col = mix(LOW, MID, (hgt - 1.6) / 4.4);
    else if (hgt < 11) col = mix(MID, HIGH, (hgt - 6) / 5);
    else if (hgt < 17) col = mix(HIGH, ROCK, (hgt - 11) / 6);
    else col = mix(ROCK, SNOW, Math.min(1, (hgt - 17) / 8));
    const hl = hs[k - 1] ?? hgt, hu = hs[k - N] ?? hgt;
    const shade = Math.max(-0.38, Math.min(0.3, ((hl - hgt) + (hu - hgt)) * 0.16)); // lit from the NW
    const f = 1 + shade;
    img.data[o] = Math.min(255, col[0] * f); img.data[o + 1] = Math.min(255, col[1] * f); img.data[o + 2] = Math.min(255, col[2] * f); img.data[o + 3] = 255;
  }
  sg.putImageData(img, 0, 0);
  g.save(); coast(0.5); g.clip();
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(small, 0, 0, S, S);
  g.restore();
  // river: darker banks, bright channel, light centre sheen
  g.lineCap = 'round'; g.lineJoin = 'round';
  const river = () => { g.beginPath(); MAP.river.forEach((p, i) => (i ? g.lineTo(X(p.x), X(p.z)) : g.moveTo(X(p.x), X(p.z)))); };
  river(); g.strokeStyle = '#2a6f86'; g.lineWidth = (MAP.riverHalfWidth * 2 + 2.5) * PPM; g.stroke();
  river(); g.strokeStyle = '#3aa6d0'; g.lineWidth = MAP.riverHalfWidth * 2 * PPM; g.stroke();
  river(); g.strokeStyle = 'rgba(170,235,255,.35)'; g.lineWidth = MAP.riverHalfWidth * 0.7 * PPM; g.stroke();
  // roads: soft edge + fill
  for (const r of MAP.roads) {
    const path = () => { g.beginPath(); r.pts.forEach((p, i) => (i ? g.lineTo(X(p.x), X(p.z)) : g.moveTo(X(p.x), X(p.z)))); };
    path(); g.strokeStyle = r.kind === 'road' ? 'rgba(40,40,44,.55)' : 'rgba(110,84,52,.5)'; g.lineWidth = (r.width * 0.8 + 1.4) * PPM; g.stroke();
    path(); g.strokeStyle = r.kind === 'road' ? '#6b6862' : '#b79063'; g.lineWidth = r.width * 0.8 * PPM; g.stroke();
  }
  for (const b of MAP.bridges) {
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(X(b.x - b.w / 2) + 2, X(b.z - b.d / 2) + 2, b.w * PPM, b.d * PPM);
    g.fillStyle = '#b9ab92'; g.fillRect(X(b.x - b.w / 2), X(b.z - b.d / 2), b.w * PPM, b.d * PPM);
  }
  // rocks and tree canopies (from the shared obstacle list) with soft drop shadows
  for (const o of MAP.obstacles) {
    if (o.kind !== 'rock' && o.kind !== 'tree' && o.kind !== 'pine') continue;
    const r = Math.max(1.2, o.r || Math.max(o.w, o.d) / 2) * PPM * (o.kind === 'rock' ? 1.1 : 2.1);
    g.fillStyle = 'rgba(10,30,10,.32)'; g.beginPath(); g.arc(X(o.x) + r * 0.35, X(o.z) + r * 0.35, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = o.kind === 'rock' ? '#8e8c84' : winter ? '#265455' : o.kind === 'pine' ? '#2f6a3a' : '#3f8a3c'; g.beginPath(); g.arc(X(o.x), X(o.z), r, 0, Math.PI * 2); g.fill();
    g.fillStyle = o.kind === 'rock' ? 'rgba(255,255,255,.22)' : winter ? '#cfebff' : 'rgba(170,230,120,.35)'; g.beginPath(); g.arc(X(o.x) - r * 0.3, X(o.z) - r * 0.3, r * 0.5, 0, Math.PI * 2); g.fill();
  }
  // buildings: shadow, ink edge, roof colour with a lit ridge
  for (const b of MAP.buildings) {
    const x = X(b.x - b.w / 2), y = X(b.z - b.d / 2), w = b.w * PPM, d = b.d * PPM;
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x + 3, y + 3, w, d);
    g.fillStyle = '#1b1a22'; g.fillRect(x - 1, y - 1, w + 2, d + 2);
    g.fillStyle = '#' + (b.roofColor >>> 0).toString(16).padStart(6, '0'); g.fillRect(x, y, w, d);
    g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(x, y, w, d * 0.45);
  }
  return c;
}
onMapChange(() => { BASE = null; BASES.clear(); });
export function minimapBase(ppm = PPM) {
  if (ppm === PPM) return (BASE ??= buildBase(PPM));
  let hit = BASES.get(ppm);
  if (!hit) { hit = buildBase(ppm); BASES.set(ppm, hit); }
  return hit;
}

export interface MapDraw {
  flight?: import('../shared/types').Flight | null;
  center: Vec2;
  span: number; // meters across the canvas
  /** Pixels per meter for the static island plate. Default matches the in-game minimap. */
  ppm?: number;
  zone: ZoneState | null;
  me?: FighterState | null; // arrow
  allies?: FighterState[];
  others?: FighterState[] | null; // spectator-only extra info
  highlight?: number; // fighter id
  labels?: 'all' | 'near' | 'none';
}

export function drawMap(cv: HTMLCanvasElement, d: MapDraw) {
  const g = cv.getContext('2d')!;
  const W = cv.width, H = cv.height, S = Math.min(W, H);
  const k = S / d.span; // px per meter
  const sx = (x: number) => (x - d.center.x) * k + W / 2, sz = (z: number) => (z - d.center.z) * k + H / 2;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#0d3a5c'; g.fillRect(0, 0, W, H);
  const ppm = d.ppm ?? PPM;
  const base = minimapBase(ppm);
  const bx = (d.center.x - d.span / 2 * (W / S) + WORLD) * ppm, bz = (d.center.z - d.span / 2 * (H / S) + WORLD) * ppm;
  g.imageSmoothingEnabled = true;
  g.drawImage(base, bx, bz, d.span * (W / S) * ppm, d.span * (H / S) * ppm, 0, 0, W, H);

  const z = d.zone;
  if (z) {
    // storm outside the current zone (land only, so the sea keeps its colour)
    g.save();
    g.beginPath(); COAST.forEach((p, i) => (i ? g.lineTo(sx(p.x), sz(p.z)) : g.moveTo(sx(p.x), sz(p.z)))); g.closePath(); g.clip();
    g.beginPath(); g.rect(0, 0, W, H); g.arc(sx(z.center.x), sz(z.center.z), Math.max(0, z.radius * k), 0, Math.PI * 2, true);
    g.fillStyle = d.labels === 'all' ? 'rgba(225,45,60,.14)' : 'rgba(225,45,60,.22)'; g.fill('evenodd');
    g.restore();
    g.save(); g.shadowColor = 'rgba(255,70,90,.9)'; g.shadowBlur = S / 45;
    g.lineWidth = Math.max(1.5, S / 110); g.strokeStyle = '#ff5a6e';
    g.beginPath(); g.arc(sx(z.center.x), sz(z.center.z), Math.max(0, z.radius * k), 0, Math.PI * 2); g.stroke(); g.restore();
    if (z.nextRadius < z.radius - 0.5) {
      g.setLineDash([S / 40, S / 60]); g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = Math.max(1.2, S / 140);
      g.beginPath(); g.arc(sx(z.nextCenter.x), sz(z.nextCenter.z), Math.max(1, z.nextRadius * k), 0, Math.PI * 2); g.stroke();
      g.setLineDash([]);
      // route hint when outside the next zone
      if (d.me && d.me.alive && d.me.drop === 'landed') {
        const dx = d.me.pos.x - z.nextCenter.x, dz = d.me.pos.z - z.nextCenter.z, dist = Math.hypot(dx, dz);
        if (dist > z.nextRadius) {
          const ex = z.nextCenter.x + (dx / dist) * z.nextRadius, ez = z.nextCenter.z + (dz / dist) * z.nextRadius;
          g.setLineDash([3, 4]); g.strokeStyle = 'rgba(255,193,7,.9)'; g.lineWidth = 1.5;
          g.beginPath(); g.moveTo(sx(d.me.pos.x), sz(d.me.pos.z)); g.lineTo(sx(ex), sz(ez)); g.stroke(); g.setLineDash([]);
        }
      }
    }
  }
  // labels: a fixed on-screen size (14 px on the island map, 12 px on minimaps) with a dark stroke; never clipped
  if (d.labels !== 'none') {
    const disp = cv.clientWidth || W;
    const big = d.labels === 'all' && disp >= 400;
    const px = big ? 14 : 12;
    const fs = Math.round(px * (W / disp));
    g.font = `800 ${fs}px "Barlow Condensed", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineJoin = 'round';
    for (const r of MAP.regions) {
      let x = sx(r.center.x); const y = sz(r.center.z);
      const name = big ? r.name.toUpperCase() : r.name;
      const tw = g.measureText(name).width / 2 + fs * 0.3;
      if (y < fs || y > H - fs || x < -tw || x > W + tw) continue;
      if (d.labels === 'near') {
        if (x < tw || x > W - tw) { if (x < tw * 0.2 || x > W - tw * 0.2) continue; x = Math.max(tw, Math.min(W - tw, x)); }
        if (d.me && Math.hypot(x - sx(d.me.pos.x), y - sz(d.me.pos.z)) < S * 0.09) continue; // keep the arrow readable
      }
      let ly = y;
      if (d.labels === 'all') {
        x = Math.max(tw, Math.min(W - tw, x));
        if (d.me && Math.abs(sx(d.me.pos.x) - x) < tw && Math.abs(sz(d.me.pos.z) - y) < fs * 1.2) ly = y + fs * 1.5; // keep the arrow clear
      }
      g.lineWidth = fs * 0.32; g.strokeStyle = 'rgba(8,14,28,.92)'; g.strokeText(name, x, ly);
      g.fillStyle = '#FFFFFF'; g.fillText(name, x, ly);
    }
  }
  if (d.me && d.allies) for (const f of d.allies) {
    if (!f.alive || f.drop === 'ship' || f.id === d.me.id || f.teamId !== d.me.teamId) continue;
    g.beginPath(); g.arc(sx(f.pos.x), sz(f.pos.z), 5, 0, Math.PI * 2);
    g.fillStyle = '#32ffdb'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#082c39'; g.stroke();
  }
  const line = d.flight;
  if (line && line.elapsed < line.duration) {
    g.save();
    g.beginPath(); g.moveTo(sx(line.start.x), sz(line.start.z)); g.lineTo(sx(line.end.x), sz(line.end.z));
    g.strokeStyle = '#0b1a35'; g.lineWidth = S / 85; g.stroke();
    g.setLineDash([S / 35, S / 60]); g.strokeStyle = '#fff'; g.lineWidth = S / 150; g.stroke();
    g.setLineDash([]);
    g.translate(sx(line.pos.x), sz(line.pos.z));
    g.rotate(Math.atan2(line.end.z - line.start.z, line.end.x - line.start.x));
    g.scale(S / 360, S / 360);
    g.beginPath(); g.moveTo(17, 0); g.lineTo(-10, -13); g.lineTo(-5, 0); g.lineTo(-10, 13); g.closePath();
    g.lineWidth = 4; g.strokeStyle = '#092341'; g.stroke(); g.fillStyle = '#61faff'; g.fill();
    g.restore();
  }
  // spectator markers
  if (d.others) {
    for (const f of d.others) {
      if (!f.alive || f.drop === 'ship') continue;
      const x = sx(f.pos.x), y = sz(f.pos.z);
      if (x < -4 || y < -4 || x > W + 4 || y > H + 4) continue;
      const hl = f.id === d.highlight;
      g.beginPath(); g.arc(x, y, hl ? 5 : 3, 0, Math.PI * 2);
      g.fillStyle = hl ? '#FFC107' : f.owner === 'human' ? '#22D3EE' : '#F8FAFC';
      g.fill(); g.lineWidth = 1.5; g.strokeStyle = 'rgba(8,14,28,.9)'; g.stroke();
    }
  }
  // player arrow
  if (d.me && d.me.alive && d.me.drop !== 'ship') {
    const x = sx(d.me.pos.x), y = sz(d.me.pos.z), a = d.me.facing, r = Math.min(14, Math.max(7, S / 22));
    g.save(); g.translate(x, y); g.rotate(a + Math.PI / 2);
    g.beginPath(); g.moveTo(0, -r); g.lineTo(r * 0.7, r * 0.75); g.lineTo(0, r * 0.35); g.lineTo(-r * 0.7, r * 0.75); g.closePath();
    g.fillStyle = '#FFC107'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#0B1222'; g.stroke();
    g.restore();
  }
}
