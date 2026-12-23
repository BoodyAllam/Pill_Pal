import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createPgRepo } from './db/pg-repo.js';
import { seedDemo, seedReference } from './db/seed.js';
import { runExpiryJob } from './services/staff.js';

// Load backend/.env if present (real environment variables always win). Needs Node >= 20.12.
const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') process.loadEnvFile(envFile);

const config = loadConfig();

let repo;
if (config.databaseUrl) {
  try {
    repo = await createPgRepo(config.databaseUrl, {
      poolMax: config.dbPoolMax,
      sslMode: config.dbSsl,
      statementTimeoutMs: config.dbStatementTimeoutMs,
      idleInTxTimeoutMs: config.dbIdleInTxTimeoutMs,
    });
  } catch (err) {
    console.error(`Database startup failed: ${err.message}`);
    process.exit(1);
  }
}

const { app, ctx } = createApp(config, { repo });

if (!config.databaseUrl) {
  await seedReference(ctx.repo);
  if (config.seed) await seedDemo(ctx);
} else if (config.seed && (await ctx.repo.listGovernorates()).length === 0) {
  // Fresh DEVELOPMENT database only. Production (SEED_DEMO off) loads reference data via migrations/seed SQL.
  await seedReference(ctx.repo);
  await seedDemo(ctx);
}

const server = app.listen(config.port, () => {
  console.log(`PillPal API listening on :${config.port} (${config.env}, repo=${ctx.repo.kind}, demo=${config.enableDemo})`);
  if (config.seed) console.log('Demo login: 01000000000 / Password1  (OTP 123456)');
});

const timer = setInterval(() => {
  runExpiryJob(ctx).catch((e) => console.error('[expiry-job]', e));
}, config.expiryJobIntervalMs);
timer.unref();

let shuttingDown = false;
async function shutdown(sig) {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(timer);
  server.close(async () => {
    try {
      await ctx.repo.close?.();
      process.exit(0);
    } catch (err) {
      console.error(`[shutdown:${sig}]`, err.message);
      process.exit(1);
    }
  });
}

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    shutdown(sig);
  });
}
