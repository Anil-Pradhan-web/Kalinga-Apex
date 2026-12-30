import * as THREE from 'three';
import type { QualityPreset } from '../../core/types';
import type { SplineSample, SplineTrack, ZoneBoundary } from '../splineTrack';
import { boxGeoAt, mergePartGeometries, mergeVertexColoredParts } from '../../utils/geometry';
import { buildOffsetRibbon, buildRoadBasisQuat, buildSculptedBoatGeometry } from './common';

export interface GopalpurCoastAssets {
  lighthouseTex: THREE.Texture;
  waterTex: THREE.Texture;
  waterNormal: THREE.Texture;
  surfFoamTex: THREE.Texture;
  beamTex: THREE.Texture;
}

export function buildGopalpurCoast(
  track: SplineTrack,
  boundary: ZoneBoundary,
  samples: readonly SplineSample[],
  assets: GopalpurCoastAssets,
  preset: QualityPreset
): { group: THREE.Group; update(elapsedSec: number): void } {
  const group = new THREE.Group();

  // Coastal golden sand + curved seaside promenade walkway + animated Bay of Bengal surf
  const promenade = new THREE.Mesh(
    buildOffsetRibbon(samples, 9.6, 14.8, -0.04, -0.1, 16),
    new THREE.MeshStandardMaterial({ color: 0x9b8f7e, roughness: 0.88, metalness: 0.04 })
  );
  const beachSand = new THREE.Mesh(
    buildOffsetRibbon(samples, 14.4, 44, -0.22, -1.65, 22),
    new THREE.MeshStandardMaterial({ color: 0xe0b77d, roughness: 0.94, metalness: 0.02 })
  );
  const surfRibbon = new THREE.Mesh(
    buildOffsetRibbon(samples, 38, 52, -1.48, -1.64, 24),
    new THREE.MeshBasicMaterial({
      map: assets.surfFoamTex,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    })
  );
  const bayOfBengal = new THREE.Mesh(
    buildOffsetRibbon(samples, 39, 460, -1.62, -1.9, 64),
    new THREE.MeshStandardMaterial({
      map: assets.waterTex,
      normalMap: assets.waterNormal,
      normalScale: new THREE.Vector2(0.42, 0.42),
      color: 0x1e6fa3,
      roughness: 0.16,
      metalness: 0.45,
    })
  );
  group.add(promenade, beachSand, bayOfBengal, surfRibbon);

  // Promenade seawall curb & warm globe lamp bollards along Gopalpur coast
  const lampCount = Math.max(18, Math.floor(42 * preset.propDensity));
  const dummy = new THREE.Object3D();
  const bollardPoles = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.08, 0.11, 2.2, 6),
    new THREE.MeshStandardMaterial({ color: 0x3b3835, roughness: 0.72 }),
    lampCount
  );
  const bollardGlobes = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.24, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xffe4ad }),
    lampCount
  );
  for (let i = 0; i < lampCount; i++) {
    const s = boundary.startS + 40 + (i / lampCount) * (boundary.endS - boundary.startS - 80);
    const sm = track.getSample(s);
    dummy.position.copy(sm.position).addScaledVector(sm.right, 14.3);
    dummy.position.y += 0.95;
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bollardPoles.setMatrixAt(i, dummy.matrix);
    dummy.position.y += 1.25;
    dummy.updateMatrix();
    bollardGlobes.setMatrixAt(i, dummy.matrix);
  }
  bollardPoles.instanceMatrix.needsUpdate = true;
  bollardGlobes.instanceMatrix.needsUpdate = true;
  group.add(bollardPoles, bollardGlobes);

  // Gopalpur-on-Sea lighthouse: 1967 masonry tower (DGLL: ~37 m tower height, ~45-48 m focal plane),
  // circular red-and-white banded shaft with keeper's house annex (station first established 1871).
  const lhSample = track.getSample(boundary.startS + 840);
  const lighthouse = new THREE.Group();
  lighthouse.position.copy(lhSample.position).addScaledVector(lhSample.right, 33);
  lighthouse.position.y -= 1.2;
  lighthouse.quaternion.copy(buildRoadBasisQuat(lhSample));

  const towerParts: THREE.BufferGeometry[] = [];
  const base = new THREE.CylinderGeometry(5.0, 6.3, 5.0, 18);
  base.translate(0, 2.5, 0);
  const shaft = new THREE.CylinderGeometry(2.5, 4.2, 30.5, 20);
  shaft.translate(0, 20.25, 0);
  towerParts.push(base, shaft);
  const mergedTower = mergePartGeometries(
    towerParts,
    new THREE.MeshStandardMaterial({ map: assets.lighthouseTex, roughness: 0.68, metalness: 0.06 }),
    { keepUvs: true }
  );
  if (mergedTower) lighthouse.add(mergedTower);

  // Keeper's house annex + perimeter seawall plinth
  const annexParts = [
    { geometry: boxGeoAt(11.5, 4.6, 8.2, 0, 2.3, 9.2), color: 0xefe2cc },
    { geometry: boxGeoAt(12.2, 0.85, 8.9, 0, 4.95, 9.2), color: 0xa64632 },
    { geometry: boxGeoAt(14.5, 1.8, 22.0, 0, 0.9, 4.2), color: 0xb9aa96 },
    { geometry: boxGeoAt(2.2, 3.0, 0.5, 0, 1.9, 13.4), color: 0x623b26 },
  ];
  const annexMesh = mergeVertexColoredParts(
    annexParts,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })
  );
  if (annexMesh) lighthouse.add(annexMesh);

  // Gallery balcony + 12 railing posts + top rail ring
  const metalParts: THREE.BufferGeometry[] = [];
  const gallery = new THREE.CylinderGeometry(4.05, 3.3, 1.65, 20);
  gallery.translate(0, 35.9, 0);
  const rail = new THREE.TorusGeometry(3.92, 0.13, 6, 20);
  rail.rotateX(Math.PI / 2);
  rail.translate(0, 37.4, 0);
  metalParts.push(gallery, rail);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    metalParts.push(boxGeoAt(0.14, 1.35, 0.14, Math.cos(a) * 3.92, 36.75, Math.sin(a) * 3.92));
  }
  const mergedMetal = mergePartGeometries(
    metalParts,
    new THREE.MeshStandardMaterial({ color: 0x242a34, roughness: 0.46, metalness: 0.72 })
  );
  if (mergedMetal) lighthouse.add(mergedMetal);

  const lantern = new THREE.Mesh(
    new THREE.CylinderGeometry(2.3, 2.3, 3.3, 14),
    new THREE.MeshBasicMaterial({ color: 0xfff0be })
  );
  lantern.position.y = 37.9;
  const dome = new THREE.Mesh(
    new THREE.ConeGeometry(3.0, 3.0, 14),
    new THREE.MeshStandardMaterial({ color: 0xd93228, roughness: 0.4 })
  );
  dome.position.y = 40.9;

  const beamPivot = new THREE.Group();
  beamPivot.position.set(0, 37.9, 0);
  const beamMat = new THREE.MeshBasicMaterial({
    map: assets.beamTex,
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  for (const dir of [-1, 1]) {
    const horizPlane = new THREE.Mesh(new THREE.PlaneGeometry(92, 16), beamMat);
    horizPlane.position.x = dir * 46;
    horizPlane.rotation.x = -Math.PI / 2;
    const vertPlane = new THREE.Mesh(new THREE.PlaneGeometry(92, 12), beamMat);
    vertPlane.position.x = dir * 46;
    beamPivot.add(horizPlane, vertPlane);
  }
  lighthouse.add(lantern, dome, beamPivot);
  group.add(lighthouse);

  // Historic ruined British-era Gopalpur old port jetty/pier jutting out into Bay of Bengal (+d)
  const pierSample = track.getSample(boundary.startS + 520);
  const pierGroup = new THREE.Group();
  pierGroup.position.copy(pierSample.position).addScaledVector(pierSample.right, 26);
  pierGroup.position.y -= 0.7;
  pierGroup.quaternion.copy(buildRoadBasisQuat(pierSample));

  const pierParts: { geometry: THREE.BufferGeometry; color: number }[] = [
    { geometry: boxGeoAt(12.0, 2.6, 8.8, 4.0, 0.2, 0), color: 0x8f8374 }, // landward masonry abutment
  ];
  const foamParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) {
    const px = 12 + i * 10.2;
    const tilt = i >= 5 ? (i === 5 ? 0.14 : -0.18) : 0;
    const py = i >= 5 ? -1.4 : -0.9;
    for (const pz of [-2.8, 2.8]) {
      const pGeo = new THREE.CylinderGeometry(0.95, 1.15, 7.2, 10);
      pGeo.rotateZ(tilt);
      pGeo.translate(px, py - 1.8, pz);
      pierParts.push({ geometry: pGeo, color: i >= 4 ? 0x625e57 : 0x7b7166 });
    }
    if (i < 4) {
      pierParts.push({ geometry: boxGeoAt(10.6, 0.65, 7.4, px + 4.8, 1.15, 0), color: 0x6e5f50 });
    } else if (i === 4) {
      pierParts.push({ geometry: boxGeoAt(5.5, 0.6, 6.2, px + 1.2, 0.4, 0.3, 0.08, 0.06, -0.18), color: 0x5c4f44 });
    }
    const ring = new THREE.RingGeometry(1.6, 4.8, 14);
    ring.rotateX(-Math.PI / 2);
    ring.translate(px, -0.82, 0);
    foamParts.push(ring);
  }
  const pierMesh = mergeVertexColoredParts(
    pierParts,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 })
  );
  const pierFoamMesh = mergePartGeometries(
    foamParts,
    new THREE.MeshBasicMaterial({ color: 0xeaf6ff, transparent: true, opacity: 0.46, depthWrite: false })
  );
  if (pierMesh) pierGroup.add(pierMesh);
  if (pierFoamMesh) pierGroup.add(pierFoamMesh);
  group.add(pierGroup);

  // Beach lifeguard watchtower near golden sands (localS = 1180, +d = 24m)
  const lgSample = track.getSample(boundary.startS + 1180);
  const lgGroup = new THREE.Group();
  lgGroup.position.copy(lgSample.position).addScaledVector(lgSample.right, 23);
  lgGroup.position.y -= 0.7;
  lgGroup.quaternion.copy(buildRoadBasisQuat(lgSample));
  const lgParts = [
    { geometry: boxGeoAt(0.32, 5.2, 0.32, -1.6, 2.6, -1.6), color: 0x5c3e26 },
    { geometry: boxGeoAt(0.32, 5.2, 0.32, 1.6, 2.6, -1.6), color: 0x5c3e26 },
    { geometry: boxGeoAt(0.32, 5.2, 0.32, -1.6, 2.6, 1.6), color: 0x5c3e26 },
    { geometry: boxGeoAt(0.32, 5.2, 0.32, 1.6, 2.6, 1.6), color: 0x5c3e26 },
    { geometry: boxGeoAt(4.6, 0.45, 4.6, 0, 5.0, 0), color: 0xe8d7be },
    { geometry: boxGeoAt(3.8, 2.4, 3.8, 0, 6.4, 0), color: 0xf4f4f0 },
    { geometry: boxGeoAt(4.9, 0.48, 4.9, 0, 7.9, 0, 0, 0, 0.14), color: 0xd9382a },
  ];
  const lgMesh = mergeVertexColoredParts(
    lgParts,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 })
  );
  if (lgMesh) lgGroup.add(lgMesh);
  group.add(lgGroup);

  // Pulled-up traditional wooden nauka boats resting along golden sand
  const { hull: boatHullGeo } = buildSculptedBoatGeometry();
  const sandBoats = new THREE.InstancedMesh(
    boatHullGeo,
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 }),
    8
  );
  const boatPalette = [0x2a7ec9, 0xd45a3b, 0x2c9c78, 0xe8b546];
  const bc = new THREE.Color();
  for (let i = 0; i < 8; i++) {
    const sm = track.getSample(boundary.startS + 200 + i * 195);
    dummy.position.copy(sm.position).addScaledVector(sm.right, 23 + (i % 3) * 3.2);
    dummy.position.y -= 0.72;
    dummy.rotation.set(0.06, Math.atan2(sm.tangent.x, sm.tangent.z) + (i % 2 === 0 ? 0.52 : -0.46), 0.08);
    dummy.scale.set(0.92, 0.92, 0.92);
    dummy.updateMatrix();
    sandBoats.setMatrixAt(i, dummy.matrix);
    sandBoats.setColorAt(i, bc.setHex(boatPalette[i % boatPalette.length]));
  }
  sandBoats.instanceMatrix.needsUpdate = true;
  if (sandBoats.instanceColor) sandBoats.instanceColor.needsUpdate = true;
  group.add(sandBoats);

  // Coastal resort villas / beach shacks along LEFT (-d) with warm glowing verandas
  const shackInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(8.4, 4.4, 10.6),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86 }),
    10
  );
  const shackWinInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(8.56, 1.1, 6.6),
    new THREE.MeshStandardMaterial({
      color: 0x161b24,
      roughness: 0.2,
      metalness: 0.5,
      emissive: new THREE.Color(0xff9e2c),
      emissiveIntensity: 1.15,
    }),
    10
  );
  const roofInst = new THREE.InstancedMesh(
    new THREE.ConeGeometry(7.3, 2.9, 4),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 }),
    10
  );
  const wallPalette = [0xe4d2ba, 0xd8c1a3, 0xcebda6, 0xe8d9c8];
  const roofPalette = [0x8f4c32, 0x7a412d, 0x99593b, 0x6c4230];
  for (let i = 0; i < 10; i++) {
    const sm = track.getSample(boundary.startS + 160 + i * 160);
    dummy.position.copy(sm.position).addScaledVector(sm.right, -28 - (i % 2) * 14);
    dummy.position.y += 1.65;
    dummy.rotation.set(0, Math.atan2(sm.tangent.x, sm.tangent.z), 0);
    const hScale = 0.88 + ((i * 7) % 5) * 0.08;
    dummy.scale.set(1, hScale, 1);
    dummy.updateMatrix();
    shackInst.setMatrixAt(i, dummy.matrix);
    shackInst.setColorAt(i, bc.setHex(wallPalette[i % wallPalette.length]));
    dummy.position.y += 0.35;
    dummy.updateMatrix();
    shackWinInst.setMatrixAt(i, dummy.matrix);
    dummy.position.y += 2.95 * hScale;
    dummy.rotation.y += Math.PI / 4;
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    roofInst.setMatrixAt(i, dummy.matrix);
    roofInst.setColorAt(i, bc.setHex(roofPalette[i % roofPalette.length]));
  }
  shackInst.instanceMatrix.needsUpdate = true;
  shackWinInst.instanceMatrix.needsUpdate = true;
  roofInst.instanceMatrix.needsUpdate = true;
  if (shackInst.instanceColor) shackInst.instanceColor.needsUpdate = true;
  if (roofInst.instanceColor) roofInst.instanceColor.needsUpdate = true;
  group.add(shackInst, shackWinInst, roofInst);

  return {
    group,
    update(elapsedSec) {
      beamPivot.rotation.y = elapsedSec * 0.55;
      assets.waterTex.offset.y = elapsedSec * 0.04;
      assets.waterNormal.offset.y = elapsedSec * 0.055;
      assets.waterNormal.offset.x = Math.sin(elapsedSec * 0.18) * 0.06;
      assets.surfFoamTex.offset.y = elapsedSec * 0.08;
    },
  };
}
