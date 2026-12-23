import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { newDb } from 'pg-mem';
import { createPgRepo } from '../src/db/pg-repo.js';
import { SystemConfiguration } from '../src/patterns/system-configuration.js';
import { MedicineCatalog, MedicineListingOccurrence } from '../src/patterns/abstraction-occurrence.js';
import { StatusEventBus } from '../src/patterns/status-observer.js';
import { PASSWORD, dateIn, jpeg, listingForm, publish, requestForm, startApp } from './helpers.js';

const reviewChecklist = Object.fromEntries(
  ['medicineIdentity', 'expiry', 'packagingIntegrity', 'storage', 'notRestricted'].map((k) => [k, true]),
);
const inspection = { packagingIntact: true, expiryVerified: true, sealIntact: true, matchesListing: true };

function createMemPgPool() {
  const db = newDb();
  const { Pool } = db.adapters.createPg();
  return new Pool();
}

describe('integrated backend workflows and design patterns', () => {
  const backends = [
    { name: 'memory-repo', makeRepo: async () => undefined },
    {
      name: 'pg-repo (pg-mem)',
      makeRepo: async () => createPgRepo('postgres://local/test', { pool: createMemPgPool(), runMigrationsOnInit: true }),
    },
  ];

  it('enforces Singleton, Abstraction-Occurrence, and Observer patterns', async () => {
    const a = SystemConfiguration.getInstance();
    const b = SystemConfiguration.getInstance();
    assert.equal(a, b);
    assert.throws(() => new SystemConfiguration('invalid'), /Singleton/);

    const cat = new MedicineCatalog({
      id: 'c-test', nameEn: 'DrugX', nameAr: 'دواء', activeIngredient: 'IngX',
      strength: '10 mg', dosageForm: 'tablet', rxRequired: true, restricted: true,
    });
    const occ = new MedicineListingOccurrence({ quantity: 5 }, cat);
    assert.equal(occ.sharedIdentity.nameEn, 'DrugX');
    assert.equal(occ.isRestricted([], () => false), true);

    const bus = StatusEventBus.getInstance();
    const seen = [];
    const detach = bus.attach({ update: (ev) => seen.push(ev) });
    await bus.notifyObservers({ entityType: 'LISTING', entityId: 'l-1', fromStatus: 'DRAFT', toStatus: 'PENDING_REVIEW' });
    detach();
    assert.equal(seen.length, 1);
    assert.equal(seen[0].toStatus, 'PENDING_REVIEW');
  });

  for (const backend of backends) {
    it(`covers user suspension/blocking, partner verification, catalog/categories/locations, review history, report resolution, and handover identity/disposition on ${backend.name}`, async () => {
      const repo = await backend.makeRepo();
      const t = await startApp({}, { repo });
      try {
        const admin = await t.makeUser({ role: 'ADMIN' });
        const reviewer = await t.makeUser({ role: 'REVIEWER' });
        const auditor = await t.makeUser({ role: 'AUDITOR' });
        const donor = await t.makeUser();
        const seeker = await t.makeUser();

        // 1. Admin creates, suspends, blocks, and reactivates user (with immediate token invalidation)
        const createdUser = await t.call('POST', '/api/v1/admin/users', {
          token: admin.token,
          json: { name: 'Staff Reviewer 2', mobile: '01044445555', password: PASSWORD, role: 'REVIEWER', governorateId: 1 },
        });
        assert.equal(createdUser.status, 201);
        const uLogin = await t.call('POST', '/api/v1/auth/login', { json: { identifier: '01044445555', password: PASSWORD } });
        assert.equal(uLogin.status, 200);

        const suspended = await t.call('PATCH', `/api/v1/admin/users/${createdUser.data.id}/status`, {
          token: admin.token,
          json: { status: 'SUSPENDED', reason: 'Temporary audit hold' },
        });
        assert.equal(suspended.status, 200);
        assert.equal(suspended.data.status, 'SUSPENDED');
        assert.equal((await t.call('GET', '/api/v1/users/me', { token: uLogin.data.accessToken })).status, 401);
        assert.equal(
          (await t.call('POST', '/api/v1/auth/login', { json: { identifier: '01044445555', password: PASSWORD } })).data.code,
          'ERR_ACCOUNT_SUSPENDED',
        );

        const reactivated = await t.call('PATCH', `/api/v1/admin/users/${createdUser.data.id}/status`, {
          token: admin.token,
          json: { status: 'ACTIVE' },
        });
        assert.equal(reactivated.status, 200);
        assert.equal(
          (await t.call('POST', '/api/v1/auth/login', { json: { identifier: '01044445555', password: PASSWORD } })).status,
          200,
        );

        // 2. Partner creation (unverified first), license verification, and partner profile update
        const newPartner = await t.call('POST', '/api/v1/admin/partners', {
          token: admin.token,
          json: {
            type: 'PHARMACY',
            nameEn: 'Nile Care Pharmacy',
            nameAr: 'صيدلية رعاية النيل',
            addressEn: '15 Tahrir Sq, Cairo',
            addressAr: '15 ميدان التحرير، القاهرة',
            governorateId: 1,
            licenseNo: 'PH-9901',
            licenseExpiry: dateIn(t.clock, 500),
            workingHours: '09:00 - 22:00',
            verifyLicense: false,
            staffAccount: { name: 'Nile Pharmacist', mobile: '01055557777', password: PASSWORD },
          },
        });
        assert.equal(newPartner.status, 201);
        assert.equal(newPartner.data.licenseStatus, 'PENDING');

        // Unverified partner cannot be chosen when creating a listing
        const failUnverified = await t.call('POST', '/api/v1/listings', {
          token: donor.token,
          form: await listingForm(t, { partnerId: newPartner.data.id }),
        });
        assert.equal(failUnverified.data.code, 'ERR_PARTNER_INVALID');

        const verifiedPartner = await t.call('POST', `/api/v1/admin/partners/${newPartner.data.id}/verify-license`, {
          token: admin.token,
          json: { decision: 'VERIFIED', note: 'Ministry license checked' },
        });
        assert.equal(verifiedPartner.status, 200);
        assert.equal(verifiedPartner.data.licenseStatus, 'VERIFIED');

        const pStaffLogin = await t.call('POST', '/api/v1/auth/login', { json: { identifier: '01055557777', password: PASSWORD } });
        assert.equal(pStaffLogin.status, 200);
        const pProfilePatch = await t.call('PATCH', '/api/v1/partner/profile', {
          token: pStaffLogin.data.accessToken,
          json: { workingHours: '08:00 - 23:00' },
        });
        assert.equal(pProfilePatch.status, 200);
        assert.equal(pProfilePatch.data.workingHours, '08:00 - 23:00');
        assert.equal((await t.call('GET', '/api/v1/partner/profile', { token: donor.token })).status, 403);

        // 3. Categories, Catalog, and Locations management + Abstraction-Occurrence restriction propagation
        const catRes = await t.call('POST', '/api/v1/admin/categories', {
          token: admin.token,
          json: { nameEn: 'Vitamins', nameAr: 'فيتامينات' },
        });
        assert.equal(catRes.status, 201);
        assert.ok((await t.call('GET', '/api/v1/categories')).data.some((c) => c.id === catRes.data.id));

        const medRes = await t.call('POST', '/api/v1/admin/catalog', {
          token: admin.token,
          json: {
            nameEn: 'Neuroton',
            nameAr: 'نيوروتون',
            activeIngredient: 'Vitamin B Complex',
            strength: '100 mg',
            dosageForm: 'tablet',
            categoryId: catRes.data.id,
            rxRequired: false,
            restricted: false,
          },
        });
        assert.equal(medRes.status, 201);

        // Mark catalog item restricted -> new listing referencing it is blocked immediately
        assert.equal(
          (await t.call('PATCH', `/api/v1/admin/catalog/${medRes.data.id}`, {
            token: admin.token,
            json: { restricted: true, restrictionReason: 'Policy hold' },
          })).status,
          200,
        );
        const blockedByCatalog = await t.call('POST', '/api/v1/listings', {
          token: donor.token,
          form: await listingForm(t, { catalogId: medRes.data.id, partnerId: newPartner.data.id }),
        });
        assert.equal(blockedByCatalog.data.code, 'ERR_RESTRICTED_MEDICINE');

        const govRes = await t.call('POST', '/api/v1/admin/governorates', {
          token: admin.token,
          json: { nameEn: 'Red Sea', nameAr: 'البحر الأحمر', lat: 27.2579, lng: 33.8116 },
        });
        assert.equal(govRes.status, 201);
        assert.ok((await t.call('GET', '/api/v1/locations')).data.some((g) => g.nameEn === 'Red Sea'));

        // 4. Review history & checklist persistence + Report resolution
        const l = await publish(t, donor, reviewer, { catalogId: 'c3', quantity: 4, partnerId: newPartner.data.id });
        const hist = await t.call('GET', `/api/v1/reviews/${l.id}/history`, { token: donor.token });
        assert.equal(hist.status, 200);
        assert.equal(hist.data.length, 1);
        assert.equal(hist.data[0].decision, 'APPROVE');
        assert.equal(hist.data[0].checklist.notRestricted, true);
        assert.equal((await t.call('GET', `/api/v1/reviews/${l.id}/history`, { token: seeker.token })).status, 403);
        assert.equal((await t.call('GET', '/api/v1/reviews/history', { token: auditor.token })).status, 200);

        const rep = await t.call('POST', '/api/v1/reports', {
          token: seeker.token,
          json: { targetType: 'LISTING', targetId: l.id, category: 'report_cat_other', description: 'Check pack' },
        });
        assert.equal(rep.status, 201);
        const resolved = await t.call('PATCH', `/api/v1/admin/reports/${rep.data.id}`, {
          token: admin.token,
          json: { status: 'RESOLVED', resolutionNote: 'Verified with reviewer' },
        });
        assert.equal(resolved.status, 200);
        assert.equal(resolved.data.status, 'RESOLVED');

        // 5. Handover identity & Rx verification + disposition workflow
        const req1 = await t.call('POST', '/api/v1/requests', {
          token: seeker.token,
          form: requestForm({ listingId: l.id, quantity: 2, partnerId: newPartner.data.id }, await jpeg()),
        });
        assert.equal(req1.status, 201);
        const acc1 = await t.call('PATCH', `/api/v1/requests/${req1.data.id}`, { token: donor.token, json: { action: 'ACCEPT' } });
        assert.equal(
          (await t.call('POST', '/api/v1/handovers/receive', {
            token: pStaffLogin.data.accessToken,
            json: { code: acc1.data.code, result: 'ACCEPTED', checklist: inspection },
          })).status,
          200,
        );
        const seekerView = await t.call('GET', `/api/v1/requests/${req1.data.id}`, { token: seeker.token });
        assert.equal(
          (await t.call('POST', '/api/v1/handovers/release', {
            token: pStaffLogin.data.accessToken,
            json: { qr: seekerView.data.qr, identityChecked: false },
          })).data.code,
          'ERR_IDENTITY_CHECK_REQUIRED',
        );
        assert.equal(
          (await t.call('POST', '/api/v1/handovers/release', {
            token: pStaffLogin.data.accessToken,
            json: { qr: seekerView.data.qr, identityChecked: true, prescriptionVerified: false },
          })).data.code,
          'ERR_RX_VERIFICATION_REQUIRED',
        );
        const rel1 = await t.call('POST', '/api/v1/handovers/release', {
          token: pStaffLogin.data.accessToken,
          json: { qr: seekerView.data.qr, identityChecked: true, prescriptionVerified: true },
        });
        assert.equal(rel1.status, 200);
        assert.equal(rel1.data.status, 'COMPLETED');

        // Uncollected second request -> disposition
        const seeker2 = await t.makeUser();
        const req2 = await t.call('POST', '/api/v1/requests', {
          token: seeker2.token,
          form: requestForm({ listingId: l.id, quantity: 2, partnerId: newPartner.data.id }, await jpeg()),
        });
        const acc2 = await t.call('PATCH', `/api/v1/requests/${req2.data.id}`, { token: donor.token, json: { action: 'ACCEPT' } });
        await t.call('POST', '/api/v1/handovers/receive', {
          token: pStaffLogin.data.accessToken,
          json: { code: acc2.data.code, result: 'ACCEPTED', checklist: inspection },
        });
        const disp = await t.call('POST', `/api/v1/handovers/${req2.data.id}/disposition`, {
          token: pStaffLogin.data.accessToken,
          json: { action: 'DISPOSED', note: 'Seeker never collected within holding period' },
        });
        assert.equal(disp.status, 200);
        assert.equal(disp.data.disposition, 'DISPOSED');
        assert.equal((await t.call('GET', `/api/v1/listings/${l.id}`, { token: donor.token })).data.quantity, 2);
      } finally {
        await t.close();
      }
    });
  }
});
