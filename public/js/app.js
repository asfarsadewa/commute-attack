import { RailSlideEngine, getDailySeed, mod, GRID_SIZE } from './engine.js?v=2.2';
import { ZONES, STATIONS } from './stations.js?v=2.2';
import { CommuteAudio } from './audio.js?v=2.2';
import { RailBoardRenderer } from './renderer.js?v=2.2';

const SAVE_KEY = 'ca_railslide_save_v2';
const STATS_KEY = 'ca_railslide_stats_v2';
const TUTORIAL_DONE_KEY = 'ca_railslide_tut_v2';

const el = (id) => document.getElementById(id);

const ui = {
  headerArtLayer: el('headerArtLayer'),
  lineCode: el('lineCode'),
  stationCode: el('stationCode'),
  stationName: el('stationName'),
  movesBox: el('movesBox'),
  movesVal: el('movesVal'),
  scoreVal: el('scoreVal'),
  objectiveGoal: el('objectiveGoal'),
  objectiveCounter: el('objectiveCounter'),
  objectiveFill: el('objectiveFill'),
  arrivalBanner: el('arrivalBanner'),
  arrivalTitle: el('arrivalTitle'),
  railCanvas: el('railCanvas'),
  chainToastLayer: el('chainToastLayer'),
  guidedHint: el('guidedHint'),
  overdriveCard: el('overdriveCard'),
  odPct: el('odPct'),
  odBarFill: el('odBarFill'),
  btnSurge: el('btnSurge'),
  btnExtra: el('btnExtra'),
  extraLabel: el('extraLabel'),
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
  btnStartZen: el('btnStartZen'),
  dailyDateLabel: el('dailyDateLabel'),
  guideOverlay: el('guideOverlay'),
  btnCloseGuide: el('btnCloseGuide'),
  btnGuidePlay: el('btnGuidePlay'),
  ticketOverlay: el('ticketOverlay'),
  ticketBadge: el('ticketBadge'),
  ticketTitle: el('ticketTitle'),
  ticketSub: el('ticketSub'),
  tScore: el('tScore'),
  tCascade: el('tCascade'),
  tCleared: el('tCleared'),
  tStations: el('tStations'),
  btnReplay: el('btnReplay'),
  btnShareTicket: el('btnShareTicket'),
  btnTicketMenu: el('btnTicketMenu'),
};

const audio = new CommuteAudio();
let engine = null;
let renderer = null;
let stats = loadStats();
let isResolving = false;
let arrivalTimer = null;

function loadStats() {
  try {
    return JSON.parse(localStorage.getItem(STATS_KEY)) || { bestScore: 0 };
  } catch {
    return { bestScore: 0 };
  }
}

function saveStats() {
  localStorage.setItem(STATS_KEY, JSON.stringify(stats));
}

function saveRun() {
  if (!engine) return;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(engine.serialize()));
  } catch {}
}

function loadSavedRun() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    return RailSlideEngine.deserialize(JSON.parse(raw));
  } catch {
    return null;
  }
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

  if (engine.mode === 'zen') {
    ui.movesVal.textContent = '∞';
    ui.movesBox.classList.remove('moves-low');
    ui.extraLabel.textContent = 'PRISM CORE';
  } else {
    ui.movesVal.textContent = String(engine.movesLeft);
    ui.movesBox.classList.toggle('moves-low', engine.movesLeft <= 4);
    ui.extraLabel.textContent = 'EXTRA MOVES';
  }

  if (engine.mode === 'express') {
    const prog = engine.getStationProgress();
    const st = prog.station;
    ui.stationCode.textContent = `${st.code} · ${st.num}/${STATIONS.length}`;
    ui.stationName.textContent = st.name;
    ui.objectiveGoal.textContent = st.label;
    ui.objectiveCounter.textContent = `${prog.current.toLocaleString()} / ${prog.target.toLocaleString()}`;
    ui.objectiveFill.style.width = `${Math.max(5, Math.round(prog.ratio * 100))}%`;
  } else if (engine.mode === 'daily') {
    ui.stationCode.textContent = `DAILY · ${getDailySeed()}`;
    ui.stationName.textContent = 'Daily Express';
    ui.objectiveGoal.textContent = `Best Cascade ×${engine.bestCascade} · Best ${stats.bestScore.toLocaleString()}`;
    ui.objectiveCounter.textContent = `${engine.totalCleared} cleared`;
    ui.objectiveFill.style.width = `${Math.max(5, Math.round(((25 - engine.movesLeft) / 25) * 100))}%`;
  } else {
    ui.stationCode.textContent = 'ZEN COMMUTE';
    ui.stationName.textContent = ZONES[engine.zoneIndex].name;
    ui.objectiveGoal.textContent = `Best Cascade ×${engine.bestCascade} · Best ${stats.bestScore.toLocaleString()}`;
    ui.objectiveCounter.textContent = `${engine.totalCleared} cleared`;
    ui.objectiveFill.style.width = `${Math.min(100, Math.max(8, Math.round((engine.score % 3000) / 30)))}%`;
  }

  const od = Math.round(engine.overdrive);
  ui.odPct.textContent = `${od}%`;
  ui.odBarFill.style.width = `${od}%`;
  const ready = od >= 100 && !engine.gameOver && !isResolving;
  ui.overdriveCard.classList.toggle('ready', ready);
  ui.btnSurge.disabled = !ready;
  ui.btnExtra.disabled = !ready;

  ui.guidedHint.classList.toggle('hidden', !engine.tutorialActive);
}

function showChainToast(text, mega = false) {
  const pill = document.createElement('div');
  pill.className = `chain-toast${mega ? ' mega' : ''}`;
  pill.textContent = text;
  ui.chainToastLayer.appendChild(pill);
  setTimeout(() => pill.remove(), 1150);
}

function showStationBanner(nextStationName, isFinal = false) {
  ui.arrivalTitle.textContent = isFinal ? 'Grand Terminal Reached!' : `Next Stop: ${nextStationName}`;
  ui.arrivalBanner.classList.add('show');
  if (arrivalTimer) clearTimeout(arrivalTimer);
  arrivalTimer = setTimeout(() => ui.arrivalBanner.classList.remove('show'), 2200);
}

// ==================== CONTINUOUS 1:1 TOROIDAL DRAG GESTURES ====================

let pointerState = null; // { id, startX, startY, lastX, lastY, lastTime, cell, axis, index, lastNotch, blocked }

function bindCanvasGestures() {
  const canvas = ui.railCanvas;

  canvas.addEventListener('pointerdown', (e) => {
    if (!engine || isResolving || engine.gameOver || !ui.menuOverlay.classList.contains('hidden')) return;
    audio.unlock();
    const cell = renderer.pointToCell(e.clientX, e.clientY);
    if (!cell) return;
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    pointerState = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      lastTime: performance.now(),
      lastVelocity: 0,
      cell,
      axis: null,
      index: -1,
      lastNotch: 0,
      blocked: false,
    };
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!pointerState || e.pointerId !== pointerState.id || isResolving) return;

    const now = performance.now();
    const dt = Math.max(0.008, (now - pointerState.lastTime) / 1000);
    const dxTotal = e.clientX - pointerState.startX;
    const dyTotal = e.clientY - pointerState.startY;
    const stepDx = e.clientX - pointerState.lastX;
    const stepDy = e.clientY - pointerState.lastY;
    pointerState.lastX = e.clientX;
    pointerState.lastY = e.clientY;
    pointerState.lastTime = now;

    // Lock drag axis once thumb moves 8px
    if (!pointerState.axis) {
      if (Math.max(Math.abs(dxTotal), Math.abs(dyTotal)) < 8) return;
      if (Math.abs(dxTotal) >= Math.abs(dyTotal)) {
        pointerState.axis = 'row';
        pointerState.index = pointerState.cell.r;
      } else {
        pointerState.axis = 'col';
        pointerState.index = pointerState.cell.c;
      }
      pointerState.blocked = !engine.canSlideTrack(pointerState.axis, pointerState.index);
      if (pointerState.blocked) {
        audio.playRailBlocked();
        audio.vibrate([12, 18, 12]);
        renderer.triggerShake(4);
      }
    }

    const rawOffset = pointerState.axis === 'row' ? dxTotal : dyTotal;
    const velocity = (pointerState.axis === 'row' ? stepDx : stepDy) / dt;
    pointerState.lastVelocity = pointerState.lastVelocity * 0.45 + velocity * 0.55;

    if (pointerState.blocked) {
      // Subtle resisted rubber-band tug on locked rails so it feels physically bolted!
      const resisted = Math.max(-12, Math.min(12, rawOffset * 0.2));
      renderer.drag = {
        axis: pointerState.axis,
        index: pointerState.index,
        offsetPx: resisted,
        snapDelta: 0,
        previewMatches: [],
      };
      return;
    }

    // Continuous velocity-modulated rail friction audio
    audio.updateGlide(velocity);

    // Live detent notch & match alignment preview!
    const notch = Math.round(rawOffset / renderer.cellStep);
    const preview = engine.previewSlide(pointerState.axis, pointerState.index, notch);

    if (notch !== pointerState.lastNotch) {
      pointerState.lastNotch = notch;
      audio.playDetentClick(Math.abs(notch), preview.valid);
      audio.vibrate(preview.valid ? 14 : 7);
    }

    renderer.drag = {
      axis: pointerState.axis,
      index: pointerState.index,
      offsetPx: rawOffset,
      snapDelta: notch,
      previewMatches: preview.matchedCells,
    };
  });

  const handleRelease = (e) => {
    if (!pointerState || e.pointerId !== pointerState.id) return;
    audio.stopGlide();
    const ps = pointerState;
    pointerState = null;

    if (!ps.axis || !renderer.drag) {
      renderer.drag = null;
      return;
    }

    const fromPx = renderer.drag.offsetPx;
    let notch = ps.blocked ? 0 : Math.round(fromPx / renderer.cellStep);
    // Support quick one-thumb flicks (< half a cell distance but fast velocity!)
    if (!ps.blocked && notch === 0 && Math.abs(fromPx) >= 16 && Math.abs(ps.lastVelocity) >= 240) {
      notch = Math.sign(fromPx);
    }
    const shift = mod(notch, GRID_SIZE);

    if (ps.blocked || shift === 0) {
      renderer.animateTrackSpring(ps.axis, ps.index, fromPx, 0, null, ps.lastVelocity * 0.2);
      return;
    }

    const preview = engine.previewSlide(ps.axis, ps.index, shift);
    if (!preview.valid) {
      // Non-matching slide visibly glides with momentum, then elastically springs back at ZERO move cost!
      audio.playSnapBack();
      audio.vibrate(8);
      renderer.animateTrackSpring(ps.axis, ps.index, fromPx, 0, null, ps.lastVelocity * 0.32);
      return;
    }

    // Valid alignment! Glide smoothly into notch with spring physics, then fire cascade choreography!
    isResolving = true;
    const targetPx = notch * renderer.cellStep;
    if (notch !== ps.lastNotch) {
      audio.playDetentClick(Math.abs(notch), true);
    }
    audio.playSnapLock();
    audio.vibrate(16);

    const preWaveShiftedGrid = engine.getShiftedGrid(ps.axis, ps.index, shift);

    renderer.animateTrackSpring(ps.axis, ps.index, fromPx, targetPx, async () => {
      const res = engine.commitSlide(ps.axis, ps.index, shift);
      if (!res.committed) {
        isResolving = false;
        return;
      }

      if (!engine.tutorialActive) {
        localStorage.setItem(TUTORIAL_DONE_KEY, '1');
        ui.guidedHint.classList.add('hidden');
      }
      if (engine.mode !== 'zen') {
        ui.movesVal.textContent = String(engine.movesLeft);
        ui.movesBox.classList.toggle('moves-low', engine.movesLeft <= 4);
      }

      let runningScore = engine.score - res.pointsEarned;
      await renderer.playCascadeWaves(preWaveShiftedGrid, res.waves, {
        onWaveStart: (wave) => {
          runningScore += wave.points;
          ui.scoreVal.textContent = runningScore.toLocaleString();
          if (wave.wave === 2) {
            showChainToast('DOUBLE TRANSFER ×2!', false);
            audio.playVoice('chain2');
          } else if (wave.wave === 3) {
            showChainToast('EXPRESS CASCADE ×3!', true);
            audio.playVoice('chain3');
          } else if (wave.wave >= 4) {
            showChainToast(`OVERDRIVE SURGE ×${wave.wave}!`, true);
            audio.playVoice('chain4', { force: true });
          } else if (wave.spawnedSpecials.length > 0) {
            const sp = wave.spawnedSpecials[0].tile.special;
            const label = sp === 'prism' ? 'PRISM CORE FORGED!' : sp === 'hub' ? 'JUNCTION HUB FORGED!' : 'EXPRESS RAIL FORGED!';
            showChainToast(label, sp === 'prism');
          }
        },
      });

      if (res.overdriveJustReady) {
        audio.playVoice('overdrive');
        showChainToast('OVERDRIVE CHARGED!', true);
      }

      if (res.stationCleared) {
        audio.playStationChime();
        audio.vibrate([18, 28, 22]);
        if (res.commuteComplete) {
          showStationBanner('', true);
          audio.playVoice('milestone2048', { force: true });
        } else {
          showStationBanner(engine.currentStation.name, false);
          audio.playVoice('stationClear', { force: true });
        }
      }

      renderHud();
      saveRun();
      isResolving = false;

      if (res.commuteComplete) {
        setTimeout(() => openTicketOverlay(true), 700);
      } else if (res.gameOver) {
        audio.playVoice('gameOver', { force: true });
        setTimeout(() => openTicketOverlay(false), 450);
      }
    });
  };

  canvas.addEventListener('pointerup', handleRelease);
  canvas.addEventListener('pointercancel', handleRelease);
}

// ==================== OVERDRIVE POWERS ====================

function handleOverdriveSurge() {
  if (!engine || isResolving) return;
  audio.unlock();
  const res = engine.activateOverdriveSurge();
  if (!res.ok) return;
  audio.playHubBoom();
  audio.vibrate([16, 20, 28]);
  renderer.triggerShake(10);
  for (const lk of res.blastedLocks) renderer.spawnBurst(lk.r, lk.c, -1, 18, 1.4);
  for (const up of res.upgraded) renderer.spawnBurst(up.r, up.c, engine.grid[up.r][up.c].color, 18, 1.35);
  showChainToast('EXPRESS SURGE DEPLOYED!', true);
  renderHud();
  saveRun();
}

function handleOverdriveExtra() {
  if (!engine || isResolving) return;
  audio.unlock();
  const res = engine.activateExtraSignal();
  if (!res.ok) return;
  audio.playPrismStorm();
  audio.vibrate([12, 18, 20]);
  if (res.kind === 'prism') {
    renderer.spawnBurst(res.r, res.c, engine.grid[res.r][res.c].color, 26, 1.6);
    showChainToast('PRISM CORE FORGED!', true);
  } else {
    showChainToast(`+${res.added} EXPRESS MOVES!`, true);
  }
  renderHud();
  saveRun();
}

// ==================== MENU & TICKET LIFECYCLE ====================

function startNewRun(mode) {
  audio.unlock();
  const showTutorial = mode === 'express' && !localStorage.getItem(TUTORIAL_DONE_KEY);
  engine = new RailSlideEngine({ mode, tutorial: showTutorial });
  ui.menuOverlay.classList.add('hidden');
  ui.ticketOverlay.classList.add('hidden');
  renderer.resize();
  renderHud();
  saveRun();
  audio.playVoice('start', { force: true });
}

function openMenu() {
  const saved = loadSavedRun();
  if (saved && !saved.gameOver && !saved.commuteComplete) {
    ui.btnResume.classList.remove('hidden');
    ui.resumeMeta.textContent =
      saved.mode === 'express'
        ? `Station ${saved.stationIndex + 1}/12 · ${saved.score.toLocaleString()} pts`
        : `${saved.mode === 'daily' ? 'Daily' : 'Zen'} · ${saved.score.toLocaleString()} pts`;
  } else {
    ui.btnResume.classList.add('hidden');
  }
  ui.menuOverlay.classList.remove('hidden');
}

function openTicketOverlay(isVictory) {
  ui.ticketBadge.textContent = isVictory ? 'GRAND TERMINAL ARRIVAL' : 'END OF THE LINE';
  ui.ticketTitle.textContent = isVictory ? 'Commute Complete!' : 'Out of Moves';
  ui.ticketSub.textContent = isVictory
    ? 'All 12 stations cleared across the network.'
    : 'Your service has terminated. Ready for the next train?';

  ui.tScore.textContent = engine.score.toLocaleString();
  ui.tCascade.textContent = `×${engine.bestCascade}`;
  ui.tCleared.textContent = String(engine.totalCleared);
  ui.tStations.textContent =
    engine.mode === 'express' ? `${engine.stationIndex + 1}/${STATIONS.length}` : `${engine.movesUsed} mv`;

  ui.ticketOverlay.classList.remove('hidden');
}

async function shareTicket() {
  if (!engine) return;
  const line =
    engine.mode === 'express'
      ? `Express Line (${engine.stationIndex + 1}/12 Stations)`
      : engine.mode === 'daily'
      ? `Daily Express #${getDailySeed()}`
      : 'Zen Commute';
  const text = `🚆 COMMUTE ATTACK · ${line}\nScore: ${engine.score.toLocaleString()} | Best Cascade: ×${engine.bestCascade} | Cleared: ${engine.totalCleared}`;
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Commute Attack Ticket', text });
      return;
    } catch {}
  }
  try {
    await navigator.clipboard.writeText(text);
    ui.btnShareTicket.textContent = 'Copied!';
    setTimeout(() => (ui.btnShareTicket.textContent = 'Share Ticket'), 1600);
  } catch {}
}

function init() {
  renderAudioButton();
  ui.dailyDateLabel.textContent = new Date().toLocaleDateString('en-AU', {
    day: 'numeric',
    month: 'short',
  });

  const saved = loadSavedRun();
  engine = saved && !saved.gameOver ? saved : new RailSlideEngine({ mode: 'express', tutorial: true });
  renderer = new RailBoardRenderer(ui.railCanvas, () => engine, audio);

  window.addEventListener('resize', () => renderer.resize());
  bindCanvasGestures();

  ui.btnResume.addEventListener('click', () => {
    audio.unlock();
    const s = loadSavedRun();
    if (s) {
      engine = s;
      ui.menuOverlay.classList.add('hidden');
      renderer.resize();
      renderHud();
    }
  });

  ui.btnStartExpress.addEventListener('click', () => startNewRun('express'));
  ui.btnStartDaily.addEventListener('click', () => startNewRun('daily'));
  ui.btnStartZen.addEventListener('click', () => startNewRun('zen'));

  ui.btnSurge.addEventListener('click', handleOverdriveSurge);
  ui.btnExtra.addEventListener('click', handleOverdriveExtra);

  ui.btnAudio.addEventListener('click', () => {
    audio.cycleMode();
    renderAudioButton();
  });
  ui.btnGuide.addEventListener('click', () => ui.guideOverlay.classList.remove('hidden'));
  ui.btnCloseGuide.addEventListener('click', () => ui.guideOverlay.classList.add('hidden'));
  ui.btnGuidePlay.addEventListener('click', () => ui.guideOverlay.classList.add('hidden'));
  ui.btnMenu.addEventListener('click', openMenu);

  ui.btnReplay.addEventListener('click', () => startNewRun(engine?.mode || 'express'));
  ui.btnShareTicket.addEventListener('click', shareTicket);
  ui.btnTicketMenu.addEventListener('click', () => {
    ui.ticketOverlay.classList.add('hidden');
    openMenu();
  });

  renderHud();
  openMenu();
}

init();
