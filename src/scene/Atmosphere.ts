import * as THREE from 'three';
import { TimeOfDay } from '../types';

export interface AtmospherePreset {
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  skyZenith: THREE.Color;
  skyHorizon: THREE.Color;
  skyGlow: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  mistColor: THREE.Color;
  mistOpacity: number;
  godRayOpacity: number;
  godRayColor: THREE.Color;
  starIntensity: number;
  lanternMultiplier: number;
  shrineGlow: number;
  bloomStrength: number;
  exposure: number;
}

export const ATMOSPHERE_PRESETS: Record<TimeOfDay, AtmospherePreset> = {
  dawn: {
    sunDir: new THREE.Vector3(0.72, 0.28, -0.63).normalize(),
    sunColor: new THREE.Color('#ffd4b8'),
    sunIntensity: 2.25,
    hemiSky: new THREE.Color('#a4b8d4'),
    hemiGround: new THREE.Color('#424a3e'),
    hemiIntensity: 1.05,
    skyZenith: new THREE.Color('#354f73'),
    skyHorizon: new THREE.Color('#e4c2b8'),
    skyGlow: new THREE.Color('#ffe0c2'),
    fogColor: new THREE.Color('#c8c4c8'),
    fogDensity: 0.0128,
    mistColor: new THREE.Color('#dce2ea'),
    mistOpacity: 0.34,
    godRayOpacity: 0.16,
    godRayColor: new THREE.Color('#ffe6d2'),
    starIntensity: 0.0,
    lanternMultiplier: 0.72,
    shrineGlow: 0.85,
    bloomStrength: 0.32,
    exposure: 1.06,
  },
  golden: {
    sunDir: new THREE.Vector3(-0.68, 0.32, -0.66).normalize(),
    sunColor: new THREE.Color('#ffb566'),
    sunIntensity: 3.1,
    hemiSky: new THREE.Color('#8eb0d6'),
    hemiGround: new THREE.Color('#4d3e2c'),
    hemiIntensity: 0.92,
    skyZenith: new THREE.Color('#234a78'),
    skyHorizon: new THREE.Color('#ebb176'),
    skyGlow: new THREE.Color('#ffd38c'),
    fogColor: new THREE.Color('#cfa784'),
    fogDensity: 0.0096,
    mistColor: new THREE.Color('#f0cfa8'),
    mistOpacity: 0.24,
    godRayOpacity: 0.22,
    godRayColor: new THREE.Color('#ffd28c'),
    starIntensity: 0.0,
    lanternMultiplier: 0.55,
    shrineGlow: 0.7,
    bloomStrength: 0.36,
    exposure: 1.08,
  },
  twilight: {
    sunDir: new THREE.Vector3(0.45, 0.42, 0.78).normalize(),
    sunColor: new THREE.Color('#6a8bc4'),
    sunIntensity: 0.75,
    hemiSky: new THREE.Color('#22355c'),
    hemiGround: new THREE.Color('#131922'),
    hemiIntensity: 0.55,
    skyZenith: new THREE.Color('#091326'),
    skyHorizon: new THREE.Color('#243859'),
    skyGlow: new THREE.Color('#4b6794'),
    fogColor: new THREE.Color('#182438'),
    fogDensity: 0.0112,
    mistColor: new THREE.Color('#496387'),
    mistOpacity: 0.2,
    godRayOpacity: 0.0,
    godRayColor: new THREE.Color('#6f90c2'),
    starIntensity: 0.95,
    lanternMultiplier: 2.35,
    shrineGlow: 2.25,
    bloomStrength: 0.62,
    exposure: 0.96,
  },
};

const skyVertexShader = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const skyFragmentShader = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uGlow;
  uniform vec3 uSunDir;
  uniform float uStarIntensity;
  uniform float uTime;

  varying vec3 vWorldDir;

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float hash21(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }
  float cloudFbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise2(p);
      p = p * 2.04 + vec2(13.1, 7.7);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float elev = clamp(dir.y, 0.0, 1.0);

    // Rayleigh-like zenith-to-horizon gradient
    float horizonCurve = pow(1.0 - elev, 2.8);
    vec3 col = mix(uZenith, uHorizon, horizonCurve);

    // Mie forward scattering halo around sun/moon
    float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
    float mieBroad = pow(sunDot, 5.0) * 0.42;
    float mieTight = pow(sunDot, 42.0) * 0.55;
    float sunDisc = smoothstep(0.9985, 0.9996, sunDot) * 2.2;
    col += uGlow * (mieBroad + mieTight + sunDisc) * (0.35 + 0.65 * (1.0 - uStarIntensity * 0.7));

    // Soft layered high-altitude mountain clouds lit by sun & horizon
    if (dir.y > 0.03) {
      vec2 cloudUv = dir.xz / (dir.y + 0.24) * 1.45 + vec2(uTime * 0.008, uTime * 0.003);
      float c = cloudFbm(cloudUv);
      float cDetail = cloudFbm(cloudUv * 2.2 - vec2(uTime * 0.005, 0.0));
      float cloudMask = smoothstep(0.46, 0.78, c * 0.75 + cDetail * 0.25);
      cloudMask *= smoothstep(0.03, 0.22, dir.y) * smoothstep(0.95, 0.45, dir.y);
      vec3 cloudBase = mix(uZenith * 0.75 + uHorizon * 0.35, uGlow * 1.05, 0.35 + 0.55 * pow(sunDot, 2.2));
      cloudBase = mix(cloudBase, vec3(0.16, 0.23, 0.36), uStarIntensity * 0.8);
      col = mix(col, cloudBase, cloudMask * 0.52);
    }

    // Subtle twilight stars
    if (uStarIntensity > 0.02 && dir.y > 0.06) {
      vec3 cell = floor(dir * 260.0);
      float h = hash31(cell);
      if (h > 0.994) {
        float twinkle = 0.65 + 0.35 * sin(uTime * 2.2 + h * 120.0);
        col += vec3(0.85, 0.92, 1.0) * uStarIntensity * smoothstep(0.06, 0.35, dir.y) * twinkle * 0.85;
      }
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

const mistVertexShader = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const mistFragmentShader = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uSpeed;

  varying vec2 vUv;
  varying vec3 vWorldPos;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.02;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 uv = vUv * 4.5 + vec2(uTime * uSpeed, uTime * uSpeed * 0.45);
    float n = fbm(uv);
    float radialFade = 1.0 - smoothstep(0.22, 0.5, length(vUv - 0.5));
    // Fade near camera so walking through mist never causes hard clipping
    float camDist = length(cameraPosition - vWorldPos);
    float nearFade = smoothstep(5.0, 18.0, camDist);

    float alpha = smoothstep(0.32, 0.78, n) * radialFade * nearFade * uOpacity;
    if (alpha < 0.005) discard;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

const godRayVertexShader = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  void main() {
    vUv = uv;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const godRayFragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uTime;
  uniform float uPhase;

  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;

  void main() {
    // Soft vertical fade at both ends of the beam + Fresnel edge softness
    float vertFade = smoothstep(0.0, 0.32, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
    float edgeFade = pow(abs(dot(vNormalView, vViewDir)), 1.65);
    float shimmer = 0.82 + 0.18 * sin(uTime * 0.7 + uPhase + vUv.y * 4.0);
    float alpha = vertFade * edgeFade * shimmer * uOpacity;
    if (alpha < 0.003) discard;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

export class AtmosphereSystem {
  readonly group = new THREE.Group();
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly fog: THREE.FogExp2;

  private readonly skyUniforms: Record<string, THREE.IUniform>;
  private readonly skyDome: THREE.Mesh;
  private readonly mistUniformsList: Array<Record<string, THREE.IUniform>> = [];
  private readonly rayMeshes: THREE.Mesh[] = [];
  private readonly rayUniformsList: Array<Record<string, THREE.IUniform>> = [];

  private currentPreset: AtmospherePreset;
  private targetPreset: AtmospherePreset;
  private currentTod: TimeOfDay = 'golden';

  constructor(scene: THREE.Scene) {
    this.group.name = 'Atmosphere';

    const initial = ATMOSPHERE_PRESETS.golden;
    this.currentPreset = clonePreset(initial);
    this.targetPreset = initial;

    // 1. Atmospheric Fog
    this.fog = new THREE.FogExp2(initial.fogColor.getHex(), initial.fogDensity);
    scene.fog = this.fog;

    // 2. Physical Sky Dome
    this.skyUniforms = {
      uZenith: { value: initial.skyZenith.clone() },
      uHorizon: { value: initial.skyHorizon.clone() },
      uGlow: { value: initial.skyGlow.clone() },
      uSunDir: { value: initial.sunDir.clone() },
      uStarIntensity: { value: initial.starIntensity },
      uTime: { value: 0 },
    };
    this.skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(460, 32, 20),
      new THREE.ShaderMaterial({
        vertexShader: skyVertexShader,
        fragmentShader: skyFragmentShader,
        uniforms: this.skyUniforms,
        side: THREE.BackSide,
        depthWrite: false,
      })
    );
    this.group.add(this.skyDome);

    // 3. Directional Sun/Moon Light with High-Resolution Player-Following Shadows
    this.sunLight = new THREE.DirectionalLight(initial.sunColor, initial.sunIntensity);
    this.sunLight.position.copy(initial.sunDir).multiplyScalar(95);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 220;
    const d = 46;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;
    this.group.add(this.sunLight, this.sunLight.target);

    // 4. Hemisphere Ambient Fill
    this.hemiLight = new THREE.HemisphereLight(
      initial.hemiSky,
      initial.hemiGround,
      initial.hemiIntensity
    );
    this.group.add(this.hemiLight);

    // 5. Layered Height-Based Mountain Mist Sheets
    const mistLayers = [
      { y: 1.85, z: 22, size: 120, speed: 0.016, mult: 1.0 },
      { y: 7.5, z: 2, size: 135, speed: -0.012, mult: 0.78 },
      { y: 15.2, z: -26, size: 150, speed: 0.01, mult: 0.65 },
    ];
    for (const layer of mistLayers) {
      const u: Record<string, THREE.IUniform> = {
        uTime: { value: 0 },
        uColor: { value: initial.mistColor.clone() },
        uOpacity: { value: initial.mistOpacity * layer.mult },
        uSpeed: { value: layer.speed },
        _mult: { value: layer.mult },
      };
      const geo = new THREE.PlaneGeometry(layer.size, layer.size);
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(
        geo,
        new THREE.ShaderMaterial({
          vertexShader: mistVertexShader,
          fragmentShader: mistFragmentShader,
          uniforms: u,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      mesh.position.set(0, layer.y, layer.z);
      mesh.renderOrder = 3;
      this.mistUniformsList.push(u);
      this.group.add(mesh);
    }

    // 6. Soft Sunbeams / God Rays filtering through the cedars
    const rayAnchors = [
      new THREE.Vector3(-3, 7, 31),
      new THREE.Vector3(6, 6.5, 22),
      new THREE.Vector3(-4, 9.5, 8),
      new THREE.Vector3(4, 13.5, -5),
      new THREE.Vector3(-6, 17.5, -23),
      new THREE.Vector3(5, 18.0, -25),
    ];
    const rayGeo = new THREE.CylinderGeometry(1.1, 3.8, 26, 14, 1, true);
    rayAnchors.forEach((pos, idx) => {
      const u: Record<string, THREE.IUniform> = {
        uColor: { value: initial.godRayColor.clone() },
        uOpacity: { value: initial.godRayOpacity },
        uTime: { value: 0 },
        uPhase: { value: idx * 1.4 },
      };
      const mesh = new THREE.Mesh(
        rayGeo,
        new THREE.ShaderMaterial({
          vertexShader: godRayVertexShader,
          fragmentShader: godRayFragmentShader,
          uniforms: u,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      mesh.position.copy(pos);
      mesh.renderOrder = 4;
      this.rayMeshes.push(mesh);
      this.rayUniformsList.push(u);
      this.group.add(mesh);
    });
    this.alignGodRays(initial.sunDir);
  }

  setTimeOfDay(tod: TimeOfDay, instant = false): void {
    this.currentTod = tod;
    this.targetPreset = ATMOSPHERE_PRESETS[tod];
    if (instant) {
      this.currentPreset = clonePreset(this.targetPreset);
    }
  }

  getTimeOfDay(): TimeOfDay {
    return this.currentTod;
  }

  getCurrentState(): AtmospherePreset {
    return this.currentPreset;
  }

  setShadowMapSize(size: number): void {
    if (this.sunLight.shadow.mapSize.x !== size) {
      this.sunLight.shadow.mapSize.set(size, size);
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
    }
  }

  update(
    time: number,
    dt: number,
    waterUniforms: Record<string, THREE.IUniform>,
    shrineGlowMaterials: THREE.MeshStandardMaterial[],
    shrineInteriorLight: THREE.PointLight,
    renderer: THREE.WebGLRenderer,
    cameraPos?: THREE.Vector3
  ): void {
    const blend = Math.min(1, dt * 2.2);
    const c = this.currentPreset;
    const t = this.targetPreset;

    c.sunDir.lerp(t.sunDir, blend).normalize();
    c.sunColor.lerp(t.sunColor, blend);
    c.sunIntensity += (t.sunIntensity - c.sunIntensity) * blend;
    c.hemiSky.lerp(t.hemiSky, blend);
    c.hemiGround.lerp(t.hemiGround, blend);
    c.hemiIntensity += (t.hemiIntensity - c.hemiIntensity) * blend;
    c.skyZenith.lerp(t.skyZenith, blend);
    c.skyHorizon.lerp(t.skyHorizon, blend);
    c.skyGlow.lerp(t.skyGlow, blend);
    c.fogColor.lerp(t.fogColor, blend);
    c.fogDensity += (t.fogDensity - c.fogDensity) * blend;
    c.mistColor.lerp(t.mistColor, blend);
    c.mistOpacity += (t.mistOpacity - c.mistOpacity) * blend;
    c.godRayOpacity += (t.godRayOpacity - c.godRayOpacity) * blend;
    c.godRayColor.lerp(t.godRayColor, blend);
    c.starIntensity += (t.starIntensity - c.starIntensity) * blend;
    c.lanternMultiplier += (t.lanternMultiplier - c.lanternMultiplier) * blend;
    c.shrineGlow += (t.shrineGlow - c.shrineGlow) * blend;
    c.bloomStrength += (t.bloomStrength - c.bloomStrength) * blend;
    c.exposure += (t.exposure - c.exposure) * blend;

    // Snap directional shadow focus to 1m grid near player so shadows stay razor-sharp without swimming
    const snapX = cameraPos ? Math.round(cameraPos.x) : 0;
    const snapY = cameraPos ? Math.round(cameraPos.y * 0.5) * 2 : 6;
    const snapZ = cameraPos ? Math.round(cameraPos.z) : 0;
    this.sunLight.target.position.set(snapX, snapY, snapZ);
    this.sunLight.target.updateMatrixWorld();
    this.sunLight.position
      .copy(c.sunDir)
      .multiplyScalar(95)
      .add(this.sunLight.target.position);

    if (cameraPos) {
      this.skyDome.position.set(cameraPos.x, 0, cameraPos.z);
    }

    this.sunLight.color.copy(c.sunColor);
    this.sunLight.intensity = c.sunIntensity;
    this.hemiLight.color.copy(c.hemiSky);
    this.hemiLight.groundColor.copy(c.hemiGround);
    this.hemiLight.intensity = c.hemiIntensity;

    this.fog.color.copy(c.fogColor);
    this.fog.density = c.fogDensity;
    renderer.toneMappingExposure = c.exposure;

    // Sky uniforms
    this.skyUniforms.uZenith.value.copy(c.skyZenith);
    this.skyUniforms.uHorizon.value.copy(c.skyHorizon);
    this.skyUniforms.uGlow.value.copy(c.skyGlow);
    this.skyUniforms.uSunDir.value.copy(c.sunDir);
    this.skyUniforms.uStarIntensity.value = c.starIntensity;
    this.skyUniforms.uTime.value = time;

    // Mist sheets
    for (const u of this.mistUniformsList) {
      u.uTime.value = time;
      u.uColor.value.copy(c.mistColor);
      u.uOpacity.value = c.mistOpacity * (u._mult.value as number);
    }

    // God rays
    this.alignGodRays(c.sunDir);
    for (const u of this.rayUniformsList) {
      u.uTime.value = time;
      u.uColor.value.copy(c.godRayColor);
      u.uOpacity.value = c.godRayOpacity;
    }

    // Synchronize pond water reflections & fog
    waterUniforms.uSunDir.value.copy(c.sunDir);
    waterUniforms.uSunColor.value.copy(c.sunColor);
    waterUniforms.uSkyZenith.value.copy(c.skyZenith);
    waterUniforms.uSkyHorizon.value.copy(c.skyHorizon);
    waterUniforms.uFogColor.value.copy(c.fogColor);
    waterUniforms.uFogDensity.value = c.fogDensity;
    waterUniforms.uLanternGlow.value = c.lanternMultiplier * 0.55;

    // Shrine warm glowing interior screens
    for (const mat of shrineGlowMaterials) {
      mat.emissiveIntensity = c.shrineGlow;
    }
    shrineInteriorLight.intensity = 2.6 * c.shrineGlow;
  }

  private alignGodRays(sunDir: THREE.Vector3): void {
    const up = new THREE.Vector3(0, 1, 0);
    const quat = new THREE.Quaternion().setFromUnitVectors(up, sunDir.clone().normalize());
    for (const m of this.rayMeshes) {
      m.quaternion.copy(quat);
      m.visible = this.currentPreset.godRayOpacity > 0.008;
    }
  }
}

function clonePreset(p: AtmospherePreset): AtmospherePreset {
  return {
    sunDir: p.sunDir.clone(),
    sunColor: p.sunColor.clone(),
    sunIntensity: p.sunIntensity,
    hemiSky: p.hemiSky.clone(),
    hemiGround: p.hemiGround.clone(),
    hemiIntensity: p.hemiIntensity,
    skyZenith: p.skyZenith.clone(),
    skyHorizon: p.skyHorizon.clone(),
    skyGlow: p.skyGlow.clone(),
    fogColor: p.fogColor.clone(),
    fogDensity: p.fogDensity,
    mistColor: p.mistColor.clone(),
    mistOpacity: p.mistOpacity,
    godRayOpacity: p.godRayOpacity,
    godRayColor: p.godRayColor.clone(),
    starIntensity: p.starIntensity,
    lanternMultiplier: p.lanternMultiplier,
    shrineGlow: p.shrineGlow,
    bloomStrength: p.bloomStrength,
    exposure: p.exposure,
  };
}
