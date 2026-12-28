import * as pc from 'playcanvas';
import {
  CameraMode,
  GraphicsApi,
  QualityPreset,
  SeasonType,
  TimeOfDay,
  ViewpointId,
  WeatherType,
  WorldAreaKm2,
} from '../types';
import { GraphicsEngine } from '../graphics/GraphicsEngine';
import { getCompressionStatus } from '../graphics/AssetCompression';
import { GRAPHICS_PRESETS, resolveQualityPreset } from '../graphics/QualityPresets';
import { ResourceRegistry } from '../graphics/ResourceRegistry';
import { DiagnosticsTracker } from '../graphics/Diagnostics';
import { updateGlobalWindUniform } from '../graphics/WindMaterial';
import { ProceduralTextureLibrary } from '../textures/ProceduralTextures';
import { AtmosphereSystem } from './Atmosphere';
import { WeatherSystem } from './WeatherSystem';
import { clearWalkableZones } from '../world/TerrainMath';
import { SpatialHashGrid } from '../world/SpatialHash';
import { WorldStreamingEngine } from '../world/WorldStreamingEngine';
import { buildCoreTerrain } from '../world/TerrainBuilder';
import { buildShrineArchitecture } from '../world/ShrineArchitecture';
import { buildRestoredLandmarks } from '../world/RestoredLandmarks';
import { buildPondAndKoi } from '../world/PondAndKoi';
import { buildStoneLanterns } from '../world/Lanterns';
import { buildVegetation } from '../world/Vegetation';
import { sampleBiome } from '../world/Biomes';
import { getTerrainHeight, getWalkHeight } from '../world/TerrainMath';
import { SEVEN_REGION_MANIFEST, REGIONAL_VIEWPOINTS, RegionId, getRegionAt } from '../world/WorldManifest';
import { getBridgeCrossings } from '../world/RoadAndRiverNetwork';
import { TransportKind, TransportSystem } from '../world/TransportSystem';
import { ExplorationTracker } from '../world/ExplorationTracker';
import { WildlifeSystem } from '../world/WildlifeSystem';
import { WILDLIFE_SPECIES_CATALOG } from '../world/WildlifeRules';
import { NpcSystem } from '../world/NpcSystem';
import { CustomMapMarker, clearGameState, loadGameState, saveGameState } from '../utils/SaveSystem';
import { detectCurrentDeviceIsMobile } from '../utils/Device';
import { PlayerController } from '../controls/PlayerController';
import { MobileJoystick } from '../controls/MobileJoystick';
import { AmbientAudio } from '../audio/AmbientAudio';
import { HUDController } from '../ui/HUD';
import type { WorldMapController } from '../ui/WorldMap';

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
  private readonly worldRoot: pc.Entity;
  private readonly coreWorldRoot: pc.Entity;
  private coreStaticBatchMis: pc.MeshInstance[] = [];
  private readonly streamingEngine: WorldStreamingEngine;
  private readonly transport: TransportSystem;
  private readonly exploration: ExplorationTracker;
  private readonly wildlife: WildlifeSystem;
  private readonly npcs: NpcSystem;
  private readonly isMobileDevice: boolean;
  private readonly travelerAvatar: pc.Entity;
  private readonly atmosphere: AtmosphereSystem;
  private readonly weather: WeatherSystem;
  private readonly coreTerrain: ReturnType<typeof buildCoreTerrain>;
  private readonly arch: ReturnType<typeof buildShrineArchitecture>;
  private readonly restoredLandmarks: ReturnType<typeof buildRestoredLandmarks>;
  private readonly pond: ReturnType<typeof buildPondAndKoi>;
  private readonly lanterns: ReturnType<typeof buildStoneLanterns>;
  private readonly vegetation: ReturnType<typeof buildVegetation>;
  private readonly player: PlayerController;
  private readonly audio: AmbientAudio;
  private readonly hud: HUDController;
  private worldMap: WorldMapController | null = null;
  private worldMapPromise: Promise<WorldMapController> | null = null;
  private pendingInitialMarkers: CustomMapMarker[] = [];
  private mobileJoystick: MobileJoystick | null = null;

  private readonly appContainer: HTMLElement;
  private readonly underwaterOverlayEl = document.getElementById('underwater-overlay');
  private readonly minimapCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement | null;
  private readonly discoveryToastEl = document.getElementById('discovery-toast');
  private readonly explorationProgressEl = document.getElementById('exploration-progress');
  private readonly transportPromptEl = document.getElementById('transport-prompt');
  private readonly transportPromptLabelEl = document.getElementById('transport-prompt-label');
  private readonly npcPromptEl = document.getElementById('npc-prompt');
  private readonly npcPromptLabelEl = document.getElementById('npc-prompt-label');
  private readonly npcDialogueBoxEl = document.getElementById('npc-dialogue-box');
  private readonly npcDialogueNameEl = document.getElementById('npc-dialogue-name');
  private readonly npcDialogueMetaEl = document.getElementById('npc-dialogue-meta');
  private readonly npcDialogueTextEl = document.getElementById('npc-dialogue-text');
  private readonly mobileRideBtn = document.getElementById('btn-mobile-ride');
  private readonly mobileDiveBtn = document.getElementById('btn-mobile-dive');
  private lastMinimapUpdateMs = 0;
  private discoveryToastTimer = 0;
  private currentQuality: QualityPreset = 'high';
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
    this.isMobileDevice = isMobile;
    this.registry = new ResourceRegistry();
    this.diagnostics = new DiagnosticsTracker();
    this.spatialHash = new SpatialHashGrid(16);
    this.appContainer = document.getElementById('app') ?? document.body;

    // World root shifted by (-originX, 0, -originZ) on floating-origin rebasing
    this.worldRoot = new pc.Entity('WorldRoot');
    graphics.app.root.addChild(this.worldRoot);
    this.coreWorldRoot = new pc.Entity('CoreSanctuaryRoot');
    this.worldRoot.addChild(this.coreWorldRoot);

    clearWalkableZones();
    onProgress?.(25);

    // 1. Procedural PBR Textures
    const textures = new ProceduralTextureLibrary(graphics.device, this.registry, isMobile);
    onProgress?.(40);

    // Snapshot existing root children (Camera + WorldRoot) before building core sanctuary
    const preCoreChildren = new Set(graphics.app.root.children);

    // 2. Sculpted Core Mountain Terrain (exact 256m = 2×2 128m chunk footprint)
    this.coreTerrain = buildCoreTerrain(graphics.app, textures, this.registry);
    onProgress?.(52);

    // 3. Core Shrine Landmarks (Grand Torii, 14 Senbon Torii, Stairs, Bridge, Enterable Haiden)
    this.arch = buildShrineArchitecture(graphics.app, textures, this.registry, this.spatialHash);
    // 3b. Restored Original Landmarks (Pagoda, Chozuya, Komainu, Ema, Inari, Teahouse, Village, Waterfall)
    this.restoredLandmarks = buildRestoredLandmarks(graphics.app, textures, this.registry, this.spatialHash);
    onProgress?.(65);

    // 4. Stone Lanterns + 4-Light Dynamic Pool
    this.lanterns = buildStoneLanterns(graphics.app, textures, this.registry, this.spatialHash);

    // 5. Tranquil Koi Pond, Lily Pads & Swimming Koi
    this.pond = buildPondAndKoi(graphics.app, textures, this.registry);
    onProgress?.(74);

    // 6. Alpha-Cutout Maples, Cedars, Bamboo Groves, Grass & Drifting Leaves
    this.vegetation = buildVegetation(graphics.app, textures, this.registry, this.spatialHash, isMobile);

    // Reparent all core sanctuary entities under CoreSanctuaryRoot for atomic origin rebasing
    const addedCore = [...graphics.app.root.children].filter((c) => !preCoreChildren.has(c));
    for (const child of addedCore) {
      child.reparent(this.coreWorldRoot);
    }

    // Batch static shrine & lantern primitives to cut draw calls dramatically
    this.batchStaticShrineMeshes(graphics.app, this.coreWorldRoot);
    onProgress?.(82);

    // 7. Massive World Streaming Engine (4 / 16 / 64 / 256 / 1024 km², 256 km² macro terrain, 7 regions)
    const params = new URLSearchParams(window.location.search);
    const rawWorld = Number(params.get('world'));
    const worldAreaKm2: WorldAreaKm2 =
      rawWorld === 4 || rawWorld === 16 || rawWorld === 64 || rawWorld === 256 || rawWorld === 1024
        ? rawWorld
        : 64;
    this.streamingEngine = new WorldStreamingEngine(
      graphics.app,
      this.worldRoot,
      textures,
      this.registry,
      this.spatialHash,
      worldAreaKm2
    );
    this.transport = new TransportSystem(this.worldRoot, textures, this.registry, this.spatialHash);
    const saved = params.get('nosave') === '1' ? null : loadGameState();
    this.exploration = new ExplorationTracker(saved?.discoveredIds ?? []);
    this.wildlife = new WildlifeSystem(
      graphics.app,
      this.worldRoot,
      this.registry,
      isMobile,
      saved?.observedWildlife ?? []
    );
    this.npcs = new NpcSystem(
      graphics.app,
      this.worldRoot,
      this.registry,
      this.spatialHash,
      isMobile,
      saved?.metNpcIds ?? []
    );
    this.travelerAvatar = this.createTravelerAvatar(this.registry);
    this.worldRoot.addChild(this.travelerAvatar);
    this.pendingInitialMarkers = saved?.customMarkers ?? [];
    onProgress?.(90);

    // 8. Visual-Parity Atmosphere (Sky Dome, 24h Day/Night, Fog, Clouds, Underwater) & Weather/Seasons
    this.atmosphere = new AtmosphereSystem(graphics.app, graphics.cameraEntity, this.registry);

    // 9. Audio & First-Person / Free-Fly Controls
    this.audio = new AmbientAudio();
    this.weather = new WeatherSystem(graphics.app, this.registry, isMobile, () => this.audio.playThunder());
    this.player = new PlayerController(graphics.cameraEntity, canvas, this.spatialHash, {
      onModeChange: (mode) => {
        this.hud?.setActiveMode(mode);
        this.syncMobileFlyUI(mode);
      },
      onPointerLockChange: (locked) => this.hud?.setPointerLocked(locked),
      onFootstep: (surface) => this.audio.playFootstep(surface),
    });
    this.player.setWorldHalfBounds(this.streamingEngine.getPlanner().halfMeters);

    canvas.addEventListener('dblclick', this.onCanvasDblClick);
    canvas.addEventListener('webglcontextlost', this.onContextLost);

    // 10. Collapsible HUD & Mobile Controls
    this.hud = new HUDController({
      onTimeOfDay: (tod) => {
        this.atmosphere.setTimeOfDay(tod, false);
        this.hud.updateTimeDisplay(this.atmosphere.getTimeHours());
      },
      onSeason: (season) => this.weather.setSeason(season, false),
      onWeather: (w) => this.weather.setWeather(w, false),
      onDayCycleToggle: (enabled) => this.atmosphere.setDayCycleEnabled(enabled),
      onTimeHoursChange: (hours) => this.atmosphere.setTimeHours(hours, false),
      onViewpoint: (view) => this.player.glideToViewpoint(view),
      onMode: (mode) => this.player.setMode(mode),
      onQuality: (q) => this.setQuality(q),
      onBloomToggle: (enabled) => this.graphics.setBloomEnabled(enabled),
      onAdaptiveToggle: (enabled) => this.graphics.setAdaptiveEnabled(enabled),
      onDiagnosticsToggle: () => this.diagnostics.toggle(),
      onAudioToggle: () => this.audio.toggle(),
      onDoorToggle: () => this.arch.door.toggle(() => this.audio.playDoorSlide()),
      onMapToggle: () => { void this.ensureWorldMap().then((m) => m.toggle()); },
      onTransportToggle: () => this.handleTransportToggle(),
      onPerspectiveToggle: () => {
        const next = this.player.toggleCameraPerspective();
        this.showToast(next === 'third' ? '3rd-Person Camera (C)' : '1st-Person Camera (C)');
      },
      onTalkNpc: () => this.handleTalkNpc(),
      onCloseDialogue: () => this.closeNpcDialogue(),
      onSaveProgress: () => {
        this.saveProgress();
        this.showToast('Progress & settings saved locally');
      },
      onResetProgress: () => {
        this.resetProgress();
        this.showToast('Saved progress cleared');
      },
    });
    this.hud.setPointerLocked(false);

    // Lazy-load WorldMap chunk asynchronously after initial boot so initial JS bundle stays lean
    setTimeout(() => { void this.ensureWorldMap(); }, 350);

    document.getElementById('minimap-wrap')?.addEventListener('click', () => {
      void this.ensureWorldMap().then((m) => m.toggle());
    });
    this.transportPromptEl?.addEventListener('click', () => this.handleTransportToggle());
    this.npcPromptEl?.addEventListener('click', () => this.handleTalkNpc());
    document.getElementById('btn-npc-dialogue-close')?.addEventListener('click', () => this.closeNpcDialogue());

    // Restore saved settings & position if available (and no explicit URL view override)
    if (saved) {
      this.weather.setSeason(saved.settings.season, true);
      this.hud.setActiveSeason(saved.settings.season);
      this.weather.setWeather(saved.settings.weather, true);
      this.hud.setActiveWeather(saved.settings.weather);
      this.atmosphere.setTimeHours(saved.settings.timeHours, true);
      this.atmosphere.setDayCycleEnabled(saved.settings.dayCycleEnabled);
      this.hud.updateTimeDisplay(saved.settings.timeHours);
      this.setQuality(saved.settings.quality);
      this.hud.setActiveQuality(saved.settings.quality);
      this.graphics.setBloomEnabled(saved.settings.bloom);
      this.graphics.setAdaptiveEnabled(saved.settings.adaptive);
      if (!params.get('view')) {
        this.player.teleportWorld(saved.playerPos[0], saved.playerPos[2], saved.playerPos[1]);
      }
    }
    this.updateExplorationUI();

    this.doorPromptEl?.addEventListener('click', this.onDoorPromptClick);
    this.initMobileControls();

    // Optional URL query params (?view=...&tod=...&hud=0&diag=1&adaptive=0&world=4|16|64)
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
        this.hud.updateTimeDisplay(this.atmosphere.getTimeHours());
      },
      setSeason: (season: SeasonType, instant = true) => {
        this.weather.setSeason(season, instant);
        this.hud.setActiveSeason(season);
      },
      setWeather: (weather: WeatherType, instant = true) => {
        this.weather.setWeather(weather, instant);
        this.hud.setActiveWeather(weather);
      },
      setTimeHours: (hours: number, instant = true) => {
        this.atmosphere.setTimeHours(hours, instant);
        this.hud.updateTimeDisplay(this.atmosphere.getTimeHours());
      },
      setDayCycleEnabled: (enabled: boolean) => this.atmosphere.setDayCycleEnabled(enabled),
      getWeatherState: () =>
        this.weather.getSnapshot(this.atmosphere.getTimeHours(), this.atmosphere.isDayCycleEnabled()),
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
      setAdaptiveEnabled: (v: boolean) => this.graphics.setAdaptiveEnabled(v),
      toggleDoor: () => this.arch.door.toggle(() => this.audio.playDoorSlide()),
      setWorldAreaKm2: (area: WorldAreaKm2) => {
        this.streamingEngine.setWorldAreaKm2(area);
        this.player.setWorldHalfBounds(this.streamingEngine.getPlanner().halfMeters);
        this.player.setOriginOffset(0, 0);
      },
      teleportWorld: (wx: number, wz: number, wy?: number) => {
        this.player.teleportWorld(wx, wz, wy);
        const pos = this.player.getPosition();
        this.streamingEngine.update(pos.x, pos.z, 0, 0, this.elapsedTime);
        const origin = this.streamingEngine.getOrigin();
        this.player.setOriginOffset(origin.x, origin.z);
      },
      visitRegion: (regionId: RegionId) => this.visitRegion(regionId),
      jump: () => this.player.jump(),
      isGrounded: () => this.player.isGrounded(),
      isSwimming: () => this.player.isSwimming(),
      isUnderwater: () => this.player.isUnderwater(),
      isClimbing: () => this.player.isClimbing(),
      mountVehicle: (kind: TransportKind) => {
        const ok = this.transport.mountByKind(kind, this.player.getPosition());
        const st = this.transport.getActiveTransport();
        if (ok && st) this.player.setVehiclePose(st.pos);
        return ok;
      },
      dismountVehicle: () => {
        const exit = this.transport.dismount();
        if (exit) this.player.teleportWorld(exit.x, exit.z, exit.y);
      },
      getActiveTransport: () => this.transport.getActiveTransport(),
      setCameraPerspective: (p: 'first' | 'third') => this.player.setCameraPerspective(p),
      getCameraPerspective: () => this.player.getCameraPerspective(),
      getWildlifeStats: () => this.wildlife.getSnapshot(),
      getNpcStats: () => this.npcs.getSnapshot(),
      getLightingStats: () => this.atmosphere.getLightingStats(),
      getMaterialStats: () => getCompressionStatus(this.isMobileDevice, textures.getUpgradedPbrCount()),
      talkToNpc: (id?: string) => this.handleTalkNpc(id),
      closeNpcDialogue: () => this.closeNpcDialogue(),
      isMobileDevice: () => this.isMobileDevice,
      addCustomMarker: (x: number, z: number, label?: string) => this.worldMap?.addCustomMarker(x, z, label) ?? null,
      getCustomMarkers: () => this.worldMap?.getCustomMarkers() ?? this.pendingInitialMarkers,
      clearCustomMarkers: () => this.worldMap?.clearCustomMarkers(),
      getExploration: () => this.exploration.getSnapshot(),
      saveProgress: () => this.saveProgress(),
      loadSavedProgress: () => loadGameState(),
      resetProgress: () => this.resetProgress(),
      setMapVisible: (v: boolean) => { void this.ensureWorldMap().then((m) => m.setVisible(v)); },
      setMapZoom: (z: number) => { void this.ensureWorldMap().then((m) => m.setZoom(z)); },
      getMapZoom: () => this.worldMap?.getZoom() ?? 1.0,
      getWalkHeightAt: (wx: number, wz: number) => getWalkHeight(wx, wz),
      resolveCollisionAt: (wx: number, wz: number) => this.spatialHash.resolveHorizontal(wx, wz, 0.45),
      getRegionalViewpoints: () => REGIONAL_VIEWPOINTS,
      getCameraPos: () => {
        const p = this.player.getPosition();
        return [p.x, p.y, p.z];
      },
      getLocalCameraPos: () => {
        const p = this.player.getLocalPosition();
        return [p.x, p.y, p.z];
      },
      getOrigin: () => this.streamingEngine.getOrigin(),
      getWorldBounds: () => this.streamingEngine.getPlanner().getBounds(),
      getBiomeAt: (wx: number, wz: number) => sampleBiome(wx, wz, getTerrainHeight(wx, wz)),
      getRegionAt: (wx: number, wz: number) => getRegionAt(wx, wz),
      getWorldManifest: () => SEVEN_REGION_MANIFEST,
      getBridgeCrossings: () => getBridgeCrossings(),
      getActiveDistricts: () => this.streamingEngine.getActiveDistrictIds(),
      getStreamingStats: () => this.streamingEngine.getStats(),
      getDiagnostics: () =>
        this.diagnostics.getSnapshot(
          this.graphics.app,
          this.graphics.actualBackend,
          this.graphics.adaptive.getScale(),
          this.spatialHash.totalColliders,
          this.registry,
          this.streamingEngine.getStats()
        ),
      getStreamingSpec: () => {
        const p = this.streamingEngine.getPlanner();
        return {
          areaKm2: p.config.worldAreaKm2,
          sideMeters: p.sideMeters,
          totalCells: p.totalCells,
          bounds: p.getBounds(),
        };
      },
    };

    const qualityParam = params.get('quality');
    if (qualityParam) {
      const q = resolveQualityPreset(qualityParam);
      this.setQuality(q);
      this.hud.setActiveQuality(q);
    }

    // Prime initial streaming cells around starting position
    const initPos = this.player.getPosition();
    this.streamingEngine.update(initPos.x, initPos.z, 0, 0);

    onProgress?.(100);
    this.animate();
  }

  /**
   * Batches static non-instanced shrine architecture & lantern primitives via
   * PlayCanvas's BatchManager and reparents generated batch nodes under CoreSanctuaryRoot
   * so they move atomically during floating-origin rebasing.
   */
  private batchStaticShrineMeshes(app: pc.Application, coreRoot: pc.Entity): void {
    const batcher = app.batcher;
    if (!batcher) return;

    const group = batcher.addGroup('StaticShrine', false, 160);
    const skipPrefixes = ['Koi_', 'DriftingMapleLeaves', 'PondWater', 'CoreTerrain', 'CourtyardGravel'];

    const visit = (node: pc.GraphNode, insideDynamic: boolean) => {
      const name = node.name || '';
      const isDynamic =
        insideDynamic ||
        name.includes('Door') ||
        skipPrefixes.some((p) => name.startsWith(p));

      if (!isDynamic && node instanceof pc.Entity && node.render) {
        const rc = node.render;
        const mis = rc.meshInstances ?? [];
        const hasInstancing = mis.some((mi) => Boolean(mi.instancingData));
        if (!hasInstancing && mis.length > 0) {
          rc.batchGroupId = group.id;
        }
      }
      for (const child of node.children) {
        visit(child, isDynamic);
      }
    };

    visit(coreRoot, false);
    batcher.generate([group.id]);

    // Track static batch MeshInstances so they hide cleanly beyond 420 m (before any 512 m origin rebase)
    const batchList = (batcher as unknown as { _batchList?: Array<{ meshInstance?: pc.MeshInstance }> })._batchList;
    if (batchList) {
      for (let i = 0; i < batchList.length; i++) {
        const mi = batchList[i]?.meshInstance;
        if (mi) this.coreStaticBatchMis.push(mi);
      }
    }
  }

  static async create(
    canvas: HTMLCanvasElement,
    onProgress?: (pct: number) => void
  ): Promise<ShrineApp> {
    onProgress?.(10);
    const params = new URLSearchParams(window.location.search);
    const preferredApi: GraphicsApi = params.get('api') === 'webgpu' ? 'webgpu' : 'webgl2';
    const isMobile = detectCurrentDeviceIsMobile();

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

  private ensureWorldMap(): Promise<WorldMapController> {
    if (this.worldMap) return Promise.resolve(this.worldMap);
    if (!this.worldMapPromise) {
      this.worldMapPromise = import('../ui/WorldMap').then(({ WorldMapController }) => {
        const wm = new WorldMapController(
          {
            onFastTravelRegion: (regionId) => this.visitRegion(regionId),
            onFastTravelCoords: (wx, wz) => {
              this.transport.dismount();
              this.player.teleportWorld(wx, wz);
              const pos = this.player.getPosition();
              this.streamingEngine.update(pos.x, pos.z, 0, 0, this.elapsedTime);
              const origin = this.streamingEngine.getOrigin();
              this.player.setOriginOffset(origin.x, origin.z);
            },
            onMarkersChange: () => this.saveProgress(),
          },
          this.pendingInitialMarkers
        );
        this.worldMap = wm;
        return wm;
      });
    }
    return this.worldMapPromise;
  }

  private createTravelerAvatar(registry: ResourceRegistry): pc.Entity {
    const avatar = new pc.Entity('TravelerAvatar');
    const cloakMat = registry.trackMaterial(new pc.StandardMaterial());
    cloakMat.diffuse = new pc.Color(0.14, 0.18, 0.28);
    cloakMat.gloss = 0.15;
    cloakMat.update();

    const strawMat = registry.trackMaterial(new pc.StandardMaterial());
    strawMat.diffuse = new pc.Color(0.76, 0.64, 0.42);
    strawMat.gloss = 0.12;
    strawMat.update();

    const body = new pc.Entity();
    body.addComponent('render', { type: 'cylinder', material: cloakMat, castShadows: true });
    body.setLocalPosition(0, 0.85, 0);
    body.setLocalScale(0.55, 1.35, 0.45);
    const hat = new pc.Entity();
    hat.addComponent('render', { type: 'cone', material: strawMat, castShadows: true });
    hat.setLocalPosition(0, 1.72, 0);
    hat.setLocalScale(0.95, 0.34, 0.95);
    avatar.addChild(body);
    avatar.addChild(hat);
    avatar.enabled = false;
    return avatar;
  }

  private visitRegion(regionId: RegionId): void {
    const vp = REGIONAL_VIEWPOINTS[regionId];
    if (!vp) return;
    this.transport.dismount();
    this.player.snapCamera(vp.position, vp.lookAt, 'walk');
    this.streamingEngine.update(vp.position.x, vp.position.z, 0, 0, this.elapsedTime);
    const origin = this.streamingEngine.getOrigin();
    this.player.setOriginOffset(origin.x, origin.z);
    this.hud.setActiveMode('walk');
  }

  private handleTransportToggle(): void {
    if (this.transport.isMounted()) {
      const exit = this.transport.dismount();
      if (exit) this.player.teleportWorld(exit.x, exit.z, exit.y);
    } else {
      this.transport.toggleMountNear(this.player.getPosition());
    }
  }

  private handleTalkNpc(explicitId?: string): string | null {
    const exp = this.exploration.getSnapshot();
    const wild = this.wildlife.getSnapshot();
    const res = this.npcs.talkToNearest(exp.discoveredCount, wild.observedCount, explicitId);
    if (!res) return null;
    if (this.npcDialogueNameEl) this.npcDialogueNameEl.textContent = `${res.npc.name} (${res.npc.settlementName})`;
    if (this.npcDialogueMetaEl) this.npcDialogueMetaEl.textContent = `${res.npc.titleJp} · ${res.activity}`;
    if (this.npcDialogueTextEl) this.npcDialogueTextEl.textContent = res.text;
    this.npcDialogueBoxEl?.classList.remove('hidden');
    if (res.newlyMet) {
      this.updateExplorationUI();
      this.showToast(`Met Inhabitant: ${res.npc.name} (${res.npc.titleJp})`);
      this.saveProgress();
    }
    return res.text;
  }

  private closeNpcDialogue(): void {
    this.npcDialogueBoxEl?.classList.add('hidden');
  }

  private saveProgress(): boolean {
    const p = this.player.getPosition();
    return saveGameState({
      version: 1,
      savedAt: new Date().toISOString(),
      playerPos: [Number(p.x.toFixed(2)), Number(p.y.toFixed(2)), Number(p.z.toFixed(2))],
      playerYaw: Number(this.player.getYaw().toFixed(3)),
      discoveredIds: this.exploration.getSnapshot().discoveredIds,
      observedWildlife: this.wildlife.getSnapshot().observedSpecies,
      metNpcIds: this.npcs.getSnapshot().metNpcIds,
      customMarkers: this.worldMap?.getCustomMarkers() ?? this.pendingInitialMarkers,
      settings: {
        season: this.weather.getSeason(),
        weather: this.weather.getRequestedWeather(),
        timeHours: this.atmosphere.getTimeHours(),
        dayCycleEnabled: this.atmosphere.isDayCycleEnabled(),
        quality: this.currentQuality,
        bloom: this.graphics.isBloomEnabled(),
        adaptive: this.graphics.adaptive.isEnabled(),
      },
    });
  }

  private resetProgress(): boolean {
    this.exploration.reset();
    this.wildlife.resetObservations();
    this.npcs.resetMetNpcs();
    this.closeNpcDialogue();
    this.worldMap?.clearCustomMarkers();
    this.pendingInitialMarkers = [];
    this.updateExplorationUI();
    return clearGameState();
  }

  private updateExplorationUI(): void {
    if (!this.explorationProgressEl) return;
    const s = this.exploration.getSnapshot();
    const w = this.wildlife.getSnapshot();
    const n = this.npcs.getSnapshot();
    this.explorationProgressEl.innerHTML = `Discovered: <b>${s.discoveredCount}/${s.totalCount}</b> · Wildlife: <b>${w.observedCount}/${w.totalSpecies}</b> · NPCs: <b>${n.metCount}/${n.totalNpcs}</b>`;
  }

  private showToast(msg: string): void {
    if (!this.discoveryToastEl) return;
    this.discoveryToastEl.textContent = msg;
    this.discoveryToastEl.classList.remove('hidden');
    this.discoveryToastTimer = 3.2;
  }

  private setQuality(q: QualityPreset): void {
    const resolved = resolveQualityPreset(q);
    this.currentQuality = resolved;
    const cfg = GRAPHICS_PRESETS[resolved];
    this.graphics.setQuality(resolved);
    this.atmosphere.setQuality(resolved);
    this.npcs.setContactShadowsEnabled(cfg.contactShadows);
    this.wildlife.setContactShadowsEnabled(cfg.contactShadows);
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
    const jumpBtn = document.getElementById('btn-mobile-jump');
    const mapBtn = document.getElementById('btn-mobile-map');
    const upBtn = document.getElementById('btn-fly-up');
    const downBtn = document.getElementById('btn-fly-down');
    flyBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.player.toggleMode();
    });
    mapBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      void this.ensureWorldMap().then((m) => m.toggle());
    });
    this.mobileRideBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.handleTransportToggle();
    });
    this.mobileDiveBtn?.addEventListener('touchstart', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.player.setVirtualUp(-1);
    }, { passive: false });
    this.mobileDiveBtn?.addEventListener('touchend', () => this.player.setVirtualUp(0), { passive: true });
    this.mobileDiveBtn?.addEventListener('mousedown', () => this.player.setVirtualUp(-1));
    this.mobileDiveBtn?.addEventListener('mouseup', () => this.player.setVirtualUp(0));
    jumpBtn?.addEventListener('touchstart', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.player.jump();
      if (this.player.isSwimming()) this.player.setVirtualUp(1);
    }, { passive: false });
    jumpBtn?.addEventListener('touchend', () => this.player.setVirtualUp(0), { passive: true });
    jumpBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.player.jump();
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
    if (Math.hypot(p.x, p.z) > 135) {
      const reg = getRegionAt(p.x, p.z);
      jp = reg.nameJp;
      en = reg.nameEn;
    } else if (p.z < -42 && Math.abs(p.x) < 22) {
      jp = '三重塔・山頂';
      en = 'Summit Pagoda & Sacred Cedar';
    } else if (p.z < -16 && Math.abs(p.x) < 17) {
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
    } else if (p.z > 52 && p.z <= 105 && Math.abs(p.x) < 28) {
      jp = '門前町';
      en = 'Monzen-machi Mountain Village';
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

    const wPre = this.weather.getSnapshot(this.atmosphere.getTimeHours(), this.atmosphere.isDayCycleEnabled());
    const moveIn = this.player.getMoveInputs();
    const activeVeh = this.transport.update(
      dt,
      this.elapsedTime,
      moveIn.fwd,
      moveIn.right,
      moveIn.sprint,
      this.player.getYaw(),
      this.player.getWorldHalfBounds(),
      wPre.rainIntensity
    );
    this.player.setInVehicle(Boolean(activeVeh));
    if (activeVeh) {
      this.player.setVehiclePose(activeVeh.pos);
    } else {
      this.player.update(dt);
    }
    const camPos = this.player.getPosition();
    const camVel = this.player.getVelocity();

    // Update 3rd-person pilgrim avatar pose (visible only in 3rd-person on-foot mode)
    const showAvatar = this.player.getCameraPerspective() === 'third' && !activeVeh && this.player.getMode() === 'walk';
    this.travelerAvatar.enabled = showAvatar;
    if (showAvatar) {
      this.travelerAvatar.setLocalPosition(camPos.x, camPos.y - 1.72, camPos.z);
      this.travelerAvatar.setLocalEulerAngles(0, (this.player.getYaw() * 180) / Math.PI, 0);
    }

    // Show mobile Dive button automatically when swimming
    this.mobileDiveBtn?.classList.toggle('hidden', !this.player.isSwimming());

    // Landmark discovery & exploration tracking
    const newlyFound = this.exploration.update(camPos.x, camPos.z);
    if (newlyFound.length > 0) {
      this.updateExplorationUI();
      this.showToast(`Discovered: ${newlyFound[0].name}`);
      this.saveProgress();
    }
    if (this.discoveryToastTimer > 0) {
      this.discoveryToastTimer -= dt;
      if (this.discoveryToastTimer <= 0) {
        this.discoveryToastEl?.classList.add('hidden');
      }
    }

    // Update Ride / Board prompt for nearby vehicles
    const nearVeh = this.transport.findNearbyPrompt(camPos.x, camPos.z);
    const showRidePrompt = Boolean(activeVeh || nearVeh);
    if (this.transportPromptEl && this.transportPromptLabelEl) {
      this.transportPromptEl.classList.toggle('hidden', !showRidePrompt);
      if (activeVeh) this.transportPromptLabelEl.textContent = `Dismount ${activeVeh.label}`;
      else if (nearVeh) this.transportPromptLabelEl.textContent = nearVeh.label;
    }
    this.mobileRideBtn?.classList.toggle('hidden', !showRidePrompt);
    if (this.mobileRideBtn) {
      this.mobileRideBtn.textContent = activeVeh ? 'Exit' : 'Ride';
    }

    // Advance 128 m chunk streaming, predictive worker dispatch, and floating-origin rebasing
    const originShifted = this.streamingEngine.update(camPos.x, camPos.z, camVel.x, camVel.z, this.elapsedTime, wPre.rainIntensity);
    if (originShifted) {
      const origin = this.streamingEngine.getOrigin();
      this.player.setOriginOffset(origin.x, origin.z);
    }

    // Hide core sanctuary & its static batches when > 420 m away (before any 512 m origin rebase)
    const nearCore = Math.hypot(camPos.x, camPos.z) < 420;
    if (this.coreWorldRoot.enabled !== nearCore) {
      this.coreWorldRoot.enabled = nearCore;
      for (const mi of this.coreStaticBatchMis) mi.visible = nearCore;
    }

    // Underwater visual tint & atmospheric underwater fog
    const isUw = this.player.isUnderwater();
    this.atmosphere.setUnderwater(isUw);
    this.underwaterOverlayEl?.classList.toggle('hidden', !isUw);

    // Update GPU vertex-displacement wind clock once per frame
    updateGlobalWindUniform(this.graphics.device, this.elapsedTime);

    const localCamPos = this.player.getLocalPosition();
    const curRegion = getRegionAt(camPos.x, camPos.z);
    this.weather.update(dt, this.elapsedTime, localCamPos, curRegion.id, camPos.y, isUw);
    const wSnap = this.weather.getSnapshot(this.atmosphere.getTimeHours(), this.atmosphere.isDayCycleEnabled());
    this.atmosphere.setWeatherModulation(wSnap.cloudCover, wSnap.rainIntensity, wSnap.snowIntensity, wSnap.lightningFlash);
    this.atmosphere.update(dt, localCamPos);
    if (this.atmosphere.isDayCycleEnabled()) {
      this.hud.updateTimeDisplay(this.atmosphere.getTimeHours());
    }

    // Apply seasonal palettes, wetness/puddles, and snow accumulation across core & streamed world
    this.coreTerrain.applyEnvironment(wSnap.wetness, wSnap.snowAccumulation);
    this.vegetation.applySeason(wSnap.season, wSnap.snowAccumulation);
    this.streamingEngine.applyEnvironment(wSnap.season, wSnap.wetness, wSnap.snowAccumulation, wSnap.rainIntensity);
    this.audio.setWeatherAudio(wSnap.rainIntensity);

    // Update pooled living wildlife & ecosystem simulation
    const newWildlife = this.wildlife.update(
      dt,
      this.elapsedTime,
      camPos,
      curRegion.id,
      wSnap.season,
      wSnap.activeWeather,
      wSnap.timeHours
    );
    if (newWildlife.length > 0) {
      this.updateExplorationUI();
      this.showToast(`Observed Wildlife: ${WILDLIFE_SPECIES_CATALOG[newWildlife[0]].name}`);
      this.saveProgress();
    }

    // Update pooled living settlement inhabitants (NPCs) & interaction prompt
    this.npcs.update(dt, this.elapsedTime, camPos, wSnap.season, wSnap.activeWeather, wSnap.timeHours);
    const nearNpc = this.npcs.getNearestInteractable();
    const dialogueOpen = this.npcDialogueBoxEl ? !this.npcDialogueBoxEl.classList.contains('hidden') : false;
    if (nearNpc && !activeVeh && !dialogueOpen) {
      if (this.npcPromptLabelEl) {
        this.npcPromptLabelEl.textContent = `Talk to ${nearNpc.name} (${nearNpc.titleJp})`;
      }
      this.npcPromptEl?.classList.remove('hidden');
    } else {
      this.npcPromptEl?.classList.add('hidden');
    }

    const atmoState = this.atmosphere.getCurrentState();
    this.graphics.setBloomStrength(atmoState.bloomIntensity);

    this.arch.update(dt, camPos, atmoState.shrineGlow, () => this.audio.playDoorSlide());
    this.restoredLandmarks.update(this.elapsedTime);
    this.lanterns.update(this.elapsedTime, atmoState.lanternMultiplier, camPos);
    this.pond.update(this.elapsedTime);
    this.vegetation.update(this.elapsedTime, dt);
    this.audio.update(dt, camPos);

    this.updateDoorPrompt();
    this.updateLocationBadge();
    if (this.worldMap?.isVisible()) {
      this.worldMap.render(camPos, this.player.getYaw());
    }
    if (this.worldMap && this.minimapCanvas && now - this.lastMinimapUpdateMs > 200) {
      this.lastMinimapUpdateMs = now;
      this.worldMap.renderMinimap(this.minimapCanvas, camPos, this.player.getYaw());
    }

    this.graphics.app.update(dt);
    this.graphics.app.render();
    this.diagnostics.recordRenderStats(this.graphics.app);

    this.diagnostics.updateUI(
      now,
      this.graphics.app,
      this.graphics.actualBackend,
      this.graphics.adaptive.getScale(),
      this.spatialHash.totalColliders,
      this.registry,
      this.streamingEngine.getStats()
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

    this.streamingEngine.dispose();
    this.mobileJoystick?.dispose();
    this.player.dispose();
    this.hud.dispose();
    this.audio.dispose();
    this.spatialHash.clear();
    this.registry.disposeAll();
    this.graphics.dispose();
  }
}
