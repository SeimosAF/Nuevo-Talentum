import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

export function initDatabase(filename = 'game.sqlite') {
  const schemaPath = path.resolve(process.cwd(), 'db', 'schema.sql');
  const schema = fs.readFileSync(schemaPath, 'utf8');

  const dbPath = filename === ':memory:' ? ':memory:' : path.resolve(filename);
  const db = new Database(dbPath);
  db.exec(schema);
  return db;
}
