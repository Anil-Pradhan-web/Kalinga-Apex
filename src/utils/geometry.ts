import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export function prepGeometryForMerge(
  geo: THREE.BufferGeometry,
  keepUvs = false
): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo.clone();
  if (!nonIndexed.getAttribute('normal')) {
    nonIndexed.computeVertexNormals();
  }
  if (!keepUvs && nonIndexed.getAttribute('uv')) {
    nonIndexed.deleteAttribute('uv');
  } else if (keepUvs && !nonIndexed.getAttribute('uv')) {
    const count = nonIndexed.getAttribute('position').count;
    nonIndexed.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  if (nonIndexed.getAttribute('uv1')) nonIndexed.deleteAttribute('uv1');
  if (nonIndexed.getAttribute('color')) nonIndexed.deleteAttribute('color');
  return nonIndexed;
}

export function mergePartGeometries(
  parts: THREE.BufferGeometry[],
  material: THREE.Material,
  options?: { keepUvs?: boolean; castShadow?: boolean; receiveShadow?: boolean }
): THREE.Mesh | null {
  if (parts.length === 0) return null;
  const keepUvs = options?.keepUvs ?? false;
  const prepared = parts.map((p) => prepGeometryForMerge(p, keepUvs));
  for (const p of parts) p.dispose();
  const merged = mergeGeometries(prepared, false);
  for (const p of prepared) p.dispose();
  if (!merged) return null;
  const mesh = new THREE.Mesh(merged, material);
  mesh.castShadow = options?.castShadow ?? false;
  mesh.receiveShadow = options?.receiveShadow ?? false;
  return mesh;
}

export interface ColoredGeometryPart {
  geometry: THREE.BufferGeometry;
  color: number;
}

/**
 * Merges parts that use distinct flat colors into one geometry with a vertex-color
 * attribute, allowing one shared vertex-colored material and a single draw call.
 * Consumes (disposes) the input geometries, matching mergePartGeometries semantics.
 */
export function mergeVertexColoredParts(
  parts: readonly ColoredGeometryPart[],
  material: THREE.Material,
  options?: { castShadow?: boolean; receiveShadow?: boolean }
): THREE.Mesh | null {
  if (parts.length === 0) return null;
  const prepared: THREE.BufferGeometry[] = [];
  const tmpColor = new THREE.Color();
  for (const part of parts) {
    const geo = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    if (geo.getAttribute('uv')) geo.deleteAttribute('uv');
    if (geo.getAttribute('uv1')) geo.deleteAttribute('uv1');
    if (geo.getAttribute('color')) geo.deleteAttribute('color');
    const count = geo.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    tmpColor.setHex(part.color);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    prepared.push(geo);
  }
  for (const part of parts) part.geometry.dispose();
  const merged = mergeGeometries(prepared, false);
  for (const geo of prepared) geo.dispose();
  if (!merged) return null;
  const mesh = new THREE.Mesh(merged, material);
  mesh.castShadow = options?.castShadow ?? false;
  mesh.receiveShadow = options?.receiveShadow ?? false;
  return mesh;
}

export function boxGeoAt(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rotX = 0,
  rotY = 0,
  rotZ = 0
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  if (rotX !== 0 || rotY !== 0 || rotZ !== 0) {
    geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rotX, rotY, rotZ)));
  }
  geo.translate(x, y, z);
  return geo;
}

export function segmentBoxBetween(
  a: THREE.Vector3,
  b: THREE.Vector3,
  thicknessX: number,
  thicknessZ: number
): THREE.BufferGeometry {
  const delta = new THREE.Vector3().subVectors(b, a);
  const length = delta.length();
  const geo = new THREE.BoxGeometry(thicknessX, length, thicknessZ);
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    delta.normalize()
  );
  const mat = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
  geo.applyMatrix4(mat);
  return geo;
}
