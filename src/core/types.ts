export type QualityPresetId = 'low' | 'medium' | 'high';

export type CameraMode =
  | 'chaseNear'
  | 'chaseFar'
  | 'hood'
  | 'bumper'
  | 'cockpit'
  | 'cinematic';

export type ControlLayout = 'buttons' | 'wheel' | 'tilt';

export type TransmissionMode = 'auto' | 'manual';

export type RoadSurface = 'asphalt' | 'kerb' | 'wet' | 'shoulder';

export type ZoneId =
  | 'berhampur'
  | 'gopalpur'
  | 'chilika'
  | 'bhubaneswar'
  | 'puriKonark'
  | 'hirakud';

export type GameModeId = 'grandTour' | 'quickRace' | 'timeTrial' | 'driftAttack' | 'endless';

export type GhostSample = readonly [number, number, number, number];

export type GamePhase = 'title' | 'garage' | 'countdown' | 'racing' | 'paused' | 'finished';

export type SceneMode = 'race' | 'garage';

export type PaintFinish = 'gloss' | 'satin' | 'matte';

export type RimStyle = 'forged10' | 'meshY' | 'aeroBlade';

export type SoundProfileId = 'v12' | 'i6Turbo' | 'v8FlatPlane' | 'flat6' | 'v6Hybrid' | 'evQuad';

export type CarBodyStyle =
  | 'konarkWedge'
  | 'gtrCoupe'
  | 'spyderRoadster'
  | 'chilikaTrack'
  | 'baystormLmp'
  | 'utkalEv';

export type UpgradeCategory =
  | 'engine'
  | 'forcedInduction'
  | 'transmission'
  | 'tires'
  | 'brakes'
  | 'nitro';

export interface CarCustomization {
  paintHex: number;
  finish: PaintFinish;
  caliperHex: number;
  rimStyle: RimStyle;
  liveryStripe: boolean;
  underglow: boolean;
  underglowHex: number;
}

export type CarUpgrades = Record<UpgradeCategory, number>;

export interface CarCameraOverrides {
  cockpitEye: readonly [number, number, number];
  hoodOffset: readonly [number, number, number];
  bumperOffset: readonly [number, number, number];
  chaseNearOffset: readonly [number, number, number];
  chaseFarOffset: readonly [number, number, number];
}

export interface QualityPreset {
  id: QualityPresetId;
  label: string;
  dprCap: number;
  antialias: boolean;
  shadowsEnabled: boolean;
  shadowMapSize: number;
  maxAnisotropy: number;
  propDensity: number;
  particleBudget: number;
  trafficPoolSize: number;
  drawCallBudget: number;
}

export interface ControlInput {
  steer: number;
  throttle: number;
  brake: number;
  drift: boolean;
  nitro: boolean;
  lookBack: boolean;
  shiftUp: boolean;
  shiftDown: boolean;
}

export interface CarSpec {
  id: string;
  name: string;
  tagline: string;
  bodyStyle: CarBodyStyle;
  soundProfile: SoundProfileId;
  engineLayout: string;
  cylinders: number;
  isElectric: boolean;
  turbocharged: boolean;
  hasActiveWing: boolean;
  hasRoof: boolean;
  hasExhaust: boolean;
  defaultUnlocked: boolean;
  unlockPrice: number;
  massKg: number;
  wheelbaseM: number;
  trackWidthM: number;
  cgHeightM: number;
  frontWeightBias: number;
  dragAreaCdA: number;
  downforceClA: number;
  frontPeakForce: number;
  rearPeakForce: number;
  corneringStiffnessB: number;
  driftRearGripScale: number;
  idleRpm: number;
  redlineRpm: number;
  maxRpm: number;
  peakTorqueNm: number;
  peakTorqueRpmRatio: number;
  gearRatios: readonly number[];
  finalDrive: number;
  wheelRadiusM: number;
  drivetrainEfficiency: number;
  maxSpeedKmh: number;
  nitroPowerMultiplier: number;
  nitroDrainPerSec: number;
  nitroGainRate: number;
  brakeForceN: number;
  maxSteerRad: number;
  lengthM: number;
  widthM: number;
  heightM: number;
  paintHex: number;
  caliperHex: number;
  accentHex: number;
  defaultFinish: PaintFinish;
  defaultRimStyle: RimStyle;
  cameraOverrides: CarCameraOverrides;
}

export interface VehiclePhysicsState {
  s: number;
  d: number;
  yawRel: number;
  vLong: number;
  vLat: number;
  angularVel: number;
  steerAngle: number;
  aLong: number;
  aLat: number;
  pitchRad: number;
  pitchVel: number;
  rollRad: number;
  rollVel: number;
  rpm: number;
  gear: number;
  shiftCutTimer: number;
  shiftDirection: -1 | 0 | 1;
  nitro: number;
  nitroActive: boolean;
  isDrifting: boolean;
  driftAngleRad: number;
  driftScoreCurrent: number;
  driftScoreTotal: number;
  slipFront: number;
  slipRear: number;
  surface: RoadSurface;
  wheelSpinRad: number;
  wingDeploy: number;
  brakeGlow: number;
  isReversing: boolean;
  inSlipstream: boolean;
  wallHitImpulse: number;
  kerbRumble: number;
  expansionJointBump: number;
  distanceDrivenM: number;
  topSpeedKmh: number;
  perfectShifts: number;
  lastPerfectShiftTime: number;
  nearMissCount: number;
}

export interface AudioMixerSettings {
  master: number;
  engine: number;
  sfx: number;
  ambience: number;
  muted: boolean;
}

export interface AssistSettings {
  steeringAssist: boolean;
  tractionControl: boolean;
  autoAccelerate: boolean;
  transmission: TransmissionMode;
  haptics: boolean;
}

export interface StoredSettings {
  schemaVersion: number;
  cameraMode: CameraMode;
  quality: QualityPresetId;
  controlLayout: ControlLayout;
  showTouchOnDesktop: boolean;
  tiltSensitivity: number;
  showFps: boolean;
  assists: AssistSettings;
  audio: AudioMixerSettings;
  bestTimes: Record<string, number>;
  bestSplits: Record<string, number>;
  ghosts: Record<string, GhostSample[]>;
  modeRecords: Record<string, number>;
  lastMode: GameModeId;
  credits: number;
  activeCarId: string;
  unlockedCarIds: string[];
  customizations: Record<string, CarCustomization>;
  upgrades: Record<string, CarUpgrades>;
}
