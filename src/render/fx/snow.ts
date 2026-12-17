import * as THREE from 'three';
import { palette } from '../../shared/theme';
import { Rng } from '../../shared/rng';
import type { RenderContext } from '../contracts';

/** GPU-wrapped world-space flakes. Moving the camera only moves the wrap boundaries. */
export function createSnow(ctx: RenderContext) {
  const count = palette.snowfall[ctx.quality] * (navigator.maxTouchPoints > 0 ? 0.5 : 1);
  const rng = new Rng(1225);
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < positions.length; i++) positions[i] = rng.next() * 36;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const center = new THREE.Vector3();
  const uniforms = { center: { value: center }, drift: { value: 0 }, storm: { value: 0 }, scale: { value: 1 } };
  const material = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: `
      uniform vec3 center;
      uniform float drift, storm, scale;
      varying float opacity;
      void main() {
        float seed = fract(position.x * 7.91 + position.y);
        vec3 p = position + drift * vec3(0.46, -1.45 - seed, 0.17);
        p.xz += vec2(sin(drift + position.z), cos(drift * .6 + position.y)) * .32;
        vec3 local = mod(p - center + 18., 36.) - 18.;
        vec4 eye = viewMatrix * vec4(center + local, 1.);
        float d = -eye.z;
        float edge = max(max(abs(local.x),abs(local.y)),abs(local.z));
        opacity = (1. - smoothstep(14.,18.,edge)) * smoothstep(2.,7.,d)
          * (1. - smoothstep(18.,34.,d)) * mix(.65, .98, storm);
        gl_Position = projectionMatrix * eye;
        gl_PointSize = clamp(scale * (25. + seed * 40.) * (1. + storm) / max(d,1.), 1., 10.);
      }`,
    fragmentShader: `
      varying float opacity;
      void main() {
        float a = 1. - smoothstep(.14,.5,length(gl_PointCoord - .5));
        gl_FragColor = vec4(.95,.98,1., a * opacity);
        #include <colorspace_fragment>
      }`,
  });
  const flakes = new THREE.Points(geometry, material);
  flakes.frustumCulled = false;
  flakes.renderOrder = 12;
  ctx.scene.add(flakes);
  let intensity = 0;
  return {
    dispose() { flakes.removeFromParent(); geometry.dispose(); material.dispose(); },
    setWhiteout(on: boolean) { intensity = on ? 1 : 0; },
    update(dt: number, focus: THREE.Vector3) {
      const storm = uniforms.storm;
      storm.value += (intensity - storm.value) * (1 - Math.exp(-dt * 3));
      center.lerpVectors(ctx.camera.position, focus, 0.54);
      uniforms.drift.value += dt * (1 + 2.8 * storm.value);
      uniforms.scale.value = ctx.renderer.domElement.height / 900;
    },
  };
}
