import * as THREE from 'three';
import type { CameraMode, CarCameraOverrides, VehiclePhysicsState } from '../core/types';
import { clamp, damp, mpsToKmh } from '../utils/math';

export const CAMERA_MODE_ORDER: readonly CameraMode[] = [
  'chaseNear',
  'chaseFar',
  'hood',
  'bumper',
  'cockpit',
  'cinematic',
];

export const CAMERA_LABELS: Record<CameraMode, string> = {
  chaseNear: 'CHASE NEAR',
  chaseFar: 'CHASE FAR',
  hood: 'HOOD',
  bumper: 'BUMPER',
  cockpit: 'COCKPIT',
  cinematic: 'ORBIT CAM',
};

export interface CameraPresetConfig {
  offset: readonly [number, number, number];
  lookAt: readonly [number, number, number];
  baseFov: number;
  fovSpeedGain: number;
  fovNitroGain: number;
  followLambda: number;
  lookLambda: number;
  minRoadClearance: number;
  rigid: boolean;
}

export const CAMERA_PRESETS: Record<CameraMode, CameraPresetConfig> = {
  // Lower-third car framing with sightlines lifted above rear wing toward upcoming corners & gantries
  chaseNear: {
    offset: [0, 2.38, 5.55],
    lookAt: [0, 1.48, -24.0],
    baseFov: 60,
    fovSpeedGain: 12,
    fovNitroGain: 8,
    followLambda: 13.5,
    lookLambda: 17.0,
    minRoadClearance: 1.15,
    rigid: false,
  },
  chaseFar: {
    offset: [0, 3.05, 7.9],
    lookAt: [0, 1.78, -28.0],
    baseFov: 64,
    fovSpeedGain: 11,
    fovNitroGain: 7,
    followLambda: 11.5,
    lookLambda: 15.0,
    minRoadClearance: 1.35,
    rigid: false,
  },
  hood: {
    offset: [0, 1.12, -0.78],
    lookAt: [0, 1.04, -30.0],
    baseFov: 65,
    fovSpeedGain: 10,
    fovNitroGain: 7,
    followLambda: 30,
    lookLambda: 30,
    minRoadClearance: 0.9,
    rigid: true,
  },
  // Safely >= 0.55m above road surface relative to camera.near = 0.42 to avoid crest clipping/z-fighting
  bumper: {
    offset: [0, 0.62, -2.38],
    lookAt: [0, 0.64, -32.0],
    baseFov: 68,
    fovSpeedGain: 12,
    fovNitroGain: 8,
    followLambda: 30,
    lookLambda: 30,
    minRoadClearance: 0.56,
    rigid: true,
  },
  cockpit: {
    offset: [0.28, 0.96, 0.06],
    lookAt: [0.28, 0.90, -24.0],
    baseFov: 65,
    fovSpeedGain: 7,
    fovNitroGain: 5,
    followLambda: 30,
    lookLambda: 30,
    minRoadClearance: 0.75,
    rigid: true,
  },
  cinematic: {
    offset: [6.4, 2.75, 4.2],
    lookAt: [0, 0.95, -0.6],
    baseFov: 56,
    fovSpeedGain: 6,
    fovNitroGain: 5,
    followLambda: 6.0,
    lookLambda: 9.0,
    minRoadClearance: 1.05,
    rigid: false,
  },
};

export interface CameraUpdateContext {
  mode: CameraMode;
  carRoot: THREE.Object3D;
  driverEyeLocal: THREE.Vector3;
  carOverrides?: CarCameraOverrides;
  state: VehiclePhysicsState;
  lookBack: boolean;
  isTitleOrCountdown: boolean;
  elapsedSec: number;
  dt: number;
  getRoadFloorY(s: number): number;
}

export interface CameraDebugInfo {
  mode: CameraMode;
  offset: string;
  pitchDeg: number;
  fov: number;
  camY: number;
  minClearance: number;
}

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  private readonly smoothedPos = new THREE.Vector3();
  private readonly smoothedLook = new THREE.Vector3();
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredLook = new THREE.Vector3();
  private lateralLag = 0;
  private longLag = 0;
  private shakeIntensity = 0;
  private initialized = false;
  private prevLookBack = false;
  private lastMode: CameraMode = 'chaseNear';
  private lastPitchDeg = 0;

  constructor(aspect: number) {
    // Guardrail #3: keep near >= 0.4 and far <= 1800 to protect mobile depth buffer precision.
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.42, 1650);
  }

  resize(width: number, height: number): void {
    this.camera.aspect = Math.max(0.5, width / Math.max(1, height));
    this.camera.updateProjectionMatrix();
  }

  snapNextFrame(): void {
    this.initialized = false;
  }

  getDebugInfo(carOverrides?: CarCameraOverrides): CameraDebugInfo {
    const preset = CAMERA_PRESETS[this.lastMode];
    const activeOffset =
      this.lastMode === 'hood'
        ? carOverrides?.hoodOffset ?? preset.offset
        : this.lastMode === 'bumper'
          ? carOverrides?.bumperOffset ?? preset.offset
          : this.lastMode === 'cockpit'
            ? carOverrides?.cockpitEye ?? preset.offset
            : this.lastMode === 'chaseFar'
              ? carOverrides?.chaseFarOffset ?? preset.offset
              : this.lastMode === 'chaseNear'
                ? carOverrides?.chaseNearOffset ?? preset.offset
                : preset.offset;
    return {
      mode: this.lastMode,
      offset: activeOffset.map((v) => v.toFixed(2)).join(','),
      pitchDeg: Number(this.lastPitchDeg.toFixed(2)),
      fov: Number(this.camera.fov.toFixed(1)),
      camY: Number(this.camera.position.y.toFixed(2)),
      minClearance: preset.minRoadClearance,
    };
  }

  updateExplorer(
    explorerRoot: THREE.Object3D,
    camYawOffset: number,
    trackSampleQuat: THREE.Quaternion,
    roadFloorY: number,
    dt: number,
    camPitchOffset = 0.04
  ): void {
    const pitch = clamp(camPitchOffset, -0.24, 0.62);
    const radius = 4.9;
    const dist = Math.cos(pitch) * radius;
    const height = clamp(2.15 - Math.sin(pitch) * 1.15, 0.92, 3.05);
    const lookY = 1.36 + Math.sin(pitch) * 4.2;
    this.desiredPos
      .set(Math.sin(camYawOffset) * dist, height, Math.cos(camYawOffset) * dist)
      .applyQuaternion(trackSampleQuat)
      .add(explorerRoot.position);
    this.desiredLook
      .set(-Math.sin(camYawOffset) * 1.8, lookY, -Math.cos(camYawOffset) * 1.8)
      .applyQuaternion(trackSampleQuat)
      .add(explorerRoot.position);
    this.desiredPos.y = Math.max(roadFloorY + 0.85, this.desiredPos.y);

    if (!this.initialized) {
      this.smoothedPos.copy(this.desiredPos);
      this.smoothedLook.copy(this.desiredLook);
      this.initialized = true;
    } else {
      this.smoothedPos.lerp(this.desiredPos, 1 - Math.exp(-12 * dt));
      this.smoothedLook.lerp(this.desiredLook, 1 - Math.exp(-14 * dt));
    }
    this.camera.fov = damp(this.camera.fov, 60, 8, dt);
    this.camera.updateProjectionMatrix();
    this.camera.position.copy(this.smoothedPos);
    this.camera.lookAt(this.smoothedLook);
    this.lastPitchDeg = Number(((pitch * 180) / Math.PI).toFixed(2));
  }

  update(ctx: CameraUpdateContext): void {
    const {
      mode,
      carRoot,
      driverEyeLocal,
      carOverrides,
      state,
      lookBack,
      isTitleOrCountdown,
      elapsedSec,
      dt,
      getRoadFloorY,
    } = ctx;

    this.lastMode = mode;
    const preset = CAMERA_PRESETS[mode];
    const speedKmh = mpsToKmh(Math.hypot(state.vLong, state.vLat));
    const speedFrac = clamp(speedKmh / 335, 0, 1);

    // Dynamic FOV kick widens on speed, Nitro & gear shifts; tightens noticeably on hard braking
    const shiftFovPunch = state.shiftCutTimer > 0 && state.shiftDirection === 1 ? -1.8 : 0;
    const targetFov =
      preset.baseFov +
      speedFrac * preset.fovSpeedGain +
      (state.nitroActive ? preset.fovNitroGain : 0) +
      shiftFovPunch -
      state.brakeGlow * 2.5;
    this.camera.fov = damp(this.camera.fov, targetFov, 8, dt);
    this.camera.updateProjectionMatrix();

    // Spring-damper lateral sway & longitudinal acceleration/braking pullback inertia
    const targetLag = clamp(state.aLat * 0.056 + state.driftAngleRad * 1.05, -1.35, 1.35);
    this.lateralLag = damp(this.lateralLag, targetLag, 7.0, dt);

    const targetLongLag = clamp(
      state.aLong * 0.048 + (state.nitroActive ? 0.55 : 0) - state.brakeGlow * 0.24,
      -0.24,
      1.15
    );
    this.longLag = damp(this.longLag, targetLongLag, 6.2, dt);

    const targetShake = Math.max(
      state.wallHitImpulse * 0.24,
      state.kerbRumble * 0.04,
      state.expansionJointBump * 0.032
    );
    this.shakeIntensity = damp(this.shakeIntensity, targetShake, 16, dt);

    const carQuat = carRoot.quaternion;
    const carPos = carRoot.position;

    if (mode === 'cinematic' || (isTitleOrCountdown && mode === 'chaseNear' && speedKmh < 2)) {
      if (lookBack && mode === 'cinematic') {
        this.desiredPos.set(0, 2.35, -5.8).applyQuaternion(carQuat).add(carPos);
        this.desiredLook.set(0, 1.18, 18.0).applyQuaternion(carQuat).add(carPos);
      } else {
        // Title opens front-3/4 showcasing sculpted car, Berhampur skyline & green NH-16 gantry
        const orbitAngle = isTitleOrCountdown
          ? Math.sin(elapsedSec * 0.22) * 0.45 + 0.52
          : Math.sin(elapsedSec * 0.48) * 0.72;
        const dist = isTitleOrCountdown ? 6.8 : 7.2;
        const height = isTitleOrCountdown ? 2.15 : 2.95;
        const lateralLimit = 6.2;
        const localX = clamp(Math.sin(orbitAngle) * dist, -lateralLimit, lateralLimit);
        const localZ = Math.cos(orbitAngle) * dist;
        this.desiredPos
          .set(localX, height + Math.sin(elapsedSec * 0.85) * 0.18, localZ)
          .applyQuaternion(carQuat)
          .add(carPos);
        this.desiredLook
          .set(0, isTitleOrCountdown ? 1.05 : 0.95, isTitleOrCountdown ? -8.5 : -0.6)
          .applyQuaternion(carQuat)
          .add(carPos);
      }
    } else if (mode === 'cockpit') {
      // Strictly clamp apex lean & head-bob so camera never clips A-pillars or roof
      const headBobY = clamp(
        Math.sin(state.wheelSpinRad * 0.35) * 0.008 + state.expansionJointBump * 0.018,
        -0.015,
        0.02
      );
      const apexLeanX = clamp(-state.aLat * 0.004, -0.045, 0.045);
      const eyeX = driverEyeLocal.x + apexLeanX;
      const eyeY = Math.max(driverEyeLocal.y + headBobY, 0.92);
      const eyeZ = driverEyeLocal.z;
      this.desiredPos.set(eyeX, eyeY, eyeZ).applyQuaternion(carQuat).add(carPos);
      if (lookBack) {
        this.desiredLook.set(eyeX, eyeY - 0.02, 16.0).applyQuaternion(carQuat).add(carPos);
      } else {
        this.desiredLook
          .set(eyeX + state.steerAngle * -1.1, eyeY - 0.06, preset.lookAt[2])
          .applyQuaternion(carQuat)
          .add(carPos);
      }
    } else if (mode === 'hood' || mode === 'bumper') {
      const ov =
        mode === 'hood'
          ? carOverrides?.hoodOffset ?? preset.offset
          : carOverrides?.bumperOffset ?? preset.offset;
      const safeY = mode === 'bumper' ? Math.max(0.56, ov[1]) : ov[1];
      this.desiredPos.set(ov[0], safeY, ov[2]).applyQuaternion(carQuat).add(carPos);
      this.desiredLook
        .set(
          preset.lookAt[0],
          preset.lookAt[1],
          lookBack ? Math.abs(preset.lookAt[2]) * 0.75 : preset.lookAt[2]
        )
        .applyQuaternion(carQuat)
        .add(carPos);
    } else {
      // Chase Near & Chase Far: per-car anchor offsets keeping lower-third framing
      const ov =
        mode === 'chaseFar'
          ? carOverrides?.chaseFarOffset ?? preset.offset
          : carOverrides?.chaseNearOffset ?? preset.offset;
      const backSign = lookBack ? -1 : 1;
      const pitchShift = lookBack ? 0 : state.pitchRad * -2.1;
      const liftY = mode === 'chaseNear' ? ov[1] + 0.14 : ov[1];
      const idleBreath = speedKmh < 2 ? Math.sin(elapsedSec * 1.45) * 0.035 : 0;
      const followZ = ov[2] + (lookBack ? 0 : this.longLag);
      this.desiredPos
        .set(this.lateralLag * 0.72, liftY + pitchShift + idleBreath, followZ * backSign)
        .applyQuaternion(carQuat)
        .add(carPos);
      this.desiredLook
        .set(
          this.lateralLag * -0.18,
          lookBack ? 1.25 : preset.lookAt[1] - 0.12 - state.brakeGlow * 0.14,
          lookBack ? 18.0 : preset.lookAt[2]
        )
        .applyQuaternion(carQuat)
        .add(carPos);
    }

    // Clamp camera safely above road elevation across flyover crests & descents
    const roadFloorY = getRoadFloorY(state.s);
    if (this.desiredPos.y < roadFloorY + preset.minRoadClearance) {
      this.desiredPos.y = roadFloorY + preset.minRoadClearance;
    }

    // Snap cleanly on look-back toggle so camera never sweeps through cabin/body
    const lookBackFlipped = lookBack !== this.prevLookBack;
    this.prevLookBack = lookBack;

    if (!this.initialized || preset.rigid || lookBackFlipped) {
      this.smoothedPos.copy(this.desiredPos);
      this.smoothedLook.copy(this.desiredLook);
      this.initialized = true;
    } else {
      this.smoothedPos.lerp(this.desiredPos, 1 - Math.exp(-preset.followLambda * dt));
      this.smoothedLook.lerp(this.desiredLook, 1 - Math.exp(-preset.lookLambda * dt));
      if (this.smoothedPos.y < roadFloorY + preset.minRoadClearance) {
        this.smoothedPos.y = roadFloorY + preset.minRoadClearance;
      }
    }

    const shakeX = Math.sin(elapsedSec * 73.1) * this.shakeIntensity;
    const shakeY = Math.cos(elapsedSec * 61.7) * this.shakeIntensity * 0.8;
    this.camera.position.set(
      this.smoothedPos.x + shakeX,
      Math.max(roadFloorY + preset.minRoadClearance, this.smoothedPos.y + shakeY),
      this.smoothedPos.z
    );
    this.camera.lookAt(this.smoothedLook);

    const dy = this.smoothedLook.y - this.smoothedPos.y;
    const horiz = Math.hypot(
      this.smoothedLook.x - this.smoothedPos.x,
      this.smoothedLook.z - this.smoothedPos.z
    );
    this.lastPitchDeg = (Math.atan2(dy, Math.max(0.01, horiz)) * 180) / Math.PI;

    if (mode === 'cockpit' || mode === 'hood') {
      this.camera.rotateZ(state.rollRad * 0.36);
    } else if (mode === 'chaseNear' || mode === 'chaseFar') {
      this.camera.rotateZ(state.rollRad * -0.22);
    }
  }
}
