export interface TrafficPushResolution {
  d: number;
  wallBlocked: boolean;
}

/**
 * Shared safe lateral envelope so vehicle physics and traffic deflections agree
 * on the exact barrier position and never let a push shove the car into a wall.
 */
export function computeLateralLimit(halfWidth: number, shoulderWidth: number, vehicleWidthM: number): number {
  return Math.max(0.35, halfWidth + shoulderWidth - vehicleWidthM * 0.55 - 0.14);
}

export function resolveTrafficPush(
  currentD: number,
  pushSign: number,
  overlap: number,
  maxLateral: number
): TrafficPushResolution {
  const sign = pushSign >= 0 ? 1 : -1;
  const limit = Math.max(0.1, maxLateral);
  const desired = currentD + sign * Math.max(0, overlap);
  const d = Math.max(-limit, Math.min(limit, desired));
  return { d, wallBlocked: Math.abs(d - desired) > 1e-6 };
}
