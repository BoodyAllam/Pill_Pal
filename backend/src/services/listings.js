import path from 'node:path';
import {
  CANCELLABLE_REQUEST, DOSAGE_FORMS, EDITABLE, L, MAX_PHOTOS, MIN_PHOTOS, PACK_STATUSES, PHOTO_TYPES,
  ROLES, STORAGE_CONDITIONS, WITHDRAWABLE, R, TAKING_REQUEST,
} from '../constants.js';
import { conflict, forbidden, notFound, unprocessable } from '../errors.js';
import { processImage } from '../files.js';
import {
  daysUntil, fuzzyMatch, haversineKm, isRealDate, newId, reduceCoord, roundHalfKm,
} from '../util.js';
import { audit } from './audit.js';
import { listingParams, notify } from './notifications.js';
import { isRestricted, serializePartner } from './reference.js';
import { partnerActive, refreshListingStatus, withRepo } from './shared.js';
import { SystemConfiguration } from '../patterns/system-configuration.js';
import { MedicineListingOccurrence } from '../patterns/abstraction-occurrence.js';
import { StatusEventBus } from '../patterns/status-observer.js';

const PHOTO_ORDER = ['FRONT', 'EXPIRY', 'SEAL'];

// ------------------------------------------------------------ serializing

async function imageUrls(ctx, listingId) {
  const imgs = await ctx.repo.listImages(listingId);
  return imgs.map((i) => ctx.storage.publicUrl(i.storageUri));
}

/** Shape the app expects (API_CONTRACT section 4). Never contains donor identity or exact address. */
export async function serializeListing(ctx, l, { distanceKm, available, partners, mine = false } = {}) {
  const partner = partners?.get(l.partnerId) ?? (await ctx.repo.getPartner(l.partnerId));
  return {
    id: l.id,
    catalogId: l.catalogId,
    nameEn: l.nameEn,
    nameAr: l.nameAr,
    activeIngredient: l.activeIngredient,
    strength: l.strength,
    dosageForm: l.dosageForm,
    quantity: available ?? l.quantity,
    expiryDate: l.expiryDate,
    batchNo: l.batchNo,
    storageCondition: l.storageCondition,
    packStatus: l.packStatus,
    governorateId: l.governorateId,
    area: l.area,
    distanceKm: distanceKm ?? null,
    rxRequired: l.rxRequired,
    status: l.status,
    reviewNote: mine ? l.reviewNote : null,
    images: await imageUrls(ctx, l.id),
    partner: partner ? serializePartner(partner) : null,
    mine,
    createdAt: l.createdAt,
  };
}

// ----------------------------------------------------------------- create

function pickType(types, index) {
  const t = types?.[index];
  return PHOTO_TYPES.includes(t) ? t : (PHOTO_ORDER[index] ?? 'OTHER');
}

async function processAllImages(files) {
  const processed = [];
  for (const f of files) processed.push(await processImage(f.buffer));
  return processed;
}

async function saveProcessedImages(ctx, processed) {
  const uris = [];
  try {
    for (const p of processed) uris.push(await ctx.storage.savePublic(p.buffer));
    return uris;
  } catch (err) {
    for (const uri of uris) await ctx.storage.deletePublic?.(uri);
    throw err;
  }
}

async function insertStoredImages(ctx, repo, listingId, processed, uris, types, typeOffset = 0) {
  const saved = [];
  for (let i = 0; i < processed.length; i++) {
    saved.push(
      await repo.insertImage({
        id: newId(),
        listingId,
        type: pickType(types, typeOffset + i),
        storageUri: uris[i],
        checksum: processed[i].checksum,
        createdAt: ctx.clock.iso(),
      }),
    );
  }
  return saved;
}

export async function createListing(ctx, user, body, files = []) {
  const params = await SystemConfiguration.getInstance().getParameters(ctx.repo);
  const catalog = body.catalogId ? await ctx.repo.getCatalogItem(body.catalogId) : null;
  if (body.catalogId && (!catalog || catalog.active === false)) {
    throw unprocessable('ERR_CATALOG_INVALID', 'Unknown catalogue item');
  }

  const occurrence = new MedicineListingOccurrence(body, catalog);
  const shared = occurrence.sharedIdentity;
  const identity = {
    nameEn: body.nameEn ?? shared.nameEn,
    nameAr: body.nameAr ?? shared.nameAr,
    activeIngredient: body.activeIngredient ?? shared.activeIngredient,
    strength: body.strength ?? shared.strength,
    dosageForm: body.dosageForm ?? shared.dosageForm,
  };
  for (const [k, v] of Object.entries(identity)) {
    if (!v || !String(v).trim()) throw unprocessable('ERR_FIELD_REQUIRED', `${k} is required`, { field: k });
  }
  if (!DOSAGE_FORMS.includes(identity.dosageForm)) throw unprocessable('ERR_DOSAGE_FORM_INVALID', 'Unsupported dosage form');
  if (!STORAGE_CONDITIONS.includes(body.storageCondition)) throw unprocessable('ERR_STORAGE_INVALID', 'Unsupported storage condition');
  if (!PACK_STATUSES.includes(body.packStatus)) throw unprocessable('ERR_PACK_STATUS_INVALID', 'Only sealed packs can be donated');
  if (body.declaration !== true) throw unprocessable('ERR_DECLARATION_REQUIRED', 'You must confirm the donor declaration');

  // FR-LST-03: minimum remaining validity (admin-configurable, default 90 days)
  if (!isRealDate(body.expiryDate)) throw unprocessable('ERR_EXPIRY_INVALID', 'Expiry date must be a real date (YYYY-MM-DD)');
  if (daysUntil(body.expiryDate, ctx.clock.now()) < params.minValidityDays) {
    throw unprocessable('ERR_EXPIRY_TOO_SOON', `Remaining validity must be at least ${params.minValidityDays} days`, {
      minValidityDays: params.minValidityDays,
    });
  }

  // FR-LST-04 / BR-02: restricted medicines cannot be published (via Abstraction-Occurrence)
  const terms = await ctx.repo.listRestrictedTerms();
  if (new MedicineListingOccurrence(identity, catalog).isRestricted(terms, isRestricted)) {
    await audit(ctx, user, 'LISTING_BLOCKED_RESTRICTED', 'LISTING', null, { nameEn: identity.nameEn });
    throw unprocessable('ERR_RESTRICTED_MEDICINE', 'This medicine cannot be shared on PillPal');
  }

  const gov = await ctx.repo.getGovernorate(body.governorateId);
  if (!gov) throw unprocessable('ERR_GOVERNORATE_INVALID', 'Unknown governorate');
  const partner = await ctx.repo.getPartner(body.partnerId);
  if (!partnerActive(partner, ctx.clock.now())) throw unprocessable('ERR_PARTNER_INVALID', 'Choose an active partner');

  if (files.length && (files.length < MIN_PHOTOS || files.length > MAX_PHOTOS)) {
    throw unprocessable('ERR_PHOTO_COUNT', `Upload ${MIN_PHOTOS} to ${MAX_PHOTOS} photos`);
  }

  const processed = files.length ? await processAllImages(files) : [];
  const uris = processed.length ? await saveProcessedImages(ctx, processed) : [];
  const now = ctx.clock.iso();
  let result;
  try {
    result = await ctx.repo.tx(async (repo) => {
      const c = withRepo(ctx, repo);
      const l = await repo.insertListing({
        id: newId(),
        donorId: user.id,
        catalogId: catalog?.id ?? null,
        ...identity,
        quantity: body.quantity,
        expiryDate: body.expiryDate,
        batchNo: body.batchNo?.trim() || null,
        storageCondition: body.storageCondition,
        packStatus: body.packStatus,
        governorateId: gov.id,
        area: body.area.trim(),
        // FR-SRC-04: only ~1 km precision is ever stored.
        lat: reduceCoord(body.lat ?? gov.lat),
        lng: reduceCoord(body.lng ?? gov.lng),
        partnerId: partner.id,
        rxRequired: body.rxRequired ?? catalog?.rxRequired ?? false,
        status: L.DRAFT,
        reviewerId: null,
        reviewNote: null,
        reviewedAt: null,
        submittedAt: null,
        declaredAt: now, // FR-LST-05
        createdAt: now,
        updatedAt: now,
      });
      if (processed.length) {
        await insertStoredImages(c, repo, l.id, processed, uris, body.photoTypes, 0);
        const submitted = await submitListing(c, user, l.id);
        await audit(c, user, 'LISTING_CREATED', 'LISTING', l.id);
        return submitted;
      }
      await audit(c, user, 'LISTING_CREATED', 'LISTING', l.id);
      return l;
    });
  } catch (err) {
    for (const uri of uris) await ctx.storage.deletePublic?.(uri);
    throw err;
  }
  return serializeListing(ctx, result, { mine: true });
}

/** DRAFT (or INFO_REQUESTED) -> PENDING_REVIEW once 2-5 photos exist. */
async function submitListing(ctx, user, id) {
  const imgs = await ctx.repo.listImages(id);
  if (imgs.length < MIN_PHOTOS) throw unprocessable('ERR_PHOTO_COUNT', `Upload at least ${MIN_PHOTOS} photos`);
  const l = await ctx.repo.updateListing(id, {
    status: L.PENDING_REVIEW,
    submittedAt: ctx.clock.iso(),
    updatedAt: ctx.clock.iso(),
  });
  await notify(ctx, user.id, 'listing_submitted', listingParams(l));
  await audit(ctx, user, 'LISTING_SUBMITTED', 'LISTING', id);
  await StatusEventBus.getInstance().notifyObservers({
    entityType: 'LISTING', entityId: id, fromStatus: L.DRAFT, toStatus: L.PENDING_REVIEW, ctx,
  });
  return l;
}

async function ownListing(ctx, user, id) {
  const l = await ctx.repo.getListing(id);
  if (!l) throw notFound('ERR_NOT_FOUND', 'Listing not found');
  if (l.donorId !== user.id) throw forbidden();
  return l;
}

function resolveRemovals(existing, refs = []) {
  const matched = new Map();
  for (const raw of refs) {
    const ref = String(raw).trim();
    const base = path.basename(ref);
    const hit = existing.find((img) => img.id === ref || img.storageUri === ref || img.storageUri === base);
    if (!hit) throw notFound('ERR_NOT_FOUND', 'Image not found on this listing');
    matched.set(hit.id, hit);
  }
  return [...matched.values()];
}

export async function addImages(ctx, user, id, files = [], opts = {}) {
  const { photoTypes, replace = false, removeImages = [] } = Array.isArray(opts) ? { photoTypes: opts } : opts;
  const l = await ownListing(ctx, user, id);
  if (![L.DRAFT, L.PENDING_REVIEW, L.INFO_REQUESTED].includes(l.status)) {
    throw conflict('ERR_LISTING_LOCKED', 'Photos can no longer be changed for this listing');
  }
  const existing = await ctx.repo.listImages(id);
  let toRemove = [];
  if (replace) {
    if (files.length < MIN_PHOTOS || files.length > MAX_PHOTOS) {
      throw unprocessable('ERR_PHOTO_COUNT', `Upload ${MIN_PHOTOS} to ${MAX_PHOTOS} photos`);
    }
    toRemove = existing;
  } else if (removeImages.length) {
    toRemove = resolveRemovals(existing, removeImages);
    const remaining = existing.length - toRemove.length + files.length;
    if (remaining > MAX_PHOTOS) throw unprocessable('ERR_PHOTO_COUNT', `A listing can have at most ${MAX_PHOTOS} photos`);
    if (l.status === L.PENDING_REVIEW && remaining < MIN_PHOTOS) {
      throw unprocessable('ERR_PHOTO_COUNT', `Upload at least ${MIN_PHOTOS} photos`);
    }
  } else {
    if (!files.length) throw unprocessable('ERR_PHOTO_COUNT', 'No photos received');
    if (existing.length + files.length > MAX_PHOTOS) {
      throw unprocessable('ERR_PHOTO_COUNT', `A listing can have at most ${MAX_PHOTOS} photos`);
    }
  }

  const processed = files.length ? await processAllImages(files) : [];
  const uris = processed.length ? await saveProcessedImages(ctx, processed) : [];
  let current;
  try {
    current = await ctx.repo.tx(async (repo) => {
      const c = withRepo(ctx, repo);
      const fresh = await ownListing(c, user, id);
      if (![L.DRAFT, L.PENDING_REVIEW, L.INFO_REQUESTED].includes(fresh.status)) {
        throw conflict('ERR_LISTING_LOCKED', 'Photos can no longer be changed for this listing');
      }
      for (const old of toRemove) await repo.deleteImage(old.id);
      const keptCount = existing.length - toRemove.length;
      if (processed.length) {
        await insertStoredImages(c, repo, id, processed, uris, photoTypes, replace ? 0 : keptCount);
      }
      const total = keptCount + processed.length;
      let updated = fresh;
      if (fresh.status === L.DRAFT && total >= MIN_PHOTOS) updated = await submitListing(c, user, id);
      const action = replace ? 'LISTING_IMAGES_REPLACED' : toRemove.length ? 'LISTING_IMAGES_UPDATED' : 'LISTING_IMAGES_ADDED';
      await audit(c, user, action, 'LISTING', id, { added: processed.length, removed: toRemove.length });
      return updated;
    });
  } catch (err) {
    for (const uri of uris) await ctx.storage.deletePublic?.(uri);
    throw err;
  }
  for (const old of toRemove) await ctx.storage.deletePublic?.(old.storageUri);
  return serializeListing(ctx, current, { mine: true });
}

// ---------------------------------------------------------------- mine

export async function myListings(ctx, user) {
  const list = (await ctx.repo.findListings({ donorId: user.id })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const reqs = list.length ? await ctx.repo.findRequests({ listingIds: list.map((l) => l.id), status: R.SUBMITTED }) : [];
  const partners = new Map((await ctx.repo.listPartners()).map((p) => [p.id, p]));
  const out = [];
  for (const l of list) {
    const s = await serializeListing(ctx, l, { partners, mine: true });
    s.pendingRequests = reqs.filter((r) => r.listingId === l.id).length;
    out.push(s);
  }
  return out;
}

// ------------------------------------------------------------ edit/withdraw

export async function updateListing(ctx, user, id, body) {
  const result = await ctx.repo.tx(async (repo) => {
    const c = { ...ctx, repo };
    const l = await ownListing(c, user, id);

    if (body.status === 'WITHDRAWN') {
      if (!WITHDRAWABLE.includes(l.status)) throw conflict('ERR_LISTING_LOCKED', 'This listing can no longer be withdrawn');
      const open = await repo.findRequests({ listingId: id, status: CANCELLABLE_REQUEST });
      for (const r of open) {
        await repo.updateRequest(r.id, { status: R.CANCELLED, cancelReason: 'listing_withdrawn', cancelledBy: user.id, updatedAt: ctx.clock.iso() });
        await notify(c, r.seekerId, 'request_cancelled', listingParams(l));
      }
      const w = await repo.updateListing(id, { status: L.WITHDRAWN, updatedAt: ctx.clock.iso() });
      await notify(c, user.id, 'listing_withdrawn', listingParams(l));
      await audit(c, user, 'LISTING_WITHDRAWN', 'LISTING', id);
      return w;
    }

    if (body.resubmit) {
      if (l.status !== L.INFO_REQUESTED) throw conflict('ERR_LISTING_LOCKED', 'Only listings with a pending information request can be resubmitted');
      return submitListing(c, user, id);
    }

    if (!EDITABLE.includes(l.status)) throw conflict('ERR_LISTING_LOCKED', 'This listing can no longer be edited');
    const patch = { updatedAt: ctx.clock.iso() };
    if (body.quantity !== undefined) {
      const taken = (await repo.findRequests({ listingId: id, status: TAKING_REQUEST })).reduce((s, r) => s + r.quantity, 0);
      if (body.quantity < Math.max(1, taken)) throw unprocessable('ERR_QUANTITY', 'Quantity cannot be lower than what is already reserved');
      patch.quantity = body.quantity;
    }
    if (body.batchNo !== undefined) patch.batchNo = body.batchNo?.trim() || null;
    const u = await repo.updateListing(id, patch);
    await audit(c, user, 'LISTING_EDITED', 'LISTING', id, { fields: Object.keys(patch) });
    return u;
  });
  const fresh = await refreshListingStatus(ctx, id);
  return serializeListing(ctx, fresh ?? result, { mine: true });
}

// ----------------------------------------------------------------- detail

export async function getListing(ctx, viewer, id) {
  const l = await ctx.repo.getListing(id);
  const staff = viewer && [ROLES.REVIEWER, ROLES.ADMIN].includes(viewer.role);
  const owner = viewer && l?.donorId === viewer.id;
  if (!l || (!owner && !staff && l.status !== L.APPROVED)) throw notFound('ERR_NOT_FOUND', 'Listing not found');
  const taken = (await ctx.repo.findRequests({ listingId: id, status: TAKING_REQUEST })).reduce((s, r) => s + r.quantity, 0);
  return serializeListing(ctx, l, { mine: !!owner, available: owner ? undefined : Math.max(0, l.quantity - taken) });
}

// ----------------------------------------------------------------- search

export async function searchListings(ctx, viewer, q = {}) {
  const params = await ctx.repo.getParams();
  const now = ctx.clock.now();
  // Reference point for distance: explicit coordinates, else a governorate centre.
  let ref = null;
  if (q.lat !== undefined && q.lng !== undefined) ref = { lat: q.lat, lng: q.lng };
  else {
    const g = await ctx.repo.getGovernorate(q.governorateId ?? viewer?.governorateId ?? 0);
    if (g) ref = { lat: g.lat, lng: g.lng };
  }
  const minDays = Math.max(params.minValidityDays, q.minValidityDays ?? 0);

  // FR-LST-06: only APPROVED listings are ever visible to seekers.
  const approved = (await ctx.repo.findListings({ status: [L.APPROVED] })).filter(
    (l) =>
      (!viewer || l.donorId !== viewer.id) &&
      (!q.governorateId || l.governorateId === q.governorateId) &&
      (!q.dosageForm || l.dosageForm === q.dosageForm) &&
      daysUntil(l.expiryDate, now) >= minDays &&
      (!q.q || fuzzyMatch(q.q, [l.nameEn, l.nameAr, l.activeIngredient])),
  );
  const taken = new Map();
  if (approved.length) {
    for (const r of await ctx.repo.findRequests({ listingIds: approved.map((l) => l.id), status: TAKING_REQUEST })) {
      taken.set(r.listingId, (taken.get(r.listingId) ?? 0) + r.quantity);
    }
  }
  const partners = new Map((await ctx.repo.listPartners()).map((p) => [p.id, p]));

  const rows = [];
  for (const l of approved) {
    const available = l.quantity - (taken.get(l.id) ?? 0);
    if (available <= 0) continue;
    const km = ref ? roundHalfKm(haversineKm(ref.lat, ref.lng, l.lat, l.lng)) : null; // FR-SRC-03
    if (q.radiusKm && km !== null && km > q.radiusKm) continue;
    rows.push({ l, km, available });
  }
  rows.sort((a, b) =>
    q.sort === 'expiry'
      ? a.l.expiryDate.localeCompare(b.l.expiryDate)
      : (a.km ?? Infinity) - (b.km ?? Infinity) || a.l.expiryDate.localeCompare(b.l.expiryDate),
  );
  return Promise.all(rows.map((r) => serializeListing(ctx, r.l, { distanceKm: r.km, available: r.available, partners })));
}
