import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

/**
 * Lightweight, 100% WebGL-universal Screen-Space Cavity Occlusion & Atmospheric Depth Pass.
 * Enhances crevice depth under roof eaves, stone stairs, boulders, and foliage canopies
 * without requiring fragile DepthTexture ping-pong framebuffers (fully compatible with iOS Metal/WebKit).
 */
const cavityAoShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uStrength: { value: 0.42 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uStrength;
    varying vec2 vUv;

    float luma(vec3 c) {
      return dot(c, vec3(0.299, 0.587, 0.114));
    }

    void main() {
      vec4 center = texture2D(tDiffuse, vUv);
      float cLum = luma(center.rgb);

      // Compute local neighborhood brightness to deepen concave shadow crevices
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));
      vec2 r1 = texel * 2.2;
      vec2 r2 = texel * 5.0;

      float avgLum = 0.0;
      avgLum += luma(texture2D(tDiffuse, vUv + vec2( r1.x,  0.0 )).rgb);
      avgLum += luma(texture2D(tDiffuse, vUv + vec2(-r1.x,  0.0 )).rgb);
      avgLum += luma(texture2D(tDiffuse, vUv + vec2( 0.0,  r1.y )).rgb);
      avgLum += luma(texture2D(tDiffuse, vUv + vec2( 0.0, -r1.y )).rgb);
      avgLum += luma(texture2D(tDiffuse, vUv + vec2( r2.x,  r2.y)).rgb);
      avgLum += luma(texture2D(tDiffuse, vUv + vec2(-r2.x,  r2.y)).rgb);
      avgLum += luma(texture2D(tDiffuse, vUv + vec2( r2.x, -r2.y)).rgb);
      avgLum += luma(texture2D(tDiffuse, vUv + vec2(-r2.x, -r2.y)).rgb);
      avgLum *= 0.125;

      // Darken pixels nestled in darker crevices relative to surrounding surfaces
      float cavity = clamp((avgLum - cLum) * 2.4, 0.0, 1.0);
      // Protect very bright sky/sun highlights from darkening
      float highlightGuard = 1.0 - smoothstep(0.65, 1.15, cLum);
      float ao = 1.0 - cavity * uStrength * highlightGuard;

      // Subtle atmospheric edge vignette for cinematic depth
      vec2 centered = vUv - 0.5;
      float vig = 1.0 - dot(centered, centered) * 0.28;

      gl_FragColor = vec4(center.rgb * ao * vig, center.a);
    }
  `,
};

/**
 * High-performance, mobile-safe post-processing pipeline:
 * RenderPass -> Cavity Ambient Occlusion -> UnrealBloom -> ACES OutputPass.
 */
export class PostProcessingPipeline {
  readonly composer: EffectComposer;
  readonly aoPass: ShaderPass;
  readonly bloomPass: UnrealBloomPass;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private aoEnabled = true;
  private bloomEnabled = true;
  private composerFailed = false;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;

    // Use standard EffectComposer without DepthTexture ping-pong for 100% iOS Safari / Metal reliability
    this.composer = new EffectComposer(renderer);

    const renderPass = new RenderPass(scene, camera);
    this.composer.addPass(renderPass);

    this.aoPass = new ShaderPass(cavityAoShader);
    this.aoPass.uniforms.uResolution.value.set(Math.max(1, width), Math.max(1, height));
    this.composer.addPass(this.aoPass);

    // Subtle bloom on lantern fireboxes, shrine shoji glow, and specular sun glints
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(width * 0.5)), Math.max(1, Math.floor(height * 0.5))),
      0.34, // strength
      0.52, // radius
      0.86  // high threshold so only bright lanterns & sun highlights bloom
    );
    this.composer.addPass(this.bloomPass);

    const outputPass = new OutputPass();
    this.composer.addPass(outputPass);
  }

  setBloomEnabled(enabled: boolean): void {
    this.bloomEnabled = enabled;
    this.bloomPass.enabled = enabled;
  }

  setAOEnabled(enabled: boolean): void {
    this.aoEnabled = enabled;
    this.aoPass.enabled = enabled;
  }

  isBloomEnabled(): boolean {
    return this.bloomEnabled;
  }

  isAOEnabled(): boolean {
    return this.aoEnabled;
  }

  setBloomStrength(strength: number): void {
    this.bloomPass.strength = strength;
  }

  setSize(width: number, height: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    this.composer.setSize(w, h);
    this.bloomPass.setSize(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
    this.aoPass.uniforms.uResolution.value.set(w, h);
  }

  render(): void {
    if (this.composerFailed || (!this.bloomEnabled && !this.aoEnabled)) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    try {
      this.composer.render();
    } catch {
      this.composerFailed = true;
      this.renderer.render(this.scene, this.camera);
    }
  }

  dispose(): void {
    this.bloomPass.dispose();
    this.composer.dispose();
  }
}
