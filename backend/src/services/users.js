import bcrypt from 'bcryptjs';
import { CANCELLABLE_REQUEST, LANGUAGES, L, R } from '../constants.js';
import { conflict, notFound, unauthorized, unprocessable } from '../errors.js';
import { newId } from '../util.js';
import { audit } from './audit.js';
import { EMAIL_RE, isStrongPassword, serializeUser } from './auth.js';
import { listingParams, notify } from './notifications.js';
import { refreshListingStatus, withRepo } from './shared.js';

export async function getMe(ctx, user) {
  return serializeUser(user);
}

export async function updateMe(ctx, user, body) {
  const patch = {};
  if (body.name !== undefined) patch.name = body.name.trim();
  if (body.email !== undefined) {
    const email = body.email === null || body.email === '' ? null : body.email.trim().toLowerCase();
    if (email && !EMAIL_RE.test(email)) throw unprocessable('ERR_EMAIL_INVALID', 'Enter a valid email address');
    if (email) {
      const other = await ctx.repo.findUserByEmail(email);
      if (other && other.id !== user.id) throw conflict('ERR_EMAIL_EXISTS', 'This email is already in use');
    }
    patch.email = email;
  }
  if (body.governorateId !== undefined) {
    if (!(await ctx.repo.getGovernorate(body.governorateId))) {
      throw unprocessable('ERR_GOVERNORATE_INVALID', 'Unknown governorate');
    }
    patch.governorateId = body.governorateId;
  }
  if (body.area !== undefined) patch.area = body.area;
  if (body.language !== undefined) {
    if (!LANGUAGES.includes(body.language)) throw unprocessable('ERR_LANGUAGE_INVALID', 'Unsupported language');
    patch.language = body.language;
  }
  const updated = await ctx.repo.updateUser(user.id, patch);
  await audit(ctx, user, 'USER_UPDATED', 'USER', user.id, { fields: Object.keys(patch) });
  return serializeUser(updated);
}

export async function changePassword(ctx, user, { currentPassword, newPassword }) {
  if (!isStrongPassword(newPassword)) throw unprocessable('ERR_PASSWORD_WEAK', 'Password needs 8+ characters with letters and digits');
  const tempHash = await bcrypt.hash(newPassword, ctx.config.bcryptCost);
  await ctx.repo.tx(async (repo) => {
    const fresh = await repo.getUser(user.id);
    if (!fresh || fresh.status !== 'ACTIVE') throw unauthorized('ERR_TOKEN_INVALID', 'Invalid or expired token');
    if (!(await bcrypt.compare(currentPassword, fresh.passwordHash))) {
      throw unauthorized('ERR_INVALID_CREDENTIALS', 'Current password is incorrect');
    }
    await repo.updateUser(user.id, {
      passwordHash: tempHash,
      tokenVersion: (fresh.tokenVersion ?? 0) + 1,
    });
    await repo.revokeAllRefresh(user.id, ctx.clock.iso());
    await audit(withRepo(ctx, repo), user, 'USER_PASSWORD_CHANGED', 'USER', user.id);
  });
}

/**
 * FR-UAM-08: account deletion anonymises personal data. Open listings are withdrawn and
 * open requests are cancelled so nobody is left waiting on a deleted account.
 */
export async function deleteMe(ctx, user) {
  const filesToDelete = [];
  await ctx.repo.tx(async (repo) => {
    const c = withRepo(ctx, repo);
    const now = ctx.clock.iso();
    const listings = await repo.findListings({ donorId: user.id });
    for (const l of listings) {
      if (![L.DRAFT, L.PENDING_REVIEW, L.INFO_REQUESTED, L.APPROVED, L.RESERVED].includes(l.status)) continue;
      await repo.updateListing(l.id, { status: L.WITHDRAWN, updatedAt: now });
      const reqs = await repo.findRequests({ listingId: l.id, status: CANCELLABLE_REQUEST });
      for (const r of reqs) {
        await repo.updateRequest(r.id, { status: R.CANCELLED, cancelReason: 'donor_deleted', updatedAt: now });
        await notify(c, r.seekerId, 'request_cancelled', listingParams(l));
      }
      const keptReqs = await repo.findRequests({ listingId: l.id, status: [R.READY_FOR_COLLECTION, R.COMPLETED] });
      if (keptReqs.length === 0) {
        const imgs = await repo.listImages(l.id);
        for (const img of imgs) {
          await repo.deleteImage(img.id);
          filesToDelete.push(img.storageUri);
        }
      }
    }
    const mine = await repo.findRequests({ seekerId: user.id, status: CANCELLABLE_REQUEST });
    for (const r of mine) {
      await repo.updateRequest(r.id, { status: R.CANCELLED, cancelReason: 'seeker_deleted', cancelledBy: user.id, updatedAt: now });
      await refreshListingStatus(c, r.listingId);
    }
    for (const d of await repo.listDevices(user.id)) {
      await repo.removeDevice(user.id, d.token);
    }
    const fresh = await repo.getUser(user.id);
    await repo.updateUser(user.id, {
      name: 'Deleted user',
      mobile: `deleted-${user.id}`,
      email: null,
      passwordHash: '!',
      status: 'DELETED',
      area: null,
      tokenVersion: (fresh?.tokenVersion ?? 0) + 1,
    });
    await repo.revokeAllRefresh(user.id, now);
    await audit(c, user, 'USER_DELETED', 'USER', user.id);
  });
  for (const uri of filesToDelete) await ctx.storage.deletePublic?.(uri);
}

// ------------------------------------------------------------ preferences

export async function getPrefs(ctx, user) {
  const p = (await ctx.repo.getPrefs(user.id)) ?? { push: true, sms: true, email: false };
  return { push: p.push, sms: p.sms, email: p.email };
}

export async function setPrefs(ctx, user, body) {
  const cur = await getPrefs(ctx, user);
  const next = { push: body.push ?? cur.push, sms: body.sms ?? cur.sms, email: body.email ?? cur.email };
  await ctx.repo.setPrefs(user.id, next);
  return next;
}

// ------------------------------------------------------- devices / reports

export async function registerDevice(ctx, user, { fcmToken, platform }) {
  await ctx.repo.upsertDevice({ userId: user.id, token: fcmToken, platform, updatedAt: ctx.clock.iso() });
}

export async function createReport(ctx, user, { targetType, targetId, category, description }) {
  let exists;
  if (targetType === 'LISTING') exists = await ctx.repo.getListing(targetId);
  else if (targetType === 'USER') exists = await ctx.repo.getUser(targetId);
  else exists = await ctx.repo.getRequest(targetId);
  if (!exists) throw notFound('ERR_NOT_FOUND', 'The reported item does not exist');
  const report = await ctx.repo.insertReport({
    id: newId(),
    reporterId: user.id,
    targetType,
    targetId,
    category,
    description: description.trim(),
    status: 'OPEN',
    createdAt: ctx.clock.iso(),
  });
  await notify(ctx, user.id, 'report_received');
  await audit(ctx, user, 'REPORT_CREATED', targetType, targetId, { category });
  return { id: report.id, status: report.status };
}
