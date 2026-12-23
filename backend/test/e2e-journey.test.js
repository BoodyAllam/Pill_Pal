import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { newDb } from 'pg-mem';
import { POLICY_VERSION } from '../src/constants.js';
import { createPgRepo } from '../src/db/pg-repo.js';
import { PASSWORD, dateIn, listingForm, requestForm, startApp } from './helpers.js';

const reviewChecklist = Object.fromEntries(
  ['medicineIdentity', 'expiry', 'packagingIntegrity', 'storage', 'notRestricted'].map((k) => [k, true]),
);
const inspectionChecklist = { packagingIntact: true, expiryVerified: true, sealIntact: true, matchesListing: true };

function createMemPgPool() {
  const db = newDb();
  const { Pool } = db.adapters.createPg();
  return new Pool();
}

describe('full 14-step medicine donation HTTP journey', () => {
  const backends = [
    { name: 'memory-repo', makeRepo: async () => undefined },
    {
      name: 'pg-repo (pg-mem)',
      makeRepo: async () => createPgRepo('postgres://local/test', { pool: createMemPgPool(), runMigrationsOnInit: true }),
    },
  ];

  for (const backend of backends) {
    it(`executes complete register -> donate -> review -> search -> request -> handover -> audit flow on ${backend.name}`, async () => {
      const repo = await backend.makeRepo();
      const t = await startApp({}, { repo });
      try {
        // 1-3. Donor registers, verifies OTP, and logs in
        const donorMobile = '01033334444';
        assert.equal(
          (await t.call('POST', '/api/v1/auth/register', {
            json: { name: 'Donor Journey', mobile: donorMobile, password: PASSWORD, governorateId: 1, acceptedPolicyVersion: POLICY_VERSION },
          })).status,
          202,
        );
        const otp = t.ctx.sms.outbox.at(-1).text.match(/\d{6}/)[0];
        const verified = await t.call('POST', '/api/v1/auth/verify-otp', { json: { mobile: donorMobile, code: otp } });
        assert.equal(verified.status, 201);
        const donorLogin = await t.call('POST', '/api/v1/auth/login', { json: { identifier: donorMobile, password: PASSWORD } });
        assert.equal(donorLogin.status, 200);
        const donorToken = donorLogin.data.accessToken;

        const seeker = await t.makeUser();
        const reviewer = await t.makeUser({ role: 'REVIEWER' });
        const partner = await t.makeUser({ role: 'PARTNER_STAFF', partnerId: 'p1' });
        const admin = await t.makeUser({ role: 'ADMIN' });

        // 4-5. Donor creates Rx listing with images
        const created = await t.call('POST', '/api/v1/listings', {
          token: donorToken,
          form: await listingForm(t, { catalogId: 'c3', quantity: 6, expiryDate: dateIn(t.clock, 220) }, 2, { exif: true }),
        });
        assert.equal(created.status, 201);
        assert.equal(created.data.status, 'PENDING_REVIEW');
        assert.equal(created.data.rxRequired, true);

        // 6. Reviewer approves listing
        const approved = await t.call('PATCH', `/api/v1/reviews/${created.data.id}`, {
          token: reviewer.token,
          json: { decision: 'APPROVE', checklist: reviewChecklist },
        });
        assert.equal(approved.status, 200);
        assert.equal(approved.data.status, 'APPROVED');

        // 7. Seeker searches medicine
        const search = await t.call('GET', '/api/v1/listings/search?q=augmentin', { token: seeker.token });
        assert.ok(search.data.some((l) => l.id === created.data.id));

        // 8. Seeker submits Rx request (and insufficient stock check)
        const tooMuch = await t.call('POST', '/api/v1/requests', {
          token: seeker.token,
          form: requestForm({ listingId: created.data.id, quantity: 99, partnerId: 'p1' }, Buffer.from(await (await listingForm(t, {}, 1)).get('images').arrayBuffer())),
        });
        assert.equal(tooMuch.status, 422);
        assert.equal(tooMuch.data.code, 'ERR_QUANTITY');

        const rxBuf = await (await listingForm(t, {}, 1)).get('images').arrayBuffer();
        const req = await t.call('POST', '/api/v1/requests', {
          token: seeker.token,
          form: requestForm({ listingId: created.data.id, quantity: 4, partnerId: 'p1' }, Buffer.from(rxBuf)),
        });
        assert.equal(req.status, 201);
        assert.equal(req.data.status, 'SUBMITTED');

        // 9. Donor accepts request
        const accepted = await t.call('PATCH', `/api/v1/requests/${req.data.id}`, {
          token: donorToken,
          json: { action: 'ACCEPT' },
        });
        assert.equal(accepted.status, 200);
        assert.equal(accepted.data.status, 'AWAITING_DROPOFF');
        assert.ok(accepted.data.qr);

        // 10-11. Partner verifies QR and receives drop-off (forged QR rejected first)
        assert.equal(
          (await t.call('POST', '/api/v1/handovers/receive', {
            token: partner.token,
            json: { qr: 'PILLPAL|DROP|bad|CODE|0000000000000000', result: 'ACCEPTED', checklist: inspectionChecklist },
          })).status,
          422,
        );
        const received = await t.call('POST', '/api/v1/handovers/receive', {
          token: partner.token,
          json: { qr: accepted.data.qr, result: 'ACCEPTED', checklist: inspectionChecklist },
        });
        assert.equal(received.status, 200);
        assert.equal(received.data.status, 'READY_FOR_COLLECTION');

        // 12. Seeker collects medicine (and repeated collection fails with ERR_CODE_USED)
        const seekerReq = await t.call('GET', `/api/v1/requests/${req.data.id}`, { token: seeker.token });
        assert.equal(seekerReq.data.codeKind, 'COLLECT');
        const released = await t.call('POST', '/api/v1/handovers/release', {
          token: partner.token,
          json: { qr: seekerReq.data.qr },
        });
        assert.equal(released.status, 200);
        assert.equal(released.data.status, 'COMPLETED');

        const repeat = await t.call('POST', '/api/v1/handovers/release', {
          token: partner.token,
          json: { code: seekerReq.data.code },
        });
        assert.equal(repeat.status, 409);
        assert.equal(repeat.data.code, 'ERR_CODE_USED');

        // 13-14. Notifications & Audit trail verified
        const seekerNotes = await t.call('GET', '/api/v1/notifications', { token: seeker.token });
        assert.ok(seekerNotes.data.some((n) => n.template === 'handover_completed'));
        const audit = await t.call('GET', `/api/v1/admin/audit?objectId=${req.data.id}`, { token: admin.token });
        assert.ok(audit.data.some((a) => a.action === 'HANDOVER_RELEASED'));
        assert.ok(audit.data.some((a) => a.action === 'HANDOVER_RECEIVED'));
      } finally {
        await t.close();
      }
    });
  }
});
