import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

export function initDatabase(filename = 'game.sqlite') {
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const schemaPath = path.resolve(moduleDir, 'schema.sql');
  const schema = fs.readFileSync(schemaPath, 'utf8');

  const dbPath = filename === ':memory:' ? ':memory:' : path.resolve(filename);
  const db = new Database(dbPath);
  db.exec(schema);

  const tokenIndexes = db.prepare(`PRAGMA index_list(players)`).all();
  const hasLocalStorageTokenUniqueIndex = tokenIndexes.some(index => {
    if (!index.unique) {
      return false;
    }

    const indexedColumns = db.prepare(`PRAGMA index_info(${index.name})`).all().map(column => column.name);
    return indexedColumns.length === 1 && indexedColumns[0] === 'local_storage_token';
  });

  if (!hasLocalStorageTokenUniqueIndex) {
    const duplicateTokens = db.prepare(`
      SELECT local_storage_token, COUNT(*) AS duplicate_count
      FROM players
      GROUP BY local_storage_token
      HAVING COUNT(*) > 1
      ORDER BY local_storage_token
    `).all();

    if (duplicateTokens.length > 0) {
      const tokenList = duplicateTokens
        .map(row => `${row.local_storage_token} (${row.duplicate_count})`)
        .join(', ');

      throw new Error(`Cannot enforce unique local_storage_token index: duplicate values already exist in players: ${tokenList}`);
    }

    db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS players_local_storage_token_unique ON players(local_storage_token)`);
  }

  return db;
}
