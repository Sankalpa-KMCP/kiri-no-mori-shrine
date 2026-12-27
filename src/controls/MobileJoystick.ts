import { clamp } from '../utils/Noise';

export interface MobileJoystickCallbacks {
  onChange: (forward: number, right: number, sprint: boolean) => void;
  onFirstTouch?: () => void;
}

/**
 * AAA-style floating analog virtual joystick built on native Touch Events
 * (with mouse fallback) for zero-lag iOS Safari & Android multi-touch reliability.
 *
 * - Entire bottom-left quadrant activates the joystick so thumbs never miss.
 * - Dynamically centers under your thumb on touch and returns smoothly on release.
 * - Remaps coordinates accurately in both native landscape and 90° CW CSS-rotated portrait mode.
 * - Tracks its own touch identifier on window so left-thumb movement and right-thumb camera look
 *   work simultaneously without interference.
 */
export class MobileJoystick {
  private readonly zone: HTMLElement;
  private readonly base: HTMLElement;
  private readonly knob: HTMLElement;
  private readonly callbacks: MobileJoystickCallbacks;

  private readonly maxRadius = 42;
  private readonly deadzone = 0.08;
  private readonly sprintThreshold = 0.84;

  private activeTouchId: number | null = null;
  private mouseActive = false;
  private originLocalX = 0;
  private originLocalY = 0;

  constructor(
    zone: HTMLElement,
    base: HTMLElement,
    knob: HTMLElement,
    callbacks: MobileJoystickCallbacks
  ) {
    this.zone = zone;
    this.base = base;
    this.knob = knob;
    this.callbacks = callbacks;

    this.bindEvents();
  }

  private isPortraitRotated(): boolean {
    return window.innerHeight > window.innerWidth && window.innerWidth <= 900;
  }

  private clientToZoneLocal(clientX: number, clientY: number): { x: number; y: number; w: number; h: number } {
    const rect = this.zone.getBoundingClientRect();
    if (this.isPortraitRotated()) {
      // #app is rotated 90° CW: local +X is screen +Y, local +Y is screen -X
      return {
        x: clientY - rect.top,
        y: rect.right - clientX,
        w: rect.height,
        h: rect.width,
      };
    }
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
      w: rect.width,
      h: rect.height,
    };
  }

  private startAt(clientX: number, clientY: number): void {
    this.callbacks.onFirstTouch?.();
    const local = this.clientToZoneLocal(clientX, clientY);
    const pad = 62;
    this.originLocalX = clamp(local.x, pad, Math.max(pad, local.w - pad));
    this.originLocalY = clamp(local.y, pad, Math.max(pad, local.h - pad));

    this.base.classList.add('active');
    this.base.style.left = `${this.originLocalX}px`;
    this.base.style.top = `${this.originLocalY}px`;
    this.base.style.bottom = 'auto';
    this.knob.style.transition = 'none';

    this.moveTo(clientX, clientY);
  }

  private moveTo(clientX: number, clientY: number): void {
    const local = this.clientToZoneLocal(clientX, clientY);
    const dx = local.x - this.originLocalX;
    const dy = local.y - this.originLocalY;

    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, this.maxRadius);
    const angle = Math.atan2(dy, dx);
    const kx = Math.cos(angle) * clamped;
    const ky = Math.sin(angle) * clamped;

    this.knob.style.transform = `translate3d(${kx}px, ${ky}px, 0)`;

    const norm = clamped / this.maxRadius;
    if (norm < this.deadzone) {
      this.base.classList.remove('sprinting');
      this.callbacks.onChange(0, 0, false);
      return;
    }

    // Smooth response curve: gentle slow walk near center, brisk walk/sprint toward rim
    const scaled = (norm - this.deadzone) / (1 - this.deadzone);
    const curved = Math.pow(scaled, 1.25);
    const dirX = Math.cos(angle);
    const dirY = Math.sin(angle);

    const right = dirX * curved;
    const forward = -dirY * curved;
    const sprint = norm >= this.sprintThreshold;

    this.base.classList.toggle('sprinting', sprint);
    this.callbacks.onChange(forward, right, sprint);
  }

  private reset(): void {
    this.activeTouchId = null;
    this.mouseActive = false;
    this.base.classList.remove('active', 'sprinting');
    this.base.style.left = '';
    this.base.style.top = '';
    this.base.style.bottom = '';
    this.knob.style.transition = 'transform 0.16s cubic-bezier(0.22, 1, 0.36, 1)';
    this.knob.style.transform = 'translate3d(0px, 0px, 0)';
    this.callbacks.onChange(0, 0, false);
  }

  private onTouchStart = (e: TouchEvent) => {
    if (this.activeTouchId !== null) return;
    const touch = e.changedTouches[0];
    if (!touch) return;
    e.preventDefault();
    e.stopPropagation();
    this.activeTouchId = touch.identifier;
    this.startAt(touch.clientX, touch.clientY);
  };

  private onTouchMove = (e: TouchEvent) => {
    if (this.activeTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === this.activeTouchId) {
        e.preventDefault();
        this.moveTo(t.clientX, t.clientY);
        break;
      }
    }
  };

  private onTouchEnd = (e: TouchEvent) => {
    if (this.activeTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === this.activeTouchId) {
        this.reset();
        break;
      }
    }
  };

  private onMouseDown = (e: MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    this.mouseActive = true;
    this.startAt(e.clientX, e.clientY);
  };

  private onMouseMove = (e: MouseEvent) => {
    if (!this.mouseActive) return;
    e.preventDefault();
    this.moveTo(e.clientX, e.clientY);
  };

  private onMouseUp = () => {
    if (!this.mouseActive) return;
    this.reset();
  };

  private bindEvents(): void {
    this.zone.addEventListener('touchstart', this.onTouchStart, { passive: false });
    window.addEventListener('touchmove', this.onTouchMove, { passive: false });
    window.addEventListener('touchend', this.onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', this.onTouchEnd, { passive: true });

    this.zone.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
  }

  dispose(): void {
    this.zone.removeEventListener('touchstart', this.onTouchStart);
    window.removeEventListener('touchmove', this.onTouchMove);
    window.removeEventListener('touchend', this.onTouchEnd);
    window.removeEventListener('touchcancel', this.onTouchEnd);

    this.zone.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
  }
}
