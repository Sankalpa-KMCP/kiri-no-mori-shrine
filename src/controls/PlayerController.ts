import type * as pc from 'playcanvas';
import { CameraMode, SurfaceType, Vec3Like, Viewpoint, ViewpointId } from '../types';
import { SpatialHashGrid } from '../world/SpatialHash';
import {
  COURTYARD_Y,
  getSurfaceType,
  getTerrainHeight,
  getWalkHeight,
  getWaterSurfaceAt,
} from '../world/TerrainMath';
import { clamp } from '../utils/Noise';

export const VIEWPOINTS: Record<ViewpointId, Viewpoint> = {
  entrance: {
    id: 'entrance',
    label: 'Entrance Torii',
    position: { x: 0.0, y: getWalkHeight(0, 45.2) + 1.85, z: 45.2 },
    lookAt: { x: 0.0, y: 4.2, z: 20.0 },
    preferredMode: 'walk',
  },
  bridge: {
    id: 'bridge',
    label: 'Koi Bridge',
    position: { x: 8.4, y: getTerrainHeight(8.4, 27.4) + 2.15, z: 27.4 },
    lookAt: { x: -0.2, y: 1.85, z: 21.2 },
    preferredMode: 'walk',
  },
  steps: {
    id: 'steps',
    label: 'Shrine Steps',
    position: { x: 0.25, y: getWalkHeight(0.25, 13.8) + 1.82, z: 13.8 },
    lookAt: { x: 0.6, y: 5.2, z: -3.5 },
    preferredMode: 'walk',
  },
  courtyard: {
    id: 'courtyard',
    label: 'Haiden Courtyard',
    position: { x: -2.4, y: COURTYARD_Y + 1.85, z: -18.6 },
    lookAt: { x: 0.0, y: COURTYARD_Y + 3.2, z: -31.8 },
    preferredMode: 'walk',
  },
  overlook: {
    id: 'overlook',
    label: 'Grand Overlook',
    position: { x: 38.0, y: 38.0, z: 26.0 },
    lookAt: { x: -4.0, y: 14.0, z: -32.0 },
    preferredMode: 'fly',
  },
};

export interface PlayerControllerCallbacks {
  onModeChange?: (mode: CameraMode) => void;
  onPointerLockChange?: (locked: boolean) => void;
  onFootstep?: (surface: SurfaceType) => void;
}

/**
 * PlayCanvas First-Person Walk & Free-Fly controller with SpatialHashGrid collision,
 * smooth viewpoint glides, pointer lock + mouse drag + multi-touch look, and footsteps.
 */
export class PlayerController {
  private mode: CameraMode = 'walk';
  private perspective: 'first' | 'third' = 'first';
  private inVehicle = false;
  private yaw = 0;
  private pitch = 0;
  private readonly keys = new Set<string>();
  private isPointerLocked = false;
  private isDragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private activeTouchId: number | null = null;
  private lastTouchX = 0;
  private lastTouchY = 0;
  private virtualForward = 0;
  private virtualRight = 0;
  private virtualUp = 0;
  private virtualSprint = false;

  private readonly pos: Vec3Like = { x: 0, y: 3, z: 45 };
  private readonly vel: Vec3Like = { x: 0, y: 0, z: 0 };
  private originX = 0;
  private originZ = 0;
  private worldHalfBounds = 3992;
  private readonly eyeHeight = 1.72;
  private readonly playerRadius = 0.45;
  private readonly gravity = 22.0;
  private readonly jumpSpeed = 7.6;
  private currentFootY = 0;
  private grounded = true;
  private swimming = false;
  private underwater = false;
  private climbing = false;
  private activeWaterY: number | null = null;
  private jumpQueued = false;
  private bobTimer = 0;
  private lastBobSign = 1;

  // Smooth viewpoint glide
  private transitionActive = false;
  private transitionT = 0;
  private startPos: Vec3Like = { x: 0, y: 0, z: 0 };
  private endPos: Vec3Like = { x: 0, y: 0, z: 0 };
  private startYaw = 0;
  private startPitch = 0;
  private endYaw = 0;
  private endPitch = 0;

  constructor(
    private readonly cameraEntity: pc.Entity,
    private readonly domElement: HTMLElement,
    private readonly spatialHash: SpatialHashGrid,
    private readonly callbacks: PlayerControllerCallbacks = {}
  ) {
    this.snapToViewpoint('entrance');
    this.bindEvents();
  }

  getPosition(): Vec3Like {
    return this.pos;
  }

  getVelocity(): Vec3Like {
    return this.vel;
  }

  getLocalPosition(): Vec3Like {
    return { x: this.pos.x - this.originX, y: this.pos.y, z: this.pos.z - this.originZ };
  }

  setOriginOffset(ox: number, oz: number): void {
    if (this.originX === ox && this.originZ === oz) return;
    this.originX = ox;
    this.originZ = oz;
    this.applyTransform();
  }

  setWorldHalfBounds(halfMeters: number): void {
    this.worldHalfBounds = Math.max(64, halfMeters - 8);
  }

  teleportWorld(wx: number, wz: number, wy?: number): void {
    this.transitionActive = false;
    const lim = this.worldHalfBounds;
    this.pos.x = clamp(wx, -lim, lim);
    this.pos.z = clamp(wz, -lim, lim);
    const groundY = getWalkHeight(this.pos.x, this.pos.z);
    const waterY = getWaterSurfaceAt(this.pos.x, this.pos.z);
    const surfaceY = waterY !== null && groundY < waterY - 0.85 ? waterY - 1.15 : groundY;
    this.currentFootY = wy !== undefined ? Math.max(groundY, wy - this.eyeHeight) : surfaceY;
    this.pos.y = wy !== undefined ? Math.max(groundY + 0.6, wy) : this.currentFootY + this.eyeHeight;
    this.vel.x = 0;
    this.vel.y = 0;
    this.vel.z = 0;
    this.activeWaterY = waterY;
    this.swimming = waterY !== null && this.currentFootY < waterY - 0.85;
    this.underwater = waterY !== null && this.pos.y < waterY - 0.05;
    this.grounded = !this.swimming && this.currentFootY <= groundY + 0.08;
    this.applyTransform();
  }

  getYaw(): number {
    return this.yaw;
  }

  getMode(): CameraMode {
    return this.mode;
  }

  getCameraPerspective(): 'first' | 'third' {
    return this.perspective;
  }

  setCameraPerspective(p: 'first' | 'third'): void {
    this.perspective = p;
    this.applyTransform();
  }

  toggleCameraPerspective(): 'first' | 'third' {
    this.setCameraPerspective(this.perspective === 'first' ? 'third' : 'first');
    return this.perspective;
  }

  setInVehicle(inVehicle: boolean): void {
    this.inVehicle = inVehicle;
  }

  isGrounded(): boolean {
    return this.grounded;
  }

  isSwimming(): boolean {
    return this.swimming;
  }

  isUnderwater(): boolean {
    return this.underwater;
  }

  isClimbing(): boolean {
    return this.climbing;
  }

  getWorldHalfBounds(): number {
    return this.worldHalfBounds;
  }

  getMoveInputs(): { fwd: number; right: number; sprint: boolean } {
    const fwd = clamp(
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
        (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0) +
        this.virtualForward,
      -1,
      1
    );
    const right = clamp(
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
        (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) +
        this.virtualRight,
      -1,
      1
    );
    const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.virtualSprint;
    return { fwd, right, sprint };
  }

  /** Syncs camera position to an active vehicle (horse, boat, ferry, ropeway) while keeping free look */
  setVehiclePose(pos: Vec3Like): void {
    this.pos.x = pos.x;
    this.pos.y = pos.y;
    this.pos.z = pos.z;
    this.currentFootY = pos.y - this.eyeHeight;
    this.grounded = true;
    this.swimming = false;
    this.climbing = false;
    this.underwater = false;
    this.applyTransform();
  }

  getActiveWaterY(): number | null {
    return this.activeWaterY;
  }

  jump(): boolean {
    if (this.mode !== 'walk') return false;
    if (this.grounded || (this.swimming && !this.underwater)) {
      this.vel.y = this.swimming ? 5.2 : this.jumpSpeed;
      this.grounded = false;
      this.jumpQueued = false;
      return true;
    }
    return false;
  }

  setMode(mode: CameraMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    if (mode === 'walk') {
      this.currentFootY = getWalkHeight(this.pos.x, this.pos.z);
      this.pos.y = this.currentFootY + this.eyeHeight;
      this.vel.y = 0;
      this.grounded = true;
      this.swimming = false;
      this.underwater = false;
      this.applyTransform();
    }
    this.callbacks.onModeChange?.(mode);
  }

  toggleMode(): void {
    this.setMode(this.mode === 'walk' ? 'fly' : 'walk');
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
    if (up !== 0) this.transitionActive = false;
  }

  snapToViewpoint(id: ViewpointId): void {
    const vp = VIEWPOINTS[id];
    this.transitionActive = false;
    if (vp.preferredMode) {
      this.mode = vp.preferredMode;
      this.callbacks.onModeChange?.(this.mode);
    }
    this.snapCamera(vp.position, vp.lookAt, vp.preferredMode ?? 'walk');
  }

  snapCamera(from: Vec3Like, lookAt: Vec3Like, mode: CameraMode = 'fly'): void {
    this.transitionActive = false;
    this.mode = mode;
    this.pos.x = from.x;
    this.pos.y = from.y;
    this.pos.z = from.z;
    this.currentFootY = from.y - this.eyeHeight;
    const { yaw, pitch } = this.computeYawPitch(from, lookAt);
    this.yaw = yaw;
    this.pitch = pitch;
    this.applyTransform();
  }

  glideToViewpoint(id: ViewpointId): void {
    const vp = VIEWPOINTS[id];
    if (vp.preferredMode) {
      this.mode = vp.preferredMode;
      this.callbacks.onModeChange?.(this.mode);
    }
    this.startPos = { ...this.pos };
    this.endPos = { ...vp.position };
    this.startYaw = this.yaw;
    this.startPitch = this.pitch;
    const { yaw, pitch } = this.computeYawPitch(vp.position, vp.lookAt);
    let deltaYaw = ((yaw - this.startYaw + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2;
    this.endYaw = this.startYaw + deltaYaw;
    this.endPitch = pitch;
    this.transitionT = 0;
    this.transitionActive = true;
  }

  requestPointerLock(): void {
    try {
      this.domElement.requestPointerLock?.();
    } catch {
      // Fallback drag look remains active
    }
  }

  private computeYawPitch(from: Vec3Like, to: Vec3Like): { yaw: number; pitch: number } {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const len = Math.max(1e-5, Math.hypot(dx, dy, dz));
    return {
      yaw: Math.atan2(-dx / len, -dz / len),
      pitch: Math.asin(clamp(dy / len, -0.98, 0.98)),
    };
  }

  private applyTransform(): void {
    let camX = this.pos.x;
    let camY = this.pos.y;
    let camZ = this.pos.z;

    if (this.perspective === 'third' && this.mode === 'walk') {
      const dist = this.inVehicle ? 6.4 : 4.4;
      const lift = this.inVehicle ? 1.85 : 1.25;
      // Pull camera smoothly behind player/vehicle along view vector
      camX = this.pos.x + Math.sin(this.yaw) * Math.cos(this.pitch) * dist;
      camZ = this.pos.z + Math.cos(this.yaw) * Math.cos(this.pitch) * dist;
      const desiredY = this.pos.y + lift - Math.sin(this.pitch) * dist * 0.55;
      const minGround = getWalkHeight(camX, camZ) + 0.65;
      camY = Math.max(minGround, desiredY);
    }

    this.cameraEntity.setPosition(camX - this.originX, camY, camZ - this.originZ);
    this.cameraEntity.setEulerAngles((this.pitch * 180) / Math.PI, (this.yaw * 180) / Math.PI, 0);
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

  private onKeyDown = (e: KeyboardEvent) => {
    this.keys.add(e.code);
    if (e.code === 'KeyW' || e.code === 'KeyA' || e.code === 'KeyS' || e.code === 'KeyD') {
      this.transitionActive = false;
    }
  };
  private onKeyUp = (e: KeyboardEvent) => this.keys.delete(e.code);
  private onPointerLockChange = () => {
    this.isPointerLocked = document.pointerLockElement === this.domElement;
    this.callbacks.onPointerLockChange?.(this.isPointerLocked);
  };
  private onMouseDown = (e: MouseEvent) => {
    if (e.button !== 0) return;
    this.transitionActive = false;
    this.isDragging = true;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
  };
  private onMouseMove = (e: MouseEvent) => {
    if (this.isPointerLocked) {
      this.yaw -= e.movementX * 0.0021;
      this.pitch = clamp(this.pitch - e.movementY * 0.0021, -1.35, 1.35);
      this.applyTransform();
    } else if (this.isDragging) {
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.yaw -= dx * 0.0042;
      this.pitch = clamp(this.pitch - dy * 0.0042, -1.35, 1.35);
      this.applyTransform();
    }
  };
  private onMouseUp = () => (this.isDragging = false);
  private onTouchStart = (e: TouchEvent) => {
    if (this.activeTouchId !== null) return;
    const t = e.changedTouches[0];
    if (!t) return;
    e.preventDefault();
    this.activeTouchId = t.identifier;
    this.lastTouchX = t.clientX;
    this.lastTouchY = t.clientY;
    this.transitionActive = false;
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
        const dx = isPortraitRotated ? rawDy : rawDx;
        const dy = isPortraitRotated ? -rawDx : rawDy;
        this.yaw -= dx * 0.0048;
        this.pitch = clamp(this.pitch - dy * 0.0044, -1.35, 1.35);
        this.applyTransform();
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

  update(dt: number): void {
    const cDt = clamp(dt, 0, 0.05);

    if (this.transitionActive) {
      this.transitionT = Math.min(1, this.transitionT + cDt * 1.15);
      const s = this.transitionT * this.transitionT * (3 - 2 * this.transitionT);
      this.pos.x = this.startPos.x + (this.endPos.x - this.startPos.x) * s;
      this.pos.y = this.startPos.y + (this.endPos.y - this.startPos.y) * s;
      this.pos.z = this.startPos.z + (this.endPos.z - this.startPos.z) * s;
      this.yaw = this.startYaw + (this.endYaw - this.startYaw) * s;
      this.pitch = this.startPitch + (this.endPitch - this.startPitch) * s;
      this.currentFootY = this.pos.y - this.eyeHeight;
      this.applyTransform();
      if (this.transitionT >= 1) this.transitionActive = false;
      return;
    }

    const fwdIn = clamp(
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
        (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0) +
        this.virtualForward,
      -1,
      1
    );
    const rightIn = clamp(
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
        (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) +
        this.virtualRight,
      -1,
      1
    );
    const upIn = clamp(
      (this.keys.has('Space') ? 1 : 0) -
        (this.keys.has('ControlLeft') || this.keys.has('KeyQ') ? 1 : 0) +
        this.virtualUp,
      -1,
      1
    );
    const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.virtualSprint;

    if (this.mode === 'fly') {
      this.grounded = false;
      this.swimming = false;
      const spd = sprint ? 32.0 : 12.0;
      const fx = -Math.sin(this.yaw) * Math.cos(this.pitch);
      const fy = Math.sin(this.pitch);
      const fz = -Math.cos(this.yaw) * Math.cos(this.pitch);
      const rx = Math.cos(this.yaw);
      const rz = -Math.sin(this.yaw);
      const mx = fx * fwdIn + rx * rightIn;
      const my = fy * fwdIn + upIn;
      const mz = fz * fwdIn + rz * rightIn;
      const k = 1 - Math.exp(-8 * cDt);
      this.vel.x += (mx * spd - this.vel.x) * k;
      this.vel.y += (my * spd - this.vel.y) * k;
      this.vel.z += (mz * spd - this.vel.z) * k;

      this.pos.x = clamp(this.pos.x + this.vel.x * cDt, -this.worldHalfBounds, this.worldHalfBounds);
      this.pos.z = clamp(this.pos.z + this.vel.z * cDt, -this.worldHalfBounds, this.worldHalfBounds);
      const minY = getWalkHeight(this.pos.x, this.pos.z) + 0.45;
      this.pos.y = clamp(this.pos.y + this.vel.y * cDt, minY, 140);
      const waterY = getWaterSurfaceAt(this.pos.x, this.pos.z);
      this.activeWaterY = waterY;
      this.underwater = waterY !== null && this.pos.y < waterY - 0.05;
      this.applyTransform();
      return;
    }

    // Walk / Jump / Swim / Dive physics
    const groundY = getWalkHeight(this.pos.x, this.pos.z);
    const curWaterY = getWaterSurfaceAt(this.pos.x, this.pos.z);
    this.activeWaterY = curWaterY;
    // Enter swimming when deep enough in water (and not standing on a bridge/pier above water)
    const inDeepWater = curWaterY !== null && groundY < curWaterY - 0.85 && this.currentFootY < curWaterY - 0.8;
    this.swimming = inDeepWater;

    const moveSpd = this.swimming ? (sprint ? 5.6 : 3.6) : (sprint ? 7.8 : 4.5);
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    let wx = fx * fwdIn + rx * rightIn;
    let wz = fz * fwdIn + rz * rightIn;
    const mag = Math.hypot(wx, wz);
    if (mag > 0.001) {
      const s = (moveSpd * Math.min(1, mag)) / mag;
      wx *= s;
      wz *= s;
    }

    const k = 1 - Math.exp(-(this.swimming ? 6 : 10) * cDt);
    this.vel.x += (wx - this.vel.x) * k;
    this.vel.z += (wz - this.vel.z) * k;

    let nx = clamp(this.pos.x + this.vel.x * cDt, -this.worldHalfBounds, this.worldHalfBounds);
    let nz = clamp(this.pos.z + this.vel.z * cDt, -this.worldHalfBounds, this.worldHalfBounds);

    const resolved = this.spatialHash.resolveHorizontal(nx, nz, this.playerRadius);
    nx = resolved.x;
    nz = resolved.z;

    const targetFootY = getWalkHeight(nx, nz);
    const nextWaterY = getWaterSurfaceAt(nx, nz);
    this.activeWaterY = nextWaterY;

    // Detect steep cliff climbing when pressing forward into steep terrain (> 0.65 slope)
    const stepDist = Math.hypot(nx - this.pos.x, nz - this.pos.z);
    const rise = targetFootY - this.currentFootY;
    this.climbing = !this.swimming && fwdIn > 0.2 && stepDist > 0.005 && rise / stepDist > 0.65;

    let bobOffset = 0;

    if (this.climbing) {
      // Smooth cliff-climbing ascent along steep mountain faces
      this.currentFootY += Math.min(rise, 3.8 * cDt);
      this.vel.y = 0;
      this.grounded = true;
    } else if (this.swimming && nextWaterY !== null) {
      // Swimming & Diving vertical physics (Space = swim up / surface, Ctrl/Q = dive)
      const surfaceFootY = nextWaterY - 1.18;
      const targetVy = upIn !== 0 ? upIn * 4.2 : (surfaceFootY - this.currentFootY) * 2.2;
      this.vel.y += (targetVy - this.vel.y) * (1 - Math.exp(-5.5 * cDt));
      this.currentFootY += this.vel.y * cDt;
      // Keep above riverbed / seafloor and allow surfacing gently
      const minBedY = targetFootY + 0.1;
      if (this.currentFootY < minBedY) {
        this.currentFootY = minBedY;
        if (this.vel.y < 0) this.vel.y = 0;
      }
      if (this.currentFootY > nextWaterY - 0.65 && upIn <= 0) {
        this.currentFootY = nextWaterY - 0.65;
        if (this.vel.y > 0) this.vel.y = 0;
      }
      this.grounded = false;
    } else {
      // Grounded / Jumping / Gravity vertical physics
      if ((upIn > 0.5 || this.jumpQueued) && this.grounded) {
        this.vel.y = this.jumpSpeed;
        this.grounded = false;
        this.jumpQueued = false;
      }
      if (!this.grounded || this.currentFootY > targetFootY + 0.45) {
        this.vel.y -= this.gravity * cDt;
        this.currentFootY += this.vel.y * cDt;
        if (this.currentFootY <= targetFootY) {
          this.currentFootY = targetFootY;
          this.vel.y = 0;
          this.grounded = true;
        } else {
          this.grounded = false;
        }
      } else {
        // Smooth reliable ground following across stairs, bridges, and ramps
        this.currentFootY += (targetFootY - this.currentFootY) * (1 - Math.exp(-18 * cDt));
        if (Math.abs(targetFootY - this.currentFootY) < 0.04) {
          this.currentFootY = targetFootY;
        }
        this.vel.y = 0;
        this.grounded = true;
      }

      const horizSpeed = Math.hypot(this.vel.x, this.vel.z);
      if (this.grounded && horizSpeed > 0.35) {
        this.bobTimer += cDt * (sprint ? 11.5 : 8.2);
        const s = Math.sin(this.bobTimer);
        bobOffset = s * (sprint ? 0.065 : 0.042);
        const cosSign = Math.cos(this.bobTimer) >= 0 ? 1 : -1;
        if (cosSign !== this.lastBobSign && s < -0.5) {
          this.callbacks.onFootstep?.(getSurfaceType(nx, nz));
        }
        this.lastBobSign = cosSign;
      } else {
        this.bobTimer = 0;
      }
    }

    this.pos.x = nx;
    this.pos.y = this.currentFootY + this.eyeHeight + bobOffset;
    this.pos.z = nz;
    this.underwater = nextWaterY !== null && this.pos.y < nextWaterY - 0.05;
    this.applyTransform();
  }
}
