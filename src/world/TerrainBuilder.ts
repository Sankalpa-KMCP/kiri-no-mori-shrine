import * as pc from 'playcanvas';
import { ResourceRegistry } from '../graphics/ResourceRegistry';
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
export function buildCoreTerrain(
  app: pc.Application,
  textures: ProceduralTextureLibrary,
  registry: ResourceRegistry
): void {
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
  terrainMat.bumpiness = 0.35;
  terrainMat.glossMap = textures.forestGround.roughnessMap;
  terrainMat.glossInvert = true;
  terrainMat.gloss = 0.92;
  terrainMat.useMetalness = true;
  terrainMat.metalness = 0.01;
  terrainMat.diffuseVertexColor = true;
  terrainMat.update();

  const tEnt = new pc.Entity('MountainTerrain');
  tEnt.addComponent('render', {
    meshInstances: [new pc.MeshInstance(terrainMesh, terrainMat)],
    castShadows: false,
    receiveShadows: true,
  });
  app.root.addChild(tEnt);

  // 2. Courtyard raked gravel disc
  const gravelMat = registry.trackMaterial(new pc.StandardMaterial());
  gravelMat.diffuseMap = textures.courtyardGravel.map;
  gravelMat.normalMap = textures.courtyardGravel.normalMap;
  gravelMat.glossMap = textures.courtyardGravel.roughnessMap;
  gravelMat.glossInvert = true;
  gravelMat.gloss = 0.92;
  gravelMat.diffuseMapTiling = new pc.Vec2(8, 8);
  gravelMat.normalMapTiling = new pc.Vec2(8, 8);
  gravelMat.glossMapTiling = new pc.Vec2(8, 8);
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

  // 3. Distant Alpine Mountain Ring (125m to 310m)
  const radSegs = 72;
  const rPos: number[] = [];
  const rIdx: number[] = [];
  const innerR = 122;
  const outerR = 310;
  for (let ring = 0; ring <= 6; ring++) {
    const t = ring / 6;
    const rad = lerp(innerR, outerR, t);
    for (let s = 0; s <= radSegs; s++) {
      const a = (s / radSegs) * Math.PI * 2;
      const x = Math.cos(a) * rad;
      const z = Math.sin(a) * rad;
      const northBias = 0.72 + 0.65 * clamp(-Math.sin(a), -0.25, 1.0);
      const ridge = Math.sin(a * 5 + 0.8) * 0.5 + 0.5;
      const noise = fbm2D(x * 0.01, z * 0.01, 3, 2.0, 0.5, 808);
      const y = -4 + Math.sin(t * Math.PI * 0.85) * (34 + ridge * 30 + noise * 35) * northBias;
      rPos.push(x, y, z);
    }
  }
  const stride = radSegs + 1;
  for (let ring = 0; ring < 6; ring++) {
    for (let s = 0; s < radSegs; s++) {
      const a = ring * stride + s;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      rIdx.push(a, b, c, b, d, c);
    }
  }
  const posArr = new Float32Array(rPos);
  const idxArr = new Uint32Array(rIdx);
  const distMesh = registry.trackMesh(new pc.Mesh(device));
  distMesh.setPositions(posArr);
  distMesh.setNormals(pc.calculateNormals(posArr, idxArr));
  distMesh.setIndices(idxArr);
  distMesh.update(pc.PRIMITIVE_TRIANGLES);

  const distMat = registry.trackMaterial(new pc.StandardMaterial());
  distMat.diffuse = new pc.Color(0.14, 0.20, 0.18);
  distMat.gloss = 0.05;
  distMat.update();

  const distEnt = new pc.Entity('DistantMountains');
  distEnt.addComponent('render', {
    meshInstances: [new pc.MeshInstance(distMesh, distMat)],
    castShadows: false,
    receiveShadows: false,
  });
  app.root.addChild(distEnt);
}
