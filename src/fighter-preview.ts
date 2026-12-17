import { winter, currentMap, onMapChange } from './shared/theme';
// Rotating 3D fighter preview for menu/lobby/results cards. One shared offscreen renderer
// draws every mounted preview into its own 2D canvas (cheap: only visible previews render).
import * as THREE from 'three';
import { loadBaseAssets } from './render/actors/assets';
import { getTemplate, instantiate } from './render/actors/template';
import type { Cosmetics } from './shared/types';
import type { FighterPreviewHandle } from './ui/types';

let renderer: THREE.WebGLRenderer | null = null;
interface Mounted { release(): void; el: HTMLElement; canvas: HTMLCanvasElement; scene: THREE.Scene; cam: THREE.PerspectiveCamera; model: THREE.Object3D | null; t: number; mixer: THREE.AnimationMixer | null; key: string; alive: boolean; yaw: number }
const mounted = new Set<Mounted>();
let looping = false;
onMapChange(() => {
  // Hidden screens keep their preview handles until the next enter().
  for (const m of mounted) { m.key = ''; m.release(); }
});

function ensureRenderer() {
  if (renderer) return renderer;
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  return renderer;
}

function loop() {
  looping = true;
  let last = performance.now();
  const tick = () => {
    if (mounted.size === 0) { looping = false; return; }
    requestAnimationFrame(tick);
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
    const r = ensureRenderer();
    for (const m of mounted) {
      if (!m.el.isConnected) { m.alive = false; m.release(); mounted.delete(m); continue; }
      if (m.el.closest('.is-hidden')) continue;
      const w = m.el.clientWidth, h = m.el.clientHeight;
      if (w < 8 || h < 8 || !m.model) continue;
      m.mixer?.update(dt);
      m.t += dt;
      m.model.rotation.y = m.yaw + Math.sin(m.t * 0.55) * 0.08;
      const dpr = r.getPixelRatio();
      if (m.canvas.width !== Math.round(w * dpr) || m.canvas.height !== Math.round(h * dpr)) { m.canvas.width = Math.round(w * dpr); m.canvas.height = Math.round(h * dpr); }
      r.setSize(w, h, false);
      m.cam.aspect = w / h; m.cam.updateProjectionMatrix();
      r.render(m.scene, m.cam);
      const g = m.canvas.getContext('2d')!;
      g.clearRect(0, 0, m.canvas.width, m.canvas.height);
      g.drawImage(r.domElement, 0, 0, m.canvas.width, m.canvas.height);
    }
  };
  requestAnimationFrame(tick);
}

export function mountFighterPreview(el: HTMLElement, cosmetics: Cosmetics): FighterPreviewHandle {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
  if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
  el.appendChild(canvas);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfff1dc, 0x2a3550, 1.6));
  const key = new THREE.DirectionalLight(0xffe2b8, 2.6); key.position.set(2.5, 4, 3); scene.add(key);
  const rim = new THREE.DirectionalLight(0x7fc8ff, 1.6); rim.position.set(-3, 2.5, -3); scene.add(rim);
  const cam = new THREE.PerspectiveCamera(28, 1, 0.1, 50); cam.position.set(0, 1.25, winter ? 5.1 : 4.6); cam.lookAt(0, winter ? 1.08 : 0.92, 0);
  const m: Mounted = { release, el, canvas, scene, cam, model: null, t: 0, mixer: null, key: '', alive: true, yaw: 0.4 };
  if (el.dataset.spin !== 'off') {
    let dragging = false;
    let lastX = 0;
    el.style.touchAction = 'pan-y';
    el.addEventListener('pointerdown', (e) => { dragging = true; lastX = e.clientX; el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', (e) => { if (!dragging) return; m.yaw += (e.clientX - lastX) * 0.01; lastX = e.clientX; });
    const stop = () => { dragging = false; };
    el.addEventListener('pointerup', stop);
    el.addEventListener('pointercancel', stop);
  }
  function release() {
    if (!m.model) return;
    m.mixer?.uncacheRoot(m.model);
    m.model.traverse(o => { if (o instanceof THREE.SkinnedMesh) o.skeleton.dispose(); });
    scene.remove(m.model);
    m.model = m.mixer = null;
  }
  mounted.add(m);
  const set = async (c: Cosmetics) => {
    const k = `${currentMap()}:${c.character}:${c.tint}:${c.backpack}`;
    if (k === m.key) return; m.key = k;
    const assets = await loadBaseAssets('/assets/characters/');
    if (!m.alive || m.key !== k) return;
    release();
    cam.position.z = winter ? 5.1 : 4.6;
    cam.lookAt(0, winter ? 1.08 : 0.92, 0);
    const model = instantiate(getTemplate(assets, c.character, c.tint, c.backpack));
    model.rotation.y = 0.32;
    scene.add(model);
    m.model = model;
    m.mixer = new THREE.AnimationMixer(model);
    const idle = assets.clips.full.get('Idle') ?? assets.clips.full.get('2H_Melee_Idle');
    if (idle) m.mixer.clipAction(idle).play();
  };
  void set(cosmetics);
  if (!looping) loop();
  return {
    update: (c) => void set(c),
    dispose: () => { m.alive = false; release(); mounted.delete(m); canvas.remove(); },
  };
}
