import type { VehiclePhysicsState } from './types';
import { clamp, lerp } from '../utils/math';

const TELEPORT_S_M = 25;
const TELEPORT_D_M = 8;

export function copyVehicleState(dst: VehiclePhysicsState, src: VehiclePhysicsState): void {
  Object.assign(dst, src);
}

/**
 * Fills `dst` with the render-time pose between the previous and current fixed physics states.
 * Discrete fields (gear, drifting flags, surface, shift direction) always come from `curr`.
 * Large jumps (endless wrap, restart, collision teleport) snap instead of sweeping across the map.
 */
export function interpolateVehicleState(
  dst: VehiclePhysicsState,
  prev: VehiclePhysicsState,
  curr: VehiclePhysicsState,
  alpha: number
): void {
  Object.assign(dst, curr);
  const t = clamp(alpha, 0, 1);
  if (t >= 1) return;
  if (Math.abs(curr.s - prev.s) > TELEPORT_S_M || Math.abs(curr.d - prev.d) > TELEPORT_D_M) return;

  dst.s = lerp(prev.s, curr.s, t);
  dst.d = lerp(prev.d, curr.d, t);
  dst.yawRel = lerp(prev.yawRel, curr.yawRel, t);
  dst.vLong = lerp(prev.vLong, curr.vLong, t);
  dst.vLat = lerp(prev.vLat, curr.vLat, t);
  dst.angularVel = lerp(prev.angularVel, curr.angularVel, t);
  dst.steerAngle = lerp(prev.steerAngle, curr.steerAngle, t);
  dst.aLong = lerp(prev.aLong, curr.aLong, t);
  dst.aLat = lerp(prev.aLat, curr.aLat, t);
  dst.pitchRad = lerp(prev.pitchRad, curr.pitchRad, t);
  dst.pitchVel = lerp(prev.pitchVel, curr.pitchVel, t);
  dst.rollRad = lerp(prev.rollRad, curr.rollRad, t);
  dst.rollVel = lerp(prev.rollVel, curr.rollVel, t);
  dst.rpm = lerp(prev.rpm, curr.rpm, t);
  dst.shiftCutTimer = lerp(prev.shiftCutTimer, curr.shiftCutTimer, t);
  dst.nitro = lerp(prev.nitro, curr.nitro, t);
  dst.driftAngleRad = lerp(prev.driftAngleRad, curr.driftAngleRad, t);
  dst.driftScoreCurrent = lerp(prev.driftScoreCurrent, curr.driftScoreCurrent, t);
  dst.slipFront = lerp(prev.slipFront, curr.slipFront, t);
  dst.slipRear = lerp(prev.slipRear, curr.slipRear, t);
  dst.wheelSpinRad = lerp(prev.wheelSpinRad, curr.wheelSpinRad, t);
  dst.wingDeploy = lerp(prev.wingDeploy, curr.wingDeploy, t);
  dst.brakeGlow = lerp(prev.brakeGlow, curr.brakeGlow, t);
  dst.wallHitImpulse = lerp(prev.wallHitImpulse, curr.wallHitImpulse, t);
  dst.kerbRumble = lerp(prev.kerbRumble, curr.kerbRumble, t);
  dst.expansionJointBump = lerp(prev.expansionJointBump, curr.expansionJointBump, t);
}
