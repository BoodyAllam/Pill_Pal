import { AsyncLocalStorage } from 'node:async_hooks';
import { DEFAULT_PARAMS } from '../constants.js';

const clone = (v) => (v === null || v === undefined ? v : structuredClone(v));
const asList = (v) => (v === undefined || v === null ? null : Array.isArray(v) ? v : [v]);

/**
 * In-memory implementation of the repository interface (see repository.md).
 * Used for development, tests and demos. A PostgreSQL implementation must expose
 * the same methods, so nothing in src/services or src/routes changes.
 *
 * Every method is async and returns COPIES of stored records (like a real database).
 */
export function createMemoryRepo() {
  const t = {
    governorates: new Map(),
    categories: new Map(),
    partners: new Map(),
    catalog: new Map(),
    restricted: new Set(),
    params: { ...DEFAULT_PARAMS },
    users: new Map(),
    otp: new Map(),
    refresh: new Map(),
    listings: new Map(),
    images: new Map(),
    reviews: [],
    requests: new Map(),
    handovers: new Map(),
    notifications: new Map(),
    prefs: new Map(),
    reports: new Map(),
    devices: new Map(),
    audit: [],
  };

  const als = new AsyncLocalStorage();
  let lock = Promise.resolve();

  const insert = (map, rec) => {
    map.set(rec.id, clone(rec));
    return clone(rec);
  };
  const get = (map, id) => clone(map.get(id)) ?? null;
  const patch = (map, id, changes) => {
    const cur = map.get(id);
    if (!cur) return null;
    const next = { ...cur, ...clone(changes) };
    map.set(id, next);
    return clone(next);
  };

  const repo = {
    kind: 'memory',

    async ping() { return true; },
    async close() {},

    /**
     * Runs `fn` as one serialised unit of work. In PostgreSQL this is
     * BEGIN ... COMMIT with row locks (SELECT ... FOR UPDATE on the listing row).
     * Nested calls reuse the outer unit of work.
     */
    tx(fn) {
      if (als.getStore()) return Promise.resolve().then(() => fn(repo));
      const run = lock.then(() => als.run(true, () => fn(repo)));
      lock = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },

    // ----------------------------------------------------------- reference
    async putGovernorate(g) { insert(t.governorates, { ...g, id: String(g.id) }); },
    async listGovernorates() { return [...t.governorates.values()].map(clone).map((g) => ({ ...g, id: Number(g.id) })).sort((a, b) => a.id - b.id); },
    async getGovernorate(id) {
      const g = t.governorates.get(String(id));
      return g ? { ...clone(g), id: Number(g.id) } : null;
    },
    async updateGovernorate(id, changes) {
      const cur = t.governorates.get(String(id));
      if (!cur) return null;
      const next = { ...cur, ...clone(changes), id: String(id) };
      t.governorates.set(String(id), next);
      return { ...clone(next), id: Number(next.id) };
    },
    async putCategory(c) { insert(t.categories, { ...c, id: String(c.id) }); },
    async listCategories() { return [...t.categories.values()].map(clone).map((c) => ({ ...c, id: Number(c.id) })).sort((a, b) => a.id - b.id); },
    async getCategory(id) {
      const c = t.categories.get(String(id));
      return c ? { ...clone(c), id: Number(c.id) } : null;
    },
    async updateCategory(id, changes) {
      const cur = t.categories.get(String(id));
      if (!cur) return null;
      const next = { ...cur, ...clone(changes), id: String(id) };
      t.categories.set(String(id), next);
      return { ...clone(next), id: Number(next.id) };
    },
    async putPartner(p) { insert(t.partners, { licenseStatus: 'VERIFIED', licenseVerifiedAt: null, licenseVerifiedBy: null, licenseNote: null, ...p }); },
    async listPartners() { return [...t.partners.values()].map(clone); },
    async getPartner(id) { return get(t.partners, id); },
    async updatePartner(id, changes) { return patch(t.partners, id, changes); },
    async putCatalogItem(c) { insert(t.catalog, { categoryId: null, restrictionReason: null, active: true, ...c }); },
    async listCatalog() { return [...t.catalog.values()].map(clone); },
    async getCatalogItem(id) { return get(t.catalog, id); },
    async updateCatalogItem(id, changes) { return patch(t.catalog, id, changes); },
    async listRestrictedTerms() { return [...t.restricted]; },
    async addRestrictedTerm(term) { t.restricted.add(term); },
    async removeRestrictedTerm(term) { return t.restricted.delete(term); },
    async getParams() { return { ...t.params }; },
    async setParams(changes) { t.params = { ...t.params, ...changes }; return { ...t.params }; },

    // --------------------------------------------------------------- users
    async insertUser(u) { return insert(t.users, { tokenVersion: 0, updatedAt: u.createdAt, ...u }); },
    async getUser(id) { return get(t.users, id); },
    async findUserByMobile(mobile) {
      for (const u of t.users.values()) if (u.mobile === mobile) return clone(u);
      return null;
    },
    async findUserByEmail(email) {
      for (const u of t.users.values()) if (u.email && u.email === email) return clone(u);
      return null;
    },
    async updateUser(id, changes) { return patch(t.users, id, changes); },
    async listUsers({ role, status } = {}) {
      return [...t.users.values()]
        .filter((u) => (!role || u.role === role) && (!status || u.status === status))
        .map(clone);
    },

    // ---------------------------------------------------------- otp / tokens
    async getOtp(key) { return clone(t.otp.get(key)) ?? null; },
    async putOtp(rec) { t.otp.set(rec.key, clone(rec)); },
    async deleteOtp(key) { t.otp.delete(key); },
    async insertRefresh(rec) { return insert(t.refresh, { tokenVersion: 0, ...rec }); },
    async getRefreshByHash(tokenHash) {
      for (const r of t.refresh.values()) if (r.tokenHash === tokenHash) return clone(r);
      return null;
    },
    async revokeRefresh(id, at) { patch(t.refresh, id, { revokedAt: at }); },
    async revokeAllRefresh(userId, at) {
      for (const r of t.refresh.values()) {
        if (r.userId === userId && !r.revokedAt) r.revokedAt = at;
      }
    },

    // ------------------------------------------------------------- listings
    async insertListing(l) { return insert(t.listings, l); },
    async getListing(id) { return get(t.listings, id); },
    async updateListing(id, changes) { return patch(t.listings, id, changes); },
    async findListings({ status, donorId, ids } = {}) {
      const st = asList(status);
      const idSet = ids ? new Set(ids) : null;
      return [...t.listings.values()]
        .filter((l) => (!st || st.includes(l.status)) && (!donorId || l.donorId === donorId) && (!idSet || idSet.has(l.id)))
        .map(clone);
    },
    async insertImage(i) { return insert(t.images, i); },
    async getImage(id) { return get(t.images, id); },
    async listImages(listingId) {
      return [...t.images.values()].filter((i) => i.listingId === listingId).map(clone);
    },
    async deleteImage(id) { return t.images.delete(id); },

    async insertReview(r) { t.reviews.push(clone(r)); return clone(r); },
    async listReviews({ listingId, reviewerId, limit = 100 } = {}) {
      return t.reviews
        .filter((r) => (!listingId || r.listingId === listingId) && (!reviewerId || r.reviewerId === reviewerId))
        .slice()
        .reverse()
        .slice(0, limit)
        .map(clone);
    },

    // ------------------------------------------------------------- requests
    async insertRequest(r) { return insert(t.requests, r); },
    async getRequest(id) { return get(t.requests, id); },
    async updateRequest(id, changes) { return patch(t.requests, id, changes); },
    async findRequests({ seekerId, listingId, listingIds, status, partnerId, respondByBefore } = {}) {
      const st = asList(status);
      const ids = listingIds ? new Set(listingIds) : null;
      return [...t.requests.values()]
        .filter(
          (r) =>
            (!seekerId || r.seekerId === seekerId) &&
            (!listingId || r.listingId === listingId) &&
            (!ids || ids.has(r.listingId)) &&
            (!st || st.includes(r.status)) &&
            (!partnerId || r.partnerId === partnerId) &&
            (!respondByBefore || r.respondBy < respondByBefore),
        )
        .map(clone);
    },
    async insertHandover(h) { t.handovers.set(h.requestId, clone(h)); return clone(h); },
    async getHandover(requestId) { return clone(t.handovers.get(requestId)) ?? null; },
    async updateHandover(requestId, changes) {
      const cur = t.handovers.get(requestId);
      if (!cur) return null;
      const next = { ...cur, ...clone(changes) };
      t.handovers.set(requestId, next);
      return clone(next);
    },
    async findHandoverByCode(code) {
      for (const h of t.handovers.values()) {
        if (h.dropoffCode === code) return { handover: clone(h), kind: 'DROP' };
        if (h.collectionCode === code) return { handover: clone(h), kind: 'COLLECT' };
      }
      return null;
    },

    // -------------------------------------------------------- notifications
    async insertNotification(n) { return insert(t.notifications, n); },
    async getNotification(id) { return get(t.notifications, id); },
    async listNotifications(userId, { unreadOnly = false, limit = 100 } = {}) {
      return [...t.notifications.values()]
        .filter((n) => n.userId === userId && (!unreadOnly || !n.readAt))
        .reverse()
        .slice(0, limit)
        .map(clone);
    },
    async updateNotification(id, changes) { return patch(t.notifications, id, changes); },
    async markAllNotificationsRead(userId, at) {
      for (const n of t.notifications.values()) if (n.userId === userId && !n.readAt) n.readAt = at;
    },
    async getPrefs(userId) { return clone(t.prefs.get(userId)) ?? null; },
    async setPrefs(userId, prefs) { t.prefs.set(userId, { userId, ...clone(prefs) }); return clone(t.prefs.get(userId)); },

    // ---------------------------------------------------- reports / devices
    async insertReport(r) { return insert(t.reports, { resolutionNote: null, resolvedBy: null, resolvedAt: null, ...r }); },
    async getReport(id) { return get(t.reports, id); },
    async updateReport(id, changes) { return patch(t.reports, id, changes); },
    async listReports() { return [...t.reports.values()].map(clone); },
    async upsertDevice(d) { t.devices.set(`${d.userId}:${d.token}`, clone(d)); },
    async listDevices(userId) { return [...t.devices.values()].filter((d) => d.userId === userId).map(clone); },
    async removeDevice(userId, token) { return t.devices.delete(`${userId}:${token}`); },

    // ---------------------------------------------------------------- audit
    async insertAudit(a) { t.audit.push(clone(a)); },
    async listAudit({ limit = 100, action, objectId } = {}) {
      return t.audit
        .filter((a) => (!action || a.action === action) && (!objectId || a.objectId === objectId))
        .slice()
        .reverse()
        .slice(0, limit)
        .map(clone);
    },
  };
  return repo;
}
