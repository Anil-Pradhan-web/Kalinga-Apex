import type { QualityPreset, QualityPresetId } from './types';

export const QUALITY_PRESET_ORDER: readonly QualityPresetId[] = ['low', 'medium', 'high'];

// Mobile-first presets: desktop/tablet hardware can afford MSAA and high-DPI fill rate,
// while the default mobile tier keeps MSAA off and caps DPR/shadow cost.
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
    // Lean cruising traffic so controls never feel crowded on low-end devices.
    trafficPoolSize: 6,
    // Recalibrated after graphics upgrade (roadside props + multi-part traffic); measured ~113 in Berhampur.
    drawCallBudget: 125,
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    dprCap: 1.25,
    antialias: false,
    shadowsEnabled: true,
    shadowMapSize: 1024,
    maxAnisotropy: 2,
    propDensity: 0.72,
    particleBudget: 0.6,
    // 11-slot pool covers every Odisha traffic kind; mode density scales set active count (~7-9).
    trafficPoolSize: 11,
    drawCallBudget: 160,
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
    trafficPoolSize: 16,
    drawCallBudget: 240,
  },
};

export interface DeviceQualityHints {
  deviceMemoryGb: number | null;
  hardwareConcurrency: number;
  maxTouchPoints: number;
  coarsePointer: boolean;
  viewportWidth: number;
  viewportHeight: number;
  devicePixelRatio: number;
}

export function detectDeviceQualityHints(): DeviceQualityHints {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') {
    return {
      deviceMemoryGb: null,
      hardwareConcurrency: 4,
      maxTouchPoints: 0,
      coarsePointer: false,
      viewportWidth: 1280,
      viewportHeight: 720,
      devicePixelRatio: 1,
    };
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  let coarsePointer = false;
  try {
    coarsePointer = window.matchMedia?.('(pointer: coarse)').matches === true;
  } catch {
    coarsePointer = false;
  }
  return {
    deviceMemoryGb: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
    hardwareConcurrency: Math.max(1, Math.floor(nav.hardwareConcurrency || 4)),
    maxTouchPoints: Math.max(0, Math.floor(nav.maxTouchPoints || 0)),
    coarsePointer,
    viewportWidth: Math.max(1, window.innerWidth || 1280),
    viewportHeight: Math.max(1, window.innerHeight || 720),
    devicePixelRatio: Math.max(1, window.devicePixelRatio || 1),
  };
}

/**
 * First-run default is ALWAYS Medium (Low / Medium / High remain user-selectable and the
 * adaptive quality governor can step down at runtime if FPS drops). Existing saved quality
 * choices are never overwritten.
 */
export function recommendQualityPresetId(
  hints: DeviceQualityHints = detectDeviceQualityHints()
): QualityPresetId {
  // Keep hint detection available for diagnostics/debug overlays without changing the default tier.
  void hints;
  return 'medium';
}

export function stepQualityPreset(
  current: QualityPresetId,
  direction: -1 | 1
): QualityPresetId | null {
  const index = QUALITY_PRESET_ORDER.indexOf(current);
  const nextIndex = index + direction;
  if (nextIndex < 0 || nextIndex >= QUALITY_PRESET_ORDER.length) return null;
  return QUALITY_PRESET_ORDER[nextIndex];
}

export function resolveSafeAnisotropy(maxDeviceAnisotropy: number, preset: QualityPreset): number {
  return Math.max(1, Math.min(4, preset.maxAnisotropy, Math.floor(maxDeviceAnisotropy) || 1));
}
