import assert from 'node:assert';
import test from 'node:test';

import { initDatabase } from '../../db/database.js';

test('database initializes with required tables', () => {
  const db = initDatabase(':memory:');

  try {
    const tables = {
      sessions: ['id', 'created_at', 'status'],
      teams: ['id', 'session_id', 'name', 'level', 'brute_force_progress', 'servers_defeated'],
      players: ['id', 'session_id', 'team_id', 'nickname', 'role', 'socket_id', 'local_storage_token', 'is_connected'],
      packets: ['id', 'session_id', 'team_id', 'player_id', 'cipher_type', 'plaintext', 'ciphertext', 'cipher_key', 'status', 'created_at', 'solved_at'],
      fragments: ['id', 'session_id', 'team_id', 'packet_id', 'word', 'agent_nickname', 'received_at', 'used'],
      word_dictionary: ['id', 'word', 'category'],
    };

    for (const [table, expectedColumns] of Object.entries(tables)) {
      const rows = db.prepare(`PRAGMA table_info(${table})`).all();
      const columns = rows.map(row => row.name);
      assert.deepEqual(columns, expectedColumns, `Unexpected columns for ${table}`);
    }
  } finally {
    db.close();
  }
});
