import bcrypt from 'bcryptjs';
import { L, POLICY_VERSION, R } from '../constants.js';
import { DAY_MS, HOUR_MS, newId, randomCode } from '../util.js';
import { CATALOG, CATEGORIES, GOVERNORATES, PARTNERS, RESTRICTED_TERMS, SEED_LISTINGS } from './seed-data.js';

export const DEMO_PASSWORD = 'Password1';
export const DEMO_ACCOUNTS = {
  member: '01000000000',
  reviewer: '01111111111',
  partner: '01222222222', // staff of partner p1
  auditor: '01333333333',
  admin: '01555555555',
};

/** Reference data every environment needs (governorates, categories, partners, catalogue, restricted list). */
export async function seedReference(repo) {
  for (const g of GOVERNORATES) await repo.putGovernorate(g);
  for (const cat of CATEGORIES) await repo.putCategory(cat);
  for (const p of PARTNERS) await repo.putPartner(p);
  for (const c of CATALOG) await repo.putCatalogItem(c);
  for (const t of RESTRICTED_TERMS) await repo.addRestrictedTerm(t.toLowerCase());
}

const dateIn = (now, days) => new Date(now.getTime() + days * DAY_MS).toISOString().slice(0, 10);

/**
 * Demo data that mirrors the Flutter app's mock state, so switching the app from mock to real
 * looks the same. Never run in production (config.seed is false there by default).
 */
export async function seedDemo(ctx) {
  const { repo, clock, config } = ctx;
  const now = clock.now();
  const iso = (offsetMs = 0) => new Date(now.getTime() + offsetMs).toISOString();
  const hash = await bcrypt.hash(DEMO_PASSWORD, config.bcryptCost);

  const user = (over) => repo.insertUser({
    id: newId(), email: null, passwordHash: hash, role: 'MEMBER', governorateId: 1, area: null,
    language: 'en', verificationLevel: 0, status: 'ACTIVE', blockReason: null, partnerId: null,
    policyVersion: POLICY_VERSION, policyAcceptedAt: iso(), createdAt: iso(), ...over,
  });

  const me = await user({ name: 'Demo User', mobile: DEMO_ACCOUNTS.member, area: 'Nasr City' });
  await user({ name: 'Demo Reviewer', mobile: DEMO_ACCOUNTS.reviewer, role: 'REVIEWER' });
  await user({ name: 'Demo Partner Staff', mobile: DEMO_ACCOUNTS.partner, role: 'PARTNER_STAFF', partnerId: 'p1' });
  await user({ name: 'Demo Auditor', mobile: DEMO_ACCOUNTS.auditor, role: 'AUDITOR' });
  await user({ name: 'Demo Admin', mobile: DEMO_ACCOUNTS.admin, role: 'ADMIN' });
  const donor = await user({ name: 'Seed Donor', mobile: '01099999999' });
  const seeker = await user({ name: 'Seed Seeker', mobile: '01088888888' });
  for (const u of [me, donor, seeker]) await repo.setPrefs(u.id, { push: true, sms: true, email: false });

  const listing = async (c, over) => {
    const cat = c && (await repo.getCatalogItem(c));
    return repo.insertListing({
      id: newId(), donorId: donor.id, catalogId: cat?.id ?? null,
      nameEn: cat?.nameEn, nameAr: cat?.nameAr, activeIngredient: cat?.activeIngredient,
      strength: cat?.strength, dosageForm: cat?.dosageForm, quantity: 10, expiryDate: dateIn(now, 200),
      batchNo: `B${1000 + Math.floor(Math.random() * 9000)}`, storageCondition: 'room_temp',
      packStatus: 'sealed_original', governorateId: 1, area: 'Nasr City', lat: 30.06, lng: 31.34,
      partnerId: 'p1', rxRequired: cat?.rxRequired ?? false, status: L.APPROVED, reviewerId: null,
      reviewNote: null, reviewedAt: iso(), submittedAt: iso(-DAY_MS), declaredAt: iso(-DAY_MS),
      createdAt: iso(-DAY_MS), updatedAt: iso(), ...over,
    });
  };

  const seeded = [];
  for (const [c, qty, days, gov, area, lat, lng, partnerId] of SEED_LISTINGS) {
    seeded.push(await listing(c, { quantity: qty, expiryDate: dateIn(now, days), governorateId: gov, area, lat, lng, partnerId }));
  }

  // "My" listings: one of each state the donor screens show
  await listing('c1', { donorId: me.id, nameEn: 'Panadol Extra', nameAr: 'بنادول إكسترا', activeIngredient: 'Paracetamol / Caffeine', strength: '500/65 mg', quantity: 20, expiryDate: dateIn(now, 300), status: L.APPROVED, rxRequired: false });
  await listing('c9', { donorId: me.id, quantity: 15, expiryDate: dateIn(now, 240), status: L.PENDING_REVIEW, reviewedAt: null });
  await listing('c6', { donorId: me.id, quantity: 28, expiryDate: dateIn(now, 200), partnerId: 'p3', status: L.INFO_REQUESTED, reviewNote: 'Please upload a clearer photo of the batch number.' });
  await listing('c1', { donorId: me.id, nameEn: 'Cetal', nameAr: 'سيتال', activeIngredient: 'Paracetamol', strength: '1 g', quantity: 8, expiryDate: dateIn(now, 40), status: L.REJECTED, reviewNote: 'Remaining validity is below the 90-day minimum.' });

  // Seed requests: R1 incoming (seeker -> me), R2 outgoing ready for collection
  const mineApproved = (await repo.findListings({ donorId: me.id, status: [L.APPROVED] }))[0];
  await repo.insertRequest({
    id: newId(), listingId: mineApproved.id, seekerId: seeker.id, quantity: 10, partnerId: 'p1', prescriptionUri: null,
    status: R.SUBMITTED, respondBy: iso(42 * HOUR_MS), cancelReason: null, cancelledBy: null, createdAt: iso(-6 * HOUR_MS), updatedAt: iso(-6 * HOUR_MS),
  });
  const brufen = seeded[1];
  const r2 = await repo.insertRequest({
    id: newId(), listingId: brufen.id, seekerId: me.id, quantity: 10, partnerId: 'p1', prescriptionUri: null,
    status: R.READY_FOR_COLLECTION, respondBy: iso(-DAY_MS), cancelReason: null, cancelledBy: null, createdAt: iso(-2 * DAY_MS), updatedAt: iso(-3 * HOUR_MS),
  });
  await repo.insertHandover({
    requestId: r2.id, dropoffCode: randomCode(6), collectionCode: 'PL4N8R', codesExpireAt: iso(5 * DAY_MS),
    dropoffUsedAt: iso(-3 * HOUR_MS), collectionUsedAt: null, inspectionResult: 'ACCEPTED', inspectionChecklist: null,
    inspectionNote: null, receivedStaffId: null, receivedAt: iso(-3 * HOUR_MS), releasedStaffId: null, releasedAt: null,
    needsDisposition: false, disposition: null,
  });

  const n = (template, params, ago, over = {}) => repo.insertNotification({
    id: newId(), userId: me.id, template, params, mandatory: false, channels: ['in_app'], readAt: null, createdAt: iso(-ago), ...over,
  });
  await n('safety_reminder', {}, DAY_MS, { mandatory: true, readAt: iso() });
  await n('request_received', { nameEn: 'Panadol Extra', nameAr: 'بنادول إكسترا', hours: 48 }, 6 * HOUR_MS);
  await n('ready_for_collection', { nameEn: 'Brufen', nameAr: 'بروفين', partnerEn: 'El Ezaby Pharmacy - Nasr City', partnerAr: 'صيدلية العزبي - مدينة نصر' }, 3 * HOUR_MS);
  return me;
}
