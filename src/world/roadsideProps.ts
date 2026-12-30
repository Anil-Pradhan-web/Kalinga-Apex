import * as THREE from 'three';
import type { QualityPreset, ZoneId } from '../core/types';
import type { SplineSample, SplineTrack } from './splineTrack';
import type { RoadTextureBundle } from './textures';
import {
  createSignboardAtlasTexture,
  createTrafficSignAtlasTexture,
  SIGNBOARD_TILES,
} from './textures';
import {
  boxGeoAt,
  mergeVertexColoredParts,
  type ColoredGeometryPart,
} from '../utils/geometry';
import { createRng } from '../utils/prng';
import { disposeObjectTree } from '../utils/dispose';

export interface RoadsidePropsHandle {
  group: THREE.Group;
  update(playerS: number): void;
  setAnisotropy(anisotropy: number): void;
  dispose(): void;
}

interface ZonePropSection {
  group: THREE.Group;
  midS: number;
  halfLen: number;
}

interface AtlasTile {
  col: number;
  row: number;
  cols: number;
  rows: number;
}

/** Accumulates textured quads into one merged geometry (1 draw call per atlas). */
class QuadAccumulator {
  private positions: number[] = [];
  private uvs: number[] = [];
  private indices: number[] = [];

  addQuad(
    p0: THREE.Vector3,
    p1: THREE.Vector3,
    p2: THREE.Vector3,
    p3: THREE.Vector3,
    tile: AtlasTile
  ): void {
    const base = this.positions.length / 3;
    const u0 = tile.col / tile.cols;
    const u1 = (tile.col + 1) / tile.cols;
    const vTop = 1 - tile.row / tile.rows;
    const vBottom = 1 - (tile.row + 1) / tile.rows;
    this.positions.push(
      p0.x, p0.y, p0.z,
      p1.x, p1.y, p1.z,
      p2.x, p2.y, p2.z,
      p3.x, p3.y, p3.z
    );
    this.uvs.push(u0, vBottom, u1, vBottom, u1, vTop, u0, vTop);
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  build(material: THREE.Material): THREE.Mesh | null {
    if (this.indices.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geo.setIndex(this.indices);
    return new THREE.Mesh(geo, material);
  }
}

const _q0 = new THREE.Vector3();
const _q1 = new THREE.Vector3();
const _q2 = new THREE.Vector3();
const _q3 = new THREE.Vector3();

/** Billboard mounted on a local-X-facing facade (building signboards). */
function addFacadeBoard(
  acc: QuadAccumulator,
  localMatrix: THREE.Matrix4,
  side: number,
  xFace: number,
  yCenter: number,
  zCenter: number,
  width: number,
  height: number,
  tile: AtlasTile
): void {
  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const x = xFace - side * 0.06;
  const zLeft = side < 0 ? zCenter + halfW : zCenter - halfW;
  const zRight = side < 0 ? zCenter - halfW : zCenter + halfW;
  _q0.set(x, yCenter - halfH, zLeft).applyMatrix4(localMatrix);
  _q1.set(x, yCenter - halfH, zRight).applyMatrix4(localMatrix);
  _q2.set(x, yCenter + halfH, zRight).applyMatrix4(localMatrix);
  _q3.set(x, yCenter + halfH, zLeft).applyMatrix4(localMatrix);
  acc.addQuad(_q0, _q1, _q2, _q3, tile);
}

/** Roadside sign facing oncoming traffic (+Z of the road basis). */
function addFacingSign(
  acc: QuadAccumulator,
  sample: SplineSample,
  lateral: number,
  yCenter: number,
  width: number,
  height: number,
  tile: AtlasTile,
  basisMat: THREE.Matrix4
): void {
  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const pos = _q0.copy(sample.position).addScaledVector(sample.right, lateral);
  pos.y = sample.position.y + yCenter;
  const base = pos.clone();
  // Build local corners in basis (right, up, -tangent), then translate.
  _q0.set(-halfW, -halfH, 0).applyMatrix4(basisMat).add(base);
  _q1.set(halfW, -halfH, 0).applyMatrix4(basisMat).add(base);
  _q2.set(halfW, halfH, 0).applyMatrix4(basisMat).add(base);
  _q3.set(-halfW, halfH, 0).applyMatrix4(basisMat).add(base);
  acc.addQuad(_q0, _q1, _q2, _q3, tile);
}

function makeRoadMatrix(sample: SplineSample): THREE.Matrix4 {
  const basis = new THREE.Matrix4().makeBasis(
    sample.right,
    sample.up,
    sample.tangent.clone().negate()
  );
  return basis.setPosition(sample.position);
}

function makeRoadBasisOnly(sample: SplineSample): THREE.Matrix4 {
  return new THREE.Matrix4().makeBasis(sample.right, sample.up, sample.tangent.clone().negate());
}

function transformGeo(geo: THREE.BufferGeometry, matrix: THREE.Matrix4): THREE.BufferGeometry {
  geo.applyMatrix4(matrix);
  return geo;
}

function createPalmGeometry(): THREE.BufferGeometry {
  const parts: ColoredGeometryPart[] = [];
  // Segmented coconut palm trunk with gentle lean
  const segCount = 4;
  const segH = 1.68;
  for (let i = 0; i < segCount; i++) {
    const rTop = 0.155 - i * 0.015;
    const rBottom = 0.205 - i * 0.016;
    const seg = new THREE.CylinderGeometry(rTop, rBottom, segH, 6);
    seg.applyMatrix4(new THREE.Matrix4().makeRotationZ(-(0.025 + i * 0.035)));
    seg.translate(i * i * 0.05, segH * 0.5 + i * segH * 0.94, 0);
    parts.push({ geometry: seg, color: i % 2 === 0 ? 0x6f5b45 : 0x7b6650 });
  }
  const crownX = 0.55;
  const crownY = segH * 0.94 * segCount + 0.15;
  const hub = new THREE.SphereGeometry(0.36, 7, 5);
  hub.translate(crownX, crownY, 0);
  parts.push({ geometry: hub, color: 0x52603a });

  const frondColors = [0x2f6b3a, 0x3a7a42, 0x285a33, 0x427f45];
  const frondCount = 8;
  for (let k = 0; k < frondCount; k++) {
    const frond = new THREE.ConeGeometry(0.52, 2.95, 4);
    frond.applyMatrix4(new THREE.Matrix4().makeRotationZ(-Math.PI / 2 - 0.32 - (k % 2) * 0.1));
    frond.translate(1.42, -0.5, 0);
    frond.applyMatrix4(new THREE.Matrix4().makeRotationY((k / frondCount) * Math.PI * 2 + 0.2));
    frond.translate(crownX, crownY, 0);
    parts.push({ geometry: frond, color: frondColors[k % frondColors.length] });
  }

  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.0 });
  const merged = mergeVertexColoredParts(parts, mat);
  mat.dispose();
  if (!merged) {
    throw new Error('Failed to build coconut palm geometry.');
  }
  return merged.geometry;
}

const WALL_COLORS = [0xe6ddc8, 0xd9c7a3, 0xc9d4d8, 0xe8d0b8, 0xd7bfa8, 0xcfc7b8, 0xb8c4c9, 0xe4d9a8];
const AWNING_COLORS = [0xb8432f, 0x2f6b4f, 0x2c5d8f, 0xc99a2e, 0x8a4a2c, 0x7a3d6b];
const VILLAGE_WALLS = [0xd8c7a4, 0xcdbba0, 0xc4d0c4, 0xdcc9b0, 0xc9b28f];
const ROOF_TERRACOTTA = [0xa84a2c, 0x9c5a3a, 0xb05532, 0x8f4a33];
const FIELD_COLORS = [0x4f7a3c, 0x628a40, 0x7a6a44, 0x7a5c3f, 0x8a8a4a, 0x567a42];

const SIGN_TILE_COLS = 4;
const SIGN_TILE_ROWS = 4;
const TRAFFIC_TILE_COLS = 4;
const TRAFFIC_TILE_ROWS = 2;

function signTile(index: number): AtlasTile {
  return { col: index % SIGN_TILE_COLS, row: Math.floor(index / SIGN_TILE_COLS), cols: SIGN_TILE_COLS, rows: SIGN_TILE_ROWS };
}

function trafficTile(index: number): AtlasTile {
  return { col: index % TRAFFIC_TILE_COLS, row: Math.floor(index / TRAFFIC_TILE_COLS), cols: TRAFFIC_TILE_COLS, rows: TRAFFIC_TILE_ROWS };
}

export function buildRoadsideProps(
  track: SplineTrack,
  textures: RoadTextureBundle,
  preset: QualityPreset,
  anisotropy: number
): RoadsidePropsHandle {
  const root = new THREE.Group();
  const sections: ZonePropSection[] = [];

  const signAtlas = createSignboardAtlasTexture(anisotropy);
  const trafficAtlas = createTrafficSignAtlasTexture(anisotropy);
  const signboardMat = new THREE.MeshBasicMaterial({
    map: signAtlas,
    side: THREE.DoubleSide,
    toneMapped: true,
  });
  const trafficSignMat = new THREE.MeshBasicMaterial({
    map: trafficAtlas,
    side: THREE.DoubleSide,
    toneMapped: true,
  });

  const palmGeometry = createPalmGeometry();
  const palmWind = { value: 0 };
  const palmMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.0,
  });
  // Cheap vertex-shader breeze for coastal coconut palms (zero extra draw calls).
  palmMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = palmWind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float windPhase = instanceMatrix[3].x * 0.19 + instanceMatrix[3].z * 0.15;
          float windBend = smoothstep(2.2, 6.8, position.y);
          transformed.x += (sin(uWindTime * 1.25 + windPhase) * 0.16 + sin(uWindTime * 2.7 + windPhase * 1.7) * 0.05) * windBend;
          transformed.z += cos(uWindTime * 1.05 + windPhase * 1.3) * 0.11 * windBend;
        #endif
        `
      );
  };
  palmMaterial.customProgramCacheKey = () => 'kalinga-palm-wind-v1';
  const poleMaterial = new THREE.MeshStandardMaterial({ color: 0x8b8d8c, roughness: 0.9, metalness: 0.05 });
  const armMaterial = new THREE.MeshStandardMaterial({ color: 0x62666a, roughness: 0.7, metalness: 0.35 });
  const wireMaterial = new THREE.LineBasicMaterial({ color: 0x171a1e, transparent: true, opacity: 0.78 });
  const signPostMat = new THREE.MeshStandardMaterial({ color: 0x7a8088, roughness: 0.6, metalness: 0.55 });
  const footpathMat = new THREE.MeshStandardMaterial({
    map: textures.concreteMap,
    color: 0xc8c6c0,
    roughness: 0.92,
    metalness: 0.02,
  });
  const buildingMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.03,
  });
  const fieldMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.96,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  const dummy = new THREE.Object3D();
  const allSamples = track.getAllSamples();

  const groundDropAt = (sample: SplineSample, dAbs: number): number => {
    const inner = sample.halfWidth + sample.shoulderWidth + 0.3;
    const t = Math.max(0, Math.min(1, (dAbs - inner) / (360 - inner)));
    return -0.34 - t * 1.86;
  };

  const isUrbanZone = (zoneId: ZoneId): boolean => zoneId === 'berhampur' || zoneId === 'bhubaneswar';
  const isCoastalZone = (zoneId: ZoneId): boolean => zoneId === 'gopalpur' || zoneId === 'chilika' || zoneId === 'puriKonark';

  for (const boundary of track.zoneBoundaries) {
    const zoneId = boundary.zone.id;
    if (zoneId === 'hirakud') continue;
    const group = new THREE.Group();
    const rng = createRng(6100 + boundary.zone.order * 97);
    const zoneLen = boundary.endS - boundary.startS;
    const density = 0.45 + preset.propDensity * 0.65; // 0.74 low .. 1.1 high
    const urban = isUrbanZone(zoneId);
    const coastal = isCoastalZone(zoneId);
    const zoneSamples = allSamples.filter((s) => s.s >= boundary.startS && s.s <= boundary.endS);

    // ---- Footpaths on urban stretches (concrete paved walkway outside the shoulder) ----
    if (urban && zoneSamples.length > 2) {
      for (const side of [-1, 1]) {
        const inner = (sm: SplineSample) => side * (sm.halfWidth + 0.95);
        const outer = (sm: SplineSample) => side * (sm.halfWidth + sm.shoulderWidth - 0.12);
        const n = zoneSamples.length;
        const positions = new Float32Array(n * 2 * 3);
        const normals = new Float32Array(n * 2 * 3);
        const uvs = new Float32Array(n * 2 * 2);
        const indices: number[] = [];
        for (let i = 0; i < n; i++) {
          const sm = zoneSamples[i];
          const dA = inner(sm);
          const dB = outer(sm);
          const yA = 0.05;
          const yB = 0.13;
          const vi = i * 6;
          positions[vi] = sm.position.x + sm.right.x * dA + sm.up.x * yA;
          positions[vi + 1] = sm.position.y + sm.right.y * dA + sm.up.y * yA;
          positions[vi + 2] = sm.position.z + sm.right.z * dA + sm.up.z * yA;
          positions[vi + 3] = sm.position.x + sm.right.x * dB + sm.up.x * yB;
          positions[vi + 4] = sm.position.y + sm.right.y * dB + sm.up.y * yB;
          positions[vi + 5] = sm.position.z + sm.right.z * dB + sm.up.z * yB;
          normals[vi] = sm.up.x;
          normals[vi + 1] = sm.up.y;
          normals[vi + 2] = sm.up.z;
          normals[vi + 3] = sm.up.x;
          normals[vi + 4] = sm.up.y;
          normals[vi + 5] = sm.up.z;
          const ui = i * 4;
          uvs[ui] = 0;
          uvs[ui + 1] = sm.s / 5.5;
          uvs[ui + 2] = 1;
          uvs[ui + 3] = sm.s / 5.5;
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
        const mesh = new THREE.Mesh(geo, footpathMat);
        mesh.receiveShadow = true;
        group.add(mesh);
      }
    }

    // ---- Concrete electric poles + cross-arms + sagging overhead wires ----
    {
      const poleDefs: { pos: THREE.Vector3; quat: THREE.Quaternion; right: THREE.Vector3; topY: number }[] = [];
      const primarySide = -1;
      const urbanSides: number[] = urban ? [-1, 1] : [-1];
      for (const side of urbanSides) {
        const spacing = side === primarySide ? 48 : 52;
        for (let localS = 26 + (side === 1 ? 22 : 0); localS < zoneLen - 24; localS += spacing) {
          const sm = track.getSample(boundary.startS + localS);
          const dist = sm.halfWidth + sm.shoulderWidth + 1.25;
          const pos = new THREE.Vector3()
            .copy(sm.position)
            .addScaledVector(sm.right, side * dist);
          const quat = new THREE.Quaternion().setFromRotationMatrix(makeRoadBasisOnly(sm));
          poleDefs.push({
            pos,
            quat,
            right: sm.right.clone(),
            topY: sm.position.y + 6.72,
          });
        }
        // Wire spans along this side only
        const sidePoles = poleDefs.slice(-Math.ceil((zoneLen - 50) / spacing));
        const wirePos: number[] = [];
        for (let i = 0; i < sidePoles.length - 1; i++) {
          const a = sidePoles[i];
          const b = sidePoles[i + 1];
          const span = a.pos.distanceTo(b.pos);
          if (span > 90) continue;
          const sag = 0.45 + span * 0.006;
          for (const offset of [-0.78, 0, 0.78]) {
            const A = new THREE.Vector3(
              a.pos.x + a.right.x * offset,
              a.topY,
              a.pos.z + a.right.z * offset
            );
            const B = new THREE.Vector3(
              b.pos.x + b.right.x * offset,
              b.topY,
              b.pos.z + b.right.z * offset
            );
            const segs = 5;
            let prev = A.clone();
            for (let k = 1; k <= segs; k++) {
              const t = k / segs;
              const p = new THREE.Vector3().lerpVectors(A, B, t);
              p.y -= sag * 4 * t * (1 - t);
              wirePos.push(prev.x, prev.y, prev.z, p.x, p.y, p.z);
              prev = p;
            }
          }
        }
        if (wirePos.length > 0) {
          const wg = new THREE.BufferGeometry();
          wg.setAttribute('position', new THREE.Float32BufferAttribute(wirePos, 3));
          group.add(new THREE.LineSegments(wg, wireMaterial));
        }
      }

      if (poleDefs.length > 0) {
        const poleInst = new THREE.InstancedMesh(
          new THREE.CylinderGeometry(0.1, 0.17, 7.8, 6),
          poleMaterial,
          poleDefs.length
        );
        const armInst = new THREE.InstancedMesh(
          new THREE.BoxGeometry(1.95, 0.1, 0.1),
          armMaterial,
          poleDefs.length
        );
        for (let i = 0; i < poleDefs.length; i++) {
          const def = poleDefs[i];
          dummy.position.copy(def.pos);
          dummy.position.y += 3.2;
          dummy.quaternion.copy(def.quat);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          poleInst.setMatrixAt(i, dummy.matrix);
          dummy.position.copy(def.pos);
          dummy.position.y += 6.78;
          dummy.updateMatrix();
          armInst.setMatrixAt(i, dummy.matrix);
        }
        poleInst.instanceMatrix.needsUpdate = true;
        armInst.instanceMatrix.needsUpdate = true;
        group.add(poleInst, armInst);
      }
    }

    // ---- Indian highway traffic signs & destination boards ----
    {
      const signAcc = new QuadAccumulator();
      const postPositions: THREE.Vector3[] = [];
      const signCount = Math.max(4, Math.floor(zoneLen / (urban ? 230 : 290)));
      const roster: number[] =
        zoneId === 'berhampur'
          ? [7, 0, 3, 6, 4, 7, 0, 2]
          : zoneId === 'bhubaneswar'
            ? [7, 1, 2, 4, 0, 3, 7, 1]
            : zoneId === 'gopalpur'
              ? [6, 1, 5, 2, 1, 4]
              : zoneId === 'chilika'
                ? [7, 1, 5, 2, 3, 1]
                : [1, 4, 5, 2, 1];
      for (let i = 0; i < signCount; i++) {
        const localS = 90 + (i / Math.max(1, signCount - 1)) * (zoneLen - 180);
        const sm = track.getSample(boundary.startS + localS);
        let side = coastal ? -1 : i % 2 === 0 ? -1 : 1;
        if (zoneId === 'bhubaneswar' && side === 1 && localS >= 450 && localS <= 1550) side = -1;
        if (sm.isFlyover) continue;
        const signIndex = roster[i % roster.length];
        // Skip Gopalpur destination board inland zones
        const tileIdx = signIndex === 6 && zoneId !== 'berhampur' && zoneId !== 'gopalpur' ? 1 : signIndex;
        const isBoard = tileIdx === 6;
        const width = isBoard ? 1.35 : 0.82;
        const height = isBoard ? 0.95 : 0.82;
        const lateral = side * (sm.halfWidth + sm.shoulderWidth + 0.95);
        const basis = makeRoadBasisOnly(sm);
        addFacingSign(signAcc, sm, lateral, 2.32, width, height, trafficTile(tileIdx), basis);

        const postPos = new THREE.Vector3().copy(sm.position).addScaledVector(sm.right, lateral);
        postPos.y += 1.05;
        postPositions.push(postPos);
      }
      const signMesh = signAcc.build(trafficSignMat);
      if (signMesh) group.add(signMesh);
      if (postPositions.length > 0) {
        const postInst = new THREE.InstancedMesh(
          new THREE.CylinderGeometry(0.045, 0.055, 2.6, 6),
          signPostMat,
          postPositions.length
        );
        for (let i = 0; i < postPositions.length; i++) {
          dummy.position.copy(postPositions[i]);
          dummy.rotation.set(0, 0, 0);
          dummy.quaternion.identity();
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          postInst.setMatrixAt(i, dummy.matrix);
        }
        postInst.instanceMatrix.needsUpdate = true;
        group.add(postInst);
      }
    }

    // ---- Urban shop / commercial-residential rows with signboards ----
    if (urban) {
      const buildingParts: ColoredGeometryPart[] = [];
      const boardAcc = new QuadAccumulator();
      const sides: number[] = [-1, 1];
      const wallTmp = new THREE.Color();

      for (const side of sides) {
        let localS = 34;
        while (localS < zoneLen - 40) {
          const frontage = rng.range(6.8, 11.2);
          const depth = rng.range(5.8, 8.8);
          const gap = rng.range(2.0, 5.5);
          const centerS = localS + frontage * 0.5;

          const blockedDhauli =
            zoneId === 'bhubaneswar' && side === 1 && centerS >= 470 && centerS <= 1560;
          const skipForDensity = rng.next() > density * 0.86;
          if (blockedDhauli || skipForDensity) {
            localS += frontage + gap + rng.range(2, 8);
            continue;
          }

          const sm = track.getSample(boundary.startS + centerS);
          const mat = makeRoadMatrix(sm);
          const faceDist = sm.halfWidth + sm.shoulderWidth + rng.range(2.7, 5.6);
          const centerX = side * (faceDist + depth * 0.5);
          const groundY = -0.55 - ((faceDist + depth * 0.5 - (sm.halfWidth + sm.shoulderWidth)) * 0.025);
          const floors = zoneId === 'bhubaneswar' ? rng.int(2, 4) : rng.int(2, 3);
          const floorH = 2.85;
          const height = floors * floorH + 0.55;
          const wallColor = rng.pick(WALL_COLORS);
          const awningColor = rng.pick(AWNING_COLORS);

          // Main plastered wall block
          buildingParts.push({
            geometry: transformGeo(
              boxGeoAt(depth, height, frontage, centerX, groundY + height * 0.5, 0),
              mat
            ),
            color: wallColor,
          });
          // Plinth band
          buildingParts.push({
            geometry: transformGeo(
              boxGeoAt(depth + 0.35, 0.75, frontage + 0.35, centerX, groundY + 0.25, 0),
              mat
            ),
            color: 0x9a978f,
          });
          // Roof parapet
          buildingParts.push({
            geometry: transformGeo(
              boxGeoAt(depth + 0.3, 0.42, frontage + 0.3, centerX, groundY + height + 0.18, 0),
              mat
            ),
            color: wallTmp.setHex(wallColor).offsetHSL(0, -0.05, -0.12).getHex(),
          });

          // Ground floor shop shutter + shop frame
          const shutterLit = rng.next() > 0.45;
          buildingParts.push({
            geometry: transformGeo(
              boxGeoAt(0.12, 2.28, frontage * 0.78, side * (faceDist - 0.04), groundY + 1.35, 0),
              mat
            ),
            color: shutterLit ? 0x5c4a2d : 0x272d33,
          });
          for (const sz of [-1, 1]) {
            buildingParts.push({
              geometry: transformGeo(
                boxGeoAt(0.2, 2.55, 0.28, side * (faceDist - 0.06), groundY + 1.5, sz * frontage * 0.42),
                mat
              ),
              color: 0xb9b2a5,
            });
          }

          // Awning + front valance
          buildingParts.push({
            geometry: transformGeo(
              boxGeoAt(1.25, 0.12, frontage * 0.86, side * (faceDist - 0.6), groundY + 2.75, 0),
              mat
            ),
            color: awningColor,
          });
          buildingParts.push({
            geometry: transformGeo(
              boxGeoAt(0.08, 0.3, frontage * 0.86, side * (faceDist - 1.2), groundY + 2.58, 0),
              mat
            ),
            color: wallTmp.setHex(awningColor).offsetHSL(0, 0, -0.06).getHex(),
          });

          // Upper floor windows, sills & balconies
          const windowCols = Math.max(2, Math.floor(frontage / 2.7));
          for (let f = 1; f < floors; f++) {
            const floorBase = groundY + 3.0 + (f - 1) * floorH;
            const lit = rng.next() > 0.62;
            for (let wi = 0; wi < windowCols; wi++) {
              const wz = -frontage * 0.36 + (wi / Math.max(1, windowCols - 1)) * frontage * 0.72;
              buildingParts.push({
                geometry: transformGeo(
                  boxGeoAt(0.1, 1.22, 1.02, side * (faceDist - 0.02), floorBase + 0.85, wz),
                  mat
                ),
                color: lit ? 0x7c6338 : 0x1a242d,
              });
              buildingParts.push({
                geometry: transformGeo(
                  boxGeoAt(0.2, 0.12, 1.22, side * (faceDist - 0.06), floorBase + 0.18, wz),
                  mat
                ),
                color: 0xc4bdb0,
              });
            }
            if (rng.next() > 0.35) {
              const balW = frontage * 0.56;
              buildingParts.push({
                geometry: transformGeo(
                  boxGeoAt(0.95, 0.14, balW, side * (faceDist - 0.45), floorBase - 0.1, 0),
                  mat
                ),
                color: wallTmp.setHex(wallColor).offsetHSL(0, 0, -0.08).getHex(),
              });
              buildingParts.push({
                geometry: transformGeo(
                  boxGeoAt(0.09, 0.7, balW, side * (faceDist - 0.92), floorBase + 0.3, 0),
                  mat
                ),
                color: 0x7c828a,
              });
            }
          }

          // Rooftop water tank / stair headroom (breaks flat roof silhouette)
          if (rng.next() > 0.45) {
            const tank = new THREE.CylinderGeometry(0.52, 0.52, 0.95, 8);
            tank.translate(centerX + (rng.next() > 0.5 ? 1.2 : -1.2), groundY + height + 0.75, frontage * 0.22);
            buildingParts.push({ geometry: transformGeo(tank, mat), color: 0x23272c });
          }
          if (rng.next() > 0.55) {
            buildingParts.push({
              geometry: transformGeo(
                boxGeoAt(2.1, 1.45, 2.4, centerX, groundY + height + 0.95, -frontage * 0.24),
                mat
              ),
              color: wallTmp.setHex(wallColor).offsetHSL(0, -0.03, -0.16).getHex(),
            });
          }

          // Signboard above the awning facing the road
          if (rng.next() > 0.1) {
            const maxTile =
              zoneId === 'bhubaneswar'
                ? SIGNBOARD_TILES.length
                : SIGNBOARD_TILES.length;
            const tileIdx = Math.min(maxTile - 1, rng.int(0, maxTile - 1));
            if (tileIdx !== 9 || zoneId === 'berhampur' || zoneId === 'bhubaneswar') {
              const boardW = Math.min(frontage * 0.84, 5.0);
              addFacadeBoard(
                boardAcc,
                mat,
                side,
                side * faceDist,
                groundY + 3.42,
                0,
                boardW,
                0.92,
                signTile(tileIdx)
              );
            }
          }

          localS += frontage + gap;
        }
      }

      const bldgMesh = mergeVertexColoredParts(buildingParts, buildingMat);
      if (bldgMesh) {
        bldgMesh.castShadow = false;
        bldgMesh.receiveShadow = true;
        group.add(bldgMesh);
      }
      const boardsMesh = boardAcc.build(signboardMat);
      if (boardsMesh) group.add(boardsMesh);
    }

    // ---- Rural village houses & farmland patches ----
    if (coastal) {
      const villageParts: ColoredGeometryPart[] = [];
      const houseCount = Math.max(3, Math.floor(zoneLen / 210));
      for (let i = 0; i < houseCount; i++) {
        const clusterS = rng.range(40, zoneLen - 50);
        const housesInCluster = rng.int(1, 3);
        for (let h = 0; h < housesInCluster; h++) {
          const localS = Math.max(25, Math.min(zoneLen - 25, clusterS + rng.range(-16, 16)));
          const sm = track.getSample(boundary.startS + localS);
          if (sm.isFlyover) continue;
          const mat = makeRoadMatrix(sm);
          const dAbs = sm.halfWidth + sm.shoulderWidth + rng.range(7.5, 14.5);
          const lateral = -dAbs;
          const groundY = groundDropAt(sm, dAbs) - 0.1;
          const wallD = rng.range(3.6, 4.8);
          const wallW = rng.range(4.8, 6.6);
          const wallH = rng.range(2.3, 2.85);
          const wallCol = rng.pick(VILLAGE_WALLS);
          villageParts.push({
            geometry: transformGeo(
              boxGeoAt(wallD, wallH, wallW, lateral, groundY + wallH * 0.5, 0),
              mat
            ),
            color: wallCol,
          });
          // Sloped terracotta roof (4-sided pyramid)
          const roofR = Math.max(wallD, wallW) * 0.74;
          const roof = new THREE.ConeGeometry(roofR, 1.85, 4);
          roof.rotateY(Math.PI / 4);
          roof.translate(lateral, groundY + wallH + 0.88, 0);
          villageParts.push({ geometry: transformGeo(roof, mat), color: rng.pick(ROOF_TERRACOTTA) });
          // Door + window on road-facing side (+X for left-side houses)
          const faceX = lateral + wallD * 0.5 + 0.03;
          villageParts.push({
            geometry: transformGeo(boxGeoAt(0.1, 1.75, 0.95, faceX, groundY + 0.9, 0), mat),
            color: 0x3a2a1e,
          });
          villageParts.push({
            geometry: transformGeo(boxGeoAt(0.1, 0.78, 0.82, faceX, groundY + 1.65, wallW * 0.28), mat),
            color: 0x22303a,
          });
          // Veranda awning
          villageParts.push({
            geometry: transformGeo(
              boxGeoAt(1.05, 0.1, wallW * 0.86, lateral + wallD * 0.5 + 0.5, groundY + 2.2, 0),
              mat
            ),
            color: 0x8a7a62,
          });
        }
      }
      if (villageParts.length > 0) {
        const villageMesh = mergeVertexColoredParts(villageParts, buildingMat);
        if (villageMesh) group.add(villageMesh);
      }

      // Conforming agricultural field patches (paddy / tilled / fallow)
      const posArr: number[] = [];
      const colArr: number[] = [];
      const idxArr: number[] = [];
      const fieldCount = Math.max(5, Math.floor((zoneLen / 62) * density));
      const col = new THREE.Color();
      for (let i = 0; i < fieldCount; i++) {
        const localS = rng.range(30, zoneLen - 55);
        const width = rng.range(16, 30);
        const s0 = boundary.startS + localS;
        const s1 = Math.min(boundary.endS - 5, s0 + width);
        if (s1 - s0 < 8) continue;
        const a = track.getSample(s0);
        const b = track.getSample(s1);
        const dNear = a.halfWidth + a.shoulderWidth + rng.range(15, 21);
        const dFar = dNear + rng.range(13, 24);
        const yA = a.position.y + groundDropAt(a, dNear) + 0.06;
        const yB = a.position.y + groundDropAt(a, dFar) + 0.06;
        const yC = b.position.y + groundDropAt(b, dFar) + 0.06;
        const yD = b.position.y + groundDropAt(b, dNear) + 0.06;
        const side = -1;
        const p0x = a.position.x + a.right.x * side * dNear;
        const p0z = a.position.z + a.right.z * side * dNear;
        const p1x = a.position.x + a.right.x * side * dFar;
        const p1z = a.position.z + a.right.z * side * dFar;
        const p2x = b.position.x + b.right.x * side * dFar;
        const p2z = b.position.z + b.right.z * side * dFar;
        const p3x = b.position.x + b.right.x * side * dNear;
        const p3z = b.position.z + b.right.z * side * dNear;
        const base = posArr.length / 3;
        posArr.push(p0x, yA, p0z, p1x, yB, p1z, p2x, yC, p2z, p3x, yD, p3z);
        col.setHex(rng.pick(FIELD_COLORS));
        for (let k = 0; k < 4; k++) colArr.push(col.r, col.g, col.b);
        idxArr.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
      if (idxArr.length > 0) {
        const fg = new THREE.BufferGeometry();
        fg.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
        fg.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
        fg.setIndex(idxArr);
        fg.computeVertexNormals();
        const fieldMesh = new THREE.Mesh(fg, fieldMat);
        group.add(fieldMesh);
      }

      // Coconut palms along land side (+ sparse beach palms on Gopalpur / Puri-Konark coast)
      const palmCount = Math.max(10, Math.floor((zoneLen / 52) * density));
      const palmInst = new THREE.InstancedMesh(palmGeometry, palmMaterial, palmCount);
      for (let i = 0; i < palmCount; i++) {
        const localS = rng.range(25, zoneLen - 25);
        const sm = track.getSample(boundary.startS + localS);
        const beachSide = zoneId !== 'chilika' && i % 4 === 3;
        if (beachSide) {
          const d = rng.range(12.8, 20.5);
          dummy.position.copy(sm.position).addScaledVector(sm.right, d);
          dummy.position.y = sm.position.y + groundDropAt(sm, d) - 0.12;
        } else {
          // Keep palms in the road-side verge strip or behind the village house band (no roof clipping)
          const band = i % 2 === 0 ? rng.range(3.2, 6.8) : rng.range(15.8, 22.0);
          const dAbs = sm.halfWidth + sm.shoulderWidth + band;
          dummy.position.copy(sm.position).addScaledVector(sm.right, -dAbs);
          dummy.position.y = sm.position.y + groundDropAt(sm, dAbs) - 0.1;
        }
        const scale = rng.range(0.82, 1.24);
        dummy.rotation.set(0, rng.range(0, Math.PI * 2), 0);
        dummy.scale.set(scale, scale, scale);
        dummy.updateMatrix();
        palmInst.setMatrixAt(i, dummy.matrix);
      }
      palmInst.instanceMatrix.needsUpdate = true;
      group.add(palmInst);
    }

    root.add(group);
    sections.push({ group, midS: boundary.midS, halfLen: boundary.halfLen });
  }

  let disposed = false;
  let windLastNow = performance.now();

  return {
    group: root,
    update(playerS: number) {
      const now = performance.now();
      const windDt = Math.min(0.1, Math.max(0, (now - windLastNow) / 1000));
      windLastNow = now;
      palmWind.value += windDt;
      for (const sec of sections) {
        sec.group.visible = Math.abs(playerS - sec.midS) <= sec.halfLen + 900;
      }
    },
    setAnisotropy(anisotropy: number) {
      signAtlas.anisotropy = anisotropy;
      signAtlas.needsUpdate = true;
      trafficAtlas.anisotropy = anisotropy;
      trafficAtlas.needsUpdate = true;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      disposeObjectTree(root);
      palmGeometry.dispose();
      palmMaterial.dispose();
      poleMaterial.dispose();
      armMaterial.dispose();
      wireMaterial.dispose();
      signPostMat.dispose();
      footpathMat.dispose();
      buildingMat.dispose();
      fieldMat.dispose();
      signboardMat.dispose();
      trafficSignMat.dispose();
      signAtlas.dispose();
      trafficAtlas.dispose();
    },
  };
}
