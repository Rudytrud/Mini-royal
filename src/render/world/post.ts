// 'high' quality only: MSAA render target -> subtle bloom -> warm grade + vignette -> output (ACES + sRGB).
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { RenderContext } from '../contracts';

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uVig: { value: 0.28 }, uWarm: { value: 0.04 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uVig, uWarm; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      // gentle warm split-tone: lift shadows slightly blue, highlights warm
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb += vec3(uWarm, uWarm * 0.4, -uWarm) * smoothstep(0.2, 1.2, l) * l;
      c.rgb += vec3(-0.006, 0.0, 0.012) * (1.0 - smoothstep(0.0, 0.25, l));
      // saturation boost
      c.rgb = mix(vec3(l), c.rgb, 1.08);
      vec2 d = vUv - 0.5; d.x *= 1.25;
      c.rgb *= 1.0 - uVig * smoothstep(0.35, 0.95, length(d) * 1.35);
      gl_FragColor = c;
    }`,
};

export function setupPost(ctx: RenderContext) {
  const { renderer, scene, camera } = ctx;
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.22, 0.55, 0.95);
  composer.addPass(bloom);
  composer.addPass(new ShaderPass(GradeShader));
  composer.addPass(new OutputPass());
  const resize = () => { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(innerWidth, innerHeight); };
  addEventListener('resize', resize);
  resize();
  (ctx as any).customRender = () => composer.render();
  return composer;
}
