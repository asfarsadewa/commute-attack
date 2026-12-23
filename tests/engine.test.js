import test from 'node:test';
import assert from 'node:assert/strict';
import { RailSlideEngine } from '../public/js/engine.js';

test('toroidal wraparound row slide aligns 4-in-a-column and forges an Express Rail special core', () => {
  const eng = new RailSlideEngine({ mode: 'express', seed: 42, tutorial: true });
  // Preview sliding Row 2 right by 1 notch -> Cyan(0) wraps from col 0 to col 1 -> col 1 has 4 Cyans!
  const prev = eng.previewSlide('row', 2, 1);
  assert.equal(prev.valid, true);
  assert.equal(prev.matchedCells.length, 4);
  assert.ok(prev.specialsFormed.includes('beam-v'));

  const res = eng.commitSlide('row', 2, 1);
  assert.equal(res.committed, true);
  assert.ok(res.waves.length >= 1);
  assert.equal(res.waves[0].spawnedSpecials.length, 1);
  assert.equal(res.waves[0].spawnedSpecials[0].special || res.waves[0].spawnedSpecials[0].tile.special, 'beam-v');
  assert.ok(eng.score > 0);
});

test('non-matching toroidal slide springs back cleanly with ZERO move cost', () => {
  const eng = new RailSlideEngine({ mode: 'express', seed: 42, tutorial: true });
  const beforeMoves = eng.movesLeft;
  const res = eng.commitSlide('row', 0, 1); // no match
  assert.equal(res.committed, false);
  assert.equal(eng.movesLeft, beforeMoves);
});

test('2x2 Junction Square forges a Hub core and Signal Locks block their rail but shatter on adjacent match', () => {
  const eng = new RailSlideEngine({ mode: 'express', seed: 10, skipInit: true });
  eng.stationIndex = 3; // Harbour Viaduct (Signal Lock station)
  // Set up a 2x2 Amber square after sliding row 1 right by 1, with a Signal Lock right beside it
  const layout = [
    [2, 3, 2, 3, 2],
    [1, 1, 2, 3, 0], // slide row 1 right by 1 -> (1,1)=1, (1,2)=1
    [3, 1, 1, 0, 2], // (2,1)=1, (2,2)=1 -> forms 2x2 Amber square!
    [0, 2, 3, 1, 3],
    [2, 3, 0, 2, 0],
  ];
  eng.grid = layout.map((row) => row.map((c) => eng._makeTile(c)));
  eng.grid[2][3] = eng._makeTile(-1, null, true); // Signal Lock adjacent to (2,2)

  assert.equal(eng.canSlideTrack('row', 2), false); // Lock bolts row 2!
  assert.equal(eng.canSlideTrack('row', 1), true);  // Row 1 glides freely!

  const res = eng.commitSlide('row', 1, 1);
  assert.equal(res.committed, true);
  assert.equal(res.waves[0].locksBroken.length, 1);
  assert.equal(res.waves[0].spawnedSpecials[0].tile.special, 'hub');
  assert.equal(eng.stationLocksBroken, 1);
});

test('serialize and deserialize preserve RailSlideEngine state cleanly', () => {
  const eng = new RailSlideEngine({ mode: 'daily', seed: 20261223 });
  eng.score = 1420;
  eng.overdrive = 85;
  const restored = RailSlideEngine.deserialize(eng.serialize());
  assert.equal(restored.score, 1420);
  assert.equal(restored.overdrive, 85);
  assert.equal(restored.mode, 'daily');
});

test('Smart One-Swipe finds nearest matching stop in swipe direction and Overdrive Ultimate works', () => {
  const eng = new RailSlideEngine({ mode: 'express', seed: 42, tutorial: true });
  const smartRight = eng.findSmartSwipeShift('row', 2, 1);
  assert.equal(smartRight.found, true);
  assert.equal(smartRight.steps, 1);
  assert.equal(smartRight.signedSteps, 1);

  eng.overdrive = 100;
  const prevMoves = eng.movesLeft;
  const ult = eng.activateOverdriveUltimate();
  assert.equal(ult.ok, true);
  assert.equal(ult.addedMoves, 3);
  assert.equal(eng.movesLeft, prevMoves + 3);
});
