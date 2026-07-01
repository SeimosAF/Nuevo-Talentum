import assert from 'node:assert/strict';
import test from 'node:test';

import { nextTabState } from '../../public/js/captain.js';

test('nextTabState switches between captain tabs and falls back safely', () => {
  assert.deepEqual(nextTabState('feed', 'attack'), {
    feed: false,
    attack: true,
    status: false,
  });

  assert.deepEqual(nextTabState('attack', 'status'), {
    feed: false,
    attack: false,
    status: true,
  });

  assert.deepEqual(nextTabState('status', 'unknown'), {
    feed: false,
    attack: false,
    status: true,
  });

  assert.deepEqual(nextTabState('unknown', undefined), {
    feed: true,
    attack: false,
    status: false,
  });
});
