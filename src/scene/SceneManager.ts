import * as THREE from 'three';
import { CameraMode, QualityPreset, TimeOfDay, ViewpointId } from '../types';
import { TextureLibrary } from '../textures/ProceduralTextures';
import { MountainTerrain, clearWalkableZones } from '../world/Terrain';
import { DoorManager } from '../world/DoorSystem';
import { buildArchitecture } from '../world/Architecture';
import { buildExpandedLandmarks } from '../world/ExpandedLandmarks';
import { buildWorldExpansion } from '../world/WorldExpansion';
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
  private readonly doorManager = new DoorManager();

  private readonly pond: ReturnType<typeof buildPondAndKoi>;
  private readonly lanterns: ReturnType<typeof buildStoneLanterns>;
  private readonly vegetation: ReturnType<typeof buildVegetation>;
  private readonly worldExpansion: ReturnType<typeof buildWorldExpansion>;
  private readonly shrineGlowMaterials: THREE.MeshStandardMaterial[];
  private readonly shrineInteriorLight: THREE.PointLight;

  private readonly doorPromptEl: HTMLElement | null;
  private readonly doorPromptLabelEl: HTMLElement | null;
  private mobileJoystick: MobileJoystick | null = null;

  private lastFrameTimeMs = performance.now();
  private elapsedTime = 0;
  private rafId = 0;
  private timerId = 0;
  private quality: QualityPreset = 'high';
  private readonly isSoftwareRenderer: boolean;
  private readonly isMobile: boolean;

  constructor(canvas: HTMLCanvasElement, onProgress?: (pct: number) => void) {
    onProgress?.(12);
    clearWalkableZones();

    this.appContainer = document.getElementById('app') ?? document.body;
    this.doorPromptEl = document.getElementById('door-prompt');
    this.doorPromptLabelEl = document.getElementById('door-prompt-label');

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

    // 2. Scene & Perspective Camera (wide 540m far plane for alpine peaks)
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(56, width / height, 0.15, 540);

    // 3. Procedural PBR Textures
    const textures = new TextureLibrary();
    onProgress?.(32);

    // 4. Sculpted 440m Mountain Terrain & Distant Alpine Ridges
    const terrain = new MountainTerrain(textures);
    this.scene.add(terrain.group);
    onProgress?.(46);

    // 5. Core Shrine Landmarks (Grand Torii, Senbon Torii, Stairs, Bridge, Enterable Haiden)
    const arch = buildArchitecture(textures, this.doorManager);
    this.scene.add(arch.group);

    // 5b. Mid-Mountain Landmarks (3-Tiered Pagoda, Sacred Cedar, Teahouse, Inari Grove, Chōzuya, Komainu)
    const expanded = buildExpandedLandmarks(textures);
    this.scene.add(expanded.group);

    // 5c. Outer World Districts & 6 Additional Enterable Buildings (Village, Onsen/Hermitage, Treasure/Bell/Zen, Cloud Honden)
    this.worldExpansion = buildWorldExpansion(textures, this.doorManager);
    this.scene.add(this.worldExpansion.group);

    this.shrineGlowMaterials = [
      ...arch.shrineGlowMaterials,
      ...expanded.glowMaterials,
      ...this.worldExpansion.glowMaterials,
    ];
    this.shrineInteriorLight = arch.shrineInteriorLight;
    onProgress?.(68);

    // 6. Stone Lanterns (Tōrō) + Pooled Warm Interior Lights
    this.lanterns = buildStoneLanterns(textures, this.worldExpansion.extraLightAnchors);
    this.scene.add(this.lanterns.group);

    // 7. Koi Pond, Mountain Waterfall, Custom Water Shader, Lily Pads & Swimming Koi
    this.pond = buildPondAndKoi(textures);
    this.scene.add(this.pond.group);
    onProgress?.(80);

    // 8. Dense Cedars, Maples, Bamboo, Ferns, Grass, Boulders, Fallen Leaves & Fireflies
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
      ...this.worldExpansion.circleColliders,
      ...this.lanterns.colliders,
      ...this.vegetation.colliders,
    ];

    const allBoxColliders = [
      ...arch.boxColliders,
      ...expanded.boxColliders,
      ...this.worldExpansion.boxColliders,
    ];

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
      onDoorToggle: () => this.toggleNearestDoor(),
    });
    this.hud.setPointerLocked(false);

    // Wire interactive Door prompt button (tap on mobile or click on desktop)
    this.doorPromptEl?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleNearestDoor();
    });

    this.setQuality('high');
    this.hud.setActiveQuality('high');

    // Optional URL query params (?view=...&tod=...&hud=0)
    const params = new URLSearchParams(window.location.search);
    const paramTod = params.get('tod') as TimeOfDay | null;
    if (paramTod === 'dawn' || paramTod === 'golden' || paramTod === 'twilight') {
      this.atmosphere.setTimeOfDay(paramTod, true);
      this.hud.setActiveTimeOfDay(paramTod);
    }
    const paramView = params.get('view') as ViewpointId | null;
    const validViews: ViewpointId[] = [
      'village',
      'entrance',
      'bridge',
      'steps',
      'courtyard',
      'waterfall',
      'hermitage',
      'treasure',
      'pagoda',
      'honden',
      'overlook',
    ];
    if (paramView && validViews.includes(paramView)) {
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
      toggleDoor: () => this.toggleNearestDoor(),
      getCameraPos: () => this.camera.position.toArray(),
      setCamera: (x: number, y: number, z: number, tx: number, ty: number, tz: number) => {
        this.player.snapCamera(new THREE.Vector3(x, y, z), new THREE.Vector3(tx, ty, tz));
      },
      setPaused: (paused: boolean) => {
        this.paused = paused;
        if (paused) {
          cancelAnimationFrame(this.rafId);
          clearTimeout(this.timerId);
        } else {
          this.scheduleNextFrame();
        }
      },
      renderFrame: () => this.renderOneFrame(0.016),
    };

    this.animate();
  }

  private paused = false;

  private readonly bellTowerPos = new THREE.Vector3(52.0, 19.5, -46.0);
  private readonly locJpEl = document.getElementById('loc-jp');
  private readonly locEnEl = document.getElementById('loc-en');
  private readonly locCompassEl = document.getElementById('loc-compass');
  private lastLocKey = '';
  private readonly lookDirTmp = new THREE.Vector3();

  private toggleNearestDoor(): void {
    // Check if near the Mountain Bell Tower (Bonshō) first
    if (this.camera.position.distanceTo(this.bellTowerPos) < 6.8) {
      this.audio.playTempleBell(true);
      return;
    }
    this.doorManager.toggleNearestDoor(this.camera.position, () => {
      this.audio.playDoorSlide();
    });
  }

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

  private updateDoorPrompt(): void {
    if (!this.doorPromptEl || !this.doorPromptLabelEl) return;
    if (this.camera.position.distanceTo(this.bellTowerPos) < 6.8) {
      this.doorPromptLabelEl.textContent = 'Ring Bonshō Temple Bell';
      this.doorPromptEl.classList.remove('hidden');
      return;
    }
    const nearest = this.doorManager.getNearestDoor(this.camera.position, 4.8);
    if (nearest) {
      const action = nearest.door.isOpen ? 'Close' : 'Open';
      this.doorPromptLabelEl.textContent = `${nearest.door.label} · ${action}`;
      this.doorPromptEl.classList.remove('hidden');
    } else {
      this.doorPromptEl.classList.add('hidden');
    }
  }

  private updateLocationBadge(): void {
    const p = this.camera.position;
    let jp = '霧の森';
    let en = 'Misty Cedar Forest';

    if (p.z > 52) {
      if (p.x < -9 && p.z > 63 && p.z < 73) {
        jp = '茶屋';
        en = 'Mountain Tea & Soba Inn';
      } else if (p.x > 9 && p.z > 63 && p.z < 73) {
        jp = '授与所';
        en = 'Omamori & Calligraphy Shop';
      } else if (p.x < -9 && p.z > 84 && p.z < 96) {
        jp = '温泉屋';
        en = 'Hinoki Cypress Bathhouse';
      } else {
        jp = '門前町';
        en = 'Monzen-machi Shrine Village';
      }
    } else if (p.z < -88) {
      jp = '雲上の本殿';
      en = Math.abs(p.x) < 6.2 && p.z < -104 && p.z > -113 ? 'Inside Cloud-Peak Honden' : 'Cloud-Peak Inner Sanctuary';
    } else if (p.z < -63) {
      jp = '天空石段';
      en = 'Alpine Sky-Staircase';
    } else if (p.z < -45 && Math.abs(p.x) < 22) {
      jp = '三重塔・御神木';
      en = 'Summit Pagoda & Sacred Cedar';
    } else if (p.x < -46 && p.z < 8) {
      jp = '草庵';
      en = "Zen Monk's Hermitage";
    } else if (p.x < -42 && p.z >= 8) {
      jp = '露天風呂';
      en = 'Mountain Hot Springs';
    } else if (p.x < -14 && p.z > 6 && p.z < 28) {
      jp = '滝と茶屋';
      en = 'Bamboo Waterfall & Teahouse';
    } else if (p.x > 42 && p.z < -34) {
      jp = '鐘楼';
      en = 'Mountain Bell Tower';
    } else if (p.x > 44 && p.z >= -34 && p.z < -10) {
      jp = '宝物殿';
      en = 'Sacred Treasure Hall';
    } else if (p.x > 42 && p.z >= -10) {
      jp = '枯山水';
      en = 'Zen Dry Rock Garden';
    } else if (p.x > 17 && p.z < -12 && p.z > -32) {
      jp = '奥の院';
      en = 'Inari Fox Sub-Shrine';
    } else if (p.z < -16 && Math.abs(p.x) < 17) {
      const insideHaiden = Math.abs(p.x) < 5.3 && p.z < -28.9 && p.z > -35.2;
      jp = insideHaiden ? '拝殿内' : '拝殿・境内';
      en = insideHaiden ? 'Inside Haiden Sanctuary' : 'Haiden Shrine Courtyard';
    } else if (p.z < 14 && p.z >= -16 && Math.abs(p.x) < 10) {
      jp = '千本鳥居';
      en = 'Senbon Torii Staircase';
    } else if (p.z >= 14 && p.z <= 29 && Math.abs(p.x) < 16) {
      jp = '鯉の池・太鼓橋';
      en = 'Koi Pond & Vermilion Bridge';
    } else if (p.z > 29 && p.z <= 52 && Math.abs(p.x) < 16) {
      jp = '大鳥居';
      en = 'Grand Entrance Torii';
    }

    if (jp !== this.lastLocKey) {
      this.lastLocKey = jp;
      if (this.locJpEl) this.locJpEl.textContent = jp;
      if (this.locEnEl) this.locEnEl.textContent = en;
    }

    if (this.locCompassEl) {
      this.camera.getWorldDirection(this.lookDirTmp);
      const deg = ((Math.atan2(this.lookDirTmp.x, -this.lookDirTmp.z) * 180) / Math.PI + 360) % 360;
      const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
      this.locCompassEl.textContent = dirs[Math.round(deg / 45) % 8];
    }
  }

  private renderOneFrame(dt: number): void {
    this.elapsedTime += dt;

    sharedWindUniforms.uWindTime.value = this.elapsedTime;

    this.player.update(dt);
    this.doorManager.update(dt, this.camera.position, () => {
      this.audio.playDoorSlide();
    });
    this.updateDoorPrompt();
    this.updateLocationBadge();

    this.atmosphere.update(
      this.elapsedTime,
      dt,
      this.pond.waterUniforms,
      this.shrineGlowMaterials,
      this.shrineInteriorLight,
      this.renderer,
      this.camera.position
    );

    const state = this.atmosphere.getCurrentState();
    this.post.setBloomStrength(state.bloomStrength);

    this.lanterns.update(this.elapsedTime, state.lanternMultiplier, this.camera.position);
    this.pond.update(this.elapsedTime, dt);
    this.worldExpansion.update(this.elapsedTime);
    this.vegetation.update(this.elapsedTime, dt, state.starIntensity);
    this.audio.update(dt, this.camera.position);

    if (this.quality === 'low' && !this.post.isBloomEnabled() && !this.post.isAOEnabled()) {
      this.renderer.render(this.scene, this.camera);
    } else {
      this.post.render();
    }
  }

  private animate = () => {
    if (this.paused) return;
    const now = performance.now();
    const dt = Math.min(Math.max((now - this.lastFrameTimeMs) * 0.001, 0), 0.05);
    this.lastFrameTimeMs = now;
    this.renderOneFrame(dt);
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
