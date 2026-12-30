import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kalinga-phase1-'));

function compilePhase1Modules() {
  const tscBin = path.join(rootDir, 'node_modules', 'typescript', 'bin', 'tsc');
  const sources = [
    'src/core/gameLoop.ts',
    'src/core/perfTelemetry.ts',
    'src/core/physics.ts',
    'src/core/types.ts',
    'src/core/vehiclePose.ts',
    'src/ui/controls.ts',
    'src/utils/math.ts',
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
    throw new Error(`Phase 1 test compilation failed:\n${result.stdout}\n${result.stderr}`);
  }
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'commonjs' }));
}

compilePhase1Modules();
const requireCompiled = createRequire(import.meta.url);
const load = (relativePath) => requireCompiled(path.join(outDir, relativePath));

const { FixedTimestepLoop } = load('core/gameLoop.js');
const { PerformanceTelemetry } = load('core/perfTelemetry.js');
const { createInitialVehicleState } = load('core/physics.js');
const { copyVehicleState, interpolateVehicleState } = load('core/vehiclePose.js');
const { InputController } = load('ui/controls.js');

after(() => {
  fs.rmSync(outDir, { recursive: true, force: true });
});

function installFakeRafClock() {
  const originalPerformance = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  const originalRaf = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame');
  const originalCancelRaf = Object.getOwnPropertyDescriptor(globalThis, 'cancelAnimationFrame');

  let nowMs = 0;
  let nextId = 1;
  const pending = new Map();

  Object.defineProperty(globalThis, 'performance', {
    value: { now: () => nowMs },
    configurable: true,
  });
  Object.defineProperty(globalThis, 'requestAnimationFrame', {
    value: (callback) => {
      const id = nextId++;
      pending.set(id, callback);
      return id;
    },
    configurable: true,
  });
  Object.defineProperty(globalThis, 'cancelAnimationFrame', {
    value: (id) => {
      pending.delete(id);
    },
    configurable: true,
  });

  return {
    advanceTo(targetMs) {
      nowMs = targetMs;
      const callbacks = [...pending.values()];
      pending.clear();
      for (const callback of callbacks) callback(nowMs);
    },
    advanceBy(deltaMs) {
      this.advanceTo(nowMs + deltaMs);
    },
    pendingCount() {
      return pending.size;
    },
    restore() {
      if (originalPerformance) Object.defineProperty(globalThis, 'performance', originalPerformance);
      else delete globalThis.performance;
      if (originalRaf) Object.defineProperty(globalThis, 'requestAnimationFrame', originalRaf);
      else delete globalThis.requestAnimationFrame;
      if (originalCancelRaf) Object.defineProperty(globalThis, 'cancelAnimationFrame', originalCancelRaf);
      else delete globalThis.cancelAnimationFrame;
    },
  };
}

const closeTo = (actual, expected, epsilon = 1e-6) => {
  assert.ok(Math.abs(actual - expected) <= epsilon, `expected ${actual} to be within ${epsilon} of ${expected}`);
};

test('FixedTimestepLoop: 60 Hz default emits half-step alpha and smooth frame deltas', () => {
  const clock = installFakeRafClock();
  try {
    const fixedDts = [];
    const renders = [];
    const frameStats = [];
    const loop = new FixedTimestepLoop({
      onFixedUpdate(dt) {
        fixedDts.push(dt);
      },
      onRender(dt, alpha) {
        renders.push({ dt, alpha });
      },
      onFrameStats(stats) {
        frameStats.push(stats);
      },
    });

    loop.start();
    assert.equal(clock.pendingCount(), 1);

    clock.advanceTo(1000 / 120);
    assert.equal(fixedDts.length, 0);
    assert.equal(renders.length, 1);
    closeTo(frameStats[0].rawDt, 1 / 120, 1e-9);
    closeTo(frameStats[0].alpha, 0.5, 1e-6);
    closeTo(renders[0].dt, 1 / 120, 1e-9);

    clock.advanceTo(1000 / 60 + 0.0005);
    assert.equal(fixedDts.length, 1);
    closeTo(fixedDts[0], 1 / 60, 1e-12);
    assert.ok(frameStats[1].alpha > 0 && frameStats[1].alpha < 0.1);
    closeTo(renders[1].alpha, frameStats[1].alpha, 1e-12);
    assert.equal(frameStats[1].fixedSteps, 1);
    assert.equal(frameStats[1].droppedSec, 0);

    loop.stop();
    assert.equal(clock.pendingCount(), 0);
  } finally {
    clock.restore();
  }
});

test('FixedTimestepLoop: caps catch-up at maxSubSteps, drops backlog, and resets after stop/start', () => {
  const clock = installFakeRafClock();
  try {
    const fixedDts = [];
    const renders = [];
    const frameStats = [];
    const loop = new FixedTimestepLoop(
      {
        onFixedUpdate(dt) {
          fixedDts.push(dt);
        },
        onRender(dt, alpha) {
          renders.push({ dt, alpha });
        },
        onFrameStats(stats) {
          frameStats.push(stats);
        },
      },
      { fixedHz: 60, maxFrameDt: 0.1, maxSubSteps: 3 }
    );

    loop.start();
    clock.advanceBy(100);
    assert.equal(fixedDts.length, 3);
    assert.deepEqual(fixedDts, [1 / 60, 1 / 60, 1 / 60]);
    closeTo(renders.at(-1).dt, 0.1, 1e-9);
    closeTo(frameStats.at(-1).rawDt, 0.1, 1e-9);
    closeTo(frameStats.at(-1).droppedSec, 0.05, 1e-4);
    assert.equal(frameStats.at(-1).alpha, 0);

    clock.advanceBy(250);
    assert.equal(fixedDts.length, 6);
    closeTo(frameStats.at(-1).rawDt, 0.25, 1e-9);
    closeTo(frameStats.at(-1).frameDt, 0.1, 1e-9);
    assert.equal(frameStats.at(-1).fixedSteps, 3);
    closeTo(frameStats.at(-1).droppedSec, 0.05, 1e-4);

    // No spiral: a normal frame after a massive stall only performs one tick.
    clock.advanceBy(1000 / 60);
    const afterStall = frameStats.at(-1);
    assert.equal(afterStall.fixedSteps, 1);
    assert.equal(afterStall.droppedSec, 0);
    assert.equal(fixedDts.length, 7);

    loop.stop();
    assert.equal(clock.pendingCount(), 0);
    const countWhileStopped = fixedDts.length;
    clock.advanceBy(5000);
    assert.equal(fixedDts.length, countWhileStopped);

    // Restarting must not consume the hidden gap as simulation time.
    loop.start();
    clock.advanceBy(1000 / 120);
    const afterRestart = frameStats.at(-1);
    assert.equal(afterRestart.fixedSteps, 0);
    closeTo(afterRestart.frameDt, 1 / 120, 1e-9);
    assert.equal(fixedDts.length, countWhileStopped);
    loop.stop();
  } finally {
    clock.restore();
  }
});

test('FixedTimestepLoop: 120 Hz render cadence still produces ~60 fixed ticks per second', () => {
  const clock = installFakeRafClock();
  try {
    let fixedTicks = 0;
    let renderFrames = 0;
    const loop = new FixedTimestepLoop(
      {
        onFixedUpdate() {
          fixedTicks += 1;
        },
        onRender() {
          renderFrames += 1;
        },
      },
      { fixedHz: 60, maxFrameDt: 0.1, maxSubSteps: 3 }
    );
    loop.start();
    for (let frame = 1; frame <= 120; frame += 1) {
      clock.advanceTo(frame * (1000 / 120));
    }
    assert.equal(renderFrames, 120);
    assert.ok(fixedTicks >= 59 && fixedTicks <= 61, `expected ~60 fixed ticks, got ${fixedTicks}`);
    loop.stop();
  } finally {
    clock.restore();
  }
});

test('FixedTimestepLoop: FPS samples are reported from raw frame time', () => {
  const clock = installFakeRafClock();
  try {
    const samples = [];
    const loop = new FixedTimestepLoop({
      onFixedUpdate() {},
      onRender() {},
      onFpsSample(fps) {
        samples.push(fps);
      },
    });
    loop.start();
    for (let frame = 1; frame <= 45; frame += 1) {
      clock.advanceBy(1000 / 60);
    }
    assert.ok(samples.length >= 1);
    for (const fps of samples) {
      assert.ok(fps >= 58 && fps <= 62, `expected ~60 FPS sample, got ${fps}`);
    }
    loop.stop();
  } finally {
    clock.restore();
  }
});

function telemetryFrame(rawMs, fixedSteps = 1, droppedSec = 0) {
  return {
    rawDt: rawMs / 1000,
    frameDt: rawMs / 1000,
    alpha: 0,
    fixedSteps,
    droppedSec,
  };
}

test('PerformanceTelemetry: frame percentiles, long-frame counters, and per-system timings', () => {
  const telemetry = new PerformanceTelemetry(60);
  const samplesMs = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 34, 51, 101];
  for (const ms of samplesMs) telemetry.recordFrame(telemetryFrame(ms));

  telemetry.addSystem('physics', 2);
  telemetry.addSystem('physics', 4);
  telemetry.addSystem('physics', 9);
  telemetry.addSystem('physics', -5);
  telemetry.addSystem('physics', Number.NaN);
  telemetry.addSystem('hud', 1.5);

  const snapshot = telemetry.snapshot();
  assert.equal(snapshot.frames.recordedFrames, 15);
  assert.equal(snapshot.frames.sampleCapacity, 60);
  closeTo(snapshot.frames.avgFrameMs, 64.4, 0.001);
  assert.equal(snapshot.frames.p50Ms, 60);
  assert.equal(snapshot.frames.p95Ms, 120);
  assert.equal(snapshot.frames.p99Ms, 120);
  assert.equal(snapshot.frames.maxFrameMs, 120);
  closeTo(snapshot.frames.avgFps, 15.5, 0.1);
  closeTo(snapshot.frames.minFps, 8.3, 0.1);
  assert.equal(snapshot.frames.longFrames33, 12);
  assert.equal(snapshot.frames.longFrames50, 9);
  assert.equal(snapshot.frames.longFrames100, 3);

  assert.equal(snapshot.loop.fixedTicks, 15);
  assert.equal(snapshot.loop.fixedStepsPerFrameAvg, 1);
  assert.equal(snapshot.loop.maxFixedStepsPerFrame, 1);
  assert.equal(snapshot.loop.catchUpFrames, 0);

  assert.deepEqual(snapshot.systems.physics, {
    calls: 3,
    totalMs: 15,
    avgMsPerCall: 5,
    perFrameMs: 1,
    maxMs: 9,
  });
  assert.deepEqual(snapshot.systems.hud, {
    calls: 1,
    totalMs: 1.5,
    avgMsPerCall: 1.5,
    perFrameMs: 0.1,
    maxMs: 1.5,
  });

  telemetry.reset();
  const empty = telemetry.snapshot();
  assert.equal(empty.frames.recordedFrames, 0);
  assert.equal(empty.frames.avgFps, 0);
  assert.equal(empty.loop.fixedTicks, 0);
  assert.deepEqual(empty.systems, {});
});

test('PerformanceTelemetry: stalled >1s frames are captured and backlog/drop stats aggregate', () => {
  const telemetry = new PerformanceTelemetry(60);
  telemetry.recordFrame(telemetryFrame(2500, 3, 0.2));
  telemetry.recordFrame(telemetryFrame(20, 0, 0));
  telemetry.recordFrame(telemetryFrame(50, 2, 0.01));

  const snapshot = telemetry.snapshot();
  assert.equal(snapshot.frames.recordedFrames, 3);
  assert.equal(snapshot.frames.maxFrameMs, 2500);
  assert.equal(snapshot.frames.longFrames33, 2);
  assert.equal(snapshot.frames.longFrames50, 1);
  assert.equal(snapshot.frames.longFrames100, 1);
  closeTo(snapshot.frames.avgFrameMs, 856.667, 0.001);
  assert.equal(snapshot.frames.p50Ms, 50);
  assert.equal(snapshot.frames.p95Ms, 2500);

  assert.equal(snapshot.loop.fixedTicks, 5);
  assert.equal(snapshot.loop.fixedStepsPerFrameAvg, 1.67);
  assert.equal(snapshot.loop.maxFixedStepsPerFrame, 3);
  assert.equal(snapshot.loop.catchUpFrames, 2);
  closeTo(snapshot.loop.droppedBacklogSec, 0.21, 1e-9);
  closeTo(snapshot.loop.maxDroppedSec, 0.2, 1e-9);
});

function makeVehicleState() {
  return createInitialVehicleState({ idleRpm: 900 }, 0, 0);
}

test('vehiclePose: interpolates continuous fields, keeps discrete fields from current, never mutates authoritative states', () => {
  const prev = makeVehicleState();
  const curr = makeVehicleState();
  const dst = makeVehicleState();

  Object.assign(prev, {
    s: 100,
    d: -1,
    yawRel: 0.1,
    vLong: 20,
    vLat: 1,
    angularVel: 0.2,
    steerAngle: 0.1,
    aLong: 2,
    aLat: 3,
    pitchRad: 0.01,
    pitchVel: 0.02,
    rollRad: -0.01,
    rollVel: -0.02,
    rpm: 3000,
    shiftCutTimer: 0.1,
    nitro: 0.4,
    driftAngleRad: 0.1,
    driftScoreCurrent: 10,
    slipFront: 0.1,
    slipRear: 0.2,
    wheelSpinRad: 1,
    wingDeploy: 0.2,
    brakeGlow: 0.3,
    wallHitImpulse: 0.1,
    kerbRumble: 0.2,
    expansionJointBump: 0.3,
    gear: 2,
    shiftDirection: 0,
    nitroActive: false,
    isDrifting: false,
    surface: 'asphalt',
    topSpeedKmh: 100,
    nearMissCount: 1,
  });
  Object.assign(curr, {
    s: 120,
    d: -0.5,
    yawRel: 0.2,
    vLong: 40,
    vLat: 3,
    angularVel: 0.4,
    steerAngle: 0.3,
    aLong: 4,
    aLat: 5,
    pitchRad: 0.03,
    pitchVel: 0.04,
    rollRad: -0.03,
    rollVel: -0.04,
    rpm: 5000,
    shiftCutTimer: 0.2,
    nitro: 0.8,
    driftAngleRad: 0.3,
    driftScoreCurrent: 30,
    slipFront: 0.3,
    slipRear: 0.4,
    wheelSpinRad: 5,
    wingDeploy: 0.6,
    brakeGlow: 0.7,
    wallHitImpulse: 0.5,
    kerbRumble: 0.6,
    expansionJointBump: 0.7,
    gear: 4,
    shiftDirection: 1,
    nitroActive: true,
    isDrifting: true,
    surface: 'wet',
    topSpeedKmh: 140,
    nearMissCount: 3,
  });

  const prevSnapshot = structuredClone(prev);
  const currSnapshot = structuredClone(curr);

  interpolateVehicleState(dst, prev, curr, 0.25);

  closeTo(dst.s, 105, 1e-9);
  closeTo(dst.d, -0.875, 1e-9);
  closeTo(dst.yawRel, 0.125, 1e-9);
  closeTo(dst.vLong, 25, 1e-9);
  closeTo(dst.vLat, 1.5, 1e-9);
  closeTo(dst.angularVel, 0.25, 1e-9);
  closeTo(dst.steerAngle, 0.15, 1e-9);
  closeTo(dst.rpm, 3500, 1e-9);
  closeTo(dst.wheelSpinRad, 2, 1e-9);
  closeTo(dst.wingDeploy, 0.3, 1e-9);

  // Discrete / event-state fields come from the current authoritative state.
  assert.equal(dst.gear, 4);
  assert.equal(dst.shiftDirection, 1);
  assert.equal(dst.isDrifting, true);
  assert.equal(dst.nitroActive, true);
  assert.equal(dst.surface, 'wet');
  assert.equal(dst.topSpeedKmh, 140);
  assert.equal(dst.nearMissCount, 3);

  // Alpha clamping and authoritative state isolation.
  interpolateVehicleState(dst, prev, curr, -1);
  closeTo(dst.s, 100, 1e-9);
  interpolateVehicleState(dst, prev, curr, 2);
  closeTo(dst.s, 120, 1e-9);
  assert.deepEqual(prev, prevSnapshot);
  assert.deepEqual(curr, currSnapshot);
});

test('vehiclePose: teleports snap to current state and copyVehicleState performs a full copy', () => {
  const prev = makeVehicleState();
  const curr = makeVehicleState();
  const dst = makeVehicleState();

  prev.s = 10;
  prev.d = 0;
  prev.vLong = 5;
  curr.s = 40; // > 25 m jump
  curr.d = 0;
  curr.vLong = 30;
  interpolateVehicleState(dst, prev, curr, 0.5);
  assert.equal(dst.s, 40);
  assert.equal(dst.vLong, 30);

  prev.s = 10;
  prev.d = -1;
  curr.s = 10.1;
  curr.d = 8; // > 8 m lateral jump
  interpolateVehicleState(dst, prev, curr, 0.5);
  assert.equal(dst.d, 8);

  const copy = makeVehicleState();
  copyVehicleState(copy, curr);
  assert.notEqual(copy, curr);
  assert.deepEqual(copy, curr);
  copy.s = 999;
  assert.equal(curr.s, 10.1);
});

function installFakeWindow() {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const listeners = new Map();
  const fakeWindow = {
    innerWidth: 1280,
    innerHeight: 720,
    matchMedia: () => ({ matches: false }),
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
    dispatch(type, event) {
      for (const callback of [...(listeners.get(type) ?? [])]) callback(event);
    },
    listenerCount(type) {
      return listeners.get(type)?.size ?? 0;
    },
    restore() {
      if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
      else delete globalThis.window;
    },
  };
}

const keyEvent = (code) => ({
  code,
  repeat: false,
  preventDefault() {},
});

test('InputController: peekInput is non-consuming and readInput consumes shift edges exactly once', () => {
  const fakeWindow = installFakeWindow();
  try {
    let gestureCount = 0;
    const noop = () => {};
    const controller = new InputController({
      onCycleCamera: noop,
      onTogglePause: noop,
      onQuickRestart: noop,
      onToggleExplore: noop,
      onAnyGesture() {
        gestureCount += 1;
      },
    });

    fakeWindow.dispatch('keydown', keyEvent('KeyE'));
    assert.equal(gestureCount, 1);
    assert.equal(controller.peekInput().shiftUp, true);
    assert.equal(controller.peekInput().shiftUp, true);

    fakeWindow.dispatch('keydown', keyEvent('KeyW'));
    assert.equal(controller.peekInput().throttle, 1);

    const firstFixedInput = controller.readInput();
    assert.equal(firstFixedInput.shiftUp, true);
    assert.equal(firstFixedInput.throttle, 1);
    const secondFixedInput = controller.readInput();
    assert.equal(secondFixedInput.shiftUp, false);
    assert.equal(secondFixedInput.throttle, 1);
    assert.equal(controller.peekInput().shiftUp, false);

    fakeWindow.dispatch('keydown', keyEvent('KeyQ'));
    assert.equal(controller.readInput().shiftDown, true);
    assert.equal(controller.readInput().shiftDown, false);

    // Both edges can queue before the next fixed tick, then resetInputs clears them.
    fakeWindow.dispatch('keydown', keyEvent('KeyE'));
    fakeWindow.dispatch('keydown', keyEvent('KeyQ'));
    assert.equal(controller.peekInput().shiftUp, true);
    assert.equal(controller.peekInput().shiftDown, true);
    controller.resetInputs();
    const afterReset = controller.readInput();
    assert.equal(afterReset.shiftUp, false);
    assert.equal(afterReset.shiftDown, false);
    assert.equal(afterReset.throttle, 0);

    // Key-up releases continuous input but does not append duplicate shift events.
    fakeWindow.dispatch('keydown', keyEvent('KeyE'));
    fakeWindow.dispatch('keyup', keyEvent('KeyE'));
    assert.equal(controller.peekInput().shiftUp, true);
    assert.equal(controller.readInput().shiftUp, true);
    assert.equal(controller.readInput().shiftUp, false);

    // Window blur clears queued shifts and held continuous keys.
    fakeWindow.dispatch('keydown', keyEvent('KeyE'));
    fakeWindow.dispatch('keydown', keyEvent('KeyW'));
    fakeWindow.dispatch('blur', {});
    const afterBlur = controller.readInput();
    assert.equal(afterBlur.shiftUp, false);
    assert.equal(afterBlur.throttle, 0);

    assert.equal(fakeWindow.listenerCount('keydown'), 1);
    controller.dispose();
    assert.equal(fakeWindow.listenerCount('keydown'), 0);
  } finally {
    fakeWindow.restore();
  }
});
