import * as pc from 'playcanvas';
import { Vec3Like } from '../types';
import { ResourceRegistry } from '../graphics/ResourceRegistry';
import { ProceduralTextureLibrary } from '../textures/ProceduralTextures';
import { SpatialHashGrid } from './SpatialHash';
import { getTerrainHeight, getWalkHeight, getWaterSurfaceAt } from './TerrainMath';
import { LAKE_WATER_LEVEL, SEA_LEVEL } from './WorldManifest';
import { clamp, lerp } from '../utils/Noise';
import { createArchMaterialPalette, createTraditionalBoat } from './ModularAssets';

export type TransportKind = 'horse' | 'boat' | 'ferry' | 'ropeway';

export interface ActiveTransportState {
  kind: TransportKind;
  id: string;
  label: string;
  pos: Vec3Like;
  yaw: number;
  speed: number;
}

interface HorseUnit {
  id: string;
  label: string;
  ent: pc.Entity;
  legs: pc.Entity[];
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  stridePhase: number;
}

interface BoatUnit {
  id: string;
  label: string;
  ent: pc.Entity;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  waterY: number;
}

/**
 * Integrated Transportation System for the 64 km² open world:
 * - Rideable Japanese mountain horses (Kiso-uma) with animated legs, terrain/bridge following & collisions
 * - Controllable wooden boats (Wasen) with weather-responsive wave bobbing on Lake Kagami & Shio-no-Ura Sea
 * - Automated scheduled Coastal Passenger Ferry gliding along Shio-no-Ura Harbor
 * - Hakurei Mountain Ropeway with Lower Station (Shrine North), Upper Station (Hakurei Summit) & Gondola Cabin
 * All vehicles are parented under WorldRoot so floating-origin rebasing shifts them atomically.
 */
export class TransportSystem {
  private readonly root: pc.Entity;
  private readonly horses: HorseUnit[] = [];
  private readonly boats: BoatUnit[] = [];

  // Scheduled coastal passenger ferry
  private readonly ferryEnt: pc.Entity;
  private ferryPos: Vec3Like = { x: 1350, y: SEA_LEVEL + 0.1, z: 2912 };
  private ferryYaw = 0;

  // Hakurei Mountain Ropeway (Lower Station north of shrine <-> Upper Station at Hakurei Summit)
  private readonly gondolaEnt: pc.Entity;
  private readonly ropeStart: Vec3Like = { x: 12, y: 24, z: -110 };
  private readonly ropeEnd: Vec3Like = { x: 120, y: 60, z: -2540 };
  private gondolaPos: Vec3Like = { x: 12, y: 24, z: -110 };
  private gondolaYaw = Math.PI;
  private gondolaT = 0.0;
  private gondolaDir = 1;

  private activeKind: TransportKind | null = null;
  private activeId: string | null = null;

  constructor(
    worldRoot: pc.Entity,
    textures: ProceduralTextureLibrary,
    registry: ResourceRegistry,
    private readonly spatialHash: SpatialHashGrid
  ) {
    this.root = new pc.Entity('TransportRoot');
    worldRoot.addChild(this.root);
    const mats = createArchMaterialPalette(textures, registry);

    const coatMat = registry.trackMaterial(new pc.StandardMaterial());
    coatMat.diffuse = new pc.Color(0.38, 0.22, 0.12);
    coatMat.gloss = 0.24;
    coatMat.update();

    const maneMat = registry.trackMaterial(new pc.StandardMaterial());
    maneMat.diffuse = new pc.Color(0.11, 0.08, 0.06);
    maneMat.gloss = 0.18;
    maneMat.update();

    // 1. Station 3 Rideable Japanese Mountain Horses (Entrance, Bamboo Village, Harbor)
    const horseSpawns: Array<{ id: string; label: string; x: number; z: number; yaw: number }> = [
      { id: 'horse_shrine', label: 'Kiso-uma Horse (Shrine)', x: -6.5, z: 45.8, yaw: Math.PI },
      { id: 'horse_bamboo', label: 'Kiso-uma Horse (Bamboo Valley)', x: -1390, z: -108, yaw: 0.4 },
      { id: 'horse_harbor', label: 'Kiso-uma Horse (Harbor)', x: 1340, z: 2838, yaw: 0 },
    ];
    for (const sp of horseSpawns) {
      const { ent, legs } = this.createHorseEntity(sp.id, coatMat, maneMat, mats.redCloth);
      const y = getWalkHeight(sp.x, sp.z);
      ent.setLocalPosition(sp.x, y, sp.z);
      ent.setLocalEulerAngles(0, (sp.yaw * 180) / Math.PI, 0);
      this.root.addChild(ent);
      this.horses.push({
        id: sp.id,
        label: sp.label,
        ent,
        legs,
        x: sp.x,
        y,
        z: sp.z,
        yaw: sp.yaw,
        speed: 0,
        stridePhase: 0,
      });
    }

    // 2. Controllable Boats on Lake Kagami Pier & Shio-no-Ura Harbor Pier
    const boatSpawns: Array<{ id: string; label: string; x: number; z: number; waterY: number; yaw: number }> = [
      { id: 'boat_lake', label: 'Lake Kagami Boat', x: -536, z: 2106, waterY: LAKE_WATER_LEVEL, yaw: Math.PI * 0.5 },
      { id: 'boat_harbor', label: 'Shio-no-Ura Boat', x: 1358, z: 2888, waterY: SEA_LEVEL, yaw: Math.PI },
    ];
    for (const sp of boatSpawns) {
      const ent = createTraditionalBoat(mats, sp.id);
      ent.setLocalPosition(sp.x, sp.waterY + 0.08, sp.z);
      ent.setLocalEulerAngles(0, (sp.yaw * 180) / Math.PI, 0);
      this.root.addChild(ent);
      this.boats.push({
        id: sp.id,
        label: sp.label,
        ent,
        x: sp.x,
        y: sp.waterY + 0.08,
        z: sp.z,
        yaw: sp.yaw,
        speed: 0,
        waterY: sp.waterY,
      });
    }

    // 3. Automated Scheduled Coastal Passenger Ferry (Shio-no-Ura Harbor <-> Sea Loop)
    this.ferryEnt = new pc.Entity('PassengerFerry');
    const hull = new pc.Entity();
    hull.addComponent('render', { type: 'box', material: mats.cedar, castShadows: true });
    hull.setLocalPosition(0, 0.45, 0);
    hull.setLocalScale(3.8, 0.85, 11.5);
    const cabin = new pc.Entity();
    cabin.addComponent('render', { type: 'box', material: mats.darkTimber, castShadows: true });
    cabin.setLocalPosition(0, 1.85, -0.5);
    cabin.setLocalScale(3.0, 2.0, 6.2);
    const roof = new pc.Entity();
    roof.addComponent('render', { type: 'box', material: mats.roofTile, castShadows: true });
    roof.setLocalPosition(0, 3.05, -0.5);
    roof.setLocalScale(3.6, 0.25, 7.0);
    const lamp = new pc.Entity();
    lamp.addComponent('render', { type: 'sphere', material: mats.shojiGlow, castShadows: false });
    lamp.setLocalPosition(0, 2.5, 4.6);
    lamp.setLocalScale(0.5, 0.6, 0.5);
    this.ferryEnt.addChild(hull);
    this.ferryEnt.addChild(cabin);
    this.ferryEnt.addChild(roof);
    this.ferryEnt.addChild(lamp);
    this.root.addChild(this.ferryEnt);

    // 4. Hakurei Mountain Ropeway Stations, 12 Intermediate Support Pylons, Visible Twin Cables & Gondola
    this.buildRopewayStation('RopewayStation_Lower', this.ropeStart.x, getTerrainHeight(this.ropeStart.x, this.ropeStart.z), this.ropeStart.z, mats);
    this.buildRopewayStation('RopewayStation_Upper', this.ropeEnd.x, getTerrainHeight(this.ropeEnd.x, this.ropeEnd.z), this.ropeEnd.z, mats);
    this.buildRopewayPylonsAndCables(mats);

    this.gondolaEnt = new pc.Entity('MountainGondola');
    const gBody = new pc.Entity();
    gBody.addComponent('render', { type: 'box', material: mats.vermilion, castShadows: true });
    gBody.setLocalPosition(0, 0, 0);
    gBody.setLocalScale(2.8, 2.2, 3.6);
    const gWin = new pc.Entity();
    gWin.addComponent('render', { type: 'box', material: mats.shojiGlow, castShadows: false });
    gWin.setLocalPosition(0, 0.2, 0);
    gWin.setLocalScale(2.9, 1.0, 3.2);
    const gArm = new pc.Entity();
    gArm.addComponent('render', { type: 'cylinder', material: mats.bronze, castShadows: false });
    gArm.setLocalPosition(0, 1.8, 0);
    gArm.setLocalScale(0.24, 1.8, 0.24);
    this.gondolaEnt.addChild(gBody);
    this.gondolaEnt.addChild(gWin);
    this.gondolaEnt.addChild(gArm);
    this.root.addChild(this.gondolaEnt);
  }

  private createHorseEntity(
    name: string,
    coatMat: pc.StandardMaterial,
    maneMat: pc.StandardMaterial,
    saddleMat: pc.StandardMaterial
  ): { ent: pc.Entity; legs: pc.Entity[] } {
    const ent = new pc.Entity(name);
    const mk = (type: 'box' | 'cylinder', mat: pc.StandardMaterial, pos: [number, number, number], scl: [number, number, number], rot: [number, number, number] = [0, 0, 0]) => {
      const e = new pc.Entity();
      e.addComponent('render', { type, material: mat, castShadows: true });
      e.setLocalPosition(...pos);
      e.setLocalScale(...scl);
      if (rot[0] || rot[1] || rot[2]) e.setLocalEulerAngles(...rot);
      ent.addChild(e);
      return e;
    };
    mk('box', coatMat, [0, 1.25, 0], [0.68, 0.65, 1.75]); // Torso
    mk('box', saddleMat, [0, 1.62, 0.05], [0.74, 0.14, 0.65]); // Crimson saddle
    mk('box', coatMat, [0, 1.72, -0.82], [0.36, 0.72, 0.42], [28, 0, 0]); // Neck
    mk('box', coatMat, [0, 2.04, -1.16], [0.32, 0.34, 0.62], [-15, 0, 0]); // Head
    mk('box', maneMat, [0, 1.82, -0.68], [0.12, 0.65, 0.18], [28, 0, 0]); // Mane
    mk('box', maneMat, [0, 1.12, 0.96], [0.16, 0.68, 0.16], [-18, 0, 0]); // Tail

    const legCoords: Array<[number, number]> = [
      [-0.24, -0.64],
      [0.24, -0.64],
      [-0.24, 0.64],
      [0.24, 0.64],
    ];
    const legs = legCoords.map(([lx, lz]) => mk('cylinder', coatMat, [lx, 0.52, lz], [0.16, 1.05, 0.16]));
    return { ent, legs };
  }

  private buildRopewayStation(name: string, x: number, y: number, z: number, mats: ReturnType<typeof createArchMaterialPalette>): void {
    const st = new pc.Entity(name);
    st.setLocalPosition(x, y, z);
    const base = new pc.Entity();
    base.addComponent('render', { type: 'box', material: mats.stone, castShadows: true });
    base.setLocalPosition(0, 1.0, 0);
    base.setLocalScale(7.5, 2.0, 8.5);
    const tower = new pc.Entity();
    tower.addComponent('render', { type: 'box', material: mats.darkTimber, castShadows: true });
    tower.setLocalPosition(0, 5.2, 0);
    tower.setLocalScale(6.2, 6.4, 7.2);
    const roof = new pc.Entity();
    roof.addComponent('render', { type: 'box', material: mats.roofTile, castShadows: true });
    roof.setLocalPosition(0, 8.8, 0);
    roof.setLocalScale(8.2, 0.55, 9.2);
    st.addChild(base);
    st.addChild(tower);
    st.addChild(roof);
    this.root.addChild(st);
  }

  /** Builds 12 intermediate support pylons and visible twin suspension cables along the 2.43 km ropeway span */
  private buildRopewayPylonsAndCables(mats: ReturnType<typeof createArchMaterialPalette>): void {
    const pylons = 12;
    const nodes: Vec3Like[] = [];
    for (let i = 0; i <= pylons; i++) {
      const t = i / pylons;
      const x = lerp(this.ropeStart.x, this.ropeEnd.x, t);
      const z = lerp(this.ropeStart.z, this.ropeEnd.z, t);
      const groundY = getTerrainHeight(x, z);
      const topY = Math.max(lerp(this.ropeStart.y, this.ropeEnd.y, t), groundY + 13.5);
      nodes.push({ x, y: topY + 2.2, z });

      if (i > 0 && i < pylons) {
        const h = Math.max(10, topY + 2.5 - groundY);
        const pylon = new pc.Entity(`RopewayPylon_${i}`);
        pylon.setLocalPosition(x, groundY, z);

        const mast = new pc.Entity();
        mast.addComponent('render', { type: 'cylinder', material: mats.darkTimber, castShadows: false });
        mast.setLocalPosition(0, h * 0.5, 0);
        mast.setLocalScale(0.55, h, 0.55);

        const crossArm = new pc.Entity();
        crossArm.addComponent('render', { type: 'box', material: mats.bronze, castShadows: false });
        crossArm.setLocalPosition(0, h, 0);
        crossArm.setLocalScale(4.6, 0.35, 0.45);

        pylon.addChild(mast);
        pylon.addChild(crossArm);
        this.root.addChild(pylon);
      }
    }

    // Visible twin steel suspension cables spanning pylon-to-pylon
    for (let i = 0; i < nodes.length - 1; i++) {
      const a = nodes[i];
      const b = nodes[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dy, dz);
      const midX = (a.x + b.x) * 0.5;
      const midY = (a.y + b.y) * 0.5;
      const midZ = (a.z + b.z) * 0.5;
      const yawDeg = (Math.atan2(dx, dz) * 180) / Math.PI;
      const pitchDeg = (-Math.atan2(dy, Math.hypot(dx, dz)) * 180) / Math.PI;

      for (const side of [-1.8, 1.8]) {
        const cable = new pc.Entity(`RopewayCable_${i}_${side > 0 ? 'R' : 'L'}`);
        cable.addComponent('render', { type: 'box', material: mats.darkStone, castShadows: false, receiveShadows: false });
        cable.setLocalPosition(midX + side, midY, midZ);
        cable.setLocalEulerAngles(pitchDeg, yawDeg, 0);
        cable.setLocalScale(0.12, 0.12, len);
        this.root.addChild(cable);
      }
    }
  }

  isMounted(): boolean {
    return this.activeKind !== null;
  }

  getActiveTransport(): ActiveTransportState | null {
    if (!this.activeKind || !this.activeId) return null;
    if (this.activeKind === 'horse') {
      const h = this.horses.find((x) => x.id === this.activeId);
      if (!h) return null;
      return { kind: 'horse', id: h.id, label: h.label, pos: { x: h.x, y: h.y + 2.15, z: h.z }, yaw: h.yaw, speed: h.speed };
    }
    if (this.activeKind === 'boat') {
      const b = this.boats.find((x) => x.id === this.activeId);
      if (!b) return null;
      return { kind: 'boat', id: b.id, label: b.label, pos: { x: b.x, y: b.y + 1.55, z: b.z }, yaw: b.yaw, speed: b.speed };
    }
    if (this.activeKind === 'ferry') {
      return { kind: 'ferry', id: 'passenger_ferry', label: 'Shio-no-Ura Passenger Ferry', pos: { x: this.ferryPos.x, y: this.ferryPos.y + 2.4, z: this.ferryPos.z }, yaw: this.ferryYaw, speed: 12 };
    }
    if (this.activeKind === 'ropeway') {
      return { kind: 'ropeway', id: 'hakurei_ropeway', label: 'Hakurei Mountain Ropeway', pos: { x: this.gondolaPos.x, y: this.gondolaPos.y + 0.5, z: this.gondolaPos.z }, yaw: this.gondolaYaw, speed: 24 };
    }
    return null;
  }

  /** Finds the nearest boardable horse, boat, ferry, or ropeway station within 9 m */
  findNearbyPrompt(wx: number, wz: number): { kind: TransportKind; id: string; label: string } | null {
    if (this.activeKind) return null;
    for (const h of this.horses) {
      if (Math.hypot(wx - h.x, wz - h.z) < 6.5) return { kind: 'horse', id: h.id, label: `Ride ${h.label}` };
    }
    for (const b of this.boats) {
      if (Math.hypot(wx - b.x, wz - b.z) < 9.5) return { kind: 'boat', id: b.id, label: `Pilot ${b.label}` };
    }
    if (Math.hypot(wx - this.ferryPos.x, wz - this.ferryPos.z) < 16) {
      return { kind: 'ferry', id: 'passenger_ferry', label: 'Board Coastal Ferry' };
    }
    if (
      Math.hypot(wx - this.ropeStart.x, wz - this.ropeStart.z) < 15 ||
      Math.hypot(wx - this.ropeEnd.x, wz - this.ropeEnd.z) < 15 ||
      Math.hypot(wx - this.gondolaPos.x, wz - this.gondolaPos.z) < 12
    ) {
      return { kind: 'ropeway', id: 'hakurei_ropeway', label: 'Board Hakurei Ropeway' };
    }
    return null;
  }

  mountByKind(kind: TransportKind, nearPos?: Vec3Like): boolean {
    if (kind === 'horse') {
      let best = this.horses[0];
      if (nearPos) {
        let bestD = Infinity;
        for (const h of this.horses) {
          const d = Math.hypot(nearPos.x - h.x, nearPos.z - h.z);
          if (d < bestD) { bestD = d; best = h; }
        }
      }
      this.activeKind = 'horse';
      this.activeId = best.id;
      return true;
    }
    if (kind === 'boat') {
      let best = this.boats[0];
      if (nearPos) {
        let bestD = Infinity;
        for (const b of this.boats) {
          const d = Math.hypot(nearPos.x - b.x, nearPos.z - b.z);
          if (d < bestD) { bestD = d; best = b; }
        }
      }
      this.activeKind = 'boat';
      this.activeId = best.id;
      return true;
    }
    if (kind === 'ferry') {
      this.activeKind = 'ferry';
      this.activeId = 'passenger_ferry';
      return true;
    }
    if (kind === 'ropeway') {
      this.activeKind = 'ropeway';
      this.activeId = 'hakurei_ropeway';
      return true;
    }
    return false;
  }

  toggleMountNear(playerPos: Vec3Like): boolean {
    if (this.activeKind) {
      this.dismount();
      return false;
    }
    const near = this.findNearbyPrompt(playerPos.x, playerPos.z);
    if (!near) return false;
    this.activeKind = near.kind;
    this.activeId = near.id;
    return true;
  }

  dismount(): Vec3Like | null {
    const state = this.getActiveTransport();
    this.activeKind = null;
    this.activeId = null;
    if (!state) return null;
    return { x: state.pos.x + 2.0, y: getWalkHeight(state.pos.x + 2.0, state.pos.z) + 1.72, z: state.pos.z };
  }

  update(
    dt: number,
    elapsedTime: number,
    fwdInput: number,
    rightInput: number,
    sprint: boolean,
    playerYaw: number,
    worldHalfBounds: number,
    rainIntensity: number
  ): ActiveTransportState | null {
    const cDt = clamp(dt, 0, 0.05);
    const waveAmp = 0.08 + rainIntensity * 0.22;

    // 1. Update Scheduled Coastal Passenger Ferry (figure-8 loop off Shio-no-Ura Harbor)
    const fAngle = elapsedTime * 0.06;
    const fx = 1120 + Math.cos(fAngle) * 240;
    const fz = 3060 + Math.sin(fAngle) * 165;
    const fnx = 1120 + Math.cos(fAngle + 0.05) * 240;
    const fnz = 3060 + Math.sin(fAngle + 0.05) * 165;
    this.ferryYaw = Math.atan2(fnx - fx, fnz - fz);
    this.ferryPos = { x: fx, y: SEA_LEVEL + 0.1 + Math.sin(elapsedTime * 2.1) * waveAmp, z: fz };
    this.ferryEnt.setLocalPosition(this.ferryPos.x, this.ferryPos.y, this.ferryPos.z);
    this.ferryEnt.setLocalEulerAngles(Math.sin(elapsedTime * 1.8) * (1.2 + rainIntensity * 3), (this.ferryYaw * 180) / Math.PI, 0);

    // 2. Update Hakurei Mountain Ropeway Gondola (continuous alpine shuttle)
    const ropeSpeed = 0.011; // ~90s full 2.4 km alpine ascent
    this.gondolaT += this.gondolaDir * ropeSpeed * cDt;
    if (this.gondolaT >= 1) { this.gondolaT = 1; this.gondolaDir = -1; }
    if (this.gondolaT <= 0) { this.gondolaT = 0; this.gondolaDir = 1; }
    const gx = lerp(this.ropeStart.x, this.ropeEnd.x, this.gondolaT);
    const gz = lerp(this.ropeStart.z, this.ropeEnd.z, this.gondolaT);
    const groundUnder = getTerrainHeight(gx, gz);
    const lineY = lerp(this.ropeStart.y, this.ropeEnd.y, this.gondolaT);
    const gy = Math.max(lineY, groundUnder + 12.0);
    this.gondolaPos = { x: gx, y: gy, z: gz };
    this.gondolaYaw = Math.atan2(this.ropeEnd.x - this.ropeStart.x, this.ropeEnd.z - this.ropeStart.z);
    this.gondolaEnt.setLocalPosition(gx, gy, gz);
    this.gondolaEnt.setLocalEulerAngles(0, (this.gondolaYaw * 180) / Math.PI, Math.sin(elapsedTime * 1.4) * (1.5 + rainIntensity * 3));

    // 3. Active Rideable Horse Controls
    if (this.activeKind === 'horse') {
      const h = this.horses.find((x) => x.id === this.activeId);
      if (h) {
        const maxSpd = sprint ? 21.0 : 13.5;
        const targetSpd = fwdInput * maxSpd;
        h.speed += (targetSpd - h.speed) * (1 - Math.exp(-5.5 * cDt));
        h.yaw = playerYaw - rightInput * 1.4 * cDt;
        const dx = -Math.sin(h.yaw) * h.speed * cDt;
        const dz = -Math.cos(h.yaw) * h.speed * cDt;
        let nx = clamp(h.x + dx, -worldHalfBounds, worldHalfBounds);
        let nz = clamp(h.z + dz, -worldHalfBounds, worldHalfBounds);
        const res = this.spatialHash.resolveHorizontal(nx, nz, 0.75);
        nx = res.x;
        nz = res.z;
        h.x = nx;
        h.z = nz;
        const gyHorse = getWalkHeight(nx, nz);
        h.y += (gyHorse - h.y) * (1 - Math.exp(-14 * cDt));
        h.stridePhase += Math.abs(h.speed) * cDt * 1.15;
        const bob = Math.abs(Math.sin(h.stridePhase)) * Math.min(0.18, Math.abs(h.speed) * 0.01);
        h.ent.setLocalPosition(h.x, h.y + bob, h.z);
        h.ent.setLocalEulerAngles(0, (h.yaw * 180) / Math.PI, 0);
        // Animate galloping legs
        const swing = Math.sin(h.stridePhase) * Math.min(34, Math.abs(h.speed) * 2.2);
        h.legs[0].setLocalEulerAngles(swing, 0, 0);
        h.legs[1].setLocalEulerAngles(-swing, 0, 0);
        h.legs[2].setLocalEulerAngles(-swing, 0, 0);
        h.legs[3].setLocalEulerAngles(swing, 0, 0);
      }
    }

    // 4. Active Controllable Boat Controls
    for (const b of this.boats) {
      if (this.activeKind === 'boat' && this.activeId === b.id) {
        const maxSpd = sprint ? 22.0 : 14.0;
        b.speed += (fwdInput * maxSpd - b.speed) * (1 - Math.exp(-3.5 * cDt));
        b.yaw = playerYaw - rightInput * 1.6 * cDt;
        const nx = clamp(b.x - Math.sin(b.yaw) * b.speed * cDt, -worldHalfBounds, worldHalfBounds);
        const nz = clamp(b.z - Math.cos(b.yaw) * b.speed * cDt, -worldHalfBounds, worldHalfBounds);
        const wY = getWaterSurfaceAt(nx, nz);
        if (wY !== null) {
          b.x = nx;
          b.z = nz;
          b.waterY = wY;
        } else {
          b.speed *= 0.2;
        }
      }
      b.y = b.waterY + 0.08 + Math.sin(elapsedTime * 2.4 + b.x * 0.05) * waveAmp;
      b.ent.setLocalPosition(b.x, b.y, b.z);
      b.ent.setLocalEulerAngles(
        Math.sin(elapsedTime * 2.1) * (1.8 + rainIntensity * 4),
        (b.yaw * 180) / Math.PI,
        Math.cos(elapsedTime * 1.7) * (1.4 + rainIntensity * 3)
      );
    }

    return this.getActiveTransport();
  }
}
