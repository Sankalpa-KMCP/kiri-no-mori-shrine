import * as THREE from 'three';
import { TextureLibrary } from '../textures/ProceduralTextures';
import { WATER_LEVEL, getPondMask, getTerrainHeight } from './Terrain';
import { lerp, mulberry32 } from '../utils/Noise';

export interface PondSystem {
  group: THREE.Group;
  waterUniforms: Record<string, THREE.IUniform>;
  update: (time: number, dt: number) => void;
}

interface KoiAgent {
  mesh: THREE.Group;
  segments: THREE.Mesh[];
  curve: THREE.CatmullRomCurve3;
  speed: number;
  offset: number;
  depth: number;
  swimFreq: number;
}

const waterVertexShader = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorldPos;
  varying vec2 vUv;
  varying float vWaveHeight;

  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);

    // Subtle multi-directional surface ripples
    float w1 = sin(worldPos.x * 1.65 + uTime * 1.35) * cos(worldPos.z * 1.45 - uTime * 1.05) * 0.018;
    float w2 = sin(worldPos.x * 3.1 - worldPos.z * 2.4 + uTime * 2.1) * 0.008;
    float wave = w1 + w2;
    worldPos.y += wave;

    vWaveHeight = wave;
    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const waterFragmentShader = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyZenith;
  uniform vec3 uSkyHorizon;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uLanternGlow;

  varying vec3 vWorldPos;
  varying vec2 vUv;
  varying float vWaveHeight;

  // Analytical pond basin depth matching Terrain.ts getPondMask
  float pondMask(vec2 p) {
    vec2 d = vec2((p.x - 2.4) / 13.5, (p.y - 22.0) / 5.4);
    float angle = atan(d.y, d.x);
    float lobe = 1.0 + 0.12 * sin(angle * 2.0 + 0.6) + 0.08 * cos(angle * 3.0 - 0.4);
    float dist = length(d) / lobe;
    return 1.0 - smoothstep(0.60, 1.02, dist);
  }

  float rippleHeight(vec2 p, float t) {
    float r = 0.0;
    r += sin(p.x * 2.2 + t * 1.4) * cos(p.y * 1.9 - t * 1.1) * 0.35;
    r += sin(p.x * 4.7 - p.y * 3.8 + t * 2.3) * 0.18;
    r += cos(p.x * 7.5 + p.y * 6.2 - t * 3.1) * 0.09;
    // Gentle concentric koi ripple rings
    float d1 = length(p - vec2(5.2, 21.8));
    float d2 = length(p - vec2(-4.5, 22.4));
    r += sin(d1 * 7.0 - t * 3.2) * exp(-d1 * 0.45) * 0.25;
    r += sin(d2 * 6.5 - t * 2.8 + 2.0) * exp(-d2 * 0.45) * 0.22;
    return r;
  }

  void main() {
    float depth = pondMask(vWorldPos.xz);
    if (depth <= 0.01) discard;

    // Finite-difference ripple normal
    float eps = 0.08;
    float hC = rippleHeight(vWorldPos.xz, uTime);
    float hX = rippleHeight(vWorldPos.xz + vec2(eps, 0.0), uTime);
    float hZ = rippleHeight(vWorldPos.xz + vec2(0.0, eps), uTime);
    vec3 normal = normalize(vec3((hC - hX) * 0.28, 1.0, (hC - hZ) * 0.28));

    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float ndotv = clamp(dot(normal, viewDir), 0.0, 1.0);

    // Schlick Fresnel
    float fresnel = 0.04 + 0.96 * pow(1.0 - ndotv, 4.2);

    // Depth-based emerald/jade absorption tint
    vec3 shallowCol = vec3(0.16, 0.27, 0.21);
    vec3 deepCol = vec3(0.04, 0.11, 0.12);
    vec3 waterBody = mix(shallowCol, deepCol, smoothstep(0.08, 0.72, depth));

    // Subtle sunlit underwater caustics in shallow zones
    float caustic = pow(max(0.0, sin(vWorldPos.x * 5.2 + uTime * 1.8) * cos(vWorldPos.z * 5.0 - uTime * 1.4)), 3.0);
    waterBody += uSunColor * caustic * (1.0 - depth * 0.6) * 0.08;

    // Sky + dark cedar forest canopy reflection
    vec3 reflDir = reflect(-viewDir, normal);
    float skyGrad = clamp(reflDir.y * 1.4, 0.0, 1.0);
    vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, skyGrad);
    // Subtle dark evergreen silhouette around pond edges
    float treeSilhouette = smoothstep(0.0, 0.35, reflDir.y);
    vec3 envRefl = mix(vec3(0.05, 0.09, 0.08) * (0.4 + 0.6 * uSkyHorizon), skyRefl, treeSilhouette);

    // Sun specular sparkle
    vec3 halfVec = normalize(normalize(uSunDir) + viewDir);
    float spec = pow(max(dot(normal, halfVec), 0.0), 160.0) * 1.45;
    float broadSpec = pow(max(dot(normal, halfVec), 0.0), 22.0) * 0.16;

    // Warm reflection pools from the two Yukimi-dōrō pond lanterns
    vec3 lanternCol = vec3(1.0, 0.62, 0.24);
    float l1 = exp(-length(vWorldPos.xz - vec2(-7.2, 22.8)) * 0.38);
    float l2 = exp(-length(vWorldPos.xz - vec2(9.8, 20.5)) * 0.36);
    float lWave = 0.7 + 0.3 * sin(hC * 8.0 + uTime * 3.0);
    vec3 lanternRefl = lanternCol * (l1 + l2) * uLanternGlow * 0.55 * lWave;

    vec3 color = mix(waterBody, envRefl, clamp(fresnel * 0.82 + 0.08, 0.0, 0.92));
    color += uSunColor * (spec + broadSpec) + lanternRefl;

    // Exponential squared distance fog matching Three.js FogExp2
    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
    color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

    float alpha = smoothstep(0.01, 0.24, depth) * mix(0.76, 0.95, fresnel);
    gl_FragColor = vec4(color, alpha);
  }
`;

export function buildPondAndKoi(textures: TextureLibrary): PondSystem {
  const group = new THREE.Group();
  group.name = 'KoiPond';

  const waterUniforms: Record<string, THREE.IUniform> = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.6, 0.35, -0.5).normalize() },
    uSunColor: { value: new THREE.Color('#ffbe78') },
    uSkyZenith: { value: new THREE.Color('#2c4f7c') },
    uSkyHorizon: { value: new THREE.Color('#e6a972') },
    uFogColor: { value: new THREE.Color('#d2a57c') },
    uFogDensity: { value: 0.011 },
    uLanternGlow: { value: 0.35 },
  };

  // 1. Custom GLSL Animated Water Surface
  const waterGeo = new THREE.PlaneGeometry(34, 15, 48, 24);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.ShaderMaterial({
    vertexShader: waterVertexShader,
    fragmentShader: waterFragmentShader,
    uniforms: waterUniforms,
    transparent: true,
    depthWrite: false,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.set(2.4, WATER_LEVEL, 22.0);
  waterMesh.renderOrder = 2;
  group.add(waterMesh);

  // 2. Mossy Shoreline Boulders ringing the pond banks
  const rockMat = new THREE.MeshStandardMaterial({
    map: textures.mossyGranite.map,
    normalMap: textures.mossyGranite.normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: textures.mossyGranite.roughnessMap,
    roughness: 0.88,
    metalness: 0.04,
  });

  const rand = mulberry32(7711);
  const rockGeo = new THREE.DodecahedronGeometry(1.0, 2);
  // Gently roughen base rock vertices
  const rPos = rockGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < rPos.count; i++) {
    const vx = rPos.getX(i);
    const vy = rPos.getY(i);
    const vz = rPos.getZ(i);
    const n = 1.0 + 0.18 * Math.sin(vx * 3.1 + vy * 2.4) * Math.cos(vz * 2.9);
    rPos.setXYZ(i, vx * n, vy * n, vz * n);
  }
  rockGeo.computeVertexNormals();

  const shoreRocks: Array<{ x: number; z: number; sx: number; sy: number; sz: number }> = [];
  for (let i = 0; i < 42; i++) {
    const angle = (i / 42) * Math.PI * 2 + (rand() - 0.5) * 0.14;
    const lobe = 1.0 + 0.12 * Math.sin(angle * 2.0 + 0.6) + 0.08 * Math.cos(angle * 3.0 - 0.4);
    const rx = 2.4 + Math.cos(angle) * 12.6 * lobe + (rand() - 0.5) * 1.1;
    const rz = 22.0 + Math.sin(angle) * 5.0 * lobe + (rand() - 0.5) * 0.8;

    // Keep bridge approaches clear!
    if (Math.abs(rx) < 2.65) continue;

    shoreRocks.push({
      x: rx,
      z: rz,
      sx: 0.65 + rand() * 1.15,
      sy: 0.42 + rand() * 0.68,
      sz: 0.65 + rand() * 1.1,
    });
  }
  // A couple of scenic mossy garden islets inside the east pond lobe
  shoreRocks.push(
    { x: 7.4, z: 22.6, sx: 1.45, sy: 0.62, sz: 1.15 },
    { x: 8.6, z: 23.2, sx: 0.9, sy: 0.48, sz: 0.85 },
    { x: -5.4, z: 20.6, sx: 1.1, sy: 0.55, sz: 0.95 }
  );

  const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, shoreRocks.length);
  rockInst.castShadow = true;
  rockInst.receiveShadow = true;
  const dummy = new THREE.Object3D();
  shoreRocks.forEach((r, idx) => {
    const ty = getTerrainHeight(r.x, r.z);
    const y = Math.max(ty, WATER_LEVEL - 0.22);
    dummy.position.set(r.x, y, r.z);
    dummy.rotation.set(rand() * 0.4, rand() * Math.PI * 2, rand() * 0.4);
    dummy.scale.set(r.sx, r.sy, r.sz);
    dummy.updateMatrix();
    rockInst.setMatrixAt(idx, dummy.matrix);
  });
  rockInst.instanceMatrix.needsUpdate = true;
  group.add(rockInst);

  // 3. Floating Lily Pads & Lotus Blossoms
  const padGeo = createLilyPadGeometry();
  const padMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#2f6632'),
    roughness: 0.55,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  const padPositions: Array<{ x: number; z: number; scale: number; rot: number; hasLotus: boolean }> = [];
  const clusters = [
    { cx: 5.8, cz: 20.4, count: 14 },
    { cx: 9.2, cz: 23.8, count: 12 },
    { cx: -5.2, cz: 23.2, count: 11 },
    { cx: -3.8, cz: 20.4, count: 8 },
  ];
  for (const cl of clusters) {
    for (let i = 0; i < cl.count; i++) {
      const a = rand() * Math.PI * 2;
      const dist = Math.sqrt(rand()) * 2.5;
      const px = cl.cx + Math.cos(a) * dist;
      const pz = cl.cz + Math.sin(a) * dist * 0.72;
      if (Math.abs(px) < 2.2) continue;
      if (getPondMask(px, pz) < 0.32) continue;
      padPositions.push({
        x: px,
        z: pz,
        scale: 0.22 + rand() * 0.24,
        rot: rand() * Math.PI * 2,
        hasLotus: i < 2,
      });
    }
  }

  const padInst = new THREE.InstancedMesh(padGeo, padMat, padPositions.length);
  padInst.receiveShadow = true;
  const padColor = new THREE.Color();
  const lotusGroup = new THREE.Group();
  const petalPinkMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f7c6d0'),
    roughness: 0.5,
  });
  const petalCreamMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#fbf4e2'),
    roughness: 0.5,
  });
  const stamenMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f0c23c'),
    roughness: 0.6,
  });

  padPositions.forEach((p, idx) => {
    dummy.position.set(p.x, WATER_LEVEL + 0.02, p.z);
    dummy.rotation.set(0, p.rot, 0);
    dummy.scale.set(p.scale, 1, p.scale);
    dummy.updateMatrix();
    padInst.setMatrixAt(idx, dummy.matrix);
    padColor.setHSL(0.32 + (rand() - 0.5) * 0.05, 0.42, 0.26 + rand() * 0.1);
    padInst.setColorAt(idx, padColor);

    if (p.hasLotus) {
      const lotus = createLotusFlower(idx % 2 === 0 ? petalPinkMat : petalCreamMat, stamenMat);
      lotus.position.set(p.x, WATER_LEVEL + 0.03, p.z);
      lotus.rotation.y = rand() * Math.PI * 2;
      lotusGroup.add(lotus);
    }
  });
  padInst.instanceMatrix.needsUpdate = true;
  if (padInst.instanceColor) padInst.instanceColor.needsUpdate = true;
  group.add(padInst, lotusGroup);

  // 4. Smoothly Swimming Articulated Koi Fish
  const koiAgents: KoiAgent[] = [];
  const koiColors: Array<{ primary: string; secondary: string }> = [
    { primary: '#f5f2eb', secondary: '#dc3220' }, // Kohaku (white & crimson)
    { primary: '#e64222', secondary: '#f8f4ec' }, // Hi-Utsuri / orange-red
    { primary: '#f0b636', secondary: '#fff2cc' }, // Yamabuki Ogon (gold)
    { primary: '#f4f0e8', secondary: '#e04826' }, // Kohaku
    { primary: '#d8381e', secondary: '#242220' }, // Sanke accent
  ];

  // East pond & west pond smooth swimming loops
  const koiLoops = [
    // Wide east pond figure loop
    [
      new THREE.Vector3(3.2, 0, 21.0),
      new THREE.Vector3(6.6, 0, 19.8),
      new THREE.Vector3(10.6, 0, 21.4),
      new THREE.Vector3(9.4, 0, 24.1),
      new THREE.Vector3(5.4, 0, 24.4),
      new THREE.Vector3(2.8, 0, 22.8),
    ],
    // Inner east pond loop (passing right near the bridge!)
    [
      new THREE.Vector3(2.2, 0, 20.5),
      new THREE.Vector3(5.6, 0, 20.6),
      new THREE.Vector3(6.2, 0, 23.6),
      new THREE.Vector3(2.4, 0, 23.8),
      new THREE.Vector3(-1.4, 0, 22.2),
    ],
    // West pond loop
    [
      new THREE.Vector3(-2.6, 0, 20.8),
      new THREE.Vector3(-5.8, 0, 20.5),
      new THREE.Vector3(-7.4, 0, 22.6),
      new THREE.Vector3(-5.0, 0, 24.0),
      new THREE.Vector3(-2.2, 0, 23.0),
    ],
  ];

  for (let i = 0; i < 12; i++) {
    const palette = koiColors[i % koiColors.length];
    const basePts = koiLoops[i % koiLoops.length];
    // Slightly perturb each fish's path so they swim naturally as a loose school
    const pts = basePts.map(
      (pt) =>
        new THREE.Vector3(
          pt.x + (rand() - 0.5) * 1.1,
          0,
          pt.z + (rand() - 0.5) * 0.8
        )
    );
    const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
    const scale = 0.72 + rand() * 0.36;
    const { mesh, segments } = createKoiMesh(palette.primary, palette.secondary, scale);
    group.add(mesh);

    koiAgents.push({
      mesh,
      segments,
      curve,
      speed: 0.032 + rand() * 0.022,
      offset: rand(),
      depth: WATER_LEVEL - (0.16 + rand() * 0.24),
      swimFreq: 5.5 + rand() * 2.5,
    });
  }

  const tmpPos = new THREE.Vector3();
  const tmpNext = new THREE.Vector3();

  const update = (time: number, _dt: number) => {
    waterUniforms.uTime.value = time;

    // Gentle lily pad bobbing via subtle group float
    lotusGroup.position.y = Math.sin(time * 1.4) * 0.012;

    // Update each swimming koi
    for (const koi of koiAgents) {
      const u = (koi.offset + time * koi.speed) % 1;
      const uAhead = (u + 0.015) % 1;
      koi.curve.getPointAt(u, tmpPos);
      koi.curve.getPointAt(uAhead, tmpNext);

      koi.mesh.position.set(
        tmpPos.x,
        koi.depth + Math.sin(time * 1.6 + koi.offset * 10) * 0.025,
        tmpPos.z
      );
      koi.mesh.rotation.y = Math.atan2(tmpNext.x - tmpPos.x, tmpNext.z - tmpPos.z);

      // Sinuous tail & body undulation
      koi.segments.forEach((seg, sIdx) => {
        const wag = Math.sin(time * koi.swimFreq - sIdx * 0.85 + koi.offset * 20);
        seg.rotation.y = wag * (0.06 + sIdx * 0.09);
      });
    }
  };

  return { group, waterUniforms, update };
}

function createLilyPadGeometry(): THREE.BufferGeometry {
  // Circular disc with a classic V-notch wedge
  const shape = new THREE.Shape();
  const segments = 24;
  const startA = 0.22;
  const endA = Math.PI * 2 - 0.22;
  shape.moveTo(0, 0);
  for (let i = 0; i <= segments; i++) {
    const a = lerp(startA, endA, i / segments);
    shape.lineTo(Math.cos(a), Math.sin(a));
  }
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function createLotusFlower(
  petalMat: THREE.Material,
  stamenMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const petalGeo = new THREE.ConeGeometry(0.055, 0.16, 5);
  petalGeo.scale(1, 1, 0.4);

  for (let ring = 0; ring < 2; ring++) {
    const count = ring === 0 ? 7 : 5;
    const tilt = ring === 0 ? 0.92 : 0.48;
    const r = ring === 0 ? 0.07 : 0.045;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + ring * 0.35;
      const p = new THREE.Mesh(petalGeo, petalMat);
      p.position.set(Math.cos(a) * r, 0.05, Math.sin(a) * r);
      p.rotation.y = -a + Math.PI / 2;
      p.rotation.x = tilt;
      g.add(p);
    }
  }
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), stamenMat);
  core.position.y = 0.06;
  g.add(core);
  return g;
}

function createKoiMesh(
  primaryHex: string,
  secondaryHex: string,
  scale: number
): { mesh: THREE.Group; segments: THREE.Mesh[] } {
  const g = new THREE.Group();
  g.scale.setScalar(scale);

  const primaryMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(primaryHex),
    roughness: 0.25,
    metalness: 0.05,
  });
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(secondaryHex),
    roughness: 0.28,
    metalness: 0.05,
  });
  const finMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f7efe2'),
    roughness: 0.4,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
  });

  // Articulated 4-part koi body (head, mid-body, rear-body, fanned tail)
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), primaryMat);
  head.scale.set(0.75, 0.72, 1.35);
  head.position.set(0, 0, 0.14);
  g.add(head);

  // Decorative dorsal saddle patch
  const mid = new THREE.Mesh(new THREE.SphereGeometry(0.115, 10, 8), secondaryMat);
  mid.scale.set(0.72, 0.76, 1.45);
  mid.position.set(0, 0, -0.02);
  g.add(mid);

  // Pectoral fins
  const pecGeo = new THREE.PlaneGeometry(0.16, 0.09);
  for (const side of [-1, 1]) {
    const fin = new THREE.Mesh(pecGeo, finMat);
    fin.position.set(side * 0.11, -0.02, 0.04);
    fin.rotation.x = -Math.PI / 2 + 0.18;
    fin.rotation.z = side * -0.45;
    mid.add(fin);
  }

  const rear = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.26, 8), primaryMat);
  rear.rotation.x = -Math.PI / 2;
  rear.scale.set(0.68, 1.0, 0.85);
  rear.position.set(0, 0, -0.22);
  g.add(rear);

  const tail = new THREE.Mesh(new THREE.PlaneGeometry(0.02, 0.24), finMat);
  const tailFan = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.2, 4), finMat);
  tailFan.rotation.x = Math.PI / 2;
  tailFan.scale.set(0.2, 1.0, 1.15);
  tailFan.position.set(0, 0, -0.36);
  g.add(tailFan);
  tail.visible = false;

  return { mesh: g, segments: [mid, rear, tailFan] };
}
