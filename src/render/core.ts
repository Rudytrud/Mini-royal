// Renderer bootstrap shared by the game and preview pages. World agent may extend lighting/post here.
import * as THREE from 'three';
import type { Quality, RenderContext } from './contracts';

/**
 * Warm horizon *height* fog: THREE.Fog distance factor, attenuated with world height so low ground
 * and the sea haze out toward the horizon while peaks / tall props stay crisp. World height is
 * recovered from mvPosition with the (rigid) view matrix, so it works for every material incl.
 * instanced / skinned / custom ShaderMaterials that include the standard fog chunks.
 */
let fogInstalled = false;
function installHeightFog() {
  if (fogInstalled) return; fogInstalled = true;
  const C = THREE.ShaderChunk as Record<string, string>;
  C.fog_pars_vertex = `#ifdef USE_FOG\n\tvarying float vFogDepth;\n\tvarying float vFogWY;\n#endif`;
  C.fog_vertex = `#ifdef USE_FOG\n\tvFogDepth = - mvPosition.z;\n\tvFogWY = cameraPosition.y + dot(viewMatrix[1].xyz, mvPosition.xyz);\n#endif`;
  C.fog_pars_fragment = `#ifdef USE_FOG\n\tuniform vec3 fogColor;\n\tvarying float vFogDepth;\n\tvarying float vFogWY;\n\t#ifdef FOG_EXP2\n\t\tuniform float fogDensity;\n\t#else\n\t\tuniform float fogNear;\n\t\tuniform float fogFar;\n\t#endif\n#endif`;
  C.fog_fragment = `#ifdef USE_FOG\n\t#ifdef FOG_EXP2\n\t\tfloat fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );\n\t#else\n\t\tfloat fogFactor = smoothstep( fogNear, fogFar, vFogDepth );\n\t\tfogFactor = max(fogFactor * (1.0 - 0.55 * smoothstep(2.0, 34.0, vFogWY)), 0.42 * smoothstep(fogNear * 0.55, fogFar * 1.1, vFogDepth) * (1.0 - smoothstep(0.0, 16.0, vFogWY)));\n\t#endif\n\tgl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );\n#endif`;
}

/** golden-hour sun, low in the west-north-west (~27 deg elevation), FROM the sun TO the ground.
 *  Side/back light (camera looks north): rim-lit silhouettes and long shadows toward the viewer so
 *  terrain relief reads, instead of flat front light. */
export const SUN_DIR = new THREE.Vector3(0.84, -0.96, 0.3).normalize(); // ~47 deg elevation (was ~27): short shadows over combat lanes, still warm golden light

export function detectQuality(): Quality {
  const q = new URLSearchParams(location.search).get('q') as Quality | null;
  if (q === 'low' || q === 'medium' || q === 'high') return q;
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && innerWidth < 1100);
  return mobile ? 'medium' : 'high';
}

export function createRenderContext(canvasParent: HTMLElement, quality = detectQuality()): RenderContext {
  const renderer = new THREE.WebGLRenderer({ antialias: quality !== 'low', powerPreference: 'high-performance', preserveDrawingBuffer: true });
  const dprCap = quality === 'high' ? 2 : quality === 'medium' ? 1.5 : 1;
  renderer.setPixelRatio(Math.min(devicePixelRatio, dprCap));
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = quality !== 'low';
  renderer.shadowMap.type = THREE.PCFShadowMap; // r187: PCF + shadow.radius = soft filtered shadows
  installHeightFog();
  canvasParent.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 0.5, 1200);
  camera.position.set(0, 40, 30);
  camera.lookAt(0, 0, 0);

  const cbs: ((dt: number, t: number) => void)[] = [];
  const sunDir = SUN_DIR.clone();
  const ctx: RenderContext = { renderer, scene, camera, quality, onFrame: (cb) => cbs.push(cb), sunDir };

  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  });

  let last = performance.now(), t = 0, hidden = false;
  document.addEventListener('visibilitychange', () => { hidden = document.hidden; last = performance.now(); });
  const loop = () => {
    requestAnimationFrame(loop);
    if (hidden) return; // backgrounded tab: skip rendering (sim keeps its own clock)
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000); last = now; t += dt;
    for (const cb of cbs) cb(dt, t);
    if (!(ctx as any).customRender) renderer.render(scene, camera);
    else (ctx as any).customRender();
  };
  requestAnimationFrame(loop);
  return ctx;
}
