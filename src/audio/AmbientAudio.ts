import * as THREE from 'three';
import { SurfaceType } from '../types';
import { clamp } from '../utils/Noise';

/**
 * Pure Web Audio API procedural ambient soundscape:
 * - Mountain breeze through cedar canopy (LFO-swept filtered pink noise)
 * - Gentle flowing pond water modulated by player distance to the koi pond
 * - Distant wooden chimes / temple pentatonic resonance
 * - Soft footsteps matched to earth, stone, gravel, or wooden bridge
 */
export class AmbientAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private waterGain: GainNode | null = null;
  private enabled = false;
  private chimeTimer = 4.5;

  private readonly pondCenter = new THREE.Vector3(2.4, 0.55, 22.0);
  private readonly waterfallCenter = new THREE.Vector3(-28.0, 4.0, 20.8);
  // Traditional Japanese Yo / pentatonic scale frequencies (Hz)
  private readonly pentatonic = [293.66, 329.63, 392.0, 440.0, 523.25, 587.33];

  isEnabled(): boolean {
    return this.enabled;
  }

  toggle(): boolean {
    if (this.enabled) {
      this.setEnabled(false);
    } else {
      this.setEnabled(true);
    }
    return this.enabled;
  }

  setEnabled(enable: boolean): void {
    this.enabled = enable;
    if (enable) {
      this.initIfNeeded();
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
        this.masterGain.gain.setTargetAtTime(0.42, this.ctx.currentTime, 0.35);
      }
    } else if (this.masterGain && this.ctx) {
      this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.masterGain.gain.setTargetAtTime(0.0, this.ctx.currentTime, 0.25);
    }
  }

  private initIfNeeded(): void {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = 0.0;
    master.connect(ctx.destination);
    this.masterGain = master;

    // Shared 3-second seamless pink noise buffer
    const bufferSize = ctx.sampleRate * 3;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.04;
      b6 = white * 0.115926;
    }

    // 1. Mountain Breeze Layer
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuffer;
    windSrc.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 340;
    windFilter.Q.value = 0.7;

    const windLfo = ctx.createOscillator();
    windLfo.frequency.value = 0.11;
    const windLfoGain = ctx.createGain();
    windLfoGain.gain.value = 160;
    windLfo.connect(windLfoGain);
    windLfoGain.connect(windFilter.frequency);
    windLfo.start();

    const windGain = ctx.createGain();
    windGain.gain.value = 0.45;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(master);
    windSrc.start();

    // 2. Flowing Pond Water Layer (distance-attenuated)
    const waterSrc = ctx.createBufferSource();
    waterSrc.buffer = noiseBuffer;
    waterSrc.loop = true;

    const waterFilter = ctx.createBiquadFilter();
    waterFilter.type = 'bandpass';
    waterFilter.frequency.value = 920;
    waterFilter.Q.value = 1.4;

    const waterGain = ctx.createGain();
    waterGain.gain.value = 0.12;
    waterSrc.connect(waterFilter);
    waterFilter.connect(waterGain);
    waterGain.connect(master);
    waterSrc.start();
    this.waterGain = waterGain;
  }

  update(dt: number, listenerPos: THREE.Vector3): void {
    if (!this.enabled || !this.ctx || !this.waterGain) return;

    // Modulate flowing water volume by proximity to the koi pond or west mountain waterfall
    const distPond = listenerPos.distanceTo(this.pondCenter);
    const distFall = listenerPos.distanceTo(this.waterfallCenter);
    const proxPond = clamp(1.0 - (distPond - 4.0) / 34.0, 0.04, 1.0);
    const proxFall = clamp(1.0 - (distFall - 3.0) / 32.0, 0.0, 1.0) * 1.45;
    const proximity = Math.max(proxPond, proxFall);
    this.waterGain.gain.setTargetAtTime(proximity * 0.34, this.ctx.currentTime, 0.2);

    // Organic distant wooden/temple chimes
    this.chimeTimer -= dt;
    if (this.chimeTimer <= 0) {
      this.triggerWoodenChime();
      this.chimeTimer = 5.5 + Math.random() * 6.5;
    }
  }

  private triggerWoodenChime(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const baseFreq = this.pentatonic[Math.floor(Math.random() * this.pentatonic.length)];

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, now);

    const overtone = this.ctx.createOscillator();
    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(baseFreq * 2.01, now);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(0.055, now + 0.025);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 3.4);

    const overGain = this.ctx.createGain();
    overGain.gain.value = 0.22;

    osc.connect(env);
    overtone.connect(overGain);
    overGain.connect(env);
    env.connect(this.masterGain);

    osc.start(now);
    overtone.start(now);
    osc.stop(now + 3.6);
    overtone.stop(now + 3.6);
  }

  playFootstep(surface: SurfaceType): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';

    if (surface === 'wood') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(115 + Math.random() * 22, now);
      osc.frequency.exponentialRampToValueAtTime(52, now + 0.09);
      filter.frequency.value = 420;
    } else if (surface === 'stone') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(160 + Math.random() * 30, now);
      osc.frequency.exponentialRampToValueAtTime(68, now + 0.07);
      filter.frequency.value = 600;
    } else if (surface === 'gravel') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(210 + Math.random() * 55, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.08);
      filter.frequency.value = 720;
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(92 + Math.random() * 18, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.09);
      filter.frequency.value = 280;
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.06, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  playDoorSlide(): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * 0.34);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.25;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(240, now + 0.32);
    filter.Q.value = 1.8;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.33);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.34);
  }

  playTempleBell(deep = true): void {
    this.initIfNeeded();
    if (!this.ctx || !this.masterGain) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const now = this.ctx.currentTime;
    const baseFreq = deep ? 112 : 392;
    const partials = deep ? [1.0, 2.02, 2.76, 4.07] : [1.0, 2.38, 3.85];
    const duration = deep ? 6.5 : 2.6;

    partials.forEach((mult, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(baseFreq * mult, now);

      const env = this.ctx.createGain();
      const peak = (deep ? 0.16 : 0.1) / (idx + 1);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(peak, now + 0.02);
      env.gain.exponentialRampToValueAtTime(0.0001, now + duration / (1 + idx * 0.45));

      osc.connect(env);
      env.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + duration + 0.1);
    });
  }
}
