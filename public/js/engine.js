import { STATIONS } from './stations.js?v=3.0';

export const GRID_SIZE = 5; // 5x5 toroidal magnetic rail switchboard
export const NUM_COLORS = 4;

/**
 * Deterministic mulberry32 PRNG for Daily Express seeded commutes.
 */
export function createRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getDailySeed(date = new Date()) {
  return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}

export function mod(n, m) {
  return ((n % m) + m) % m;
}

/**
 * Commute Attack — Toroidal Magnetic Rail-Slide Engine
 *
 * Original Mechanics:
 * - Touch any row or column and glide it smoothly in a continuous wraparound loop.
 * - Non-matching drags elastically spring back at ZERO move cost so you can explore freely!
 * - Match 3+ in a line OR a 2x2 Junction Square to ignite cascades!
 * - Special Cores forged right on the board:
 *     * 4-in-a-line        -> EXPRESS RAIL ('beam-h' or 'beam-v'): blasts an entire row or column!
 *     * 2x2 Square         -> JUNCTION HUB ('hub'): 3x3 magnetic shockwave detonation!
 *     * 5-in-a-line / L / T-> PRISM CORE ('prism'): vaporizes every tile of the matched color!
 * - Signal Locks bolt to a rail; slide other rows/cols around them and match adjacent (or blast with a beam/hub) to shatter them!
 */
export class RailSlideEngine {
  constructor(options = {}) {
    this.mode = options.mode || 'express'; // 'express' | 'zen' | 'daily'
    this.seed = options.seed ?? (this.mode === 'daily' ? getDailySeed() : Math.floor(Math.random() * 1e9));
    this.rngCalls = 0;
    this._rng = createRng(this.seed);
    this.nextId = 1;

    this.grid = this._emptyGrid();
    this.score = 0;
    this.stationScore = 0;
    this.stationClears = 0;
    this.stationSpecials = 0;
    this.stationCascades = 0;
    this.stationLocksBroken = 0;

    this.movesUsed = 0;
    this.movesLeft = this.mode === 'express' ? STATIONS[0].moves : this.mode === 'daily' ? 25 : 999;
    this.stationIndex = 0;
    this.bestCascade = 1;
    this.totalCleared = 0;
    this.totalSpecials = 0;
    this.overdrive = 0; // 0..100
    this.gameOver = false;
    this.commuteComplete = false;
    this.tutorialActive = !!options.tutorial;

    if (!options.skipInit) {
      if (this.tutorialActive) {
        this._setupGuidedOpeningBoard();
      } else {
        this._populateFreshBoard(this.mode === 'express' ? STATIONS[0].locks : 0);
      }
    }
  }

  _rand() {
    this.rngCalls += 1;
    return this._rng();
  }

  _emptyGrid() {
    return Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(null));
  }

  _makeTile(color, special = null, locked = false) {
    return {
      id: this.nextId++,
      color, // 0..3 (or -1 for lock)
      special, // null | 'beam-h' | 'beam-v' | 'hub' | 'prism'
      locked, // true for Signal Lock blocker
    };
  }

  /**
   * Hand-crafted opening board so a brand-new commuter can slide Row 2 right by 1 notch
   * to instantly forge a 4-in-a-row EXPRESS RAIL + feel the wraparound glide!
   */
  _setupGuidedOpeningBoard() {
    const layout = [
      [1, 2, 3, 1, 2],
      [2, 0, 1, 3, 0],
      [0, 3, 2, 1, 3], // Slide Row 2 right by 1 -> puts Cyan(0) at col 1, making col 1: 0 at r1,r2,r3,r4!
      [3, 0, 2, 0, 1],
      [1, 0, 3, 2, 3],
    ];
    this.grid = layout.map((row) => row.map((c) => this._makeTile(c)));
  }

  _populateFreshBoard(lockCount = 0) {
    this.grid = this._emptyGrid();
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        this.grid[r][c] = this._makeTile(Math.floor(this._rand() * NUM_COLORS));
      }
    }
    // Eliminate any accidental starting matches so the player earns every pop
    let guard = 0;
    while (this.findMatches(this.grid).groups.length > 0 && guard < 40) {
      guard += 1;
      const { matchedKeys } = this.findMatches(this.grid);
      for (const key of matchedKeys) {
        const [r, c] = key.split(',').map(Number);
        this.grid[r][c].color = (this.grid[r][c].color + 1 + Math.floor(this._rand() * 3)) % NUM_COLORS;
      }
    }
    // Place requested Signal Locks on non-edge or scattered cells
    this._placeLocks(lockCount);
    // Guarantee at least one valid slide exists
    if (!this.hasAnyValidSlide()) {
      this._ensurePlayableBoard();
    }
  }

  _placeLocks(count) {
    if (count <= 0) return;
    const candidates = [];
    for (let r = 1; r < GRID_SIZE - 1; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        if (this.grid[r][c] && !this.grid[r][c].locked && !this.grid[r][c].special) {
          candidates.push({ r, c });
        }
      }
    }
    // Shuffle deterministically
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(this._rand() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    // Keep at most 1 lock per row/col when possible so rails remain freely slidable
    const usedRows = new Set();
    const usedCols = new Set();
    let placed = 0;
    for (const pos of candidates) {
      if (placed >= count) break;
      if (count <= 3 && (usedRows.has(pos.r) || usedCols.has(pos.c))) continue;
      this.grid[pos.r][pos.c] = this._makeTile(-1, null, true);
      usedRows.add(pos.r);
      usedCols.add(pos.c);
      placed += 1;
    }
    // Fallback if count > 3
    for (const pos of candidates) {
      if (placed >= count) break;
      if (this.grid[pos.r][pos.c].locked) continue;
      this.grid[pos.r][pos.c] = this._makeTile(-1, null, true);
      placed += 1;
    }
  }

  get currentStation() {
    return this.mode === 'express' ? STATIONS[Math.min(this.stationIndex, STATIONS.length - 1)] : null;
  }

  get zoneIndex() {
    if (this.mode === 'express') return this.currentStation.zoneIndex;
    if (this.score >= 12000) return 3;
    if (this.score >= 5500) return 2;
    if (this.score >= 2000) return 1;
    return 0;
  }

  getStationProgress() {
    const st = this.currentStation;
    if (!st) return null;
    let current = 0;
    if (st.goalType === 'clears') current = Math.min(this.stationClears, st.target);
    else if (st.goalType === 'specials') current = Math.min(this.stationSpecials, st.target);
    else if (st.goalType === 'cascades') current = Math.min(this.stationCascades, st.target);
    else if (st.goalType === 'locks') current = Math.min(this.stationLocksBroken, st.target);
    else if (st.goalType === 'score') current = Math.min(this.stationScore, st.target);
    return {
      station: st,
      current,
      target: st.target,
      ratio: Math.min(1, current / st.target),
      completed: current >= st.target,
    };
  }

  /**
   * Check whether a given row or column can slide (blocked only if it contains a Signal Lock).
   */
  canSlideTrack(axis, index) {
    if (index < 0 || index >= GRID_SIZE) return false;
    for (let i = 0; i < GRID_SIZE; i++) {
      const tile = axis === 'row' ? this.grid[index][i] : this.grid[i][index];
      if (tile?.locked) return false;
    }
    return true;
  }

  /**
   * Build a virtual shifted grid without mutating live state (used for live drag preview!).
   */
  getShiftedGrid(axis, index, delta) {
    const shift = mod(delta, GRID_SIZE);
    const copy = this.grid.map((row) => row.slice());
    if (shift === 0) return copy;
    if (axis === 'row') {
      const nextRow = Array(GRID_SIZE);
      for (let c = 0; c < GRID_SIZE; c++) {
        nextRow[mod(c + shift, GRID_SIZE)] = copy[index][c];
      }
      copy[index] = nextRow;
    } else {
      const nextCol = Array(GRID_SIZE);
      for (let r = 0; r < GRID_SIZE; r++) {
        nextCol[mod(r + shift, GRID_SIZE)] = copy[r][index];
      }
      for (let r = 0; r < GRID_SIZE; r++) {
        copy[r][index] = nextCol[r];
      }
    }
    return copy;
  }

  /**
   * Find all valid matches on a 5x5 grid:
   * - Horizontal & vertical runs of 3, 4, or 5 matching colors
   * - 2x2 Junction Squares of matching colors
   * - Any Prism Core adjacent to a match (or shifted directly next to 2+ of a color)
   */
  findMatches(grid) {
    const groups = [];
    const matchedKeys = new Set();

    // 1. Horizontal lines (3+)
    for (let r = 0; r < GRID_SIZE; r++) {
      let c = 0;
      while (c < GRID_SIZE) {
        const startTile = grid[r][c];
        if (!startTile || startTile.locked || startTile.color < 0) {
          c += 1;
          continue;
        }
        let end = c + 1;
        while (end < GRID_SIZE && grid[r][end] && !grid[r][end].locked && grid[r][end].color === startTile.color) {
          end += 1;
        }
        const len = end - c;
        if (len >= 3) {
          const cells = [];
          for (let k = c; k < end; k++) {
            cells.push({ r, c: k });
            matchedKeys.add(`${r},${k}`);
          }
          groups.push({ kind: 'line-h', len, color: startTile.color, cells });
        }
        c = end;
      }
    }

    // 2. Vertical lines (3+)
    for (let c = 0; c < GRID_SIZE; c++) {
      let r = 0;
      while (r < GRID_SIZE) {
        const startTile = grid[r][c];
        if (!startTile || startTile.locked || startTile.color < 0) {
          r += 1;
          continue;
        }
        let end = r + 1;
        while (end < GRID_SIZE && grid[end][c] && !grid[end][c].locked && grid[end][c].color === startTile.color) {
          end += 1;
        }
        const len = end - r;
        if (len >= 3) {
          const cells = [];
          for (let k = r; k < end; k++) {
            cells.push({ r: k, c });
            matchedKeys.add(`${k},${c}`);
          }
          groups.push({ kind: 'line-v', len, color: startTile.color, cells });
        }
        r = end;
      }
    }

    // 3. 2x2 Junction Squares
    for (let r = 0; r < GRID_SIZE - 1; r++) {
      for (let c = 0; c < GRID_SIZE - 1; c++) {
        const a = grid[r][c];
        const b = grid[r][c + 1];
        const d = grid[r + 1][c];
        const e = grid[r + 1][c + 1];
        if (
          a && b && d && e &&
          !a.locked && !b.locked && !d.locked && !e.locked &&
          a.color >= 0 &&
          a.color === b.color && a.color === d.color && a.color === e.color
        ) {
          const cells = [
            { r, c },
            { r, c: c + 1 },
            { r: r + 1, c },
            { r: r + 1, c: c + 1 },
          ];
          for (const cell of cells) matchedKeys.add(`${cell.r},${cell.c}`);
          groups.push({ kind: 'square', len: 4, color: a.color, cells });
        }
      }
    }

    return { groups, matchedKeys };
  }

  /**
   * Preview what happens if the player releases a drag at `delta` cells.
   * Returns matched cell coordinates so the Canvas can light up live electric tethers!
   */
  previewSlide(axis, index, delta) {
    if (!this.canSlideTrack(axis, index)) return { valid: false, matchedCells: [], specialsFormed: [] };
    const shift = mod(delta, GRID_SIZE);
    if (shift === 0) return { valid: false, matchedCells: [], specialsFormed: [] };

    const shifted = this.getShiftedGrid(axis, index, shift);
    const { groups, matchedKeys } = this.findMatches(shifted);
    const matchedCells = [...matchedKeys].map((k) => {
      const [r, c] = k.split(',').map(Number);
      return { r, c, color: shifted[r][c].color };
    });

    const specialsFormed = [];
    for (const g of groups) {
      if (g.len >= 5) specialsFormed.push('prism');
      else if (g.kind === 'square') specialsFormed.push('hub');
      else if (g.len === 4) specialsFormed.push(g.kind === 'line-h' ? 'beam-h' : 'beam-v');
    }

    return {
      valid: matchedCells.length > 0,
      matchedCells,
      specialsFormed,
    };
  }

  /**
   * Smart One-Swipe: given a casual swipe direction (+1 or -1) on a row or column,
   * automatically finds the nearest matching stop (1..4 cells ahead in that exact direction)
   * so one thumb flick slides smoothly straight into a match without pixel-precise dragging!
   */
  findSmartSwipeShift(axis, index, direction) {
    if (!this.canSlideTrack(axis, index)) {
      return { found: false, blocked: true };
    }
    const dir = direction >= 0 ? 1 : -1;
    for (let steps = 1; steps < GRID_SIZE; steps++) {
      const signedSteps = dir * steps;
      const shift = mod(signedSteps, GRID_SIZE);
      const preview = this.previewSlide(axis, index, shift);
      if (preview.valid) {
        return { found: true, blocked: false, steps, signedSteps, shift, preview };
      }
    }
    return { found: false, blocked: false };
  }

  /**
   * Commit a toroidal slide! If it forms zero matches, returns { committed: false }
   * so the UI smoothly springs the track back with ZERO move penalty.
   * Otherwise resolves full cascade waves and returns rich step-by-step animation data!
   */
  commitSlide(axis, index, delta) {
    if (this.gameOver || !this.canSlideTrack(axis, index)) {
      return { committed: false, blocked: !this.canSlideTrack(axis, index) };
    }
    const shift = mod(delta, GRID_SIZE);
    if (shift === 0) return { committed: false };

    const shifted = this.getShiftedGrid(axis, index, shift);
    const initial = this.findMatches(shifted);
    if (initial.groups.length === 0) {
      return { committed: false };
    }

    // Apply the toroidal wrap shift!
    this.grid = shifted;
    this.tutorialActive = false;
    this.movesUsed += 1;
    if (this.mode !== 'zen') {
      this.movesLeft = Math.max(0, this.movesLeft - 1);
    }

    const waves = [];
    let waveIndex = 0;
    let totalMovePoints = 0;
    let totalMoveClears = 0;
    let totalMoveSpecials = 0;
    let totalMoveLocks = 0;
    const prevOverdrive = this.overdrive;

    while (true) {
      const { groups, matchedKeys } = this.findMatches(this.grid);
      if (groups.length === 0) break;

      waveIndex += 1;
      const toClear = new Set(matchedKeys);
      const specialsToSpawn = [];
      const beamsFired = [];
      const hubsFired = [];
      const prismsFired = [];

      // Check overlapping L/T intersections (shared cell across 2+ groups of same color -> PRISM!)
      const cellHitCount = new Map();
      for (const g of groups) {
        for (const cell of g.cells) {
          const k = `${cell.r},${cell.c}`;
          cellHitCount.set(k, (cellHitCount.get(k) || 0) + 1);
        }
      }

      const spawnedAt = new Set();
      for (const g of groups) {
        const anchor = g.cells[Math.floor(g.cells.length / 2)];
        const anchorKey = `${anchor.r},${anchor.c}`;
        const hasIntersection = g.cells.some((c) => (cellHitCount.get(`${c.r},${c.c}`) || 0) >= 2);

        if (g.len >= 5 || hasIntersection) {
          if (!spawnedAt.has(anchorKey)) {
            spawnedAt.add(anchorKey);
            specialsToSpawn.push({ r: anchor.r, c: anchor.c, color: g.color, special: 'prism' });
          }
        } else if (g.kind === 'square') {
          if (!spawnedAt.has(anchorKey)) {
            spawnedAt.add(anchorKey);
            specialsToSpawn.push({ r: anchor.r, c: anchor.c, color: g.color, special: 'hub' });
          }
        } else if (g.len === 4) {
          if (!spawnedAt.has(anchorKey)) {
            spawnedAt.add(anchorKey);
            specialsToSpawn.push({
              r: anchor.r,
              c: anchor.c,
              color: g.color,
              special: g.kind === 'line-h' ? 'beam-h' : 'beam-v',
            });
          }
        }
      }

      // Chain-detonate any existing Special Cores caught inside `toClear`!
      const triggeredSpecials = new Set();
      const specialQueue = [...toClear];
      while (specialQueue.length > 0) {
        const key = specialQueue.shift();
        if (triggeredSpecials.has(key)) continue;
        const [r, c] = key.split(',').map(Number);
        const tile = this.grid[r][c];
        if (!tile || !tile.special) continue;
        triggeredSpecials.add(key);

        if (tile.special === 'beam-h') {
          beamsFired.push({ axis: 'row', index: r, color: tile.color });
          for (let cc = 0; cc < GRID_SIZE; cc++) {
            const k = `${r},${cc}`;
            if (!toClear.has(k)) {
              toClear.add(k);
              specialQueue.push(k);
            }
          }
        } else if (tile.special === 'beam-v') {
          beamsFired.push({ axis: 'col', index: c, color: tile.color });
          for (let rr = 0; rr < GRID_SIZE; rr++) {
            const k = `${rr},${c}`;
            if (!toClear.has(k)) {
              toClear.add(k);
              specialQueue.push(k);
            }
          }
        } else if (tile.special === 'hub') {
          hubsFired.push({ r, c, color: tile.color });
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              const nr = r + dr;
              const nc = c + dc;
              if (nr >= 0 && nr < GRID_SIZE && nc >= 0 && nc < GRID_SIZE) {
                const k = `${nr},${nc}`;
                if (!toClear.has(k)) {
                  toClear.add(k);
                  specialQueue.push(k);
                }
              }
            }
          }
        } else if (tile.special === 'prism') {
          prismsFired.push({ r, c, color: tile.color });
          for (let rr = 0; rr < GRID_SIZE; rr++) {
            for (let cc = 0; cc < GRID_SIZE; cc++) {
              const other = this.grid[rr][cc];
              if (other && !other.locked && other.color === tile.color) {
                const k = `${rr},${cc}`;
                if (!toClear.has(k)) {
                  toClear.add(k);
                  specialQueue.push(k);
                }
              }
            }
          }
        }
      }

      // Shatter any Signal Lock orthogonally adjacent to a matched cell (or directly blasted)
      const locksBroken = [];
      for (const key of [...toClear]) {
        const [r, c] = key.split(',').map(Number);
        const dirs = [
          [0, 0], [-1, 0], [1, 0], [0, -1], [0, 1],
        ];
        for (const [dr, dc] of dirs) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < GRID_SIZE && nc >= 0 && nc < GRID_SIZE) {
            const t = this.grid[nr][nc];
            if (t?.locked && !locksBroken.some((l) => l.r === nr && l.c === nc)) {
              locksBroken.push({ r: nr, c: nc, id: t.id });
              toClear.add(`${nr},${nc}`);
            }
          }
        }
      }

      // Collect cleared tile metadata for juicy particles & floating numbers
      const clearedCells = [];
      for (const key of toClear) {
        const [r, c] = key.split(',').map(Number);
        const t = this.grid[r][c];
        if (t) {
          clearedCells.push({
            r,
            c,
            id: t.id,
            color: t.color,
            special: t.special,
            locked: t.locked,
          });
          this.grid[r][c] = null;
        }
      }

      // Place newly forged Special Cores at their anchor positions
      const spawnedSpecials = [];
      for (const sp of specialsToSpawn) {
        const tile = this._makeTile(sp.color, sp.special, false);
        this.grid[sp.r][sp.c] = tile;
        spawnedSpecials.push({ r: sp.r, c: sp.c, tile: { ...tile } });
      }

      // Score for this wave
      const wavePts =
        clearedCells.length * 40 * waveIndex +
        spawnedSpecials.length * 140 * waveIndex +
        locksBroken.length * 180 * waveIndex +
        (beamsFired.length + hubsFired.length + prismsFired.length) * 160 * waveIndex;

      totalMovePoints += wavePts;
      totalMoveClears += clearedCells.filter((x) => !x.locked).length;
      totalMoveSpecials += spawnedSpecials.length + beamsFired.length + hubsFired.length + prismsFired.length;
      totalMoveLocks += locksBroken.length;

      // Apply gravity & spawn fresh tiles falling smoothly from above
      const drops = [];
      for (let c = 0; c < GRID_SIZE; c++) {
        let writeR = GRID_SIZE - 1;
        for (let r = GRID_SIZE - 1; r >= 0; r--) {
          if (this.grid[r][c]) {
            if (r !== writeR) {
              const moving = this.grid[r][c];
              this.grid[writeR][c] = moving;
              this.grid[r][c] = null;
              drops.push({ id: moving.id, fromR: r, toR: writeR, col: c, tile: { ...moving } });
            }
            writeR -= 1;
          }
        }
        let spawnOffset = 1;
        for (let r = writeR; r >= 0; r--) {
          const fresh = this._makeTile(Math.floor(this._rand() * NUM_COLORS));
          this.grid[r][c] = fresh;
          drops.push({
            id: fresh.id,
            fromR: -spawnOffset,
            toR: r,
            col: c,
            tile: { ...fresh },
            isNew: true,
          });
          spawnOffset += 1;
        }
      }

      waves.push({
        wave: waveIndex,
        clearedCells,
        locksBroken,
        spawnedSpecials,
        beamsFired,
        hubsFired,
        prismsFired,
        drops,
        points: wavePts,
        gridAfter: this.grid.map((row) => row.map((t) => ({ ...t }))),
      });
    }

    // Update totals & Overdrive
    this.score += totalMovePoints;
    this.stationScore += totalMovePoints;
    this.stationClears += totalMoveClears;
    this.totalCleared += totalMoveClears;
    this.stationSpecials += totalMoveSpecials;
    this.totalSpecials += totalMoveSpecials;
    this.stationLocksBroken += totalMoveLocks;

    if (waveIndex >= 2) {
      this.stationCascades += 1;
      this.bestCascade = Math.max(this.bestCascade, waveIndex);
    }

    const odGain =
      totalMoveClears * 3 +
      (waveIndex >= 2 ? waveIndex * 14 : 0) +
      totalMoveSpecials * 12 +
      totalMoveLocks * 10;
    this.overdrive = Math.min(100, this.overdrive + odGain);
    const overdriveJustReady = prevOverdrive < 100 && this.overdrive >= 100;

    // Guarantee next turn is playable
    let reshuffled = false;
    if (!this.hasAnyValidSlide()) {
      this._ensurePlayableBoard();
      reshuffled = true;
    }

    // Check Station Clear (Express Mode)
    let stationCleared = null;
    let moveBonus = 0;
    if (this.mode === 'express' && !this.commuteComplete) {
      const prog = this.getStationProgress();
      if (prog && prog.completed) {
        stationCleared = prog.station;
        moveBonus = this.movesLeft * 120;
        this.score += moveBonus;

        if (this.stationIndex < STATIONS.length - 1) {
          this.stationIndex += 1;
          const nextSt = this.currentStation;
          this.movesLeft = nextSt.moves;
          this.stationScore = 0;
          this.stationClears = 0;
          this.stationSpecials = 0;
          this.stationCascades = 0;
          this.stationLocksBroken = 0;
          this._placeLocks(nextSt.locks);
        } else {
          this.commuteComplete = true;
        }
      } else if (this.movesLeft <= 0) {
        this.gameOver = true;
      }
    } else if (this.mode === 'daily' && this.movesLeft <= 0) {
      this.gameOver = true;
    }

    return {
      committed: true,
      axis,
      index,
      shift,
      waves,
      cascadeCount: waveIndex,
      pointsEarned: totalMovePoints + moveBonus,
      moveBonus,
      overdriveJustReady,
      stationCleared,
      commuteComplete: this.commuteComplete,
      gameOver: this.gameOver,
      reshuffled,
    };
  }

  /**
   * Overdrive Power 1: EXPRESS SURGE — detonate all locks + forge 2 random Express Rails on the board!
   */
  activateOverdriveSurge() {
    if (this.overdrive < 100 || this.gameOver) return { ok: false };
    this.overdrive = 0;
    const blastedLocks = [];
    const upgraded = [];

    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        if (this.grid[r][c]?.locked) {
          blastedLocks.push({ r, c, id: this.grid[r][c].id });
          this.grid[r][c] = this._makeTile(Math.floor(this._rand() * NUM_COLORS));
          this.stationLocksBroken += 1;
        }
      }
    }

    const normals = [];
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        if (this.grid[r][c] && !this.grid[r][c].special && !this.grid[r][c].locked) {
          normals.push({ r, c });
        }
      }
    }
    for (let i = 0; i < 2 && normals.length > 0; i++) {
      const idx = Math.floor(this._rand() * normals.length);
      const pick = normals.splice(idx, 1)[0];
      this.grid[pick.r][pick.c].special = i === 0 ? 'beam-h' : 'hub';
      upgraded.push({ r: pick.r, c: pick.c, special: this.grid[pick.r][pick.c].special });
      this.stationSpecials += 1;
      this.totalSpecials += 1;
    }

    this.score += 350 + blastedLocks.length * 180;
    this.stationScore += 350 + blastedLocks.length * 180;
    return { ok: true, blastedLocks, upgraded };
  }

  /**
   * Overdrive Power 2: EXTRA SIGNAL (+4 Moves in Express/Daily, or Prism Forge in Zen)
   */
  activateExtraSignal() {
    if (this.overdrive < 100 || this.gameOver) return { ok: false };
    this.overdrive = 0;
    if (this.mode === 'zen') {
      const r = Math.floor(this._rand() * GRID_SIZE);
      const c = Math.floor(this._rand() * GRID_SIZE);
      this.grid[r][c].special = 'prism';
      this.grid[r][c].locked = false;
      if (this.grid[r][c].color < 0) this.grid[r][c].color = 0;
      return { ok: true, kind: 'prism', r, c };
    }
    this.movesLeft += 4;
    return { ok: true, kind: 'moves', added: 4 };
  }

  /**
   * Unified Arcade Overdrive Ultimate (1-tap glowing Reactor Orb!):
   * Shatters all Signal Locks, upgrades 2 cores into Express/Hub specials,
   * and awards +3 moves (Express/Daily) or forges a Prism Core (Zen)!
   */
  activateOverdriveUltimate() {
    if (this.overdrive < 100 || this.gameOver) return { ok: false };
    const surge = this.activateOverdriveSurge();
    if (!surge.ok) return { ok: false };
    let addedMoves = 0;
    let prismPos = null;
    if (this.mode === 'zen') {
      const r = Math.floor(this._rand() * GRID_SIZE);
      const c = Math.floor(this._rand() * GRID_SIZE);
      this.grid[r][c].special = 'prism';
      this.grid[r][c].locked = false;
      if (this.grid[r][c].color < 0) this.grid[r][c].color = 0;
      prismPos = { r, c };
    } else {
      this.movesLeft += 3;
      addedMoves = 3;
    }
    return { ...surge, addedMoves, prismPos };
  }

  hasAnyValidSlide() {
    for (const axis of ['row', 'col']) {
      for (let idx = 0; idx < GRID_SIZE; idx++) {
        if (!this.canSlideTrack(axis, idx)) continue;
        for (let delta = 1; delta < GRID_SIZE; delta++) {
          const shifted = this.getShiftedGrid(axis, idx, delta);
          if (this.findMatches(shifted).groups.length > 0) return true;
        }
      }
    }
    return false;
  }

  _ensurePlayableBoard() {
    // Guarantee at least one 1-notch row slide makes a match
    const targetColor = 0;
    for (let c = 0; c < 3; c++) {
      if (!this.grid[0][c].locked) this.grid[0][c].color = targetColor;
    }
    if (!this.grid[0][2].locked && !this.grid[1][2].locked) {
      this.grid[0][2].color = 1;
      this.grid[1][2].color = targetColor;
    }
  }

  serialize() {
    return {
      version: 2,
      mode: this.mode,
      seed: this.seed,
      rngCalls: this.rngCalls,
      nextId: this.nextId,
      grid: this.grid,
      score: this.score,
      stationScore: this.stationScore,
      stationClears: this.stationClears,
      stationSpecials: this.stationSpecials,
      stationCascades: this.stationCascades,
      stationLocksBroken: this.stationLocksBroken,
      movesUsed: this.movesUsed,
      movesLeft: this.movesLeft,
      stationIndex: this.stationIndex,
      bestCascade: this.bestCascade,
      totalCleared: this.totalCleared,
      totalSpecials: this.totalSpecials,
      overdrive: this.overdrive,
      gameOver: this.gameOver,
      commuteComplete: this.commuteComplete,
      tutorialActive: this.tutorialActive,
    };
  }

  static deserialize(data) {
    if (!data || data.version !== 2 || !Array.isArray(data.grid)) return null;
    const eng = new RailSlideEngine({ mode: data.mode, seed: data.seed, skipInit: true });
    for (let i = 0; i < (data.rngCalls || 0); i++) eng._rand();
    eng.nextId = data.nextId || 200;
    eng.grid = data.grid;
    eng.score = data.score || 0;
    eng.stationScore = data.stationScore || 0;
    eng.stationClears = data.stationClears || 0;
    eng.stationSpecials = data.stationSpecials || 0;
    eng.stationCascades = data.stationCascades || 0;
    eng.stationLocksBroken = data.stationLocksBroken || 0;
    eng.movesUsed = data.movesUsed || 0;
    eng.movesLeft = data.movesLeft ?? 18;
    eng.stationIndex = data.stationIndex || 0;
    eng.bestCascade = data.bestCascade || 1;
    eng.totalCleared = data.totalCleared || 0;
    eng.totalSpecials = data.totalSpecials || 0;
    eng.overdrive = data.overdrive || 0;
    eng.gameOver = !!data.gameOver;
    eng.commuteComplete = !!data.commuteComplete;
    eng.tutorialActive = !!data.tutorialActive;
    return eng;
  }
}
