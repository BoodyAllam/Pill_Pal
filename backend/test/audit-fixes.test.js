import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newDb } from 'pg-mem';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { L, POLICY_VERSION } from '../src/constants.js';
import { loadMigrations, getMigrationStatus, runMigrations } from '../src/db/migrator.js';
import { createMemoryRepo } from '../src/db/memory-repo.js';
import { createPgRepo } from '../src/db/pg-repo.js';
import { seedReference } from '../src/db/seed.js';
import { demoAdvance } from '../src/services/staff.js';
import { PASSWORD, listingForm, startApp } from './helpers.js';

const execFileAsync = promisify(execFile);
const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STRONG_PROD_JWT = 'x9K7mP2qR8vL4nW6yZ1cB5hF3jD0tA8eU';
const STRONG_PROD_QR = 'q4T9wN2mV7xL5kP1zC8hB6fD3jR0yA7eS';

describe('audit fix 1: production demo bypass hardening', () => {
  it('rejects ENABLE_DEMO=true and DEMO_OTP in production via real environment variables', async () => {
    const prev = { ...process.env };
    try {
      process.env.NODE_ENV = 'production';
      process.env.JWT_SECRET = STRONG_PROD_JWT;
      process.env.CORS_ORIGINS = 'https://portal.pillpal.example';
      process.env.DATABASE_URL = 'postgres://pillpal:pass@localhost:5432/pillpal';

      process.env.ENABLE_DEMO = 'true';
      assert.throws(() => loadConfig(), /ENABLE_DEMO/);

      process.env.ENABLE_DEMO = '1';
      assert.throws(() => loadConfig(), /ENABLE_DEMO/);

      delete process.env.ENABLE_DEMO;
      process.env.DEMO_OTP = '123456';
      assert.throws(() => loadConfig(), /DEMO_OTP/);

      delete process.env.DEMO_OTP;
      const validProd = loadConfig();
      assert.equal(validProd.isProd, true);
      assert.equal(validProd.enableDemo, false);
      assert.equal(validProd.demoOtp, null);
      assert.equal(validProd.seed, false);
    } finally {
      process.env = prev;
    }

    // Real process startup with ENABLE_DEMO=true in production exits non-zero
    await assert.rejects(
      () =>
        execFileAsync(process.execPath, ['src/server.js'], {
          cwd: backendRoot,
          env: {
            ...process.env,
            NODE_ENV: 'production',
            JWT_SECRET: STRONG_PROD_JWT,
            CORS_ORIGINS: 'https://portal.pillpal.example',
            DATABASE_URL: 'postgres://pillpal:pass@localhost:5432/pillpal',
            ENABLE_DEMO: 'true',
          },
        }),
      (err) => {
        assert.equal(err.code, 1);
        assert.match(err.stderr, /ENABLE_DEMO/);
        return true;
      },
    );
  });

  it('never mounts /api/v1/demo/advance in production and blocks direct demoAdvance calls', async () => {
    // Bypassing loadConfig intentionally via createApp config override: app + service must STILL refuse demo mode when isProd is true
    const devBase = await startApp({ isProd: false, enableDemo: true });
    const bypassedCfg = { ...devBase.ctx.config, isProd: true, enableDemo: true };
    const { app, ctx } = createApp(bypassedCfg, { repo: devBase.ctx.repo, clock: devBase.clock, storage: devBase.ctx.storage });
    const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const member = await devBase.makeUser();
      const created = await fetch(`${base}/api/v1/listings`, {
        method: 'POST',
        headers: { authorization: `Bearer ${member.token}` },
        body: await listingForm(devBase),
      });
      assert.equal(created.status, 201);
      const createdData = await created.json();
      assert.equal(createdData.status, L.PENDING_REVIEW);

      const attempt = await fetch(`${base}/api/v1/demo/advance`, {
        method: 'POST',
        headers: { authorization: `Bearer ${member.token}` },
      });
      assert.equal(attempt.status, 404);
      assert.equal((await ctx.repo.getListing(createdData.id)).status, L.PENDING_REVIEW);

      await assert.rejects(() => demoAdvance(ctx, member), (err) => err.status === 403 && err.code === 'ERR_DEMO_DISABLED');
    } finally {
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
      await devBase.close();
    }
  });

  it('keeps development demo workflow operational when NODE_ENV is not production', async () => {
    const t = await startApp({ isProd: false, enableDemo: true });
    try {
      const member = await t.makeUser();
      const created = await t.call('POST', '/api/v1/listings', {
        token: member.token,
        form: await listingForm(t),
      });
      assert.equal(created.status, 201);
      const adv = await t.call('POST', '/api/v1/demo/advance', { token: member.token });
      assert.equal(adv.status, 204);
      assert.equal((await t.ctx.repo.getListing(created.data.id)).status, L.APPROVED);
    } finally {
      await t.close();
    }
  });
});

describe('audit fix 2: immediate access & refresh token invalidation via tokenVersion', () => {
  it('immediately invalidates prior access and refresh tokens on password change and reset', async () => {
    const t = await startApp();
    try {
      const u = await t.makeUser();
      assert.equal((await t.call('GET', '/api/v1/users/me', { token: u.token })).status, 200);

      // Change password -> both old access and refresh tokens fail immediately
      const ch = await t.call('POST', '/api/v1/users/me/change-password', {
        token: u.token,
        json: { currentPassword: PASSWORD, newPassword: 'NewStrongPass9' },
      });
      assert.equal(ch.status, 204);

      const staleProfile = await t.call('GET', '/api/v1/users/me', { token: u.token });
      assert.equal(staleProfile.status, 401);
      assert.equal(staleProfile.data.code, 'ERR_TOKEN_INVALID');

      const staleRefresh = await t.call('POST', '/api/v1/auth/refresh', { json: { refreshToken: u.refreshToken } });
      assert.equal(staleRefresh.status, 401);

      // Fresh login works with incremented tokenVersion
      const relogin = await t.call('POST', '/api/v1/auth/login', {
        json: { identifier: u.mobile, password: 'NewStrongPass9' },
      });
      assert.equal(relogin.status, 200);
      assert.equal((await t.call('GET', '/api/v1/users/me', { token: relogin.data.accessToken })).status, 200);

      // Forgot + reset password -> relogin access & refresh tokens ALSO invalidated immediately
      assert.equal((await t.call('POST', '/api/v1/auth/forgot-password', { json: { mobile: u.mobile } })).status, 202);
      const reset = await t.call('POST', '/api/v1/auth/reset-password', {
        json: { mobile: u.mobile, code: '123456', newPassword: 'ResetStrong8' },
      });
      assert.equal(reset.status, 204);

      assert.equal((await t.call('GET', '/api/v1/users/me', { token: relogin.data.accessToken })).status, 401);
      assert.equal((await t.call('POST', '/api/v1/auth/refresh', { json: { refreshToken: relogin.data.refreshToken } })).status, 401);

      const afterResetLogin = await t.call('POST', '/api/v1/auth/login', {
        json: { identifier: u.mobile, password: 'ResetStrong8' },
      });
      assert.equal(afterResetLogin.status, 200);
      assert.equal((await t.call('GET', '/api/v1/users/me', { token: afterResetLogin.data.accessToken })).status, 200);
    } finally {
      await t.close();
    }
  });

  it('handles concurrent change-password and refresh attempts without leaking stale sessions', async () => {
    const t = await startApp();
    try {
      const u = await t.makeUser();
      const [ch1, ch2, ref] = await Promise.all([
        t.call('POST', '/api/v1/users/me/change-password', {
          token: u.token,
          json: { currentPassword: PASSWORD, newPassword: 'RacePassOne1' },
        }),
        t.call('POST', '/api/v1/users/me/change-password', {
          token: u.token,
          json: { currentPassword: PASSWORD, newPassword: 'RacePassTwo2' },
        }),
        t.call('POST', '/api/v1/auth/refresh', { json: { refreshToken: u.refreshToken } }),
      ]);
      // Regardless of transaction interleaving, at least one password change succeeds (exactly 1 wins; loser sees stale password/tv -> 401)
      const wins = [ch1, ch2].filter((r) => r.status === 204);
      const losses = [ch1, ch2].filter((r) => r.status === 401);
      assert.equal(wins.length, 1);
      assert.equal(losses.length, 1);

      // Original access token and original refresh token are dead
      assert.equal((await t.call('GET', '/api/v1/users/me', { token: u.token })).status, 401);
      assert.equal((await t.call('POST', '/api/v1/auth/refresh', { json: { refreshToken: u.refreshToken } })).status, 401);
      // Even if refresh ran before password change, its newly minted access/refresh pair must ALSO be dead
      if (ref.status === 200) {
        assert.equal((await t.call('GET', '/api/v1/users/me', { token: ref.data.accessToken })).status, 401);
        assert.equal((await t.call('POST', '/api/v1/auth/refresh', { json: { refreshToken: ref.data.refreshToken } })).status, 401);
      }
    } finally {
      await t.close();
    }
  });

  it('upgrades an existing v1.0 database (001+002 -> 003+004) preserving old migration checksums', async () => {
    const tmpMigDir = fs.mkdtempSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '.tmp-mig-'));
    try {
      const allMigs = loadMigrations();
      assert.equal(allMigs.length, 5);
      assert.equal(allMigs[2].file, '003_user_token_version.sql');
      assert.equal(allMigs[3].file, '004_refresh_token_version.sql');
      assert.equal(allMigs[4].file, '005_integrated_features.sql');
      fs.copyFileSync(path.join(backendRoot, 'src/db/migrations/001_initial_schema.sql'), path.join(tmpMigDir, '001_initial_schema.sql'));
      fs.copyFileSync(path.join(backendRoot, 'src/db/migrations/002_ordering_and_indexes.sql'), path.join(tmpMigDir, '002_ordering_and_indexes.sql'));

      const db = newDb();
      const { Pool } = db.adapters.createPg();
      const pool = new Pool();
      await runMigrations(pool, { migrationsDir: tmpMigDir });
      // Insert pre-upgrade user before 003/004 exist
      await pool.query(
        `INSERT INTO governorates (id, name_en, name_ar, lat, lng) VALUES (1, 'Cairo', 'القاهرة', 30.04, 31.23)`,
      );
      await pool.query(
        `INSERT INTO users (id, name, mobile, password_hash, role, governorate_id, policy_version, policy_accepted_at)
         VALUES ('u-old', 'Old User', '01077778888', $1, 'MEMBER', 1, $2, now())`,
        ['dummyhash-placeholder', POLICY_VERSION],
      );

      // Now upgrade existing DB against full src/db/migrations (001+002 untouched + 003+004+005 new)
      const upgrade = await runMigrations(pool);
      assert.deepEqual(upgrade.applied, ['003_user_token_version.sql', '004_refresh_token_version.sql', '005_integrated_features.sql']);
      const st = await getMigrationStatus(pool);
      assert.equal(st.appliedCount, 5);
      assert.equal(st.mismatchedCount, 0);

      const repo = await createPgRepo('postgres://local/test', { pool });
      await seedReference(repo);
      const u = await repo.getUser('u-old');
      assert.equal(u.tokenVersion, 0);
      await pool.end?.();
    } finally {
      fs.rmSync(tmpMigDir, { recursive: true, force: true });
    }
  });
});

describe('audit fix 3 & 4: production secret validation & Node 20.12 compatibility', () => {
  it('rejects .env.example placeholder, development, and low-entropy secrets in production', () => {
    const prev = { ...process.env };
    process.env.NODE_ENV = 'production';
    process.env.CORS_ORIGINS = 'https://portal.pillpal.example';
    process.env.DATABASE_URL = 'postgres://pillpal:pass@localhost:5432/pillpal';
    try {
      for (const bad of [
        'change-me-to-a-long-random-string',
        'dev-only-secret-change-me-please',
        'placeholder-secret-value-1234',
        'aaaaaaaaaaaaaaaaaaaa',
        '12345678901234567890',
      ]) {
        process.env.JWT_SECRET = bad;
        assert.throws(() => loadConfig(), /JWT_SECRET/, `Expected rejection for "${bad}"`);
      }

      process.env.JWT_SECRET = STRONG_PROD_JWT;
      process.env.QR_HMAC_SECRET = 'change-me-to-a-separate-long-random-string';
      assert.throws(() => loadConfig(), /QR_HMAC_SECRET/);

      process.env.QR_HMAC_SECRET = STRONG_PROD_QR;
      const cfg = loadConfig();
      assert.equal(cfg.jwtSecret, STRONG_PROD_JWT);
      assert.equal(cfg.qrSecret, STRONG_PROD_QR);
    } finally {
      process.env = prev;
    }
  });

  it('declares Node >=20.12 compatibility consistently across package.json, Dockerfile, and helmet', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(backendRoot, 'package.json'), 'utf8'));
    assert.equal(pkg.version, '1.0.2');
    assert.equal(pkg.engines.node, '>=20.12');
    const dockerfile = fs.readFileSync(path.join(backendRoot, 'Dockerfile'), 'utf8');
    assert.match(dockerfile, /^FROM node:20-bookworm-slim/m);
    const helmetPkg = JSON.parse(fs.readFileSync(path.join(backendRoot, 'node_modules/helmet/package.json'), 'utf8'));
    assert.match(helmetPkg.version, /^8\./);
    assert.equal(helmetPkg.engines.node, '>=18.0.0');
  });
});

describe('hotfix v1.0.2: deterministic login vs password-change/reset session race & deadlock safety', () => {
  const makeDrivers = () => [
    { name: 'memory-repo', make: async () => createMemoryRepo() },
    {
      name: 'pg-repo (pg-mem)',
      make: async () => {
        const db = newDb();
        const { Pool } = db.adapters.createPg();
        return createPgRepo('postgres://local/test', { pool: new Pool(), runMigrationsOnInit: true });
      },
    },
  ];

  for (const drv of makeDrivers()) {
    it(`prevents paused login before insertRefresh from surviving concurrent password change on ${drv.name}`, async () => {
      const repo = await drv.make();
      const t = await startApp({}, { repo });
      try {
        const u = await t.makeUser();

        // Scenario A: Pause login immediately before insertRefresh (inside login tx), run concurrent change-password
        const origInsertRefresh = t.ctx.repo.insertRefresh.bind(t.ctx.repo);
        let pauseArmed = true;
        let markEntered;
        const enteredInsert = new Promise((r) => { markEntered = r; });
        let releaseInsert;
        const gateInsert = new Promise((r) => { releaseInsert = r; });
        t.ctx.repo.insertRefresh = async (rec) => {
          if (pauseArmed) {
            pauseArmed = false;
            markEntered();
            await gateInsert;
          }
          return origInsertRefresh(rec);
        };

        const loginPromise = t.call('POST', '/api/v1/auth/login', {
          json: { identifier: u.mobile, password: PASSWORD },
        });
        await enteredInsert;

        const changePromise = t.call('POST', '/api/v1/users/me/change-password', {
          token: u.token,
          json: { currentPassword: PASSWORD, newPassword: 'HotfixPass9' },
        });
        // Give changePassword time to queue behind the active login user lock, then release login
        await new Promise((r) => setTimeout(r, 25));
        releaseInsert();

        const [loginRes, chRes] = await Promise.all([loginPromise, changePromise]);
        assert.equal(chRes.status, 204);

        if (loginRes.status === 200) {
          // Even if login committed right before changePassword, BOTH its access and refresh tokens MUST be dead
          assert.equal((await t.call('GET', '/api/v1/users/me', { token: loginRes.data.accessToken })).status, 401);
          const refAttempt = await t.call('POST', '/api/v1/auth/refresh', {
            json: { refreshToken: loginRes.data.refreshToken },
          });
          assert.equal(refAttempt.status, 401);
          assert.equal(refAttempt.data.code, 'ERR_REFRESH_INVALID');
        } else {
          assert.equal(loginRes.status, 401);
        }

        // Scenario B: Pause login after bcrypt pre-check (before tx entry), complete password reset, then resume login -> 401
        assert.equal((await t.call('POST', '/api/v1/auth/forgot-password', { json: { mobile: u.mobile } })).status, 202);
        const origTx = t.ctx.repo.tx.bind(t.ctx.repo);
        let pauseTxArmed = true;
        let markTxEntered;
        const enteredLoginTx = new Promise((r) => { markTxEntered = r; });
        let releaseLoginTx;
        const gateLoginTx = new Promise((r) => { releaseLoginTx = r; });
        t.ctx.repo.tx = async (fn) => {
          if (pauseTxArmed) {
            pauseTxArmed = false;
            markTxEntered();
            await gateLoginTx;
          }
          return origTx(fn);
        };

        const staleLoginPromise = t.call('POST', '/api/v1/auth/login', {
          json: { identifier: u.mobile, password: 'HotfixPass9' },
        });
        await enteredLoginTx;

        const resetRes = await t.call('POST', '/api/v1/auth/reset-password', {
          json: { mobile: u.mobile, code: '123456', newPassword: 'ResetAfterPause7' },
        });
        assert.equal(resetRes.status, 204);
        releaseLoginTx();

        const staleLoginRes = await staleLoginPromise;
        assert.equal(staleLoginRes.status, 401);
        assert.equal(staleLoginRes.data.code, 'ERR_INVALID_CREDENTIALS');
      } finally {
        await t.close();
      }
    });
  }
});
