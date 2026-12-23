import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function discoverTestFiles() {
  const testDir = fileURLToPath(new URL('../test', import.meta.url));
  return fs
    .readdirSync(testDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.test.js'))
    .map((entry) => `test/${entry.name}`)
    .sort();
}

const isEntrypoint = process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1]);
if (isEntrypoint) {
  const extraFlags = process.argv.slice(2);
  const args = ['--test', '--test-concurrency=1', ...extraFlags, ...discoverTestFiles()];
  const res = spawnSync(process.execPath, args, { stdio: 'inherit', env: process.env });
  if (res.error) {
    console.error(res.error.message);
    process.exit(1);
  }
  process.exit(res.status ?? 1);
}
