import test from 'node:test';
import assert from 'node:assert/strict';
import { initDatabase } from '../../db/database.js';
import { seedDictionary } from '../../db/seed.js';

test('seedDictionary inserts >=200 unique words and is idempotent', () => {
  const db = initDatabase(':memory:');

  // First run should insert entries
  seedDictionary(db);
  const row = db.prepare('SELECT COUNT(DISTINCT word) AS cnt FROM word_dictionary').get();
  assert.ok(row.cnt >= 200, `expected >=200 words, got ${row.cnt}`);

  // Running again should not increase unique count (idempotent)
  seedDictionary(db);
  const row2 = db.prepare('SELECT COUNT(DISTINCT word) AS cnt FROM word_dictionary').get();
  assert.strictEqual(row2.cnt, row.cnt, 'seedDictionary should be idempotent');
});
