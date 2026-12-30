export interface FrameLoopStats {
  /** Unclamped real time since the previous animation frame, in seconds. */
  rawDt: number;
  /** Clamped frame delta handed to render-side smoothing, in seconds. */
  frameDt: number;
  /** Interpolation factor between the previous and current fixed step. */
  alpha: number;
  /** Number of fixed simulation ticks executed in this animation frame. */
  fixedSteps: number;
  /** Simulation backlog dropped because the catch-up cap was reached, in seconds. */
  droppedSec: number;
}

export interface FixedTimestepLoopOptions {
  /** Physics update frequency in Hz. Defaults to a mobile-friendly 60 Hz. */
  fixedHz?: number;
  /** Maximum real time consumed in one animation frame, in seconds. */
  maxFrameDt?: number;
  /** Hard cap on fixed ticks per animation frame to prevent catch-up spirals. */
  maxSubSteps?: number;
}

export interface GameLoopCallbacks {
  onFixedUpdate(fixedDt: number): void;
  onRender(frameDt: number, alpha: number): void;
  onFpsSample?(fps: number): void;
  onFrameStats?(stats: FrameLoopStats): void;
}

export class FixedTimestepLoop {
  private readonly fixedDt: number;
  private readonly maxFrameDt: number;
  private readonly maxSubSteps: number;
  private readonly callbacks: GameLoopCallbacks;

  private rafId: number | null = null;
  private running = false;
  private lastTimeMs = 0;
  private accumulator = 0;
  private fpsFrames = 0;
  private fpsElapsed = 0;

  constructor(callbacks: GameLoopCallbacks, options: FixedTimestepLoopOptions = {}) {
    this.callbacks = callbacks;
    const fixedHz = Math.max(1, Math.floor(options.fixedHz ?? 60));
    this.fixedDt = 1 / fixedHz;
    this.maxFrameDt = Math.max(this.fixedDt, options.maxFrameDt ?? 0.1);
    this.maxSubSteps = Math.max(1, Math.floor(options.maxSubSteps ?? 3));
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTimeMs = performance.now();
    this.accumulator = 0;
    this.fpsFrames = 0;
    this.fpsElapsed = 0;
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private readonly tick = (nowMs: number): void => {
    if (!this.running) return;
    const rawDt = Math.max(0, (nowMs - this.lastTimeMs) / 1000);
    this.lastTimeMs = nowMs;
    const frameDt = Math.min(rawDt, this.maxFrameDt);
    this.accumulator += frameDt;

    let fixedSteps = 0;
    while (fixedSteps < this.maxSubSteps && this.accumulator >= this.fixedDt) {
      this.callbacks.onFixedUpdate(this.fixedDt);
      this.accumulator -= this.fixedDt;
      fixedSteps += 1;
    }

    let droppedSec = 0;
    if (this.accumulator >= this.fixedDt) {
      // Drop the backlog once the catch-up cap is hit. On a device that cannot sustain
      // 20 FPS this produces controlled slow-motion instead of an ever-growing spiral.
      droppedSec = this.accumulator;
      this.accumulator = 0;
    }

    const alpha = Math.min(1, Math.max(0, this.accumulator / this.fixedDt));
    this.callbacks.onRender(frameDt, alpha);
    this.callbacks.onFrameStats?.({ rawDt, frameDt, alpha, fixedSteps, droppedSec });

    this.fpsFrames += 1;
    this.fpsElapsed += rawDt;
    if (this.fpsElapsed >= 0.5) {
      this.callbacks.onFpsSample?.(Math.round(this.fpsFrames / this.fpsElapsed));
      this.fpsFrames = 0;
      this.fpsElapsed = 0;
    }

    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.tick);
  };
}
