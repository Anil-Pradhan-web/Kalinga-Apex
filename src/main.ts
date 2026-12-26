import * as THREE from 'three';
import './styles/main.css';
import { FixedTimestepLoop } from './core/gameLoop';
import { createInitialVehicleState, stepVehiclePhysics } from './core/physics';
import { QUALITY_PRESETS, resolveSafeAnisotropy } from './core/qualityPresets';
import {
  getCarCustomization,
  getCarUpgrades,
  getTotalUpgradeTier,
  loadSettings,
  saveSettings,
} from './core/storage';
import type {
  GameModeId,
  GamePhase,
  GhostSample,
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
import { GhostRecorder, sampleGhostReplay } from './modes/ghost';
import { CAMERA_MODE_ORDER, CameraRig } from './cameras/cameraRig';
import { ExplorerCharacter } from './player/explorer';
import { EngineAudioRig } from './audio/engineSynth';
import { InputController } from './ui/controls';
import { MotorsportHud } from './ui/hud';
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
import { clamp, mpsToKmh } from './utils/math';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
const uiRoot = document.getElementById('ui-root') as HTMLElement | null;

if (!canvas || !uiRoot) {
  throw new Error('Required DOM containers (#game-canvas, #ui-root) are missing.');
}

const settings: StoredSettings = loadSettings();
setHapticsEnabled(settings.assists.haptics);

let activePreset = QUALITY_PRESETS[settings.quality];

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

const particles = new ParticlePool(Math.max(48, Math.round(140 * activePreset.particleBudget)));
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
  syncCarTransform();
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

let vehicle: VehiclePhysicsState = createInitialVehicleState(activeSpec, 18, -1.75);

const carBasis = new THREE.Matrix4();
const carForward = new THREE.Vector3();
const carRight = new THREE.Vector3();
const carUp = new THREE.Vector3();
const particlePos = new THREE.Vector3();
const particleVel = new THREE.Vector3();

let activeModal: HTMLElement | null = null;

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

function syncCarTransform(): void {
  const sample = track.getSample(vehicle.s);
  carRig.root.position
    .copy(sample.position)
    .addScaledVector(sample.right, vehicle.d)
    .addScaledVector(sample.up, 0.015);

  const sinY = Math.sin(vehicle.yawRel);
  const cosY = Math.cos(vehicle.yawRel);
  carForward.copy(sample.tangent).multiplyScalar(cosY).addScaledVector(sample.right, sinY).normalize();
  carRight.copy(sample.right).multiplyScalar(cosY).addScaledVector(sample.tangent, -sinY).normalize();
  carUp.copy(sample.up);
  carBasis.makeBasis(carRight, carUp, carForward.clone().negate());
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
  const sm = track.getSample(vehicle.s);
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

function applyQualityPreset(): void {
  const prevPoolSize = activePreset.trafficPoolSize;
  activePreset = QUALITY_PRESETS[settings.quality];
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, activePreset.dprCap));
  renderer.shadowMap.enabled = activePreset.shadowsEnabled;
  const aniso = resolveSafeAnisotropy(renderer.capabilities.getMaxAnisotropy(), activePreset);
  for (const tex of Object.values(textures)) {
    tex.anisotropy = aniso;
    tex.needsUpdate = true;
  }
  if (prevPoolSize !== activePreset.trafficPoolSize) {
    rebuildTrafficPoolForPreset();
    if (phase === 'racing' || phase === 'countdown') {
      const meta = getModeMeta(activeMode);
      trafficPool.reset(vehicle.s, track, meta.hasTraffic ? meta.trafficDensityScale : 0);
    }
  }
  sky.updateSunFollow(carRig.root.position, activePreset.shadowMapSize, activePreset.shadowsEnabled);
}

function openGarage(): void {
  clearModal();
  sceneMode = 'garage';
  phase = 'garage';
  titleOverlay.classList.add('hidden');
  hud.setVisible(false);
  inputController.setTouchVisible(false);
  countdown.root.classList.add('hidden');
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
      applyQualityPreset();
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
  activeModal = createPauseModal({
    onResume() {
      clearModal();
      phase = 'racing';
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
    openPauseModal();
  } else if (phase === 'paused') {
    clearModal();
    phase = 'racing';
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

  phase = 'countdown';
  titleOverlay.classList.add('hidden');
  hud.setVisible(true);
  hud.setCameraLabel(settings.cameraMode);
  hud.setMuted(settings.audio.muted);
  hud.showZoneBanner(boundary.zone, allZones.length);
  inputController.setTouchVisible(true);

  syncCarTransform();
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
  countdown.root.classList.add('hidden');
  hud.setVisible(false);
  inputController.setTouchVisible(false);
  titleOverlay.classList.remove('hidden');
  vehicle = createInitialVehicleState(activeSpec, 18, -1.75);
  sky.applyPaletteImmediate(allZones[0].palette);
  syncCarTransform();
  roadWorld.update(vehicle.s);
  landmarks.update(vehicle.s, 0.016, elapsedSec);
  cameraRig.snapNextFrame();
}

function completeRace(): void {
  phase = 'finished';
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
  onStartEndless: () => startMode('endless', allZones[0].id),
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

syncCarTransform();
roadWorld.update(vehicle.s);
landmarks.update(vehicle.s, 0.016, 0);
sky.updateSunFollow(carRig.root.position, activePreset.shadowMapSize, activePreset.shadowsEnabled);
cameraRig.snapNextFrame();

const loop = new FixedTimestepLoop(
  {
    onFixedUpdate(fixedDt) {
      if (phase === 'paused' || phase === 'title' || phase === 'garage') return;

      const input = inputController.readInput();
      const sample = track.getSample(vehicle.s);
      const surface = track.evaluateSurface(vehicle.s, vehicle.d);
      const roadQuery = {
        curvature: sample.curvature,
        slope: sample.slope,
        halfWidth: sample.halfWidth,
        shoulderWidth: sample.shoulderWidth,
        surface,
        expansionJoint: sample.isExpansionJoint,
      };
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
        stepVehiclePhysics(vehicle, activeSpec, input, roadQuery, settings.assists, fixedDt, 0, track.totalLength, false);
        aiRivals.update(fixedDt, vehicle, activeSpec, track, trafficPool.getActiveSlots(), false);
        if (countdownTimer <= 0) {
          phase = 'racing';
          countdown.show('GO!', true);
          audioRig.triggerCountdownTone(true);
          pulseHaptic('MEDIUM', 120);
          window.setTimeout(() => {
            if (phase === 'racing') countdown.root.classList.add('hidden');
          }, 680);
        }
        return;
      }

      if (phase === 'racing') {
        if (onFoot) {
          const exIn = inputController.readExplorerInput();
          const orbitTurn = (inputController.isKeyHeld('KeyE') ? 1 : 0) - (inputController.isKeyHeld('KeyQ') ? 1 : 0);
          explorer.update(fixedDt, exIn.forward, exIn.side, exIn.sprint, orbitTurn, track, elapsedSec);
          const sm = track.getSample(explorer.state.s);
          if (sm.zone.id !== lastAnnouncedZoneId) {
            lastAnnouncedZoneId = sm.zone.id;
            hud.showZoneBanner(sm.zone, allZones.length);
          }
          return;
        }
        raceTimeSec += fixedDt;

        // Traffic & AI rivals
        const trafficEvents = meta.hasTraffic
          ? trafficPool.update(fixedDt, vehicle, activeSpec, track, meta.isEndless)
          : { nearMissCount: 0, nearMissCombo: 0, hitImpulse: 0, passByIntensity: 0, triggerHorn: false, inSlipstream: false };

        const aiResult = meta.hasAiRivals
          ? aiRivals.update(fixedDt, vehicle, activeSpec, track, trafficPool.getActiveSlots(), true)
          : { position: 1, totalRacers: 1, inSlipstream: false, hitImpulse: 0, passByIntensity: 0, rearRadarDots: [] };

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

        // Endless mode wraps seamlessly around the 11.5 km Odisha corridor
        if (meta.isEndless && vehicle.s >= track.totalLength - 45) {
          vehicle.s = 22;
          trafficPool.reset(22, track, meta.trafficDensityScale);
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
        const coastInput = {
          steer: 0,
          throttle: 0,
          brake: 0.45,
          drift: false,
          nitro: false,
          lookBack: false,
          shiftUp: false,
          shiftDown: false,
        };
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
      }
    },

    onRender(frameDt) {
      elapsedSec += frameDt;

      if (sceneMode === 'garage') {
        garageStage.update(frameDt);
        audioRig.update(vehicle, activeSpec, 0, settings.cameraMode, allZones[0].id, settings.audio, false, frameDt);
        renderer.render(garageStage.scene, garageStage.camera);
        return;
      }

      const input = inputController.readInput();
      syncCarTransform();

      // Time Trial Ghost replay interpolation
      if (activeMode === 'timeTrial' && phase === 'racing' && activeReplayGhost) {
        const pose = sampleGhostReplay(activeReplayGhost, raceTimeSec);
        ghostMesh.visible = pose.active;
        if (pose.active) {
          const gs = track.getSample(pose.s);
          ghostMesh.position.copy(gs.position).addScaledVector(gs.right, pose.d).addScaledVector(gs.up, 0.02);
          const fwd = gs.tangent.clone().multiplyScalar(Math.cos(pose.yawRel)).addScaledVector(gs.right, Math.sin(pose.yawRel)).normalize();
          const rt = gs.right.clone().multiplyScalar(Math.cos(pose.yawRel)).addScaledVector(gs.tangent, -Math.sin(pose.yawRel)).normalize();
          carBasis.makeBasis(rt, gs.up, fwd.negate());
          ghostMesh.quaternion.setFromRotationMatrix(carBasis);
        }
      } else {
        ghostMesh.visible = false;
      }

      const activeZone = track.findZoneAt(onFoot ? explorer.state.s : vehicle.s);
      sky.lerpPalette(activeZone.palette, frameDt);
      roadWorld.update(onFoot ? explorer.state.s : vehicle.s);
      landmarks.update(onFoot ? explorer.state.s : vehicle.s, frameDt, elapsedSec);

      const nowMs = performance.now();
      const isCockpit = !onFoot && phase !== 'title' && settings.cameraMode === 'cockpit';
      carRig.updateVisuals(vehicle, isCockpit, nowMs);

      particleEmitAccum += frameDt;
      const shouldEmitSmoke =
        vehicle.isDrifting ||
        vehicle.surface === 'shoulder' ||
        (vehicle.surface === 'wet' && Math.abs(vehicle.vLong) > 18);
      if (phase === 'racing' && shouldEmitSmoke && Math.abs(vehicle.vLong) > 10) {
        const emitRate = vehicle.isDrifting || vehicle.surface === 'shoulder' ? 0.032 : 0.055;
        if (particleEmitAccum >= emitRate) {
          particleEmitAccum = 0;
          const pColor =
            vehicle.surface === 'shoulder' ? 0xb59672 : vehicle.surface === 'wet' ? 0xcadcf0 : 0xe4e8f0;
          for (const side of [-0.92, 0.92]) {
            particlePos.set(side, 0.16, 1.54).applyQuaternion(carRig.root.quaternion).add(carRig.root.position);
            particleVel.set((Math.random() - 0.5) * 1.2, 0.75 + Math.random() * 0.85, 0.8 + Math.random() * 1.2);
            particleVel.applyQuaternion(carRig.root.quaternion);
            particles.emit(particlePos, particleVel, pColor, vehicle.isDrifting ? 1.45 : 1.0, 0.68);
          }
        }
      }
      particles.update(frameDt);

      sky.updateSunFollow(
        onFoot ? explorer.root.position : carRig.root.position,
        activePreset.shadowMapSize,
        activePreset.shadowsEnabled
      );
      if (onFoot) {
        const es = track.getSample(explorer.state.s);
        const eq = new THREE.Quaternion().setFromRotationMatrix(
          new THREE.Matrix4().makeBasis(es.right, es.up, es.tangent.clone().negate())
        );
        cameraRig.updateExplorer(
          explorer.root,
          explorer.state.camYawOffset,
          eq,
          explorer.root.position.y,
          frameDt,
          explorer.state.camPitchOffset
        );
      } else {
        cameraRig.update({
          mode: phase === 'finished' ? 'cinematic' : settings.cameraMode,
          carRoot: carRig.root,
          driverEyeLocal: carRig.cockpit.driverEyeLocal,
          carOverrides: activeSpec.cameraOverrides,
          state: vehicle,
          lookBack: input.lookBack && phase === 'racing',
          isTitleOrCountdown: phase === 'title',
          elapsedSec,
          dt: frameDt,
          getRoadFloorY: (s) => track.getRoadFloorY(s),
        });
      }

      const audioActive = !onFoot && (phase === 'countdown' || phase === 'racing');
      audioRig.update(
        vehicle,
        activeSpec,
        settings.assists.autoAccelerate && phase === 'racing' ? 1 : input.throttle,
        settings.cameraMode,
        activeZone.id,
        settings.audio,
        audioActive,
        frameDt
      );

      if (phase === 'countdown' || phase === 'racing') {
        const currentBoundary = track.getBoundaryById(activeRunZoneId);
        const ttGold =
          activeMode === 'timeTrial'
            ? getTimeTrialMedals(currentBoundary.zone.id, currentBoundary.endS - currentBoundary.startS).goldSec
            : null;
        const canEnter = onFoot && Math.hypot(explorer.state.s - vehicle.s, explorer.state.d - vehicle.d) <= 5.2;
        if (onFoot) {
          inputController.setExplorerMode(true, canEnter);
        }
        const activeHint = performance.now() < exploreHintUntil ? exploreHint : null;
        hud.update(vehicle, activeSpec, settings.assists.transmission, track, {
          mode: activeMode,
          position: currentPosition,
          totalRacers,
          raceTimeSec,
          modeTimerSec: driftTimerSec,
          endlessScore,
          nearMissCombo: trafficPool.getComboCount(),
          lookBack: input.lookBack,
          tiltNotice,
          radarDots: latestRadarDots,
          rivalPositions: aiRivals.getRivalPositions(),
          timeTrialGoldSec: ttGold,
          hasGhostReplay: Boolean(activeReplayGhost && activeReplayGhost.length > 0),
          onFoot,
          canEnterCar: canEnter,
          exploreHint: activeHint,
          runStartS,
          runFinishS,
        });
      }

      renderer.render(scene, cameraRig.camera);
    },

    onFpsSample(fps) {
      currentFps = fps;
      hud.setShowFps(settings.showFps, fps);
    },
  },
  120,
  0.05
);

const handleResize = (): void => {
  const width = window.innerWidth;
  const height = Math.max(1, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, activePreset.dprCap));
  renderer.setSize(width, height, false);
  cameraRig.resize(width, height);
  garageStage.resize(width, height);
};

const handleVisibilityChange = (): void => {
  if (document.hidden) {
    loop.stop();
    audioRig.suspend();
    inputController.resetInputs();
    activeLookPointerId = null;
    if (phase === 'racing') {
      phase = 'paused';
      inputController.setTouchVisible(false);
      openPauseModal();
    }
  } else {
    loop.start();
    audioRig.resume();
  }
};

const unlockAudioGlobal = (): void => {
  audioRig.unlock(settings.audio, settings.activeCarId);
};
window.addEventListener('pointerdown', unlockAudioGlobal, { passive: true });
window.addEventListener('touchend', unlockAudioGlobal, { passive: true });

window.addEventListener('resize', handleResize);
document.addEventListener('visibilitychange', handleVisibilityChange);
loop.start();

// Read-only diagnostics handle exposing Gate 4 AI/traffic/ghost/audio telemetry and draw calls.
(window as unknown as { __KALINGA_DEBUG__?: () => Record<string, number | string> }).__KALINGA_DEBUG__ = () => {
  const camInfo = cameraRig.getDebugInfo(activeSpec.cameraOverrides);
  const activeZone = track.findZoneAt(vehicle.s);
  const custom = getCarCustomization(settings, activeBaseSpec);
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
    near: cameraRig.camera.near,
    far: cameraRig.camera.far,
    quality: settings.quality,
    presetBudget: activePreset.drawCallBudget,
    anisotropyCap: clamp(safeAnisotropy, 1, 4),
  };
};
