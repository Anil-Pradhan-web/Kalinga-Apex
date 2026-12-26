import * as THREE from 'three';
import type { CarBodyStyle } from '../core/types';

export interface ProfilePt {
  z: number;
  y: number;
}

const UPPER_PROFILES: Record<CarBodyStyle, readonly ProfilePt[]> = {
  konarkWedge: [
    { z: -2.32, y: 0.32 },
    { z: -2.14, y: 0.49 },
    { z: -1.52, y: 0.65 },
    { z: -1.04, y: 0.74 },
    { z: -0.44, y: 1.07 },
    { z: 0.14, y: 1.13 },
    { z: 0.74, y: 1.04 },
    { z: 1.66, y: 0.83 },
    { z: 2.26, y: 0.75 },
    { z: 2.34, y: 0.56 },
  ],
  gtrCoupe: [
    { z: -2.3, y: 0.32 },
    { z: -2.16, y: 0.57 },
    { z: -1.14, y: 0.75 },
    { z: -0.58, y: 1.24 },
    { z: 0.18, y: 1.29 },
    { z: 0.86, y: 1.21 },
    { z: 1.72, y: 0.87 },
    { z: 2.26, y: 0.81 },
    { z: 2.32, y: 0.6 },
  ],
  spyderRoadster: [
    { z: -2.22, y: 0.31 },
    { z: -2.04, y: 0.52 },
    { z: -1.42, y: 0.65 },
    { z: -0.84, y: 0.73 },
    { z: -0.56, y: 0.73 },
    { z: -0.34, y: 0.58 },
    { z: 0.58, y: 0.6 },
    { z: 0.92, y: 0.81 },
    { z: 1.82, y: 0.77 },
    { z: 2.22, y: 0.7 },
    { z: 2.26, y: 0.52 },
  ],
  chilikaTrack: [
    { z: -2.22, y: 0.3 },
    { z: -2.02, y: 0.53 },
    { z: -1.42, y: 0.68 },
    { z: -0.9, y: 0.75 },
    { z: -0.34, y: 1.15 },
    { z: 0.24, y: 1.19 },
    { z: 0.94, y: 1.04 },
    { z: 1.88, y: 0.8 },
    { z: 2.2, y: 0.74 },
    { z: 2.24, y: 0.54 },
  ],
  baystormLmp: [
    { z: -2.4, y: 0.28 },
    { z: -2.18, y: 0.44 },
    { z: -1.52, y: 0.59 },
    { z: -0.98, y: 0.68 },
    { z: -0.38, y: 1.03 },
    { z: 0.22, y: 1.09 },
    { z: 0.88, y: 0.92 },
    { z: 1.98, y: 0.69 },
    { z: 2.4, y: 0.61 },
    { z: 2.44, y: 0.46 },
  ],
  utkalEv: [
    { z: -2.32, y: 0.31 },
    { z: -2.16, y: 0.5 },
    { z: -1.48, y: 0.66 },
    { z: -0.84, y: 0.77 },
    { z: -0.22, y: 1.08 },
    { z: 0.4, y: 1.11 },
    { z: 1.18, y: 0.93 },
    { z: 2.22, y: 0.73 },
    { z: 2.34, y: 0.52 },
  ],
};

// Lower body beltline smoothly hugging the upper nose/deck curve (subtle muscular haunches, no deep hood trench)
const SHOULDER_BELT: Record<CarBodyStyle, readonly ProfilePt[]> = {
  konarkWedge: [
    { z: -2.26, y: 0.42 },
    { z: -1.8, y: 0.59 },
    { z: -1.36, y: 0.72 },
    { z: -0.92, y: 0.71 },
    { z: 0.36, y: 0.72 },
    { z: 0.94, y: 0.79 },
    { z: 1.38, y: 0.85 },
    { z: 1.92, y: 0.8 },
    { z: 2.24, y: 0.73 },
  ],
  gtrCoupe: [
    { z: -2.24, y: 0.48 },
    { z: -1.8, y: 0.67 },
    { z: -1.38, y: 0.78 },
    { z: -0.88, y: 0.76 },
    { z: 0.35, y: 0.78 },
    { z: 0.96, y: 0.84 },
    { z: 1.4, y: 0.89 },
    { z: 1.94, y: 0.84 },
    { z: 2.24, y: 0.78 },
  ],
  spyderRoadster: [
    { z: -2.18, y: 0.45 },
    { z: -1.72, y: 0.61 },
    { z: -1.32, y: 0.72 },
    { z: -0.88, y: 0.69 },
    { z: 0.4, y: 0.7 },
    { z: 0.92, y: 0.77 },
    { z: 1.35, y: 0.82 },
    { z: 1.88, y: 0.76 },
    { z: 2.18, y: 0.69 },
  ],
  chilikaTrack: [
    { z: -2.16, y: 0.44 },
    { z: -1.68, y: 0.63 },
    { z: -1.26, y: 0.75 },
    { z: -0.82, y: 0.72 },
    { z: 0.36, y: 0.74 },
    { z: 0.86, y: 0.82 },
    { z: 1.28, y: 0.87 },
    { z: 1.82, y: 0.79 },
    { z: 2.14, y: 0.73 },
  ],
  baystormLmp: [
    { z: -2.34, y: 0.38 },
    { z: -1.86, y: 0.57 },
    { z: -1.42, y: 0.72 },
    { z: -0.92, y: 0.65 },
    { z: 0.35, y: 0.66 },
    { z: 0.96, y: 0.74 },
    { z: 1.42, y: 0.8 },
    { z: 2.02, y: 0.7 },
    { z: 2.36, y: 0.61 },
  ],
  utkalEv: [
    { z: -2.26, y: 0.43 },
    { z: -1.78, y: 0.61 },
    { z: -1.36, y: 0.74 },
    { z: -0.88, y: 0.72 },
    { z: 0.35, y: 0.73 },
    { z: 0.92, y: 0.79 },
    { z: 1.38, y: 0.83 },
    { z: 1.9, y: 0.77 },
    { z: 2.26, y: 0.71 },
  ],
};

// Low sleek central monocoque spine (excludes greenhouse dome so beveled glass canopy sits flush)
export function getBodyCoreShape(style: CarBodyStyle): THREE.Shape {
  const pts = UPPER_PROFILES[style];
  const shape = new THREE.Shape();
  shape.moveTo(pts[0].z, 0.22);
  for (const pt of pts) {
    shape.lineTo(pt.z, pt.y);
  }
  shape.lineTo(pts[pts.length - 1].z - 0.04, 0.24);
  shape.lineTo(pts[0].z + 0.14, 0.22);
  shape.closePath();
  return shape;
}

// Sculpted side fender & rear haunch extrusion with REAL circular wheel-arch cutouts
export function getSideHaunchShape(
  style: CarBodyStyle,
  wheelbaseM: number,
  wheelRadiusM: number
): THREE.Shape {
  const belt = SHOULDER_BELT[style];
  const frontAxle = -wheelbaseM * 0.5;
  const rearAxle = wheelbaseM * 0.5;
  const frontArchR = wheelRadiusM + 0.068;
  const rearArchR = wheelRadiusM + 0.08;
  const archBaseY = 0.22;

  const shape = new THREE.Shape();
  shape.moveTo(belt[0].z, archBaseY + 0.02);

  // Follow top curved fender/beltline from nose (-Z) to tail (+Z)
  for (const pt of belt) {
    shape.lineTo(pt.z, pt.y);
  }

  // Drop down rear fascia to rear bumper bottom, sweep forward cutting rear circular arch
  shape.lineTo(belt[belt.length - 1].z, archBaseY + 0.04);
  const rearRightEdge = rearAxle + rearArchR;
  shape.lineTo(Math.min(belt[belt.length - 1].z - 0.05, rearRightEdge), archBaseY + 0.02);
  shape.absarc(rearAxle, wheelRadiusM + 0.015, rearArchR, 0.05, Math.PI - 0.05, false);

  // Lower rocker skirt connecting rear arch cleanly to front arch
  const frontRightEdge = frontAxle + frontArchR;
  shape.lineTo(frontRightEdge, archBaseY);
  shape.absarc(frontAxle, wheelRadiusM, frontArchR, 0.05, Math.PI - 0.05, false);

  // Finish along nose bottom back to start
  shape.lineTo(belt[0].z, archBaseY + 0.02);
  shape.closePath();
  return shape;
}

// Smooth tapered glass canopy silhouette fitted cleanly inside cabin zone
export function getGlassCanopyShape(style: CarBodyStyle): THREE.Shape | null {
  if (style === 'spyderRoadster') return null;
  const s = new THREE.Shape();
  if (style === 'gtrCoupe') {
    s.moveTo(-1.08, 0.78);
    s.lineTo(-0.56, 1.24);
    s.quadraticCurveTo(0.18, 1.32, 0.86, 1.22);
    s.lineTo(1.56, 0.86);
    s.lineTo(-1.08, 0.78);
  } else if (style === 'chilikaTrack') {
    s.moveTo(-0.88, 0.76);
    s.lineTo(-0.34, 1.17);
    s.quadraticCurveTo(0.24, 1.22, 0.92, 1.07);
    s.lineTo(1.62, 0.84);
    s.lineTo(-0.88, 0.76);
  } else if (style === 'baystormLmp') {
    s.moveTo(-0.96, 0.69);
    s.lineTo(-0.36, 1.05);
    s.quadraticCurveTo(0.22, 1.12, 0.88, 0.93);
    s.lineTo(1.36, 0.78);
    s.lineTo(-0.96, 0.69);
  } else if (style === 'utkalEv') {
    s.moveTo(-0.86, 0.77);
    s.lineTo(-0.22, 1.1);
    s.quadraticCurveTo(0.42, 1.15, 1.22, 0.94);
    s.lineTo(1.76, 0.78);
    s.lineTo(-0.86, 0.77);
  } else {
    s.moveTo(-1.02, 0.75);
    s.lineTo(-0.42, 1.09);
    s.quadraticCurveTo(0.14, 1.16, 0.74, 1.05);
    s.lineTo(1.32, 0.87);
    s.lineTo(-1.02, 0.75);
  }
  s.closePath();
  return s;
}

export function getProfileTopY(style: CarBodyStyle, z: number): number {
  const pts = UPPER_PROFILES[style];
  if (z <= pts[0].z) return pts[0].y;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (z >= a.z && z <= b.z) {
      const t = (z - a.z) / Math.max(0.0001, b.z - a.z);
      return a.y + (b.y - a.y) * t;
    }
  }
  return pts[pts.length - 1].y;
}

// Positive rotation.x raises -Z (front); negative rotation.x lowers -Z (front).
export function getProfileSlopeAngle(style: CarBodyStyle, zFront: number, zBack: number): number {
  const yFront = getProfileTopY(style, zFront);
  const yBack = getProfileTopY(style, zBack);
  return Math.atan2(yFront - yBack, Math.max(0.001, zBack - zFront));
}

export function extrudeAlignedZ(
  shape: THREE.Shape,
  width: number,
  bevelThickness: number,
  bevelSize: number,
  bevelSegments: number
): THREE.BufferGeometry {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: bevelThickness > 0,
    bevelThickness,
    bevelSize,
    bevelSegments,
    curveSegments: 12,
  });
  // Center ONLY along extrusion axis (Z -> X after rotateY(-pi/2)), preserving exact (z, y) coordinates!
  geo.translate(0, 0, -width * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

export function getLowerBeltY(style: CarBodyStyle, z: number): number {
  const pts = SHOULDER_BELT[style];
  if (z <= pts[0].z) return pts[0].y;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (z >= a.z && z <= b.z) {
      const t = (z - a.z) / Math.max(0.0001, b.z - a.z);
      return a.y + (b.y - a.y) * t;
    }
  }
  return pts[pts.length - 1].y;
}
