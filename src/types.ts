import * as THREE from 'three';

export type TimeOfDay = 'dawn' | 'golden' | 'twilight';

export type QualityPreset = 'high' | 'medium' | 'low';

export type CameraMode = 'walk' | 'fly';

export type ViewpointId =
  | 'entrance'
  | 'bridge'
  | 'steps'
  | 'courtyard'
  | 'overlook'
  | 'waterfall'
  | 'pagoda';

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
}

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
}
