import * as THREE from 'three';
import type { QualityPreset } from '../../core/types';
import type { SplineTrack, ZoneBoundary } from '../splineTrack';
import { boxGeoAt, mergePartGeometries, mergeVertexColoredParts } from '../../utils/geometry';
import { createRng } from '../../utils/prng';
import { buildRoadBasisQuat } from './common';

export function buildBhubaneswarHiFiCity(
  track: SplineTrack,
  boundary: ZoneBoundary,
  glassFacadeMap: THREE.Texture,
  preset: QualityPreset
): THREE.Group {
  const group = new THREE.Group();
  const rng = createRng(7300);
  const dummy = new THREE.Object3D();

  // Keep RIGHT (+d) corridor [480..1520] strictly open for Dhauli Shanti Stupa!
  const clearRightRange: readonly [number, number] = [480, 1520];
  const gantries = boundary.zone.gantries;
  const targetCount = Math.max(26, Math.floor(74 * preset.propDensity));

  const towerMats: THREE.Matrix4[] = [];
  const setbackMats: THREE.Matrix4[] = [];
  const finMats: THREE.Matrix4[] = [];
  const crownLedMats: THREE.Matrix4[] = [];

  for (let i = 0; i < targetCount * 3 && towerMats.length < targetCount; i++) {
    const localS = rng.range(60, boundary.endS - boundary.startS - 90);
    if (gantries.some((g) => Math.abs(localS - g.offsetM) < 75)) continue;
    // Leave space for Esplanade-style commercial podium on LEFT around 260m
    if (Math.abs(localS - 260) < 95 && towerMats.length % 2 === 0) continue;

    let side = towerMats.length % 2 === 0 ? -1 : 1;
    if (side === 1 && localS >= clearRightRange[0] && localS <= clearRightRange[1]) {
      side = -1;
    }

    const s = boundary.startS + localS;
    const sample = track.getSample(s);
    const dist = rng.range(46, 130);
    const w = rng.range(13, 28);
    const h = rng.range(26, 76);
    const d = rng.range(14, 28);
    const yaw = Math.atan2(sample.tangent.x, sample.tangent.z) + rng.range(-0.1, 0.1);

    dummy.position.copy(sample.position).addScaledVector(sample.right, side * dist);
    dummy.position.y = h * 0.5 - 1.5;
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    towerMats.push(dummy.matrix.clone());

    // Stepped glass upper tier / slanted mechanical crown (Infocity IT tower silhouette)
    const upperH = rng.range(6, 16);
    dummy.position.y = h + upperH * 0.5 - 1.8;
    dummy.scale.set(w * 0.66, upperH, d * 0.68);
    dummy.updateMatrix();
    setbackMats.push(dummy.matrix.clone());

    // Glowing architectural corner fin running up the highway-facing edge
    dummy.position.copy(sample.position).addScaledVector(sample.right, side * (dist - w * 0.48));
    dummy.position.y = h * 0.5;
    dummy.scale.set(0.55, h + 1.5, 0.72);
    dummy.updateMatrix();
    finMats.push(dummy.matrix.clone());

    // Perimeter LED halo band around tower crown
    dummy.position.copy(sample.position).addScaledVector(sample.right, side * dist);
    dummy.position.y = h + upperH - 2.3;
    dummy.scale.set(w * 0.7 + 0.9, 0.72, d * 0.72 + 0.9);
    dummy.updateMatrix();
    crownLedMats.push(dummy.matrix.clone());
  }

  if (towerMats.length > 0) {
    const towerInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({
        map: glassFacadeMap,
        color: 0xffffff,
        roughness: 0.24,
        metalness: 0.68,
        emissive: new THREE.Color(0x162b5c),
        emissiveIntensity: 0.85,
      }),
      towerMats.length
    );
    const setbackInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({
        color: 0x16223c,
        roughness: 0.3,
        metalness: 0.74,
      }),
      setbackMats.length
    );
    const ledInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      finMats.length + crownLedMats.length
    );

    const bColor = new THREE.Color();
    const lColor = new THREE.Color();
    for (let i = 0; i < towerMats.length; i++) {
      towerInst.setMatrixAt(i, towerMats[i]);
      bColor.setHex(i % 3 === 0 ? 0xd8e2ec : i % 3 === 1 ? 0xc4d2e2 : 0xd8d2c8);
      towerInst.setColorAt(i, bColor);
      setbackInst.setMatrixAt(i, setbackMats[i]);

      ledInst.setMatrixAt(i, finMats[i]);
      lColor.setHex(i % 3 === 0 ? 0xffdba6 : i % 3 === 1 ? 0xfff0d4 : 0xffc887);
      ledInst.setColorAt(i, lColor);

      ledInst.setMatrixAt(finMats.length + i, crownLedMats[i]);
      ledInst.setColorAt(finMats.length + i, lColor);
    }
    towerInst.instanceMatrix.needsUpdate = true;
    setbackInst.instanceMatrix.needsUpdate = true;
    ledInst.instanceMatrix.needsUpdate = true;
    if (towerInst.instanceColor) towerInst.instanceColor.needsUpdate = true;
    if (ledInst.instanceColor) ledInst.instanceColor.needsUpdate = true;
    group.add(towerInst, setbackInst, ledInst);
  }

  // Esplanade One–inspired wide illuminated glass commercial podium on LEFT (-d = 46m, localS = 260m)
  const mallSample = track.getSample(boundary.startS + 260);
  const mallGroup = new THREE.Group();
  mallGroup.position.copy(mallSample.position).addScaledVector(mallSample.right, -48);
  mallGroup.quaternion.copy(buildRoadBasisQuat(mallSample));

  const mallGlass = mergePartGeometries(
    [
      boxGeoAt(34, 15, 92, 0, 7.0, 0),
      boxGeoAt(24, 9, 54, -4, 18.0, 0),
      boxGeoAt(38, 1.4, 98, 2.0, 14.8, 0), // cantilevered canopy overhang
    ],
    new THREE.MeshStandardMaterial({
      map: glassFacadeMap,
      color: 0xaad8ff,
      roughness: 0.2,
      metalness: 0.72,
      emissive: new THREE.Color(0x1f3d7a),
      emissiveIntensity: 0.9,
    }),
    { keepUvs: true }
  );
  const mallTrim = mergeVertexColoredParts(
    [
      { geometry: boxGeoAt(39, 0.7, 99, 2.0, 14.4, 0), color: 0xffd9a3 },
      { geometry: boxGeoAt(38.6, 0.55, 98, 2.0, 8.8, 0), color: 0xfff0d0 },
      { geometry: boxGeoAt(25, 0.7, 55, -4, 22.8, 0), color: 0xffc663 },
      { geometry: boxGeoAt(1.2, 11.5, 42, 17.5, 6.2, 0), color: 0xffd9a3 }, // warm architectural atrium entrance frame
      { geometry: boxGeoAt(0.55, 13.5, 0.75, 17.3, 7.2, -32), color: 0xfff0d0 },
      { geometry: boxGeoAt(0.55, 13.5, 0.75, 17.3, 7.2, 32), color: 0xffc173 },
      { geometry: boxGeoAt(0.8, 1.4, 92, 17.1, 16.0, 0), color: 0x16223c }, // roof parapet
    ],
    new THREE.MeshBasicMaterial({ vertexColors: true })
  );
  if (mallGlass) mallGroup.add(mallGlass);
  if (mallTrim) mallGroup.add(mallTrim);
  group.add(mallGroup);

  // Futuristic Smart Janpath overhead LED portal ribs + left-side skybridges (merged static)
  const portalSteelParts: THREE.BufferGeometry[] = [];
  const portalLedParts: { geometry: THREE.BufferGeometry; color: number }[] = [];
  const portalOffsets = [180, 680, 1650];
  for (let i = 0; i < portalOffsets.length; i++) {
    const sm = track.getSample(boundary.startS + portalOffsets[i]);
    const q = buildRoadBasisQuat(sm);
    const halfSpan = sm.halfWidth + sm.shoulderWidth + 1.65;
    const ribParts: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      ribParts.push(boxGeoAt(1.15, 11.4, 1.6, side * halfSpan, 5.7, 0));
      ribParts.push(boxGeoAt(1.4, 2.2, 2.0, side * (halfSpan - 0.5), 11.2, 0, 0, 0, side * 0.42));
      portalLedParts.push({
        geometry: boxGeoAt(0.32, 10.6, 0.35, side * (halfSpan - 0.62), 5.6, 0).applyQuaternion(q).translate(sm.position.x, sm.position.y, sm.position.z),
        color: i % 2 === 0 ? 0xffdba6 : 0xffe9c4,
      });
    }
    ribParts.push(boxGeoAt(halfSpan * 2 + 1.2, 0.95, 1.6, 0, 12.1, 0));
    portalLedParts.push({
      geometry: boxGeoAt(halfSpan * 2 - 0.6, 0.3, 0.38, 0, 11.5, 0).applyQuaternion(q).translate(sm.position.x, sm.position.y, sm.position.z),
      color: i % 2 === 0 ? 0x5ee6ff : 0xff62d4,
    });
    for (const part of ribParts) {
      part.applyQuaternion(q);
      part.translate(sm.position.x, sm.position.y, sm.position.z);
      portalSteelParts.push(part);
    }
  }

  // Elevated glass skybridges connecting left-side Infocity towers (never crosses highway!)
  for (const sbOffset of [880, 1120, 1380]) {
    const sm = track.getSample(boundary.startS + sbOffset);
    const q = buildRoadBasisQuat(sm);
    const baseBridge = boxGeoAt(36, 4.2, 7.6, -68, 22.5, 0);
    baseBridge.applyQuaternion(q);
    baseBridge.translate(sm.position.x, sm.position.y, sm.position.z);
    portalSteelParts.push(baseBridge);

    const strip = boxGeoAt(36.2, 0.65, 7.9, -68, 20.6, 0);
    strip.applyQuaternion(q);
    strip.translate(sm.position.x, sm.position.y, sm.position.z);
    portalLedParts.push({ geometry: strip, color: 0xffd9a3 });
  }

  const portalMesh = mergePartGeometries(
    portalSteelParts,
    new THREE.MeshStandardMaterial({ color: 0x1e273d, roughness: 0.42, metalness: 0.68 })
  );
  const portalLedMesh = mergeVertexColoredParts(
    portalLedParts,
    new THREE.MeshBasicMaterial({ vertexColors: true })
  );
  if (portalMesh) group.add(portalMesh);
  if (portalLedMesh) group.add(portalLedMesh);

  // Sleek smart-city LED streetlight bollards along both road shoulders (zero Dhauli block)
  const bollardCount = Math.max(20, Math.floor(48 * preset.propDensity));
  const bollardInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.075, 0.09, 0.82, 8),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    bollardCount
  );
  const bLed = new THREE.Color();
  for (let i = 0; i < bollardCount; i++) {
    const localS = 40 + (i / bollardCount) * (boundary.endS - boundary.startS - 80);
    const sm = track.getSample(boundary.startS + localS);
    const side = i % 2 === 0 ? -1 : 1;
    dummy.position.copy(sm.position).addScaledVector(sm.right, side * (sm.halfWidth + sm.shoulderWidth + 0.65));
    dummy.position.y += 0.96;
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bollardInst.setMatrixAt(i, dummy.matrix);
    bLed.setHex(i % 4 === 0 ? 0xffe2b8 : 0xffd08a);
    bollardInst.setColorAt(i, bLed);
  }
  bollardInst.instanceMatrix.needsUpdate = true;
  if (bollardInst.instanceColor) bollardInst.instanceColor.needsUpdate = true;
  group.add(bollardInst);

  return group;
}
