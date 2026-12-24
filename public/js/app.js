import { RailSlideEngine, getDailySeed, mod, GRID_SIZE } from './engine.js?v=4.0';
import { ZONES, STATIONS } from './stations.js?v=4.0';
import { CommuteAudio } from './audio.js?v=4.0';
import { RailBoardRenderer } from './renderer.js?v=4.2';

const SAVE_KEY = 'ca_railslide_save_v4';
const STATS_KEY = 'ca_railslide_stats_v4';
const TUTORIAL_DONE_KEY = 'ca_railslide_tut_v4';
const RING_CIRCUMFERENCE = 219.91; // 2 * PI * 35

const el = (id) => document.getElementById(id);

const ui = {
  headerArtLayer: el('headerArtLayer'),
  lineCode: el('lineCode'),
  stationName: el('stationName'),
  routeDots: el('routeDots'),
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
  btnReactor: el('btnReactor'),
  reactorRingFill: el('reactorRingFill'),
  odPct: el('odPct'),
  btnAudio: el('btnAudio'),
  audioIcon: el('audioIcon'),
  btnGuide: el('btnGuide'),
  btnRestart: el('btnRestart'),
  btnMenu: el('btnMenu'),
  menuOverlay: el('menuOverlay'),
  btnPlayPrimary: el('btnPlayPrimary'),
  playPrimaryLabel: el('playPrimaryLabel'),
  playPrimarySub: el('playPrimarySub'),
  btnNewExpress: el('btnNewExpress'),
  btnStartDaily: el('btnStartDaily'),
  btnStartZen: el('btnStartZen'),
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
  document.documentElement.style.setProperty('--accent-glow', zone.accentSoft);
  ui.lineCode.textContent = zone.lineCode;
  ui.headerArtLayer.style.backgroundImage = `url('${zone.artUrl}'), ${zone.fallbackGradient}`;
  audio.setZone(zone.index);
}

function renderAudioButton() {
  if (audio.mode === 'full') ui.audioIcon.textContent = '♪';
  else if (audio.mode === 'quiet') ui.audioIcon.textContent = '◉';
  else ui.audioIcon.textContent = '✕';
}

function renderRouteDots() {
  if (!engine) return;
  if (engine.mode !== 'express') {
    ui.routeDots.innerHTML = '';
    return;
  }
  let html = '';
  for (let i = 0; i < STATIONS.length; i++) {
    const cls = i < engine.stationIndex ? 'r-dot done' : i === engine.stationIndex ? 'r-dot active' : 'r-dot';
    html += `<span class="${cls}"></span>`;
  }
  ui.routeDots.innerHTML = html;
}

function setScoreDisplay(val, bump = false) {
  ui.scoreVal.textContent = val.toLocaleString();
  if (bump) {
    ui.scoreVal.classList.remove('bump');
    void ui.scoreVal.offsetWidth;
    ui.scoreVal.classList.add('bump');
  }
}

function renderHud() {
  if (!engine) return;
  applyZoneTheme(engine.zoneIndex);
  renderRouteDots();

  if (engine.score > stats.bestScore) {
    stats.bestScore = engine.score;
    saveStats();
  }
  setScoreDisplay(engine.score, false);

  if (engine.mode === 'zen') {
    ui.movesVal.textContent = '∞';
    ui.movesBox.classList.remove('moves-low');
  } else {
    ui.movesVal.textContent = String(engine.movesLeft);
    ui.movesBox.classList.toggle('moves-low', engine.movesLeft <= 4);
  }

  if (engine.mode === 'express') {
    const prog = engine.getStationProgress();
    const st = prog.station;
    ui.stationName.textContent = st.name;
    ui.objectiveGoal.textContent = st.label;
    ui.objectiveCounter.textContent = `${prog.current.toLocaleString()}/${prog.target.toLocaleString()}`;
    ui.objectiveFill.style.width = `${Math.max(5, Math.round(prog.ratio * 100))}%`;
  } else if (engine.mode === 'daily') {
    ui.stationName.textContent = 'Daily Express';
    ui.objectiveGoal.textContent = `Best ×${engine.bestCascade} · Hi ${stats.bestScore.toLocaleString()}`;
    ui.objectiveCounter.textContent = `${engine.totalCleared}`;
    ui.objectiveFill.style.width = `${Math.max(5, Math.round(((25 - engine.movesLeft) / 25) * 100))}%`;
  } else {
    ui.stationName.textContent = 'Zen Flow';
    ui.objectiveGoal.textContent = `Best ×${engine.bestCascade} · Hi ${stats.bestScore.toLocaleString()}`;
    ui.objectiveCounter.textContent = `${engine.totalCleared}`;
    ui.objectiveFill.style.width = `${Math.min(100, Math.max(8, Math.round((engine.score % 3000) / 30)))}%`;
  }

  // Sculptural Overdrive Reactor Ring
  const od = Math.max(0, Math.min(100, Math.round(engine.overdrive)));
  const offset = RING_CIRCUMFERENCE * (1 - od / 100);
  ui.reactorRingFill.style.strokeDashoffset = String(offset);
  const ready = od >= 100 && !engine.gameOver && !isResolving;
  ui.odPct.textContent = ready ? 'GO!' : `${od}%`;
  ui.btnReactor.classList.toggle('ready', ready);
  ui.btnReactor.disabled = !ready;

  ui.guidedHint.classList.toggle('hidden', !engine.tutorialActive);
}

function showComboBanner(text, mega = false) {
  const pill = document.createElement('div');
  pill.className = `combo-banner${mega ? ' mega' : ''}`;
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

// ==================== EFFORTLESS SMART ONE-SWIPE + OPTIONAL PRECISION DRAG ====================

let pointerState = null;

async function commitAlignedSlide(axis, index, fromPx, signedNotches, initialVel = 0) {
  const shift = mod(signedNotches, GRID_SIZE);
  const targetPx = signedNotches * renderer.cellStep;
  const steps = Math.max(1, Math.abs(signedNotches));

  isResolving = true;
  audio.playSlideLaunch(steps);
  audio.vibrate(14);

  const preWaveShiftedGrid = engine.getShiftedGrid(axis, index, shift);

  renderer.animateTrackSpring(
    axis,
    index,
    fromPx,
    targetPx,
    async () => {
      audio.playSnapLock();
      audio.vibrate(18);

      const res = engine.commitSlide(axis, index, shift);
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
          setScoreDisplay(runningScore, true);
          if (wave.wave === 2) {
            showComboBanner('DOUBLE ×2!', false);
            audio.playVoice('chain2');
          } else if (wave.wave === 3) {
            showComboBanner('EXPRESS ×3!!', true);
            audio.playVoice('chain3');
          } else if (wave.wave >= 4) {
            showComboBanner(`UNSTOPPABLE ×${wave.wave}!!`, true);
            audio.playVoice('chain4', { force: true });
          } else if (wave.spawnedSpecials.length > 0) {
            const sp = wave.spawnedSpecials[0].tile.special;
            const label =
              sp === 'prism' ? 'PRISM CORE!' : sp === 'hub' ? 'JUNCTION HUB!' : 'EXPRESS BEAM!';
            showComboBanner(label, sp === 'prism');
          }
        },
      });

      if (res.overdriveJustReady) {
        audio.playVoice('overdrive');
        showComboBanner('⚡ OVERDRIVE READY!', true);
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
        setTimeout(() => openTicketOverlay(true), 680);
      } else if (res.gameOver) {
        audio.playVoice('gameOver', { force: true });
        setTimeout(() => openTicketOverlay(false), 450);
      }
    },
    initialVel,
    (notch) => {
      const isFinal = notch === signedNotches;
      audio.playDetentClick(Math.abs(notch), isFinal);
      audio.vibrate(isFinal ? 15 : 8);
    }
  );
}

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
      startTime: performance.now(),
      lastTime: performance.now(),
      lastVelocity: 0,
      cell,
      axis: null,
      index: -1,
      lastNotch: 0,
      blocked: false,
      triggeredSwipe: false,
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

    // Lock swipe axis cleanly at 9px
    if (!pointerState.axis) {
      if (Math.max(Math.abs(dxTotal), Math.abs(dyTotal)) < 9) return;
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
        renderer.triggerShake(5);
      }
    }

    const rawOffset = pointerState.axis === 'row' ? dxTotal : dyTotal;
    const velocity = (pointerState.axis === 'row' ? stepDx : stepDy) / dt;
    pointerState.lastVelocity = pointerState.lastVelocity * 0.45 + velocity * 0.55;

    if (pointerState.blocked) {
      const resisted = Math.max(-13, Math.min(13, rawOffset * 0.22));
      renderer.drag = {
        axis: pointerState.axis,
        index: pointerState.index,
        offsetPx: resisted,
        snapDelta: 0,
        previewMatches: [],
      };
      return;
    }

    audio.updateGlide(velocity);

    const notch = Math.round(rawOffset / renderer.cellStep);
    const preview = engine.previewSlide(pointerState.axis, pointerState.index, notch);

    if (notch !== pointerState.lastNotch) {
      pointerState.lastNotch = notch;
      audio.playDetentClick(Math.abs(notch), preview.valid);
      audio.vibrate(preview.valid ? 15 : 8);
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
    const elapsedMs = performance.now() - ps.startTime;

    if (ps.blocked) {
      renderer.animateTrackSpring(ps.axis, ps.index, fromPx, 0, null);
      return;
    }

    // Case A: Player manually scrubbed past 0.68 cells to a specific matching alignment
    const manualNotch = Math.round(fromPx / renderer.cellStep);
    const manualShift = mod(manualNotch, GRID_SIZE);
    if (Math.abs(fromPx) >= renderer.cellStep * 0.68 && manualShift !== 0) {
      const preview = engine.previewSlide(ps.axis, ps.index, manualShift);
      if (preview.valid) {
        commitAlignedSlide(ps.axis, ps.index, fromPx, manualNotch, ps.lastVelocity * 0.3);
        return;
      }
    }

    // Case B: SMART ONE-SWIPE! Any casual flick >= 18px in a direction auto-glides
    // smoothly to the nearest matching stop (1, 2, 3, or 4 cells ahead in that swipe direction)!
    if (Math.abs(fromPx) >= 18 || (elapsedMs < 320 && Math.abs(fromPx) >= 12)) {
      const dir = fromPx >= 0 ? 1 : -1;
      const smart = engine.findSmartSwipeShift(ps.axis, ps.index, dir);
      if (smart.found) {
        commitAlignedSlide(ps.axis, ps.index, fromPx, smart.signedSteps, dir * 580);
        return;
      }
      // No match along this rail in that direction: crisp visible elastic slide-and-bounce back (0 cost!)
      audio.playSlideLaunch(1);
      setTimeout(() => audio.playSnapBack(), 90);
      audio.vibrate(10);
      renderer.animateRejectBounce(ps.axis, ps.index, fromPx, dir, null);
      return;
    }

    // Tiny micro-tap: settle back quietly
    renderer.animateTrackSpring(ps.axis, ps.index, fromPx, 0, null);
  };

  canvas.addEventListener('pointerup', handleRelease);
  canvas.addEventListener('pointercancel', handleRelease);
}

// ==================== OVERDRIVE REACTOR ULTIMATE ====================

function handleOverdriveReactor() {
  if (!engine || isResolving) return;
  audio.unlock();
  const res = engine.activateOverdriveUltimate();
  if (!res.ok) return;

  audio.playPrismStorm();
  audio.vibrate([18, 22, 30]);
  renderer.triggerShake(12);
  renderer.triggerHitStop(40);

  for (const lk of res.blastedLocks) renderer.spawnBurst(lk.r, lk.c, -1, 24, 1.5);
  for (const up of res.upgraded) renderer.spawnBurst(up.r, up.c, engine.grid[up.r][up.c].color, 24, 1.45);
  if (res.prismPos) renderer.spawnBurst(res.prismPos.r, res.prismPos.c, engine.grid[res.prismPos.r][res.prismPos.c].color, 34, 1.8);

  const msg = res.addedMoves > 0 ? `⚡ OVERDRIVE! +${res.addedMoves} MOVES!` : '⚡ OVERDRIVE PRISM!';
  showComboBanner(msg, true);
  renderHud();
  saveRun();
}

// ==================== LIFECYCLE & TITLE POSTER ====================

function startNewRun(mode) {
  audio.unlock();
  audio.playUiTap(true);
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
    ui.playPrimaryLabel.textContent = 'RESUME';
    ui.playPrimarySub.textContent =
      saved.mode === 'express'
        ? `Stop ${saved.stationIndex + 1}/12 · ${saved.score.toLocaleString()} pts`
        : `${saved.mode === 'daily' ? 'Daily' : 'Zen'} · ${saved.score.toLocaleString()} pts`;
    ui.btnNewExpress.classList.remove('hidden');
  } else {
    ui.playPrimaryLabel.textContent = 'PLAY';
    ui.playPrimarySub.textContent = 'Freo → Perth · 12 Stops';
    ui.btnNewExpress.classList.add('hidden');
  }
  ui.menuOverlay.classList.remove('hidden');
}

function openTicketOverlay(isVictory) {
  ui.ticketBadge.textContent = isVictory ? 'PERTH UNDERGROUND ARRIVAL' : 'END OF THE LINE';
  ui.ticketTitle.textContent = isVictory ? 'WA COMMUTE COMPLETE!' : 'OUT OF MOVES';
  ui.ticketSub.textContent = isVictory
    ? 'All 12 Western Australia stations cleared!'
    : 'Ready for the next Transperth express?';

  ui.tScore.textContent = engine.score.toLocaleString();
  ui.tCascade.textContent = `×${engine.bestCascade}`;
  ui.tCleared.textContent = String(engine.totalCleared);
  ui.tStations.textContent =
    engine.mode === 'express' ? `${engine.stationIndex + 1}/${STATIONS.length}` : `${engine.movesUsed} mv`;

  ui.ticketOverlay.classList.remove('hidden');
}

async function shareTicket() {
  if (!engine) return;
  audio.playUiTap();
  const url = 'https://commutack.cloud.run';
  const line =
    engine.mode === 'express'
      ? `WA Express (${engine.stationIndex + 1}/12)`
      : engine.mode === 'daily'
      ? `Daily #${getDailySeed()}`
      : 'Zen Flow';
  const text = `🚆 COMMUTE ATTACK · ${line}\nScore: ${engine.score.toLocaleString()} | Best Chain: ×${engine.bestCascade} | Cleared: ${engine.totalCleared}\n${url}`;
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Commute Attack — WA Rail Express', text, url });
      return;
    } catch {}
  }
  try {
    await navigator.clipboard.writeText(text);
    ui.btnShareTicket.textContent = 'COPIED!';
    setTimeout(() => (ui.btnShareTicket.textContent = 'SHARE'), 1600);
  } catch {}
}

function init() {
  renderAudioButton();

  const saved = loadSavedRun();
  engine = saved && !saved.gameOver ? saved : new RailSlideEngine({ mode: 'express', tutorial: true });
  renderer = new RailBoardRenderer(ui.railCanvas, () => engine, audio);

  window.addEventListener('resize', () => renderer.resize());
  bindCanvasGestures();

  ui.btnPlayPrimary.addEventListener('click', () => {
    const s = loadSavedRun();
    if (s && !s.gameOver && !s.commuteComplete) {
      audio.unlock();
      audio.playUiTap(true);
      engine = s;
      ui.menuOverlay.classList.add('hidden');
      renderer.resize();
      renderHud();
    } else {
      startNewRun('express');
    }
  });

  ui.btnNewExpress.addEventListener('click', () => startNewRun('express'));
  ui.btnStartDaily.addEventListener('click', () => startNewRun('daily'));
  ui.btnStartZen.addEventListener('click', () => startNewRun('zen'));

  ui.btnReactor.addEventListener('click', handleOverdriveReactor);
  ui.btnRestart.addEventListener('click', () => {
    audio.unlock();
    audio.playUiTap();
    startNewRun(engine?.mode || 'express');
  });

  ui.btnAudio.addEventListener('click', () => {
    audio.cycleMode();
    renderAudioButton();
    if (audio.mode !== 'mute') audio.playUiTap();
  });

  ui.btnGuide.addEventListener('click', () => {
    audio.unlock();
    audio.playUiTap();
    ui.guideOverlay.classList.remove('hidden');
  });
  ui.btnCloseGuide.addEventListener('click', () => ui.guideOverlay.classList.add('hidden'));
  ui.btnGuidePlay.addEventListener('click', () => {
    audio.playUiTap(true);
    ui.guideOverlay.classList.add('hidden');
  });
  ui.btnMenu.addEventListener('click', () => {
    audio.playUiTap();
    openMenu();
  });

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
