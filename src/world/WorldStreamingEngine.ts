import * as pc from 'playcanvas';
import { SeasonType, StreamingStatsSnapshot, WorldAreaKm2, WorldCellSpec } from '../types';
import { ResourceRegistry } from '../graphics/ResourceRegistry';
import { applyVertexWind } from '../graphics/WindMaterial';
import { applyMultilayerTerrainShader, updateTerrainShaderWeather } from '../graphics/TerrainPbrShader';
import { ProceduralTextureLibrary } from '../textures/ProceduralTextures';
import { SpatialHashGrid } from './SpatialHash';
import { WorldStreamingPlanner, createStreamingConfig } from './StreamingPlanner';
import {
  CHUNK_MAX_BAMBOO,
  CHUNK_MAX_BOULDERS,
  CHUNK_MAX_CEDARS,
  CHUNK_MAX_LANDMARKS,
  CHUNK_MAX_MAPLES,
  ChunkGenRequest,
  ChunkGenResult,
  generateChunkData,
} from './ChunkGenerator';
import { createMergedBambooMesh, createMergedWaysideToriiMesh } from './ModularAssets';
import { OUTER_WATER_LEVEL } from './Biomes';
import { getTerrainHeight } from './TerrainMath';
import { MacroTerrainRenderer } from './MacroTerrainRenderer';
import { StreamedDistrictManager } from './StreamedDistrictManager';
import { SEVEN_REGION_MANIFEST } from './WorldManifest';

const POOL_CAPACITY = 56;
const MAX_IN_FLIGHT = 6;
const MAX_MOUNTS_PER_FRAME = 3;

interface ChunkSlot {
  id: number;
  inUse: boolean;
  cellKey: string | null;
  lod: 0 | 1 | 2;
  root: pc.Entity;
  terrainEnt: pc.Entity;
  terrainMesh: pc.Mesh;
  cedarTrunkEnt: pc.Entity;
  cedarCanopyEnt: pc.Entity;
  cedarTrunkMi: pc.MeshInstance;
  cedarCanopyMi: pc.MeshInstance;
  cedarVb: pc.VertexBuffer;
  mapleTrunkEnt: pc.Entity;
  mapleCanopyEnt: pc.Entity;
  mapleTrunkMi: pc.MeshInstance;
  mapleCanopyMi: pc.MeshInstance;
  mapleVb: pc.VertexBuffer;
  bambooEnt: pc.Entity;
  bambooMi: pc.MeshInstance;
  bambooVb: pc.VertexBuffer;
  boulderEnt: pc.Entity;
  boulderMi: pc.MeshInstance;
  boulderVb: pc.VertexBuffer;
  landmarkEnt: pc.Entity;
  landmarkMi: pc.MeshInstance;
  landmarkVb: pc.VertexBuffer;
  waterEnt: pc.Entity;
  waterfallEnt: pc.Entity;
}

/**
 * Merges multiple simple geometries with vertical offsets into one static pc.Mesh
 * so instanced trees require only a single draw call per foliage layer.
 */
function createMergedCedarCanopyMesh(device: pc.GraphicsDevice, registry: ResourceRegistry): pc.Mesh {
  const tiers = [
    { yOff: 6.2, r: 2.35, h: 4.5 },
    { yOff: 8.8, r: 1.85, h: 4.2 },
    { yOff: 11.2, r: 1.25, h: 3.6 },
  ];
  const segs = 6;
  const pos: number[] = [];
  const norm: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  let vBase = 0;

  for (const t of tiers) {
    // Apex vertex
    pos.push(0, t.yOff + t.h * 0.5, 0);
    norm.push(0, 1, 0);
    uvs.push(0.5, 1);
    const apexIdx = vBase++;

    const ringStart = vBase;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      pos.push(ca * t.r, t.yOff - t.h * 0.5, sa * t.r);
      const ny = t.r / Math.hypot(t.r, t.h);
      const nr = t.h / Math.hypot(t.r, t.h);
      norm.push(ca * nr, ny, sa * nr);
      uvs.push(i / segs, 0);
      vBase++;
    }
    for (let i = 0; i < segs; i++) {
      idx.push(apexIdx, ringStart + i + 1, ringStart + i);
    }
  }

  const mesh = registry.trackMesh(new pc.Mesh(device));
  mesh.setPositions(pos);
  mesh.setNormals(norm);
  mesh.setUvs(0, uvs);
  mesh.setIndices(idx);
  mesh.update(pc.PRIMITIVE_TRIANGLES);
  return mesh;
}

function createOffsetCylinderMesh(
  device: pc.GraphicsDevice,
  registry: ResourceRegistry,
  radius: number,
  height: number,
  yOffset: number
): pc.Mesh {
  const geom = new pc.CylinderGeometry({ radius, height, capSegments: 6 });
  const positions = new Float32Array(geom.positions);
  for (let i = 1; i < positions.length; i += 3) {
    positions[i] += yOffset;
  }
  const mesh = registry.trackMesh(new pc.Mesh(device));
  mesh.setPositions(positions);
  if (geom.normals) mesh.setNormals(geom.normals);
  if (geom.uvs) mesh.setUvs(0, geom.uvs);
  if (geom.indices) mesh.setIndices(geom.indices);
  mesh.update(pc.PRIMITIVE_TRIANGLES);
  return mesh;
}

function createCrossedMapleCanopyMesh(device: pc.GraphicsDevice, registry: ResourceRegistry): pc.Mesh {
  const w = 3.2;
  const h = 2.6;
  const yCenter = 3.8;
  const hw = w * 0.5;
  const hh = h * 0.5;
  const pos: number[] = [];
  const norm: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];

  const angles = [0, Math.PI / 3, (2 * Math.PI) / 3];
  for (let p = 0; p < angles.length; p++) {
    const a = angles[p];
    const c = Math.cos(a);
    const s = Math.sin(a);
    const base = p * 4;
    pos.push(
      -hw * c, yCenter - hh, -hw * s,
      hw * c, yCenter - hh, hw * s,
      hw * c, yCenter + hh, hw * s,
      -hw * c, yCenter + hh, -hw * s
    );
    norm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  const mesh = registry.trackMesh(new pc.Mesh(device));
  mesh.setPositions(pos);
  mesh.setNormals(norm);
  mesh.setUvs(0, uvs);
  mesh.setIndices(idx);
  mesh.update(pc.PRIMITIVE_TRIANGLES);
  return mesh;
}

/**
 * Phase 2–4 Massive World Streaming Engine:
 * - Active 128 m chunk loading/unloading for 4, 16, and 64 km² worlds
 * - Fixed-capacity GPU object pooling (zero runtime GPU buffer allocations)
 * - Web Worker terrain & vegetation generation with zero-copy Transferables
 * - Adaptive LOD0 / LOD1 / LOD2 terrain & vegetation
 * - Streamed SpatialHashGrid collision insertion & cell-level eviction
 * - Floating-origin rebasing (512 m threshold) keeping FP32 render coordinates crisp
 * - Distant horizon mountain ring
 */
export class WorldStreamingEngine {
  private planner: WorldStreamingPlanner;
  private readonly device: pc.GraphicsDevice;
  private readonly streamedRoot: pc.Entity;
  private readonly macroTerrain: MacroTerrainRenderer;
  private readonly districtManager: StreamedDistrictManager;
  private readonly outerWaterMat: pc.StandardMaterial;
  private readonly outerWaterfallMat: pc.StandardMaterial;
  private readonly terrainMat: pc.StandardMaterial;
  private readonly cedarCanopyMat: pc.StandardMaterial;
  private readonly mapleLeafMat: pc.StandardMaterial;
  private readonly mapleTex: pc.Texture;
  private readonly sakuraTex: pc.Texture;
  private readonly regionalPuddleMat: pc.StandardMaterial;
  private readonly regionalPuddleEnt: pc.Entity;
  private lastEnvSeason: SeasonType | null = null;
  private lastEnvWet = -1;
  private lastEnvSnow = -1;

  private readonly pool: ChunkSlot[] = [];
  private readonly activeSlots = new Map<string, ChunkSlot>();
  private readonly pendingRequests = new Map<string, number>();
  private readonly queuedSpecs = new Map<string, WorldCellSpec>();
  private readonly completedQueue: ChunkGenResult[] = [];

  private worker: Worker | null = null;
  private nextReqId = 1;
  private completedGenerations = 0;
  private poolReuses = 0;
  private disposed = false;

  constructor(
    app: pc.Application,
    private readonly worldRoot: pc.Entity,
    textures: ProceduralTextureLibrary,
    registry: ResourceRegistry,
    private readonly spatialHash: SpatialHashGrid,
    initialAreaKm2: WorldAreaKm2 = 64
  ) {
    this.device = app.graphicsDevice;
    this.planner = new WorldStreamingPlanner(createStreamingConfig(initialAreaKm2));

    this.streamedRoot = new pc.Entity('StreamedWorldRoot');
    this.worldRoot.addChild(this.streamedRoot);

    this.macroTerrain = new MacroTerrainRenderer(
      this.device,
      this.worldRoot,
      textures,
      registry,
      SEVEN_REGION_MANIFEST.surroundingLandscapeKm2
    );
    this.districtManager = new StreamedDistrictManager(
      app,
      this.worldRoot,
      textures,
      registry,
      this.spatialHash
    );

    // Shared materials & meshes for all pooled chunk slots (zero per-chunk material allocations)
    const terrainMat = registry.trackMaterial(new pc.StandardMaterial());
    terrainMat.diffuse = new pc.Color(1, 1, 1);
    terrainMat.diffuseVertexColor = true;
    terrainMat.diffuseMap = textures.forestGround.map;
    terrainMat.normalMap = textures.forestGround.normalMap;
    terrainMat.bumpiness = 0.6;
    terrainMat.aoMap = textures.forestGround.roughnessMap;
    terrainMat.aoMapChannel = 'r';
    terrainMat.glossMap = textures.forestGround.roughnessMap;
    terrainMat.glossMapChannel = 'g';
    terrainMat.glossInvert = true;
    terrainMat.diffuseMapTiling = new pc.Vec2(1, 1);
    terrainMat.gloss = 0.88;
    applyMultilayerTerrainShader(terrainMat, this.device, {
      soil: textures.forestGround.map,
      mossRock: textures.mossyGranite.map,
      cliff: textures.cliffRock.map,
      sand: textures.coastSand.map,
    });
    this.terrainMat = terrainMat;

    const cedarBarkMat = registry.trackMaterial(new pc.StandardMaterial());
    cedarBarkMat.diffuseMap = textures.cedarBark.map;
    cedarBarkMat.normalMap = textures.cedarBark.normalMap;
    cedarBarkMat.aoMap = textures.cedarBark.roughnessMap;
    cedarBarkMat.aoMapChannel = 'r';
    cedarBarkMat.glossMap = textures.cedarBark.roughnessMap;
    cedarBarkMat.glossMapChannel = 'g';
    cedarBarkMat.glossInvert = true;
    cedarBarkMat.gloss = 0.72;
    cedarBarkMat.update();

    const cedarCanopyMat = registry.trackMaterial(new pc.StandardMaterial());
    cedarCanopyMat.diffuse = new pc.Color(0.24, 0.34, 0.25);
    cedarCanopyMat.gloss = 0.14;
    applyVertexWind(cedarCanopyMat, this.device, 0.22);
    this.cedarCanopyMat = cedarCanopyMat;

    const mapleBarkMat = registry.trackMaterial(new pc.StandardMaterial());
    mapleBarkMat.diffuse = new pc.Color(0.26, 0.18, 0.14);
    mapleBarkMat.gloss = 0.12;
    mapleBarkMat.update();

    this.mapleTex = textures.mapleFoliageMap;
    this.sakuraTex = textures.sakuraFoliageMap;

    const mapleLeafMat = registry.trackMaterial(new pc.StandardMaterial());
    mapleLeafMat.diffuseMap = textures.mapleFoliageMap;
    mapleLeafMat.opacityMap = textures.mapleFoliageMap;
    mapleLeafMat.opacityMapChannel = 'a';
    mapleLeafMat.alphaTest = 0.35;
    mapleLeafMat.cull = pc.CULLFACE_NONE;
    mapleLeafMat.gloss = 0.2;
    applyVertexWind(mapleLeafMat, this.device, 0.32);
    this.mapleLeafMat = mapleLeafMat;

    // Regional rain puddle reflection decal following player in outer regions during rain
    this.regionalPuddleMat = registry.trackMaterial(new pc.StandardMaterial());
    this.regionalPuddleMat.diffuse = new pc.Color(0.10, 0.17, 0.22);
    this.regionalPuddleMat.normalMap = textures.waterNormal;
    this.regionalPuddleMat.normalMapTiling = new pc.Vec2(10, 10);
    this.regionalPuddleMat.useMetalness = true;
    this.regionalPuddleMat.metalness = 0.42;
    this.regionalPuddleMat.gloss = 0.95;
    this.regionalPuddleMat.opacity = 0;
    this.regionalPuddleMat.blendType = pc.BLEND_NORMAL;
    this.regionalPuddleMat.depthWrite = false;
    this.regionalPuddleMat.update();

    this.regionalPuddleEnt = new pc.Entity('RegionalRainPuddles');
    this.regionalPuddleEnt.addComponent('render', {
      type: 'cylinder',
      material: this.regionalPuddleMat,
      castShadows: false,
      receiveShadows: false,
    });
    this.regionalPuddleEnt.setLocalScale(26, 0.02, 26);
    this.regionalPuddleEnt.enabled = false;
    this.worldRoot.addChild(this.regionalPuddleEnt);

    const bambooMat = registry.trackMaterial(new pc.StandardMaterial());
    bambooMat.diffuseMap = textures.bambooCulm.map;
    bambooMat.diffuse = new pc.Color(0.56, 0.78, 0.44);
    bambooMat.cull = pc.CULLFACE_NONE;
    bambooMat.gloss = 0.28;
    applyVertexWind(bambooMat, this.device, 0.36);

    const boulderMat = registry.trackMaterial(new pc.StandardMaterial());
    boulderMat.diffuseMap = textures.mossyGranite.map;
    boulderMat.diffuse = new pc.Color(0.68, 0.72, 0.65);
    boulderMat.gloss = 0.15;
    boulderMat.update();

    const toriiMat = registry.trackMaterial(new pc.StandardMaterial());
    toriiMat.diffuseMap = textures.vermilionLacquer.map;
    toriiMat.diffuse = new pc.Color(0.92, 0.24, 0.14);
    toriiMat.gloss = 0.48;
    toriiMat.update();

    this.outerWaterMat = registry.trackMaterial(new pc.StandardMaterial());
    this.outerWaterMat.diffuse = new pc.Color(0.07, 0.29, 0.30);
    this.outerWaterMat.normalMap = textures.waterNormal;
    this.outerWaterMat.normalMapTiling = new pc.Vec2(12, 12);
    this.outerWaterMat.useMetalness = true;
    this.outerWaterMat.metalness = 0.26;
    this.outerWaterMat.gloss = 0.92;
    this.outerWaterMat.opacity = 0.84;
    this.outerWaterMat.blendType = pc.BLEND_NORMAL;
    this.outerWaterMat.cull = pc.CULLFACE_NONE;
    this.outerWaterMat.update();

    this.outerWaterfallMat = registry.trackMaterial(new pc.StandardMaterial());
    this.outerWaterfallMat.diffuse = new pc.Color(0.80, 0.92, 0.96);
    this.outerWaterfallMat.emissive = new pc.Color(0.32, 0.45, 0.50);
    this.outerWaterfallMat.emissiveIntensity = 0.5;
    this.outerWaterfallMat.normalMap = textures.waterNormal;
    this.outerWaterfallMat.normalMapTiling = new pc.Vec2(2, 6);
    this.outerWaterfallMat.opacity = 0.72;
    this.outerWaterfallMat.blendType = pc.BLEND_NORMAL;
    this.outerWaterfallMat.cull = pc.CULLFACE_NONE;
    this.outerWaterfallMat.depthWrite = false;
    this.outerWaterfallMat.update();

    const cedarTrunkMesh = createOffsetCylinderMesh(this.device, registry, 0.28, 7.6, 3.8);
    const cedarCanopyMesh = createMergedCedarCanopyMesh(this.device, registry);
    const mapleTrunkMesh = createOffsetCylinderMesh(this.device, registry, 0.17, 3.8, 1.9);
    const mapleCanopyMesh = createCrossedMapleCanopyMesh(this.device, registry);
    const bambooMesh = createMergedBambooMesh(this.device, registry);
    const boulderMesh = registry.trackMesh(
      pc.Mesh.fromGeometry(this.device, new pc.SphereGeometry({ radius: 0.9, latitudeBands: 6, longitudeBands: 8 }))
    );
    const toriiMesh = createMergedWaysideToriiMesh(this.device, registry);
    const waterPlaneMesh = registry.trackMesh(
      pc.Mesh.fromGeometry(this.device, new pc.PlaneGeometry({ halfExtents: new pc.Vec2(64, 64) }))
    );

    const instFormat = pc.VertexFormat.getDefaultInstancingFormat(this.device);

    // Pre-allocate fixed-capacity GPU object pool (POOL_CAPACITY slots)
    for (let i = 0; i < POOL_CAPACITY; i++) {
      const root = new pc.Entity(`ChunkSlot_${i}`);
      root.enabled = false;
      this.streamedRoot.addChild(root);

      const terrainMesh = registry.trackMesh(new pc.Mesh(this.device));
      // Seed minimal valid dummy triangle so PlayCanvas validates the MeshInstance cleanly
      terrainMesh.setPositions([0, 0, 0, 1, 0, 0, 0, 0, 1]);
      terrainMesh.setNormals([0, 1, 0, 0, 1, 0, 0, 1, 0]);
      terrainMesh.setColors([0.2, 0.25, 0.2, 1, 0.2, 0.25, 0.2, 1, 0.2, 0.25, 0.2, 1]);
      terrainMesh.setUvs(0, [0, 0, 1, 0, 0, 1]);
      terrainMesh.setIndices([0, 1, 2]);
      terrainMesh.update(pc.PRIMITIVE_TRIANGLES);

      const terrainMi = new pc.MeshInstance(terrainMesh, terrainMat);
      terrainMi.cull = true;
      const terrainEnt = new pc.Entity('Terrain');
      terrainEnt.addComponent('render', {
        meshInstances: [terrainMi],
        castShadows: false,
        receiveShadows: true,
      });
      root.addChild(terrainEnt);

      const cedarVb = registry.trackVertexBuffer(
        new pc.VertexBuffer(this.device, instFormat, CHUNK_MAX_CEDARS, {
          usage: pc.BUFFER_DYNAMIC,
          data: new Float32Array(CHUNK_MAX_CEDARS * 16).buffer,
        })
      );
      const cedarTrunkMi = new pc.MeshInstance(cedarTrunkMesh, cedarBarkMat);
      cedarTrunkMi.cull = false;
      cedarTrunkMi.setInstancing(cedarVb);
      const cedarTrunkEnt = new pc.Entity('CedarsTrunk');
      cedarTrunkEnt.addComponent('render', { meshInstances: [cedarTrunkMi], castShadows: false, receiveShadows: true });
      root.addChild(cedarTrunkEnt);

      const cedarCanopyMi = new pc.MeshInstance(cedarCanopyMesh, cedarCanopyMat);
      cedarCanopyMi.cull = false;
      cedarCanopyMi.setInstancing(cedarVb);
      const cedarCanopyEnt = new pc.Entity('CedarsCanopy');
      cedarCanopyEnt.addComponent('render', { meshInstances: [cedarCanopyMi], castShadows: false, receiveShadows: true });
      root.addChild(cedarCanopyEnt);

      const mapleVb = registry.trackVertexBuffer(
        new pc.VertexBuffer(this.device, instFormat, CHUNK_MAX_MAPLES, {
          usage: pc.BUFFER_DYNAMIC,
          data: new Float32Array(CHUNK_MAX_MAPLES * 16).buffer,
        })
      );
      const mapleTrunkMi = new pc.MeshInstance(mapleTrunkMesh, mapleBarkMat);
      mapleTrunkMi.cull = false;
      mapleTrunkMi.setInstancing(mapleVb);
      const mapleTrunkEnt = new pc.Entity('MaplesTrunk');
      mapleTrunkEnt.addComponent('render', { meshInstances: [mapleTrunkMi], castShadows: false, receiveShadows: true });
      root.addChild(mapleTrunkEnt);

      const mapleCanopyMi = new pc.MeshInstance(mapleCanopyMesh, mapleLeafMat);
      mapleCanopyMi.cull = false;
      mapleCanopyMi.setInstancing(mapleVb);
      const mapleCanopyEnt = new pc.Entity('MaplesCanopy');
      mapleCanopyEnt.addComponent('render', { meshInstances: [mapleCanopyMi], castShadows: false, receiveShadows: true });
      root.addChild(mapleCanopyEnt);

      const boulderVb = registry.trackVertexBuffer(
        new pc.VertexBuffer(this.device, instFormat, CHUNK_MAX_BOULDERS, {
          usage: pc.BUFFER_DYNAMIC,
          data: new Float32Array(CHUNK_MAX_BOULDERS * 16).buffer,
        })
      );
      const boulderMi = new pc.MeshInstance(boulderMesh, boulderMat);
      boulderMi.cull = false;
      boulderMi.setInstancing(boulderVb);
      const boulderEnt = new pc.Entity('Boulders');
      boulderEnt.addComponent('render', { meshInstances: [boulderMi], castShadows: false, receiveShadows: true });
      root.addChild(boulderEnt);

      const bambooVb = registry.trackVertexBuffer(
        new pc.VertexBuffer(this.device, instFormat, CHUNK_MAX_BAMBOO, {
          usage: pc.BUFFER_DYNAMIC,
          data: new Float32Array(CHUNK_MAX_BAMBOO * 16).buffer,
        })
      );
      const bambooMi = new pc.MeshInstance(bambooMesh, bambooMat);
      bambooMi.cull = false;
      bambooMi.setInstancing(bambooVb);
      const bambooEnt = new pc.Entity('BambooGrove');
      bambooEnt.addComponent('render', { meshInstances: [bambooMi], castShadows: false, receiveShadows: true });
      bambooEnt.enabled = false;
      root.addChild(bambooEnt);

      const landmarkVb = registry.trackVertexBuffer(
        new pc.VertexBuffer(this.device, instFormat, CHUNK_MAX_LANDMARKS, {
          usage: pc.BUFFER_DYNAMIC,
          data: new Float32Array(CHUNK_MAX_LANDMARKS * 16).buffer,
        })
      );
      const landmarkMi = new pc.MeshInstance(toriiMesh, toriiMat);
      landmarkMi.cull = false;
      landmarkMi.setInstancing(landmarkVb);
      const landmarkEnt = new pc.Entity('TrailTorii');
      landmarkEnt.addComponent('render', { meshInstances: [landmarkMi], castShadows: false, receiveShadows: true });
      landmarkEnt.enabled = false;
      root.addChild(landmarkEnt);

      // Pooled outer river / natural pond surface plane (enabled only in chunks with water)
      const waterEnt = new pc.Entity('ChunkWater');
      waterEnt.addComponent('render', {
        meshInstances: [new pc.MeshInstance(waterPlaneMesh, this.outerWaterMat)],
        castShadows: false,
        receiveShadows: true,
      });
      waterEnt.setLocalPosition(64, OUTER_WATER_LEVEL, 64);
      waterEnt.enabled = false;
      root.addChild(waterEnt);

      // Pooled procedural cliff waterfall curtain (enabled only when river drops over a cliff)
      const waterfallEnt = new pc.Entity('ChunkWaterfall');
      waterfallEnt.addComponent('render', {
        type: 'box',
        material: this.outerWaterfallMat,
        castShadows: false,
        receiveShadows: false,
      });
      waterfallEnt.enabled = false;
      root.addChild(waterfallEnt);

      this.pool.push({
        id: i,
        inUse: false,
        cellKey: null,
        lod: 0,
        root,
        terrainEnt,
        terrainMesh,
        cedarTrunkEnt,
        cedarCanopyEnt,
        cedarTrunkMi,
        cedarCanopyMi,
        cedarVb,
        mapleTrunkEnt,
        mapleCanopyEnt,
        mapleTrunkMi,
        mapleCanopyMi,
        mapleVb,
        bambooEnt,
        bambooMi,
        bambooVb,
        boulderEnt,
        boulderMi,
        boulderVb,
        landmarkEnt,
        landmarkMi,
        landmarkVb,
        waterEnt,
        waterfallEnt,
      });
    }

    // Initialize Web Worker (graceful fallback if unavailable)
    if (typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./ChunkWorker.ts', import.meta.url), { type: 'module' });
        this.worker.onmessage = (e: MessageEvent<ChunkGenResult>) => {
          if (!this.disposed) this.completedQueue.push(e.data);
        };
        this.worker.onerror = (err) => {
          console.warn('ChunkWorker error, falling back to synchronous generation:', err.message);
          this.worker?.terminate();
          this.worker = null;
        };
      } catch {
        this.worker = null;
      }
    }
  }

  static isCoreSanctuaryCell(cx: number, cz: number): boolean {
    return cx >= -1 && cx <= 0 && cz >= -1 && cz <= 0;
  }

  getPlanner(): WorldStreamingPlanner {
    return this.planner;
  }

  getOrigin(): { x: number; z: number } {
    return this.planner.getOrigin();
  }

  setWorldAreaKm2(areaKm2: WorldAreaKm2): void {
    // Release all active slots and streamed colliders deterministically
    for (const [key] of this.activeSlots) {
      this.releaseCell(key);
    }
    this.pendingRequests.clear();
    this.queuedSpecs.clear();
    this.planner = new WorldStreamingPlanner(createStreamingConfig(areaKm2));
    this.worldRoot.setPosition(0, 0, 0);
  }

  getActiveDistrictIds(): string[] {
    return this.districtManager.getActiveDistrictIds();
  }

  getActiveBridgeCount(): number {
    return this.districtManager.getActiveBridgeCount();
  }

  applyEnvironment(season: SeasonType, wetness: number, snowAcc: number, rainIntensity: number): void {
    const changed =
      season !== this.lastEnvSeason ||
      Math.abs(wetness - this.lastEnvWet) > 0.04 ||
      Math.abs(snowAcc - this.lastEnvSnow) > 0.04;
    if (!changed) return;
    this.lastEnvSeason = season;
    this.lastEnvWet = wetness;
    this.lastEnvSnow = snowAcc;

    // Wet surface glossiness & winter snow accumulation tint on streamed terrain
    updateTerrainShaderWeather(this.terrainMat, this.device, wetness, snowAcc);
    this.terrainMat.gloss = 0.16 + wetness * 0.62 + snowAcc * 0.12;
    this.terrainMat.diffuse.set(
      1.0 + snowAcc * 0.35,
      1.0 + snowAcc * 0.38,
      1.0 + snowAcc * 0.44
    );
    this.terrainMat.emissive.set(snowAcc * 0.16, snowAcc * 0.18, snowAcc * 0.22);
    this.terrainMat.update();

    // Seasonal streamed foliage palettes (swap dedicated white-pink Sakura map in Spring)
    const nextTex = season === 'spring' ? this.sakuraTex : this.mapleTex;
    if (this.mapleLeafMat.diffuseMap !== nextTex) {
      this.mapleLeafMat.diffuseMap = nextTex;
      this.mapleLeafMat.opacityMap = nextTex;
    }
    if (season === 'spring') {
      this.mapleLeafMat.diffuse.set(1.0, 0.94, 0.97);
      this.cedarCanopyMat.diffuse.set(0.24, 0.38, 0.26);
    } else if (season === 'summer') {
      this.mapleLeafMat.diffuse.set(0.32, 0.58, 0.26);
      this.cedarCanopyMat.diffuse.set(0.20, 0.34, 0.22);
    } else if (season === 'winter') {
      this.mapleLeafMat.diffuse.set(0.86, 0.90, 0.96);
      this.cedarCanopyMat.diffuse.set(0.55, 0.62, 0.66);
    } else {
      this.mapleLeafMat.diffuse.set(1.0, 1.0, 1.0);
      this.cedarCanopyMat.diffuse.set(0.24 + snowAcc * 0.3, 0.34 + snowAcc * 0.3, 0.25 + snowAcc * 0.35);
    }
    this.mapleLeafMat.update();
    this.cedarCanopyMat.update();

    // Weather-responsive outer water choppiness & regional rain puddles
    this.outerWaterMat.gloss = 0.92 - rainIntensity * 0.14;
    this.outerWaterMat.update();
    this.regionalPuddleEnt.enabled = wetness > 0.2 && snowAcc < 0.35;
    if (this.regionalPuddleEnt.enabled) {
      this.regionalPuddleMat.opacity = Math.min(0.36, (wetness - 0.2) * 0.45);
      this.regionalPuddleMat.update();
    }
  }

  /**
   * Advances streaming, floating-origin rebasing, predictive worker dispatch,
   * 256 km² hierarchical macro-terrain, and streamed handcrafted districts.
   */
  update(camWorldX: number, camWorldZ: number, velX = 0, velZ = 0, elapsedTime = 0, rainIntensity = 0): boolean {
    // Animate outer river ripples (faster in storms), waterfalls & gentle autumn foliage wind shimmer
    const chop = 1.0 + rainIntensity * 1.8;
    this.outerWaterMat.normalMapOffset.x = elapsedTime * 0.04 * chop;
    this.outerWaterMat.normalMapOffset.y = elapsedTime * 0.065 * chop;
    this.outerWaterfallMat.normalMapOffset.y = -elapsedTime * (1.6 + rainIntensity * 0.7);
    this.mapleLeafMat.diffuseMapOffset.x = Math.sin(elapsedTime * 1.4) * 0.012;

    const diff = this.planner.step(camWorldX, camWorldZ, MAX_MOUNTS_PER_FRAME, velX, velZ);

    if (diff.originShifted) {
      this.worldRoot.setPosition(-diff.originX, 0, -diff.originZ);
    }

    // Update 256 km² hierarchical macro-terrain & streamed regional districts / bridges
    this.macroTerrain.update(camWorldX, camWorldZ, elapsedTime);
    this.districtManager.update(camWorldX, camWorldZ);
    if (this.regionalPuddleEnt.enabled && Math.hypot(camWorldX, camWorldZ) > 135) {
      this.regionalPuddleEnt.setLocalPosition(camWorldX, getTerrainHeight(camWorldX, camWorldZ) + 0.04, camWorldZ);
      this.regionalPuddleMat.normalMapOffset.x = elapsedTime * 0.08;
      this.regionalPuddleMat.normalMapOffset.y = elapsedTime * 0.06;
    }

    // 0. Drain at most 2 completed worker chunks per frame to prevent GPU upload frame spikes
    let applied = 0;
    while (applied < 2 && this.completedQueue.length > 0) {
      const nextRes = this.completedQueue.shift();
      if (nextRes) {
        this.applyWorkerResult(nextRes);
        applied++;
      }
    }

    // 1. Unmount cells leaving the active window or changing LOD
    for (const key of diff.toUnmount) {
      this.releaseCell(key);
    }

    // 2. Enqueue new cells (excluding the 2×2 core sanctuary footprint)
    for (const spec of diff.toMount) {
      if (WorldStreamingEngine.isCoreSanctuaryCell(spec.cx, spec.cz)) continue;
      this.queuedSpecs.set(spec.key, spec);
    }

    // 3. Dispatch bounded worker queue (at most MAX_IN_FLIGHT concurrent)
    while (this.pendingRequests.size < MAX_IN_FLIGHT && this.queuedSpecs.size > 0) {
      const nextEntry = this.queuedSpecs.entries().next().value as [string, WorldCellSpec] | undefined;
      if (!nextEntry) break;
      const [key, spec] = nextEntry;
      this.queuedSpecs.delete(key);

      const reqId = this.nextReqId++;
      this.pendingRequests.set(key, reqId);
      const req: ChunkGenRequest = {
        reqId,
        key: spec.key,
        cx: spec.cx,
        cz: spec.cz,
        lod: spec.lod,
        cellSizeMeters: this.planner.config.cellSizeMeters,
      };

      if (this.worker) {
        this.worker.postMessage(req);
      } else {
        this.applyWorkerResult(generateChunkData(req));
      }
    }

    return diff.originShifted;
  }

  private acquireSlot(): ChunkSlot | null {
    for (const slot of this.pool) {
      if (!slot.inUse) {
        slot.inUse = true;
        return slot;
      }
    }
    return null;
  }

  private releaseCell(key: string): void {
    this.queuedSpecs.delete(key);
    this.pendingRequests.delete(key);
    const slot = this.activeSlots.get(key);
    if (slot) {
      slot.root.enabled = false;
      slot.inUse = false;
      slot.cellKey = null;
      this.activeSlots.delete(key);
      this.poolReuses++;
    }
    this.spatialHash.removeCell(`chunk:${key}`);
  }

  private applyWorkerResult(res: ChunkGenResult): void {
    // Discard stale responses for cells that were unmounted or superseded
    const expectedReqId = this.pendingRequests.get(res.key);
    if (expectedReqId !== res.reqId) return;
    this.pendingRequests.delete(res.key);

    let slot = this.activeSlots.get(res.key) ?? null;
    if (!slot) {
      slot = this.acquireSlot();
      if (!slot) return; // Pool saturated — bounded memory protection
      this.activeSlots.set(res.key, slot);
    }

    slot.cellKey = res.key;
    slot.lod = res.lod;
    slot.root.setLocalPosition(res.worldMinX, 0, res.worldMinZ);

    // Update reusable terrain Mesh in-place (zero new pc.Mesh allocation)
    slot.terrainMesh.setPositions(res.positions);
    slot.terrainMesh.setNormals(res.normals);
    slot.terrainMesh.setColors(res.colors);
    slot.terrainMesh.setUvs(0, res.uvs);
    slot.terrainMesh.setIndices(res.indices);
    slot.terrainMesh.update(pc.PRIMITIVE_TRIANGLES);

    // Upload instanced matrices into pre-allocated dynamic VertexBuffers
    this.uploadInstancing(slot.cedarVb, res.cedarMatrices, res.cedarCount, [slot.cedarTrunkMi, slot.cedarCanopyMi], [slot.cedarTrunkEnt, slot.cedarCanopyEnt]);
    this.uploadInstancing(slot.mapleVb, res.mapleMatrices, res.mapleCount, [slot.mapleTrunkMi, slot.mapleCanopyMi], [slot.mapleTrunkEnt, slot.mapleCanopyEnt]);
    this.uploadInstancing(slot.bambooVb, res.bambooMatrices, res.bambooCount, [slot.bambooMi], [slot.bambooEnt]);
    this.uploadInstancing(slot.boulderVb, res.boulderMatrices, res.boulderCount, [slot.boulderMi], [slot.boulderEnt]);
    this.uploadInstancing(slot.landmarkVb, res.landmarkMatrices, res.landmarkCount, [slot.landmarkMi], [slot.landmarkEnt]);

    // Toggle pooled river/pond water surface & waterfall curtain
    slot.waterEnt.enabled = res.hasWater;
    if (res.hasWater) {
      slot.waterEnt.setLocalPosition(64, res.waterY, 64);
    }
    slot.waterfallEnt.enabled = res.hasWaterfall;
    if (res.hasWaterfall) {
      const dropH = Math.max(4.5, res.waterfallY - res.waterY);
      slot.waterfallEnt.setLocalPosition(res.waterfallX, res.waterY + dropH * 0.5, res.waterfallZ);
      slot.waterfallEnt.setLocalScale(3.4, dropH, 0.25);
    }

    // Stream LOD0 spatial-hash colliders (replacing any prior colliders for this cell)
    const colKey = `chunk:${res.key}`;
    this.spatialHash.removeCell(colKey);
    if (res.lod === 0 && res.colliderCount > 0) {
      for (let i = 0; i < res.colliderCount; i++) {
        this.spatialHash.addCircle(
          {
            x: res.colliders[i * 3],
            z: res.colliders[i * 3 + 1],
            radius: res.colliders[i * 3 + 2],
          },
          colKey
        );
      }
    }

    slot.root.enabled = true;
    this.completedGenerations++;
  }

  private uploadInstancing(
    vb: pc.VertexBuffer,
    src: Float32Array,
    count: number,
    meshInstances: pc.MeshInstance[],
    entities: pc.Entity[]
  ): void {
    const active = count > 0;
    for (const e of entities) e.enabled = active;
    if (!active) return;

    const dst = new Float32Array(vb.lock() as ArrayBuffer);
    const floats = Math.min(dst.length, count * 16);
    dst.set(src.subarray(0, floats), 0);
    vb.unlock();

    for (const mi of meshInstances) {
      const instData = mi.instancingData as { count: number } | null;
      if (instData) instData.count = count;
    }
  }

  getStats(): StreamingStatsSnapshot {
    const origin = this.planner.getOrigin();
    let slotsUsed = 0;
    for (const s of this.pool) if (s.inUse) slotsUsed++;
    return {
      worldAreaKm2: this.planner.config.worldAreaKm2,
      sideMeters: this.planner.sideMeters,
      totalCells: this.planner.totalCells,
      activeChunks: this.activeSlots.size,
      pooledSlotsUsed: slotsUsed,
      pooledSlotsTotal: this.pool.length,
      workerPending: this.pendingRequests.size + this.queuedSpecs.size,
      completedGenerations: this.completedGenerations,
      poolReuses: this.poolReuses,
      originRebases: this.planner.getOriginRebaseCount(),
      originX: origin.x,
      originZ: origin.z,
    };
  }

  dispose(): void {
    this.disposed = true;
    this.worker?.terminate();
    this.worker = null;
    this.districtManager.dispose();
    for (const [key] of this.activeSlots) {
      this.releaseCell(key);
    }
    this.pendingRequests.clear();
    this.queuedSpecs.clear();
  }
}
