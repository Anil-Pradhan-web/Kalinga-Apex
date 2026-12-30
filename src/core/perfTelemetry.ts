import type { FrameLoopStats } from './gameLoop';

export interface SystemPerfStats {
  calls: number;
  totalMs: number;
  avgMsPerCall: number;
  perFrameMs: number;
  maxMs: number;
}

export interface FramePerfStats {
  recordedFrames: number;
  sampleCapacity: number;
  avgFrameMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxFrameMs: number;
  avgFps: number;
  minFps: number;
  longFrames33: number;
  longFrames50: number;
  longFrames100: number;
}

export interface LoopPerfStats {
  fixedTicks: number;
  fixedStepsPerFrameAvg: number;
  maxFixedStepsPerFrame: number;
  catchUpFrames: number;
  droppedBacklogSec: number;
  maxDroppedSec: number;
}

export interface PerfTelemetrySnapshot {
  uptimeSec: number;
  frames: FramePerfStats;
  loop: LoopPerfStats;
  systems: Record<string, SystemPerfStats>;
}

interface SystemAccumulator {
  totalMs: number;
  maxMs: number;
  calls: number;
}

const DEFAULT_SAMPLE_CAPACITY = 1800;

function percentile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  // Nearest-rank percentile: robust for both small debug samples and full capture windows.
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * q) - 1));
  return sorted[index];
}

function round(value: number, digits = 3): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/**
 * Lightweight, allocation-conscious frame telemetry used for Phase 0 mobile baselines.
 * It records raw animation frame times plus named subsystem timings without touching the DOM.
 */
export class PerformanceTelemetry {
  private readonly frameMs: Float32Array;
  private readonly systems = new Map<string, SystemAccumulator>();
  private frameIndex = 0;
  private frameCount = 0;
  private longFrames33 = 0;
  private longFrames50 = 0;
  private longFrames100 = 0;
  private maxFrameMs = 0;

  private loopFrames = 0;
  private fixedTicks = 0;
  private catchUpFrames = 0;
  private maxFixedStepsPerFrame = 0;
  private droppedBacklogSec = 0;
  private maxDroppedSec = 0;
  private startedAtMs = performance.now();

  constructor(sampleCapacity = DEFAULT_SAMPLE_CAPACITY) {
    const capacity = Math.max(60, Math.floor(sampleCapacity));
    this.frameMs = new Float32Array(capacity);
  }

  now(): number {
    return performance.now();
  }

  addSystem(name: string, durationMs: number): void {
    if (!Number.isFinite(durationMs) || durationMs < 0) return;
    let acc = this.systems.get(name);
    if (!acc) {
      acc = { totalMs: 0, maxMs: 0, calls: 0 };
      this.systems.set(name, acc);
    }
    acc.totalMs += durationMs;
    acc.calls += 1;
    if (durationMs > acc.maxMs) acc.maxMs = durationMs;
  }

  recordFrame(stats: FrameLoopStats): void {
    const ms = stats.rawDt * 1000;
    if (Number.isFinite(ms) && ms > 0) {
      const capacity = this.frameMs.length;
      this.frameMs[this.frameIndex] = ms;
      this.frameIndex = (this.frameIndex + 1) % capacity;
      if (this.frameCount < capacity) this.frameCount += 1;
      if (ms > 33.4) this.longFrames33 += 1;
      if (ms > 50) this.longFrames50 += 1;
      if (ms > 100) this.longFrames100 += 1;
      if (ms > this.maxFrameMs) this.maxFrameMs = ms;
    }

    this.loopFrames += 1;
    this.fixedTicks += stats.fixedSteps;
    if (stats.fixedSteps > 1) this.catchUpFrames += 1;
    if (stats.fixedSteps > this.maxFixedStepsPerFrame) this.maxFixedStepsPerFrame = stats.fixedSteps;
    if (stats.droppedSec > 0) {
      this.droppedBacklogSec += stats.droppedSec;
      if (stats.droppedSec > this.maxDroppedSec) this.maxDroppedSec = stats.droppedSec;
    }
  }

  reset(): void {
    this.frameMs.fill(0);
    this.frameIndex = 0;
    this.frameCount = 0;
    this.longFrames33 = 0;
    this.longFrames50 = 0;
    this.longFrames100 = 0;
    this.maxFrameMs = 0;
    this.loopFrames = 0;
    this.fixedTicks = 0;
    this.catchUpFrames = 0;
    this.maxFixedStepsPerFrame = 0;
    this.droppedBacklogSec = 0;
    this.maxDroppedSec = 0;
    this.systems.clear();
    this.startedAtMs = performance.now();
  }

  snapshot(): PerfTelemetrySnapshot {
    const count = this.frameCount;
    const samples: number[] = [];
    if (count < this.frameMs.length) {
      for (let i = 0; i < count; i += 1) samples.push(this.frameMs[i]);
    } else {
      for (let i = 0; i < this.frameMs.length; i += 1) samples.push(this.frameMs[i]);
    }
    samples.sort((a, b) => a - b);

    const avgFrameMs = count > 0 ? samples.reduce((sum, ms) => sum + ms, 0) / count : 0;
    const systems: Record<string, SystemPerfStats> = {};
    for (const [name, acc] of this.systems) {
      systems[name] = {
        calls: acc.calls,
        totalMs: round(acc.totalMs),
        avgMsPerCall: acc.calls > 0 ? round(acc.totalMs / acc.calls) : 0,
        perFrameMs: count > 0 ? round(acc.totalMs / count) : 0,
        maxMs: round(acc.maxMs),
      };
    }

    return {
      uptimeSec: round((performance.now() - this.startedAtMs) / 1000, 2),
      frames: {
        recordedFrames: count,
        sampleCapacity: this.frameMs.length,
        avgFrameMs: round(avgFrameMs),
        p50Ms: round(percentile(samples, 0.5)),
        p95Ms: round(percentile(samples, 0.95)),
        p99Ms: round(percentile(samples, 0.99)),
        maxFrameMs: round(this.maxFrameMs),
        avgFps: avgFrameMs > 0 ? round(1000 / avgFrameMs, 1) : 0,
        minFps: this.maxFrameMs > 0 ? round(1000 / this.maxFrameMs, 1) : 0,
        longFrames33: this.longFrames33,
        longFrames50: this.longFrames50,
        longFrames100: this.longFrames100,
      },
      loop: {
        fixedTicks: this.fixedTicks,
        fixedStepsPerFrameAvg: this.loopFrames > 0 ? round(this.fixedTicks / this.loopFrames, 2) : 0,
        maxFixedStepsPerFrame: this.maxFixedStepsPerFrame,
        catchUpFrames: this.catchUpFrames,
        droppedBacklogSec: round(this.droppedBacklogSec, 3),
        maxDroppedSec: round(this.maxDroppedSec, 3),
      },
      systems,
    };
  }
}
