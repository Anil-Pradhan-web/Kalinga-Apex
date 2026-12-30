import type {
  CameraMode,
  CarSpec,
  GameModeId,
  TransmissionMode,
  VehiclePhysicsState,
} from '../core/types';
import { CAMERA_LABELS } from '../cameras/cameraRig';
import type { SplineSample, SplineTrack } from '../world/splineTrack';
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

const SVG_NS = 'http://www.w3.org/2000/svg';
// 20 Hz text/instrument cadence: unreadable faster than this on a phone and cuts DOM churn ~3x.
const HUD_UPDATE_INTERVAL_MS = 50;
const MAX_RADAR_POOL = 8;
const MAX_RIVAL_POOL = 8;

function compactZoneName(shortName: string): string {
  return shortName
    .replace(' NH-16', '')
    .replace(' Coast', '')
    .replace(' Lagoon', '')
    .replace(' Dam', '');
}

interface FeedbackPillSpec {
  text: string;
  kind: '' | 'nearmiss' | 'drift' | 'warning';
}

export class MotorsportHud {
  readonly root: HTMLElement;
  private readonly posMainEl: HTMLElement;
  private readonly posSubEl: HTMLElement;
  private readonly timerEl: HTMLElement;
  private readonly subStatEl: HTMLElement;
  private readonly fpsEl: HTMLElement;
  private readonly zoneNameEl: HTMLElement;
  private readonly zoneDistEl: HTMLElement;
  private readonly zoneFillEl: HTMLElement;
  private readonly splitEl: HTMLElement;
  private readonly zoneBannerEl: HTMLElement;
  private readonly zoneBannerEyebrowEl: HTMLElement;
  private readonly zoneBannerTitleEl: HTMLElement;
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

  // Pooled transient nodes keep per-frame DOM allocation at zero.
  private sampleScratch: SplineSample | null = null;
  private readonly rivalPool: SVGCircleElement[] = [];
  private readonly radarPool: HTMLSpanElement[] = [];
  private readonly feedbackPool: HTMLElement[] = [];
  private rivalPoolVisible = 0;
  private radarPoolVisible = 0;
  private feedbackPoolVisible = 0;

  // Diff caches: skip redundant text/attribute/style writes.
  private readonly textCache = new Map<Element, string>();
  private readonly attrCache = new Map<Element, Map<string, string>>();
  private readonly styleCache = new Map<Element, Map<string, string>>();

  private bannerHideTimer: number | null = null;
  private splitHideTimer: number | null = null;
  private nearMissToast = '';
  private nearMissToastUntil = 0;
  private lastUpdateMs = -Infinity;
  private lastNitroTransform = '';
  private lastZoneTransform = '';
  private lastShiftKey = '';
  private lastSpeedLinesOpacity = '';
  private lastFeedbackKey = '';
  private lastRadarVisible: boolean | null = null;
  private lastSubStatHidden: boolean | null = null;
  private lastRearHidden: boolean | null = null;
  private lastRearActive: boolean | null = null;
  private lastExploreActive: boolean | null = null;
  private lastFpsHidden: boolean | null = null;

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
          <div class="hud-pos" data-el="pos"><span data-el="posMain">1</span><small data-el="posSub">/6</small></div>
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

      <div class="zone-banner hidden" data-el="zoneBanner">
        <span class="zb-eyebrow" data-el="zoneBannerEyebrow"></span>
        <strong data-el="zoneBannerTitle"></strong>
      </div>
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

    this.posMainEl = this.queryEl('posMain');
    this.posSubEl = this.queryEl('posSub');
    this.timerEl = this.queryEl('timer');
    this.subStatEl = this.queryEl('subStat');
    this.fpsEl = this.queryEl('fps');
    this.zoneNameEl = this.queryEl('zoneName');
    this.zoneDistEl = this.queryEl('zoneDist');
    this.zoneFillEl = this.queryEl('zoneFill');
    this.splitEl = this.queryEl('splitDelta');
    this.zoneBannerEl = this.queryEl('zoneBanner');
    this.zoneBannerEyebrowEl = this.queryEl('zoneBannerEyebrow');
    this.zoneBannerTitleEl = this.queryEl('zoneBannerTitle');
    this.radarEl = this.queryEl('radar');
    this.camLabelEl = this.queryEl('camLabel');
    this.muteBtn = this.root.querySelector('[data-btn="mute"]') as HTMLButtonElement;
    this.exploreBtn = this.root.querySelector('[data-btn="explore"]') as HTMLButtonElement | null;
    this.rearBtn = this.root.querySelector('[data-btn="lookBack"]') as HTMLButtonElement | null;
    this.rearBadgeEl = this.queryEl('rearBadge');
    this.feedbackEl = this.queryEl('feedback');
    this.speedLinesEl = this.queryEl('speedLines');
    this.speedEl = this.queryEl('speed');
    this.gearEl = this.queryEl('gear');
    this.gearModeEl = this.queryEl('gearMode');
    this.nitroFillEl = this.queryEl('nitroFill');
    this.nitroPctEl = this.queryEl('nitroPct');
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

  private queryEl(name: string): HTMLElement {
    const el = this.root.querySelector(`[data-el="${name}"]`);
    if (!el) throw new Error(`HUD element missing: ${name}`);
    return el as HTMLElement;
  }

  private setText(el: Element, value: string): void {
    if (this.textCache.get(el) === value) return;
    this.textCache.set(el, value);
    el.textContent = value;
  }

  private setAttr(el: Element, name: string, value: string): void {
    let map = this.attrCache.get(el);
    if (!map) {
      map = new Map<string, string>();
      this.attrCache.set(el, map);
    }
    if (map.get(name) === value) return;
    map.set(name, value);
    el.setAttribute(name, value);
  }

  private setStyle(el: HTMLElement, prop: string, value: string): void {
    let map = this.styleCache.get(el);
    if (!map) {
      map = new Map<string, string>();
      this.styleCache.set(el, map);
    }
    if (map.get(prop) === value) return;
    map.set(prop, value);
    el.style.setProperty(prop, value);
  }

  setVisible(visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
  }

  setShowFps(show: boolean, fps: number): void {
    if (this.lastFpsHidden !== !show) {
      this.lastFpsHidden = !show;
      this.fpsEl.classList.toggle('hidden', !show);
    }
    if (show) this.setText(this.fpsEl, `${Math.max(0, Math.round(fps))} FPS`);
  }

  setCameraLabel(mode: CameraMode): void {
    this.setText(this.camLabelEl, CAMERA_LABELS[mode]);
  }

  setMuted(muted: boolean): void {
    this.setText(this.muteBtn, muted ? 'MUTE' : 'SND');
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
    // Static nodes were built once in the constructor; only text content changes here.
    this.zoneBannerEyebrowEl.textContent = `ZONE ${zone.order} / ${totalZones} • ${zone.timeOfDayLabel.toUpperCase()}`;
    this.zoneBannerTitleEl.textContent = zone.name.toUpperCase();
    this.zoneBannerEl.classList.remove('hidden');
    this.bannerHideTimer = window.setTimeout(() => {
      this.zoneBannerEl.classList.add('hidden');
      this.bannerHideTimer = null;
    }, 3200);
  }

  private updateRivalDots(track: SplineTrack, rivalPositions: readonly { s: number }[]): void {
    const count = Math.min(rivalPositions.length, MAX_RIVAL_POOL);
    const sampleScratch = this.sampleScratch ?? (this.sampleScratch = track.getSample(0));
    for (let i = 0; i < count; i++) {
      let circle = this.rivalPool[i];
      if (!circle) {
        circle = document.createElementNS(SVG_NS, 'circle') as SVGCircleElement;
        circle.setAttribute('r', '2.2');
        circle.setAttribute('fill', '#2de2ff');
        circle.setAttribute('opacity', '0.9');
        this.minimapRivalsEl.appendChild(circle);
        this.rivalPool.push(circle);
      }
      const rs = track.getSample(rivalPositions[i].s, sampleScratch);
      const [rx, ry] = this.mapScaleFn(rs.position.x, rs.position.z);
      this.setAttr(circle, 'cx', rx.toFixed(1));
      this.setAttr(circle, 'cy', ry.toFixed(1));
    }
    for (let i = count; i < this.rivalPoolVisible; i++) {
      this.setAttr(this.rivalPool[i], 'display', 'none');
    }
    for (let i = 0; i < count; i++) {
      this.setAttr(this.rivalPool[i], 'display', 'inline');
    }
    this.rivalPoolVisible = count;
  }

  private updateRadar(dots: readonly RadarDot[], visible: boolean): void {
    if (this.lastRadarVisible !== visible) {
      this.lastRadarVisible = visible;
      this.radarEl.classList.toggle('hidden', !visible);
    }
    const count = visible ? Math.min(dots.length, MAX_RADAR_POOL) : 0;
    for (let i = 0; i < count; i++) {
      let dot = this.radarPool[i];
      if (!dot) {
        dot = document.createElement('span');
        dot.className = 'radar-dot';
        this.radarEl.appendChild(dot);
        this.radarPool.push(dot);
      }
      const dotData = dots[i];
      const leftPct = 50 + dotData.lateralNorm * 40;
      const size = Math.round(8 + dotData.proximity * 8);
      this.setStyle(dot, 'left', `${leftPct.toFixed(1)}%`);
      this.setStyle(dot, 'width', `${size}px`);
      this.setStyle(dot, 'height', `${size}px`);
      this.setStyle(dot, 'opacity', (0.45 + dotData.proximity * 0.55).toFixed(2));
      this.setStyle(dot, 'display', 'block');
    }
    for (let i = count; i < this.radarPoolVisible; i++) {
      this.setStyle(this.radarPool[i], 'display', 'none');
    }
    this.radarPoolVisible = count;
  }

  private updateFeedback(pills: readonly FeedbackPillSpec[]): void {
    let key = '';
    for (const p of pills) key += `${p.kind}|${p.text}#`;
    if (key === this.lastFeedbackKey) return;
    this.lastFeedbackKey = key;

    for (let i = 0; i < pills.length; i++) {
      let pill = this.feedbackPool[i];
      if (!pill) {
        pill = document.createElement('div');
        this.feedbackEl.appendChild(pill);
        this.feedbackPool.push(pill);
      }
      this.setText(pill, pills[i].text);
      this.setAttr(pill, 'class', `feedback-pill${pills[i].kind ? ` ${pills[i].kind}` : ''}`);
      this.setStyle(pill, 'display', '');
    }
    for (let i = pills.length; i < this.feedbackPoolVisible; i++) {
      this.setStyle(this.feedbackPool[i], 'display', 'none');
    }
    this.feedbackPoolVisible = pills.length;
  }

  update(
    state: VehiclePhysicsState,
    spec: CarSpec,
    transmission: TransmissionMode,
    track: SplineTrack,
    frame: HudFrameState
  ): void {
    const nowMs = performance.now();
    if (nowMs - this.lastUpdateMs < HUD_UPDATE_INTERVAL_MS) return;
    this.lastUpdateMs = nowMs;

    const speedKmh = Math.max(0, Math.round(mpsToKmh(state.vLong)));
    this.setText(
      this.speedEl,
      state.isReversing ? String(Math.round(Math.abs(mpsToKmh(state.vLong)))) : String(speedKmh)
    );
    this.setText(
      this.gearEl,
      spec.isElectric ? (state.isReversing ? 'R' : 'D') : state.isReversing ? 'R' : String(state.gear)
    );
    this.setText(this.gearModeEl, spec.isElectric ? 'EV' : transmission === 'manual' ? 'M' : 'A');

    if (frame.mode === 'grandTour' || frame.mode === 'quickRace') {
      this.setText(this.posMainEl, String(frame.position));
      this.setText(this.posSubEl, `/${frame.totalRacers}`);
      this.setText(this.timerEl, formatRaceTime(frame.raceTimeSec));
      if (this.lastSubStatHidden !== true) {
        this.lastSubStatHidden = true;
        this.subStatEl.classList.add('hidden');
      }
    } else if (frame.mode === 'driftAttack') {
      this.setText(this.posMainEl, 'DRF');
      this.setText(this.posSubEl, `x${Math.max(1, frame.nearMissCombo)}`);
      this.setText(this.timerEl, `${Math.max(0, frame.modeTimerSec).toFixed(1)}s`);
      const totalDrf = Math.round(state.driftScoreTotal + state.driftScoreCurrent);
      this.setText(this.subStatEl, `${totalDrf.toLocaleString('en-US')} DRF PT`);
      if (this.lastSubStatHidden !== false) {
        this.lastSubStatHidden = false;
        this.subStatEl.classList.remove('hidden');
      }
    } else if (frame.mode === 'endless') {
      this.setText(this.posMainEl, `x${Math.max(1, frame.nearMissCombo)}`);
      this.setText(this.posSubEl, '');
      this.setText(this.timerEl, `${Math.round(frame.endlessScore).toLocaleString('en-US')} PT`);
      if (this.lastSubStatHidden !== true) {
        this.lastSubStatHidden = true;
        this.subStatEl.classList.add('hidden');
      }
    } else {
      this.setText(this.posMainEl, 'TT');
      this.setText(this.posSubEl, '');
      this.setText(this.timerEl, formatRaceTime(frame.raceTimeSec));
      const goldStr = frame.timeTrialGoldSec ? `GOLD ${formatRaceTime(frame.timeTrialGoldSec)}` : '';
      const ghostStr = frame.hasGhostReplay ? 'GHOST ON' : 'RECORDING GHOST';
      this.setText(this.subStatEl, goldStr ? `${goldStr} • ${ghostStr}` : ghostStr);
      if (this.lastSubStatHidden !== false) {
        this.lastSubStatHidden = false;
        this.subStatEl.classList.remove('hidden');
      }
    }

    const rpmRatio = clamp(state.rpm / spec.redlineRpm, 0, 1);
    this.setAttr(this.tachArcEl, 'stroke-dashoffset', (100 - rpmRatio * 100).toFixed(1));
    const tachColor = spec.isElectric
      ? '#2de2ff'
      : rpmRatio > 0.88
        ? '#ff3b5c'
        : rpmRatio > 0.72
          ? '#2de2ff'
          : '#ff9c2a';
    this.setAttr(this.tachArcEl, 'stroke', tachColor);

    let shiftKey = '';
    for (let i = 0; i < this.shiftDots.length; i++) {
      const thresh = 0.52 + i * 0.08;
      // 0 = off, 1 = green, 2 = amber, 3 = red, 4 = cyan
      shiftKey += rpmRatio < thresh ? '0' : spec.isElectric ? '4' : i >= 4 ? '3' : i >= 2 ? '2' : '1';
    }
    if (shiftKey !== this.lastShiftKey) {
      this.lastShiftKey = shiftKey;
      const suffix = ['', ' on-green', ' on-amber', ' on-red', ' on-cyan'];
      for (let i = 0; i < this.shiftDots.length; i++) {
        this.shiftDots[i].className = `shift-dot${suffix[Number(shiftKey[i])]}`;
      }
    }

    const nitroTransform = clamp(state.nitro, 0, 1).toFixed(3);
    if (nitroTransform !== this.lastNitroTransform) {
      this.lastNitroTransform = nitroTransform;
      this.nitroFillEl.style.transform = `scaleX(${nitroTransform})`;
    }
    this.setText(this.nitroPctEl, `${Math.round(clamp(state.nitro, 0, 1) * 100)}%`);

    const currentZone = track.findZoneAt(state.s);
    const nextZone = track.getNextZone(currentZone.id);
    let zoneTransform: string;
    if (frame.mode === 'endless') {
      this.setText(this.zoneNameEl, `${compactZoneName(currentZone.shortName).toUpperCase()} • ENDLESS`);
      this.setText(this.zoneDistEl, `${(state.distanceDrivenM / 1000).toFixed(2)} KM`);
      zoneTransform = clamp(state.s / Math.max(1, track.totalLength), 0, 1).toFixed(3);
    } else {
      const span = Math.max(1, frame.runFinishS - frame.runStartS);
      const progress = clamp((state.s - frame.runStartS) / span, 0, 1);
      const remainingKm = Math.max(0, (frame.runFinishS - state.s) / 1000);
      const curLabel = compactZoneName(currentZone.shortName).toUpperCase();
      const nxtLabel = nextZone ? compactZoneName(nextZone.shortName).toUpperCase() : 'FINISH';
      this.setText(this.zoneNameEl, `${curLabel} → ${nxtLabel}`);
      this.setText(this.zoneDistEl, `${remainingKm.toFixed(2)} KM`);
      zoneTransform = progress.toFixed(3);
    }
    if (zoneTransform !== this.lastZoneTransform) {
      this.lastZoneTransform = zoneTransform;
      this.zoneFillEl.style.transform = `scaleX(${zoneTransform})`;
    }

    const sample = track.getSample(
      state.s,
      this.sampleScratch ?? (this.sampleScratch = track.getSample(0))
    );
    const [mx, my] = this.mapScaleFn(sample.position.x, sample.position.z);
    this.setAttr(this.minimapCarEl, 'cx', mx.toFixed(1));
    this.setAttr(this.minimapCarEl, 'cy', my.toFixed(1));

    if (frame.rivalPositions.length > 0) {
      this.updateRivalDots(track, frame.rivalPositions);
    } else if (this.rivalPoolVisible > 0) {
      for (let i = 0; i < this.rivalPoolVisible; i++) {
        this.setAttr(this.rivalPool[i], 'display', 'none');
      }
      this.rivalPoolVisible = 0;
    }

    this.updateRadar(frame.radarDots, frame.radarDots.length > 0 && !frame.lookBack);

    if (this.lastRearHidden !== !frame.lookBack) {
      this.lastRearHidden = !frame.lookBack;
      this.rearBadgeEl.classList.toggle('hidden', !frame.lookBack);
    }
    if (this.lastRearActive !== frame.lookBack) {
      this.lastRearActive = frame.lookBack;
      this.rearBtn?.classList.toggle('active', frame.lookBack);
    }
    if (this.exploreBtn) {
      this.setText(this.exploreBtn, frame.onFoot ? 'ENTER' : 'EXIT');
      const active = frame.onFoot || frame.canEnterCar;
      if (this.lastExploreActive !== active) {
        this.lastExploreActive = active;
        this.exploreBtn.classList.toggle('active', active);
      }
    }
    const speedOpacity = !frame.onFoot && state.nitroActive ? '0.68' : !frame.onFoot && speedKmh > 255 ? '0.24' : '0';
    if (speedOpacity !== this.lastSpeedLinesOpacity) {
      this.lastSpeedLinesOpacity = speedOpacity;
      this.speedLinesEl.style.opacity = speedOpacity;
    }

    const pills: FeedbackPillSpec[] = [];
    if (frame.exploreHint) {
      pills.push({ text: frame.exploreHint, kind: 'nearmiss' });
    } else if (frame.onFoot && frame.canEnterCar) {
      pills.push({ text: 'F • ENTER CAR', kind: 'nearmiss' });
    } else if (frame.onFoot) {
      pills.push({ text: 'EXPLORE • DRAG SCREEN TO LOOK • Q/E', kind: '' });
    }
    if (nowMs < this.nearMissToastUntil && this.nearMissToast) {
      pills.push({ text: this.nearMissToast, kind: 'nearmiss' });
    }
    if (state.inSlipstream) pills.push({ text: 'SLIPSTREAM', kind: '' });
    if (state.nitroActive) pills.push({ text: 'NITRO OVERDRIVE', kind: '' });
    if (state.isDrifting && state.driftScoreCurrent >= 20) {
      pills.push({ text: `DRIFT +${Math.round(state.driftScoreCurrent)}`, kind: 'drift' });
    }
    if (frame.raceTimeSec - state.lastPerfectShiftTime < 1.3 && state.lastPerfectShiftTime > 0) {
      pills.push({ text: 'PERFECT SHIFT', kind: '' });
    }
    if (state.surface === 'shoulder' && speedKmh > 40) {
      pills.push({ text: 'SAND SHOULDER', kind: 'warning' });
    }
    if (frame.tiltNotice) {
      pills.push({ text: frame.tiltNotice, kind: 'warning' });
    }
    this.updateFeedback(pills);
  }
}
