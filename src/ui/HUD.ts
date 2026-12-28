import { CameraMode, QualityPreset, SeasonType, TimeOfDay, ViewpointId, WeatherType } from '../types';

export interface HUDCallbacks {
  onTimeOfDay: (tod: TimeOfDay) => void;
  onSeason?: (season: SeasonType) => void;
  onWeather?: (weather: WeatherType) => void;
  onDayCycleToggle?: (enabled: boolean) => void;
  onTimeHoursChange?: (hours: number) => void;
  onViewpoint: (view: ViewpointId) => void;
  onMode: (mode: CameraMode) => void;
  onQuality: (quality: QualityPreset) => void;
  onBloomToggle: (enabled: boolean) => void;
  onAdaptiveToggle: (enabled: boolean) => void;
  onDiagnosticsToggle: () => boolean;
  onAudioToggle: () => boolean;
  onDoorToggle?: () => void;
  onMapToggle?: () => void;
  onTransportToggle?: () => void;
  onPerspectiveToggle?: () => void;
  onTalkNpc?: () => void;
  onCloseDialogue?: () => void;
  onSaveProgress?: () => void;
  onResetProgress?: () => void;
}

export class HUDController {
  private readonly hudEl = document.getElementById('hud')!;
  private readonly restoreEl = document.getElementById('hud-restore')!;
  private readonly crosshairEl = document.getElementById('crosshair')!;
  private readonly pointerHintEl = document.getElementById('pointer-hint')!;
  private readonly audioBtn = document.getElementById('btn-audio')!;
  private readonly audioLabel = document.getElementById('audio-label')!;
  private readonly bloomToggle = document.getElementById('toggle-bloom') as HTMLInputElement;
  private readonly adaptiveToggle = document.getElementById('toggle-adaptive') as HTMLInputElement;
  private readonly diagToggle = document.getElementById('toggle-diag') as HTMLInputElement;
  private readonly dayCycleToggle = document.getElementById('toggle-day-cycle') as HTMLInputElement | null;
  private readonly timeSlider = document.getElementById('time-slider') as HTMLInputElement | null;
  private readonly timeLabel = document.getElementById('time-label');

  private collapsed = false;
  private readonly onKeyDownHandler: (e: KeyboardEvent) => void;

  constructor(private readonly callbacks: HUDCallbacks) {
    this.onKeyDownHandler = this.handleKeyDown.bind(this);
    this.bindUI();
    window.addEventListener('keydown', this.onKeyDownHandler);
  }

  private bindUI(): void {
    document.querySelectorAll<HTMLButtonElement>('#tod-controls button[data-tod]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tod = btn.dataset.tod as TimeOfDay;
        this.setActiveTimeOfDay(tod);
        this.callbacks.onTimeOfDay(tod);
      });
    });

    document.querySelectorAll<HTMLButtonElement>('#viewpoint-controls button[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const view = btn.dataset.view as ViewpointId;
        this.setActiveViewpoint(view);
        this.callbacks.onViewpoint(view);
      });
    });

    document.querySelectorAll<HTMLButtonElement>('#mode-controls button[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.mode as CameraMode;
        this.setActiveMode(mode);
        this.callbacks.onMode(mode);
      });
    });

    document.querySelectorAll<HTMLButtonElement>('#quality-controls button[data-quality]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = btn.dataset.quality as QualityPreset;
        this.setActiveQuality(q);
        this.callbacks.onQuality(q);
      });
    });

    this.bloomToggle.addEventListener('change', () => {
      this.callbacks.onBloomToggle(this.bloomToggle.checked);
    });
    this.adaptiveToggle.addEventListener('change', () => {
      this.callbacks.onAdaptiveToggle(this.adaptiveToggle.checked);
    });
    this.diagToggle.addEventListener('change', () => {
      const visible = this.callbacks.onDiagnosticsToggle();
      this.diagToggle.checked = visible;
    });

    this.audioBtn.addEventListener('click', () => {
      this.setAudioState(this.callbacks.onAudioToggle());
    });

    document.querySelectorAll<HTMLButtonElement>('#season-controls button[data-season]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const s = btn.dataset.season as SeasonType;
        this.setActiveSeason(s);
        this.callbacks.onSeason?.(s);
      });
    });

    document.querySelectorAll<HTMLButtonElement>('#weather-controls button[data-weather]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const w = btn.dataset.weather as WeatherType;
        this.setActiveWeather(w);
        this.callbacks.onWeather?.(w);
      });
    });

    this.dayCycleToggle?.addEventListener('change', () => {
      this.callbacks.onDayCycleToggle?.(Boolean(this.dayCycleToggle?.checked));
    });

    this.timeSlider?.addEventListener('input', () => {
      const h = Number(this.timeSlider?.value ?? 17.25);
      this.updateTimeDisplay(h);
      this.callbacks.onTimeHoursChange?.(h);
    });

    document.getElementById('btn-hud-collapse')!.addEventListener('click', () => this.setCollapsed(true));
    document.getElementById('btn-open-map')?.addEventListener('click', () => this.callbacks.onMapToggle?.());
    document.getElementById('btn-save-progress')?.addEventListener('click', () => this.callbacks.onSaveProgress?.());
    document.getElementById('btn-reset-progress')?.addEventListener('click', () => this.callbacks.onResetProgress?.());
    this.restoreEl.addEventListener('click', () => this.setCollapsed(false));
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (e.repeat) return;
    const viewKeys: Record<string, ViewpointId> = {
      Digit1: 'entrance',
      Digit2: 'bridge',
      Digit3: 'steps',
      Digit4: 'courtyard',
      Digit5: 'overlook',
    };
    const k = e.key.toLowerCase();
    if (e.code === 'KeyH' || k === 'h') {
      this.setCollapsed(!this.collapsed);
    } else if (e.code === 'KeyE' || k === 'e') {
      this.callbacks.onDoorToggle?.();
    } else if (e.code === 'KeyF' || k === 'f') {
      const cur = document.querySelector<HTMLButtonElement>('#mode-controls button.active')?.dataset.mode as CameraMode;
      const next: CameraMode = cur === 'walk' ? 'fly' : 'walk';
      this.setActiveMode(next);
      this.callbacks.onMode(next);
    } else if (e.code === 'KeyM' || k === 'm') {
      this.setAudioState(this.callbacks.onAudioToggle());
    } else if (e.code === 'KeyG' || k === 'g') {
      this.callbacks.onMapToggle?.();
    } else if (e.code === 'KeyV' || k === 'v') {
      this.callbacks.onTransportToggle?.();
    } else if (e.code === 'KeyC' || k === 'c') {
      this.callbacks.onPerspectiveToggle?.();
    } else if (e.code === 'KeyP' || k === 'p') {
      const visible = this.callbacks.onDiagnosticsToggle();
      this.diagToggle.checked = visible;
    } else if (e.code === 'KeyT' || k === 't') {
      this.callbacks.onTalkNpc?.();
    } else if (e.code === 'Escape') {
      this.callbacks.onCloseDialogue?.();
    } else if (viewKeys[e.code]) {
      const v = viewKeys[e.code];
      this.setActiveViewpoint(v);
      this.callbacks.onViewpoint(v);
    }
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

  setActiveSeason(season: SeasonType): void {
    document
      .querySelectorAll<HTMLButtonElement>('#season-controls button')
      .forEach((b) => b.classList.toggle('active', b.dataset.season === season));
  }

  setActiveWeather(weather: WeatherType): void {
    document
      .querySelectorAll<HTMLButtonElement>('#weather-controls button')
      .forEach((b) => b.classList.toggle('active', b.dataset.weather === weather));
  }

  updateTimeDisplay(hours: number): void {
    const h = Math.floor(((hours % 24) + 24) % 24);
    const m = Math.floor((hours - Math.floor(hours)) * 60);
    if (this.timeLabel) {
      this.timeLabel.textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
    if (this.timeSlider && document.activeElement !== this.timeSlider) {
      this.timeSlider.value = String(Number(hours.toFixed(2)));
    }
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

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDownHandler);
  }
}
