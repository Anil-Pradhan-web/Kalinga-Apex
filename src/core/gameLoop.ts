export interface GameLoopCallbacks {
  onFixedUpdate(fixedDt: number): void;
  onRender(frameDt: number, alpha: number): void;
  onFpsSample?(fps: number): void;
}

export class FixedTimestepLoop {
  private readonly fixedDt: number;
  private readonly maxFrameDt: number;
  private readonly callbacks: GameLoopCallbacks;

  private rafId: number | null = null;
  private running = false;
  private lastTimeMs = 0;
  private accumulator = 0;
  private fpsFrames = 0;
  private fpsElapsed = 0;

  constructor(callbacks: GameLoopCallbacks, fixedHz = 120, maxFrameDt = 0.05) {
    this.callbacks = callbacks;
    this.fixedDt = 1 / fixedHz;
    this.maxFrameDt = maxFrameDt;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTimeMs = performance.now();
    this.accumulator = 0;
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
    const clampedDt = Math.min(rawDt, this.maxFrameDt);

    this.accumulator += clampedDt;
    while (this.accumulator >= this.fixedDt) {
      this.callbacks.onFixedUpdate(this.fixedDt);
      this.accumulator -= this.fixedDt;
    }

    const alpha = this.accumulator / this.fixedDt;
    this.callbacks.onRender(clampedDt, alpha);

    this.fpsFrames += 1;
    this.fpsElapsed += rawDt;
    if (this.fpsElapsed >= 0.5) {
      this.callbacks.onFpsSample?.(Math.round(this.fpsFrames / this.fpsElapsed));
      this.fpsFrames = 0;
      this.fpsElapsed = 0;
    }

    this.rafId = requestAnimationFrame(this.tick);
  };
}
