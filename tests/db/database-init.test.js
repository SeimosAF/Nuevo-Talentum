import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';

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

test('local_storage_token uniqueness constraint', () => {
  const db = initDatabase(':memory:');

  try {
    // insert required parent rows
    db.prepare(`INSERT INTO sessions (id, created_at, status) VALUES (?, datetime('now'), ?)`)
      .run('s1', 'active');
    db.prepare(`INSERT INTO teams (id, session_id, name, level) VALUES (?,?,?,?)`)
      .run('t1', 's1', 'Team', 1);

    const insert = db.prepare(`INSERT INTO players (id, session_id, team_id, nickname, role, local_storage_token, is_connected) VALUES (?,?,?,?,?,?,?)`);

    // first insert should succeed
    insert.run('p1', 's1', 't1', 'nick', 'role', 'token123', 0);

    // second insert with same local_storage_token should fail due to uniqueness
    assert.throws(() => insert.run('p2', 's1', 't1', 'nick2', 'role', 'token123', 0));
  } finally {
    db.close();
  }
});

