import test from 'node:test';
import assert from 'node:assert/strict';
import { initDatabase } from '../../db/database.js';
import { seedDictionary } from '../../db/seed.js';

test('seedDictionary inserts >=200 unique words and validates categories, idempotent, case-insensitive uniqueness', () => {
  const db = initDatabase(':memory:');

  // First run should insert entries
  seedDictionary(db);

  const counts = db.prepare("SELECT COUNT(*) AS total, COUNT(DISTINCT lower(word)) AS distinct_lower FROM word_dictionary").get();
  assert.ok(counts.distinct_lower >= 200, `expected >=200 unique words (case-insensitive), got ${counts.distinct_lower}`);

  // total rows should equal distinct lower-case words (no case-variants)
  assert.strictEqual(counts.total, counts.distinct_lower, 'COUNT(*) should equal COUNT(DISTINCT lower(word))');

  // categories should only be from the allowed set and all required present
  const rows = db.prepare('SELECT DISTINCT category FROM word_dictionary').all();
  const categories = rows.map(r => r.category).sort();
  const allowed = ['credential', 'command', 'network', 'system', 'spanish'];
  for (const c of categories) {
    assert.ok(allowed.includes(c), `unexpected category: ${c}`);
  }
  for (const req of allowed) {
    assert.ok(categories.includes(req), `missing required category: ${req}`);
  }

  // Running again should not increase counts (idempotent)
  seedDictionary(db);
  const counts2 = db.prepare("SELECT COUNT(*) AS total, COUNT(DISTINCT lower(word)) AS distinct_lower FROM word_dictionary").get();
  assert.strictEqual(counts2.distinct_lower, counts.distinct_lower, 'seedDictionary should be idempotent for distinct lower(word)');
  assert.strictEqual(counts2.total, counts.total, 'seedDictionary should be idempotent for total rows');
});
