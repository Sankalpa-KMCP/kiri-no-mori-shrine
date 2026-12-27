import * as THREE from 'three';
import { CameraMode, QualityPreset, TimeOfDay, ViewpointId } from '../types';
import { TextureLibrary } from '../textures/ProceduralTextures';
import { MountainTerrain } from '../world/Terrain';
import { buildArchitecture } from '../world/Architecture';
import { buildExpandedLandmarks } from '../world/ExpandedLandmarks';
import { buildStoneLanterns } from '../world/Lanterns';
import { buildPondAndKoi } from '../world/PondAndKoi';
import { buildVegetation } from '../world/Vegetation';
import { sharedWindUniforms } from '../shaders/WindShader';
import { AtmosphereSystem } from './Atmosphere';
import { PostProcessingPipeline } from './PostProcessing';
import { PlayerController } from '../controls/PlayerController';
import { MobileJoystick } from '../controls/MobileJoystick';
import { AmbientAudio } from '../audio/AmbientAudio';
import { HUDController } from '../ui/HUD';

export class ShrineSceneManager {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly atmosphere: AtmosphereSystem;
  private readonly post: PostProcessingPipeline;
  private readonly player: PlayerController;
  private readonly audio: AmbientAudio;
  private readonly hud: HUDController;
  private readonly appContainer: HTMLElement;

  private readonly pond: ReturnType<typeof buildPondAndKoi>;
  private readonly lanterns: ReturnType<typeof buildStoneLanterns>;
  private readonly vegetation: ReturnType<typeof buildVegetation>;
  private readonly shrineGlowMaterials: THREE.MeshStandardMaterial[];
  private readonly shrineInteriorLight: THREE.PointLight;

  private readonly clock = new THREE.Clock();
  private elapsedTime = 0;
  private rafId = 0;
  private timerId = 0;
  private quality: QualityPreset = 'high';
  private readonly isSoftwareRenderer: boolean;
  private readonly isMobile: boolean;

  constructor(canvas: HTMLCanvasElement, onProgress?: (pct: number) => void) {
    onProgress?.(15);

    this.appContainer = document.getElementById('app') ?? document.body;
    this.isMobile =
      Math.min(window.innerWidth, window.innerHeight) < 768 ||
      /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);

    const { width, height } = this.getViewportSize();

    // 1. WebGL2 Renderer with ACES Filmic Tone Mapping & Soft Shadows
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !this.isMobile,
      powerPreference: 'high-performance',
    });

    const gl = this.renderer.getContext();
    const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = debugExt
      ? String(gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER));
    this.isSoftwareRenderer = /swiftshader|llvmpipe|software|mesa offscreen/i.test(rendererStr);

    this.renderer.setPixelRatio(this.getTargetPixelRatio('high'));
    this.renderer.setSize(width, height, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // 2. Scene & Perspective Camera (landscape aspect ratio)
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(56, width / height, 0.15, 360);

    // 3. Procedural PBR Textures
    const textures = new TextureLibrary();
    onProgress?.(38);

    // 4. Sculpted Mountain Terrain & Distant Ridges
    const terrain = new MountainTerrain(textures);
    this.scene.add(terrain.group);
    onProgress?.(52);

    // 5. Architectural Landmarks (Grand Torii, Senbon Torii, Stairs, Bridge, Haiden)
    const arch = buildArchitecture(textures);
    this.scene.add(arch.group);

    // 5b. Expanded Sanctuary Landmarks (3-Tiered Pagoda, Sacred Cedar, Teahouse, Inari Grove, Chōzuya, Komainu)
    const expanded = buildExpandedLandmarks(textures);
    this.scene.add(expanded.group);

    this.shrineGlowMaterials = [...arch.shrineGlowMaterials, ...expanded.glowMaterials];
    this.shrineInteriorLight = arch.shrineInteriorLight;
    onProgress?.(68);

    // 6. Stone Lanterns (Tōrō) with pooled dynamic PointLights
    this.lanterns = buildStoneLanterns(textures);
    this.scene.add(this.lanterns.group);

    // 7. Koi Pond, Mountain Waterfall, Custom Water Shader, Lily Pads & Swimming Koi
    this.pond = buildPondAndKoi(textures);
    this.scene.add(this.pond.group);
    onProgress?.(80);

    // 8. Dense Cedars, Maples, Bamboo, Ferns, Grass, Boulders, Leaves & Fireflies
    this.vegetation = buildVegetation(textures);
    this.scene.add(this.vegetation.group);
    onProgress?.(92);

    // 9. Atmosphere (Physical Sky, Clouds, Fog, Height Mist, God Rays, Sun/Hemi Lights)
    this.atmosphere = new AtmosphereSystem(this.scene);
    this.scene.add(this.atmosphere.group);

    // 10. Post-Processing (Universal Cavity AO + Half-Res Bloom + ACES OutputPass)
    this.post = new PostProcessingPipeline(
      this.renderer,
      this.scene,
      this.camera,
      width,
      height
    );

    // 11. Ambient Audio & First-Person / Free-Fly Controls
    this.audio = new AmbientAudio();

    const allCircleColliders = [
      ...arch.circleColliders,
      ...expanded.circleColliders,
      ...this.lanterns.colliders,
      ...this.vegetation.colliders,
    ];

    const allBoxColliders = [...arch.boxColliders, ...expanded.boxColliders];

    this.player = new PlayerController(
      this.camera,
      canvas,
      allCircleColliders,
      allBoxColliders,
      {
        onModeChange: (mode) => {
          this.hud?.setActiveMode(mode);
          this.syncMobileFlyUI(mode);
        },
        onPointerLockChange: (locked) => this.hud?.setPointerLocked(locked),
        onFootstep: (surface) => this.audio.playFootstep(surface),
      }
    );

    canvas.addEventListener('dblclick', () => {
      this.player.requestPointerLock();
    });

    // 12. Minimal Collapsible HUD
    this.hud = new HUDController({
      onTimeOfDay: (tod) => this.setTimeOfDay(tod),
      onViewpoint: (view) => this.player.glideToViewpoint(view),
      onMode: (mode) => this.player.setMode(mode),
      onQuality: (q) => this.setQuality(q),
      onBloomToggle: (enabled) => this.post.setBloomEnabled(enabled),
      onAOToggle: (enabled) => this.post.setAOEnabled(enabled),
      onAudioToggle: () => this.audio.toggle(),
    });
    this.hud.setPointerLocked(false);

    // Apply initial quality cleanly (High works reliably on both mobile and desktop)
    this.setQuality('high');
    this.hud.setActiveQuality('high');

    // Optional URL query params for direct shareable views (?view=courtyard&tod=twilight&hud=0)
    const params = new URLSearchParams(window.location.search);
    const paramTod = params.get('tod') as TimeOfDay | null;
    if (paramTod === 'dawn' || paramTod === 'golden' || paramTod === 'twilight') {
      this.atmosphere.setTimeOfDay(paramTod, true);
      this.hud.setActiveTimeOfDay(paramTod);
    }
    const paramView = params.get('view') as ViewpointId | null;
    if (
      paramView === 'entrance' ||
      paramView === 'bridge' ||
      paramView === 'steps' ||
      paramView === 'courtyard' ||
      paramView === 'waterfall' ||
      paramView === 'pagoda' ||
      paramView === 'overlook'
    ) {
      this.player.snapToViewpoint(paramView);
      this.hud.setActiveViewpoint(paramView);
    }
    if (params.get('hud') === '0' || this.isMobile) {
      this.hud.setCollapsed(true);
    }

    // Wire floating 360° analog virtual joystick & mobile quick actions
    this.initMobileJoystick();
    this.initMobileActions();

    window.addEventListener('resize', this.onResize);
    window.addEventListener('orientationchange', this.onOrientationChange);
    onProgress?.(100);

    (window as unknown as Record<string, unknown>).__shrineApp = {
      setTimeOfDay: (tod: TimeOfDay, instant = false) => {
        this.atmosphere.setTimeOfDay(tod, instant);
        this.hud.setActiveTimeOfDay(tod);
      },
      snapView: (view: ViewpointId) => {
        this.player.snapToViewpoint(view);
        this.hud.setActiveViewpoint(view);
      },
      setHudCollapsed: (collapsed: boolean) => this.hud.setCollapsed(collapsed),
      setMode: (mode: CameraMode) => {
        this.player.setMode(mode);
        this.hud.setActiveMode(mode);
      },
      setQuality: (q: QualityPreset) => {
        this.setQuality(q);
        this.hud.setActiveQuality(q);
      },
      getCameraPos: () => this.camera.position.toArray(),
    };

    this.animate();
  }

  private mobileJoystick: MobileJoystick | null = null;

  private initMobileJoystick(): void {
    const zone = document.getElementById('joystick-zone');
    const base = document.getElementById('joystick-base');
    const knob = document.getElementById('joystick-knob');
    if (!zone || !base || !knob) return;

    this.mobileJoystick = new MobileJoystick(zone, base, knob, {
      onChange: (forward, right, sprint) => {
        this.player.setVirtualMove(forward, right, sprint);
      },
    });
  }

  private initMobileActions(): void {
    const flyBtn = document.getElementById('btn-mobile-fly');
    const upBtn = document.getElementById('btn-fly-up');
    const downBtn = document.getElementById('btn-fly-down');

    flyBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.player.toggleMode();
    });

    const bindAlt = (btn: HTMLElement | null, val: number) => {
      if (!btn) return;
      const start = (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        this.player.setVirtualUp(val);
      };
      const release = () => this.player.setVirtualUp(0);
      btn.addEventListener('touchstart', start, { passive: false });
      btn.addEventListener('touchend', release, { passive: true });
      btn.addEventListener('touchcancel', release, { passive: true });
      btn.addEventListener('mousedown', start);
      window.addEventListener('mouseup', release);
    };
    bindAlt(upBtn, 1);
    bindAlt(downBtn, -1);
    this.syncMobileFlyUI(this.player.getMode());
  }

  private syncMobileFlyUI(mode: CameraMode): void {
    const flyBtn = document.getElementById('btn-mobile-fly');
    const altWrap = document.getElementById('mobile-fly-alt');
    const isFly = mode === 'fly';
    if (flyBtn) {
      flyBtn.classList.toggle('active', isFly);
      flyBtn.textContent = isFly ? 'Walk' : 'Fly';
    }
    altWrap?.classList.toggle('hidden', !isFly);
  }

  private getViewportSize(): { width: number; height: number } {
    // Always measure #app so portrait-to-landscape rotated viewports get true landscape dimensions
    const w = Math.max(1, this.appContainer.clientWidth || window.innerWidth);
    const h = Math.max(1, this.appContainer.clientHeight || window.innerHeight);
    return { width: w, height: h };
  }

  private getTargetPixelRatio(quality: QualityPreset): number {
    const dpr = window.devicePixelRatio || 1;
    if (this.isSoftwareRenderer) return 1;
    if (this.isMobile) {
      if (quality === 'high') return Math.min(dpr, 1.4);
      if (quality === 'medium') return Math.min(dpr, 1.05);
      return 0.85;
    }
    if (quality === 'high') return Math.min(dpr, 2.0);
    if (quality === 'medium') return Math.min(dpr, 1.4);
    return 1.0;
  }

  setTimeOfDay(tod: TimeOfDay): void {
    this.atmosphere.setTimeOfDay(tod, false);
  }

  setQuality(quality: QualityPreset): void {
    this.quality = quality;
    this.renderer.setPixelRatio(this.getTargetPixelRatio(quality));

    if (quality === 'high') {
      this.atmosphere.sunLight.castShadow = true;
      this.atmosphere.setShadowMapSize(this.isMobile || this.isSoftwareRenderer ? 1024 : 2048);
      this.post.setAOEnabled(true);
      this.post.setBloomEnabled(true);
      this.hud.setAOChecked(true);
      this.hud.setBloomChecked(true);
    } else if (quality === 'medium') {
      this.atmosphere.sunLight.castShadow = true;
      this.atmosphere.setShadowMapSize(1024);
      this.post.setAOEnabled(false);
      this.post.setBloomEnabled(true);
      this.hud.setAOChecked(false);
      this.hud.setBloomChecked(true);
    } else {
      this.atmosphere.sunLight.castShadow = false;
      this.post.setAOEnabled(false);
      this.post.setBloomEnabled(false);
      this.hud.setAOChecked(false);
      this.hud.setBloomChecked(false);
    }

    this.onResize();
  }

  private onOrientationChange = () => {
    // Allow browser layout to settle after rotation before resizing WebGL canvas
    setTimeout(this.onResize, 120);
  };

  private onResize = () => {
    const { width, height } = this.getViewportSize();
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.post.setSize(width, height);
  };

  private scheduleNextFrame = () => {
    if (this.isSoftwareRenderer) {
      this.timerId = window.setTimeout(() => {
        this.rafId = requestAnimationFrame(this.animate);
      }, 120);
    } else {
      this.rafId = requestAnimationFrame(this.animate);
    }
  };

  private animate = () => {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsedTime += dt;

    sharedWindUniforms.uWindTime.value = this.elapsedTime;

    this.player.update(dt);

    this.atmosphere.update(
      this.elapsedTime,
      dt,
      this.pond.waterUniforms,
      this.shrineGlowMaterials,
      this.shrineInteriorLight,
      this.renderer
    );

    const state = this.atmosphere.getCurrentState();
    this.post.setBloomStrength(state.bloomStrength);

    this.lanterns.update(this.elapsedTime, state.lanternMultiplier, this.camera.position);
    this.pond.update(this.elapsedTime, dt);
    this.vegetation.update(this.elapsedTime, dt, state.starIntensity);
    this.audio.update(dt, this.camera.position);

    if (this.quality === 'low' && !this.post.isBloomEnabled() && !this.post.isAOEnabled()) {
      this.renderer.render(this.scene, this.camera);
    } else {
      this.post.render();
    }

    this.scheduleNextFrame();
  };

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    clearTimeout(this.timerId);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('orientationchange', this.onOrientationChange);
    this.mobileJoystick?.dispose();
    this.player.dispose();
    this.post.dispose();
    this.renderer.dispose();
  }
}
