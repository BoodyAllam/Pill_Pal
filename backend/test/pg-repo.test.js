import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { newDb } from 'pg-mem';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { L, POLICY_VERSION, R } from '../src/constants.js';
import { createMemoryRepo } from '../src/db/memory-repo.js';
import { getMigrationStatus, runMigrations } from '../src/db/migrator.js';
import { buildPoolConfig, createPgRepo } from '../src/db/pg-repo.js';
import { seedReference } from '../src/db/seed.js';
import { assertSafeTestDatabaseUrl } from '../src/db/test-safety.js';
import { runExpiryJob } from '../src/services/staff.js';
import { newId, sha256 } from '../src/util.js';
import { PASSWORD, dateIn, jpeg, listingForm, publish, requestForm, startApp } from './helpers.js';

function createInProcessPgPool() {
  const db = newDb();
  const { Pool } = db.adapters.createPg();
  return new Pool();
}

describe('pg-repo: safety guards, pool config, and readiness endpoints', () => {
  it('enforces TEST_DATABASE_URL safety rules and rejects production-like targets', () => {
    assert.throws(() => assertSafeTestDatabaseUrl(''), /non-empty/);
    assert.throws(
      () => assertSafeTestDatabaseUrl('postgres://u:p@localhost:5432/pillpal_test', 'postgres://u:p@localhost:5432/pillpal_test'),
      /must not match DATABASE_URL/,
    );
    assert.throws(() => assertSafeTestDatabaseUrl('mysql://u:p@localhost:3306/pillpal_test'), /postgres/);
    for (const bad of ['pillpal', 'prod', 'production', 'live', 'staging', 'main']) {
      assert.throws(() => assertSafeTestDatabaseUrl(`postgres://u:p@localhost:5432/${bad}`), /Refusing/);
    }
    const ok = assertSafeTestDatabaseUrl('postgres://u:p@localhost:5432/pillpal_test');
    assert.equal(ok.dbName, 'pillpal_test');
  });

  it('builds pool config with SSL modes, timeouts, and scheme validation', () => {
    assert.throws(() => buildPoolConfig('not-a-url'), /valid PostgreSQL/);
    assert.throws(() => buildPoolConfig('http://localhost:5432/db'), /scheme/);

    const reqSsl = buildPoolConfig('postgres://u:p@db.example:5432/pillpal?sslmode=require', { poolMax: 15 });
    assert.deepEqual(reqSsl.ssl, { rejectUnauthorized: true });
    assert.equal(reqSsl.max, 15);
    assert.equal(reqSsl.statement_timeout, 15_000);

    const noVerify = buildPoolConfig('postgresql://u:p@db.example:5432/pillpal', { sslMode: 'no-verify' });
    assert.deepEqual(noVerify.ssl, { rejectUnauthorized: false });
  });

  it('reports /live, /ready, and /health accurately when database ping succeeds or fails', async () => {
    const failingRepo = {
      ...createMemoryRepo(),
      kind: 'postgres',
      async ping() { throw new Error('connect ECONNREFUSED postgres://secret@host:5432/db'); },
    };
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pillpal-health-'));
    const cfg = loadConfig({ uploadDir: path.join(tmp, 'pub'), privateDir: path.join(tmp, 'priv'), logRequests: false, seed: false });
    const { app } = createApp(cfg, { repo: failingRepo });
    const srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    const base = `http://127.0.0.1:${srv.address().port}`;
    try {
      const live = await fetch(`${base}/live`);
      assert.equal(live.status, 200);
      assert.equal((await live.json()).status, 'alive');

      const ready = await fetch(`${base}/ready`);
      assert.equal(ready.status, 503);
      const readyBody = await ready.json();
      assert.equal(readyBody.code, 'ERR_DB_UNAVAILABLE');
      assert.doesNotMatch(JSON.stringify(readyBody), /secret|ECONNREFUSED/);

      const health = await fetch(`${base}/health`);
      assert.equal(health.status, 503);
      assert.equal((await health.json()).code, 'ERR_DB_UNAVAILABLE');
    } finally {
      await new Promise((r) => { srv.close(r); srv.closeAllConnections?.(); });
    }
  });
});

describe('pg-repo: versioned migrations', () => {
  it('applies migrations idempotently, tracks status, detects checksum tampering, and rolls back failed SQL', async () => {
    const pool = createInProcessPgPool();
    const before = await getMigrationStatus(pool);
    assert.equal(before.appliedCount, 0);
    assert.ok(before.pendingCount >= 2);

    const first = await runMigrations(pool);
    assert.deepEqual(first.applied, [
      '001_initial_schema.sql',
      '002_ordering_and_indexes.sql',
      '003_user_token_version.sql',
      '004_refresh_token_version.sql',
      '005_integrated_features.sql',
    ]);

    const second = await runMigrations(pool);
    assert.deepEqual(second.applied, []);

    const afterStatus = await getMigrationStatus(pool);
    assert.equal(afterStatus.pendingCount, 0);
    assert.equal(afterStatus.mismatchedCount, 0);
    assert.ok(afterStatus.migrations.every((m) => m.status === 'APPLIED' && typeof m.appliedAt === 'string'));

    // Checksum mismatch detection
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pillpal-mig-'));
    fs.writeFileSync(path.join(tmpDir, '001_initial_schema.sql'), '-- modified SQL');
    await assert.rejects(() => runMigrations(pool, { migrationsDir: tmpDir }), /checksum mismatch/);

    // Failed migration rolls back without inserting into schema_migrations
    const badDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pillpal-mig-bad-'));
    fs.writeFileSync(path.join(badDir, '099_bad_migration.sql'), 'CREATE TABLE ok_tbl (id int); THIS IS INVALID SQL;');
    await assert.rejects(() => runMigrations(pool, { migrationsDir: badDir }));
    const stAfterFail = await getMigrationStatus(pool);
    assert.equal(stAfterFail.appliedCount, 5);
  });
});

describe('repository contract parity: memory-repo vs pg-repo', () => {
  const drivers = [
    { name: 'memory-repo', make: async () => createMemoryRepo() },
    { name: 'pg-repo (pg-mem)', make: async () => createPgRepo('postgres://local/test', { pool: createInProcessPgPool(), runMigrationsOnInit: true }) },
  ];

  for (const driver of drivers) {
    it(`satisfies full repository contract on ${driver.name}`, async () => {
      const repo = await driver.make();
      try {
        assert.equal(await repo.ping(), true);
        assert.equal(typeof repo.updateAudit, 'undefined');
        assert.equal(typeof repo.deleteAudit, 'undefined');

        await seedReference(repo);
        const govs = await repo.listGovernorates();
        assert.equal(govs.length, 19);
        assert.equal(typeof govs[0].id, 'number');
        assert.equal(await repo.getGovernorate('nope'), null);

        // Restricted terms & params
        await repo.addRestrictedTerm('customterm');
        assert.ok((await repo.listRestrictedTerms()).includes('customterm'));
        assert.equal(await repo.removeRestrictedTerm('customterm'), true);
        assert.equal(await repo.removeRestrictedTerm('customterm'), false);
        const params = await repo.setParams({ maxActiveRequests: 5 });
        assert.equal(params.maxActiveRequests, 5);

        // Users, OTP, Refresh tokens
        const now = '2026-12-17T10:00:00.000Z';
        const u = await repo.insertUser({
          id: newId(), name: 'Contract User', mobile: '01055556666', email: null,
          passwordHash: 'hash', role: 'MEMBER', governorateId: 1, area: 'Maadi', language: 'en',
          verificationLevel: 0, status: 'ACTIVE', blockReason: null, partnerId: null,
          policyVersion: POLICY_VERSION, policyAcceptedAt: now, createdAt: now,
        });
        assert.equal(typeof u.createdAt, 'string');
        assert.equal(typeof u.policyAcceptedAt, 'string');
        assert.equal((await repo.findUserByMobile('01055556666')).id, u.id);
        await repo.updateUser(u.id, { email: 'contract@example.com' });
        assert.equal((await repo.findUserByEmail('contract@example.com')).id, u.id);
        assert.equal((await repo.listUsers({ role: 'MEMBER' })).length, 1);

        await repo.putOtp({
          key: 'REGISTER:01055556666', purpose: 'REGISTER', mobile: '01055556666',
          codeHash: sha256('123456'), attempts: 0, expiresAt: now, lastSentAt: now, payload: { name: 'Contract User' },
        });
        await repo.putOtp({
          key: 'REGISTER:01055556666', purpose: 'REGISTER', mobile: '01055556666',
          codeHash: sha256('654321'), attempts: 1, expiresAt: now, lastSentAt: now, payload: { name: 'Contract User' },
        });
        assert.equal((await repo.getOtp('REGISTER:01055556666')).attempts, 1);
        await repo.deleteOtp('REGISTER:01055556666');
        assert.equal(await repo.getOtp('REGISTER:01055556666'), null);

        const rtId = newId();
        await repo.insertRefresh({ id: rtId, userId: u.id, tokenHash: sha256('tok1'), expiresAt: now, revokedAt: null });
        assert.equal((await repo.getRefreshByHash(sha256('tok1'))).id, rtId);
        await repo.revokeAllRefresh(u.id, now);
        assert.equal((await repo.getRefreshByHash(sha256('tok1'))).revokedAt, now);

        // Listings & deterministic image ordering
        const l = await repo.insertListing({
          id: newId(), donorId: u.id, catalogId: 'c1', nameEn: 'Panadol', nameAr: 'بنادول',
          activeIngredient: 'Paracetamol', strength: '500 mg', dosageForm: 'tablet', quantity: 10,
          expiryDate: '2027-12-31', batchNo: 'B1', storageCondition: 'room_temp', packStatus: 'sealed_original',
          governorateId: 1, area: 'Maadi', lat: 29.96, lng: 31.26, partnerId: 'p1', rxRequired: false,
          status: L.APPROVED, reviewerId: null, reviewNote: null, reviewedAt: now, submittedAt: now,
          declaredAt: now, createdAt: now, updatedAt: now,
        });
        assert.equal(typeof l.expiryDate, 'string');
        assert.equal(l.expiryDate, '2027-12-31');
        assert.equal((await repo.findListings({ status: L.APPROVED, ids: [l.id] })).length, 1);

        const img1 = await repo.insertImage({ id: newId(), listingId: l.id, type: 'FRONT', storageUri: '1.jpg', checksum: 'c1', createdAt: now });
        const img2 = await repo.insertImage({ id: newId(), listingId: l.id, type: 'EXPIRY', storageUri: '2.jpg', checksum: 'c2', createdAt: now });
        assert.deepEqual((await repo.listImages(l.id)).map((x) => x.id), [img1.id, img2.id]);
        assert.equal(await repo.deleteImage(img2.id), true);
        assert.equal((await repo.listImages(l.id)).length, 1);

        // Requests & Handovers
        const r = await repo.insertRequest({
          id: newId(), listingId: l.id, seekerId: u.id, quantity: 2, partnerId: 'p1', prescriptionUri: null,
          status: R.AWAITING_DROPOFF, respondBy: now, cancelReason: null, cancelledBy: null, createdAt: now, updatedAt: now,
        });
        await repo.insertHandover({
          requestId: r.id, dropoffCode: 'DRP234', collectionCode: 'COL234', codesExpireAt: now,
          dropoffUsedAt: null, collectionUsedAt: null, inspectionResult: null, inspectionChecklist: { ok: true },
          inspectionNote: null, receivedStaffId: null, receivedAt: null, releasedStaffId: null, releasedAt: null,
          needsDisposition: false, disposition: null,
        });
        assert.equal((await repo.findHandoverByCode('DRP234')).kind, 'DROP');
        assert.equal((await repo.findHandoverByCode('COL234')).kind, 'COLLECT');
        assert.equal(await repo.findHandoverByCode('NOPE99'), null);

        // Notifications deterministic newest-first ordering on identical timestamps
        const n1 = await repo.insertNotification({
          id: newId(), userId: u.id, template: 'welcome', params: { seq: 1 }, mandatory: false,
          channels: ['in_app'], readAt: null, createdAt: now,
        });
        const n2 = await repo.insertNotification({
          id: newId(), userId: u.id, template: 'safety_reminder', params: { seq: 2 }, mandatory: true,
          channels: ['in_app', 'push'], readAt: null, createdAt: now,
        });
        const listN = await repo.listNotifications(u.id);
        assert.deepEqual(listN.map((x) => x.id), [n2.id, n1.id]);
        await repo.markAllNotificationsRead(u.id, now);
        assert.equal((await repo.listNotifications(u.id, { unreadOnly: true })).length, 0);

        await repo.setPrefs(u.id, { push: true, sms: false, email: true });
        assert.deepEqual(await repo.getPrefs(u.id), { userId: u.id, push: true, sms: false, email: true });

        // Reports, Devices, Audit deterministic ordering
        await repo.insertReport({
          id: newId(), reporterId: u.id, targetType: 'LISTING', targetId: l.id,
          category: 'other', description: 'Check item', status: 'OPEN', createdAt: now,
        });
        assert.equal((await repo.listReports()).length, 1);
        await repo.upsertDevice({ userId: u.id, token: 'fcm-1', platform: 'android', updatedAt: now });
        await repo.upsertDevice({ userId: u.id, token: 'fcm-1', platform: 'ios', updatedAt: now });
        assert.equal((await repo.listDevices(u.id))[0].platform, 'ios');
        assert.equal(await repo.removeDevice(u.id, 'fcm-1'), true);

        const a1 = newId();
        const a2 = newId();
        await repo.insertAudit({ id: a1, actorId: u.id, role: 'MEMBER', action: 'TEST_A', objectType: 'USER', objectId: u.id, ip: '127.0.0.1', details: { n: 1 }, createdAt: now });
        await repo.insertAudit({ id: a2, actorId: u.id, role: 'MEMBER', action: 'TEST_B', objectType: 'USER', objectId: u.id, ip: '127.0.0.1', details: { n: 2 }, createdAt: now });
        const audits = await repo.listAudit({ objectId: u.id });
        assert.deepEqual(audits.map((x) => x.id), [a2, a1]);
      } finally {
        await repo.close();
      }
    });
  }
});

describe('pg-repo: atomic transactions, rollback, and restart persistence', () => {
  it('executes BEGIN, nested AsyncLocalStorage join, COMMIT, ROLLBACK, and reliable client release', async () => {
    const events = [];
    const mockClient = {
      async query(sql) {
        events.push(`client:${sql.split(' ')[0]}`);
        if (sql.includes('FOR UPDATE')) return { rows: [{ id: 'l1', quantity: 10, expiry_date: '2027-01-01' }] };
        return { rows: [] };
      },
      release() { events.push('release'); },
    };
    const mockPool = {
      async query(sql) { events.push(`pool:${sql.split(' ')[0]}`); return { rows: [] }; },
      async connect() { events.push('connect'); return mockClient; },
      async end() {},
    };
    const repo = await createPgRepo('postgres://local/test', { pool: mockPool });

    // Commit path with nested tx() reusing the exact same checked-out client
    await repo.tx(async (r1) => {
      await r1.getListing('l1');
      await r1.tx(async (r2) => {
        await r2.getUser('u1');
      });
    });
    assert.deepEqual(events, ['pool:SELECT', 'connect', 'client:BEGIN', 'client:SELECT', 'client:SELECT', 'client:COMMIT', 'release']);

    // Rollback path on inner throw still releases client reliably
    events.length = 0;
    await assert.rejects(
      () => repo.tx(async (r1) => {
        await r1.tx(async () => { throw new Error('force-rollback'); });
      }),
      /force-rollback/,
    );
    assert.deepEqual(events, ['connect', 'client:BEGIN', 'client:ROLLBACK', 'release']);
  });

  it('persists full workflow state across application restarts on PostgreSQL schema', async () => {
    const sharedPool = createInProcessPgPool();
    const repo1 = await createPgRepo('postgres://local/test', { pool: sharedPool, runMigrationsOnInit: true });
    await seedReference(repo1);

    // Boot App 1 -> create full domain workflow -> close App 1 -> boot App 2 on same DB -> verify persistence
    let req, acc, partner;
    const t1 = await startApp({}, { repo: repo1 });
    let donor;
    try {
      donor = await t1.makeUser();
      const seeker = await t1.makeUser();
      const reviewer = await t1.makeUser({ role: 'REVIEWER' });
      partner = await t1.makeUser({ role: 'PARTNER_STAFF', partnerId: 'p1' });

      const l = await publish(t1, donor, reviewer, { quantity: 6, expiryDate: dateIn(t1.clock, 200) });
      req = await t1.call('POST', '/api/v1/requests', {
        token: seeker.token,
        form: requestForm({ listingId: l.id, quantity: 3, partnerId: 'p1' }),
      });
      assert.equal(req.status, 201);
      acc = await t1.call('PATCH', `/api/v1/requests/${req.data.id}`, { token: donor.token, json: { action: 'ACCEPT' } });
      assert.equal(acc.status, 200);
    } finally {
      await t1.close();
    }

    // App 2 starts against the same PostgreSQL store (migrations already applied)
    const repo2 = await createPgRepo('postgres://local/test', { pool: sharedPool, runMigrationsOnInit: true });
    const t2 = await startApp({}, { repo: repo2 });
    try {
      const relogin = await t2.call('POST', '/api/v1/auth/login', { json: { identifier: donor.mobile, password: PASSWORD } });
      assert.equal(relogin.status, 200);
      assert.equal(relogin.data.user.id, donor.id);

      const persistedReq = await t2.call('GET', `/api/v1/requests/${req.data.id}`, { token: relogin.data.accessToken });
      assert.equal(persistedReq.status, 200);
      assert.equal(persistedReq.data.status, 'AWAITING_DROPOFF');
      assert.equal(persistedReq.data.code, acc.data.code);

      const partnerLogin = await t2.call('POST', '/api/v1/auth/login', { json: { identifier: partner.mobile, password: PASSWORD } });
      const worklist = await t2.call('GET', '/api/v1/handovers/worklist', { token: partnerLogin.data.accessToken });
      assert.ok(worklist.data.some((w) => w.requestId === req.data.id));
    } finally {
      await t2.close();
      await sharedPool.end?.();
    }
  });
});

if (process.env.TEST_DATABASE_URL) {
  const realPgUrl = process.env.TEST_DATABASE_URL.trim();
  const inspection = { packagingIntact: true, expiryVerified: true, sealIntact: true, matchesListing: true };

  describe('pg-repo: real PostgreSQL persistence, concurrency, rollback, and integrity', () => {
    it('persists users, listings, images, requests, handovers, notifications (seq), and audit logs across backend reconnects', async () => {
      const schemaName = `persist_${crypto.randomBytes(6).toString('hex')}`;
      const boot = new pg.Client(buildPoolConfig(realPgUrl));
      await boot.connect();
      await boot.query(`CREATE SCHEMA ${schemaName}`);
      await boot.end();

      const pool1 = new pg.Pool(buildPoolConfig(realPgUrl, { schemaName }));
      const repo1 = await createPgRepo(realPgUrl, { pool: pool1, runMigrationsOnInit: true });
      let donor, seeker, reviewer, partner, admin, listing, acc;
      const t1 = await startApp({}, { repo: repo1 });
      try {
        donor = await t1.makeUser();
        seeker = await t1.makeUser();
        reviewer = await t1.makeUser({ role: 'REVIEWER' });
        partner = await t1.makeUser({ role: 'PARTNER_STAFF', partnerId: 'p1' });
        admin = await t1.makeUser({ role: 'ADMIN' });

        listing = await publish(t1, donor, reviewer, { quantity: 4, expiryDate: dateIn(t1.clock, 200) });
        const req = await t1.call('POST', '/api/v1/requests', {
          token: seeker.token,
          form: requestForm({ listingId: listing.id, quantity: 2, partnerId: 'p1' }),
        });
        assert.equal(req.status, 201);
        acc = await t1.call('PATCH', `/api/v1/requests/${req.data.id}`, { token: donor.token, json: { action: 'ACCEPT' } });
        assert.equal(acc.status, 200);
      } finally {
        await t1.close();
        await pool1.end();
      }

      // Fresh Pool + Repo + App reconnecting to the same real PostgreSQL schema
      const pool2 = new pg.Pool(buildPoolConfig(realPgUrl, { schemaName }));
      const repo2 = await createPgRepo(realPgUrl, { pool: pool2, runMigrationsOnInit: true });
      const t2 = await startApp({}, { repo: repo2 });
      try {
        const donorLogin = await t2.call('POST', '/api/v1/auth/login', { json: { identifier: donor.mobile, password: PASSWORD } });
        assert.equal(donorLogin.status, 200);
        const adminLogin = await t2.call('POST', '/api/v1/auth/login', { json: { identifier: admin.mobile, password: PASSWORD } });
        assert.equal(adminLogin.status, 200);

        const persistedListing = await t2.call('GET', `/api/v1/listings/${listing.id}`, { token: donorLogin.data.accessToken });
        assert.equal(persistedListing.status, 200);
        assert.equal(persistedListing.data.images.length, 2);

        const persistedReq = await t2.call('GET', `/api/v1/requests/${acc.data.id}`, { token: donorLogin.data.accessToken });
        assert.equal(persistedReq.status, 200);
        assert.equal(persistedReq.data.status, 'AWAITING_DROPOFF');
        assert.equal(persistedReq.data.code, acc.data.code);

        const notes = await t2.call('GET', '/api/v1/notifications', { token: donorLogin.data.accessToken });
        assert.equal(notes.status, 200);
        assert.ok(notes.data.length >= 2);

        const audits = await t2.call('GET', '/api/v1/admin/audit?limit=50', { token: adminLogin.data.accessToken });
        assert.equal(audits.status, 200);
        assert.ok(audits.data.some((a) => a.action === 'REQUEST_ACCEPTED' && a.objectId === acc.data.id));
        assert.ok(audits.data.some((a) => a.action === 'LISTING_REVIEW_APPROVE' && a.objectId === listing.id));
      } finally {
        await t2.close();
        await pool2.query(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`).catch(() => {});
        await pool2.end();
      }
    });

    it('prevents concurrent over-allocation, partial over-reservation, accept/cancel races, and double QR redemption', async () => {
      const t = await startApp();
      try {
        const donor = await t.makeUser();
        const reviewer = await t.makeUser({ role: 'REVIEWER' });
        const partner = await t.makeUser({ role: 'PARTNER_STAFF', partnerId: 'p1' });
        const seekers = await Promise.all([t.makeUser(), t.makeUser(), t.makeUser()]);
        const l = await publish(t, donor, reviewer, { quantity: 5, expiryDate: dateIn(t.clock, 200) });

        // Partial competing quantities: 3, 3, 2 against total 5 -> total accepted must never exceed 5
        const partialIds = [];
        for (const [idx, qty] of [3, 3, 2].entries()) {
          const r = await t.call('POST', '/api/v1/requests', {
            token: seekers[idx].token,
            form: requestForm({ listingId: l.id, quantity: qty, partnerId: 'p1' }),
          });
          assert.equal(r.status, 201);
          partialIds.push(r.data.id);
        }
        const accepts = await Promise.all(
          partialIds.map((id) => t.call('PATCH', `/api/v1/requests/${id}`, { token: donor.token, json: { action: 'ACCEPT' } })),
        );
        const won = accepts.filter((r) => r.status === 200);
        const rejected = accepts.filter((r) => r.status === 409);
        assert.ok(won.length >= 1 && rejected.length >= 1);
        assert.equal(won.length + rejected.length, 3);
        const acceptedQty = won.reduce((s, r) => s + r.data.quantity, 0);
        assert.ok(acceptedQty <= 5 && acceptedQty >= 3, `unexpected acceptedQty=${acceptedQty}`);

        // Pick first accepted request: concurrent receive ACCEPTED vs REJECTED -> only 1 wins
        const target = won[0].data;
        const scans = await Promise.all([
          t.call('POST', '/api/v1/handovers/receive', { token: partner.token, json: { qr: target.qr, result: 'ACCEPTED', checklist: inspection } }),
          t.call('POST', '/api/v1/handovers/receive', { token: partner.token, json: { qr: target.qr, result: 'REJECTED', note: 'Damaged' } }),
        ]);
        assert.equal(scans.filter((s) => s.status === 200).length, 1);
        assert.equal(scans.filter((s) => s.status === 409).length, 1);

        // Create a fresh approved listing to deterministically verify double collection QR release + accept/cancel race
        const l2 = await publish(t, donor, reviewer, { quantity: 4, expiryDate: dateIn(t.clock, 200) });
        const raceSeeker = await t.makeUser();
        const raceReq = await t.call('POST', '/api/v1/requests', {
          token: raceSeeker.token,
          form: requestForm({ listingId: l2.id, quantity: 2, partnerId: 'p1' }),
        });
        assert.equal(raceReq.status, 201);
        const [accRes, canRes] = await Promise.all([
          t.call('PATCH', `/api/v1/requests/${raceReq.data.id}`, { token: donor.token, json: { action: 'ACCEPT' } }),
          t.call('PATCH', `/api/v1/requests/${raceReq.data.id}`, { token: raceSeeker.token, json: { action: 'CANCEL', reason: 'reason_changed_mind' } }),
        ]);
        assert.ok(
          (accRes.status === 200 && canRes.status === 200 && canRes.data.status === 'CANCELLED') ||
            (canRes.status === 200 && accRes.status === 409),
        );
        const finalRaceReq = await t.call('GET', `/api/v1/requests/${raceReq.data.id}`, { token: donor.token });
        assert.equal(finalRaceReq.data.status, 'CANCELLED');
        assert.equal(finalRaceReq.data.code, null);

        // Double collection QR release test on a clean completed dropoff
        const collectSeeker = await t.makeUser();
        const cReq = await t.call('POST', '/api/v1/requests', {
          token: collectSeeker.token,
          form: requestForm({ listingId: l2.id, quantity: 2, partnerId: 'p1' }),
        });
        const cAcc = await t.call('PATCH', `/api/v1/requests/${cReq.data.id}`, { token: donor.token, json: { action: 'ACCEPT' } });
        assert.equal(cAcc.status, 200);
        const cRecv = await t.call('POST', '/api/v1/handovers/receive', {
          token: partner.token,
          json: { qr: cAcc.data.qr, result: 'ACCEPTED', checklist: inspection },
        });
        assert.equal(cRecv.status, 200);
        const asSeekerReady = await t.call('GET', `/api/v1/requests/${cReq.data.id}`, { token: collectSeeker.token });
        assert.equal(asSeekerReady.data.codeKind, 'COLLECT');

        const releases = await Promise.all([
          t.call('POST', '/api/v1/handovers/release', { token: partner.token, json: { qr: asSeekerReady.data.qr } }),
          t.call('POST', '/api/v1/handovers/release', { token: partner.token, json: { qr: asSeekerReady.data.qr } }),
        ]);
        assert.equal(releases.filter((r) => r.status === 200).length, 1);
        assert.equal(releases.filter((r) => r.status === 409).length, 1);
      } finally {
        await t.close();
      }
    });

    it('enforces single-use OTP verification, atomic refresh rotation, password change, SQL rollback, and expiry sweep', async () => {
      const t = await startApp();
      try {
        const reg = {
          name: 'Concurrent PG User',
          mobile: '01099887766',
          password: PASSWORD,
          governorateId: 1,
          acceptedPolicyVersion: POLICY_VERSION,
        };
        assert.equal((await t.call('POST', '/api/v1/auth/register', { json: reg })).status, 202);

        // Concurrent OTP verify -> only 1 succeeds
        const otpAttempts = await Promise.all([
          t.call('POST', '/api/v1/auth/verify-otp', { json: { mobile: reg.mobile, code: '123456' } }),
          t.call('POST', '/api/v1/auth/verify-otp', { json: { mobile: reg.mobile, code: '123456' } }),
        ]);
        const otpWins = otpAttempts.filter((r) => r.status === 201);
        assert.equal(otpWins.length, 1);
        assert.equal(otpAttempts.filter((r) => r.status === 400).length, 1);

        // Concurrent refresh rotation -> only 1 succeeds under PG FOR UPDATE
        const { accessToken, refreshToken, user } = otpWins[0].data;
        const refreshes = await Promise.all([
          t.call('POST', '/api/v1/auth/refresh', { json: { refreshToken } }),
          t.call('POST', '/api/v1/auth/refresh', { json: { refreshToken } }),
        ]);
        const refWins = refreshes.filter((r) => r.status === 200);
        assert.equal(refWins.length, 1);
        assert.equal(refreshes.filter((r) => r.status === 401).length, 1);

        // Password change revokes refresh tokens and immediately invalidates old access tokens via token_version
        const ch = await t.call('POST', '/api/v1/users/me/change-password', {
          token: refWins[0].data.accessToken,
          json: { currentPassword: PASSWORD, newPassword: 'NewPassword2' },
        });
        assert.equal(ch.status, 204);
        assert.equal((await t.call('GET', '/api/v1/users/me', { token: refWins[0].data.accessToken })).status, 401);
        assert.equal((await t.call('POST', '/api/v1/auth/refresh', { json: { refreshToken: refWins[0].data.refreshToken } })).status, 401);
        assert.equal((await t.call('POST', '/api/v1/auth/login', { json: { identifier: reg.mobile, password: 'NewPassword2' } })).status, 200);

        // SQL transaction rollback leaves zero partial audit records and releases pool connection
        await assert.rejects(
          () =>
            t.ctx.repo.tx(async (repo) => {
              await repo.insertAudit({
                id: newId(),
                actorId: user.id,
                actorRole: user.role,
                action: 'SHOULD_ROLLBACK',
                objectType: 'USER',
                objectId: user.id,
                meta: null,
                ip: '127.0.0.1',
                createdAt: t.clock.iso(),
              });
              throw new Error('simulated-pg-abort');
            }),
          /simulated-pg-abort/,
        );
        const rolledBack = await t.ctx.repo.listAudit({ action: 'SHOULD_ROLLBACK' });
        assert.equal(rolledBack.length, 0);

        // Expiry job unpublishes stale approved listings on real PostgreSQL
        const donor = await t.makeUser();
        const reviewer = await t.makeUser({ role: 'REVIEWER' });
        const soon = await publish(t, donor, reviewer, { quantity: 2, expiryDate: dateIn(t.clock, 95) });
        t.advanceDays(10); // drops remaining validity below 90 days
        const sweep = await runExpiryJob(t.ctx);
        assert.ok(sweep.listingsUnpublished >= 1);
        const expiredListing = await t.ctx.repo.getListing(soon.id);
        assert.equal(expiredListing.status, L.UNPUBLISHED);
        assert.ok(accessToken);
      } finally {
        await t.close();
      }
    });

    it('upgrades an existing 004 schema to 005 on real PostgreSQL without checksum mismatch or data loss', async () => {
      const schemaName = `upg_${crypto.randomBytes(6).toString('hex')}`;
      const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
      const tmpMigDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pillpal-pg-upg-'));
      fs.copyFileSync(path.join(backendRoot, 'src/db/migrations/001_initial_schema.sql'), path.join(tmpMigDir, '001_initial_schema.sql'));
      fs.copyFileSync(path.join(backendRoot, 'src/db/migrations/002_ordering_and_indexes.sql'), path.join(tmpMigDir, '002_ordering_and_indexes.sql'));
      fs.copyFileSync(path.join(backendRoot, 'src/db/migrations/003_user_token_version.sql'), path.join(tmpMigDir, '003_user_token_version.sql'));
      fs.copyFileSync(path.join(backendRoot, 'src/db/migrations/004_refresh_token_version.sql'), path.join(tmpMigDir, '004_refresh_token_version.sql'));

      const boot = new pg.Client(buildPoolConfig(realPgUrl));
      await boot.connect();
      await boot.query(`CREATE SCHEMA ${schemaName}`);
      await boot.end();

      const pool = new pg.Pool(buildPoolConfig(realPgUrl, { schemaName }));
      try {
        await runMigrations(pool, { migrationsDir: tmpMigDir });
        await pool.query("INSERT INTO governorates (id, name_en, name_ar, lat, lng) VALUES (1, 'Cairo', 'القاهرة', 30.04, 31.23)");
        await pool.query(
          `INSERT INTO users (id, name, mobile, password_hash, role, governorate_id, policy_version, policy_accepted_at)
           VALUES ('legacy-u1', 'Legacy User', '01077770001', 'hash', 'MEMBER', 1, $1, now())`,
          [POLICY_VERSION],
        );

        const upgrade = await runMigrations(pool);
        assert.deepEqual(upgrade.applied, ['005_integrated_features.sql']);
        const st = await getMigrationStatus(pool);
        assert.equal(st.appliedCount, 5);
        assert.equal(st.mismatchedCount, 0);

        const integratedSchema = await pool.query(
          `SELECT
             to_regclass('categories') AS categories_table,
             to_regclass('reviews') AS reviews_table,
             EXISTS (
               SELECT 1 FROM information_schema.columns
               WHERE table_schema = current_schema() AND table_name = 'handovers' AND column_name = 'identity_checked'
             ) AS identity_check_column`,
        );
        assert.equal(integratedSchema.rows[0].categories_table, 'categories');
        assert.equal(integratedSchema.rows[0].reviews_table, 'reviews');
        assert.equal(integratedSchema.rows[0].identity_check_column, true);

        const repo = await createPgRepo(realPgUrl, { pool });
        const legacyUser = await repo.getUser('legacy-u1');
        assert.equal(legacyUser.tokenVersion, 0);
      } finally {
        await pool.query(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`).catch(() => {});
        await pool.end();
        fs.rmSync(tmpMigDir, { recursive: true, force: true });
      }
    });

    it('serializes concurrent login, refresh, and change-password without deadlocks on real PostgreSQL', async () => {
      const t = await startApp();
      try {
        const u = await t.makeUser();
        const extraLogin = await t.call('POST', '/api/v1/auth/login', { json: { identifier: u.mobile, password: PASSWORD } });
        assert.equal(extraLogin.status, 200);

        // Concurrent login (old password), refresh, and change-password across real PG pool connections
        const results = await Promise.all([
          t.call('POST', '/api/v1/auth/login', { json: { identifier: u.mobile, password: PASSWORD } }),
          t.call('POST', '/api/v1/auth/refresh', { json: { refreshToken: extraLogin.data.refreshToken } }),
          t.call('POST', '/api/v1/users/me/change-password', {
            token: u.token,
            json: { currentPassword: PASSWORD, newPassword: 'PgLockOrder9' },
          }),
          t.call('POST', '/api/v1/auth/refresh', { json: { refreshToken: u.refreshToken } }),
        ]);

        // Zero 500s / zero PG 40P01 deadlocks
        for (const r of results) assert.ok(r.status < 500, `Unexpected error status ${r.status}: ${JSON.stringify(r.data)}`);
        assert.equal(results[2].status, 204);

        // Every session token issued before/during the race must now fail 401
        for (const r of [results[0], results[1], results[3]]) {
          if (r.status === 200) {
            assert.equal((await t.call('GET', '/api/v1/users/me', { token: r.data.accessToken })).status, 401);
            assert.equal((await t.call('POST', '/api/v1/auth/refresh', { json: { refreshToken: r.data.refreshToken } })).status, 401);
          }
        }
        assert.equal((await t.call('POST', '/api/v1/auth/login', { json: { identifier: u.mobile, password: 'PgLockOrder9' } })).status, 200);
      } finally {
        await t.close();
      }
    });
  });
}
