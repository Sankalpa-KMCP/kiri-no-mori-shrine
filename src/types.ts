import * as THREE from 'three';

export type TimeOfDay = 'dawn' | 'golden' | 'twilight';

export type QualityPreset = 'high' | 'medium' | 'low';

export type CameraMode = 'walk' | 'fly';

export type ViewpointId =
  | 'village'
  | 'entrance'
  | 'bridge'
  | 'steps'
  | 'courtyard'
  | 'waterfall'
  | 'hermitage'
  | 'treasure'
  | 'pagoda'
  | 'honden'
  | 'overlook';

export type SurfaceType = 'earth' | 'stone' | 'wood' | 'gravel';

export interface Viewpoint {
  id: ViewpointId;
  label: string;
  position: THREE.Vector3;
  lookAt: THREE.Vector3;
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
  /** Either a constant floor height or a ramp function evaluated at (x, z) */
  getY: (x: number, z: number) => number;
  surface: SurfaceType;
}

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
}
