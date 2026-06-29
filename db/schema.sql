PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  team_id TEXT,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  status TEXT NOT NULL,
  FOREIGN KEY(team_id) REFERENCES teams(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY,
  team_id TEXT,
  name TEXT NOT NULL,
  score INTEGER DEFAULT 0,
  joined_at INTEGER,
  FOREIGN KEY(team_id) REFERENCES teams(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS packets (
  id TEXT PRIMARY KEY,
  session_id TEXT,
  sequence INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  data BLOB,
  FOREIGN KEY(session_id) REFERENCES sessions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS fragments (
  id TEXT PRIMARY KEY,
  packet_id TEXT NOT NULL,
  idx INTEGER NOT NULL,
  data BLOB,
  FOREIGN KEY(packet_id) REFERENCES packets(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS word_dictionary (
  word TEXT PRIMARY KEY,
  score INTEGER DEFAULT 0
);
