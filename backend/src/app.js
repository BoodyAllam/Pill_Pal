import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { ROLES } from './constants.js';
import { createStorage } from './files.js';
import { createMemoryRepo } from './db/memory-repo.js';
import { createSmsProvider } from './sms.js';
import { createPushProvider } from './push.js';
import { createEmailProvider } from './email.js';
import { createClock } from './util.js';
import { notFound } from './errors.js';
import {
  anonymousActor, authenticate, errorHandler, optionalAuth, parse, rateLimit, requireRole, upload,
} from './middleware.js';
import { schemas as S } from './schemas.js';
import * as auth from './services/auth.js';
import * as users from './services/users.js';
import * as ref from './services/reference.js';
import * as listings from './services/listings.js';
import * as requests from './services/requests.js';
import * as notifications from './services/notifications.js';
import * as staff from './services/staff.js';

const { MEMBER, REVIEWER, PARTNER_STAFF, ADMIN, AUDITOR } = ROLES;

/**
 * Builds the Express app. Everything environment-specific (database, file storage, SMS, clock)
 * is injected, so tests and the real server differ only in what they pass in.
 */
export function createApp(config, deps = {}) {
  const clock = deps.clock ?? createClock();
  const repo = deps.repo ?? createMemoryRepo();
  const storage = deps.storage ?? createStorage(config);
  const sms = deps.sms ?? createSmsProvider(config);
  const push = deps.push ?? createPushProvider(config);
  const email = deps.email ?? createEmailProvider(config);
  const ctx = { config, repo, clock, storage, sms, push, email };

  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', config.trustProxy);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: config.corsOrigins }));
  app.use(express.json({ limit: '100kb' }));
  if (config.logRequests) {
    app.use((req, res, next) => {
      res.on('finish', () => console.log(`${req.method} ${req.originalUrl} ${res.statusCode}`));
      next();
    });
  }

  // Public listing photos only when disk-backed. Prescriptions live in privateDir and are NOT served here.
  if (storage.kind === 'disk' || !storage.kind) {
    app.use('/files', express.static(config.uploadDir, { dotfiles: 'deny', index: false, maxAge: '7d' }));
  }
  app.get('/live', (_req, res) => res.json({ status: 'alive', repo: repo.kind }));
  const checkReadiness = async () => {
    try {
      if (typeof repo.ping === 'function') await repo.ping();
      return true;
    } catch {
      return false;
    }
  };
  app.get('/ready', async (_req, res) => {
    if (await checkReadiness()) return res.json({ status: 'ready', repo: repo.kind });
    return res.status(503).json({ status: 'not_ready', repo: repo.kind, code: 'ERR_DB_UNAVAILABLE' });
  });
  app.get('/health', async (_req, res) => {
    if (await checkReadiness()) return res.json({ status: 'ok', repo: repo.kind });
    return res.status(503).json({ status: 'error', repo: repo.kind, code: 'ERR_DB_UNAVAILABLE' });
  });

  const api = express.Router();
  const needAuth = authenticate(ctx);
  const member = [needAuth, requireRole(MEMBER)];
  const reviewer = [needAuth, requireRole(REVIEWER, ADMIN)];
  const partnerStaff = [needAuth, requireRole(PARTNER_STAFF, ADMIN)];
  const admin = [needAuth, requireRole(ADMIN)];
  const actorOf = (req) => req.user ?? { id: null, role: null, ip: req.ip };
  const userOrIp = (req) => req.user?.id ?? req.ip;
  const authLimit = rateLimit({ perMinute: config.authRateLimitPerMin, clock, scope: 'auth', keyFn: (req) => req.ip });
  const writeLimit = rateLimit({ perMinute: config.writeRateLimitPerMin, clock, scope: 'write', keyFn: userOrIp });
  const handoverLimit = rateLimit({ perMinute: config.handoverRateLimitPerMin, clock, scope: 'handover', keyFn: userOrIp });
  const adminLimit = rateLimit({ perMinute: config.adminRateLimitPerMin, clock, scope: 'admin', keyFn: userOrIp });
  const searchLimit = rateLimit({ perMinute: config.searchRateLimitPerMin ?? 60, clock, scope: 'search', keyFn: (req) => req.ip });

  // ---------------------------------------------------------------- auth
  const a = express.Router();
  a.use(anonymousActor, authLimit);
  a.post('/register', async (req, res) => {
    await auth.register(ctx, actorOf(req), parse(S.register, req.body));
    res.status(202).json({ message: 'OTP sent' });
  });
  a.post('/verify-otp', async (req, res) => res.status(201).json(await auth.verifyOtp(ctx, actorOf(req), parse(S.verifyOtp, req.body))));
  a.post('/resend-otp', async (req, res) => {
    await auth.resendOtp(ctx, actorOf(req), parse(S.mobileOnly, req.body));
    res.status(202).json({ message: 'OTP sent' });
  });
  a.post('/login', async (req, res) => res.json(await auth.login(ctx, actorOf(req), parse(S.login, req.body))));
  a.post('/refresh', async (req, res) => res.json(await auth.refresh(ctx, actorOf(req), parse(S.refresh, req.body))));
  a.post('/logout', async (req, res) => {
    await auth.logout(ctx, req.body ?? {});
    res.status(204).end();
  });
  a.post('/forgot-password', async (req, res) => {
    await auth.forgotPassword(ctx, actorOf(req), parse(S.mobileOnly, req.body));
    res.status(202).json({ message: 'If the number is registered, a code was sent' });
  });
  a.post('/reset-password', async (req, res) => {
    await auth.resetPassword(ctx, actorOf(req), parse(S.resetPassword, req.body));
    res.status(204).end();
  });
  api.use('/auth', a);

  // ------------------------------------------------------------ reference
  api.get('/governorates', async (_req, res) => res.json(await ref.listGovernorates(ctx)));
  api.get('/locations', async (_req, res) => res.json(await ref.listGovernorates(ctx)));
  api.get('/categories', async (_req, res) => res.json(await ref.listCategories(ctx)));
  api.get('/catalog', searchLimit, async (req, res) => res.json(await ref.searchCatalog(ctx, { q: req.query.q })));
  api.get('/partners', async (req, res) => {
    const governorateId = req.query.governorateId ? Number(req.query.governorateId) : undefined;
    res.json(await ref.listPartners(ctx, { governorateId }));
  });

  // ---------------------------------------------------------------- users
  api.get('/users/me', needAuth, async (req, res) => res.json(await users.getMe(ctx, req.user)));
  api.patch('/users/me', needAuth, async (req, res) => res.json(await users.updateMe(ctx, req.user, parse(S.updateMe, req.body))));
  api.post('/users/me/change-password', needAuth, authLimit, async (req, res) => {
    await users.changePassword(ctx, req.user, parse(S.changePassword, req.body));
    res.status(204).end();
  });
  api.delete('/users/me', needAuth, async (req, res) => {
    await users.deleteMe(ctx, req.user);
    res.status(204).end();
  });
  api.get('/users/me/notification-preferences', needAuth, async (req, res) => res.json(await users.getPrefs(ctx, req.user)));
  api.put('/users/me/notification-preferences', needAuth, async (req, res) =>
    res.json(await users.setPrefs(ctx, req.user, parse(S.prefs, req.body))));

  // ------------------------------------------------------------- listings
  // Order matters: /search and /mine must be registered before /:id
  api.get('/listings/search', searchLimit, optionalAuth(ctx), async (req, res) =>
    res.json(await listings.searchListings(ctx, req.user, parse(S.search, req.query))));
  api.get('/listings/mine', ...member, async (req, res) => res.json(await listings.myListings(ctx, req.user)));
  api.post('/listings', ...member, writeLimit, upload.array('images', 5), async (req, res) => {
    res.status(201).json(await listings.createListing(ctx, req.user, parse(S.createListing, req.body), req.files ?? []));
  });
  api.get('/listings/:id', optionalAuth(ctx), async (req, res) => res.json(await listings.getListing(ctx, req.user, req.params.id)));
  api.post('/listings/:id/images', ...member, writeLimit, upload.array('images', 5), async (req, res) => {
    const opts = parse(S.addImages, req.body);
    res.status(201).json(await listings.addImages(ctx, req.user, req.params.id, req.files ?? [], opts));
  });
  api.patch('/listings/:id', ...member, writeLimit, async (req, res) =>
    res.json(await listings.updateListing(ctx, req.user, req.params.id, parse(S.updateListing, req.body))));

  // ------------------------------------------------------------- requests
  api.post('/requests', ...member, writeLimit, upload.single('prescription'), async (req, res) => {
    res.status(201).json(await requests.createRequest(ctx, req.user, parse(S.createRequest, req.body), req.file));
  });
  api.get('/requests', ...member, async (req, res) =>
    res.json(await requests.listRequests(ctx, req.user, parse(S.listRequests, req.query).role)));
  api.get('/requests/:id', needAuth, async (req, res) => res.json(await requests.getRequest(ctx, req.user, req.params.id)));
  api.get('/requests/:id/prescription', needAuth, async (req, res) => {
    const buf = await requests.readPrescription(ctx, req.user, req.params.id);
    res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store' }).send(buf);
  });
  api.patch('/requests/:id', ...member, writeLimit, async (req, res) =>
    res.json(await requests.respond(ctx, req.user, req.params.id, parse(S.respondRequest, req.body))));

  // -------------------------------------------- notifications, reports, devices
  api.get('/notifications', needAuth, async (req, res) =>
    res.json(await notifications.listNotifications(ctx, req.user, { unreadOnly: req.query.unread === 'true' })));
  api.post('/notifications/read-all', needAuth, async (req, res) => {
    await notifications.markAllRead(ctx, req.user);
    res.status(204).end();
  });
  api.patch('/notifications/:id/read', needAuth, async (req, res) =>
    res.json(await notifications.markRead(ctx, req.user, req.params.id)));
  api.post('/reports', needAuth, async (req, res) => res.status(201).json(await users.createReport(ctx, req.user, parse(S.report, req.body))));
  api.post('/devices', needAuth, async (req, res) => {
    await users.registerDevice(ctx, req.user, parse(S.device, req.body));
    res.status(204).end();
  });

  // ------------------------------------------------- reviewer (FR-REV)
  api.get('/reviews/queue', ...reviewer, async (_req, res) => res.json(await staff.reviewQueue(ctx)));
  api.get('/reviews/history', needAuth, requireRole(REVIEWER, ADMIN, AUDITOR), async (req, res) =>
    res.json(await staff.listReviewHistory(ctx, req.user, null)));
  api.get('/reviews/:listingId/history', needAuth, async (req, res) =>
    res.json(await staff.listReviewHistory(ctx, req.user, req.params.listingId)));
  api.patch('/reviews/:listingId', ...reviewer, async (req, res) =>
    res.json(await staff.reviewListing(ctx, req.user, req.params.listingId, parse(S.review, req.body))));

  // ---------------------------------------------- partner staff (FR-HND)
  api.get('/partner/profile', needAuth, requireRole(PARTNER_STAFF), async (req, res) =>
    res.json(await staff.getOwnPartner(ctx, req.user)));
  api.patch('/partner/profile', needAuth, requireRole(PARTNER_STAFF), async (req, res) =>
    res.json(await staff.updateOwnPartner(ctx, req.user, parse(S.partnerSelfUpdate, req.body))));
  api.get('/handovers/worklist', ...partnerStaff, async (req, res) => res.json(await staff.partnerWorklist(ctx, req.user)));
  api.post('/handovers/drop/preview', ...partnerStaff, handoverLimit, async (req, res) =>
    res.json(await staff.previewHandover(ctx, req.user, parse(S.handoverCode, req.body), 'DROP')));
  api.post('/handovers/collect/preview', ...partnerStaff, handoverLimit, async (req, res) =>
    res.json(await staff.previewHandover(ctx, req.user, parse(S.handoverCode, req.body), 'COLLECT')));
  api.post('/handovers/receive', ...partnerStaff, handoverLimit, async (req, res) =>
    res.json(await staff.receiveHandover(ctx, req.user, parse(S.receive, req.body))));
  api.post('/handovers/release', ...partnerStaff, handoverLimit, async (req, res) =>
    res.json(await staff.releaseHandover(ctx, req.user, parse(S.release, req.body))));
  api.post('/handovers/:requestId/disposition', ...partnerStaff, handoverLimit, async (req, res) =>
    res.json(await staff.recordDisposition(ctx, req.user, req.params.requestId, parse(S.disposition, req.body))));

  // --------------------------------------------------------------- admin
  api.use('/admin', adminLimit);
  api.get('/admin/dashboard', ...admin, async (_req, res) => res.json(await staff.dashboard(ctx)));
  api.get('/admin/params', ...admin, async (_req, res) => res.json(await staff.getParams(ctx)));
  api.put('/admin/params', ...admin, async (req, res) => res.json(await staff.setParams(ctx, req.user, parse(S.params, req.body))));
  api.get('/admin/users', ...admin, async (req, res) => res.json(await staff.listUsersForAdmin(ctx, parse(S.adminUsersQuery, req.query))));
  api.post('/admin/users', ...admin, async (req, res) => res.status(201).json(await staff.createUserByAdmin(ctx, req.user, parse(S.adminCreateUser, req.body))));
  api.patch('/admin/users/:id/status', ...admin, async (req, res) =>
    res.json(await staff.updateUserStatus(ctx, req.user, req.params.id, parse(S.userStatusUpdate, req.body))));
  api.get('/admin/restricted', ...admin, async (_req, res) => res.json(await staff.listRestricted(ctx)));
  api.post('/admin/restricted', ...admin, async (req, res) =>
    res.status(201).json(await staff.addRestricted(ctx, req.user, parse(S.term, req.body).term)));
  api.delete('/admin/restricted/:term', ...admin, async (req, res) =>
    res.json(await staff.removeRestricted(ctx, req.user, req.params.term)));
  api.get('/admin/categories', ...admin, async (_req, res) => res.json(await ref.listCategories(ctx)));
  api.post('/admin/categories', ...admin, async (req, res) =>
    res.status(201).json(await staff.createCategory(ctx, req.user, parse(S.category, req.body))));
  api.patch('/admin/categories/:id', ...admin, async (req, res) =>
    res.json(await staff.updateCategory(ctx, req.user, Number(req.params.id), parse(S.categoryUpdate, req.body))));
  api.get('/admin/catalog', ...admin, async (_req, res) => res.json(await staff.listCatalogForAdmin(ctx)));
  api.post('/admin/catalog', ...admin, async (req, res) =>
    res.status(201).json(await staff.createCatalogItem(ctx, req.user, parse(S.catalogCreate, req.body))));
  api.patch('/admin/catalog/:id', ...admin, async (req, res) =>
    res.json(await staff.updateCatalogItem(ctx, req.user, req.params.id, parse(S.catalogUpdate, req.body))));
  api.post('/admin/governorates', ...admin, async (req, res) =>
    res.status(201).json(await staff.createGovernorate(ctx, req.user, parse(S.governorateCreate, req.body))));
  api.patch('/admin/governorates/:id', ...admin, async (req, res) =>
    res.json(await staff.updateGovernorate(ctx, req.user, Number(req.params.id), parse(S.governorateUpdate, req.body))));
  api.get('/admin/partners', ...admin, async (_req, res) => res.json(await staff.listPartnersForAdmin(ctx)));
  api.post('/admin/partners', ...admin, async (req, res) =>
    res.status(201).json(await staff.createPartner(ctx, req.user, parse(S.createPartner, req.body))));
  api.patch('/admin/partners/:id', ...admin, async (req, res) =>
    res.json(await staff.updatePartner(ctx, req.user, req.params.id, parse(S.updatePartner, req.body))));
  api.post('/admin/partners/:id/verify-license', ...admin, async (req, res) =>
    res.json(await staff.verifyPartnerLicense(ctx, req.user, req.params.id, parse(S.verifyPartnerLicense, req.body))));
  api.get('/admin/reports', ...admin, async (_req, res) => res.json(await staff.listReports(ctx)));
  api.patch('/admin/reports/:id', ...admin, async (req, res) =>
    res.json(await staff.resolveReport(ctx, req.user, req.params.id, parse(S.reportResolution, req.body))));
  api.post('/admin/jobs/expiry', ...admin, async (_req, res) => res.json(await staff.runExpiryJob(ctx)));
  api.get('/admin/audit', needAuth, requireRole(ADMIN, AUDITOR), async (req, res) =>
    res.json(await staff.listAudit(ctx, parse(S.auditQuery, req.query))));

  // ---------------------------------------------------------------- demo
  if (config.enableDemo && !config.isProd) {
    api.post('/demo/advance', ...member, async (req, res) => {
      await staff.demoAdvance(ctx, req.user);
      res.status(204).end();
    });
  }

  app.use('/api/v1', api);
  app.use((_req, _res, next) => next(notFound('ERR_NOT_FOUND', 'Route not found')));
  app.use(errorHandler(ctx));
  return { app, ctx };
}
