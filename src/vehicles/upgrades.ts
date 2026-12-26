import type { CarSpec, CarUpgrades, UpgradeCategory } from '../core/types';
import { clamp } from '../utils/math';

export interface UpgradeCategoryMeta {
  id: UpgradeCategory;
  label: string;
  evLabel?: string;
  desc: string;
  costs: readonly [number, number, number, number, number];
}

export const UPGRADE_CATEGORIES: readonly UpgradeCategoryMeta[] = [
  {
    id: 'engine',
    label: 'Engine',
    evLabel: 'Stator Motors',
    desc: '+Torque & top speed',
    costs: [4500, 9000, 16000, 25000, 38000],
  },
  {
    id: 'forcedInduction',
    label: 'Turbo / Boost',
    evLabel: 'Inverter Pulse',
    desc: '+Peak thrust & pull',
    costs: [5000, 10000, 17500, 28000, 42000],
  },
  {
    id: 'transmission',
    label: 'Transmission',
    evLabel: 'Drive Ratio',
    desc: '+Drivetrain eff. & speed',
    costs: [4000, 8000, 14000, 22000, 34000],
  },
  {
    id: 'tires',
    label: 'Tires / Grip',
    desc: '+Cornering bite & exit',
    costs: [3800, 7500, 13000, 20000, 30000],
  },
  {
    id: 'brakes',
    label: 'Brakes',
    desc: '+Stopping power & trail',
    costs: [3200, 6500, 11000, 18000, 26000],
  },
  {
    id: 'nitro',
    label: 'Nitro / Battery',
    desc: '+Overdrive power & life',
    costs: [4200, 8500, 15000, 24000, 36000],
  },
];

export const MAX_UPGRADE_LEVEL = 5;

export function getUpgradeCost(category: UpgradeCategory, currentLevel: number): number | null {
  if (currentLevel >= MAX_UPGRADE_LEVEL) return null;
  const meta = UPGRADE_CATEGORIES.find((c) => c.id === category);
  return meta ? meta.costs[currentLevel] ?? null : null;
}

export function applyUpgradesToSpec(base: CarSpec, upgrades: CarUpgrades): CarSpec {
  const eng = upgrades.engine;
  const fi = upgrades.forcedInduction;
  const trn = upgrades.transmission;
  const tire = upgrades.tires;
  const brk = upgrades.brakes;
  const nit = upgrades.nitro;

  return {
    ...base,
    peakTorqueNm: base.peakTorqueNm * (1 + eng * 0.042 + fi * 0.036),
    maxSpeedKmh: base.maxSpeedKmh + eng * 4.5 + fi * 2.5 + trn * 3.8,
    drivetrainEfficiency: clamp(base.drivetrainEfficiency + trn * 0.012, 0.85, 0.98),
    frontPeakForce: base.frontPeakForce * (1 + tire * 0.032),
    rearPeakForce: base.rearPeakForce * (1 + tire * 0.032),
    corneringStiffnessB: base.corneringStiffnessB * (1 + tire * 0.025),
    brakeForceN: base.brakeForceN * (1 + brk * 0.065),
    nitroPowerMultiplier: base.nitroPowerMultiplier + nit * 0.028,
    nitroDrainPerSec: Math.max(0.11, base.nitroDrainPerSec * (1 - nit * 0.055)),
    nitroGainRate: base.nitroGainRate * (1 + nit * 0.06),
  };
}

export interface CarDisplayStats {
  topSpeed: number;
  acceleration: number;
  handling: number;
  drift: number;
  nitro: number;
  zeroToHundredSec: number;
}

// Deterministic 1D launch simulation (traction cap + torque curve + aero drag + shift cut)
export function simulateZeroToHundred(spec: CarSpec): number {
  const targetMps = 100 / 3.6;
  const dt = 0.01;
  const wheelR = Math.max(0.24, spec.wheelRadiusM);
  const tractionMu =
    (spec.frontPeakForce + spec.rearPeakForce) *
    0.5 *
    (spec.isElectric ? 1.24 : spec.bodyStyle === 'baystormLmp' ? 1.1 : 0.94);
  const maxTireForce = spec.massKg * 9.81 * tractionMu;

  let v = 0;
  let t = 0;
  let gearIdx = 0;
  let shiftCut = 0;

  while (v < targetMps && t < 8.0) {
    t += dt;
    if (shiftCut > 0) {
      shiftCut -= dt;
      const drag = 0.5 * 1.225 * spec.dragAreaCdA * v * v;
      v = Math.max(0, v - (drag / spec.massKg) * dt);
      continue;
    }

    const ratio = spec.gearRatios[gearIdx] ?? spec.gearRatios[spec.gearRatios.length - 1] ?? 1.8;
    const totalRatio = ratio * spec.finalDrive;
    const wheelRpm = (v / (2 * Math.PI * wheelR)) * 60;
    const engineRpm = Math.max(spec.idleRpm, wheelRpm * totalRatio);

    if (!spec.isElectric && engineRpm >= spec.redlineRpm && gearIdx < spec.gearRatios.length - 1) {
      gearIdx += 1;
      shiftCut = 0.085;
      continue;
    }

    const rpmFrac = clamp(engineRpm / spec.redlineRpm, 0.1, 1.0);
    const torqueMult = spec.isElectric
      ? rpmFrac < 0.72
        ? 1.0
        : 1.0 - (rpmFrac - 0.72) * 0.45
      : clamp(0.68 + (1 - Math.abs(rpmFrac - spec.peakTorqueRpmRatio) * 1.25) * 0.36, 0.62, 1.02);

    const driveScale = spec.isElectric ? 2.55 : 1.0;
    const wheelForce =
      (spec.peakTorqueNm * torqueMult * driveScale * totalRatio * spec.drivetrainEfficiency) / wheelR;
    const cappedForce = Math.min(wheelForce, maxTireForce);
    const drag = 0.5 * 1.225 * spec.dragAreaCdA * v * v;
    const accel = (cappedForce - drag) / spec.massKg;
    v = Math.max(0, v + accel * dt);
  }
  return Number(clamp(t, 1.65, 6.0).toFixed(2));
}

export function computeDisplayStats(spec: CarSpec): CarDisplayStats {
  const zeroToHundredSec = simulateZeroToHundred(spec);

  const topSpeed = clamp(((spec.maxSpeedKmh - 270) / 155) * 100, 18, 100);
  const acceleration = clamp(((3.9 - zeroToHundredSec) / 2.2) * 100, 22, 100);
  const gripMetric = (spec.frontPeakForce + spec.rearPeakForce) * 0.5 + spec.downforceClA * 0.14;
  const handling = clamp(((gripMetric - 0.98) / 0.65) * 100, 22, 100);
  const driftBias = (0.85 - spec.driftRearGripScale) * 240 + (spec.turbocharged ? 18 : 8);
  const drift = clamp(driftBias + (spec.peakTorqueNm / 1100) * 28, 25, 100);
  const nitro = clamp(
    ((spec.nitroPowerMultiplier - 1.18) / 0.44) * 65 + (1 - spec.nitroDrainPerSec / 0.3) * 45,
    20,
    100
  );

  return {
    topSpeed: Math.round(topSpeed),
    acceleration: Math.round(acceleration),
    handling: Math.round(handling),
    drift: Math.round(drift),
    nitro: Math.round(nitro),
    zeroToHundredSec,
  };
}
