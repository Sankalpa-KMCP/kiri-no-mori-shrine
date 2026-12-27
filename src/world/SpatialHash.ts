import { BoxCollider, CircleCollider } from '../types';
import { clamp } from '../utils/Noise';

/**
 * O(1) Spatial-Hash Collision Grid for open-world static obstacles (trees, pillars,
 * lanterns, walls, and dynamic sliding doors). Scales cleanly to 64 km²+ streamed
 * worlds without per-frame O(N) collider iteration.
 */
export class SpatialHashGrid {
  private readonly circleBuckets = new Map<string, CircleCollider[]>();
  private readonly boxBuckets = new Map<string, BoxCollider[]>();
  private readonly cellCircleKeys = new Map<string, Array<{ bk: string; item: CircleCollider }>>();
  private readonly cellBoxKeys = new Map<string, Array<{ bk: string; item: BoxCollider }>>();
  private circleCount = 0;
  private boxCount = 0;

  constructor(private readonly bucketSize = 16) {}

  get totalColliders(): number {
    return this.circleCount + this.boxCount;
  }

  addCircle(c: CircleCollider, cellKey = 'core'): void {
    const minBx = Math.floor((c.x - c.radius) / this.bucketSize);
    const maxBx = Math.floor((c.x + c.radius) / this.bucketSize);
    const minBz = Math.floor((c.z - c.radius) / this.bucketSize);
    const maxBz = Math.floor((c.z + c.radius) / this.bucketSize);

    let tracked = this.cellCircleKeys.get(cellKey);
    if (!tracked) {
      tracked = [];
      this.cellCircleKeys.set(cellKey, tracked);
    }

    for (let bz = minBz; bz <= maxBz; bz++) {
      for (let bx = minBx; bx <= maxBx; bx++) {
        const bk = `${bx},${bz}`;
        let arr = this.circleBuckets.get(bk);
        if (!arr) {
          arr = [];
          this.circleBuckets.set(bk, arr);
        }
        arr.push(c);
        tracked.push({ bk, item: c });
      }
    }
    this.circleCount++;
  }

  addBox(b: BoxCollider, cellKey = 'core'): void {
    const minBx = Math.floor(b.minX / this.bucketSize);
    const maxBx = Math.floor(b.maxX / this.bucketSize);
    const minBz = Math.floor(b.minZ / this.bucketSize);
    const maxBz = Math.floor(b.maxZ / this.bucketSize);

    let tracked = this.cellBoxKeys.get(cellKey);
    if (!tracked) {
      tracked = [];
      this.cellBoxKeys.set(cellKey, tracked);
    }

    for (let bz = minBz; bz <= maxBz; bz++) {
      for (let bx = minBx; bx <= maxBx; bx++) {
        const bk = `${bx},${bz}`;
        let arr = this.boxBuckets.get(bk);
        if (!arr) {
          arr = [];
          this.boxBuckets.set(bk, arr);
        }
        arr.push(b);
        tracked.push({ bk, item: b });
      }
    }
    this.boxCount++;
  }

  removeCell(cellKey: string): void {
    const cEntries = this.cellCircleKeys.get(cellKey);
    if (cEntries) {
      const unique = new Set<CircleCollider>();
      for (const { bk, item } of cEntries) {
        unique.add(item);
        const arr = this.circleBuckets.get(bk);
        if (arr) {
          const idx = arr.indexOf(item);
          if (idx !== -1) arr.splice(idx, 1);
          if (arr.length === 0) this.circleBuckets.delete(bk);
        }
      }
      this.circleCount = Math.max(0, this.circleCount - unique.size);
      this.cellCircleKeys.delete(cellKey);
    }

    const bEntries = this.cellBoxKeys.get(cellKey);
    if (bEntries) {
      const unique = new Set<BoxCollider>();
      for (const { bk, item } of bEntries) {
        unique.add(item);
        const arr = this.boxBuckets.get(bk);
        if (arr) {
          const idx = arr.indexOf(item);
          if (idx !== -1) arr.splice(idx, 1);
          if (arr.length === 0) this.boxBuckets.delete(bk);
        }
      }
      this.boxCount = Math.max(0, this.boxCount - unique.size);
      this.cellBoxKeys.delete(cellKey);
    }
  }

  resolveHorizontal(px: number, pz: number, playerRadius = 0.45): { x: number; z: number } {
    let x = px;
    let z = pz;

    const minBx = Math.floor((x - playerRadius - 1) / this.bucketSize);
    const maxBx = Math.floor((x + playerRadius + 1) / this.bucketSize);
    const minBz = Math.floor((z - playerRadius - 1) / this.bucketSize);
    const maxBz = Math.floor((z + playerRadius + 1) / this.bucketSize);

    const visitedCircles = new Set<CircleCollider>();
    const visitedBoxes = new Set<BoxCollider>();

    for (let bz = minBz; bz <= maxBz; bz++) {
      for (let bx = minBx; bx <= maxBx; bx++) {
        const bk = `${bx},${bz}`;

        const circles = this.circleBuckets.get(bk);
        if (circles) {
          for (let i = 0; i < circles.length; i++) {
            const c = circles[i];
            if (visitedCircles.has(c)) continue;
            visitedCircles.add(c);
            const dx = x - c.x;
            const dz = z - c.z;
            const minD = c.radius + playerRadius;
            const distSq = dx * dx + dz * dz;
            if (distSq < minD * minD && distSq > 1e-6) {
              const dist = Math.sqrt(distSq);
              const push = minD - dist;
              x += (dx / dist) * push;
              z += (dz / dist) * push;
            }
          }
        }

        const boxes = this.boxBuckets.get(bk);
        if (boxes) {
          for (let i = 0; i < boxes.length; i++) {
            const b = boxes[i];
            if (b.active === false || visitedBoxes.has(b)) continue;
            visitedBoxes.add(b);
            const closestX = clamp(x, b.minX, b.maxX);
            const closestZ = clamp(z, b.minZ, b.maxZ);
            const dx = x - closestX;
            const dz = z - closestZ;
            const distSq = dx * dx + dz * dz;
            if (distSq < playerRadius * playerRadius) {
              if (distSq > 1e-6) {
                const dist = Math.sqrt(distSq);
                const push = playerRadius - dist;
                x += (dx / dist) * push;
                z += (dz / dist) * push;
              } else {
                z = b.maxZ + playerRadius;
              }
            }
          }
        }
      }
    }

    return { x, z };
  }

  clear(): void {
    this.circleBuckets.clear();
    this.boxBuckets.clear();
    this.cellCircleKeys.clear();
    this.cellBoxKeys.clear();
    this.circleCount = 0;
    this.boxCount = 0;
  }
}
