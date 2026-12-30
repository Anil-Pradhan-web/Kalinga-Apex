import * as THREE from 'three';
import type { QualityPreset } from '../../core/types';
import type { SplineSample, SplineTrack, ZoneBoundary } from '../splineTrack';
import { boxGeoAt, mergePartGeometries, mergeVertexColoredParts } from '../../utils/geometry';
import { buildOffsetRibbon, buildRoadBasisQuat } from './common';

export interface HirakudDamAssets {
  concreteMap: THREE.Texture;
  waterTex: THREE.Texture;
  waterNormal: THREE.Texture;
  foamTex: THREE.Texture;
}

export function buildHirakudDam(
  track: SplineTrack,
  boundary: ZoneBoundary,
  samples: readonly SplineSample[],
  assets: HirakudDamAssets,
  preset: QualityPreset
): { group: THREE.Group; update(elapsedSec: number): void } {
  const group = new THREE.Group();

  const reservoir = new THREE.Mesh(
    buildOffsetRibbon(samples, -460, -10.0, -2.2, -1.8, 70),
    new THREE.MeshStandardMaterial({
      map: assets.waterTex,
      normalMap: assets.waterNormal,
      normalScale: new THREE.Vector2(0.28, 0.28),
      color: 0x2a72a3,
      roughness: 0.12,
      metalness: 0.52,
    })
  );
  const damWallLeft = new THREE.Mesh(
    buildOffsetRibbon(samples, -10.4, -8.8, -11.5, -0.3, 14),
    new THREE.MeshStandardMaterial({ map: assets.concreteMap, color: 0x87929c, roughness: 0.86 })
  );
  const spillwayChute = new THREE.Mesh(
    buildOffsetRibbon(samples, 9.2, 64, -0.8, -16.8, 22),
    new THREE.MeshStandardMaterial({
      map: assets.foamTex,
      color: 0xeaf8ff,
      roughness: 0.3,
      transparent: true,
      opacity: 0.94,
    })
  );
  const downstreamRiver = new THREE.Mesh(
    buildOffsetRibbon(samples, 60, 400, -15.5, -16.0, 56),
    new THREE.MeshStandardMaterial({
      map: assets.waterTex,
      normalMap: assets.waterNormal,
      normalScale: new THREE.Vector2(0.38, 0.38),
      color: 0x3b80a6,
      roughness: 0.22,
      metalness: 0.36,
    })
  );
  group.add(reservoir, damWallLeft, spillwayChute, downstreamRiver);

  // Two-tier Hirakud spillway: buttress piers + 34 crest radial steel gates + overhead hoist gantry beams
  const dummy = new THREE.Object3D();
  const pierMatrices: THREE.Matrix4[] = [];
  const crestGateMatrices: THREE.Matrix4[] = [];
  const hoistMatrices: THREE.Matrix4[] = [];
  const sluiceMatrices: THREE.Matrix4[] = [];
  for (let localS = 110; localS < boundary.endS - boundary.startS - 60; localS += 24) {
    const sample = track.getSample(boundary.startS + localS);
    const yaw = Math.atan2(sample.tangent.x, sample.tangent.z);

    dummy.position.copy(sample.position).addScaledVector(sample.right, 12.2);
    dummy.position.y -= 8.0;
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(3.4, 15.0, 2.3);
    dummy.updateMatrix();
    pierMatrices.push(dummy.matrix.clone());

    // Upper crest radial/tainter gate face
    dummy.position.copy(sample.position).addScaledVector(sample.right, 11.9);
    dummy.position.y -= 4.8;
    dummy.scale.set(1.2, 4.4, 20.6);
    dummy.updateMatrix();
    crestGateMatrices.push(dummy.matrix.clone());

    // Overhead yellow-grey hoist gantry rail spanning cleanly above the crest gates (outside parapet)
    dummy.position.copy(sample.position).addScaledVector(sample.right, 12.6);
    dummy.position.y += 2.2;
    dummy.scale.set(2.2, 0.72, 23.8);
    dummy.updateMatrix();
    hoistMatrices.push(dummy.matrix.clone());

    // Vertical hoist frame leg above each pier so Hirakud's spillway gantry silhouette reads at 300 km/h
    dummy.position.copy(sample.position).addScaledVector(sample.right, 12.6);
    dummy.position.y += 0.3;
    dummy.scale.set(1.6, 3.8, 1.35);
    dummy.updateMatrix();
    hoistMatrices.push(dummy.matrix.clone());

    // Lower sluice outlet hood below crest apron
    dummy.position.copy(sample.position).addScaledVector(sample.right, 16.5);
    dummy.position.y -= 10.2;
    dummy.scale.set(3.2, 3.0, 12.0);
    dummy.updateMatrix();
    sluiceMatrices.push(dummy.matrix.clone());
  }

  if (pierMatrices.length > 0) {
    const pierInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ map: assets.concreteMap, color: 0x7b8896, roughness: 0.84 }),
      pierMatrices.length + sluiceMatrices.length
    );
    const gateInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0x222d3a, roughness: 0.44, metalness: 0.74 }),
      crestGateMatrices.length
    );
    const hoistInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0xd9a841, roughness: 0.56, metalness: 0.4 }),
      hoistMatrices.length
    );
    pierMatrices.forEach((m, i) => pierInst.setMatrixAt(i, m));
    sluiceMatrices.forEach((m, i) => pierInst.setMatrixAt(pierMatrices.length + i, m));
    crestGateMatrices.forEach((m, i) => gateInst.setMatrixAt(i, m));
    hoistMatrices.forEach((m, i) => hoistInst.setMatrixAt(i, m));
    pierInst.instanceMatrix.needsUpdate = true;
    gateInst.instanceMatrix.needsUpdate = true;
    hoistInst.instanceMatrix.needsUpdate = true;
    group.add(pierInst, gateInst, hoistInst);
  }

  // Dam crest steel lamp-posts lining upstream & downstream parapets
  const lampCount = Math.max(16, Math.floor(38 * preset.propDensity));
  const lampPoles = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.11, 0.14, 7.6, 6),
    new THREE.MeshStandardMaterial({ color: 0x3b4958, roughness: 0.55, metalness: 0.6 }),
    lampCount
  );
  const lampHeads = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.1, 0.25, 0.48),
    new THREE.MeshBasicMaterial({ color: 0xaef2ff }),
    lampCount
  );
  for (let i = 0; i < lampCount; i++) {
    const s = boundary.startS + 55 + (i / lampCount) * (boundary.endS - boundary.startS - 110);
    const sm = track.getSample(s);
    const side = i % 2 === 0 ? -1 : 1;
    const yaw = Math.atan2(sm.tangent.x, sm.tangent.z);
    dummy.position.copy(sm.position).addScaledVector(sm.right, side * 9.35);
    dummy.position.y += 4.1;
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    lampPoles.setMatrixAt(i, dummy.matrix);
    dummy.position.y += 3.85;
    dummy.position.addScaledVector(sm.right, -side * 0.42);
    dummy.updateMatrix();
    lampHeads.setMatrixAt(i, dummy.matrix);
  }
  lampPoles.instanceMatrix.needsUpdate = true;
  lampHeads.instanceMatrix.needsUpdate = true;
  group.add(lampPoles, lampHeads);

  // Authentic GANDHI MINAR (upstream forested hillock, localS=380, -d=56m) with slowly rotating 360° observatory deck!
  const gmSample = track.getSample(boundary.startS + 380);
  const gandhiMinar = new THREE.Group();
  gandhiMinar.position.copy(gmSample.position).addScaledVector(gmSample.right, -56);
  gandhiMinar.position.y -= 2.2;
  gandhiMinar.quaternion.copy(buildRoadBasisQuat(gmSample));

  // Broad, gently sloped forested hillock (sinks cleanly into reservoir water — no cut-off trapezoid cake!)
  const gBaseParts: { geometry: THREE.BufferGeometry; color: number }[] = [
    { geometry: new THREE.CylinderGeometry(14, 52, 16, 22).translate(0, 4.5, 0), color: 0x2b4a3a },
    { geometry: new THREE.CylinderGeometry(9.2, 10.6, 2.4, 16).translate(0, 12.8, 0), color: 0xc8d2da },
    { geometry: new THREE.CylinderGeometry(3.4, 4.2, 20, 14).translate(0, 23.5, 0), color: 0xe6edf4 },
    { geometry: new THREE.CylinderGeometry(5.6, 5.2, 1.4, 16).translate(0, 33.8, 0), color: 0x2f6899 },
  ];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const rad = 18 + (i % 3) * 7.5;
    const treeY = 12 - ((rad - 14) / 38) * 11 + 1.4;
    const r = 3.1 + (i % 2) * 1.1;
    gBaseParts.push({
      geometry: new THREE.SphereGeometry(r, 7, 5).scale(1.15, 0.78, 1.1).translate(Math.cos(a) * rad, treeY, Math.sin(a) * rad),
      color: i % 2 === 0 ? 0x1e3f2d : 0x264d36,
    });
  }
  const gandhiBaseMesh = mergeVertexColoredParts(
    gBaseParts,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 })
  );
  if (gandhiBaseMesh) gandhiMinar.add(gandhiBaseMesh);

  // Signature rotating 360° circular glass observatory roof deck
  const rotatingDeck = new THREE.Group();
  rotatingDeck.position.y = 36.2;
  const deckParts = [
    { geometry: new THREE.CylinderGeometry(5.1, 5.1, 3.2, 18), color: 0x5aaad6 }, // panoramic glass band
    { geometry: new THREE.CylinderGeometry(6.2, 5.8, 1.2, 18).translate(0, 2.0, 0), color: 0xf4f7fb }, // white dome rim
    { geometry: new THREE.ConeGeometry(4.2, 2.2, 18).translate(0, 3.6, 0), color: 0x2e6499 }, // apex cap
    { geometry: boxGeoAt(0.55, 3.2, 10.6, 0, 0, 0), color: 0xffffff }, // visible mullion fins so rotation reads clearly!
    { geometry: boxGeoAt(10.6, 3.2, 0.55, 0, 0, 0), color: 0xffffff },
  ];
  const deckMesh = mergeVertexColoredParts(
    deckParts,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25 })
  );
  if (deckMesh) rotatingDeck.add(deckMesh);
  gandhiMinar.add(rotatingDeck);
  group.add(gandhiMinar);

  // Authentic JAWAHAR MINAR (downstream/finish side, endS-180, -d=16.5m)
  const jmSample = track.getSample(boundary.endS - 180);
  const jawaharMinar = new THREE.Group();
  jawaharMinar.position.copy(jmSample.position).addScaledVector(jmSample.right, -16.5);
  jawaharMinar.position.y -= 1.8;
  jawaharMinar.quaternion.copy(buildRoadBasisQuat(jmSample));
  const jParts = [
    { geometry: new THREE.CylinderGeometry(5.4, 6.2, 3.6, 8).translate(0, 1.8, 0), color: 0x8996a4 }, // stepped octagonal plinth
    { geometry: new THREE.CylinderGeometry(2.5, 3.6, 22.5, 8).translate(0, 14.5, 0), color: 0xe6eef6 }, // tapered white shaft
    { geometry: new THREE.CylinderGeometry(5.0, 4.2, 2.4, 8).translate(0, 26.2, 0), color: 0x2c6094 }, // observation gallery
    { geometry: new THREE.CylinderGeometry(3.8, 4.2, 2.2, 8).translate(0, 28.4, 0), color: 0xf4f7fb },
    { geometry: new THREE.ConeGeometry(2.6, 3.2, 8).translate(0, 31.0, 0), color: 0xffcf8a }, // dawn beacon cap
  ];
  const jawaharMesh = mergeVertexColoredParts(
    jParts,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.58 })
  );
  if (jawaharMesh) jawaharMinar.add(jawaharMesh);
  group.add(jawaharMinar);

  // Distant Burla Hydro Powerhouse Hall + High-Voltage Transmission Pylons (+d = 76..98m)
  const phSample = track.getSample(boundary.startS + 1320);
  const phGroup = new THREE.Group();
  phGroup.position.copy(phSample.position).addScaledVector(phSample.right, 86);
  phGroup.position.y -= 15.6;
  phGroup.quaternion.copy(buildRoadBasisQuat(phSample));
  const phParts = [
    { geometry: boxGeoAt(26, 20, 74, 0, 10, 0), color: 0x6f7e8c },
    { geometry: boxGeoAt(27.5, 2.2, 76, 0, 20.4, 0), color: 0x3b4d61 },
    { geometry: boxGeoAt(26.8, 3.8, 62, 0, 13.5, 0), color: 0x8be2ff }, // lit turbine hall clerestory windows
    { geometry: boxGeoAt(18, 12, 24, 14, 6, 0), color: 0x556474 }, // transformer yard annex
  ];
  const phMesh = mergeVertexColoredParts(
    phParts,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.2 })
  );
  if (phMesh) phGroup.add(phMesh);
  group.add(phGroup);

  // High-voltage transmission pylon towers flanking powerhouse bank
  const pylonParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const ps = track.getSample(boundary.startS + 980 + i * 190);
    const pq = buildRoadBasisQuat(ps);
    const offsetD = 104 + (i % 2) * 18;
    const pPos = ps.position.clone().addScaledVector(ps.right, offsetD);
    pPos.y -= 15.5;
    for (const part of [
      boxGeoAt(1.8, 34, 1.8, 0, 17, 0),
      boxGeoAt(14, 0.7, 0.7, 0, 25, 0),
      boxGeoAt(11, 0.7, 0.7, 0, 31, 0),
    ]) {
      part.applyQuaternion(pq);
      part.translate(pPos.x, pPos.y, pPos.z);
      pylonParts.push(part);
    }
  }
  const pylonMesh = mergePartGeometries(
    pylonParts,
    new THREE.MeshStandardMaterial({ color: 0x4b5c6e, roughness: 0.52, metalness: 0.68 })
  );
  if (pylonMesh) group.add(pylonMesh);

  return {
    group,
    update(elapsedSec) {
      rotatingDeck.rotation.y = elapsedSec * 0.22;
      assets.foamTex.offset.y = -elapsedSec * 0.58;
      assets.waterTex.offset.y = elapsedSec * 0.025;
      assets.waterNormal.offset.y = elapsedSec * 0.032;
    },
  };
}
