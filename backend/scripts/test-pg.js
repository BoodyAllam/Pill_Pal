import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { assertSafeTestDatabaseUrl } from '../src/db/test-safety.js';
import { discoverTestFiles } from './run-tests.js';

const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') process.loadEnvFile(envFile);

const testUrl = process.env.TEST_DATABASE_URL?.trim();
if (!testUrl) {
  console.error(
    'TEST_DATABASE_URL is not set. Set TEST_DATABASE_URL to a dedicated test database (for example postgres://pillpal:pillpal@localhost:5432/pillpal_test).',
  );
  process.exit(1);
}

try {
  const info = assertSafeTestDatabaseUrl(testUrl, process.env.DATABASE_URL);
  console.log(`Running PostgreSQL integration suite against test database "${info.dbName}" on ${info.host}...`);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const res = spawnSync(
  process.execPath,
  ['--test', '--test-concurrency=1', ...discoverTestFiles()],
  { stdio: 'inherit', env: process.env },
);
process.exit(res.status ?? 1);
