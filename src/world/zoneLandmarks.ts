import * as THREE from 'three';
import type { QualityPreset, ZoneId } from '../core/types';
import type { SplineSample, SplineTrack, ZoneBoundary } from './splineTrack';
import {
  createCoastalFoamTexture,
  createKonarkStoneTexture,
  createLighthouseStripeTexture,
  createRadialGlowTexture,
  createSoftPuffTexture,
  createSpillwayFoamTexture,
  createWaterNormalTexture,
  createWaterWaveTexture,
  type RoadTextureBundle,
} from './textures';
import { boxGeoAt, mergePartGeometries } from '../utils/geometry';
import { createRng } from '../utils/prng';

export interface ZoneLandmarksController {
  group: THREE.Group;
  update(playerS: number, dt: number, elapsedSec: number): void;
  dispose(): void;
}

interface LandmarkSection {
  zoneId: ZoneId;
  boundary: ZoneBoundary;
  group: THREE.Group;
  update?(elapsedSec: number, dt: number): void;
}

function buildOffsetRibbon(
  samples: readonly SplineSample[],
  dLeft: number,
  dRight: number,
  yLeft: number,
  yRight: number,
  uvMeters: number
): THREE.BufferGeometry {
  const n = samples.length;
  const positions = new Float32Array(n * 2 * 3);
  const normals = new Float32Array(n * 2 * 3);
  const uvs = new Float32Array(n * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i < n; i++) {
    const s = samples[i];
    const vi = i * 6;
    positions[vi] = s.position.x + s.right.x * dLeft;
    positions[vi + 1] = s.position.y + yLeft;
    positions[vi + 2] = s.position.z + s.right.z * dLeft;
    positions[vi + 3] = s.position.x + s.right.x * dRight;
    positions[vi + 4] = s.position.y + yRight;
    positions[vi + 5] = s.position.z + s.right.z * dRight;

    normals[vi] = 0;
    normals[vi + 1] = 1;
    normals[vi + 2] = 0;
    normals[vi + 3] = 0;
    normals[vi + 4] = 1;
    normals[vi + 5] = 0;

    const v = s.s / uvMeters;
    const ui = i * 4;
    uvs[ui] = 0;
    uvs[ui + 1] = v;
    uvs[ui + 2] = 1;
    uvs[ui + 3] = v;

    if (i < n - 1) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function getZoneSamples(track: SplineTrack, boundary: ZoneBoundary, margin = 160): SplineSample[] {
  const start = Math.max(0, boundary.startS - margin);
  const end = Math.min(track.totalLength, boundary.endS + margin);
  return track.getAllSamples().filter((s) => s.s >= start && s.s <= end);
}

// Displaced multi-peak ridged mountain strip with elevation vertex coloring (replaces olive bean-blobs)
function buildRidgedRangeMesh(
  samples: readonly SplineSample[],
  dInner: number,
  dOuter: number,
  baseY: number,
  peakHeight: number,
  seed: number,
  baseHex: number,
  midHex: number,
  crestHex: number
): THREE.Mesh {
  const step = Math.max(1, Math.floor(samples.length / 44));
  const picked: SplineSample[] = [];
  for (let i = 0; i < samples.length; i += step) picked.push(samples[i]);
  if (picked[picked.length - 1] !== samples[samples.length - 1]) {
    picked.push(samples[samples.length - 1]);
  }
  const cols = 4;
  const rows = picked.length;
  const positions = new Float32Array(rows * cols * 3);
  const colors = new Float32Array(rows * cols * 3);
  const indices: number[] = [];

  const cBase = new THREE.Color(baseHex);
  const cMid = new THREE.Color(midHex);
  const cCrest = new THREE.Color(crestHex);
  const cTmp = new THREE.Color();

  for (let r = 0; r < rows; r++) {
    const s = picked[r];
    const tEnd = Math.sin((r / Math.max(1, rows - 1)) * Math.PI);
    const envelope = Math.min(1, tEnd * 2.8);
    for (let k = 0; k < cols; k++) {
      const f = k / (cols - 1);
      const d = dInner + (dOuter - dInner) * f;
      const ridgeProfile = f === 0 || f === 1 ? 0 : Math.sin(f * Math.PI);
      const noise =
        0.55 +
        Math.sin(r * 0.62 + seed) * 0.25 +
        Math.cos(r * 1.18 + k * 1.9 + seed * 0.5) * 0.2;
      const h = ridgeProfile * Math.max(0.15, noise) * peakHeight * envelope;
      const vi = (r * cols + k) * 3;
      positions[vi] = s.position.x + s.right.x * d;
      positions[vi + 1] = s.position.y + baseY + h;
      positions[vi + 2] = s.position.z + s.right.z * d;

      const hFrac = h / Math.max(1, peakHeight);
      if (hFrac < 0.45) cTmp.copy(cBase).lerp(cMid, hFrac / 0.45);
      else cTmp.copy(cMid).lerp(cCrest, Math.min(1, (hFrac - 0.45) / 0.5));
      colors[vi] = cTmp.r;
      colors[vi + 1] = cTmp.g;
      colors[vi + 2] = cTmp.b;

      if (r < rows - 1 && k < cols - 1) {
        const a = r * cols + k;
        const b = a + 1;
        const c = (r + 1) * cols + k;
        const dIdx = c + 1;
        indices.push(a, b, c, b, dIdx, c);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.96,
      metalness: 0.0,
      side: THREE.DoubleSide,
    })
  );
}

function buildMultiTierTrees(
  track: SplineTrack,
  boundary: ZoneBoundary,
  count: number,
  sideRule: 'both' | 'left',
  minDist: number,
  maxDist: number,
  tallCasuarina: boolean,
  seed: number
): THREE.Group {
  const group = new THREE.Group();
  const rng = createRng(seed);
  const dummy = new THREE.Object3D();
  const trunkInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(tallCasuarina ? 0.14 : 0.16, tallCasuarina ? 0.24 : 0.34, tallCasuarina ? 8.6 : 5.2, 6),
    new THREE.MeshStandardMaterial({ color: tallCasuarina ? 0x524034 : 0x4b3828, roughness: 0.94 }),
    count
  );
  const foliageGeo = new THREE.DodecahedronGeometry(tallCasuarina ? 1.85 : 2.35, 0);
  const foliageMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.02 });
  const tierBottom = new THREE.InstancedMesh(foliageGeo, foliageMat, count);
  const tierMid = new THREE.InstancedMesh(foliageGeo, foliageMat, count);
  const tierTop = new THREE.InstancedMesh(foliageGeo, foliageMat, count);
  const leafPalette = tallCasuarina
    ? [0x24483a, 0x2c5642, 0x1e3c30, 0x355e44]
    : [0x264b34, 0x2f5a38, 0x38663a, 0x24422f];
  const color = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const s = rng.range(boundary.startS + 16, boundary.endS - 16);
    const sample = track.getSample(s);
    const side = sideRule === 'left' ? -1 : i % 2 === 0 ? -1 : 1;
    const dist = rng.range(minDist, maxDist);
    const scale = rng.range(0.78, 1.38);
    const bx = sample.position.x + sample.right.x * side * dist;
    const by = sample.position.y;
    const bz = sample.position.z + sample.right.z * side * dist;

    dummy.position.set(bx, by + (tallCasuarina ? 4.0 : 2.2) * scale, bz);
    dummy.rotation.set(0, rng.range(0, Math.PI * 2), 0);
    dummy.scale.set(scale, scale, scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    const hBase = tallCasuarina ? 7.0 : 4.9;
    dummy.position.set(bx + rng.range(-0.3, 0.3), by + hBase * scale, bz + rng.range(-0.3, 0.3));
    dummy.scale.set(scale * (tallCasuarina ? 0.94 : 1.18), scale * (tallCasuarina ? 1.1 : 0.62), scale * (tallCasuarina ? 0.94 : 1.12));
    dummy.updateMatrix();
    tierBottom.setMatrixAt(i, dummy.matrix);

    dummy.position.set(bx + rng.range(-0.35, 0.35), by + (hBase + (tallCasuarina ? 2.2 : 1.5)) * scale, bz + rng.range(-0.35, 0.35));
    dummy.scale.set(scale * (tallCasuarina ? 0.72 : 0.96), scale * (tallCasuarina ? 1.0 : 0.72), scale * (tallCasuarina ? 0.72 : 0.92));
    dummy.updateMatrix();
    tierMid.setMatrixAt(i, dummy.matrix);

    dummy.position.set(bx + rng.range(-0.2, 0.2), by + (hBase + (tallCasuarina ? 4.0 : 2.8)) * scale, bz + rng.range(-0.2, 0.2));
    dummy.scale.set(scale * (tallCasuarina ? 0.48 : 0.66), scale * (tallCasuarina ? 0.85 : 0.56), scale * (tallCasuarina ? 0.48 : 0.66));
    dummy.updateMatrix();
    tierTop.setMatrixAt(i, dummy.matrix);

    color.setHex(rng.pick(leafPalette));
    tierBottom.setColorAt(i, color);
    tierMid.setColorAt(i, color.clone().offsetHSL(0.01, 0.03, 0.035));
    tierTop.setColorAt(i, color.clone().offsetHSL(0.02, 0.04, 0.06));
  }
  trunkInst.instanceMatrix.needsUpdate = true;
  tierBottom.instanceMatrix.needsUpdate = true;
  tierMid.instanceMatrix.needsUpdate = true;
  tierTop.instanceMatrix.needsUpdate = true;
  if (tierBottom.instanceColor) tierBottom.instanceColor.needsUpdate = true;
  if (tierMid.instanceColor) tierMid.instanceColor.needsUpdate = true;
  if (tierTop.instanceColor) tierTop.instanceColor.needsUpdate = true;
  group.add(trunkInst, tierBottom, tierMid, tierTop);
  return group;
}

function buildSkylineCluster(
  track: SplineTrack,
  boundary: ZoneBoundary,
  textures: RoadTextureBundle,
  targetCount: number,
  neonAccents: boolean,
  seed: number,
  clearRightRange?: readonly [number, number]
): THREE.Group {
  const group = new THREE.Group();
  const rng = createRng(seed);
  const dummy = new THREE.Object3D();
  const matrices: THREE.Matrix4[] = [];
  const capMatrices: THREE.Matrix4[] = [];
  const crownMatrices: THREE.Matrix4[] = [];
  const stripMatrices: THREE.Matrix4[] = [];
  const awningMatrices: THREE.Matrix4[] = [];

  const gantries = boundary.zone.gantries;
  for (let i = 0; i < targetCount * 3 && matrices.length < targetCount; i++) {
    const localS = rng.range(70, boundary.endS - boundary.startS - 100);
    const nearGantry = gantries.some((g) => Math.abs(localS - g.offsetM) < 75);
    if (nearGantry) continue;

    let side = matrices.length % 2 === 0 ? -1 : 1;
    // Keep Dhauli Shanti Stupa RIGHT ridge sightline 100% open and unobstructed!
    if (clearRightRange && side === 1 && localS >= clearRightRange[0] && localS <= clearRightRange[1]) {
      side = -1;
    }

    const s = boundary.startS + localS;
    const sample = track.getSample(s);
    const dist = rng.range(neonAccents ? 44 : 50, neonAccents ? 124 : 128);
    const w = rng.range(12, 28);
    const h = rng.range(neonAccents ? 20 : 12, neonAccents ? 66 : 34);
    const d = rng.range(12, 28);
    const yaw = Math.atan2(sample.tangent.x, sample.tangent.z) + rng.range(-0.14, 0.14);

    dummy.position.copy(sample.position).addScaledVector(sample.right, side * dist);
    dummy.position.y = h * 0.5 - 1.4;
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    matrices.push(dummy.matrix.clone());

    dummy.position.y = h - 1.1;
    dummy.scale.set(w + 1.0, 1.1, d + 1.0);
    dummy.updateMatrix();
    capMatrices.push(dummy.matrix.clone());

    // Setback penthouse / mechanical crown for layered realistic skyline silhouette
    dummy.position.y = h + 1.6;
    dummy.scale.set(w * 0.58, 4.2, d * 0.58);
    dummy.updateMatrix();
    crownMatrices.push(dummy.matrix.clone());

    if (neonAccents) {
      dummy.position.y = h - 2.2;
      dummy.scale.set(w + 1.25, 0.65, d + 1.25);
      dummy.updateMatrix();
      stripMatrices.push(dummy.matrix.clone());
    } else if (dist < 76) {
      dummy.position.y = 3.2;
      dummy.scale.set(w + 1.4, 0.55, d + 1.4);
      dummy.updateMatrix();
      awningMatrices.push(dummy.matrix.clone());
    }
  }

  if (matrices.length > 0) {
    const bldgInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({
        map: textures.buildingFacadeMap,
        color: 0xffffff,
        roughness: neonAccents ? 0.36 : 0.72,
        metalness: neonAccents ? 0.56 : 0.16,
        emissive: new THREE.Color(neonAccents ? 0x1b214a : 0x261d16),
        emissiveIntensity: neonAccents ? 0.9 : 0.44,
      }),
      matrices.length
    );
    const capInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: neonAccents ? 0x181f36 : 0x3b404e, roughness: 0.78 }),
      capMatrices.length + crownMatrices.length
    );
    const bldgColor = new THREE.Color();
    for (let i = 0; i < matrices.length; i++) {
      bldgInst.setMatrixAt(i, matrices[i]);
      bldgColor.setHex(neonAccents ? 0x99b8e6 : 0xd0c9c4);
      bldgColor.offsetHSL(((i * 19) % 10 - 5) * 0.008, ((i * 7) % 5 - 2) * 0.025, ((i * 13) % 7 - 3) * 0.026);
      bldgInst.setColorAt(i, bldgColor);
      capInst.setMatrixAt(i, capMatrices[i]);
      capInst.setMatrixAt(capMatrices.length + i, crownMatrices[i]);
    }
    bldgInst.instanceMatrix.needsUpdate = true;
    if (bldgInst.instanceColor) bldgInst.instanceColor.needsUpdate = true;
    capInst.instanceMatrix.needsUpdate = true;
    group.add(bldgInst, capInst);

    if (neonAccents && stripMatrices.length > 0) {
      const stripInst = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshBasicMaterial({ color: 0xffffff }),
        stripMatrices.length
      );
      const neonColor = new THREE.Color();
      for (let i = 0; i < stripMatrices.length; i++) {
        stripInst.setMatrixAt(i, stripMatrices[i]);
        neonColor.setHex(i % 2 === 0 ? 0x2de2ff : 0xff3dc8);
        stripInst.setColorAt(i, neonColor);
      }
      stripInst.instanceMatrix.needsUpdate = true;
      if (stripInst.instanceColor) stripInst.instanceColor.needsUpdate = true;
      group.add(stripInst);
    }

    if (awningMatrices.length > 0) {
      const awningInst = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshBasicMaterial({ color: 0xffb35c }),
        awningMatrices.length
      );
      awningMatrices.forEach((m, i) => awningInst.setMatrixAt(i, m));
      awningInst.instanceMatrix.needsUpdate = true;
      group.add(awningInst);
    }
  }
  return group;
}

// Monumental Konark Sun Wheel Arch merged into 2 draw calls total (exact 8 thick + 8 thin = 16 spokes!)
function buildKonarkWheelArch(
  sample: SplineSample,
  stoneMat: THREE.MeshStandardMaterial,
  goldGlowMat: THREE.MeshBasicMaterial
): THREE.Group {
  const arch = new THREE.Group();
  arch.position.copy(sample.position);
  const basis = new THREE.Matrix4().makeBasis(sample.right, sample.up, sample.tangent.clone().negate());
  arch.quaternion.setFromRotationMatrix(basis);

  const halfSpan = sample.halfWidth + sample.shoulderWidth + 1.85;
  const stoneParts: THREE.BufferGeometry[] = [];
  const glowParts: THREE.BufferGeometry[] = [];

  for (const side of [-1, 1]) {
    // Stepped chariot plinth bases flanking carved sandstone pillars
    stoneParts.push(boxGeoAt(3.1, 1.3, 3.2, side * halfSpan, 0.65, 0));
    stoneParts.push(boxGeoAt(2.5, 1.0, 2.7, side * halfSpan, 1.8, 0));
    stoneParts.push(boxGeoAt(2.05, 11.4, 2.25, side * halfSpan, 7.6, 0));
    const disc = new THREE.TorusGeometry(1.55, 0.14, 8, 16);
    disc.translate(side * (halfSpan - 0.1), 5.8, 1.18);
    glowParts.push(disc);
  }
  stoneParts.push(boxGeoAt(halfSpan * 2 + 2.8, 1.55, 2.4, 0, 12.1, 0));

  const wy = 12.1;
  const wheelRadius = 5.65;
  const outerRim = new THREE.TorusGeometry(wheelRadius, 0.66, 10, 32);
  outerRim.translate(0, wy, 0);
  stoneParts.push(outerRim);

  const innerCarvedRim = new THREE.TorusGeometry(wheelRadius - 0.72, 0.2, 8, 32);
  innerCarvedRim.translate(0, wy, 0);
  stoneParts.push(innerCarvedRim);

  const glowRim = new THREE.TorusGeometry(wheelRadius - 0.52, 0.13, 8, 32);
  glowRim.translate(0, wy, 0);
  glowParts.push(glowRim);

  const hub = new THREE.CylinderGeometry(1.22, 1.22, 0.96, 16);
  hub.rotateX(Math.PI / 2);
  hub.translate(0, wy, 0);
  stoneParts.push(hub);

  const hubGlow = new THREE.TorusGeometry(0.98, 0.13, 8, 16);
  hubGlow.translate(0, wy, 0.5);
  glowParts.push(hubGlow);

  // 8 thick primary spokes (prahars) at 45° intervals
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI;
    stoneParts.push(boxGeoAt(0.4, wheelRadius * 1.9, 0.52, 0, wy, 0, 0, 0, angle));
    glowParts.push(boxGeoAt(0.09, wheelRadius * 1.84, 0.58, 0, wy, 0, 0, 0, angle));
  }
  // 8 thin secondary spokes interleaved halfway (22.5° offset)
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI + Math.PI / 8;
    stoneParts.push(boxGeoAt(0.15, wheelRadius * 1.88, 0.36, 0, wy, 0, 0, 0, angle));
  }

  const stoneMesh = mergePartGeometries(stoneParts, stoneMat, { keepUvs: true });
  const glowMesh = mergePartGeometries(glowParts, goldGlowMat);
  if (stoneMesh) arch.add(stoneMesh);
  if (glowMesh) arch.add(glowMesh);
  return arch;
}

// Soft camera-facing billowing mist particle field for Hirakud spillway (zero hexagons!)
function createSpillwayMistPoints(
  track: SplineTrack,
  boundary: ZoneBoundary,
  count: number,
  puffTex: THREE.Texture
): {
  points: THREE.Points;
  update(elapsedSec: number): void;
  dispose(): void;
} {
  const rng = createRng(9400);
  const positions = new Float32Array(count * 3);
  const seeds = Array.from({ length: count }, () => ({
    s: rng.range(boundary.startS + 140, boundary.endS - 60),
    d: rng.range(16, 48),
    speed: rng.range(0.55, 1.35),
    phase: rng.range(0, 1),
  }));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    map: puffTex,
    color: 0xe6f6ff,
    size: 28,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;

  return {
    points,
    update(elapsedSec) {
      for (let i = 0; i < count; i++) {
        const m = seeds[i];
        const cycle = (m.phase + elapsedSec * 0.14 * m.speed) % 1;
        const sample = track.getSample(m.s);
        const pi = i * 3;
        positions[pi] = sample.position.x + sample.right.x * (m.d + cycle * 14);
        positions[pi + 1] = sample.position.y - 9 + cycle * 18;
        positions[pi + 2] = sample.position.z + sample.right.z * (m.d + cycle * 14);
      }
      (geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

export function buildZoneLandmarks(
  track: SplineTrack,
  textures: RoadTextureBundle,
  preset: QualityPreset,
  anisotropy: number
): ZoneLandmarksController {
  const root = new THREE.Group();
  const sections: LandmarkSection[] = [];
  const disposableTextures: THREE.Texture[] = [];
  const extraDisposables: { dispose(): void }[] = [];

  const waterTex = createWaterWaveTexture(anisotropy);
  const waterNormal = createWaterNormalTexture(anisotropy);
  const lighthouseTex = createLighthouseStripeTexture(anisotropy);
  const foamTex = createSpillwayFoamTexture(anisotropy);
  const surfFoamTex = createCoastalFoamTexture(anisotropy);
  const konarkStoneTex = createKonarkStoneTexture(anisotropy);
  const puffTex = createSoftPuffTexture();
  const warmGlowTex = createRadialGlowTexture('rgba(255, 245, 214, 0.92)');
  const beamTex = createRadialGlowTexture('rgba(255, 238, 178, 0.58)');
  disposableTextures.push(
    waterTex,
    waterNormal,
    lighthouseTex,
    foamTex,
    surfFoamTex,
    konarkStoneTex,
    puffTex,
    warmGlowTex,
    beamTex
  );

  for (const boundary of track.zoneBoundaries) {
    const zId = boundary.zone.id;
    const group = new THREE.Group();
    const samples = getZoneSamples(track, boundary, 160);

    if (zId === 'berhampur') {
      group.add(buildSkylineCluster(track, boundary, textures, Math.max(22, Math.floor(64 * preset.propDensity)), false, 4042));
      group.add(buildMultiTierTrees(track, boundary, Math.max(22, Math.floor(74 * preset.propDensity)), 'both', 14.5, 36, false, 4100));

      // Warm amber sodium streetlamp pools along Berhampur NH-16 corridor
      const poolCount = 24;
      const poolInst = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(11, 11),
        new THREE.MeshBasicMaterial({
          map: warmGlowTex,
          color: 0xffb35c,
          transparent: true,
          opacity: 0.22,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -3,
        }),
        poolCount
      );
      const dummy = new THREE.Object3D();
      for (let i = 0; i < poolCount; i++) {
        const s = boundary.startS + 60 + i * ((boundary.endS - boundary.startS - 120) / poolCount);
        const sm = track.getSample(s);
        dummy.position.copy(sm.position).addScaledVector(sm.right, i % 2 === 0 ? -4.8 : 4.8);
        dummy.position.y += 0.04;
        dummy.rotation.set(-Math.PI / 2, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poolInst.setMatrixAt(i, dummy.matrix);
      }
      poolInst.instanceMatrix.needsUpdate = true;
      group.add(poolInst);
      sections.push({ zoneId: zId, boundary, group });
    } else if (zId === 'gopalpur') {
      group.add(buildMultiTierTrees(track, boundary, Math.max(26, Math.floor(90 * preset.propDensity)), 'left', 13.5, 42, true, 5100));

      const beachSand = new THREE.Mesh(
        buildOffsetRibbon(samples, 9.5, 42, -0.18, -1.65, 22),
        new THREE.MeshStandardMaterial({ color: 0xdfb67c, roughness: 0.94, metalness: 0.02 })
      );
      const surfRibbon = new THREE.Mesh(
        buildOffsetRibbon(samples, 37, 50, -1.5, -1.65, 24),
        new THREE.MeshBasicMaterial({
          map: surfFoamTex,
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
        })
      );
      const bayOfBengal = new THREE.Mesh(
        buildOffsetRibbon(samples, 38, 460, -1.62, -1.9, 64),
        new THREE.MeshStandardMaterial({
          map: waterTex,
          normalMap: waterNormal,
          normalScale: new THREE.Vector2(0.42, 0.42),
          color: 0x2270a3,
          roughness: 0.16,
          metalness: 0.45,
        })
      );
      group.add(beachSand, bayOfBengal, surfRibbon);

      // Iconic Gopalpur-on-Sea ~45 m red-and-white striped lighthouse with tapered volumetric light beam (no bowtie cones!)
      const lhSample = track.getSample(boundary.startS + 840);
      const lighthouse = new THREE.Group();
      lighthouse.position.copy(lhSample.position).addScaledVector(lhSample.right, 33);
      lighthouse.position.y -= 1.2;

      const towerParts: THREE.BufferGeometry[] = [];
      const base = new THREE.CylinderGeometry(4.9, 6.2, 5.5, 16);
      base.translate(0, 2.75, 0);
      const shaft = new THREE.CylinderGeometry(2.6, 4.3, 39, 18);
      shaft.translate(0, 24.5, 0);
      towerParts.push(base, shaft);
      const mergedTower = mergePartGeometries(
        towerParts,
        new THREE.MeshStandardMaterial({ map: lighthouseTex, roughness: 0.7, metalness: 0.06 }),
        { keepUvs: true }
      );
      if (mergedTower) lighthouse.add(mergedTower);

      const darkMetalParts: THREE.BufferGeometry[] = [];
      const gallery = new THREE.CylinderGeometry(3.85, 3.25, 1.6, 18);
      gallery.translate(0, 44.2, 0);
      const rail = new THREE.TorusGeometry(3.75, 0.12, 6, 18);
      rail.rotateX(Math.PI / 2);
      rail.translate(0, 45.6, 0);
      darkMetalParts.push(gallery, rail);
      const mergedMetal = mergePartGeometries(
        darkMetalParts,
        new THREE.MeshStandardMaterial({ color: 0x252b34, roughness: 0.48, metalness: 0.72 })
      );
      if (mergedMetal) lighthouse.add(mergedMetal);

      const lantern = new THREE.Mesh(
        new THREE.CylinderGeometry(2.25, 2.25, 3.2, 14),
        new THREE.MeshBasicMaterial({ color: 0xfff0be })
      );
      lantern.position.y = 46.2;
      const dome = new THREE.Mesh(
        new THREE.ConeGeometry(2.9, 2.9, 14),
        new THREE.MeshStandardMaterial({ color: 0xd93228, roughness: 0.42 })
      );
      dome.position.y = 49.0;

      // Soft rotating volumetric light beam using gradient-alpha cross planes (no hard bowtie edges!)
      const beamPivot = new THREE.Group();
      beamPivot.position.set(0, 46.2, 0);
      const beamMat = new THREE.MeshBasicMaterial({
        map: beamTex,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      for (const dir of [-1, 1]) {
        const horizPlane = new THREE.Mesh(new THREE.PlaneGeometry(88, 16), beamMat);
        horizPlane.position.x = dir * 44;
        horizPlane.rotation.x = -Math.PI / 2;
        const vertPlane = new THREE.Mesh(new THREE.PlaneGeometry(88, 12), beamMat);
        vertPlane.position.x = dir * 44;
        beamPivot.add(horizPlane, vertPlane);
      }

      lighthouse.add(lantern, dome, beamPivot);
      group.add(lighthouse);

      // Coastal shack / villa silhouettes with per-instance color jitter & recessed window band
      const shackInst = new THREE.InstancedMesh(
        new THREE.BoxGeometry(7.5, 4.2, 9.5),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 }),
        10
      );
      const shackWinInst = new THREE.InstancedMesh(
        new THREE.BoxGeometry(7.62, 0.9, 5.2),
        new THREE.MeshStandardMaterial({ color: 0x22262e, roughness: 0.25, metalness: 0.6, emissive: new THREE.Color(0xffbd6b), emissiveIntensity: 0.35 }),
        10
      );
      const roofInst = new THREE.InstancedMesh(
        new THREE.ConeGeometry(6.6, 2.6, 4),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }),
        10
      );
      const wallPalette = [0xe4d2ba, 0xd8c1a3, 0xcebda6, 0xe8d9c8];
      const roofPalette = [0x8f4c32, 0x7a412d, 0x99593b, 0x6c4230];
      const sc = new THREE.Color();
      const dummy = new THREE.Object3D();
      for (let i = 0; i < 10; i++) {
        const sm = track.getSample(boundary.startS + 180 + i * 155);
        dummy.position.copy(sm.position).addScaledVector(sm.right, -28 - (i % 2) * 14);
        dummy.position.y += 1.6;
        dummy.rotation.set(0, Math.atan2(sm.tangent.x, sm.tangent.z), 0);
        const hScale = 0.88 + ((i * 7) % 5) * 0.08;
        dummy.scale.set(1, hScale, 1);
        dummy.updateMatrix();
        shackInst.setMatrixAt(i, dummy.matrix);
        shackInst.setColorAt(i, sc.setHex(wallPalette[i % wallPalette.length]));
        dummy.position.y += 0.35;
        dummy.updateMatrix();
        shackWinInst.setMatrixAt(i, dummy.matrix);
        dummy.position.y += 2.85 * hScale;
        dummy.rotation.y += Math.PI / 4;
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        roofInst.setMatrixAt(i, dummy.matrix);
        roofInst.setColorAt(i, sc.setHex(roofPalette[i % roofPalette.length]));
      }
      shackInst.instanceMatrix.needsUpdate = true;
      shackWinInst.instanceMatrix.needsUpdate = true;
      roofInst.instanceMatrix.needsUpdate = true;
      if (shackInst.instanceColor) shackInst.instanceColor.needsUpdate = true;
      if (roofInst.instanceColor) roofInst.instanceColor.needsUpdate = true;
      group.add(shackInst, shackWinInst, roofInst);

      sections.push({
        zoneId: zId,
        boundary,
        group,
        update(elapsedSec) {
          beamPivot.rotation.y = elapsedSec * 0.55;
          waterTex.offset.y = elapsedSec * 0.04;
          waterNormal.offset.y = elapsedSec * 0.055;
          waterNormal.offset.x = Math.sin(elapsedSec * 0.18) * 0.06;
          surfFoamTex.offset.y = elapsedSec * 0.08;
        },
      });
    } else if (zId === 'chilika') {
      // Ridged multi-peak Eastern Ghats mountain range on LEFT (-d) with elevation vertex coloring
      group.add(buildRidgedRangeMesh(samples, -108, -285, -3.5, 68, 2.4, 0x1d3b2b, 0x2f5439, 0x525d56));
      // Distant hazy Kalijai / Nalabana island silhouette across lagoon RIGHT
      group.add(buildRidgedRangeMesh(samples.slice(12, Math.max(20, samples.length - 14)), 220, 320, -2.5, 28, 7.1, 0x26333d, 0x3b4852, 0x5d6172));

      const lagoon = new THREE.Mesh(
        buildOffsetRibbon(samples, 11.2, 480, -0.95, -1.1, 56),
        new THREE.MeshStandardMaterial({
          map: waterTex,
          normalMap: waterNormal,
          normalScale: new THREE.Vector2(0.32, 0.32),
          color: 0x2d6e80,
          roughness: 0.14,
          metalness: 0.52,
        })
      );
      const reedEdge = new THREE.Mesh(
        buildOffsetRibbon(samples, 10.6, 15.2, -0.78, -0.96, 18),
        new THREE.MeshBasicMaterial({ map: surfFoamTex, color: 0xa4d4c8, transparent: true, opacity: 0.34, depthWrite: false })
      );
      group.add(lagoon, reedEdge);

      // Traditional wooden nauka fishing boats locked STRICTLY >= 44 m off-road (zero barrier clipping!)
      const rng = createRng(6200);
      const boatCount = 14;
      const boatHulls = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1.75, 0.72, 5.8),
        new THREE.MeshStandardMaterial({ color: 0x5c3c28, roughness: 0.85 }),
        boatCount
      );
      const boatCanopies = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.95, 0.95, 2.5, 6, 1, false, 0, Math.PI),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 }),
        boatCount
      );
      const boatWakes = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(3.2, 11),
        new THREE.MeshBasicMaterial({ color: 0xe6f6ff, transparent: true, opacity: 0.22, depthWrite: false }),
        boatCount
      );
      const boatColors = [0x2a7ec9, 0xd45a3b, 0x2c9c78, 0xe8b546];
      const bColor = new THREE.Color();
      const dummy = new THREE.Object3D();
      for (let i = 0; i < boatCount; i++) {
        const s = rng.range(boundary.startS + 80, boundary.endS - 80);
        const sample = track.getSample(s);
        const dist = rng.range(44, 138);
        const yaw = rng.range(0, Math.PI * 2);
        dummy.position.copy(sample.position).addScaledVector(sample.right, dist);
        dummy.position.y = sample.position.y - 0.6;
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        boatHulls.setMatrixAt(i, dummy.matrix);

        dummy.position.y = sample.position.y - 0.9;
        dummy.rotation.set(-Math.PI / 2, 0, yaw);
        dummy.updateMatrix();
        boatWakes.setMatrixAt(i, dummy.matrix);

        dummy.position.y = sample.position.y - 0.05;
        dummy.rotation.set(Math.PI / 2, yaw, 0);
        dummy.updateMatrix();
        boatCanopies.setMatrixAt(i, dummy.matrix);
        bColor.setHex(rng.pick(boatColors));
        boatCanopies.setColorAt(i, bColor);
      }
      boatHulls.instanceMatrix.needsUpdate = true;
      boatCanopies.instanceMatrix.needsUpdate = true;
      boatWakes.instanceMatrix.needsUpdate = true;
      if (boatCanopies.instanceColor) boatCanopies.instanceColor.needsUpdate = true;
      group.add(boatHulls, boatCanopies, boatWakes);

      // Gliding migratory bird flocks overhead in loose V-formations
      const birdCount = 24;
      const birdInst = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1.9, 0.14, 0.48),
        new THREE.MeshBasicMaterial({ color: 0xffeef4 }),
        birdCount
      );
      const birdSeeds = Array.from({ length: birdCount }, (_, idx) => ({
        s: boundary.startS + 260 + Math.floor(idx / 6) * 320 + (idx % 6) * 18,
        d: 24 + (idx % 6) * 8 + (idx % 2 === 0 ? -1 : 1) * 4,
        y: 22 + (idx % 3) * 4,
        phase: rng.range(0, Math.PI * 2),
      }));
      group.add(birdInst);

      sections.push({
        zoneId: zId,
        boundary,
        group,
        update(elapsedSec) {
          waterTex.offset.y = elapsedSec * 0.025;
          waterNormal.offset.y = elapsedSec * 0.032;
          for (let i = 0; i < birdCount; i++) {
            const b = birdSeeds[i];
            const sample = track.getSample(b.s);
            dummy.position.copy(sample.position).addScaledVector(sample.right, b.d + Math.sin(elapsedSec * 0.42 + b.phase) * 12);
            dummy.position.y = sample.position.y + b.y + Math.sin(elapsedSec * 1.4 + b.phase) * 1.8;
            dummy.rotation.set(Math.sin(elapsedSec * 5.2 + b.phase) * 0.18, 0, Math.sin(elapsedSec * 5.2 + b.phase) * 0.28);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            birdInst.setMatrixAt(i, dummy.matrix);
          }
          birdInst.instanceMatrix.needsUpdate = true;
        },
      });
    } else if (zId === 'bhubaneswar') {
      // Clear RIGHT (+d) skyline sightline corridor [480..1520] so Dhauli Shanti Stupa glows UNOBSTRUCTED 800m+ ahead!
      group.add(
        buildSkylineCluster(
          track,
          boundary,
          textures,
          Math.max(24, Math.floor(78 * preset.propDensity)),
          true,
          7300,
          [480, 1520]
        )
      );

      // Authentic grounded DHAULI SHANTI STUPA (1972 Nipponzan Myohoji design: flat-topped hill, broad terrace,
      // 4 arched Buddha niches, hemispherical anda dome, harmika + 5 chhatri umbrellas, 18-step stairs, 8 guarding lions!)
      const dhauliSample = track.getSample(boundary.startS + 1180);
      const dhauli = new THREE.Group();
      dhauli.position.copy(dhauliSample.position).addScaledVector(dhauliSample.right, 92);
      dhauli.position.y -= 3.0;
      const dBasis = new THREE.Matrix4().makeBasis(
        dhauliSample.right,
        dhauliSample.up,
        dhauliSample.tangent.clone().negate()
      );
      dhauli.quaternion.setFromRotationMatrix(dBasis);

      // Broad flat-topped terraced hill (rTop=31m > rTerrace=25m so foundation sinks deeply into solid earth!)
      const hillGeo = new THREE.CylinderGeometry(31, 86, 26, 32, 2);
      const hPos = hillGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < hPos.count; i++) {
        const vx = hPos.getX(i);
        const vy = hPos.getY(i);
        const vz = hPos.getZ(i);
        if (vy < 12) {
          const ang = Math.atan2(vz, vx);
          // Keep the -X grand staircase corridor smooth and even
          const stairMask = Math.cos(ang) < -0.55 && Math.abs(Math.sin(ang)) < 0.45 ? 0 : 1;
          const n = 1 + stairMask * (Math.sin(ang * 5) * 0.045 + Math.cos(ang * 3 + 0.8) * 0.035);
          hPos.setX(i, vx * n);
          hPos.setZ(i, vz * n);
        }
      }
      hillGeo.computeVertexNormals();
      const hillMesh = new THREE.Mesh(
        hillGeo,
        new THREE.MeshStandardMaterial({ color: 0x1d342b, roughness: 0.96, metalness: 0.0 })
      );
      hillMesh.position.y = 7.0; // flat top sits at y = 20.0, bottom at y = -6.0
      dhauli.add(hillMesh);

      // Soft multi-puff foliage canopies hugging the hillside around the monument (1 draw call)
      const dRng = createRng(7422);
      const puffMain = new THREE.SphereGeometry(3.2, 8, 6);
      puffMain.scale(1.18, 0.82, 1.12);
      puffMain.translate(0, 0.6, 0);
      const puffSideA = new THREE.SphereGeometry(2.3, 7, 5);
      puffSideA.translate(2.1, -0.1, 1.1);
      const puffSideB = new THREE.SphereGeometry(2.1, 7, 5);
      puffSideB.translate(-2.0, -0.2, -1.0);
      const tempCanopyMat = new THREE.MeshBasicMaterial();
      const canopyMerged = mergePartGeometries([puffMain, puffSideA, puffSideB], tempCanopyMat);
      tempCanopyMat.dispose();
      const canopyGeo = canopyMerged ? canopyMerged.geometry : puffMain;
      const slopeTrees = new THREE.InstancedMesh(
        canopyGeo,
        new THREE.MeshStandardMaterial({ color: 0x1c3d2a, roughness: 0.92 }),
        28
      );
      const td = new THREE.Object3D();
      for (let i = 0; i < 28; i++) {
        const ang = (i / 28) * Math.PI * 2 + dRng.range(-0.08, 0.08);
        const rad = dRng.range(41, 66);
        // Keep grand stair corridor & front Buddhist niche sightline (-X side) wide open!
        if (Math.cos(ang) < -0.52 && Math.abs(Math.sin(ang)) < 0.58) {
          td.scale.set(0, 0, 0);
        } else {
          const slopeT = (rad - 31) / (86 - 31);
          td.position.set(Math.cos(ang) * rad, 20 - slopeT * 26 + 2.4, Math.sin(ang) * rad);
          const s = dRng.range(0.85, 1.45);
          td.scale.set(s, s * 0.95, s);
          td.rotation.set(0, ang, 0);
        }
        td.updateMatrix();
        slopeTrees.setMatrixAt(i, td.matrix);
      }
      slopeTrees.instanceMatrix.needsUpdate = true;
      dhauli.add(slopeTrees);

      // Soft warm shaded whitewash stone (preserves real 3D dome curvature instead of flat blown-out white!)
      const whiteStupaMat = new THREE.MeshStandardMaterial({
        color: 0xeef1f5,
        emissive: new THREE.Color(0x5c4f3b),
        emissiveIntensity: 0.45,
        roughness: 0.48,
        metalness: 0.04,
      });
      const goldMat = new THREE.MeshStandardMaterial({
        color: 0xe8b84e,
        emissive: new THREE.Color(0x9a6820),
        emissiveIntensity: 0.65,
        roughness: 0.3,
        metalness: 0.68,
      });
      const nicheGlowMat = new THREE.MeshBasicMaterial({ color: 0xffc966 });

      const whiteParts: THREE.BufferGeometry[] = [];
      const goldParts: THREE.BufferGeometry[] = [];
      const nicheParts: THREE.BufferGeometry[] = [];

      // Lower foundation skirt buried 6m inside hilltop (y = 14..20.6), upper pradakshina terrace (y = 20.6..22.2)
      const foundation = new THREE.CylinderGeometry(25.2, 26.8, 6.8, 28);
      foundation.translate(0, 17.4, 0);
      const terrace = new THREE.CylinderGeometry(21.5, 22.8, 2.0, 28);
      terrace.translate(0, 21.6, 0);
      // Cylindrical carved drum base (r = 14.8 m, y = 22.4..29.6)
      const drum = new THREE.CylinderGeometry(14.4, 15.2, 7.6, 28);
      drum.translate(0, 26.2, 0);
      // Smooth tall hemispherical white anda dome (y = 29.6..43.4)
      const dome = new THREE.SphereGeometry(14.1, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.52);
      dome.translate(0, 29.6, 0);
      // Carved square harmika box atop dome
      whiteParts.push(foundation, terrace, drum, dome, boxGeoAt(5.6, 2.5, 5.6, 0, 44.4, 0));

      // Continuous perimeter balustrade wall + 20 upright railing posts around pradakshina terrace
      const parapetRing = new THREE.TorusGeometry(24.6, 0.55, 6, 32);
      parapetRing.rotateX(Math.PI / 2);
      parapetRing.translate(0, 21.9, 0);
      whiteParts.push(parapetRing);
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * Math.PI * 2;
        if (Math.cos(a) < -0.88 && Math.abs(Math.sin(a)) < 0.25) continue; // opening for stairs
        whiteParts.push(boxGeoAt(0.7, 1.8, 0.7, Math.cos(a) * 24.6, 21.6, Math.sin(a) * 24.6, 0, -a));
      }

      // Drum molding cornice rings (golden accents)
      for (const ry of [22.6, 29.6, 43.2]) {
        const rr = ry > 40 ? 4.4 : 15.1;
        const ring = new THREE.TorusGeometry(rr, 0.28, 6, 28);
        ring.rotateX(Math.PI / 2);
        ring.translate(0, ry, 0);
        goldParts.push(ring);
      }

      // 4 cardinal projecting arched chaitya niches with warm golden recessed Buddha silhouettes!
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI; // index 0 points straight -X toward highway!
        const nx = Math.cos(a) * 14.8;
        const nz = Math.sin(a) * 14.8;
        // Projecting white arch frame
        whiteParts.push(boxGeoAt(2.8, 6.2, 6.8, nx, 26.2, nz, 0, -a));
        const archCap = new THREE.CylinderGeometry(3.4, 3.4, 3.0, 14, 1, false, 0, Math.PI);
        archCap.rotateZ(Math.PI / 2);
        archCap.rotateY(-a);
        archCap.translate(nx, 29.3, nz);
        whiteParts.push(archCap);
        // Warm illuminated recessed alcove + seated golden Buddha silhouette
        nicheParts.push(boxGeoAt(0.5, 4.6, 3.8, Math.cos(a) * 16.05, 26.0, Math.sin(a) * 16.05, 0, -a));
        goldParts.push(boxGeoAt(0.9, 0.9, 2.2, Math.cos(a) * 16.4, 24.4, Math.sin(a) * 16.4, 0, -a)); // lotus seat
        const bTorso = new THREE.CylinderGeometry(0.55, 0.78, 1.8, 10);
        bTorso.translate(Math.cos(a) * 16.4, 25.8, Math.sin(a) * 16.4);
        const bHead = new THREE.SphereGeometry(0.52, 10, 8);
        bHead.translate(Math.cos(a) * 16.4, 27.1, Math.sin(a) * 16.4);
        goldParts.push(bTorso, bHead);
      }

      // Authentic central mast + EXACTLY 5 stacked umbrella discs (chhatris) representing 5 Buddhist elements!
      const mast = new THREE.CylinderGeometry(0.45, 0.85, 11.8, 12);
      mast.translate(0, 51.0, 0);
      goldParts.push(mast);
      const chhatriRadii = [3.9, 3.25, 2.65, 2.05, 1.48];
      for (let i = 0; i < 5; i++) {
        const cy = 47.4 + i * 2.0;
        const disc = new THREE.CylinderGeometry(chhatriRadii[i] * 0.72, chhatriRadii[i], 0.55, 18);
        disc.translate(0, cy, 0);
        whiteParts.push(disc);
        const rim = new THREE.TorusGeometry(chhatriRadii[i], 0.14, 6, 18);
        rim.rotateX(Math.PI / 2);
        rim.translate(0, cy - 0.18, 0);
        goldParts.push(rim);
      }
      const finial = new THREE.SphereGeometry(0.75, 10, 8);
      finial.translate(0, 57.6, 0);
      goldParts.push(finial);

      // Upper landing connecting terrace (r=24.5) cleanly to hill lip (r=30.5)
      whiteParts.push(boxGeoAt(7.0, 2.2, 10.6, -27.2, 20.1, 0));

      // REAL 18-step broad stone approach staircase proudly riding the hill slope toward highway (-X)!
      // Slope surface: r=31 -> y=20.0, r=86 -> y=-6.0. Keeping steps +1.3m proud guarantees zero burial.
      const stairCount = 18;
      for (let i = 0; i < stairCount; i++) {
        const t = i / (stairCount - 1);
        const sx = -29.5 - t * 43.0;
        const sy = 21.4 - t * 19.2;
        whiteParts.push(boxGeoAt(2.8, 5.2, 9.6, sx, sy - 2.6, 0));
      }
      // Broad lower entrance plaza plinth rooted firmly into the base of the hill
      whiteParts.push(boxGeoAt(7.2, 4.8, 13.4, -75.0, 0.2, 0));
      // Twin angled white stair balustrade walls hugging the steps flush (-29.5,21.4 -> -72.5,2.2)
      const stairLen = Math.hypot(43.0, 19.2) + 1.2;
      const stairAngle = Math.atan2(19.2, 43.0);
      for (const side of [-1, 1]) {
        whiteParts.push(boxGeoAt(stairLen, 1.5, 0.95, -51.0, 12.6, side * 5.05, 0, 0, stairAngle));
        goldParts.push(boxGeoAt(stairLen, 0.24, 1.1, -51.0, 13.45, side * 5.05, 0, 0, stairAngle));
        // Pair of guarding stone lions on plaza pedestals facing the highway + 6 terrace lions (= 8 lions!)
        whiteParts.push(boxGeoAt(2.5, 1.8, 2.5, -76.5, 3.5, side * 5.3));
        whiteParts.push(boxGeoAt(1.4, 2.2, 1.2, -76.5, 5.4, side * 5.3));
      }
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
        const lx = Math.cos(a) * 23.4;
        const lz = Math.sin(a) * 23.4;
        whiteParts.push(boxGeoAt(1.7, 1.2, 1.7, lx, 21.2, lz, 0, -a));
        whiteParts.push(boxGeoAt(1.0, 1.5, 1.0, lx, 22.5, lz, 0, -a));
      }

      const stupaWhiteMesh = mergePartGeometries(whiteParts, whiteStupaMat);
      const stupaGoldMesh = mergePartGeometries(goldParts, goldMat);
      const stupaNicheMesh = mergePartGeometries(nicheParts, nicheGlowMat);
      if (stupaWhiteMesh) dhauli.add(stupaWhiteMesh);
      if (stupaGoldMesh) dhauli.add(stupaGoldMesh);
      if (stupaNicheMesh) dhauli.add(stupaNicheMesh);

      // Subtle warm architectural rim halo behind drum (does not swallow the dome or eclipse the Moon!)
      const haloSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: warmGlowTex,
          color: 0xffe4ad,
          transparent: true,
          opacity: 0.34,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      haloSprite.position.set(0, 33, 0);
      haloSprite.scale.set(92, 82, 1);
      dhauli.add(haloSprite);

      group.add(dhauli);
      sections.push({ zoneId: zId, boundary, group });
    } else if (zId === 'puriKonark') {
      group.add(buildMultiTierTrees(track, boundary, Math.max(28, Math.floor(104 * preset.propDensity)), 'left', 12.2, 38, true, 8400));

      const beach = new THREE.Mesh(
        buildOffsetRibbon(samples, 10.5, 38, -0.35, -1.65, 24),
        new THREE.MeshStandardMaterial({ color: 0x625648, roughness: 0.95 })
      );
      const surfRibbon = new THREE.Mesh(
        buildOffsetRibbon(samples, 34, 48, -1.48, -1.68, 22),
        new THREE.MeshBasicMaterial({ map: surfFoamTex, color: 0xbce0ff, transparent: true, opacity: 0.52, depthWrite: false })
      );
      const starryOcean = new THREE.Mesh(
        buildOffsetRibbon(samples, 34, 450, -1.55, -1.8, 60),
        new THREE.MeshStandardMaterial({
          map: waterTex,
          normalMap: waterNormal,
          normalScale: new THREE.Vector2(0.36, 0.36),
          color: 0x163868,
          roughness: 0.14,
          metalness: 0.58,
        })
      );
      group.add(beach, starryOcean, surfRibbon);

      const stoneMat = new THREE.MeshStandardMaterial({
        map: konarkStoneTex,
        roughness: 0.8,
        metalness: 0.08,
        emissive: new THREE.Color(0x281608),
        emissiveIntensity: 0.38,
      });
      const goldGlowMat = new THREE.MeshBasicMaterial({ color: 0xffb347 });
      for (const gantry of boundary.zone.gantries) {
        if (!gantry.isKonarkArch) continue;
        const archSample = track.getSample(boundary.startS + gantry.offsetM);
        group.add(buildKonarkWheelArch(archSample, stoneMat, goldGlowMat));
      }
      sections.push({
        zoneId: zId,
        boundary,
        group,
        update(elapsedSec) {
          waterTex.offset.y = elapsedSec * 0.032;
          waterNormal.offset.y = elapsedSec * 0.04;
          surfFoamTex.offset.y = elapsedSec * 0.07;
        },
      });
    } else if (zId === 'hirakud') {
      // Distant opposite-bank misty dawn hills across calm reservoir LEFT (-d)
      group.add(buildRidgedRangeMesh(samples, -320, -450, -4.0, 42, 4.7, 0x2c4a62, 0x456b87, 0x7a9eb8));

      const reservoir = new THREE.Mesh(
        buildOffsetRibbon(samples, -460, -10.0, -2.2, -1.8, 70),
        new THREE.MeshStandardMaterial({
          map: waterTex,
          normalMap: waterNormal,
          normalScale: new THREE.Vector2(0.28, 0.28),
          color: 0x2d74a3,
          roughness: 0.12,
          metalness: 0.52,
        })
      );
      const damWallLeft = new THREE.Mesh(
        buildOffsetRibbon(samples, -10.4, -8.8, -11.5, -0.3, 14),
        new THREE.MeshStandardMaterial({ map: textures.concreteMap, color: 0x87929c, roughness: 0.86 })
      );
      const spillwayChute = new THREE.Mesh(
        buildOffsetRibbon(samples, 9.2, 64, -0.8, -16.8, 22),
        new THREE.MeshStandardMaterial({
          map: foamTex,
          color: 0xeaf8ff,
          roughness: 0.3,
          transparent: true,
          opacity: 0.94,
        })
      );
      const downstreamRiver = new THREE.Mesh(
        buildOffsetRibbon(samples, 60, 400, -15.5, -16.0, 56),
        new THREE.MeshStandardMaterial({
          map: waterTex,
          normalMap: waterNormal,
          normalScale: new THREE.Vector2(0.38, 0.38),
          color: 0x3b80a6,
          roughness: 0.22,
          metalness: 0.36,
        })
      );
      group.add(reservoir, damWallLeft, spillwayChute, downstreamRiver);

      // Tapered concrete spillway buttress piers (~24 m spacing) + dark steel radial sluice gate silhouettes
      const dummy = new THREE.Object3D();
      const pierMatrices: THREE.Matrix4[] = [];
      const gateMatrices: THREE.Matrix4[] = [];
      for (let localS = 120; localS < boundary.endS - boundary.startS - 60; localS += 24) {
        const sample = track.getSample(boundary.startS + localS);
        const yaw = Math.atan2(sample.tangent.x, sample.tangent.z);
        dummy.position.copy(sample.position).addScaledVector(sample.right, 12.2);
        dummy.position.y -= 8.0;
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(3.2, 14.5, 2.2);
        dummy.updateMatrix();
        pierMatrices.push(dummy.matrix.clone());

        dummy.position.copy(sample.position).addScaledVector(sample.right, 12.0);
        dummy.position.y -= 5.4;
        dummy.scale.set(1.2, 4.8, 20.5);
        dummy.updateMatrix();
        gateMatrices.push(dummy.matrix.clone());
      }
      if (pierMatrices.length > 0) {
        const pierInst = new THREE.InstancedMesh(
          new THREE.BoxGeometry(1, 1, 1),
          new THREE.MeshStandardMaterial({ map: textures.concreteMap, color: 0x7b8896, roughness: 0.84 }),
          pierMatrices.length
        );
        const gateInst = new THREE.InstancedMesh(
          new THREE.BoxGeometry(1, 1, 1),
          new THREE.MeshStandardMaterial({ color: 0x24303c, roughness: 0.45, metalness: 0.72 }),
          gateMatrices.length
        );
        pierMatrices.forEach((m, i) => pierInst.setMatrixAt(i, m));
        gateMatrices.forEach((m, i) => gateInst.setMatrixAt(i, m));
        pierInst.instanceMatrix.needsUpdate = true;
        gateInst.instanceMatrix.needsUpdate = true;
        group.add(pierInst, gateInst);
      }

      // Iconic Hirakud concrete observation / water tower near finish
      const towerSample = track.getSample(boundary.endS - 180);
      const watchTower = new THREE.Group();
      watchTower.position.copy(towerSample.position).addScaledVector(towerSample.right, -15);
      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(2.1, 2.9, 24, 14),
        new THREE.MeshStandardMaterial({ map: textures.concreteMap, color: 0xd0d8e0, roughness: 0.68 })
      );
      shaft.position.y = 9;
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(4.6, 3.8, 4.4, 14),
        new THREE.MeshStandardMaterial({ color: 0x2f5f8f, roughness: 0.5 })
      );
      cap.position.y = 22.4;
      watchTower.add(shaft, cap);
      group.add(watchTower);

      // Soft billowing radial spillway mist sprites (replaces giant hexagonal Icosahedrons!)
      const mistCount = Math.max(36, Math.floor(88 * preset.particleBudget));
      const mist = createSpillwayMistPoints(track, boundary, mistCount, puffTex);
      extraDisposables.push(mist);
      group.add(mist.points);

      sections.push({
        zoneId: zId,
        boundary,
        group,
        update(elapsedSec) {
          foamTex.offset.y = -elapsedSec * 0.58;
          waterTex.offset.y = elapsedSec * 0.025;
          waterNormal.offset.y = elapsedSec * 0.032;
          mist.update(elapsedSec);
        },
      });
    }

    root.add(group);
  }

  return {
    group: root,
    update(playerS, dt, elapsedSec) {
      for (const sec of sections) {
        const visible = Math.abs(playerS - sec.boundary.midS) <= sec.boundary.halfLen + 1150;
        sec.group.visible = visible;
        if (visible && sec.update) {
          sec.update(elapsedSec, dt);
        }
      }
    },
    dispose() {
      for (const d of extraDisposables) d.dispose();
      for (const t of disposableTextures) t.dispose();
    },
  };
}
