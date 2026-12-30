import * as THREE from 'three';
import type { ZonePalette } from '../zones/types';
import { createRng } from '../utils/prng';
import { lerp } from '../utils/math';

export interface SkyEnvironment {
  skyMesh: THREE.Mesh;
  starsMesh: THREE.Points;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  fog: THREE.FogExp2;
  neutralEnvMap: THREE.Texture;
  applyPaletteImmediate(palette: ZonePalette): void;
  lerpPalette(target: ZonePalette, dt: number): void;
  updateSunFollow(targetPos: THREE.Vector3, shadowMapSize: number, shadowsEnabled: boolean): void;
  dispose(): void;
}

const SHADOW_HALF_EXTENT = 40;

const SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uTopColor;
  uniform vec3 uMidColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform float uTime;
  uniform float uCloudAmount;
  varying vec3 vWorldDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }
  float fbm(vec2 p) {
    float sum = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 4; i++) {
      sum += valueNoise(p) * amp;
      p = p * 2.03 + vec2(17.1, 9.2);
      amp *= 0.5;
    }
    return sum;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = clamp(dir.y, -0.1, 1.0);
    float tLow = smoothstep(-0.02, 0.26, h);
    float tHigh = smoothstep(0.2, 0.82, h);
    vec3 col = mix(uHorizonColor, uMidColor, tLow);
    col = mix(col, uTopColor, tHigh);
    // Atmospheric horizon haze band blends distant ridges & skylines naturally into sky
    float haze = pow(1.0 - smoothstep(-0.02, 0.14, h), 2.2) * 0.34;
    col = mix(col, uHorizonColor * 1.08, haze);

    float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
    float dayMask = smoothstep(0.14, 0.34, dot(uHorizonColor, vec3(0.299, 0.587, 0.114)));

    // Procedural multi-octave cloud deck (zero textures, zero extra draw calls).
    float cloudMask = 0.0;
    if (dir.y > 0.005) {
      vec2 cuv = dir.xz / (dir.y + 0.24) * 1.35 + vec2(uTime * 0.55, uTime * 0.16);
      float n = fbm(cuv);
      float base = fbm(cuv * 2.4 + vec2(4.1, 1.7));
      float density = smoothstep(0.46, 0.76, n * 0.72 + base * 0.28);
      cloudMask = density * smoothstep(0.005, 0.16, dir.y) * uCloudAmount;
      vec3 cloudShade = mix(uMidColor * 0.74, uTopColor * 0.92, smoothstep(0.08, 0.68, dir.y));
      float lit = smoothstep(0.3, 0.92, n * 0.75 + base * 0.25);
      vec3 cloudLit = mix(uHorizonColor, vec3(1.0), 0.42) + uSunColor * (0.18 + 0.22 * pow(sunDot, 3.0));
      vec3 cloudCol = mix(cloudShade, cloudLit, lit * 0.78);
      col = mix(col, cloudCol, clamp(cloudMask, 0.0, 0.72));
    }

    float halo = pow(sunDot, 16.0) * 0.42 * dayMask;
    float disc = smoothstep(0.9965, 0.999, sunDot) * 1.35 * dayMask * (1.0 - clamp(cloudMask * 1.2, 0.0, 0.85));
    col += uSunColor * (halo * (1.0 - clamp(cloudMask, 0.0, 0.55)) + disc);
    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createSkyEnvironment(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  initialPalette: ZonePalette,
  shadowsEnabled: boolean,
  shadowMapSize: number
): SkyEnvironment {
  // Guardrail #1: bake ONE neutral PMREMGenerator environment texture at startup (no mid-race stalls).
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x283248);

  const overheadPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 24),
    new THREE.MeshBasicMaterial({ color: 0xffe6cc, side: THREE.DoubleSide })
  );
  overheadPanel.position.set(0, 9, 0);
  overheadPanel.rotation.x = Math.PI / 2;
  envScene.add(overheadPanel);

  const sideCoolPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(28, 8),
    new THREE.MeshBasicMaterial({ color: 0x8bb6f2, side: THREE.DoubleSide })
  );
  sideCoolPanel.position.set(-12, 3, 0);
  sideCoolPanel.rotation.y = Math.PI / 2;
  envScene.add(sideCoolPanel);

  const sideWarmPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(28, 8),
    new THREE.MeshBasicMaterial({ color: 0xffa76c, side: THREE.DoubleSide })
  );
  sideWarmPanel.position.set(12, 2.5, -4);
  sideWarmPanel.rotation.y = -Math.PI / 2;
  envScene.add(sideWarmPanel);

  const groundBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(36, 36),
    new THREE.MeshBasicMaterial({ color: 0x1b1e28, side: THREE.DoubleSide })
  );
  groundBounce.position.set(0, -4, 0);
  groundBounce.rotation.x = -Math.PI / 2;
  envScene.add(groundBounce);

  const horizonStrip = new THREE.Mesh(
    new THREE.CylinderGeometry(24, 24, 5, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xe8b78a, side: THREE.BackSide })
  );
  horizonStrip.position.set(0, 1.2, 0);
  envScene.add(horizonStrip);

  const envTarget = pmrem.fromScene(envScene, 0.04);
  const neutralEnvMap = envTarget.texture;
  scene.environment = neutralEnvMap;
  scene.environmentIntensity = 0.9;

  pmrem.dispose();
  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
  });

  const sunDirVec = new THREE.Vector3(...initialPalette.sunDir).normalize();
  const targetSunDir = sunDirVec.clone();
  const tmpColor = new THREE.Color();

  const cloudAmountFor = (p: ZonePalette): number =>
    Math.max(0.16, Math.min(0.82, 0.78 - p.starVisibility * 0.62));

  const skyUniforms = {
    uTopColor: { value: new THREE.Color(initialPalette.skyTopHex) },
    uMidColor: { value: new THREE.Color(initialPalette.skyMidHex) },
    uHorizonColor: { value: new THREE.Color(initialPalette.skyHorizonHex) },
    uSunColor: { value: new THREE.Color(initialPalette.sunColorHex) },
    uSunDir: { value: sunDirVec.clone() },
    uTime: { value: 0 },
    uCloudAmount: { value: cloudAmountFor(initialPalette) },
  };

  const skyGeo = new THREE.SphereGeometry(1380, 24, 16);
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;
  scene.add(skyMesh);

  // Soft circular glowing starfield texture (kills hard square pixels!) fading in only at twilight/night
  const starCanvas = document.createElement('canvas');
  starCanvas.width = 64;
  starCanvas.height = 64;
  const sCtx = starCanvas.getContext('2d');
  if (sCtx) {
    const sg = sCtx.createRadialGradient(32, 32, 1, 32, 32, 30);
    sg.addColorStop(0.0, 'rgba(255,255,255,1.0)');
    sg.addColorStop(0.32, 'rgba(224,240,255,0.85)');
    sg.addColorStop(0.65, 'rgba(180,214,255,0.18)');
    sg.addColorStop(1.0, 'rgba(160,200,255,0)');
    sCtx.fillStyle = sg;
    sCtx.fillRect(0, 0, 64, 64);
  }
  const starTex = new THREE.CanvasTexture(starCanvas);
  starTex.colorSpace = THREE.SRGBColorSpace;

  const starCount = 460;
  const starPositions = new Float32Array(starCount * 3);
  const rng = createRng(9123);
  for (let i = 0; i < starCount; i++) {
    const theta = rng.range(0, Math.PI * 2);
    const phi = rng.range(0.16, Math.PI * 0.48);
    const r = 1220;
    starPositions[i * 3] = Math.cos(theta) * Math.cos(phi) * r;
    starPositions[i * 3 + 1] = Math.sin(phi) * r;
    starPositions[i * 3 + 2] = Math.sin(theta) * Math.cos(phi) * r;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  const starMat = new THREE.PointsMaterial({
    map: starTex,
    color: 0xf0f7ff,
    size: 7.5,
    sizeAttenuation: false,
    transparent: true,
    opacity: initialPalette.starVisibility,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const starsMesh = new THREE.Points(starGeo, starMat);
  starsMesh.frustumCulled = false;
  starsMesh.visible = initialPalette.starVisibility > 0.02;
  scene.add(starsMesh);

  // Soft night-only moon orb positioned right-of-center clear of the top progress bar
  const moonCanvas = document.createElement('canvas');
  moonCanvas.width = 128;
  moonCanvas.height = 128;
  const mCtx = moonCanvas.getContext('2d');
  if (mCtx) {
    const mg = mCtx.createRadialGradient(64, 64, 18, 64, 64, 62);
    mg.addColorStop(0.0, 'rgba(244, 248, 255, 0.98)');
    mg.addColorStop(0.32, 'rgba(210, 228, 255, 0.85)');
    mg.addColorStop(0.55, 'rgba(150, 192, 245, 0.2)');
    mg.addColorStop(1.0, 'rgba(120, 165, 230, 0)');
    mCtx.fillStyle = mg;
    mCtx.fillRect(0, 0, 128, 128);
  }
  const moonTex = new THREE.CanvasTexture(moonCanvas);
  moonTex.colorSpace = THREE.SRGBColorSpace;
  const moonMat = new THREE.SpriteMaterial({
    map: moonTex,
    transparent: true,
    opacity: Math.max(0, (initialPalette.starVisibility - 0.35) * 1.4),
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const moonSprite = new THREE.Sprite(moonMat);
  moonSprite.scale.set(170, 170, 1);
  moonSprite.visible = moonMat.opacity > 0.02;
  scene.add(moonSprite);

  const fog = new THREE.FogExp2(initialPalette.fogHex, initialPalette.fogDensity);
  scene.fog = fog;

  const hemiLight = new THREE.HemisphereLight(
    initialPalette.hemiSkyHex,
    initialPalette.hemiGroundHex,
    initialPalette.hemiIntensity
  );
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(initialPalette.sunColorHex, initialPalette.sunIntensity);
  sunLight.position.copy(sunDirVec).multiplyScalar(75);
  sunLight.castShadow = shadowsEnabled;
  sunLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  sunLight.shadow.camera.near = 5;
  sunLight.shadow.camera.far = 190;
  sunLight.shadow.camera.left = -SHADOW_HALF_EXTENT;
  sunLight.shadow.camera.right = SHADOW_HALF_EXTENT;
  sunLight.shadow.camera.top = SHADOW_HALF_EXTENT;
  sunLight.shadow.camera.bottom = -SHADOW_HALF_EXTENT;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.03;
  scene.add(sunLight);
  scene.add(sunLight.target);

  renderer.toneMappingExposure = initialPalette.exposure;

  const applyPaletteImmediate = (palette: ZonePalette): void => {
    skyUniforms.uTopColor.value.setHex(palette.skyTopHex);
    skyUniforms.uMidColor.value.setHex(palette.skyMidHex);
    skyUniforms.uHorizonColor.value.setHex(palette.skyHorizonHex);
    skyUniforms.uSunColor.value.setHex(palette.sunColorHex);
    sunDirVec.set(...palette.sunDir).normalize();
    skyUniforms.uSunDir.value.copy(sunDirVec);
    fog.color.setHex(palette.fogHex);
    fog.density = palette.fogDensity;
    sunLight.color.setHex(palette.sunColorHex);
    sunLight.intensity = palette.sunIntensity;
    hemiLight.color.setHex(palette.hemiSkyHex);
    hemiLight.groundColor.setHex(palette.hemiGroundHex);
    hemiLight.intensity = palette.hemiIntensity;
    renderer.toneMappingExposure = palette.exposure;
    skyUniforms.uCloudAmount.value = cloudAmountFor(palette);
    starMat.opacity = palette.starVisibility;
    starsMesh.visible = palette.starVisibility > 0.02;
    moonMat.opacity = Math.max(0, (palette.starVisibility - 0.35) * 1.35);
    moonSprite.visible = moonMat.opacity > 0.02;
  };

  const lerpPalette = (target: ZonePalette, dt: number): void => {
    const k = 1 - Math.exp(-1.15 * dt);
    skyUniforms.uTopColor.value.lerp(tmpColor.setHex(target.skyTopHex), k);
    skyUniforms.uMidColor.value.lerp(tmpColor.setHex(target.skyMidHex), k);
    skyUniforms.uHorizonColor.value.lerp(tmpColor.setHex(target.skyHorizonHex), k);
    skyUniforms.uSunColor.value.lerp(tmpColor.setHex(target.sunColorHex), k);
    targetSunDir.set(...target.sunDir).normalize();
    sunDirVec.lerp(targetSunDir, k).normalize();
    skyUniforms.uSunDir.value.copy(sunDirVec);
    fog.color.lerp(tmpColor.setHex(target.fogHex), k);
    fog.density = lerp(fog.density, target.fogDensity, k);
    sunLight.color.lerp(tmpColor.setHex(target.sunColorHex), k);
    sunLight.intensity = lerp(sunLight.intensity, target.sunIntensity, k);
    hemiLight.color.lerp(tmpColor.setHex(target.hemiSkyHex), k);
    hemiLight.groundColor.lerp(tmpColor.setHex(target.hemiGroundHex), k);
    hemiLight.intensity = lerp(hemiLight.intensity, target.hemiIntensity, k);
    renderer.toneMappingExposure = lerp(renderer.toneMappingExposure, target.exposure, k);
    skyUniforms.uCloudAmount.value = lerp(skyUniforms.uCloudAmount.value, cloudAmountFor(target), k);
    starMat.opacity = lerp(starMat.opacity, target.starVisibility, k);
    starsMesh.visible = starMat.opacity > 0.02;
    moonMat.opacity = lerp(moonMat.opacity, Math.max(0, (target.starVisibility - 0.35) * 1.35), k);
    moonSprite.visible = moonMat.opacity > 0.02;
  };

  const lightRight = new THREE.Vector3();
  const lightUp = new THREE.Vector3();
  const snapCenter = new THREE.Vector3();

  const updateSunFollow = (
    targetPos: THREE.Vector3,
    activeShadowSize: number,
    activeShadows: boolean
  ): void => {
    skyMesh.position.copy(targetPos);
    starsMesh.position.copy(targetPos);
    moonSprite.position.set(targetPos.x + 560, targetPos.y + 390, targetPos.z - 840);
    skyUniforms.uTime.value = performance.now() * 0.00002;

    sunLight.castShadow = activeShadows;
    if (sunLight.shadow.mapSize.x !== activeShadowSize) {
      sunLight.shadow.mapSize.set(activeShadowSize, activeShadowSize);
      sunLight.shadow.map?.dispose();
      sunLight.shadow.map = null;
    }

    if (!activeShadows) {
      sunLight.target.position.copy(targetPos);
      sunLight.position.copy(targetPos).addScaledVector(sunDirVec, 75);
      return;
    }

    const texelWorldSize = (SHADOW_HALF_EXTENT * 2) / activeShadowSize;
    lightRight.set(1, 0, 0);
    if (Math.abs(sunDirVec.x) > 0.9) lightRight.set(0, 0, 1);
    lightUp.crossVectors(sunDirVec, lightRight).normalize();
    lightRight.crossVectors(lightUp, sunDirVec).normalize();

    const rCoord = Math.round(targetPos.dot(lightRight) / texelWorldSize) * texelWorldSize;
    const uCoord = Math.round(targetPos.dot(lightUp) / texelWorldSize) * texelWorldSize;
    const dCoord = targetPos.dot(sunDirVec);

    snapCenter
      .set(0, 0, 0)
      .addScaledVector(lightRight, rCoord)
      .addScaledVector(lightUp, uCoord)
      .addScaledVector(sunDirVec, dCoord);

    sunLight.target.position.copy(snapCenter);
    sunLight.position.copy(snapCenter).addScaledVector(sunDirVec, 75);
  };

  const dispose = (): void => {
    skyGeo.dispose();
    skyMat.dispose();
    starTex.dispose();
    starGeo.dispose();
    starMat.dispose();
    moonTex.dispose();
    moonMat.dispose();
    envTarget.dispose();
  };

  return {
    skyMesh,
    starsMesh,
    sunLight,
    hemiLight,
    fog,
    neutralEnvMap,
    applyPaletteImmediate,
    lerpPalette,
    updateSunFollow,
    dispose,
  };
}
