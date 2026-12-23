import { GRID_SIZE, mod } from './engine.js?v=4.0';
import { CORE_TYPES } from './stations.js?v=4.0';

/**
 * 60 FPS AAA Studio Tile & Physics Canvas Renderer for Commute Attack
 * - Tight, cohesive edge-to-edge Nano Banana 3 jewel mosaic (zero dead black trenches!)
 * - Warm brushed metallic rail substrate with subtle per-tile ambient glow & continuous track grooves
 * - Diagonal glass-sheen sweeps, velocity squash-and-stretch, and Bungee arcade score popups
 */

export class RailBoardRenderer {
  constructor(canvas, engineRef, audio) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.getEngine = engineRef;
    this.audio = audio;

    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.size = 380;
    this.pad = 6;
    this.gap = 2;
    this.cellStep = 73;
    this.tileSize = 71;

    this.drag = null;
    this.springSnap = null;
    this.bounceBack = null;

    this.displayGrid = null;
    this.poppingMap = new Map();
    this.fallingList = [];
    this.spawnGlowMap = new Map();

    this.particles = [];
    this.rings = [];
    this.beams = [];
    this.floats = [];
    this.shakeAmp = 0;
    this.hitStopUntil = 0;

    this.tileSprites = {};
    const spriteUrls = {
      0: '/assets/art/tile_cyan.png?v=4.1',
      1: '/assets/art/tile_amber.png?v=4.1',
      2: '/assets/art/tile_coral.png?v=4.1',
      3: '/assets/art/tile_violet.png?v=4.1',
      lock: '/assets/art/tile_lock.png?v=4.2',
    };
    for (const [k, url] of Object.entries(spriteUrls)) {
      const img = new Image();
      img.src = url;
      this.tileSprites[k] = img;
    }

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
    const s = Math.max(260, Math.floor(Math.min(rect.width || 380, rect.height || 380)));
    this.size = s;
    this.canvas.width = Math.round(s * this.dpr);
    this.canvas.height = Math.round(s * this.dpr);
    // Ultra-tight precision mosaic spacing — eliminates dead black trenches!
    this.pad = Math.max(4, Math.round(s * 0.015));
    this.gap = Math.max(1, Math.round(s * 0.004));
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
    const c = Math.max(0, Math.min(GRID_SIZE - 1, Math.floor((x - this.pad) / this.cellStep)));
    const r = Math.max(0, Math.min(GRID_SIZE - 1, Math.floor((y - this.pad) / this.cellStep)));
    if (x < 0 || x > rect.width || y < 0 || y > rect.height) return null;
    return { r, c, x, y };
  }

  triggerShake(amount = 7) {
    this.shakeAmp = Math.max(this.shakeAmp, amount);
  }

  triggerHitStop(ms = 36) {
    this.hitStopUntil = performance.now() + ms;
  }

  spawnBurst(r, c, colorIdx, count = 18, speedScale = 1) {
    const pos = this.cellToXY(r, c);
    const cx = pos.x + this.tileSize / 2;
    const cy = pos.y + this.tileSize / 2;
    const palette = colorIdx >= 0 ? CORE_TYPES[colorIdx] : { fillTop: '#fde047', fillBot: '#f59e0b' };

    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const spd = (120 + Math.random() * 290) * speedScale;
      this.particles.push({
        x: cx + (Math.random() - 0.5) * 16,
        y: cy + (Math.random() - 0.5) * 16,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 55,
        size: 3.2 + Math.random() * 5.2,
        color: i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? palette.fillTop : palette.fillBot,
        life: 1,
        decay: 1.7 + Math.random() * 1.1,
        spark: i % 2 === 0,
      });
    }
    this.rings.push({
      x: cx,
      y: cy,
      r: this.tileSize * 0.22,
      maxR: this.tileSize * 1.35 * speedScale,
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
   * Spring-damper track glide with live detent-notch callbacks as cells fly past!
   */
  animateTrackSpring(axis, index, fromPx, toPx, onDone, initialVel = 0, onNotch = null) {
    this.drag = null;
    this.bounceBack = null;
    this.springSnap = {
      axis,
      index,
      offsetPx: fromPx,
      targetPx: toPx,
      vel: Math.max(-1800, Math.min(1800, initialVel)),
      lastNotch: Math.round(fromPx / this.cellStep),
      onNotch,
      onDone,
    };
  }

  /**
   * Expressive elastic bounce when a casual one-swipe has no match in that direction (0 move cost!)
   */
  animateRejectBounce(axis, index, fromPx, dir, onDone) {
    this.drag = null;
    this.springSnap = null;
    this.bounceBack = {
      axis,
      index,
      fromPx,
      peakPx: dir * this.cellStep * 0.56,
      startMs: performance.now(),
      durationMs: 260,
      onDone,
    };
  }

  /**
   * Multi-wave domino burst + special core blast + gravity elastic bounce drop choreography!
   */
  async playCascadeWaves(preWaveGrid, waves, callbacks = {}) {
    let workingGrid = preWaveGrid.map((row) => row.map((t) => (t ? { ...t } : null)));
    this.displayGrid = workingGrid;

    for (const wave of waves) {
      const now = performance.now();
      this.poppingMap.clear();
      wave.clearedCells.forEach((cell, idx) => {
        const delay = Math.min(idx * 24, 170);
        this.poppingMap.set(`${cell.r},${cell.c}`, {
          startMs: now,
          delayMs: delay,
          color: cell.color,
          locked: cell.locked,
        });
        setTimeout(() => {
          if (cell.locked) {
            this.audio.playLockShatter();
            this.spawnBurst(cell.r, cell.c, -1, 22, 1.35);
          } else {
            this.audio.playTilePop(idx, wave.wave);
            this.spawnBurst(cell.r, cell.c, cell.color, 15, wave.wave >= 2 ? 1.28 : 1.08);
          }
        }, delay + 28);
      });

      if (wave.wave >= 2) {
        this.audio.playComboStinger(wave.wave);
        this.triggerShake(Math.min(13, 5 + wave.wave * 2.5));
      }

      if (wave.beamsFired.length > 0) {
        this.audio.playBeamBlast();
        this.triggerShake(10);
        this.triggerHitStop(38);
        for (const b of wave.beamsFired) this.spawnBeam(b.axis, b.index, b.color);
      }
      if (wave.hubsFired.length > 0) {
        this.audio.playHubBoom();
        this.triggerShake(12);
        this.triggerHitStop(44);
        for (const h of wave.hubsFired) this.spawnBurst(h.r, h.c, h.color, 34, 1.85);
      }
      if (wave.prismsFired.length > 0) {
        this.audio.playPrismStorm();
        this.triggerShake(14);
        this.triggerHitStop(50);
        for (const p of wave.prismsFired) this.spawnBurst(p.r, p.c, p.color, 42, 2.15);
      }

      if (wave.clearedCells.length > 0) {
        const avgR = wave.clearedCells.reduce((s, x) => s + x.r, 0) / wave.clearedCells.length;
        const avgC = wave.clearedCells.reduce((s, x) => s + x.c, 0) / wave.clearedCells.length;
        const label = wave.wave >= 2 ? `+${wave.points} ×${wave.wave}!` : `+${wave.points}`;
        this.spawnFloatingScore(avgR, avgC, label, wave.wave >= 2);
      }

      if (callbacks.onWaveStart) callbacks.onWaveStart(wave);

      await this._wait(230);
      this.poppingMap.clear();

      for (const cell of wave.clearedCells) {
        workingGrid[cell.r][cell.c] = null;
      }
      this.spawnGlowMap.clear();
      for (const sp of wave.spawnedSpecials) {
        workingGrid[sp.r][sp.c] = { ...sp.tile };
        this.spawnGlowMap.set(`${sp.r},${sp.c}`, performance.now());
        this.spawnBurst(sp.r, sp.c, sp.tile.color, 22, 1.45);
      }

      // Gravity Drop with Damped Squash-Bounce Landing!
      const droppingIds = new Set(wave.drops.map((d) => d.id));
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
        vy: 170 + Math.random() * 80,
        bounced: false,
        settled: false,
        squash: 0,
        tile: d.tile,
      }));

      await this._waitForDrops();
      workingGrid = wave.gridAfter.map((row) => row.map((t) => (t ? { ...t } : null)));
      this.displayGrid = workingGrid;
      this.fallingList = [];

      if (wave.wave < waves.length) {
        await this._wait(85);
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

  // ==================== 60 FPS PHYSICS & RENDER LOOP ====================

  _loop(now) {
    if (!this.running) return;
    const rawDt = Math.min(0.04, (now - this.lastFrame) / 1000);
    this.lastFrame = now;

    if (now >= this.hitStopUntil) {
      this._updatePhysics(rawDt, now);
    }
    this._render(now);
    requestAnimationFrame(this._loop);
  }

  _updatePhysics(dt, now) {
    // Reject elastic bounce animation
    if (this.bounceBack) {
      const b = this.bounceBack;
      const t = Math.min(1, (now - b.startMs) / b.durationMs);
      if (t >= 1) {
        const done = b.onDone;
        this.bounceBack = null;
        if (done) done();
      }
    }

    // Spring-damper slide animation (handles both 1:1 release snap AND Smart One-Swipe multi-cell glides!)
    if (this.springSnap) {
      const s = this.springSnap;
      const stiffness = 340;
      const damping = 23;
      const force = (s.targetPx - s.offsetPx) * stiffness;
      const damp = s.vel * damping;
      s.vel += (force - damp) * dt;
      s.offsetPx += s.vel * dt;

      const curNotch = Math.round(s.offsetPx / this.cellStep);
      if (curNotch !== s.lastNotch) {
        s.lastNotch = curNotch;
        if (s.onNotch) s.onNotch(curNotch);
      }

      if (Math.abs(s.targetPx - s.offsetPx) < 0.8 && Math.abs(s.vel) < 16) {
        const done = s.onDone;
        this.springSnap = null;
        if (done) done();
      }
    }

    // Gravity + squash-and-stretch elastic bounce for falling tiles
    const gravity = 3900;
    for (const f of this.fallingList) {
      if (f.squash > 0.01) f.squash *= Math.pow(0.001, dt);
      if (f.settled) continue;
      f.vy += gravity * dt;
      f.yPx += f.vy * dt;
      if (f.yPx >= f.targetYPx) {
        f.yPx = f.targetYPx;
        if (!f.bounced && f.vy > 260) {
          f.bounced = true;
          f.squash = 0.22; // Juicy squash impact!
          f.vy = -f.vy * 0.23;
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
      p.vy += 480 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.955;
      p.life -= p.decay * dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const rg = this.rings[i];
      rg.life -= 2.6 * dt;
      rg.r += (rg.maxR - rg.r) * 10 * dt;
      if (rg.life <= 0) this.rings.splice(i, 1);
    }

    for (let i = this.beams.length - 1; i >= 0; i--) {
      this.beams[i].life -= 2.5 * dt;
      if (this.beams[i].life <= 0) this.beams.splice(i, 1);
    }

    for (let i = this.floats.length - 1; i >= 0; i--) {
      const fl = this.floats[i];
      fl.y -= 48 * dt;
      fl.life -= 1.05 * dt;
      if (fl.life <= 0) this.floats.splice(i, 1);
    }

    if (this.shakeAmp > 0.1) this.shakeAmp *= Math.pow(0.0008, dt);
    else this.shakeAmp = 0;
  }

  _getActiveTrack(now) {
    if (this.drag) return { ...this.drag, speed: 0 };
    if (this.springSnap) return { ...this.springSnap, speed: this.springSnap.vel };
    if (this.bounceBack) {
      const b = this.bounceBack;
      const t = Math.min(1, (now - b.startMs) / b.durationMs);
      // Out to peak (0..0.42), elastic spring back to 0 (0.42..1)
      let off;
      if (t < 0.42) {
        const u = t / 0.42;
        off = b.fromPx + (b.peakPx - b.fromPx) * (1 - Math.pow(1 - u, 2));
      } else {
        const u = (t - 0.42) / 0.58;
        off = b.peakPx * Math.cos(u * Math.PI * 0.5) * (1 - u * 0.25);
      }
      return { axis: b.axis, index: b.index, offsetPx: off, speed: 300, previewMatches: [] };
    }
    return null;
  }

  _render(now) {
    const ctx = this.ctx;
    const engine = this.getEngine();
    if (!engine) return;
    const grid = this.displayGrid || engine.grid;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.clearRect(0, 0, this.size, this.size);

    if (this.shakeAmp > 0.2) {
      ctx.translate(
        (Math.random() - 0.5) * this.shakeAmp * 2,
        (Math.random() - 0.5) * this.shakeAmp * 2
      );
    }

    const activeTrack = this._getActiveTrack(now);

    // 1. Machined Rail Track Channels & Glowing Active Track Groove
    if (activeTrack) {
      ctx.save();
      const grad =
        activeTrack.axis === 'row'
          ? ctx.createLinearGradient(0, 0, this.size, 0)
          : ctx.createLinearGradient(0, 0, 0, this.size);
      grad.addColorStop(0, 'rgba(56, 189, 248, 0.08)');
      grad.addColorStop(0.5, 'rgba(56, 189, 248, 0.24)');
      grad.addColorStop(1, 'rgba(56, 189, 248, 0.08)');
      ctx.fillStyle = grad;
      if (activeTrack.axis === 'row') {
        const y = this.pad + activeTrack.index * this.cellStep - 3;
        this._drawRoundedRect(4, y, this.size - 8, this.tileSize + 6, 14);
      } else {
        const x = this.pad + activeTrack.index * this.cellStep - 3;
        this._drawRoundedRect(x, 4, this.tileSize + 6, this.size - 8, 14);
      }
      ctx.fill();
      ctx.restore();
    }

    // Recessed Dark Machined Bays
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const { x, y } = this.cellToXY(r, c);
        const onTrack =
          activeTrack &&
          ((activeTrack.axis === 'row' && activeTrack.index === r) ||
            (activeTrack.axis === 'col' && activeTrack.index === c));
        this._drawRoundedRect(x + 1, y + 1, this.tileSize - 2, this.tileSize - 2, 13);
        ctx.fillStyle = onTrack ? 'rgba(14, 29, 52, 0.85)' : 'rgba(6, 10, 19, 0.82)';
        ctx.fill();
        ctx.strokeStyle = onTrack ? 'rgba(125, 211, 252, 0.42)' : 'rgba(148, 163, 184, 0.1)';
        ctx.lineWidth = onTrack ? 1.5 : 1;
        ctx.stroke();
      }
    }

    // Clip sliding tiles cleanly at the machined inner bezel so toroidal wrap is razor-sharp!
    ctx.save();
    this._drawRoundedRect(this.pad - 3, this.pad - 3, this.size - this.pad * 2 + 6, this.size - this.pad * 2 + 6, 15);
    ctx.clip();

    const previewSet = new Set();
    if (activeTrack?.previewMatches?.length) {
      for (const m of activeTrack.previewMatches) previewSet.add(`${m.r},${m.c}`);
    }

    // 2. Render Studio-Polished Tiles (with Velocity Stretch & Toroidal Wrapping)
    const trackSpan = GRID_SIZE * this.cellStep;
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const tile = grid[r]?.[c];
        if (!tile) continue;

        const isSliding =
          activeTrack &&
          ((activeTrack.axis === 'row' && activeTrack.index === r) ||
            (activeTrack.axis === 'col' && activeTrack.index === c));

        let scaleX = 1;
        let scaleY = 1;
        let alpha = 1;

        const pop = this.poppingMap.get(`${r},${c}`);
        if (pop) {
          const elapsed = now - pop.startMs - pop.delayMs;
          if (elapsed > 0) {
            const t = Math.min(1, elapsed / 175);
            const s = t < 0.35 ? 1 + t * 0.72 : Math.max(0, 1.25 - (t - 0.35) * 1.95);
            scaleX = s;
            scaleY = s;
            alpha = Math.max(0, 1 - t * 1.15);
          }
        }
        const spawnStart = this.spawnGlowMap.get(`${r},${c}`);
        if (spawnStart) {
          const t = Math.min(1, (now - spawnStart) / 280);
          const s = 0.45 + 0.55 * (1 + Math.sin(t * Math.PI) * 0.28);
          scaleX = s;
          scaleY = s;
        }

        const base = this.cellToXY(r, c);
        if (isSliding) {
          const off = activeTrack.offsetPx;
          // Subtle kinetic velocity stretch along slide axis!
          const stretch = Math.min(0.08, Math.abs(activeTrack.speed || 0) / 14000);
          if (activeTrack.axis === 'row') {
            scaleX *= 1 + stretch;
            scaleY *= 1 - stretch * 0.5;
          } else {
            scaleY *= 1 + stretch;
            scaleX *= 1 - stretch * 0.5;
          }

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
            this._drawTile(
              tile,
              drawX,
              drawY,
              highlighted ? scaleX * 1.06 : scaleX,
              highlighted ? scaleY * 1.06 : scaleY,
              alpha,
              highlighted,
              now,
              r + c
            );
          }
        } else {
          const highlighted = previewSet.has(`${r},${c}`);
          this._drawTile(
            tile,
            base.x,
            base.y,
            highlighted ? scaleX * 1.06 : scaleX,
            highlighted ? scaleY * 1.06 : scaleY,
            alpha,
            highlighted,
            now,
            r + c
          );
        }
      }
    }

    // 3. Falling Gravity Tiles with Landing Squash!
    for (const f of this.fallingList) {
      const drawX = this.pad + f.col * this.cellStep;
      const sx = 1 + f.squash * 0.85;
      const sy = 1 - f.squash * 0.65;
      this._drawTile(f.tile, drawX, f.yPx, sx, sy, 1, false, now, f.col + f.toR);
    }

    // 4. Electric Plasma Match Preview Tethers
    if (activeTrack?.previewMatches?.length >= 3) {
      this._drawPreviewArcs(activeTrack.previewMatches, now);
    }

    // 5. Blazing Express Train Laser Beams
    for (const b of this.beams) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.max(0, b.life);
      const thick = this.tileSize * (0.38 + 0.65 * b.life);
      ctx.shadowBlur = 28;
      ctx.shadowColor = b.color;
      ctx.fillStyle = b.color;
      if (b.axis === 'row') {
        const cy = this.pad + b.index * this.cellStep + this.tileSize / 2;
        ctx.fillRect(0, cy - thick / 2, this.size, thick);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, cy - thick * 0.22, this.size, thick * 0.44);
      } else {
        const cx = this.pad + b.index * this.cellStep + this.tileSize / 2;
        ctx.fillRect(cx - thick / 2, 0, thick, this.size);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(cx - thick * 0.22, 0, thick * 0.44, this.size);
      }
      ctx.restore();
    }

    ctx.restore(); // End board clip

    // 6. Expanding Shockwave Rings
    for (const rg of this.rings) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.beginPath();
      ctx.arc(rg.x, rg.y, rg.r, 0, Math.PI * 2);
      ctx.strokeStyle = rg.color;
      ctx.globalAlpha = Math.max(0, rg.life * 0.9);
      ctx.lineWidth = 4 * rg.life;
      ctx.stroke();
      ctx.restore();
    }

    // 7. Sparkling Crystal Shards & Ember Particles
    for (const p of this.particles) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      if (p.spark) {
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.atan2(p.vy, p.vx));
        ctx.fillRect(-p.size * 1.1, -p.size * 0.32, p.size * 2.2, p.size * 0.64);
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 8. Bold Arcade Floating Score Popups
    for (const fl of this.floats) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, Math.max(0, fl.life * 1.4));
      ctx.font = `400 ${fl.big ? 24 : 17}px 'Bungee', 'Oxanium', sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(10, 8, 22, 0.94)';
      ctx.strokeText(fl.text, fl.x, fl.y);
      ctx.fillStyle = fl.big ? '#fde047' : '#ffffff';
      ctx.fillText(fl.text, fl.x, fl.y);
      ctx.restore();
    }

    // 9. Animated Opening Swipe Indicator on Row 2
    if (engine.tutorialActive && !activeTrack) {
      this._drawTutorialArrow(now);
    }

    ctx.restore();
  }

  _drawTile(tile, x, y, scaleX, scaleY, alpha, highlighted, now, phaseOffset) {
    if (alpha <= 0.01 || scaleX <= 0.02 || scaleY <= 0.02) return;
    const ctx = this.ctx;
    const s = this.tileSize;
    const cx = x + s / 2;
    const cy = y + s / 2;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, cy);
    ctx.scale(scaleX, scaleY);

    const spriteKey = tile.locked ? 'lock' : tile.color;
    const sprite = this.tileSprites[spriteKey];
    const theme = tile.locked ? { fillTop: '#fbbf24', glow: 'rgba(251,191,36,0.55)' } : CORE_TYPES[tile.color] || CORE_TYPES[0];

    // Soft contact drop shadow inside recessed bay
    ctx.save();
    ctx.shadowColor = highlighted ? '#ffffff' : tile.special ? theme.glow : 'rgba(0, 0, 0, 0.65)';
    ctx.shadowBlur = highlighted ? 22 : tile.special ? 18 : 10;
    ctx.shadowOffsetY = highlighted ? 0 : 4;

    if (sprite && sprite.complete && sprite.naturalWidth > 0) {
      // Flush-trimmed Nano Banana 3 studio jewel sprites fit edge-to-edge cleanly!
      const drawS = s * 0.99;
      ctx.drawImage(sprite, -drawS / 2, -drawS / 2, drawS, drawS);
    } else {
      // Ultra-clean fallback while sprite decodes on first millisecond
      this._drawRoundedRect(-s / 2, -s / 2, s, s, 13);
      ctx.fillStyle = theme.fillTop;
      ctx.fill();
    }
    ctx.restore();

    // Skip glossy gemstone sheen on locked industrial iron tiles; add pulsing crimson lock border instead!
    if (tile.locked) {
      const alertPulse = 0.55 + Math.sin(now * 0.0065) * 0.35;
      ctx.save();
      this._drawRoundedRect(-s * 0.46, -s * 0.46, s * 0.92, s * 0.92, 10);
      ctx.strokeStyle = `rgba(255, 68, 88, ${alertPulse.toFixed(2)})`;
      ctx.lineWidth = 2.6;
      ctx.shadowColor = '#ff2a44';
      ctx.shadowBlur = 12;
      ctx.stroke();

      // 4 crisp pulsing red warning studs in the corners
      const off = s * 0.36;
      ctx.fillStyle = `rgba(255, 92, 108, ${Math.min(1, alertPulse + 0.25).toFixed(2)})`;
      for (const [bx, by] of [[-off, -off], [off, -off], [-off, off], [off, off]]) {
        ctx.beginPath();
        ctx.arc(bx, by, 3.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else {
      // Subtle animated glass specular sheen wave sweeping diagonally across playable jewel tiles!
      const sweepCycle = (now * 0.00055 + phaseOffset * 0.14) % 4.5;
      if (sweepCycle < 0.75) {
        const p = sweepCycle / 0.75;
        ctx.save();
        this._drawRoundedRect(-s * 0.45, -s * 0.45, s * 0.9, s * 0.9, 11);
        ctx.clip();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.24 * Math.sin(p * Math.PI);
        const sx = -s + p * s * 2;
        const g = ctx.createLinearGradient(sx, -s / 2, sx + s * 0.4, s / 2);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(0.5, 'rgba(255,255,255,0.9)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(-s / 2, -s / 2, s, s);
        ctx.restore();
      }
    }

    // Highlighted match rim pulse
    if (highlighted) {
      ctx.save();
      this._drawRoundedRect(-s * 0.47, -s * 0.47, s * 0.94, s * 0.94, 13);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.8;
      ctx.shadowColor = '#7dd3fc';
      ctx.shadowBlur = 14;
      ctx.stroke();
      ctx.restore();
    }

    // Special Core Supercharged Aura + Rotating Halo + Nano Banana 3 Crest!
    if (tile.special) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const pulse = 0.92 + Math.sin(now * 0.008) * 0.1;

      // Rotating energy ring
      ctx.save();
      ctx.rotate(now * 0.0022);
      ctx.strokeStyle = tile.special === 'prism' ? '#ffffff' : theme.fillTop;
      ctx.lineWidth = 2.2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.41 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      const emblem = this.emblems[tile.special];
      if (emblem && emblem.complete && emblem.naturalWidth > 0) {
        ctx.globalAlpha = 0.85;
        ctx.drawImage(emblem, -s * 0.38 * pulse, -s * 0.38 * pulse, s * 0.76 * pulse, s * 0.76 * pulse);
      }
      ctx.restore();

      // Bold jewel center emblem badge so players spot Express / Hub / Prism in 0.1s!
      ctx.save();
      ctx.fillStyle = 'rgba(5, 11, 22, 0.88)';
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.21, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${Math.round(s * 0.25)}px 'Space Grotesk', sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const glyph =
        tile.special === 'beam-h' ? '⇄' : tile.special === 'beam-v' ? '⇅' : tile.special === 'hub' ? '◎' : '✦';
      ctx.fillText(glyph, 0, 1);
      ctx.restore();
    }

    ctx.restore();
  }

  _drawPreviewArcs(matches, now) {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = '#ffffff';
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 16;
    ctx.lineWidth = 3.5;
    ctx.setLineDash([8, 6]);
    ctx.lineDashOffset = -(now * 0.07);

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
    const pulse = (Math.sin(now * 0.007) + 1) * 0.5;
    const y = p.y + this.tileSize / 2;

    ctx.save();
    ctx.strokeStyle = '#ffffff';
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 18;
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    const x1 = p.x + this.tileSize * 0.35 + pulse * 18;
    const x2 = x1 + this.cellStep * 1.05;
    ctx.beginPath();
    ctx.moveTo(x1, y);
    ctx.lineTo(x2, y);
    ctx.lineTo(x2 - 12, y - 10);
    ctx.moveTo(x2, y);
    ctx.lineTo(x2 - 12, y + 10);
    ctx.stroke();
    ctx.restore();
  }

  _drawRoundedRect(x, y, w, h, r) {
    const ctx = this.ctx;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, r);
    } else {
      ctx.rect(x, y, w, h);
    }
  }
}
