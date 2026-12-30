import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';

type HapticImpactStyle = 'LIGHT' | 'MEDIUM' | 'HEAVY';

interface CapacitorHapticsPlugin {
  impact?(options: { style: HapticImpactStyle }): Promise<void>;
  vibrate?(options: { duration: number }): Promise<void>;
}

interface CapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    isPluginAvailable?: (name: string) => boolean;
    Plugins?: {
      Haptics?: CapacitorHapticsPlugin;
    };
  };
}

const NATIVE_IMPACT_STYLE: Record<HapticImpactStyle, ImpactStyle> = {
  LIGHT: ImpactStyle.Light,
  MEDIUM: ImpactStyle.Medium,
  HEAVY: ImpactStyle.Heavy,
};

let enabled = true;
let lastPulseMs = 0;

export function setHapticsEnabled(next: boolean): void {
  enabled = next;
}

function nativeHapticsReady(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Haptics')) return true;
  } catch {
    // Fall through to injected bridge / navigator.vibrate fallback.
  }
  const cap = (window as CapacitorWindow).Capacitor;
  return cap?.isNativePlatform?.() === true && cap?.Plugins?.Haptics?.impact !== undefined;
}

function getCapacitorHaptics(): CapacitorHapticsPlugin | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as CapacitorWindow).Capacitor?.Plugins?.Haptics;
}

export function pulseHaptic(style: HapticImpactStyle, minIntervalMs = 70): void {
  if (!enabled || typeof window === 'undefined') return;
  const now = performance.now();
  if (now - lastPulseMs < minIntervalMs) return;
  lastPulseMs = now;

  if (nativeHapticsReady()) {
    void Haptics.impact({ style: NATIVE_IMPACT_STYLE[style] }).catch(() => {
      const plugin = getCapacitorHaptics();
      if (plugin?.impact) {
        void plugin.impact({ style }).catch(() => fallbackVibrate(style));
      } else {
        fallbackVibrate(style);
      }
    });
    return;
  }

  const plugin = getCapacitorHaptics();
  if (plugin?.impact) {
    void plugin.impact({ style }).catch(() => {
      fallbackVibrate(style);
    });
    return;
  }
  fallbackVibrate(style);
}

function fallbackVibrate(style: HapticImpactStyle): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  const duration = style === 'HEAVY' ? 42 : style === 'MEDIUM' ? 20 : 10;
  try {
    navigator.vibrate(duration);
  } catch {
    // Some WebViews reject vibrate outside active gesture windows.
  }
}
