import * as THREE from 'three';
import type { SplineSample, SplineTrack, ZoneBoundary } from '../splineTrack';

export function buildOffsetRibbon(
  samples: readonly SplineSample[],
  dLeft: number,
  dRight: number,
  yLeft: number,
  yRight: number,
  uvMeters: number
): THREE.BufferGeometry {
  const n = samples.length;
  const positions = new Float32Array(n * 2 * 3);
  const normals = new Float32Array(n * 2 * 3);
  const uvs = new Float32Array(n * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i < n; i++) {
    const s = samples[i];
    const vi = i * 6;
    positions[vi] = s.position.x + s.right.x * dLeft;
    positions[vi + 1] = s.position.y + yLeft;
    positions[vi + 2] = s.position.z + s.right.z * dLeft;
    positions[vi + 3] = s.position.x + s.right.x * dRight;
    positions[vi + 4] = s.position.y + yRight;
    positions[vi + 5] = s.position.z + s.right.z * dRight;

    normals[vi] = 0;
    normals[vi + 1] = 1;
    normals[vi + 2] = 0;
    normals[vi + 3] = 0;
    normals[vi + 4] = 1;
    normals[vi + 5] = 0;

    const v = s.s / uvMeters;
    const ui = i * 4;
    uvs[ui] = 0;
    uvs[ui + 1] = v;
    uvs[ui + 2] = 1;
    uvs[ui + 3] = v;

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
  return geo;
}

export function getZoneSamples(
  track: SplineTrack,
  boundary: ZoneBoundary,
  margin = 160
): SplineSample[] {
  const start = Math.max(0, boundary.startS - margin);
  const end = Math.min(track.totalLength, boundary.endS + margin);
  return track.getAllSamples().filter((s) => s.s >= start && s.s <= end);
}

export function buildRoadBasisQuat(sample: SplineSample): THREE.Quaternion {
  return new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(sample.right, sample.up, sample.tangent.clone().negate())
  );
}

export function buildSculptedBoatGeometry(): {
  hull: THREE.BufferGeometry;
  canopy: THREE.BufferGeometry;
} {
  // Tapered wooden Odisha nauka hull oriented along Z axis (curved prow/stern)
  const shape = new THREE.Shape();
  shape.moveTo(0, 3.3);
  shape.quadraticCurveTo(1.1, 1.8, 1.05, 0);
  shape.quadraticCurveTo(1.1, -1.8, 0, -3.3);
  shape.quadraticCurveTo(-1.1, -1.8, -1.05, 0);
  shape.quadraticCurveTo(-1.1, 1.8, 0, 3.3);

  const hull = new THREE.ExtrudeGeometry(shape, {
    depth: 0.72,
    bevelEnabled: true,
    bevelThickness: 0.16,
    bevelSize: 0.12,
    bevelSegments: 2,
    curveSegments: 8,
  });
  hull.rotateX(Math.PI / 2);
  hull.translate(0, 0.36, 0);

  const canopy = new THREE.CylinderGeometry(0.95, 0.98, 2.75, 8, 1, false, 0, Math.PI);
  canopy.rotateZ(Math.PI / 2);
  canopy.rotateY(Math.PI / 2);
  canopy.translate(0, 0.42, -0.15);
  return { hull, canopy };
}
