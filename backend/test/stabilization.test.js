import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMemoryRepo } from '../src/db/memory-repo.js';
import { loadConfig } from '../src/config.js';
import { hmac } from '../src/util.js';
import { PASSWORD, dateIn, jpeg, listingForm, publish, requestForm, startApp } from './helpers.js';

const execFileAsync = promisify(execFile);
const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const checklist = Object.fromEntries(['medicineIdentity', 'expiry', 'packagingIntegrity', 'storage', 'notRestricted'].map((k) => [k, true]));
const inspection = { packagingIntact: true, expiryVerified: true, sealIntact: true, matchesListing: true };

describe('stabilization: config, CORS and DATABASE_URL safety', () => {
  it('uses a cross-platform npm test script compatible with Node >=20.12', async () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(backendRoot, 'package.json'), 'utf8'));
    assert.equal(pkg.scripts.test, 'node scripts/run-tests.js');
    const { discoverTestFiles } = await import('../scripts/run-tests.js');
    const files = discoverTestFiles();
    assert.ok(files.includes('test/stabilization.test.js'));
    assert.ok(files.includes('test/pg-repo.test.js'));
  });

  it('fails closed in production when CORS_ORIGINS or DATABASE_URL is missing, empty, or invalid', () => {
    const prev = { ...process.env };
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'a-very-long-production-secret-value';
    process.env.DATABASE_URL = 'postgres://pillpal:pass@localhost:5432/pillpal';
    try {
      delete process.env.CORS_ORIGINS;
      assert.throws(() => loadConfig(), /CORS_ORIGINS/);
      process.env.CORS_ORIGINS = '   ';
      assert.throws(() => loadConfig(), /CORS_ORIGINS/);
      process.env.CORS_ORIGINS = '*';
      assert.throws(() => loadConfig(), /CORS_ORIGINS/);
      process.env.CORS_ORIGINS = 'https://portal.pillpal.example, https://admin.pillpal.example';
      const cfg = loadConfig();
      assert.deepEqual(cfg.corsOrigins, ['https://portal.pillpal.example', 'https://admin.pillpal.example']);

      delete process.env.DATABASE_URL;
      assert.throws(() => loadConfig(), /DATABASE_URL/);
      process.env.DATABASE_URL = 'mysql://user:pass@localhost:3306/db';
      assert.throws(() => loadConfig(), /DATABASE_URL/);
    } finally {
      process.env = prev;
    }
  });

  it('preserves permissive CORS in local development and enforces allow-list in HTTP responses', async () => {
    const dev = await startApp();
    const prodLike = await startApp({ corsOrigins: ['https://portal.pillpal.example'] });
    try {
      const devRes = await fetch(`${dev.base}/health`, { headers: { Origin: 'http://localhost:5555' } });
      assert.equal(devRes.headers.get('access-control-allow-origin'), 'http://localhost:5555');

      const allowed = await fetch(`${prodLike.base}/health`, { headers: { Origin: 'https://portal.pillpal.example' } });
      assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://portal.pillpal.example');

      const rejected = await fetch(`${prodLike.base}/health`, { headers: { Origin: 'https://evil.example' } });
      assert.equal(rejected.headers.get('access-control-allow-origin'), null);
    } finally {
      await dev.close();
      await prodLike.close();
    }
  });

  it('fails cleanly without leaking credentials when DATABASE_URL is unreachable', async () => {
    const secretUrl = 'postgres://pillpal:super-secret-pass@127.0.0.1:59999/pillpal';
    await assert.rejects(
      () => execFileAsync(process.execPath, ['src/server.js'], {
        cwd: backendRoot,
        env: { ...process.env, DATABASE_URL: secretUrl },
      }),
      (err) => {
        assert.equal(err.code, 1);
        assert.match(err.stderr, /Database startup failed:/);
        assert.doesNotMatch(err.stderr, /super-secret-pass/);
        return true;
      },
    );
  });
});

describe('stabilization: medicine approval revalidation', () => {
  let t, donor, reviewer, admin;
  before(async () => {
    t = await startApp();
    donor = await t.makeUser();
    reviewer = await t.makeUser({ role: 'REVIEWER' });
    admin = await t.makeUser({ role: 'ADMIN' });
  });
  after(() => t.close());

  it('rejects approval when medicine becomes expired or below minValidityDays after submission', async () => {
    const created = await t.call('POST', '/api/v1/listings', {
      token: donor.token,
      form: await listingForm(t, { expiryDate: dateIn(t.clock, 95) }),
    });
    assert.equal(created.status, 201);

    // 10 days pass before reviewer acts -> remaining validity is 85 < 90
    t.advanceDays(10);
    const belowMin = await t.call('PATCH', `/api/v1/reviews/${created.data.id}`, {
      token: reviewer.token,
      json: { decision: 'APPROVE', checklist },
    });
    assert.equal(belowMin.status, 422);
    assert.equal(belowMin.data.code, 'ERR_EXPIRY_TOO_SOON');

    // Fully expired medicine also cannot be approved
    t.advanceDays(100);
    const expired = await t.call('PATCH', `/api/v1/reviews/${created.data.id}`, {
      token: reviewer.token,
      json: { decision: 'APPROVE', checklist },
    });
    assert.equal(expired.status, 422);
    assert.equal(expired.data.code, 'ERR_EXPIRY_TOO_SOON');

    // Reviewer can still REJECT an expired listing
    const rej = await t.call('PATCH', `/api/v1/reviews/${created.data.id}`, {
      token: reviewer.token,
      json: { decision: 'REJECT', note: 'Expired before review' },
    });
    assert.equal(rej.status, 200);
    assert.equal(rej.data.status, 'REJECTED');
  });

  it('blocks approval if medicine becomes restricted or partner becomes inactive after submission', async () => {
    const l1 = await t.call('POST', '/api/v1/listings', {
      token: donor.token,
      form: await listingForm(t, { catalogId: 'c1', expiryDate: dateIn(t.clock, 200) }),
    });
    assert.equal(l1.status, 201);

    await t.call('POST', '/api/v1/admin/restricted', { token: admin.token, json: { term: 'Paracetamol' } });
    const restrictedRes = await t.call('PATCH', `/api/v1/reviews/${l1.data.id}`, {
      token: reviewer.token,
      json: { decision: 'APPROVE', checklist },
    });
    assert.equal(restrictedRes.status, 422);
    assert.equal(restrictedRes.data.code, 'ERR_RESTRICTED_MEDICINE');
    const audit = await t.ctx.repo.listAudit({ action: 'LISTING_BLOCKED_RESTRICTED', objectId: l1.data.id });
    assert.equal(audit.length, 1);

    // Clean restricted term, then deactivate partner p1 before approval
    await t.call('DELETE', '/api/v1/admin/restricted/Paracetamol', { token: admin.token });
    const partner = await t.ctx.repo.getPartner('p1');
    await t.ctx.repo.putPartner({ ...partner, status: 'INACTIVE' });
    const partnerRes = await t.call('PATCH', `/api/v1/reviews/${l1.data.id}`, {
      token: reviewer.token,
      json: { decision: 'APPROVE', checklist },
    });
    assert.equal(partnerRes.status, 422);
    assert.equal(partnerRes.data.code, 'ERR_PARTNER_INVALID');

    // Restore partner and verify valid approval still works
    await t.ctx.repo.putPartner({ ...partner, status: 'ACTIVE' });
    const ok = await t.call('PATCH', `/api/v1/reviews/${l1.data.id}`, {
      token: reviewer.token,
      json: { decision: 'APPROVE', checklist },
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.status, 'APPROVED');
  });
});

describe('stabilization: handover rejection isolation and QR integrity', () => {
  let t, donor, s1, s2, s3, reviewer, partner;
  before(async () => {
    t = await startApp();
    donor = await t.makeUser();
    s1 = await t.makeUser();
    s2 = await t.makeUser();
    s3 = await t.makeUser();
    reviewer = await t.makeUser({ role: 'REVIEWER' });
    partner = await t.makeUser({ role: 'PARTNER_STAFF', partnerId: 'p1' });
  });
  after(() => t.close());

  it('rejecting one handover preserves READY_FOR_COLLECTION requests and rejects mismatched QR requestId', async () => {
    const l = await publish(t, donor, reviewer, { quantity: 15 });
    const r1 = await t.call('POST', '/api/v1/requests', { token: s1.token, form: requestForm({ listingId: l.id, quantity: 5, partnerId: 'p1' }) });
    const r2 = await t.call('POST', '/api/v1/requests', { token: s2.token, form: requestForm({ listingId: l.id, quantity: 5, partnerId: 'p1' }) });
    const r3 = await t.call('POST', '/api/v1/requests', { token: s3.token, form: requestForm({ listingId: l.id, quantity: 5, partnerId: 'p1' }) });

    // r1 is accepted, dropped off, and inspected -> READY_FOR_COLLECTION
    const acc1 = await t.call('PATCH', `/api/v1/requests/${r1.data.id}`, { token: donor.token, json: { action: 'ACCEPT' } });
    const rec1 = await t.call('POST', '/api/v1/handovers/receive', {
      token: partner.token,
      json: { code: acc1.data.code, result: 'ACCEPTED', checklist: inspection },
    });
    assert.equal(rec1.data.status, 'READY_FOR_COLLECTION');

    // r2 is accepted (AWAITING_DROPOFF); r3 stays SUBMITTED
    const acc2 = await t.call('PATCH', `/api/v1/requests/${r2.data.id}`, { token: donor.token, json: { action: 'ACCEPT' } });

    // Mismatched QR payload (code from r2 signed with r1's requestId) must fail
    const badBody = `PILLPAL|DROP|${r1.data.id}|${acc2.data.code}`;
    const badQr = `${badBody}|${hmac(t.ctx.config.jwtSecret, badBody).slice(0, 16)}`;
    const mismatch = await t.call('POST', '/api/v1/handovers/receive', {
      token: partner.token,
      json: { qr: badQr, result: 'ACCEPTED', checklist: inspection },
    });
    assert.equal(mismatch.status, 422);
    assert.equal(mismatch.data.code, 'ERR_QR_INVALID');

    // Reject r2 at inspection
    const rej2 = await t.call('POST', '/api/v1/handovers/receive', {
      token: partner.token,
      json: { code: acc2.data.code, result: 'REJECTED', note: 'Blister torn' },
    });
    assert.equal(rej2.status, 200);
    assert.equal(rej2.data.status, 'REJECTED_AT_INSPECTION');

    // Duplicate handover on r2 fails with ERR_CODE_USED
    const dupRej = await t.call('POST', '/api/v1/handovers/receive', {
      token: partner.token,
      json: { code: acc2.data.code, result: 'ACCEPTED', checklist: inspection },
    });
    assert.equal(dupRej.status, 409);
    assert.equal(dupRej.data.code, 'ERR_CODE_USED');

    // r1 (already READY_FOR_COLLECTION) MUST remain valid and releasable; r3 (unreceived SUBMITTED) was cancelled
    const r1State = await t.call('GET', `/api/v1/requests/${r1.data.id}`, { token: s1.token });
    assert.equal(r1State.data.status, 'READY_FOR_COLLECTION');
    assert.ok(r1State.data.code);
    assert.equal((await t.call('GET', `/api/v1/requests/${r3.data.id}`, { token: s3.token })).data.status, 'CANCELLED');

    // Listing is pulled from search (REJECTED) and cannot receive new requests
    const search = await t.call('GET', '/api/v1/listings/search', { token: s3.token });
    assert.ok(!search.data.some((x) => x.id === l.id));
    assert.equal((await t.call('GET', `/api/v1/listings/${l.id}`, { token: donor.token })).data.status, 'REJECTED');
    assert.equal((await t.call('GET', `/api/v1/listings/${l.id}`, { token: s1.token })).status, 404);

    // Seeker 1 can still collect r1, and double-release fails
    const rel1 = await t.call('POST', '/api/v1/handovers/release', { token: partner.token, json: { code: r1State.data.code } });
    assert.equal(rel1.status, 200);
    assert.equal(rel1.data.status, 'COMPLETED');
    const dupRel = await t.call('POST', '/api/v1/handovers/release', { token: partner.token, json: { code: r1State.data.code } });
    assert.equal(dupRel.status, 409);
    assert.equal(dupRel.data.code, 'ERR_CODE_USED');
  });
});

describe('stabilization: transaction atomicity (changePassword, resetPassword, deleteMe)', () => {
  function createRollbackTestRepo(failOnMethod) {
    const base = createMemoryRepo();
    let failNext = false;
    const txDepth = { n: 0 };

    const wrap = {
      ...base,
      setFail(v) { failNext = v; },
      async tx(fn) {
        if (txDepth.n > 0) return fn(wrap);
        // Snapshot underlying data by serializing key collections through repo methods
        const usersBefore = await base.listUsers({});
        const listingsBefore = await base.findListings({});
        const requestsBefore = await base.findRequests({});
        const auditBefore = await base.listAudit({ limit: 500 });
        txDepth.n++;
        try {
          return await base.tx(() => fn(wrap));
        } catch (err) {
          // Simulate SQL ROLLBACK for test verification
          for (const u of usersBefore) await base.updateUser(u.id, u);
          for (const l of listingsBefore) await base.updateListing(l.id, l);
          for (const r of requestsBefore) await base.updateRequest(r.id, r);
          const auditAfter = await base.listAudit({ limit: 500 });
          assert.equal(auditAfter.length, auditBefore.length, 'audit entries should not be committed on rollback');
          throw err;
        } finally {
          txDepth.n--;
        }
      },
      async revokeAllRefresh(userId, at) {
        if (failNext && failOnMethod === 'revokeAllRefresh') throw new Error('Simulated DB failure');
        return base.revokeAllRefresh(userId, at);
      },
    };
    return wrap;
  }

  it('rolls back changePassword and resetPassword atomically if token revocation fails', async () => {
    const repo = createRollbackTestRepo('revokeAllRefresh');
    const t = await startApp({}, { repo });
    try {
      const u = await t.makeUser();
      repo.setFail(true);

      const cp = await t.call('POST', '/api/v1/users/me/change-password', {
        token: u.token,
        json: { currentPassword: PASSWORD, newPassword: 'NewPassword9' },
      });
      assert.equal(cp.status, 500);

      // Old password must still work and new password must NOT be persisted
      assert.equal((await t.call('POST', '/api/v1/auth/login', { json: { identifier: u.mobile, password: PASSWORD } })).status, 200);
      assert.equal((await t.call('POST', '/api/v1/auth/login', { json: { identifier: u.mobile, password: 'NewPassword9' } })).status, 401);

      // Same atomicity guarantee for resetPassword
      await t.call('POST', '/api/v1/auth/forgot-password', { json: { mobile: u.mobile } });
      const rp = await t.call('POST', '/api/v1/auth/reset-password', {
        json: { mobile: u.mobile, code: '123456', newPassword: 'ResetPass9' },
      });
      assert.equal(rp.status, 500);
      assert.equal((await t.call('POST', '/api/v1/auth/login', { json: { identifier: u.mobile, password: PASSWORD } })).status, 200);
      assert.equal((await t.call('POST', '/api/v1/auth/login', { json: { identifier: u.mobile, password: 'ResetPass9' } })).status, 401);
    } finally {
      await t.close();
    }
  });

  it('rolls back deleteMe atomically on mid-operation failure and preserves READY_FOR_COLLECTION on success', async () => {
    const repo = createRollbackTestRepo('revokeAllRefresh');
    const t = await startApp({}, { repo });
    try {
      const donor = await t.makeUser();
      const seeker = await t.makeUser();
      const reviewer = await t.makeUser({ role: 'REVIEWER' });
      const partner = await t.makeUser({ role: 'PARTNER_STAFF', partnerId: 'p1' });

      const l = await publish(t, donor, reviewer, { quantity: 10 });
      const rReady = await t.call('POST', '/api/v1/requests', { token: seeker.token, form: requestForm({ listingId: l.id, quantity: 5, partnerId: 'p1' }) });
      const acc = await t.call('PATCH', `/api/v1/requests/${rReady.data.id}`, { token: donor.token, json: { action: 'ACCEPT' } });
      await t.call('POST', '/api/v1/handovers/receive', { token: partner.token, json: { code: acc.data.code, result: 'ACCEPTED', checklist: inspection } });

      // Simulate DB failure during deleteMe
      repo.setFail(true);
      const failedDel = await t.call('DELETE', '/api/v1/users/me', { token: donor.token });
      assert.equal(failedDel.status, 500);
      assert.equal((await t.ctx.repo.getUser(donor.id)).status, 'ACTIVE');
      assert.equal((await t.ctx.repo.getListing(l.id)).status, 'APPROVED');

      // Now allow commit and delete donor
      repo.setFail(false);
      const okDel = await t.call('DELETE', '/api/v1/users/me', { token: donor.token });
      assert.equal(okDel.status, 204);
      assert.equal((await t.ctx.repo.getUser(donor.id)).status, 'DELETED');
      assert.equal((await t.ctx.repo.getListing(l.id)).status, 'WITHDRAWN');
      // Already-inspected READY_FOR_COLLECTION request stays valid for pickup
      assert.equal((await t.ctx.repo.getRequest(rReady.data.id)).status, 'READY_FOR_COLLECTION');
    } finally {
      await t.close();
    }
  });
});

describe('stabilization: rate limiting on sensitive endpoints', () => {
  it('prevents auth route-hopping bypass and limits write, handover, and admin endpoints', async () => {
    const t = await startApp({
      authRateLimitPerMin: 3,
      writeRateLimitPerMin: 2,
      handoverRateLimitPerMin: 2,
      adminRateLimitPerMin: 2,
    });
    try {
      const donor = await t.makeUser();
      const partner = await t.makeUser({ role: 'PARTNER_STAFF', partnerId: 'p1' });
      const admin = await t.makeUser({ role: 'ADMIN' });

      // Reset fixed-window limiter after user creation logins
      t.advanceHours(1);
      assert.equal((await t.call('POST', '/api/v1/auth/login', { json: { identifier: '01000000000', password: 'x' } })).status, 401);
      assert.equal((await t.call('POST', '/api/v1/auth/forgot-password', { json: { mobile: '01000000000' } })).status, 202);
      assert.equal((await t.call('POST', '/api/v1/auth/resend-otp', { json: { mobile: '01000000000' } })).status, 400);
      const auth4 = await t.call('POST', '/api/v1/auth/register', { json: { name: 'Test User', mobile: '01011112222', password: PASSWORD, governorateId: 1, acceptedPolicyVersion: '2026-12-v1' } });
      assert.equal(auth4.status, 429);
      assert.equal(auth4.data.code, 'ERR_RATE_LIMIT');

      // Write rate limit (2/min per user)
      assert.equal((await t.call('POST', '/api/v1/listings', { token: donor.token, form: await listingForm(t, {}, 2) })).status, 201);
      assert.equal((await t.call('POST', '/api/v1/listings', { token: donor.token, form: await listingForm(t, {}, 2) })).status, 201);
      const w3 = await t.call('POST', '/api/v1/listings', { token: donor.token, form: await listingForm(t, {}, 2) });
      assert.equal(w3.status, 429);

      // Handover rate limit (2/min per partner user)
      assert.equal((await t.call('POST', '/api/v1/handovers/drop/preview', { token: partner.token, json: { code: 'AAAAAA' } })).status, 404);
      assert.equal((await t.call('POST', '/api/v1/handovers/collect/preview', { token: partner.token, json: { code: 'BBBBBB' } })).status, 404);
      assert.equal((await t.call('POST', '/api/v1/handovers/receive', { token: partner.token, json: { code: 'CCCCCC', result: 'REJECTED', note: 'x' } })).status, 429);

      // Admin rate limit (2/min per admin user)
      assert.equal((await t.call('GET', '/api/v1/admin/params', { token: admin.token })).status, 200);
      assert.equal((await t.call('GET', '/api/v1/admin/audit', { token: admin.token })).status, 200);
      assert.equal((await t.call('GET', '/api/v1/admin/dashboard', { token: admin.token })).status, 429);
    } finally {
      await t.close();
    }
  });
});

describe('stabilization: image replacement, cleanup and upload limits', () => {
  let t, donor, other, reviewer;
  before(async () => {
    t = await startApp();
    donor = await t.makeUser();
    other = await t.makeUser();
    reviewer = await t.makeUser({ role: 'REVIEWER' });
  });
  after(() => t.close());

  it('allows replacing images when 5 photos were uploaded and INFO_REQUESTED, cleaning up old files', async () => {
    const created = await t.call('POST', '/api/v1/listings', { token: donor.token, form: await listingForm(t, {}, 5) });
    assert.equal(created.status, 201);
    assert.equal(created.data.images.length, 5);
    const oldFiles = created.data.images.map((u) => u.split('/files/')[1]);

    // Reviewer asks for clearer photos
    await t.call('PATCH', `/api/v1/reviews/${created.data.id}`, {
      token: reviewer.token,
      json: { decision: 'REQUEST_INFO', note: 'Batch photo blurry' },
    });

    // Non-owner cannot replace images
    const nonOwner = new FormData();
    nonOwner.append('replace', 'true');
    for (let i = 0; i < 2; i++) nonOwner.append('images', new Blob([await jpeg()], { type: 'image/jpeg' }), `n${i}.jpg`);
    assert.equal((await t.call('POST', `/api/v1/listings/${created.data.id}/images`, { token: other.token, form: nonOwner })).status, 403);

    // Invalid photoTypes string is rejected by Zod (400)
    const badTypes = new FormData();
    badTypes.append('photoTypes', 'FRONT,INVALID_TYPE');
    badTypes.append('images', new Blob([await jpeg()], { type: 'image/jpeg' }), 'a.jpg');
    assert.equal((await t.call('POST', `/api/v1/listings/${created.data.id}/images`, { token: donor.token, form: badTypes })).status, 400);

    // Invalid replacement file leaves existing 5 images intact
    const badImg = new FormData();
    badImg.append('replace', 'true');
    badImg.append('images', new Blob([await jpeg()], { type: 'image/jpeg' }), 'ok.jpg');
    badImg.append('images', new Blob([Buffer.from('not-an-image')], { type: 'image/jpeg' }), 'bad.jpg');
    const badRes = await t.call('POST', `/api/v1/listings/${created.data.id}/images`, { token: donor.token, form: badImg });
    assert.equal(badRes.status, 422);
    assert.equal(badRes.data.code, 'ERR_IMAGE_INVALID');
    assert.equal((await t.call('GET', `/api/v1/listings/${created.data.id}`, { token: donor.token })).data.images.length, 5);

    // Replace all 5 photos with 2 crisp ones (replace=true)
    const repForm = new FormData();
    repForm.append('replace', 'true');
    repForm.append('photoTypes', 'FRONT,EXPIRY');
    for (let i = 0; i < 2; i++) repForm.append('images', new Blob([await jpeg()], { type: 'image/jpeg' }), `r${i}.jpg`);
    const repRes = await t.call('POST', `/api/v1/listings/${created.data.id}/images`, { token: donor.token, form: repForm });
    assert.equal(repRes.status, 201);
    assert.equal(repRes.data.images.length, 2);

    // Old 5 physical files were removed; new 2 files exist
    for (const f of oldFiles) assert.equal(fs.existsSync(path.join(t.ctx.config.uploadDir, f)), false);
    const midFiles = repRes.data.images.map((u) => u.split('/files/')[1]);
    for (const f of midFiles) assert.equal(fs.existsSync(path.join(t.ctx.config.uploadDir, f)), true);

    // Selective removal + replacement (removeImages + 1 new photo)
    const swapForm = new FormData();
    swapForm.append('removeImages', midFiles[0]);
    swapForm.append('images', new Blob([await jpeg()], { type: 'image/jpeg' }), 's.jpg');
    const swapRes = await t.call('POST', `/api/v1/listings/${created.data.id}/images`, { token: donor.token, form: swapForm });
    assert.equal(swapRes.status, 201);
    assert.equal(swapRes.data.images.length, 2);
    assert.equal(fs.existsSync(path.join(t.ctx.config.uploadDir, midFiles[0])), false);

    // Donor resubmits and reviewer approves; once APPROVED, image modification is locked (409)
    await t.call('PATCH', `/api/v1/listings/${created.data.id}`, { token: donor.token, json: { resubmit: true } });
    await t.call('PATCH', `/api/v1/reviews/${created.data.id}`, { token: reviewer.token, json: { decision: 'APPROVE', checklist } });
    const lockedForm = new FormData();
    lockedForm.append('replace', 'true');
    for (let i = 0; i < 2; i++) lockedForm.append('images', new Blob([await jpeg()], { type: 'image/jpeg' }), `l${i}.jpg`);
    assert.equal((await t.call('POST', `/api/v1/listings/${created.data.id}/images`, { token: donor.token, form: lockedForm })).status, 409);

    // Oversized file (>5 MB) and >5 files rejected
    const bigForm = await listingForm(t, {}, 1);
    bigForm.append('images', new Blob([Buffer.alloc(5 * 1024 * 1024 + 5, 1)], { type: 'image/jpeg' }), 'huge.jpg');
    assert.equal((await t.call('POST', '/api/v1/listings', { token: donor.token, form: bigForm })).data.code, 'ERR_PHOTO_TOO_LARGE');
    assert.equal((await t.call('POST', '/api/v1/listings', { token: donor.token, form: await listingForm(t, {}, 6) })).status, 422);
  });
});
