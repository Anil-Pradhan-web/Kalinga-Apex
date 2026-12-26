import * as THREE from 'three';

export function disposeObjectTree(
  root: THREE.Object3D,
  excludeTextures?: ReadonlySet<THREE.Texture>
): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points) {
      if (obj.geometry) geometries.add(obj.geometry);
      const matList = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of matList) {
        if (!mat) continue;
        materials.add(mat);
        collectMaterialTextures(mat, textures);
      }
    }
  });

  for (const tex of textures) {
    if (excludeTextures?.has(tex)) continue;
    tex.dispose();
  }
  for (const mat of materials) mat.dispose();
  for (const geo of geometries) geo.dispose();
}

function collectMaterialTextures(mat: THREE.Material, out: Set<THREE.Texture>): void {
  const record = mat as unknown as Record<string, unknown>;
  for (const value of Object.values(record)) {
    if (value instanceof THREE.Texture) {
      out.add(value);
    }
  }
}
