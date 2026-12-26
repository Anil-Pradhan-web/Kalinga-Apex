import type { ControlInput, ControlLayout } from '../core/types';
import { clamp } from '../utils/math';

export interface InputActionCallbacks {
  onCycleCamera(): void;
  onTogglePause(): void;
  onQuickRestart(): void;
  onToggleExplore(): void;
  onAnyGesture(): void;
  onTiltStatus?(message: string | null): void;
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
  private tiltGamma = 0;
  private tiltZero = 0;
  private tiltActive = false;
  private layout: ControlLayout = 'buttons';
  private tiltSensitivity = 1.0;
  private readonly callbacks: InputActionCallbacks;

  private touchContainer: HTMLElement | null = null;
  private wheelRing: HTMLElement | null = null;
  private readonly isDesktopMouse: boolean;
  private showTouchOnDesktop = false;

  constructor(callbacks: InputActionCallbacks) {
    this.callbacks = callbacks;
    const isTouchCapable =
      'ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth <= 1024;
    this.isDesktopMouse =
      !isTouchCapable &&
      window.matchMedia?.('(pointer: fine) and (hover: hover)').matches === true;
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    window.addEventListener('deviceorientation', this.handleOrientation);
  }

  setLayout(layout: ControlLayout, sensitivity: number): void {
    this.layout = layout;
    this.tiltSensitivity = sensitivity;
    if (layout === 'tilt') {
      this.requestTiltAccess();
    } else {
      this.tiltActive = false;
      this.callbacks.onTiltStatus?.(null);
    }
    this.renderTouchControls();
  }

  calibrateTilt(): void {
    this.tiltZero = this.tiltGamma;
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

  readInput(): ControlInput {
    const keyLeft = this.keys.has('ArrowLeft') || this.keys.has('KeyA');
    const keyRight = this.keys.has('ArrowRight') || this.keys.has('KeyD');
    const keyGas = this.keys.has('ArrowUp') || this.keys.has('KeyW');
    const keyBrake = this.keys.has('ArrowDown') || this.keys.has('KeyS');
    const keyDrift = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const keyNitro = this.keys.has('Space');
    const keyLookBack = this.keys.has('KeyB');

    let steer = 0;
    if (keyLeft || this.touchState.left) steer -= 1;
    if (keyRight || this.touchState.right) steer += 1;

    if (this.layout === 'wheel' && Math.abs(this.touchState.wheelSteer) > 0.01) {
      steer = clamp(this.touchState.wheelSteer, -1, 1);
    } else if (this.layout === 'tilt' && this.tiltActive && steer === 0) {
      const relative = this.tiltGamma - this.tiltZero;
      steer = clamp((relative / 24) * this.tiltSensitivity, -1, 1);
      if (Math.abs(steer) < 0.06) steer = 0;
    }

    const input: ControlInput = {
      steer,
      throttle: keyGas || this.touchState.gas ? 1 : 0,
      brake: keyBrake || this.touchState.brake ? 1 : 0,
      drift: keyDrift || this.touchState.drift,
      nitro: keyNitro || this.touchState.nitro,
      lookBack: keyLookBack || this.lookBackHeld,
      shiftUp: this.queuedShiftUp,
      shiftDown: this.queuedShiftDown,
    };

    this.queuedShiftUp = false;
    this.queuedShiftDown = false;
    return input;
  }

  private lookBackHeld = false;

  setLookBackHeld(held: boolean): void {
    this.lookBackHeld = held;
  }

  private renderTouchControls(): void {
    if (!this.touchContainer) return;
    this.touchContainer.innerHTML = '';
    this.wheelRing = null;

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
      const releaseWheel = (): void => {
        activePointer = null;
        this.touchState.wheelSteer = 0;
        if (this.wheelRing) this.wheelRing.style.transform = 'rotate(0deg)';
      };
      wheelPad.addEventListener('pointerup', releaseWheel);
      wheelPad.addEventListener('pointercancel', releaseWheel);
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

  private requestTiltAccess(): void {
    const orient = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (!orient) {
      this.tiltActive = false;
      this.callbacks.onTiltStatus?.('Gyroscope unavailable on this device — use Buttons/Wheel.');
      return;
    }
    if (typeof orient.requestPermission === 'function') {
      orient
        .requestPermission()
        .then((res) => {
          this.tiltActive = res === 'granted';
          this.callbacks.onTiltStatus?.(
            res === 'granted' ? null : 'Motion permission denied — switch to Buttons/Wheel.'
          );
        })
        .catch(() => {
          this.tiltActive = false;
          this.callbacks.onTiltStatus?.('Motion permission blocked — switch to Buttons/Wheel.');
        });
    } else {
      this.tiltActive = true;
      this.callbacks.onTiltStatus?.(null);
    }
  }

  private readonly handleOrientation = (event: DeviceOrientationEvent): void => {
    if (typeof event.beta === 'number' && typeof event.gamma === 'number') {
      const isLandscapeRight = window.screen.orientation?.angle === 90;
      const tiltValue = isLandscapeRight ? event.beta : -event.beta;
      this.tiltGamma = Number.isFinite(tiltValue) ? tiltValue : event.gamma;
    }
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

  private readonly handleWindowBlur = (): void => {
    this.keys.clear();
    this.touchState.left = false;
    this.touchState.right = false;
    this.touchState.gas = false;
    this.touchState.brake = false;
    this.touchState.drift = false;
    this.touchState.nitro = false;
    this.touchState.wheelSteer = 0;
  };

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    window.removeEventListener('deviceorientation', this.handleOrientation);
    this.touchContainer?.remove();
  }
}
