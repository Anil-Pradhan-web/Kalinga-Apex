import type { ControlLayout, QualityPresetId, StoredSettings } from '../core/types';
import { formatRaceTime } from '../utils/math';

export interface TitleCallbacks {
  onStartGrandTour(): void;
  onStartEndless(): void;
  onOpenMap(): void;
  onOpenGarage(): void;
  onOpenSettings(): void;
  onOpenCredits(): void;
}

export function createTitleOverlay(callbacks: TitleCallbacks): HTMLElement {
  const el = document.createElement('div');
  el.className = 'title-overlay';
  el.innerHTML = `
    <div class="title-top">
      <div class="title-top-left">
        <div class="title-badge">ODISHA GRAND TOUR</div>
        <button type="button" class="title-credit-chip" data-btn="credits">by <strong>Anil Pradhan</strong></button>
      </div>
      <button type="button" class="btn-secondary" data-btn="settings">SETTINGS</button>
    </div>

    <div class="title-hero">
      <div class="title-route-line">Berhampur &rarr; Gopalpur &rarr; Chilika &rarr; Bhubaneswar &rarr; Konark &rarr; Hirakud</div>
      <h1>KALINGA <span>APEX</span></h1>
      <div class="title-subtitle">6 Hypercars &bull; 5 Race Modes &bull; Live Odisha Traffic</div>
      <div class="title-actions">
        <button type="button" class="btn-primary" data-btn="start">GRAND TOUR</button>
        <button type="button" class="btn-secondary" data-btn="map">MODES &amp; MAP</button>
        <button type="button" class="btn-secondary" data-btn="endless">ENDLESS</button>
        <button type="button" class="btn-secondary" data-btn="garage">GARAGE</button>
      </div>
    </div>

    <div class="title-footer">
      <div class="key-hints">
        <span><kbd>WASD</kbd> / <kbd>Arrows</kbd> Drive</span>
        <span><kbd>Shift</kbd> Drift</span>
        <span><kbd>Space</kbd> Nitro</span>
        <span><kbd>C</kbd> 6 Cams</span>
        <span><kbd>B</kbd> Rear View</span>
        <span><kbd>Q</kbd>/<kbd>E</kbd> Manual Gear</span>
      </div>
    </div>
  `;

  el.querySelector('[data-btn="start"]')?.addEventListener('click', callbacks.onStartGrandTour);
  el.querySelector('[data-btn="map"]')?.addEventListener('click', callbacks.onOpenMap);
  el.querySelector('[data-btn="endless"]')?.addEventListener('click', callbacks.onStartEndless);
  el.querySelector('[data-btn="garage"]')?.addEventListener('click', callbacks.onOpenGarage);
  el.querySelector('[data-btn="settings"]')?.addEventListener('click', callbacks.onOpenSettings);
  el.querySelector('[data-btn="credits"]')?.addEventListener('click', callbacks.onOpenCredits);
  return el;
}

export function createCountdownOverlay(): { root: HTMLElement; show(label: string, isGo: boolean): void } {
  const root = document.createElement('div');
  root.className = 'countdown-overlay hidden';
  const badge = document.createElement('div');
  badge.className = 'countdown-badge';
  root.appendChild(badge);

  return {
    root,
    show(label: string, isGo: boolean) {
      root.classList.remove('hidden');
      badge.className = isGo ? 'countdown-badge go' : 'countdown-badge';
      badge.textContent = label;
    },
  };
}

export interface SettingsModalCallbacks {
  onClose(): void;
  onChange(next: StoredSettings): void;
  onRevPreview(): void;
}

export function createSettingsModal(settings: StoredSettings, callbacks: SettingsModalCallbacks): HTMLElement {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';

  const card = document.createElement('div');
  card.className = 'modal-card settings-card';
  backdrop.appendChild(card);

  const pct = (v: number): string => `${Math.round(v * 100)}%`;

  const render = (): void => {
    const qualityBtns: QualityPresetId[] = ['low', 'medium', 'high'];
    const layoutBtns: ControlLayout[] = ['buttons', 'wheel', 'tilt'];

    card.innerHTML = `
      <div class="modal-header">
        <h2>Settings &amp; Audio Mixer</h2>
        <button type="button" class="btn-primary settings-done-btn" data-act="close">DONE</button>
      </div>
      <div class="setting-grid">
        <div class="setting-row">
          <span>Graphics Preset</span>
          <div class="setting-pills">
            ${qualityBtns
              .map(
                (q) =>
                  `<button type="button" class="pill-btn ${settings.quality === q ? 'active' : ''}" data-quality="${q}">${q.toUpperCase()}</button>`
              )
              .join('')}
          </div>
        </div>
        <div class="setting-row">
          <span>Steering Layout</span>
          <div class="setting-pills">
            ${layoutBtns
              .map(
                (l) =>
                  `<button type="button" class="pill-btn ${settings.controlLayout === l ? 'active' : ''}" data-layout="${l}">${l.toUpperCase()}</button>`
              )
              .join('')}
          </div>
        </div>
        <div class="setting-row">
          <span>Transmission &amp; Auto-Gas</span>
          <div class="setting-pills">
            <button type="button" class="pill-btn ${settings.assists.transmission === 'auto' ? 'active' : ''}" data-trans="auto">AUTO</button>
            <button type="button" class="pill-btn ${settings.assists.transmission === 'manual' ? 'active' : ''}" data-trans="manual">MANUAL</button>
            <button type="button" class="pill-btn ${settings.assists.autoAccelerate ? 'active' : ''}" data-toggle="autoAccelerate">GAS ${settings.assists.autoAccelerate ? 'ON' : 'OFF'}</button>
          </div>
        </div>
        <div class="setting-row">
          <span>Assists &amp; Overlays</span>
          <div class="setting-pills">
            <button type="button" class="pill-btn ${settings.assists.steeringAssist ? 'active' : ''}" data-toggle="steeringAssist">STEER</button>
            <button type="button" class="pill-btn ${settings.assists.tractionControl ? 'active' : ''}" data-toggle="tractionControl">TCS</button>
            <button type="button" class="pill-btn ${settings.assists.haptics ? 'active' : ''}" data-toggle="haptics">VIB</button>
            <button type="button" class="pill-btn ${settings.showFps ? 'active' : ''}" data-toggle="showFps">FPS</button>
            <button type="button" class="pill-btn ${settings.showTouchOnDesktop ? 'active' : ''}" data-toggle="showTouchOnDesktop">TOUCH</button>
          </div>
        </div>
        <div class="setting-row slider-row">
          <span>Master Volume</span>
          <div class="slider-wrap">
            <input type="range" class="mixer-slider" min="0" max="1" step="0.05" value="${settings.audio.master}" data-audio="master" />
            <strong data-pct="master">${pct(settings.audio.master)}</strong>
          </div>
        </div>
        <div class="setting-row slider-row">
          <span>Engine Volume</span>
          <div class="slider-wrap">
            <input type="range" class="mixer-slider" min="0" max="1" step="0.05" value="${settings.audio.engine}" data-audio="engine" />
            <strong data-pct="engine">${pct(settings.audio.engine)}</strong>
          </div>
        </div>
        <div class="setting-row slider-row">
          <span>SFX / Traffic</span>
          <div class="slider-wrap">
            <input type="range" class="mixer-slider" min="0" max="1" step="0.05" value="${settings.audio.sfx}" data-audio="sfx" />
            <strong data-pct="sfx">${pct(settings.audio.sfx)}</strong>
          </div>
        </div>
        <div class="setting-row slider-row">
          <span>Zone Ambience</span>
          <div class="slider-wrap">
            <input type="range" class="mixer-slider" min="0" max="1" step="0.05" value="${settings.audio.ambience}" data-audio="ambience" />
            <strong data-pct="ambience">${pct(settings.audio.ambience)}</strong>
          </div>
        </div>
        <div class="setting-row">
          <span>Active Car Audio Preview</span>
          <button type="button" class="pill-btn active" data-act="revPreview">REV TEST</button>
        </div>
      </div>
    `;

    card.querySelector('[data-act="close"]')?.addEventListener('click', callbacks.onClose);
    card.querySelector('[data-act="revPreview"]')?.addEventListener('click', callbacks.onRevPreview);
    card.querySelectorAll('[data-quality]').forEach((btn) =>
      btn.addEventListener('click', () => {
        settings.quality = (btn as HTMLElement).dataset.quality as QualityPresetId;
        callbacks.onChange(settings);
        render();
      })
    );
    card.querySelectorAll('[data-layout]').forEach((btn) =>
      btn.addEventListener('click', () => {
        settings.controlLayout = (btn as HTMLElement).dataset.layout as ControlLayout;
        callbacks.onChange(settings);
        render();
      })
    );
    card.querySelectorAll('[data-trans]').forEach((btn) =>
      btn.addEventListener('click', () => {
        settings.assists.transmission = (btn as HTMLElement).dataset.trans as 'auto' | 'manual';
        callbacks.onChange(settings);
        render();
      })
    );
    card.querySelectorAll('[data-toggle]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const key = (btn as HTMLElement).dataset.toggle;
        if (key === 'autoAccelerate') settings.assists.autoAccelerate = !settings.assists.autoAccelerate;
        if (key === 'steeringAssist') settings.assists.steeringAssist = !settings.assists.steeringAssist;
        if (key === 'tractionControl') settings.assists.tractionControl = !settings.assists.tractionControl;
        if (key === 'haptics') settings.assists.haptics = !settings.assists.haptics;
        if (key === 'showFps') settings.showFps = !settings.showFps;
        if (key === 'showTouchOnDesktop') settings.showTouchOnDesktop = !settings.showTouchOnDesktop;
        callbacks.onChange(settings);
        render();
      })
    );
    card.querySelectorAll('[data-audio]').forEach((input) =>
      input.addEventListener('input', () => {
        const el = input as HTMLInputElement;
        const val = parseFloat(el.value);
        const key = el.dataset.audio as 'master' | 'engine' | 'sfx' | 'ambience';
        settings.audio[key] = val;
        const readout = card.querySelector(`[data-pct="${key}"]`);
        if (readout) readout.textContent = pct(val);
        callbacks.onChange(settings);
      })
    );
  };

  render();
  return backdrop;
}

export interface PauseCallbacks {
  onResume(): void;
  onRestart(): void;
  onOpenGarage(): void;
  onOpenMap(): void;
  onOpenSettings(): void;
  onExitTitle(): void;
}

export function createPauseModal(callbacks: PauseCallbacks): HTMLElement {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-card">
      <div class="modal-header">
        <h2>Paused</h2>
      </div>
      <div class="modal-actions" style="justify-content: flex-start;">
        <button type="button" class="btn-primary" data-act="resume">RESUME</button>
        <button type="button" class="btn-secondary" data-act="restart">RESTART</button>
        <button type="button" class="btn-secondary" data-act="garage">GARAGE</button>
        <button type="button" class="btn-secondary" data-act="map">MAP</button>
        <button type="button" class="btn-secondary" data-act="settings">SETTINGS</button>
        <button type="button" class="btn-secondary" data-act="title">TITLE</button>
      </div>
    </div>
  `;
  backdrop.querySelector('[data-act="resume"]')?.addEventListener('click', callbacks.onResume);
  backdrop.querySelector('[data-act="restart"]')?.addEventListener('click', callbacks.onRestart);
  backdrop.querySelector('[data-act="garage"]')?.addEventListener('click', callbacks.onOpenGarage);
  backdrop.querySelector('[data-act="map"]')?.addEventListener('click', callbacks.onOpenMap);
  backdrop.querySelector('[data-act="settings"]')?.addEventListener('click', callbacks.onOpenSettings);
  backdrop.querySelector('[data-act="title"]')?.addEventListener('click', callbacks.onExitTitle);
  return backdrop;
}

export interface ResultsData {
  title: string;
  positionLabel: string;
  totalTimeSec: number;
  avgSpeedKmh: number;
  topSpeedKmh: number;
  driftScore: number;
  nearMissCount: number;
  bestTimeSec: number;
  isNewRecord: boolean;
  medalLabel: string | null;
  creditsEarned: number;
  nextZoneLabel: string;
}

export function createResultsModal(
  data: ResultsData,
  onRestart: () => void,
  onOpenGarage: () => void,
  onOpenMap: () => void,
  onNextAction: (() => void) | null
): HTMLElement {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-card">
      <div class="modal-header">
        <h2>${data.title}</h2>
        <div style="display:flex; gap:6px; align-items:center;">
          ${data.medalLabel ? `<span class="title-badge">${data.medalLabel}</span>` : ''}
          ${data.isNewRecord ? '<span class="title-badge">NEW RECORD</span>' : ''}
        </div>
      </div>
      <div class="telemetry-grid">
        <div class="telemetry-cell">
          <span>Result</span>
          <strong>${data.positionLabel}</strong>
        </div>
        <div class="telemetry-cell">
          <span>Time</span>
          <strong>${formatRaceTime(data.totalTimeSec)}</strong>
        </div>
        <div class="telemetry-cell">
          <span>Top / Avg Speed</span>
          <strong>${Math.round(data.topSpeedKmh)} / ${Math.round(data.avgSpeedKmh)}</strong>
        </div>
        <div class="telemetry-cell">
          <span>Near-Misses</span>
          <strong>${data.nearMissCount}</strong>
        </div>
        <div class="telemetry-cell">
          <span>Drift Score</span>
          <strong>${Math.round(data.driftScore)}</strong>
        </div>
        <div class="telemetry-cell">
          <span>Credits Earned</span>
          <strong style="color:#2fe085">+${data.creditsEarned.toLocaleString('en-US')} CR</strong>
        </div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn-secondary" data-act="garage">GARAGE</button>
        <button type="button" class="btn-secondary" data-act="map">MAP</button>
        <button type="button" class="btn-secondary" data-act="restart">RETRY</button>
        ${onNextAction ? `<button type="button" class="btn-primary" data-act="next">NEXT: ${data.nextZoneLabel.toUpperCase()}</button>` : ''}
      </div>
    </div>
  `;
  backdrop.querySelector('[data-act="restart"]')?.addEventListener('click', onRestart);
  backdrop.querySelector('[data-act="garage"]')?.addEventListener('click', onOpenGarage);
  backdrop.querySelector('[data-act="map"]')?.addEventListener('click', onOpenMap);
  backdrop.querySelector('[data-act="next"]')?.addEventListener('click', () => onNextAction?.());
  return backdrop;
}
