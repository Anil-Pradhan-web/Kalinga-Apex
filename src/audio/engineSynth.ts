import type {
  AudioMixerSettings,
  CameraMode,
  CarSpec,
  SoundProfileId,
  VehiclePhysicsState,
  ZoneId,
} from '../core/types';
import { clamp, lerp } from '../utils/math';
import { SampleEngineBank } from './sampleLoader';
import { RacingFoleySynth } from './foley';
import { ZoneAmbienceSynth } from './ambience';

interface ProfileTuning {
  firingDivisor: number;
  subRatio: number;
  harmMult: number;
  lpfMin: number;
  lpfMax: number;
  growlHzMin: number;
  growlHzMax: number;
  intakeBoost: number;
  jitterCentsIdle: number;
}

const SOUND_PROFILES: Record<SoundProfileId, ProfileTuning> = {
  v12: { firingDivisor: 4.2, subRatio: 1.15, harmMult: 1.5, lpfMin: 380, lpfMax: 2200, growlHzMin: 240, growlHzMax: 540, intakeBoost: 0.24, jitterCentsIdle: 28 },
  i6Turbo: { firingDivisor: 3.1, subRatio: 0.95, harmMult: 1.33, lpfMin: 320, lpfMax: 1850, growlHzMin: 190, growlHzMax: 420, intakeBoost: 0.28, jitterCentsIdle: 24 },
  v8FlatPlane: { firingDivisor: 3.4, subRatio: 1.0, harmMult: 1.25, lpfMin: 350, lpfMax: 2050, growlHzMin: 205, growlHzMax: 480, intakeBoost: 0.26, jitterCentsIdle: 38 },
  flat6: { firingDivisor: 3.0, subRatio: 1.05, harmMult: 1.5, lpfMin: 360, lpfMax: 2100, growlHzMin: 230, growlHzMax: 510, intakeBoost: 0.22, jitterCentsIdle: 30 },
  v6Hybrid: { firingDivisor: 3.0, subRatio: 0.98, harmMult: 1.4, lpfMin: 340, lpfMax: 1980, growlHzMin: 215, growlHzMax: 460, intakeBoost: 0.25, jitterCentsIdle: 20 },
  evQuad: { firingDivisor: 6.0, subRatio: 0.5, harmMult: 2.0, lpfMin: 620, lpfMax: 2400, growlHzMin: 420, growlHzMax: 920, intakeBoost: 0.04, jitterCentsIdle: 2 },
};

export class EngineAudioRig {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private cabinFilter: BiquadFilterNode | null = null;

  private rpmLowpassA: BiquadFilterNode | null = null;
  private rpmLowpassB: BiquadFilterNode | null = null;
  private exhaustGrowlEq: BiquadFilterNode | null = null;
  private oscFiring: OscillatorNode | null = null;
  private oscHarmonic: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private gainFiring: GainNode | null = null;
  private gainHarmonic: GainNode | null = null;
  private gainSub: GainNode | null = null;
  private jitterPitchGain: GainNode | null = null;
  private jitterAmpGain: GainNode | null = null;
  private intakeFilter: BiquadFilterNode | null = null;
  private intakeGain: GainNode | null = null;

  private readonly sampleBank = new SampleEngineBank();
  private foley: RacingFoleySynth | null = null;
  private ambience: ZoneAmbienceSynth | null = null;
  private loadedCarId = '';
  private usingSamples = false;
  private unlocked = false;
  private previewTimer: number | null = null;
  private previewActive = false;

  getAudioMode(): 'dsp' | 'sample' {
    return this.usingSamples ? 'sample' : 'dsp';
  }

  unlock(settings: AudioMixerSettings, activeCarId?: string): void {
    if (this.unlocked && this.ctx) {
      this.resume();
      this.applyMixer(settings);
      if (activeCarId) this.ensureSamplePack(activeCarId);
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    // 'playback' buffer sizing prevents choppy audio underruns alongside WebGL on Android WebView.
    let ctx: AudioContext;
    try {
      ctx = new AudioCtx({ latencyHint: 'playback' });
    } catch {
      ctx = new AudioCtx();
    }
    this.ctx = ctx;

    const mobileSafeHp = ctx.createBiquadFilter();
    mobileSafeHp.type = 'highpass';
    mobileSafeHp.frequency.setValueAtTime(72, ctx.currentTime);
    mobileSafeHp.Q.setValueAtTime(0.7, ctx.currentTime);

    // Brickwall-style soft limiter stops tiny phone speakers from crackling at peak sums.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.setValueAtTime(-8, ctx.currentTime);
    limiter.knee.setValueAtTime(14, ctx.currentTime);
    limiter.ratio.setValueAtTime(10, ctx.currentTime);
    limiter.attack.setValueAtTime(0.004, ctx.currentTime);
    limiter.release.setValueAtTime(0.12, ctx.currentTime);
    mobileSafeHp.connect(limiter);
    limiter.connect(ctx.destination);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(settings.muted ? 0 : settings.master * 0.62, ctx.currentTime);
    masterGain.connect(mobileSafeHp);
    this.masterGain = masterGain;

    const dryGain = ctx.createGain();
    dryGain.gain.setValueAtTime(0.96, ctx.currentTime);
    dryGain.connect(masterGain);
    this.dryGain = dryGain;

    // Single compact low-pass damped impulse buffer created once (no tinny ringing).
    const convolver = ctx.createConvolver();
    convolver.buffer = this.createDampedImpulse(ctx, 0.42);
    const wetGain = ctx.createGain();
    wetGain.gain.setValueAtTime(0.04, ctx.currentTime);
    convolver.connect(wetGain);
    wetGain.connect(masterGain);
    this.wetGain = wetGain;

    const cabinFilter = ctx.createBiquadFilter();
    cabinFilter.type = 'lowpass';
    cabinFilter.frequency.setValueAtTime(2600, ctx.currentTime);
    cabinFilter.Q.setValueAtTime(0.65, ctx.currentTime);
    cabinFilter.connect(dryGain);
    cabinFilter.connect(convolver);
    this.cabinFilter = cabinFilter;

    const engineGain = ctx.createGain();
    engineGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    engineGain.connect(cabinFilter);
    this.engineGain = engineGain;

    const combustionModGain = ctx.createGain();
    combustionModGain.gain.setValueAtTime(0.92, ctx.currentTime);
    combustionModGain.connect(engineGain);

    const highCutShelf = ctx.createBiquadFilter();
    highCutShelf.type = 'highshelf';
    highCutShelf.frequency.setValueAtTime(2350, ctx.currentTime);
    highCutShelf.gain.setValueAtTime(-10, ctx.currentTime);
    highCutShelf.connect(combustionModGain);

    const rpmLowpassB = ctx.createBiquadFilter();
    rpmLowpassB.type = 'lowpass';
    rpmLowpassB.frequency.setValueAtTime(520, ctx.currentTime);
    rpmLowpassB.Q.setValueAtTime(0.75, ctx.currentTime);
    rpmLowpassB.connect(highCutShelf);
    this.rpmLowpassB = rpmLowpassB;

    const rpmLowpassA = ctx.createBiquadFilter();
    rpmLowpassA.type = 'lowpass';
    rpmLowpassA.frequency.setValueAtTime(460, ctx.currentTime);
    rpmLowpassA.Q.setValueAtTime(0.95, ctx.currentTime);
    rpmLowpassA.connect(rpmLowpassB);
    this.rpmLowpassA = rpmLowpassA;

    const exhaustGrowlEq = ctx.createBiquadFilter();
    exhaustGrowlEq.type = 'peaking';
    exhaustGrowlEq.frequency.setValueAtTime(420, ctx.currentTime);
    exhaustGrowlEq.Q.setValueAtTime(1.1, ctx.currentTime);
    exhaustGrowlEq.gain.setValueAtTime(4.6, ctx.currentTime);
    exhaustGrowlEq.connect(rpmLowpassA);
    this.exhaustGrowlEq = exhaustGrowlEq;

    const chestThumpEq = ctx.createBiquadFilter();
    chestThumpEq.type = 'peaking';
    chestThumpEq.frequency.setValueAtTime(140, ctx.currentTime);
    chestThumpEq.Q.setValueAtTime(0.95, ctx.currentTime);
    chestThumpEq.gain.setValueAtTime(2.2, ctx.currentTime);
    chestThumpEq.connect(exhaustGrowlEq);

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.createWarmTubeCurve(256);
    // Avoid 2x oversample CPU overhead that causes crackle on mid-range Android WebView.
    shaper.oversample = 'none';
    shaper.connect(chestThumpEq);

    const oscFiring = ctx.createOscillator();
    oscFiring.setPeriodicWave(this.createWarmFiringWave(ctx, false));
    oscFiring.frequency.setValueAtTime(95, ctx.currentTime);
    const gainFiring = ctx.createGain();
    gainFiring.gain.setValueAtTime(0.46, ctx.currentTime);

    const oscHarmonic = ctx.createOscillator();
    oscHarmonic.setPeriodicWave(this.createWarmFiringWave(ctx, true));
    oscHarmonic.frequency.setValueAtTime(142, ctx.currentTime);
    oscHarmonic.detune.setValueAtTime(5, ctx.currentTime);
    const gainHarmonic = ctx.createGain();
    gainHarmonic.gain.setValueAtTime(0.22, ctx.currentTime);

    const oscSub = ctx.createOscillator();
    oscSub.type = 'triangle';
    oscSub.frequency.setValueAtTime(64, ctx.currentTime);
    const gainSub = ctx.createGain();
    gainSub.gain.setValueAtTime(0.56, ctx.currentTime);

    oscFiring.connect(gainFiring).connect(shaper);
    oscHarmonic.connect(gainHarmonic).connect(shaper);
    oscSub.connect(gainSub).connect(chestThumpEq);

    const noiseBuffer = this.createNoiseBuffer(ctx, 2.0);
    const jitterSource = ctx.createBufferSource();
    jitterSource.buffer = noiseBuffer;
    jitterSource.loop = true;
    const jitterLp = ctx.createBiquadFilter();
    jitterLp.type = 'lowpass';
    jitterLp.frequency.setValueAtTime(42, ctx.currentTime);
    jitterLp.Q.setValueAtTime(0.8, ctx.currentTime);

    const jitterPitchGain = ctx.createGain();
    jitterPitchGain.gain.setValueAtTime(22, ctx.currentTime);
    jitterSource.connect(jitterLp).connect(jitterPitchGain);
    jitterPitchGain.connect(oscFiring.detune);
    jitterPitchGain.connect(oscHarmonic.detune);
    jitterPitchGain.connect(oscSub.detune);

    const jitterAmpGain = ctx.createGain();
    jitterAmpGain.gain.setValueAtTime(0.14, ctx.currentTime);
    jitterLp.connect(jitterAmpGain);
    jitterAmpGain.connect(combustionModGain.gain);
    this.jitterPitchGain = jitterPitchGain;
    this.jitterAmpGain = jitterAmpGain;

    const intakeSource = ctx.createBufferSource();
    intakeSource.buffer = noiseBuffer;
    intakeSource.loop = true;
    const intakeFilter = ctx.createBiquadFilter();
    intakeFilter.type = 'bandpass';
    intakeFilter.frequency.setValueAtTime(460, ctx.currentTime);
    intakeFilter.Q.setValueAtTime(1.8, ctx.currentTime);
    const intakeGain = ctx.createGain();
    intakeGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    intakeSource.connect(intakeFilter).connect(intakeGain).connect(rpmLowpassA);
    this.intakeFilter = intakeFilter;
    this.intakeGain = intakeGain;

    oscFiring.start();
    oscHarmonic.start();
    oscSub.start();
    jitterSource.start();
    intakeSource.start();
    this.oscFiring = oscFiring;
    this.oscHarmonic = oscHarmonic;
    this.oscSub = oscSub;
    this.gainFiring = gainFiring;
    this.gainHarmonic = gainHarmonic;
    this.gainSub = gainSub;

    const sfxGain = ctx.createGain();
    sfxGain.gain.setValueAtTime(settings.sfx, ctx.currentTime);
    sfxGain.connect(cabinFilter);
    this.sfxGain = sfxGain;
    this.foley = new RacingFoleySynth(ctx, sfxGain, noiseBuffer);

    const ambienceGain = ctx.createGain();
    ambienceGain.gain.setValueAtTime(settings.ambience, ctx.currentTime);
    ambienceGain.connect(masterGain);
    this.ambienceGain = ambienceGain;
    this.ambience = new ZoneAmbienceSynth(ctx, ambienceGain, noiseBuffer);

    this.unlocked = true;
    this.applyMixer(settings);
    if (activeCarId) this.ensureSamplePack(activeCarId);
  }

  private ensureSamplePack(carId: string): void {
    if (!this.ctx || !this.engineGain || this.loadedCarId === carId) return;
    this.loadedCarId = carId;
    this.sampleBank.dispose();
    this.usingSamples = false;
    this.sampleBank
      .tryLoadManifest(this.ctx, carId, this.engineGain)
      .then((ok) => {
        this.usingSamples = ok;
      })
      .catch(() => {
        this.usingSamples = false;
      });
  }

  applyMixer(settings: AudioMixerSettings): void {
    if (!this.ctx || !this.masterGain || !this.sfxGain || !this.ambienceGain) return;
    const t = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(settings.muted ? 0 : settings.master * 0.62, t, 0.045);
    this.sfxGain.gain.setTargetAtTime(settings.sfx, t, 0.045);
    this.ambienceGain.gain.setTargetAtTime(settings.ambience, t, 0.08);
  }

  triggerRevPreview(spec: CarSpec, settings: AudioMixerSettings): void {
    this.unlock(settings, spec.id);
    if (!this.ctx || this.previewActive) return;
    this.previewActive = true;
    const startMs = performance.now();
    const durationMs = 2400;

    if (this.previewTimer !== null) window.clearInterval(this.previewTimer);
    let popped = false;
    this.previewTimer = window.setInterval(() => {
      const elapsed = performance.now() - startMs;
      if (elapsed >= durationMs) {
        if (this.previewTimer !== null) {
          window.clearInterval(this.previewTimer);
          this.previewTimer = null;
        }
        this.previewActive = false;
        return;
      }
      const u = elapsed / durationMs;
      const fakeRpm =
        u < 0.55
          ? lerp(spec.idleRpm, spec.redlineRpm * 0.9, u / 0.55)
          : lerp(spec.redlineRpm * 0.72, spec.idleRpm, (u - 0.55) / 0.45);
      const fakeThrottle = u < 0.52 ? 1.0 : 0.08;
      if (u >= 0.54 && !popped && !spec.isElectric) {
        popped = true;
        this.foley?.triggerExhaustPop(settings.sfx * 0.28);
      }
      this.applyEngineParams(fakeRpm, spec, fakeThrottle, 'chaseNear', settings, false, 110);
    }, 32);
  }

  update(
    state: VehiclePhysicsState,
    spec: CarSpec,
    throttle: number,
    cameraMode: CameraMode,
    zoneId: ZoneId,
    settings: AudioMixerSettings,
    active: boolean,
    dt: number
  ): void {
    if (this.previewActive) return;
    if (!this.unlocked || !this.ctx || !this.engineGain) return;

    const t = this.ctx.currentTime;
    this.ambience?.update(zoneId, settings.muted ? 0 : settings.ambience, t, active);

    if (!active || settings.muted) {
      this.engineGain.gain.setTargetAtTime(0.0001, t, 0.065);
      this.foley?.silence(t);
      return;
    }

    const speedKmh = Math.abs(state.vLong * 3.6);
    const shiftDip = !spec.isElectric && state.shiftCutTimer > 0;
    this.applyEngineParams(state.rpm, spec, throttle, cameraMode, settings, shiftDip, speedKmh);
    this.foley?.update(state, spec, throttle, t, dt);
  }

  triggerPassBy(intensity: number): void {
    this.foley?.triggerPassBy(intensity);
  }

  triggerNearMiss(combo: number): void {
    this.foley?.triggerNearMissPing(combo);
  }

  triggerHorn(): void {
    this.foley?.triggerDistantHorn();
  }

  triggerImpact(intensity: number): void {
    this.foley?.triggerImpact(intensity);
  }

  triggerCheckpoint(): void {
    this.foley?.triggerCheckpointChime();
  }

  triggerCountdownTone(isGo: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isGo ? 784 : 440, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.22, t + 0.016);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + (isGo ? 0.38 : 0.19));
    osc.connect(gain).connect(this.masterGain);
    osc.start(t);
    osc.stop(t + (isGo ? 0.42 : 0.22));
  }

  private applyEngineParams(
    rpm: number,
    spec: CarSpec,
    throttle: number,
    cameraMode: CameraMode,
    settings: AudioMixerSettings,
    shiftDip: boolean,
    speedKmh: number
  ): void {
    if (!this.ctx || !this.engineGain || !this.oscFiring || !this.oscHarmonic || !this.oscSub) return;
    const t = this.ctx.currentTime;
    const profile = SOUND_PROFILES[spec.soundProfile];
    const rpmFrac = clamp((rpm - spec.idleRpm) / Math.max(500, spec.redlineRpm - spec.idleRpm), 0, 1.05);
    const load = clamp(throttle, 0.0, 1.0);

    this.usingSamples = this.sampleBank.update(rpm, load, t);
    const synthScale = this.usingSamples ? 0.0001 : 1.0;

    if (spec.isElectric) {
      // Futuristic quad-motor EV inverter PWM harmonic sweep scaled by vehicle speed
      const evBase = lerp(165, 1180, clamp(speedKmh / 370, 0, 1));
      this.oscSub.frequency.setTargetAtTime(evBase * 0.5, t, 0.03);
      this.oscFiring.frequency.setTargetAtTime(evBase, t, 0.03);
      this.oscHarmonic.frequency.setTargetAtTime(evBase * 1.98, t, 0.03);
      this.gainSub?.gain.setTargetAtTime(0.18 * synthScale, t, 0.04);
      this.gainFiring?.gain.setTargetAtTime(lerp(0.14, 0.42, clamp(speedKmh / 240, 0, 1)) * synthScale, t, 0.04);
      this.gainHarmonic?.gain.setTargetAtTime(lerp(0.06, 0.26, load) * synthScale, t, 0.04);
      this.jitterPitchGain?.gain.setTargetAtTime(1.5, t, 0.06);
      this.jitterAmpGain?.gain.setTargetAtTime(0.02, t, 0.06);
    } else {
      const crankHz = Math.max(18, rpm / 60);
      const subFreq = clamp(crankHz * profile.subRatio, 56, 175);
      const firingFreq = clamp(crankHz * (spec.cylinders / profile.firingDivisor), 76, 510);
      const harmFreq = clamp(firingFreq * profile.harmMult, 110, 760);

      this.oscSub.frequency.setTargetAtTime(subFreq, t, 0.032);
      this.oscFiring.frequency.setTargetAtTime(firingFreq, t, 0.028);
      this.oscHarmonic.frequency.setTargetAtTime(harmFreq, t, 0.028);

      // Subtle hybrid electric boost undertone layered on BayStorm Hybrid
      const hybridLift = spec.soundProfile === 'v6Hybrid' ? 0.08 * load : 0;
      this.gainSub?.gain.setTargetAtTime(lerp(0.64, 0.34, rpmFrac) * synthScale, t, 0.045);
      this.gainFiring?.gain.setTargetAtTime((lerp(0.36, 0.56, rpmFrac) * (0.72 + 0.28 * load) + hybridLift) * synthScale, t, 0.04);
      this.gainHarmonic?.gain.setTargetAtTime(lerp(0.11, 0.32, rpmFrac) * (0.55 + 0.45 * load) * synthScale, t, 0.04);

      this.jitterPitchGain?.gain.setTargetAtTime(lerp(profile.jitterCentsIdle * 0.45, 5, rpmFrac), t, 0.06);
      this.jitterAmpGain?.gain.setTargetAtTime(lerp(0.08, 0.03, rpmFrac), t, 0.06);
    }

    const lpfCutoff = lerp(profile.lpfMin, profile.lpfMax, Math.pow(rpmFrac, 0.85)) * lerp(0.76, 1.04, load);
    this.rpmLowpassA?.frequency.setTargetAtTime(lpfCutoff, t, 0.045);
    this.rpmLowpassB?.frequency.setTargetAtTime(Math.min(2450, lpfCutoff * 1.18), t, 0.045);
    this.exhaustGrowlEq?.frequency.setTargetAtTime(lerp(profile.growlHzMin, profile.growlHzMax, rpmFrac), t, 0.05);

    this.intakeFilter?.frequency.setTargetAtTime(lerp(340, 1180, rpmFrac), t, 0.05);
    this.intakeGain?.gain.setTargetAtTime(
      load * lerp(0.06, profile.intakeBoost, rpmFrac) * (speedKmh > 6 || this.previewActive ? 1 : 0.45) * synthScale,
      t,
      0.045
    );

    const dipMult = shiftDip ? 0.24 : 1.0;
    const baseGain = settings.engine * lerp(0.22, 0.46, 0.35 * rpmFrac + 0.65 * load) * dipMult;
    this.engineGain.gain.setTargetAtTime(baseGain, t, 0.035);

    const isCabin = cameraMode === 'cockpit' || cameraMode === 'hood';
    this.cabinFilter?.frequency.setTargetAtTime(isCabin ? 1280 : 2850, t, 0.08);
    this.dryGain?.gain.setTargetAtTime(isCabin ? 0.99 : 0.95, t, 0.08);
    this.wetGain?.gain.setTargetAtTime(isCabin ? 0.012 : 0.05, t, 0.08);
  }

  private createWarmFiringWave(ctx: AudioContext, upperProfile: boolean): PeriodicWave {
    const harmonics = 14;
    const real = new Float32Array(harmonics + 1);
    const imag = new Float32Array(harmonics + 1);
    for (let n = 1; n <= harmonics; n++) {
      const rolloff = upperProfile ? Math.pow(n, -1.75) : Math.pow(n, -1.55);
      const boost = n === 1 ? 1.0 : n === 2 ? 0.72 : n === 3 ? 0.58 : n === 4 ? 0.38 : 1.0;
      imag[n] = rolloff * boost * (upperProfile && n % 2 === 0 ? 0.75 : 1.0);
    }
    return ctx.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  private createWarmTubeCurve(samples: number): Float32Array<ArrayBuffer> {
    const buffer = new ArrayBuffer(samples * Float32Array.BYTES_PER_ELEMENT);
    const curve = new Float32Array(buffer);
    const drive = 1.48;
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = Math.tanh(x * drive + 0.08 * x * x) / Math.tanh(drive);
    }
    return curve;
  }

  private createDampedImpulse(ctx: AudioContext, durationSec: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const decay = Math.pow(1 - i / len, 3.6);
        const raw = (Math.random() * 2 - 1) * decay * 0.35;
        lp = lp * 0.86 + raw * 0.14;
        data[i] = lp;
      }
    }
    return buffer;
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  resume(): void {
    if (!this.ctx) return;
    const state = this.ctx.state as string;
    if (state === 'suspended' || state === 'interrupted') {
      this.ctx.resume().catch(() => undefined);
    }
  }

  suspend(): void {
    if (this.previewTimer !== null) {
      window.clearInterval(this.previewTimer);
      this.previewTimer = null;
      this.previewActive = false;
    }
    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => undefined);
    }
  }

  dispose(): void {
    this.suspend();
    this.sampleBank.dispose();
    if (this.ctx) {
      this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    this.unlocked = false;
  }
}
