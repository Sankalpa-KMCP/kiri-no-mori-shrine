import type * as pc from 'playcanvas';

export type TimeOfDay = 'dawn' | 'golden' | 'twilight';

export type SeasonType = 'spring' | 'summer' | 'autumn' | 'winter';

export type WeatherType = 'auto' | 'clear' | 'mist' | 'rain' | 'storm' | 'snow';

export type ActiveWeatherType = 'clear' | 'mist' | 'rain' | 'storm' | 'snow';

export interface WeatherStateSnapshot {
  season: SeasonType;
  requestedWeather: WeatherType;
  activeWeather: ActiveWeatherType;
  timeHours: number;
  dayCycleEnabled: boolean;
  cloudCover: number;
  rainIntensity: number;
  snowIntensity: number;
  wetness: number;
  snowAccumulation: number;
  lightningFlash: number;
}

export type QualityPreset = 'low' | 'medium' | 'high' | 'ultra' | 'cinematic';

export type GraphicsApi = 'webgl2' | 'webgpu';

export type CameraMode = 'walk' | 'fly';

export type ViewpointId =
  | 'entrance'
  | 'bridge'
  | 'steps'
  | 'courtyard'
  | 'overlook';

export type SurfaceType = 'earth' | 'stone' | 'wood' | 'gravel';

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface Viewpoint {
  id: ViewpointId;
  label: string;
  position: Vec3Like;
  lookAt: Vec3Like;
  preferredMode?: CameraMode;
}

export interface CircleCollider {
  x: number;
  z: number;
  radius: number;
}

export interface BoxCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Optional dynamic flag — if false, collider is bypassed (e.g., open sliding door) */
  active?: boolean;
}

export interface WalkableZone {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  getY: (x: number, z: number) => number;
  surface: SurfaceType;
}

export interface PBRTextureSet {
  map: pc.Texture;
  normalMap: pc.Texture;
  roughnessMap: pc.Texture;
  aoMap?: pc.Texture;
}

export interface WorldCellSpec {
  key: string;
  cx: number;
  cz: number;
  lod: 0 | 1 | 2;
  worldMinX: number;
  worldMinZ: number;
}

export interface ResourceRegistryStats {
  textures: number;
  meshes: number;
  materials: number;
  vertexBuffers: number;
}

export type WorldAreaKm2 = 4 | 16 | 64 | 256 | 1024;

export interface StreamingStatsSnapshot {
  worldAreaKm2: WorldAreaKm2;
  sideMeters: number;
  totalCells: number;
  activeChunks: number;
  pooledSlotsUsed: number;
  pooledSlotsTotal: number;
  workerPending: number;
  completedGenerations: number;
  poolReuses: number;
  originRebases: number;
  originX: number;
  originZ: number;
}

export interface DiagnosticsSnapshot {
  fps: number;
  avgFrameMs: number;
  p95FrameMs: number;
  backend: GraphicsApi;
  renderScale: number;
  resolution: string;
  drawCalls: number;
  triangles: number;
  heapMB: number | null;
  activeColliders: number;
  resources: ResourceRegistryStats;
  streaming: StreamingStatsSnapshot | null;
}
