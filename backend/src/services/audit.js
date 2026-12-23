import { newId } from '../util.js';

/**
 * Append-only audit trail. Never pass passwords, OTP codes or tokens in `details`.
 * `actor` is { id, role, ip } (id/role may be null for anonymous or system actions).
 */
export async function audit(ctx, actor, action, objectType = null, objectId = null, details = null) {
  await ctx.repo.insertAudit({
    id: newId(),
    actorId: actor?.id ?? null,
    role: actor?.role ?? null,
    action,
    objectType,
    objectId,
    ip: actor?.ip ?? null,
    details,
    createdAt: ctx.clock.iso(),
  });
}
