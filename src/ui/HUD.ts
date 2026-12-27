import { CameraMode, QualityPreset, TimeOfDay, ViewpointId } from '../types';

export interface HUDCallbacks {
  onTimeOfDay: (tod: TimeOfDay) => void;
  onViewpoint: (view: ViewpointId) => void;
  onMode: (mode: CameraMode) => void;
  onQuality: (quality: QualityPreset) => void;
  onBloomToggle: (enabled: boolean) => void;
  onAOToggle: (enabled: boolean) => void;
  onAudioToggle: () => boolean;
  onDoorToggle?: () => void;
}

export class HUDController {
  private readonly hudEl = document.getElementById('hud')!;
  private readonly restoreEl = document.getElementById('hud-restore')!;
  private readonly crosshairEl = document.getElementById('crosshair')!;
  private readonly pointerHintEl = document.getElementById('pointer-hint')!;
  private readonly audioBtn = document.getElementById('btn-audio')!;
  private readonly audioLabel = document.getElementById('audio-label')!;
  private readonly bloomToggle = document.getElementById('toggle-bloom') as HTMLInputElement;
  private readonly aoToggle = document.getElementById('toggle-ao') as HTMLInputElement;

  private collapsed = false;

  constructor(private readonly callbacks: HUDCallbacks) {
    this.bindUI();
    this.bindHotkeys();
  }

  private bindUI(): void {
    // Time-of-Day buttons
    const todContainer = document.getElementById('tod-controls')!;
    todContainer.querySelectorAll<HTMLButtonElement>('button[data-tod]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tod = btn.dataset.tod as TimeOfDay;
        this.setActiveTimeOfDay(tod);
        this.callbacks.onTimeOfDay(tod);
      });
    });

    // Viewpoint buttons
    const viewContainer = document.getElementById('viewpoint-controls')!;
    viewContainer.querySelectorAll<HTMLButtonElement>('button[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const view = btn.dataset.view as ViewpointId;
        this.setActiveViewpoint(view);
        this.callbacks.onViewpoint(view);
      });
    });

    // Mode buttons
    const modeContainer = document.getElementById('mode-controls')!;
    modeContainer.querySelectorAll<HTMLButtonElement>('button[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.mode as CameraMode;
        this.setActiveMode(mode);
        this.callbacks.onMode(mode);
      });
    });

    // Quality buttons
    const qualityContainer = document.getElementById('quality-controls')!;
    qualityContainer.querySelectorAll<HTMLButtonElement>('button[data-quality]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = btn.dataset.quality as QualityPreset;
        this.setActiveQuality(q);
        this.callbacks.onQuality(q);
      });
    });

    // Post-processing checkboxes
    this.bloomToggle.addEventListener('change', () => {
      this.callbacks.onBloomToggle(this.bloomToggle.checked);
    });
    this.aoToggle.addEventListener('change', () => {
      this.callbacks.onAOToggle(this.aoToggle.checked);
    });

    // Audio toggle
    this.audioBtn.addEventListener('click', () => {
      const enabled = this.callbacks.onAudioToggle();
      this.setAudioState(enabled);
    });

    // Collapse / restore HUD
    document.getElementById('btn-hud-collapse')!.addEventListener('click', () => {
      this.setCollapsed(true);
    });
    this.restoreEl.addEventListener('click', () => {
      this.setCollapsed(false);
    });
  }

  private bindHotkeys(): void {
    const viewKeys: Record<string, ViewpointId> = {
      Digit1: 'village',
      Digit2: 'entrance',
      Digit3: 'bridge',
      Digit4: 'steps',
      Digit5: 'courtyard',
      Digit6: 'waterfall',
      Digit7: 'hermitage',
      Digit8: 'treasure',
      Digit9: 'pagoda',
      Digit0: 'honden',
    };

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      const k = e.key.toLowerCase();
      if (e.code === 'KeyH' || k === 'h') {
        this.setCollapsed(!this.collapsed);
      } else if (e.code === 'KeyE' || k === 'e') {
        this.callbacks.onDoorToggle?.();
      } else if (e.code === 'KeyF' || k === 'f') {
        const currentMode = document.querySelector<HTMLButtonElement>(
          '#mode-controls button.active'
        )?.dataset.mode as CameraMode;
        const next: CameraMode = currentMode === 'walk' ? 'fly' : 'walk';
        this.setActiveMode(next);
        this.callbacks.onMode(next);
      } else if (e.code === 'KeyM' || k === 'm') {
        const enabled = this.callbacks.onAudioToggle();
        this.setAudioState(enabled);
      } else if (viewKeys[e.code]) {
        const v = viewKeys[e.code];
        this.setActiveViewpoint(v);
        this.callbacks.onViewpoint(v);
      }
    });
  }

  setCollapsed(collapsed: boolean): void {
    this.collapsed = collapsed;
    this.hudEl.classList.toggle('collapsed', collapsed);
    this.restoreEl.classList.toggle('hidden', !collapsed);
    document.getElementById('location-badge')?.classList.toggle('hidden', collapsed);
  }

  setPointerLocked(locked: boolean): void {
    this.crosshairEl.classList.toggle('hidden', !locked);
    this.pointerHintEl.classList.toggle('hidden', locked || this.collapsed);
  }

  setActiveTimeOfDay(tod: TimeOfDay): void {
    document
      .querySelectorAll<HTMLButtonElement>('#tod-controls button')
      .forEach((b) => b.classList.toggle('active', b.dataset.tod === tod));
  }

  setActiveViewpoint(view: ViewpointId): void {
    document
      .querySelectorAll<HTMLButtonElement>('#viewpoint-controls button')
      .forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  }

  setActiveMode(mode: CameraMode): void {
    document
      .querySelectorAll<HTMLButtonElement>('#mode-controls button')
      .forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  }

  setActiveQuality(quality: QualityPreset): void {
    document
      .querySelectorAll<HTMLButtonElement>('#quality-controls button')
      .forEach((b) => b.classList.toggle('active', b.dataset.quality === quality));
  }

  setAudioState(enabled: boolean): void {
    this.audioBtn.classList.toggle('active', enabled);
    this.audioLabel.textContent = enabled ? 'Sound On' : 'Sound Off';
  }

  setBloomChecked(checked: boolean): void {
    this.bloomToggle.checked = checked;
  }

  setAOChecked(checked: boolean): void {
    this.aoToggle.checked = checked;
  }
}
