import { L, R, TAKING_REQUEST } from '../constants.js';

/** Inside `repo.tx((repo) => ...)` build a context bound to the transactional repo. */
export const withRepo = (ctx, repo) => (ctx.repo === repo ? ctx : { ...ctx, repo });

export const SYSTEM_ACTOR = Object.freeze({ id: null, role: 'ADMIN', system: true, ip: 'system' });

/** Quantity already promised to (or collected by) seekers. */
export async function takenQty(repo, listingId) {
  const reqs = await repo.findRequests({ listingId, status: TAKING_REQUEST });
  return reqs.reduce((sum, r) => sum + r.quantity, 0);
}

const SYNCED = [L.APPROVED, L.RESERVED, L.RECEIVED_BY_PARTNER, L.COMPLETED];

/**
 * Listing status is derived from its requests once published:
 * quantity left -> APPROVED; none left -> RESERVED / RECEIVED_BY_PARTNER / COMPLETED.
 */
export async function refreshListingStatus(ctx, listingId) {
  const l = await ctx.repo.getListing(listingId);
  if (!l || !SYNCED.includes(l.status)) return l;
  const reqs = await ctx.repo.findRequests({ listingId, status: TAKING_REQUEST });
  const taken = reqs.reduce((s, r) => s + r.quantity, 0);
  let next;
  if (l.quantity - taken > 0) next = L.APPROVED;
  else if (reqs.some((r) => r.status === R.ACCEPTED || r.status === R.AWAITING_DROPOFF)) next = L.RESERVED;
  else if (reqs.some((r) => r.status === R.READY_FOR_COLLECTION)) next = L.RECEIVED_BY_PARTNER;
  else next = L.COMPLETED;
  if (next === l.status) return l;
  return ctx.repo.updateListing(listingId, { status: next, updatedAt: ctx.clock.iso() });
}

/** FR-HND-06: a partner with an expired or unverified licence is treated as inactive. */
export function partnerActive(p, now) {
  const licStatus = p?.licenseStatus ?? 'VERIFIED';
  return !!p && p.status === 'ACTIVE' && licStatus === 'VERIFIED' && p.licenseExpiry >= now.toISOString().slice(0, 10);
}

export async function setRequestStatus(ctx, request, status, extra = {}) {
  const updated = await ctx.repo.updateRequest(request.id, {
    status,
    updatedAt: ctx.clock.iso(),
    ...extra,
  });
  await refreshListingStatus(ctx, request.listingId);
  return updated;
}
