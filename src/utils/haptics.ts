type HapticImpactStyle = 'LIGHT' | 'MEDIUM' | 'HEAVY';

interface CapacitorHapticsPlugin {
  impact?(options: { style: HapticImpactStyle }): Promise<void>;
  vibrate?(options: { duration: number }): Promise<void>;
}

interface CapacitorWindow extends Window {
  Capacitor?: {
    Plugins?: {
      Haptics?: CapacitorHapticsPlugin;
    };
  };
}

let enabled = true;
let lastPulseMs = 0;

export function setHapticsEnabled(next: boolean): void {
  enabled = next;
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

  const plugin = getCapacitorHaptics();
  if (plugin?.impact) {
    plugin.impact({ style }).catch(() => {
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
