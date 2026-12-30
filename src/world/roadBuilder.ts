import * as THREE from 'three';
import type { QualityPreset, ZoneId } from '../core/types';
import type { SplineSample, SplineTrack } from './splineTrack';
import {
  createGantryTexture,
  createRoadVariantTexture,
  type RoadMarkingStyle,
  type RoadTextureBundle,
} from './textures';
import { buildRoadsideProps } from './roadsideProps';
import { boxGeoAt, mergePartGeometries } from '../utils/geometry';

export interface RoadWorldHandle {
  group: THREE.Group;
  update(playerS: number): void;
  setAnisotropy(anisotropy: number): void;
  dispose(): void;
}

function buildRibbonGeometry(
  samples: readonly SplineSample[],
  offsetLeft: (sample: SplineSample) => number,
  offsetRight: (sample: SplineSample) => number,
  heightLeft: (sample: SplineSample) => number,
  heightRight: (sample: SplineSample) => number,
  uvRepeatMeters: number,
  uMin = 0,
  uMax = 1
): THREE.BufferGeometry {
  const n = samples.length;
  const positions = new Float32Array(n * 2 * 3);
  const normals = new Float32Array(n * 2 * 3);
  const uvs = new Float32Array(n * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i < n; i++) {
    const s = samples[i];
    const dl = offsetLeft(s);
    const dr = offsetRight(s);
    const hl = heightLeft(s);
    const hr = heightRight(s);

    const lx = s.position.x + s.right.x * dl + s.up.x * hl;
    const ly = s.position.y + s.right.y * dl + s.up.y * hl;
    const lz = s.position.z + s.right.z * dl + s.up.z * hl;

    const rx = s.position.x + s.right.x * dr + s.up.x * hr;
    const ry = s.position.y + s.right.y * dr + s.up.y * hr;
    const rz = s.position.z + s.right.z * dr + s.up.z * hr;

    const vi = i * 6;
    positions[vi] = lx;
    positions[vi + 1] = ly;
    positions[vi + 2] = lz;
    positions[vi + 3] = rx;
    positions[vi + 4] = ry;
    positions[vi + 5] = rz;

    normals[vi] = s.up.x;
    normals[vi + 1] = s.up.y;
    normals[vi + 2] = s.up.z;
    normals[vi + 3] = s.up.x;
    normals[vi + 4] = s.up.y;
    normals[vi + 5] = s.up.z;

    const vCoord = s.s / uvRepeatMeters;
    const ui = i * 4;
    uvs[ui] = uMin;
    uvs[ui + 1] = vCoord;
    uvs[ui + 2] = uMax;
    uvs[ui + 3] = vCoord;

    if (i < n - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

export function buildRoadWorldGroup(
  track: SplineTrack,
  textures: RoadTextureBundle,
  preset: QualityPreset,
  anisotropy: number
): RoadWorldHandle {
  const group = new THREE.Group();
  const samples = track.getAllSamples();
  const dummy = new THREE.Object3D();

  // Zone-specific 4-lane asphalt decks: weathered urban tarmac, sun-bleached coastal highway,
  // and narrow dam-crest road markings (shared roughness/normal maps for memory efficiency).
  const markingStyleForZone = (zoneId: ZoneId): RoadMarkingStyle =>
    zoneId === 'berhampur' || zoneId === 'bhubaneswar'
      ? 'urban'
      : zoneId === 'hirakud'
        ? 'dam'
        : 'coastal';

  const variantTextures: Record<RoadMarkingStyle, THREE.Texture> = {
    urban: createRoadVariantTexture('urban', anisotropy),
    coastal: createRoadVariantTexture('coastal', anisotropy),
    dam: createRoadVariantTexture('dam', anisotropy),
  };
  const deckMats: Record<RoadMarkingStyle, THREE.MeshStandardMaterial> = {
    urban: new THREE.MeshStandardMaterial({
      map: variantTextures.urban,
      roughnessMap: textures.asphaltRoughness,
      normalMap: textures.asphaltNormal,
      normalScale: new THREE.Vector2(0.16, 0.16),
      roughness: 0.9,
      metalness: 0.06,
    }),
    coastal: new THREE.MeshStandardMaterial({
      map: variantTextures.coastal,
      roughnessMap: textures.asphaltRoughness,
      normalMap: textures.asphaltNormal,
      normalScale: new THREE.Vector2(0.13, 0.13),
      roughness: 0.93,
      metalness: 0.05,
    }),
    dam: new THREE.MeshStandardMaterial({
      map: variantTextures.dam,
      roughnessMap: textures.asphaltRoughness,
      normalMap: textures.asphaltNormal,
      normalScale: new THREE.Vector2(0.15, 0.15),
      roughness: 0.88,
      metalness: 0.06,
    }),
  };

  // Partition sample ranges by zone boundaries so adjacent decks share boundary samples exactly.
  {
    let cursor = 0;
    const ranges: { boundary: (typeof track.zoneBoundaries)[number]; startIdx: number; endIdx: number }[] = [];
    for (const boundary of track.zoneBoundaries) {
      const startIdx = Math.min(cursor, samples.length - 2);
      let endIdx = startIdx;
      while (endIdx < samples.length - 1 && samples[endIdx].s < boundary.endS) endIdx += 1;
      if (endIdx === startIdx) endIdx = Math.min(samples.length - 1, startIdx + 1);
      ranges.push({ boundary, startIdx, endIdx });
      cursor = endIdx;
    }
    if (ranges.length > 0 && ranges[ranges.length - 1].endIdx < samples.length - 1) {
      ranges[ranges.length - 1].endIdx = samples.length - 1;
    }
    for (const range of ranges) {
      const zoneSamples = samples.slice(range.startIdx, range.endIdx + 1);
      if (zoneSamples.length < 2) continue;
      const style = markingStyleForZone(range.boundary.zone.id);
      const deckMesh = new THREE.Mesh(
        buildRibbonGeometry(
          zoneSamples,
          (s) => -s.halfWidth,
          (s) => s.halfWidth,
          () => 0,
          () => 0,
          style === 'dam' ? 20 : 22
        ),
        deckMats[style]
      );
      deckMesh.receiveShadow = true;
      group.add(deckMesh);
    }
  }

  // Outer gravel / sandy shoulders tucked cleanly underneath asphalt edge (zero air-gap sky bleed & zero z-fighting!)
  const shoulderMat = new THREE.MeshStandardMaterial({
    map: textures.shoulderMap,
    roughness: 0.95,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 4,
  });
  const leftShoulder = new THREE.Mesh(
    buildRibbonGeometry(samples, (s) => -(s.halfWidth + s.shoulderWidth + 0.15), (s) => -s.halfWidth + 0.45, () => -0.045, () => -0.016, 8),
    shoulderMat
  );
  const rightShoulder = new THREE.Mesh(
    buildRibbonGeometry(samples, (s) => s.halfWidth - 0.45, (s) => s.halfWidth + s.shoulderWidth + 0.15, () => -0.016, () => -0.045, 8),
    shoulderMat
  );
  leftShoulder.receiveShadow = true;
  rightShoulder.receiveShadow = true;
  group.add(leftShoulder, rightShoulder);

  // Yellow-black painted concrete kerbs (polygonOffset prevents z-fighting on mobile depth buffers)
  const kerbMat = new THREE.MeshStandardMaterial({
    map: textures.kerbMap,
    roughness: 0.78,
    metalness: 0.06,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  const leftKerb = new THREE.Mesh(
    buildRibbonGeometry(samples, (s) => -s.halfWidth, (s) => -s.halfWidth + 0.55, () => 0.06, () => 0.03, 4.5),
    kerbMat
  );
  const rightKerb = new THREE.Mesh(
    buildRibbonGeometry(samples, (s) => s.halfWidth - 0.55, (s) => s.halfWidth, () => 0.03, () => 0.06, 4.5),
    kerbMat
  );
  leftKerb.receiveShadow = true;
  rightKerb.receiveShadow = true;
  group.add(leftKerb, rightKerb);

  // Concrete side guard barriers (parapet walls, double-sided for inner & outer faces)
  const parapetMat = new THREE.MeshStandardMaterial({
    map: textures.concreteMap,
    roughness: 0.88,
    metalness: 0.06,
    side: THREE.DoubleSide,
  });
  // Darkened crevice AO contact strip along kerb & parapet bases (0 extra textures!)
  const aoStripMat = new THREE.MeshBasicMaterial({
    color: 0x05070c,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  for (const side of [-1, 1]) {
    const innerEdge = (s: SplineSample) => side * (s.halfWidth + s.shoulderWidth);
    const aoInner = (s: SplineSample) => side * (s.halfWidth + s.shoulderWidth - 0.85);
    const aoStrip = new THREE.Mesh(
      buildRibbonGeometry(samples, side < 0 ? innerEdge : aoInner, side < 0 ? aoInner : innerEdge, () => 0.008, () => 0.008, 12),
      aoStripMat
    );
    group.add(aoStrip);
  }
  for (const side of [-1, 1]) {
    const innerEdge = (s: SplineSample) => side * (s.halfWidth + s.shoulderWidth);
    const outerEdge = (s: SplineSample) => side * (s.halfWidth + s.shoulderWidth + 0.36);
    const railWall = new THREE.Mesh(
      buildRibbonGeometry(samples, side < 0 ? outerEdge : innerEdge, side < 0 ? innerEdge : outerEdge, () => 0.92, () => 0.92, 6),
      parapetMat
    );
    const railInnerFace = new THREE.Mesh(
      buildRibbonGeometry(samples, innerEdge, innerEdge, () => (side < 0 ? 0.92 : -0.2), () => (side < 0 ? -0.2 : 0.92), 6),
      parapetMat
    );
    railWall.receiveShadow = true;
    group.add(railWall, railInnerFace);
  }

  // Zone-specific vertex-colored ground skirts (0 extra draw calls; replaces global muddy brown slab!)
  const groundMat = new THREE.MeshStandardMaterial({
    map: textures.groundMap,
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.96,
    metalness: 0.0,
  });
  const leftWaterSide = (s: SplineSample): boolean => s.zone.id === 'hirakud';
  const rightWaterSide = (s: SplineSample): boolean =>
    s.zone.id === 'gopalpur' ||
    s.zone.id === 'chilika' ||
    s.zone.id === 'puriKonark' ||
    s.zone.id === 'hirakud';

  const applyZoneVertexColors = (geo: THREE.BufferGeometry, side: 'left' | 'right'): THREE.BufferGeometry => {
    const colors = new Float32Array(samples.length * 2 * 3);
    const c = new THREE.Color();
    for (let i = 0; i < samples.length; i++) {
      const zId = samples[i].zone.id;
      let hex = samples[i].zone.palette.groundHex;
      if (zId === 'gopalpur') hex = side === 'right' ? 0xd8b17a : 0x35492e;
      else if (zId === 'chilika') hex = 0x26412d;
      else if (zId === 'berhampur') hex = 0x454336;
      else if (zId === 'bhubaneswar') hex = 0x1d2232;
      else if (zId === 'puriKonark') hex = side === 'right' ? 0x625646 : 0x273626;
      else if (zId === 'hirakud') hex = 0x4c5a64;
      c.setHex(hex);
      const idx = i * 6;
      colors[idx] = c.r;
      colors[idx + 1] = c.g;
      colors[idx + 2] = c.b;
      colors[idx + 3] = c.r;
      colors[idx + 4] = c.g;
      colors[idx + 5] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geo;
  };

  const groundLeft = new THREE.Mesh(
    applyZoneVertexColors(
      buildRibbonGeometry(
        samples,
        () => -360,
        (s) => -(s.halfWidth + s.shoulderWidth + 0.3),
        (s) => (leftWaterSide(s) ? -14.0 : -2.2),
        (s) => (leftWaterSide(s) ? -10.5 : -0.34),
        42
      ),
      'left'
    ),
    groundMat
  );
  const groundRight = new THREE.Mesh(
    applyZoneVertexColors(
      buildRibbonGeometry(
        samples,
        (s) => s.halfWidth + s.shoulderWidth + 0.3,
        () => 360,
        (s) => (rightWaterSide(s) ? (s.zone.id === 'hirakud' ? -18.5 : -4.2) : -0.34),
        (s) => (rightWaterSide(s) ? (s.zone.id === 'hirakud' ? -21.0 : -5.0) : -2.2),
        42
      ),
      'right'
    ),
    groundMat
  );
  group.add(groundLeft, groundRight);

  // Subtle low verge mounds & shrub banks flanking non-water sides so horizons never end in flat slabs
  const moundMatrices: THREE.Matrix4[] = [];
  const moundColors: number[] = [];
  for (let s = 55; s < track.totalLength - 65; s += preset.id === 'low' ? 110 : 72) {
    const sample = track.getSample(s);
    for (const side of [-1, 1]) {
      if (side < 0 && leftWaterSide(sample)) continue;
      if (side > 0 && rightWaterSide(sample)) continue;
      const dist = 42 + ((s * 17) % 48);
      dummy.position.copy(sample.position).addScaledVector(sample.right, side * dist);
      dummy.position.y -= 1.0;
      dummy.rotation.set(0, ((s * 0.13) % Math.PI), 0);
      dummy.scale.set(9 + ((s * 7) % 10), 1.4 + ((s * 3) % 2.2), 14 + ((s * 11) % 18));
      dummy.updateMatrix();
      moundMatrices.push(dummy.matrix.clone());
      moundColors.push(
        sample.zone.id === 'bhubaneswar'
          ? 0x1b2436
          : sample.zone.id === 'chilika' || sample.zone.id === 'puriKonark'
            ? 0x243b2a
            : 0x3b3d2c
      );
    }
  }
  if (moundMatrices.length > 0) {
    const moundInst = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, metalness: 0.0 }),
      moundMatrices.length
    );
    const mc = new THREE.Color();
    for (let i = 0; i < moundMatrices.length; i++) {
      moundInst.setMatrixAt(i, moundMatrices[i]);
      moundInst.setColorAt(i, mc.setHex(moundColors[i]));
    }
    moundInst.instanceMatrix.needsUpdate = true;
    if (moundInst.instanceColor) moundInst.instanceColor.needsUpdate = true;
    group.add(moundInst);
  }

  // Start line & Grand Tour Finish checkered strips
  const startMat = new THREE.MeshStandardMaterial({
    map: textures.checkeredMap,
    roughness: 0.72,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
  for (const markerS of [18, track.totalLength - 70]) {
    const sample = track.getSample(markerS);
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(sample.halfWidth * 1.9, 2.4), startMat);
    strip.position.copy(sample.position).addScaledVector(sample.up, 0.03);
    const basis = new THREE.Matrix4().makeBasis(sample.right, sample.up, sample.tangent.clone().negate());
    strip.quaternion.setFromRotationMatrix(basis);
    strip.rotateX(-Math.PI / 2);
    group.add(strip);
  }

  // Elongated damp wet streaks (Berhampur, Bhubaneswar night circuit, Hirakud spillway mist road)
  const wetMat = new THREE.MeshStandardMaterial({
    map: textures.wetPatchMap,
    transparent: true,
    opacity: preset.id === 'low' ? 0.14 : 0.34,
    roughness: 0.1,
    metalness: 0.45,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -3,
  });
  const wetConfigs = [
    { zoneId: 'berhampur' as const, localS: 400, d: -2.4, w: 5.8, l: 96 },
    { zoneId: 'berhampur' as const, localS: 1410, d: 2.1, w: 6.0, l: 105 },
    { zoneId: 'bhubaneswar' as const, localS: 620, d: -1.8, w: 7.4, l: 190 },
    { zoneId: 'bhubaneswar' as const, localS: 1410, d: 1.8, w: 7.4, l: 210 },
    { zoneId: 'hirakud' as const, localS: 900, d: 2.4, w: 5.6, l: 280 },
  ];
  for (const cfg of wetConfigs) {
    const startS = track.getZoneStartS(cfg.zoneId);
    const sample = track.getSample(startS + cfg.localS);
    const patchMesh = new THREE.Mesh(new THREE.PlaneGeometry(cfg.w, cfg.l), wetMat);
    patchMesh.position.copy(sample.position).addScaledVector(sample.right, cfg.d).addScaledVector(sample.up, 0.035);
    const basis = new THREE.Matrix4().makeBasis(sample.right, sample.up, sample.tangent.clone().negate());
    patchMesh.quaternion.setFromRotationMatrix(basis);
    patchMesh.rotateX(-Math.PI / 2);
    group.add(patchMesh);
  }

  // Viaduct concrete piers underneath elevated flyovers & Hirakud crest
  const pierMatrices: THREE.Matrix4[] = [];
  for (let s = 300; s < track.totalLength - 40; s += 56) {
    const sample = track.getSample(s);
    if (sample.position.y < 2.2) continue;
    for (const side of [-5.0, 5.0]) {
      dummy.position.copy(sample.position).addScaledVector(sample.right, side);
      dummy.position.y -= 8.0;
      dummy.rotation.set(0, Math.atan2(sample.tangent.x, sample.tangent.z), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pierMatrices.push(dummy.matrix.clone());
    }
  }
  if (pierMatrices.length > 0) {
    const pierInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(2.4, 16, 2.4),
      new THREE.MeshStandardMaterial({ color: 0x6c717a, roughness: 0.9, metalness: 0.05 }),
      pierMatrices.length
    );
    pierMatrices.forEach((m, i) => pierInst.setMatrixAt(i, m));
    pierInst.instanceMatrix.needsUpdate = true;
    group.add(pierInst);
  }

  // Rhythmic bridge expansion joint visual strips (matches Hirakud & flyover bump foley)
  const jointMatrices: THREE.Matrix4[] = [];
  const jointBasis = new THREE.Matrix4();
  const jointQuat = new THREE.Quaternion();
  for (const b of track.zoneBoundaries) {
    if (!b.zone.hasBridgeJoints) continue;
    const step = b.zone.id === 'hirakud' ? 36 : 48;
    for (let localS = 140; localS < b.endS - b.startS - 40; localS += step) {
      const sample = track.getSample(b.startS + localS);
      if (!sample.isFlyover) continue;
      jointBasis.makeBasis(sample.right, sample.up, sample.tangent.clone().negate());
      jointQuat.setFromRotationMatrix(jointBasis);
      dummy.position.copy(sample.position).addScaledVector(sample.up, 0.015);
      dummy.quaternion.copy(jointQuat);
      dummy.scale.set(sample.halfWidth * 1.98, 0.018, 0.18);
      dummy.updateMatrix();
      jointMatrices.push(dummy.matrix.clone());
    }
  }
  if (jointMatrices.length > 0) {
    const jointInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({
        color: 0x1b1f26,
        roughness: 0.5,
        metalness: 0.65,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -3,
      }),
      jointMatrices.length
    );
    jointMatrices.forEach((m, i) => jointInst.setMatrixAt(i, m));
    jointInst.instanceMatrix.needsUpdate = true;
    group.add(jointInst);
  }

  // Instanced highway streetlight poles + per-zone tinted luminaire heads
  const poleSpacing = preset.id === 'low' ? 96 : 64;
  const poleSamples: SplineSample[] = [];
  for (let s = 48; s < track.totalLength - 40; s += poleSpacing) {
    poleSamples.push(track.getSample(s));
  }
  const poleCount = poleSamples.length * 2;
  const poleMesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.11, 0.16, 8.6, 6),
    new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.55, metalness: 0.72 }),
    poleCount
  );
  const lampHeadMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.5, 0.18, 0.42),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    poleCount
  );
  const lampColor = new THREE.Color();
  let pIdx = 0;
  for (const sample of poleSamples) {
    const yaw = Math.atan2(sample.tangent.x, sample.tangent.z);
    for (const side of [-1, 1]) {
      const dist = sample.halfWidth + sample.shoulderWidth + 0.75;
      dummy.position.copy(sample.position).addScaledVector(sample.right, side * dist);
      dummy.position.y += 4.3;
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleMesh.setMatrixAt(pIdx, dummy.matrix);

      dummy.position.copy(sample.position).addScaledVector(sample.right, side * (dist - 1.1));
      dummy.position.y += 8.65;
      dummy.updateMatrix();
      lampHeadMesh.setMatrixAt(pIdx, dummy.matrix);

      lampColor.setHex(sample.zone.palette.lampColorHex);
      lampHeadMesh.setColorAt(pIdx, lampColor);
      pIdx += 1;
    }
  }
  poleMesh.instanceMatrix.needsUpdate = true;
  lampHeadMesh.instanceMatrix.needsUpdate = true;
  if (lampHeadMesh.instanceColor) lampHeadMesh.instanceColor.needsUpdate = true;
  group.add(poleMesh, lampHeadMesh);

  // Guardrail top steel posts + red/white reflective curve chevrons
  const postStep = preset.id === 'low' ? 40 : 24;
  const postSamples: SplineSample[] = [];
  const chevronSamples: SplineSample[] = [];
  for (let s = 32; s < track.totalLength - 32; s += postStep) {
    const sample = track.getSample(s);
    postSamples.push(sample);
    if (Math.abs(sample.curvature) > 0.0014) {
      chevronSamples.push(sample);
    }
  }
  if (postSamples.length > 0) {
    const postInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.14, 0.46, 0.14),
      new THREE.MeshStandardMaterial({ color: 0x67707e, roughness: 0.5, metalness: 0.72 }),
      postSamples.length * 2
    );
    let idx = 0;
    for (const sample of postSamples) {
      const yaw = Math.atan2(sample.tangent.x, sample.tangent.z);
      for (const side of [-1, 1]) {
        dummy.position.copy(sample.position).addScaledVector(sample.right, side * (sample.halfWidth + sample.shoulderWidth + 0.18));
        dummy.position.y += 1.12;
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        postInst.setMatrixAt(idx, dummy.matrix);
        idx += 1;
      }
    }
    postInst.instanceMatrix.needsUpdate = true;
    group.add(postInst);
  }
  if (chevronSamples.length > 0) {
    const chevRed = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.46, 0.42, 0.06),
      new THREE.MeshBasicMaterial({ color: 0xff3b30 }),
      chevronSamples.length
    );
    const chevWhite = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.16, 0.42, 0.07),
      new THREE.MeshBasicMaterial({ color: 0xf4f7fb }),
      chevronSamples.length
    );
    for (let i = 0; i < chevronSamples.length; i++) {
      const sample = chevronSamples[i];
      const outerSide = sample.curvature > 0 ? -1 : 1;
      const yaw = Math.atan2(sample.tangent.x, sample.tangent.z);
      dummy.position.copy(sample.position).addScaledVector(sample.right, outerSide * (sample.halfWidth + sample.shoulderWidth + 0.22));
      dummy.position.y += 1.38;
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      chevRed.setMatrixAt(i, dummy.matrix);
      chevWhite.setMatrixAt(i, dummy.matrix);
    }
    chevRed.instanceMatrix.needsUpdate = true;
    chevWhite.instanceMatrix.needsUpdate = true;
    group.add(chevRed, chevWhite);
  }

  // Distance-culled IRC:67 green/blue overhead highway gantries across all 6 zones
  const trussMat = new THREE.MeshStandardMaterial({ color: 0x565f6d, roughness: 0.45, metalness: 0.78 });
  const gantryEntries: { s: number; obj: THREE.Group }[] = [];
  const gantryTextures: THREE.Texture[] = [];
  for (const boundary of track.zoneBoundaries) {
    for (const gantry of boundary.zone.gantries) {
      // Puri–Konark wheel arches render monumental sandstone wheels instead of steel truss frames
      if (gantry.isKonarkArch) continue;
      const absS = boundary.startS + gantry.offsetM;
      const sample = track.getSample(absS);
      const gGroup = new THREE.Group();
      gGroup.position.copy(sample.position);
      const basis = new THREE.Matrix4().makeBasis(sample.right, sample.up, sample.tangent.clone().negate());
      gGroup.quaternion.setFromRotationMatrix(basis);

      const span = sample.halfWidth * 2 + sample.shoulderWidth * 2 + 1.4;
      // Merge both legs + cross beam into one truss draw call, and keep the board single-material
      // so each gantry costs 3 draw calls instead of 9 (box material groups used to split faces).
      const trussMesh = mergePartGeometries(
        [
          boxGeoAt(0.45, 9.2, 0.45, -span / 2, 4.6, 0),
          boxGeoAt(0.45, 9.2, 0.45, span / 2, 4.6, 0),
          boxGeoAt(span + 0.6, 0.52, 0.52, 0, 8.95, 0),
        ],
        trussMat
      );

      const boardTex = createGantryTexture(gantry, anisotropy);
      gantryTextures.push(boardTex);
      const boardMat = new THREE.MeshBasicMaterial({ map: boardTex });
      const board = new THREE.Mesh(new THREE.BoxGeometry(12.2, 3.0, 0.25), boardMat);
      board.position.set(0, 7.25, 0);

      const accentStrip = new THREE.Mesh(
        new THREE.BoxGeometry(span, 0.14, 0.14),
        new THREE.MeshBasicMaterial({ color: gantry.isFinish ? 0xffd27a : boundary.zone.palette.accentHex })
      );
      accentStrip.position.set(0, 5.55, 0.16);

      if (trussMesh) gGroup.add(trussMesh);
      gGroup.add(board, accentStrip);
      group.add(gGroup);
      gantryEntries.push({ s: absS, obj: gGroup });
    }
  }

  // Roadside street furniture, shops, signboards, poles/wires, village houses, fields & palms
  const roadsideProps = buildRoadsideProps(track, textures, preset, anisotropy);
  group.add(roadsideProps.group);
  roadsideProps.update(0);

  return {
    group,
    update(playerS) {
      for (const g of gantryEntries) {
        g.obj.visible = Math.abs(playerS - g.s) < 620;
      }
      roadsideProps.update(playerS);
    },
    setAnisotropy(anisotropy: number) {
      for (const style of ['urban', 'coastal', 'dam'] as const) {
        variantTextures[style].anisotropy = anisotropy;
        variantTextures[style].needsUpdate = true;
      }
      roadsideProps.setAnisotropy(anisotropy);
    },
    dispose() {
      for (const t of gantryTextures) t.dispose();
      for (const style of ['urban', 'coastal', 'dam'] as const) {
        variantTextures[style].dispose();
        deckMats[style].dispose();
      }
      roadsideProps.dispose();
    },
  };
}
