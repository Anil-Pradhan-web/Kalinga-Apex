import * as THREE from 'three';
import type { CarCustomization, CarSpec } from '../core/types';
import { buildSupercar, type SupercarRig } from './supercarBuilder';
import { clamp, damp } from '../utils/math';
import { disposeObjectTree } from '../utils/dispose';

export class GarageStage {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  private readonly turntable: THREE.Group;
  private readonly sharedCarbonMap: THREE.Texture;
  private readonly sharedCarbonRoughness: THREE.Texture;
  private readonly keyLight: THREE.DirectionalLight;
  private shadowMapSize = 1024;
  private shadowsEnabled = true;

  private activeRig: SupercarRig | null = null;
  private orbitYaw = 2.48;
  private targetYaw = 2.48;
  private orbitPitch = 0.22;
  private targetPitch = 0.22;
  private orbitDist = 6.55;
  private targetDist = 6.55;
  private dragging = false;
  private lastDragX = 0;
  private lastDragY = 0;
  private idleDelaySec = 0;
  private attachedEl: HTMLElement | null = null;
  private viewportW = 1280;
  private viewportH = 720;
  private readonly activePointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;

  constructor(
    neutralEnvMap: THREE.Texture,
    carbonMap: THREE.Texture,
    carbonRoughness: THREE.Texture,
    aspect: number
  ) {
    this.sharedCarbonMap = carbonMap;
    this.sharedCarbonRoughness = carbonRoughness;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x090e18);
    this.scene.fog = new THREE.FogExp2(0x090e18, 0.032);
    // Reuse startup PMREMGenerator environment texture (zero runtime re-bakes).
    this.scene.environment = neutralEnvMap;

    this.camera = new THREE.PerspectiveCamera(40, aspect, 0.42, 60);

    const hemi = new THREE.HemisphereLight(0xc2dcff, 0x10141c, 0.85);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff4e2, 2.55);
    keyLight.position.set(6, 9, -6);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 26;
    keyLight.shadow.camera.left = -5;
    keyLight.shadow.camera.right = 5;
    keyLight.shadow.camera.top = 5;
    keyLight.shadow.camera.bottom = -5;
    keyLight.shadow.bias = -0.0005;
    this.keyLight = keyLight;
    this.scene.add(keyLight);

    const rimCyan = new THREE.DirectionalLight(0x47d4ff, 1.15);
    rimCyan.position.set(-7, 4, 5);
    this.scene.add(rimCyan);

    const rimAmber = new THREE.DirectionalLight(0xffa042, 1.0);
    rimAmber.position.set(7, 3, 5);
    this.scene.add(rimAmber);

    // Dark matte showroom floor so paint reflections and neon underglow pop vividly
    const studioFloor = new THREE.Mesh(
      new THREE.CircleGeometry(28, 48),
      new THREE.MeshStandardMaterial({
        color: 0x0a0f18,
        roughness: 0.42,
        metalness: 0.38,
      })
    );
    studioFloor.rotation.x = -Math.PI / 2;
    studioFloor.position.y = -0.02;
    studioFloor.receiveShadow = true;
    this.scene.add(studioFloor);

    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry(18, 18, 12, 36, 1, true),
      new THREE.MeshStandardMaterial({
        color: 0x0d1322,
        roughness: 0.88,
        metalness: 0.08,
        side: THREE.BackSide,
      })
    );
    wall.position.y = 5.5;
    this.scene.add(wall);

    const ceilingLightMat = new THREE.MeshBasicMaterial({ color: 0xe6f2ff });
    for (const z of [-2.4, 2.4]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 0.44), ceilingLightMat);
      strip.rotation.x = Math.PI / 2;
      strip.position.set(0, 5.4, z);
      this.scene.add(strip);
    }

    // Subtle dark satin turntable deck with restrained LED trim so underglow dominates underneath
    this.turntable = new THREE.Group();
    const deck = new THREE.Mesh(
      new THREE.CylinderGeometry(3.45, 3.62, 0.14, 48),
      new THREE.MeshStandardMaterial({
        color: 0x101520,
        roughness: 0.36,
        metalness: 0.52,
      })
    );
    deck.position.y = -0.07;
    deck.receiveShadow = true;
    this.turntable.add(deck);

    const ringGlow = new THREE.Mesh(
      new THREE.TorusGeometry(3.52, 0.02, 8, 64),
      new THREE.MeshBasicMaterial({ color: 0x1b7c96 })
    );
    ringGlow.rotation.x = Math.PI / 2;
    ringGlow.position.y = 0.01;
    this.turntable.add(ringGlow);

    const innerTick = new THREE.Mesh(
      new THREE.TorusGeometry(2.92, 0.01, 6, 48),
      new THREE.MeshBasicMaterial({ color: 0x8f5b22 })
    );
    innerTick.rotation.x = Math.PI / 2;
    innerTick.position.y = 0.012;
    this.turntable.add(innerTick);

    this.scene.add(this.turntable);
  }

  attachOrbitTarget(element: HTMLElement): void {
    this.detachOrbitTarget();
    this.attachedEl = element;
    element.addEventListener('pointerdown', this.handlePointerDown);
    element.addEventListener('pointermove', this.handlePointerMove);
    element.addEventListener('pointerup', this.handlePointerUp);
    element.addEventListener('pointercancel', this.handlePointerUp);
    element.addEventListener('wheel', this.handleWheel, { passive: false });
  }

  detachOrbitTarget(): void {
    if (!this.attachedEl) return;
    this.attachedEl.removeEventListener('pointerdown', this.handlePointerDown);
    this.attachedEl.removeEventListener('pointermove', this.handlePointerMove);
    this.attachedEl.removeEventListener('pointerup', this.handlePointerUp);
    this.attachedEl.removeEventListener('pointercancel', this.handlePointerUp);
    this.attachedEl.removeEventListener('wheel', this.handleWheel);
    this.attachedEl = null;
    this.dragging = false;
    this.activePointers.clear();
    this.lastPinchDist = 0;
  }

  showCar(spec: CarSpec, customization: CarCustomization): void {
    if (this.activeRig) {
      this.turntable.remove(this.activeRig.root);
      this.activeRig.dispose();
      this.activeRig = null;
    }
    const rig = buildSupercar(spec, customization, this.sharedCarbonMap, this.sharedCarbonRoughness);
    rig.root.position.set(0, 0.01, 0);
    rig.cockpit.group.visible = false;
    rig.cockpit.openInteriorGroup.visible = !spec.hasRoof;
    this.turntable.add(rig.root);
    this.activeRig = rig;
  }

  resize(width: number, height: number): void {
    this.viewportW = Math.max(1, width);
    this.viewportH = Math.max(1, height);
    this.camera.aspect = Math.max(0.5, this.viewportW / this.viewportH);
    this.camera.updateProjectionMatrix();
  }

  /** Applies active quality preset to showroom shadows without rebuilding the stage. */
  setQuality(shadowsEnabled: boolean, shadowMapSize: number): void {
    const nextSize = Math.max(256, Math.floor(shadowMapSize));
    if (this.shadowsEnabled === shadowsEnabled && this.shadowMapSize === nextSize) return;
    this.shadowsEnabled = shadowsEnabled;
    this.shadowMapSize = nextSize;
    this.keyLight.castShadow = shadowsEnabled;
    if (this.keyLight.shadow.mapSize.x !== nextSize) {
      this.keyLight.shadow.mapSize.set(nextSize, nextSize);
      this.keyLight.shadow.map?.dispose();
      this.keyLight.shadow.map = null;
    }
  }

  update(dt: number): void {
    if (!this.dragging) {
      this.idleDelaySec = Math.max(0, this.idleDelaySec - dt);
      if (this.idleDelaySec === 0) {
        this.targetYaw += dt * 0.22;
      }
    }

    this.orbitYaw = damp(this.orbitYaw, this.targetYaw, 8.5, dt);
    this.orbitPitch = damp(this.orbitPitch, this.targetPitch, 8.5, dt);
    this.orbitDist = damp(this.orbitDist, this.targetDist, 8.5, dt);

    const cosP = Math.cos(this.orbitPitch);
    const camX = Math.sin(this.orbitYaw) * cosP * this.orbitDist;
    const camZ = Math.cos(this.orbitYaw) * cosP * this.orbitDist;
    const camY = Math.max(0.75, 0.6 + Math.sin(this.orbitPitch) * this.orbitDist);

    // Offset look target along CAMERA-LOCAL RIGHT vector so car stays dead-center in open area left of drawer at every angle!
    const drawerPx = Math.min(368, this.viewportW * 0.42);
    const drawerFraction = clamp(drawerPx / Math.max(1, this.viewportW), 0.16, 0.46);
    const halfFovRad = THREE.MathUtils.degToRad(this.camera.fov * 0.5);
    const visibleHalfWidthAtCar = Math.tan(halfFovRad) * this.orbitDist * this.camera.aspect;
    const lateralShift = visibleHalfWidthAtCar * drawerFraction * 0.96;

    const rightX = Math.cos(this.orbitYaw);
    const rightZ = -Math.sin(this.orbitYaw);

    this.camera.position.set(camX + rightX * lateralShift, camY, camZ + rightZ * lateralShift);
    this.camera.lookAt(rightX * lateralShift, 0.58, rightZ * lateralShift);
  }

  private readonly handlePointerDown = (e: PointerEvent): void => {
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.activePointers.size === 1) {
      this.dragging = true;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
    } else if (this.activePointers.size === 2) {
      this.dragging = false;
      this.lastPinchDist = this.measurePinchDistance();
    }
    this.idleDelaySec = 2.6;
  };

  private readonly handlePointerMove = (e: PointerEvent): void => {
    if (!this.activePointers.has(e.pointerId)) return;
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.activePointers.size === 2) {
      const dist = this.measurePinchDistance();
      if (this.lastPinchDist > 0 && dist > 0) {
        const delta = this.lastPinchDist - dist;
        this.targetDist = clamp(this.targetDist + delta * 0.015, 4.6, 9.6);
      }
      this.lastPinchDist = dist;
      this.idleDelaySec = 2.6;
      return;
    }

    if (!this.dragging) return;
    const dx = e.clientX - this.lastDragX;
    const dy = e.clientY - this.lastDragY;
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
    this.targetYaw -= dx * 0.0085;
    this.targetPitch = clamp(this.targetPitch + dy * 0.006, 0.08, 0.72);
    this.idleDelaySec = 2.6;
  };

  private readonly handlePointerUp = (e: PointerEvent): void => {
    this.activePointers.delete(e.pointerId);
    if (this.activePointers.size < 2) this.lastPinchDist = 0;
    if (this.activePointers.size === 0) {
      this.dragging = false;
    } else {
      const remaining = Array.from(this.activePointers.values())[0];
      if (remaining) {
        this.dragging = true;
        this.lastDragX = remaining.x;
        this.lastDragY = remaining.y;
      }
    }
  };

  private measurePinchDistance(): number {
    const pts = Array.from(this.activePointers.values());
    if (pts.length < 2) return 0;
    return Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
  }

  private readonly handleWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.targetDist = clamp(this.targetDist + e.deltaY * 0.004, 4.6, 9.6);
    this.idleDelaySec = 2.0;
  };

  dispose(): void {
    this.detachOrbitTarget();
    if (this.activeRig) {
      this.turntable.remove(this.activeRig.root);
      this.activeRig.dispose();
      this.activeRig = null;
    }
    disposeObjectTree(this.scene);
  }
}
