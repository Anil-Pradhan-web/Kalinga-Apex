import { clamp } from '../utils/math';

export const ENDLESS_WRAP_TRIGGER_MARGIN_M = 45;

export interface EndlessWrapResolution {
  wrapped: boolean;
  s: number;
}

/**
 * Returns the loop start position once an Endless run reaches the end margin,
 * or null while the run is still on the main corridor. Allocation-free for fixed-tick use.
 */
export function getEndlessWrapTargetS(
  currentS: number,
  trackLength: number,
  loopStartS: number,
  triggerMarginM = ENDLESS_WRAP_TRIGGER_MARGIN_M
): number | null {
  const length = Math.max(1, trackLength);
  const margin = Math.max(0, Math.min(triggerMarginM, length - 1));
  const triggerS = Math.max(1, length - margin);
  if (currentS < triggerS) return null;
  return clamp(loopStartS, 0, Math.max(0, triggerS - 1));
}

/**
 * Loops an Endless run back to its configured start point before the road ends.
 * Using the run's own start preserves "START FROM <zone>" selected on the map.
 */
export function resolveEndlessWrap(
  currentS: number,
  trackLength: number,
  loopStartS: number,
  triggerMarginM = ENDLESS_WRAP_TRIGGER_MARGIN_M
): EndlessWrapResolution {
  const target = getEndlessWrapTargetS(currentS, trackLength, loopStartS, triggerMarginM);
  return target === null ? { wrapped: false, s: currentS } : { wrapped: true, s: target };
}
