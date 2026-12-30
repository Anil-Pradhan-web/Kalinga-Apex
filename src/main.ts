import * as THREE from 'three';
import './styles/main.css';
import { FixedTimestepLoop } from './core/gameLoop';
import { PerformanceTelemetry } from './core/perfTelemetry';
import { createInitialVehicleState, stepVehiclePhysics } from './core/physics';
import { copyVehicleState, interpolateVehicleState } from './core/vehiclePose';
import { QUALITY_PRESETS, resolveSafeAnisotropy } from './core/qualityPresets';
import { AdaptiveQualityGovernor } from './core/adaptiveQuality';
import {
  getCarCustomization,
  getCarUpgrades,
  getTotalUpgradeTier,
  loadSettings,
  saveSettings,
} from './core/storage';
import type {
  ControlInput,
  GameModeId,
  GamePhase,
  GhostSample,
  QualityPreset,
  QualityPresetId,
  SceneMode,
  StoredSettings,
  VehiclePhysicsState,
  ZoneId,
} from './core/types';
import { getGrandTourZones } from './zones/registry';
import { SplineTrack } from './world/splineTrack';
import { createRoadTextureBundle } from './world/textures';
import { createSkyEnvironment } from './world/skySystem';
import { buildRoadWorldGroup } from './world/roadBuilder';
import { buildZoneLandmarks } from './world/zoneLandmarks';
import { ParticlePool } from './world/particles';
import { CAR_CATALOG, getCarSpecById } from './vehicles/catalog';
import { buildSupercar, type SupercarRig } from './vehicles/supercarBuilder';
import { GarageStage } from './vehicles/garageStage';
import { applyUpgradesToSpec } from './vehicles/upgrades';
import { buildGhostShell } from './traffic/trafficBuilder';
import { OdishaTrafficPool } from './traffic/trafficPool';
import { AiRivalManager, type RadarDot } from './traffic/aiRivals';
import {
  DRIFT_ATTACK_INITIAL_SEC,
  evaluateMedal,
  getModeMeta,
  getTimeTrialMedals,
} from './modes/modeConfig';
import { GhostRecorder, sampleGhostReplay, type InterpolatedGhostPose } from './modes/ghost';
import { getEndlessWrapTargetS } from './modes/endless';
import { CAMERA_MODE_ORDER, CameraRig, type CameraUpdateContext } from './cameras/cameraRig';
import { ExplorerCharacter } from './player/explorer';
import { EngineAudioRig } from './audio/engineSynth';
import { InputController } from './ui/controls';
import { MotorsportHud, type HudFrameState } from './ui/hud';
import { createOdishaMapOverlay } from './ui/mapScreen';
import { createGarageOverlay } from './ui/garageScreen';
import {
  createCountdownOverlay,
  createPauseModal,
  createResultsModal,
  createSettingsModal,
  createTitleOverlay,
} from './ui/overlays';
import { createLaunchSplash, type SplashScreenController } from './ui/splashScreen';
import { pulseHaptic, setHapticsEnabled } from './utils/haptics';
import type { RoadQuery } from './core/physics';
import { clamp, mpsToKmh } from './utils/math';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
const uiRoot = document.getElementById('ui-root') as HTMLElement | null;

if (!canvas || !uiRoot) {
  throw new Error('Required DOM containers (#game-canvas, #ui-root) are missing.');
}

const FIXED_HZ = 60;
const FIXED_DT = 1 / FIXED_HZ;
const MAX_FRAME_DT = 0.1;
const MAX_SUB_STEPS = 3;
const perf = new PerformanceTelemetry();

const settings: StoredSettings = loadSettings();
setHapticsEnabled(settings.assists.haptics);

let activePreset: QualityPreset = QUALITY_PRESETS[settings.quality];
let storedQualityTarget: QualityPresetId = settings.quality;
let adaptiveQualityOverride: QualityPresetId | null = null;
const adaptiveQuality = new AdaptiveQualityGovernor(settings.quality);
const PARTICLE_POOL_CAPACITY = 140;
const PARTICLE_MIN_BUDGET = 48;

// Single WebGLRenderer shared across Race scene and Garage showroom scene.
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: activePreset.antialias,
  powerPreference: 'high-performance',
  preserveDrawingBuffer: false,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, activePreset.dprCap));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
// AgX preserves bright sunset skies & emissive LED taillights without harsh pastel channel clipping
renderer.toneMapping = THREE.AgXToneMapping;
renderer.shadowMap.enabled = activePreset.shadowsEnabled;
renderer.shadowMap.type = THREE.PCFShadowMap;

const safeAnisotropy = resolveSafeAnisotropy(renderer.capabilities.getMaxAnisotropy(), activePreset);

const scene = new THREE.Scene();
const allZones = getGrandTourZones();
const track = new SplineTrack(allZones);
const textures = createRoadTextureBundle(safeAnisotropy);
const sky = createSkyEnvironment(
  renderer,
  scene,
  allZones[0].palette,
  activePreset.shadowsEnabled,
  activePreset.shadowMapSize
);
const roadWorld = buildRoadWorldGroup(track, textures, activePreset, safeAnisotropy);
scene.add(roadWorld.group);

const landmarks = buildZoneLandmarks(track, textures, activePreset, safeAnisotropy);
scene.add(landmarks.group);

const particles = new ParticlePool(PARTICLE_POOL_CAPACITY);
particles.setActiveCount(
  Math.max(PARTICLE_MIN_BUDGET, Math.min(PARTICLE_POOL_CAPACITY, Math.round(PARTICLE_POOL_CAPACITY * activePreset.particleBudget)))
);
scene.add(particles.mesh);

let trafficPool = new OdishaTrafficPool(activePreset.trafficPoolSize);
scene.add(trafficPool.group);

const aiRivals = new AiRivalManager();
scene.add(aiRivals.group);

const explorer = new ExplorerCharacter(0xffb84d);
scene.add(explorer.root);

const initialAspect = window.innerWidth / Math.max(1, window.innerHeight);
const garageStage = new GarageStage(
  sky.neutralEnvMap,
  textures.carbonMap,
  textures.carbonRoughness,
  initialAspect
);
garageStage.setQuality(activePreset.shadowsEnabled, activePreset.shadowMapSize);

let activeBaseSpec = getCarSpecById(settings.activeCarId);
let activeUpgrades = getCarUpgrades(settings, activeBaseSpec.id);
let activeSpec = applyUpgradesToSpec(activeBaseSpec, activeUpgrades);
let carRig: SupercarRig = buildSupercar(
  activeSpec,
  getCarCustomization(settings, activeBaseSpec),
  textures.carbonMap,
  textures.carbonRoughness
);
scene.add(carRig.root);

let ghostMesh: THREE.Mesh = buildGhostShell(activeSpec);
ghostMesh.visible = false;
scene.add(ghostMesh);

const ghostRecorder = new GhostRecorder();
let activeReplayGhost: GhostSample[] | undefined;

function rebuildActiveRaceCar(): void {
  activeBaseSpec = getCarSpecById(settings.activeCarId);
  activeUpgrades = getCarUpgrades(settings, activeBaseSpec.id);
  activeSpec = applyUpgradesToSpec(activeBaseSpec, activeUpgrades);
  scene.remove(carRig.root);
  carRig.dispose();
  carRig = buildSupercar(
    activeSpec,
    getCarCustomization(settings, activeBaseSpec),
    textures.carbonMap,
    textures.carbonRoughness
  );
  scene.add(carRig.root);
  explorer.setAccentColor(activeSpec.accentHex);

  scene.remove(ghostMesh);
  ghostMesh.geometry.dispose();
  (ghostMesh.material as THREE.Material).dispose();
  ghostMesh = buildGhostShell(activeSpec);
  ghostMesh.visible = false;
  scene.add(ghostMesh);
  resetVehicleHistory();
  syncCarTransform(renderVehicle);
}

function rebuildTrafficPoolForPreset(): void {
  scene.remove(trafficPool.group);
  trafficPool.dispose();
  trafficPool = new OdishaTrafficPool(activePreset.trafficPoolSize);
  scene.add(trafficPool.group);
}

const cameraRig = new CameraRig(initialAspect);
const audioRig = new EngineAudioRig();

let phase: GamePhase = 'title';
let sceneMode: SceneMode = 'race';
let activeMode: GameModeId = settings.lastMode;
let activeRunZoneId: ZoneId = allZones[0].id;
let runStartS = 18;
let runFinishS = track.totalLength - 70;
let lastAnnouncedZoneId: ZoneId = allZones[0].id;
let raceTimeSec = 0;
let zoneSplitStartSec = 0;
let driftTimerSec = DRIFT_ATTACK_INITIAL_SEC;
let endlessScore = 0;
let currentPosition = 1;
let totalRacers = 6;
let latestRadarDots: RadarDot[] = [];
let countdownTimer = 2.6;
let lastCountdownStep = 4;
let elapsedSec = 0;
let currentFps = 60;
let tiltNotice: string | null = null;
let particleEmitAccum = 0;
let speedSampleSum = 0;
let speedSampleCount = 0;
let onFoot = false;
let exploreHint: string | null = null;
let exploreHintUntil = 0;
let activeLookPointerId: number | null = null;
let lastLookX = 0;
let lastLookY = 0;
let activeSplash: SplashScreenController | null = null;
let renderDirty = true;
let countdownHideTimer: number | null = null;

let vehicle: VehiclePhysicsState = createInitialVehicleState(activeSpec, 18, -1.75);
const prevVehicle: VehiclePhysicsState = { ...vehicle };
const renderVehicle: VehiclePhysicsState = { ...vehicle };

const carBasis = new THREE.Matrix4();
const carForward = new THREE.Vector3();
const carRight = new THREE.Vector3();
const carUp = new THREE.Vector3();
const particlePos = new THREE.Vector3();
const particleVel = new THREE.Vector3();
const explorerBasis = new THREE.Matrix4();
const explorerQuat = new THREE.Quaternion();
const explorerForward = new THREE.Vector3();
const ghostForward = new THREE.Vector3();
const ghostRight = new THREE.Vector3();
const sampleScratch = track.getSample(0);
const ghostPose: InterpolatedGhostPose = { s: 0, d: 0, yawRel: 0, active: false };
const roadQuery: RoadQuery = {
  curvature: 0,
  slope: 0,
  halfWidth: 0,
  shoulderWidth: 0,
  surface: 'asphalt',
  expansionJoint: false,
};
const coastInput: ControlInput = {
  steer: 0,
  throttle: 0,
  brake: 0.45,
  drift: false,
  nitro: false,
  lookBack: false,
  shiftUp: false,
  shiftDown: false,
};
const emptyRadarDots: RadarDot[] = [];
const emptyTrafficEvents = {
  nearMissCount: 0,
  nearMissCombo: 0,
  hitImpulse: 0,
  passByIntensity: 0,
  triggerHorn: false,
  inSlipstream: false,
};
const emptyAiResult = {
  position: 1,
  totalRacers: 1,
  inSlipstream: false,
  hitImpulse: 0,
  passByIntensity: 0,
  rearRadarDots: emptyRadarDots,
};
const roadFloorY = (s: number): number => track.getRoadFloorY(s);
const cameraUpdateContext: CameraUpdateContext = {
  mode: 'chaseNear',
  carRoot: carRig.root,
  driverEyeLocal: carRig.cockpit.driverEyeLocal,
  carOverrides: activeSpec.cameraOverrides,
  state: renderVehicle,
  lookBack: false,
  isTitleOrCountdown: false,
  elapsedSec: 0,
  dt: 1 / 60,
  getRoadFloorY: roadFloorY,
};
const hudFrameState: HudFrameState = {
  mode: 'grandTour',
  position: 1,
  totalRacers: 1,
  raceTimeSec: 0,
  modeTimerSec: 0,
  endlessScore: 0,
  nearMissCombo: 0,
  lookBack: false,
  tiltNotice: null,
  radarDots: emptyRadarDots,
  rivalPositions: [],
  timeTrialGoldSec: null,
  hasGhostReplay: false,
  onFoot: false,
  canEnterCar: false,
  exploreHint: null,
  runStartS: 18,
  runFinishS: track.totalLength - 70,
};

let activeModal: HTMLElement | null = null;

function clearCountdownHideTimer(): void {
  if (countdownHideTimer !== null) {
    window.clearTimeout(countdownHideTimer);
    countdownHideTimer = null;
  }
}

function hideCountdownOverlay(): void {
  clearCountdownHideTimer();
  countdown.root.classList.add('hidden');
}

function scheduleCountdownHide(delayMs: number): void {
  clearCountdownHideTimer();
  countdownHideTimer = window.setTimeout(() => {
    countdownHideTimer = null;
    if (phase === 'racing') countdown.root.classList.add('hidden');
  }, delayMs);
}

function resetVehicleHistory(): void {
  copyVehicleState(prevVehicle, vehicle);
  copyVehicleState(renderVehicle, vehicle);
}

function clearModal(): void {
  garageStage.detachOrbitTarget();
  if (activeModal) {
    activeModal.remove();
    activeModal = null;
  }
}

function exitGarageToRaceScene(): void {
  sceneMode = 'race';
  renderer.toneMappingExposure = track.findZoneAt(vehicle.s).palette.exposure;
  rebuildActiveRaceCar();
}

function syncCarTransform(state: VehiclePhysicsState = renderVehicle): void {
  const sample = track.getSample(state.s, sampleScratch);
  carRig.root.position
    .copy(sample.position)
    .addScaledVector(sample.right, state.d)
    .addScaledVector(sample.up, 0.015);

  const sinY = Math.sin(state.yawRel);
  const cosY = Math.cos(state.yawRel);
  carForward.copy(sample.tangent).multiplyScalar(cosY).addScaledVector(sample.right, sinY).normalize();
  carRight.copy(sample.right).multiplyScalar(cosY).addScaledVector(sample.tangent, -sinY).normalize();
  carUp.copy(sample.up);
  carForward.negate();
  carBasis.makeBasis(carRight, carUp, carForward);
  carRig.root.quaternion.setFromRotationMatrix(carBasis);
}

function cycleCamera(): void {
  const idx = CAMERA_MODE_ORDER.indexOf(settings.cameraMode);
  settings.cameraMode = CAMERA_MODE_ORDER[(idx + 1) % CAMERA_MODE_ORDER.length];
  saveSettings(settings);
  hud.setCameraLabel(settings.cameraMode);
  cameraRig.snapNextFrame();
}

function toggleExplore(): void {
  if (phase !== 'racing') return;
  if (onFoot) {
    const dist = Math.hypot(explorer.state.s - vehicle.s, explorer.state.d - vehicle.d);
    if (dist > 5.2) {
      exploreHint = 'WALK CLOSER TO CAR TO ENTER';
      exploreHintUntil = performance.now() + 1600;
      return;
    }
    onFoot = false;
    activeLookPointerId = null;
    explorer.hide();
    inputController.setExplorerMode(false, false);
    cameraRig.snapNextFrame();
    return;
  }
  const speedKmh = mpsToKmh(Math.abs(vehicle.vLong));
  if (speedKmh > 42) {
    exploreHint = 'SLOW DOWN (< 42 KM/H) TO EXIT CAR';
    exploreHintUntil = performance.now() + 1800;
    return;
  }
  vehicle.vLong = 0;
  vehicle.vLat = 0;
  vehicle.angularVel = 0;
  onFoot = true;
  const sm = track.getSample(vehicle.s, sampleScratch);
  explorer.setAccentColor(activeSpec.accentHex);
  explorer.spawnOutsideCar(vehicle.s, vehicle.d, vehicle.yawRel, activeSpec.widthM * 0.5, sm.halfWidth);
  inputController.setExplorerMode(true, true);
  cameraRig.snapNextFrame();
}
function toggleMute(): void {
  settings.audio.muted = !settings.audio.muted;
  saveSettings(settings);
  audioRig.applyMixer(settings.audio);
  hud.setMuted(settings.audio.muted);
}

function particleBudgetFor(preset: QualityPreset): number {
  return Math.max(
    PARTICLE_MIN_BUDGET,
    Math.min(PARTICLE_POOL_CAPACITY, Math.round(PARTICLE_POOL_CAPACITY * preset.particleBudget))
  );
}

function applyQualityPreset(options: { resetAdaptive?: boolean } = {}): void {
  if (options.resetAdaptive) {
    adaptiveQualityOverride = null;
    adaptiveQuality.reset(settings.quality, performance.now());
  }
  const nextQuality = adaptiveQualityOverride ?? settings.quality;
  const nextPreset = QUALITY_PRESETS[nextQuality];
  if (nextPreset.id === activePreset.id) return;

  const prevPreset = activePreset;
  activePreset = nextPreset;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, activePreset.dprCap));
  renderer.setSize(window.innerWidth, Math.max(1, window.innerHeight), false);
  renderer.shadowMap.enabled = activePreset.shadowsEnabled;
  const aniso = resolveSafeAnisotropy(renderer.capabilities.getMaxAnisotropy(), activePreset);
  for (const tex of Object.values(textures)) {
    tex.anisotropy = aniso;
    tex.needsUpdate = true;
  }
  roadWorld.setAnisotropy(aniso);

  // Dynamic quality controls every major budget, not just traffic/DPR.
  particles.setActiveCount(particleBudgetFor(activePreset));
  landmarks.setQuality(activePreset);
  garageStage.setQuality(activePreset.shadowsEnabled, activePreset.shadowMapSize);

  if (prevPreset.trafficPoolSize !== activePreset.trafficPoolSize) {
    rebuildTrafficPoolForPreset();
    if (phase === 'racing' || phase === 'countdown') {
      const meta = getModeMeta(activeMode);
      trafficPool.reset(vehicle.s, track, meta.hasTraffic ? meta.trafficDensityScale : 0);
    }
  }
  sky.updateSunFollow(carRig.root.position, activePreset.shadowMapSize, activePreset.shadowsEnabled);
  renderDirty = true;
}

function openGarage(): void {
  clearModal();
  sceneMode = 'garage';
  phase = 'garage';
  titleOverlay.classList.add('hidden');
  hud.setVisible(false);
  inputController.setTouchVisible(false);
  inputController.resetInputs();
  hideCountdownOverlay();
  renderer.toneMappingExposure = 1.15;

  const raceCtaLabel =
    activeMode === 'endless'
      ? `RESUME ENDLESS`
      : activeMode === 'grandTour'
        ? `START TOUR`
        : `RACE ${track.getBoundaryById(activeRunZoneId).zone.shortName.toUpperCase()}`;

  const { root, dragZone } = createGarageOverlay(CAR_CATALOG, settings, raceCtaLabel, {
    onPreviewCar(spec, customization) {
      garageStage.showCar(spec, customization);
    },
    onUnlockCar(carId, price) {
      if (settings.unlockedCarIds.includes(carId) || settings.credits < price) return false;
      settings.credits -= price;
      settings.unlockedCarIds.push(carId);
      settings.activeCarId = carId;
      saveSettings(settings);
      return true;
    },
    onSelectActiveCar(carId) {
      if (!settings.unlockedCarIds.includes(carId)) return;
      settings.activeCarId = carId;
      saveSettings(settings);
    },
    onSaveSettings() {
      saveSettings(settings);
    },
    onRaceNow() {
      exitGarageToRaceScene();
      startMode(activeMode, activeRunZoneId);
    },
    onOpenMap() {
      openMapModal();
    },
    onClose() {
      exitGarageToRaceScene();
      returnToTitle();
    },
  });

  activeModal = root;
  uiRoot!.appendChild(root);
  garageStage.attachOrbitTarget(dragZone);
}

function openMapModal(): void {
  clearModal();
  if (sceneMode === 'garage') {
    exitGarageToRaceScene();
  }
  activeModal = createOdishaMapOverlay(
    track.zoneBoundaries,
    track.totalLength - 88,
    settings.bestTimes,
    settings.modeRecords,
    activeMode,
    activeRunZoneId,
    {
      onLaunch(mode, zoneId) {
        startMode(mode, zoneId);
      },
      onOpenGarage() {
        openGarage();
      },
      onClose() {
        clearModal();
        if (phase === 'paused') openPauseModal();
        else if (phase === 'garage') returnToTitle();
      },
    }
  );
  uiRoot!.appendChild(activeModal);
}

function openSettingsModal(): void {
  clearModal();
  activeModal = createSettingsModal(settings, {
    onClose() {
      clearModal();
      if (phase === 'paused') openPauseModal();
    },
    onChange(next) {
      saveSettings(next);
      setHapticsEnabled(next.assists.haptics);
      const qualitySelectionChanged = next.quality !== storedQualityTarget;
      if (qualitySelectionChanged) storedQualityTarget = next.quality;
      applyQualityPreset({ resetAdaptive: qualitySelectionChanged });
      inputController.setLayout(next.controlLayout, next.tiltSensitivity);
      inputController.setShowTouchOnDesktop(next.showTouchOnDesktop);
      inputController.setTouchVisible(phase === 'racing' || phase === 'countdown');
      audioRig.applyMixer(next.audio);
      hud.setShowFps(next.showFps, currentFps);
      hud.setMuted(next.audio.muted);
    },
    onRevPreview() {
      audioRig.triggerRevPreview(activeSpec, settings.audio);
    },
  });
  uiRoot!.appendChild(activeModal);
}

function openPauseModal(): void {
  clearModal();
  hideCountdownOverlay();
  renderDirty = true;
  activeModal = createPauseModal({
    onResume() {
      clearModal();
      phase = 'racing';
      inputController.resetInputs();
      inputController.setTouchVisible(true);
    },
    onRestart() {
      clearModal();
      startMode(activeMode, activeRunZoneId);
    },
    onOpenGarage() {
      openGarage();
    },
    onOpenMap() {
      openMapModal();
    },
    onOpenSettings() {
      openSettingsModal();
    },
    onExitTitle() {
      clearModal();
      returnToTitle();
    },
  });
  uiRoot!.appendChild(activeModal);
}

function togglePause(): void {
  if (phase === 'racing') {
    phase = 'paused';
    inputController.setTouchVisible(false);
    inputController.resetInputs();
    hideCountdownOverlay();
    openPauseModal();
  } else if (phase === 'paused') {
    clearModal();
    phase = 'racing';
    inputController.resetInputs();
    inputController.setTouchVisible(true);
  }
}

function startMode(mode: GameModeId, zoneId: ZoneId): void {
  activeMode = mode;
  settings.lastMode = mode;
  saveSettings(settings);

  const meta = getModeMeta(mode);
  audioRig.unlock(settings.audio, settings.activeCarId);
  clearModal();
  hideCountdownOverlay();
  sceneMode = 'race';
  rebuildActiveRaceCar();

  activeRunZoneId = mode === 'grandTour' ? allZones[0].id : zoneId;
  const boundary = track.getBoundaryById(activeRunZoneId);
  runStartS = mode === 'grandTour' ? 18 : Math.max(18, boundary.startS + 18);
  runFinishS =
    mode === 'grandTour' || mode === 'endless'
      ? track.totalLength - 70
      : Math.min(track.totalLength - 70, boundary.endS - 40);

  vehicle = createInitialVehicleState(activeSpec, runStartS, -1.75);
  lastAnnouncedZoneId = boundary.zone.id;
  sky.applyPaletteImmediate(boundary.zone.palette);

  raceTimeSec = 0;
  zoneSplitStartSec = 0;
  driftTimerSec = DRIFT_ATTACK_INITIAL_SEC;
  endlessScore = 0;
  countdownTimer = 2.6;
  lastCountdownStep = 4;
  speedSampleSum = 0;
  speedSampleCount = 0;
  latestRadarDots = [];
  onFoot = false;
  activeLookPointerId = null;
  explorer.hide();
  inputController.setExplorerMode(false, false);

  aiRivals.spawn(CAR_CATALOG, activeBaseSpec.id, runStartS, meta.hasAiRivals);
  totalRacers = meta.hasAiRivals ? aiRivals.getActiveCount() + 1 : 1;
  currentPosition = totalRacers;
  trafficPool.reset(runStartS, track, meta.hasTraffic ? meta.trafficDensityScale : 0);

  ghostRecorder.reset();
  const ghostKey = `${mode}_${activeRunZoneId}`;
  activeReplayGhost = mode === 'timeTrial' ? settings.ghosts[ghostKey] : undefined;
  ghostMesh.visible = false;

  resetVehicleHistory();
  phase = 'countdown';
  titleOverlay.classList.add('hidden');
  hud.setVisible(true);
  hud.setCameraLabel(settings.cameraMode);
  hud.setMuted(settings.audio.muted);
  hud.showZoneBanner(boundary.zone, allZones.length);
  inputController.resetInputs();
  inputController.setTouchVisible(true);

  syncCarTransform(renderVehicle);
  roadWorld.update(vehicle.s);
  landmarks.update(vehicle.s, 0.016, elapsedSec);
  cameraRig.snapNextFrame();
}

function returnToTitle(): void {
  clearModal();
  sceneMode = 'race';
  onFoot = false;
  activeLookPointerId = null;
  explorer.hide();
  inputController.setExplorerMode(false, false);
  aiRivals.clear();
  trafficPool.reset(0, track, 0);
  ghostMesh.visible = false;
  rebuildActiveRaceCar();
  phase = 'title';
  hideCountdownOverlay();
  hud.setVisible(false);
  inputController.setTouchVisible(false);
  inputController.resetInputs();
  titleOverlay.classList.remove('hidden');
  vehicle = createInitialVehicleState(activeSpec, 18, -1.75);
  resetVehicleHistory();
  sky.applyPaletteImmediate(allZones[0].palette);
  syncCarTransform(renderVehicle);
  roadWorld.update(vehicle.s);
  landmarks.update(vehicle.s, 0.016, elapsedSec);
  cameraRig.snapNextFrame();
}

function completeRace(): void {
  phase = 'finished';
  hideCountdownOverlay();
  inputController.resetInputs();
  inputController.setTouchVisible(false);
  ghostMesh.visible = false;
  if (vehicle.driftScoreCurrent > 10) {
    vehicle.driftScoreTotal += Math.round(vehicle.driftScoreCurrent);
    vehicle.driftScoreCurrent = 0;
  }

  const currentZone = track.getBoundaryById(activeRunZoneId).zone;
  const recordKey = activeMode === 'grandTour' ? 'grand_tour' : `${activeMode}_${activeRunZoneId}`;
  const prevBest = settings.bestTimes[recordKey];
  const isNewTimeRecord =
    activeMode !== 'driftAttack' &&
    activeMode !== 'endless' &&
    (typeof prevBest !== 'number' || raceTimeSec < prevBest);

  if (isNewTimeRecord) {
    settings.bestTimes[recordKey] = raceTimeSec;
    if (activeMode === 'timeTrial') {
      settings.ghosts[`timeTrial_${activeRunZoneId}`] = ghostRecorder.getSamples();
    }
  }

  let medalLabel: string | null = null;
  if (activeMode === 'timeTrial') {
    const tier = evaluateMedal(raceTimeSec, getTimeTrialMedals(currentZone.id, currentZone.lengthM));
    if (tier) medalLabel = `${tier} MEDAL`;
  }

  let isNewScoreRecord = false;
  if (activeMode === 'endless') {
    const prevScore = settings.modeRecords['endless'] ?? 0;
    if (endlessScore > prevScore) {
      settings.modeRecords['endless'] = Math.round(endlessScore);
      isNewScoreRecord = true;
    }
  } else if (activeMode === 'driftAttack') {
    const prevScore = settings.modeRecords[`drift_${activeRunZoneId}`] ?? 0;
    if (vehicle.driftScoreTotal > prevScore) {
      settings.modeRecords[`drift_${activeRunZoneId}`] = Math.round(vehicle.driftScoreTotal);
      isNewScoreRecord = true;
    }
  }

  const baseReward =
    activeMode === 'grandTour'
      ? 65000 - (currentPosition - 1) * 6000
      : activeMode === 'quickRace'
        ? 14000 - (currentPosition - 1) * 1400
        : 10000;
  const driftBonus = Math.min(24000, Math.round(vehicle.driftScoreTotal * 1.4));
  const nearMissBonus = Math.min(12000, vehicle.nearMissCount * 450);
  const creditsEarned = Math.max(4000, baseReward + driftBonus + nearMissBonus + (isNewTimeRecord || isNewScoreRecord ? 5000 : 0));
  settings.credits += creditsEarned;
  saveSettings(settings);

  const nextZone = activeMode === 'grandTour' || activeMode === 'endless' ? null : track.getNextZone(activeRunZoneId);
  const positionLabel =
    activeMode === 'grandTour' || activeMode === 'quickRace'
      ? `${currentPosition} / ${totalRacers}`
      : activeMode === 'endless'
        ? `${Math.round(endlessScore).toLocaleString('en-US')} PT`
        : activeMode === 'driftAttack'
          ? `${Math.round(vehicle.driftScoreTotal)} DRF`
          : medalLabel ?? 'COMPLETE';

  activeModal = createResultsModal(
    {
      title:
        activeMode === 'grandTour'
          ? 'Odisha Grand Tour Complete'
          : activeMode === 'endless'
            ? 'Endless Run Summary'
            : `${currentZone.shortName} • ${getModeMeta(activeMode).shortLabel}`,
      positionLabel,
      totalTimeSec: raceTimeSec,
      avgSpeedKmh: speedSampleCount > 0 ? speedSampleSum / speedSampleCount : 0,
      topSpeedKmh: vehicle.topSpeedKmh,
      driftScore: vehicle.driftScoreTotal,
      nearMissCount: vehicle.nearMissCount,
      bestTimeSec: settings.bestTimes[recordKey] ?? raceTimeSec,
      isNewRecord: isNewTimeRecord || isNewScoreRecord,
      medalLabel,
      creditsEarned,
      nextZoneLabel: nextZone ? nextZone.shortName : 'Tour Finale',
    },
    () => startMode(activeMode, activeRunZoneId),
    () => openGarage(),
    () => openMapModal(),
    nextZone ? () => startMode(activeMode, nextZone.id) : null
  );
  uiRoot!.appendChild(activeModal);
}

const inputController = new InputController({
  onCycleCamera: cycleCamera,
  onTogglePause: togglePause,
  onToggleExplore: toggleExplore,
  onQuickRestart: () => {
    if (phase === 'racing' || phase === 'paused' || phase === 'finished') {
      startMode(activeMode, activeRunZoneId);
    }
  },
  onAnyGesture: () => audioRig.unlock(settings.audio, settings.activeCarId),
  onTiltStatus: (msg) => {
    tiltNotice = msg;
  },
});

const hud = new MotorsportHud(track, {
  onCycleCamera: cycleCamera,
  onToggleMute: toggleMute,
  onTogglePause: togglePause,
  onToggleExplore: toggleExplore,
  onLookBackChange: (held) => inputController.setLookBackHeld(held),
});

function openCreatorSplash(): void {
  if (activeSplash) return;
  activeSplash = createLaunchSplash(() => {
    activeSplash = null;
  }, 'credits');
  uiRoot!.appendChild(activeSplash.root);
}

const titleOverlay = createTitleOverlay({
  onStartGrandTour: () => startMode('grandTour', allZones[0].id),
  onStartEndless: () => startMode('endless', activeRunZoneId),
  onOpenGarage: openGarage,
  onOpenMap: openMapModal,
  onOpenSettings: openSettingsModal,
  onOpenCredits: openCreatorSplash,
});
const countdown = createCountdownOverlay();

uiRoot.appendChild(hud.root);
uiRoot.appendChild(countdown.root);
inputController.mountTouchControls(uiRoot);
inputController.setShowTouchOnDesktop(settings.showTouchOnDesktop);
inputController.setTouchVisible(false);
inputController.setLayout(settings.controlLayout, settings.tiltSensitivity);
uiRoot.appendChild(titleOverlay);

activeSplash = createLaunchSplash(() => {
  activeSplash = null;
}, 'intro');
uiRoot.appendChild(activeSplash.root);

canvas.addEventListener('pointerdown', (e) => {
  if (!onFoot || phase !== 'racing') return;
  activeLookPointerId = e.pointerId;
  lastLookX = e.clientX;
  lastLookY = e.clientY;
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {
    // Synthetic pointer events without an active pointer ID do not support capture.
  }
});
canvas.addEventListener('pointermove', (e) => {
  if (!onFoot || phase !== 'racing' || activeLookPointerId !== e.pointerId) return;
  const dx = e.clientX - lastLookX;
  const dy = e.clientY - lastLookY;
  lastLookX = e.clientX;
  lastLookY = e.clientY;
  explorer.applyLookDrag(dx, dy);
});
const releaseLookDrag = (e: PointerEvent): void => {
  if (activeLookPointerId === e.pointerId) {
    activeLookPointerId = null;
  }
};
canvas.addEventListener('pointerup', releaseLookDrag);
canvas.addEventListener('pointercancel', releaseLookDrag);
canvas.addEventListener('lostpointercapture', releaseLookDrag);

resetVehicleHistory();
syncCarTransform(renderVehicle);
roadWorld.update(vehicle.s);
landmarks.update(vehicle.s, 0.016, 0);
sky.updateSunFollow(carRig.root.position, activePreset.shadowMapSize, activePreset.shadowsEnabled);
cameraRig.snapNextFrame();

function fixedUpdate(fixedDt: number): void {
  if (phase === 'paused' || phase === 'title' || phase === 'garage') return;
  const fixedStartedAt = perf.now();
  try {
    const input = inputController.readInput(fixedDt);
    copyVehicleState(prevVehicle, vehicle);
    const sample = track.getSample(vehicle.s, sampleScratch);
    roadQuery.curvature = sample.curvature;
    roadQuery.slope = sample.slope;
    roadQuery.halfWidth = sample.halfWidth;
    roadQuery.shoulderWidth = sample.shoulderWidth;
    roadQuery.surface = track.evaluateSurface(vehicle.s, vehicle.d, sample);
    roadQuery.expansionJoint = sample.isExpansionJoint;
    const meta = getModeMeta(activeMode);

    if (phase === 'countdown') {
      countdownTimer -= fixedDt;
      const step = Math.ceil(countdownTimer);
      if (step !== lastCountdownStep && step >= 1 && step <= 3) {
        lastCountdownStep = step;
        countdown.show(String(step), false);
        audioRig.triggerCountdownTone(false);
        pulseHaptic('LIGHT', 150);
      }
      const countdownPhysicsStartedAt = perf.now();
      stepVehiclePhysics(vehicle, activeSpec, input, roadQuery, settings.assists, fixedDt, 0, track.totalLength, false);
      perf.addSystem('physics', perf.now() - countdownPhysicsStartedAt);
      const countdownAiStartedAt = perf.now();
      aiRivals.update(fixedDt, vehicle, activeSpec, track, trafficPool.getActiveSlots(), false);
      perf.addSystem('ai', perf.now() - countdownAiStartedAt);
      if (countdownTimer <= 0) {
        phase = 'racing';
        countdown.show('GO!', true);
        audioRig.triggerCountdownTone(true);
        pulseHaptic('MEDIUM', 120);
        scheduleCountdownHide(680);
      }
      return;
    }

    if (phase === 'racing') {
      if (onFoot) {
        const explorerStartedAt = perf.now();
        const exIn = inputController.readExplorerInput();
        const orbitTurn = (inputController.isKeyHeld('KeyE') ? 1 : 0) - (inputController.isKeyHeld('KeyQ') ? 1 : 0);
        explorer.update(fixedDt, exIn.forward, exIn.side, exIn.sprint, orbitTurn, track, elapsedSec);
        perf.addSystem('explorer', perf.now() - explorerStartedAt);
        const sm = track.getSample(explorer.state.s, sampleScratch);
        if (sm.zone.id !== lastAnnouncedZoneId) {
          lastAnnouncedZoneId = sm.zone.id;
          hud.showZoneBanner(sm.zone, allZones.length);
        }
        return;
      }
      raceTimeSec += fixedDt;

      // Traffic & AI rivals
      const trafficStartedAt = perf.now();
      const trafficEvents = meta.hasTraffic
        ? trafficPool.update(fixedDt, vehicle, activeSpec, track, meta.isEndless)
        : emptyTrafficEvents;
      if (meta.hasTraffic) perf.addSystem('traffic', perf.now() - trafficStartedAt);

      const aiStartedAt = perf.now();
      const aiResult = meta.hasAiRivals
        ? aiRivals.update(fixedDt, vehicle, activeSpec, track, trafficPool.getActiveSlots(), true)
        : emptyAiResult;
      if (meta.hasAiRivals) perf.addSystem('ai', perf.now() - aiStartedAt);

      currentPosition = aiResult.position;
      totalRacers = aiResult.totalRacers;
      latestRadarDots = aiResult.rearRadarDots;
      vehicle.inSlipstream = trafficEvents.inSlipstream || aiResult.inSlipstream;

      if (trafficEvents.nearMissCount > 0) {
        hud.showNearMiss(trafficEvents.nearMissCombo);
        audioRig.triggerNearMiss(trafficEvents.nearMissCombo);
        if (trafficEvents.triggerHorn) audioRig.triggerHorn();
        pulseHaptic('LIGHT', 60);
        if (activeMode === 'endless') {
          endlessScore += 250 * trafficEvents.nearMissCombo;
        }
      }
      if (trafficEvents.passByIntensity > 0 || aiResult.passByIntensity > 0) {
        audioRig.triggerPassBy(Math.max(trafficEvents.passByIntensity, aiResult.passByIntensity));
      }
      if (trafficEvents.hitImpulse > 0 || aiResult.hitImpulse > 0) {
        audioRig.triggerImpact(Math.max(trafficEvents.hitImpulse, aiResult.hitImpulse));
        pulseHaptic('HEAVY', 120);
      }

      const physicsStartedAt = perf.now();
      stepVehiclePhysics(
        vehicle,
        activeSpec,
        input,
        roadQuery,
        settings.assists,
        fixedDt,
        raceTimeSec,
        track.totalLength,
        true
      );
      perf.addSystem('physics', perf.now() - physicsStartedAt);

      // Endless mode wraps around the 11.5 km Odisha corridor back to this run's start.
      // Snap render history so interpolation never sweeps the car across the map on the wrap tick.
      if (meta.isEndless) {
        const wrapTargetS = getEndlessWrapTargetS(vehicle.s, track.totalLength, runStartS);
        if (wrapTargetS !== null) {
          vehicle.s = wrapTargetS;
          trafficPool.reset(wrapTargetS, track, meta.trafficDensityScale);
          resetVehicleHistory();
        }
      }

      const speedKmh = mpsToKmh(Math.max(0, vehicle.vLong));
      speedSampleSum += speedKmh;
      speedSampleCount += 1;
      if (activeMode === 'endless') {
        endlessScore += speedKmh * 0.25 * (1 + trafficPool.getComboCount() * 0.2) * fixedDt;
      }

      if (activeMode === 'timeTrial') {
        ghostRecorder.record(raceTimeSec, vehicle.s, vehicle.d, vehicle.yawRel);
      }

      if (activeMode === 'driftAttack') {
        driftTimerSec -= fixedDt;
        if (vehicle.isDrifting) driftTimerSec = Math.min(90, driftTimerSec + fixedDt * 0.28);
        if (driftTimerSec <= 0) {
          completeRace();
          return;
        }
      }

      // Zone crossing banner & live checkpoint split delta (-green / +red)
      const currentZone = track.findZoneAt(vehicle.s);
      if (currentZone.id !== lastAnnouncedZoneId) {
        const splitSec = raceTimeSec - zoneSplitStartSec;
        zoneSplitStartSec = raceTimeSec;
        const prevSplit = settings.bestSplits[lastAnnouncedZoneId];
        if (typeof prevSplit === 'number') {
          hud.showSplitDelta(splitSec - prevSplit);
        }
        if (typeof prevSplit !== 'number' || splitSec < prevSplit) {
          settings.bestSplits[lastAnnouncedZoneId] = splitSec;
          saveSettings(settings);
        }
        lastAnnouncedZoneId = currentZone.id;
        hud.showZoneBanner(currentZone, allZones.length);
        audioRig.triggerCheckpoint();
        pulseHaptic('MEDIUM', 150);
      }

      if (vehicle.kerbRumble > 0.35) pulseHaptic('LIGHT', 90);
      if (vehicle.wallHitImpulse > 0.4) pulseHaptic('HEAVY', 140);

      if (!meta.isEndless && vehicle.s >= runFinishS) {
        completeRace();
      }
    } else if (phase === 'finished') {
      const coastPhysicsStartedAt = perf.now();
      stepVehiclePhysics(
        vehicle,
        activeSpec,
        coastInput,
        roadQuery,
        settings.assists,
        fixedDt,
        raceTimeSec,
        track.totalLength,
        true
      );
      perf.addSystem('physics', perf.now() - coastPhysicsStartedAt);
    }
  } finally {
    perf.addSystem('fixedUpdate', perf.now() - fixedStartedAt);
  }
}

function renderFrame(frameDt: number, alpha: number): void {
  // Paused frames are demand-driven: skip all render-side work unless the scene needs a redraw.
  if (sceneMode === 'race' && phase === 'paused' && !renderDirty) return;
  const renderStartedAt = perf.now();
  try {
    if (sceneMode === 'garage') {
      elapsedSec += frameDt;
      const garageStartedAt = perf.now();
      garageStage.update(frameDt);
      perf.addSystem('garage.update', perf.now() - garageStartedAt);
      const garageAudioStartedAt = perf.now();
      audioRig.update(vehicle, activeSpec, 0, settings.cameraMode, allZones[0].id, settings.audio, false, frameDt);
      perf.addSystem('audio', perf.now() - garageAudioStartedAt);
      const garageDrawStartedAt = perf.now();
      renderer.render(garageStage.scene, garageStage.camera);
      perf.addSystem('renderer.draw', perf.now() - garageDrawStartedAt);
      return;
    }

    if (phase === 'paused') {
      renderDirty = false;
      const pausedDrawStartedAt = perf.now();
      renderer.render(scene, cameraRig.camera);
      perf.addSystem('renderer.draw', perf.now() - pausedDrawStartedAt);
      return;
    }

    elapsedSec += frameDt;
    interpolateVehicleState(renderVehicle, prevVehicle, vehicle, alpha);
    const input = inputController.peekInput();
    syncCarTransform(renderVehicle);

    const renderRaceTimeSec = phase === 'racing' ? Math.max(0, raceTimeSec - (1 - alpha) * FIXED_DT) : raceTimeSec;

    // Time Trial Ghost replay interpolation
    if (activeMode === 'timeTrial' && phase === 'racing' && activeReplayGhost) {
      const pose = sampleGhostReplay(activeReplayGhost, renderRaceTimeSec, ghostPose);
      ghostMesh.visible = pose.active;
      if (pose.active) {
        const gs = track.getSample(pose.s, sampleScratch);
        ghostMesh.position.copy(gs.position).addScaledVector(gs.right, pose.d).addScaledVector(gs.up, 0.02);
        const cosYaw = Math.cos(pose.yawRel);
        const sinYaw = Math.sin(pose.yawRel);
        ghostForward
          .copy(gs.tangent)
          .multiplyScalar(cosYaw)
          .addScaledVector(gs.right, sinYaw)
          .normalize();
        ghostRight
          .copy(gs.right)
          .multiplyScalar(cosYaw)
          .addScaledVector(gs.tangent, -sinYaw)
          .normalize();
        ghostForward.negate();
        carBasis.makeBasis(ghostRight, gs.up, ghostForward);
        ghostMesh.quaternion.setFromRotationMatrix(carBasis);
      }
    } else {
      ghostMesh.visible = false;
    }

    const worldStartedAt = perf.now();
    const renderS = onFoot ? explorer.state.s : renderVehicle.s;
    const activeZone = track.findZoneAt(renderS);
    sky.lerpPalette(activeZone.palette, frameDt);
    roadWorld.update(renderS);
    landmarks.update(renderS, frameDt, elapsedSec);
    perf.addSystem('world', perf.now() - worldStartedAt);

    const carVisualsStartedAt = perf.now();
    const nowMs = performance.now();
    const isCockpit = !onFoot && phase !== 'title' && settings.cameraMode === 'cockpit';
    carRig.updateVisuals(renderVehicle, isCockpit, nowMs);
    perf.addSystem('carVisuals', perf.now() - carVisualsStartedAt);

    const particlesStartedAt = perf.now();
    particleEmitAccum += frameDt;
    const isDriftSmoke = renderVehicle.isDrifting;
    const shouldEmitSmoke =
      isDriftSmoke ||
      renderVehicle.surface === 'shoulder' ||
      (renderVehicle.surface === 'wet' && Math.abs(renderVehicle.vLong) > 18);
    if (phase === 'racing' && shouldEmitSmoke && Math.abs(renderVehicle.vLong) > 10) {
      const emitRate = isDriftSmoke ? 0.02 : renderVehicle.surface === 'shoulder' ? 0.04 : 0.06;
      if (particleEmitAccum >= emitRate) {
        particleEmitAccum = 0;
        const pColor = isDriftSmoke
          ? 0xeef1f5
          : renderVehicle.surface === 'shoulder'
            ? 0xb59672
            : 0xcadcf0;
        for (const side of [-0.92, 0.92]) {
          particlePos.set(side, 0.16, 1.54).applyQuaternion(carRig.root.quaternion).add(carRig.root.position);
          particleVel.set(
            (Math.random() - 0.5) * (isDriftSmoke ? 1.7 : 1.2),
            0.75 + Math.random() * (isDriftSmoke ? 1.15 : 0.85),
            (isDriftSmoke ? 1.05 : 0.8) + Math.random() * 1.2
          );
          particleVel.applyQuaternion(carRig.root.quaternion);
          particles.emit(
            particlePos,
            particleVel,
            pColor,
            isDriftSmoke ? 1.75 : 1.0,
            isDriftSmoke ? 0.78 : 0.68
          );
        }
      }
    }
    particles.update(frameDt);
    perf.addSystem('particles', perf.now() - particlesStartedAt);

    sky.updateSunFollow(
      onFoot ? explorer.root.position : carRig.root.position,
      activePreset.shadowMapSize,
      activePreset.shadowsEnabled
    );
    const cameraStartedAt = perf.now();
    if (onFoot) {
      const es = track.getSample(explorer.state.s, sampleScratch);
      explorerBasis.makeBasis(es.right, es.up, explorerForward.copy(es.tangent).negate());
      explorerQuat.setFromRotationMatrix(explorerBasis);
      cameraRig.updateExplorer(
        explorer.root,
        explorer.state.camYawOffset,
        explorerQuat,
        explorer.root.position.y,
        frameDt,
        explorer.state.camPitchOffset
      );
    } else {
      cameraUpdateContext.mode = phase === 'finished' ? 'cinematic' : settings.cameraMode;
      cameraUpdateContext.carRoot = carRig.root;
      cameraUpdateContext.driverEyeLocal = carRig.cockpit.driverEyeLocal;
      cameraUpdateContext.carOverrides = activeSpec.cameraOverrides;
      cameraUpdateContext.state = renderVehicle;
      cameraUpdateContext.lookBack = input.lookBack && phase === 'racing';
      cameraUpdateContext.isTitleOrCountdown = phase === 'title';
      cameraUpdateContext.elapsedSec = elapsedSec;
      cameraUpdateContext.dt = frameDt;
      cameraRig.update(cameraUpdateContext);
    }
    perf.addSystem('camera', perf.now() - cameraStartedAt);

    const audioStartedAt = perf.now();
    const audioActive = !onFoot && (phase === 'countdown' || phase === 'racing');
    audioRig.update(
      renderVehicle,
      activeSpec,
      settings.assists.autoAccelerate && phase === 'racing' ? 1 : input.throttle,
      settings.cameraMode,
      activeZone.id,
      settings.audio,
      audioActive,
      frameDt
    );
    perf.addSystem('audio', perf.now() - audioStartedAt);

    if (phase === 'countdown' || phase === 'racing') {
      const hudStartedAt = perf.now();
      const currentBoundary = track.getBoundaryById(activeRunZoneId);
      const ttGold =
        activeMode === 'timeTrial'
          ? getTimeTrialMedals(currentBoundary.zone.id, currentBoundary.endS - currentBoundary.startS).goldSec
          : null;
      const canEnter = onFoot && Math.hypot(explorer.state.s - renderVehicle.s, explorer.state.d - renderVehicle.d) <= 5.2;
      if (onFoot) {
        inputController.setExplorerMode(true, canEnter);
      }
      const activeHint = performance.now() < exploreHintUntil ? exploreHint : null;
      hudFrameState.mode = activeMode;
      hudFrameState.position = currentPosition;
      hudFrameState.totalRacers = totalRacers;
      hudFrameState.raceTimeSec = renderRaceTimeSec;
      hudFrameState.modeTimerSec = driftTimerSec;
      hudFrameState.endlessScore = endlessScore;
      hudFrameState.nearMissCombo = trafficPool.getComboCount();
      hudFrameState.lookBack = input.lookBack;
      hudFrameState.tiltNotice = tiltNotice;
      hudFrameState.radarDots = latestRadarDots;
      hudFrameState.rivalPositions = aiRivals.getRivalPositions();
      hudFrameState.timeTrialGoldSec = ttGold;
      hudFrameState.hasGhostReplay = Boolean(activeReplayGhost && activeReplayGhost.length > 0);
      hudFrameState.onFoot = onFoot;
      hudFrameState.canEnterCar = canEnter;
      hudFrameState.exploreHint = activeHint;
      hudFrameState.runStartS = runStartS;
      hudFrameState.runFinishS = runFinishS;
      hud.update(renderVehicle, activeSpec, settings.assists.transmission, track, hudFrameState);
      perf.addSystem('hud', perf.now() - hudStartedAt);
    }

    const drawStartedAt = perf.now();
    renderer.render(scene, cameraRig.camera);
    perf.addSystem('renderer.draw', perf.now() - drawStartedAt);
  } finally {
    perf.addSystem('render.total', perf.now() - renderStartedAt);
  }
}

const loop = new FixedTimestepLoop(
  {
    onFixedUpdate(fixedDt) {
      fixedUpdate(fixedDt);
    },
    onRender(frameDt, alpha) {
      renderFrame(frameDt, alpha);
    },
    onFpsSample(fps) {
      currentFps = fps;
      hud.setShowFps(settings.showFps, fps);
      const activelyRacing =
        sceneMode === 'race' &&
        !document.hidden &&
        (phase === 'countdown' || phase === 'racing');
      const nextQuality = adaptiveQuality.update(fps, performance.now(), activelyRacing);
      if (nextQuality && nextQuality !== activePreset.id) {
        adaptiveQualityOverride = nextQuality;
        applyQualityPreset();
      }
    },
    onFrameStats(stats) {
      perf.recordFrame(stats);
    },
  },
  { fixedHz: FIXED_HZ, maxFrameDt: MAX_FRAME_DT, maxSubSteps: MAX_SUB_STEPS }
);

const handleResize = (): void => {
  const width = window.innerWidth;
  const height = Math.max(1, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, activePreset.dprCap));
  renderer.setSize(width, height, false);
  cameraRig.resize(width, height);
  garageStage.resize(width, height);
  renderDirty = true;
};

const setAppHiddenCss = (hidden: boolean): void => {
  document.documentElement.classList.toggle('app-hidden', hidden);
};

const handleVisibilityChange = (): void => {
  if (document.hidden) {
    setAppHiddenCss(true);
    loop.stop();
    audioRig.suspend();
    inputController.resetInputs();
    activeLookPointerId = null;
    if (phase === 'racing') {
      phase = 'paused';
      inputController.setTouchVisible(false);
      hideCountdownOverlay();
      openPauseModal();
    }
  } else {
    setAppHiddenCss(false);
    renderDirty = true;
    loop.start();
    audioRig.resume();
  }
};

const handlePageHide = (): void => {
  setAppHiddenCss(true);
  loop.stop();
  audioRig.suspend();
  inputController.resetInputs();
  activeLookPointerId = null;
};

const handlePageShow = (): void => {
  if (document.hidden) return;
  setAppHiddenCss(false);
  renderDirty = true;
  loop.start();
  audioRig.resume();
};

const unlockAudioGlobal = (): void => {
  audioRig.unlock(settings.audio, settings.activeCarId);
};
window.addEventListener('pointerdown', unlockAudioGlobal, { passive: true });
window.addEventListener('touchend', unlockAudioGlobal, { passive: true });

window.addEventListener('resize', handleResize);
document.addEventListener('visibilitychange', handleVisibilityChange);
window.addEventListener('pagehide', handlePageHide);
window.addEventListener('pageshow', handlePageShow);
setAppHiddenCss(document.hidden);
loop.start();

interface PerfSnapshotWithContext extends ReturnType<PerformanceTelemetry['snapshot']> {
  renderer: {
    drawCalls: number;
    triangles: number;
    points: number;
    lines: number;
    geometries: number;
    textures: number;
    programs: number;
    pixelRatio: number;
    canvasWidth: number;
    canvasHeight: number;
  };
  runtime: {
    phase: GamePhase;
    sceneMode: SceneMode;
    mode: GameModeId;
    zone: ZoneId;
    quality: string;
    activeQuality: QualityPresetId;
    adaptiveOverride: QualityPresetId | null;
    drawCallBudget: number;
    dpr: number;
    viewportWidth: number;
    viewportHeight: number;
    devicePixelRatio: number;
    hardwareConcurrency: number;
    deviceMemoryGb: number | null;
    maxTouchPoints: number;
    hidden: boolean;
  };
  memory: {
    usedJSHeapMb: number;
    totalJSHeapMb: number;
    jsHeapSizeLimitMb: number;
  } | null;
}

function buildPerfSnapshot(): PerfSnapshotWithContext {
  const base = perf.snapshot();
  const nav = navigator as Navigator & { deviceMemory?: number };
  const perfMemory = (performance as Performance & {
    memory?: { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number };
  }).memory;
  const activeZone = track.findZoneAt(onFoot ? explorer.state.s : vehicle.s);
  return {
    ...base,
    renderer: {
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      points: renderer.info.render.points,
      lines: renderer.info.render.lines,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      programs: renderer.info.programs?.length ?? 0,
      pixelRatio: renderer.getPixelRatio(),
      canvasWidth: renderer.domElement.width,
      canvasHeight: renderer.domElement.height,
    },
    runtime: {
      phase,
      sceneMode,
      mode: activeMode,
      zone: activeZone.id,
      quality: settings.quality,
      activeQuality: activePreset.id,
      adaptiveOverride: adaptiveQualityOverride,
      drawCallBudget: activePreset.drawCallBudget,
      dpr: Math.min(window.devicePixelRatio || 1, activePreset.dprCap),
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio || 1,
      hardwareConcurrency: navigator.hardwareConcurrency || 0,
      deviceMemoryGb: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
      maxTouchPoints: navigator.maxTouchPoints || 0,
      hidden: document.hidden,
    },
    memory: perfMemory
      ? {
          usedJSHeapMb: Math.round((perfMemory.usedJSHeapSize / 1048576) * 10) / 10,
          totalJSHeapMb: Math.round((perfMemory.totalJSHeapSize / 1048576) * 10) / 10,
          jsHeapSizeLimitMb: Math.round((perfMemory.jsHeapSizeLimit / 1048576) * 10) / 10,
        }
      : null,
  };
}

// Phase 0 baseline harness: call __KALINGA_PERF__.reset(), run a race, then snapshot().
const debugWindow = window as unknown as {
  __KALINGA_DEBUG__?: () => Record<string, number | string>;
  __KALINGA_PERF__?: {
    reset(): void;
    snapshot(): PerfSnapshotWithContext;
  };
};
debugWindow.__KALINGA_PERF__ = {
  reset: () => perf.reset(),
  snapshot: () => buildPerfSnapshot(),
};

// Read-only diagnostics handle exposing Gate 4 AI/traffic/ghost/audio telemetry and draw calls.
debugWindow.__KALINGA_DEBUG__ = () => {
  const camInfo = cameraRig.getDebugInfo(activeSpec.cameraOverrides);
  const activeZone = track.findZoneAt(vehicle.s);
  const custom = getCarCustomization(settings, activeBaseSpec);
  const perfSnap = perf.snapshot();
  return {
    phase,
    sceneMode,
    mode: activeMode,
    splashActive: activeSplash ? 'yes' : 'no',
    onFoot: onFoot ? 'yes' : 'no',
    camYaw: Number(explorer.state.camYawOffset.toFixed(2)),
    camPitch: Number(explorer.state.camPitchOffset.toFixed(2)),
    position: `${currentPosition}/${totalRacers}`,
    aiActive: aiRivals.getActiveCount(),
    trafficActive: trafficPool.getActiveCount(),
    ghostSamples: ghostRecorder.getCount(),
    audioProfile: activeSpec.soundProfile,
    audioMode: audioRig.getAudioMode(),
    activeCarId: activeBaseSpec.id,
    paintFinish: custom.finish,
    upgradeTierTotal: getTotalUpgradeTier(activeUpgrades),
    credits: settings.credits,
    zone: activeZone.id,
    trackKm: Number((track.totalLength / 1000).toFixed(2)),
    camera: camInfo.mode,
    camOffset: camInfo.offset,
    camPitchDeg: camInfo.pitchDeg,
    camFov: camInfo.fov,
    camY: camInfo.camY,
    drawCalls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    speedKmh: Math.round(mpsToKmh(vehicle.vLong)),
    s: Math.round(vehicle.s),
    d: Number(vehicle.d.toFixed(2)),
    gear: vehicle.gear,
    rpm: Math.round(vehicle.rpm),
    fps: currentFps,
    perfAvgFps: perfSnap.frames.avgFps,
    frameMsP50: perfSnap.frames.p50Ms,
    frameMsP95: perfSnap.frames.p95Ms,
    frameMsP99: perfSnap.frames.p99Ms,
    longFrames50: perfSnap.frames.longFrames50,
    fixedStepsPerFrame: perfSnap.loop.fixedStepsPerFrameAvg,
    catchUpFrames: perfSnap.loop.catchUpFrames,
    droppedBacklogSec: perfSnap.loop.droppedBacklogSec,
    perfFrames: perfSnap.frames.recordedFrames,
    near: cameraRig.camera.near,
    far: cameraRig.camera.far,
    quality: settings.quality,
    activeQuality: activePreset.id,
    adaptiveOverride: adaptiveQualityOverride ?? 'none',
    adaptiveDowngrades: adaptiveQuality.getStats(performance.now()).downgrades,
    adaptiveUpgrades: adaptiveQuality.getStats(performance.now()).upgrades,
    particleBudget: particles.activeBudget,
    landmarkQuality: landmarks.getQualityId(),
    shadowMapSize: activePreset.shadowMapSize,
    presetBudget: activePreset.drawCallBudget,
    anisotropyCap: clamp(
      resolveSafeAnisotropy(renderer.capabilities.getMaxAnisotropy(), activePreset),
      1,
      4
    ),
  };
};
