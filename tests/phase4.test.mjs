import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Keep compiled CJS inside the project so external deps (@capacitor/*, three) resolve normally.
const outDir = fs.mkdtempSync(path.join(rootDir, '.phase4-test-'));

function compilePhase4Modules() {
  const tscBin = path.join(rootDir, 'node_modules', 'typescript', 'bin', 'tsc');
  const sources = [
    'src/core/collision.ts',
    'src/core/physics.ts',
    'src/core/types.ts',
    'src/modes/endless.ts',
    'src/modes/ghost.ts',
    'src/ui/controls.ts',
    'src/ui/splashScreen.ts',
    'src/utils/haptics.ts',
    'src/utils/math.ts',
    'src/world/splineTrack.ts',
    'src/zones/types.ts',
  ];
  const result = spawnSync(
    process.execPath,
    [
      tscBin,
      '--ignoreConfig',
      ...sources,
      '--outDir',
      outDir,
      '--rootDir',
      path.join(rootDir, 'src'),
      '--module',
      'commonjs',
      '--moduleResolution',
      'bundler',
      '--target',
      'ES2022',
      '--skipLibCheck',
      '--strict',
      '--esModuleInterop',
    ],
    { cwd: rootDir, encoding: 'utf8' }
  );
  if (result.status !== 0) {
    throw new Error(`Phase 4 test compilation failed:\n${result.stdout}\n${result.stderr}`);
  }
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'commonjs' }));
}

compilePhase4Modules();
const requireCompiled = createRequire(import.meta.url);
const load = (relativePath) => requireCompiled(path.join(outDir, relativePath));

const {
  DIGITAL_STEER_ATTACK_RATE,
  DIGITAL_STEER_RELEASE_RATE,
  InputController,
  normalizeOrientationAngle,
  resolveTiltAxis,
  stepDigitalSteer,
} = load('ui/controls.js');
const { computeLateralLimit, resolveTrafficPush } = load('core/collision.js');
const { createInitialVehicleState, stepVehiclePhysics } = load('core/physics.js');
const { getEndlessWrapTargetS, resolveEndlessWrap } = load('modes/endless.js');
const { sampleGhostReplay } = load('modes/ghost.js');
const { SPLASH_TIMINGS } = load('ui/splashScreen.js');
const { pulseHaptic, setHapticsEnabled } = load('utils/haptics.js');
const { SplineTrack } = load('world/splineTrack.js');

after(() => {
  fs.rmSync(outDir, { recursive: true, force: true });
});

function installFakeWindow({ angle = 90, width = 1280, height = 720 } = {}) {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const listeners = new Map();
  const orientationListeners = new Set();
  const orientation = {
    angle,
    addEventListener(type, callback) {
      if (type === 'change') orientationListeners.add(callback);
    },
    removeEventListener(type, callback) {
      if (type === 'change') orientationListeners.delete(callback);
    },
  };
  const fakeWindow = {
    innerWidth: width,
    innerHeight: height,
    matchMedia: () => ({ matches: false }),
    screen: { orientation },
    DeviceOrientationEvent: function DeviceOrientationEvent() {},
    addEventListener(type, callback) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(callback);
    },
    removeEventListener(type, callback) {
      listeners.get(type)?.delete(callback);
    },
  };
  Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true });
  return {
    orientation,
    setAngle(next) {
      orientation.angle = next;
    },
    dispatch(type, event = {}) {
      for (const callback of [...(listeners.get(type) ?? [])]) callback(event);
    },
    listenerCount(type) {
      return listeners.get(type)?.size ?? 0;
    },
    screenOrientationListenerCount() {
      return orientationListeners.size;
    },
    restore() {
      if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
      else delete globalThis.window;
    },
  };
}

const keyEvent = (code) => ({ code, repeat: false, preventDefault() {} });

test('Phase 4: tilt orientation angle normalization and axis mapping cover all rotations', () => {
  assert.equal(normalizeOrientationAngle(undefined), 0);
  assert.equal(normalizeOrientationAngle(Number.NaN), 0);
  assert.equal(normalizeOrientationAngle(0), 0);
  assert.equal(normalizeOrientationAngle(90), 90);
  assert.equal(normalizeOrientationAngle(180), 180);
  assert.equal(normalizeOrientationAngle(270), 270);
  assert.equal(normalizeOrientationAngle(-90), 270);
  assert.equal(normalizeOrientationAngle(450), 90);
  assert.equal(normalizeOrientationAngle(359), 0);

  assert.equal(resolveTiltAxis(30, 12, 0), 12);
  assert.equal(resolveTiltAxis(30, 12, 90), 30);
  assert.equal(resolveTiltAxis(30, 12, 180), -12);
  assert.equal(resolveTiltAxis(30, 12, 270), -30);
  assert.equal(resolveTiltAxis(null, 12, 90), null);
  assert.equal(resolveTiltAxis(30, undefined, 0), null);
  assert.equal(resolveTiltAxis(Number.NaN, 8, 180), -8);
});

test('Phase 4: digital steering smooth ramp attacks, releases and reverses with dt clamping', () => {
  const dt = 1 / 60;
  const first = stepDigitalSteer(0, false, true, dt);
  assert.ok(first > 0 && first < 1);
  assert.ok(Math.abs(first - DIGITAL_STEER_ATTACK_RATE * dt) < 1e-9);

  let steer = 0;
  for (let i = 0; i < 20; i += 1) steer = stepDigitalSteer(steer, false, true, dt);
  assert.equal(steer, 1);

  const released = stepDigitalSteer(1, false, false, dt);
  assert.ok(Math.abs(released - (1 - DIGITAL_STEER_RELEASE_RATE * dt)) < 1e-9);

  const reversed = stepDigitalSteer(0.5, true, false, dt);
  assert.ok(reversed < 0.5);
  assert.equal(stepDigitalSteer(0, true, true, dt), 0);
  assert.ok(Math.abs(stepDigitalSteer(0, false, true, 10) - 0.65) < 1e-9);
  assert.ok(Math.abs(stepDigitalSteer(0.4, true, false, 10) - -0.5) < 1e-9);
});

test('Phase 4: InputController ramps keyboard steering, retains non-consuming peek, and resets', () => {
  const fakeWindow = installFakeWindow();
  try {
    const noop = () => {};
    const controller = new InputController({
      onCycleCamera: noop,
      onTogglePause: noop,
      onQuickRestart: noop,
      onToggleExplore: noop,
      onAnyGesture: noop,
    });
    fakeWindow.dispatch('keydown', keyEvent('ArrowRight'));
    assert.equal(controller.peekInput().steer, 0, 'peek must not advance digital ramp');
    const step1 = controller.readInput(1 / 60).steer;
    assert.ok(step1 > 0 && step1 < 1);
    const peeked = controller.peekInput().steer;
    assert.equal(peeked, step1);
    assert.equal(controller.peekInput().steer, step1);

    for (let i = 0; i < 20; i += 1) controller.readInput(1 / 60);
    assert.equal(controller.peekInput().steer, 1);

    fakeWindow.dispatch('keyup', keyEvent('ArrowRight'));
    const afterRelease = controller.readInput(1 / 60).steer;
    assert.ok(afterRelease < 1 && afterRelease > 0);
    for (let i = 0; i < 20; i += 1) controller.readInput(1 / 60);
    assert.equal(controller.peekInput().steer, 0);

    fakeWindow.dispatch('keydown', keyEvent('ArrowLeft'));
    controller.readInput(0.2);
    assert.ok(controller.peekInput().steer < 0);
    fakeWindow.dispatch('blur', {});
    assert.equal(controller.peekInput().steer, 0);
    controller.dispose();
  } finally {
    fakeWindow.restore();
  }
});

test('Phase 4: tilt layout auto-calibrates, maps landscape beta, recalibrates on rotation, and disposes listeners', () => {
  const fakeWindow = installFakeWindow({ angle: 90 });
  try {
    const noop = () => {};
    const statuses = [];
    const controller = new InputController({
      onCycleCamera: noop,
      onTogglePause: noop,
      onQuickRestart: noop,
      onToggleExplore: noop,
      onAnyGesture: noop,
      onTiltStatus(message) {
        statuses.push(message);
      },
    });
    controller.setLayout('tilt', 1.0);
    assert.equal(statuses[0], null);
    assert.equal(fakeWindow.screenOrientationListenerCount(), 1);

    fakeWindow.dispatch('deviceorientation', { beta: 5, gamma: 70 });
    assert.equal(controller.readInput(1 / 60).steer, 0, 'first reading must calibrate neutral');

    fakeWindow.dispatch('deviceorientation', { beta: 17, gamma: 70 });
    assert.ok(Math.abs(controller.readInput(1 / 60).steer - 0.5) < 1e-9);

    // Rotate to portrait: calibration clears and gamma becomes the steering axis.
    fakeWindow.setAngle(0);
    fakeWindow.dispatch('orientationchange', {});
    fakeWindow.dispatch('deviceorientation', { beta: 40, gamma: 7 });
    assert.equal(controller.readInput(1 / 60).steer, 0, 'orientation change must recalibrate');

    fakeWindow.dispatch('deviceorientation', { beta: 40, gamma: 19 });
    assert.ok(Math.abs(controller.readInput(1 / 60).steer - 0.5) < 1e-9);

    // Manual zero button semantics via calibrateTilt().
    controller.calibrateTilt();
    assert.equal(controller.readInput(1 / 60).steer, 0);

    controller.dispose();
    assert.equal(fakeWindow.screenOrientationListenerCount(), 0);
    assert.equal(fakeWindow.listenerCount('deviceorientation'), 0);
    assert.equal(fakeWindow.listenerCount('orientationchange'), 0);
  } finally {
    fakeWindow.restore();
  }
});

test('Phase 4: wheel pointer safety code registers lostpointercapture releases', () => {
  const source = fs.readFileSync(path.join(rootDir, 'src/ui/controls.ts'), 'utf8');
  const wheelBlock = source.slice(source.indexOf("wheelPad.addEventListener('pointerdown'"), source.indexOf('leftZone.appendChild(wheelPad)'));
  assert.match(wheelBlock, /lostpointercapture/);
  assert.match(wheelBlock, /pointercancel/);
  assert.match(source, /addEventListener\?\.\('change'/);
  assert.match(source, /@capacitor\/motion/);
});

test('Phase 5: lateral envelope and traffic push resolution stay inside barriers', () => {
  const limit = computeLateralLimit(7.5, 1.6, 1.96);
  assert.ok(Math.abs(limit - (7.5 + 1.6 - 1.96 * 0.55 - 0.14)) < 1e-9);
  assert.equal(computeLateralLimit(0, 0, 10), 0.35);

  const normal = resolveTrafficPush(1.0, 1, 1.4, limit);
  assert.equal(normal.wallBlocked, false);
  assert.ok(Math.abs(normal.d - 2.4) < 1e-9);

  const clamped = resolveTrafficPush(limit - 0.1, 1, 2.0, limit);
  assert.equal(clamped.wallBlocked, true);
  assert.equal(clamped.d, limit);
  assert.ok(Math.abs(clamped.d) <= limit);

  const leftClamped = resolveTrafficPush(-limit + 0.1, -1, 2.0, limit);
  assert.equal(leftClamped.wallBlocked, true);
  assert.equal(leftClamped.d, -limit);

  const zero = resolveTrafficPush(0.5, -1, 0, limit);
  assert.equal(zero.wallBlocked, false);
  assert.equal(zero.d, 0.5);
});

function makeSpec(overrides = {}) {
  return {
    id: 'test-car',
    name: 'Test Car',
    tagline: '',
    bodyStyle: 'konarkWedge',
    soundProfile: 'v12',
    engineLayout: '6.5L V12',
    cylinders: 12,
    isElectric: false,
    turbocharged: false,
    hasActiveWing: true,
    hasRoof: true,
    hasExhaust: true,
    defaultUnlocked: true,
    unlockPrice: 0,
    massKg: 1460,
    wheelbaseM: 2.74,
    trackWidthM: 1.72,
    cgHeightM: 0.44,
    frontWeightBias: 0.43,
    dragAreaCdA: 0.64,
    downforceClA: 0.92,
    frontPeakForce: 1.18,
    rearPeakForce: 1.21,
    corneringStiffnessB: 9.8,
    driftRearGripScale: 0.68,
    idleRpm: 1150,
    redlineRpm: 9000,
    maxRpm: 9300,
    peakTorqueNm: 760,
    peakTorqueRpmRatio: 0.72,
    gearRatios: [3.2, 2.1, 1.55, 1.18, 0.92, 0.74],
    finalDrive: 3.7,
    wheelRadiusM: 0.35,
    drivetrainEfficiency: 0.9,
    maxSpeedKmh: 335,
    nitroPowerMultiplier: 1.32,
    nitroDrainPerSec: 0.24,
    nitroGainRate: 1.0,
    brakeForceN: 32000,
    maxSteerRad: 0.52,
    lengthM: 4.7,
    widthM: 1.96,
    heightM: 1.14,
    paintHex: 0,
    caliperHex: 0,
    accentHex: 0,
    defaultFinish: 'gloss',
    defaultRimStyle: 'aeroBlade',
    cameraOverrides: {},
    ...overrides,
  };
}

const road = {
  curvature: 0,
  slope: 0,
  halfWidth: 8,
  shoulderWidth: 1.5,
  surface: 'asphalt',
  expansionJoint: false,
};

function makeAssists(overrides = {}) {
  return {
    steeringAssist: false,
    tractionControl: true,
    autoAccelerate: false,
    transmission: 'auto',
    haptics: true,
    ...overrides,
  };
}

function makeInput(overrides = {}) {
  return {
    steer: 0,
    throttle: 0,
    brake: 0,
    drift: false,
    nitro: false,
    lookBack: false,
    shiftUp: false,
    shiftDown: false,
    ...overrides,
  };
}

function runPhysicsStep(spec, setupState, input = makeInput(), assists = makeAssists(), dt = 1 / 60) {
  const state = createInitialVehicleState(spec, 100, 0);
  state.nitro = 0.2;
  setupState?.(state);
  stepVehiclePhysics(state, spec, input, road, assists, dt, 0, 11000, true);
  return state;
}

test('Phase 5: physics nitro recharge, slipstream, drift, and perfect shift scale with nitroGainRate', () => {
  const dt = 1 / 60;
  const low = makeSpec({ nitroGainRate: 1.0 });
  const high = makeSpec({ nitroGainRate: 2.0 });

  const baseLow = runPhysicsStep(low, null).nitro - 0.2;
  const baseHigh = runPhysicsStep(high, null).nitro - 0.2;
  assert.ok(Math.abs(baseLow - 0.012 * dt) < 1e-12);
  assert.ok(Math.abs(baseHigh - baseLow * 2) < 1e-12);

  const slipLow = runPhysicsStep(low, (s) => { s.inSlipstream = true; }).nitro - 0.2;
  const slipHigh = runPhysicsStep(high, (s) => { s.inSlipstream = true; }).nitro - 0.2;
  assert.ok(Math.abs(slipLow - 0.065 * dt) < 1e-12);
  assert.ok(Math.abs(slipHigh - slipLow * 2) < 1e-12);

  const driftInput = makeInput({ throttle: 1, steer: 1, drift: true });
  const setupDrift = (s) => {
    s.vLong = 40;
    s.vLat = 6;
    s.gear = 4;
  };
  const driftLowState = runPhysicsStep(low, setupDrift, driftInput);
  const driftHighState = runPhysicsStep(high, setupDrift, driftInput);
  assert.equal(driftLowState.isDrifting, true);
  const driftLow = driftLowState.nitro - 0.2;
  const driftHigh = driftHighState.nitro - 0.2;
  assert.ok(driftLow > 0.012 * dt, 'drift must add nitro beyond base recharge');
  assert.ok(Math.abs(driftHigh - driftLow * 2) < 1e-10);

  const shiftInput = makeInput({ shiftUp: true, throttle: 0.5 });
  const setupShift = (s) => {
    s.rpm = 8100;
    s.gear = 1;
  };
  const shiftAssists = makeAssists({ transmission: 'manual' });
  const shiftLowState = runPhysicsStep(low, setupShift, shiftInput, shiftAssists);
  const shiftHighState = runPhysicsStep(high, setupShift, shiftInput, shiftAssists);
  assert.equal(shiftLowState.perfectShifts, 1);
  assert.equal(shiftHighState.perfectShifts, 1);
  const shiftLow = shiftLowState.nitro - 0.2;
  const shiftHigh = shiftHighState.nitro - 0.2;
  assert.ok(Math.abs(shiftHigh - shiftLow * 2) < 1e-10);
});

test('Phase 5: endless wrap targets the selected run start instead of a hardcoded distance', () => {
  assert.equal(getEndlessWrapTargetS(1000, 11000, 4000), null);
  assert.equal(getEndlessWrapTargetS(10955, 11000, 4000), 4000);
  assert.equal(getEndlessWrapTargetS(10990, 11000, 4000), 4000);
  assert.equal(getEndlessWrapTargetS(10990, 11000, 12000), 10954);
  assert.equal(getEndlessWrapTargetS(95, 100, 20, 45), 20);

  const wrap = resolveEndlessWrap(10990, 11000, 3600);
  assert.equal(wrap.wrapped, true);
  assert.equal(wrap.s, 3600);
  const noWrap = resolveEndlessWrap(500, 11000, 3600);
  assert.equal(noWrap.wrapped, false);
  assert.equal(noWrap.s, 500);

  const mainSource = fs.readFileSync(path.join(rootDir, 'src/main.ts'), 'utf8');
  assert.match(mainSource, /onStartEndless:\s*\(\)\s*=>\s*startMode\('endless',\s*activeRunZoneId\)/);
  assert.match(mainSource, /getEndlessWrapTargetS\(vehicle\.s,\s*track\.totalLength,\s*runStartS\)/);
  assert.doesNotMatch(mainSource, /vehicle\.s\s*=\s*22\s*;/);
});

test('Phase 5: traffic collision code clamps push and enforces cooldown', () => {
  const source = fs.readFileSync(path.join(rootDir, 'src/traffic/trafficPool.ts'), 'utf8');
  assert.match(source, /resolveTrafficPush\(player\.d,\s*pushSign,\s*overlap,\s*playerMaxLateral\)/);
  assert.match(source, /playerHitCooldownSec/);
  assert.match(source, /wallSqueezed/);
  assert.match(source, /computeLateralLimit/);
  assert.match(source, /nitroGainRate/);
  assert.match(source, /player\.nitro\s*=\s*clamp\(/);
});

test('Phase 6: ghost replay supports reusable out object', () => {
  const samples = [
    [0, 0, 0, 0],
    [1000, 100, 2, 500],
    [2000, 250, -1, -250],
  ];
  const out = { s: -1, d: -1, yawRel: -1, active: false };
  const result = sampleGhostReplay(samples, 0.5, out);
  assert.equal(result, out);
  assert.ok(Math.abs(result.s - 50) < 1e-9);
  assert.ok(Math.abs(result.d - 1) < 1e-9);
  assert.ok(Math.abs(result.yawRel - 0.25) < 1e-9);
  assert.equal(result.active, true);

  sampleGhostReplay(samples, 2.5, out);
  assert.equal(result, out);
  assert.equal(result.active, false);
  assert.equal(result.s, 250);

  const missing = sampleGhostReplay(undefined, 1);
  assert.deepEqual(missing, { s: 0, d: 0, yawRel: 0, active: false });
});

test('Phase 6: SplineTrack reuses out samples and road floor lookup avoids getSample allocations', () => {
  const zone = {
    id: 'berhampur',
    order: 0,
    name: 'Berhampur',
    shortName: 'Berhampur',
    regionLabel: 'Ganjam',
    timeOfDayLabel: 'Dusk',
    lengthM: 4000,
    roadHalfWidthM: 7.5,
    shoulderWidthM: 1.6,
    palette: {},
    gantries: [],
    hasWetPatches: true,
    hasBridgeJoints: true,
    mapCoords: [0, 0],
  };
  const track = new SplineTrack([zone]);
  assert.ok(track.totalLength > 100);

  const s = track.totalLength * 0.4;
  const fresh = track.getSample(s);
  const out = track.getSample(0);
  const positionRef = out.position;
  const tangentRef = out.tangent;
  const returned = track.getSample(s, out);
  assert.equal(returned, out);
  assert.equal(out.position, positionRef);
  assert.equal(out.tangent, tangentRef);
  assert.ok(Math.abs(out.position.x - fresh.position.x) < 1e-12);
  assert.ok(Math.abs(out.position.y - fresh.position.y) < 1e-12);
  assert.ok(Math.abs(out.position.z - fresh.position.z) < 1e-12);
  assert.ok(Math.abs(out.tangent.x - fresh.tangent.x) < 1e-12);
  assert.equal(out.zone, zone);
  assert.equal(out.s, s);

  const originalGetSample = track.getSample.bind(track);
  track.getSample = () => {
    throw new Error('getRoadFloorY must not call getSample');
  };
  const floorY = track.getRoadFloorY(s);
  assert.ok(Math.abs(floorY - fresh.position.y) < 1e-12);
  track.getSample = originalGetSample;

  const surfaceOverride = track.evaluateSurface(s, 9.5, out);
  assert.equal(surfaceOverride, 'shoulder');
  const kerb = track.evaluateSurface(s, 7.2, out);
  assert.equal(kerb, 'kerb');
});

test('Phase 6: non-skippable intro splash timings align with CSS and credits keeps close button', () => {
  const totalIntroMs =
    SPLASH_TIMINGS.logoStageMs + SPLASH_TIMINGS.developerStageMs + SPLASH_TIMINGS.exitFadeMs;
  assert.ok(totalIntroMs <= 6000, `intro splash too long: ${totalIntroMs}ms`);
  assert.ok(totalIntroMs >= 3500, `intro splash too short: ${totalIntroMs}ms`);
  assert.ok(SPLASH_TIMINGS.creditsAutoMs <= 5000);

  const src = fs.readFileSync(path.join(rootDir, 'src/ui/splashScreen.ts'), 'utf8');
  assert.doesNotMatch(src, /TAP TO SKIP|splash-skip-btn/);
  assert.match(src, /const closeButtonMarkup = isCreditsOnly\s*\?\s*'<button[^>]*data-act="close"/);

  const css = fs.readFileSync(path.join(rootDir, 'src/styles/main.css'), 'utf8');
  const logoFillSec = (SPLASH_TIMINGS.logoStageMs - 50) / 1000;
  const devFillSec = (SPLASH_TIMINGS.developerStageMs - 50) / 1000;
  assert.match(css, new RegExp(`splashFill\\s+${logoFillSec}s\\b`));
  assert.match(css, new RegExp(`splashFill\\s+${devFillSec}s\\b`));
  assert.match(css, new RegExp(`transition:\\s*opacity\\s+${SPLASH_TIMINGS.exitFadeMs}ms`));
  assert.doesNotMatch(css, /\.splash-skip-btn/);
  assert.match(css, /\.splash-close-btn\s*\{[^}]*min-height:\s*48px/s);
});

test('Phase 6: haptics prefer Capacitor native plugin and fall back to navigator.vibrate', async () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const impacts = [];
  const vibrations = [];
  const fakeWindow = {
    Capacitor: {
      isNativePlatform: () => false,
      Plugins: {
        Haptics: {
          impact: async (options) => {
            impacts.push(options.style);
          },
        },
      },
    },
  };
  Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true });
  Object.defineProperty(globalThis, 'navigator', {
    value: { vibrate: (duration) => vibrations.push(duration) },
    configurable: true,
  });
  try {
    setHapticsEnabled(true);
    pulseHaptic('LIGHT', 0);
    pulseHaptic('HEAVY', 0);
    await Promise.resolve();
    assert.deepEqual(impacts, ['LIGHT', 'HEAVY']);

    setHapticsEnabled(false);
    pulseHaptic('MEDIUM', 0);
    await Promise.resolve();
    assert.equal(impacts.length, 2);

    setHapticsEnabled(true);
    delete fakeWindow.Capacitor;
    pulseHaptic('HEAVY', 0);
    assert.deepEqual(vibrations, [42]);
    pulseHaptic('MEDIUM', 0);
    assert.deepEqual(vibrations, [42, 20]);
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else delete globalThis.window;
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
    else delete globalThis.navigator;
    setHapticsEnabled(true);
  }
});

test('Phase 6: main loop reuses road/camera/HUD state objects and haptics wiring is native-capable', () => {
  const mainSource = fs.readFileSync(path.join(rootDir, 'src/main.ts'), 'utf8');
  assert.match(mainSource, /const roadQuery:\s*RoadQuery\s*=/);
  assert.match(mainSource, /const hudFrameState:\s*HudFrameState\s*=/);
  assert.match(mainSource, /const cameraUpdateContext:\s*CameraUpdateContext\s*=/);
  assert.match(mainSource, /const coastInput:\s*ControlInput\s*=/);
  assert.match(mainSource, /const roadFloorY\s*=/);
  assert.match(mainSource, /track\.getSample\(vehicle\.s,\s*sampleScratch\)/);
  assert.match(mainSource, /sampleGhostReplay\(activeReplayGhost,\s*renderRaceTimeSec,\s*ghostPose\)/);

  const hapticsSource = fs.readFileSync(path.join(rootDir, 'src/utils/haptics.ts'), 'utf8');
  assert.match(hapticsSource, /from '@capacitor\/haptics'/);
  assert.match(hapticsSource, /from '@capacitor\/core'/);
  assert.match(hapticsSource, /navigator\.vibrate/);
});
