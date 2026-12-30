import * as THREE from 'three';
import type { QualityPreset } from '../../core/types';
import type { SplineSample, SplineTrack, ZoneBoundary } from '../splineTrack';
import { boxGeoAt, mergePartGeometries, mergeVertexColoredParts } from '../../utils/geometry';
import { createRng } from '../../utils/prng';
import { buildOffsetRibbon, buildRoadBasisQuat, buildSculptedBoatGeometry } from './common';

export function buildBerhampurSilkCityExtras(
  track: SplineTrack,
  boundary: ZoneBoundary
): THREE.Group {
  const group = new THREE.Group();

  // Stylised Silk City (Berhampur) ceremonial Kalinga torana gateway arch (offsetM = 980).
  // Not a survey of a specific shrine site — the real Maa Tara Tarini hill shrine is ~30 km away at Rushikulya.
  const archSample = track.getSample(boundary.startS + 980);
  const arch = new THREE.Group();
  arch.position.copy(archSample.position);
  arch.quaternion.copy(buildRoadBasisQuat(archSample));
  const halfSpan = archSample.halfWidth + archSample.shoulderWidth + 2.0;

  const stoneParts: { geometry: THREE.BufferGeometry; color: number }[] = [];
  const glowParts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    // Stepped sandstone pillars + crimson-gold Kalinga capital bands
    stoneParts.push({ geometry: boxGeoAt(2.8, 1.5, 3.0, side * halfSpan, 0.75, 0), color: 0x9b5a34 });
    stoneParts.push({ geometry: boxGeoAt(2.2, 8.6, 2.4, side * halfSpan, 5.8, 0), color: 0xe6cfa8 });
    stoneParts.push({ geometry: boxGeoAt(2.7, 0.9, 2.8, side * halfSpan, 10.2, 0), color: 0xb8382c });
    stoneParts.push({ geometry: boxGeoAt(1.8, 2.4, 2.0, side * halfSpan, 11.8, 0), color: 0xe6cfa8 });
    stoneParts.push({ geometry: new THREE.ConeGeometry(1.1, 2.1, 8).translate(side * halfSpan, 14.0, 0), color: 0xd99b26 });
    glowParts.push(boxGeoAt(0.22, 8.2, 2.52, side * (halfSpan - 1.02), 5.8, 0));
  }
  // Curved overhead torana beam + stepped temple crest + kalasha finial
  stoneParts.push({ geometry: boxGeoAt(halfSpan * 2 + 2.6, 1.6, 2.4, 0, 10.8, 0), color: 0xb8382c });
  stoneParts.push({ geometry: boxGeoAt(halfSpan * 1.65, 1.15, 2.1, 0, 12.15, 0), color: 0xe6cfa8 });
  stoneParts.push({ geometry: boxGeoAt(7.2, 1.4, 2.2, 0, 13.4, 0), color: 0xc97b2c });
  stoneParts.push({ geometry: new THREE.SphereGeometry(0.95, 10, 8).translate(0, 14.8, 0), color: 0xf4be4a });
  stoneParts.push({ geometry: new THREE.ConeGeometry(0.6, 1.9, 8).translate(0, 16.3, 0), color: 0xf4be4a });
  glowParts.push(boxGeoAt(halfSpan * 2 - 1.2, 0.24, 2.52, 0, 10.05, 0));
  glowParts.push(boxGeoAt(6.6, 0.28, 2.34, 0, 13.4, 0));

  const archBody = mergeVertexColoredParts(
    stoneParts,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.08 })
  );
  const archGlow = mergePartGeometries(glowParts, new THREE.MeshBasicMaterial({ color: 0xffc65c }));
  if (archBody) arch.add(archBody);
  if (archGlow) arch.add(archGlow);
  group.add(arch);

  // Lanjipalli flyover concrete abutment wing-walls (localS = 600..760 outside barriers)
  const wingParts: THREE.BufferGeometry[] = [];
  for (const offset of [610, 750]) {
    const sm = track.getSample(boundary.startS + offset);
    const q = buildRoadBasisQuat(sm);
    const wallX = sm.halfWidth + sm.shoulderWidth + 2.4;
    for (const side of [-1, 1]) {
      const wg = boxGeoAt(2.2, 3.8, 36, side * wallX, 1.1, 0);
      wg.applyQuaternion(q);
      wg.translate(sm.position.x, sm.position.y, sm.position.z);
      wingParts.push(wg);
    }
  }
  const wingMesh = mergePartGeometries(
    wingParts,
    new THREE.MeshStandardMaterial({ color: 0x7a7672, roughness: 0.9 })
  );
  if (wingMesh) group.add(wingMesh);

  return group;
}

export interface ChilikaAssets {
  waterTex: THREE.Texture;
  waterNormal: THREE.Texture;
  surfFoamTex: THREE.Texture;
}

export function buildChilikaLagoon(
  track: SplineTrack,
  boundary: ZoneBoundary,
  samples: readonly SplineSample[],
  assets: ChilikaAssets,
  preset: QualityPreset
): { group: THREE.Group; update(elapsedSec: number): void } {
  const group = new THREE.Group();

  const lagoon = new THREE.Mesh(
    buildOffsetRibbon(samples, 11.2, 480, -0.95, -1.1, 56),
    new THREE.MeshStandardMaterial({
      map: assets.waterTex,
      normalMap: assets.waterNormal,
      normalScale: new THREE.Vector2(0.32, 0.32),
      color: 0x2d6e80,
      roughness: 0.14,
      metalness: 0.52,
    })
  );
  const reedEdge = new THREE.Mesh(
    buildOffsetRibbon(samples, 10.6, 15.8, -0.78, -0.96, 18),
    new THREE.MeshBasicMaterial({
      map: assets.surfFoamTex,
      color: 0xa4d4c8,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    })
  );
  group.add(lagoon, reedEdge);

  // Authentic Barkul-style wooden boat jetty extending into lagoon (+d = 11.4 -> 36m at localS = 540)
  const jettySample = track.getSample(boundary.startS + 540);
  const jetty = new THREE.Group();
  jetty.position.copy(jettySample.position).addScaledVector(jettySample.right, 11.4);
  jetty.quaternion.copy(buildRoadBasisQuat(jettySample));
  const jettyParts: { geometry: THREE.BufferGeometry; color: number }[] = [
    { geometry: boxGeoAt(25, 0.55, 4.4, 12.5, -0.25, 0), color: 0x6b4b32 },
    { geometry: boxGeoAt(8.0, 0.58, 9.2, 24.5, -0.25, 0), color: 0x765338 },
  ];
  for (let i = 0; i < 6; i++) {
    const x = 3 + i * 4.4;
    for (const z of [-2.0, 2.0]) {
      jettyParts.push({ geometry: new THREE.CylinderGeometry(0.18, 0.2, 3.0, 6).translate(x, -1.0, z), color: 0x453122 });
      jettyParts.push({ geometry: boxGeoAt(0.14, 1.1, 0.14, x, 0.55, z), color: 0x826044 });
    }
  }
  const jettyMesh = mergeVertexColoredParts(
    jettyParts,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 })
  );
  if (jettyMesh) jetty.add(jettyMesh);
  group.add(jetty);

  // Authentic KALIJAI ISLAND with miniature white/ochre Kalinga pidha deul temple (localS = 1040, +d = 126m)
  const kaliSample = track.getSample(boundary.startS + 1040);
  const kalijai = new THREE.Group();
  kalijai.position.copy(kaliSample.position).addScaledVector(kaliSample.right, 126);
  kalijai.position.y -= 1.0;
  kalijai.quaternion.copy(buildRoadBasisQuat(kaliSample));
  const kParts: { geometry: THREE.BufferGeometry; color: number }[] = [
    { geometry: new THREE.CylinderGeometry(24, 38, 9.5, 20).translate(0, 2.2, 0), color: 0x35433b }, // rocky wooded island
    { geometry: boxGeoAt(11, 1.4, 8, -22, 0.2, 0), color: 0xcab99c }, // ghat landing steps facing road
    { geometry: boxGeoAt(16, 2.2, 16, 0, 7.6, 0), color: 0xdccbb0 }, // temple plinth
    // Sanctuary vimana (pidha deul stepped horizontal roof tiers)
    { geometry: boxGeoAt(8.5, 7.5, 8.5, 2.8, 12.2, 0), color: 0xf4ede2 },
    { geometry: boxGeoAt(10.2, 1.3, 10.2, 2.8, 16.4, 0), color: 0xdf9f64 },
    { geometry: boxGeoAt(8.0, 1.3, 8.0, 2.8, 18.0, 0), color: 0xf4ede2 },
    { geometry: boxGeoAt(6.0, 1.3, 6.0, 2.8, 19.6, 0), color: 0xdf9f64 },
    { geometry: boxGeoAt(4.0, 1.2, 4.0, 2.8, 21.1, 0), color: 0xf4ede2 },
    { geometry: new THREE.SphereGeometry(1.4, 10, 8).scale(1, 0.55, 1).translate(2.8, 22.4, 0), color: 0xf0be4a }, // amalaka
    { geometry: new THREE.ConeGeometry(0.6, 2.0, 8).translate(2.8, 24.0, 0), color: 0xf0be4a }, // kalasha
    // Open jagamohana porch facing highway (-X)
    { geometry: boxGeoAt(6.5, 5.2, 7.2, -4.6, 11.2, 0), color: 0xeae0cf },
    { geometry: boxGeoAt(7.6, 1.2, 8.2, -4.6, 14.3, 0), color: 0xc97b42 },
    // Saffron temple flag atop spire
    { geometry: boxGeoAt(0.18, 5.2, 0.18, 2.8, 26.2, 0), color: 0xe8d0a0 },
    { geometry: boxGeoAt(0.12, 1.4, 3.0, 2.8, 28.0, 1.5), color: 0xff6224 },
  ];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    kParts.push({
      geometry: new THREE.SphereGeometry(3.8, 7, 5).scale(1.15, 0.78, 1.1).translate(Math.cos(a) * 20, 6.2, Math.sin(a) * 20),
      color: i % 2 === 0 ? 0x244234 : 0x2d4e3b,
    });
  }
  const kalijaiMesh = mergeVertexColoredParts(
    kParts,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.76 })
  );
  const shrineGlow = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 3.2, 2.8),
    new THREE.MeshBasicMaterial({ color: 0xffcc6b })
  );
  shrineGlow.position.set(-7.9, 10.6, 0);
  if (kalijaiMesh) kalijai.add(shrineGlow, kalijaiMesh);
  group.add(kalijai);

  // Sculpted wooden nauka fishing boats w/ arched canopies + slim mast & triangular sails (>= 44m offshore!)
  const rng = createRng(6200);
  const boatCount = Math.max(10, Math.floor(16 * preset.propDensity));
  const { hull, canopy } = buildSculptedBoatGeometry();
  const boatHulls = new THREE.InstancedMesh(
    hull,
    new THREE.MeshStandardMaterial({ color: 0x5c3c28, roughness: 0.84 }),
    boatCount
  );
  const boatCanopies = new THREE.InstancedMesh(
    canopy,
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 }),
    boatCount
  );
  const sailShape = new THREE.Shape();
  sailShape.moveTo(0, 0.8);
  sailShape.lineTo(0, 5.2);
  sailShape.lineTo(2.4, 1.1);
  sailShape.closePath();
  const sailGeo = new THREE.ShapeGeometry(sailShape);
  const boatSails = new THREE.InstancedMesh(
    sailGeo,
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, side: THREE.DoubleSide }),
    boatCount
  );
  const boatWakes = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(3.2, 11),
    new THREE.MeshBasicMaterial({ color: 0xe6f6ff, transparent: true, opacity: 0.22, depthWrite: false }),
    boatCount
  );
  const boatColors = [0x2a7ec9, 0xd45a3b, 0x2c9c78, 0xe8b546];
  const sailColors = [0xf6efe0, 0xf2cfa2, 0xe8d9be];
  const bColor = new THREE.Color();
  const dummy = new THREE.Object3D();
  for (let i = 0; i < boatCount; i++) {
    const s = rng.range(boundary.startS + 80, boundary.endS - 80);
    const sample = track.getSample(s);
    const dist = rng.range(46, 138);
    const yaw = rng.range(0, Math.PI * 2);
    dummy.position.copy(sample.position).addScaledVector(sample.right, dist);
    dummy.position.y = sample.position.y - 0.85;
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    boatHulls.setMatrixAt(i, dummy.matrix);
    boatCanopies.setMatrixAt(i, dummy.matrix);
    boatSails.setMatrixAt(i, dummy.matrix);
    boatCanopies.setColorAt(i, bColor.setHex(rng.pick(boatColors)));
    boatSails.setColorAt(i, bColor.setHex(rng.pick(sailColors)));

    dummy.position.y = sample.position.y - 0.9;
    dummy.rotation.set(-Math.PI / 2, 0, yaw);
    dummy.updateMatrix();
    boatWakes.setMatrixAt(i, dummy.matrix);
  }
  boatHulls.instanceMatrix.needsUpdate = true;
  boatCanopies.instanceMatrix.needsUpdate = true;
  boatSails.instanceMatrix.needsUpdate = true;
  boatWakes.instanceMatrix.needsUpdate = true;
  if (boatCanopies.instanceColor) boatCanopies.instanceColor.needsUpdate = true;
  if (boatSails.instanceColor) boatSails.instanceColor.needsUpdate = true;
  group.add(boatHulls, boatCanopies, boatSails, boatWakes);

  // Pink wading flamingo flock along shallow reed beds (+d = 14..24m)
  const flamParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 16; i++) {
    const fs = track.getSample(boundary.startS + 320 + i * 78);
    const fx = fs.position.x + fs.right.x * (14.5 + (i % 4) * 2.4);
    const fz = fs.position.z + fs.right.z * (14.5 + (i % 4) * 2.4);
    const fy = fs.position.y - 0.82;
    const body = new THREE.SphereGeometry(0.45, 6, 5).scale(0.8, 0.7, 1.3).translate(fx, fy + 0.95, fz);
    const neck = boxGeoAt(0.14, 0.9, 0.14, fx, fy + 1.45, fz);
    flamParts.push(body, neck);
  }
  const flamMesh = mergePartGeometries(
    flamParts,
    new THREE.MeshBasicMaterial({ color: 0xffa8c4 })
  );
  if (flamMesh) group.add(flamMesh);

  // Angled V-wing gliding migratory birds overhead
  const birdCount = 24;
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0.35);
  wingShape.lineTo(1.25, -0.35);
  wingShape.lineTo(0.35, -0.15);
  wingShape.lineTo(0, -0.25);
  wingShape.lineTo(-0.35, -0.15);
  wingShape.lineTo(-1.25, -0.35);
  wingShape.closePath();
  const wingGeo = new THREE.ShapeGeometry(wingShape);
  wingGeo.rotateX(-Math.PI / 2);
  const birdInst = new THREE.InstancedMesh(
    wingGeo,
    new THREE.MeshBasicMaterial({ color: 0xffeef4, side: THREE.DoubleSide }),
    birdCount
  );
  const birdSeeds = Array.from({ length: birdCount }, (_, idx) => {
    const s = boundary.startS + 260 + Math.floor(idx / 6) * 320 + (idx % 6) * 18;
    const sample = track.getSample(s);
    return {
      baseX: sample.position.x,
      baseY: sample.position.y,
      baseZ: sample.position.z,
      rightX: sample.right.x,
      rightZ: sample.right.z,
      d: 24 + (idx % 6) * 8 + (idx % 2 === 0 ? -1 : 1) * 4,
      y: 22 + (idx % 3) * 4,
      phase: rng.range(0, Math.PI * 2),
    };
  });
  group.add(birdInst);

  return {
    group,
    update(elapsedSec) {
      assets.waterTex.offset.y = elapsedSec * 0.025;
      assets.waterNormal.offset.y = elapsedSec * 0.032;
      for (let i = 0; i < birdCount; i++) {
        const b = birdSeeds[i];
        const lateral = b.d + Math.sin(elapsedSec * 0.42 + b.phase) * 12;
        dummy.position.set(
          b.baseX + b.rightX * lateral,
          b.baseY + b.y + Math.sin(elapsedSec * 1.4 + b.phase) * 1.8,
          b.baseZ + b.rightZ * lateral
        );
        dummy.rotation.set(Math.sin(elapsedSec * 5.2 + b.phase) * 0.18, 0, Math.sin(elapsedSec * 5.2 + b.phase) * 0.28);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        birdInst.setMatrixAt(i, dummy.matrix);
      }
      birdInst.instanceMatrix.needsUpdate = true;
    },
  };
}

export function buildKonarkHeritageExtras(
  track: SplineTrack,
  boundary: ZoneBoundary,
  stoneMat: THREE.MeshStandardMaterial,
  goldGlowMat: THREE.MeshBasicMaterial,
  preset: QualityPreset
): THREE.Group {
  const group = new THREE.Group();

  // Monumental distant KONARK SUN TEMPLE JAGAMOHANA (~30m real stepped pidha deul pyramid!) inland LEFT (-d = 72m)
  const templeSample = track.getSample(boundary.startS + 1240);
  const temple = new THREE.Group();
  temple.position.copy(templeSample.position).addScaledVector(templeSample.right, -72);
  temple.position.y -= 1.2;
  temple.quaternion.copy(buildRoadBasisQuat(templeSample));

  const stoneParts: THREE.BufferGeometry[] = [];
  const glowParts: THREE.BufferGeometry[] = [];
  // Raised carved chariot plinth + front mandapa stair approach facing road (+X)
  stoneParts.push(boxGeoAt(36, 4.4, 38, 0, 2.2, 0));
  stoneParts.push(boxGeoAt(12, 2.4, 14, 21, 1.2, 0));
  // Giant sculpted chariot wheel discs inlaid on plinth flanks
  for (const wz of [-14, 0, 14]) {
    const w = new THREE.TorusGeometry(2.2, 0.34, 6, 16);
    w.rotateY(Math.PI / 2);
    w.translate(18.2, 2.2, wz);
    stoneParts.push(w);
    const wg = new THREE.TorusGeometry(1.75, 0.1, 6, 16);
    wg.rotateY(Math.PI / 2);
    wg.translate(18.5, 2.2, wz);
    glowParts.push(wg);
  }
  // Sanctuary cube walls (bada)
  stoneParts.push(boxGeoAt(26, 11.2, 26, 0, 10.0, 0));
  // Authentic 3-tier stepped pidha deul pyramidal roof (potela tiers narrowing upward)
  const tierDefs = [
    { y: 16.4, w: 28.5, h: 1.7 },
    { y: 18.2, w: 25.0, h: 1.5 },
    { y: 19.9, w: 21.8, h: 1.4 },
    { y: 21.8, w: 18.8, h: 1.6 },
    { y: 23.5, w: 15.8, h: 1.4 },
    { y: 25.2, w: 12.8, h: 1.3 },
    { y: 27.0, w: 9.8, h: 1.4 },
    { y: 28.6, w: 7.2, h: 1.2 },
  ];
  for (let i = 0; i < tierDefs.length; i++) {
    const td = tierDefs[i];
    stoneParts.push(boxGeoAt(td.w, td.h, td.w, 0, td.y, 0));
    if (i === 0 || i === 3 || i === 6) {
      glowParts.push(boxGeoAt(td.w + 0.35, 0.24, td.w + 0.35, 0, td.y - td.h * 0.45, 0));
    }
  }
  // Beki neck + fluted amalaka + kalasha crown (~33m total height!)
  stoneParts.push(new THREE.CylinderGeometry(2.6, 3.0, 2.4, 14).translate(0, 30.2, 0));
  stoneParts.push(new THREE.SphereGeometry(3.4, 14, 8).scale(1, 0.46, 1).translate(0, 32.0, 0));
  stoneParts.push(new THREE.ConeGeometry(1.1, 2.6, 10).translate(0, 34.4, 0));
  // Front doorway floodlit niche
  glowParts.push(boxGeoAt(0.4, 5.4, 4.4, 13.1, 7.6, 0));

  const templeMesh = mergePartGeometries(stoneParts, stoneMat, { keepUvs: true });
  const templeGlow = mergePartGeometries(glowParts, goldGlowMat);
  if (templeMesh) temple.add(templeMesh);
  if (templeGlow) temple.add(templeGlow);
  group.add(temple);

  // Warm Chandrabhaga coastal lantern bollards along starry casuarina corridor
  const lampCount = Math.max(16, Math.floor(38 * preset.propDensity));
  const dummy = new THREE.Object3D();
  const poles = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.08, 0.11, 2.4, 6),
    new THREE.MeshStandardMaterial({ color: 0x3b3026, roughness: 0.78 }),
    lampCount
  );
  const bulbs = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.24, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xffc668 }),
    lampCount
  );
  for (let i = 0; i < lampCount; i++) {
    const s = boundary.startS + 45 + (i / lampCount) * (boundary.endS - boundary.startS - 90);
    const sm = track.getSample(s);
    const side = i % 2 === 0 ? -1 : 1;
    dummy.position.copy(sm.position).addScaledVector(sm.right, side * (sm.halfWidth + sm.shoulderWidth + 1.0));
    dummy.position.y += 1.0;
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);
    dummy.position.y += 1.3;
    dummy.updateMatrix();
    bulbs.setMatrixAt(i, dummy.matrix);
  }
  poles.instanceMatrix.needsUpdate = true;
  bulbs.instanceMatrix.needsUpdate = true;
  group.add(poles, bulbs);

  return group;
}
