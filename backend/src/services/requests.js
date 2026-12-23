import { ACTIVE_REQUEST, CANCELLABLE_REQUEST, L, R, ROLES } from '../constants.js';
import { conflict, forbidden, notFound, unprocessable } from '../errors.js';
import { processImage } from '../files.js';
import { HOUR_MS, DAY_MS, hmac, newId, randomCode, safeEqual, sha256 } from '../util.js';
import { audit } from './audit.js';
import { listingParams, notify } from './notifications.js';
import { serializePartner } from './reference.js';
import { partnerActive, setRequestStatus, takenQty } from './shared.js';
import { SystemConfiguration } from '../patterns/system-configuration.js';
import { StatusEventBus } from '../patterns/status-observer.js';

export const CANCEL_REASONS = ['reason_changed_mind', 'reason_found_other', 'reason_cant_reach', 'reason_other'];

// ------------------------------------------------------------------- codes

/** Signed QR payload so a screenshot of a guessed code cannot be forged (open question 1 in the contract). */
export function qrPayload(ctx, kind, requestId, code) {
  const secret = ctx.config.qrSecret ?? ctx.config.jwtSecret;
  const body = `PILLPAL|${kind}|${requestId}|${code}`;
  return `${body}|${hmac(secret, body).slice(0, 16)}`;
}

export function verifyQr(ctx, payload) {
  const parts = String(payload).split('|');
  if (parts.length !== 5 || parts[0] !== 'PILLPAL') return null;
  const [, kind, requestId, code, sig] = parts;
  const secret = ctx.config.qrSecret ?? ctx.config.jwtSecret;
  const expected = hmac(secret, `PILLPAL|${kind}|${requestId}|${code}`).slice(0, 16);
  return safeEqual(sig, expected) ? { kind, requestId, code } : null;
}

async function uniqueCode(repo) {
  for (;;) {
    const code = randomCode(6);
    if (!(await repo.findHandoverByCode(code))) return code;
  }
}

// -------------------------------------------------------------- serializing

const anonymousLabel = (id) => `#${String(parseInt(sha256(id).slice(0, 6), 16) % 10000).padStart(4, '0')}`;

export async function serializeRequest(ctx, r, viewer, cache = {}) {
  const listing = cache.listings?.get(r.listingId) ?? (await ctx.repo.getListing(r.listingId));
  const partner = cache.partners?.get(r.partnerId) ?? (await ctx.repo.getPartner(r.partnerId));
  const handover = await ctx.repo.getHandover(r.id);
  const isDonor = viewer.id === listing?.donorId;
  const isSeeker = viewer.id === r.seekerId;

  let code = null;
  let codeKind = null;
  let qr = null;
  if (handover && !handover.codesInvalid) {
    // Donor needs the drop-off code until the partner scans it; seeker gets the collection code once the stock is at the partner.
    if (isDonor && !handover.dropoffUsedAt && r.status === R.AWAITING_DROPOFF) {
      [code, codeKind] = [handover.dropoffCode, 'DROP'];
    } else if (isSeeker && r.status === R.READY_FOR_COLLECTION) {
      [code, codeKind] = [handover.collectionCode, 'COLLECT'];
    }
    if (code) qr = qrPayload(ctx, codeKind, r.id, code);
  }
  return {
    id: r.id,
    listingId: r.listingId,
    quantity: r.quantity,
    partnerId: r.partnerId,
    partner: partner ? serializePartner(partner) : null,
    status: r.status,
    createdAt: r.createdAt,
    respondBy: r.respondBy,
    incoming: isDonor && !isSeeker,
    otherParty: isDonor ? `Seeker ${anonymousLabel(r.seekerId)}` : 'Donor',
    code,
    codeKind,
    qr,
    codeExpiresAt: code ? handover.codesExpireAt : null,
    hasPrescription: !!r.prescriptionUri,
    cancelReason: r.cancelReason ?? null,
    identityChecked: handover?.identityChecked ?? false,
    prescriptionVerified: handover?.prescriptionVerified ?? null,
    inspectionResult: handover?.inspectionResult ?? null,
    inspectionNote: handover?.inspectionNote ?? null,
    disposition: handover?.disposition ?? null,
    listing: listing && {
      id: listing.id,
      nameEn: listing.nameEn,
      nameAr: listing.nameAr,
      strength: listing.strength,
      dosageForm: listing.dosageForm,
      expiryDate: listing.expiryDate,
      rxRequired: listing.rxRequired,
      area: listing.area,
      governorateId: listing.governorateId,
    },
  };
}

// ------------------------------------------------------------------ create

export async function createRequest(ctx, user, body, prescription) {
  // Heavy work (image re-encoding) happens before the transaction.
  const rx = prescription ? await processImage(prescription.buffer) : null;
  const params = await SystemConfiguration.getInstance().getParameters(ctx.repo);

  const created = await ctx.repo.tx(async (repo) => {
    const listing = await repo.getListing(body.listingId);
    if (!listing || listing.status !== L.APPROVED) throw notFound('ERR_NOT_FOUND', 'Listing is not available');
    if (listing.donorId === user.id) throw forbidden('ERR_OWN_LISTING', 'You cannot request your own listing');
    const partner = await repo.getPartner(body.partnerId);
    if (!partnerActive(partner, ctx.clock.now())) throw unprocessable('ERR_PARTNER_INVALID', 'Choose an active partner');

    // FR-REQ-05 / BR-06
    const active = await repo.findRequests({ seekerId: user.id, status: ACTIVE_REQUEST });
    if (active.length >= params.maxActiveRequests) {
      throw conflict('ERR_REQUEST_LIMIT', `You can have at most ${params.maxActiveRequests} active requests`, {
        max: params.maxActiveRequests,
      });
    }
    if (active.some((r) => r.listingId === listing.id)) {
      throw conflict('ERR_DUPLICATE_REQUEST', 'You already have an active request for this listing');
    }
    // FR-REQ-02
    if (listing.rxRequired && !rx) throw unprocessable('ERR_RX_REQUIRED', 'A prescription image is required for this medicine');
    const available = listing.quantity - (await takenQty(repo, listing.id));
    if (body.quantity < 1 || body.quantity > available) {
      throw unprocessable('ERR_QUANTITY', `Only ${Math.max(0, available)} available`, { available: Math.max(0, available) });
    }

    const now = ctx.clock.now();
    const prescriptionUri = rx && listing.rxRequired ? await ctx.storage.savePrivate(rx.buffer) : null;
    try {
      const r = await repo.insertRequest({
        id: newId(),
        listingId: listing.id,
        seekerId: user.id,
        quantity: body.quantity,
        partnerId: partner.id,
        prescriptionUri,
        status: R.SUBMITTED,
        respondBy: new Date(now.getTime() + params.donorResponseHours * HOUR_MS).toISOString(), // FR-REQ-03
        cancelReason: null,
        cancelledBy: null,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      });
      const c = { ...ctx, repo };
      await notify(c, user.id, 'request_submitted', listingParams(listing, { hours: params.donorResponseHours }));
      await notify(c, listing.donorId, 'request_received', listingParams(listing, { hours: params.donorResponseHours }));
      await audit(c, user, 'REQUEST_CREATED', 'REQUEST', r.id, { listingId: listing.id, quantity: r.quantity });
      return r;
    } catch (err) {
      if (prescriptionUri) await ctx.storage.deletePrivate?.(prescriptionUri);
      throw err;
    }
  });
  return serializeRequest(ctx, created, user);
}

// -------------------------------------------------------------------- read

export async function listRequests(ctx, user, role) {
  let reqs;
  if (role === 'donor') {
    const mine = await ctx.repo.findListings({ donorId: user.id });
    reqs = mine.length ? await ctx.repo.findRequests({ listingIds: mine.map((l) => l.id) }) : [];
  } else {
    reqs = await ctx.repo.findRequests({ seekerId: user.id });
  }
  reqs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const partners = new Map((await ctx.repo.listPartners()).map((p) => [p.id, p]));
  return Promise.all(reqs.map((r) => serializeRequest(ctx, r, user, { partners })));
}

/** Seeker, the listing's donor, or staff with the right to see it. Anyone else gets 404 (no enumeration). */
async function loadVisible(ctx, user, id) {
  const r = await ctx.repo.getRequest(id);
  const listing = r && (await ctx.repo.getListing(r.listingId));
  if (!r || !listing) throw notFound('ERR_NOT_FOUND', 'Request not found');
  const staff = [ROLES.ADMIN, ROLES.REVIEWER].includes(user.role) || (user.role === ROLES.PARTNER_STAFF && user.partnerId === r.partnerId);
  if (user.id !== r.seekerId && user.id !== listing.donorId && !staff) throw notFound('ERR_NOT_FOUND', 'Request not found');
  return { r, listing };
}

export async function getRequest(ctx, user, id) {
  const { r } = await loadVisible(ctx, user, id);
  return serializeRequest(ctx, r, user);
}

/** Prescriptions are private (never under /files). Served only to the parties and staff. */
export async function readPrescription(ctx, user, id) {
  const { r } = await loadVisible(ctx, user, id);
  if (!r.prescriptionUri) throw notFound('ERR_NOT_FOUND', 'No prescription on this request');
  await audit(ctx, user, 'PRESCRIPTION_VIEWED', 'REQUEST', id);
  return ctx.storage.readPrivate(r.prescriptionUri);
}

// ----------------------------------------------------------------- actions

export async function respond(ctx, user, id, { action, reason }) {
  const params = await SystemConfiguration.getInstance().getParameters(ctx.repo);
  const done = await ctx.repo.tx(async (repo) => {
    const c = { ...ctx, repo };
    const r = await repo.getRequest(id);
    const listing = r && (await repo.getListing(r.listingId));
    if (!r || !listing) throw notFound('ERR_NOT_FOUND', 'Request not found');
    const isDonor = user.id === listing.donorId;
    const isSeeker = user.id === r.seekerId;
    if (!isDonor && !isSeeker) throw notFound('ERR_NOT_FOUND', 'Request not found');
    const lp = listingParams(listing);

    if (action === 'ACCEPT' || action === 'DECLINE') {
      if (!isDonor) throw forbidden('ERR_FORBIDDEN', 'Only the donor can respond to a request');
      if (r.status !== R.SUBMITTED) throw conflict('ERR_REQUEST_STATE', 'This request is no longer waiting for a response');
      if (Date.parse(r.respondBy) < ctx.clock.now().getTime()) {
        await setRequestStatus(c, r, R.EXPIRED);
        throw conflict('ERR_REQUEST_EXPIRED', 'The response window has passed');
      }
      if (action === 'DECLINE') {
        const u = await setRequestStatus(c, r, R.DECLINED);
        await notify(c, user.id, 'request_declined_donor', lp);
        await notify(c, r.seekerId, 'request_declined_seeker', lp);
        await audit(c, user, 'REQUEST_DECLINED', 'REQUEST', id);
        return u;
      }
      // ACCEPT: re-check stock inside the unit of work so two accepts can never over-allocate (FR-REQ-04)
      if (listing.status !== L.APPROVED) throw conflict('ERR_LISTING_UNAVAILABLE', 'This listing is no longer available');
      const available = listing.quantity - (await takenQty(repo, listing.id));
      if (r.quantity > available) throw conflict('ERR_INSUFFICIENT_STOCK', 'Not enough quantity left for this request', { available });
      const now = ctx.clock.now();
      await repo.insertHandover({
        requestId: r.id,
        dropoffCode: await uniqueCode(repo),
        collectionCode: await uniqueCode(repo),
        codesExpireAt: new Date(now.getTime() + params.codeValidityDays * DAY_MS).toISOString(),
        dropoffUsedAt: null,
        collectionUsedAt: null,
        inspectionResult: null,
        inspectionChecklist: null,
        inspectionNote: null,
        receivedStaffId: null,
        receivedAt: null,
        releasedStaffId: null,
        releasedAt: null,
        identityChecked: false,
        prescriptionVerified: null,
        needsDisposition: false,
        disposition: null,
        dispositionNote: null,
        dispositionBy: null,
        dispositionAt: null,
      });
      const u = await setRequestStatus(c, r, R.AWAITING_DROPOFF);
      const partner = await repo.getPartner(r.partnerId);
      await notify(c, user.id, 'request_accepted_donor', {
        ...lp, partnerEn: partner.nameEn, partnerAr: partner.nameAr, days: params.codeValidityDays,
      });
      await notify(c, r.seekerId, 'request_accepted_seeker', lp);
      await audit(c, user, 'REQUEST_ACCEPTED', 'REQUEST', id);
      await StatusEventBus.getInstance().notifyObservers({
        entityType: 'REQUEST', entityId: id, fromStatus: r.status, toStatus: R.AWAITING_DROPOFF, ctx: c,
      });
      return u;
    }

    // CANCEL (seeker only)
    if (!isSeeker) throw forbidden('ERR_FORBIDDEN', 'Only the seeker can cancel a request');
    if (!CANCELLABLE_REQUEST.includes(r.status)) throw conflict('ERR_REQUEST_STATE', 'This request can no longer be cancelled');
    const u = await setRequestStatus(c, r, R.CANCELLED, { cancelReason: reason ?? null, cancelledBy: user.id });
    await notify(c, user.id, 'request_cancelled', lp);
    await notify(c, listing.donorId, 'request_cancelled', lp);
    await audit(c, user, 'REQUEST_CANCELLED', 'REQUEST', id, { reason });
    return u;
  });
  return serializeRequest(ctx, done, user);
}
