import * as pc from 'playcanvas';
import { ResourceRegistry } from '../graphics/ResourceRegistry';
import { applyMultilayerTerrainShader, updateTerrainShaderWeather } from '../graphics/TerrainPbrShader';
import { ProceduralTextureLibrary } from '../textures/ProceduralTextures';
import {
  CORE_WORLD_SIZE,
  COURTYARD_Y,
  STAIR_Z_END,
  WATER_LEVEL,
  getCourtyardMask,
  getPathCenterX,
  getPondMask,
  getTerrainHeight,
} from './TerrainMath';
import { clamp, fbm2D, lerp, smoothstep } from '../utils/Noise';

/**
 * Builds the sculpted core mountainside terrain with moody forest vertex coloring,
 * courtyard raked gravel pad, and distant alpine mountain ring.
 */
export interface CoreTerrainHandle {
  applyEnvironment: (wetness: number, snowAcc: number) => void;
}

export function buildCoreTerrain(
  app: pc.Application,
  textures: ProceduralTextureLibrary,
  registry: ResourceRegistry
): CoreTerrainHandle {
  const device = app.graphicsDevice;

  // 1. Main Sculpted Mountain Terrain (240m x 240m, 128x128 grid)
  const segs = 128;
  const vertsPerRow = segs + 1;
  const vertCount = vertsPerRow * vertsPerRow;
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 4);
  const uvs = new Float32Array(vertCount * 2);
  const indices = new Uint32Array(segs * segs * 6);

  for (let iz = 0; iz <= segs; iz++) {
    for (let ix = 0; ix <= segs; ix++) {
      const i = iz * vertsPerRow + ix;
      const x = (ix / segs - 0.5) * CORE_WORLD_SIZE;
      const z = (iz / segs - 0.5) * CORE_WORLD_SIZE;
      const y = getTerrainHeight(x, z);

      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      uvs[i * 2] = (ix / segs) * 24;
      uvs[i * 2 + 1] = (iz / segs) * 24;

      const n1 = fbm2D(x * 0.08 + 4.1, z * 0.08 - 2.3, 3, 2.0, 0.5, 55);
      const n2 = fbm2D(x * 0.05 - 9.2, z * 0.05 + 6.4, 3, 2.0, 0.5, 173);

      // Rich moody forest floor palette matching original Three.js tone
      let r = lerp(0.16, 0.14, smoothstep(0.3, 0.68, n1));
      let g = lerp(0.13, 0.22, smoothstep(0.3, 0.68, n1));
      let b = lerp(0.09, 0.10, smoothstep(0.3, 0.68, n1));

      const aut = smoothstep(0.62, 0.85, n2) * 0.38;
      r = lerp(r, 0.30, aut);
      g = lerp(g, 0.14, aut);
      b = lerp(b, 0.08, aut);

      // Pilgrimage path gravel
      if (z <= 54 && z >= STAIR_Z_END - 1) {
        const dist = Math.abs(x - getPathCenterX(z));
        const pMask = (1.0 - smoothstep(2.0, 3.8, dist)) * 0.65;
        r = lerp(r, 0.42, pMask);
        g = lerp(g, 0.40, pMask);
        b = lerp(b, 0.36, pMask);
      }

      // Courtyard terrace gravel
      const cm = getCourtyardMask(x, z);
      if (cm > 0.05) {
        const t = smoothstep(0.25, 0.75, cm) * 0.82;
        r = lerp(r, 0.45, t);
        g = lerp(g, 0.43, t);
        b = lerp(b, 0.39, t);
      }

      // Dark wet mossy pond bed
      const pm = getPondMask(x, z);
      if (pm > 0.01 || y < WATER_LEVEL + 0.35) {
        const wet = clamp(Math.max(pm, 1.0 - smoothstep(WATER_LEVEL - 0.1, WATER_LEVEL + 0.4, y)) * 0.88, 0, 1);
        r = lerp(r, 0.07, wet);
        g = lerp(g, 0.10, wet);
        b = lerp(b, 0.08, wet);
      }

      colors[i * 4] = r;
      colors[i * 4 + 1] = g;
      colors[i * 4 + 2] = b;
      colors[i * 4 + 3] = 1.0;
    }
  }

  let ptr = 0;
  for (let iz = 0; iz < segs; iz++) {
    for (let ix = 0; ix < segs; ix++) {
      const a = iz * vertsPerRow + ix;
      const b = a + 1;
      const c = a + vertsPerRow;
      const d = c + 1;
      indices[ptr++] = a;
      indices[ptr++] = c;
      indices[ptr++] = b;
      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = d;
    }
  }

  const terrainMesh = registry.trackMesh(new pc.Mesh(device));
  terrainMesh.setPositions(positions);
  terrainMesh.setNormals(pc.calculateNormals(positions, indices));
  terrainMesh.setColors(colors);
  terrainMesh.setUvs(0, uvs);
  terrainMesh.setIndices(indices);
  terrainMesh.update(pc.PRIMITIVE_TRIANGLES);

  const terrainMat = registry.trackMaterial(new pc.StandardMaterial());
  terrainMat.diffuseMap = textures.forestGround.map;
  terrainMat.normalMap = textures.forestGround.normalMap;
  terrainMat.bumpiness = 0.65;
  terrainMat.aoMap = textures.forestGround.roughnessMap;
  terrainMat.aoMapChannel = 'r';
  terrainMat.glossMap = textures.forestGround.roughnessMap;
  terrainMat.glossMapChannel = 'g';
  terrainMat.glossInvert = true;
  terrainMat.gloss = 0.92;
  terrainMat.useMetalness = true;
  terrainMat.metalness = 0.01;
  terrainMat.diffuseVertexColor = true;
  applyMultilayerTerrainShader(terrainMat, device, {
    soil: textures.forestGround.map,
    mossRock: textures.mossyGranite.map,
    cliff: textures.cliffRock.map,
    sand: textures.coastSand.map,
  });

  const tEnt = new pc.Entity('MountainTerrain');
  tEnt.addComponent('render', {
    meshInstances: [new pc.MeshInstance(terrainMesh, terrainMat)],
    castShadows: false,
    receiveShadows: true,
  });
  app.root.addChild(tEnt);

  // 1b. Natural ground clutter: GPU-instanced mossy pebbles/stones & exposed cedar roots (2 draw calls total, no shadow overhead)
  const instFmt = pc.VertexFormat.getDefaultInstancingFormat(device);
  const clutterRockMat = registry.trackMaterial(new pc.StandardMaterial());
  clutterRockMat.diffuseMap = textures.mossyGranite.map;
  clutterRockMat.normalMap = textures.mossyGranite.normalMap;
  clutterRockMat.aoMap = textures.mossyGranite.roughnessMap;
  clutterRockMat.aoMapChannel = 'r';
  clutterRockMat.glossMap = textures.mossyGranite.roughnessMap;
  clutterRockMat.glossMapChannel = 'g';
  clutterRockMat.glossInvert = true;
  clutterRockMat.gloss = 0.85;
  clutterRockMat.update();

  const rockCount = 120;
  const rockData = new Float32Array(rockCount * 16);
  const m4 = new pc.Mat4();
  const p3 = new pc.Vec3();
  const q4 = new pc.Quat();
  const s3 = new pc.Vec3();
  for (let i = 0; i < rockCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const rx = side * (3.6 + ((i * 37) % 100) * 0.42);
    const rz = -42 + ((i * 53) % 110);
    const ry = getTerrainHeight(rx, rz);
    const sx = 0.28 + ((i * 17) % 10) * 0.07;
    const sy = 0.16 + ((i * 13) % 8) * 0.04;
    const sz = 0.25 + ((i * 23) % 10) * 0.06;
    p3.set(rx, ry + sy * 0.25, rz);
    q4.setFromEulerAngles(((i * 19) % 24) - 12, (i * 47) % 360, ((i * 11) % 20) - 10);
    s3.set(sx, sy, sz);
    m4.setTRS(p3, q4, s3);
    rockData.set(m4.data, i * 16);
  }
  const rockMesh = registry.trackMesh(
    pc.Mesh.fromGeometry(device, new pc.SphereGeometry({ radius: 0.5, latitudeBands: 6, longitudeBands: 8 }))
  );
  const rockVb = registry.trackVertexBuffer(
    new pc.VertexBuffer(device, instFmt, rockCount, { usage: pc.BUFFER_STATIC, data: rockData.buffer as ArrayBuffer })
  );
  const rockMi = new pc.MeshInstance(rockMesh, clutterRockMat);
  rockMi.cull = false;
  rockMi.setInstancing(rockVb);
  const rockEnt = new pc.Entity('NaturalRockClutter');
  rockEnt.addComponent('render', { meshInstances: [rockMi], castShadows: false, receiveShadows: true });
  app.root.addChild(rockEnt);

  const rootMat = registry.trackMaterial(new pc.StandardMaterial());
  rootMat.diffuseMap = textures.cedarBark.map;
  rootMat.normalMap = textures.cedarBark.normalMap;
  rootMat.aoMap = textures.cedarBark.roughnessMap;
  rootMat.aoMapChannel = 'r';
  rootMat.glossMap = textures.cedarBark.roughnessMap;
  rootMat.glossMapChannel = 'g';
  rootMat.glossInvert = true;
  rootMat.gloss = 0.72;
  rootMat.update();

  const rootCount = 36;
  const rootData = new Float32Array(rootCount * 16);
  for (let i = 0; i < rootCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const rx = side * (5.2 + ((i * 29) % 40) * 0.75);
    const rz = -34 + ((i * 41) % 88);
    const ry = getTerrainHeight(rx, rz);
    p3.set(rx, ry + 0.08, rz);
    q4.setFromEulerAngles(82, (i * 67) % 360, 0);
    s3.set(0.18 + (i % 3) * 0.05, 1.8 + (i % 4) * 0.55, 0.16);
    m4.setTRS(p3, q4, s3);
    rootData.set(m4.data, i * 16);
  }
  const rootMesh = registry.trackMesh(
    pc.Mesh.fromGeometry(device, new pc.CylinderGeometry({ radius: 0.5, height: 1.0, capSegments: 6 }))
  );
  const rootVb = registry.trackVertexBuffer(
    new pc.VertexBuffer(device, instFmt, rootCount, { usage: pc.BUFFER_STATIC, data: rootData.buffer as ArrayBuffer })
  );
  const rootMi = new pc.MeshInstance(rootMesh, rootMat);
  rootMi.cull = false;
  rootMi.setInstancing(rootVb);
  const rootEnt = new pc.Entity('NaturalExposedRoots');
  rootEnt.addComponent('render', { meshInstances: [rootMi], castShadows: false, receiveShadows: true });
  app.root.addChild(rootEnt);

  // 2. Courtyard raked gravel / stone paver disc
  const gravelMat = registry.trackMaterial(new pc.StandardMaterial());
  gravelMat.diffuseMap = textures.courtyardGravel.map;
  gravelMat.normalMap = textures.courtyardGravel.normalMap;
  gravelMat.bumpiness = 0.55;
  gravelMat.aoMap = textures.courtyardGravel.roughnessMap;
  gravelMat.aoMapChannel = 'r';
  gravelMat.glossMap = textures.courtyardGravel.roughnessMap;
  gravelMat.glossMapChannel = 'g';
  gravelMat.glossInvert = true;
  gravelMat.gloss = 0.88;
  gravelMat.diffuseMapTiling = new pc.Vec2(10, 10);
  gravelMat.normalMapTiling = new pc.Vec2(10, 10);
  gravelMat.aoMapTiling = new pc.Vec2(10, 10);
  gravelMat.glossMapTiling = new pc.Vec2(10, 10);
  gravelMat.update();

  const gravelPad = new pc.Entity('CourtyardGravelPad');
  gravelPad.addComponent('render', {
    type: 'cylinder',
    material: gravelMat,
    castShadows: false,
    receiveShadows: true,
  });
  gravelPad.setLocalScale(29, 0.04, 29);
  gravelPad.setPosition(0, COURTYARD_Y + 0.01, -28.0);
  app.root.addChild(gravelPad);

  // Subtle rain puddle overlay disc on courtyard & entrance path (fades in with wetness)
  const puddleMat = registry.trackMaterial(new pc.StandardMaterial());
  puddleMat.diffuse = new pc.Color(0.10, 0.16, 0.20);
  puddleMat.normalMap = textures.waterNormal;
  puddleMat.normalMapTiling = new pc.Vec2(6, 6);
  puddleMat.useMetalness = true;
  puddleMat.metalness = 0.45;
  puddleMat.gloss = 0.96;
  puddleMat.opacity = 0.0;
  puddleMat.blendType = pc.BLEND_NORMAL;
  puddleMat.depthWrite = false;
  puddleMat.update();

  const puddleDisc = new pc.Entity('RainPuddles');
  puddleDisc.addComponent('render', { type: 'cylinder', material: puddleMat, castShadows: false, receiveShadows: false });
  puddleDisc.setLocalScale(18, 0.02, 18);
  puddleDisc.setPosition(0, COURTYARD_Y + 0.035, -24.5);
  puddleDisc.enabled = false;
  app.root.addChild(puddleDisc);

  let lastWet = -1;
  let lastSnow = -1;

  return {
    applyEnvironment: (wetness: number, snowAcc: number) => {
      if (Math.abs(wetness - lastWet) < 0.03 && Math.abs(snowAcc - lastSnow) < 0.03) return;
      lastWet = wetness;
      lastSnow = snowAcc;

      // Wet rain glossiness + snow accumulation albedo/emissive blend + shader uniforms
      updateTerrainShaderWeather(terrainMat, device, wetness, snowAcc);
      terrainMat.metalness = 0.01 + wetness * 0.22;
      terrainMat.gloss = 0.35 + wetness * 0.60 + snowAcc * 0.12;
      terrainMat.diffuse.set(1.0 + snowAcc * 0.35, 1.0 + snowAcc * 0.38, 1.0 + snowAcc * 0.44);
      terrainMat.emissive.set(snowAcc * 0.16, snowAcc * 0.18, snowAcc * 0.22);
      terrainMat.update();

      gravelMat.gloss = 0.35 + wetness * 0.60 + snowAcc * 0.12;
      gravelMat.diffuse.set(1.0 + snowAcc * 0.45, 1.0 + snowAcc * 0.48, 1.0 + snowAcc * 0.55);
      gravelMat.emissive.set(snowAcc * 0.26, snowAcc * 0.28, snowAcc * 0.32);
      gravelMat.update();

      puddleDisc.enabled = wetness > 0.15 && snowAcc < 0.4;
      if (puddleDisc.enabled) {
        puddleMat.opacity = clamp((wetness - 0.15) * 0.48, 0, 0.42);
        puddleMat.update();
      }
    },
  };
}
