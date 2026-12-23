import { ZONES } from './stations.js?v=4.0';

/**
 * Studio-Compressed Significant Arcade Audio Engine
 * - 4 full-length Lyria 4 BGM tracks (48 kHz stereo) with 2.2s equal-power crossfades
 * - Gemini 3.8 Flash TTS Australian PA Conductor callouts with clean BGM ducking
 * - Dynamics-compressed, harmonically rich tactile SFX engineered to punch cleanly through phone speakers:
 *     * Maglev rail launch whoosh + continuous velocity glide
 *     * Heavy mechanical switchboard detent clacks (wooden transient + resonant body + match sparkle)
 *     * Chesty magnetic lock-in slam (sub-bass drop + metallic latch)
 *     * 3-layer marimba/bell/sub domino pops + ascending arcade combo fanfare stingers
 *     * Massive Express Railgun beams, Junction Hub booms, Prism harp-thunder storms & Overdrive roar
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

// Bright D-major pentatonic + upper sparkle register
const SCALE = [
  293.66, 329.63, 369.99, 440.0, 493.88,
  587.33, 659.25, 739.99, 880.0, 987.77,
  1174.66, 1318.51, 1479.98, 1760.0,
];

export class CommuteAudio {
  constructor() {
    this.mode = localStorage.getItem('ca_audio_mode') || 'full'; // 'full' | 'quiet' | 'mute'
    this.ctx = null;
    this.compressor = null;
    this.sfxGain = null;
    this.voiceGain = null;
    this.noiseBuffer = null;

    this.glideGain = null;
    this.glideFilter = null;
    this.glideSrc = null;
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
        // Studio mastering dynamics compressor so SFX hit with punch without clipping
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -14;
        this.compressor.knee.value = 18;
        this.compressor.ratio.value = 4.5;
        this.compressor.attack.value = 0.003;
        this.compressor.release.value = 0.14;

        this.sfxGain = this.ctx.createGain();
        this.voiceGain = this.ctx.createGain();
        this.sfxGain.gain.value = 1.15;
        this.voiceGain.gain.value = 1.0;

        this.sfxGain.connect(this.compressor);
        this.voiceGain.connect(this.compressor);
        this.compressor.connect(this.ctx.destination);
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
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.996 * b0 + white * 0.035;
      b1 = 0.984 * b1 + white * 0.04;
      b2 = 0.94 * b2 + white * 0.06;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.22) * 1.6));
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
    this._fadeAudio(entry, 0.27, 2200, false);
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
      } catch {}
    }
  }

  playVoice(key, { force = false } = {}) {
    if (this.mode !== 'full' || !this.ctx || !this.unlocked) return;
    const now = performance.now();
    if (!force && now - this.lastVoiceAt < 2600) return;
    const buffer = this.voiceBuffers.get(key);
    if (!buffer) return;
    this.lastVoiceAt = now;

    const activeEntry = this.bgmDeck.get(this.currentZone);
    if (activeEntry && !activeEntry.audio.paused) {
      this._fadeAudio(activeEntry, 0.12, 180, false);
      setTimeout(() => {
        if (this.mode === 'full' && this.currentZone >= 0 && !document.hidden) {
          this._fadeAudio(activeEntry, 0.27, 650, false);
        }
      }, Math.min(2800, buffer.duration * 1000 + 160));
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.voiceGain);
    src.start();
  }

  // ==================== SIGNIFICANT TACTILE ARCADE SFX ====================

  playUiTap(high = false) {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    const base = high ? 660 : 440;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.45, now + 0.055);
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  /**
   * Unmistakable Maglev Rail Launch Whoosh when one-swipe fires a 1..4 cell glide!
   */
  playSlideLaunch(steps = 1) {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    const dur = 0.11 + Math.min(steps, 4) * 0.045;

    // 1. Sweeping pneumatic rail whoosh
    if (this.noiseBuffer) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 2.4;
      bp.frequency.setValueAtTime(420, now);
      bp.frequency.exponentialRampToValueAtTime(1950 + steps * 260, now + dur * 0.7);
      bp.frequency.exponentialRampToValueAtTime(750, now + dur);

      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.01, now);
      ng.gain.linearRampToValueAtTime(0.45, now + 0.025);
      ng.gain.exponentialRampToValueAtTime(0.001, now + dur);
      n.connect(bp);
      bp.connect(ng);
      ng.connect(this.sfxGain);
      n.start(now);
      n.stop(now + dur + 0.02);
    }

    // 2. Smooth rising magnetic hum
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(170, now);
    osc.frequency.exponentialRampToValueAtTime(340 + steps * 65, now + dur);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  updateGlide(speedPxPerSec) {
    if (this.mode === 'mute' || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (!this.glideActive) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 2.6;
      filter.frequency.setValueAtTime(600, now);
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
    const norm = Math.min(1, Math.abs(speedPxPerSec) / 750);
    this.glideFilter.frequency.setTargetAtTime(520 + norm * 2100, now, 0.025);
    this.glideGain.gain.setTargetAtTime(norm * 0.36, now, 0.025);
  }

  stopGlide() {
    if (!this.glideActive || !this.ctx) return;
    const now = this.ctx.currentTime;
    try {
      this.glideGain.gain.setTargetAtTime(0.0001, now, 0.02);
      const src = this.glideSrc;
      setTimeout(() => {
        try { src.stop(); } catch {}
      }, 85);
    } catch {}
    this.glideActive = false;
  }

  /**
   * Fat, crisp mechanical switchboard detent CLACK at every cell notch crossed!
   */
  playDetentClick(stepCount = 1, hasMatchPreview = false) {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;

    // 1. Punchy ceramic snap transient
    const snap = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    snap.type = 'triangle';
    const topPitch = 980 + Math.min(stepCount, 5) * 110;
    snap.frequency.setValueAtTime(topPitch, now);
    snap.frequency.exponentialRampToValueAtTime(210, now + 0.032);
    sg.gain.setValueAtTime(0.55, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.042);
    snap.connect(sg);
    sg.connect(this.sfxGain);
    snap.start(now);
    snap.stop(now + 0.045);

    // 2. Low-mid mechanical housing thock
    const body = this.ctx.createOscillator();
    const bg = this.ctx.createGain();
    body.type = 'sine';
    body.frequency.setValueAtTime(230 + stepCount * 16, now);
    body.frequency.exponentialRampToValueAtTime(95, now + 0.04);
    bg.gain.setValueAtTime(0.38, now);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    body.connect(bg);
    bg.connect(this.sfxGain);
    body.start(now);
    body.stop(now + 0.055);

    // 3. Crisp filtered click transient
    if (this.noiseBuffer) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2800;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.34, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.026);
      n.connect(bp);
      bp.connect(ng);
      ng.connect(this.sfxGain);
      n.start(now);
      n.stop(now + 0.03);
    }

    // 4. Radiant crystal alignment chime when a match locks in!
    if (hasMatchPreview) {
      [880, 1318.51].forEach((freq, idx) => {
        const ch = this.ctx.createOscillator();
        const cg = this.ctx.createGain();
        ch.type = 'sine';
        ch.frequency.setValueAtTime(freq, now + idx * 0.02);
        cg.gain.setValueAtTime(0.24, now + idx * 0.02);
        cg.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        ch.connect(cg);
        cg.connect(this.sfxGain);
        ch.start(now + idx * 0.02);
        ch.stop(now + 0.18);
      });
    }
  }

  /**
   * Chesty magnetic lock-in KA-CHINK slam on valid release!
   */
  playSnapLock() {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;

    // Sub-bass impact punch
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(145, now);
    sub.frequency.exponentialRampToValueAtTime(42, now + 0.11);
    sg.gain.setValueAtTime(0.7, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    sub.connect(sg);
    sg.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 0.15);

    // Metallic latch click + harmonic ping
    const latch = this.ctx.createOscillator();
    const lg = this.ctx.createGain();
    latch.type = 'triangle';
    latch.frequency.setValueAtTime(1174.66, now);
    latch.frequency.exponentialRampToValueAtTime(587.33, now + 0.08);
    lg.gain.setValueAtTime(0.32, now);
    lg.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    latch.connect(lg);
    lg.connect(this.sfxGain);
    latch.start(now);
    latch.stop(now + 0.11);
  }

  /**
   * Expressive elastic bounce-back when a swipe has no match (0 moves lost)
   */
  playSnapBack() {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(360, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.14);
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  /**
   * Heavy armored metallic CLANK when trying to slide a Signal-Locked rail
   */
  playRailBlocked() {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    [135, 202, 311].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = i === 0 ? 'sawtooth' : 'square';
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 780;
      osc.frequency.setValueAtTime(freq, now);
      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.12);
    });
  }

  /**
   * Juicy 3-layer arcade jewel pop (glass bell + octave shimmer + warm sub pop)
   */
  playTilePop(index = 0, wave = 1) {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    const scaleIdx = Math.min(SCALE.length - 1, (wave - 1) * 2 + index);
    const freq = SCALE[scaleIdx];

    // 1. Main crystal marimba tone
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 0.96, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.02, now + 0.04);
    g.gain.setValueAtTime(0.42, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.27);

    // 2. Bright harmonic sparkle overtone
    const over = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    over.type = 'triangle';
    over.frequency.setValueAtTime(freq * 2, now);
    og.gain.setValueAtTime(0.2, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    over.connect(og);
    og.connect(this.sfxGain);
    over.start(now);
    over.stop(now + 0.15);

    // 3. Punchy low pop bubble
    const pop = this.ctx.createOscillator();
    const pg = this.ctx.createGain();
    pop.type = 'sine';
    pop.frequency.setValueAtTime(190, now);
    pop.frequency.exponentialRampToValueAtTime(65, now + 0.06);
    pg.gain.setValueAtTime(0.34, now);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    pop.connect(pg);
    pg.connect(this.sfxGain);
    pop.start(now);
    pop.stop(now + 0.08);
  }

  /**
   * Bold arcade power-chord stinger on x2, x3, x4+ cascade waves!
   */
  playComboStinger(wave = 2) {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    const chords = {
      2: [587.33, 739.99, 880.0],
      3: [659.25, 880.0, 1174.66],
      4: [739.99, 987.77, 1174.66, 1479.98],
    };
    const notes = chords[Math.min(4, Math.max(2, wave))];
    notes.forEach((freq, i) => {
      const t = now + i * 0.032;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.26, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.38);
    });
  }

  /**
   * Crisp physical ceramic landing clack as falling cores bounce into slots
   */
  playDropTick(col = 0) {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    const base = 290 + col * 34;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(105, now + 0.038);
    g.gain.setValueAtTime(0.3, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.048);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.052);
  }

  /**
   * Massive Express Railgun Beam Blast!
   */
  playBeamBlast() {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;

    // Laser sweep
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.8;
    filter.frequency.setValueAtTime(300, now);
    filter.frequency.exponentialRampToValueAtTime(4200, now + 0.14);
    filter.frequency.exponentialRampToValueAtTime(520, now + 0.38);
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.24);
    g.gain.setValueAtTime(0.46, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.44);

    // Sub boom underneath
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(130, now);
    sub.frequency.exponentialRampToValueAtTime(36, now + 0.26);
    sg.gain.setValueAtTime(0.65, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    sub.connect(sg);
    sg.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 0.32);
  }

  /**
   * Deep cinematic 3x3 Junction Hub Explosion!
   */
  playHubBoom() {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(165, now);
    sub.frequency.exponentialRampToValueAtTime(32, now + 0.34);
    sg.gain.setValueAtTime(0.8, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    sub.connect(sg);
    sg.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 0.4);

    this.playLockShatter();
  }

  /**
   * Euphoric Prism Core Lightning Harp Storm!
   */
  playPrismStorm() {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    [587.33, 739.99, 880.0, 1174.66, 1479.98, 1760.0].forEach((freq, i) => {
      const t = now + i * 0.04;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.32, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.48);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.5);
    });
    this.playHubBoom();
  }

  playLockShatter() {
    if (this.mode === 'mute' || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2600, now);
    bp.frequency.exponentialRampToValueAtTime(620, now + 0.22);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.6, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    n.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    n.start(now);
    n.stop(now + 0.26);
  }

  playStationChime() {
    if (this.mode === 'mute' || !this.ctx) return;
    const now = this.ctx.currentTime;
    [587.33, 739.99, 880.0, 1174.66].forEach((freq, i) => {
      const t = now + i * 0.095;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.34, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.48);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.5);
    });
  }

  vibrate(pattern) {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try { navigator.vibrate(pattern); } catch {}
    }
  }
}
