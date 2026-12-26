import { clamp } from '../utils/math';

interface SampleBandConfig {
  file: string;
  baseRpm: number;
  minRpm: number;
  maxRpm: number;
  gain?: number;
}

interface ManifestPack {
  idle?: SampleBandConfig;
  low?: SampleBandConfig;
  mid?: SampleBandConfig;
  high?: SampleBandConfig;
  off?: SampleBandConfig;
}

interface AudioManifest {
  version: number;
  enabled: boolean;
  packs?: Record<string, ManifestPack>;
}

interface ActiveBandNode {
  source: AudioBufferSourceNode;
  gain: GainNode;
  config: SampleBandConfig;
  isOffThrottle: boolean;
}

export class SampleEngineBank {
  private bands: ActiveBandNode[] = [];
  private loaded = false;

  async tryLoadManifest(ctx: AudioContext, carId: string, destination: AudioNode): Promise<boolean> {
    try {
      const response = await fetch('./audio/manifest.json');
      if (!response.ok) return false;
      const manifest = (await response.json()) as AudioManifest;
      if (!manifest.enabled || !manifest.packs?.[carId]) return false;

      const pack = manifest.packs[carId];
      const entries: { key: keyof ManifestPack; config: SampleBandConfig }[] = [];
      for (const key of ['idle', 'low', 'mid', 'high', 'off'] as const) {
        const cfg = pack[key];
        if (cfg?.file) entries.push({ key, config: cfg });
      }
      if (entries.length === 0) return false;

      const created: ActiveBandNode[] = [];
      for (const entry of entries) {
        const audioRes = await fetch(`./audio/${carId}/${entry.config.file}`);
        if (!audioRes.ok) continue;
        const raw = await audioRes.arrayBuffer();
        const decoded = await ctx.decodeAudioData(raw);
        const source = ctx.createBufferSource();
        source.buffer = decoded;
        source.loop = true;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, ctx.currentTime);
        source.connect(gain).connect(destination);
        source.start();
        created.push({
          source,
          gain,
          config: entry.config,
          isOffThrottle: entry.key === 'off',
        });
      }

      if (created.length === 0) return false;
      this.bands = created;
      this.loaded = true;
      return true;
    } catch {
      return false;
    }
  }

  update(rpm: number, throttle: number, timeSec: number): boolean {
    if (!this.loaded || this.bands.length === 0) return false;
    for (const band of this.bands) {
      const { baseRpm, minRpm, maxRpm, gain = 1.0 } = band.config;
      const rate = clamp(rpm / Math.max(200, baseRpm), 0.45, 2.2);
      band.source.playbackRate.setTargetAtTime(rate, timeSec, 0.03);

      const span = Math.max(200, maxRpm - minRpm);
      const center = (minRpm + maxRpm) * 0.5;
      const dist = Math.abs(rpm - center) / (span * 0.55);
      const weight = clamp(1 - dist * dist, 0, 1);
      const throttleMix = band.isOffThrottle ? clamp(1 - throttle * 1.15, 0, 1) : clamp(0.28 + throttle * 0.72, 0, 1);
      band.gain.gain.setTargetAtTime(Math.max(0.0001, weight * throttleMix * gain * 0.85), timeSec, 0.045);
    }
    return true;
  }

  dispose(): void {
    for (const band of this.bands) {
      try {
        band.source.stop();
        band.source.disconnect();
        band.gain.disconnect();
      } catch {
        // Ignore already-stopped nodes during cleanup.
      }
    }
    this.bands = [];
    this.loaded = false;
  }
}
