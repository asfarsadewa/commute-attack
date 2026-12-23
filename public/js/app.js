import { CommuteEngine, ROWS, COLS, getDailySeed } from './engine.js';
import { ZONES, STATIONS, getTileStyle } from './stations.js';
import { CommuteAudio } from './audio.js';

const SAVE_KEY = 'ca_save_v1';
const STATS_KEY = 'ca_stats_v1';
const TUTORIAL_DONE_KEY = 'ca_tutorial_done_v1';

const el = (id) => document.getElementById(id);

const ui = {
  headerArtLayer: el('headerArtLayer'),
  lineCode: el('lineCode'),
  stationCode: el('stationCode'),
  stationName: el('stationName'),
  scoreVal: el('scoreVal'),
  bestVal: el('bestVal'),
  objectiveStrip: el('objectiveStrip'),
  objectiveGoal: el('objectiveGoal'),
  objectiveCounter: el('objectiveCounter'),
  objectiveFill: el('objectiveFill'),
  arrivalBanner: el('arrivalBanner'),
  arrivalTitle: el('arrivalTitle'),
  boardStage: el('boardStage'),
  boardChassis: el('boardChassis'),
  gridSlots: el('gridSlots'),
  tileLayer: el('tileLayer'),
  fxSvg: el('fxSvg'),
  chainToastLayer: el('chainToastLayer'),
  swapBanner: el('swapBanner'),
  swapHint: el('swapHint'),
  swapCancelBtn: el('swapCancelBtn'),
  tutorialPill: el('tutorialPill'),
  tutArrow: el('tutArrow'),
  tutText: el('tutText'),
  overdriveCard: el('overdriveCard'),
  odPct: el('odPct'),
  odBarFill: el('odBarFill'),
  btnClear: el('btnClear'),
  btnSwap: el('btnSwap'),
  btnUndo: el('btnUndo'),
  undoLabel: el('undoLabel'),
  btnAudio: el('btnAudio'),
  audioIcon: el('audioIcon'),
  audioLabel: el('audioLabel'),
  btnGuide: el('btnGuide'),
  btnMenu: el('btnMenu'),
  menuOverlay: el('menuOverlay'),
  btnResume: el('btnResume'),
  resumeMeta: el('resumeMeta'),
  btnStartExpress: el('btnStartExpress'),
  btnStartDaily: el('btnStartDaily'),
  btnStartEndless: el('btnStartEndless'),
  dailyDateLabel: el('dailyDateLabel'),
  guideOverlay: el('guideOverlay'),
  btnCloseGuide: el('btnCloseGuide'),
  btnGuidePlay: el('btnGuidePlay'),
  ticketOverlay: el('ticketOverlay'),
  ticketBadge: el('ticketBadge'),
  ticketTitle: el('ticketTitle'),
  ticketSub: el('ticketSub'),
  tScore: el('tScore'),
  tPeak: el('tPeak'),
  tChain: el('tChain'),
  tStations: el('tStations'),
  btnKeepRiding: el('btnKeepRiding'),
  btnReplay: el('btnReplay'),
  btnShareTicket: el('btnShareTicket'),
  btnTicketMenu: el('btnTicketMenu'),
};

const audio = new CommuteAudio();
let engine = null;
let stats = loadStats();
let isAnimating = false;
let swapMode = false;
let swapFirst = null;
let arrivalTimer = null;

function loadStats() {
  try {
    return JSON.parse(localStorage.getItem(STATS_KEY)) || { bestScore: 0, bestChain: 1, dailyBest: {} };
  } catch {
    return { bestScore: 0, bestChain: 1, dailyBest: {} };
  }
}

function saveStats() {
  localStorage.setItem(STATS_KEY, JSON.stringify(stats));
}

function saveRun() {
  if (!engine) return;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(engine.serialize()));
  } catch {
    // Ignore storage quota errors
  }
}

function loadSavedRun() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    return CommuteEngine.deserialize(JSON.parse(raw));
  } catch {
    return null;
  }
}

function buildSlots() {
  ui.gridSlots.innerHTML = '';
  for (let i = 0; i < ROWS * COLS; i++) {
    const slot = document.createElement('div');
    slot.className = 'grid-slot';
    ui.gridSlots.appendChild(slot);
  }
}

function cellToTransform(row, col) {
  // Exact math matching CSS calc((100% - 24px)/4) and 8px gap
  return `translate(calc(${col} * (100% + 8px)), calc(${row} * (100% + 8px)))`;
}

function cellCenterSvg(row, col) {
  return {
    x: col * 100 + 50,
    y: row * 100 + 50,
  };
}

function applyZoneTheme(zoneIdx) {
  const zone = ZONES[Math.max(0, Math.min(ZONES.length - 1, zoneIdx))];
  document.documentElement.style.setProperty('--accent', zone.accent);
  document.documentElement.style.setProperty('--accent-soft', zone.accentSoft);
  ui.lineCode.textContent = zone.lineCode;
  ui.headerArtLayer.style.backgroundImage = `url('${zone.artUrl}'), ${zone.fallbackGradient}`;
  audio.setZone(zone.index);
}

function renderAudioButton() {
  if (audio.mode === 'full') {
    ui.audioIcon.textContent = '♪';
    ui.audioLabel.textContent = 'Full Audio';
  } else if (audio.mode === 'quiet') {
    ui.audioIcon.textContent = '◉';
    ui.audioLabel.textContent = 'SFX Only';
  } else {
    ui.audioIcon.textContent = '✕';
    ui.audioLabel.textContent = 'Muted';
  }
}

function renderHud() {
  if (!engine) return;
  applyZoneTheme(engine.zoneIndex);

  if (engine.score > stats.bestScore) {
    stats.bestScore = engine.score;
    saveStats();
  }
  ui.scoreVal.textContent = engine.score.toLocaleString();
  ui.bestVal.textContent = stats.bestScore.toLocaleString();

  if (engine.mode === 'express') {
    const prog = engine.getStationProgress();
    const st = prog.station;
    ui.stationCode.textContent = `${st.code} · ${st.num}/${STATIONS.length}`;
    ui.stationName.textContent = st.name;
    ui.objectiveGoal.textContent = engine.commuteComplete ? 'Grand Terminal Reached · Free Ride' : st.label;
    ui.objectiveCounter.textContent = engine.commuteComplete
      ? `PEAK ${engine.peakTile}`
      : st.goalType === 'chain3'
      ? `${prog.current}/1`
      : `${prog.current} / ${prog.target}`;
    ui.objectiveFill.style.width = `${Math.max(6, Math.round((engine.commuteComplete ? 1 : prog.ratio) * 100))}%`;
  } else if (engine.mode === 'daily') {
    ui.stationCode.textContent = `DAILY · ${getDailySeed()}`;
    ui.stationName.textContent = 'Daily Express';
    ui.objectiveGoal.textContent = `Peak Core ${engine.peakTile} · Best Chain ×${engine.bestChain}`;
    ui.objectiveCounter.textContent = `${engine.moves} moves`;
    ui.objectiveFill.style.width = `${Math.min(100, Math.round((Math.log2(engine.peakTile) / 11) * 100))}%`;
  } else {
    ui.stationCode.textContent = 'ENDLESS LINE';
    ui.stationName.textContent = ZONES[engine.zoneIndex].name;
    ui.objectiveGoal.textContent = `Peak Core ${engine.peakTile} · Best Chain ×${engine.bestChain}`;
    ui.objectiveCounter.textContent = `${engine.moves} moves`;
    ui.objectiveFill.style.width = `${Math.min(100, Math.round((Math.log2(engine.peakTile) / 11) * 100))}%`;
  }

  // Overdrive deck
  const od = Math.round(engine.overdrive);
  ui.odPct.textContent = `${od}%`;
  ui.odBarFill.style.width = `${od}%`;
  const ready = od >= 100 && !engine.gameOver;
  ui.overdriveCard.classList.toggle('ready', ready);
  ui.btnClear.disabled = !ready;
  ui.btnSwap.disabled = !ready;

  // Undo button
  ui.undoLabel.textContent = `Undo (${engine.undosLeft})`;
  ui.btnUndo.disabled = engine.undosLeft <= 0 || engine.undoStack.length === 0 || isAnimating;

  // Guided 2-move tutorial pill
  if (engine.tutorialStep === 0) {
    ui.tutorialPill.classList.remove('hidden');
    ui.tutArrow.textContent = '→';
    ui.tutText.textContent = 'Swipe RIGHT to fuse the 2s';
  } else if (engine.tutorialStep === 1) {
    ui.tutorialPill.classList.remove('hidden');
    ui.tutArrow.textContent = '↓';
    ui.tutText.textContent = 'Swipe DOWN for a Slam Chain ×2!';
  } else {
    ui.tutorialPill.classList.add('hidden');
  }
}

function renderBoard(fx = {}) {
  if (!engine) return;
  const spawnedId = fx.spawnedId || null;
  const mergeIds = new Set(fx.mergeIds || []);
  const slamIds = new Set(fx.slamIds || []);

  ui.tileLayer.innerHTML = '';
  ui.tileLayer.classList.toggle('interactive', swapMode);

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const tile = engine.grid[r][c];
      if (!tile) continue;

      const node = document.createElement('div');
      node.className = 'tile';
      node.style.transform = cellToTransform(r, c);
      node.dataset.row = String(r);
      node.dataset.col = String(c);

      if (tile.type === 'lock') {
        node.classList.add('tile-lock');
        node.innerHTML = `<span class="tile-val">⛨</span><span class="tile-tier">LOCK</span>`;
      } else {
        const st = getTileStyle(tile.value);
        node.style.background = st.bg;
        node.style.color = st.fg;
        node.style.setProperty('--tile-rim', st.rim);
        if (tile.value >= 64) {
          node.style.boxShadow = `0 5px 0 ${st.rim}, 0 0 18px ${st.glow}, inset 0 1px 0 rgba(255,255,255,0.55)`;
        }
        const digits = String(tile.value).length;
        if (digits === 3) node.classList.add('digits-3');
        if (digits >= 4) node.classList.add('digits-4');

        const emblemHtml = st.emblem
          ? `<div class="tile-emblem" style="background-image:url('${st.emblem}')"></div>`
          : '';
        node.innerHTML = `${emblemHtml}<span class="tile-val">${tile.value}</span><span class="tile-tier">${st.label}</span>`;
      }

      if (tile.id === spawnedId) node.classList.add('spawn-pop');
      if (slamIds.has(tile.id)) node.classList.add('slam-pop');
      else if (mergeIds.has(tile.id)) node.classList.add('merge-pop');

      if (swapMode && swapFirst && swapFirst.r === r && swapFirst.c === c) {
        node.classList.add('swap-selected');
      }

      if (swapMode) {
        node.addEventListener('click', () => handleSwapTap(r, c));
      }

      ui.tileLayer.appendChild(node);
    }
  }
}

function clearSvgFx() {
  ui.fxSvg.innerHTML = '';
}

function renderPreviewSightlines(dir) {
  clearSvgFx();
  if (!engine || isAnimating || swapMode) return;
  const prev = engine.previewMove(dir);
  if (!prev.moved) return;

  // Draw glowing magnetic preview rays for any Slam Chain or Lock Shatter
  const ns = 'http://www.w3.org/2000/svg';

  for (const slam of prev.slams) {
    const p = cellCenterSvg(slam.row, slam.col);
    const ring = document.createElementNS(ns, 'circle');
    ring.setAttribute('cx', p.x);
    ring.setAttribute('cy', p.y);
    ring.setAttribute('r', '34');
    ring.setAttribute('fill', 'none');
    ring.setAttribute('stroke', '#38bdf8');
    ring.setAttribute('stroke-width', '3');
    ring.setAttribute('stroke-dasharray', '6 5');
    ring.setAttribute('opacity', '0.85');
    ui.fxSvg.appendChild(ring);
  }

  for (const ch of prev.chains) {
    const a = cellCenterSvg(ch.fromR, ch.fromC);
    const b = cellCenterSvg(ch.toR, ch.toC);
    const line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', a.x);
    line.setAttribute('y1', a.y);
    line.setAttribute('x2', b.x);
    line.setAttribute('y2', b.y);
    line.setAttribute('stroke', ch.step >= 3 ? '#f472b6' : '#38bdf8');
    line.setAttribute('stroke-width', '5');
    line.setAttribute('stroke-linecap', 'round');
    line.setAttribute('stroke-dasharray', '10 7');
    line.setAttribute('opacity', '0.92');
    ui.fxSvg.appendChild(line);
  }

  for (const lk of prev.locksToBreak) {
    const a = cellCenterSvg(lk.fromR, lk.fromC);
    const b = cellCenterSvg(lk.row, lk.col);
    const line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', a.x);
    line.setAttribute('y1', a.y);
    line.setAttribute('x2', b.x);
    line.setAttribute('y2', b.y);
    line.setAttribute('stroke', '#fbbf24');
    line.setAttribute('stroke-width', '4');
    line.setAttribute('stroke-dasharray', '6 6');
    ui.fxSvg.appendChild(line);
  }
}

function playImpactFx(result) {
  clearSvgFx();
  const ns = 'http://www.w3.org/2000/svg';

  // Shockwave rings at Kinetic Slams
  for (const slam of result.slams) {
    const p = cellCenterSvg(slam.row, slam.col);
    const ring = document.createElementNS(ns, 'circle');
    ring.setAttribute('cx', p.x);
    ring.setAttribute('cy', p.y);
    ring.setAttribute('r', '18');
    ring.setAttribute('fill', 'none');
    ring.setAttribute('stroke', '#7dd3fc');
    ring.setAttribute('stroke-width', '5');
    ring.innerHTML = `
      <animate attributeName="r" from="18" to="95" dur="0.36s" fill="freeze" />
      <animate attributeName="opacity" from="0.95" to="0" dur="0.36s" fill="freeze" />
    `;
    ui.fxSvg.appendChild(ring);
  }

  // Magnetic tether beams on chain pulls
  for (const ch of result.chains) {
    const a = cellCenterSvg(ch.fromR, ch.fromC);
    const b = cellCenterSvg(ch.toR, ch.toC);
    const beam = document.createElementNS(ns, 'line');
    beam.setAttribute('x1', a.x);
    beam.setAttribute('y1', a.y);
    beam.setAttribute('x2', b.x);
    beam.setAttribute('y2', b.y);
    beam.setAttribute('stroke', ch.step >= 3 ? '#f472b6' : '#38bdf8');
    beam.setAttribute('stroke-width', '8');
    beam.setAttribute('stroke-linecap', 'round');
    beam.innerHTML = `
      <animate attributeName="stroke-width" from="10" to="1" dur="0.38s" fill="freeze" />
      <animate attributeName="opacity" from="1" to="0" dur="0.38s" fill="freeze" />
    `;
    ui.fxSvg.appendChild(beam);
  }

  // Signal Lock shatter sparks
  for (const lk of result.locksShattered) {
    const p = cellCenterSvg(lk.row, lk.col);
    const burst = document.createElementNS(ns, 'circle');
    burst.setAttribute('cx', p.x);
    burst.setAttribute('cy', p.y);
    burst.setAttribute('r', '14');
    burst.setAttribute('fill', 'none');
    burst.setAttribute('stroke', '#fbbf24');
    burst.setAttribute('stroke-width', '7');
    burst.setAttribute('stroke-dasharray', '9 9');
    burst.innerHTML = `
      <animate attributeName="r" from="14" to="76" dur="0.34s" fill="freeze" />
      <animate attributeName="opacity" from="1" to="0" dur="0.34s" fill="freeze" />
    `;
    ui.fxSvg.appendChild(burst);
  }

  setTimeout(clearSvgFx, 420);
}

function showChainToast(text, mega = false) {
  const pill = document.createElement('div');
  pill.className = `chain-toast${mega ? ' mega' : ''}`;
  pill.textContent = text;
  ui.chainToastLayer.appendChild(pill);
  setTimeout(() => pill.remove(), 1100);
}

function showStationBanner(nextStationName, isFinal = false) {
  ui.arrivalTitle.textContent = isFinal ? 'Grand Terminal 2048 Reached!' : `Next Stop: ${nextStationName}`;
  ui.arrivalBanner.classList.add('show');
  if (arrivalTimer) clearTimeout(arrivalTimer);
  arrivalTimer = setTimeout(() => {
    ui.arrivalBanner.classList.remove('show');
  }, 2000);
}

function triggerShake(heavy = false) {
  ui.boardChassis.classList.remove('shake-light', 'shake-heavy');
  void ui.boardChassis.offsetWidth;
  ui.boardChassis.classList.add(heavy ? 'shake-heavy' : 'shake-light');
}

function executeSwipe(dir) {
  if (!engine || isAnimating || swapMode || !ui.menuOverlay.classList.contains('hidden')) return;
  audio.unlock();
  clearSvgFx();

  const res = engine.move(dir);
  if (!res.moved) {
    if (res.tutorialHint) {
      triggerShake(false);
    }
    return;
  }

  if (engine.tutorialStep === -1) {
    localStorage.setItem(TUTORIAL_DONE_KEY, '1');
  }

  isAnimating = true;

  // Audio + Haptics orchestration
  const maxDist = res.slides.reduce((m, s) => Math.max(m, s.distance), 1);
  audio.playSlide(maxDist);

  if (res.primaryMerges.length > 0) {
    const topVal = Math.max(...res.primaryMerges.map((m) => m.value));
    const tierIdx = Math.max(0, Math.log2(topVal) - 2);
    const hasSlam = res.slams.length > 0;
    audio.playMerge(tierIdx, hasSlam);
    if (hasSlam) {
      audio.vibrate(14);
      triggerShake(res.maxChain >= 3);
    }
  }

  if (res.locksShattered.length > 0) {
    setTimeout(() => {
      audio.playLockShatter();
      audio.vibrate([12, 24, 18]);
      showChainToast(`SIGNAL LOCK SHATTERED! +${res.locksShattered.length * 150}`, false);
    }, 80);
  }

  // Staggered chain sounds & callouts
  res.chains.forEach((ch, idx) => {
    setTimeout(() => {
      audio.playChainStep(ch.step);
      audio.vibrate(ch.step >= 3 ? [18, 20, 26] : 16);
    }, 105 * (idx + 1));
  });

  if (res.maxChain === 2) {
    showChainToast('SLAM CHAIN ×2!', false);
    audio.playVoice('chain2');
  } else if (res.maxChain === 3) {
    showChainToast('EXPRESS CHAIN ×3 · FREE TURN!', true);
    audio.playVoice('chain3');
  } else if (res.maxChain >= 4) {
    showChainToast(`OVERDRIVE SURGE ×${res.maxChain} · FREE TURN!`, true);
    audio.playVoice('chain4', { force: true });
  } else if (res.slams.length > 0) {
    showChainToast('KINETIC SLAM!', false);
  }

  if (res.overdriveJustReady) {
    setTimeout(() => audio.playVoice('overdrive'), 380);
  }

  if (res.newMilestone === 512) setTimeout(() => audio.playVoice('milestone512', { force: true }), 420);
  if (res.newMilestone === 1024) setTimeout(() => audio.playVoice('milestone1024', { force: true }), 420);
  if (res.newMilestone === 2048) setTimeout(() => audio.playVoice('milestone2048', { force: true }), 420);

  if (res.stationCleared) {
    setTimeout(() => {
      audio.playStationChime();
      audio.vibrate([18, 30, 22]);
      if (engine.commuteComplete) {
        showStationBanner('', true);
        audio.playVoice('milestone2048', { force: true });
      } else {
        showStationBanner(engine.currentStation.name, false);
        audio.playVoice('stationClear', { force: true });
      }
    }, 240);
  }

  const mergeIds = [...res.primaryMerges.map((m) => m.id), ...res.chains.map((c) => c.newTileId)];
  const slamIds = [...res.slams.map((s) => s.tileId), ...res.chains.map((c) => c.newTileId)];

  renderBoard({
    spawnedId: res.spawned?.id || null,
    mergeIds,
    slamIds,
  });
  playImpactFx(res);
  renderHud();
  saveRun();

  const lockDuration = res.maxChain >= 3 ? 210 : 120;
  setTimeout(() => {
    isAnimating = false;
    renderHud();
    if (res.commuteComplete) {
      openTicketOverlay(true);
    } else if (res.gameOver) {
      audio.playVoice('gameOver', { force: true });
      openTicketOverlay(false);
    }
  }, lockDuration);
}

// ================= OVERDRIVE POWERS =================
function handleExpressClear() {
  if (!engine || isAnimating) return;
  audio.unlock();
  const res = engine.activateExpressClear();
  if (!res.ok) return;
  audio.playOverdriveActivate();
  audio.vibrate([15, 20, 28]);
  triggerShake(true);
  showChainToast(`EXPRESS CLEAR · VAPORIZED ${res.removed.length}× [${res.minVal}]`, true);
  renderBoard();
  renderHud();
  saveRun();
}

function enterSwapMode() {
  if (!engine || engine.overdrive < 100 || isAnimating) return;
  audio.unlock();
  swapMode = true;
  swapFirst = null;
  ui.swapHint.textContent = 'Tap 1st tile to MAG-SWAP';
  ui.swapBanner.classList.remove('hidden');
  renderBoard();
}

function exitSwapMode() {
  swapMode = false;
  swapFirst = null;
  ui.swapBanner.classList.add('hidden');
  renderBoard();
}

function handleSwapTap(r, c) {
  if (!swapMode || !engine) return;
  if (!swapFirst) {
    swapFirst = { r, c };
    ui.swapHint.textContent = 'Tap 2nd tile to swap';
    audio.playSlide(1);
    renderBoard();
    return;
  }
  if (swapFirst.r === r && swapFirst.c === c) {
    swapFirst = null;
    ui.swapHint.textContent = 'Tap 1st tile to MAG-SWAP';
    renderBoard();
    return;
  }
  const res = engine.activateMagSwap(swapFirst.r, swapFirst.c, r, c);
  exitSwapMode();
  if (res.ok) {
    audio.playOverdriveActivate();
    audio.vibrate([14, 18, 22]);
    showChainToast('MAG-SWAP COMPLETE!', false);
    renderBoard();
    renderHud();
    saveRun();
  }
}

// ================= OVERLAYS & LIFECYCLE =================
function startNewRun(mode) {
  audio.unlock();
  const showTutorial = mode === 'express' && !localStorage.getItem(TUTORIAL_DONE_KEY);
  engine = new CommuteEngine({ mode, tutorial: showTutorial });
  exitSwapMode();
  ui.menuOverlay.classList.add('hidden');
  ui.ticketOverlay.classList.add('hidden');
  renderBoard();
  renderHud();
  saveRun();
  audio.playVoice('start', { force: true });
}

function openMenu() {
  const saved = loadSavedRun();
  if (saved && !saved.gameOver) {
    ui.btnResume.classList.remove('hidden');
    const stText =
      saved.mode === 'express'
        ? `Station ${saved.stationIndex + 1}/12 · ${saved.score.toLocaleString()} pts`
        : `${saved.mode === 'daily' ? 'Daily' : 'Endless'} · ${saved.score.toLocaleString()} pts`;
    ui.resumeMeta.textContent = stText;
  } else {
    ui.btnResume.classList.add('hidden');
  }
  ui.menuOverlay.classList.remove('hidden');
}

function openTicketOverlay(isVictory) {
  ui.ticketBadge.textContent = isVictory ? 'TERMINAL 2048 ARRIVAL' : 'END OF THE LINE';
  ui.ticketTitle.textContent = isVictory ? 'Grand Commute Complete!' : 'Service Terminated';
  ui.ticketSub.textContent = isVictory
    ? 'You cleared all 12 stations across the network.'
    : 'No rails left to slide. Ready for the next service?';

  ui.tScore.textContent = engine.score.toLocaleString();
  ui.tPeak.textContent = String(engine.peakTile);
  ui.tChain.textContent = `×${engine.bestChain}`;
  ui.tStations.textContent =
    engine.mode === 'express' ? `${engine.stationIndex + 1}/${STATIONS.length}` : `${engine.moves} mv`;

  ui.btnKeepRiding.classList.toggle('hidden', !isVictory);
  ui.ticketOverlay.classList.remove('hidden');
}

async function shareTicket() {
  if (!engine) return;
  const lineLabel =
    engine.mode === 'express'
      ? `Express Line (${engine.stationIndex + 1}/12 Stations)`
      : engine.mode === 'daily'
      ? `Daily Express #${getDailySeed()}`
      : 'Endless Line';
  const text = `🚆 COMMUTE ATTACK · ${lineLabel}\nScore: ${engine.score.toLocaleString()} | Peak Core: ${engine.peakTile} | Best Chain: ×${engine.bestChain}`;

  if (navigator.share) {
    try {
      await navigator.share({ title: 'Commute Attack Ticket', text });
      return;
    } catch {
      // Fall through to clipboard
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    ui.btnShareTicket.textContent = 'Copied!';
    setTimeout(() => (ui.btnShareTicket.textContent = 'Share Ticket'), 1600);
  } catch {
    ui.btnShareTicket.textContent = 'Ticket Ready';
  }
}

// ================= ONE-THUMB GESTURE & KEYBOARD INPUT =================
let pointerStart = null;
let lastPreviewDir = null;

function bindGestures() {
  const target = ui.boardStage;

  target.addEventListener('pointerdown', (e) => {
    if (swapMode || isAnimating || !ui.menuOverlay.classList.contains('hidden')) return;
    if (e.target.closest('button')) return;
    pointerStart = { x: e.clientX, y: e.clientY, id: e.pointerId };
    lastPreviewDir = null;
    audio.unlock();
  });

  target.addEventListener('pointermove', (e) => {
    if (!pointerStart || e.pointerId !== pointerStart.id) return;
    const dx = e.clientX - pointerStart.x;
    const dy = e.clientY - pointerStart.y;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    if (Math.max(absX, absY) >= 18) {
      const dir = absX > absY ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
      if (dir !== lastPreviewDir) {
        lastPreviewDir = dir;
        renderPreviewSightlines(dir);
      }
    } else if (lastPreviewDir) {
      lastPreviewDir = null;
      clearSvgFx();
    }
  });

  const endPointer = (e) => {
    if (!pointerStart || e.pointerId !== pointerStart.id) return;
    const dx = e.clientX - pointerStart.x;
    const dy = e.clientY - pointerStart.y;
    pointerStart = null;
    lastPreviewDir = null;
    clearSvgFx();

    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    if (Math.max(absX, absY) < 26) return;
    const dir = absX > absY ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
    executeSwipe(dir);
  };

  target.addEventListener('pointerup', endPointer);
  target.addEventListener('pointercancel', () => {
    pointerStart = null;
    lastPreviewDir = null;
    clearSvgFx();
  });

  // Keyboard support for desktop testing & play
  window.addEventListener('keydown', (e) => {
    if (!ui.menuOverlay.classList.contains('hidden')) return;
    const map = {
      ArrowUp: 'up',
      KeyW: 'up',
      ArrowDown: 'down',
      KeyS: 'down',
      ArrowLeft: 'left',
      KeyA: 'left',
      ArrowRight: 'right',
      KeyD: 'right',
    };
    if (map[e.code]) {
      e.preventDefault();
      executeSwipe(map[e.code]);
    }
  });
}

// ================= BOOTSTRAP =================
function init() {
  buildSlots();
  renderAudioButton();

  const today = new Date();
  ui.dailyDateLabel.textContent = today.toLocaleDateString('en-AU', {
    day: 'numeric',
    month: 'short',
  });

  bindGestures();

  ui.btnResume.addEventListener('click', () => {
    audio.unlock();
    const saved = loadSavedRun();
    if (saved) {
      engine = saved;
      ui.menuOverlay.classList.add('hidden');
      renderBoard();
      renderHud();
    }
  });

  ui.btnStartExpress.addEventListener('click', () => startNewRun('express'));
  ui.btnStartDaily.addEventListener('click', () => startNewRun('daily'));
  ui.btnStartEndless.addEventListener('click', () => startNewRun('endless'));

  ui.btnClear.addEventListener('click', handleExpressClear);
  ui.btnSwap.addEventListener('click', enterSwapMode);
  ui.swapCancelBtn.addEventListener('click', exitSwapMode);

  ui.btnUndo.addEventListener('click', () => {
    if (!engine || isAnimating) return;
    if (engine.undo()) {
      audio.playSlide(1);
      renderBoard();
      renderHud();
      saveRun();
    }
  });

  ui.btnAudio.addEventListener('click', () => {
    audio.cycleMode();
    renderAudioButton();
  });

  ui.btnGuide.addEventListener('click', () => ui.guideOverlay.classList.remove('hidden'));
  ui.btnCloseGuide.addEventListener('click', () => ui.guideOverlay.classList.add('hidden'));
  ui.btnGuidePlay.addEventListener('click', () => ui.guideOverlay.classList.add('hidden'));
  ui.btnMenu.addEventListener('click', openMenu);

  ui.btnKeepRiding.addEventListener('click', () => {
    if (!engine) return;
    engine.continuingAfterWin = true;
    ui.ticketOverlay.classList.add('hidden');
    saveRun();
  });
  ui.btnReplay.addEventListener('click', () => startNewRun(engine?.mode || 'express'));
  ui.btnShareTicket.addEventListener('click', shareTicket);
  ui.btnTicketMenu.addEventListener('click', () => {
    ui.ticketOverlay.classList.add('hidden');
    openMenu();
  });

  // Render live background board behind launch overlay
  const saved = loadSavedRun();
  engine = saved && !saved.gameOver ? saved : new CommuteEngine({ mode: 'express' });
  renderBoard();
  renderHud();
  openMenu();
}

init();
