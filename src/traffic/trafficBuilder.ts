import * as THREE from 'three';
import type { CarSpec } from '../core/types';
import { extrudeAlignedZ, getBodyCoreShape, getGlassCanopyShape } from '../vehicles/carProfile';
import { boxGeoAt, mergePartGeometries, segmentBoxBetween } from '../utils/geometry';

export type TrafficKind = 'autoClassic' | 'autoEv' | 'bus' | 'truck' | 'sedan';

let sharedAoTex: THREE.CanvasTexture | null = null;
function getVehicleAoTexture(): THREE.CanvasTexture {
  if (sharedAoTex) return sharedAoTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(32, 32, 6, 32, 32, 30);
    g.addColorStop(0, 'rgba(0,0,0,0.68)');
    g.addColorStop(0.6, 'rgba(0,0,0,0.34)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  sharedAoTex = new THREE.CanvasTexture(c);
  return sharedAoTex;
}

export function getSharedVehicleAoTextures(): ReadonlySet<THREE.Texture> {
  return new Set([getVehicleAoTexture()]);
}

function addContactAo(group: THREE.Group, width: number, length: number): void {
  const mat = new THREE.MeshBasicMaterial({
    map: getVehicleAoTexture(),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -3,
  });
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(width * 1.32, length * 1.18), mat);
  pad.rotation.x = -Math.PI / 2;
  pad.position.y = 0.032;
  group.add(pad);
}

function makeMergedMesh(
  parts: THREE.BufferGeometry[],
  material: THREE.Material,
  castShadow = false
): THREE.Mesh {
  const mesh = mergePartGeometries(parts, material, { castShadow });
  if (!mesh) {
    throw new Error('Failed to merge vehicle proxy geometries.');
  }
  return mesh;
}

function cylWheel(radius: number, width: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(radius, radius, width, 10);
  geo.rotateZ(Math.PI / 2);
  geo.translate(x, y, z);
  return geo;
}

export interface TrafficDimensions {
  length: number;
  width: number;
  height: number;
  isLargeDraftSource: boolean;
}

export function getTrafficDimensions(kind: TrafficKind): TrafficDimensions {
  switch (kind) {
    case 'autoClassic':
    case 'autoEv':
      return { length: 2.6, width: 1.32, height: 1.72, isLargeDraftSource: false };
    case 'bus':
      return { length: 11.0, width: 2.52, height: 3.2, isLargeDraftSource: true };
    case 'truck':
      return { length: 8.6, width: 2.5, height: 3.6, isLargeDraftSource: true };
    case 'sedan':
      return { length: 4.25, width: 1.78, height: 1.48, isLargeDraftSource: false };
  }
}

export function buildTrafficProxy(kind: TrafficKind, paintHex: number): THREE.Group {
  const group = new THREE.Group();
  const darkTrimMat = new THREE.MeshStandardMaterial({ color: 0x181b22, roughness: 0.78, metalness: 0.15 });
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff0c8 });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2838 });

  if (kind === 'autoClassic' || kind === 'autoEv') {
    const isEv = kind === 'autoEv';
    const bodyMat = new THREE.MeshStandardMaterial({
      color: isEv ? 0x20a868 : 0xf4be22,
      roughness: 0.48,
      metalness: 0.15,
    });
    const canopyMat = new THREE.MeshStandardMaterial({
      color: isEv ? 0x1c69b5 : 0x16181e,
      roughness: 0.85,
    });
    // Add solid front A-pillars & mid/rear canopy struts so auto-rickshaw roof never floats!
    group.add(
      makeMergedMesh(
        [
          boxGeoAt(1.28, 0.72, 2.38, 0, 0.62, 0.05),
          boxGeoAt(0.76, 0.56, 0.65, 0, 0.56, -1.04),
        ],
        bodyMat
      ),
      makeMergedMesh([boxGeoAt(1.3, 0.18, 2.25, 0, 1.56, 0.08), boxGeoAt(1.26, 0.52, 0.18, 0, 1.24, 1.15)], canopyMat),
      makeMergedMesh(
        [
          cylWheel(0.24, 0.14, 0, 0.24, -1.02),
          cylWheel(0.24, 0.15, -0.58, 0.24, 0.85),
          cylWheel(0.24, 0.15, 0.58, 0.24, 0.85),
          boxGeoAt(1.14, 0.34, 0.06, 0, 1.18, -0.96),
          segmentBoxBetween(new THREE.Vector3(-0.59, 0.92, -1.06), new THREE.Vector3(-0.59, 1.52, -0.84), 0.05, 0.05),
          segmentBoxBetween(new THREE.Vector3(0.59, 0.92, -1.06), new THREE.Vector3(0.59, 1.52, -0.84), 0.05, 0.05),
          boxGeoAt(0.05, 0.62, 0.05, -0.59, 1.24, 0.28),
          boxGeoAt(0.05, 0.62, 0.05, 0.59, 1.24, 0.28),
        ],
        darkTrimMat
      ),
      makeMergedMesh([boxGeoAt(0.18, 0.12, 0.08, -0.34, 0.52, -1.36), boxGeoAt(0.18, 0.12, 0.08, 0.34, 0.52, -1.36)], headMat),
      makeMergedMesh([boxGeoAt(0.18, 0.1, 0.06, -0.46, 0.58, 1.26), boxGeoAt(0.18, 0.1, 0.06, 0.46, 0.58, 1.26)], tailMat)
    );
    addContactAo(group, 1.32, 2.6);
    return group;
  }

  if (kind === 'bus') {
    const busMat = new THREE.MeshStandardMaterial({ color: 0x1680b8, roughness: 0.4, metalness: 0.28 });
    const ledMat = new THREE.MeshBasicMaterial({ color: 0xffc850 });
    group.add(
      makeMergedMesh(
        [boxGeoAt(2.48, 2.52, 10.9, 0, 1.72, 0), boxGeoAt(2.36, 0.22, 6.4, 0, 3.08, -0.2)],
        busMat
      ),
      makeMergedMesh(
        [
          boxGeoAt(2.52, 0.86, 10.2, 0, 2.15, 0),
          cylWheel(0.48, 0.28, -1.16, 0.48, -3.5),
          cylWheel(0.48, 0.28, 1.16, 0.48, -3.5),
          cylWheel(0.48, 0.28, -1.16, 0.48, 3.2),
          cylWheel(0.48, 0.28, 1.16, 0.48, 3.2),
        ],
        darkTrimMat
      ),
      makeMergedMesh(
        [
          boxGeoAt(1.3, 0.22, 0.08, 0, 2.75, -5.47),
          boxGeoAt(0.28, 0.14, 0.08, -0.88, 0.92, -5.47),
          boxGeoAt(0.28, 0.14, 0.08, 0.88, 0.92, -5.47),
        ],
        ledMat
      ),
      makeMergedMesh([boxGeoAt(0.28, 0.34, 0.08, -0.96, 1.0, 5.47), boxGeoAt(0.28, 0.34, 0.08, 0.96, 1.0, 5.47)], tailMat)
    );
    addContactAo(group, 2.52, 11.0);
    return group;
  }

  if (kind === 'truck') {
    const cabMat = new THREE.MeshStandardMaterial({ color: paintHex, roughness: 0.46, metalness: 0.2 });
    const cargoMat = new THREE.MeshStandardMaterial({ color: 0xc29e6c, roughness: 0.82, metalness: 0.05 });
    const amberMat = new THREE.MeshBasicMaterial({ color: 0xffa824 });
    group.add(
      makeMergedMesh([boxGeoAt(2.38, 1.98, 2.2, 0, 1.65, -3.15), boxGeoAt(2.26, 0.42, 0.85, 0, 2.8, -3.0)], cabMat),
      makeMergedMesh([boxGeoAt(2.48, 2.45, 6.2, 0, 2.18, 1.12)], cargoMat),
      makeMergedMesh(
        [
          boxGeoAt(2.3, 0.42, 8.2, 0, 0.72, 0),
          boxGeoAt(2.42, 0.65, 0.1, 0, 2.15, -4.25),
          cylWheel(0.5, 0.3, -1.16, 0.5, -2.95),
          cylWheel(0.5, 0.3, 1.16, 0.5, -2.95),
          cylWheel(0.5, 0.3, -1.16, 0.5, 2.1),
          cylWheel(0.5, 0.3, 1.16, 0.5, 2.1),
          cylWheel(0.5, 0.3, -1.16, 0.5, 3.25),
          cylWheel(0.5, 0.3, 1.16, 0.5, 3.25),
        ],
        darkTrimMat
      ),
      makeMergedMesh(
        [
          boxGeoAt(0.24, 0.12, 0.08, -0.78, 2.82, -3.44),
          boxGeoAt(0.24, 0.12, 0.08, 0.78, 2.82, -3.44),
          boxGeoAt(0.32, 0.16, 0.08, -0.82, 0.86, -4.26),
          boxGeoAt(0.32, 0.16, 0.08, 0.82, 0.86, -4.26),
        ],
        amberMat
      ),
      makeMergedMesh(
        [
          boxGeoAt(2.36, 0.16, 0.08, 0, 0.68, 4.24),
          boxGeoAt(0.32, 0.2, 0.08, -0.92, 0.92, 4.24),
          boxGeoAt(0.32, 0.2, 0.08, 0.92, 0.92, 4.24),
        ],
        tailMat
      )
    );
    addContactAo(group, 2.5, 8.6);
    return group;
  }

  const sedanMat = new THREE.MeshStandardMaterial({ color: paintHex, roughness: 0.32, metalness: 0.58 });
  group.add(
    makeMergedMesh([boxGeoAt(1.74, 0.56, 4.18, 0, 0.56, 0), boxGeoAt(1.5, 0.44, 2.0, 0, 1.04, 0.16)], sedanMat),
    makeMergedMesh(
      [
        boxGeoAt(1.53, 0.34, 1.82, 0, 1.04, 0.16),
        cylWheel(0.31, 0.22, -0.82, 0.31, -1.28),
        cylWheel(0.31, 0.22, 0.82, 0.31, -1.28),
        cylWheel(0.31, 0.22, -0.82, 0.31, 1.28),
        cylWheel(0.31, 0.22, 0.82, 0.31, 1.28),
      ],
      darkTrimMat
    ),
    makeMergedMesh([boxGeoAt(0.3, 0.09, 0.08, -0.58, 0.58, -2.1), boxGeoAt(0.3, 0.09, 0.08, 0.58, 0.58, -2.1)], headMat),
    makeMergedMesh([boxGeoAt(0.34, 0.1, 0.08, -0.58, 0.62, 2.1), boxGeoAt(0.34, 0.1, 0.08, 0.58, 0.62, 2.1)], tailMat)
  );
  addContactAo(group, 1.78, 4.25);
  return group;
}

export function buildAiRivalProxy(spec: CarSpec): THREE.Group {
  // Sculpted extruded wedge silhouette <= 4 draw calls (zero boxy bricks, zero cockpit/CanvasTexture)
  const group = new THREE.Group();
  const isEv = spec.bodyStyle === 'utkalEv';
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: spec.paintHex,
    metalness: isEv ? 0.25 : 0.64,
    roughness: isEv ? 0.6 : 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: isEv ? 0.5 : 0.06,
  });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x131720, roughness: 0.42, metalness: 0.45 });
  const tailMat = new THREE.MeshBasicMaterial({ color: isEv ? 0x2de2ff : 0xff2233 });
  const headMat = new THREE.MeshBasicMaterial({ color: isEv ? 0x7ef2ff : 0xfff0d4 });

  const bodyParts: THREE.BufferGeometry[] = [
    extrudeAlignedZ(getBodyCoreShape(spec.bodyStyle), spec.widthM * 0.84, 0.06, 0.025, 2),
  ];
  const darkParts: THREE.BufferGeometry[] = [
    boxGeoAt(spec.widthM * 0.94, 0.18, 0.36, 0, 0.25, spec.lengthM * 0.44),
    boxGeoAt(spec.widthM * 0.92, 0.05, 0.42, 0, 0.19, -spec.lengthM * 0.44),
    cylWheel(0.34, 0.26, -spec.widthM * 0.44, 0.34, -spec.wheelbaseM * 0.5),
    cylWheel(0.34, 0.26, spec.widthM * 0.44, 0.34, -spec.wheelbaseM * 0.5),
    cylWheel(0.36, 0.31, -spec.widthM * 0.45, 0.36, spec.wheelbaseM * 0.5),
    cylWheel(0.36, 0.31, spec.widthM * 0.45, 0.36, spec.wheelbaseM * 0.5),
  ];

  const canopyShape = getGlassCanopyShape(spec.bodyStyle);
  if (canopyShape) {
    darkParts.push(extrudeAlignedZ(canopyShape, spec.widthM * 0.68, 0.03, 0.015, 1));
  } else {
    darkParts.push(boxGeoAt(spec.widthM * 0.66, 0.28, 0.08, 0, 0.88, -0.6, 0.82));
  }
  if (spec.hasActiveWing) {
    const wy = spec.bodyStyle === 'chilikaTrack' ? 1.15 : 0.96;
    darkParts.push(boxGeoAt(spec.widthM * 0.94, 0.048, 0.34, 0, wy, spec.lengthM * 0.42));
    for (const side of [-1, 1]) {
      darkParts.push(boxGeoAt(0.04, 0.22, 0.12, side * 0.42, wy - 0.11, spec.lengthM * 0.4));
    }
  }
  if (spec.bodyStyle === 'baystormLmp') {
    darkParts.push(boxGeoAt(0.048, 0.32, 1.4, 0, 0.98, 1.12, 0.16));
  }

  group.add(
    makeMergedMesh(bodyParts, bodyMat, true),
    makeMergedMesh(darkParts, darkMat),
    makeMergedMesh([boxGeoAt(spec.widthM * 0.82, 0.056, 0.08, 0, 0.66, spec.lengthM * 0.48)], tailMat),
    makeMergedMesh([boxGeoAt(spec.widthM * 0.72, 0.055, 0.08, 0, 0.48, -spec.lengthM * 0.48)], headMat)
  );
  addContactAo(group, spec.widthM, spec.lengthM);
  return group;
}

export function buildGhostShell(spec: CarSpec): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [
    extrudeAlignedZ(getBodyCoreShape(spec.bodyStyle), spec.widthM * 0.86, 0.04, 0.02, 1),
  ];
  const canopyShape = getGlassCanopyShape(spec.bodyStyle);
  if (canopyShape) {
    parts.push(extrudeAlignedZ(canopyShape, spec.widthM * 0.66, 0.02, 0.01, 1));
  }
  if (spec.hasActiveWing) {
    parts.push(boxGeoAt(spec.widthM * 0.9, 0.05, 0.32, 0, 0.98, spec.lengthM * 0.42));
  }
  const mesh = makeMergedMesh(
    parts,
    new THREE.MeshBasicMaterial({
      color: 0x2de2ff,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  mesh.renderOrder = 3;
  return mesh;
}
