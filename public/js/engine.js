import { STATIONS } from './stations.js';

export const ROWS = 5;
export const COLS = 4;

/**
 * Deterministic mulberry32 PRNG for Daily Express seeded boards.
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
  const y = date.getFullYear();
  const m = date.getMonth() + 1;
  const d = date.getDate();
  return y * 10000 + m * 100 + d;
}

const DIR_VECTORS = {
  up: { dr: -1, dc: 0 },
  down: { dr: 1, dc: 0 },
  left: { dr: 0, dc: -1 },
  right: { dr: 0, dc: 1 },
};

const CARDINALS = [
  { dir: 'up', dr: -1, dc: 0 },
  { dir: 'down', dr: 1, dc: 0 },
  { dir: 'left', dr: 0, dc: -1 },
  { dir: 'right', dr: 0, dc: 1 },
];

export class CommuteEngine {
  constructor(options = {}) {
    this.mode = options.mode || 'express'; // 'express' | 'endless' | 'daily'
    this.seed = options.seed ?? (this.mode === 'daily' ? getDailySeed() : Math.floor(Math.random() * 1e9));
    this.rngCalls = 0;
    this._rng = createRng(this.seed);
    this.nextTileId = 1;

    this.grid = this._emptyGrid();
    this.score = 0;
    this.moves = 0;
    this.bestChain = 1;
    this.totalChains = 0;
    this.peakTile = 2;
    this.overdrive = 0; // 0..100
    this.undosLeft = this.mode === 'express' ? 2 : 3;

    // Express mode progression
    this.stationIndex = 0; // 0..STATIONS.length-1
    this.stationChains = 0;
    this.stationLocksShattered = 0;
    this.stationHitChain3 = false;
    this.commuteComplete = false;
    this.continuingAfterWin = false;

    this.gameOver = false;
    this.undoStack = [];
    this.tutorialStep = options.tutorial ? 0 : -1;

    if (options.tutorial) {
      this._setupTutorialBoard();
    } else if (!options.skipInit) {
      this._initBoard();
    }
  }

  _rand() {
    this.rngCalls += 1;
    return this._rng();
  }

  _emptyGrid() {
    return Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  }

  _makeTile(value, row, col, type = 'core') {
    return {
      id: this.nextTileId++,
      value,
      row,
      col,
      type, // 'core' | 'lock'
    };
  }

  _initBoard() {
    this.spawnTile(2);
    this.spawnTile(2);
    this.spawnTile(this._rand() < 0.35 ? 4 : 2);
    this._recomputePeak();
  }

  /**
   * Guided 2-move spark board:
   * Move 1: Swipe RIGHT merges two 2s -> 4.
   * Move 2: Swipe DOWN launches that 4 across 3 empty cells into another 4 -> 8,
   *         which magnetically pulls a waiting 8 horizontally -> 16 (x2 Slam Chain!).
   */
  _setupTutorialBoard() {
    this.grid = this._emptyGrid();
    // Move 1 (RIGHT): (0,2)=2 slides 1 cell into (0,3)=2 -> clean 4 at (0,3)
    // Move 2 (DOWN) : (0,3)=4 rockets 4 cells into (4,3)=4 -> 8 SLAM -> pulls (4,2)=8 -> 16 (x2 CHAIN!)
    this.grid[0][2] = this._makeTile(2, 0, 2);
    this.grid[0][3] = this._makeTile(2, 0, 3);
    this.grid[4][3] = this._makeTile(4, 4, 3);
    this.grid[4][0] = this._makeTile(8, 4, 0);
    this._recomputePeak();
  }

  get currentStation() {
    if (this.mode !== 'express') return null;
    return STATIONS[Math.min(this.stationIndex, STATIONS.length - 1)];
  }

  get zoneIndex() {
    if (this.mode === 'express') {
      return this.currentStation.zoneIndex;
    }
    if (this.peakTile >= 512) return 3;
    if (this.peakTile >= 128) return 2;
    if (this.peakTile >= 32) return 1;
    return 0;
  }

  getStationProgress() {
    const st = this.currentStation;
    if (!st) return null;
    let current = 0;
    if (st.goalType === 'tile') current = Math.min(this.peakTile, st.target);
    else if (st.goalType === 'chains') current = Math.min(this.stationChains, st.target);
    else if (st.goalType === 'locks') current = Math.min(this.stationLocksShattered, st.target);
    else if (st.goalType === 'chain3') current = this.stationHitChain3 ? 1 : 0;
    else if (st.goalType === 'score') current = Math.min(this.score, st.target);

    const ratio = st.goalType === 'tile'
      ? Math.min(1, Math.log2(Math.max(2, current)) / Math.log2(st.target))
      : Math.min(1, current / st.target);

    return {
      station: st,
      current,
      target: st.target,
      ratio,
      completed: current >= st.target,
    };
  }

  _recomputePeak() {
    let max = 2;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const t = this.grid[r][c];
        if (t && t.type === 'core' && t.value > max) max = t.value;
      }
    }
    this.peakTile = Math.max(this.peakTile, max);
  }

  _snapshot() {
    return {
      grid: this.grid.map((row) => row.map((t) => (t ? { ...t } : null))),
      score: this.score,
      moves: this.moves,
      bestChain: this.bestChain,
      totalChains: this.totalChains,
      peakTile: this.peakTile,
      overdrive: this.overdrive,
      stationIndex: this.stationIndex,
      stationChains: this.stationChains,
      stationLocksShattered: this.stationLocksShattered,
      stationHitChain3: this.stationHitChain3,
      commuteComplete: this.commuteComplete,
      gameOver: this.gameOver,
      nextTileId: this.nextTileId,
    };
  }

  _restoreSnapshot(snap) {
    this.grid = snap.grid.map((row) => row.map((t) => (t ? { ...t } : null)));
    this.score = snap.score;
    this.moves = snap.moves;
    this.bestChain = snap.bestChain;
    this.totalChains = snap.totalChains;
    this.peakTile = snap.peakTile;
    this.overdrive = snap.overdrive;
    this.stationIndex = snap.stationIndex;
    this.stationChains = snap.stationChains;
    this.stationLocksShattered = snap.stationLocksShattered;
    this.stationHitChain3 = snap.stationHitChain3;
    this.commuteComplete = snap.commuteComplete;
    this.gameOver = snap.gameOver;
    this.nextTileId = snap.nextTileId;
  }

  undo() {
    if (this.undosLeft <= 0 || this.undoStack.length === 0) return false;
    const snap = this.undoStack.pop();
    this._restoreSnapshot(snap);
    this.undosLeft -= 1;
    return true;
  }

  /**
   * Pure dry-run simulation of a swipe direction so UI can preview Slam sightlines
   * while the player's thumb is dragging before release!
   */
  previewMove(dir) {
    if (!DIR_VECTORS[dir]) return { moved: false, slams: [], chains: [], locksToBreak: [] };
    const clone = this.cloneForSimulation();
    const res = clone._resolveMoveCore(dir, true);
    return {
      moved: res.moved,
      slams: res.slams,
      chains: res.chains,
      locksToBreak: res.locksShattered,
      maxChain: res.maxChain,
      freeTurn: res.maxChain >= 3,
    };
  }

  cloneForSimulation() {
    const copy = new CommuteEngine({ mode: this.mode, seed: this.seed, skipInit: true });
    copy._restoreSnapshot(this._snapshot());
    copy.undosLeft = this.undosLeft;
    return copy;
  }

  /**
   * Execute a player swipe in 'up' | 'down' | 'left' | 'right'.
   * Returns a rich event payload for smooth animations, audio cues, and haptics.
   */
  move(dir) {
    if (this.gameOver || !DIR_VECTORS[dir]) {
      return { moved: false };
    }

    // Tutorial gating: keep the 2-step spark deterministic & rewarding
    if (this.tutorialStep === 0 && dir !== 'right') {
      return { moved: false, tutorialHint: 'right' };
    }
    if (this.tutorialStep === 1 && dir !== 'down') {
      return { moved: false, tutorialHint: 'down' };
    }

    const preSnap = this._snapshot();
    const prevPeak = this.peakTile;
    const res = this._resolveMoveCore(dir, false);

    if (!res.moved) {
      return { moved: false };
    }

    this.undoStack.push(preSnap);
    if (this.undoStack.length > 8) this.undoStack.shift();

    this.moves += 1;
    this.score += res.pointsEarned;

    if (res.maxChain >= 2) {
      this.totalChains += 1;
      this.stationChains += 1;
      this.bestChain = Math.max(this.bestChain, res.maxChain);
    }
    if (res.maxChain >= 3) {
      this.stationHitChain3 = true;
    }
    if (res.locksShattered.length > 0) {
      this.stationLocksShattered += res.locksShattered.length;
    }

    // Overdrive meter charge
    let overdriveGain = res.primaryMerges.length * 4;
    if (res.maxChain === 2) overdriveGain += 22;
    else if (res.maxChain === 3) overdriveGain += 38;
    else if (res.maxChain >= 4) overdriveGain += 55;
    overdriveGain += res.locksShattered.length * 14;

    const wasReady = this.overdrive >= 100;
    this.overdrive = Math.min(100, this.overdrive + overdriveGain);
    const overdriveJustReady = !wasReady && this.overdrive >= 100;

    // x4+ Chain Auto-Sweep bonus: remove one lowest-tier 2 tile
    let autoSwept = null;
    if (res.maxChain >= 4) {
      autoSwept = this._sweepLowestTiles(1)[0] || null;
    }

    // Free turn on x3+ chains (skip spawn!), or tutorial step progression
    let spawned = null;
    const freeTurn = res.maxChain >= 3;
    if (this.tutorialStep === 0) {
      this.tutorialStep = 1;
    } else if (this.tutorialStep === 1) {
      this.tutorialStep = -1;
      spawned = this.spawnTile(2);
    } else if (!freeTurn) {
      spawned = this.spawnTile();
    }

    this._recomputePeak();
    const newMilestone =
      this.peakTile > prevPeak && [64, 128, 256, 512, 1024, 2048, 4096].includes(this.peakTile)
        ? this.peakTile
        : null;

    // Check Express station clear
    let stationCleared = null;
    let clearedClutter = [];
    let locksSpawned = [];
    if (this.mode === 'express' && !this.commuteComplete) {
      const prog = this.getStationProgress();
      if (prog && prog.completed) {
        stationCleared = prog.station;
        if (this.stationIndex < STATIONS.length - 1) {
          this.stationIndex += 1;
          this.stationChains = 0;
          this.stationLocksShattered = 0;
          this.stationHitChain3 = false;
          this.undosLeft = Math.min(3, this.undosLeft + 1);
          clearedClutter = this._sweepLowestTiles(2);
          const nextStation = this.currentStation;
          for (let i = 0; i < (nextStation.locksToSpawn || 0); i++) {
            const lk = this._spawnSignalLock();
            if (lk) locksSpawned.push(lk);
          }
        } else {
          this.commuteComplete = true;
        }
      }
    }

    this.gameOver = !this.hasAnyValidMove();

    return {
      moved: true,
      dir,
      slides: res.slides,
      primaryMerges: res.primaryMerges,
      slams: res.slams,
      chains: res.chains,
      locksShattered: res.locksShattered,
      maxChain: res.maxChain,
      pointsEarned: res.pointsEarned,
      freeTurn,
      autoSwept,
      spawned,
      overdriveJustReady,
      newMilestone,
      stationCleared,
      clearedClutter,
      locksSpawned,
      commuteComplete: this.commuteComplete && !this.continuingAfterWin,
      gameOver: this.gameOver,
    };
  }

  _resolveMoveCore(dir, isPreview) {
    const { dr, dc } = DIR_VECTORS[dir];
    const rowOrder = dr === 1 ? [4, 3, 2, 1, 0] : [0, 1, 2, 3, 4];
    const colOrder = dc === 1 ? [3, 2, 1, 0] : [0, 1, 2, 3];

    let moved = false;
    let pointsEarned = 0;
    const slides = [];
    const primaryMerges = [];
    const slams = [];
    const chains = [];
    const locksShattered = [];
    const mergedThisTurn = new Set();

    // Phase 1: Slide & Primary Merge (Signal Locks stay bolted to the track)
    for (const r of rowOrder) {
      for (const c of colOrder) {
        const tile = this.grid[r][c];
        if (!tile || tile.type === 'lock') continue;

        let curR = r;
        let curC = c;
        let nextR = curR + dr;
        let nextC = curC + dc;

        while (nextR >= 0 && nextR < ROWS && nextC >= 0 && nextC < COLS && !this.grid[nextR][nextC]) {
          curR = nextR;
          curC = nextC;
          nextR = curR + dr;
          nextC = curC + dc;
        }

        const distToEmpty = Math.abs(curR - r) + Math.abs(curC - c);
        const blocker =
          nextR >= 0 && nextR < ROWS && nextC >= 0 && nextC < COLS ? this.grid[nextR][nextC] : null;

        if (
          blocker &&
          blocker.type === 'core' &&
          blocker.value === tile.value &&
          !mergedThisTurn.has(blocker.id)
        ) {
          const totalTravel = distToEmpty + 1;
          const newValue = tile.value * 2;
          const forged = this._makeTile(newValue, nextR, nextC, 'core');

          this.grid[r][c] = null;
          this.grid[nextR][nextC] = forged;
          mergedThisTurn.add(forged.id);
          moved = true;

          pointsEarned += newValue;
          slides.push({
            id: tile.id,
            fromR: r,
            fromC: c,
            toR: nextR,
            toC: nextC,
            value: tile.value,
            distance: totalTravel,
            charged: totalTravel >= 2,
            consumed: true,
          });
          primaryMerges.push({
            id: forged.id,
            row: nextR,
            col: nextC,
            value: newValue,
            distance: totalTravel,
            isSlam: totalTravel >= 2,
          });

          if (totalTravel >= 2) {
            // Kinetic Slam!
            pointsEarned += Math.round(newValue * 0.5);
            slams.push({
              tileId: forged.id,
              row: nextR,
              col: nextC,
              value: newValue,
              distance: totalTravel,
            });
          }
        } else if (distToEmpty > 0) {
          this.grid[r][c] = null;
          tile.row = curR;
          tile.col = curC;
          this.grid[curR][curC] = tile;
          moved = true;

          slides.push({
            id: tile.id,
            fromR: r,
            fromC: c,
            toR: curR,
            toC: curC,
            value: tile.value,
            distance: distToEmpty,
            charged: distToEmpty >= 2,
            consumed: false,
          });
        }
      }
    }

    // Phase 2: Deterministic Magnetic Resonance Chains from every Kinetic Slam!
    let maxChain = primaryMerges.length > 0 ? 1 : 0;
    const pulseQueue = slams.map((s) => ({ row: s.row, col: s.col, chainStep: 1 }));

    while (pulseQueue.length > 0) {
      const current = pulseQueue.shift();
      const source = this.grid[current.row][current.col];
      if (!source || source.type !== 'core') continue;

      // Scan 4 cardinal lines of sight
      const visibleMatches = [];
      for (const vec of CARDINALS) {
        let nr = current.row + vec.dr;
        let nc = current.col + vec.dc;
        let dist = 1;
        while (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) {
          const cell = this.grid[nr][nc];
          if (cell) {
            if (cell.type === 'lock') {
              // Shockwave shatters Signal Locks on line of sight!
              this.grid[nr][nc] = null;
              const lockPts = 150 * current.chainStep;
              pointsEarned += lockPts;
              locksShattered.push({
                id: cell.id,
                row: nr,
                col: nc,
                fromR: current.row,
                fromC: current.col,
                points: lockPts,
                chainStep: current.chainStep,
              });
            } else if (cell.type === 'core' && cell.value === source.value) {
              visibleMatches.push({ tile: cell, row: nr, col: nc, dist, dir: vec.dir });
            }
            break; // First non-empty tile blocks further sight along this ray
          }
          nr += vec.dr;
          nc += vec.dc;
          dist += 1;
        }
      }

      if (visibleMatches.length > 0) {
        // Deterministic priority: closest tile first, then top-left order
        visibleMatches.sort((a, b) => a.dist - b.dist || a.row - b.row || a.col - b.col);
        const target = visibleMatches[0];

        const nextChainStep = current.chainStep + 1;
        maxChain = Math.max(maxChain, nextChainStep);

        const chainedValue = source.value * 2;
        const chainedTile = this._makeTile(chainedValue, current.row, current.col, 'core');

        this.grid[target.row][target.col] = null;
        this.grid[current.row][current.col] = chainedTile;

        const chainPts = chainedValue * nextChainStep;
        pointsEarned += chainPts;

        chains.push({
          step: nextChainStep,
          fromR: target.row,
          fromC: target.col,
          toR: current.row,
          toC: current.col,
          pulledTileId: target.tile.id,
          newTileId: chainedTile.id,
          value: chainedValue,
          points: chainPts,
        });

        // Newly fused magnetic core pulses again!
        pulseQueue.push({ row: current.row, col: current.col, chainStep: nextChainStep });
      }
    }

    return {
      moved,
      slides,
      primaryMerges,
      slams,
      chains,
      locksShattered,
      maxChain,
      pointsEarned,
      isPreview,
    };
  }

  spawnTile(forcedValue = null) {
    const empties = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (!this.grid[r][c]) empties.push({ r, c });
      }
    }
    if (empties.length === 0) return null;
    const pick = empties[Math.floor(this._rand() * empties.length)];
    const val = forcedValue ?? (this._rand() < 0.84 ? 2 : 4);
    const tile = this._makeTile(val, pick.r, pick.c, 'core');
    this.grid[pick.r][pick.c] = tile;
    return tile;
  }

  _spawnSignalLock() {
    // Keep at most 3 locks on the board at once so gameplay stays tactical, never choked
    let lockCount = 0;
    const empties = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (this.grid[r][c]?.type === 'lock') lockCount += 1;
        else if (!this.grid[r][c]) empties.push({ r, c });
      }
    }
    if (lockCount >= 3 || empties.length <= 3) return null;
    // Prefer inner cells so they create fun sightline puzzles
    const preferred = empties.filter((p) => p.r >= 1 && p.r <= 3);
    const pool = preferred.length > 0 ? preferred : empties;
    const pick = pool[Math.floor(this._rand() * pool.length)];
    const lock = this._makeTile(0, pick.r, pick.c, 'lock');
    this.grid[pick.r][pick.c] = lock;
    return lock;
  }

  _sweepLowestTiles(maxCount) {
    const cores = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const t = this.grid[r][c];
        if (t && t.type === 'core') cores.push(t);
      }
    }
    if (cores.length <= 2) return [];
    cores.sort((a, b) => a.value - b.value || a.row - b.row || a.col - b.col);
    const minVal = cores[0].value;
    const removed = [];
    for (const t of cores) {
      if (removed.length >= maxCount) break;
      if (t.value !== minVal && maxCount > 1) break;
      this.grid[t.row][t.col] = null;
      removed.push(t);
    }
    return removed;
  }

  /**
   * Overdrive Power 1: EXPRESS CLEAR — vaporize all tiles matching the lowest value on board (or all 2s)
   */
  activateExpressClear() {
    if (this.overdrive < 100 || this.gameOver) return { ok: false };
    const cores = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const t = this.grid[r][c];
        if (t && t.type === 'core') cores.push(t);
      }
    }
    if (cores.length <= 1) return { ok: false };
    const minVal = Math.min(...cores.map((t) => t.value));
    const targets = cores.filter((t) => t.value === minVal);
    // Keep at least 1 tile on the board
    if (targets.length === cores.length) targets.pop();
    if (targets.length === 0) return { ok: false };

    this.undoStack.push(this._snapshot());
    if (this.undoStack.length > 8) this.undoStack.shift();

    for (const t of targets) {
      this.grid[t.row][t.col] = null;
    }
    this.overdrive = 0;
    this.score += targets.length * 60;
    this.gameOver = !this.hasAnyValidMove();
    return { ok: true, removed: targets, minVal };
  }

  /**
   * Overdrive Power 2: MAG-SWAP — swap any two occupied cells (even locks!) to line up mega-chains
   */
  activateMagSwap(r1, c1, r2, c2) {
    if (this.overdrive < 100 || this.gameOver) return { ok: false };
    if (r1 === r2 && c1 === c2) return { ok: false };
    const a = this.grid[r1]?.[c1];
    const b = this.grid[r2]?.[c2];
    if (!a && !b) return { ok: false };

    this.undoStack.push(this._snapshot());
    if (this.undoStack.length > 8) this.undoStack.shift();

    this.grid[r1][c1] = b;
    this.grid[r2][c2] = a;
    if (a) {
      a.row = r2;
      a.col = c2;
    }
    if (b) {
      b.row = r1;
      b.col = c1;
    }
    this.overdrive = 0;
    this.gameOver = !this.hasAnyValidMove();
    return { ok: true, a, b };
  }

  hasAnyValidMove() {
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const t = this.grid[r][c];
        if (!t) return true;
        if (t.type === 'core') {
          if (r + 1 < ROWS && this.grid[r + 1][c]?.type === 'core' && this.grid[r + 1][c].value === t.value) {
            return true;
          }
          if (c + 1 < COLS && this.grid[r][c + 1]?.type === 'core' && this.grid[r][c + 1].value === t.value) {
            return true;
          }
        }
      }
    }
    return false;
  }

  serialize() {
    return {
      version: 1,
      mode: this.mode,
      seed: this.seed,
      rngCalls: this.rngCalls,
      nextTileId: this.nextTileId,
      grid: this.grid,
      score: this.score,
      moves: this.moves,
      bestChain: this.bestChain,
      totalChains: this.totalChains,
      peakTile: this.peakTile,
      overdrive: this.overdrive,
      undosLeft: this.undosLeft,
      stationIndex: this.stationIndex,
      stationChains: this.stationChains,
      stationLocksShattered: this.stationLocksShattered,
      stationHitChain3: this.stationHitChain3,
      commuteComplete: this.commuteComplete,
      continuingAfterWin: this.continuingAfterWin,
      gameOver: this.gameOver,
      tutorialStep: this.tutorialStep,
    };
  }

  static deserialize(data) {
    if (!data || data.version !== 1 || !Array.isArray(data.grid)) return null;
    const eng = new CommuteEngine({ mode: data.mode, seed: data.seed, skipInit: true });
    for (let i = 0; i < (data.rngCalls || 0); i++) eng._rand();
    eng.nextTileId = data.nextTileId || 100;
    eng.grid = data.grid;
    eng.score = data.score || 0;
    eng.moves = data.moves || 0;
    eng.bestChain = data.bestChain || 1;
    eng.totalChains = data.totalChains || 0;
    eng.peakTile = data.peakTile || 2;
    eng.overdrive = data.overdrive || 0;
    eng.undosLeft = data.undosLeft ?? 2;
    eng.stationIndex = data.stationIndex || 0;
    eng.stationChains = data.stationChains || 0;
    eng.stationLocksShattered = data.stationLocksShattered || 0;
    eng.stationHitChain3 = !!data.stationHitChain3;
    eng.commuteComplete = !!data.commuteComplete;
    eng.continuingAfterWin = !!data.continuingAfterWin;
    eng.gameOver = !!data.gameOver;
    eng.tutorialStep = data.tutorialStep ?? -1;
    return eng;
  }
}
