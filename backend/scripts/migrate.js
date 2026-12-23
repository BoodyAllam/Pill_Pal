import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { buildPoolConfig } from '../src/db/pg-repo.js';
import { getMigrationStatus, runMigrations } from '../src/db/migrator.js';

const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') process.loadEnvFile(envFile);

const cmd = process.argv[2] ?? 'migrate';
const url = process.env.DATABASE_URL?.trim();
if (!url) {
  console.error('DATABASE_URL must be set to run database migrations or check status.');
  process.exit(1);
}

let pool;
try {
  pool = new pg.Pool(buildPoolConfig(url, { sslMode: process.env.DB_SSL }));
  if (cmd === 'status') {
    const st = await getMigrationStatus(pool);
    console.log(`Migrations: ${st.appliedCount} applied, ${st.pendingCount} pending, ${st.mismatchedCount} mismatched`);
    for (const m of st.migrations) {
      console.log(`  [${m.status}] ${m.file}${m.appliedAt ? ` (${m.appliedAt})` : ''}`);
    }
    if (st.mismatchedCount > 0) process.exitCode = 1;
  } else if (cmd === 'migrate') {
    const res = await runMigrations(pool);
    console.log(`Migrations applied now: ${res.applied.length ? res.applied.join(', ') : 'none (up to date)'}`);
  } else {
    console.error(`Unknown command "${cmd}". Use "migrate" or "status".`);
    process.exitCode = 1;
  }
} catch (err) {
  console.error(`Database migration error: ${err.message}`);
  process.exitCode = 1;
} finally {
  await pool?.end().catch(() => {});
}
