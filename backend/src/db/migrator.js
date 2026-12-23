import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256 } from '../util.js';

const DEFAULT_DIR = fileURLToPath(new URL('./migrations', import.meta.url));

const MIGRATIONS_TABLE_DDL = `
CREATE TABLE schema_migrations (
  version    text PRIMARY KEY,
  name       text NOT NULL,
  checksum   text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
);`;

/** Loads ordered *.sql migrations from disk with deterministic version, name, and SHA-256 checksum. */
export function loadMigrations(migrationsDir = DEFAULT_DIR) {
  if (!fs.existsSync(migrationsDir)) return [];
  const files = fs.readdirSync(migrationsDir)
    .filter((f) => /^\d+_.*\.sql$/i.test(f))
    .sort((a, b) => a.localeCompare(b));
  return files.map((file) => {
    const idx = file.indexOf('_');
    const version = file.slice(0, idx);
    const name = file.slice(idx + 1, -4);
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    return { version, name, file, sql, checksum: sha256(sql) };
  });
}

async function ensureTable(runner) {
  const { rows } = await runner.query(
    "SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = 'schema_migrations'",
  );
  if (rows.length === 0) await runner.query(MIGRATIONS_TABLE_DDL);
}

/** Reports applied vs pending migrations without mutating application tables. */
export async function getMigrationStatus(pool, { migrationsDir = DEFAULT_DIR } = {}) {
  const all = loadMigrations(migrationsDir);
  await ensureTable(pool);
  const { rows } = await pool.query('SELECT version, name, checksum, applied_at FROM schema_migrations ORDER BY version ASC');
  const byVersion = new Map(rows.map((r) => [r.version, r]));
  const items = all.map((m) => {
    const rec = byVersion.get(m.version);
    const checksumMatch = rec ? rec.checksum === m.checksum : null;
    return {
      version: m.version,
      name: m.name,
      file: m.file,
      status: rec ? (checksumMatch ? 'APPLIED' : 'CHECKSUM_MISMATCH') : 'PENDING',
      appliedAt: rec ? (rec.applied_at instanceof Date ? rec.applied_at.toISOString() : String(rec.applied_at)) : null,
    };
  });
  return {
    appliedCount: items.filter((i) => i.status === 'APPLIED').length,
    pendingCount: items.filter((i) => i.status === 'PENDING').length,
    mismatchedCount: items.filter((i) => i.status === 'CHECKSUM_MISMATCH').length,
    migrations: items,
  };
}

/**
 * Applies all pending migrations idempotently. Each migration executes inside its own
 * BEGIN ... COMMIT transaction on a checked-out client and rolls back on failure.
 */
export async function runMigrations(pool, { migrationsDir = DEFAULT_DIR } = {}) {
  const all = loadMigrations(migrationsDir);
  const client = await pool.connect();
  const appliedNow = [];
  try {
    await ensureTable(client);
    const { rows } = await client.query('SELECT version, checksum FROM schema_migrations ORDER BY version ASC');
    const applied = new Map(rows.map((r) => [r.version, r.checksum]));

    for (const m of all) {
      if (applied.has(m.version)) {
        if (applied.get(m.version) !== m.checksum) {
          throw new Error(`Migration ${m.file} checksum mismatch against schema_migrations history`);
        }
        continue;
      }
      await client.query('BEGIN');
      try {
        await client.query(m.sql);
        await client.query(
          'INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)',
          [m.version, m.name, m.checksum],
        );
        await client.query('COMMIT');
        appliedNow.push(m.file);
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      }
    }
    return { applied: appliedNow, total: all.length };
  } finally {
    client.release();
  }
}
