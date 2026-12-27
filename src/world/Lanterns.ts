import * as THREE from 'three';
import { CircleCollider } from '../types';
import { TextureLibrary } from '../textures/ProceduralTextures';
import {
  COURTYARD_Y,
  WATER_LEVEL,
  getPathCenterX,
  getPathElevation,
  getTerrainHeight,
} from './Terrain';

export interface LanternSystem {
  group: THREE.Group;
  colliders: CircleCollider[];
  update: (time: number, intensityMultiplier: number, cameraPos?: THREE.Vector3) => void;
}

interface LanternNode {
  pos: THREE.Vector3;
  flameMat: THREE.MeshBasicMaterial;
  halo: THREE.Sprite;
  phase: number;
  lightRange: number;
}

/**
 * Builds carved moss-covered stone lanterns (Tachi-gata tōrō along the stairs & courtyard,
 * plus Yukimi-dōrō snow-viewing lanterns by the koi pond) with warm gently flickering light.
 *
 * Uses a smart 4-light dynamic pool attached to the 4 nearest lanterns to the camera so
 * every lantern casts warm light as you approach while keeping GPU fragment cost very low.
 */
export function buildStoneLanterns(
  textures: TextureLibrary,
  extraLightAnchors: THREE.Vector3[] = []
): LanternSystem {
  const group = new THREE.Group();
  group.name = 'StoneLanterns';

  const colliders: CircleCollider[] = [];
  const lanterns: LanternNode[] = [];

  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.mossyGranite.map,
    normalMap: textures.mossyGranite.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: textures.mossyGranite.roughnessMap,
    aoMap: textures.mossyGranite.aoMap,
    roughness: 0.92,
    metalness: 0.02,
  });

  const haloTex = createGlowHaloTexture();

  const placements: Array<{
    x: number;
    z: number;
    yOverride?: number;
    style: 'tachi' | 'yukimi';
    lightRange?: number;
  }> = [
    // South Mountain Village Avenue
    { x: -4.8, z: 98.0, style: 'tachi', lightRange: 15 },
    { x: 4.8, z: 98.0, style: 'tachi', lightRange: 15 },
    { x: -4.8, z: 74.0, style: 'tachi', lightRange: 15 },
    { x: 4.8, z: 74.0, style: 'tachi', lightRange: 15 },
    { x: -4.6, z: 54.0, style: 'tachi', lightRange: 14 },
    { x: 4.6, z: 54.0, style: 'tachi', lightRange: 14 },

    // Flanking Grand Entrance Torii
    { x: -4.1, z: 38.4, style: 'tachi', lightRange: 14 },
    { x: 4.1, z: 38.4, style: 'tachi', lightRange: 14 },

    // Flanking south bridge approach
    { x: -2.9, z: 28.6, style: 'tachi', lightRange: 13 },
    { x: 2.9, z: 28.6, style: 'tachi', lightRange: 13 },

    // Yukimi-dōrō snow-viewing lanterns resting on mossy pond shore
    { x: -7.2, z: 22.8, yOverride: WATER_LEVEL + 0.12, style: 'yukimi', lightRange: 13 },
    { x: 9.8, z: 20.5, yOverride: WATER_LEVEL + 0.15, style: 'yukimi', lightRange: 13 },

    // North bridge landing / stair entrance
    { x: -2.85, z: 15.0, style: 'tachi', lightRange: 13 },
    { x: 2.85, z: 15.0, style: 'tachi', lightRange: 13 },

    // Winding along the stone staircase
    { x: getPathCenterX(6.5) - 2.65, z: 6.5, yOverride: getPathElevation(6.5), style: 'tachi', lightRange: 12 },
    { x: getPathCenterX(1.0) + 2.65, z: 1.0, yOverride: getPathElevation(1.0), style: 'tachi', lightRange: 12 },
    { x: getPathCenterX(-4.5) - 2.65, z: -4.5, yOverride: getPathElevation(-4.5), style: 'tachi', lightRange: 12 },
    { x: getPathCenterX(-10.5) + 2.65, z: -10.5, yOverride: getPathElevation(-10.5), style: 'tachi', lightRange: 12 },

    // Framing the Shrine Courtyard & Haiden pavilion
    { x: -3.2, z: -17.5, yOverride: COURTYARD_Y, style: 'tachi', lightRange: 15 },
    { x: 3.2, z: -17.5, yOverride: COURTYARD_Y, style: 'tachi', lightRange: 15 },
    { x: -5.2, z: -24.2, yOverride: COURTYARD_Y, style: 'tachi', lightRange: 16 },
    { x: 5.2, z: -24.2, yOverride: COURTYARD_Y, style: 'tachi', lightRange: 16 },
    { x: -9.6, z: -28.0, yOverride: COURTYARD_Y, style: 'tachi', lightRange: 14 },
    { x: 9.6, z: -28.0, yOverride: COURTYARD_Y, style: 'tachi', lightRange: 14 },

    // West Bamboo Trail, Waterfall Teahouse, Hot Springs & Zen Hermitage
    { x: -11.5, z: 14.8, style: 'tachi', lightRange: 12 },
    { x: -18.2, z: 15.6, style: 'yukimi', lightRange: 13 },
    { x: -50.0, z: 17.5, style: 'yukimi', lightRange: 14 },
    { x: -55.5, z: 2.5, style: 'tachi', lightRange: 14 },

    // East Inari Grove, Treasure Hall, Zen Garden & Bell Tower
    { x: 18.8, z: -20.5, style: 'tachi', lightRange: 12 },
    { x: 24.4, z: -20.2, style: 'tachi', lightRange: 13 },
    { x: 51.8, z: -25.4, style: 'tachi', lightRange: 15 },
    { x: 51.8, z: -18.6, style: 'tachi', lightRange: 15 },
    { x: 52.0, z: -3.5, style: 'tachi', lightRange: 14 },
    { x: 48.0, z: -42.5, style: 'tachi', lightRange: 14 },

    // North Summit Terrace (Pagoda, Overlook & Sacred Cedar)
    { x: -5.4, z: -51.5, style: 'tachi', lightRange: 15 },
    { x: 5.4, z: -51.5, style: 'tachi', lightRange: 15 },
    { x: -10.5, z: -50.8, style: 'tachi', lightRange: 15 },

    // Far North Alpine Sky-Staircase & Cloud-Peak Honden
    { x: -3.2, z: -76.0, style: 'tachi', lightRange: 14 },
    { x: 3.2, z: -76.0, style: 'tachi', lightRange: 14 },
    { x: -4.8, z: -96.5, style: 'tachi', lightRange: 16 },
    { x: 4.8, z: -96.5, style: 'tachi', lightRange: 16 },
  ];

  placements.forEach((p, idx) => {
    const y = p.yOverride !== undefined ? p.yOverride : getTerrainHeight(p.x, p.z);
    const flameMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffbe66'),
    });

    const lanternObj =
      p.style === 'tachi'
        ? createTachiGataLantern(stoneMat, flameMat)
        : createYukimiLantern(stoneMat, flameMat);

    lanternObj.position.set(p.x, y, p.z);
    lanternObj.rotation.y = (idx * 1.1) % (Math.PI * 2);
    group.add(lanternObj);

    const flameHeight = p.style === 'tachi' ? 1.82 : 1.05;

    const haloMat = new THREE.SpriteMaterial({
      map: haloTex,
      color: new THREE.Color('#ff9d3b'),
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const halo = new THREE.Sprite(haloMat);
    halo.position.set(p.x, y + flameHeight, p.z);
    halo.scale.set(1.5, 1.5, 1.5);
    group.add(halo);

    lanterns.push({
      pos: new THREE.Vector3(p.x, y + flameHeight + 0.08, p.z),
      flameMat,
      halo,
      phase: idx * 2.17,
      lightRange: p.lightRange ?? 13,
    });

    if (p.style === 'tachi') {
      colliders.push({ x: p.x, z: p.z, radius: 0.46 });
    }
  });

  // Combine outdoor lanterns and warm interior building anchors into the 4-light dynamic pool
  const poolCandidates: Array<{ pos: THREE.Vector3; phase: number; range: number; isInterior: boolean }> = [
    ...lanterns.map((l) => ({ pos: l.pos, phase: l.phase, range: l.lightRange, isInterior: false })),
    ...extraLightAnchors.map((pos, idx) => ({ pos, phase: idx * 1.7, range: 16, isInterior: true })),
  ];

  // Pooled dynamic PointLights (4 nearest lanterns/interiors to the camera)
  const POOL_SIZE = 4;
  const lightPool: THREE.PointLight[] = [];
  for (let i = 0; i < POOL_SIZE; i++) {
    const pt = new THREE.PointLight('#ff9a3c', 2.4, 15, 1.7);
    pt.castShadow = false;
    group.add(pt);
    lightPool.push(pt);
  }

  const warmLow = new THREE.Color('#ff8c2e');
  const warmHigh = new THREE.Color('#ffe0a3');
  const rankedIndices = poolCandidates.map((_, i) => i);

  const update = (time: number, intensityMultiplier: number, cameraPos?: THREE.Vector3) => {
    // Update all firebox emissives & glow halos
    for (let i = 0; i < lanterns.length; i++) {
      const l = lanterns[i];
      const flicker =
        0.88 +
        0.07 * Math.sin(time * 6.3 + l.phase) +
        0.05 * Math.sin(time * 13.7 + l.phase * 1.9);
      const strength = intensityMultiplier * flicker;

      const t = Math.min(1, 0.35 + strength * 0.35);
      l.flameMat.color.copy(warmLow).lerp(warmHigh, t);

      const haloMat = l.halo.material as THREE.SpriteMaterial;
      haloMat.opacity = Math.min(0.84, 0.14 + strength * 0.34);
      const s = 1.15 + strength * 0.48;
      l.halo.scale.set(s, s, s);
    }

    // Assign the 4 pooled PointLights to the 4 closest lanterns or interior rooms
    if (cameraPos) {
      rankedIndices.sort(
        (a, b) =>
          poolCandidates[a].pos.distanceToSquared(cameraPos) -
          poolCandidates[b].pos.distanceToSquared(cameraPos)
      );
    }
    for (let i = 0; i < POOL_SIZE; i++) {
      const c = poolCandidates[rankedIndices[i]];
      const pt = lightPool[i];
      if (!c) continue;
      const flicker =
        0.88 +
        0.07 * Math.sin(time * 6.3 + c.phase) +
        0.05 * Math.sin(time * 13.7 + c.phase * 1.9);
      pt.position.copy(c.pos);
      pt.distance = c.range;
      // Interior rooms stay warmly lit even during Golden Hour / Dawn
      const mult = c.isInterior ? Math.max(1.25, intensityMultiplier) : intensityMultiplier;
      pt.intensity = (c.isInterior ? 3.8 : 3.1) * mult * flicker;
    }
  };

  return { group, colliders, update };
}

function createTachiGataLantern(
  stoneMat: THREE.Material,
  flameMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();

  const subBase = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.56, 0.65, 6), stoneMat);
  subBase.position.y = -0.15;
  subBase.receiveShadow = true;
  g.add(subBase);

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.46, 0.24, 6), stoneMat);
  base.position.y = 0.26;
  base.receiveShadow = true;
  g.add(base);

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.175, 1.02, 8), stoneMat);
  shaft.position.y = 0.88;
  shaft.receiveShadow = true;
  g.add(shaft);

  const chudai = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.22, 0.24, 6), stoneMat);
  chudai.position.y = 1.48;
  g.add(chudai);

  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.36, 6), flameMat);
  core.position.y = 1.80;
  g.add(core);

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.42, 0.055), stoneMat);
    pillar.position.set(Math.cos(a) * 0.22, 1.80, Math.sin(a) * 0.22);
    g.add(pillar);
  }

  const roof = new THREE.Mesh(new THREE.ConeGeometry(0.58, 0.34, 6), stoneMat);
  roof.position.y = 2.16;
  roof.receiveShadow = true;
  g.add(roof);

  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.11, 7, 6), stoneMat);
  finial.scale.set(1, 1.45, 1);
  finial.position.y = 2.38;
  g.add(finial);

  return g;
}

function createYukimiLantern(
  stoneMat: THREE.Material,
  flameMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();

  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.75, 1), stoneMat);
  rock.scale.set(1.2, 0.65, 1.1);
  rock.position.y = -0.18;
  rock.receiveShadow = true;
  g.add(rock);

  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.095, 0.68, 7), stoneMat);
    leg.position.set(Math.cos(a) * 0.26, 0.44, Math.sin(a) * 0.26);
    leg.rotation.z = Math.cos(a) * 0.22;
    leg.rotation.x = -Math.sin(a) * 0.22;
    g.add(leg);
  }

  const platform = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.36, 0.14, 6), stoneMat);
  platform.position.y = 0.78;
  g.add(platform);

  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.34, 6), flameMat);
  core.position.y = 1.03;
  g.add(core);

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.38, 0.055), stoneMat);
    pillar.position.set(Math.cos(a) * 0.24, 1.03, Math.sin(a) * 0.24);
    g.add(pillar);
  }

  const roof = new THREE.Mesh(new THREE.ConeGeometry(0.76, 0.28, 6), stoneMat);
  roof.position.y = 1.34;
  g.add(roof);

  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.1, 7, 6), stoneMat);
  finial.scale.set(1, 1.35, 1);
  finial.position.y = 1.53;
  g.add(finial);

  return g;
}

function createGlowHaloTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 236, 185, 0.85)');
  grad.addColorStop(0.2, 'rgba(255, 182, 92, 0.38)');
  grad.addColorStop(0.45, 'rgba(255, 138, 52, 0.11)');
  grad.addColorStop(0.75, 'rgba(255, 110, 30, 0.02)');
  grad.addColorStop(1, 'rgba(255, 100, 20, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
