import type {
  AssistSettings,
  CarSpec,
  ControlInput,
  RoadSurface,
  VehiclePhysicsState,
} from './types';
import { approach, clamp, damp, lerp, mpsToKmh } from '../utils/math';
import { computeLateralLimit } from './collision';

export interface RoadQuery {
  curvature: number;
  slope: number;
  halfWidth: number;
  shoulderWidth: number;
  surface: RoadSurface;
  expansionJoint: boolean;
}

const GRAVITY = 9.81;
const AIR_DENSITY = 1.225;

function pacejkaLateral(slipAngle: number, normalLoad: number, stiffnessB: number, peakD: number): number {
  const shapeC = 1.45;
  const curvatureE = 0.42;
  const ba = stiffnessB * slipAngle;
  const shaped = ba - curvatureE * (ba - Math.atan(ba));
  return normalLoad * peakD * Math.sin(shapeC * Math.atan(shaped));
}

function normalizedTorqueCurve(rpmRatio: number, peakRatio: number, isElectric: boolean): number {
  if (isElectric) {
    if (rpmRatio <= 0.72) return 1.0;
    return clamp(1.0 - (rpmRatio - 0.72) * 0.65, 0.58, 1.0);
  }
  const lowEnd = 0.68;
  if (rpmRatio <= peakRatio) {
    const t = clamp(rpmRatio / Math.max(0.05, peakRatio), 0, 1);
    return lerp(lowEnd, 1.0, Math.sin(t * Math.PI * 0.5));
  }
  const falloff = clamp((rpmRatio - peakRatio) / Math.max(0.05, 1.0 - peakRatio), 0, 1.2);
  return clamp(1.0 - falloff * falloff * 0.24, 0.72, 1.0);
}

function surfaceGripMultiplier(surface: RoadSurface): number {
  switch (surface) {
    case 'asphalt':
      return 1.0;
    case 'kerb':
      return 0.91;
    case 'wet':
      return 0.82;
    case 'shoulder':
      return 0.64;
  }
}

function surfaceRollingDragMultiplier(surface: RoadSurface): number {
  switch (surface) {
    case 'asphalt':
      return 1.0;
    case 'kerb':
      return 1.25;
    case 'wet':
      return 1.08;
    case 'shoulder':
      return 3.4;
  }
}

export function createInitialVehicleState(spec: CarSpec, startS = 0, startD = -1.75): VehiclePhysicsState {
  return {
    s: startS,
    d: startD,
    yawRel: 0,
    vLong: 0,
    vLat: 0,
    angularVel: 0,
    steerAngle: 0,
    aLong: 0,
    aLat: 0,
    pitchRad: 0,
    pitchVel: 0,
    rollRad: 0,
    rollVel: 0,
    rpm: spec.idleRpm,
    gear: 1,
    shiftCutTimer: 0,
    shiftDirection: 0,
    nitro: 0.65,
    nitroActive: false,
    isDrifting: false,
    driftAngleRad: 0,
    driftScoreCurrent: 0,
    driftScoreTotal: 0,
    slipFront: 0,
    slipRear: 0,
    surface: 'asphalt',
    wheelSpinRad: 0,
    wingDeploy: 0,
    brakeGlow: 0,
    isReversing: false,
    inSlipstream: false,
    wallHitImpulse: 0,
    kerbRumble: 0,
    expansionJointBump: 0,
    distanceDrivenM: 0,
    topSpeedKmh: 0,
    perfectShifts: 0,
    lastPerfectShiftTime: -10,
    nearMissCount: 0,
  };
}

export function stepVehiclePhysics(
  state: VehiclePhysicsState,
  spec: CarSpec,
  input: ControlInput,
  road: RoadQuery,
  assists: AssistSettings,
  dt: number,
  raceTimeSec: number,
  trackLength: number,
  allowMovement: boolean
): void {
  state.wallHitImpulse = damp(state.wallHitImpulse, 0, 12, dt);
  state.expansionJointBump = damp(state.expansionJointBump, 0, 18, dt);
  state.surface = road.surface;

  const effectiveThrottle = assists.autoAccelerate && input.brake < 0.15 ? 1 : clamp(input.throttle, 0, 1);
  const effectiveBrake = clamp(input.brake, 0, 1);
  const steerInput = clamp(input.steer, -1, 1);
  const nitroGainRate =
    Number.isFinite(spec.nitroGainRate) && spec.nitroGainRate > 0 ? spec.nitroGainRate : 1.0;

  if (!allowMovement) {
    const revTarget = lerp(spec.idleRpm, spec.redlineRpm * 0.88, effectiveThrottle);
    state.rpm = damp(state.rpm, revTarget, 10, dt);
    state.steerAngle = damp(state.steerAngle, steerInput * spec.maxSteerRad * 0.55, 10, dt);
    state.brakeGlow = damp(state.brakeGlow, effectiveBrake > 0.2 ? 0.5 : 0.08, 8, dt);
    return;
  }

  const speedKmh = mpsToKmh(Math.hypot(state.vLong, state.vLat));
  const speedSteerScale = lerp(1.0, 0.34, clamp(speedKmh / 290, 0, 1));
  const steerTarget = steerInput * spec.maxSteerRad * speedSteerScale;
  const steerResponse = Math.abs(steerInput) > 0.05 ? 9.5 : 13.0;
  state.steerAngle = damp(state.steerAngle, steerTarget, steerResponse, dt);

  if (state.shiftCutTimer > 0) {
    state.shiftCutTimer = Math.max(0, state.shiftCutTimer - dt);
    if (state.shiftCutTimer === 0) state.shiftDirection = 0;
  }

  const maxGear = spec.gearRatios.length;
  const shiftPressedUp = input.shiftUp && state.gear < maxGear && !spec.isElectric;
  const shiftPressedDown = input.shiftDown && state.gear > 1 && !spec.isElectric;

  if (assists.transmission === 'manual') {
    if (shiftPressedUp) {
      if (state.rpm >= spec.redlineRpm * 0.86 && state.rpm <= spec.redlineRpm * 1.01) {
        state.perfectShifts += 1;
        state.lastPerfectShiftTime = raceTimeSec;
        state.nitro = clamp(state.nitro + 0.06 * nitroGainRate, 0, 1);
      }
      state.gear += 1;
      state.shiftCutTimer = 0.085;
      state.shiftDirection = 1;
    } else if (shiftPressedDown) {
      state.gear -= 1;
      state.shiftCutTimer = 0.065;
      state.shiftDirection = -1;
    }
  } else if (!spec.isElectric) {
    const upshiftRpm = spec.redlineRpm * 0.92;
    const downshiftRpm = spec.redlineRpm * 0.44;
    if (state.shiftCutTimer === 0 && state.vLong > 1) {
      if (state.rpm > upshiftRpm && state.gear < maxGear && effectiveThrottle > 0.25) {
        state.gear += 1;
        state.shiftCutTimer = 0.085;
        state.shiftDirection = 1;
      } else if (state.rpm < downshiftRpm && state.gear > 1) {
        state.gear -= 1;
        state.shiftCutTimer = 0.06;
        state.shiftDirection = -1;
      }
    }
  }

  const gearRatio = spec.gearRatios[state.gear - 1] ?? spec.gearRatios[0];
  const totalRatio = gearRatio * spec.finalDrive;
  const wheelOmega = state.vLong / Math.max(0.2, spec.wheelRadiusM);
  const wheelDrivenRpm = Math.abs(wheelOmega * totalRatio * (60 / (Math.PI * 2)));
  const launchClutchRpm = lerp(spec.idleRpm, spec.redlineRpm * 0.62, effectiveThrottle);
  const targetRpm = clamp(Math.max(spec.idleRpm, wheelDrivenRpm, state.vLong < 10 ? launchClutchRpm : 0), spec.idleRpm, spec.maxRpm);
  state.rpm = damp(state.rpm, targetRpm, state.shiftCutTimer > 0 ? 18 : 13, dt);

  state.nitroActive = input.nitro && state.nitro > 0.04 && effectiveThrottle > 0.05 && !state.isReversing;
  if (state.nitroActive) {
    state.nitro = Math.max(0, state.nitro - spec.nitroDrainPerSec * dt);
  } else {
    state.nitro = Math.min(1, state.nitro + (state.inSlipstream ? 0.065 : 0.012) * nitroGainRate * dt);
  }

  const speedSq = state.vLong * state.vLong + state.vLat * state.vLat;
  const downforce = 0.5 * AIR_DENSITY * spec.downforceClA * speedSq * (1 + state.wingDeploy * 0.22);
  const frontStaticLoad = spec.massKg * GRAVITY * spec.frontWeightBias;
  const rearStaticLoad = spec.massKg * GRAVITY * (1 - spec.frontWeightBias);
  const longTransfer = clamp((spec.massKg * state.aLong * spec.cgHeightM) / spec.wheelbaseM, -frontStaticLoad * 0.36, rearStaticLoad * 0.36);

  const frontLoad = Math.max(1200, frontStaticLoad + downforce * 0.38 - longTransfer);
  const rearLoad = Math.max(1200, rearStaticLoad + downforce * 0.62 + longTransfer);

  const rpmRatio = clamp(state.rpm / spec.redlineRpm, 0, 1.05);
  const torqueFactor = normalizedTorqueCurve(rpmRatio, spec.peakTorqueRpmRatio, spec.isElectric);
  const shiftCutMult = state.shiftCutTimer > 0 ? 0.22 : 1.0;
  const nitroMult = state.nitroActive ? spec.nitroPowerMultiplier : 1.0;
  const engineTorque = spec.peakTorqueNm * torqueFactor * effectiveThrottle * shiftCutMult * nitroMult;
  let driveForce = (engineTorque * totalRatio * spec.drivetrainEfficiency) / Math.max(0.2, spec.wheelRadiusM);

  const maxSpeedMps = (spec.maxSpeedKmh * (state.nitroActive ? 1.16 : 1.0)) / 3.6;
  if (state.vLong >= maxSpeedMps) {
    driveForce *= clamp(1 - (state.vLong - maxSpeedMps) / 8, 0, 1);
  }

  let longForce = 0;
  if (effectiveBrake > 0.05 && state.vLong < 1.2 && effectiveThrottle < 0.1) {
    state.isReversing = true;
    longForce = -effectiveBrake * 4800;
    if (state.vLong < -16) longForce = 0;
  } else {
    state.isReversing = false;
    longForce = driveForce - effectiveBrake * spec.brakeForceN * Math.sign(state.vLong || 1);
  }

  const surfaceGrip = surfaceGripMultiplier(road.surface);
  const rollingMult = surfaceRollingDragMultiplier(road.surface);
  const dragCdScale = state.inSlipstream ? 0.72 : 1.0;
  const aeroDrag = 0.5 * AIR_DENSITY * spec.dragAreaCdA * dragCdScale * state.vLong * Math.abs(state.vLong);
  const rollingDrag = 190 * rollingMult * state.vLong;
  const slopeGravity = -spec.massKg * GRAVITY * Math.sin(road.slope);
  const engineBrake = effectiveThrottle < 0.08 && !state.isReversing ? -state.vLong * 22 : 0;

  const slipAngleMag = Math.abs(Math.atan2(state.vLat, Math.max(Math.abs(state.vLong), 4.0)));
  const wantsDrift =
    speedKmh > 52 &&
    ((input.drift && Math.abs(steerInput) > 0.18) ||
      (effectiveBrake > 0.35 && Math.abs(steerInput) > 0.35 && speedKmh > 80) ||
      (state.isDrifting && slipAngleMag > 0.14 && Math.abs(steerInput) > 0.1));

  state.isDrifting = wantsDrift;

  const lf = spec.wheelbaseM * (1 - spec.frontWeightBias);
  const lr = spec.wheelbaseM * spec.frontWeightBias;
  const speedDenom = Math.max(Math.abs(state.vLong), 4.8);

  const slipFront = Math.atan2(state.vLat + lf * state.angularVel, speedDenom) - state.steerAngle;
  const slipRear = Math.atan2(state.vLat - lr * state.angularVel, speedDenom);
  state.slipFront = slipFront;
  state.slipRear = slipRear;

  const tcBoost = assists.tractionControl ? 1.07 : 1.0;
  const driftRearMult = state.isDrifting ? spec.driftRearGripScale : 1.0;
  const driftFrontMult = state.isDrifting ? 1.08 : 1.0;

  const latForceFront = -pacejkaLateral(
    slipFront,
    frontLoad * surfaceGrip * driftFrontMult,
    spec.corneringStiffnessB,
    spec.frontPeakForce
  );
  const latForceRear = -pacejkaLateral(
    slipRear,
    rearLoad * surfaceGrip * driftRearMult * tcBoost,
    spec.corneringStiffnessB * (state.isDrifting ? 0.72 : 1.0),
    spec.rearPeakForce
  );

  const totalLongForce = longForce - aeroDrag - rollingDrag + slopeGravity + engineBrake;
  const totalLatForce = latForceFront * Math.cos(state.steerAngle) + latForceRear;
  let yawTorque = lf * latForceFront * Math.cos(state.steerAngle) - lr * latForceRear;

  if (state.isDrifting) {
    yawTorque += steerInput * spec.massKg * 1.15 - state.angularVel * spec.massKg * 2.1;
  } else if (assists.steeringAssist && Math.abs(steerInput) < 0.08) {
    yawTorque -= state.angularVel * spec.massKg * 2.8;
  }

  const yawInertia = spec.massKg * ((spec.lengthM * spec.lengthM + spec.widthM * spec.widthM) / 11.5);
  const accelLong = totalLongForce / spec.massKg + state.vLat * state.angularVel;
  const accelLat = totalLatForce / spec.massKg - state.vLong * state.angularVel;
  const angularAccel = yawTorque / yawInertia;

  state.vLong += accelLong * dt;
  state.vLat += accelLat * dt;
  state.angularVel += angularAccel * dt;

  // Low-speed tire damping prevents Pacejka oscillation near standstill.
  if (Math.abs(state.vLong) < 8) {
    const lowBlend = clamp(Math.abs(state.vLong) / 8, 0, 1);
    state.vLat *= lerp(0.84, 1.0, lowBlend);
    state.angularVel *= lerp(0.82, 1.0, lowBlend);
  }
  state.angularVel = damp(state.angularVel, 0, state.isDrifting ? 1.8 : 3.2, dt);

  if (Math.abs(state.vLong) < 0.12 && effectiveThrottle < 0.05 && effectiveBrake < 0.05) {
    state.vLong = 0;
    state.vLat = 0;
    state.angularVel = 0;
  }

  if (state.isDrifting) {
    state.driftAngleRad = Math.atan2(state.vLat, Math.max(Math.abs(state.vLong), 4.0));
    const driftGain = Math.abs(state.driftAngleRad) * state.vLong * 18;
    state.driftScoreCurrent += driftGain * dt;
    state.nitro = clamp(
      state.nitro + clamp(Math.abs(state.driftAngleRad) * 0.16, 0, 0.2) * nitroGainRate * dt,
      0,
      1
    );
  } else {
    state.driftAngleRad = damp(state.driftAngleRad, 0, 9, dt);
    if (state.driftScoreCurrent > 10) {
      state.driftScoreTotal += Math.round(state.driftScoreCurrent);
    }
    state.driftScoreCurrent = 0;
  }

  state.aLong = damp(state.aLong, totalLongForce / spec.massKg, 14, dt);
  state.aLat = damp(state.aLat, totalLatForce / spec.massKg, 14, dt);

  // Weighty expressive suspension pitch (squat on launch, forward nod on shift cut, deep dive & rebound on brake/stop)
  const shiftKick = state.shiftCutTimer > 0 ? (state.shiftDirection === 1 ? -0.036 : 0.022) : 0;
  const targetPitch = clamp(state.aLong * 0.0068 + shiftKick, -0.088, 0.092);
  const pitchAccel = (targetPitch - state.pitchRad) * 52 - state.pitchVel * 7.2;
  state.pitchVel += pitchAccel * dt;
  state.pitchRad += state.pitchVel * dt;

  // Expressive lateral roll loading outside tires smoothly in fast corners & power-slides
  const targetRoll = clamp(state.aLat * 0.0072 + state.driftAngleRad * -0.065 + state.yawRel * -0.02, -0.118, 0.118);
  const rollAccel = (targetRoll - state.rollRad) * 58 - state.rollVel * 8.2;
  state.rollVel += rollAccel * dt;
  state.rollRad += state.rollVel * dt;

  // Curvilinear road-frame integration (+yawRel points RIGHT / +d)
  const sinY = Math.sin(state.yawRel);
  const cosY = Math.cos(state.yawRel);
  const metricDenom = Math.max(0.45, 1 - road.curvature * state.d);
  const dsDt = (state.vLong * cosY - state.vLat * sinY) / metricDenom;
  const ddDt = state.vLong * sinY + state.vLat * cosY;

  const prevS = state.s;
  state.s = clamp(state.s + dsDt * dt, 0, trackLength);
  state.d += ddDt * dt;
  state.yawRel += (state.angularVel - road.curvature * dsDt) * dt;
  state.yawRel = clamp(state.yawRel, -1.05, 1.05);

  if (state.s > prevS) {
    state.distanceDrivenM += state.s - prevS;
  }

  // Strict barrier containment prevents car fenders from clipping concrete walls
  const maxLateral = computeLateralLimit(road.halfWidth, road.shoulderWidth, spec.widthM);
  if (Math.abs(state.d) > maxLateral) {
    const sign = Math.sign(state.d);
    const impactSpeed = Math.abs(ddDt);
    state.d = sign * maxLateral;
    state.vLat *= -0.25;
    state.vLong *= clamp(1 - impactSpeed * 0.012, 0.82, 0.98);
    state.yawRel = damp(state.yawRel, 0, 12, dt);
    state.angularVel *= 0.3;
    if (impactSpeed > 1.8) {
      state.wallHitImpulse = Math.max(state.wallHitImpulse, clamp(impactSpeed / 14, 0.2, 1.0));
    }
  }

  // Subtle centering help at high speed keeps road tracking silky on touch controls
  if (assists.steeringAssist && Math.abs(steerInput) < 0.08 && !state.isDrifting) {
    state.yawRel = damp(state.yawRel, 0, 2.2, dt);
  }

  state.kerbRumble = road.surface === 'kerb' ? clamp(speedKmh / 140, 0.15, 1.0) : damp(state.kerbRumble, 0, 14, dt);
  if (road.expansionJoint && speedKmh > 40) {
    state.expansionJointBump = clamp(speedKmh / 240, 0.25, 1.0);
  }

  state.wheelSpinRad += (state.vLong / Math.max(0.2, spec.wheelRadiusM)) * dt;
  const targetWing = state.nitroActive || effectiveBrake > 0.35 ? 1.0 : clamp((speedKmh - 110) / 140, 0, 0.65);
  state.wingDeploy = damp(state.wingDeploy, targetWing, 6, dt);
  const targetBrakeGlow = effectiveBrake > 0.15 && speedKmh > 30 ? clamp(effectiveBrake * (speedKmh / 190), 0.25, 1.0) : 0;
  state.brakeGlow = approach(state.brakeGlow, targetBrakeGlow, dt * (targetBrakeGlow > state.brakeGlow ? 3.5 : 1.4));

  state.topSpeedKmh = Math.max(state.topSpeedKmh, mpsToKmh(Math.max(0, state.vLong)));
}
