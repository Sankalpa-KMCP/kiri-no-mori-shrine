import * as pc from 'playcanvas';
import { ResourceRegistry } from '../graphics/ResourceRegistry';
import { ProceduralTextureLibrary } from '../textures/ProceduralTextures';
import { getTerrainHeight } from './TerrainMath';
import { sampleBiome } from './Biomes';
import { SEA_LEVEL } from './WorldManifest';
import { lerp, smoothstep } from '../utils/Noise';

/**
 * Hierarchical 256 km² (16 km × 16 km, expandable to 1,024 km²) distant landscape
 * renderer. Evaluates the exact same mountain-to-sea heightfield as near-field
 * 128 m chunks so Hakurei Alpine Peaks, Lake Kagami, and the Shio-no-Ura Inland Sea
 * remain silhouetted on the horizon without adding per-frame CPU or GPU overhead.
 * Updates its single pre-allocated mesh in-place only when crossing 512 m origin cells.
 */
export class MacroTerrainRenderer {
  private readonly radSegs = 48;
  private readonly ringSegs = 12;
  private readonly innerRadius = 430;
  private readonly outerRadius: number;

  private readonly mesh: pc.Mesh;
  private readonly entity: pc.Entity;
  private readonly seaEntity: pc.Entity;
  private readonly seaMat: pc.StandardMaterial;

  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly indices: Uint16Array;

  private lastCenterX = Number.NaN;
  private lastCenterZ = Number.NaN;

  constructor(
    device: pc.GraphicsDevice,
    worldRoot: pc.Entity,
    textures: ProceduralTextureLibrary,
    registry: ResourceRegistry,
    surroundingAreaKm2: 256 | 1024 = 256
  ) {
    // 256 km² -> 16 km side -> 8,000 m radius; 1,024 km² -> 32 km side -> 16,000 m radius
    this.outerRadius = Math.round(Math.sqrt(surroundingAreaKm2) * 500);

    const stride = this.radSegs + 1;
    const vertCount = (this.ringSegs + 1) * stride;
    this.positions = new Float32Array(vertCount * 3);
    this.colors = new Float32Array(vertCount * 4);
    this.indices = new Uint16Array(this.ringSegs * this.radSegs * 6);

    let ptr = 0;
    for (let r = 0; r < this.ringSegs; r++) {
      for (let s = 0; s < this.radSegs; s++) {
        const a = r * stride + s;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        this.indices[ptr++] = a;
        this.indices[ptr++] = c;
        this.indices[ptr++] = b;
        this.indices[ptr++] = b;
        this.indices[ptr++] = c;
        this.indices[ptr++] = d;
      }
    }

    this.mesh = registry.trackMesh(new pc.Mesh(device));
    const mat = registry.trackMaterial(new pc.StandardMaterial());
    mat.diffuse = new pc.Color(1, 1, 1);
    mat.diffuseVertexColor = true;
    mat.gloss = 0.05;
    mat.cull = pc.CULLFACE_NONE;
    mat.update();

    this.entity = new pc.Entity('MacroLandscape256km2');
    this.entity.addComponent('render', {
      meshInstances: [new pc.MeshInstance(this.mesh, mat)],
      castShadows: false,
      receiveShadows: false,
    });
    worldRoot.addChild(this.entity);

    // Coastal Inland Sea Plane (16 km × 16 km at SEA_LEVEL = 0.0)
    const seaMesh = registry.trackMesh(
      pc.Mesh.fromGeometry(device, new pc.PlaneGeometry({ halfExtents: new pc.Vec2(this.outerRadius, this.outerRadius) }))
    );
    this.seaMat = registry.trackMaterial(new pc.StandardMaterial());
    this.seaMat.diffuse = new pc.Color(0.06, 0.22, 0.30);
    this.seaMat.normalMap = textures.waterNormal;
    this.seaMat.normalMapTiling = new pc.Vec2(140, 140);
    this.seaMat.useMetalness = true;
    this.seaMat.metalness = 0.28;
    this.seaMat.gloss = 0.92;
    this.seaMat.opacity = 0.88;
    this.seaMat.blendType = pc.BLEND_NORMAL;
    this.seaMat.cull = pc.CULLFACE_NONE;
    this.seaMat.update();

    this.seaEntity = new pc.Entity('InlandSeaPlane');
    this.seaEntity.addComponent('render', {
      meshInstances: [new pc.MeshInstance(seaMesh, this.seaMat)],
      castShadows: false,
      receiveShadows: false,
    });
    this.seaEntity.setLocalPosition(0, SEA_LEVEL, 0);
    worldRoot.addChild(this.seaEntity);

    this.rebuildAt(0, 0);
  }

  update(camWorldX: number, camWorldZ: number, elapsedTime: number): void {
    this.seaMat.normalMapOffset.x = elapsedTime * 0.025;
    this.seaMat.normalMapOffset.y = elapsedTime * 0.018;

    // Quantize to 512 m macro grid so geometry rebuilds only on major movement
    const qx = Math.round(camWorldX / 512) * 512;
    const qz = Math.round(camWorldZ / 512) * 512;
    if (qx !== this.lastCenterX || qz !== this.lastCenterZ) {
      this.rebuildAt(qx, qz);
    }
  }

  private rebuildAt(centerX: number, centerZ: number): void {
    this.lastCenterX = centerX;
    this.lastCenterZ = centerZ;
    this.entity.setLocalPosition(centerX, 0, centerZ);
    this.seaEntity.setLocalPosition(centerX, SEA_LEVEL, centerZ);

    const stride = this.radSegs + 1;
    for (let r = 0; r <= this.ringSegs; r++) {
      const t = r / this.ringSegs;
      // Exponential ring spacing concentrates detail near the 430 m streaming seam
      const rad = lerp(this.innerRadius, this.outerRadius, t * t);
      const mistTint = smoothstep(0.15, 1.0, t);

      for (let s = 0; s <= this.radSegs; s++) {
        const a = (s / this.radSegs) * Math.PI * 2;
        const lx = Math.cos(a) * rad;
        const lz = Math.sin(a) * rad;
        const wx = centerX + lx;
        const wz = centerZ + lz;
        const y = getTerrainHeight(wx, wz);

        const idx = r * stride + s;
        this.positions[idx * 3] = lx;
        // Slight -1.5 m tuck on innermost ring avoids z-fighting against active LOD2 chunks
        this.positions[idx * 3 + 1] = r === 0 ? y - 1.5 : y;
        this.positions[idx * 3 + 2] = lz;

        const bio = sampleBiome(wx, wz, y);
        let cr = 0.16;
        let cg = 0.22;
        let cb = 0.16;
        if (bio.biome === 'alpine_peaks') {
          const snow = smoothstep(42, 62, y);
          cr = lerp(0.28, 0.78, snow);
          cg = lerp(0.30, 0.80, snow);
          cb = lerp(0.32, 0.85, snow);
        } else if (bio.biome === 'maple_grove') {
          cr = 0.34;
          cg = 0.18;
          cb = 0.10;
        } else if (bio.biome === 'bamboo_valley') {
          cr = 0.14;
          cg = 0.28;
          cb = 0.13;
        } else if (bio.biome === 'coastal_shore') {
          cr = 0.42;
          cg = 0.38;
          cb = 0.30;
        }

        // Blend softly into misty blue-slate horizon with distance
        this.colors[idx * 4] = lerp(cr, 0.24, mistTint * 0.55);
        this.colors[idx * 4 + 1] = lerp(cg, 0.29, mistTint * 0.55);
        this.colors[idx * 4 + 2] = lerp(cb, 0.34, mistTint * 0.55);
        this.colors[idx * 4 + 3] = 1.0;
      }
    }

    this.mesh.setPositions(this.positions);
    this.mesh.setNormals(pc.calculateNormals(this.positions, this.indices));
    this.mesh.setColors(this.colors);
    this.mesh.setIndices(this.indices);
    this.mesh.update(pc.PRIMITIVE_TRIANGLES);
  }
}
