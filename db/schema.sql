PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  created_at DATETIME NOT NULL,
  status TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  name TEXT NOT NULL,
  level INTEGER NOT NULL,
  brute_force_progress INTEGER NOT NULL DEFAULT 0,
  servers_defeated INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY(session_id) REFERENCES sessions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  team_id TEXT NOT NULL,
  nickname TEXT NOT NULL,
  role TEXT NOT NULL,
  socket_id TEXT,
  local_storage_token TEXT NOT NULL UNIQUE,
  is_connected INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY(session_id) REFERENCES sessions(id) ON DELETE CASCADE,
  FOREIGN KEY(team_id) REFERENCES teams(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS packets (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  team_id TEXT NOT NULL,
  player_id TEXT,
  cipher_type TEXT NOT NULL,
  plaintext TEXT NOT NULL,
  ciphertext TEXT NOT NULL,
  cipher_key TEXT,
  status TEXT NOT NULL,
  created_at DATETIME NOT NULL,
  solved_at DATETIME,
  FOREIGN KEY(session_id) REFERENCES sessions(id) ON DELETE CASCADE,
  FOREIGN KEY(team_id) REFERENCES teams(id) ON DELETE CASCADE,
  FOREIGN KEY(player_id) REFERENCES players(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS fragments (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  team_id TEXT NOT NULL,
  packet_id TEXT NOT NULL,
  word TEXT NOT NULL,
  agent_nickname TEXT NOT NULL,
  received_at DATETIME NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY(session_id) REFERENCES sessions(id) ON DELETE CASCADE,
  FOREIGN KEY(team_id) REFERENCES teams(id) ON DELETE CASCADE,
  FOREIGN KEY(packet_id) REFERENCES packets(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS word_dictionary (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  word TEXT NOT NULL,
  category TEXT NOT NULL
);
