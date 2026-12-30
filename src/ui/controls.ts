import type { ControlInput, ControlLayout } from '../core/types';
import { clamp } from '../utils/math';

export type NormalizedOrientationAngle = 0 | 90 | 180 | 270;

export const DIGITAL_STEER_ATTACK_RATE = 6.5;
export const DIGITAL_STEER_RELEASE_RATE = 8.0;
export const DIGITAL_STEER_REVERSE_RATE = 9.0;
export const TILT_DEADZONE = 0.06;
export const TILT_FULL_LOCK_DEG = 24;

export interface InputActionCallbacks {
  onCycleCamera(): void;
  onTogglePause(): void;
  onQuickRestart(): void;
  onToggleExplore(): void;
  onAnyGesture(): void;
  onTiltStatus?(message: string | null): void;
}

export function normalizeOrientationAngle(angle: number | null | undefined): NormalizedOrientationAngle {
  if (typeof angle !== 'number' || !Number.isFinite(angle)) return 0;
  const snapped = Math.round(angle / 90) * 90;
  const normalized = ((snapped % 360) + 360) % 360;
  return normalized as NormalizedOrientationAngle;
}

/**
 * Maps raw DeviceOrientation angles onto the screen's left/right tilt axis.
 * Portrait: gamma, upside-down portrait: -gamma, landscape: +/- beta.
 */
export function resolveTiltAxis(
  beta: number | null | undefined,
  gamma: number | null | undefined,
  orientationAngle: number | null | undefined
): number | null {
  const angle = normalizeOrientationAngle(orientationAngle);
  const hasBeta = typeof beta === 'number' && Number.isFinite(beta);
  const hasGamma = typeof gamma === 'number' && Number.isFinite(gamma);
  switch (angle) {
    case 90:
      return hasBeta ? (beta as number) : null;
    case 270:
      return hasBeta ? -(beta as number) : null;
    case 180:
      return hasGamma ? -(gamma as number) : null;
    default:
      return hasGamma ? (gamma as number) : null;
  }
}

/** Smoothly ramps keyboard/touch button steering toward -1, 0 or +1. */
export function stepDigitalSteer(
  current: number,
  left: boolean,
  right: boolean,
  dt: number,
  attackRate = DIGITAL_STEER_ATTACK_RATE,
  releaseRate = DIGITAL_STEER_RELEASE_RATE,
  reverseRate = DIGITAL_STEER_REVERSE_RATE
): number {
  const safeCurrent = Number.isFinite(current) ? clamp(current, -1, 1) : 0;
  const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 1 / 60;
  const target = (right ? 1 : 0) - (left ? 1 : 0);
  if (target === safeCurrent) return target;

  const reversing = target !== 0 && safeCurrent !== 0 && Math.sign(target) !== Math.sign(safeCurrent);
  const rate = target === 0 ? releaseRate : reversing ? reverseRate : attackRate;
  const delta = target - safeCurrent;
  const maxStep = rate * safeDt;
  if (Math.abs(delta) <= maxStep) return target;
  return clamp(safeCurrent + Math.sign(delta) * maxStep, -1, 1);
}

interface NativeMotionHandle {
  remove(): Promise<void>;
}

export class InputController {
  private readonly keys = new Set<string>();
  private readonly touchState = {
    left: false,
    right: false,
    gas: false,
    brake: false,
    drift: false,
    nitro: false,
    wheelSteer: 0,
  };
  private queuedShiftUp = false;
  private queuedShiftDown = false;
  private digitalSteer = 0;
  private tiltGamma = 0;
  private tiltZero = 0;
  private tiltActive = false;
  private tiltCalibrated = false;
  private orientationAngle: NormalizedOrientationAngle = 0;
  private layout: ControlLayout = 'buttons';
  private tiltSensitivity = 1.0;
  private readonly callbacks: InputActionCallbacks;

  private touchContainer: HTMLElement | null = null;
  private wheelRing: HTMLElement | null = null;
  private enterBtn: HTMLButtonElement | null = null;
  private explorerMode = false;
  private joyX = 0;
  private joyY = 0;
  private joyRun = false;
  private readonly isDesktopMouse: boolean;
  private showTouchOnDesktop = false;
  private motionHandle: NativeMotionHandle | null = null;
  private motionLoading = false;
  private readonly peekSnapshot: ControlInput = {
    steer: 0,
    throttle: 0,
    brake: 0,
    drift: false,
    nitro: false,
    lookBack: false,
    shiftUp: false,
    shiftDown: false,
  };

  constructor(callbacks: InputActionCallbacks) {
    this.callbacks = callbacks;
    this.orientationAngle = this.readOrientationAngle();
    const isTouchCapable =
      'ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth <= 1024;
    this.isDesktopMouse =
      !isTouchCapable &&
      window.matchMedia?.('(pointer: fine) and (hover: hover)').matches === true;
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    window.addEventListener('deviceorientation', this.handleOrientation);
    window.addEventListener('orientationchange', this.handleOrientationChange);
    window.screen?.orientation?.addEventListener?.('change', this.handleOrientationChange);
  }

  setLayout(layout: ControlLayout, sensitivity: number): void {
    this.layout = layout;
    this.tiltSensitivity = sensitivity;
    this.digitalSteer = 0;
    if (layout === 'tilt') {
      this.tiltCalibrated = false;
      this.requestTiltAccess();
    } else {
      this.tiltActive = false;
      this.detachNativeMotion();
      this.callbacks.onTiltStatus?.(null);
    }
    this.renderTouchControls();
  }

  calibrateTilt(): void {
    this.tiltZero = this.tiltGamma;
    this.tiltCalibrated = true;
  }

  mountTouchControls(parent: HTMLElement): void {
    this.touchContainer = document.createElement('div');
    this.touchContainer.className = 'touch-controls';
    if (this.isDesktopMouse) {
      this.touchContainer.classList.add('desktop-compact');
    }
    parent.appendChild(this.touchContainer);
    this.renderTouchControls();
  }

  setShowTouchOnDesktop(show: boolean): void {
    this.showTouchOnDesktop = show;
  }

  setTouchVisible(visible: boolean): void {
    if (!this.touchContainer) return;
    const allow = visible && (!this.isDesktopMouse || this.showTouchOnDesktop);
    this.touchContainer.classList.toggle('hidden', !allow);
  }

  setExplorerMode(active: boolean, canEnterCar: boolean): void {
    if (this.explorerMode !== active) {
      this.explorerMode = active;
      this.joyX = 0;
      this.joyY = 0;
      this.joyRun = false;
      this.touchState.left = false;
      this.touchState.right = false;
      this.touchState.gas = false;
      this.touchState.brake = false;
      this.touchState.drift = false;
      this.touchState.nitro = false;
      this.touchState.wheelSteer = 0;
      this.digitalSteer = 0;
      this.renderTouchControls();
    }
    if (this.enterBtn) {
      this.enterBtn.classList.toggle('ready', canEnterCar);
      this.enterBtn.disabled = !canEnterCar;
    }
  }

  readExplorerInput(): { forward: number; side: number; sprint: boolean } {
    const keyFwd = (this.keys.has('ArrowUp') || this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('ArrowDown') || this.keys.has('KeyS') ? 1 : 0);
    const keySide = (this.keys.has('ArrowRight') || this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('ArrowLeft') || this.keys.has('KeyA') ? 1 : 0);
    const keySprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const forward = Math.abs(this.joyY) > 0.08 ? this.joyY : keyFwd;
    const side = Math.abs(this.joyX) > 0.08 ? this.joyX : keySide;
    return {
      forward: clamp(forward, -1, 1),
      side: clamp(side, -1, 1),
      sprint: keySprint || this.joyRun,
    };
  }

  /**
   * Samples controls for a fixed simulation step and consumes queued one-shot actions
   * (manual shift up/down). Call this from the fixed tick only.
   */
  readInput(fixedDt = 1 / 60): ControlInput {
    this.digitalSteer = stepDigitalSteer(
      this.digitalSteer,
      this.isDigitalLeftHeld(),
      this.isDigitalRightHeld(),
      fixedDt
    );
    const input = this.buildInput();
    this.queuedShiftUp = false;
    this.queuedShiftDown = false;
    return input;
  }

  /**
   * Non-consuming snapshot for render-side smoothing, audio and HUD state.
   * Continuous inputs are live; queued shift edges remain queued for the next fixed tick.
   */
  peekInput(): ControlInput {
    return this.buildInput(this.peekSnapshot);
  }

  private isDigitalLeftHeld(): boolean {
    return this.keys.has('ArrowLeft') || this.keys.has('KeyA') || this.touchState.left;
  }

  private isDigitalRightHeld(): boolean {
    return this.keys.has('ArrowRight') || this.keys.has('KeyD') || this.touchState.right;
  }

  private buildInput(out?: ControlInput): ControlInput {
    const keyLeft = this.keys.has('ArrowLeft') || this.keys.has('KeyA');
    const keyRight = this.keys.has('ArrowRight') || this.keys.has('KeyD');
    const keyGas = this.keys.has('ArrowUp') || this.keys.has('KeyW');
    const keyBrake = this.keys.has('ArrowDown') || this.keys.has('KeyS');
    const keyDrift = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const keyNitro = this.keys.has('Space');
    const keyLookBack = this.keys.has('KeyB');

    const leftHeld = keyLeft || this.touchState.left;
    const rightHeld = keyRight || this.touchState.right;
    const tiltDriving = this.layout === 'tilt' && this.tiltActive && !leftHeld && !rightHeld;

    let steer = 0;
    if (this.layout === 'wheel' && Math.abs(this.touchState.wheelSteer) > 0.01) {
      steer = clamp(this.touchState.wheelSteer, -1, 1);
    } else if (tiltDriving) {
      const relative = this.tiltGamma - this.tiltZero;
      steer = clamp((relative / TILT_FULL_LOCK_DEG) * this.tiltSensitivity, -1, 1);
      if (Math.abs(steer) < TILT_DEADZONE) steer = 0;
    } else {
      steer = this.digitalSteer;
    }

    const target =
      out ??
      ({
        steer: 0,
        throttle: 0,
        brake: 0,
        drift: false,
        nitro: false,
        lookBack: false,
        shiftUp: false,
        shiftDown: false,
      } satisfies ControlInput);

    target.steer = steer;
    target.throttle = keyGas || this.touchState.gas ? 1 : 0;
    target.brake = keyBrake || this.touchState.brake ? 1 : 0;
    target.drift = keyDrift || this.touchState.drift;
    target.nitro = keyNitro || this.touchState.nitro;
    target.lookBack = keyLookBack || this.lookBackHeld;
    target.shiftUp = this.queuedShiftUp;
    target.shiftDown = this.queuedShiftDown;
    return target;
  }

  private lookBackHeld = false;

  setLookBackHeld(held: boolean): void {
    this.lookBackHeld = held;
  }

  private renderTouchControls(): void {
    if (!this.touchContainer) return;
    this.touchContainer.innerHTML = '';
    this.wheelRing = null;
    this.enterBtn = null;

    if (this.explorerMode) {
      this.renderExplorerControls();
      return;
    }

    const leftZone = document.createElement('div');
    leftZone.className = 'touch-left';

    if (this.layout === 'wheel') {
      const wheelPad = document.createElement('div');
      wheelPad.className = 'wheel-pad interactive';
      const ring = document.createElement('div');
      ring.className = 'wheel-ring';
      wheelPad.appendChild(ring);
      this.wheelRing = ring;

      let activePointer: number | null = null;
      let startX = 0;
      const updateWheel = (clientX: number): void => {
        const val = clamp((clientX - startX) / 52, -1, 1);
        this.touchState.wheelSteer = val;
        if (this.wheelRing) {
          this.wheelRing.style.transform = `rotate(${val * 68}deg)`;
        }
      };

      wheelPad.addEventListener('pointerdown', (e) => {
        this.callbacks.onAnyGesture();
        activePointer = e.pointerId;
        startX = e.clientX;
        try {
          wheelPad.setPointerCapture(e.pointerId);
        } catch {
          // Synthetic pointer events without an active pointer ID do not support capture.
        }
        updateWheel(e.clientX);
      });
      wheelPad.addEventListener('pointermove', (e) => {
        if (activePointer === e.pointerId) updateWheel(e.clientX);
      });
      const releaseWheel = (e?: PointerEvent): void => {
        if (e && activePointer !== null && e.pointerId !== activePointer) return;
        activePointer = null;
        this.touchState.wheelSteer = 0;
        if (this.wheelRing) this.wheelRing.style.transform = 'rotate(0deg)';
      };
      wheelPad.addEventListener('pointerup', releaseWheel);
      wheelPad.addEventListener('pointercancel', releaseWheel);
      wheelPad.addEventListener('lostpointercapture', releaseWheel);
      leftZone.appendChild(wheelPad);
    } else if (this.layout === 'buttons') {
      leftZone.appendChild(this.makeHoldButton('◀', 'touch-btn', 'left'));
      leftZone.appendChild(this.makeHoldButton('▶', 'touch-btn', 'right'));
    } else {
      const calBtn = document.createElement('button');
      calBtn.type = 'button';
      calBtn.className = 'touch-btn interactive';
      calBtn.textContent = 'ZERO';
      calBtn.addEventListener('click', () => this.calibrateTilt());
      leftZone.appendChild(calBtn);
    }

    const rightZone = document.createElement('div');
    rightZone.className = 'touch-right';
    rightZone.appendChild(this.makeHoldButton('BRK', 'touch-btn brake', 'brake'));
    rightZone.appendChild(this.makeHoldButton('DRF', 'touch-btn drift', 'drift'));
    rightZone.appendChild(this.makeHoldButton('NOS', 'touch-btn nitro', 'nitro'));
    rightZone.appendChild(this.makeHoldButton('GAS', 'touch-btn gas', 'gas'));

    this.touchContainer.appendChild(leftZone);
    this.touchContainer.appendChild(rightZone);
  }

  private renderExplorerControls(): void {
    if (!this.touchContainer) return;

    const leftZone = document.createElement('div');
    leftZone.className = 'touch-left';

    const joyBase = document.createElement('div');
    joyBase.className = 'explorer-joy-base interactive';
    joyBase.setAttribute('aria-label', 'Walk joystick');
    const joyKnob = document.createElement('div');
    joyKnob.className = 'explorer-joy-knob';
    joyBase.appendChild(joyKnob);

    let joyPointerId: number | null = null;
    let centerX = 0;
    let centerY = 0;
    const maxRadius = 42;

    const updateStick = (clientX: number, clientY: number): void => {
      const dx = clientX - centerX;
      const dy = clientY - centerY;
      const dist = Math.hypot(dx, dy);
      const scale = dist > maxRadius ? maxRadius / dist : 1;
      const clampedX = dx * scale;
      const clampedY = dy * scale;
      joyKnob.style.transform = `translate(${clampedX}px, ${clampedY}px)`;
      this.joyX = clampedX / maxRadius;
      this.joyY = -clampedY / maxRadius;
    };

    const releaseStick = (e?: PointerEvent): void => {
      if (e && joyPointerId !== null && e.pointerId !== joyPointerId) return;
      joyPointerId = null;
      this.joyX = 0;
      this.joyY = 0;
      joyKnob.style.transform = 'translate(0px, 0px)';
      joyBase.classList.remove('active');
    };

    joyBase.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.callbacks.onAnyGesture();
      const rect = joyBase.getBoundingClientRect();
      centerX = rect.left + rect.width * 0.5;
      centerY = rect.top + rect.height * 0.5;
      joyPointerId = e.pointerId;
      joyBase.classList.add('active');
      try {
        joyBase.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic pointer events without an active pointer ID do not support capture.
      }
      updateStick(e.clientX, e.clientY);
    });
    joyBase.addEventListener('pointermove', (e) => {
      if (joyPointerId === e.pointerId) {
        e.preventDefault();
        updateStick(e.clientX, e.clientY);
      }
    });
    joyBase.addEventListener('pointerup', releaseStick);
    joyBase.addEventListener('pointercancel', releaseStick);
    joyBase.addEventListener('lostpointercapture', releaseStick);
    leftZone.appendChild(joyBase);

    const rightZone = document.createElement('div');
    rightZone.className = 'touch-right explorer-actions';

    const runBtn = document.createElement('button');
    runBtn.type = 'button';
    runBtn.className = 'touch-btn drift interactive';
    runBtn.textContent = 'RUN';
    runBtn.setAttribute('aria-label', 'Sprint');
    const setRun = (down: boolean): void => {
      this.joyRun = down;
      runBtn.classList.toggle('pressed', down);
    };
    runBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.callbacks.onAnyGesture();
      try {
        runBtn.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic pointer events without an active pointer ID do not support capture.
      }
      setRun(true);
    });
    runBtn.addEventListener('pointerup', () => setRun(false));
    runBtn.addEventListener('pointercancel', () => setRun(false));
    runBtn.addEventListener('lostpointercapture', () => setRun(false));

    const enterBtn = document.createElement('button');
    enterBtn.type = 'button';
    enterBtn.className = 'touch-btn explorer-enter-btn interactive';
    enterBtn.textContent = 'ENTER';
    enterBtn.setAttribute('aria-label', 'Enter car');
    enterBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onAnyGesture();
      this.callbacks.onToggleExplore();
    });
    this.enterBtn = enterBtn;

    rightZone.appendChild(runBtn);
    rightZone.appendChild(enterBtn);
    this.touchContainer.appendChild(leftZone);
    this.touchContainer.appendChild(rightZone);
  }

  private makeHoldButton(
    label: string,
    className: string,
    field: 'left' | 'right' | 'gas' | 'brake' | 'drift' | 'nitro'
  ): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `${className} interactive`;
    btn.textContent = label;
    btn.setAttribute('aria-label', field);

    const setDown = (down: boolean): void => {
      this.touchState[field] = down;
      btn.classList.toggle('pressed', down);
    };

    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.callbacks.onAnyGesture();
      try {
        btn.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic pointer events without an active pointer ID do not support capture.
      }
      setDown(true);
    });
    btn.addEventListener('pointerup', () => setDown(false));
    btn.addEventListener('pointercancel', () => setDown(false));
    btn.addEventListener('lostpointercapture', () => setDown(false));
    return btn;
  }

  private readOrientationAngle(): NormalizedOrientationAngle {
    const screenOrientation = window.screen?.orientation;
    if (screenOrientation && typeof screenOrientation.angle === 'number') {
      return normalizeOrientationAngle(screenOrientation.angle);
    }
    const legacy = (window as Window & { orientation?: number }).orientation;
    if (typeof legacy === 'number') {
      return normalizeOrientationAngle(legacy);
    }
    return normalizeOrientationAngle(window.innerWidth > window.innerHeight ? 90 : 0);
  }

  private applyTiltReading(beta: number | null | undefined, gamma: number | null | undefined): void {
    const value = resolveTiltAxis(beta, gamma, this.orientationAngle);
    if (value === null || !Number.isFinite(value)) return;
    this.tiltGamma = value;
    if (!this.tiltCalibrated) {
      this.tiltZero = value;
      this.tiltCalibrated = true;
    }
  }

  private attachNativeMotionIfAvailable(): void {
    if (this.motionHandle || this.motionLoading || typeof window === 'undefined') return;
    const nativeWindow = window as Window & {
      Capacitor?: { isNativePlatform?: () => boolean };
      androidBridge?: unknown;
    };
    const isNative =
      nativeWindow.Capacitor?.isNativePlatform?.() === true ||
      typeof nativeWindow.androidBridge !== 'undefined';
    if (!isNative) return;

    this.motionLoading = true;
    void (async () => {
      try {
        const { Motion } = await import('@capacitor/motion');
        if (this.layout !== 'tilt') return;
        const handle = await Motion.addListener('orientation', (event) => {
          const reading = event as unknown as { beta?: number; gamma?: number };
          this.applyTiltReading(reading.beta, reading.gamma);
        });
        if (this.layout !== 'tilt' || this.motionHandle) {
          await handle.remove().catch(() => undefined);
          return;
        }
        this.motionHandle = handle;
      } catch {
        // Web deviceorientation listener remains the fallback motion source.
      } finally {
        this.motionLoading = false;
      }
    })();
  }

  private detachNativeMotion(): void {
    const handle = this.motionHandle;
    this.motionHandle = null;
    if (handle) void handle.remove().catch(() => undefined);
  }

  private requestTiltAccess(): void {
    const orient = (window as unknown as { DeviceOrientationEvent?: { requestPermission?: () => Promise<'granted' | 'denied'> } })
      .DeviceOrientationEvent;
    if (!orient) {
      this.tiltActive = false;
      this.detachNativeMotion();
      this.callbacks.onTiltStatus?.('Gyroscope unavailable on this device — use Buttons/Wheel.');
      return;
    }
    const activate = (): void => {
      this.tiltActive = true;
      this.tiltCalibrated = false;
      this.attachNativeMotionIfAvailable();
      this.callbacks.onTiltStatus?.(null);
    };
    if (typeof orient.requestPermission === 'function') {
      orient
        .requestPermission()
        .then((res) => {
          if (res === 'granted') {
            activate();
          } else {
            this.tiltActive = false;
            this.detachNativeMotion();
            this.callbacks.onTiltStatus?.('Motion permission denied — switch to Buttons/Wheel.');
          }
        })
        .catch(() => {
          this.tiltActive = false;
          this.detachNativeMotion();
          this.callbacks.onTiltStatus?.('Motion permission blocked — switch to Buttons/Wheel.');
        });
    } else {
      activate();
    }
  }

  private readonly handleOrientation = (event: DeviceOrientationEvent): void => {
    this.applyTiltReading(event.beta, event.gamma);
  };

  private readonly handleOrientationChange = (): void => {
    this.orientationAngle = this.readOrientationAngle();
    this.tiltGamma = 0;
    this.tiltZero = 0;
    this.tiltCalibrated = false;
    this.digitalSteer = 0;
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) {
      event.preventDefault();
    }
    this.callbacks.onAnyGesture();

    if (!event.repeat) {
      if (event.code === 'KeyC') this.callbacks.onCycleCamera();
      if (event.code === 'KeyP' || event.code === 'Escape') this.callbacks.onTogglePause();
      if (event.code === 'KeyR') this.callbacks.onQuickRestart();
      if (event.code === 'KeyE') this.queuedShiftUp = true;
      if (event.code === 'KeyQ') this.queuedShiftDown = true;
      if (event.code === 'KeyF') this.callbacks.onToggleExplore();
    }
    this.keys.add(event.code);
  };

  isKeyHeld(code: string): boolean {
    return this.keys.has(code);
  }

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.code);
  };

  resetInputs(): void {
    this.handleWindowBlur();
  }

  private clearPressedVisuals(): void {
    if (!this.touchContainer) return;
    this.touchContainer.querySelectorAll('.pressed, .active').forEach((node) => {
      node.classList.remove('pressed', 'active');
    });
    const wheelRing = this.touchContainer.querySelector('.wheel-ring') as HTMLElement | null;
    if (wheelRing) wheelRing.style.transform = 'rotate(0deg)';
    const joyKnob = this.touchContainer.querySelector('.explorer-joy-knob') as HTMLElement | null;
    if (joyKnob) joyKnob.style.transform = 'translate(0px, 0px)';
  }

  private readonly handleWindowBlur = (): void => {
    this.keys.clear();
    this.queuedShiftUp = false;
    this.queuedShiftDown = false;
    this.lookBackHeld = false;
    this.digitalSteer = 0;
    this.touchState.left = false;
    this.touchState.right = false;
    this.touchState.gas = false;
    this.touchState.brake = false;
    this.touchState.drift = false;
    this.touchState.nitro = false;
    this.touchState.wheelSteer = 0;
    this.joyX = 0;
    this.joyY = 0;
    this.joyRun = false;
    this.clearPressedVisuals();
  };

  dispose(): void {
    this.detachNativeMotion();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    window.removeEventListener('deviceorientation', this.handleOrientation);
    window.removeEventListener('orientationchange', this.handleOrientationChange);
    window.screen?.orientation?.removeEventListener?.('change', this.handleOrientationChange);
    this.touchContainer?.remove();
  }
}
