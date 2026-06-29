import assert from 'node:assert';
import test from 'node:test';

import { initDatabase } from '../../db/database.js';

test('database initializes with required tables', () => {
  const db = initDatabase(':memory:');

  const rows = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
  const names = rows.map(r => r.name);

  ['sessions', 'teams', 'players', 'packets', 'fragments', 'word_dictionary'].forEach((t) => {
    assert.ok(names.includes(t), `Missing table ${t}`);
  });

  if (db && typeof db.close === 'function') db.close();
});
