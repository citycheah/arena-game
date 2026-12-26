import type { GameEvent } from '../game/types';

const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted: boolean;
  private lastPlayed = new Map<string, number>();
  private xpPitchStep = 0;
  private lastXpTime = 0;
  private beatTimer = 0;
  private beatStep = 0;
  private beatPulse = 0;

  constructor(initialMuted = false) {
    this.muted = initialMuted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.42, this.ctx.currentTime, 0.02);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public getBeatPulse(): number {
    return this.beatPulse;
  }

  public unlock(): void {
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -16;
        this.compressor.knee.value = 18;
        this.compressor.ratio.value = 4;
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : 0.42;
        this.compressor.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);
        this.noiseBuffer = this.createNoiseBuffer(this.ctx);
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
    } catch {
      // Ignore audio failures in restricted/headless environments.
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.4);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private canPlay(key: string, minIntervalMs: number): boolean {
    const now = performance.now();
    const prev = this.lastPlayed.get(key) ?? 0;
    if (now - prev < minIntervalMs) return false;
    this.lastPlayed.set(key, now);
    return true;
  }

  public updateBeat(dt: number, isPlaying: boolean): void {
    this.beatPulse = Math.max(0, this.beatPulse - dt * 3.8);
    if (!isPlaying) return;

    // 120 BPM half-beat clock (0.25s steps) drives both subtle bass pulse and grid glow.
    const stepDuration = 0.25;
    this.beatTimer += dt;
    if (this.beatTimer >= stepDuration) {
      this.beatTimer -= stepDuration;
      if (this.beatStep % 2 === 0) {
        this.beatPulse = 1.0;
      }
      if (this.ctx && this.compressor && !this.muted && this.ctx.state === 'running') {
        const now = this.ctx.currentTime;
        if (this.beatStep % 2 === 0) {
          this.playKick(now, 0.14);
        }
        if (this.beatStep % 4 === 2) {
          this.playSubNote(now, this.beatStep % 8 === 2 ? 55 : 65.41, 0.08, 0.18);
        }
      }
      this.beatStep = (this.beatStep + 1) % 16;
    }
  }

  private playKick(time: number, volume: number): void {
    if (!this.ctx || !this.compressor) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, time);
    osc.frequency.exponentialRampToValueAtTime(38, time + 0.12);
    gain.gain.setValueAtTime(volume, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.14);
    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(time);
    osc.stop(time + 0.15);
  }

  private playSubNote(time: number, freq: number, volume: number, duration: number): void {
    if (!this.ctx || !this.compressor) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(220, time);
    gain.gain.setValueAtTime(volume, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + duration);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.compressor);
    osc.start(time);
    osc.stop(time + duration + 0.02);
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    volume: number,
    type: OscillatorType,
    delay = 0,
  ): void {
    if (!this.ctx || !this.compressor || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private playNoiseBurst(duration: number, volume: number, filterFreq: number): void {
    if (!this.ctx || !this.compressor || !this.noiseBuffer || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, now);
    filter.Q.value = 1.2;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.compressor);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  public processEvents(events: GameEvent[]): void {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      switch (ev.type) {
        case 'player_shoot':
          if (this.canPlay('shoot', 55)) {
            this.playTone(620, 210, 0.07, 0.1, 'triangle');
          }
          break;
        case 'player_dash':
          if (this.canPlay('dash', 80)) {
            this.playNoiseBurst(0.16, 0.22, 1600);
            this.playTone(280, 620, 0.14, 0.12, 'sine');
          }
          break;
        case 'player_hit':
          if (this.canPlay('phit', 120)) {
            this.playTone(180, 52, 0.22, 0.28, 'sawtooth');
            this.playNoiseBurst(0.15, 0.24, 520);
          }
          break;
        case 'player_heal':
          this.playTone(520, 780, 0.16, 0.12, 'sine');
          break;
        case 'enemy_hit':
          if (this.canPlay('ehit', 45)) {
            this.playTone(ev.crit ? 520 : 320, 140, 0.05, 0.06, 'square');
          }
          break;
        case 'enemy_killed':
          if (this.canPlay('ekill', 40)) {
            const heavy = ev.kind === 'warden_miniboss' || ev.kind === 'overlord_boss';
            this.playNoiseBurst(heavy ? 0.36 : 0.14, heavy ? 0.32 : 0.14, heavy ? 320 : 900);
            this.playTone(heavy ? 180 : 260, 55, heavy ? 0.38 : 0.14, heavy ? 0.24 : 0.12, 'sawtooth');
          }
          break;
        case 'chain_lightning':
          if (this.canPlay('chain', 80)) {
            this.playNoiseBurst(0.11, 0.18, 2800);
            this.playTone(1240, 460, 0.12, 0.1, 'sawtooth');
          }
          break;
        case 'frost_nova':
          if (this.canPlay('frost', 120)) {
            this.playTone(880, 1400, 0.24, 0.12, 'sine');
            this.playNoiseBurst(0.22, 0.16, 2200);
          }
          break;
        case 'laser_bounce':
          if (this.canPlay('ricochet', 55)) {
            this.playTone(760, 1320, 0.09, 0.1, 'triangle');
          }
          break;
        case 'explosion':
          if (this.canPlay('boom', 70)) {
            this.playNoiseBurst(ev.heavy ? 0.3 : 0.16, ev.heavy ? 0.28 : 0.16, 420);
            this.playTone(150, 36, ev.heavy ? 0.28 : 0.15, ev.heavy ? 0.24 : 0.12, 'sine');
          }
          break;
        case 'pickup_collected':
          if (this.canPlay('xp', 32)) {
            const now = performance.now();
            if (now - this.lastXpTime > 650) {
              this.xpPitchStep = 0;
            } else {
              this.xpPitchStep = Math.min(PENTATONIC.length - 1, this.xpPitchStep + 1);
            }
            this.lastXpTime = now;
            const freq = ev.kind === 'heal' ? 784 : PENTATONIC[this.xpPitchStep];
            this.playTone(freq, freq * 1.12, 0.09, 0.08, 'sine');
          }
          break;
        case 'level_up':
          this.playTone(523.25, 523.25, 0.14, 0.14, 'triangle', 0);
          this.playTone(659.25, 659.25, 0.14, 0.14, 'triangle', 0.07);
          this.playTone(783.99, 783.99, 0.18, 0.14, 'triangle', 0.14);
          this.playTone(1046.5, 1046.5, 0.28, 0.16, 'sine', 0.21);
          break;
        case 'boss_spawn':
          this.playTone(110, 82, 0.65, 0.26, 'sawtooth', 0);
          this.playTone(165, 123, 0.65, 0.18, 'square', 0.08);
          break;
        case 'boss_phase':
          this.playTone(220, 440, 0.25, 0.2, 'sawtooth', 0);
          this.playTone(440, 110, 0.35, 0.22, 'sawtooth', 0.2);
          break;
        case 'game_over':
          if (ev.victory) {
            this.playTone(523.25, 523.25, 0.2, 0.16, 'triangle', 0);
            this.playTone(659.25, 659.25, 0.2, 0.16, 'triangle', 0.12);
            this.playTone(783.99, 783.99, 0.25, 0.16, 'triangle', 0.24);
            this.playTone(1046.5, 1046.5, 0.55, 0.2, 'sine', 0.38);
          } else {
            this.playTone(260, 196, 0.22, 0.18, 'sawtooth', 0);
            this.playTone(196, 130, 0.3, 0.18, 'sawtooth', 0.18);
            this.playTone(130, 72, 0.5, 0.22, 'sawtooth', 0.36);
          }
          break;
        case 'enemy_telegraph':
          break;
      }
    }
  }

  public dispose(): void {
    try {
      if (this.ctx) {
        void this.ctx.close();
      }
    } catch {
      // Ignore close errors.
    }
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.noiseBuffer = null;
  }
}
