import * as THREE from 'three';
import type { SplineSample, SplineTrack } from '../world/splineTrack';
import { clamp, damp } from '../utils/math';
import { disposeObjectTree } from '../utils/dispose';

export interface ExplorerState {
  active: boolean;
  s: number;
  d: number;
  headingYaw: number;
  camYawOffset: number;
  camPitchOffset: number;
  walkPhase: number;
  speedMps: number;
}

export class ExplorerCharacter {
  readonly root = new THREE.Group();
  readonly state: ExplorerState = {
    active: false,
    s: 18,
    d: 0,
    headingYaw: 0,
    camYawOffset: 0,
    camPitchOffset: 0.04,
    walkPhase: 0,
    speedMps: 0,
  };

  private readonly bodyPivot = new THREE.Group();
  private readonly leftArm = new THREE.Group();
  private readonly rightArm = new THREE.Group();
  private readonly leftLeg = new THREE.Group();
  private readonly rightLeg = new THREE.Group();
  private readonly accentMat: THREE.MeshStandardMaterial;
  private readonly aoTex: THREE.CanvasTexture;
  private sampleScratch: SplineSample | null = null;
  private readonly tmpBasis = new THREE.Matrix4();
  private readonly tmpForward = new THREE.Vector3();

  constructor(initialAccentHex: number) {
    this.root.visible = false;
    this.root.add(this.bodyPivot);

    const suitMat = new THREE.MeshStandardMaterial({
      color: 0x1b212d,
      roughness: 0.72,
      metalness: 0.12,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0xdce4f0,
      roughness: 0.42,
      metalness: 0.25,
    });
    this.accentMat = new THREE.MeshStandardMaterial({
      color: initialAccentHex,
      roughness: 0.34,
      metalness: 0.45,
    });
    const helmetMat = new THREE.MeshPhysicalMaterial({
      color: 0xf4f7fc,
      roughness: 0.18,
      metalness: 0.25,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    });
    const visorMat = new THREE.MeshPhysicalMaterial({
      color: 0x0a101d,
      roughness: 0.06,
      metalness: 0.85,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 1.8,
    });

    // Grounded soft contact AO shadow disc directly beneath boots
    const aoCanvas = document.createElement('canvas');
    aoCanvas.width = 64;
    aoCanvas.height = 64;
    const ctx = aoCanvas.getContext('2d');
    if (ctx) {
      const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
      g.addColorStop(0, 'rgba(0,0,0,0.68)');
      g.addColorStop(0.65, 'rgba(0,0,0,0.28)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 64);
    }
    this.aoTex = new THREE.CanvasTexture(aoCanvas);
    const aoDisc = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 0.95),
      new THREE.MeshBasicMaterial({
        map: this.aoTex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -3,
      })
    );
    aoDisc.rotation.x = -Math.PI / 2;
    aoDisc.position.y = 0.032;
    this.root.add(aoDisc);

    // Athletic tapered racing suit torso + sculpted shoulders + collar + comms pack (smooth rounded capsules!)
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.16, 0.56, 14), suitMat);
    torso.scale.set(1.06, 1.0, 0.68);
    torso.position.set(0, 1.16, 0);
    torso.castShadow = true;
    this.bodyPivot.add(torso);

    const chestStripe = new THREE.Mesh(new THREE.CylinderGeometry(0.206, 0.196, 0.1, 14), this.accentMat);
    chestStripe.scale.set(1.07, 1.0, 0.7);
    chestStripe.position.set(0, 1.28, 0);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.135, 0.085, 14), trimMat);
    collar.position.set(0, 1.46, 0);
    const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.165, 12, 10), suitMat);
    pelvis.scale.set(1.05, 0.68, 0.76);
    pelvis.position.set(0, 0.9, 0);
    const pack = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.14, 6, 10), suitMat);
    pack.scale.set(1.35, 1.0, 0.68);
    pack.position.set(0, 1.24, 0.135);
    this.bodyPivot.add(chestStripe, collar, pelvis, pack);

    // Sculpted motorsport helmet with curved Fresnel smoked visor & rear aero lip
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.15, 18, 14), helmetMat);
    helmet.position.set(0, 1.64, 0);
    helmet.scale.set(0.94, 1.0, 1.08);
    helmet.castShadow = true;
    const visor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.144, 0.142, 0.088, 16, 1, false, Math.PI * 0.64, Math.PI * 0.72),
      visorMat
    );
    visor.position.set(0, 1.64, -0.006);
    const helmetStripe = new THREE.Mesh(new THREE.TorusGeometry(0.152, 0.018, 6, 16, Math.PI * 0.76), this.accentMat);
    helmetStripe.rotation.y = Math.PI / 2;
    helmetStripe.rotation.x = -Math.PI * 0.12;
    helmetStripe.position.set(0, 1.65, 0.01);
    const helmetLip = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.025, 0.08), this.accentMat);
    helmetLip.position.set(0, 1.64, 0.15);
    this.bodyPivot.add(helmet, visor, helmetStripe, helmetLip);

    // Articulated rounded arms (shoulders + capsules + racing gloves)
    for (const side of [-1, 1]) {
      const armPivot = side < 0 ? this.leftArm : this.rightArm;
      armPivot.position.set(side * 0.255, 1.38, 0);
      const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 8), this.accentMat);
      const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.34, 6, 10), suitMat);
      sleeve.position.y = -0.22;
      sleeve.castShadow = true;
      const glove = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 8), trimMat);
      glove.scale.set(0.95, 1.25, 0.85);
      glove.position.y = -0.46;
      armPivot.add(shoulder, sleeve, glove);
      this.bodyPivot.add(armPivot);
    }

    // Articulated rounded legs + racing boots sitting cleanly on y = 0
    for (const side of [-1, 1]) {
      const legPivot = side < 0 ? this.leftLeg : this.rightLeg;
      legPivot.position.set(side * 0.105, 0.88, 0);
      const legCap = new THREE.Mesh(new THREE.CapsuleGeometry(0.074, 0.62, 6, 10), suitMat);
      legCap.position.y = -0.39;
      legCap.castShadow = true;
      const kneeTrim = new THREE.Mesh(new THREE.TorusGeometry(0.073, 0.015, 6, 12), trimMat);
      kneeTrim.rotation.x = Math.PI / 2;
      kneeTrim.position.y = -0.42;
      const boot = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.12, 6, 10), this.accentMat);
      boot.rotation.x = Math.PI / 2;
      boot.position.set(0, -0.81, -0.045);
      legPivot.add(legCap, kneeTrim, boot);
      this.bodyPivot.add(legPivot);
    }
  }

  setAccentColor(hex: number): void {
    this.accentMat.color.setHex(hex);
  }

  spawnOutsideCar(s: number, d: number, carYawRel: number, carHalfWidth: number, halfRoad: number): void {
    this.state.active = true;
    this.state.s = s;
    // Exit on RHD driver right side (+d), or left if right side is against parapet
    const exitRight = d + carHalfWidth + 0.9 < halfRoad + 1.8;
    this.state.d = d + (exitRight ? 1 : -1) * (carHalfWidth + 0.78);
    this.state.headingYaw = carYawRel;
    this.state.camYawOffset = 0;
    this.state.camPitchOffset = 0.04;
    this.state.walkPhase = 0;
    this.state.speedMps = 0;
    this.root.visible = true;
  }

  applyLookDrag(deltaX: number, deltaY: number): void {
    this.state.camYawOffset -= deltaX * 0.0068;
    this.state.camPitchOffset = clamp(this.state.camPitchOffset - deltaY * 0.0048, -0.24, 0.62);
  }

  hide(): void {
    this.state.active = false;
    this.state.speedMps = 0;
    this.root.visible = false;
  }

  update(
    dt: number,
    forwardInput: number,
    sideInput: number,
    sprint: boolean,
    orbitTurn: number,
    track: SplineTrack,
    elapsedSec: number
  ): void {
    if (!this.state.active) return;

    this.state.camYawOffset += orbitTurn * 2.1 * dt;

    const moveMag = Math.hypot(forwardInput, sideInput);
    const maxSpeed = sprint ? 9.8 : 4.8;
    const targetSpeed = moveMag > 0.05 ? maxSpeed * Math.min(1, moveMag) : 0;
    const accelLambda = targetSpeed > this.state.speedMps ? 7.5 : 10.5;
    this.state.speedMps = damp(this.state.speedMps, targetSpeed, accelLambda, dt);
    if (this.state.speedMps < 0.04) this.state.speedMps = 0;

    let turnDiff = 0;
    if (moveMag > 0.05) {
      const fNorm = forwardInput / moveMag;
      const sNorm = sideInput / moveMag;
      // Camera sits at (+sin(camYaw), h, +cos(camYaw)), so its forward direction is yaw = -camYawOffset.
      const targetYaw = -this.state.camYawOffset + Math.atan2(sNorm, fNorm);
      let diff = ((targetYaw - this.state.headingYaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      turnDiff = diff;
      this.state.headingYaw += diff * (1 - Math.exp(-11.0 * dt));
    }

    const sampleScratch = this.sampleScratch ?? (this.sampleScratch = track.getSample(0));

    if (this.state.speedMps > 0.05) {
      const sample = track.getSample(this.state.s, sampleScratch);
      const ds = Math.cos(this.state.headingYaw) * this.state.speedMps * dt;
      const dd = Math.sin(this.state.headingYaw) * this.state.speedMps * dt;
      this.state.s = clamp(this.state.s + ds, 8, track.totalLength - 20);

      // Smart per-zone exploration corridor lets players walk onto Gopalpur beach, Dhauli ridge & Konark arches!
      const localS = this.state.s - track.getZoneStartS(sample.zone.id);
      let minD = -30;
      let maxD = 30;
      if (sample.zone.id === 'hirakud') {
        minD = -8.6;
        maxD = 8.6;
      } else if (sample.zone.id === 'gopalpur') {
        minD = -32;
        maxD = 38;
      } else if (sample.zone.id === 'chilika') {
        minD = -48;
        maxD = 11.2;
      } else if (sample.zone.id === 'bhubaneswar' && localS > 760 && localS < 1460) {
        minD = -32;
        maxD = 92;
      } else if (sample.zone.id === 'puriKonark') {
        minD = -30;
        maxD = 36;
      }
      this.state.d = clamp(this.state.d + dd, minD, maxD);
      this.state.walkPhase += this.state.speedMps * 2.15 * dt;
    }

    const sample = track.getSample(this.state.s, sampleScratch);
    let groundY = sample.position.y;
    // Smooth hop vault over the 0.92m guardrail parapet when crossing out onto beach/hills
    const nearWall = Math.abs(Math.abs(this.state.d) - (sample.halfWidth + sample.shoulderWidth + 0.15));
    if (nearWall < 0.72 && this.state.speedMps > 0.2 && sample.zone.id !== 'hirakud') {
      groundY += Math.cos((nearWall / 0.72) * Math.PI * 0.5) * 0.85;
    }
    if (sample.zone.id === 'gopalpur' && this.state.d > 10.5) {
      groundY -= clamp((this.state.d - 10.5) / 31.5, 0, 1) * 1.4;
    } else if (sample.zone.id === 'bhubaneswar') {
      const localS = this.state.s - track.getZoneStartS('bhubaneswar');
      const dDist = Math.hypot(localS - 1180, this.state.d - 92);
      if (dDist < 72) {
        groundY += clamp(1 - Math.max(0, dDist - 28) / 44, 0, 1) * 20;
      }
    }

    this.root.position.set(
      sample.position.x + sample.right.x * this.state.d,
      groundY,
      sample.position.z + sample.right.z * this.state.d
    );

    this.tmpForward.copy(sample.tangent).negate();
    this.tmpBasis.makeBasis(sample.right, sample.up, this.tmpForward);
    this.root.quaternion.setFromRotationMatrix(this.tmpBasis);

    // Smooth stride weight blending, forward lean while sprinting, turn banking & hip twist (zero robotic snap!)
    const speedFrac = clamp(this.state.speedMps / 9.8, 0, 1);
    const swingAmp = 0.25 + speedFrac * 0.65;
    const sWave = Math.sin(this.state.walkPhase) * swingAmp * Math.min(1, this.state.speedMps / 1.2);
    const bobTarget =
      this.state.speedMps > 0.15
        ? Math.abs(Math.cos(this.state.walkPhase)) * (0.03 + speedFrac * 0.065)
        : Math.sin(elapsedSec * 2.1) * 0.014;

    this.leftLeg.rotation.x = damp(this.leftLeg.rotation.x, sWave, 14, dt);
    this.rightLeg.rotation.x = damp(this.rightLeg.rotation.x, -sWave, 14, dt);
    this.leftArm.rotation.x = damp(this.leftArm.rotation.x, -sWave * 0.85, 14, dt);
    this.rightArm.rotation.x = damp(this.rightArm.rotation.x, sWave * 0.85, 14, dt);
    this.bodyPivot.rotation.x = damp(this.bodyPivot.rotation.x, -speedFrac * 0.18, 10, dt);
    this.bodyPivot.rotation.z = damp(this.bodyPivot.rotation.z, clamp(-turnDiff * 0.24 * speedFrac, -0.22, 0.22), 10, dt);
    this.bodyPivot.rotation.y = -this.state.headingYaw + sWave * 0.08;
    this.bodyPivot.position.y = damp(this.bodyPivot.position.y, bobTarget, 14, dt);
  }

  dispose(): void {
    this.aoTex.dispose();
    disposeObjectTree(this.root);
  }
}
