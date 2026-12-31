import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';

// Use the same SQL as the deployed app. No remote database or account is required.
export function localDatabase(file = ':memory:') {
  const db = new DatabaseSync(file);
  const migrations = new URL('../drizzle/', import.meta.url);
  const runTransaction = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const data = fn();
      db.exec('COMMIT');
      return data;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };
  runTransaction(() => {
    db.exec('CREATE TABLE IF NOT EXISTS applied_migrations(name TEXT PRIMARY KEY NOT NULL)');
    for (const name of readdirSync(migrations)
      .filter((n) => n.endsWith('.sql'))
      .sort()) {
      if (db.prepare('SELECT name FROM applied_migrations WHERE name=?').get(name)) continue;
      db.exec(readFileSync(new URL(name, migrations), 'utf8'));
      db.prepare('INSERT INTO applied_migrations(name) VALUES (?)').run(name);
    }
  });
  return {
    prepare(sql) {
      const stmt = db.prepare(sql);
      const bound = (values = []) => ({
        bind(...vs) {
          return bound(vs);
        },
        first() {
          return stmt.get(...values) || null;
        },
        run() {
          return stmt.run(...values);
        },
        execute() {
          return { results: stmt.all(...values) };
        },
      });
      return bound();
    },
    batch(statements) {
      return runTransaction(() => statements.map((s) => s.execute()));
    },
    close() {
      db.close();
    },
  };
}
