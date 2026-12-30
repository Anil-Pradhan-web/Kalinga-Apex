import type { GameModeId, ZoneId } from '../core/types';

export interface ModeMeta {
  id: GameModeId;
  label: string;
  shortLabel: string;
  description: string;
  hasAiRivals: boolean;
  hasTraffic: boolean;
  trafficDensityScale: number;
  isEndless: boolean;
}

export const GAME_MODES: readonly ModeMeta[] = [
  {
    id: 'grandTour',
    label: 'Grand Tour',
    shortLabel: 'TOUR',
    description: 'Continuous 6-zone Odisha race vs 5 AI rivals + traffic',
    hasAiRivals: true,
    hasTraffic: true,
    trafficDensityScale: 0.65,
    isEndless: false,
  },
  {
    id: 'quickRace',
    label: 'Zone Quick Race',
    shortLabel: 'RACE',
    description: 'Single-zone sprint vs 5 AI rivals + Odisha traffic',
    hasAiRivals: true,
    hasTraffic: true,
    trafficDensityScale: 0.7,
    isEndless: false,
  },
  {
    id: 'timeTrial',
    label: 'Time Trial + Ghost',
    shortLabel: 'TRIAL',
    description: 'Beat Bronze / Silver / Gold chasing your cyan Ghost replay',
    hasAiRivals: false,
    hasTraffic: false,
    trafficDensityScale: 0,
    isEndless: false,
  },
  {
    id: 'driftAttack',
    label: 'Drift Attack',
    shortLabel: 'DRIFT',
    description: 'Chain drifts before the sector timer runs out for multipliers',
    hasAiRivals: false,
    hasTraffic: true,
    trafficDensityScale: 0.3,
    isEndless: false,
  },
  {
    id: 'endless',
    label: 'Endless Highway',
    shortLabel: 'CUT-UP',
    description: 'Weave dense looping Odisha traffic for max score & streak',
    hasAiRivals: false,
    hasTraffic: true,
    trafficDensityScale: 0.85,
    isEndless: true,
  },
];

export function getModeMeta(id: GameModeId): ModeMeta {
  return GAME_MODES.find((m) => m.id === id) ?? GAME_MODES[0];
}

export interface MedalTargets {
  bronzeSec: number;
  silverSec: number;
  goldSec: number;
}

export function getTimeTrialMedals(zoneId: ZoneId, lengthM: number): MedalTargets {
  // Target pace calibrated to Konark V12 / SilkCity GT-R average speed (~205–250 km/h)
  const baseFactor: Record<ZoneId, number> = {
    berhampur: 1.0,
    gopalpur: 0.98,
    chilika: 1.02,
    bhubaneswar: 1.05,
    puriKonark: 1.0,
    hirakud: 0.92,
  };
  const f = baseFactor[zoneId];
  const goldSec = Math.round((lengthM / 74) * f * 10) / 10;
  const silverSec = Math.round(goldSec * 1.16 * 10) / 10;
  const bronzeSec = Math.round(goldSec * 1.34 * 10) / 10;
  return { bronzeSec, silverSec, goldSec };
}

export type MedalTier = 'GOLD' | 'SILVER' | 'BRONZE' | null;

export function evaluateMedal(timeSec: number, targets: MedalTargets): MedalTier {
  if (timeSec <= targets.goldSec) return 'GOLD';
  if (timeSec <= targets.silverSec) return 'SILVER';
  if (timeSec <= targets.bronzeSec) return 'BRONZE';
  return null;
}

export const DRIFT_ATTACK_INITIAL_SEC = 58;
