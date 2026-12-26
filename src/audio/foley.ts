import type { CarSpec, VehiclePhysicsState } from '../core/types';
import { clamp, lerp } from '../utils/math';

export class RacingFoleySynth {
  private readonly ctx: AudioContext;
  private readonly sfxBus: AudioNode;
  private readonly noiseBuffer: AudioBuffer;
  private readonly tireFilter: BiquadFilterNode;
  private readonly tireGain: GainNode;
  private readonly windFilter: BiquadFilterNode;
  private readonly windGain: GainNode;
  private readonly turboOsc: OscillatorNode;
  private readonly turboGain: GainNode;
  private prevThrottle = 0;
  private prevShiftTimer = 0;
  private lastJointMs = 0;
  private lastKerbMs = 0;
  private lastHornMs = 0;
  private lastPassMs = 0;
  private boostPressure = 0;

  constructor(ctx: AudioContext, sfxBus: AudioNode, noiseBuffer: AudioBuffer) {
    this.ctx = ctx;
    this.sfxBus = sfxBus;
    this.noiseBuffer = noiseBuffer;

    const tireSource = ctx.createBufferSource();
    tireSource.buffer = noiseBuffer;
    tireSource.loop = true;
    const tireFilter = ctx.createBiquadFilter();
    tireFilter.type = 'bandpass';
    tireFilter.frequency.setValueAtTime(1250, ctx.currentTime);
    tireFilter.Q.setValueAtTime(3.6, ctx.currentTime);
    const tireGain = ctx.createGain();
    tireGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    tireSource.connect(tireFilter).connect(tireGain).connect(sfxBus);
    tireSource.start();
    this.tireFilter = tireFilter;
    this.tireGain = tireGain;

    const windSource = ctx.createBufferSource();
    windSource.buffer = noiseBuffer;
    windSource.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.setValueAtTime(480, ctx.currentTime);
    const windGain = ctx.createGain();
    windGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    windSource.connect(windFilter).connect(windGain).connect(sfxBus);
    windSource.start();
    this.windFilter = windFilter;
    this.windGain = windGain;

    // Turbo spool whistle (active only on turbocharged cars)
    const turboOsc = ctx.createOscillator();
    turboOsc.type = 'sine';
    turboOsc.frequency.setValueAtTime(900, ctx.currentTime);
    const turboGain = ctx.createGain();
    turboGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    turboOsc.connect(turboGain).connect(sfxBus);
    turboOsc.start();
    this.turboOsc = turboOsc;
    this.turboGain = turboGain;
  }

  silence(timeSec: number): void {
    this.tireGain.gain.setTargetAtTime(0.0001, timeSec, 0.06);
    this.windGain.gain.setTargetAtTime(0.0001, timeSec, 0.06);
    this.turboGain.gain.setTargetAtTime(0.0001, timeSec, 0.06);
  }

  update(state: VehiclePhysicsState, spec: CarSpec, throttle: number, timeSec: number, dt: number): void {
    const speedKmh = Math.abs(state.vLong * 3.6);
    const rpmFrac = clamp((state.rpm - spec.idleRpm) / Math.max(500, spec.redlineRpm - spec.idleRpm), 0, 1.05);

    // Slip & surface-mapped tire scrub / wet hiss / sand gravel roar
    const slipLevel = state.isDrifting
      ? clamp(Math.abs(state.driftAngleRad) * 2.1, 0.22, 0.9)
      : clamp(Math.abs(state.slipRear) * 1.65 - 0.22, 0, 0.38);
    const isShoulder = state.surface === 'shoulder';
    const isWet = state.surface === 'wet';
    const surfGain = isShoulder ? slipLevel * 0.45 + clamp(speedKmh / 190, 0, 0.28) : isWet ? slipLevel * 0.8 + clamp(speedKmh / 240, 0, 0.16) : slipLevel;
    this.tireFilter.frequency.setTargetAtTime(isShoulder ? 520 : isWet ? 2100 : 1320, timeSec, 0.06);
    this.tireFilter.Q.setTargetAtTime(isShoulder || isWet ? 0.9 : 3.6, timeSec, 0.06);
    this.tireGain.gain.setTargetAtTime(surfGain * 0.15 * (speedKmh > 18 ? 1 : 0), timeSec, 0.05);

    // Aerodynamic wind rush + slipstream hiss boost
    const windLevel = clamp((speedKmh - 55) / 280, 0, 1);
    this.windFilter.frequency.setTargetAtTime(
      280 + windLevel * 1020 + (state.nitroActive ? 420 : 0) + (state.inSlipstream ? 260 : 0),
      timeSec,
      0.065
    );
    this.windGain.gain.setTargetAtTime(windLevel * (state.inSlipstream ? 0.16 : 0.12), timeSec, 0.065);

    // Turbo spool whistle & BOV flutter (never plays on EV or NA engines)
    if (spec.turbocharged && !spec.isElectric) {
      const targetBoost = throttle > 0.35 ? clamp(rpmFrac * throttle, 0, 1) : 0;
      this.boostPressure = lerp(this.boostPressure, targetBoost, 1 - Math.exp(-3.5 * dt));
      this.turboOsc.frequency.setTargetAtTime(1150 + this.boostPressure * 2450, timeSec, 0.05);
      this.turboGain.gain.setTargetAtTime(this.boostPressure * 0.032, timeSec, 0.05);

      if (this.prevThrottle > 0.55 && throttle < 0.18 && this.boostPressure > 0.32) {
        this.triggerBlowOffValve(this.boostPressure);
        this.boostPressure *= 0.15;
      }
    } else {
      this.turboGain.gain.setTargetAtTime(0.0001, timeSec, 0.05);
    }

    // ICE-only shift ignition cut pop & aggressive lift-off burble
    if (!spec.isElectric) {
      if (state.shiftCutTimer > 0 && this.prevShiftTimer === 0 && state.shiftDirection === 1) {
        this.triggerExhaustPop(spec.soundProfile === 'v8FlatPlane' ? 0.3 : 0.22);
      }
      if (
        this.prevThrottle > 0.65 &&
        throttle < 0.15 &&
        rpmFrac > 0.52 &&
        (spec.soundProfile === 'v8FlatPlane' || spec.soundProfile === 'v12' || spec.soundProfile === 'flat6')
      ) {
        this.triggerExhaustPop(0.18);
      }
    }

    // Hirakud Dam & flyover expansion-joint ba-dum thump
    const nowMs = performance.now();
    if (state.expansionJointBump > 0.45 && speedKmh > 45 && nowMs - this.lastJointMs > 260) {
      this.lastJointMs = nowMs;
      this.triggerThump(0.2 * state.expansionJointBump, 92);
    }
    if (state.kerbRumble > 0.38 && nowMs - this.lastKerbMs > 125) {
      this.lastKerbMs = nowMs;
      this.triggerThump(0.08 * state.kerbRumble, 64);
    }

    this.prevThrottle = throttle;
    this.prevShiftTimer = state.shiftCutTimer;
  }

  triggerExhaustPop(level: number): void {
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(118 + Math.random() * 26, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.095);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(440, t);
    gain.gain.setValueAtTime(Math.max(0.001, level), t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.105);
    osc.connect(filter).connect(gain).connect(this.sfxBus);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  triggerBlowOffValve(boost: number): void {
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2400, t);
    filter.frequency.exponentialRampToValueAtTime(980, t + 0.24);
    filter.Q.setValueAtTime(2.6, t);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.11 * boost, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
    src.connect(filter).connect(gain).connect(this.sfxBus);
    src.start(t);
    src.stop(t + 0.28);
  }

  triggerPassBy(intensity: number): void {
    const nowMs = performance.now();
    if (nowMs - this.lastPassMs < 240) return;
    this.lastPassMs = nowMs;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(980, t);
    filter.frequency.exponentialRampToValueAtTime(210, t + 0.34);
    filter.Q.setValueAtTime(1.4, t);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.16 * intensity, t + 0.07);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
    src.connect(filter).connect(gain).connect(this.sfxBus);
    src.start(t);
    src.stop(t + 0.38);
  }

  triggerNearMissPing(combo: number): void {
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(620 + combo * 90, t);
    osc.frequency.exponentialRampToValueAtTime(880 + combo * 110, t + 0.14);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.14, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    osc.connect(gain).connect(this.sfxBus);
    osc.start(t);
    osc.stop(t + 0.2);
  }

  triggerDistantHorn(): void {
    const nowMs = performance.now();
    if (nowMs - this.lastHornMs < 1800) return;
    this.lastHornMs = nowMs;
    const t = this.ctx.currentTime;
    for (const freq of [392, 494]) {
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(980, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.045, t + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
      osc.connect(filter).connect(gain).connect(this.sfxBus);
      osc.start(t);
      osc.stop(t + 0.28);
    }
  }

  triggerImpact(intensity: number): void {
    this.triggerThump(clamp(intensity * 0.34, 0.12, 0.36), 72);
  }

  triggerCheckpointChime(): void {
    const t = this.ctx.currentTime;
    for (const [idx, freq] of [523, 659, 784].entries()) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t + idx * 0.06);
      gain.gain.setValueAtTime(0.0001, t + idx * 0.06);
      gain.gain.linearRampToValueAtTime(0.11, t + idx * 0.06 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + idx * 0.06 + 0.26);
      osc.connect(gain).connect(this.sfxBus);
      osc.start(t + idx * 0.06);
      osc.stop(t + idx * 0.06 + 0.28);
    }
  }

  private triggerThump(level: number, startHz: number): void {
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startHz, t);
    osc.frequency.exponentialRampToValueAtTime(28, t + 0.14);
    gain.gain.setValueAtTime(level, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    osc.connect(gain).connect(this.sfxBus);
    osc.start(t);
    osc.stop(t + 0.18);
  }
}
