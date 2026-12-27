import * as pc from 'playcanvas';
import { Vec3Like } from '../types';
import { ResourceRegistry } from '../graphics/ResourceRegistry';
import { ProceduralTextureLibrary } from '../textures/ProceduralTextures';
import { SpatialHashGrid } from './SpatialHash';
import {
  COURTYARD_Y,
  WATER_LEVEL,
  getPathCenterX,
  getPathElevation,
  getTerrainHeight,
} from './TerrainMath';

export interface LanternSystem {
  update: (time: number, intensityMultiplier: number, camPos: Vec3Like) => void;
}

interface LanternAnchor {
  pos: Vec3Like;
  phase: number;
  range: number;
}

/**
 * Builds carved mossy stone lanterns (Tachi-gata & Yukimi-dōrō) with flickering warm
 * fireboxes and a 4-light dynamic PointLight pool attached to the 4 nearest lanterns.
 */
export function buildStoneLanterns(
  app: pc.Application,
  textures: ProceduralTextureLibrary,
  registry: ResourceRegistry,
  spatialHash: SpatialHashGrid
): LanternSystem {
  const stoneMat = registry.trackMaterial(new pc.StandardMaterial());
  stoneMat.diffuseMap = textures.mossyGranite.map;
  stoneMat.normalMap = textures.mossyGranite.normalMap;
  stoneMat.glossMap = textures.mossyGranite.roughnessMap;
  stoneMat.glossInvert = true;
  stoneMat.gloss = 0.9;
  stoneMat.update();

  const flameMat = registry.trackMaterial(new pc.StandardMaterial());
  flameMat.diffuse = new pc.Color(1.0, 0.85, 0.55);
  flameMat.emissive = new pc.Color(1.0, 0.65, 0.24);
  flameMat.emissiveIntensity = 1.8;
  flameMat.update();

  const placements: Array<{ x: number; z: number; yOverride?: number; style: 'tachi' | 'yukimi'; range: number }> = [
    { x: -4.1, z: 38.4, style: 'tachi', range: 14 },
    { x: 4.1, z: 38.4, style: 'tachi', range: 14 },
    { x: -2.9, z: 28.6, style: 'tachi', range: 13 },
    { x: 2.9, z: 28.6, style: 'tachi', range: 13 },
    { x: -7.2, z: 22.8, yOverride: WATER_LEVEL + 0.12, style: 'yukimi', range: 13 },
    { x: 9.8, z: 20.5, yOverride: WATER_LEVEL + 0.15, style: 'yukimi', range: 13 },
    { x: -2.85, z: 15.0, style: 'tachi', range: 13 },
    { x: 2.85, z: 15.0, style: 'tachi', range: 13 },
    { x: getPathCenterX(6.5) - 2.65, z: 6.5, yOverride: getPathElevation(6.5), style: 'tachi', range: 12 },
    { x: getPathCenterX(1.0) + 2.65, z: 1.0, yOverride: getPathElevation(1.0), style: 'tachi', range: 12 },
    { x: getPathCenterX(-4.5) - 2.65, z: -4.5, yOverride: getPathElevation(-4.5), style: 'tachi', range: 12 },
    { x: getPathCenterX(-10.5) + 2.65, z: -10.5, yOverride: getPathElevation(-10.5), style: 'tachi', range: 12 },
    { x: -3.2, z: -17.5, yOverride: COURTYARD_Y, style: 'tachi', range: 15 },
    { x: 3.2, z: -17.5, yOverride: COURTYARD_Y, style: 'tachi', range: 15 },
    { x: -5.2, z: -24.2, yOverride: COURTYARD_Y, style: 'tachi', range: 16 },
    { x: 5.2, z: -24.2, yOverride: COURTYARD_Y, style: 'tachi', range: 16 },
    { x: -9.6, z: -28.0, yOverride: COURTYARD_Y, style: 'tachi', range: 14 },
    { x: 9.6, z: -28.0, yOverride: COURTYARD_Y, style: 'tachi', range: 14 },
  ];

  const anchors: LanternAnchor[] = [];

  const addPart = (
    parent: pc.Entity,
    type: 'box' | 'cylinder' | 'cone' | 'sphere',
    mat: pc.Material,
    sx: number,
    sy: number,
    sz: number,
    y: number
  ) => {
    const e = new pc.Entity();
    e.addComponent('render', { type, material: mat, castShadows: false, receiveShadows: true });
    e.setLocalScale(sx, sy, sz);
    e.setLocalPosition(0, y, 0);
    parent.addChild(e);
  };

  placements.forEach((p, idx) => {
    const y = p.yOverride !== undefined ? p.yOverride : getTerrainHeight(p.x, p.z);
    const l = new pc.Entity(`Lantern_${idx}`);
    l.setPosition(p.x, y, p.z);
    l.setEulerAngles(0, (idx * 63) % 360, 0);

    if (p.style === 'tachi') {
      addPart(l, 'cylinder', stoneMat, 0.92, 0.55, 0.92, 0.1);
      addPart(l, 'cylinder', stoneMat, 0.34, 1.05, 0.34, 0.88);
      addPart(l, 'cylinder', stoneMat, 0.72, 0.22, 0.72, 1.48);
      addPart(l, 'box', flameMat, 0.32, 0.36, 0.32, 1.80);
      addPart(l, 'cone', stoneMat, 1.15, 0.34, 1.15, 2.16);
      addPart(l, 'sphere', stoneMat, 0.22, 0.28, 0.22, 2.38);
      spatialHash.addCircle({ x: p.x, z: p.z, radius: 0.46 }, 'core');
      anchors.push({ pos: { x: p.x, y: y + 1.85, z: p.z }, phase: idx * 2.17, range: p.range });
    } else {
      addPart(l, 'sphere', stoneMat, 1.4, 0.7, 1.3, -0.1);
      addPart(l, 'cylinder', stoneMat, 0.55, 0.65, 0.55, 0.48);
      addPart(l, 'box', flameMat, 0.34, 0.34, 0.34, 1.03);
      addPart(l, 'cone', stoneMat, 1.45, 0.28, 1.45, 1.34);
      anchors.push({ pos: { x: p.x, y: y + 1.1, z: p.z }, phase: idx * 2.17, range: p.range });
    }
    app.root.addChild(l);
  });

  // 4-light dynamic pool
  const lightPool: pc.Entity[] = [];
  for (let i = 0; i < 4; i++) {
    const pt = new pc.Entity(`PooledLanternLight_${i}`);
    pt.addComponent('light', {
      type: 'point',
      color: new pc.Color(1.0, 0.60, 0.24),
      intensity: 2.4,
      range: 15,
      castShadows: false,
    });
    app.root.addChild(pt);
    lightPool.push(pt);
  }

  const ranked = anchors.map((_, i) => i);

  return {
    update: (time: number, intensityMultiplier: number, camPos: Vec3Like) => {
      flameMat.emissiveIntensity = 0.9 + intensityMultiplier * 1.45;

      ranked.sort((a, b) => {
        const pa = anchors[a].pos;
        const pb = anchors[b].pos;
        const da = (pa.x - camPos.x) ** 2 + (pa.z - camPos.z) ** 2;
        const db = (pb.x - camPos.x) ** 2 + (pb.z - camPos.z) ** 2;
        return da - db;
      });

      for (let i = 0; i < lightPool.length; i++) {
        const anchor = anchors[ranked[i]];
        const pt = lightPool[i];
        if (!anchor || !pt.light) continue;
        const flicker =
          0.88 +
          0.07 * Math.sin(time * 6.3 + anchor.phase) +
          0.05 * Math.sin(time * 13.7 + anchor.phase * 1.9);
        pt.setLocalPosition(anchor.pos.x, anchor.pos.y, anchor.pos.z);
        pt.light.range = anchor.range;
        pt.light.intensity = 2.9 * intensityMultiplier * flicker;
      }
    },
  };
}
