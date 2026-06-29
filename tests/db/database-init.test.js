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

test('initDatabase migrates old players tables to enforce unique local_storage_token', () => {
  const dbPath = path.join(process.cwd(), 'tests', 'db', `database-init-${Date.now()}-${Math.random().toString(16).slice(2)}.sqlite`);

  try {
    const legacyDb = new Database(dbPath);
    try {
      legacyDb.exec(`
        PRAGMA foreign_keys = ON;
        CREATE TABLE sessions (
          id TEXT PRIMARY KEY,
          created_at DATETIME NOT NULL,
          status TEXT NOT NULL
        );
        CREATE TABLE teams (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL,
          name TEXT NOT NULL,
          level INTEGER NOT NULL,
          brute_force_progress INTEGER NOT NULL DEFAULT 0,
          servers_defeated INTEGER NOT NULL DEFAULT 0,
          FOREIGN KEY(session_id) REFERENCES sessions(id) ON DELETE CASCADE
        );
        CREATE TABLE players (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL,
          team_id TEXT NOT NULL,
          nickname TEXT NOT NULL,
          role TEXT NOT NULL,
          socket_id TEXT,
          local_storage_token TEXT NOT NULL,
          is_connected INTEGER NOT NULL DEFAULT 0,
          FOREIGN KEY(session_id) REFERENCES sessions(id) ON DELETE CASCADE,
          FOREIGN KEY(team_id) REFERENCES teams(id) ON DELETE CASCADE
        );
      `);
    } finally {
      legacyDb.close();
    }

    const db = initDatabase(dbPath);
    try {
      db.prepare(`INSERT INTO sessions (id, created_at, status) VALUES (?, datetime('now'), ?)`)
        .run('s1', 'active');
      db.prepare(`INSERT INTO teams (id, session_id, name, level) VALUES (?,?,?,?)`)
        .run('t1', 's1', 'Team', 1);

      const insert = db.prepare(`INSERT INTO players (id, session_id, team_id, nickname, role, local_storage_token, is_connected) VALUES (?,?,?,?,?,?,?)`);
      insert.run('p1', 's1', 't1', 'nick', 'role', 'token123', 0);

      assert.throws(
        () => insert.run('p2', 's1', 't1', 'nick2', 'role', 'token123', 0),
        /UNIQUE|constraint/i
      );
    } finally {
      db.close();
    }
  } finally {
    fs.rmSync(dbPath, { force: true });
  }
});
