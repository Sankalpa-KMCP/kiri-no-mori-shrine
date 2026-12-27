import * as THREE from 'three';
import { BoxCollider } from '../types';
import { registerWalkableZone } from './Terrain';

export interface SlidingDoor {
  id: string;
  label: string;
  worldPos: THREE.Vector3;
  leftLeaf: THREE.Object3D;
  rightLeaf: THREE.Object3D;
  leftClosedX: number;
  rightClosedX: number;
  slideDistance: number;
  collider: BoxCollider;
  isOpen: boolean;
  openAmount: number;
  manualOverride: boolean;
}

export class DoorManager {
  readonly doors: SlidingDoor[] = [];

  registerDoor(door: SlidingDoor): void {
    this.doors.push(door);
  }

  getNearestDoor(playerPos: THREE.Vector3, maxRange = 5.2): { door: SlidingDoor; dist: number } | null {
    let best: SlidingDoor | null = null;
    let bestDistSq = maxRange * maxRange;
    for (const d of this.doors) {
      const dx = playerPos.x - d.worldPos.x;
      const dy = (playerPos.y - 1.5) - d.worldPos.y;
      const dz = playerPos.z - d.worldPos.z;
      const distSq = dx * dx + dy * dy * 0.5 + dz * dz;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        best = d;
      }
    }
    return best ? { door: best, dist: Math.sqrt(bestDistSq) } : null;
  }

  toggleNearestDoor(playerPos: THREE.Vector3, onSlide?: () => void): SlidingDoor | null {
    const found = this.getNearestDoor(playerPos, 5.5);
    if (!found) return null;
    found.door.isOpen = !found.door.isOpen;
    found.door.manualOverride = true;
    onSlide?.();
    return found.door;
  }

  update(dt: number, playerPos: THREE.Vector3, onSlide?: () => void): void {
    const clampedDt = Math.min(dt, 0.05);

    for (const d of this.doors) {
      const dx = playerPos.x - d.worldPos.x;
      const dz = playerPos.z - d.worldPos.z;
      const dy = Math.abs((playerPos.y - 1.5) - d.worldPos.y);
      const horizDist = Math.hypot(dx, dz);

      // Reset manual override once player walks well away from the doorway
      if (horizDist > 6.5) {
        d.manualOverride = false;
      }

      // Effortless proximity auto-open when stepping right up to a closed door (and auto-close far away)
      if (!d.manualOverride) {
        if (!d.isOpen && horizDist < 2.85 && dy < 3.0) {
          d.isOpen = true;
          onSlide?.();
        } else if (d.isOpen && horizDist > 6.2) {
          d.isOpen = false;
        }
      }

      const target = d.isOpen ? 1 : 0;
      d.openAmount += (target - d.openAmount) * (1 - Math.exp(-7.5 * clampedDt));
      if (Math.abs(target - d.openAmount) < 0.004) {
        d.openAmount = target;
      }

      d.leftLeaf.position.x = d.leftClosedX - d.openAmount * d.slideDistance;
      d.rightLeaf.position.x = d.rightClosedX + d.openAmount * d.slideDistance;

      // Disable door collision as soon as leaves slide more than halfway open
      d.collider.active = d.openAmount < 0.55;
    }
  }
}

/**
 * Helper to transform a local-space AABB into a world-space BoxCollider
 * for axis-aligned building rotations (0, ±PI/2, PI).
 */
export function localBoxToWorldCollider(
  centerX: number,
  centerZ: number,
  rotY: number,
  lMinX: number,
  lMaxX: number,
  lMinZ: number,
  lMaxZ: number,
  active = true
): BoxCollider {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const corners = [
    [lMinX, lMinZ],
    [lMaxX, lMinZ],
    [lMinX, lMaxZ],
    [lMaxX, lMaxZ],
  ];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [lx, lz] of corners) {
    const wx = centerX + lx * cos + lz * sin;
    const wz = centerZ - lx * sin + lz * cos;
    if (wx < minX) minX = wx;
    if (wx > maxX) maxX = wx;
    if (wz < minZ) minZ = wz;
    if (wz > maxZ) maxZ = wz;
  }
  return { minX, maxX, minZ, maxZ, active };
}

export interface HollowRoomOptions {
  id: string;
  label: string;
  worldX: number;
  worldY: number;
  worldZ: number;
  rotY: number;
  width: number;
  depth: number;
  wallHeight: number;
  floorOffsetY: number;
  doorWidth: number;
  doorHeight: number;
  wallMat: THREE.Material;
  frameMat: THREE.Material;
  doorMat: THREE.Material;
  floorMat: THREE.Material;
  ceilingMat: THREE.Material;
  doorManager: DoorManager;
  boxColliders: BoxCollider[];
  /** Optional local Z offset of the room center relative to building group origin */
  localZOffset?: number;
  /** Optional entrance ramp length extending in front (+Z) of doorway */
  rampLength?: number;
}

/**
 * Builds a hollow, enterable Japanese room with:
 * - Solid floor & ceiling
 * - 4 perimeter walls with a crisp front doorway opening (+Z side)
 * - Sliding lattice/shoji double doors registered in DoorManager
 * - Exact wall & dynamic door BoxColliders + WalkableZone floor & ramp
 */
export function buildHollowEnterableRoom(opts: HollowRoomOptions): THREE.Group {
  const {
    id,
    label,
    worldX,
    worldY,
    worldZ,
    rotY,
    width,
    depth,
    wallHeight,
    floorOffsetY,
    doorWidth,
    doorHeight,
    wallMat,
    frameMat,
    doorMat,
    floorMat,
    ceilingMat,
    doorManager,
    boxColliders,
    localZOffset = 0,
    rampLength = 1.8,
  } = opts;

  const g = new THREE.Group();
  const halfW = width * 0.5;
  const halfD = depth * 0.5;
  const wallT = 0.24;
  const sideWallW = (width - doorWidth) * 0.5;
  const baseY = floorOffsetY;

  // Interior floor
  const floor = new THREE.Mesh(new THREE.BoxGeometry(width, 0.14, depth), floorMat);
  floor.position.set(0, baseY - 0.05, localZOffset);
  floor.receiveShadow = true;
  g.add(floor);

  // Interior ceiling
  const ceiling = new THREE.Mesh(new THREE.BoxGeometry(width, 0.14, depth), ceilingMat);
  ceiling.position.set(0, baseY + wallHeight, localZOffset);
  g.add(ceiling);

  // Back wall (-Z)
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(width, wallHeight, wallT), wallMat);
  backWall.position.set(0, baseY + wallHeight * 0.5, localZOffset - halfD + wallT * 0.5);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  g.add(backWall);

  // Left & Right side walls (-X, +X)
  for (const side of [-1, 1]) {
    const sWall = new THREE.Mesh(new THREE.BoxGeometry(wallT, wallHeight, depth), wallMat);
    sWall.position.set(side * (halfW - wallT * 0.5), baseY + wallHeight * 0.5, localZOffset);
    sWall.castShadow = true;
    sWall.receiveShadow = true;
    g.add(sWall);
  }

  // Front wall (+Z) split left & right around the doorway + upper transom lintel
  const frontZ = localZOffset + halfD - wallT * 0.5;
  if (sideWallW > 0.05) {
    for (const side of [-1, 1]) {
      const fWall = new THREE.Mesh(new THREE.BoxGeometry(sideWallW, wallHeight, wallT), wallMat);
      fWall.position.set(
        side * (doorWidth * 0.5 + sideWallW * 0.5),
        baseY + wallHeight * 0.5,
        frontZ
      );
      fWall.castShadow = true;
      fWall.receiveShadow = true;
      g.add(fWall);
    }
  }

  const lintelH = Math.max(0.25, wallHeight - doorHeight);
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(doorWidth + 0.12, lintelH, wallT + 0.06), frameMat);
  lintel.position.set(0, baseY + doorHeight + lintelH * 0.5, frontZ);
  g.add(lintel);

  // Door jamb frame posts
  for (const side of [-1, 1]) {
    const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.12, doorHeight, wallT + 0.08), frameMat);
    jamb.position.set(side * (doorWidth * 0.5 + 0.04), baseY + doorHeight * 0.5, frontZ);
    g.add(jamb);
  }

  // Sliding Double Doors (leftLeaf & rightLeaf) with wooden lattice mullions
  const leafW = doorWidth * 0.5 + 0.04;
  const createLeaf = () => {
    const leaf = new THREE.Group();
    const panel = new THREE.Mesh(new THREE.BoxGeometry(leafW, doorHeight - 0.06, 0.07), doorMat);
    leaf.add(panel);

    // Outer cedar frame bars
    const topB = new THREE.Mesh(new THREE.BoxGeometry(leafW + 0.02, 0.09, 0.1), frameMat);
    topB.position.y = (doorHeight - 0.06) * 0.5 - 0.04;
    const botB = new THREE.Mesh(new THREE.BoxGeometry(leafW + 0.02, 0.14, 0.1), frameMat);
    botB.position.y = -(doorHeight - 0.06) * 0.5 + 0.06;
    leaf.add(topB, botB);

    // Lattice mullions (vertical & horizontal)
    for (const mx of [-leafW * 0.46, 0, leafW * 0.46]) {
      const mv = new THREE.Mesh(new THREE.BoxGeometry(0.055, doorHeight - 0.06, 0.095), frameMat);
      mv.position.x = mx;
      leaf.add(mv);
    }
    for (let r = 1; r <= 3; r++) {
      const my = -(doorHeight - 0.06) * 0.5 + (r / 4) * (doorHeight - 0.06);
      const mh = new THREE.Mesh(new THREE.BoxGeometry(leafW, 0.045, 0.092), frameMat);
      mh.position.y = my;
      leaf.add(mh);
    }
    return leaf;
  };

  const leftClosedX = -doorWidth * 0.25;
  const rightClosedX = doorWidth * 0.25;
  const leftLeaf = createLeaf();
  leftLeaf.position.set(leftClosedX, baseY + doorHeight * 0.5, frontZ + 0.02);
  const rightLeaf = createLeaf();
  rightLeaf.position.set(rightClosedX, baseY + doorHeight * 0.5, frontZ - 0.02);
  g.add(leftLeaf, rightLeaf);

  // Register exact world-space wall BoxColliders (leaving the doorway cleanly open!)
  boxColliders.push(
    // Back wall
    localBoxToWorldCollider(worldX, worldZ, rotY, -halfW, halfW, localZOffset - halfD, localZOffset - halfD + wallT + 0.1),
    // Left wall
    localBoxToWorldCollider(worldX, worldZ, rotY, -halfW, -halfW + wallT + 0.1, localZOffset - halfD, localZOffset + halfD),
    // Right wall
    localBoxToWorldCollider(worldX, worldZ, rotY, halfW - wallT - 0.1, halfW, localZOffset - halfD, localZOffset + halfD)
  );
  if (sideWallW > 0.05) {
    boxColliders.push(
      localBoxToWorldCollider(worldX, worldZ, rotY, -halfW, -doorWidth * 0.5 - 0.05, localZOffset + halfD - wallT - 0.1, localZOffset + halfD + 0.05),
      localBoxToWorldCollider(worldX, worldZ, rotY, doorWidth * 0.5 + 0.05, halfW, localZOffset + halfD - wallT - 0.1, localZOffset + halfD + 0.05)
    );
  }

  // Dynamic doorway collider (active while door is closed, disabled when door opens!)
  const doorCollider = localBoxToWorldCollider(
    worldX,
    worldZ,
    rotY,
    -doorWidth * 0.5,
    doorWidth * 0.5,
    localZOffset + halfD - 0.2,
    localZOffset + halfD + 0.2,
    true
  );
  boxColliders.push(doorCollider);

  // Compute world position of doorway center
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const doorWorldX = worldX + frontZ * sin;
  const doorWorldZ = worldZ + frontZ * cos;

  doorManager.registerDoor({
    id,
    label,
    worldPos: new THREE.Vector3(doorWorldX, worldY + baseY, doorWorldZ),
    leftLeaf,
    rightLeaf,
    leftClosedX,
    rightClosedX,
    slideDistance: Math.min(leafW * 0.92, Math.max(0.85, sideWallW + 0.2)),
    collider: doorCollider,
    isOpen: false,
    openAmount: 0,
    manualOverride: false,
  });

  // Register walkable interior floor zone
  const floorBounds = localBoxToWorldCollider(
    worldX,
    worldZ,
    rotY,
    -halfW - 0.2,
    halfW + 0.2,
    localZOffset - halfD - 0.2,
    localZOffset + halfD + 0.4
  );
  const floorWorldY = worldY + baseY + 0.02;
  registerWalkableZone({
    minX: floorBounds.minX,
    maxX: floorBounds.maxX,
    minZ: floorBounds.minZ,
    maxZ: floorBounds.maxZ,
    getY: () => floorWorldY,
    surface: 'wood',
  });

  // Register smooth entrance stair ramp leading up from ground into the doorway
  if (rampLength > 0 && baseY > 0.05) {
    const rampBounds = localBoxToWorldCollider(
      worldX,
      worldZ,
      rotY,
      -doorWidth * 0.72,
      doorWidth * 0.72,
      localZOffset + halfD,
      localZOffset + halfD + rampLength + 0.4
    );
    registerWalkableZone({
      minX: rampBounds.minX,
      maxX: rampBounds.maxX,
      minZ: rampBounds.minZ,
      maxZ: rampBounds.maxZ,
      getY: (wx, wz) => {
        // Project (wx, wz) back onto local Z along building's forward (+Z) axis
        const relX = wx - worldX;
        const relZ = wz - worldZ;
        const localZ = relX * sin + relZ * cos;
        const t = Math.max(0, Math.min(1, (localZOffset + halfD + rampLength - localZ) / rampLength));
        return worldY + t * (baseY + 0.02);
      },
      surface: 'wood',
    });
  }

  return g;
}
