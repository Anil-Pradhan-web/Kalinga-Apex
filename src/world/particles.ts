import * as THREE from 'three';
import { createSoftPuffTexture } from './textures';

interface ParticleSlot {
  active: boolean;
  age: number;
  maxAge: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  baseScale: number;
  baseColor: THREE.Color;
}

const PUFF_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vAlpha = aAlpha;
    vColor = aColor;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp(aSize * (340.0 / max(1.0, -mvPos.z)), 0.0, 96.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const PUFF_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vec4 tex = texture2D(uMap, gl_PointCoord);
    float alpha = tex.a * vAlpha;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(vColor * tex.rgb, alpha);
  }
`;

// Camera-facing soft radial billowing cloud puffs in ONE draw call (zero hard polygon hexagons!)
export class ParticlePool {
  readonly mesh: THREE.Points;
  private readonly slots: ParticleSlot[] = [];
  private readonly positions: Float32Array;
  private readonly sizes: Float32Array;
  private readonly alphas: Float32Array;
  private readonly colors: Float32Array;
  private readonly puffTex: THREE.CanvasTexture;
  private readonly positionAttr: THREE.BufferAttribute;
  private readonly sizeAttr: THREE.BufferAttribute;
  private readonly alphaAttr: THREE.BufferAttribute;
  private readonly colorAttr: THREE.BufferAttribute;
  private cursor = 0;
  private activeCount: number;

  constructor(maxCount: number) {
    const capacity = Math.max(1, Math.floor(maxCount));
    this.positions = new Float32Array(capacity * 3);
    this.sizes = new Float32Array(capacity);
    this.alphas = new Float32Array(capacity);
    this.colors = new Float32Array(capacity * 3);
    this.activeCount = capacity;

    const geo = new THREE.BufferGeometry();
    this.positionAttr = new THREE.BufferAttribute(this.positions, 3);
    this.sizeAttr = new THREE.BufferAttribute(this.sizes, 1);
    this.alphaAttr = new THREE.BufferAttribute(this.alphas, 1);
    this.colorAttr = new THREE.BufferAttribute(this.colors, 3);
    geo.setAttribute('position', this.positionAttr);
    geo.setAttribute('aSize', this.sizeAttr);
    geo.setAttribute('aAlpha', this.alphaAttr);
    geo.setAttribute('aColor', this.colorAttr);

    this.puffTex = createSoftPuffTexture();
    const mat = new THREE.ShaderMaterial({
      vertexShader: PUFF_VERT,
      fragmentShader: PUFF_FRAG,
      uniforms: { uMap: { value: this.puffTex } },
      transparent: true,
      depthWrite: false,
    });

    this.mesh = new THREE.Points(geo, mat);
    this.mesh.frustumCulled = false;
    geo.setDrawRange(0, capacity);

    for (let i = 0; i < capacity; i++) {
      this.slots.push({
        active: false,
        age: 0,
        maxAge: 0.6,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        baseScale: 1,
        baseColor: new THREE.Color(0xd8dde6),
      });
    }
  }

  get capacity(): number {
    return this.slots.length;
  }

  get activeBudget(): number {
    return this.activeCount;
  }

  /** Retunes the active particle budget without reallocating buffers or draw calls. */
  setActiveCount(count: number): void {
    const next = Math.max(1, Math.min(this.slots.length, Math.floor(count)));
    if (next === this.activeCount) return;
    let changed = false;
    for (let i = next; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (slot.active) {
        slot.active = false;
        changed = true;
      }
      if (this.alphas[i] !== 0 || this.sizes[i] !== 0) {
        this.alphas[i] = 0;
        this.sizes[i] = 0;
        changed = true;
      }
    }
    this.activeCount = next;
    this.mesh.geometry.setDrawRange(0, next);
    if (this.cursor >= next) this.cursor = 0;
    if (changed) {
      this.alphaAttr.needsUpdate = true;
      this.sizeAttr.needsUpdate = true;
    }
  }

  emit(position: THREE.Vector3, velocity: THREE.Vector3, colorHex: number, scale = 1.0, maxAge = 0.65): void {
    const idx = this.cursor;
    this.cursor = (this.cursor + 1) % this.activeCount;
    const slot = this.slots[idx];
    slot.active = true;
    slot.age = 0;
    slot.maxAge = maxAge;
    slot.pos.copy(position);
    slot.vel.copy(velocity);
    slot.baseScale = scale;
    slot.baseColor.setHex(colorHex);

    const ci = idx * 3;
    this.colors[ci] = slot.baseColor.r;
    this.colors[ci + 1] = slot.baseColor.g;
    this.colors[ci + 2] = slot.baseColor.b;
    this.colorAttr.needsUpdate = true;
  }

  update(dt: number): void {
    let anyChanged = false;
    for (let i = 0; i < this.activeCount; i++) {
      const slot = this.slots[i];
      if (!slot.active) continue;
      anyChanged = true;
      slot.age += dt;
      if (slot.age >= slot.maxAge) {
        slot.active = false;
        this.alphas[i] = 0;
        this.sizes[i] = 0;
        continue;
      }
      slot.pos.addScaledVector(slot.vel, dt);
      slot.vel.multiplyScalar(0.95);
      const t = slot.age / slot.maxAge;
      const pi = i * 3;
      this.positions[pi] = slot.pos.x;
      this.positions[pi + 1] = slot.pos.y;
      this.positions[pi + 2] = slot.pos.z;
      this.sizes[i] = slot.baseScale * (0.9 + t * 2.6);
      this.alphas[i] = Math.sin(Math.min(1, t * 4.5) * Math.PI * 0.5) * (1 - t) * 0.44;
    }
    if (anyChanged) {
      this.positionAttr.needsUpdate = true;
      this.sizeAttr.needsUpdate = true;
      this.alphaAttr.needsUpdate = true;
    }
  }

  dispose(): void {
    this.puffTex.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
