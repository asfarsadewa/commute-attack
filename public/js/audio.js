import { ZONES } from './stations.js?v=2.2';

/**
 * Tactile Mechanical & Adaptive Commute Audio Engine
 * - 4 full-length Lyria 4 BGM tracks (48 kHz stereo) with 2.2s equal-power zone crossfades
 * - Pre-generated Gemini 3.8 Flash TTS Australian PA Conductor callouts with smart BGM ducking
 * - Rich procedural Web Audio tactile SFX:
 *     * Continuous velocity-modulated magnetic rail glide whoosh
 *     * Crisp Leica-dial mechanical detent click at every single cell notch
 *     * Live harmonic shimmer when thumb aligns a valid match
 *     * Warm magnetic lock-in thud & elastic snap-back glide
 *     * Ascending D-major pentatonic domino pops, gravity ceramic landing clacks, Express beams & Hub booms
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

// Lush 2-octave D-major pentatonic scale for musical domino cascades
const SCALE = [
  293.66, 329.63, 369.99, 440.0, 493.88,
  587.33, 659.25, 739.99, 880.0, 987.77,
  1174.66, 1318.51,
];

export class CommuteAudio {
  constructor() {
    this.mode = localStorage.getItem('ca_audio_mode') || 'full'; // 'full' | 'quiet' | 'mute'
    this.ctx = null;
    this.masterGain = null;
    this.sfxGain = null;
    this.voiceGain = null;
    this.noiseBuffer = null;

    // Continuous rail glide synth nodes
    this.glideGain = null;
    this.glideFilter = null;
    this.glideActive = false;

    this.currentZone = -1;
    this.bgmDeck = new Map();
    this.voiceBuffers = new Map();
    this.lastVoiceAt = 0;
    this.unlocked = false;

    this._bindVisibility();
  }

  _bindVisibility() {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.stopGlide();
        this._pauseAllBgm();
        if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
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
        this.sfxGain.gain.value = 0.72;
        this.voiceGain.gain.value = 0.92;
        this.sfxGain.connect(this.masterGain);
        this.voiceGain.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);
        this._createNoiseBuffer();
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

  _createNoiseBuffer() {
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    // Warm pink-ish noise for silky mechanical friction & whoosh
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.12) * 1.4;
    }
    this.noiseBuffer = buf;
  }

  cycleMode() {
    const order = ['full', 'quiet', 'mute'];
    this.mode = order[(order.indexOf(this.mode) + 1) % order.length];
    localStorage.setItem('ca_audio_mode', this.mode);
    if (this.mode === 'full') {
      this.unlock();
      if (this.currentZone >= 0) this.setZone(this.currentZone, true);
    } else {
      this.stopGlide();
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
    this._fadeAudio(entry, 0.3, 2200, false);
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
      if (t < 1) entry.fadeId = requestAnimationFrame(step);
      else {
        entry.fadeId = 0;
        if (pauseOnEnd && targetVol <= 0.001) entry.audio.pause();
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
    if (this.currentZone >= 0) this.setZone(this.currentZone, true);
  }

  async _preloadVoices() {
    if (!this.ctx || this.voiceBuffers.size > 0) return;
    for (const [key, url] of Object.entries(VOICE_CLIPS)) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const decoded = await this.ctx.decodeAudioData(await res.arrayBuffer());
        this.voiceBuffers.set(key, decoded);
      } catch {
        // Ignore offline/missing
      }
    }
  }

  playVoice(key, { force = false } = {}) {
    if (this.mode !== 'full' || !this.ctx || !this.unlocked) return;
    const now = performance.now();
    if (!force && now - this.lastVoiceAt < 2800) return;
    const buffer = this.voiceBuffers.get(key);
    if (!buffer) return;
    this.lastVoiceAt = now;

    const activeEntry = this.bgmDeck.get(this.currentZone);
    if (activeEntry && !activeEntry.audio.paused) {
      this._fadeAudio(activeEntry, 0.14, 200, false);
      setTimeout(() => {
        if (this.mode === 'full' && this.currentZone >= 0 && !document.hidden) {
          this._fadeAudio(activeEntry, 0.3, 650, false);
        }
      }, Math.min(2800, buffer.duration * 1000 + 180));
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.voiceGain);
    src.start();
  }

  // ==================== CONTINUOUS RAIL SLIDE SFX ====================

  updateGlide(speedPxPerSec) {
    if (this.mode === 'mute' || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (!this.glideActive) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 3.2;
      filter.frequency.setValueAtTime(520, now);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxGain);
      src.start(now);

      this.glideSrc = src;
      this.glideFilter = filter;
      this.glideGain = gain;
      this.glideActive = true;
    }

    const norm = Math.min(1, Math.abs(speedPxPerSec) / 900);
    this.glideFilter.frequency.setTargetAtTime(420 + norm * 1650, now, 0.03);
    this.glideGain.gain.setTargetAtTime(norm * 0.22, now, 0.03);
  }

  stopGlide() {
    if (!this.glideActive || !this.ctx) return;
    const now = this.ctx.currentTime;
    try {
      this.glideGain.gain.setTargetAtTime(0.0001, now, 0.025);
      const src = this.glideSrc;
      setTimeout(() => {
        try { src.stop(); } catch {}
      }, 90);
    } catch {}
    this.glideActive = false;
  }

  /**
   * Tactile mechanical switchboard detent click at EVERY cell notch crossed while sliding!
   */
  playDetentClick(stepCount = 1, hasMatchPreview = false) {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;

    // 1. Crisp wooden/ceramic click transient
    const clickOsc = this.ctx.createOscillator();
    const clickGain = this.ctx.createGain();
    clickOsc.type = 'triangle';
    const pitch = 780 + Math.min(stepCount, 5) * 75;
    clickOsc.frequency.setValueAtTime(pitch, now);
    clickOsc.frequency.exponentialRampToValueAtTime(190, now + 0.026);
    clickGain.gain.setValueAtTime(0.32, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
    clickOsc.connect(clickGain);
    clickGain.connect(this.sfxGain);
    clickOsc.start(now);
    clickOsc.stop(now + 0.035);

    // 2. Micro noise burst for tactile rail friction
    if (this.noiseBuffer) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2400;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.2, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.022);
      n.connect(bp);
      bp.connect(ng);
      ng.connect(this.sfxGain);
      n.start(now);
      n.stop(now + 0.025);
    }

    // 3. Crystalline magnetic alignment ping if this notch forms a valid match!
    if (hasMatchPreview) {
      const chime = this.ctx.createOscillator();
      const cg = this.ctx.createGain();
      chime.type = 'sine';
      chime.frequency.setValueAtTime(880, now);
      chime.frequency.exponentialRampToValueAtTime(1174.66, now + 0.09);
      cg.gain.setValueAtTime(0.16, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      chime.connect(cg);
      cg.connect(this.sfxGain);
      chime.start(now);
      chime.stop(now + 0.15);
    }
  }

  /**
   * Deep satisfying magnetic lock-in snap when releasing a valid match
   */
  playSnapLock() {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    const thud = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(170, now);
    thud.frequency.exponentialRampToValueAtTime(58, now + 0.09);
    tg.gain.setValueAtTime(0.42, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    thud.connect(tg);
    tg.connect(this.sfxGain);
    thud.start(now);
    thud.stop(now + 0.12);
  }

  /**
   * Elastic spring-back whoop when releasing a non-matching glide (zero cost)
   */
  playSnapBack() {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(155, now + 0.12);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  /**
   * Metallic bolted clank when trying to slide a Signal-Locked track
   */
  playRailBlocked() {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    [130, 196].forEach((freq) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 600;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.connect(lp);
      lp.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.09);
    });
  }

  /**
   * Sequential harmonic marimba/glass pop during domino tile clear
   */
  playTilePop(index = 0, wave = 1) {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    const scaleIdx = Math.min(SCALE.length - 1, (wave - 1) * 2 + index);
    const freq = SCALE[scaleIdx];

    // Fundamental warm ceramic bell
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.015, now + 0.14);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.24);

    // Sparkle overtone
    const over = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    over.type = 'triangle';
    over.frequency.setValueAtTime(freq * 2, now);
    og.gain.setValueAtTime(0.09, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    over.connect(og);
    og.connect(this.sfxGain);
    over.start(now);
    over.stop(now + 0.12);
  }

  /**
   * Crisp physical ceramic landing tick as falling tiles bounce into slots
   */
  playDropTick(col = 0) {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    const base = 260 + col * 28;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.032);
    g.gain.setValueAtTime(0.15, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.045);
  }

  /**
   * High-speed Express Train laser sweep across a full row/col
   */
  playBeamBlast() {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 2.0;
    filter.frequency.setValueAtTime(320, now);
    filter.frequency.exponentialRampToValueAtTime(3400, now + 0.14);
    filter.frequency.exponentialRampToValueAtTime(600, now + 0.34);
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.exponentialRampToValueAtTime(720, now + 0.22);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    osc.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.38);
  }

  /**
   * Deep magnetic 3x3 Junction Hub detonation boom
   */
  playHubBoom() {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(140, now);
    sub.frequency.exponentialRampToValueAtTime(36, now + 0.28);
    sg.gain.setValueAtTime(0.45, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    sub.connect(sg);
    sg.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 0.34);

    this.playLockShatter();
  }

  /**
   * Sparkling Prism lightning chord across the whole board
   */
  playPrismStorm() {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    [587.33, 739.99, 880.0, 1174.66, 1479.98].forEach((freq, i) => {
      const t = now + i * 0.045;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.2, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.48);
    });
  }

  playLockShatter() {
    if (this.mode === 'mute' || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2200, now);
    bp.frequency.exponentialRampToValueAtTime(700, now + 0.16);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.36, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    n.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    n.start(now);
    n.stop(now + 0.2);
  }

  playStationChime() {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    [587.33, 739.99, 880.0, 1174.66].forEach((freq, i) => {
      const t = now + i * 0.1;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.22, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.44);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.46);
    });
  }

  vibrate(pattern) {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try { navigator.vibrate(pattern); } catch {}
    }
  }
}
