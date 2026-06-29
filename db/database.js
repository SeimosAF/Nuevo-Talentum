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

  return db;
}
