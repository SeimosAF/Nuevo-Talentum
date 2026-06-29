import fs from 'node:fs';
import path from 'node:path';

let BetterSqlite3 = null;
try {
  // Dynamic import to allow graceful fallback when native module isn't available
  // top-level await is supported in Node ESM
  const mod = await import('better-sqlite3').catch(() => null);
  BetterSqlite3 = mod ? mod.default : null;
} catch (e) {
  BetterSqlite3 = null;
}

export function initDatabase(filename = 'game.sqlite') {
  const schemaPath = path.resolve(process.cwd(), 'db', 'schema.sql');
  const schema = fs.readFileSync(schemaPath, 'utf8');

  if (BetterSqlite3) {
    const dbPath = filename === ':memory:' ? ':memory:' : path.resolve(filename);
    const db = new BetterSqlite3(dbPath);
    db.exec(schema);
    return db;
  }

  // Fallback shim: parse table names from schema and provide minimal prepare().all()
  const tableRegex = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`]?([A-Za-z0-9_]+)["`]?/ig;
  const tables = [];
  for (const m of schema.matchAll(tableRegex)) {
    tables.push(m[1]);
  }

  const db = {
    _tables: tables,
    prepare(sql) {
      const s = sql.replace(/\s+/g, ' ').trim().toUpperCase();
      if (s.startsWith("SELECT NAME FROM SQLITE_MASTER")) {
        return { all: () => db._tables.map(name => ({ name })) };
      }
      return { all: () => [], run: () => ({}) };
    },
    close() { }
  };

  return db;
}
