import type { QualityPresetId } from './types';
import { stepQualityPreset } from './qualityPresets';

export interface AdaptiveQualityOptions {
  /** Sustained FPS below this triggers a normal one-step downgrade. */
  downgradeFps?: number;
  /** Sustained severe FPS below this triggers a faster one-step downgrade. */
  severeFps?: number;
  /** Sustained FPS above this allows a one-step upgrade back toward the user's selection. */
  upgradeFps?: number;
  downgradeHoldSec?: number;
  severeHoldSec?: number;
  upgradeHoldSec?: number;
  cooldownSec?: number;
}

const DEFAULTS: Required<AdaptiveQualityOptions> = {
  downgradeFps: 44,
  severeFps: 30,
  upgradeFps: 56,
  downgradeHoldSec: 3.5,
  severeHoldSec: 1.5,
  upgradeHoldSec: 9,
  cooldownSec: 10,
};

const SAMPLE_MIN_DT_SEC = 0.05;
const SAMPLE_MAX_DT_SEC = 0.75;
const SAMPLE_GAP_RESET_SEC = 1.25;

function clampDt(dtSec: number): number {
  if (!Number.isFinite(dtSec) || dtSec <= 0) return SAMPLE_MIN_DT_SEC;
  // FPS samples arrive every ~0.5 s; clamp outliers while long gaps reset accumulation.
  return Math.min(SAMPLE_MAX_DT_SEC, Math.max(SAMPLE_MIN_DT_SEC, dtSec));
}

/**
 * Runtime-only quality governor. The user's stored quality target is preserved; this class
 * only reports a lower/higher override after sustained evidence, with separate thresholds
 * and hold windows so performance hovering near the boundary cannot flap.
 */
export class AdaptiveQualityGovernor {
  private readonly opts: Required<AdaptiveQualityOptions>;
  private target: QualityPresetId;
  private current: QualityPresetId;
  private lastTimestampMs: number | null = null;
  private lowAccumSec = 0;
  private severeAccumSec = 0;
  private highAccumSec = 0;
  private cooldownUntilMs = 0;
  private downgrades = 0;
  private upgrades = 0;

  constructor(target: QualityPresetId, options: AdaptiveQualityOptions = {}) {
    this.opts = { ...DEFAULTS, ...options };
    this.target = target;
    this.current = target;
  }

  reset(target: QualityPresetId, nowMs: number): void {
    this.target = target;
    this.current = target;
    this.lastTimestampMs = null;
    this.lowAccumSec = 0;
    this.severeAccumSec = 0;
    this.highAccumSec = 0;
    this.cooldownUntilMs = nowMs + this.opts.cooldownSec * 1000;
  }

  get currentQuality(): QualityPresetId {
    return this.current;
  }

  get targetQuality(): QualityPresetId {
    return this.target;
  }

  get isOverridden(): boolean {
    return this.current !== this.target;
  }

  getStats(nowMs: number): {
    downgrades: number;
    upgrades: number;
    cooldownRemainingSec: number;
  } {
    return {
      downgrades: this.downgrades,
      upgrades: this.upgrades,
      cooldownRemainingSec: Math.max(0, (this.cooldownUntilMs - nowMs) / 1000),
    };
  }

  /**
   * Feed one FPS sample. Returns the new active quality when a step should be applied,
   * otherwise null. `active` should be false outside active gameplay (menus, pause, garage).
   */
  update(fps: number, nowMs: number, active: boolean): QualityPresetId | null {
    if (!active || !Number.isFinite(fps) || fps <= 0) {
      this.lastTimestampMs = nowMs;
      this.lowAccumSec = 0;
      this.severeAccumSec = 0;
      this.highAccumSec = 0;
      return null;
    }

    const prevTs = this.lastTimestampMs;
    this.lastTimestampMs = nowMs;

    if (nowMs < this.cooldownUntilMs) {
      // Do not bank downgrade/upgrade credit while a freshly applied preset is settling.
      this.resetAccumulators();
      return null;
    }

    const rawDtSec = prevTs === null ? 0 : (nowMs - prevTs) / 1000;
    if (rawDtSec > SAMPLE_GAP_RESET_SEC) {
      // Tab switch, pause, or debugger stall: never bank stale wall time as sustained low FPS.
      this.resetAccumulators();
      return null;
    }
    const dtSec = prevTs === null ? SAMPLE_MIN_DT_SEC : clampDt(rawDtSec);

    if (fps < this.opts.severeFps) {
      this.severeAccumSec += dtSec;
    } else {
      this.severeAccumSec = 0;
    }
    if (fps < this.opts.downgradeFps) {
      this.lowAccumSec += dtSec;
    } else {
      this.lowAccumSec = 0;
    }
    if (fps > this.opts.upgradeFps) {
      this.highAccumSec += dtSec;
    } else {
      this.highAccumSec = 0;
    }

    if (
      this.severeAccumSec >= this.opts.severeHoldSec ||
      this.lowAccumSec >= this.opts.downgradeHoldSec
    ) {
      const lower = stepQualityPreset(this.current, -1);
      if (lower) {
        this.current = lower;
        this.downgrades += 1;
        this.afterChange(nowMs);
        return lower;
      }
      this.resetAccumulators();
      return null;
    }

    if (this.highAccumSec >= this.opts.upgradeHoldSec && this.current !== this.target) {
      const higher = stepQualityPreset(this.current, 1);
      if (higher && this.isAtOrBelowTarget(higher)) {
        this.current = higher;
        this.upgrades += 1;
        this.afterChange(nowMs);
        return higher;
      }
      this.highAccumSec = 0;
    }

    return null;
  }

  private isAtOrBelowTarget(candidate: QualityPresetId): boolean {
    const order: readonly QualityPresetId[] = ['low', 'medium', 'high'];
    return order.indexOf(candidate) <= order.indexOf(this.target);
  }

  private afterChange(nowMs: number): void {
    this.resetAccumulators();
    this.cooldownUntilMs = nowMs + this.opts.cooldownSec * 1000;
  }

  private resetAccumulators(): void {
    this.lowAccumSec = 0;
    this.severeAccumSec = 0;
    this.highAccumSec = 0;
  }
}
