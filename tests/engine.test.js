import test from 'node:test';
import assert from 'node:assert/strict';
import { CommuteEngine } from '../public/js/engine.js';

test('basic 2048-style slide and merge works on 4x5 vertical board', () => {
  const eng = new CommuteEngine({ mode: 'endless', seed: 42, skipInit: true });
  eng.grid[0][0] = eng._makeTile(2, 0, 0);
  eng.grid[0][1] = eng._makeTile(2, 0, 1);

  const res = eng.move('left');
  assert.equal(res.moved, true);
  assert.equal(eng.grid[0][0].value, 4);
  assert.equal(res.slams.length, 0); // Distance was 1 cell, not a Kinetic Slam
});

test('Kinetic Slam (>=2 cell travel) triggers Magnetic Resonance Chain cascade', () => {
  const eng = new CommuteEngine({ mode: 'endless', seed: 99, skipInit: true });
  // Place a 4 at top-right (0,3), a 4 at bottom-right (4,3), an 8 at bottom-left (4,0), and a 16 at top-left (0,0)
  // Wait: swipe DOWN launches (0,3) across 4 cells into (4,3) -> 8 (SLAM!)
  // That 8 pulls (4,0) across row 4 -> 16 (x2 CHAIN!)
  // That 16 pulls (0,3) -> none, wait let's place a 16 at (2,3) blocked? No, (0,3) slid away so col 3 is clear!
  // Let's put 16 at (1,3)? Wait (1,3) would slide down too if we swipe down.
  // So put 16 at (4,1)?? Wait: (4,0) and (4,1) — (4,0) is blocked by (4,1).
  // Put 8 at (4,1) and 16 at (4,0)!
  // Swipe DOWN:
  //   (0,3)=4 slides 4 cells -> merges with (4,3)=4 -> (4,3)=8 (SLAM!)
  //   Pulse 1 from (4,3)=8 sees (4,1)=8 along row 4 -> pulls (4,1) into (4,3) -> 16 (x2 CHAIN!)
  //   Pulse 2 from (4,3)=16 now has clear sight along row 4 to (4,0)=16 -> pulls (4,0) into (4,3) -> 32 (x3 EXPRESS CHAIN + FREE TURN!)
  eng.grid[0][3] = eng._makeTile(4, 0, 3);
  eng.grid[4][3] = eng._makeTile(4, 4, 3);
  eng.grid[4][1] = eng._makeTile(8, 4, 1);
  eng.grid[4][0] = eng._makeTile(16, 4, 0);

  const preview = eng.previewMove('down');
  assert.equal(preview.moved, true);
  assert.equal(preview.maxChain, 3);
  assert.equal(preview.freeTurn, true);

  const res = eng.move('down');
  assert.equal(res.moved, true);
  assert.equal(res.slams.length, 1);
  assert.equal(res.chains.length, 2);
  assert.equal(res.maxChain, 3);
  assert.equal(res.freeTurn, true);
  assert.equal(res.spawned, null); // Free turn skips spawn!
  assert.equal(eng.grid[4][3].value, 32);
  assert.equal(eng.grid[4][1], null);
  assert.equal(eng.grid[4][0], null);
});

test('Kinetic Slam shatters Signal Lock blockers on cardinal line of sight', () => {
  const eng = new CommuteEngine({ mode: 'express', seed: 7, skipInit: true });
  eng.grid[0][2] = eng._makeTile(2, 0, 2);
  eng.grid[4][2] = eng._makeTile(2, 4, 2);
  eng.grid[4][0] = eng._makeTile(0, 4, 0, 'lock');

  const res = eng.move('down');
  assert.equal(res.slams.length, 1);
  assert.equal(res.locksShattered.length, 1);
  assert.equal(eng.grid[4][0], null);
  assert.equal(eng.stationLocksShattered, 1);
});

test('Overdrive Express Clear and Mag-Swap work cleanly and serialize/deserialize preserves state', () => {
  const eng = new CommuteEngine({ mode: 'express', seed: 123, skipInit: true });
  eng.grid[0][0] = eng._makeTile(2, 0, 0);
  eng.grid[0][1] = eng._makeTile(2, 0, 1);
  eng.grid[4][3] = eng._makeTile(64, 4, 3);
  eng.overdrive = 100;

  const cleared = eng.activateExpressClear();
  assert.equal(cleared.ok, true);
  assert.equal(cleared.removed.length, 2);
  assert.equal(eng.overdrive, 0);

  eng.overdrive = 100;
  eng.grid[0][0] = eng._makeTile(16, 0, 0);
  const swapped = eng.activateMagSwap(0, 0, 4, 3);
  assert.equal(swapped.ok, true);
  assert.equal(eng.grid[0][0].value, 64);
  assert.equal(eng.grid[4][3].value, 16);

  const saved = eng.serialize();
  const restored = CommuteEngine.deserialize(saved);
  assert.equal(restored.grid[0][0].value, 64);
  assert.equal(restored.grid[4][3].value, 16);
  assert.equal(restored.score, eng.score);
});
