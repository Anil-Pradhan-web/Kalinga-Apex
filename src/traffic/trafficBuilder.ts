import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { CarSpec } from '../core/types';
import { extrudeAlignedZ, getBodyCoreShape, getGlassCanopyShape } from '../vehicles/carProfile';
import {
  boxGeoAt,
  mergePartGeometries,
  mergeVertexColoredParts,
  type ColoredGeometryPart,
} from '../utils/geometry';
import { clamp } from '../utils/math';

export type TrafficKind =
  | 'autoClassic'
  | 'autoEv'
  | 'hatchback'
  | 'sedan'
  | 'suv'
  | 'bus'
  | 'privateBus'
  | 'truck'
  | 'miniTruck'
  | 'motorcycle'
  | 'scooter';

const EMPTY_TEXTURE_SET: ReadonlySet<THREE.Texture> = new Set<THREE.Texture>();
const TRIM = 0x15181d;
const BUMPER = 0x1d2128;
const CHROME = 0xb9c2cc;
const HEAD = 0xfff2cf;
const TAIL = 0xff2636;
const AMBER = 0xffb23a;
const GLASS = 0x0a131c;
const TYRE = 0x14161a;
const RIM = 0x9aa3ad;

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
      return { length: 2.72, width: 1.34, height: 1.78, isLargeDraftSource: false };
    case 'hatchback':
      return { length: 3.86, width: 1.68, height: 1.54, isLargeDraftSource: false };
    case 'sedan':
      return { length: 4.38, width: 1.78, height: 1.48, isLargeDraftSource: false };
    case 'suv':
      return { length: 4.58, width: 1.86, height: 1.82, isLargeDraftSource: false };
    case 'bus':
      return { length: 11.0, width: 2.52, height: 3.2, isLargeDraftSource: true };
    case 'privateBus':
      return { length: 10.2, width: 2.48, height: 3.08, isLargeDraftSource: true };
    case 'truck':
      return { length: 8.6, width: 2.5, height: 3.6, isLargeDraftSource: true };
    case 'miniTruck':
      return { length: 5.1, width: 1.9, height: 2.25, isLargeDraftSource: false };
    case 'motorcycle':
      return { length: 2.15, width: 0.82, height: 1.74, isLargeDraftSource: false };
    case 'scooter':
      return { length: 1.92, width: 0.78, height: 1.7, isLargeDraftSource: false };
  }
}

function createBodyMat(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.34,
    metalness: 0.42,
    envMapIntensity: 1.1,
  });
}

function createGlassMat(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: GLASS,
    roughness: 0.08,
    metalness: 0.62,
    envMapIntensity: 1.5,
  });
}

function createLightMat(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: 0xffffff,
    vertexColors: true,
  });
}

function createWheelMat(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.12,
  });
}

export function getSharedVehicleAoTextures(): ReadonlySet<THREE.Texture> {
  return EMPTY_TEXTURE_SET;
}

function addPart(parts: ColoredGeometryPart[], geometry: THREE.BufferGeometry, color: number): void {
  parts.push({ geometry, color });
}

/** Compact rounded box with low segment count (segments=1 keeps triangle count mobile-friendly). */
function rboxGeoAt(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  radius = 0.06,
  segments = 1,
  rotX = 0,
  rotY = 0,
  rotZ = 0
): THREE.BufferGeometry {
  const clampedRadius = Math.max(0.01, Math.min(radius, w * 0.45, h * 0.45, d * 0.45));
  const geo = new RoundedBoxGeometry(w, h, d, segments, clampedRadius);
  if (rotX !== 0 || rotY !== 0 || rotZ !== 0) {
    geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rotX, rotY, rotZ)));
  }
  geo.translate(x, y, z);
  return geo;
}

function wheelGeoAt(
  radius: number,
  width: number,
  x: number,
  y: number,
  z: number
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(radius, radius, width, 12);
  geo.rotateZ(Math.PI / 2);
  geo.translate(x, y, z);
  return geo;
}

function makeWheelGeometry(radius: number, width: number): THREE.BufferGeometry {
  const tire = new THREE.CylinderGeometry(radius, radius, width, 12);
  tire.rotateZ(Math.PI / 2);
  const sidewall = new THREE.CylinderGeometry(radius * 0.86, radius * 0.86, width + 0.02, 12);
  sidewall.rotateZ(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, width + 0.04, 10);
  hub.rotateZ(Math.PI / 2);
  const wheelParts: ColoredGeometryPart[] = [
    { geometry: tire, color: TYRE },
    { geometry: sidewall, color: 0x1c1f24 },
    { geometry: hub, color: RIM },
  ];
  // Face-contrast spokes + valve marker sit slightly proud of the hub so spin is clearly readable.
  for (let i = 0; i < 4; i++) {
    const spoke = new THREE.BoxGeometry(width + 0.06, radius * 1.12, radius * 0.17);
    spoke.rotateX((i / 4) * Math.PI * 2);
    wheelParts.push({ geometry: spoke, color: 0x3f4650 });
  }
  const valve = new THREE.BoxGeometry(width + 0.075, radius * 0.17, radius * 0.17);
  valve.translate(0, radius * 0.69, 0);
  wheelParts.push({ geometry: valve, color: 0xd9e0e7 });
  const mesh = mergeVertexColoredParts(wheelParts, createWheelMat());
  if (!mesh) throw new Error('Failed to build traffic wheel geometry.');
  const geo = mesh.geometry;
  mesh.geometry = new THREE.BufferGeometry();
  return geo;
}

interface WheelPlacement {
  x: number;
  y: number;
  z: number;
}

interface ProxyBuildResult {
  body: THREE.Mesh;
  glass: THREE.Mesh;
  lights: THREE.Mesh;
  wheels: THREE.InstancedMesh;
  boxGeometry: THREE.BufferGeometry;
  wheelPlacements: WheelPlacement[];
  radius: number;
}

function createProxy(
  kind: TrafficKind,
  bodyParts: ColoredGeometryPart[],
  glassParts: THREE.BufferGeometry[],
  lightParts: ColoredGeometryPart[],
  wheels: WheelPlacement[],
  wheelRadius: number
): ProxyBuildResult {
  const bodyMesh = mergeVertexColoredParts(bodyParts, createBodyMat());
  const glassMesh = mergePartGeometries(glassParts, createGlassMat());
  const lightMesh = mergeVertexColoredParts(lightParts, createLightMat());
  if (!bodyMesh || !lightMesh) {
    throw new Error(`Failed to build traffic proxy for ${kind}.`);
  }
  const wheelGeo = makeWheelGeometry(wheelRadius, wheelRadius * 0.56);
  const wheelMat = createWheelMat();
  const wheelInst = new THREE.InstancedMesh(wheelGeo, wheelMat, wheels.length);
  wheelInst.frustumCulled = true;
  bodyMesh.castShadow = true;
  return {
    body: bodyMesh,
    glass: glassMesh ?? new THREE.Mesh(new THREE.BufferGeometry(), createGlassMat()),
    lights: lightMesh,
    wheels: wheelInst,
    boxGeometry: new THREE.BoxGeometry(
      getTrafficDimensions(kind).width,
      getTrafficDimensions(kind).height,
      getTrafficDimensions(kind).length
    ),
    wheelPlacements: wheels,
    radius: wheelRadius,
  };
}

function attachProxy(
  group: THREE.Group,
  kind: TrafficKind,
  bodyParts: ColoredGeometryPart[],
  glassParts: THREE.BufferGeometry[],
  lightParts: ColoredGeometryPart[],
  wheels: WheelPlacement[],
  wheelRadius: number
): void {
  const built = createProxy(kind, bodyParts, glassParts, lightParts, wheels, wheelRadius);
  group.add(built.body, built.glass, built.lights, built.wheels);
  const isTwoWheeler = kind === 'motorcycle' || kind === 'scooter';
  group.userData.trafficWheels = {
    mesh: built.wheels,
    radius: built.radius,
    placements: built.wheelPlacements,
    spin: 0,
    dummy: new THREE.Object3D(),
    leanScale: isTwoWheeler ? 0.55 : 0.045,
    bobPhase: isTwoWheeler ? 1.4 : kind === 'bus' || kind === 'truck' ? 0.2 : 0.8,
  };
  group.userData.kind = kind;
}

function buildCarLike(
  width: number,
  length: number,
  body: ColoredGeometryPart[],
  glass: THREE.BufferGeometry[],
  lights: ColoredGeometryPart[],
  wheels: WheelPlacement[],
  paintHex: number,
  opts: { wheelRadius: number; suv?: boolean; hatch?: boolean }
): void {
  const r = opts.wheelRadius;
  const halfW = width * 0.5;
  const bodyH = opts.suv ? 0.74 : 0.58;
  const bodyY = opts.suv ? 0.72 : 0.58;
  const trackHalf = halfW - 0.1;
  const axleF = -(length * 0.5 - 0.78);
  const axleR = length * 0.5 - 0.78;

  // Main painted body shell, lower sill & bumpers
  addPart(
    body,
    rboxGeoAt(width, bodyH, length, 0, bodyY, 0, 0.1, 2),
    paintHex
  );
  addPart(body, rboxGeoAt(width + 0.04, 0.16, length * 0.98, 0, r * 0.8, 0, 0.05), 0x1f232a);
  addPart(body, rboxGeoAt(width + 0.03, 0.2, 0.24, 0, bodyY - 0.14, -length * 0.5 + 0.02, 0.05), BUMPER);
  addPart(body, rboxGeoAt(width + 0.03, 0.2, 0.24, 0, bodyY - 0.14, length * 0.5 - 0.02, 0.05), BUMPER);

  // Hood + trunk gentle step
  const hoodZ = opts.hatch ? -length * 0.29 : -length * 0.33;
  addPart(
    body,
    boxGeoAt(width * 0.9, 0.06, opts.hatch ? length * 0.2 : length * 0.28, 0, bodyY + bodyH * 0.5 + 0.01, hoodZ, 0.03 * (opts.suv ? 0 : 1)),
    paintHex
  );

  // Cabin greenhouse: glass box + roof slab + painted pillars
  const cabinLen = opts.hatch ? length * 0.5 : opts.suv ? length * 0.58 : length * 0.46;
  const cabinH = opts.suv ? 0.66 : 0.56;
  const cabinZ = opts.hatch ? 0.28 : 0.16;
  const cabinW = width * 0.86;
  const cabinY = bodyY + bodyH * 0.5 + cabinH * 0.42;
  glass.push(rboxGeoAt(cabinW, cabinH, cabinLen, 0, cabinY, cabinZ, 0.08, 2));
  addPart(
    body,
    rboxGeoAt(cabinW * 0.94, 0.08, cabinLen * 0.92, 0, cabinY + cabinH * 0.5 + 0.02, cabinZ, 0.04),
    paintHex
  );
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addPart(
        body,
        boxGeoAt(0.065, cabinH * 0.98, 0.075, sx * (cabinW * 0.5), cabinY, cabinZ + sz * (cabinLen * 0.46)),
        paintHex
      );
    }
    // Side mirrors
    addPart(
      body,
      boxGeoAt(0.17, 0.11, 0.13, sx * (halfW + 0.06), bodyY + bodyH * 0.5 + 0.13, cabinZ - cabinLen * 0.42),
      paintHex
    );
  }
  // Windscreen/backlight body-colored A/C pillar strips visible through glass side
  addPart(body, boxGeoAt(0.07, cabinH, 0.07, -cabinW * 0.45, cabinY, cabinZ - cabinLen * 0.47), paintHex);
  addPart(body, boxGeoAt(0.07, cabinH, 0.07, cabinW * 0.45, cabinY, cabinZ - cabinLen * 0.47), paintHex);

  // Door handles + body crease line (subtle metal trim)
  for (const sx of [-1, 1]) {
    addPart(body, boxGeoAt(0.02, 0.035, length * 0.62, sx * (halfW + 0.005), bodyY + 0.08, 0.05), CHROME);
    addPart(body, boxGeoAt(0.05, 0.05, 0.22, sx * (halfW + 0.01), bodyY + 0.16, cabinZ), CHROME);
    addPart(body, boxGeoAt(0.05, 0.05, 0.22, sx * (halfW + 0.01), bodyY + 0.16, cabinZ + cabinLen * 0.54), CHROME);
  }

  // Grille, headlamps, fog lamps, tail lamps, number plates
  addPart(body, boxGeoAt(width * 0.42, 0.16, 0.05, 0, bodyY + 0.06, -length * 0.5 - 0.02), TRIM);
  for (const sx of [-1, 1]) {
    addPart(
      lights,
      rboxGeoAt(width * 0.24, 0.13, 0.07, sx * width * 0.31, bodyY + 0.12, -length * 0.5 - 0.03, 0.03),
      HEAD
    );
    addPart(
      lights,
      boxGeoAt(width * 0.2, 0.1, 0.06, sx * width * 0.32, bodyY - 0.22, -length * 0.5 - 0.015),
      AMBER
    );
    addPart(
      lights,
      rboxGeoAt(width * 0.25, 0.12, 0.06, sx * width * 0.31, bodyY + 0.13, length * 0.5 + 0.02, 0.025),
      TAIL
    );
  }
  addPart(lights, boxGeoAt(0.46, 0.11, 0.03, 0, bodyY - 0.12, -length * 0.5 - 0.045), 0xf1f2e9);
  addPart(lights, boxGeoAt(0.46, 0.11, 0.03, 0, bodyY - 0.12, length * 0.5 + 0.04), 0xf1f2e9);

  if (opts.suv) {
    // Roof rails + rear spoiler
    for (const sx of [-1, 1]) {
      addPart(body, boxGeoAt(0.045, 0.05, cabinLen * 0.82, sx * cabinW * 0.36, cabinY + cabinH * 0.5 + 0.11, cabinZ), CHROME);
    }
    addPart(body, boxGeoAt(cabinW * 0.9, 0.06, 0.22, 0, cabinY + cabinH * 0.5 + 0.03, cabinZ + cabinLen * 0.46), paintHex);
  }

  // Four wheels
  wheels.push(
    { x: -trackHalf, y: r, z: axleF },
    { x: trackHalf, y: r, z: axleF },
    { x: -trackHalf, y: r, z: axleR },
    { x: trackHalf, y: r, z: axleR }
  );
}

function buildAutoRickshaw(
  isEv: boolean,
  paintHex: number,
  body: ColoredGeometryPart[],
  glass: THREE.BufferGeometry[],
  lights: ColoredGeometryPart[],
  wheels: WheelPlacement[]
): void {
  const bodyColor = isEv ? 0x1f9e64 : paintHex;
  const canopyColor = isEv ? 0x1a5f9c : 0xd9a91c;
  const r = 0.24;
  // Compact three-wheeler tub + nose
  addPart(body, rboxGeoAt(1.26, 0.72, 2.2, 0, 0.65, 0.12, 0.12, 2), bodyColor);
  addPart(body, rboxGeoAt(0.94, 0.52, 0.62, 0, 0.62, -1.08, 0.12, 1), bodyColor);
  addPart(body, rboxGeoAt(1.04, 0.2, 0.5, 0, 0.34, -1.06, 0.06), TRIM);
  // Canopy roof, rear panel, side pillars
  addPart(body, rboxGeoAt(1.3, 0.16, 2.15, 0, 1.63, 0.14, 0.08), canopyColor);
  addPart(body, rboxGeoAt(1.24, 0.62, 0.1, 0, 1.25, 1.16, 0.05), canopyColor);
  for (const sx of [-1, 1]) {
    addPart(body, boxGeoAt(0.07, 0.72, 0.07, sx * 0.58, 1.24, -0.92), TRIM);
    addPart(body, boxGeoAt(0.07, 0.68, 0.07, sx * 0.58, 1.24, 0.28), TRIM);
    addPart(body, boxGeoAt(0.06, 0.62, 0.06, sx * 0.58, 1.24, 0.82), TRIM);
  }
  // Clear vinyl windscreen + rear opening (dark glass strip)
  glass.push(rboxGeoAt(1.04, 0.58, 0.06, 0, 1.25, -0.96, 0.03));
  glass.push(boxGeoAt(1.0, 0.5, 0.04, 0, 1.26, 1.2));
  // Black-yellow front apron stripe & lamps
  addPart(body, boxGeoAt(1.12, 0.18, 0.08, 0, 0.45, -1.39), TRIM);
  addPart(lights, rboxGeoAt(0.17, 0.15, 0.08, 0, 0.66, -1.4, 0.03), HEAD);
  addPart(lights, boxGeoAt(0.28, 0.1, 0.06, 0, 0.58, 1.22), TAIL);
  addPart(lights, boxGeoAt(0.14, 0.08, 0.06, 0, 1.28, 1.23), AMBER);
  if (isEv) {
    addPart(body, boxGeoAt(0.5, 0.18, 0.06, 0, 1.04, -1.26), 0x0e3b2b);
    addPart(lights, boxGeoAt(0.36, 0.06, 0.07, 0, 1.04, -1.29), 0x67ffc4);
  }
  wheels.push(
    { x: 0, y: r, z: -1.02 },
    { x: -0.56, y: r, z: 0.88 },
    { x: 0.56, y: r, z: 0.88 }
  );
}

function buildBusLike(
  isPrivate: boolean,
  paintHex: number,
  body: ColoredGeometryPart[],
  glass: THREE.BufferGeometry[],
  lights: ColoredGeometryPart[],
  wheels: WheelPlacement[]
): void {
  const L = isPrivate ? 10.2 : 11.0;
  const W = isPrivate ? 2.48 : 2.52;
  const lowerColor = isPrivate ? paintHex : 0xd5d9dd;
  const upperColor = isPrivate ? 0xf1efe8 : 0x1c7fb6;
  const r = 0.49;
  const floorY = 0.78;
  // Lower body + roof cap (two-tone Indian state/private bus livery)
  addPart(body, rboxGeoAt(W, 1.9, L, 0, floorY + 0.95, 0, 0.12, 2), lowerColor);
  addPart(body, rboxGeoAt(W - 0.06, 0.55, L - 0.1, 0, floorY + 2.18, 0, 0.1, 1), upperColor);
  addPart(body, rboxGeoAt(W - 0.2, 0.16, L - 0.6, 0, 3.02, 0, 0.08), 0xdadde0);
  // Window band (dark glass strips both sides + front/rear windscreens)
  for (const sx of [-1, 1]) {
    glass.push(
      rboxGeoAt(0.05, 0.7, L - 1.7, sx * (W * 0.5 - 0.01), floorY + 1.75, 0.2, 0.02)
    );
    // Window pillars
    for (let i = 0; i < 7; i++) {
      addPart(
        body,
        boxGeoAt(0.1, 0.78, 0.13, sx * (W * 0.5), floorY + 1.75, -L * 0.38 + i * ((L * 0.74) / 6)),
        upperColor
      );
    }
    // Wheel arch trim + side livery band
    addPart(body, boxGeoAt(0.06, 0.16, L * 0.8, sx * (W * 0.5 + 0.005), floorY + 0.8, 0), upperColor);
    addPart(body, boxGeoAt(0.07, 0.2, 0.09, sx * (W * 0.5 + 0.02), floorY + 1.44, -L * 0.5 + 0.35), TRIM);
  }
  glass.push(rboxGeoAt(W * 0.9, 0.86, 0.07, 0, floorY + 1.68, -L * 0.5 - 0.01, 0.03));
  glass.push(rboxGeoAt(W * 0.84, 0.62, 0.07, 0, floorY + 1.8, L * 0.5 + 0.005, 0.03));
  // Front grille, bumper, destination board, lamps
  addPart(body, rboxGeoAt(W + 0.04, 0.34, 0.26, 0, floorY - 0.08, -L * 0.5 + 0.02, 0.07), BUMPER);
  addPart(body, rboxGeoAt(W + 0.04, 0.34, 0.26, 0, floorY - 0.08, L * 0.5 - 0.02, 0.07), BUMPER);
  addPart(body, boxGeoAt(W * 0.6, 0.28, 0.06, 0, floorY + 2.6, -L * 0.5 - 0.02), 0x111418);
  addPart(lights, boxGeoAt(W * 0.42, 0.16, 0.08, 0, floorY + 2.6, -L * 0.5 - 0.05), AMBER);
  for (const sx of [-1, 1]) {
    addPart(lights, rboxGeoAt(0.3, 0.18, 0.08, sx * W * 0.36, floorY + 0.16, -L * 0.5 - 0.02, 0.04), HEAD);
    addPart(lights, boxGeoAt(0.3, 0.12, 0.07, sx * W * 0.36, floorY + 0.12, -L * 0.5 - 0.02), AMBER);
    addPart(lights, rboxGeoAt(0.26, 0.34, 0.07, sx * W * 0.37, floorY + 0.5, L * 0.5 + 0.02, 0.03), TAIL);
    // Side mirrors
    addPart(body, boxGeoAt(0.12, 0.26, 0.16, sx * (W * 0.5 + 0.16), floorY + 1.95, -L * 0.5 + 0.22), 0x1b1e22);
  }
  // Roof hatches / AC unit
  addPart(body, rboxGeoAt(W * 0.55, 0.22, 2.0, 0, 3.14, 0.6, 0.06), 0xe4e7ea);
  // Axles (front + rear, dual rear look via wider wheels)
  wheels.push(
    { x: -(W * 0.5 - 0.18), y: r, z: -L * 0.5 + 2.1 },
    { x: W * 0.5 - 0.18, y: r, z: -L * 0.5 + 2.1 },
    { x: -(W * 0.5 - 0.16), y: r, z: L * 0.5 - 2.0 },
    { x: W * 0.5 - 0.16, y: r, z: L * 0.5 - 2.0 }
  );
}

function buildTruckLike(
  isMini: boolean,
  paintHex: number,
  body: ColoredGeometryPart[],
  glass: THREE.BufferGeometry[],
  lights: ColoredGeometryPart[],
  wheels: WheelPlacement[]
): void {
  const L = isMini ? 5.1 : 8.6;
  const W = isMini ? 1.9 : 2.5;
  const cabH = isMini ? 1.45 : 2.05;
  const cabL = isMini ? 1.75 : 2.2;
  const cabZ = -(L * 0.5 - cabL * 0.5);
  const r = isMini ? 0.34 : 0.5;
  const floorY = isMini ? 0.48 : 0.84;
  const cabColor = paintHex;
  // Chassis rails
  addPart(body, rboxGeoAt(W * 0.82, 0.24, L * 0.92, 0, floorY - 0.04, 0.1, 0.04), TRIM);
  // Cab: lower + roof + glass
  addPart(body, rboxGeoAt(W, cabH * 0.72, cabL, 0, floorY + cabH * 0.42, cabZ, 0.1, 2), cabColor);
  addPart(body, rboxGeoAt(W * 0.94, 0.12, cabL * 0.94, 0, floorY + cabH + 0.03, cabZ, 0.06), cabColor);
  glass.push(rboxGeoAt(W * 0.86, cabH * 0.42, 0.07, 0, floorY + cabH * 0.8, cabZ - cabL * 0.49, 0.03));
  for (const sx of [-1, 1]) {
    glass.push(
      rboxGeoAt(0.05, cabH * 0.4, cabL * 0.58, sx * (W * 0.5 - 0.01), floorY + cabH * 0.8, cabZ + 0.1, 0.02)
    );
    addPart(body, boxGeoAt(0.16, 0.26, 0.16, sx * (W * 0.5 + 0.15), floorY + cabH * 0.86, cabZ - cabL * 0.36), 0x1b1e22);
  }
  addPart(body, rboxGeoAt(W + 0.04, 0.34, 0.3, 0, floorY + 0.06, -L * 0.5 + 0.03, 0.07), BUMPER);
  addPart(body, boxGeoAt(W * 0.56, 0.2, 0.07, 0, floorY + cabH * 0.6, -L * 0.5 - 0.02), TRIM);
  for (const sx of [-1, 1]) {
    addPart(lights, rboxGeoAt(0.3, 0.17, 0.08, sx * W * 0.35, floorY + 0.34, -L * 0.5 - 0.03, 0.04), HEAD);
    addPart(lights, boxGeoAt(0.26, 0.12, 0.07, sx * W * 0.35, floorY + 0.14, -L * 0.5 - 0.02), AMBER);
  }

  if (isMini) {
    // Open cargo bed with low side gates (Tata Ace style)
    const bedL = L - cabL - 0.2;
    const bedZ = L * 0.5 - bedL * 0.5 - 0.05;
    addPart(body, rboxGeoAt(W, 0.16, bedL, 0, floorY + 0.18, bedZ, 0.04), 0x4a4f56);
    for (const sx of [-1, 1]) {
      addPart(body, boxGeoAt(0.08, 0.46, bedL, sx * (W * 0.5 - 0.04), floorY + 0.5, bedZ), paintHex);
    }
    addPart(body, boxGeoAt(W, 0.46, 0.08, 0, floorY + 0.5, bedZ + bedL * 0.5 - 0.04), paintHex);
    addPart(body, boxGeoAt(W, 0.46, 0.08, 0, floorY + 0.5, bedZ - bedL * 0.5 + 0.04), paintHex);
    // Cargo crates / sacks
    addPart(body, rboxGeoAt(W * 0.8, 0.52, bedL * 0.62, 0, floorY + 0.68, bedZ + 0.1, 0.08), 0xb58b55);
  } else {
    // Cargo body: painted steel box with vertical ribs, rear doors, reflective tape, under-run bar
    const cargoL = L - cabL - 0.35;
    const cargoZ = L * 0.5 - cargoL * 0.5 - 0.15;
    const cargoH = 2.35;
    const cargoColor = 0xd8d2c2;
    addPart(body, rboxGeoAt(W, cargoH, cargoL, 0, floorY + 0.2 + cargoH * 0.5, cargoZ, 0.07, 2), cargoColor);
    addPart(body, rboxGeoAt(W + 0.06, 0.16, cargoL + 0.05, 0, floorY + 0.2 + cargoH + 0.04, cargoZ, 0.04), 0x8f8a7d);
    // Colorful Indian truck livery band + rear door frame
    addPart(body, boxGeoAt(W + 0.04, 0.34, cargoL * 0.96, 0, floorY + 0.78, cargoZ), paintHex);
    addPart(body, boxGeoAt(W + 0.04, 0.22, cargoL * 0.96, 0, floorY + 0.2 + cargoH - 0.22, cargoZ), paintHex);
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        addPart(
          body,
          boxGeoAt(0.07, cargoH * 0.86, 0.1, sx * (W * 0.5 + 0.01), floorY + 0.2 + cargoH * 0.5, cargoZ - cargoL * 0.36 + i * (cargoL * 0.72 / 4)),
          0xb8b2a4
        );
      }
      addPart(lights, boxGeoAt(0.28, 0.15, 0.07, sx * W * 0.36, floorY + 0.82, L * 0.5 + 0.01), TAIL);
    }
    addPart(body, boxGeoAt(0.1, cargoH * 0.86, 0.07, 0, floorY + 0.2 + cargoH * 0.5, L * 0.5 + 0.02), 0x8b867a);
    addPart(lights, boxGeoAt(W * 0.7, 0.12, 0.06, 0, floorY + 0.34, L * 0.5 + 0.02), TAIL);
    addPart(lights, boxGeoAt(W * 0.52, 0.17, 0.06, 0, floorY + 0.2 + cargoH - 0.5, L * 0.5 + 0.04), 0xf0c419);
    addPart(body, boxGeoAt(W * 0.94, 0.16, 0.12, 0, floorY - 0.2, L * 0.5 - 0.05), TRIM);
  }

  if (isMini) {
    wheels.push(
      { x: -(W * 0.5 - 0.12), y: r, z: -L * 0.5 + 0.95 },
      { x: W * 0.5 - 0.12, y: r, z: -L * 0.5 + 0.95 },
      { x: -(W * 0.5 - 0.12), y: r, z: L * 0.5 - 1.05 },
      { x: W * 0.5 - 0.12, y: r, z: L * 0.5 - 1.05 }
    );
  } else {
    wheels.push(
      { x: -(W * 0.5 - 0.18), y: r, z: -L * 0.5 + 1.85 },
      { x: W * 0.5 - 0.18, y: r, z: -L * 0.5 + 1.85 },
      { x: -(W * 0.5 - 0.18), y: r, z: L * 0.5 - 2.35 },
      { x: W * 0.5 - 0.18, y: r, z: L * 0.5 - 2.35 },
      { x: -(W * 0.5 - 0.18), y: r, z: L * 0.5 - 1.15 },
      { x: W * 0.5 - 0.18, y: r, z: L * 0.5 - 1.15 }
    );
  }
}

function buildTwoWheeler(
  isScooter: boolean,
  paintHex: number,
  body: ColoredGeometryPart[],
  glass: THREE.BufferGeometry[],
  lights: ColoredGeometryPart[],
  wheels: WheelPlacement[]
): void {
  const r = isScooter ? 0.27 : 0.31;
  const wheelbase = isScooter ? 1.28 : 1.42;
  const axleF = -wheelbase * 0.5;
  const axleR = wheelbase * 0.5;
  if (isScooter) {
    // Step-through scooter body, front apron, seat, handlebar
    addPart(body, rboxGeoAt(0.52, 0.46, 1.05, 0, 0.58, 0.32, 0.12, 2), paintHex);
    addPart(body, rboxGeoAt(0.58, 0.66, 0.24, 0, 0.7, -0.58, 0.08), paintHex);
    addPart(body, rboxGeoAt(0.44, 0.26, 0.32, 0, 0.4, -0.72, 0.06), paintHex);
    addPart(body, rboxGeoAt(0.4, 0.12, 0.74, 0, 0.86, 0.3, 0.06), 0x1a1c20);
    addPart(body, boxGeoAt(0.56, 0.045, 0.05, 0, 1.12, -0.62), TRIM);
    addPart(body, boxGeoAt(0.06, 0.24, 0.06, 0, 1.0, -0.62), TRIM);
    addPart(lights, rboxGeoAt(0.2, 0.16, 0.08, 0, 0.96, -0.72, 0.03), HEAD);
    addPart(lights, boxGeoAt(0.2, 0.09, 0.05, 0, 0.68, 0.86), TAIL);
    addPart(lights, boxGeoAt(0.2, 0.07, 0.05, 0, 0.76, -0.75), AMBER);
  } else {
    // Motorcycle: frame, fuel tank, seat, engine, headlamp, handlebars
    addPart(body, rboxGeoAt(0.42, 0.34, 0.72, 0, 0.86, -0.16, 0.08, 1), paintHex);
    addPart(body, rboxGeoAt(0.34, 0.14, 0.82, 0, 0.86, 0.42, 0.06), 0x1a1c20);
    addPart(body, boxGeoAt(0.28, 0.36, 0.36, 0, 0.54, 0.02), 0x4b5057);
    addPart(body, boxGeoAt(0.46, 0.05, 0.05, 0, 1.06, -0.62), TRIM);
    addPart(body, boxGeoAt(0.07, 0.42, 0.07, 0, 0.86, -0.62), 0x8c949e);
    addPart(body, boxGeoAt(0.3, 0.07, 0.56, 0, 0.5, 0.42), 0x8c949e);
    addPart(lights, rboxGeoAt(0.2, 0.18, 0.1, 0, 0.9, -0.72, 0.04), HEAD);
    addPart(lights, boxGeoAt(0.18, 0.09, 0.05, 0, 0.78, 0.84), TAIL);
    addPart(lights, boxGeoAt(0.12, 0.08, 0.06, 0, 0.86, -0.76), AMBER);
  }
  // Rider (helmet + torso + arms/legs) reads clearly from chase distance
  const shirt = isScooter ? 0x476b8f : 0x7a3b3b;
  const riderZ = isScooter ? 0.24 : 0.28;
  addPart(body, rboxGeoAt(0.42, 0.56, 0.28, 0, 1.2, riderZ, 0.1), shirt);
  addPart(body, rboxGeoAt(0.2, 0.16, 0.5, -0.28, 1.06, riderZ - 0.24, 0.05), shirt);
  addPart(body, rboxGeoAt(0.2, 0.16, 0.5, 0.28, 1.06, riderZ - 0.24, 0.05), shirt);
  addPart(body, rboxGeoAt(0.3, 0.28, 0.16, 0, 1.0, riderZ + 0.12, 0.06), 0x232a36);
  addPart(body, new THREE.SphereGeometry(0.16, 10, 8).translate(0, 1.62, riderZ - 0.02), 0x1d2128);
  glass.push(new THREE.BoxGeometry(0.2, 0.09, 0.04).translate(0, 1.63, riderZ - 0.16));
  wheels.push(
    { x: 0, y: r, z: axleF },
    { x: 0, y: r, z: axleR }
  );
}

export function buildTrafficProxy(kind: TrafficKind, paintHex: number): THREE.Group {
  const group = new THREE.Group();
  const bodyParts: ColoredGeometryPart[] = [];
  const glassParts: THREE.BufferGeometry[] = [];
  const lightParts: ColoredGeometryPart[] = [];
  const wheels: WheelPlacement[] = [];

  if (kind === 'autoClassic' || kind === 'autoEv') {
    buildAutoRickshaw(kind === 'autoEv', paintHex, bodyParts, glassParts, lightParts, wheels);
    attachProxy(group, kind, bodyParts, glassParts, lightParts, wheels, 0.24);
  } else if (kind === 'hatchback') {
    buildCarLike(1.68, 3.86, bodyParts, glassParts, lightParts, wheels, paintHex, {
      wheelRadius: 0.3,
      hatch: true,
    });
    attachProxy(group, kind, bodyParts, glassParts, lightParts, wheels, 0.3);
  } else if (kind === 'sedan') {
    buildCarLike(1.78, 4.38, bodyParts, glassParts, lightParts, wheels, paintHex, {
      wheelRadius: 0.32,
    });
    attachProxy(group, kind, bodyParts, glassParts, lightParts, wheels, 0.32);
  } else if (kind === 'suv') {
    buildCarLike(1.86, 4.58, bodyParts, glassParts, lightParts, wheels, paintHex, {
      wheelRadius: 0.37,
      suv: true,
    });
    attachProxy(group, kind, bodyParts, glassParts, lightParts, wheels, 0.37);
  } else if (kind === 'bus' || kind === 'privateBus') {
    buildBusLike(kind === 'privateBus', paintHex, bodyParts, glassParts, lightParts, wheels);
    attachProxy(group, kind, bodyParts, glassParts, lightParts, wheels, 0.49);
  } else if (kind === 'truck' || kind === 'miniTruck') {
    buildTruckLike(kind === 'miniTruck', paintHex, bodyParts, glassParts, lightParts, wheels);
    attachProxy(
      group,
      kind,
      bodyParts,
      glassParts,
      lightParts,
      wheels,
      kind === 'miniTruck' ? 0.34 : 0.5
    );
  } else if (kind === 'motorcycle' || kind === 'scooter') {
    buildTwoWheeler(kind === 'scooter', paintHex, bodyParts, glassParts, lightParts, wheels);
    attachProxy(group, kind, bodyParts, glassParts, lightParts, wheels, kind === 'scooter' ? 0.27 : 0.31);
  } else {
    buildCarLike(1.78, 4.38, bodyParts, glassParts, lightParts, wheels, paintHex, {
      wheelRadius: 0.32,
    });
    attachProxy(group, kind, bodyParts, glassParts, lightParts, wheels, 0.32);
  }

  return group;
}

export function buildAiRivalProxy(spec: CarSpec): THREE.Group {
  // Vertex-colored body silhouette + separate reflective glass + lamps keeps rivals at 3 draw calls.
  const group = new THREE.Group();
  const isEv = spec.bodyStyle === 'utkalEv';
  const bodyParts: ColoredGeometryPart[] = [];
  const lightParts: ColoredGeometryPart[] = [];

  addPart(
    bodyParts,
    extrudeAlignedZ(getBodyCoreShape(spec.bodyStyle), spec.widthM * 0.84, 0.06, 0.025, 2),
    spec.paintHex
  );
  addPart(bodyParts, boxGeoAt(spec.widthM * 0.94, 0.18, 0.36, 0, 0.25, spec.lengthM * 0.44), 0x131720);
  addPart(bodyParts, boxGeoAt(spec.widthM * 0.92, 0.05, 0.42, 0, 0.19, -spec.lengthM * 0.44), 0x131720);
  addPart(bodyParts, wheelGeoAt(0.34, 0.26, -spec.widthM * 0.44, 0.34, -spec.wheelbaseM * 0.5), 0x131720);
  addPart(bodyParts, wheelGeoAt(0.34, 0.26, spec.widthM * 0.44, 0.34, -spec.wheelbaseM * 0.5), 0x131720);
  addPart(bodyParts, wheelGeoAt(0.36, 0.31, -spec.widthM * 0.45, 0.36, spec.wheelbaseM * 0.5), 0x131720);
  addPart(bodyParts, wheelGeoAt(0.36, 0.31, spec.widthM * 0.45, 0.36, spec.wheelbaseM * 0.5), 0x131720);

  const canopyShape = getGlassCanopyShape(spec.bodyStyle);
  const glassParts: THREE.BufferGeometry[] = [];
  if (canopyShape) {
    glassParts.push(extrudeAlignedZ(canopyShape, spec.widthM * 0.68, 0.03, 0.015, 1));
  } else {
    addPart(bodyParts, boxGeoAt(spec.widthM * 0.66, 0.28, 0.08, 0, 0.88, -0.6, 0.82), 0x131720);
  }
  if (spec.hasActiveWing) {
    const wy = spec.bodyStyle === 'chilikaTrack' ? 1.15 : 0.96;
    addPart(bodyParts, boxGeoAt(spec.widthM * 0.94, 0.048, 0.34, 0, wy, spec.lengthM * 0.42), 0x1a1e25);
    for (const side of [-1, 1]) {
      addPart(
        bodyParts,
        boxGeoAt(0.04, 0.22, 0.12, side * 0.42, wy - 0.11, spec.lengthM * 0.4),
        0x1a1e25
      );
    }
  }
  if (spec.bodyStyle === 'baystormLmp') {
    addPart(bodyParts, boxGeoAt(0.048, 0.32, 1.4, 0, 0.98, 1.12, 0.16), 0x131720);
  }

  addPart(
    lightParts,
    boxGeoAt(spec.widthM * 0.82, 0.056, 0.08, 0, 0.66, spec.lengthM * 0.48),
    isEv ? 0x9fe8ff : 0xff2233
  );
  addPart(
    lightParts,
    boxGeoAt(spec.widthM * 0.72, 0.055, 0.08, 0, 0.48, -spec.lengthM * 0.48),
    isEv ? 0xc8f6ff : 0xfff0d4
  );

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.3,
    metalness: 0.5,
    envMapIntensity: 1.15,
  });
  const bodyMesh = mergeVertexColoredParts(bodyParts, bodyMat);
  const glassMesh = mergePartGeometries(glassParts, createGlassMat());
  const lightMesh = mergeVertexColoredParts(lightParts, createLightMat());
  if (!bodyMesh || !lightMesh) {
    throw new Error('Failed to build AI rival proxy.');
  }
  if (glassMesh) group.add(bodyMesh, glassMesh, lightMesh);
  else group.add(bodyMesh, lightMesh);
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
  const mesh = mergePartGeometries(
    parts,
    new THREE.MeshBasicMaterial({
      color: 0x2de2ee,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  if (!mesh) {
    throw new Error('Failed to merge ghost shell geometry.');
  }
  mesh.renderOrder = 3;
  return mesh;
}

interface TrafficWheelState {
  mesh: THREE.InstancedMesh;
  radius: number;
  placements: WheelPlacement[];
  spin: number;
  dummy: THREE.Object3D;
  leanScale: number;
  bobPhase: number;
}

/**
 * Spins wheels, adds a visible road-speed suspension bob, rolls bodies through curves and
 * leans two-wheelers / lane-changing vehicles. Allocation-free per frame.
 */
export function animateTrafficVehicle(
  mesh: THREE.Group,
  dt: number,
  speedMps: number,
  curvature = 0,
  lateralVel = 0
): void {
  const state = mesh.userData.trafficWheels as TrafficWheelState | undefined;
  if (!state) return;
  state.spin = (state.spin - (speedMps * dt) / Math.max(0.12, state.radius)) % (Math.PI * 2);
  const dummy = state.dummy;
  const placements = state.placements;
  const spin = state.spin;
  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(spin, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    state.mesh.setMatrixAt(i, dummy.matrix);
  }
  state.mesh.instanceMatrix.needsUpdate = true;

  // Two-frequency suspension bob scaled by kind phase (buses/trucks settle slower).
  const bob =
    Math.sin(state.spin * 2.3 + state.bobPhase) * 0.009 +
    Math.sin(state.spin * 5.1 + state.bobPhase * 1.7) * 0.0035;
  mesh.position.y += bob;

  const isTwoWheeler = state.leanScale > 0.25;
  const curveLean = clamp((curvature * speedMps * speedMps) / 9.81, -1, 1);
  const lean = clamp(
    curveLean * state.leanScale + lateralVel * (isTwoWheeler ? 0.05 : 0.016),
    isTwoWheeler ? -0.3 : -0.085,
    isTwoWheeler ? 0.3 : 0.085
  );
  const yaw = clamp(-lateralVel * (isTwoWheeler ? 0.035 : 0.045), -0.13, 0.13);
  mesh.rotateZ(lean);
  mesh.rotateY(yaw);
}
