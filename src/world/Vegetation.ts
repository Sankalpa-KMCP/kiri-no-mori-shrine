import * as pc from 'playcanvas';
import { SeasonType } from '../types';
import { ResourceRegistry } from '../graphics/ResourceRegistry';
import { applyVertexWind } from '../graphics/WindMaterial';
import { ProceduralTextureLibrary } from '../textures/ProceduralTextures';
import { SpatialHashGrid } from './SpatialHash';
import {
  BRIDGE_Z_NORTH,
  BRIDGE_Z_SOUTH,
  STAIR_Z_END,
  WATER_LEVEL,
  getCourtyardMask,
  getPathCenterX,
  getPondMask,
  getTerrainHeight,
} from './TerrainMath';
import { clamp, mulberry32 } from '../utils/Noise';

export interface VegetationSystem {
  applySeason: (season: SeasonType, snowAcc: number) => void;
  update: (time: number, dt: number) => void;
}

function createCrossedFoliageCardMesh(
  device: pc.GraphicsDevice,
  registry: ResourceRegistry,
  width: number,
  height: number
): pc.Mesh {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const hw = width * 0.5;
  const hh = height * 0.5;
  const angles = [0, Math.PI / 3, (2 * Math.PI) / 3];

  let vOff = 0;
  for (let p = 0; p < angles.length; p++) {
    const ry = angles[p];
    const rx = p === 0 ? -0.35 : 0.28;
    const cosY = Math.cos(ry), sinY = Math.sin(ry);
    const cosX = Math.cos(rx), sinX = Math.sin(rx);
    const corners: Array<[number, number, number, number]> = [
      [-hw, -hh, 0, 1],
      [hw, -hh, 1, 1],
      [hw, hh, 1, 0],
      [-hw, hh, 0, 0],
    ];
    for (const [lx, ly, u, v] of corners) {
      const y1 = ly * cosX;
      const z1 = ly * sinX;
      const wx = lx * cosY + z1 * sinY;
      const wz = -lx * sinY + z1 * cosY;
      positions.push(wx, y1, wz);
      normals.push(0, 1, 0);
      uvs.push(u, v);
    }
    indices.push(vOff, vOff + 1, vOff + 2, vOff, vOff + 2, vOff + 3);
    vOff += 4;
  }

  const mesh = registry.trackMesh(new pc.Mesh(device));
  mesh.setPositions(new Float32Array(positions));
  mesh.setNormals(new Float32Array(normals));
  mesh.setUvs(0, new Float32Array(uvs));
  mesh.setIndices(new Uint32Array(indices));
  mesh.update(pc.PRIMITIVE_TRIANGLES);
  return mesh;
}

/**
 * Builds visual-parity Japanese mountain forest:
 * - Instanced tapered Cedars (Sugi) with multi-tier dark conifer crowns
 * - Hero Autumn Maples (Momiji) with alpha-cutout 7-lobed leaf cluster cards
 * - Swaying Bamboo Groves with alpha-cutout bamboo leaf sprays
 * - Instanced woodland grass tufts & mossy boulders
 */
export function buildVegetation(
  app: pc.Application,
  textures: ProceduralTextureLibrary,
  registry: ResourceRegistry,
  spatialHash: SpatialHashGrid,
  isMobile: boolean
): VegetationSystem {
  const device = app.graphicsDevice;
  const rand = mulberry32(9001);

  const isClear = (x: number, z: number, margin = 0): boolean => {
    if (getPondMask(x, z) > 0.04) return true;
    if (getCourtyardMask(x, z) > 0.56) return true;
    if (Math.abs(x) < 9.5 && z < -23 && z > -39) return true;
    if (z <= 54 && z >= STAIR_Z_END - 2 && Math.abs(x - getPathCenterX(z)) < 4.5 + margin) return true;
    if (z <= BRIDGE_Z_SOUTH + 3 && z >= BRIDGE_Z_NORTH - 3 && Math.abs(x) < 3.6 + margin) return true;
    return false;
  };

  const addInstanced = (
    name: string,
    mesh: pc.Mesh,
    mat: pc.Material,
    transforms: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rx?: number; ry: number; rz?: number }>,
    castShadows: boolean
  ) => {
    if (transforms.length === 0) return;
    const data = new Float32Array(transforms.length * 16);
    const m = new pc.Mat4(), pos = new pc.Vec3(), rot = new pc.Quat(), scl = new pc.Vec3();
    for (let i = 0; i < transforms.length; i++) {
      const t = transforms[i];
      pos.set(t.x, t.y, t.z);
      rot.setFromEulerAngles(t.rx ?? 0, t.ry, t.rz ?? 0);
      scl.set(t.sx, t.sy, t.sz);
      m.setTRS(pos, rot, scl);
      data.set(m.data, i * 16);
    }
    const vb = registry.trackVertexBuffer(
      new pc.VertexBuffer(device, pc.VertexFormat.getDefaultInstancingFormat(device), transforms.length, {
        usage: pc.BUFFER_STATIC,
        data: data.buffer,
      })
    );
    const mi = new pc.MeshInstance(mesh, mat);
    mi.setInstancing(vb);
    const ent = new pc.Entity(name);
    ent.addComponent('render', { meshInstances: [mi], castShadows, receiveShadows: true });
    app.root.addChild(ent);
  };

  // Materials
  const barkMat = registry.trackMaterial(new pc.StandardMaterial());
  barkMat.diffuseMap = textures.cedarBark.map;
  barkMat.normalMap = textures.cedarBark.normalMap;
  barkMat.glossMap = textures.cedarBark.roughnessMap;
  barkMat.glossInvert = true;
  barkMat.gloss = 0.92;
  barkMat.diffuseMapTiling = new pc.Vec2(1, 3);
  barkMat.normalMapTiling = new pc.Vec2(1, 3);
  barkMat.update();

  const cedarCanopyMat = registry.trackMaterial(new pc.StandardMaterial());
  cedarCanopyMat.diffuse = new pc.Color(0.11, 0.21, 0.12);
  cedarCanopyMat.gloss = 0.1;
  applyVertexWind(cedarCanopyMat, device, 0.18);

  const mapleCardMat = registry.trackMaterial(new pc.StandardMaterial());
  mapleCardMat.diffuseMap = textures.mapleFoliageMap;
  mapleCardMat.opacityMap = textures.mapleFoliageMap;
  mapleCardMat.opacityMapChannel = 'a';
  mapleCardMat.alphaTest = 0.42;
  mapleCardMat.cull = pc.CULLFACE_NONE;
  mapleCardMat.gloss = 0.22;
  applyVertexWind(mapleCardMat, device, 0.34);

  const bambooMat = registry.trackMaterial(new pc.StandardMaterial());
  bambooMat.diffuseMap = textures.bambooCulm.map;
  bambooMat.normalMap = textures.bambooCulm.normalMap;
  bambooMat.glossMap = textures.bambooCulm.roughnessMap;
  bambooMat.glossInvert = true;
  bambooMat.gloss = 0.55;
  applyVertexWind(bambooMat, device, 0.22);

  const bambooLeafMat = registry.trackMaterial(new pc.StandardMaterial());
  bambooLeafMat.diffuseMap = textures.bambooLeafMap;
  bambooLeafMat.opacityMap = textures.bambooLeafMap;
  bambooLeafMat.opacityMapChannel = 'a';
  bambooLeafMat.alphaTest = 0.36;
  bambooLeafMat.cull = pc.CULLFACE_NONE;
  bambooLeafMat.gloss = 0.25;
  applyVertexWind(bambooLeafMat, device, 0.38);

  const grassMat = registry.trackMaterial(new pc.StandardMaterial());
  grassMat.diffuse = new pc.Color(0.18, 0.31, 0.14);
  grassMat.cull = pc.CULLFACE_NONE;
  grassMat.gloss = 0.15;
  applyVertexWind(grassMat, device, 0.42);

  // 1. Japanese Cedars (Sugi) with 3-tier conifer silhouette
  const cedarTarget = isMobile ? 120 : 185;
  const cedars: Array<{ x: number; y: number; z: number; s: number; ry: number }> = [];
  let attempts = 0;
  while (cedars.length < cedarTarget && attempts < 4500) {
    attempts++;
    const x = (rand() - 0.5) * 185;
    const z = (rand() - 0.5) * 195;
    if (isClear(x, z, 2.0)) continue;
    let close = false;
    for (const c of cedars) {
      if ((c.x - x) ** 2 + (c.z - z) ** 2 < 20) { close = true; break; }
    }
    if (close) continue;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 0.35) continue;
    const s = 0.85 + rand() * 0.72;
    cedars.push({ x, y, z, s, ry: rand() * 360 });
    if (Math.abs(x) < 50 && z > -55 && z < 52) {
      spatialHash.addCircle({ x, z, radius: 0.45 * s }, 'core');
    }
  }

  const trunkMesh = registry.trackMesh(
    pc.Mesh.fromGeometry(device, new pc.CylinderGeometry({ radius: 0.28, height: 13.0, capSegments: 7 }))
  );
  const coneMesh = registry.trackMesh(
    pc.Mesh.fromGeometry(device, new pc.ConeGeometry({ baseRadius: 2.6, peakRadius: 0, height: 4.2, capSegments: 8 }))
  );

  addInstanced(
    'CedarTrunks',
    trunkMesh,
    barkMat,
    cedars.map((c) => ({ x: c.x, y: c.y + 6.0 * c.s, z: c.z, sx: c.s, sy: c.s, sz: c.s, ry: c.ry })),
    true
  );
  // 3 stacked conifer bough tiers for realistic silhouette
  const tierSpec = [
    { yOff: 6.4, rScl: 1.05 },
    { yOff: 9.0, rScl: 0.82 },
    { yOff: 11.4, rScl: 0.56 },
  ];
  tierSpec.forEach((ts, tIdx) => {
    addInstanced(
      `CedarTier_${tIdx}`,
      coneMesh,
      cedarCanopyMat,
      cedars.map((c) => ({
        x: c.x,
        y: c.y + ts.yOff * c.s,
        z: c.z,
        sx: c.s * ts.rScl,
        sy: c.s,
        sz: c.s * ts.rScl,
        ry: c.ry + tIdx * 45,
      })),
      tIdx === 0
    );
  });

  // 2. Hero Autumn Maples (Momiji) with alpha-cutout crossed leaf cards!
  const heroMaples: Array<{ x: number; z: number; scale: number }> = [
    { x: -6.8, z: 35.5, scale: 1.15 },
    { x: 6.6, z: 34.2, scale: 1.08 },
    { x: -7.8, z: 26.2, scale: 1.22 },
    { x: 9.8, z: 25.5, scale: 1.20 },
    { x: 12.2, z: 19.2, scale: 1.25 },
    { x: -8.4, z: 18.4, scale: 1.10 },
    { x: getPathCenterX(8.0) + 5.2, z: 8.0, scale: 1.10 },
    { x: getPathCenterX(3.0) - 5.4, z: 3.0, scale: 1.14 },
    { x: getPathCenterX(-2.5) + 5.5, z: -2.5, scale: 1.08 },
    { x: getPathCenterX(-8.5) - 5.2, z: -8.5, scale: 1.16 },
    { x: -11.8, z: -21.5, scale: 1.28 },
    { x: 14.2, z: -25.0, scale: 1.18 },
    { x: -12.5, z: -32.0, scale: 1.32 },
    { x: 12.4, z: -31.5, scale: 1.26 },
  ];

  const mapleTrunkMesh = registry.trackMesh(
    pc.Mesh.fromGeometry(device, new pc.CylinderGeometry({ radius: 0.17, height: 3.8, capSegments: 7 }))
  );
  const mapleClusterMesh = createCrossedFoliageCardMesh(device, registry, 2.75, 2.05);
  const mapleTrunks: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number }> = [];
  const mapleCards: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rx: number; ry: number; rz: number }> = [];

  for (const m of heroMaples) {
    const y = getTerrainHeight(m.x, m.z);
    mapleTrunks.push({ x: m.x, y: y + 1.6 * m.scale, z: m.z, sx: m.scale, sy: m.scale, sz: m.scale, ry: rand() * 360 });
    spatialHash.addCircle({ x: m.x, z: m.z, radius: 0.34 * m.scale }, 'core');
    for (let p = 0; p < 7; p++) {
      const pa = (p / 7) * Math.PI * 2 + rand() * 0.45;
      const pr = (p === 0 ? 0.25 : 1.15 + rand() * 0.95) * m.scale;
      const s = (0.9 + rand() * 0.4) * m.scale;
      mapleCards.push({
        x: m.x + Math.cos(pa) * pr,
        y: y + (3.6 + (p === 0 ? 1.0 : rand() * 1.1)) * m.scale,
        z: m.z + Math.sin(pa) * pr,
        sx: s,
        sy: s * 0.85,
        sz: s,
        rx: (rand() - 0.5) * 18,
        ry: rand() * 360,
        rz: (rand() - 0.5) * 18,
      });
    }
  }
  addInstanced('MapleTrunks', mapleTrunkMesh, barkMat, mapleTrunks, true);
  addInstanced('MapleFoliageCards', mapleClusterMesh, mapleCardMat, mapleCards, true);

  // 3. Bamboo Groves with alpha-cutout bamboo leaf fans
  const bambooCulmMesh = registry.trackMesh(
    pc.Mesh.fromGeometry(device, new pc.CylinderGeometry({ radius: 0.08, height: 1.0, capSegments: 6 }))
  );
  const bambooFanMesh = createCrossedFoliageCardMesh(device, registry, 1.8, 1.35);
  const bambooCulms: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number }> = [];
  const bambooFans: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number }> = [];

  for (const [cx, cz, r, cnt] of [[-11.5, 31.0, 4.5, 26], [13.5, 29.5, 4.8, 28], [15.8, 15.0, 4.2, 22]] as Array<[number, number, number, number]>) {
    const n = isMobile ? Math.round(cnt * 0.7) : cnt;
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2;
      const d = Math.sqrt(rand()) * r;
      const bx = cx + Math.cos(a) * d;
      const bz = cz + Math.sin(a) * d;
      if (isClear(bx, bz, 0.4)) continue;
      const by = getTerrainHeight(bx, bz);
      if (by < WATER_LEVEL + 0.15) continue;
      const h = 7.4 + rand() * 5.2;
      const ry = rand() * 360;
      bambooCulms.push({ x: bx, y: by + h * 0.5, z: bz, sx: 1, sy: h, sz: 1, ry });
      bambooFans.push({ x: bx, y: by + h * 0.78, z: bz, sx: 0.9, sy: 0.9, sz: 0.9, ry: ry + 40 });
    }
  }
  addInstanced('BambooCulms', bambooCulmMesh, bambooMat, bambooCulms, false);
  addInstanced('BambooLeaves', bambooFanMesh, bambooLeafMat, bambooFans, false);

  // 4. Instanced Woodland Grass Tufts
  const grassTarget = isMobile ? 600 : 1200;
  const grassMesh = registry.trackMesh(
    pc.Mesh.fromGeometry(device, new pc.ConeGeometry({ baseRadius: 0.065, peakRadius: 0, height: 0.42, capSegments: 3 }))
  );
  const grassItems: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number }> = [];
  attempts = 0;
  while (grassItems.length < grassTarget && attempts < 6000) {
    attempts++;
    const x = (rand() - 0.5) * 95;
    const z = (rand() - 0.5) * 110;
    if (getPondMask(x, z) > 0.01 || getCourtyardMask(x, z) > 0.62) continue;
    if (z <= 47 && z >= STAIR_Z_END - 1 && Math.abs(x - getPathCenterX(z)) < 2.25) continue;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 0.08) continue;
    const s = 0.75 + rand() * 0.8;
    grassItems.push({ x, y: y + 0.24 * s, z, sx: s, sy: s * (0.8 + rand() * 0.4), sz: s, ry: rand() * 360 });
  }
  addInstanced('WoodlandGrass', grassMesh, grassMat, grassItems, false);

  // 5. Drifting Autumn Maple Leaves (dynamic instanced buffer updated smoothly)
  const leafCount = isMobile ? 70 : 120;
  const leafMat = registry.trackMaterial(new pc.StandardMaterial());
  leafMat.diffuse = new pc.Color(0.84, 0.25, 0.14);
  leafMat.cull = pc.CULLFACE_NONE;
  leafMat.gloss = 0.3;
  leafMat.update();

  const leafMesh = registry.trackMesh(
    pc.Mesh.fromGeometry(device, new pc.PlaneGeometry({ halfExtents: new pc.Vec2(0.08, 0.08) }))
  );
  const leafBufData = new Float32Array(leafCount * 16);
  const leafVb = registry.trackVertexBuffer(
    new pc.VertexBuffer(device, pc.VertexFormat.getDefaultInstancingFormat(device), leafCount, {
      usage: pc.BUFFER_DYNAMIC,
      data: leafBufData.buffer,
    })
  );
  const leafMi = new pc.MeshInstance(leafMesh, leafMat);
  leafMi.cull = false;
  leafMi.setInstancing(leafVb);
  const leafEnt = new pc.Entity('DriftingMapleLeaves');
  leafEnt.addComponent('render', { meshInstances: [leafMi], castShadows: false, receiveShadows: false });
  app.root.addChild(leafEnt);

  const leaves = Array.from({ length: leafCount }, (_, i) => {
    const src = heroMaples[i % heroMaples.length];
    const sy = getTerrainHeight(src.x, src.z) + 4.8;
    return {
      ox: src.x + (rand() - 0.5) * 6,
      oy: sy,
      oz: src.z + (rand() - 0.5) * 6,
      x: src.x + (rand() - 0.5) * 7,
      y: sy - rand() * 5.5,
      z: src.z + (rand() - 0.5) * 7,
      vx: 0.24 + rand() * 0.25,
      vy: -(0.35 + rand() * 0.28),
      vz: 0.12 + (rand() - 0.5) * 0.24,
      phase: rand() * Math.PI * 2,
      scale: 0.8 + rand() * 0.5,
    };
  });

  const lm = new pc.Mat4(), lp = new pc.Vec3(), lr = new pc.Quat(), ls = new pc.Vec3();

  return {
    applySeason: (season: SeasonType, snowAcc: number) => {
      // Swap dedicated white-and-pink 5-petal Sakura blossom texture in Spring!
      const nextLeafTex = season === 'spring' ? textures.sakuraFoliageMap : textures.mapleFoliageMap;
      if (mapleCardMat.diffuseMap !== nextLeafTex) {
        mapleCardMat.diffuseMap = nextLeafTex;
        mapleCardMat.opacityMap = nextLeafTex;
      }
      if (season === 'spring') {
        mapleCardMat.diffuse.set(1.0, 0.94, 0.97); // Pure pastel white-pink Sakura blossoms
        mapleCardMat.emissive.set(0.18, 0.12, 0.15);
        grassMat.diffuse.set(0.22, 0.42, 0.18);
        cedarCanopyMat.diffuse.set(0.13, 0.25, 0.14);
      } else if (season === 'summer') {
        mapleCardMat.diffuse.set(0.28, 0.56, 0.24); // Lush emerald summer leaves
        mapleCardMat.emissive.set(0.02, 0.05, 0.02);
        grassMat.diffuse.set(0.16, 0.36, 0.14);
        cedarCanopyMat.diffuse.set(0.10, 0.22, 0.11);
      } else if (season === 'winter') {
        mapleCardMat.diffuse.set(0.86, 0.90, 0.96); // Frost-dusted winter branches
        mapleCardMat.emissive.set(0.14, 0.16, 0.20);
        grassMat.diffuse.set(0.76, 0.80, 0.86);
        cedarCanopyMat.diffuse.set(0.46, 0.54, 0.56);
      } else {
        // Autumn Momiji default
        mapleCardMat.diffuse.set(1.0, 1.0, 1.0);
        mapleCardMat.emissive.set(0.0, 0.0, 0.0);
        grassMat.diffuse.set(0.18, 0.31, 0.14);
        cedarCanopyMat.diffuse.set(0.11 + snowAcc * 0.3, 0.21 + snowAcc * 0.3, 0.12 + snowAcc * 0.35);
      }
      mapleCardMat.update();
      grassMat.update();
      cedarCanopyMat.update();
    },
    update: (time: number, dt: number) => {
      // Gentle mountain breeze foliage sway on maple leaves & bamboo canopies
      const windX = Math.sin(time * 1.35) * 0.014;
      const windY = Math.cos(time * 0.95) * 0.008;
      mapleCardMat.diffuseMapOffset.x = windX;
      mapleCardMat.diffuseMapOffset.y = windY;
      bambooLeafMat.diffuseMapOffset.x = -windX * 1.15;
      bambooLeafMat.diffuseMapOffset.y = windY;

      const cDt = clamp(dt, 0, 0.05);
      for (let i = 0; i < leaves.length; i++) {
        const l = leaves[i];
        l.x += (l.vx + Math.sin(time * 1.1 + l.phase) * 0.32) * cDt;
        l.y += l.vy * cDt;
        l.z += (l.vz + Math.cos(time * 0.9 + l.phase) * 0.25) * cDt;
        const gy = Math.max(getTerrainHeight(l.x, l.z), WATER_LEVEL);
        if (l.y < gy + 0.06) {
          l.x = l.ox + Math.sin(time + i) * 2.0;
          l.y = l.oy;
          l.z = l.oz + Math.cos(time * 0.7 + i) * 2.0;
        }
        lp.set(l.x, l.y, l.z);
        lr.setFromEulerAngles((time * 70 + i * 33) % 360, (time * 95 + i * 47) % 360, 0);
        ls.set(l.scale, l.scale, l.scale);
        lm.setTRS(lp, lr, ls);
        leafBufData.set(lm.data, i * 16);
      }
      const locked = new Float32Array(leafVb.lock() as ArrayBuffer);
      locked.set(leafBufData);
      leafVb.unlock();
    },
  };
}
