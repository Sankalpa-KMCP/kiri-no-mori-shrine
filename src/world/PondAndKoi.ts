import * as pc from 'playcanvas';
import { ResourceRegistry } from '../graphics/ResourceRegistry';
import { ProceduralTextureLibrary } from '../textures/ProceduralTextures';
import { WATER_LEVEL, getPondMask, getTerrainHeight } from './TerrainMath';
import { mulberry32 } from '../utils/Noise';

export interface PondSystem {
  update: (time: number) => void;
}

/**
 * Builds the tranquil emerald Koi Pond with animated normal-mapped reflective water,
 * mossy shoreline boulders, floating lily pads & lotus blossoms, and 12 swimming Koi.
 */
export function buildPondAndKoi(
  app: pc.Application,
  textures: ProceduralTextureLibrary,
  registry: ResourceRegistry
): PondSystem {
  const device = app.graphicsDevice;
  const rand = mulberry32(7711);

  // 1. Emerald reflective water surface
  const waterMat = registry.trackMaterial(new pc.StandardMaterial());
  waterMat.diffuse = new pc.Color(0.05, 0.16, 0.17);
  waterMat.normalMap = textures.waterNormal;
  waterMat.normalMapTiling = new pc.Vec2(14, 7);
  waterMat.bumpiness = 0.5;
  waterMat.useMetalness = true;
  waterMat.metalness = 0.32;
  waterMat.gloss = 0.92;
  waterMat.opacity = 0.86;
  waterMat.blendType = pc.BLEND_NORMAL;
  waterMat.update();

  const waterEnt = new pc.Entity('KoiPondWater');
  waterEnt.addComponent('render', {
    type: 'plane',
    material: waterMat,
    castShadows: false,
    receiveShadows: true,
  });
  waterEnt.setLocalScale(29, 1, 13);
  waterEnt.setPosition(2.4, WATER_LEVEL, 22.0);
  app.root.addChild(waterEnt);

  // 2. Mossy shoreline boulders ringing the pond banks (instanced)
  const rockMat = registry.trackMaterial(new pc.StandardMaterial());
  rockMat.diffuseMap = textures.mossyGranite.map;
  rockMat.normalMap = textures.mossyGranite.normalMap;
  rockMat.glossMap = textures.mossyGranite.roughnessMap;
  rockMat.glossInvert = true;
  rockMat.gloss = 0.88;
  rockMat.update();

  const rockGeom = new pc.SphereGeometry({ radius: 1.0, latitudeBands: 6, longitudeBands: 8 });
  const rockMesh = registry.trackMesh(pc.Mesh.fromGeometry(device, rockGeom));
  const rocks: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rot: number }> = [];
  for (let i = 0; i < 38; i++) {
    const angle = (i / 38) * Math.PI * 2 + (rand() - 0.5) * 0.14;
    const lobe = 1.0 + 0.12 * Math.sin(angle * 2 + 0.6) + 0.08 * Math.cos(angle * 3 - 0.4);
    const rx = 2.4 + Math.cos(angle) * 12.6 * lobe + (rand() - 0.5) * 1.0;
    const rz = 22.0 + Math.sin(angle) * 5.0 * lobe + (rand() - 0.5) * 0.7;
    if (Math.abs(rx) < 2.65) continue;
    rocks.push({
      x: rx,
      y: Math.max(getTerrainHeight(rx, rz), WATER_LEVEL - 0.22),
      z: rz,
      sx: 0.65 + rand() * 1.1,
      sy: 0.42 + rand() * 0.6,
      sz: 0.65 + rand() * 1.05,
      rot: rand() * 360,
    });
  }
  const rockMats = new Float32Array(rocks.length * 16);
  const m = new pc.Mat4(), pos = new pc.Vec3(), rot = new pc.Quat(), scl = new pc.Vec3();
  rocks.forEach((r, idx) => {
    pos.set(r.x, r.y, r.z);
    rot.setFromEulerAngles(rand() * 20, r.rot, rand() * 20);
    scl.set(r.sx, r.sy, r.sz);
    m.setTRS(pos, rot, scl);
    rockMats.set(m.data, idx * 16);
  });
  const rockVb = registry.trackVertexBuffer(
    new pc.VertexBuffer(device, pc.VertexFormat.getDefaultInstancingFormat(device), rocks.length, {
      usage: pc.BUFFER_STATIC,
      data: rockMats.buffer,
    })
  );
  const rockMi = new pc.MeshInstance(rockMesh, rockMat);
  rockMi.setInstancing(rockVb);
  const rockEnt = new pc.Entity('PondShoreBoulders');
  rockEnt.addComponent('render', { meshInstances: [rockMi], castShadows: true, receiveShadows: true });
  app.root.addChild(rockEnt);

  // 3. Floating lily pads & lotus blossoms
  const padMat = registry.trackMaterial(new pc.StandardMaterial());
  padMat.diffuse = new pc.Color(0.18, 0.38, 0.19);
  padMat.gloss = 0.45;
  padMat.update();

  const pinkMat = registry.trackMaterial(new pc.StandardMaterial());
  pinkMat.diffuse = new pc.Color(0.96, 0.76, 0.81);
  pinkMat.gloss = 0.5;
  pinkMat.update();

  const padMesh = registry.trackMesh(
    pc.Mesh.fromGeometry(device, new pc.CylinderGeometry({ radius: 0.45, height: 0.02, capSegments: 12 }))
  );
  const pads: Array<{ x: number; z: number; s: number; rot: number; lotus: boolean }> = [];
  for (const [cx, cz, cnt] of [[5.8, 20.4, 12], [9.2, 23.8, 10], [-5.2, 23.2, 10]] as Array<[number, number, number]>) {
    for (let i = 0; i < cnt; i++) {
      const a = rand() * Math.PI * 2;
      const d = Math.sqrt(rand()) * 2.4;
      const px = cx + Math.cos(a) * d;
      const pz = cz + Math.sin(a) * d * 0.72;
      if (Math.abs(px) < 2.2 || getPondMask(px, pz) < 0.32) continue;
      pads.push({ x: px, z: pz, s: 0.5 + rand() * 0.5, rot: rand() * 360, lotus: i < 2 });
    }
  }
  const padMats = new Float32Array(pads.length * 16);
  pads.forEach((p, idx) => {
    pos.set(p.x, WATER_LEVEL + 0.02, p.z);
    rot.setFromEulerAngles(0, p.rot, 0);
    scl.set(p.s, 1, p.s);
    m.setTRS(pos, rot, scl);
    padMats.set(m.data, idx * 16);
    if (p.lotus) {
      const fl = new pc.Entity('Lotus');
      fl.addComponent('render', { type: 'sphere', material: pinkMat, castShadows: false });
      fl.setLocalScale(0.24, 0.12, 0.24);
      fl.setPosition(p.x, WATER_LEVEL + 0.06, p.z);
      app.root.addChild(fl);
    }
  });
  const padVb = registry.trackVertexBuffer(
    new pc.VertexBuffer(device, pc.VertexFormat.getDefaultInstancingFormat(device), pads.length, {
      usage: pc.BUFFER_STATIC,
      data: padMats.buffer,
    })
  );
  const padMi = new pc.MeshInstance(padMesh, padMat);
  padMi.setInstancing(padVb);
  const padEnt = new pc.Entity('LilyPads');
  padEnt.addComponent('render', { meshInstances: [padMi], castShadows: false, receiveShadows: true });
  app.root.addChild(padEnt);

  // 4. 12 Articulated Swimming Koi Fish
  const koiMats = [
    new pc.Color(0.95, 0.30, 0.14),
    new pc.Color(0.96, 0.94, 0.89),
    new pc.Color(0.94, 0.72, 0.22),
  ].map((col) => {
    const km = registry.trackMaterial(new pc.StandardMaterial());
    km.diffuse = col;
    km.gloss = 0.75;
    km.update();
    return km;
  });

  const koiAgents: Array<{
    ent: pc.Entity;
    tail: pc.Entity;
    cx: number;
    cz: number;
    rx: number;
    rz: number;
    speed: number;
    phase: number;
    depth: number;
  }> = [];

  for (let i = 0; i < 12; i++) {
    const koi = new pc.Entity(`Koi_${i}`);
    const body = new pc.Entity();
    body.addComponent('render', { type: 'sphere', material: koiMats[i % koiMats.length], castShadows: false });
    body.setLocalScale(0.17, 0.15, 0.48);
    const tail = new pc.Entity();
    tail.addComponent('render', { type: 'cone', material: koiMats[(i + 1) % koiMats.length], castShadows: false });
    tail.setLocalScale(0.12, 0.26, 0.05);
    tail.setLocalPosition(0, 0, -0.3);
    tail.setLocalEulerAngles(90, 0, 0);
    koi.addChild(body);
    koi.addChild(tail);
    app.root.addChild(koi);

    koiAgents.push({
      ent: koi,
      tail,
      cx: i < 8 ? 5.6 : -4.8,
      cz: 22.0 + (rand() - 0.5) * 1.2,
      rx: i < 8 ? 3.5 + rand() * 1.4 : 2.1 + rand() * 0.6,
      rz: 1.5 + rand() * 0.7,
      speed: 0.28 + rand() * 0.14,
      phase: rand() * Math.PI * 2,
      depth: WATER_LEVEL - (0.16 + rand() * 0.2),
    });
  }

  return {
    update: (time: number) => {
      waterMat.normalMapOffset.x = time * 0.035;
      waterMat.normalMapOffset.y = time * 0.022;
      for (const k of koiAgents) {
        const a = time * k.speed + k.phase;
        const x = k.cx + Math.cos(a) * k.rx;
        const z = k.cz + Math.sin(a) * k.rz;
        const nx = k.cx + Math.cos(a + 0.06) * k.rx;
        const nz = k.cz + Math.sin(a + 0.06) * k.rz;
        k.ent.setLocalPosition(x, k.depth + Math.sin(time * 1.8 + k.phase) * 0.02, z);
        k.ent.setLocalEulerAngles(0, (Math.atan2(nx - x, nz - z) * 180) / Math.PI, 0);
        k.tail.setLocalEulerAngles(90, Math.sin(time * 7.5 + k.phase) * 24, 0);
      }
    },
  };
}
