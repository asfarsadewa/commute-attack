import { ZONES } from './stations.js';

/**
 * Adaptive Mobile Commute Audio Engine
 * - 4 full-length Lyria 4 BGM tracks with smooth 2.2s crossfades between commute zones
 * - Pre-generated Gemini 3.8 Flash TTS PA Conductor callouts with smart cooldowns
 * - 0ms procedural Web Audio API pentatonic SFX for slides, slams, chains, and lock shatters
 * - Automatic suspend/resume on page visibility changes (ideal for train tunnels & phone locks)
 */

const VOICE_CLIPS = {
  start: '/assets/voice/start.mp3',
  chain2: '/assets/voice/chain2.mp3',
  chain3: '/assets/voice/chain3.mp3',
  chain4: '/assets/voice/chain4.mp3',
  overdrive: '/assets/voice/overdrive.mp3',
  stationClear: '/assets/voice/station_clear.mp3',
  milestone512: '/assets/voice/milestone_512.mp3',
  milestone1024: '/assets/voice/milestone_1024.mp3',
  milestone2048: '/assets/voice/milestone_2048.mp3',
  gameOver: '/assets/voice/game_over.mp3',
};

// Pentatonic frequencies in D major (warm, uplifting, harmonizes cleanly)
const CHAIN_NOTES = [293.66, 329.63, 369.99, 440.0, 493.88, 587.33, 659.25, 739.99, 880.0];

export class CommuteAudio {
  constructor() {
    // 'full' (BGM + SFX + PA) | 'quiet' (SFX only) | 'mute' (Haptics only)
    this.mode = localStorage.getItem('ca_audio_mode') || 'full';
    this.ctx = null;
    this.masterGain = null;
    this.sfxGain = null;
    this.voiceGain = null;

    this.currentZone = -1;
    this.bgmDeck = new Map(); // zoneIndex -> { audio: HTMLAudioElement, targetVol: number, fadeRaf: number }
    this.voiceBuffers = new Map();
    this.lastVoiceAt = 0;
    this.unlocked = false;

    this._bindVisibility();
  }

  _bindVisibility() {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this._pauseAllBgm();
        if (this.ctx && this.ctx.state === 'running') {
          this.ctx.suspend().catch(() => {});
        }
      } else {
        if (this.ctx && this.ctx.state === 'suspended' && this.mode !== 'mute') {
          this.ctx.resume().catch(() => {});
        }
        if (this.mode === 'full' && this.currentZone >= 0) {
          this._resumeCurrentBgm();
        }
      }
    });
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.sfxGain = this.ctx.createGain();
        this.voiceGain = this.ctx.createGain();
        this.sfxGain.gain.value = 0.55;
        this.voiceGain.gain.value = 0.92;
        this.sfxGain.connect(this.masterGain);
        this.voiceGain.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.unlocked = true;
    this._preloadVoices();
    if (this.mode === 'full' && this.currentZone >= 0) {
      this._resumeCurrentBgm();
    }
  }

  cycleMode() {
    const order = ['full', 'quiet', 'mute'];
    const idx = order.indexOf(this.mode);
    this.mode = order[(idx + 1) % order.length];
    localStorage.setItem('ca_audio_mode', this.mode);
    if (this.mode === 'full') {
      this.unlock();
      if (this.currentZone >= 0) this.setZone(this.currentZone, true);
    } else {
      this._pauseAllBgm();
    }
    return this.mode;
  }

  setZone(zoneIndex, force = false) {
    const clamped = Math.max(0, Math.min(ZONES.length - 1, zoneIndex));
    if (!force && clamped === this.currentZone) return;
    const prevZone = this.currentZone;
    this.currentZone = clamped;

    if (this.mode !== 'full' || !this.unlocked) return;

    if (prevZone >= 0 && prevZone !== clamped && this.bgmDeck.has(prevZone)) {
      this._fadeAudio(this.bgmDeck.get(prevZone), 0, 2000, true);
    }

    let entry = this.bgmDeck.get(clamped);
    if (!entry) {
      const audio = new Audio(ZONES[clamped].bgmUrl);
      audio.loop = true;
      audio.preload = 'auto';
      audio.volume = 0;
      audio.crossOrigin = 'anonymous';
      entry = { audio, fadeId: 0 };
      this.bgmDeck.set(clamped, entry);
    }
    entry.audio.play().catch(() => {});
    this._fadeAudio(entry, 0.34, 2200, false);
  }

  _fadeAudio(entry, targetVol, durationMs, pauseOnEnd) {
    if (!entry?.audio) return;
    if (entry.fadeId) cancelAnimationFrame(entry.fadeId);
    const startVol = entry.audio.volume;
    const startTime = performance.now();

    const step = (now) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      const eased = t * t * (3 - 2 * t);
      entry.audio.volume = Math.max(0, Math.min(1, startVol + (targetVol - startVol) * eased));
      if (t < 1) {
        entry.fadeId = requestAnimationFrame(step);
      } else {
        entry.fadeId = 0;
        if (pauseOnEnd && targetVol <= 0.001) {
          entry.audio.pause();
        }
      }
    };
    entry.fadeId = requestAnimationFrame(step);
  }

  _pauseAllBgm() {
    for (const entry of this.bgmDeck.values()) {
      if (entry.fadeId) cancelAnimationFrame(entry.fadeId);
      entry.audio.pause();
    }
  }

  _resumeCurrentBgm() {
    if (this.currentZone < 0) return;
    this.setZone(this.currentZone, true);
  }

  async _preloadVoices() {
    if (!this.ctx || this.voiceBuffers.size > 0) return;
    for (const [key, url] of Object.entries(VOICE_CLIPS)) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const buf = await res.arrayBuffer();
        const decoded = await this.ctx.decodeAudioData(buf);
        this.voiceBuffers.set(key, decoded);
      } catch {
        // Asset not yet present or offline; skip silently
      }
    }
  }

  playVoice(key, { force = false } = {}) {
    if (this.mode !== 'full' || !this.ctx || !this.unlocked) return;
    const now = performance.now();
    if (!force && now - this.lastVoiceAt < 2600) return;

    const buffer = this.voiceBuffers.get(key);
    if (!buffer) return;
    this.lastVoiceAt = now;

    // Gentle BGM ducking during PA announcement
    const activeEntry = this.bgmDeck.get(this.currentZone);
    if (activeEntry && !activeEntry.audio.paused) {
      this._fadeAudio(activeEntry, 0.16, 220, false);
      setTimeout(() => {
        if (this.mode === 'full' && this.currentZone >= 0 && !document.hidden) {
          this._fadeAudio(activeEntry, 0.34, 650, false);
        }
      }, Math.min(2800, buffer.duration * 1000 + 150));
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.voiceGain);
    src.start();
  }

  // --- Procedural 0ms Tactile SFX ---

  playSlide(distance = 1) {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    const base = distance >= 2 ? 190 : 140;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.45, now + 0.055);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  playMerge(tierIndex = 0, isSlam = false) {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    const freq = CHAIN_NOTES[Math.min(tierIndex, CHAIN_NOTES.length - 1)];

    // Glass marimba snap
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.008, now + 0.16);
    gain.gain.setValueAtTime(isSlam ? 0.24 : 0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isSlam ? 0.26 : 0.17));
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.28);

    if (isSlam) {
      // Tactile kinetic sub-bass thump
      const sub = this.ctx.createOscillator();
      const subGain = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(115, now);
      sub.frequency.exponentialRampToValueAtTime(42, now + 0.14);
      subGain.gain.setValueAtTime(0.32, now);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      sub.connect(subGain);
      subGain.connect(this.sfxGain);
      sub.start(now);
      sub.stop(now + 0.18);
    }
  }

  playChainStep(step = 2) {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    const noteIdx = Math.min(step + 1, CHAIN_NOTES.length - 1);
    const freq = CHAIN_NOTES[noteIdx];

    // Dual-harmonic shimmer chord
    [1, 1.5].forEach((mult, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq * mult, now);
      gain.gain.setValueAtTime(idx === 0 ? 0.24 : 0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.36);
    });
  }

  playLockShatter() {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Short filtered noise burst + crisp chime
    const bufferSize = Math.floor(this.ctx.sampleRate * 0.12);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.3));
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1850;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.25;
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    noise.start(now);
  }

  playStationChime() {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Iconic 4-note transit departure chime (D5 -> F#5 -> A5 -> D6)
    const notes = [587.33, 739.99, 880.0, 1174.66];
    notes.forEach((freq, i) => {
      const start = now + i * 0.11;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.18, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.42);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(start);
      osc.stop(start + 0.45);
    });
  }

  playOverdriveActivate() {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(300, now);
    filter.frequency.exponentialRampToValueAtTime(3200, now + 0.25);
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.25);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.32);
  }

  vibrate(pattern) {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(pattern);
      } catch {
        // Ignore on unsupported browsers
      }
    }
  }
}
