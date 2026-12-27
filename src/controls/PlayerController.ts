import * as THREE from 'three';
import {
  BoxCollider,
  CameraMode,
  CircleCollider,
  SurfaceType,
  Viewpoint,
  ViewpointId,
} from '../types';
import {
  BRIDGE_HALF_WIDTH,
  BRIDGE_Z_NORTH,
  BRIDGE_Z_SOUTH,
  COURTYARD_Y,
  HERMITAGE_Y,
  PEAK_Y,
  SUMMIT_Y,
  TEAHOUSE_Y,
  TREASURE_Y,
  VILLAGE_Y,
  WATER_LEVEL,
  getPondMask,
  getSurfaceType,
  getTerrainHeight,
  getWalkHeight,
} from '../world/Terrain';
import { clamp } from '../utils/Noise';

export const VIEWPOINTS: Record<ViewpointId, Viewpoint> = {
  village: {
    id: 'village',
    label: 'Shrine Village',
    position: new THREE.Vector3(0.0, VILLAGE_Y + 1.9, 76.0),
    lookAt: new THREE.Vector3(-4.0, VILLAGE_Y + 2.5, 64.0),
    preferredMode: 'walk',
  },
  entrance: {
    id: 'entrance',
    label: 'Entrance Torii',
    position: new THREE.Vector3(0.0, getWalkHeight(0, 45.2) + 1.85, 45.2),
    lookAt: new THREE.Vector3(0.0, 4.2, 20.0),
    preferredMode: 'walk',
  },
  bridge: {
    id: 'bridge',
    label: 'Koi Bridge',
    position: new THREE.Vector3(8.4, getTerrainHeight(8.4, 27.4) + 2.15, 27.4),
    lookAt: new THREE.Vector3(-0.2, 1.85, 21.2),
    preferredMode: 'walk',
  },
  steps: {
    id: 'steps',
    label: 'Shrine Steps',
    position: new THREE.Vector3(0.25, getWalkHeight(0.25, 13.8) + 1.82, 13.8),
    lookAt: new THREE.Vector3(0.6, 5.2, -3.5),
    preferredMode: 'walk',
  },
  courtyard: {
    id: 'courtyard',
    label: 'Haiden Courtyard',
    position: new THREE.Vector3(-2.4, COURTYARD_Y + 1.85, -18.6),
    lookAt: new THREE.Vector3(0.0, COURTYARD_Y + 3.2, -31.8),
    preferredMode: 'walk',
  },
  waterfall: {
    id: 'waterfall',
    label: 'Waterfall',
    position: new THREE.Vector3(-19.5, TEAHOUSE_Y + 2.05, 13.6),
    lookAt: new THREE.Vector3(-28.5, 4.8, 20.8),
    preferredMode: 'walk',
  },
  hermitage: {
    id: 'hermitage',
    label: 'Zen Hermitage',
    position: new THREE.Vector3(-56.5, HERMITAGE_Y + 1.9, 7.5),
    lookAt: new THREE.Vector3(-60.0, HERMITAGE_Y + 2.4, -2.0),
    preferredMode: 'walk',
  },
  treasure: {
    id: 'treasure',
    label: 'Treasure Hall',
    position: new THREE.Vector3(46.0, TREASURE_Y + 1.9, -22.0),
    lookAt: new THREE.Vector3(58.0, TREASURE_Y + 2.8, -22.0),
    preferredMode: 'walk',
  },
  pagoda: {
    id: 'pagoda',
    label: 'Summit Pagoda',
    position: new THREE.Vector3(2.8, SUMMIT_Y + 2.1, -48.2),
    lookAt: new THREE.Vector3(-9.5, SUMMIT_Y + 5.8, -56.5),
    preferredMode: 'walk',
  },
  honden: {
    id: 'honden',
    label: 'Cloud Honden',
    position: new THREE.Vector3(0.0, PEAK_Y + 1.95, -94.5),
    lookAt: new THREE.Vector3(0.0, PEAK_Y + 3.8, -108.5),
    preferredMode: 'walk',
  },
  overlook: {
    id: 'overlook',
    label: 'Grand Overlook',
    position: new THREE.Vector3(38.0, 38.0, 26.0),
    lookAt: new THREE.Vector3(-4.0, 14.0, -32.0),
    preferredMode: 'fly',
  },
};

export interface PlayerControllerCallbacks {
  onModeChange?: (mode: CameraMode) => void;
  onPointerLockChange?: (locked: boolean) => void;
  onFootstep?: (surface: SurfaceType) => void;
  onFirstInteraction?: () => void;
}

export class PlayerController {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly domElement: HTMLElement;
  private readonly circleColliders: CircleCollider[];
  private readonly boxColliders: BoxCollider[];
  private readonly callbacks: PlayerControllerCallbacks;

  private mode: CameraMode = 'walk';
  private yaw = 0;
  private pitch = 0;
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');

  private readonly keys = new Set<string>();
  private isPointerLocked = false;
  private isDragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private activeTouchId: number | null = null;
  private lastTouchX = 0;
  private lastTouchY = 0;
  private touchYawVel = 0;
  private touchPitchVel = 0;
  private virtualForward = 0;
  private virtualRight = 0;
  private virtualUp = 0;
  private virtualSprint = false;

  private readonly velocity = new THREE.Vector3();
  private readonly eyeHeight = 1.72;
  private readonly playerRadius = 0.45;
  private currentFootY = 0;
  private bobTimer = 0;
  private lastBobSign = 1;

  // Smooth viewpoint transition
  private transitionActive = false;
  private transitionT = 0;
  private readonly startPos = new THREE.Vector3();
  private readonly endPos = new THREE.Vector3();
  private startYaw = 0;
  private startPitch = 0;
  private endYaw = 0;
  private endPitch = 0;

  constructor(
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    circleColliders: CircleCollider[],
    boxColliders: BoxCollider[],
    callbacks: PlayerControllerCallbacks = {}
  ) {
    this.camera = camera;
    this.domElement = domElement;
    this.circleColliders = circleColliders;
    this.boxColliders = boxColliders;
    this.callbacks = callbacks;

    this.snapToViewpoint('entrance');
    this.bindEvents();
  }

  getMode(): CameraMode {
    return this.mode;
  }

  setMode(mode: CameraMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    if (mode === 'walk') {
      const groundY = getWalkHeight(this.camera.position.x, this.camera.position.z);
      this.currentFootY = groundY;
      this.camera.position.y = groundY + this.eyeHeight;
    }
    this.callbacks.onModeChange?.(mode);
  }

  toggleMode(): void {
    this.setMode(this.mode === 'walk' ? 'fly' : 'walk');
  }

  snapToViewpoint(id: ViewpointId): void {
    const vp = VIEWPOINTS[id];
    this.transitionActive = false;
    if (vp.preferredMode) {
      this.mode = vp.preferredMode;
      this.callbacks.onModeChange?.(this.mode);
    }
    this.camera.position.copy(vp.position);
    this.currentFootY = vp.position.y - this.eyeHeight;
    const { yaw, pitch } = this.computeYawPitch(vp.position, vp.lookAt);
    this.yaw = yaw;
    this.pitch = pitch;
    this.applyRotation();
  }

  snapCamera(pos: THREE.Vector3, lookAt: THREE.Vector3): void {
    this.transitionActive = false;
    this.mode = 'fly';
    this.camera.position.copy(pos);
    this.currentFootY = pos.y - this.eyeHeight;
    const { yaw, pitch } = this.computeYawPitch(pos, lookAt);
    this.yaw = yaw;
    this.pitch = pitch;
    this.applyRotation();
  }

  glideToViewpoint(id: ViewpointId): void {
    const vp = VIEWPOINTS[id];
    if (vp.preferredMode) {
      this.mode = vp.preferredMode;
      this.callbacks.onModeChange?.(this.mode);
    }
    this.startPos.copy(this.camera.position);
    this.endPos.copy(vp.position);
    this.startYaw = this.yaw;
    this.startPitch = this.pitch;

    const { yaw, pitch } = this.computeYawPitch(vp.position, vp.lookAt);
    // Shortest angular delta for yaw
    let deltaYaw = ((yaw - this.startYaw + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2;
    this.endYaw = this.startYaw + deltaYaw;
    this.endPitch = pitch;

    this.transitionT = 0;
    this.transitionActive = true;
  }

  private computeYawPitch(from: THREE.Vector3, to: THREE.Vector3): { yaw: number; pitch: number } {
    const dir = new THREE.Vector3().subVectors(to, from).normalize();
    const yaw = Math.atan2(-dir.x, -dir.z);
    const pitch = Math.asin(clamp(dir.y, -0.98, 0.98));
    return { yaw, pitch };
  }

  private applyRotation(): void {
    this.euler.set(this.pitch, this.yaw, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(this.euler);
  }

  setVirtualMove(forward: number, right: number, sprint = false): void {
    this.virtualForward = forward;
    this.virtualRight = right;
    this.virtualSprint = sprint;
    if (Math.abs(forward) > 0.01 || Math.abs(right) > 0.01) {
      this.transitionActive = false;
    }
  }

  setVirtualUp(up: number): void {
    this.virtualUp = up;
    if (up !== 0) {
      this.transitionActive = false;
    }
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    this.domElement.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
    this.domElement.addEventListener('touchstart', this.onTouchStart, { passive: false });
    window.addEventListener('touchmove', this.onTouchMove, { passive: false });
    window.addEventListener('touchend', this.onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', this.onTouchEnd, { passive: true });
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    this.domElement.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    this.domElement.removeEventListener('touchstart', this.onTouchStart);
    window.removeEventListener('touchmove', this.onTouchMove);
    window.removeEventListener('touchend', this.onTouchEnd);
    window.removeEventListener('touchcancel', this.onTouchEnd);
  }

  private onTouchStart = (e: TouchEvent) => {
    if (this.activeTouchId !== null) return;
    const t = e.changedTouches[0];
    if (!t) return;
    e.preventDefault();
    this.activeTouchId = t.identifier;
    this.lastTouchX = t.clientX;
    this.lastTouchY = t.clientY;
    this.touchYawVel = 0;
    this.touchPitchVel = 0;
    this.transitionActive = false;
    this.callbacks.onFirstInteraction?.();

    // Attempt native landscape lock on browsers that support it (e.g. Android Chrome)
    const orient = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    orient?.lock?.('landscape').catch(() => {});
  };

  private onTouchMove = (e: TouchEvent) => {
    if (this.activeTouchId === null) return;
    const isPortraitRotated = window.innerHeight > window.innerWidth && window.innerWidth <= 900;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === this.activeTouchId) {
        e.preventDefault();
        const rawDx = t.clientX - this.lastTouchX;
        const rawDy = t.clientY - this.lastTouchY;
        this.lastTouchX = t.clientX;
        this.lastTouchY = t.clientY;

        // Remap drag axes when #app is rotated 90deg CW for portrait-to-landscape mode
        const dx = isPortraitRotated ? rawDy : rawDx;
        const dy = isPortraitRotated ? -rawDx : rawDy;

        const dYaw = -dx * 0.0048;
        const dPitch = -dy * 0.0044;
        this.yaw += dYaw;
        this.pitch = clamp(this.pitch + dPitch, -1.35, 1.35);
        this.touchYawVel = dYaw * 18;
        this.touchPitchVel = dPitch * 18;
        this.applyRotation();
        break;
      }
    }
  };

  private onTouchEnd = (e: TouchEvent) => {
    if (this.activeTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === this.activeTouchId) {
        this.activeTouchId = null;
        break;
      }
    }
  };

  private onKeyDown = (e: KeyboardEvent) => {
    this.keys.add(e.code);
    if (
      e.code === 'KeyW' ||
      e.code === 'KeyA' ||
      e.code === 'KeyS' ||
      e.code === 'KeyD' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown'
    ) {
      this.transitionActive = false;
      this.callbacks.onFirstInteraction?.();
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onPointerLockChange = () => {
    this.isPointerLocked = document.pointerLockElement === this.domElement;
    this.callbacks.onPointerLockChange?.(this.isPointerLocked);
  };

  private onMouseDown = (e: MouseEvent) => {
    if (e.button !== 0) return;
    this.callbacks.onFirstInteraction?.();
    this.transitionActive = false;
    this.isDragging = true;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
  };

  private onMouseMove = (e: MouseEvent) => {
    if (this.isPointerLocked) {
      this.transitionActive = false;
      this.yaw -= e.movementX * 0.0021;
      this.pitch = clamp(this.pitch - e.movementY * 0.0021, -1.35, 1.35);
      this.applyRotation();
    } else if (this.isDragging) {
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.yaw -= dx * 0.0042;
      this.pitch = clamp(this.pitch - dy * 0.0042, -1.35, 1.35);
      this.applyRotation();
    }
  };

  private onMouseUp = () => {
    this.isDragging = false;
  };

  requestPointerLock(): void {
    this.callbacks.onFirstInteraction?.();
    if (this.domElement.requestPointerLock) {
      try {
        this.domElement.requestPointerLock();
      } catch {
        // Fallback drag look remains active
      }
    }
  }

  update(dt: number): void {
    const clampedDt = clamp(dt, 0, 0.05);

    // Smooth camera viewpoint glide
    if (this.transitionActive) {
      this.transitionT = Math.min(1, this.transitionT + clampedDt * 1.15);
      const s = this.transitionT * this.transitionT * (3 - 2 * this.transitionT);
      this.camera.position.lerpVectors(this.startPos, this.endPos, s);
      this.yaw = this.startYaw + (this.endYaw - this.startYaw) * s;
      this.pitch = this.startPitch + (this.endPitch - this.startPitch) * s;
      this.currentFootY = this.camera.position.y - this.eyeHeight;
      this.applyRotation();
      if (this.transitionT >= 1) {
        this.transitionActive = false;
      }
      return;
    }

    // Smooth residual camera inertia when releasing touch look
    if (
      this.activeTouchId === null &&
      (Math.abs(this.touchYawVel) > 0.001 || Math.abs(this.touchPitchVel) > 0.001)
    ) {
      this.yaw += this.touchYawVel * clampedDt;
      this.pitch = clamp(this.pitch + this.touchPitchVel * clampedDt, -1.35, 1.35);
      const decay = Math.exp(-11 * clampedDt);
      this.touchYawVel *= decay;
      this.touchPitchVel *= decay;
      this.applyRotation();
    }

    const forwardInput = clamp(
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
        (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0) +
        this.virtualForward,
      -1,
      1
    );
    const rightInput = clamp(
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
        (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) +
        this.virtualRight,
      -1,
      1
    );
    const upInput = clamp(
      (this.keys.has('Space') || this.keys.has('KeyE') ? 1 : 0) -
        (this.keys.has('ControlLeft') || this.keys.has('KeyQ') ? 1 : 0) +
        this.virtualUp,
      -1,
      1
    );

    const isSprinting =
      this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.virtualSprint;

    if (this.mode === 'fly') {
      const flySpeed = isSprinting ? 18.0 : 9.0;
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);

      const move = new THREE.Vector3();
      move.addScaledVector(forward, forwardInput);
      move.addScaledVector(right, rightInput);
      move.y += upInput;
      const mag = Math.min(1, move.length());
      if (mag > 0.001) {
        move.normalize().multiplyScalar(flySpeed * mag);
      }

      this.velocity.lerp(move, 1 - Math.exp(-8 * clampedDt));
      this.camera.position.addScaledVector(this.velocity, clampedDt);

      // Soft world boundary in Free-Fly
      this.camera.position.x = clamp(this.camera.position.x, -155, 155);
      this.camera.position.z = clamp(this.camera.position.z, -160, 145);
      const minY = Math.max(getWalkHeight(this.camera.position.x, this.camera.position.z), WATER_LEVEL) + 0.6;
      this.camera.position.y = clamp(this.camera.position.y, minY, 82);
      return;
    }

    // First-Person Walk Mode (proportional analog speed)
    const walkSpeed = isSprinting ? 7.8 : 4.5;
    const forwardXZ = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const rightXZ = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    const wishDir = new THREE.Vector3();
    wishDir.addScaledVector(forwardXZ, forwardInput);
    wishDir.addScaledVector(rightXZ, rightInput);
    const wishMag = Math.min(1, wishDir.length());
    if (wishMag > 0.001) {
      wishDir.normalize().multiplyScalar(walkSpeed * wishMag);
    }

    this.velocity.lerp(wishDir, 1 - Math.exp(-10 * clampedDt));

    let nextX = this.camera.position.x + this.velocity.x * clampedDt;
    let nextZ = this.camera.position.z + this.velocity.z * clampedDt;

    // Full 440m open sanctuary playable bounds (Village, Hot Springs, Hermitage, Treasure Hall, Bell Tower, Cloud Honden)
    nextX = clamp(nextX, -115, 115);
    nextZ = clamp(nextZ, -132, 118);

    // Prevent wading into deep koi pond unless safely on the arched bridge
    const onBridge =
      nextZ >= BRIDGE_Z_NORTH - 0.6 &&
      nextZ <= BRIDGE_Z_SOUTH + 0.6 &&
      Math.abs(nextX) <= BRIDGE_HALF_WIDTH - 0.1;

    if (!onBridge && getPondMask(nextX, nextZ) > 0.12) {
      // Slide back to previous safe horizontal position
      if (getPondMask(this.camera.position.x, nextZ) <= 0.12) {
        nextX = this.camera.position.x;
      } else if (getPondMask(nextX, this.camera.position.z) <= 0.12) {
        nextZ = this.camera.position.z;
      } else {
        nextX = this.camera.position.x;
        nextZ = this.camera.position.z;
      }
    }

    // Resolve circle colliders (trees, torii pillars, stone lanterns)
    for (const c of this.circleColliders) {
      const dx = nextX - c.x;
      const dz = nextZ - c.z;
      const minD = c.radius + this.playerRadius;
      const distSq = dx * dx + dz * dz;
      if (distSq < minD * minD && distSq > 1e-6) {
        const dist = Math.sqrt(distSq);
        const push = minD - dist;
        nextX += (dx / dist) * push;
        nextZ += (dz / dist) * push;
      }
    }

    // Resolve box colliders (shrine walls, bridge railings, closed sliding doors)
    for (const b of this.boxColliders) {
      if (b.active === false) continue;
      const closestX = clamp(nextX, b.minX, b.maxX);
      const closestZ = clamp(nextZ, b.minZ, b.maxZ);
      const dx = nextX - closestX;
      const dz = nextZ - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < this.playerRadius * this.playerRadius) {
        const dist = Math.sqrt(distSq);
        if (dist > 1e-5) {
          const push = this.playerRadius - dist;
          nextX += (dx / dist) * push;
          nextZ += (dz / dist) * push;
        } else {
          nextZ = b.maxZ + this.playerRadius;
        }
      }
    }

    const targetFootY = getWalkHeight(nextX, nextZ);
    this.currentFootY += (targetFootY - this.currentFootY) * (1 - Math.exp(-14 * clampedDt));

    // Subtle natural head-bob synced to horizontal movement & footstep audio
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    let bobOffset = 0;
    if (horizSpeed > 0.35) {
      const freq = isSprinting ? 11.5 : 8.2;
      this.bobTimer += clampedDt * freq;
      const s = Math.sin(this.bobTimer);
      bobOffset = s * (isSprinting ? 0.065 : 0.042);

      // Trigger soft footstep at the bottom of each stride
      const cosSign = Math.cos(this.bobTimer) >= 0 ? 1 : -1;
      if (cosSign !== this.lastBobSign && s < -0.5) {
        this.callbacks.onFootstep?.(getSurfaceType(nextX, nextZ));
      }
      this.lastBobSign = cosSign;
    } else {
      this.bobTimer = 0;
    }

    this.camera.position.set(nextX, this.currentFootY + this.eyeHeight + bobOffset, nextZ);
  }
}
