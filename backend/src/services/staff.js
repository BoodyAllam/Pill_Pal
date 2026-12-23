import bcrypt from 'bcryptjs';
import {
  ACTIVE_REQUEST, CANCELLABLE_REQUEST, DOSAGE_FORMS, INSPECTION_CHECKLIST_KEYS, L, MIN_PHOTOS, PACK_STATUSES,
  PARAM_LIMITS, POLICY_VERSION, R, REVIEW_CHECKLIST_KEYS, ROLES, STORAGE_CONDITIONS,
} from '../constants.js';
import { conflict, forbidden, notFound, unprocessable } from '../errors.js';
import { DAY_MS, HOUR_MS, daysUntil, isRealDate, newId, randomCode } from '../util.js';
import { audit } from './audit.js';
import { EMAIL_RE, MOBILE_RE, isStrongPassword, serializeUser } from './auth.js';
import { listingParams, notify } from './notifications.js';
import { serializeListing } from './listings.js';
import { isRestricted, serializeCategory, serializeGovernorate, serializePartner } from './reference.js';
import { partnerActive, refreshListingStatus, setRequestStatus, withRepo } from './shared.js';
import { verifyQr } from './requests.js';
import { SystemConfiguration } from '../patterns/system-configuration.js';
import { MedicineListingOccurrence } from '../patterns/abstraction-occurrence.js';
import { StatusEventBus } from '../patterns/status-observer.js';

// ===================================================================== review

export async function reviewQueue(ctx) {
  const pending = (await ctx.repo.findListings({ status: [L.PENDING_REVIEW] })).sort((a, b) =>
    (a.submittedAt ?? a.createdAt).localeCompare(b.submittedAt ?? b.createdAt),
  );
  const params = await ctx.repo.getParams();
  const now = ctx.clock.now().getTime();
  const out = [];
  for (const l of pending) {
    const s = await serializeListing(ctx, l, { mine: true });
    const deadline = Date.parse(l.submittedAt ?? l.createdAt) + params.reviewSlaHours * HOUR_MS;
    out.push({ ...s, donorId: l.donorId, slaDeadline: new Date(deadline).toISOString(), slaBreached: now > deadline });
  }
  return out;
}

/** FR-LST-06: approving is the ONLY way a listing becomes visible to seekers. */
export async function reviewListing(ctx, reviewer, listingId, { decision, checklist, note }) {
  let restrictedName = null;
  let done;
  try {
    done = await ctx.repo.tx(async (repo) => {
      const c = withRepo(ctx, repo);
      const l = await repo.getListing(listingId);
      if (!l) throw notFound('ERR_NOT_FOUND', 'Listing not found');
      if (l.status !== L.PENDING_REVIEW) throw conflict('ERR_LISTING_STATE', 'This listing is not waiting for review');
      if (l.donorId === reviewer.id) throw forbidden('ERR_OWN_LISTING', 'You cannot review your own listing');
      const patch = { reviewerId: reviewer.id, reviewedAt: ctx.clock.iso(), updatedAt: ctx.clock.iso(), reviewNote: note?.trim() || null };
      let template;
      if (decision === 'APPROVE') {
        const missing = REVIEW_CHECKLIST_KEYS.filter((k) => checklist?.[k] !== true);
        if (missing.length) throw unprocessable('ERR_CHECKLIST_INCOMPLETE', 'Complete every checklist item to approve', { missing });
        if (!DOSAGE_FORMS.includes(l.dosageForm)) throw unprocessable('ERR_DOSAGE_FORM_INVALID', 'Unsupported dosage form');
        if (!STORAGE_CONDITIONS.includes(l.storageCondition)) throw unprocessable('ERR_STORAGE_INVALID', 'Unsupported storage condition');
        if (!PACK_STATUSES.includes(l.packStatus)) throw unprocessable('ERR_PACK_STATUS_INVALID', 'Only sealed packs can be donated');
        if (l.quantity < 1) throw unprocessable('ERR_QUANTITY', 'Quantity must be at least 1');
        if ((await repo.listImages(listingId)).length < MIN_PHOTOS) {
          throw unprocessable('ERR_PHOTO_COUNT', `Upload at least ${MIN_PHOTOS} photos`);
        }
        const params = await SystemConfiguration.getInstance().getParameters(repo);
        if (!isRealDate(l.expiryDate)) throw unprocessable('ERR_EXPIRY_INVALID', 'Expiry date must be a real date (YYYY-MM-DD)');
        if (daysUntil(l.expiryDate, ctx.clock.now()) < params.minValidityDays) {
          throw unprocessable('ERR_EXPIRY_TOO_SOON', `Remaining validity must be at least ${params.minValidityDays} days`, {
            minValidityDays: params.minValidityDays,
          });
        }
        const catalog = l.catalogId ? await repo.getCatalogItem(l.catalogId) : null;
        const terms = await repo.listRestrictedTerms();
        if (new MedicineListingOccurrence(l, catalog).isRestricted(terms, isRestricted)) {
          restrictedName = l.nameEn;
          throw unprocessable('ERR_RESTRICTED_MEDICINE', 'This medicine cannot be shared on PillPal');
        }
        const partner = await repo.getPartner(l.partnerId);
        if (!partnerActive(partner, ctx.clock.now())) throw unprocessable('ERR_PARTNER_INVALID', 'Choose an active partner');
        patch.status = L.APPROVED;
        template = 'listing_approved';
      } else {
        if (!note?.trim()) throw unprocessable('ERR_NOTE_REQUIRED', 'A note is required');
        patch.status = decision === 'REJECT' ? L.REJECTED : L.INFO_REQUESTED;
        template = decision === 'REJECT' ? 'listing_rejected' : 'listing_info_requested';
      }
      const u = await repo.updateListing(listingId, patch);
      await repo.insertReview({
        id: newId(),
        listingId,
        reviewerId: reviewer.id,
        decision,
        chkIdentity: !!checklist?.medicineIdentity,
        chkExpiry: !!checklist?.expiry,
        chkPackaging: !!checklist?.packagingIntegrity,
        chkStorage: !!checklist?.storage,
        chkNotRestricted: !!checklist?.notRestricted,
        note: patch.reviewNote,
        createdAt: patch.reviewedAt,
      });
      await notify(c, l.donorId, template, listingParams(l, { note: patch.reviewNote }));
      await audit(c, reviewer, `LISTING_REVIEW_${decision}`, 'LISTING', listingId, { checklist: checklist ?? null });
      await StatusEventBus.getInstance().notifyObservers({
        entityType: 'LISTING', entityId: listingId, fromStatus: l.status, toStatus: patch.status, ctx: c,
      });
      return u;
    });
  } catch (err) {
    if (restrictedName) {
      await audit(ctx, reviewer, 'LISTING_BLOCKED_RESTRICTED', 'LISTING', listingId, { nameEn: restrictedName });
    }
    throw err;
  }
  return serializeListing(ctx, done, { mine: true });
}

export async function listReviewHistory(ctx, viewer, listingId = null) {
  if (listingId) {
    const l = await ctx.repo.getListing(listingId);
    if (!l) throw notFound('ERR_NOT_FOUND', 'Listing not found');
    const canView = [ROLES.REVIEWER, ROLES.ADMIN, ROLES.AUDITOR].includes(viewer.role) || l.donorId === viewer.id;
    if (!canView) throw forbidden();
  }
  const rows = await ctx.repo.listReviews(listingId ? { listingId } : { limit: 100 });
  const users = new Map((await ctx.repo.listUsers({})).map((u) => [u.id, u]));
  return rows.map((r) => ({
    id: r.id,
    listingId: r.listingId,
    reviewerId: r.reviewerId,
    reviewerName: users.get(r.reviewerId)?.name ?? 'Reviewer',
    decision: r.decision,
    checklist: {
      medicineIdentity: !!r.chkIdentity,
      expiry: !!r.chkExpiry,
      packagingIntegrity: !!r.chkPackaging,
      storage: !!r.chkStorage,
      notRestricted: !!r.chkNotRestricted,
    },
    note: r.note ?? null,
    createdAt: r.createdAt,
  }));
}

// ==================================================================== handover

async function lookup(ctx, staff, { code, qr }, kind) {
  let value = code;
  let expectedRequestId = null;
  if (qr) {
    const parsed = verifyQr(ctx, qr);
    if (!parsed) throw unprocessable('ERR_QR_INVALID', 'This QR code is not valid');
    if (parsed.kind !== kind) throw unprocessable('ERR_CODE_WRONG_KIND', 'This code is for a different step');
    value = parsed.code;
    expectedRequestId = parsed.requestId;
  }
  const hit = value ? await ctx.repo.findHandoverByCode(String(value).trim().toUpperCase()) : null;
  if (!hit) throw notFound('ERR_CODE_INVALID', 'Code not found');
  if (hit.kind !== kind) throw unprocessable('ERR_CODE_WRONG_KIND', 'This code is for a different step');
  const h = hit.handover;
  if (expectedRequestId && h.requestId !== expectedRequestId) {
    throw unprocessable('ERR_QR_INVALID', 'This QR code is not valid');
  }
  const r = await ctx.repo.getRequest(h.requestId);
  if (staff.role !== ROLES.ADMIN && staff.partnerId !== r.partnerId) {
    throw forbidden('ERR_WRONG_PARTNER', 'This handover belongs to another partner');
  }
  const used = kind === 'DROP' ? h.dropoffUsedAt : h.collectionUsedAt;
  if (used) throw conflict('ERR_CODE_USED', 'This code has already been used');
  if (Date.parse(h.codesExpireAt) < ctx.clock.now().getTime()) throw conflict('ERR_CODE_EXPIRED', 'This code has expired');
  return { h, r };
}

async function summary(ctx, r) {
  const l = await ctx.repo.getListing(r.listingId);
  return {
    requestId: r.id,
    status: r.status,
    quantity: r.quantity,
    listing: { id: l.id, nameEn: l.nameEn, nameAr: l.nameAr, strength: l.strength, dosageForm: l.dosageForm, expiryDate: l.expiryDate, batchNo: l.batchNo },
    rxRequired: l.rxRequired,
    prescriptionOnFile: !!r.prescriptionUri,
  };
}

/** Preview so the staff member can see what they are about to receive or release. */
export async function previewHandover(ctx, staff, body, kind) {
  const { r } = await lookup(ctx, staff, body, kind);
  return summary(ctx, r);
}

/** FR-HND-02/03: partner receives the medicine and records the inspection. */
export async function receiveHandover(ctx, staff, { code, qr, result, checklist, note }) {
  const out = await ctx.repo.tx(async (repo) => {
    const c = { ...ctx, repo };
    const { h, r } = await lookup(c, staff, { code, qr }, 'DROP');
    if (r.status !== R.AWAITING_DROPOFF) throw conflict('ERR_REQUEST_STATE', 'This request is not waiting for a drop-off');
    const listing = await repo.getListing(r.listingId);
    const now = ctx.clock.iso();

    if (result === 'ACCEPTED') {
      const missing = INSPECTION_CHECKLIST_KEYS.filter((k) => checklist?.[k] !== true);
      if (missing.length) throw unprocessable('ERR_CHECKLIST_INCOMPLETE', 'Complete every inspection item to accept', { missing });
    } else if (!note?.trim()) {
      throw unprocessable('ERR_NOTE_REQUIRED', 'A note is required when rejecting');
    }
    await repo.updateHandover(r.id, {
      dropoffUsedAt: now, // single use
      inspectionResult: result,
      inspectionChecklist: checklist ?? null,
      inspectionNote: note?.trim() || null,
      receivedStaffId: staff.id,
      receivedAt: now,
    });
    if (result === 'ACCEPTED') {
      const u = await setRequestStatus(c, r, R.READY_FOR_COLLECTION);
      await notify(c, r.seekerId, 'ready_for_collection', {
        ...listingParams(listing), partnerEn: (await repo.getPartner(r.partnerId)).nameEn, partnerAr: (await repo.getPartner(r.partnerId)).nameAr,
      });
      await audit(c, staff, 'HANDOVER_RECEIVED', 'REQUEST', r.id);
      return u;
    }
    // Rejected at inspection: the unreceived listing is pulled and unreceived requests are cancelled.
    // Requests already READY_FOR_COLLECTION passed their own inspection and remain valid for pickup.
    const u = await repo.updateRequest(r.id, { status: R.REJECTED_AT_INSPECTION, updatedAt: now });
    await repo.updateListing(listing.id, { status: L.REJECTED, reviewNote: note.trim(), updatedAt: now });
    for (const o of await repo.findRequests({ listingId: listing.id, status: CANCELLABLE_REQUEST })) {
      if (o.id === r.id) continue;
      await repo.updateRequest(o.id, { status: R.CANCELLED, cancelReason: 'listing_rejected', updatedAt: now });
      await notify(c, o.seekerId, 'request_cancelled', listingParams(listing));
    }
    await notify(c, listing.donorId, 'inspection_rejected', listingParams(listing));
    await notify(c, r.seekerId, 'inspection_rejected', listingParams(listing));
    await audit(c, staff, 'HANDOVER_REJECTED', 'REQUEST', r.id, { note });
    return u;
  });
  return { requestId: out.id, status: out.status };
}

/** FR-HND-04: partner releases the medicine to the seeker after verifying the collection code, identity and Rx. */
export async function releaseHandover(ctx, staff, { code, qr, identityChecked, prescriptionVerified }) {
  const out = await ctx.repo.tx(async (repo) => {
    const c = { ...ctx, repo };
    const { r } = await lookup(c, staff, { code, qr }, 'COLLECT');
    if (r.status !== R.READY_FOR_COLLECTION) throw conflict('ERR_REQUEST_STATE', 'This request is not ready for collection');
    const listing = await repo.getListing(r.listingId);
    if (identityChecked === false) {
      throw unprocessable('ERR_IDENTITY_CHECK_REQUIRED', 'Confirm seeker identity before releasing medicine');
    }
    if (listing.rxRequired && prescriptionVerified === false) {
      throw unprocessable('ERR_RX_VERIFICATION_REQUIRED', 'Verify prescription before releasing an Rx medicine');
    }
    const now = ctx.clock.iso();
    const idOk = identityChecked ?? true;
    const rxOk = listing.rxRequired ? (prescriptionVerified ?? true) : (prescriptionVerified ?? null);
    await repo.updateHandover(r.id, {
      collectionUsedAt: now,
      releasedStaffId: staff.id,
      releasedAt: now,
      identityChecked: idOk,
      prescriptionVerified: rxOk,
    });
    const u = await setRequestStatus(c, r, R.COMPLETED);
    await notify(c, r.seekerId, 'handover_completed', listingParams(listing));
    await notify(c, listing.donorId, 'handover_completed', listingParams(listing));
    await audit(c, staff, 'HANDOVER_RELEASED', 'REQUEST', r.id, { identityChecked: idOk, prescriptionVerified: rxOk });
    await StatusEventBus.getInstance().notifyObservers({
      entityType: 'HANDOVER', entityId: r.id, fromStatus: R.READY_FOR_COLLECTION, toStatus: R.COMPLETED, ctx: c,
    });
    return u;
  });
  return { requestId: out.id, status: out.status };
}

/** FR-HND-05: record return to donor or safe disposal for uncollected medicines at partner. */
export async function recordDisposition(ctx, staff, requestId, { action, note }) {
  const out = await ctx.repo.tx(async (repo) => {
    const c = withRepo(ctx, repo);
    const r = await repo.getRequest(requestId);
    if (!r) throw notFound('ERR_NOT_FOUND', 'Request not found');
    if (staff.role !== ROLES.ADMIN && staff.partnerId !== r.partnerId) {
      throw forbidden('ERR_WRONG_PARTNER', 'This handover belongs to another partner');
    }
    if (r.status !== R.READY_FOR_COLLECTION) {
      throw conflict('ERR_REQUEST_STATE', 'Disposition applies only to received uncollected handovers');
    }
    const h = await repo.getHandover(requestId);
    if (!h || h.collectionUsedAt) throw conflict('ERR_CODE_USED', 'Handover has already been finalized');
    const listing = await repo.getListing(r.listingId);
    const now = ctx.clock.iso();

    await repo.updateHandover(requestId, {
      collectionUsedAt: now,
      needsDisposition: false,
      disposition: action,
      dispositionNote: note.trim(),
      dispositionBy: staff.id,
      dispositionAt: now,
    });
    const u = await repo.updateRequest(requestId, {
      status: R.EXPIRED,
      cancelReason: action.toLowerCase(),
      updatedAt: now,
    });
    const remainingQty = Math.max(0, listing.quantity - r.quantity);
    await repo.updateListing(listing.id, {
      quantity: remainingQty,
      ...(remainingQty === 0 ? { status: L.EXPIRED } : {}),
      updatedAt: now,
    });
    await refreshListingStatus(c, listing.id);
    const dispositionLabel = action === 'RETURNED_TO_DONOR' ? 'returned to donor' : 'safely disposed';
    const dispositionLabelAr = action === 'RETURNED_TO_DONOR' ? 'أُعيد للمتبرع' : 'تم إتلافه بأمان';
    await notify(c, listing.donorId, 'handover_disposition', { ...listingParams(listing), dispositionLabel, dispositionLabelAr });
    await audit(c, staff, 'HANDOVER_DISPOSITION', 'REQUEST', requestId, { action, note: note.trim() });
    await StatusEventBus.getInstance().notifyObservers({
      entityType: 'HANDOVER', entityId: requestId, fromStatus: R.READY_FOR_COLLECTION, toStatus: action, ctx: c,
    });
    return u;
  });
  return { requestId: out.id, status: out.status, disposition: action };
}

/** Partner dashboard: what is expected / waiting at this partner. */
export async function partnerWorklist(ctx, staff) {
  const partnerId = staff.role === ROLES.ADMIN ? undefined : staff.partnerId;
  const reqs = await ctx.repo.findRequests({ partnerId, status: [R.AWAITING_DROPOFF, R.READY_FOR_COLLECTION] });
  const out = [];
  for (const r of reqs) {
    const h = await ctx.repo.getHandover(r.id);
    out.push({ ...(await summary(ctx, r)), partnerId: r.partnerId, codesExpireAt: h?.codesExpireAt ?? null, needsDisposition: !!h?.needsDisposition });
  }
  return out;
}

const adminPartnerView = (p) => ({
  ...serializePartner(p),
  lat: p.lat,
  lng: p.lng,
  licenseNo: p.licenseNo,
  licenseExpiry: p.licenseExpiry,
  status: p.status,
  licenseStatus: p.licenseStatus ?? 'VERIFIED',
  licenseVerifiedAt: p.licenseVerifiedAt ?? null,
  licenseVerifiedBy: p.licenseVerifiedBy ?? null,
  licenseNote: p.licenseNote ?? null,
});

export async function listPartnersForAdmin(ctx) {
  return (await ctx.repo.listPartners()).map(adminPartnerView);
}

export async function createPartner(ctx, admin, body) {
  const gov = await ctx.repo.getGovernorate(body.governorateId);
  if (!gov) throw unprocessable('ERR_GOVERNORATE_INVALID', 'Unknown governorate');
  if (!isRealDate(body.licenseExpiry)) throw unprocessable('ERR_EXPIRY_INVALID', 'Invalid license expiry date');

  if (body.staffAccount) {
    if (!MOBILE_RE.test(body.staffAccount.mobile)) throw unprocessable('ERR_MOBILE_INVALID', 'Enter a valid Egyptian mobile (01XXXXXXXXX)');
    if (!isStrongPassword(body.staffAccount.password)) throw unprocessable('ERR_PASSWORD_WEAK', 'Password needs 8+ characters with letters and digits');
    if (await ctx.repo.findUserByMobile(body.staffAccount.mobile)) {
      throw conflict('ERR_MOBILE_EXISTS', 'An account with this mobile number already exists');
    }
  }

  const now = ctx.clock.iso();
  const today = now.slice(0, 10);
  const verifyNow = body.verifyLicense === true;
  if (verifyNow && body.licenseExpiry < today) {
    throw unprocessable('ERR_LICENSE_EXPIRED', 'Cannot verify an expired license');
  }

  const id = body.id ?? `p_${newId().slice(0, 8)}`;
  if (await ctx.repo.getPartner(id)) throw conflict('ERR_CONFLICT', 'Partner id already exists');

  const partnerRec = {
    id,
    type: body.type,
    nameEn: body.nameEn.trim(),
    nameAr: body.nameAr.trim(),
    addressEn: body.addressEn.trim(),
    addressAr: body.addressAr.trim(),
    governorateId: gov.id,
    licenseNo: body.licenseNo.trim(),
    licenseExpiry: body.licenseExpiry,
    lat: body.lat ?? gov.lat,
    lng: body.lng ?? gov.lng,
    workingHours: body.workingHours.trim(),
    status: body.status ?? 'ACTIVE',
    licenseStatus: verifyNow ? 'VERIFIED' : 'PENDING',
    licenseVerifiedAt: verifyNow ? now : null,
    licenseVerifiedBy: verifyNow ? admin.id : null,
    licenseNote: body.licenseNote?.trim() || null,
  };

  const staffHash = body.staffAccount ? await bcrypt.hash(body.staffAccount.password, ctx.config.bcryptCost) : null;
  let staffUser = null;

  await ctx.repo.tx(async (repo) => {
    const c = withRepo(ctx, repo);
    await repo.putPartner(partnerRec);
    if (body.staffAccount) {
      const email = body.staffAccount.email ? body.staffAccount.email.trim().toLowerCase() : null;
      if (email && (await repo.findUserByEmail(email))) throw conflict('ERR_EMAIL_EXISTS', 'This email is already in use');
      staffUser = await repo.insertUser({
        id: newId(),
        name: body.staffAccount.name.trim(),
        mobile: body.staffAccount.mobile,
        email,
        passwordHash: staffHash,
        role: ROLES.PARTNER_STAFF,
        governorateId: gov.id,
        area: null,
        language: 'en',
        verificationLevel: 1,
        status: 'ACTIVE',
        blockReason: null,
        partnerId: partnerRec.id,
        tokenVersion: 0,
        policyVersion: POLICY_VERSION,
        policyAcceptedAt: now,
        createdAt: now,
        updatedAt: now,
      });
      await repo.setPrefs(staffUser.id, { push: true, sms: true, email: false });
    }
    await audit(c, admin, 'PARTNER_CREATED', 'PARTNER', partnerRec.id, {
      licenseStatus: partnerRec.licenseStatus,
      staffCreated: !!staffUser,
    });
  });

  const saved = await ctx.repo.getPartner(partnerRec.id);
  return {
    ...adminPartnerView(saved),
    ...(staffUser ? { staffAccount: serializeUser(staffUser) } : {}),
  };
}

export async function updatePartner(ctx, admin, partnerId, body) {
  const cur = await ctx.repo.getPartner(partnerId);
  if (!cur) throw notFound('ERR_NOT_FOUND', 'Partner not found');
  if (body.governorateId !== undefined && !(await ctx.repo.getGovernorate(body.governorateId))) {
    throw unprocessable('ERR_GOVERNORATE_INVALID', 'Unknown governorate');
  }
  if (body.licenseExpiry !== undefined && !isRealDate(body.licenseExpiry)) {
    throw unprocessable('ERR_EXPIRY_INVALID', 'Invalid license expiry date');
  }
  const updated = await ctx.repo.updatePartner(partnerId, body);
  await audit(ctx, admin, 'PARTNER_UPDATED', 'PARTNER', partnerId, { fields: Object.keys(body) });
  return adminPartnerView(updated);
}

export async function verifyPartnerLicense(ctx, admin, partnerId, { decision, licenseNo, licenseExpiry, note }) {
  const cur = await ctx.repo.getPartner(partnerId);
  if (!cur) throw notFound('ERR_NOT_FOUND', 'Partner not found');
  const nextExpiry = licenseExpiry ?? cur.licenseExpiry;
  if (!isRealDate(nextExpiry)) throw unprocessable('ERR_EXPIRY_INVALID', 'Invalid license expiry date');
  const now = ctx.clock.iso();
  const today = now.slice(0, 10);
  if (decision === 'VERIFIED' && nextExpiry < today) {
    throw unprocessable('ERR_LICENSE_EXPIRED', 'Cannot verify an expired license');
  }
  if (decision === 'REJECTED' && !note?.trim()) {
    throw unprocessable('ERR_NOTE_REQUIRED', 'A reason note is required when rejecting a license');
  }
  const updated = await ctx.repo.updatePartner(partnerId, {
    ...(licenseNo ? { licenseNo: licenseNo.trim() } : {}),
    licenseExpiry: nextExpiry,
    licenseStatus: decision,
    status: decision === 'VERIFIED' ? 'ACTIVE' : 'INACTIVE',
    licenseVerifiedAt: now,
    licenseVerifiedBy: admin.id,
    licenseNote: note?.trim() || null,
  });
  await audit(ctx, admin, 'PARTNER_LICENSE_VERIFIED', 'PARTNER', partnerId, { decision, note: note?.trim() || null });
  return adminPartnerView(updated);
}

export async function getOwnPartner(ctx, staff) {
  if (!staff.partnerId) throw forbidden('ERR_FORBIDDEN', 'No partner associated with this account');
  const p = await ctx.repo.getPartner(staff.partnerId);
  if (!p) throw notFound('ERR_NOT_FOUND', 'Partner not found');
  return adminPartnerView(p);
}

export async function updateOwnPartner(ctx, staff, body) {
  if (!staff.partnerId) throw forbidden('ERR_FORBIDDEN', 'No partner associated with this account');
  const p = await ctx.repo.getPartner(staff.partnerId);
  if (!p) throw notFound('ERR_NOT_FOUND', 'Partner not found');
  const updated = await ctx.repo.updatePartner(p.id, body);
  await audit(ctx, staff, 'PARTNER_PROFILE_UPDATED', 'PARTNER', p.id, { fields: Object.keys(body) });
  return adminPartnerView(updated);
}

// ======================================================================= admin

export async function dashboard(ctx) {
  const [listings, requests, users, reports] = await Promise.all([
    ctx.repo.findListings({}), ctx.repo.findRequests({}), ctx.repo.listUsers({}), ctx.repo.listReports(),
  ]);
  const count = (arr, key) => arr.reduce((m, x) => ({ ...m, [x[key]]: (m[x[key]] ?? 0) + 1 }), {});
  return {
    users: users.filter((u) => u.status === 'ACTIVE').length,
    usersByStatus: count(users, 'status'),
    listingsByStatus: count(listings, 'status'),
    requestsByStatus: count(requests, 'status'),
    openReports: reports.filter((r) => r.status === 'OPEN').length,
    completedHandovers: requests.filter((r) => r.status === R.COMPLETED).length,
    observerMetrics: StatusEventBus.getInstance().metrics.snapshot(),
  };
}

export async function getParams(ctx) {
  return SystemConfiguration.getInstance().getParameters(ctx.repo);
}

/** FR-ADM-02: effective immediately, every change audited (via Singleton). */
export async function setParams(ctx, admin, patch) {
  return SystemConfiguration.getInstance().updateParameter(ctx, admin, patch);
}

export async function listUsersForAdmin(ctx, { role, status, q } = {}) {
  const users = await ctx.repo.listUsers({ role, status });
  const needle = q?.trim().toLowerCase();
  return users
    .filter((u) => !needle || [u.name, u.mobile, u.email, u.id].some((v) => String(v ?? '').toLowerCase().includes(needle)))
    .map((u) => ({
      ...serializeUser(u),
      status: u.status,
      blockReason: u.blockReason ?? null,
      partnerId: u.partnerId ?? null,
      verificationLevel: u.verificationLevel ?? 0,
      createdAt: u.createdAt,
      updatedAt: u.updatedAt ?? u.createdAt,
    }));
}

export async function createUserByAdmin(ctx, admin, body) {
  if (!MOBILE_RE.test(body.mobile)) throw unprocessable('ERR_MOBILE_INVALID', 'Enter a valid Egyptian mobile (01XXXXXXXXX)');
  if (!isStrongPassword(body.password)) throw unprocessable('ERR_PASSWORD_WEAK', 'Password needs 8+ characters with letters and digits');
  if (await ctx.repo.findUserByMobile(body.mobile)) throw conflict('ERR_MOBILE_EXISTS', 'An account with this mobile number already exists');
  const email = body.email ? body.email.trim().toLowerCase() : null;
  if (email && !EMAIL_RE.test(email)) throw unprocessable('ERR_EMAIL_INVALID', 'Enter a valid email address');
  if (email && (await ctx.repo.findUserByEmail(email))) throw conflict('ERR_EMAIL_EXISTS', 'This email is already in use');
  if (body.role === ROLES.PARTNER_STAFF) {
    if (!body.partnerId || !(await ctx.repo.getPartner(body.partnerId))) {
      throw unprocessable('ERR_PARTNER_INVALID', 'Choose a valid partner for PARTNER_STAFF');
    }
  }
  const govId = body.governorateId ?? 1;
  if (!(await ctx.repo.getGovernorate(govId))) throw unprocessable('ERR_GOVERNORATE_INVALID', 'Unknown governorate');

  const now = ctx.clock.iso();
  const hash = await bcrypt.hash(body.password, ctx.config.bcryptCost);
  const created = await ctx.repo.tx(async (repo) => {
    const u = await repo.insertUser({
      id: newId(),
      name: body.name.trim(),
      mobile: body.mobile,
      email,
      passwordHash: hash,
      role: body.role,
      governorateId: govId,
      area: body.area?.trim() || null,
      language: 'en',
      verificationLevel: body.role === ROLES.MEMBER ? 0 : 1,
      status: 'ACTIVE',
      blockReason: null,
      partnerId: body.role === ROLES.PARTNER_STAFF ? body.partnerId : null,
      tokenVersion: 0,
      policyVersion: POLICY_VERSION,
      policyAcceptedAt: now,
      createdAt: now,
      updatedAt: now,
    });
    await repo.setPrefs(u.id, { push: true, sms: true, email: false });
    await audit(withRepo(ctx, repo), admin, 'ADMIN_USER_CREATED', 'USER', u.id, { role: u.role });
    return u;
  });
  return { ...serializeUser(created), status: created.status, partnerId: created.partnerId ?? null };
}

export async function updateUserStatus(ctx, admin, userId, { status, reason }) {
  if (userId === admin.id && status !== 'ACTIVE') {
    throw forbidden('ERR_FORBIDDEN', 'You cannot suspend or block your own account');
  }
  if ((status === 'SUSPENDED' || status === 'BLOCKED') && !reason?.trim()) {
    throw unprocessable('ERR_NOTE_REQUIRED', 'A reason is required when suspending or blocking a user');
  }
  const updated = await ctx.repo.tx(async (repo) => {
    const c = withRepo(ctx, repo);
    const u = await repo.getUser(userId);
    if (!u) throw notFound('ERR_NOT_FOUND', 'User not found');
    if (u.status === 'DELETED') throw conflict('ERR_USER_DELETED', 'Deleted accounts cannot be modified');
    const now = ctx.clock.iso();
    const next = await repo.updateUser(userId, {
      status,
      blockReason: status === 'ACTIVE' ? null : reason.trim(),
      updatedAt: now,
      ...(status !== 'ACTIVE' ? { tokenVersion: (u.tokenVersion ?? 0) + 1 } : {}),
    });
    if (status !== 'ACTIVE') {
      await repo.revokeAllRefresh(userId, now);
    }
    await notify(c, userId, 'account_status_changed', { status, reason: reason?.trim() || null }, { mandatory: true });
    await audit(c, admin, 'USER_STATUS_CHANGED', 'USER', userId, { from: u.status, to: status, reason: reason?.trim() || null });
    return next;
  });
  return {
    ...serializeUser(updated),
    status: updated.status,
    blockReason: updated.blockReason ?? null,
    partnerId: updated.partnerId ?? null,
  };
}

export async function createCategory(ctx, admin, body) {
  const existing = await ctx.repo.listCategories();
  const nextId = body.id ?? (existing.reduce((m, c) => Math.max(m, c.id), 0) + 1);
  if (await ctx.repo.getCategory(nextId)) throw conflict('ERR_CONFLICT', 'Category id already exists');
  const rec = { id: nextId, nameEn: body.nameEn.trim(), nameAr: body.nameAr.trim() };
  await ctx.repo.putCategory(rec);
  await audit(ctx, admin, 'CATEGORY_CREATED', 'CATEGORY', String(rec.id), rec);
  return serializeCategory(rec);
}

export async function updateCategory(ctx, admin, id, body) {
  const cat = await ctx.repo.getCategory(id);
  if (!cat) throw notFound('ERR_NOT_FOUND', 'Category not found');
  const updated = await ctx.repo.updateCategory(id, body);
  await audit(ctx, admin, 'CATEGORY_UPDATED', 'CATEGORY', String(id), body);
  return serializeCategory(updated);
}

export async function listCatalogForAdmin(ctx) {
  return ctx.repo.listCatalog();
}

export async function createCatalogItem(ctx, admin, body) {
  if (body.categoryId !== undefined && body.categoryId !== null && !(await ctx.repo.getCategory(body.categoryId))) {
    throw unprocessable('ERR_CATEGORY_INVALID', 'Unknown category');
  }
  const id = body.id ?? `c_${newId().slice(0, 8)}`;
  if (await ctx.repo.getCatalogItem(id)) throw conflict('ERR_CONFLICT', 'Catalog id already exists');
  const rec = {
    id,
    nameEn: body.nameEn.trim(),
    nameAr: body.nameAr.trim(),
    activeIngredient: body.activeIngredient.trim(),
    strength: body.strength.trim(),
    dosageForm: body.dosageForm,
    category: null,
    categoryId: body.categoryId ?? null,
    rxRequired: !!body.rxRequired,
    restricted: !!body.restricted,
    restrictionReason: body.restrictionReason?.trim() || null,
    active: body.active !== false,
  };
  await ctx.repo.putCatalogItem(rec);
  await audit(ctx, admin, 'CATALOG_CREATED', 'CATALOG', rec.id, { restricted: rec.restricted });
  return ctx.repo.getCatalogItem(rec.id);
}

export async function updateCatalogItem(ctx, admin, id, body) {
  const cur = await ctx.repo.getCatalogItem(id);
  if (!cur) throw notFound('ERR_NOT_FOUND', 'Catalog item not found');
  if (body.categoryId !== undefined && body.categoryId !== null && !(await ctx.repo.getCategory(body.categoryId))) {
    throw unprocessable('ERR_CATEGORY_INVALID', 'Unknown category');
  }
  const updated = await ctx.repo.updateCatalogItem(id, {
    ...body,
    ...(body.restrictionReason !== undefined ? { restrictionReason: body.restrictionReason?.trim() || null } : {}),
  });
  await audit(ctx, admin, 'CATALOG_UPDATED', 'CATALOG', id, { fields: Object.keys(body) });
  return updated;
}

export async function createGovernorate(ctx, admin, body) {
  const existing = await ctx.repo.listGovernorates();
  const nextId = body.id ?? (existing.reduce((m, g) => Math.max(m, g.id), 0) + 1);
  if (await ctx.repo.getGovernorate(nextId)) throw conflict('ERR_CONFLICT', 'Governorate id already exists');
  const rec = { id: nextId, nameEn: body.nameEn.trim(), nameAr: body.nameAr.trim(), lat: body.lat, lng: body.lng };
  await ctx.repo.putGovernorate(rec);
  await audit(ctx, admin, 'GOVERNORATE_CREATED', 'GOVERNORATE', String(rec.id), rec);
  return serializeGovernorate(rec);
}

export async function updateGovernorate(ctx, admin, id, body) {
  const cur = await ctx.repo.getGovernorate(id);
  if (!cur) throw notFound('ERR_NOT_FOUND', 'Governorate not found');
  const updated = await ctx.repo.updateGovernorate(id, body);
  await audit(ctx, admin, 'GOVERNORATE_UPDATED', 'GOVERNORATE', String(id), body);
  return serializeGovernorate(updated);
}

export async function resolveReport(ctx, admin, reportId, { status, resolutionNote }) {
  const updated = await ctx.repo.tx(async (repo) => {
    const c = withRepo(ctx, repo);
    const cur = await repo.getReport(reportId);
    if (!cur) throw notFound('ERR_NOT_FOUND', 'Report not found');
    const now = ctx.clock.iso();
    const u = await repo.updateReport(reportId, {
      status,
      resolutionNote: resolutionNote.trim(),
      resolvedBy: admin.id,
      resolvedAt: now,
    });
    await notify(c, cur.reporterId, 'report_resolved', { status, note: resolutionNote.trim() });
    await audit(c, admin, 'REPORT_UPDATED', 'REPORT', reportId, { status });
    return u;
  });
  return updated;
}

export async function listRestricted(ctx) {
  return ctx.repo.listRestrictedTerms();
}

export async function addRestricted(ctx, admin, term) {
  const t = term.trim().toLowerCase();
  if (!t) throw unprocessable('ERR_FIELD_REQUIRED', 'term is required');
  await ctx.repo.addRestrictedTerm(t);
  await audit(ctx, admin, 'RESTRICTED_TERM_ADDED', 'RESTRICTED', t);
  return ctx.repo.listRestrictedTerms();
}

export async function removeRestricted(ctx, admin, term) {
  const t = term.trim().toLowerCase();
  if (!(await ctx.repo.removeRestrictedTerm(t))) throw notFound('ERR_NOT_FOUND', 'Term not found');
  await audit(ctx, admin, 'RESTRICTED_TERM_REMOVED', 'RESTRICTED', t);
  return ctx.repo.listRestrictedTerms();
}

export async function listAudit(ctx, q) {
  return ctx.repo.listAudit({ limit: q.limit ?? 100, action: q.action, objectId: q.objectId });
}

export async function listReports(ctx) {
  return (await ctx.repo.listReports()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// ================================================================= scheduled job

/**
 * FR-EXP-01/02 + FR-REQ-03 + FR-HND-01/05. Safe to run repeatedly (idempotent).
 * Called on a timer by the server; tests call it after advancing the clock.
 */
export async function runExpiryJob(ctx) {
  const system = { id: null, role: 'SYSTEM', ip: 'job' };
  const params = await SystemConfiguration.getInstance().getParameters(ctx.repo);
  const now = ctx.clock.now();
  const nowIso = now.toISOString();
  const result = { requestsExpired: 0, listingsUnpublished: 0, codesExpired: 0, flaggedForDisposition: 0 };

  // 48 h donor response window
  for (const r of await ctx.repo.findRequests({ status: [R.SUBMITTED], respondByBefore: nowIso })) {
    await ctx.repo.tx(async (repo) => {
      const c = { ...ctx, repo };
      const cur = await repo.getRequest(r.id);
      if (cur.status !== R.SUBMITTED) return;
      const l = await repo.getListing(cur.listingId);
      await setRequestStatus(c, cur, R.EXPIRED);
      await notify(c, cur.seekerId, 'request_expired', listingParams(l));
      await notify(c, l.donorId, 'request_expired', listingParams(l));
      await audit(c, system, 'REQUEST_EXPIRED', 'REQUEST', cur.id);
    });
    result.requestsExpired++;
  }

  // Drop-off code (7 days) never used -> request expires, stock goes back on sale
  for (const r of await ctx.repo.findRequests({ status: [R.AWAITING_DROPOFF] })) {
    const h = await ctx.repo.getHandover(r.id);
    if (!h || Date.parse(h.codesExpireAt) >= now.getTime()) continue;
    await ctx.repo.tx(async (repo) => {
      const c = { ...ctx, repo };
      const l = await repo.getListing(r.listingId);
      await setRequestStatus(c, r, R.EXPIRED);
      await notify(c, r.seekerId, 'request_expired', listingParams(l));
      await notify(c, l.donorId, 'request_expired', listingParams(l));
      await audit(c, system, 'DROPOFF_CODE_EXPIRED', 'REQUEST', r.id);
    });
    result.codesExpired++;
  }

  // Medicine uncollected beyond the holding period -> flag for disposition (FR-HND-05)
  for (const r of await ctx.repo.findRequests({ status: [R.READY_FOR_COLLECTION] })) {
    const flagged = await ctx.repo.tx(async (repo) => {
      const cur = await repo.getRequest(r.id);
      if (!cur || cur.status !== R.READY_FOR_COLLECTION) return false;
      const h = await repo.getHandover(r.id);
      if (!h || h.needsDisposition || !h.receivedAt || now.getTime() - Date.parse(h.receivedAt) <= params.holdingDays * DAY_MS) {
        return false;
      }
      await repo.updateHandover(r.id, { needsDisposition: true });
      await audit(withRepo(ctx, repo), system, 'DISPOSITION_FLAGGED', 'REQUEST', r.id);
      return true;
    });
    if (flagged) result.flaggedForDisposition++;
  }

  // Listings under the minimum validity are unpublished and their pending requests cancelled (FR-EXP-01/02)
  for (const l of await ctx.repo.findListings({ status: [L.APPROVED, L.PENDING_REVIEW, L.INFO_REQUESTED] })) {
    if (daysUntil(l.expiryDate, now) >= params.minValidityDays) continue;
    await ctx.repo.tx(async (repo) => {
      const c = { ...ctx, repo };
      await repo.updateListing(l.id, { status: L.UNPUBLISHED, updatedAt: nowIso });
      for (const r of await repo.findRequests({ listingId: l.id, status: [R.SUBMITTED] })) {
        await repo.updateRequest(r.id, { status: R.CANCELLED, cancelReason: 'listing_unpublished', updatedAt: nowIso });
        await notify(c, r.seekerId, 'request_cancelled', listingParams(l));
      }
      await notify(c, l.donorId, 'listing_unpublished', listingParams(l));
      await audit(c, system, 'LISTING_UNPUBLISHED', 'LISTING', l.id);
    });
    result.listingsUnpublished++;
  }
  return result;
}

// ====================================================================== demo

/**
 * Demo only (config.enableDemo): plays the reviewer and partner portals for the caller's own
 * data, exactly like "Simulate next step" in the app. Same state transitions as the real flow.
 */
export async function demoAdvance(ctx, user) {
  if (ctx.config?.isProd || !ctx.config?.enableDemo || process.env.NODE_ENV === 'production') {
    throw forbidden('ERR_DEMO_DISABLED', 'Demo mode is disabled in production');
  }
  const system = { id: null, role: 'SYSTEM', ip: 'demo' };
  for (const l of await ctx.repo.findListings({ donorId: user.id, status: [L.PENDING_REVIEW] })) {
    await ctx.repo.updateListing(l.id, { status: L.APPROVED, reviewedAt: ctx.clock.iso(), updatedAt: ctx.clock.iso() });
    await notify(ctx, user.id, 'listing_approved', listingParams(l));
    await audit(ctx, system, 'DEMO_LISTING_APPROVED', 'LISTING', l.id);
  }
  const mine = await ctx.repo.findListings({ donorId: user.id });
  const asSeeker = await ctx.repo.findRequests({ seekerId: user.id, status: ACTIVE_REQUEST });
  const asDonor = mine.length ? await ctx.repo.findRequests({ listingIds: mine.map((l) => l.id), status: ACTIVE_REQUEST }) : [];
  for (const r of [...asSeeker, ...asDonor]) {
    const l = await ctx.repo.getListing(r.listingId);
    const partner = await ctx.repo.getPartner(r.partnerId);
    const pp = { partnerEn: partner.nameEn, partnerAr: partner.nameAr };
    if (r.status === R.SUBMITTED && r.seekerId === user.id) {
      await repoAccept(ctx, r, l);
    } else if (r.status === R.AWAITING_DROPOFF) {
      await setRequestStatus(ctx, r, R.READY_FOR_COLLECTION);
      await ctx.repo.updateHandover(r.id, { dropoffUsedAt: ctx.clock.iso(), receivedAt: ctx.clock.iso(), inspectionResult: 'ACCEPTED' });
      await notify(ctx, r.seekerId, 'ready_for_collection', { ...listingParams(l), ...pp });
    } else if (r.status === R.READY_FOR_COLLECTION) {
      await ctx.repo.updateHandover(r.id, { collectionUsedAt: ctx.clock.iso(), releasedAt: ctx.clock.iso() });
      await setRequestStatus(ctx, r, R.COMPLETED);
      await notify(ctx, r.seekerId, 'handover_completed', listingParams(l));
      await notify(ctx, l.donorId, 'handover_completed', listingParams(l));
    }
  }
}

async function repoAccept(ctx, r, l) {
  const params = await ctx.repo.getParams();
  const code = async () => {
    for (;;) {
      const c = randomCode(6);
      if (!(await ctx.repo.findHandoverByCode(c))) return c;
    }
  };
  await ctx.repo.insertHandover({
    requestId: r.id, dropoffCode: await code(), collectionCode: await code(),
    codesExpireAt: new Date(ctx.clock.now().getTime() + params.codeValidityDays * DAY_MS).toISOString(),
    dropoffUsedAt: null, collectionUsedAt: null, inspectionResult: null, inspectionChecklist: null, inspectionNote: null,
    receivedStaffId: null, receivedAt: null, releasedStaffId: null, releasedAt: null, needsDisposition: false, disposition: null,
  });
  await setRequestStatus(ctx, r, R.AWAITING_DROPOFF);
  await notify(ctx, r.seekerId, 'request_accepted_seeker', listingParams(l));
}
