// Validates src/db/schema.sql and src/db/migrations/*.sql against an in-process PostgreSQL emulator (pg-mem).
// Usage: npm run db:check
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newDb } from 'pg-mem';
import { runMigrations, getMigrationStatus } from '../src/db/migrator.js';

const schemaFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/db/schema.sql');
const sql = fs.readFileSync(schemaFile, 'utf8');

const db = newDb();
try {
  db.public.none(sql);
} catch (err) {
  console.error('schema.sql is NOT valid:\n', err.message);
  process.exit(1);
}

const tables = db.public.many(
  "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name",
);
console.log(`schema.sql OK - ${tables.length} tables: ${tables.map((t) => t.table_name).join(', ')}`);
const params = db.public.many('SELECT key, value FROM business_params ORDER BY key');
console.log('default business params:', Object.fromEntries(params.map((p) => [p.key, p.value])));

const migDb = newDb();
const { Pool } = migDb.adapters.createPg();
const pool = new Pool();
try {
  const res = await runMigrations(pool);
  const status = await getMigrationStatus(pool);
  console.log(`migrations OK - applied ${res.applied.length}/${res.total}, pending=${status.pendingCount}`);
} catch (err) {
  console.error('migrations are NOT valid:\n', err.message);
  process.exit(1);
} finally {
  await pool.end?.();
}
