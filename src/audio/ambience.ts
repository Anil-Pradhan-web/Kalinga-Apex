import type { ZoneId } from '../core/types';

export class ZoneAmbienceSynth {
  private readonly bedGain: GainNode;
  private readonly bedFilter: BiquadFilterNode;
  private readonly surfLfoGain: GainNode;

  constructor(ctx: AudioContext, destination: AudioNode, noiseBuffer: AudioBuffer) {
    const bedGain = ctx.createGain();
    bedGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    bedGain.connect(destination);
    this.bedGain = bedGain;

    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    src.loop = true;

    const bedFilter = ctx.createBiquadFilter();
    bedFilter.type = 'bandpass';
    bedFilter.frequency.setValueAtTime(360, ctx.currentTime);
    bedFilter.Q.setValueAtTime(0.7, ctx.currentTime);
    src.connect(bedFilter).connect(bedGain);
    src.start();
    this.bedFilter = bedFilter;

    // Gentle ocean wave breathing LFO for Gopalpur / Puri–Konark coast
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.18, ctx.currentTime);
    const surfLfoGain = ctx.createGain();
    surfLfoGain.gain.setValueAtTime(0.0, ctx.currentTime);
    lfo.connect(surfLfoGain).connect(bedGain.gain);
    lfo.start();
    this.surfLfoGain = surfLfoGain;
  }

  update(zoneId: ZoneId, volume: number, timeSec: number, active: boolean): void {
    if (!active || volume <= 0.001) {
      this.bedGain.gain.setTargetAtTime(0.0001, timeSec, 0.2);
      this.surfLfoGain.gain.setTargetAtTime(0.0, timeSec, 0.2);
      return;
    }

    switch (zoneId) {
      case 'gopalpur':
      case 'puriKonark':
        this.bedFilter.frequency.setTargetAtTime(480, timeSec, 0.4);
        this.bedFilter.Q.setTargetAtTime(0.55, timeSec, 0.4);
        this.bedGain.gain.setTargetAtTime(volume * 0.14, timeSec, 0.35);
        this.surfLfoGain.gain.setTargetAtTime(volume * 0.07, timeSec, 0.35);
        break;
      case 'hirakud':
        // Roaring misty spillway roar
        this.bedFilter.frequency.setTargetAtTime(320, timeSec, 0.4);
        this.bedFilter.Q.setTargetAtTime(0.42, timeSec, 0.4);
        this.bedGain.gain.setTargetAtTime(volume * 0.24, timeSec, 0.35);
        this.surfLfoGain.gain.setTargetAtTime(0.02 * volume, timeSec, 0.35);
        break;
      case 'bhubaneswar':
        // Distant soft night urban hum
        this.bedFilter.frequency.setTargetAtTime(210, timeSec, 0.4);
        this.bedFilter.Q.setTargetAtTime(1.1, timeSec, 0.4);
        this.bedGain.gain.setTargetAtTime(volume * 0.08, timeSec, 0.35);
        this.surfLfoGain.gain.setTargetAtTime(0.0, timeSec, 0.35);
        break;
      case 'chilika':
        this.bedFilter.frequency.setTargetAtTime(640, timeSec, 0.4);
        this.bedFilter.Q.setTargetAtTime(0.9, timeSec, 0.4);
        this.bedGain.gain.setTargetAtTime(volume * 0.09, timeSec, 0.35);
        this.surfLfoGain.gain.setTargetAtTime(0.02 * volume, timeSec, 0.35);
        break;
      case 'berhampur':
      default:
        this.bedFilter.frequency.setTargetAtTime(290, timeSec, 0.4);
        this.bedFilter.Q.setTargetAtTime(0.8, timeSec, 0.4);
        this.bedGain.gain.setTargetAtTime(volume * 0.07, timeSec, 0.35);
        this.surfLfoGain.gain.setTargetAtTime(0.0, timeSec, 0.35);
        break;
    }
  }
}
