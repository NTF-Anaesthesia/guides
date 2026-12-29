// A tiny stand-in for the D1 binding over node:sqlite, with the real migrations applied.
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';

class Stmt {
  constructor(db, sql, args = []) { this.db = db; this.sql = sql; this.args = args; }
  bind(...args) { return new Stmt(this.db, this.sql, args); }
  async first() { return this.db.prepare(this.sql).get(...this.args) ?? null; }
  async all() { return { results: this.db.prepare(this.sql).all(...this.args) }; }
  async run() {
    const r = this.db.prepare(this.sql).run(...this.args);
    return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
}

const MIGRATIONS = new URL('../migrations/', import.meta.url);

export const migrationFiles = () => readdirSync(MIGRATIONS).filter((n) => n.endsWith('.sql')).sort();

export function applyMigration(db, f) {
  // D1 applies each migration file inside one transaction (PRAGMA defer_foreign_keys needs one).
  db.exec('BEGIN');
  db.exec(readFileSync(new URL(f, MIGRATIONS), 'utf8'));
  db.exec('COMMIT');
}

/** A database with the real migrations applied (all, or only those numbered up to `upTo`). */
export function migratedDb(upTo = Infinity) {
  const db = new DatabaseSync(':memory:');
  for (const f of migrationFiles().filter((n) => parseInt(n, 10) <= upTo)) applyMigration(db, f);
  return db;
}

export function fakeD1() {
  return d1Over(migratedDb());
}

/** The D1 binding's shape over any node:sqlite database (tools/d1-copy-check.mjs: over a copy of the live one). */
export function d1Over(db) {
  return {
    raw: db,
    prepare: (sql) => new Stmt(db, sql),
    async batch(stmts) { return Promise.all(stmts.map((s) => s.run())); },
    async exec(sql) { db.exec(sql); },
  };
}
