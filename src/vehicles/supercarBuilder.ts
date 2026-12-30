import * as THREE from 'three';
import type {
  CarBodyStyle,
  CarCustomization,
  CarSpec,
  PaintFinish,
  RimStyle,
  VehiclePhysicsState,
} from '../core/types';
import {
  extrudeAlignedZ,
  getGlassCanopyShape,
  getLowerBeltY,
  getProfileSlopeAngle,
  getProfileTopY,
  getSideHaunchShape,
} from './carProfile';
import { buildCockpitInterior, type CockpitRig } from './cockpitBuilder';
import { createHeadlightPoolTexture } from '../world/textures';
import { boxGeoAt, mergePartGeometries } from '../utils/geometry';
import { disposeObjectTree } from '../utils/dispose';

export interface SupercarRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  cockpit: CockpitRig;
  frontWheelPivots: THREE.Group[];
  wheelMeshes: THREE.Group[];
  brakeDiscMats: THREE.MeshStandardMaterial[];
  taillightMat: THREE.MeshStandardMaterial;
  activeWing: THREE.Group | null;
  nitroFlames: THREE.Mesh[];
  updateVisuals(state: VehiclePhysicsState, isCockpitView: boolean, nowMs: number): void;
  dispose(): void;
}

function getFinishMaterialProps(finish: PaintFinish): {
  metalness: number;
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  envMapIntensity: number;
} {
  switch (finish) {
    case 'satin':
      return {
        metalness: 0.48,
        roughness: 0.4,
        clearcoat: 1.0,
        clearcoatRoughness: 0.26,
        envMapIntensity: 1.08,
      };
    case 'matte':
      return {
        metalness: 0.24,
        roughness: 0.68,
        clearcoat: 0.85,
        clearcoatRoughness: 0.58,
        envMapIntensity: 0.84,
      };
    case 'gloss':
    default:
      return {
        metalness: 0.68,
        roughness: 0.18,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMapIntensity: 1.36,
      };
  }
}

// Lower monocoque chassis shape capped at beltline across cabin so glass canopy never clips opaque paint
function createDeckCoreShape(style: CarBodyStyle): THREE.Shape {
  const s = new THREE.Shape();
  const zMin = style === 'baystormLmp' ? -2.38 : style === 'spyderRoadster' ? -2.2 : style === 'chilikaTrack' ? -2.18 : -2.3;
  const zMax = style === 'baystormLmp' ? 2.4 : style === 'spyderRoadster' ? 2.22 : style === 'chilikaTrack' ? 2.18 : 2.3;
  const noseY = getProfileTopY(style, zMin + 0.08);
  const frontY = getProfileTopY(style, -1.55);
  const cowlY = style === 'gtrCoupe' ? 0.78 : style === 'baystormLmp' ? 0.68 : 0.74;
  const rearDeckY = style === 'gtrCoupe' ? 0.86 : style === 'baystormLmp' ? 0.72 : 0.82;
  const tailY = getProfileTopY(style, zMax - 0.08);

  s.moveTo(zMin + 0.08, 0.24);
  s.lineTo(zMin + 0.14, noseY);
  s.quadraticCurveTo(-1.82, frontY, -0.96, cowlY);
  if (style === 'spyderRoadster') {
    // Dropped cockpit tub opening between dash cowl and rear bulkhead
    s.lineTo(-0.54, cowlY);
    s.lineTo(-0.42, 0.48);
    s.lineTo(0.56, 0.48);
    s.lineTo(0.84, rearDeckY - 0.04);
  } else {
    s.lineTo(0.92, cowlY + 0.06);
    s.lineTo(1.18, rearDeckY);
  }
  s.lineTo(zMax - 0.12, tailY);
  s.lineTo(zMax, Math.max(0.46, tailY - 0.18));
  s.lineTo(zMax - 0.06, 0.24);
  s.lineTo(zMin + 0.12, 0.21);
  s.closePath();
  return s;
}

function createHoodVentGeo(
  style: CarBodyStyle,
  width: number,
  zCenter: number,
  length: number
): THREE.BufferGeometry {
  const zFront = zCenter - length * 0.5;
  const zBack = zCenter + length * 0.5;
  const yMid = (getProfileTopY(style, zFront) + getProfileTopY(style, zBack)) * 0.5;
  const slope = getProfileSlopeAngle(style, zFront, zBack);
  return boxGeoAt(width, 0.032, length, 0, yMid + 0.016, zCenter, slope);
}

function createDorsalFinGeo(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0.46, 1.06);
  shape.lineTo(1.94, 0.72);
  shape.lineTo(2.14, 0.96);
  shape.lineTo(1.18, 1.12);
  shape.lineTo(0.56, 1.12);
  shape.closePath();
  return extrudeAlignedZ(shape, 0.045, 0.01, 0.008, 1);
}

function createHollowTireGeometry(radius: number, width: number): THREE.BufferGeometry {
  const innerR = radius * 0.69;
  const outerR = radius;
  const hw = width * 0.5;
  const lip = hw * 0.86;
  const shoulder = radius * 0.048;

  // Closed cross-section ring leaving r < innerR completely open so spokes, discs & calipers show clearly!
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(innerR, -lip),
    new THREE.Vector2(innerR + 0.024, -hw * 0.95),
    new THREE.Vector2(outerR - shoulder, -hw),
    new THREE.Vector2(outerR, -hw * 0.78),
    new THREE.Vector2(outerR, hw * 0.78),
    new THREE.Vector2(outerR - shoulder, hw),
    new THREE.Vector2(innerR + 0.024, hw * 0.95),
    new THREE.Vector2(innerR, lip),
    new THREE.Vector2(innerR, -lip),
  ];
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function createWheelAssembly(
  radius: number,
  width: number,
  caliperHex: number,
  rimStyle: RimStyle,
  alloyMat: THREE.MeshStandardMaterial,
  tireMat: THREE.MeshStandardMaterial,
  isLeftSide: boolean
): { pivot: THREE.Group; spinGroup: THREE.Group; discMat: THREE.MeshStandardMaterial } {
  const pivot = new THREE.Group();
  const spinGroup = new THREE.Group();
  const outSign = isLeftSide ? -1 : 1;

  // Hollow tire + recessed dark inner barrel merged into one draw call.
  const barrelGeo = new THREE.CylinderGeometry(radius * 0.675, radius * 0.675, width * 0.78, 22, 1, true);
  barrelGeo.rotateZ(Math.PI / 2);
  const tireMesh = mergePartGeometries(
    [createHollowTireGeometry(radius, width), barrelGeo],
    tireMat,
    { castShadow: true }
  );
  if (tireMesh) spinGroup.add(tireMesh);

  // Forged alloy outer lip + selectable spoke geometry merged into 1 draw call
  const rimParts: THREE.BufferGeometry[] = [];
  const outerLip = new THREE.TorusGeometry(radius * 0.68, radius * 0.052, 8, 24);
  outerLip.rotateY(Math.PI / 2);
  outerLip.translate(outSign * (width * 0.41), 0, 0);
  rimParts.push(outerLip);

  const innerLip = new THREE.TorusGeometry(radius * 0.635, radius * 0.025, 6, 22);
  innerLip.rotateY(Math.PI / 2);
  innerLip.translate(outSign * (width * 0.34), 0, 0);
  rimParts.push(innerLip);

  const spokeX = outSign * (width * 0.37);
  if (rimStyle === 'meshY') {
    for (let i = 0; i < 6; i++) {
      const baseAngle = (i / 6) * Math.PI * 2;
      for (const splay of [-0.24, 0.24]) {
        const sp = new THREE.BoxGeometry(0.026, radius * 0.7, 0.03);
        sp.rotateX(baseAngle + splay);
        sp.translate(
          spokeX,
          Math.cos(baseAngle + splay * 0.5) * radius * 0.34,
          Math.sin(baseAngle + splay * 0.5) * radius * 0.34
        );
        rimParts.push(sp);
      }
    }
  } else if (rimStyle === 'aeroBlade') {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const blade = new THREE.BoxGeometry(0.028, radius * 0.62, 0.11);
      blade.rotateX(a + 0.42);
      blade.translate(spokeX, Math.cos(a) * radius * 0.33, Math.sin(a) * radius * 0.33);
      rimParts.push(blade);
    }
    const aeroRing = new THREE.TorusGeometry(radius * 0.36, radius * 0.036, 6, 20);
    aeroRing.rotateY(Math.PI / 2);
    aeroRing.translate(spokeX + outSign * 0.008, 0, 0);
    rimParts.push(aeroRing);
  } else {
    for (let i = 0; i < 5; i++) {
      const spoke = new THREE.BoxGeometry(0.028, radius * 1.32, 0.042);
      spoke.rotateX((i / 5) * Math.PI);
      spoke.translate(spokeX, 0, 0);
      rimParts.push(spoke);
    }
  }

  const hubCap = new THREE.CylinderGeometry(radius * 0.2, radius * 0.22, 0.045, 12);
  hubCap.rotateZ(Math.PI / 2);
  hubCap.translate(outSign * (width * 0.35), 0, 0);
  rimParts.push(hubCap);

  // Center-lock nut merges into the alloy rim mesh (one fewer draw call per wheel).
  const lockNutGeo = new THREE.CylinderGeometry(radius * 0.115, radius * 0.115, 0.055, 8);
  lockNutGeo.rotateZ(Math.PI / 2);
  lockNutGeo.translate(outSign * (width * 0.39), 0, 0);
  rimParts.push(lockNutGeo);

  const rimMesh = mergePartGeometries(rimParts, alloyMat);
  if (rimMesh) spinGroup.add(rimMesh);

  // Visible brake caliper (disc stays independent for brake-glow animation).
  const caliperMat = new THREE.MeshStandardMaterial({
    color: caliperHex,
    roughness: 0.26,
    metalness: 0.58,
  });

  const discMat = new THREE.MeshStandardMaterial({
    color: 0x454952,
    roughness: 0.38,
    metalness: 0.78,
    emissive: new THREE.Color(0xff4a14),
    emissiveIntensity: 0,
  });
  const disc = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.54, radius * 0.54, 0.038, 22),
    discMat
  );
  disc.rotation.z = Math.PI / 2;
  disc.position.x = outSign * (width * 0.19);
  pivot.add(disc);

  const caliper = new THREE.Mesh(
    new THREE.BoxGeometry(0.095, radius * 0.42, radius * 0.26),
    caliperMat
  );
  caliper.position.set(outSign * (width * 0.24), radius * 0.18, radius * 0.32);
  pivot.add(caliper);

  pivot.add(spinGroup);
  return { pivot, spinGroup, discMat };
}

function createUnderglowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(128, 128, 22, 128, 128, 124);
    g.addColorStop(0.0, 'rgba(255,255,255,0.92)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.52)');
    g.addColorStop(0.75, 'rgba(255,255,255,0.16)');
    g.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createNitroPlasmaTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 128, 0, 0);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.96)');
    grad.addColorStop(0.28, 'rgba(130, 240, 255, 0.85)');
    grad.addColorStop(0.68, 'rgba(38, 148, 255, 0.42)');
    grad.addColorStop(1.0, 'rgba(20, 72, 220, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildSupercar(
  spec: CarSpec,
  customization: CarCustomization,
  carbonMap: THREE.Texture,
  carbonRoughness: THREE.Texture
): SupercarRig {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  const exteriorGroup = new THREE.Group();
  bodyPivot.add(exteriorGroup);
  root.add(bodyPivot);

  const style = spec.bodyStyle;
  const finishProps = getFinishMaterialProps(customization.finish);
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: customization.paintHex,
    ...finishProps,
  });

  const carbonMat = new THREE.MeshPhysicalMaterial({
    map: carbonMap,
    roughnessMap: carbonRoughness,
    metalness: 0.35,
    roughness: 0.36,
    clearcoat: 0.92,
    clearcoatRoughness: 0.14,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x070c16,
    metalness: 0.52,
    roughness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    transparent: true,
    opacity: 0.9,
    envMapIntensity: 1.7,
  });

  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x101319,
    roughness: 0.72,
    metalness: 0.24,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: spec.accentHex,
    roughness: 0.3,
    metalness: 0.62,
  });

  const exhaustMat = new THREE.MeshStandardMaterial({
    color: 0x9aa4b4,
    roughness: 0.24,
    metalness: 0.94,
  });

  const drlColor = spec.isElectric ? 0x6ef0ff : 0xfff3dc;
  const drlMat = new THREE.MeshBasicMaterial({ color: drlColor });

  const taillightMat = new THREE.MeshStandardMaterial({
    color: style === 'utkalEv' ? 0x0c3c52 : 0x6b0b12,
    emissive: new THREE.Color(style === 'utkalEv' ? 0x2de2ff : 0xff1e2d),
    emissiveIntensity: 1.4,
    roughness: 0.18,
  });

  // Collect static exterior body parts by material to collapse draw calls sharply
  const paintParts: THREE.BufferGeometry[] = [];
  const carbonParts: THREE.BufferGeometry[] = [];
  const glassParts: THREE.BufferGeometry[] = [];
  const darkParts: THREE.BufferGeometry[] = [];
  const accentParts: THREE.BufferGeometry[] = [];
  const exhaustParts: THREE.BufferGeometry[] = [];
  const drlParts: THREE.BufferGeometry[] = [];
  const tailParts: THREE.BufferGeometry[] = [];

  // Narrow monocoque core tucked cleanly between tires
  const coreWidth = spec.widthM * 0.65;
  paintParts.push(extrudeAlignedZ(createDeckCoreShape(style), coreWidth, 0.06, 0.025, 2));

  // Sculpted side fenders & rear haunches with circular wheel-arch cutouts (zero wheel clipping!)
  const haunchWidth = 0.25;
  const haunchShape = getSideHaunchShape(style, spec.wheelbaseM, spec.wheelRadiusM);
  const haunchCenterX = coreWidth * 0.5 + haunchWidth * 0.5 + 0.02;
  for (const side of [-1, 1]) {
    const hGeo = extrudeAlignedZ(haunchShape, haunchWidth, 0.042, 0.02, 2);
    hGeo.translate(side * haunchCenterX, 0, 0);
    paintParts.push(hGeo);

    // Side skirts spanning cleanly between front & rear arches
    carbonParts.push(
      boxGeoAt(0.24, 0.065, spec.wheelbaseM - spec.wheelRadiusM * 2.1, side * (spec.widthM * 0.45), 0.21, 0)
    );

    // Recessed dark wheel-well liners tucked cleanly behind tires (never poking through fender top)
    const frontWell = new THREE.CylinderGeometry(
      spec.wheelRadiusM + 0.01,
      spec.wheelRadiusM + 0.01,
      0.24,
      14,
      1,
      true,
      0,
      Math.PI
    );
    frontWell.rotateZ(Math.PI / 2);
    frontWell.translate(side * (spec.widthM * 0.4), spec.wheelRadiusM - 0.01, -spec.wheelbaseM * 0.5);
    darkParts.push(frontWell);

    const rearWell = new THREE.CylinderGeometry(
      spec.wheelRadiusM + 0.014,
      spec.wheelRadiusM + 0.014,
      0.28,
      14,
      1,
      true,
      0,
      Math.PI
    );
    rearWell.rotateZ(Math.PI / 2);
    rearWell.translate(side * (spec.widthM * 0.41), spec.wheelRadiusM, spec.wheelbaseM * 0.5);
    darkParts.push(rearWell);

    // Sculpted side intake recess behind doors (non-EV)
    if (style !== 'utkalEv') {
      const intakeLen = style === 'baystormLmp' ? 1.05 : 0.72;
      darkParts.push(boxGeoAt(0.11, 0.26, intakeLen, side * (coreWidth * 0.5 + 0.08), 0.54, 0.44, 0.06));
      carbonParts.push(
        boxGeoAt(0.06, 0.28, 0.09, side * (spec.widthM * 0.445), 0.55, 0.14, 0, side * -0.22)
      );
    }

    // Tapered speedster rear buttresses flowing off cockpit shoulder
    if (style === 'konarkWedge' || style === 'spyderRoadster') {
      const bShape = new THREE.Shape();
      bShape.moveTo(0.46, style === 'spyderRoadster' ? 0.94 : 0.98);
      bShape.lineTo(1.78, 0.8);
      bShape.lineTo(1.86, 0.74);
      bShape.lineTo(0.46, 0.72);
      bShape.closePath();
      const bGeo = extrudeAlignedZ(bShape, 0.16, 0.025, 0.015, 2);
      bGeo.translate(side * (style === 'spyderRoadster' ? 0.36 : 0.52), 0, 0);
      paintParts.push(bGeo);
    }

    // Crisp dark door panel-gap & fender trim seam lines break up flat monochrome flanks
    darkParts.push(boxGeoAt(0.014, 0.44, 0.022, side * (spec.widthM * 0.492), 0.51, -0.78));
    darkParts.push(boxGeoAt(0.014, 0.42, 0.022, side * (spec.widthM * 0.492), 0.52, 0.24));

    // Aerodynamic wing mirrors anchored on door shoulders (hidden in Cockpit view!)
    darkParts.push(boxGeoAt(0.08, 0.055, 0.05, side * (coreWidth * 0.5 + 0.09), 0.79, -0.58));
    paintParts.push(boxGeoAt(0.18, 0.05, 0.095, side * (spec.widthM * 0.45), 0.82, -0.57, 0, side * -0.18));
  }

  // Smooth sloped extruded glass greenhouse canopy (ZERO boxy Brick!)
  const canopyShape = getGlassCanopyShape(style);
  if (canopyShape) {
    const canopyWidth = style === 'gtrCoupe' ? 1.38 : style === 'baystormLmp' ? 1.24 : 1.3;
    glassParts.push(extrudeAlignedZ(canopyShape, canopyWidth, 0.04, 0.02, 2));

    // Flush contoured carbon / paint roof cap sitting directly on top of canopy curve
    const capFrontZ = style === 'gtrCoupe' ? -0.45 : style === 'baystormLmp' ? -0.25 : -0.32;
    const capBackZ = style === 'baystormLmp' ? 0.76 : 0.68;
    const capZMid = (capFrontZ + capBackZ) * 0.5;
    const capY = (getProfileTopY(style, capFrontZ) + getProfileTopY(style, capBackZ)) * 0.5 + 0.032;
    const capSlope = getProfileSlopeAngle(style, capFrontZ, capBackZ);
    const capGeo = boxGeoAt(canopyWidth * 0.84, 0.042, capBackZ - capFrontZ, 0, capY, capZMid, capSlope);
    if (style === 'utkalEv') paintParts.push(capGeo);
    else carbonParts.push(capGeo);
  } else {
    // Low raked coastal windscreen framed cleanly for Gopalpur Spyder (positive rotX tilts top back +Z)
    glassParts.push(boxGeoAt(1.36, 0.34, 0.04, 0, 0.89, -0.62, 0.84));
    darkParts.push(boxGeoAt(1.4, 0.045, 0.05, 0, 1.01, -0.5, 0.84));
    for (const side of [-1, 1]) {
      darkParts.push(boxGeoAt(0.05, 0.36, 0.05, side * 0.69, 0.89, -0.62, 0.84));
    }
  }

  // Front splitter & nose cooling grille intake tucked cleanly flush with bumper profile
  const noseZ = -(spec.lengthM * 0.482);
  carbonParts.push(
    boxGeoAt(spec.widthM * 0.92, 0.04, style === 'baystormLmp' ? 0.36 : 0.32, 0, 0.2, noseZ + 0.14)
  );
  darkParts.push(boxGeoAt(spec.widthM * 0.72, 0.17, 0.1, 0, 0.32, noseZ + 0.07));

  // Flush front hood vent angled EXACTLY downward toward -Z nose
  if (!spec.isElectric) {
    carbonParts.push(
      createHoodVentGeo(
        style,
        style === 'gtrCoupe' ? 0.66 : 0.78,
        style === 'gtrCoupe' ? -1.48 : -1.42,
        0.78
      )
    );
  }

  // Twin racing pinstripes flanking center hood vent cleanly without clipping carbon mesh
  if (customization.liveryStripe) {
    const frontStart = noseZ + 0.22;
    const frontEnd = -1.04;
    const frontY = (getProfileTopY(style, frontStart) + getProfileTopY(style, frontEnd)) * 0.5 + 0.046;
    const frontSlope = getProfileSlopeAngle(style, frontStart, frontEnd);
    for (const sx of [-0.11, 0.11]) {
      accentParts.push(
        boxGeoAt(0.085, 0.014, frontEnd - frontStart, sx, frontY, (frontStart + frontEnd) * 0.5, frontSlope)
      );
    }
    if (spec.hasRoof) {
      const rFront = -0.3;
      const rBack = 0.66;
      const rY = (getProfileTopY(style, rFront) + getProfileTopY(style, rBack)) * 0.5 + 0.056;
      for (const sx of [-0.11, 0.11]) {
        accentParts.push(
          boxGeoAt(0.085, 0.014, rBack - rFront, sx, rY, (rFront + rBack) * 0.5, getProfileSlopeAngle(style, rFront, rBack))
        );
      }
    }
    const dFront = 0.96;
    const dBack = spec.lengthM * 0.44;
    const dY = (getProfileTopY(style, dFront) + getProfileTopY(style, dBack)) * 0.5 + 0.028;
    for (const sx of [-0.11, 0.11]) {
      accentParts.push(
        boxGeoAt(0.085, 0.014, dBack - dFront, sx, dY, (dFront + dBack) * 0.5, getProfileSlopeAngle(style, dFront, dBack))
      );
    }
  }

  // BayStorm LMP-inspired tapered carbon dorsal shark fin with cyan edge
  if (style === 'baystormLmp') {
    carbonParts.push(createDorsalFinGeo());
    accentParts.push(boxGeoAt(0.054, 0.028, 1.38, 0, 1.07, 1.24, 0.2));
  }

  // Engine bay louvres behind cockpit
  if (!spec.isElectric && spec.hasRoof && style !== 'gtrCoupe') {
    for (let i = 0; i < 4; i++) {
      const lz = 0.98 + i * 0.24;
      const ly = getProfileTopY(style, lz) + 0.018;
      const slope = getProfileSlopeAngle(style, lz - 0.12, lz + 0.12);
      carbonParts.push(boxGeoAt(0.84, 0.024, 0.14, 0, ly, lz, slope));
    }
  }

  // Deep rear diffuser with strakes
  const rearZ = spec.lengthM * 0.48;
  carbonParts.push(boxGeoAt(spec.widthM * 0.9, 0.24, 0.34, 0, 0.27, rearZ - 0.04));
  for (let i = -3; i <= 3; i++) {
    carbonParts.push(boxGeoAt(0.032, 0.22, 0.36, i * 0.24, 0.26, rearZ + 0.04));
  }
  for (const side of [-1, 1]) {
    darkParts.push(boxGeoAt(0.32, 0.2, 0.12, side * 0.72, 0.48, rearZ + 0.02));
  }

  // Exhaust pipes (tucked cleanly clear above diffuser) & dual-layer plasma nitro jets
  const plasmaTex = createNitroPlasmaTexture();
  const innerFlameMat = new THREE.MeshBasicMaterial({
    map: plasmaTex,
    color: 0xe6ffff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const outerFlameMat = new THREE.MeshBasicMaterial({
    map: plasmaTex,
    color: spec.isElectric ? 0x2de2ff : 0x38b6ff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const innerFlameParts: THREE.BufferGeometry[] = [];
  const outerFlameParts: THREE.BufferGeometry[] = [];
  const addNitroJet = (x: number, y: number, zTip: number, scale = 1): void => {
    const innerGeo = new THREE.ConeGeometry(0.052 * scale, 0.88 * scale, 10, 1, true);
    innerGeo.rotateX(Math.PI / 2);
    innerGeo.translate(x, y, zTip + 0.42 * scale);
    innerFlameParts.push(innerGeo);

    const outerGeo = new THREE.ConeGeometry(0.115 * scale, 1.32 * scale, 12, 1, true);
    outerGeo.rotateX(Math.PI / 2);
    outerGeo.translate(x, y, zTip + 0.64 * scale);
    outerFlameParts.push(outerGeo);
  };

  if (spec.hasExhaust) {
    darkParts.push(boxGeoAt(1.22, 0.18, 0.14, 0, 0.45, rearZ + 0.04));
    const tipXs =
      style === 'gtrCoupe'
        ? [-0.58, -0.42, 0.42, 0.58]
        : style === 'chilikaTrack'
          ? [-0.14, 0.14]
          : style === 'baystormLmp'
            ? [-0.26, 0, 0.26]
            : style === 'spyderRoadster'
              ? [-0.32, 0.32]
              : [-0.42, -0.24, 0.24, 0.42];
    for (const x of tipXs) {
      const tip = new THREE.CylinderGeometry(0.052, 0.056, 0.2, 12);
      tip.rotateX(Math.PI / 2);
      tip.translate(x, 0.45, rearZ + 0.09);
      exhaustParts.push(tip);
      addNitroJet(x, 0.45, rearZ + 0.18, style === 'chilikaTrack' ? 1.05 : 0.92);
    }
  } else {
    for (const x of [-0.52, 0.52]) {
      darkParts.push(boxGeoAt(0.24, 0.09, 0.1, x, 0.38, rearZ + 0.06));
      addNitroJet(x, 0.38, rearZ + 0.12, 1.15);
    }
  }

  // All exhaust jets collapse into 2 layer meshes (hidden entirely when nitro/backfire is idle).
  const nitroFlames: THREE.Mesh[] = [];
  const innerFlameMesh = mergePartGeometries(innerFlameParts, innerFlameMat, { keepUvs: true });
  const outerFlameMesh = mergePartGeometries(outerFlameParts, outerFlameMat, { keepUvs: true });
  if (innerFlameMesh) {
    innerFlameMesh.visible = false;
    exteriorGroup.add(innerFlameMesh);
    nitroFlames.push(innerFlameMesh);
  }
  if (outerFlameMesh) {
    outerFlameMesh.visible = false;
    exteriorGroup.add(outerFlameMesh);
    nitroFlames.push(outerFlameMesh);
  }

  // Razor-slim recessed LED headlight blades flush with front nose slope (no pop-up pads)
  const drlZ = noseZ + 0.2;
  const drlY = getProfileTopY(style, drlZ) - 0.01;
  const noseSlope = getProfileSlopeAngle(style, drlZ - 0.12, drlZ + 0.12);
  if (style === 'utkalEv') {
    const evZ = noseZ + 0.18;
    const evY = getProfileTopY(style, evZ) - 0.008;
    const evSlope = getProfileSlopeAngle(style, evZ - 0.08, evZ + 0.08);
    darkParts.push(boxGeoAt(spec.widthM * 0.8, 0.026, 0.09, 0, evY - 0.004, evZ, evSlope));
    drlParts.push(boxGeoAt(spec.widthM * 0.78, 0.016, 0.068, 0, evY + 0.006, evZ - 0.008, evSlope));
  } else {
    for (const side of [-1, 1]) {
      darkParts.push(boxGeoAt(0.4, 0.028, 0.13, side * 0.62, drlY - 0.004, drlZ + 0.01, noseSlope, side * -0.14));
      drlParts.push(boxGeoAt(0.35, 0.018, 0.095, side * 0.62, drlY + 0.006, drlZ - 0.006, noseSlope, side * -0.14));
    }
  }

  // Taillight signatures placed proud of rear fascia so NONE are ever buried
  const tailY = Math.min(0.76, getLowerBeltY(style, rearZ - 0.12) - 0.06);
  const tailZ = rearZ + 0.075;
  if (style === 'gtrCoupe') {
    for (const x of [-0.68, -0.42, 0.42, 0.68]) {
      const housing = new THREE.CylinderGeometry(0.115, 0.115, 0.06, 16);
      housing.rotateX(Math.PI / 2);
      housing.translate(x, tailY, tailZ - 0.015);
      darkParts.push(housing);
      const ring = new THREE.TorusGeometry(0.092, 0.024, 8, 18);
      ring.translate(x, tailY, tailZ + 0.015);
      tailParts.push(ring);
    }
  } else if (style === 'utkalEv' || style === 'chilikaTrack') {
    darkParts.push(boxGeoAt(spec.widthM * 0.88, 0.11, 0.08, 0, tailY, tailZ - 0.015));
    tailParts.push(boxGeoAt(spec.widthM * 0.86, 0.052, 0.07, 0, tailY, tailZ + 0.02));
  } else {
    for (const side of [-1, 1]) {
      darkParts.push(boxGeoAt(0.62, 0.16, 0.08, side * 0.6, tailY, tailZ - 0.015));
      tailParts.push(boxGeoAt(0.54, 0.038, 0.06, side * 0.6, tailY + 0.036, tailZ + 0.02));
      tailParts.push(boxGeoAt(0.44, 0.03, 0.06, side * 0.58, tailY - 0.036, tailZ + 0.02));
      tailParts.push(boxGeoAt(0.044, 0.11, 0.06, side * 0.86, tailY, tailZ + 0.02));
    }
  }
  tailParts.push(boxGeoAt(0.14, 0.05, 0.05, 0, 0.28, rearZ + 0.16));

  // Merge all static exterior body parts by material (dramatically lowers draw calls!)
  const addMerged = (mesh: THREE.Mesh | null): void => {
    if (mesh) exteriorGroup.add(mesh);
  };
  addMerged(mergePartGeometries(paintParts, paintMat, { castShadow: true, receiveShadow: true }));
  addMerged(mergePartGeometries(carbonParts, carbonMat, { keepUvs: true }));
  addMerged(mergePartGeometries(glassParts, glassMat));
  addMerged(mergePartGeometries(darkParts, darkTrimMat));
  addMerged(mergePartGeometries(accentParts, accentMat));
  addMerged(mergePartGeometries(exhaustParts, exhaustMat));
  addMerged(mergePartGeometries(drlParts, drlMat));
  addMerged(mergePartGeometries(tailParts, taillightMat));

  // Animated rear wing with firmly joined pylons and tip endplates
  let activeWing: THREE.Group | null = null;
  if (spec.hasActiveWing) {
    activeWing = new THREE.Group();
    const wingY = style === 'chilikaTrack' ? 1.16 : style === 'baystormLmp' ? 1.05 : 0.94;
    const wingZ = rearZ - 0.16;
    const wingWidth = style === 'chilikaTrack' ? 2.02 : 1.9;
    const deckBaseY = getProfileTopY(style, wingZ - 0.05);
    const pylonH = Math.max(0.18, wingY - deckBaseY + 0.04);

    activeWing.position.set(0, wingY, wingZ);
    // Blade + both pylons share carbonMat; both endplates share accentMat -> 2 calls total.
    const wingCarbonParts: THREE.BufferGeometry[] = [
      boxGeoAt(wingWidth, 0.046, style === 'chilikaTrack' ? 0.4 : 0.34, 0, 0, 0),
    ];
    const wingAccentParts: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      wingAccentParts.push(
        boxGeoAt(0.036, style === 'chilikaTrack' ? 0.28 : 0.2, 0.44, side * (wingWidth * 0.5), 0.02, 0.02)
      );
      wingCarbonParts.push(boxGeoAt(0.046, pylonH, 0.14, side * 0.42, -pylonH * 0.5, -0.04));
    }
    const wingCarbon = mergePartGeometries(wingCarbonParts, carbonMat, {
      keepUvs: true,
      castShadow: true,
    });
    const wingAccent = mergePartGeometries(wingAccentParts, accentMat);
    if (wingCarbon) activeWing.add(wingCarbon);
    if (wingAccent) activeWing.add(wingAccent);
    bodyPivot.add(activeWing);
  } else {
    const ducktail = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.15, 0.24), carbonMat);
    ducktail.position.set(0, getProfileTopY(style, rearZ - 0.14) + 0.06, rearZ - 0.08);
    ducktail.rotation.x = 0.4;
    exteriorGroup.add(ducktail);
  }

  // Flat ground-hugging headlight light pools
  const headlightPoolTex = createHeadlightPoolTexture();
  const poolMat = new THREE.MeshBasicMaterial({
    map: headlightPoolTex,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
  const poolParts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const poolGeo = new THREE.PlaneGeometry(2.35, 11.2);
    poolGeo.rotateX(-Math.PI / 2);
    poolGeo.translate(side * 0.72, 0.055, -7.8);
    poolParts.push(poolGeo);
  }
  const lightPools = mergePartGeometries(poolParts, poolMat, { keepUvs: true });
  if (lightPools) root.add(lightPools);

  // Soft dark contact ground shadow plane
  const contactCanvas = document.createElement('canvas');
  contactCanvas.width = 128;
  contactCanvas.height = 128;
  const cc = contactCanvas.getContext('2d');
  if (cc) {
    const g = cc.createRadialGradient(64, 64, 14, 64, 64, 62);
    g.addColorStop(0, 'rgba(0,0,0,0.68)');
    g.addColorStop(0.65, 'rgba(0,0,0,0.32)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    cc.fillStyle = g;
    cc.fillRect(0, 0, 128, 128);
  }
  const contactTex = new THREE.CanvasTexture(contactCanvas);
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(spec.widthM * 1.24, spec.lengthM * 1.12),
    new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -5,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.04;
  root.add(contactShadow);

  // Stronger vivid neon underglow bounce visible even on the studio turntable
  let underglowTex: THREE.CanvasTexture | null = null;
  if (customization.underglow) {
    underglowTex = createUnderglowTexture();
    const glowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(spec.widthM * 1.72, spec.lengthM * 1.38),
      new THREE.MeshBasicMaterial({
        map: underglowTex,
        color: customization.underglowHex,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -6,
      })
    );
    glowPlane.rotation.x = -Math.PI / 2;
    glowPlane.position.y = 0.032;
    root.add(glowPlane);
  }

  // Per-car RHD cockpit interior + open-top seats/hoops
  const cockpit = buildCockpitInterior(spec, carbonMat, paintMat, spec.accentHex);
  bodyPivot.add(cockpit.group);
  bodyPivot.add(cockpit.openInteriorGroup);
  cockpit.openInteriorGroup.visible = !spec.hasRoof;

  // Four hollow-tire wheel assemblies tucked cleanly under circular wheel-arch cutouts
  const alloyMat = new THREE.MeshStandardMaterial({ color: 0xd0d8e6, roughness: 0.2, metalness: 0.92 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.86, metalness: 0.04 });

  const frontWheelPivots: THREE.Group[] = [];
  const wheelMeshes: THREE.Group[] = [];
  const brakeDiscMats: THREE.MeshStandardMaterial[] = [];

  const halfTrack = spec.widthM * 0.43;
  const frontZ = -(spec.wheelbaseM * 0.5);
  const rearZAxle = spec.wheelbaseM * 0.5;
  const wheelDefs = [
    { x: -halfTrack, y: spec.wheelRadiusM, z: frontZ, isFront: true, isLeft: true },
    { x: halfTrack, y: spec.wheelRadiusM, z: frontZ, isFront: true, isLeft: false },
    { x: -(halfTrack + 0.025), y: spec.wheelRadiusM + 0.015, z: rearZAxle, isFront: false, isLeft: true },
    { x: halfTrack + 0.025, y: spec.wheelRadiusM + 0.015, z: rearZAxle, isFront: false, isLeft: false },
  ];

  for (const w of wheelDefs) {
    const r = w.isFront ? spec.wheelRadiusM : spec.wheelRadiusM + 0.015;
    const width = w.isFront ? 0.28 : 0.33;
    const built = createWheelAssembly(
      r,
      width,
      customization.caliperHex,
      customization.rimStyle,
      alloyMat,
      tireMat,
      w.isLeft
    );
    built.pivot.position.set(w.x, w.y, w.z);
    root.add(built.pivot);
    wheelMeshes.push(built.spinGroup);
    brakeDiscMats.push(built.discMat);
    if (w.isFront) frontWheelPivots.push(built.pivot);
  }

  const baseWingY = activeWing ? activeWing.position.y : 0;

  return {
    root,
    bodyPivot,
    cockpit,
    frontWheelPivots,
    wheelMeshes,
    brakeDiscMats,
    taillightMat,
    activeWing,
    nitroFlames,
    updateVisuals(state, isCockpitView, nowMs) {
      const speedFrac = Math.min(1, Math.hypot(state.vLong, state.vLat) / 92);
      const idleTremor =
        !spec.isElectric && Math.abs(state.vLong) < 1.5 ? Math.sin(nowMs * 0.036) * 0.0035 : 0;
      const aeroSquat = -speedFrac * 0.038;
      const brakeCompress = -Math.max(0, -state.aLong) * 0.0018;
      bodyPivot.rotation.x = state.pitchRad;
      bodyPivot.rotation.z = state.rollRad;
      bodyPivot.position.y =
        aeroSquat +
        brakeCompress +
        idleTremor +
        Math.sin(state.wheelSpinRad * 0.5) * 0.003 +
        state.expansionJointBump * 0.045;

      if (activeWing) {
        const airbrakeTilt = state.brakeGlow > 0.35 ? 0.42 * state.brakeGlow : 0;
        activeWing.position.y = baseWingY + state.wingDeploy * 0.24;
        activeWing.rotation.x = state.wingDeploy * 0.22 + airbrakeTilt;
      }

      exteriorGroup.visible = !isCockpitView;
      cockpit.group.visible = isCockpitView;
      cockpit.openInteriorGroup.visible = !spec.hasRoof || isCockpitView;

      for (const fp of frontWheelPivots) {
        fp.rotation.y = -state.steerAngle;
      }
      for (const wm of wheelMeshes) {
        wm.rotation.x = -state.wheelSpinRad;
      }

      for (const dm of brakeDiscMats) {
        dm.emissiveIntensity = state.brakeGlow * 2.8;
      }
      // Distinct crisp brake intensification & subtle white reverse indication
      if (state.isReversing) {
        taillightMat.emissive.setHex(0xeef6ff);
        taillightMat.emissiveIntensity = 1.65;
      } else {
        taillightMat.emissive.setHex(style === 'utkalEv' ? 0x2de2ff : 0xff1e2d);
        taillightMat.emissiveIntensity = 1.15 + state.brakeGlow * 3.4;
      }

      const isShiftPop = !spec.isElectric && state.shiftCutTimer > 0.02;
      if (state.nitroActive) {
        const flicker = 0.72 + Math.sin(nowMs * 0.05) * 0.28;
        innerFlameMat.color.setHex(0xe6ffff);
        outerFlameMat.color.setHex(spec.isElectric ? 0x2de2ff : 0x38b6ff);
        innerFlameMat.opacity = 0.94 * flicker;
        outerFlameMat.opacity = 0.62 * flicker;
        for (const f of nitroFlames) f.visible = true;
      } else if (isShiftPop) {
        // Quick orange-amber exhaust backfire flash during ICE gear shifts
        innerFlameMat.color.setHex(0xfff0b0);
        outerFlameMat.color.setHex(0xff7722);
        innerFlameMat.opacity = 0.92;
        outerFlameMat.opacity = 0.68;
        for (const f of nitroFlames) f.visible = true;
      } else {
        innerFlameMat.opacity = 0;
        outerFlameMat.opacity = 0;
        for (const f of nitroFlames) f.visible = false;
      }

      if (isCockpitView) {
        cockpit.update(
          state.steerAngle,
          Math.max(0, state.vLong * 3.6),
          state.rpm / Math.max(1, spec.redlineRpm),
          state.gear,
          state.nitro,
          nowMs
        );
      }
    },
    dispose() {
      cockpit.dispose();
      contactTex.dispose();
      headlightPoolTex.dispose();
      plasmaTex.dispose();
      underglowTex?.dispose();
      disposeObjectTree(root, new Set([carbonMap, carbonRoughness]));
    },
  };
}
