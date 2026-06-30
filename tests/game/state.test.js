import assert from 'node:assert';
import test from 'node:test';

import {
  applyFragment,
  cipherForTeam,
  createGameState,
} from '../../game/state.js';

test('createGameState initializes lobby teams and default thresholds', () => {
  const state = createGameState();

  assert.deepEqual(state.thresholds, { 1: 15, 2: 20, 3: 25 });
  assert.strictEqual(state.status, 'lobby');
  assert.strictEqual(state.ended, false);
  assert.deepEqual(state.teams.Alpha, {
    level: 1,
    solves: 0,
    brute_force_progress: 0,
    servers_defeated: 0,
  });
  assert.deepEqual(state.teams.Omega, {
    level: 1,
    solves: 0,
    brute_force_progress: 0,
    servers_defeated: 0,
  });
});

test('cipherForTeam maps levels to cipher names', () => {
  assert.strictEqual(cipherForTeam({ level: 1 }), 'caesar');
  assert.strictEqual(cipherForTeam({ level: 2 }), 'atbash');
  assert.strictEqual(cipherForTeam({ level: 3 }), 'vigenere');
});

test('applyFragment levels up and resets progress at threshold', () => {
  const state = createGameState({ thresholds: { 1: 2, 2: 3, 3: 4 } });

  let result = applyFragment(state, 'Alpha');
  assert.deepEqual(result, { levelUp: false, ended: false });
  assert.deepEqual(state.teams.Alpha, {
    level: 1,
    solves: 1,
    brute_force_progress: 1,
    servers_defeated: 0,
  });

  result = applyFragment(state, 'Alpha');
  assert.deepEqual(result, { levelUp: true, ended: false });
  assert.deepEqual(state.teams.Alpha, {
    level: 2,
    solves: 2,
    brute_force_progress: 0,
    servers_defeated: 1,
  });
});

test('applyFragment ends the game when level 3 is completed', () => {
  const state = createGameState({ thresholds: { 1: 1, 2: 1, 3: 1 } });

  assert.deepEqual(applyFragment(state, 'Omega'), { levelUp: true, ended: false });
  assert.deepEqual(state.teams.Omega, {
    level: 2,
    solves: 1,
    brute_force_progress: 0,
    servers_defeated: 1,
  });

  assert.deepEqual(applyFragment(state, 'Omega'), { levelUp: true, ended: false });
  assert.deepEqual(state.teams.Omega, {
    level: 3,
    solves: 2,
    brute_force_progress: 0,
    servers_defeated: 2,
  });

  assert.deepEqual(applyFragment(state, 'Omega'), { levelUp: true, ended: true });
  assert.strictEqual(state.ended, true);
  assert.strictEqual(state.status, 'ended');
  assert.deepEqual(state.teams.Omega, {
    level: 3,
    solves: 3,
    brute_force_progress: 0,
    servers_defeated: 3,
  });
});
