import type { QualityPreset, QualityPresetId } from './types';

export const QUALITY_PRESETS: Record<QualityPresetId, QualityPreset> = {
  low: {
    id: 'low',
    label: 'Low',
    dprCap: 1.0,
    antialias: false,
    shadowsEnabled: false,
    shadowMapSize: 512,
    maxAnisotropy: 1,
    propDensity: 0.45,
    particleBudget: 0.3,
    trafficPoolSize: 12,
    drawCallBudget: 110,
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    dprCap: 1.5,
    antialias: true,
    shadowsEnabled: true,
    shadowMapSize: 1024,
    maxAnisotropy: 4,
    propDensity: 0.8,
    particleBudget: 0.65,
    trafficPoolSize: 22,
    drawCallBudget: 185,
  },
  high: {
    id: 'high',
    label: 'High',
    dprCap: 2.0,
    antialias: true,
    shadowsEnabled: true,
    shadowMapSize: 2048,
    maxAnisotropy: 4,
    propDensity: 1.0,
    particleBudget: 1.0,
    trafficPoolSize: 32,
    drawCallBudget: 240,
  },
};

export function resolveSafeAnisotropy(maxDeviceAnisotropy: number, preset: QualityPreset): number {
  return Math.max(1, Math.min(4, preset.maxAnisotropy, Math.floor(maxDeviceAnisotropy) || 1));
}
