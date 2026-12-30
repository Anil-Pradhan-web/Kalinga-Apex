import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kalinga-phase2-'));

function compilePhase2Modules() {
  const tscBin = path.join(rootDir, 'node_modules', 'typescript', 'bin', 'tsc');
  const sources = [
    'src/core/adaptiveQuality.ts',
    'src/core/qualityPresets.ts',
    'src/core/storage.ts',
    'src/core/types.ts',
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
    throw new Error(`Phase 2 test compilation failed:\n${result.stdout}\n${result.stderr}`);
  }
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'commonjs' }));
}

compilePhase2Modules();
const requireCompiled = createRequire(import.meta.url);
const load = (relativePath) => requireCompiled(path.join(outDir, relativePath));

const { AdaptiveQualityGovernor } = load('core/adaptiveQuality.js');
const {
  QUALITY_PRESETS,
  recommendQualityPresetId,
  resolveSafeAnisotropy,
  stepQualityPreset,
} = load('core/qualityPresets.js');
const { createDefaultCustomization } = load('core/storage.js');

after(() => {
  fs.rmSync(outDir, { recursive: true, force: true });
});

const desktopHints = (overrides = {}) => ({
  deviceMemoryGb: 16,
  hardwareConcurrency: 12,
  maxTouchPoints: 0,
  coarsePointer: false,
  viewportWidth: 1280,
  viewportHeight: 720,
  devicePixelRatio: 1,
  ...overrides,
});

test('quality presets: low tier is mobile safe and budgets stay monotonic', () => {
  const { low, medium, high } = QUALITY_PRESETS;
  assert.equal(low.antialias, false);
  assert.equal(low.shadowsEnabled, false);
  assert.equal(low.dprCap, 1);
  assert.ok(low.drawCallBudget < medium.drawCallBudget);
  assert.ok(medium.drawCallBudget < high.drawCallBudget);
  assert.ok(low.propDensity < medium.propDensity);
  assert.ok(medium.propDensity < high.propDensity);
  assert.ok(low.particleBudget < medium.particleBudget);
  assert.ok(medium.particleBudget < high.particleBudget);
  assert.equal(medium.antialias, false, 'mobile-first medium tier must not pay MSAA cost by default');
  assert.ok(medium.dprCap <= 1.25);
  assert.ok(low.shadowMapSize < medium.shadowMapSize);
  assert.ok(medium.shadowMapSize < high.shadowMapSize);
});

test('quality recommendation: first-run default is always Medium across device profiles', () => {
  assert.equal(recommendQualityPresetId(desktopHints()), 'medium');
  assert.equal(
    recommendQualityPresetId(desktopHints({ deviceMemoryGb: 4, hardwareConcurrency: 4 })),
    'medium'
  );
  assert.equal(recommendQualityPresetId(desktopHints({ deviceMemoryGb: 2 })), 'medium');
  assert.equal(
    recommendQualityPresetId(
      desktopHints({
        coarsePointer: true,
        maxTouchPoints: 5,
        viewportWidth: 844,
        viewportHeight: 390,
        devicePixelRatio: 2,
        hardwareConcurrency: 8,
        deviceMemoryGb: 8,
      })
    ),
    'medium',
    'high-end touch phone also defaults to medium'
  );
  assert.equal(
    recommendQualityPresetId(
      desktopHints({
        coarsePointer: true,
        maxTouchPoints: 5,
        viewportWidth: 844,
        viewportHeight: 390,
        devicePixelRatio: 3,
      })
    ),
    'medium',
    'ultra-high DPR phone still gets default medium; governor can step down to low'
  );
  assert.equal(
    recommendQualityPresetId(
      desktopHints({
        maxTouchPoints: 5,
        coarsePointer: true,
        viewportWidth: 360,
        viewportHeight: 640,
        hardwareConcurrency: 4,
        deviceMemoryGb: 4,
      })
    ),
    'medium'
  );
});

test('quality helpers: step order is clamped and anisotropy respects device/preset caps', () => {
  assert.equal(stepQualityPreset('low', -1), null);
  assert.equal(stepQualityPreset('low', 1), 'medium');
  assert.equal(stepQualityPreset('medium', 1), 'high');
  assert.equal(stepQualityPreset('high', 1), null);
  assert.equal(stepQualityPreset('high', -1), 'medium');

  assert.equal(resolveSafeAnisotropy(16, QUALITY_PRESETS.low), 1);
  assert.equal(resolveSafeAnisotropy(1, QUALITY_PRESETS.high), 1);
  assert.equal(resolveSafeAnisotropy(2, QUALITY_PRESETS.high), 2);
  assert.equal(resolveSafeAnisotropy(16, QUALITY_PRESETS.high), 4);
});

function feedSamples(governor, fps, startMs, count, { stepMs = 500, active = true } = {}) {
  let now = startMs;
  const changes = [];
  for (let i = 0; i < count; i += 1) {
    const next = governor.update(fps, now, active);
    if (next) changes.push({ quality: next, atMs: now });
    now += stepMs;
  }
  return { now, changes };
}

test('adaptive governor: ignores menus, cooldown, and never banks stale gaps', () => {
  const governor = new AdaptiveQualityGovernor('high');
  governor.reset('high', 0); // cooldown until 10_000 ms

  // 19 severe samples inside the cooldown must not step or bank credit.
  const duringCooldown = feedSamples(governor, 20, 500, 19);
  assert.equal(duringCooldown.changes.length, 0);
  assert.equal(governor.isOverridden, false);

  // After cooldown, severe (<30) FPS sustained 1.5 s steps down exactly once.
  const afterCooldown = feedSamples(governor, 20, 10_000, 10);
  assert.deepEqual(afterCooldown.changes, [{ quality: 'medium', atMs: 11_000 }]);
  assert.equal(governor.currentQuality, 'medium');
  assert.equal(governor.targetQuality, 'high');
  assert.equal(governor.isOverridden, true);

  // Inactive gameplay (menu/pause/garage) never changes quality.
  assert.equal(governor.update(20, 60_000, false), null);
  assert.equal(governor.update(20, 60_500, false), null);
  assert.equal(governor.currentQuality, 'medium');

  // Back in active gameplay with fresh cooldown elapsed, sustained severe FPS steps to low.
  const second = feedSamples(governor, 20, 61_000, 3);
  assert.deepEqual(second.changes, [{ quality: 'low', atMs: 62_000 }]);
});

test('adaptive governor: normal threshold needs sustained 3.5 s and resets on a good sample', () => {
  const governor = new AdaptiveQualityGovernor('high');
  governor.reset('high', 0); // cooldown until 10_000 ms
  const warm = feedSamples(governor, 60, 500, 20); // 500..10_000 ms
  assert.equal(warm.changes.length, 0);

  // 40 FPS is below 44 but above severe; 6 samples bank 3.0 s (below 3.5 s hold).
  const pre = feedSamples(governor, 40, 10_500, 6); // 10_500..13_000 ms
  assert.equal(pre.changes.length, 0);
  assert.equal(governor.update(60, 13_500, true), null); // resets low accumulator

  const run = feedSamples(governor, 40, 14_000, 7); // 14_000..17_000 ms reaches 3.5 s
  assert.deepEqual(run.changes, [{ quality: 'medium', atMs: 17_000 }]);
});

test('adaptive governor: upgrade needs long sustained headroom and never exceeds user target', () => {
  const governor = new AdaptiveQualityGovernor('high');
  governor.reset('high', 0);
  const warm = feedSamples(governor, 60, 500, 20); // through 10_000 ms
  assert.equal(warm.changes.length, 0);

  const down1 = feedSamples(governor, 20, 10_500, 3);
  assert.deepEqual(down1.changes, [{ quality: 'medium', atMs: 11_500 }]);

  // Cooldown runs to 21_500 ms; sustained severe FPS then steps to low at 22_500 ms.
  const down2 = feedSamples(governor, 20, 12_000, 22); // 12_000..22_500 ms
  assert.deepEqual(down2.changes, [{ quality: 'low', atMs: 22_500 }]);

  // Headroom above 56 FPS for 9 s upgrades one step at 41_000 ms, then cooldown blocks more.
  const up1 = feedSamples(governor, 60, 23_000, 50); // 23_000..47_500 ms
  assert.deepEqual(up1.changes, [{ quality: 'medium', atMs: 41_000 }]);

  // Second 9 s window after cooldown upgrades back to target high; never beyond.
  const up2 = feedSamples(governor, 60, 48_000, 25); // 48_000..60_000 ms
  assert.deepEqual(up2.changes, [{ quality: 'high', atMs: 59_500 }]);
  assert.equal(governor.isOverridden, false);

  const beyond = feedSamples(governor, 120, 60_500, 60);
  assert.equal(beyond.changes.length, 0);
  const stats = governor.getStats(beyond.now);
  assert.equal(stats.downgrades, 2);
  assert.equal(stats.upgrades, 2);
});

test('adaptive governor: reset clears override and cooldown baseline for explicit user change', () => {
  const governor = new AdaptiveQualityGovernor('high');
  governor.reset('high', 0);
  feedSamples(governor, 60, 500, 20);
  const down = feedSamples(governor, 20, 10_500, 3);
  assert.deepEqual(down.changes, [{ quality: 'medium', atMs: 11_500 }]);

  governor.reset('low', 12_000);
  assert.equal(governor.currentQuality, 'low');
  assert.equal(governor.targetQuality, 'low');
  assert.equal(governor.isOverridden, false);
  // Fresh cooldown: no immediate step even under severe FPS.
  assert.equal(governor.update(20, 12_500, true), null);
  assert.equal(governor.update(20, 13_000, true), null);
  assert.equal(governor.currentQuality, 'low');
});

test('storage defaults remain valid and quality default comes from device recommendation', () => {
  assert.equal(typeof createDefaultCustomization, 'function');
  const storageSource = fs.readFileSync(path.join(rootDir, 'src/core/storage.ts'), 'utf8');
  assert.match(storageSource, /quality:\s*recommendQualityPresetId\(\)/);
  assert.match(
    storageSource,
    /src\.quality && VALID_QUALITIES\.includes\(src\.quality\) \? src\.quality : defaults\.quality/
  );
});

test('HUD refactor invariants: pooled/diffed DOM, throttled updates, no per-frame innerHTML', () => {
  const hudSource = fs.readFileSync(path.join(rootDir, 'src/ui/hud.ts'), 'utf8');
  const innerHtmlCalls = hudSource.match(/\.innerHTML\s*=/g) ?? [];
  assert.equal(innerHtmlCalls.length, 1, 'root template is the only innerHTML assignment');
  assert.match(hudSource, /HUD_UPDATE_INTERVAL_MS\s*=\s*50/);
  assert.match(hudSource, /scaleX\(/);
  assert.match(hudSource, /updateRivalDots/);
  assert.match(hudSource, /updateRadar/);
  assert.match(hudSource, /updateFeedback/);
  assert.doesNotMatch(hudSource, /zoneBannerEl\.innerHTML/);
  assert.doesNotMatch(hudSource, /nitroFillEl\.style\.width/);
  assert.doesNotMatch(hudSource, /zoneFillEl\.style\.width/);
});

test('CSS performance invariants: no backdrop-filter, reduced-motion, 48px touch targets, transform bars', () => {
  const css = fs.readFileSync(path.join(rootDir, 'src/styles/main.css'), 'utf8');
  assert.equal((css.match(/backdrop-filter/g) ?? []).length, 0);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /html\.app-hidden \*/);
  assert.match(css, /\.zone-progress-fill\s*\{[^}]*transform:\s*scaleX\(0\)/s);
  assert.match(css, /\.nitro-bar-fill\s*\{[^}]*transform:\s*scaleX\(0\)/s);
  assert.match(css, /\.icon-btn\s*\{[^}]*min-width:\s*48px;[^}]*min-height:\s*48px/s);
  assert.match(css, /\.btn-primary\s*\{[^}]*min-height:\s*48px/s);
  assert.match(css, /\.btn-secondary\s*\{[^}]*min-height:\s*48px/s);
  assert.match(css, /\.pill-btn\s*\{[^}]*min-height:\s*48px/s);
  // Compact landscape touch controls must not regress below 48px.
  const compact = css.slice(css.indexOf('@media (max-height: 460px)'));
  assert.doesNotMatch(compact, /\.icon-btn\s*\{[^}]*width:\s*34px/s);
  assert.match(compact, /\.touch-btn\s*\{[^}]*min-height:\s*48px/s);
  assert.match(compact, /\.icon-btn\s*\{[^}]*min-height:\s*48px/s);
});
