import { GRID_SIZE, mod } from './engine.js?v=2.2';
import { CORE_TYPES } from './stations.js?v=2.2';

/**
 * 60 FPS HTML5 Canvas Physics & Tactile Visual Engine for Commute Attack
 *
 * Delivers genuine tactile satisfaction:
 * - True 1:1 continuous finger-tracked toroidal row/column gliding (wrapping smoothly across edges!)
 * - Spring-damper snap & elastic snap-back physics
 * - Live electric plasma preview tethers & tile glow while thumb holds a matching alignment
 * - Sequential domino burst particles, shockwave rings, Express laser beams, Hub detonations & floating scores
 * - Real gravity acceleration + damped elastic landing bounce for falling replacement cores
 * - Renders transparent Nano Banana 3 emblems on Express, Hub, and Prism special cores
 */

export class RailBoardRenderer {
  constructor(canvas, engineRef, audio) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.getEngine = engineRef;
    this.audio = audio;

    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.size = 360;
    this.pad = 10;
    this.gap = 8;
    this.cellStep = 68;
    this.tileSize = 60;

    // Live interactive drag state
    this.drag = null; // { axis, index, offsetPx, snapDelta, previewMatches, blockedShake }
    this.springSnap = null; // { axis, index, offsetPx, targetPx, vel, onDone }

    // Animated board state during wave resolution
    this.displayGrid = null; // When null, renders live engine.grid
    this.poppingMap = new Map(); // "r,c" -> { startMs, delayMs, color, special }
    this.fallingList = []; // { id, col, yPx, targetYPx, vy, bounced, tile }
    this.spawnGlowMap = new Map(); // "r,c" -> startMs

    // Particle & VFX pools
    this.particles = [];
    this.rings = [];
    this.beams = [];
    this.floats = [];
    this.shakeAmp = 0;
    this.hitStopUntil = 0;

    // Preload Nano Banana 3 transparent special core emblems
    this.emblems = {};
    const emblemUrls = {
      'beam-h': '/assets/art/emblem_256.png',
      'beam-v': '/assets/art/emblem_512.png',
      hub: '/assets/art/emblem_1024.png',
      prism: '/assets/art/emblem_2048.png',
    };
    for (const [k, url] of Object.entries(emblemUrls)) {
      const img = new Image();
      img.src = url;
      this.emblems[k] = img;
    }

    this.lastFrame = performance.now();
    this.running = true;
    this.resize();
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const s = Math.max(240, Math.floor(Math.min(rect.width || 360, rect.height || 360)));
    this.size = s;
    this.canvas.width = Math.round(s * this.dpr);
    this.canvas.height = Math.round(s * this.dpr);
    this.pad = Math.round(s * 0.028);
    this.gap = Math.round(s * 0.022);
    const inner = s - this.pad * 2;
    this.tileSize = (inner - this.gap * (GRID_SIZE - 1)) / GRID_SIZE;
    this.cellStep = this.tileSize + this.gap;
  }

  cellToXY(r, c) {
    return {
      x: this.pad + c * this.cellStep,
      y: this.pad + r * this.cellStep,
    };
  }

  pointToCell(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const c = Math.floor((x - this.pad) / this.cellStep);
    const r = Math.floor((y - this.pad) / this.cellStep);
    if (r < 0 || r >= GRID_SIZE || c < 0 || c >= GRID_SIZE) return null;
    return { r, c, x, y };
  }

  triggerShake(amount = 6) {
    this.shakeAmp = Math.max(this.shakeAmp, amount);
  }

  triggerHitStop(ms = 34) {
    this.hitStopUntil = performance.now() + ms;
  }

  spawnBurst(r, c, colorIdx, count = 14, speedScale = 1) {
    const pos = this.cellToXY(r, c);
    const cx = pos.x + this.tileSize / 2;
    const cy = pos.y + this.tileSize / 2;
    const palette = colorIdx >= 0 ? CORE_TYPES[colorIdx] : { fillTop: '#fbbf24', fillBot: '#f59e0b' };

    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const spd = (110 + Math.random() * 240) * speedScale;
      this.particles.push({
        x: cx + (Math.random() - 0.5) * 14,
        y: cy + (Math.random() - 0.5) * 14,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 45,
        size: 3 + Math.random() * 4.5,
        color: i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? palette.fillTop : palette.fillBot,
        life: 1,
        decay: 1.9 + Math.random() * 1.1,
      });
    }
    this.rings.push({
      x: cx,
      y: cy,
      r: this.tileSize * 0.25,
      maxR: this.tileSize * 1.15 * speedScale,
      color: palette.fillTop,
      life: 1,
    });
  }

  spawnBeam(axis, index, colorIdx) {
    const palette = CORE_TYPES[colorIdx] || CORE_TYPES[0];
    this.beams.push({
      axis,
      index,
      color: palette.fillTop,
      glow: palette.glow,
      life: 1,
    });
  }

  spawnFloatingScore(r, c, text, big = false) {
    const pos = this.cellToXY(r, c);
    this.floats.push({
      x: pos.x + this.tileSize / 2,
      y: pos.y + this.tileSize / 2,
      text,
      big,
      life: 1,
    });
  }

  /**
   * Smoothly spring-animate the dragged row/col back to 0 or forward to its snapped notch!
   */
  animateTrackSpring(axis, index, fromPx, toPx, onDone, initialVel = 0) {
    this.drag = null;
    this.springSnap = {
      axis,
      index,
      offsetPx: fromPx,
      targetPx: toPx,
      vel: Math.max(-1400, Math.min(1400, initialVel)),
      onDone,
    };
  }

  /**
   * Play full multi-wave cascade choreography (sequential domino pops -> beams/hubs -> gravity bounce drops!)
   */
  async playCascadeWaves(preWaveGrid, waves, callbacks = {}) {
    let workingGrid = preWaveGrid.map((row) => row.map((t) => (t ? { ...t } : null)));
    this.displayGrid = workingGrid;

    for (const wave of waves) {
      // 1. Sequential Domino Ignition & Pop Phase
      const now = performance.now();
      this.poppingMap.clear();
      wave.clearedCells.forEach((cell, idx) => {
        const delay = Math.min(idx * 26, 180);
        this.poppingMap.set(`${cell.r},${cell.c}`, {
          startMs: now,
          delayMs: delay,
          color: cell.color,
          locked: cell.locked,
        });
        setTimeout(() => {
          if (cell.locked) {
            this.audio.playLockShatter();
            this.spawnBurst(cell.r, cell.c, -1, 18, 1.25);
          } else {
            this.audio.playTilePop(idx, wave.wave);
            this.spawnBurst(cell.r, cell.c, cell.color, 11, wave.wave >= 2 ? 1.2 : 1.0);
          }
        }, delay + 35);
      });

      // Fire Express Beams, Junction Hubs, and Prism Storms!
      if (wave.beamsFired.length > 0) {
        this.audio.playBeamBlast();
        this.triggerShake(9);
        this.triggerHitStop(36);
        for (const b of wave.beamsFired) this.spawnBeam(b.axis, b.index, b.color);
      }
      if (wave.hubsFired.length > 0) {
        this.audio.playHubBoom();
        this.triggerShake(11);
        this.triggerHitStop(42);
        for (const h of wave.hubsFired) this.spawnBurst(h.r, h.c, h.color, 28, 1.75);
      }
      if (wave.prismsFired.length > 0) {
        this.audio.playPrismStorm();
        this.triggerShake(13);
        this.triggerHitStop(48);
        for (const p of wave.prismsFired) this.spawnBurst(p.r, p.c, p.color, 34, 2.0);
      }

      if (wave.wave >= 2) {
        this.triggerShake(Math.min(12, 4 + wave.wave * 2.5));
      }

      // Floating wave score at centroid of cleared cells
      if (wave.clearedCells.length > 0) {
        const avgR = wave.clearedCells.reduce((s, x) => s + x.r, 0) / wave.clearedCells.length;
        const avgC = wave.clearedCells.reduce((s, x) => s + x.c, 0) / wave.clearedCells.length;
        const label = wave.wave >= 2 ? `+${wave.points}  ×${wave.wave}!` : `+${wave.points}`;
        this.spawnFloatingScore(avgR, avgC, label, wave.wave >= 2);
      }

      if (callbacks.onWaveStart) callbacks.onWaveStart(wave);

      // Wait for domino pops to complete
      await this._wait(240);
      this.poppingMap.clear();

      // Remove cleared cells and insert newly forged Special Cores with a radiant glow pop
      for (const cell of wave.clearedCells) {
        workingGrid[cell.r][cell.c] = null;
      }
      this.spawnGlowMap.clear();
      for (const sp of wave.spawnedSpecials) {
        workingGrid[sp.r][sp.c] = { ...sp.tile };
        this.spawnGlowMap.set(`${sp.r},${sp.c}`, performance.now());
        this.spawnBurst(sp.r, sp.c, sp.tile.color, 18, 1.35);
      }

      // 2. Gravity Acceleration & Elastic Bounce Drop Phase!
      const droppingIds = new Set(wave.drops.map((d) => d.id));
      // Build static layer without the dropping tiles
      const staticGrid = wave.gridAfter.map((row) =>
        row.map((t) => (t && droppingIds.has(t.id) ? null : t ? { ...t } : null))
      );
      this.displayGrid = staticGrid;

      this.fallingList = wave.drops.map((d) => ({
        id: d.id,
        col: d.col,
        toR: d.toR,
        yPx: this.pad + d.fromR * this.cellStep,
        targetYPx: this.pad + d.toR * this.cellStep,
        vy: 140 + Math.random() * 70,
        bounced: false,
        settled: false,
        tile: d.tile,
      }));

      // Wait until all falling tiles bounce & settle into place!
      await this._waitForDrops();
      workingGrid = wave.gridAfter.map((row) => row.map((t) => (t ? { ...t } : null)));
      this.displayGrid = workingGrid;
      this.fallingList = [];

      if (wave.wave < waves.length) {
        await this._wait(95);
      }
    }

    this.displayGrid = null;
    this.poppingMap.clear();
    this.spawnGlowMap.clear();
  }

  _wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  _waitForDrops() {
    return new Promise((resolve) => {
      const check = () => {
        if (this.fallingList.length === 0 || this.fallingList.every((f) => f.settled)) {
          resolve();
        } else {
          requestAnimationFrame(check);
        }
      };
      requestAnimationFrame(check);
    });
  }

  // ==================== MAIN 60 FPS RENDER LOOP ====================

  _loop(now) {
    if (!this.running) return;
    const rawDt = Math.min(0.04, (now - this.lastFrame) / 1000);
    this.lastFrame = now;

    if (now >= this.hitStopUntil) {
      this._updatePhysics(rawDt);
    }
    this._render(now);
    requestAnimationFrame(this._loop);
  }

  _updatePhysics(dt) {
    // Spring-damper track snap
    if (this.springSnap) {
      const s = this.springSnap;
      const force = (s.targetPx - s.offsetPx) * 420;
      const damp = s.vel * 26;
      s.vel += (force - damp) * dt;
      s.offsetPx += s.vel * dt;
      if (Math.abs(s.targetPx - s.offsetPx) < 0.7 && Math.abs(s.vel) < 12) {
        const done = s.onDone;
        this.springSnap = null;
        if (done) done();
      }
    }

    // Gravity + damped bounce for falling tiles
    const gravity = 3600;
    for (const f of this.fallingList) {
      if (f.settled) continue;
      f.vy += gravity * dt;
      f.yPx += f.vy * dt;
      if (f.yPx >= f.targetYPx) {
        f.yPx = f.targetYPx;
        if (!f.bounced && f.vy > 280) {
          f.bounced = true;
          f.vy = -f.vy * 0.24; // Crisp tactile ceramic bounce!
          this.audio.playDropTick(f.col);
        } else {
          f.vy = 0;
          f.settled = true;
        }
      }
    }

    // Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.vy += 420 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.life -= p.decay * dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }

    // Shockwave rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const rg = this.rings[i];
      rg.life -= 2.8 * dt;
      rg.r += (rg.maxR - rg.r) * 10 * dt;
      if (rg.life <= 0) this.rings.splice(i, 1);
    }

    // Express laser beams
    for (let i = this.beams.length - 1; i >= 0; i--) {
      this.beams[i].life -= 2.7 * dt;
      if (this.beams[i].life <= 0) this.beams.splice(i, 1);
    }

    // Floating score popups
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const fl = this.floats[i];
      fl.y -= 42 * dt;
      fl.life -= 1.15 * dt;
      if (fl.life <= 0) this.floats.splice(i, 1);
    }

    // Screen shake decay
    if (this.shakeAmp > 0.1) {
      this.shakeAmp *= Math.pow(0.001, dt);
    } else {
      this.shakeAmp = 0;
    }
  }

  _render(now) {
    const ctx = this.ctx;
    const engine = this.getEngine();
    if (!engine) return;
    const grid = this.displayGrid || engine.grid;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.clearRect(0, 0, this.size, this.size);

    // Subtle board recoil shake
    if (this.shakeAmp > 0.2) {
      const sx = (Math.random() - 0.5) * this.shakeAmp * 2;
      const sy = (Math.random() - 0.5) * this.shakeAmp * 2;
      ctx.translate(sx, sy);
    }

    // 1. Recessed Anodized Rail Slots
    const activeTrack = this.drag || this.springSnap;
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const { x, y } = this.cellToXY(r, c);
        const onActiveTrack =
          activeTrack &&
          ((activeTrack.axis === 'row' && activeTrack.index === r) ||
            (activeTrack.axis === 'col' && activeTrack.index === c));
        this._drawRoundedRect(x, y, this.tileSize, this.tileSize, 12);
        ctx.fillStyle = onActiveTrack ? '#132036' : '#0a101c';
        ctx.fill();
        ctx.strokeStyle = onActiveTrack ? 'rgba(56, 189, 248, 0.38)' : 'rgba(148, 163, 184, 0.12)';
        ctx.lineWidth = onActiveTrack ? 1.5 : 1;
        ctx.stroke();

        // Subtle center rail rivet dot
        ctx.beginPath();
        ctx.arc(x + this.tileSize / 2, y + this.tileSize / 2, 2.2, 0, Math.PI * 2);
        ctx.fillStyle = onActiveTrack ? 'rgba(56, 189, 248, 0.35)' : 'rgba(148, 163, 184, 0.1)';
        ctx.fill();
      }
    }

    // Clip tiles cleanly to the inner rail chassis so wrapped rows glide seamlessly at the borders!
    ctx.save();
    this._drawRoundedRect(this.pad - 2, this.pad - 2, this.size - this.pad * 2 + 4, this.size - this.pad * 2 + 4, 14);
    ctx.clip();

    // Preview matched coordinates (in post-snap coordinates!)
    const previewSet = new Set();
    if (this.drag?.previewMatches?.length) {
      for (const m of this.drag.previewMatches) previewSet.add(`${m.r},${m.c}`);
    }

    // 2. Draw Static & Toroidally Sliding Tiles
    const trackSpan = GRID_SIZE * this.cellStep;
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const tile = grid[r]?.[c];
        if (!tile) continue;

        const isSliding =
          activeTrack &&
          ((activeTrack.axis === 'row' && activeTrack.index === r) ||
            (activeTrack.axis === 'col' && activeTrack.index === c));

        // Pop animation scale/alpha
        let scale = 1;
        let alpha = 1;
        const pop = this.poppingMap.get(`${r},${c}`);
        if (pop) {
          const elapsed = now - pop.startMs - pop.delayMs;
          if (elapsed > 0) {
            const t = Math.min(1, elapsed / 180);
            scale = t < 0.35 ? 1 + t * 0.65 : Math.max(0, 1.23 - (t - 0.35) * 1.9);
            alpha = Math.max(0, 1 - t * 1.15);
          }
        }
        const spawnStart = this.spawnGlowMap.get(`${r},${c}`);
        if (spawnStart) {
          const t = Math.min(1, (now - spawnStart) / 260);
          scale = 0.5 + 0.5 * (1 + Math.sin(t * Math.PI) * 0.25);
        }

        const base = this.cellToXY(r, c);
        if (isSliding) {
          const off = activeTrack.offsetPx;
          // Compute wrapped primary position + edge twin for seamless continuous loop
          const rawCoord = (activeTrack.axis === 'row' ? c : r) * this.cellStep + off;
          const wrapped = mod(rawCoord, trackSpan);
          const snappedDelta = Math.round(off / this.cellStep);
          const destR = activeTrack.axis === 'col' ? mod(r + snappedDelta, GRID_SIZE) : r;
          const destC = activeTrack.axis === 'row' ? mod(c + snappedDelta, GRID_SIZE) : c;
          const highlighted = previewSet.has(`${destR},${destC}`);

          const positions = [wrapped];
          if (wrapped + this.tileSize > trackSpan - this.gap) positions.push(wrapped - trackSpan);
          if (wrapped < this.gap) positions.push(wrapped + trackSpan);

          for (const coord of positions) {
            const drawX = activeTrack.axis === 'row' ? this.pad + coord : base.x;
            const drawY = activeTrack.axis === 'col' ? this.pad + coord : base.y;
            this._drawTile(tile, drawX, drawY, highlighted ? 1.05 : scale, alpha, highlighted, now);
          }
        } else {
          const highlighted = previewSet.has(`${r},${c}`);
          this._drawTile(tile, base.x, base.y, highlighted ? 1.06 : scale, alpha, highlighted, now);
        }
      }
    }

    // 3. Draw Gravity-Falling Tiles
    for (const f of this.fallingList) {
      const drawX = this.pad + f.col * this.cellStep;
      this._drawTile(f.tile, drawX, f.yPx, 1, 1, false, now);
    }

    // 4. Live Electric Plasma Arcs connecting preview matches while thumb holds!
    if (this.drag?.previewMatches?.length >= 3) {
      this._drawPreviewArcs(this.drag.previewMatches, now);
    }

    // 5. Express Laser Beams
    for (const b of this.beams) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, b.life);
      const thick = this.tileSize * (0.35 + 0.55 * b.life);
      ctx.shadowBlur = 24;
      ctx.shadowColor = b.color;
      ctx.fillStyle = '#ffffff';
      if (b.axis === 'row') {
        const cy = this.pad + b.index * this.cellStep + this.tileSize / 2;
        ctx.fillRect(0, cy - thick / 2, this.size, thick);
      } else {
        const cx = this.pad + b.index * this.cellStep + this.tileSize / 2;
        ctx.fillRect(cx - thick / 2, 0, thick, this.size);
      }
      ctx.restore();
    }

    ctx.restore(); // End board clip

    // 6. Shockwave Rings
    for (const rg of this.rings) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(rg.x, rg.y, rg.r, 0, Math.PI * 2);
      ctx.strokeStyle = rg.color;
      ctx.globalAlpha = Math.max(0, rg.life * 0.85);
      ctx.lineWidth = 3.5 * rg.life;
      ctx.stroke();
      ctx.restore();
    }

    // 7. Ceramic Spark Particles
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 8. Floating Score Popups
    for (const fl of this.floats) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, Math.max(0, fl.life * 1.4));
      ctx.font = `${fl.big ? 800 : 700} ${fl.big ? 20 : 15}px 'JetBrains Mono', monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(6, 12, 22, 0.9)';
      ctx.strokeText(fl.text, fl.x, fl.y);
      ctx.fillStyle = fl.big ? '#fde047' : '#ffffff';
      ctx.fillText(fl.text, fl.x, fl.y);
      ctx.restore();
    }

    // 9. Guided Opening Visual Arrow (Row 2 -> Slide Right!)
    if (engine.tutorialActive && !this.drag && !this.springSnap) {
      this._drawTutorialArrow(now);
    }

    ctx.restore();
  }

  _drawTile(tile, x, y, scale, alpha, highlighted, now) {
    if (alpha <= 0.01 || scale <= 0.02) return;
    const ctx = this.ctx;
    const s = this.tileSize;
    const cx = x + s / 2;
    const cy = y + s / 2;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    const half = s / 2;
    const r = 12;

    if (tile.locked) {
      // Bolted metallic Signal Lock tile
      this._drawRoundedRect(-half, -half + 3, s, s, r);
      ctx.fillStyle = '#090d16';
      ctx.fill();

      this._drawRoundedRect(-half, -half, s, s - 3, r);
      const grad = ctx.createLinearGradient(0, -half, 0, half);
      grad.addColorStop(0, '#334155');
      grad.addColorStop(1, '#1e293b');
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Hazard diagonal stripes + lock glyph
      ctx.fillStyle = '#fbbf24';
      ctx.font = `800 ${Math.round(s * 0.36)}px 'Space Grotesk', sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('⛨', 0, -2);
      ctx.font = `700 ${Math.round(s * 0.14)}px 'JetBrains Mono', monospace`;
      ctx.fillText('LOCK', 0, s * 0.28);
      ctx.restore();
      return;
    }

    const theme = CORE_TYPES[tile.color] || CORE_TYPES[0];

    if (highlighted || tile.special) {
      ctx.shadowBlur = highlighted ? 22 : 14;
      ctx.shadowColor = highlighted ? '#ffffff' : theme.glow;
    }

    // 3D Keycap Bottom Rim Depth
    this._drawRoundedRect(-half, -half + 4, s, s - 4, r);
    ctx.fillStyle = theme.rim;
    ctx.fill();

    // Main Tactile Ceramic Top Cap
    this._drawRoundedRect(-half, -half, s, s - 4, r);
    const capGrad = ctx.createLinearGradient(0, -half, 0, half);
    if (tile.special === 'prism') {
      capGrad.addColorStop(0, '#ffffff');
      capGrad.addColorStop(0.5, theme.fillTop);
      capGrad.addColorStop(1, '#c084fc');
    } else {
      capGrad.addColorStop(0, theme.fillTop);
      capGrad.addColorStop(1, theme.fillBot);
    }
    ctx.fillStyle = capGrad;
    ctx.fill();

    // Crisp Top Glass Bevel Highlight
    ctx.shadowBlur = 0;
    this._drawRoundedRect(-half + 1.5, -half + 1.5, s - 3, s - 7, r - 1.5);
    ctx.strokeStyle = highlighted ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.42)';
    ctx.lineWidth = highlighted ? 2.4 : 1.2;
    ctx.stroke();

    // Special Core Emblem (Nano Banana 3 Transparent RGBA Asset!) or Crisp Geometric Transit Symbol
    if (tile.special) {
      const emblem = this.emblems[tile.special];
      if (emblem && emblem.complete && emblem.naturalWidth > 0) {
        ctx.save();
        const pulse = 0.88 + Math.sin(now * 0.006) * 0.08;
        ctx.scale(pulse, pulse);
        ctx.globalAlpha = 0.72;
        ctx.drawImage(emblem, -s * 0.4, -s * 0.42, s * 0.8, s * 0.8);
        ctx.restore();
      }
      // Clear directional/action badge on top
      ctx.fillStyle = '#06101c';
      ctx.beginPath();
      ctx.arc(0, -2, s * 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${Math.round(s * 0.26)}px 'Space Grotesk', sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const glyph =
        tile.special === 'beam-h' ? '⇄' : tile.special === 'beam-v' ? '⇅' : tile.special === 'hub' ? '◎' : '✦';
      ctx.fillText(glyph, 0, -1);
    } else {
      this._drawCoreSymbol(theme.shape, theme.iconColor, s * 0.23);
    }

    ctx.restore();
  }

  _drawCoreSymbol(shape, color, radius) {
    const ctx = this.ctx;
    ctx.fillStyle = color;
    ctx.globalAlpha *= 0.82;
    ctx.beginPath();
    if (shape === 'circle') {
      ctx.arc(0, -2, radius * 0.92, 0, Math.PI * 2);
    } else if (shape === 'diamond') {
      ctx.moveTo(0, -radius * 1.15 - 2);
      ctx.lineTo(radius * 1.05, -2);
      ctx.lineTo(0, radius * 1.15 - 2);
      ctx.lineTo(-radius * 1.05, -2);
      ctx.closePath();
    } else if (shape === 'triangle') {
      ctx.moveTo(0, -radius * 1.1 - 2);
      ctx.lineTo(radius * 1.08, radius * 0.88 - 2);
      ctx.lineTo(-radius * 1.08, radius * 0.88 - 2);
      ctx.closePath();
    } else {
      // Hexagon
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i - Math.PI / 6;
        const px = Math.cos(a) * radius * 1.02;
        const py = Math.sin(a) * radius * 1.02 - 2;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    }
    ctx.fill();
  }

  _drawPreviewArcs(matches, now) {
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = '#ffffff';
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 14;
    ctx.lineWidth = 3;
    ctx.setLineDash([7, 6]);
    ctx.lineDashOffset = -(now * 0.06);

    for (let i = 0; i < matches.length; i++) {
      for (let j = i + 1; j < matches.length; j++) {
        const a = matches[i];
        const b = matches[j];
        if (a.color === b.color && Math.abs(a.r - b.r) + Math.abs(a.c - b.c) === 1) {
          const p1 = this.cellToXY(a.r, a.c);
          const p2 = this.cellToXY(b.r, b.c);
          ctx.beginPath();
          ctx.moveTo(p1.x + this.tileSize / 2, p1.y + this.tileSize / 2);
          ctx.lineTo(p2.x + this.tileSize / 2, p2.y + this.tileSize / 2);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  _drawTutorialArrow(now) {
    const ctx = this.ctx;
    const p = this.cellToXY(2, 0);
    const slideX = ((now * 0.09) % this.cellStep);
    const y = p.y + this.tileSize / 2;

    ctx.save();
    ctx.strokeStyle = '#ffffff';
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 14;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    const x1 = p.x + this.tileSize * 0.35 + slideX * 0.45;
    const x2 = x1 + this.cellStep * 0.9;
    ctx.beginPath();
    ctx.moveTo(x1, y);
    ctx.lineTo(x2, y);
    ctx.lineTo(x2 - 11, y - 9);
    ctx.moveTo(x2, y);
    ctx.lineTo(x2 - 11, y + 9);
    ctx.stroke();
    ctx.restore();
  }

  _drawRoundedRect(x, y, w, h, r) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }
}
