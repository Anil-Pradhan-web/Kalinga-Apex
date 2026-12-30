import type { GhostSample } from '../core/types';
import { lerp } from '../utils/math';

const SAMPLE_INTERVAL_SEC = 0.2;
export const MAX_GHOST_SAMPLES = 360;

export class GhostRecorder {
  private samples: GhostSample[] = [];
  private nextSampleTime = 0;

  reset(): void {
    this.samples = [];
    this.nextSampleTime = 0;
  }

  record(timeSec: number, s: number, d: number, yawRel: number): void {
    if (this.samples.length >= MAX_GHOST_SAMPLES) return;
    if (timeSec < this.nextSampleTime) return;
    this.nextSampleTime = timeSec + SAMPLE_INTERVAL_SEC;
    // Compact rounded integer tuple keeps Android WebView localStorage footprint tiny (~6-8 KB per zone)
    this.samples.push([
      Math.round(timeSec * 1000),
      Math.round(s * 10) / 10,
      Math.round(d * 100) / 100,
      Math.round(yawRel * 1000),
    ]);
  }

  getSamples(): GhostSample[] {
    return this.samples.slice();
  }

  getCount(): number {
    return this.samples.length;
  }
}

export interface InterpolatedGhostPose {
  s: number;
  d: number;
  yawRel: number;
  active: boolean;
}

export function sampleGhostReplay(
  samples: readonly GhostSample[] | undefined,
  timeSec: number,
  out: InterpolatedGhostPose = { s: 0, d: 0, yawRel: 0, active: false }
): InterpolatedGhostPose {
  if (!samples || samples.length < 2) {
    out.s = 0;
    out.d = 0;
    out.yawRel = 0;
    out.active = false;
    return out;
  }
  const timeMs = timeSec * 1000;
  const last = samples[samples.length - 1];
  if (timeMs >= last[0]) {
    out.s = last[1];
    out.d = last[2];
    out.yawRel = last[3] / 1000;
    out.active = false;
    return out;
  }

  // Binary search bracket
  let lo = 0;
  let hi = samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid][0] <= timeMs) lo = mid;
    else hi = mid;
  }
  const a = samples[lo];
  const b = samples[hi];
  const span = Math.max(1, b[0] - a[0]);
  const t = Math.max(0, Math.min(1, (timeMs - a[0]) / span));

  out.s = lerp(a[1], b[1], t);
  out.d = lerp(a[2], b[2], t);
  out.yawRel = lerp(a[3], b[3], t) / 1000;
  out.active = true;
  return out;
}
