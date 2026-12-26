import type {
  CameraMode,
  CarSpec,
  GameModeId,
  TransmissionMode,
  VehiclePhysicsState,
} from '../core/types';
import { CAMERA_LABELS } from '../cameras/cameraRig';
import type { SplineTrack } from '../world/splineTrack';
import type { ZoneDefinition } from '../zones/types';
import type { RadarDot } from '../traffic/aiRivals';
import { clamp, formatRaceTime, mpsToKmh } from '../utils/math';

export interface HudCallbacks {
  onCycleCamera(): void;
  onToggleMute(): void;
  onTogglePause(): void;
  onToggleExplore(): void;
  onLookBackChange(held: boolean): void;
}

export interface HudFrameState {
  mode: GameModeId;
  position: number;
  totalRacers: number;
  raceTimeSec: number;
  modeTimerSec: number;
  endlessScore: number;
  nearMissCombo: number;
  lookBack: boolean;
  tiltNotice: string | null;
  radarDots: readonly RadarDot[];
  rivalPositions: readonly { s: number }[];
  timeTrialGoldSec: number | null;
  hasGhostReplay: boolean;
  onFoot: boolean;
  canEnterCar: boolean;
  exploreHint: string | null;
  runStartS: number;
  runFinishS: number;
}

function compactZoneName(shortName: string): string {
  return shortName
    .replace(' NH-16', '')
    .replace(' Coast', '')
    .replace(' Lagoon', '')
    .replace(' Dam', '');
}

export class MotorsportHud {
  readonly root: HTMLElement;
  private readonly posEl: HTMLElement;
  private readonly timerEl: HTMLElement;
  private readonly subStatEl: HTMLElement;
  private readonly fpsEl: HTMLElement;
  private readonly zoneNameEl: HTMLElement;
  private readonly zoneDistEl: HTMLElement;
  private readonly zoneFillEl: HTMLElement;
  private readonly splitEl: HTMLElement;
  private readonly zoneBannerEl: HTMLElement;
  private readonly radarEl: HTMLElement;
  private readonly camLabelEl: HTMLElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly exploreBtn: HTMLButtonElement | null;
  private readonly rearBtn: HTMLButtonElement | null;
  private readonly rearBadgeEl: HTMLElement;
  private readonly feedbackEl: HTMLElement;
  private readonly speedLinesEl: HTMLElement;
  private readonly speedEl: HTMLElement;
  private readonly gearEl: HTMLElement;
  private readonly gearModeEl: HTMLElement;
  private readonly nitroFillEl: HTMLElement;
  private readonly nitroPctEl: HTMLElement;
  private readonly tachArcEl: SVGPathElement;
  private readonly shiftDots: HTMLElement[] = [];
  private readonly minimapCarEl: SVGCircleElement;
  private readonly minimapRivalsEl: SVGGElement;
  private readonly mapScaleFn: (x: number, z: number) => [number, number];
  private bannerHideTimer: number | null = null;
  private splitHideTimer: number | null = null;
  private nearMissToast = '';
  private nearMissToastUntil = 0;

  constructor(track: SplineTrack, callbacks: HudCallbacks) {
    this.root = document.createElement('div');
    this.root.className = 'hud-layer hidden';

    const samples = track.getAllSamples();
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const s of samples) {
      minX = Math.min(minX, s.position.x);
      maxX = Math.max(maxX, s.position.x);
      minZ = Math.min(minZ, s.position.z);
      maxZ = Math.max(maxZ, s.position.z);
    }
    const spanX = Math.max(200, maxX - minX);
    const spanZ = Math.max(200, maxZ - minZ);
    // Uniform aspect-ratio scaling so minimap reflects true Odisha corridor shape without distortion
    const pad = 10;
    const innerSize = 84 - pad * 2;
    const uniformScale = innerSize / Math.max(spanX, spanZ);
    const drawW = spanX * uniformScale;
    const drawH = spanZ * uniformScale;
    const offsetX = (84 - drawW) * 0.5;
    const offsetY = (84 - drawH) * 0.5;

    this.mapScaleFn = (x: number, z: number): [number, number] => [
      offsetX + (x - minX) * uniformScale,
      84 - offsetY - (maxZ - z) * uniformScale,
    ];

    const pathParts: string[] = [];
    for (let i = 0; i < samples.length; i += 14) {
      const [px, py] = this.mapScaleFn(samples[i].position.x, samples[i].position.z);
      pathParts.push(`${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`);
    }

    this.root.innerHTML = `
      <div class="speed-lines" data-el="speedLines"></div>
      <div class="hud-top-left">
        <div class="hud-stat-strip">
          <div class="hud-pos" data-el="pos">1<small>/6</small></div>
          <div class="hud-divider"></div>
          <div>
            <div class="hud-timer" data-el="timer">00:00.00</div>
            <div class="hud-substat hidden" data-el="subStat"></div>
            <div class="hud-fps hidden" data-el="fps">-- FPS</div>
          </div>
        </div>
        <div class="hud-minimap" aria-hidden="true">
          <svg viewBox="0 0 84 84" width="84" height="84">
            <path d="${pathParts.join(' ')}" fill="none" stroke="rgba(255,255,255,0.34)" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
            <g data-el="mapRivals"></g>
            <circle data-el="mapCar" cx="42" cy="72" r="3.8" fill="#ff9c2a" stroke="#fff" stroke-width="1.3"/>
          </svg>
        </div>
      </div>

      <div class="hud-top-center">
        <div class="zone-label-row">
          <span class="zone-label-name" data-el="zoneName">BERHAMPUR → GOPALPUR</span>
          <span class="zone-label-dist" data-el="zoneDist">1.85 KM</span>
        </div>
        <div class="zone-progress-track">
          <div class="zone-progress-fill" data-el="zoneFill"></div>
        </div>
        <div class="split-delta hidden" data-el="splitDelta"></div>
      </div>

      <div class="zone-banner hidden" data-el="zoneBanner"></div>
      <div class="rear-indicator hidden" data-el="rearBadge">REAR VIEW</div>
      <div class="hud-feedback" data-el="feedback"></div>
      <div class="rear-radar hidden" data-el="radar" aria-hidden="true"></div>

      <div class="hud-top-right">
        <button type="button" class="icon-btn icon-btn-wide" data-btn="explore" aria-label="Exit or enter car">EXIT</button>
        <button type="button" class="icon-btn icon-btn-wide" data-btn="lookBack" aria-label="Look back">REAR</button>
        <button type="button" class="icon-btn icon-btn-wide" data-btn="cam" aria-label="Switch camera">
          <span data-el="camLabel">CHASE NEAR</span>
        </button>
        <button type="button" class="icon-btn" data-btn="mute" aria-label="Toggle sound">SND</button>
        <button type="button" class="icon-btn" data-btn="pause" aria-label="Pause">II</button>
      </div>

      <div class="hud-bottom-right">
        <div class="tach-card">
          <div class="shift-lights" data-el="shiftLights">
            <span class="shift-dot"></span>
            <span class="shift-dot"></span>
            <span class="shift-dot"></span>
            <span class="shift-dot"></span>
            <span class="shift-dot"></span>
            <span class="shift-dot"></span>
          </div>
          <svg class="tach-svg" viewBox="0 0 140 72" aria-hidden="true">
            <path d="M12 64 A58 58 0 0 1 128 64" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="8" stroke-linecap="round"/>
            <path d="M108 21 A58 58 0 0 1 128 64" fill="none" stroke="rgba(255,59,92,0.55)" stroke-width="8" stroke-linecap="round"/>
            <path data-el="tachArc" d="M12 64 A58 58 0 0 1 128 64" fill="none" stroke="#ff9c2a" stroke-width="8" stroke-linecap="round" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100"/>
          </svg>
          <div class="speed-readout">
            <div>
              <span class="speed-value" data-el="speed">0</span>
              <span class="speed-unit">KM/H</span>
            </div>
            <div class="gear-badge">
              <span data-el="gear">1</span>
              <small data-el="gearMode">A</small>
            </div>
          </div>
          <div class="nitro-bar-track">
            <div class="nitro-bar-fill" data-el="nitroFill"></div>
          </div>
          <div class="nitro-label-row">
            <span>NITRO</span>
            <span data-el="nitroPct">65%</span>
          </div>
        </div>
      </div>
    `;

    this.posEl = this.root.querySelector('[data-el="pos"]') as HTMLElement;
    this.timerEl = this.root.querySelector('[data-el="timer"]') as HTMLElement;
    this.subStatEl = this.root.querySelector('[data-el="subStat"]') as HTMLElement;
    this.fpsEl = this.root.querySelector('[data-el="fps"]') as HTMLElement;
    this.zoneNameEl = this.root.querySelector('[data-el="zoneName"]') as HTMLElement;
    this.zoneDistEl = this.root.querySelector('[data-el="zoneDist"]') as HTMLElement;
    this.zoneFillEl = this.root.querySelector('[data-el="zoneFill"]') as HTMLElement;
    this.splitEl = this.root.querySelector('[data-el="splitDelta"]') as HTMLElement;
    this.zoneBannerEl = this.root.querySelector('[data-el="zoneBanner"]') as HTMLElement;
    this.radarEl = this.root.querySelector('[data-el="radar"]') as HTMLElement;
    this.camLabelEl = this.root.querySelector('[data-el="camLabel"]') as HTMLElement;
    this.muteBtn = this.root.querySelector('[data-btn="mute"]') as HTMLButtonElement;
    this.exploreBtn = this.root.querySelector('[data-btn="explore"]') as HTMLButtonElement | null;
    this.rearBtn = this.root.querySelector('[data-btn="lookBack"]') as HTMLButtonElement | null;
    this.rearBadgeEl = this.root.querySelector('[data-el="rearBadge"]') as HTMLElement;
    this.feedbackEl = this.root.querySelector('[data-el="feedback"]') as HTMLElement;
    this.speedLinesEl = this.root.querySelector('[data-el="speedLines"]') as HTMLElement;
    this.speedEl = this.root.querySelector('[data-el="speed"]') as HTMLElement;
    this.gearEl = this.root.querySelector('[data-el="gear"]') as HTMLElement;
    this.gearModeEl = this.root.querySelector('[data-el="gearMode"]') as HTMLElement;
    this.nitroFillEl = this.root.querySelector('[data-el="nitroFill"]') as HTMLElement;
    this.nitroPctEl = this.root.querySelector('[data-el="nitroPct"]') as HTMLElement;
    this.tachArcEl = this.root.querySelector('[data-el="tachArc"]') as unknown as SVGPathElement;
    this.minimapCarEl = this.root.querySelector('[data-el="mapCar"]') as unknown as SVGCircleElement;
    this.minimapRivalsEl = this.root.querySelector('[data-el="mapRivals"]') as unknown as SVGGElement;

    this.root.querySelectorAll('.shift-dot').forEach((node) => this.shiftDots.push(node as HTMLElement));

    this.root.querySelector('[data-btn="cam"]')?.addEventListener('click', callbacks.onCycleCamera);
    this.root.querySelector('[data-btn="pause"]')?.addEventListener('click', callbacks.onTogglePause);
    this.muteBtn.addEventListener('click', callbacks.onToggleMute);
    this.exploreBtn?.addEventListener('click', callbacks.onToggleExplore);

    if (this.rearBtn) {
      const rb = this.rearBtn;
      rb.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        try {
          rb.setPointerCapture(e.pointerId);
        } catch {
          // Synthetic pointer events without an active pointer ID do not support capture.
        }
        callbacks.onLookBackChange(true);
      });
      rb.addEventListener('pointerup', () => callbacks.onLookBackChange(false));
      rb.addEventListener('pointercancel', () => callbacks.onLookBackChange(false));
      rb.addEventListener('lostpointercapture', () => callbacks.onLookBackChange(false));
    }
  }

  setVisible(visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
  }

  setShowFps(show: boolean, fps: number): void {
    this.fpsEl.classList.toggle('hidden', !show);
    if (show) this.fpsEl.textContent = `${fps} FPS`;
  }

  setCameraLabel(mode: CameraMode): void {
    this.camLabelEl.textContent = CAMERA_LABELS[mode];
  }

  setMuted(muted: boolean): void {
    this.muteBtn.textContent = muted ? 'MUTE' : 'SND';
    this.muteBtn.classList.toggle('active', !muted);
  }

  showNearMiss(combo: number): void {
    this.nearMissToast = combo > 1 ? `NEAR MISS x${combo}!` : 'NEAR MISS!';
    this.nearMissToastUntil = performance.now() + 1350;
  }

  showSplitDelta(deltaSec: number): void {
    if (this.splitHideTimer !== null) window.clearTimeout(this.splitHideTimer);
    const ahead = deltaSec <= 0;
    const sign = ahead ? '-' : '+';
    this.splitEl.textContent = `${sign}${Math.abs(deltaSec).toFixed(2)}s`;
    this.splitEl.className = `split-delta ${ahead ? 'ahead' : 'behind'}`;
    this.splitHideTimer = window.setTimeout(() => {
      this.splitEl.classList.add('hidden');
      this.splitHideTimer = null;
    }, 3200);
  }

  showZoneBanner(zone: ZoneDefinition, totalZones: number): void {
    if (this.bannerHideTimer !== null) window.clearTimeout(this.bannerHideTimer);
    this.zoneBannerEl.innerHTML = `
      <span class="zb-eyebrow">ZONE ${zone.order} / ${totalZones} • ${zone.timeOfDayLabel.toUpperCase()}</span>
      <strong>${zone.name.toUpperCase()}</strong>
    `;
    this.zoneBannerEl.classList.remove('hidden');
    this.bannerHideTimer = window.setTimeout(() => {
      this.zoneBannerEl.classList.add('hidden');
      this.bannerHideTimer = null;
    }, 3200);
  }

  update(
    state: VehiclePhysicsState,
    spec: CarSpec,
    transmission: TransmissionMode,
    track: SplineTrack,
    frame: HudFrameState
  ): void {
    const speedKmh = Math.max(0, Math.round(mpsToKmh(state.vLong)));
    this.speedEl.textContent = state.isReversing
      ? String(Math.round(Math.abs(mpsToKmh(state.vLong))))
      : String(speedKmh);
    this.gearEl.textContent = spec.isElectric
      ? state.isReversing
        ? 'R'
        : 'D'
      : state.isReversing
        ? 'R'
        : String(state.gear);
    this.gearModeEl.textContent = spec.isElectric ? 'EV' : transmission === 'manual' ? 'M' : 'A';

    if (frame.mode === 'grandTour' || frame.mode === 'quickRace') {
      this.posEl.innerHTML = `${frame.position}<small>/${frame.totalRacers}</small>`;
      this.timerEl.textContent = formatRaceTime(frame.raceTimeSec);
      this.subStatEl.classList.add('hidden');
    } else if (frame.mode === 'driftAttack') {
      this.posEl.innerHTML = `DRF<small>x${Math.max(1, frame.nearMissCombo)}</small>`;
      this.timerEl.textContent = `${Math.max(0, frame.modeTimerSec).toFixed(1)}s`;
      const totalDrf = Math.round(state.driftScoreTotal + state.driftScoreCurrent);
      this.subStatEl.textContent = `${totalDrf.toLocaleString('en-US')} DRF PT`;
      this.subStatEl.classList.remove('hidden');
    } else if (frame.mode === 'endless') {
      this.posEl.innerHTML = `x${Math.max(1, frame.nearMissCombo)}`;
      this.timerEl.textContent = `${Math.round(frame.endlessScore).toLocaleString('en-US')} PT`;
      this.subStatEl.classList.add('hidden');
    } else {
      this.posEl.innerHTML = `TT`;
      this.timerEl.textContent = formatRaceTime(frame.raceTimeSec);
      const goldStr = frame.timeTrialGoldSec ? `GOLD ${formatRaceTime(frame.timeTrialGoldSec)}` : '';
      const ghostStr = frame.hasGhostReplay ? 'GHOST ON' : 'RECORDING GHOST';
      this.subStatEl.textContent = goldStr ? `${goldStr} • ${ghostStr}` : ghostStr;
      this.subStatEl.classList.remove('hidden');
    }

    const rpmRatio = clamp(state.rpm / spec.redlineRpm, 0, 1);
    this.tachArcEl.setAttribute('stroke-dashoffset', (100 - rpmRatio * 100).toFixed(1));
    this.tachArcEl.setAttribute(
      'stroke',
      spec.isElectric ? '#2de2ff' : rpmRatio > 0.88 ? '#ff3b5c' : rpmRatio > 0.72 ? '#2de2ff' : '#ff9c2a'
    );

    for (let i = 0; i < this.shiftDots.length; i++) {
      const thresh = 0.52 + i * 0.08;
      const dot = this.shiftDots[i];
      dot.className = 'shift-dot';
      if (rpmRatio >= thresh) {
        dot.classList.add(spec.isElectric ? 'on-cyan' : i >= 4 ? 'on-red' : i >= 2 ? 'on-amber' : 'on-green');
      }
    }

    const nitroPct = Math.round(state.nitro * 100);
    this.nitroFillEl.style.width = `${nitroPct}%`;
    this.nitroPctEl.textContent = `${nitroPct}%`;

    const currentZone = track.findZoneAt(state.s);
    const nextZone = track.getNextZone(currentZone.id);
    if (frame.mode === 'endless') {
      this.zoneNameEl.textContent = `${compactZoneName(currentZone.shortName).toUpperCase()} • ENDLESS`;
      this.zoneDistEl.textContent = `${(state.distanceDrivenM / 1000).toFixed(2)} KM`;
      this.zoneFillEl.style.width = `${((state.s / track.totalLength) * 100).toFixed(1)}%`;
    } else {
      const span = Math.max(1, frame.runFinishS - frame.runStartS);
      const progress = clamp((state.s - frame.runStartS) / span, 0, 1);
      const remainingKm = Math.max(0, (frame.runFinishS - state.s) / 1000);
      const curLabel = compactZoneName(currentZone.shortName).toUpperCase();
      const nxtLabel = nextZone ? compactZoneName(nextZone.shortName).toUpperCase() : 'FINISH';
      this.zoneNameEl.textContent = `${curLabel} → ${nxtLabel}`;
      this.zoneDistEl.textContent = `${remainingKm.toFixed(2)} KM`;
      this.zoneFillEl.style.width = `${(progress * 100).toFixed(1)}%`;
    }

    const sample = track.getSample(state.s);
    const [mx, my] = this.mapScaleFn(sample.position.x, sample.position.z);
    this.minimapCarEl.setAttribute('cx', mx.toFixed(1));
    this.minimapCarEl.setAttribute('cy', my.toFixed(1));

    if (frame.rivalPositions.length > 0) {
      let dots = '';
      for (const r of frame.rivalPositions) {
        const rs = track.getSample(r.s);
        const [rx, ry] = this.mapScaleFn(rs.position.x, rs.position.z);
        dots += `<circle cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="2.2" fill="#2de2ff" opacity="0.9"/>`;
      }
      this.minimapRivalsEl.innerHTML = dots;
    } else {
      this.minimapRivalsEl.innerHTML = '';
    }

    if (frame.radarDots.length > 0 && !frame.lookBack) {
      this.radarEl.classList.remove('hidden');
      this.radarEl.innerHTML = frame.radarDots
        .map((dot) => {
          const leftPct = 50 + dot.lateralNorm * 40;
          const size = 8 + dot.proximity * 8;
          return `<span class="radar-dot" style="left:${leftPct.toFixed(1)}%;width:${size.toFixed(0)}px;height:${size.toFixed(0)}px;opacity:${(0.45 + dot.proximity * 0.55).toFixed(2)}"></span>`;
        })
        .join('');
    } else {
      this.radarEl.classList.add('hidden');
    }

    this.rearBadgeEl.classList.toggle('hidden', !frame.lookBack);
    this.rearBtn?.classList.toggle('active', frame.lookBack);
    if (this.exploreBtn) {
      this.exploreBtn.textContent = frame.onFoot ? 'ENTER' : 'EXIT';
      this.exploreBtn.classList.toggle('active', frame.onFoot || frame.canEnterCar);
    }
    this.speedLinesEl.style.opacity = !frame.onFoot && state.nitroActive ? '0.68' : !frame.onFoot && speedKmh > 255 ? '0.24' : '0';

    const pills: string[] = [];
    if (frame.exploreHint) {
      pills.push(`<div class="feedback-pill nearmiss">${frame.exploreHint}</div>`);
    } else if (frame.onFoot && frame.canEnterCar) {
      pills.push('<div class="feedback-pill nearmiss">F • ENTER CAR</div>');
    } else if (frame.onFoot) {
      pills.push('<div class="feedback-pill">EXPLORE • DRAG SCREEN TO LOOK • Q/E</div>');
    }
    if (performance.now() < this.nearMissToastUntil && this.nearMissToast) {
      pills.push(`<div class="feedback-pill nearmiss">${this.nearMissToast}</div>`);
    }
    if (state.inSlipstream) pills.push('<div class="feedback-pill">SLIPSTREAM</div>');
    if (state.nitroActive) pills.push('<div class="feedback-pill">NITRO OVERDRIVE</div>');
    if (state.isDrifting && state.driftScoreCurrent >= 20) {
      pills.push(`<div class="feedback-pill drift">DRIFT +${Math.round(state.driftScoreCurrent)}</div>`);
    }
    if (frame.raceTimeSec - state.lastPerfectShiftTime < 1.3 && state.lastPerfectShiftTime > 0) {
      pills.push('<div class="feedback-pill">PERFECT SHIFT</div>');
    }
    if (state.surface === 'shoulder' && speedKmh > 40) {
      pills.push('<div class="feedback-pill warning">SAND SHOULDER</div>');
    }
    if (frame.tiltNotice) {
      pills.push(`<div class="feedback-pill warning">${frame.tiltNotice}</div>`);
    }
    this.feedbackEl.innerHTML = pills.join('');
  }
}
