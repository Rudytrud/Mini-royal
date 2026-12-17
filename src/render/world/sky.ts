import { palette } from '../../shared/theme';
// Golden-hour sky dome (gradient + sun glow + soft procedural clouds), sun + hemisphere lights,
// PMREM environment from the sky (so metals, glass and water reflect the sky), and distance haze.
import * as THREE from 'three';
import type { RenderContext } from '../contracts';
import { shared } from './uber';

const skyColors = () => ({
  zenith: new THREE.Color(palette.sky.zenith),
  mid: new THREE.Color(palette.sky.mid),
  horizon: new THREE.Color(palette.sky.horizon),
  haze: new THREE.Color(palette.sky.haze),
  sun: new THREE.Color(palette.light.sun),
});

function skyMaterial(SKY: ReturnType<typeof skyColors>, sunTo: THREE.Vector3, clouds: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false,
    uniforms: {
      uSun: { value: sunTo }, uZen: { value: SKY.zenith }, uMid: { value: SKY.mid }, uHor: { value: SKY.horizon }, uHaze: { value: SKY.haze },
      uSunC: { value: SKY.sun }, uNoise: shared.uNoise, uTime: shared.uTime, uClouds: { value: clouds ? 1 : 0 },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w * 0.99999; }`,
    fragmentShader: /* glsl */`
      varying vec3 vDir;
      uniform vec3 uSun, uZen, uMid, uHor, uHaze, uSunC; uniform sampler2D uNoise; uniform float uTime, uClouds;
      void main(){
        vec3 d = normalize(vDir);
        float y = d.y;
        float sd = max(dot(d, uSun), 0.0);
        // golden hour: warm peach horizon band -> soft lilac transition -> deep blue zenith
        vec3 col = mix(uHor, mix(uHor, uMid, 0.55) * vec3(1.02, 0.94, 1.0), smoothstep(0.0, 0.09, y));
        col = mix(col, uMid, smoothstep(0.06, 0.3, y));
        col = mix(col, uZen, smoothstep(0.25, 0.9, y));
        // warmer, brighter horizon toward the sun, cooler opposite
        col = mix(col, uSunC * 1.1, pow(sd, 2.5) * 0.6 * (1.0 - smoothstep(0.0, 0.55, y)));
        col *= mix(vec3(0.94, 0.96, 1.04), vec3(1.0), smoothstep(-0.3, 0.6, dot(normalize(d.xz + 1e-4), normalize(uSun.xz + 1e-4))));
        col = mix(col, uHaze, 1.0 - smoothstep(-0.05, 0.06, y));
        // clouds on a virtual plane
        if (uClouds > 0.5 && y > 0.0) {
          vec2 cp = d.xz / (y + 0.12) * 0.32 + vec2(uTime * 0.002, uTime * 0.001);
          float c = texture2D(uNoise, cp * 0.6).g * 0.6 + texture2D(uNoise, cp * 1.7).r * 0.3 + texture2D(uNoise, cp * 4.1).a * 0.1;
          float cm = smoothstep(0.5, 0.78, c) * smoothstep(0.0, 0.12, y) * (1.0 - smoothstep(0.55, 0.95, y) * 0.6);
          vec3 cc = mix(vec3(1.0, 0.86, 0.72), vec3(1.0, 0.97, 0.92), smoothstep(0.55, 0.85, c));
          cc = mix(cc * 0.82, uSunC * 1.25, pow(sd, 6.0) * 0.7);
          col = mix(col, cc, cm * 0.85);
        }
        col += uSunC * (pow(sd, 5.0) * 0.18 + pow(sd, 24.0) * 0.45 + pow(sd, 260.0) * 1.4 + smoothstep(0.9993, 0.9997, sd) * 6.0);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

export interface SkyRig {
  dome: THREE.Mesh; sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight; fog: THREE.Fog;
  shadowExtent: number; dispose(): void;
}

export function buildSky(ctx: RenderContext, parent: THREE.Object3D): SkyRig {
  const SKY = skyColors();
  const { scene, renderer, quality } = ctx;
  const sunTo = ctx.sunDir.clone().multiplyScalar(-1).normalize(); // direction TO the sun
  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), skyMaterial(SKY, sunTo, true));
  dome.name = 'sky'; dome.frustumCulled = false; dome.renderOrder = -10;
  parent.add(dome);

  // environment map from the sky (no clouds, cheaper) for reflections / ambient
  const pm = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envDome = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMaterial(SKY, sunTo, false));
  // ground hemisphere tint for the env (warm earth below horizon)
  const ground = new THREE.Mesh(new THREE.CircleGeometry(100, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: palette.light.ground }));
  ground.position.y = -3;
  envScene.add(envDome, ground);
  const rt = pm.fromScene(envScene, 0.02);
  scene.environment = rt.texture;
  (scene as any).environmentIntensity = 0.4;
  pm.dispose();
  envDome.geometry.dispose(); envDome.material.dispose();
  ground.geometry.dispose(); ground.material.dispose();

  const sun = new THREE.DirectionalLight(SKY.sun, palette.light.strength);
  sun.name = 'sun';
  sun.castShadow = quality !== 'low';
  const ext = quality === 'high' ? 46 : 38;
  if (sun.castShadow) {
    const ms = quality === 'high' ? 2048 : 1024;
    sun.shadow.mapSize.set(ms, ms);
    const c = sun.shadow.camera;
    c.left = -ext; c.right = ext; c.top = ext; c.bottom = -ext; c.near = 1; c.far = 420;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.035;
    (sun.shadow as any).radius = quality === 'high' ? 4.5 : 3; // softer penumbra (PCF radius)
    (sun.shadow as any).intensity = 0.86; // a touch of bounce light inside shadows
  }
  parent.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(palette.light.fill, palette.light.bounce, 0.95);
  parent.add(hemi);

  const fog = new THREE.Fog(SKY.haze.getHex(), 140, 900);
  scene.fog = fog;
  scene.background = SKY.haze.clone();
  return { dome, sun, hemi, fog, shadowExtent: ext, dispose() { sun.shadow.dispose(); rt.dispose(); } };
}
