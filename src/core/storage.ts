import type {
  CameraMode,
  CarCustomization,
  CarSpec,
  CarUpgrades,
  ControlLayout,
  GameModeId,
  GhostSample,
  PaintFinish,
  QualityPresetId,
  RimStyle,
  StoredSettings,
  UpgradeCategory,
} from './types';
import { clamp } from '../utils/math';
import { recommendQualityPresetId } from './qualityPresets';

const STORAGE_KEY = 'kalinga_apex_settings_v1';
const CURRENT_SCHEMA_VERSION = 3;
const STARTER_CREDITS = 180000;
const MAX_STORED_GHOST_SAMPLES = 360;

const VALID_MODES: readonly GameModeId[] = [
  'grandTour',
  'quickRace',
  'timeTrial',
  'driftAttack',
  'endless',
];

const VALID_CAMERAS: readonly CameraMode[] = [
  'chaseNear',
  'chaseFar',
  'hood',
  'bumper',
  'cockpit',
  'cinematic',
];

const VALID_QUALITIES: readonly QualityPresetId[] = ['low', 'medium', 'high'];
const VALID_LAYOUTS: readonly ControlLayout[] = ['buttons', 'wheel', 'tilt'];
const VALID_FINISHES: readonly PaintFinish[] = ['gloss', 'satin', 'matte'];
const VALID_RIMS: readonly RimStyle[] = ['forged10', 'meshY', 'aeroBlade'];
const UPGRADE_KEYS: readonly UpgradeCategory[] = [
  'engine',
  'forcedInduction',
  'transmission',
  'tires',
  'brakes',
  'nitro',
];

export function createDefaultUpgrades(): CarUpgrades {
  return {
    engine: 0,
    forcedInduction: 0,
    transmission: 0,
    tires: 0,
    brakes: 0,
    nitro: 0,
  };
}

export function createDefaultCustomization(spec: CarSpec): CarCustomization {
  return {
    paintHex: spec.paintHex,
    finish: spec.defaultFinish,
    caliperHex: spec.caliperHex,
    rimStyle: spec.defaultRimStyle,
    liveryStripe: false,
    underglow: false,
    underglowHex: spec.accentHex,
  };
}

export function getCarCustomization(settings: StoredSettings, spec: CarSpec): CarCustomization {
  const existing = settings.customizations[spec.id];
  if (!existing) {
    const fresh = createDefaultCustomization(spec);
    settings.customizations[spec.id] = fresh;
    return fresh;
  }
  return {
    paintHex: typeof existing.paintHex === 'number' ? existing.paintHex : spec.paintHex,
    finish: VALID_FINISHES.includes(existing.finish) ? existing.finish : spec.defaultFinish,
    caliperHex: typeof existing.caliperHex === 'number' ? existing.caliperHex : spec.caliperHex,
    rimStyle: VALID_RIMS.includes(existing.rimStyle) ? existing.rimStyle : spec.defaultRimStyle,
    liveryStripe: Boolean(existing.liveryStripe),
    underglow: Boolean(existing.underglow),
    underglowHex:
      typeof existing.underglowHex === 'number' ? existing.underglowHex : spec.accentHex,
  };
}

export function getCarUpgrades(settings: StoredSettings, carId: string): CarUpgrades {
  const existing = settings.upgrades[carId];
  const safe = createDefaultUpgrades();
  if (!existing || typeof existing !== 'object') {
    settings.upgrades[carId] = safe;
    return safe;
  }
  for (const key of UPGRADE_KEYS) {
    const raw = existing[key];
    safe[key] = typeof raw === 'number' ? Math.round(clamp(raw, 0, 5)) : 0;
  }
  return safe;
}

export function getTotalUpgradeTier(upgrades: CarUpgrades): number {
  return (
    upgrades.engine +
    upgrades.forcedInduction +
    upgrades.transmission +
    upgrades.tires +
    upgrades.brakes +
    upgrades.nitro
  );
}

export function createDefaultSettings(): StoredSettings {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    cameraMode: 'chaseNear',
    quality: recommendQualityPresetId(),
    controlLayout: 'buttons',
    showTouchOnDesktop: false,
    tiltSensitivity: 1.0,
    showFps: false,
    assists: {
      steeringAssist: true,
      tractionControl: true,
      autoAccelerate: false,
      transmission: 'auto',
      haptics: true,
    },
    audio: {
      master: 0.8,
      engine: 0.85,
      sfx: 0.75,
      ambience: 0.6,
      muted: false,
    },
    bestTimes: {},
    bestSplits: {},
    ghosts: {},
    modeRecords: {},
    lastMode: 'grandTour',
    credits: STARTER_CREDITS,
    activeCarId: 'konark-v12',
    unlockedCarIds: ['konark-v12', 'silkcity-gtr'],
    customizations: {},
    upgrades: {},
  };
}

export function loadSettings(): StoredSettings {
  const defaults = createDefaultSettings();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;
    const src = parsed as Partial<StoredSettings>;

    const cameraMode =
      src.cameraMode && VALID_CAMERAS.includes(src.cameraMode)
        ? src.cameraMode
        : defaults.cameraMode;
    const quality =
      src.quality && VALID_QUALITIES.includes(src.quality) ? src.quality : defaults.quality;
    const controlLayout =
      src.controlLayout && VALID_LAYOUTS.includes(src.controlLayout)
        ? src.controlLayout
        : defaults.controlLayout;

    // Migrate Gate 1-2 v1 saves safely while preserving all bestTimes and user preferences
    const unlockedSet = new Set<string>(defaults.unlockedCarIds);
    if (Array.isArray(src.unlockedCarIds)) {
      for (const id of src.unlockedCarIds) {
        if (typeof id === 'string') unlockedSet.add(id);
      }
    }
    const activeCarId =
      typeof src.activeCarId === 'string' && unlockedSet.has(src.activeCarId)
        ? src.activeCarId
        : defaults.activeCarId;

    return {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      cameraMode,
      quality,
      controlLayout,
      showTouchOnDesktop: Boolean(src.showTouchOnDesktop),
      tiltSensitivity:
        typeof src.tiltSensitivity === 'number'
          ? clamp(src.tiltSensitivity, 0.5, 2.0)
          : defaults.tiltSensitivity,
      showFps: Boolean(src.showFps),
      assists: {
        steeringAssist:
          typeof src.assists?.steeringAssist === 'boolean'
            ? src.assists.steeringAssist
            : defaults.assists.steeringAssist,
        tractionControl:
          typeof src.assists?.tractionControl === 'boolean'
            ? src.assists.tractionControl
            : defaults.assists.tractionControl,
        autoAccelerate:
          typeof src.assists?.autoAccelerate === 'boolean'
            ? src.assists.autoAccelerate
            : defaults.assists.autoAccelerate,
        transmission: src.assists?.transmission === 'manual' ? 'manual' : 'auto',
        haptics:
          typeof src.assists?.haptics === 'boolean' ? src.assists.haptics : defaults.assists.haptics,
      },
      audio: {
        master:
          typeof src.audio?.master === 'number'
            ? clamp(src.audio.master, 0, 1)
            : defaults.audio.master,
        engine:
          typeof src.audio?.engine === 'number'
            ? clamp(src.audio.engine, 0, 1)
            : defaults.audio.engine,
        sfx:
          typeof src.audio?.sfx === 'number' ? clamp(src.audio.sfx, 0, 1) : defaults.audio.sfx,
        ambience:
          typeof src.audio?.ambience === 'number'
            ? clamp(src.audio.ambience, 0, 1)
            : defaults.audio.ambience,
        muted: Boolean(src.audio?.muted),
      },
      bestTimes: src.bestTimes && typeof src.bestTimes === 'object' ? { ...src.bestTimes } : {},
      bestSplits: src.bestSplits && typeof src.bestSplits === 'object' ? { ...src.bestSplits } : {},
      ghosts: sanitizeGhosts(src.ghosts),
      modeRecords: src.modeRecords && typeof src.modeRecords === 'object' ? { ...src.modeRecords } : {},
      lastMode: src.lastMode && VALID_MODES.includes(src.lastMode) ? src.lastMode : defaults.lastMode,
      credits:
        typeof src.credits === 'number' && Number.isFinite(src.credits)
          ? Math.max(0, Math.round(src.credits))
          : STARTER_CREDITS,
      activeCarId,
      unlockedCarIds: Array.from(unlockedSet),
      customizations:
        src.customizations && typeof src.customizations === 'object'
          ? { ...src.customizations }
          : {},
      upgrades: src.upgrades && typeof src.upgrades === 'object' ? { ...src.upgrades } : {},
    };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings: StoredSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or private browsing restrictions without crashing gameplay.
  }
}

function sanitizeGhosts(raw: unknown): Record<string, GhostSample[]> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, GhostSample[]> = {};
  for (const [key, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    const cleaned: GhostSample[] = [];
    for (const item of list) {
      if (
        Array.isArray(item) &&
        item.length === 4 &&
        item.every((v) => typeof v === 'number' && Number.isFinite(v))
      ) {
        cleaned.push([item[0], item[1], item[2], item[3]]);
      }
      if (cleaned.length >= MAX_STORED_GHOST_SAMPLES) break;
    }
    if (cleaned.length > 0) out[key] = cleaned;
  }
  return out;
}
