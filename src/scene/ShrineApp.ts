import { CameraMode, GraphicsApi, QualityPreset, TimeOfDay, ViewpointId } from '../types';
import { GraphicsEngine } from '../graphics/GraphicsEngine';
import { ResourceRegistry } from '../graphics/ResourceRegistry';
import { DiagnosticsTracker } from '../graphics/Diagnostics';
import { ProceduralTextureLibrary } from '../textures/ProceduralTextures';
import { AtmosphereSystem } from './Atmosphere';
import { clearWalkableZones } from '../world/TerrainMath';
import { SpatialHashGrid } from '../world/SpatialHash';
import { DEFAULT_64KM2_STREAMING_CONFIG, WorldStreamingPlanner } from '../world/StreamingPlanner';
import { buildCoreTerrain } from '../world/TerrainBuilder';
import { buildShrineArchitecture } from '../world/ShrineArchitecture';
import { buildPondAndKoi } from '../world/PondAndKoi';
import { buildStoneLanterns } from '../world/Lanterns';
import { buildVegetation } from '../world/Vegetation';
import { PlayerController } from '../controls/PlayerController';
import { MobileJoystick } from '../controls/MobileJoystick';
import { AmbientAudio } from '../audio/AmbientAudio';
import { HUDController } from '../ui/HUD';

/**
 * PlayCanvas Foundation Application Orchestrator for Kiri-no-Mori Shrine.
 * - Defaults to WebGL2 with optional WebGPU (?api=webgpu, automatic fallback to WebGL2).
 * - Integrates 64 km²+ WorldStreamingPlanner, O(1) SpatialHashGrid, AdaptiveQualityGovernor,
 *   ResourceRegistry, DiagnosticsTracker, and Page Visibility pause.
 */
export class ShrineApp {
  private readonly graphics: GraphicsEngine;
  private readonly registry: ResourceRegistry;
  private readonly diagnostics: DiagnosticsTracker;
  private readonly spatialHash: SpatialHashGrid;
  private readonly streamingPlanner: WorldStreamingPlanner;
  private readonly atmosphere: AtmosphereSystem;
  private readonly arch: ReturnType<typeof buildShrineArchitecture>;
  private readonly pond: ReturnType<typeof buildPondAndKoi>;
  private readonly lanterns: ReturnType<typeof buildStoneLanterns>;
  private readonly vegetation: ReturnType<typeof buildVegetation>;
  private readonly player: PlayerController;
  private readonly audio: AmbientAudio;
  private readonly hud: HUDController;
  private mobileJoystick: MobileJoystick | null = null;

  private readonly appContainer: HTMLElement;
  private readonly doorPromptEl = document.getElementById('door-prompt');
  private readonly doorPromptLabelEl = document.getElementById('door-prompt-label');
  private readonly locJpEl = document.getElementById('loc-jp');
  private readonly locEnEl = document.getElementById('loc-en');
  private readonly locCompassEl = document.getElementById('loc-compass');

  private lastLocKey = '';
  private elapsedTime = 0;
  private lastFrameMs = performance.now();
  private rafId = 0;
  private paused = false;
  private disposed = false;

  private constructor(
    canvas: HTMLCanvasElement,
    graphics: GraphicsEngine,
    isMobile: boolean,
    onProgress?: (pct: number) => void
  ) {
    this.graphics = graphics;
    this.registry = new ResourceRegistry();
    this.diagnostics = new DiagnosticsTracker();
    this.spatialHash = new SpatialHashGrid(16);
    this.streamingPlanner = new WorldStreamingPlanner(DEFAULT_64KM2_STREAMING_CONFIG);
    this.appContainer = document.getElementById('app') ?? document.body;

    clearWalkableZones();
    onProgress?.(25);

    // 1. Procedural PBR Textures
    const textures = new ProceduralTextureLibrary(graphics.device, this.registry, isMobile);
    onProgress?.(45);

    // 2. Sculpted Core Mountain Terrain & Distant Alpine Ridges
    buildCoreTerrain(graphics.app, textures, this.registry);
    onProgress?.(58);

    // 3. Core Shrine Landmarks (Grand Torii, 14 Senbon Torii, Stairs, Bridge, Enterable Haiden)
    this.arch = buildShrineArchitecture(graphics.app, textures, this.registry, this.spatialHash);
    onProgress?.(72);

    // 4. Stone Lanterns + 4-Light Dynamic Pool
    this.lanterns = buildStoneLanterns(graphics.app, textures, this.registry, this.spatialHash);

    // 5. Tranquil Koi Pond, Lily Pads & Swimming Koi
    this.pond = buildPondAndKoi(graphics.app, textures, this.registry);
    onProgress?.(82);

    // 6. Alpha-Cutout Maples, Cedars, Bamboo Groves, Grass & Drifting Leaves
    this.vegetation = buildVegetation(graphics.app, textures, this.registry, this.spatialHash, isMobile);
    onProgress?.(92);

    // 7. Visual-Parity Atmosphere (Sky Dome, Fog, God Rays, Dawn/Golden/Twilight)
    this.atmosphere = new AtmosphereSystem(graphics.app, graphics.cameraEntity, this.registry);

    // 8. Audio & First-Person / Free-Fly Controls
    this.audio = new AmbientAudio();
    this.player = new PlayerController(graphics.cameraEntity, canvas, this.spatialHash, {
      onModeChange: (mode) => {
        this.hud?.setActiveMode(mode);
        this.syncMobileFlyUI(mode);
      },
      onPointerLockChange: (locked) => this.hud?.setPointerLocked(locked),
      onFootstep: (surface) => this.audio.playFootstep(surface),
    });

    canvas.addEventListener('dblclick', this.onCanvasDblClick);
    canvas.addEventListener('webglcontextlost', this.onContextLost);

    // 9. Collapsible HUD & Mobile Controls
    this.hud = new HUDController({
      onTimeOfDay: (tod) => this.atmosphere.setTimeOfDay(tod, false),
      onViewpoint: (view) => this.player.glideToViewpoint(view),
      onMode: (mode) => this.player.setMode(mode),
      onQuality: (q) => this.setQuality(q),
      onBloomToggle: (enabled) => this.graphics.setBloomEnabled(enabled),
      onAdaptiveToggle: (enabled) => this.graphics.setAdaptiveEnabled(enabled),
      onDiagnosticsToggle: () => this.diagnostics.toggle(),
      onAudioToggle: () => this.audio.toggle(),
      onDoorToggle: () => this.arch.door.toggle(() => this.audio.playDoorSlide()),
    });
    this.hud.setPointerLocked(false);

    this.doorPromptEl?.addEventListener('click', this.onDoorPromptClick);
    this.initMobileControls();

    // Optional URL query params (?view=...&tod=...&hud=0&diag=1&adaptive=0)
    const params = new URLSearchParams(window.location.search);
    const paramTod = params.get('tod') as TimeOfDay | null;
    if (paramTod === 'dawn' || paramTod === 'golden' || paramTod === 'twilight') {
      this.atmosphere.setTimeOfDay(paramTod, true);
      this.hud.setActiveTimeOfDay(paramTod);
    }
    const paramView = params.get('view') as ViewpointId | null;
    if (paramView && ['entrance', 'bridge', 'steps', 'courtyard', 'overlook'].includes(paramView)) {
      this.player.snapToViewpoint(paramView);
      this.hud.setActiveViewpoint(paramView);
    }
    if (params.get('hud') === '0' || isMobile) {
      this.hud.setCollapsed(true);
    }
    if (params.get('diag') === '1') {
      this.diagnostics.setVisible(true);
    }
    if (params.get('adaptive') === '0') {
      this.graphics.setAdaptiveEnabled(false);
    }

    window.addEventListener('resize', this.onResize);
    window.addEventListener('orientationchange', this.onOrientationChange);
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    // Expose verification & diagnostics handle
    (window as unknown as Record<string, unknown>).__shrineApp = {
      engine: 'playcanvas',
      backend: this.graphics.actualBackend,
      setTimeOfDay: (tod: TimeOfDay, instant = false) => {
        this.atmosphere.setTimeOfDay(tod, instant);
        this.hud.setActiveTimeOfDay(tod);
      },
      snapView: (view: ViewpointId) => {
        this.player.snapToViewpoint(view);
        this.hud.setActiveViewpoint(view);
      },
      setHudCollapsed: (c: boolean) => this.hud.setCollapsed(c),
      setMode: (m: CameraMode) => {
        this.player.setMode(m);
        this.hud.setActiveMode(m);
      },
      setQuality: (q: QualityPreset) => {
        this.setQuality(q);
        this.hud.setActiveQuality(q);
      },
      setDiagnosticsVisible: (v: boolean) => this.diagnostics.setVisible(v),
      toggleDoor: () => this.arch.door.toggle(() => this.audio.playDoorSlide()),
      getCameraPos: () => {
        const p = this.player.getPosition();
        return [p.x, p.y, p.z];
      },
      getDiagnostics: () =>
        this.diagnostics.getSnapshot(
          this.graphics.app,
          this.graphics.actualBackend,
          this.graphics.adaptive.getScale(),
          this.spatialHash.totalColliders,
          this.registry
        ),
      getStreamingSpec: () => ({
        areaKm2: this.streamingPlanner.config.worldAreaKm2,
        sideMeters: this.streamingPlanner.sideMeters,
        totalCells: this.streamingPlanner.totalCells,
      }),
    };

    onProgress?.(100);
    this.animate();
  }

  static async create(
    canvas: HTMLCanvasElement,
    onProgress?: (pct: number) => void
  ): Promise<ShrineApp> {
    onProgress?.(10);
    const params = new URLSearchParams(window.location.search);
    const preferredApi: GraphicsApi = params.get('api') === 'webgpu' ? 'webgpu' : 'webgl2';
    const isMobile =
      Math.min(window.innerWidth, window.innerHeight) < 768 ||
      /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);

    const container = document.getElementById('app') ?? document.body;
    const width = Math.max(1, container.clientWidth || window.innerWidth);
    const height = Math.max(1, container.clientHeight || window.innerHeight);

    const graphics = await GraphicsEngine.create({
      canvas,
      preferredApi,
      width,
      height,
      adaptiveEnabled: params.get('adaptive') !== '0',
    });

    return new ShrineApp(canvas, graphics, isMobile, onProgress);
  }

  private setQuality(q: QualityPreset): void {
    this.graphics.setQuality(q);
    this.atmosphere.setQuality(q);
    this.hud.setBloomChecked(this.graphics.isBloomEnabled());
  }

  private initMobileControls(): void {
    const zone = document.getElementById('joystick-zone');
    const base = document.getElementById('joystick-base');
    const knob = document.getElementById('joystick-knob');
    if (zone && base && knob) {
      this.mobileJoystick = new MobileJoystick(zone, base, knob, {
        onChange: (fwd, right, sprint) => this.player.setVirtualMove(fwd, right, sprint),
      });
    }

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
      const end = () => this.player.setVirtualUp(0);
      btn.addEventListener('touchstart', start, { passive: false });
      btn.addEventListener('touchend', end, { passive: true });
      btn.addEventListener('mousedown', start);
      window.addEventListener('mouseup', end);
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

  private updateLocationBadge(): void {
    const p = this.player.getPosition();
    let jp = '霧の森';
    let en = 'Misty Cedar Forest';
    if (p.z < -16 && Math.abs(p.x) < 17) {
      const inside = Math.abs(p.x) < 5.3 && p.z < -28.9 && p.z > -35.2;
      jp = inside ? '拝殿内' : '拝殿・境内';
      en = inside ? 'Inside Haiden Sanctuary' : 'Haiden Shrine Courtyard';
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
      const yaw = this.player.getYaw();
      const deg = (((-yaw * 180) / Math.PI) % 360 + 360) % 360;
      const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
      this.locCompassEl.textContent = dirs[Math.round(deg / 45) % 8];
    }
  }

  private updateDoorPrompt(): void {
    if (!this.doorPromptEl || !this.doorPromptLabelEl) return;
    const p = this.player.getPosition();
    const d = Math.hypot(p.x - this.arch.door.pos.x, p.z - this.arch.door.pos.z);
    if (d < 4.8) {
      const action = this.arch.door.isOpen() ? 'Close' : 'Open';
      this.doorPromptLabelEl.textContent = `${this.arch.door.label} · ${action}`;
      this.doorPromptEl.classList.remove('hidden');
    } else {
      this.doorPromptEl.classList.add('hidden');
    }
  }

  private onCanvasDblClick = () => this.player.requestPointerLock();
  private onDoorPromptClick = (e: Event) => {
    e.stopPropagation();
    this.arch.door.toggle(() => this.audio.playDoorSlide());
  };
  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.paused = true;
    cancelAnimationFrame(this.rafId);
  };
  private onVisibilityChange = () => {
    if (document.hidden) {
      this.paused = true;
      cancelAnimationFrame(this.rafId);
    } else if (!this.disposed) {
      this.paused = false;
      this.lastFrameMs = performance.now();
      this.rafId = requestAnimationFrame(this.animate);
    }
  };
  private onOrientationChange = () => setTimeout(this.onResize, 120);
  private onResize = () => {
    const w = Math.max(1, this.appContainer.clientWidth || window.innerWidth);
    const h = Math.max(1, this.appContainer.clientHeight || window.innerHeight);
    this.graphics.setViewportSize(w, h);
  };

  private animate = () => {
    if (this.paused || this.disposed) return;
    const now = performance.now();
    const frameMs = now - this.lastFrameMs;
    this.lastFrameMs = now;
    const dt = Math.min(Math.max(frameMs * 0.001, 0), 0.05);
    this.elapsedTime += dt;

    this.diagnostics.recordFrame(frameMs);
    this.graphics.updateAdaptive(frameMs);

    this.player.update(dt);
    const camPos = this.player.getPosition();

    this.atmosphere.update(dt, camPos);
    const atmoState = this.atmosphere.getCurrentState();
    this.graphics.setBloomStrength(atmoState.bloomIntensity);

    this.arch.update(dt, camPos, atmoState.shrineGlow, () => this.audio.playDoorSlide());
    this.lanterns.update(this.elapsedTime, atmoState.lanternMultiplier, camPos);
    this.pond.update(this.elapsedTime);
    this.vegetation.update(this.elapsedTime, dt);
    this.audio.update(dt, camPos);

    this.updateDoorPrompt();
    this.updateLocationBadge();

    this.graphics.app.update(dt);
    this.graphics.app.render();
    this.diagnostics.recordRenderStats(this.graphics.app);

    this.diagnostics.updateUI(
      now,
      this.graphics.app,
      this.graphics.actualBackend,
      this.graphics.adaptive.getScale(),
      this.spatialHash.totalColliders,
      this.registry
    );

    this.rafId = requestAnimationFrame(this.animate);
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('orientationchange', this.onOrientationChange);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.doorPromptEl?.removeEventListener('click', this.onDoorPromptClick);
    const canvas = this.graphics.device.canvas as HTMLCanvasElement;
    canvas.removeEventListener('dblclick', this.onCanvasDblClick);
    canvas.removeEventListener('webglcontextlost', this.onContextLost);

    this.mobileJoystick?.dispose();
    this.player.dispose();
    this.hud.dispose();
    this.audio.dispose();
    this.spatialHash.clear();
    this.registry.disposeAll();
    this.graphics.dispose();
  }
}
