import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { listingForm, publish, requestForm, startApp } from './helpers.js';

describe('authorization (FR-UAM-06)', () => {
  let t, member, reviewer, partner, admin, auditor;
  before(async () => {
    t = await startApp();
    member = await t.makeUser();
    reviewer = await t.makeUser({ role: 'REVIEWER' });
    partner = await t.makeUser({ role: 'PARTNER_STAFF', partnerId: 'p1' });
    admin = await t.makeUser({ role: 'ADMIN' });
    auditor = await t.makeUser({ role: 'AUDITOR' });
  });
  after(() => t.close());

  const matrix = [
    // [method, url, body, allowed roles]
    ['GET', '/api/v1/admin/dashboard', undefined, ['admin']],
    ['GET', '/api/v1/admin/params', undefined, ['admin']],
    ['PUT', '/api/v1/admin/params', { minValidityDays: 90 }, ['admin']],
    ['GET', '/api/v1/admin/restricted', undefined, ['admin']],
    ['GET', '/api/v1/admin/reports', undefined, ['admin']],
    ['POST', '/api/v1/admin/jobs/expiry', undefined, ['admin']],
    ['GET', '/api/v1/admin/audit', undefined, ['admin', 'auditor']],
    ['GET', '/api/v1/reviews/queue', undefined, ['reviewer', 'admin']],
    ['GET', '/api/v1/handovers/worklist', undefined, ['partner', 'admin']],
    ['GET', '/api/v1/listings/mine', undefined, ['member']],
    ['GET', '/api/v1/requests', undefined, ['member']],
  ];

  it('enforces the role matrix: 401 anonymous, 403 wrong role, 200 allowed', async () => {
    const users = { member, reviewer, partner, admin, auditor };
    for (const [method, url, json, allowed] of matrix) {
      assert.equal((await t.call(method, url, { json })).status, 401, `anon ${url}`);
      for (const [name, u] of Object.entries(users)) {
        const res = await t.call(method, url, { token: u.token, json });
        if (allowed.includes(name)) assert.equal(res.status, 200, `${name} ${method} ${url} -> ${res.status} ${JSON.stringify(res.data)}`);
        else assert.equal(res.status, 403, `${name} ${method} ${url} -> ${res.status}`);
      }
    }
  });

  it('a blocked account loses access immediately', async () => {
    const u = await t.makeUser();
    assert.equal((await t.call('GET', '/api/v1/users/me', { token: u.token })).status, 200);
    await t.ctx.repo.updateUser(u.id, { status: 'BLOCKED' });
    assert.equal((await t.call('GET', '/api/v1/users/me', { token: u.token })).status, 401);
    assert.equal((await t.call('POST', '/api/v1/auth/login', { json: { identifier: u.mobile, password: 'Password1' } })).data.code, 'ERR_ACCOUNT_BLOCKED');
  });

  it('an access token signed with another secret or role claim cannot be forged', async () => {
    const jwt = (await import('jsonwebtoken')).default;
    const forged = jwt.sign({ role: 'ADMIN' }, 'some-other-secret-value-123', { subject: member.id, issuer: 'pillpal' });
    assert.equal((await t.call('GET', '/api/v1/admin/dashboard', { token: forged })).status, 401);
    // role comes from the database, not the token: a stale ADMIN claim does not elevate a member
    const stale = jwt.sign({ role: 'ADMIN' }, t.ctx.config.jwtSecret, { subject: member.id, issuer: 'pillpal' });
    assert.equal((await t.call('GET', '/api/v1/admin/dashboard', { token: stale })).status, 403);
  });

  it('answers malformed JSON and unknown routes with the standard error shape', async () => {
    const bad = await fetch(`${t.base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{oops' });
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).code, 'ERR_BAD_JSON');
    const missing = await t.call('GET', '/api/v1/nope');
    assert.equal(missing.status, 404);
    assert.equal(missing.data.code, 'ERR_NOT_FOUND');
    const v = await t.call('POST', '/api/v1/auth/login', { json: { identifier: 1 } });
    assert.equal(v.data.code, 'ERR_VALIDATION');
    assert.ok(Array.isArray(v.data.details));
  });

  it('does not leak internals in errors or headers', async () => {
    const res = await t.call('GET', '/health');
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    const err = await t.call('GET', '/api/v1/listings/%00');
    assert.doesNotMatch(JSON.stringify(err.data), /at .*\.js|node_modules/);
  });
});

describe('admin: parameters, restricted list, audit', () => {
  let t, admin, member, reviewer;
  before(async () => {
    t = await startApp();
    admin = await t.makeUser({ role: 'ADMIN' });
    member = await t.makeUser();
    reviewer = await t.makeUser({ role: 'REVIEWER' });
  });
  after(() => t.close());

  it('validates parameter ranges and audits every change with before/after', async () => {
    assert.equal((await t.call('PUT', '/api/v1/admin/params', { token: admin.token, json: { minValidityDays: 0 } })).data.code, 'ERR_PARAM_RANGE');
    assert.equal((await t.call('PUT', '/api/v1/admin/params', { token: admin.token, json: { bogus: 1 } })).status, 400);
    const ok = await t.call('PUT', '/api/v1/admin/params', { token: admin.token, json: { maxActiveRequests: 1 } });
    assert.equal(ok.data.maxActiveRequests, 1);
    const log = await t.call('GET', '/api/v1/admin/audit?action=PARAMS_CHANGED', { token: admin.token });
    assert.equal(log.data[0].details.before.maxActiveRequests, 3);
    assert.equal(log.data[0].details.after.maxActiveRequests, 1);
    assert.equal(log.data[0].actorId, admin.id);
  });

  it('the new maxActiveRequests applies immediately', async () => {
    const donor = await t.makeUser();
    const a = await publish(t, donor, reviewer, {});
    const b = await publish(t, donor, reviewer, {});
    const post = (id) => t.call('POST', '/api/v1/requests', { token: member.token, form: requestForm({ listingId: id, quantity: 1, partnerId: 'p1' }) });
    assert.equal((await post(a.id)).status, 201);
    assert.equal((await post(b.id)).data.code, 'ERR_REQUEST_LIMIT');
  });

  it('manages the restricted list; new terms block publishing at once', async () => {
    const add = await t.call('POST', '/api/v1/admin/restricted', { token: admin.token, json: { term: 'Panadol' } });
    assert.equal(add.status, 201);
    assert.ok(add.data.includes('panadol'));
    const res = await t.call('POST', '/api/v1/listings', { token: member.token, form: await listingForm(t, {}) });
    assert.equal(res.data.code, 'ERR_RESTRICTED_MEDICINE');
    const cat = await t.call('GET', '/api/v1/catalog');
    assert.ok(!cat.data.some((c) => c.nameEn === 'Panadol')); // hidden from the add-medicine picker too
    const del = await t.call('DELETE', '/api/v1/admin/restricted/Panadol', { token: admin.token });
    assert.ok(!del.data.includes('panadol'));
    assert.equal((await t.call('DELETE', '/api/v1/admin/restricted/never-there', { token: admin.token })).status, 404);
    assert.equal((await t.call('POST', '/api/v1/listings', { token: member.token, form: await listingForm(t, {}) })).status, 201);
  });

  it('keeps an append-only audit trail of sensitive actions', async () => {
    const entries = await t.ctx.repo.listAudit({ limit: 500 });
    const actions = new Set(entries.map((e) => e.action));
    for (const a of ['PARAMS_CHANGED', 'LISTING_CREATED', 'RESTRICTED_TERM_ADDED', 'RESTRICTED_TERM_REMOVED']) assert.ok(actions.has(a), a);
    assert.ok(entries.every((e) => e.id && e.createdAt));
    // the repository exposes no way to update or delete audit rows
    assert.equal(typeof t.ctx.repo.updateAudit, 'undefined');
    assert.equal(typeof t.ctx.repo.deleteAudit, 'undefined');
  });

  it('shows dashboard counters and the review queue with SLA state', async () => {
    const donor = await t.makeUser();
    await t.call('POST', '/api/v1/listings', { token: donor.token, form: await listingForm(t, {}) });
    const q1 = await t.call('GET', '/api/v1/reviews/queue', { token: reviewer.token });
    assert.equal(q1.data.at(-1).slaBreached, false);
    t.advanceHours(25);
    const q2 = await t.call('GET', '/api/v1/reviews/queue', { token: reviewer.token });
    assert.ok(q2.data.some((l) => l.slaBreached));
    const dash = await t.call('GET', '/api/v1/admin/dashboard', { token: admin.token });
    assert.ok(dash.data.users >= 4);
    assert.ok(dash.data.listingsByStatus.PENDING_REVIEW >= 1);
  });

  it('staff accounts cannot create listings', async () => {
    const created = await t.call('POST', '/api/v1/listings', { token: reviewer.token, form: await listingForm(t, {}) });
    assert.equal(created.status, 403); // staff accounts cannot donate at all
  });
});

describe('notifications, reports, devices', () => {
  let t, a, b;
  before(async () => {
    t = await startApp();
    a = await t.makeUser();
    b = await t.makeUser();
  });
  after(() => t.close());

  it('lists, marks read and keeps notifications private per user', async () => {
    const donor = await t.makeUser();
    const reviewer = await t.makeUser({ role: 'REVIEWER' });
    await publish(t, donor, reviewer, {});
    const list = await t.call('GET', '/api/v1/notifications', { token: donor.token });
    assert.ok(list.data.length >= 2);
    assert.ok(list.data.every((n) => typeof n.en === 'string' && typeof n.ar === 'string'));
    assert.ok(list.data.some((n) => /[\u0600-\u06FF]/.test(n.ar)));
    const first = list.data.find((n) => !n.read);
    assert.equal((await t.call('PATCH', `/api/v1/notifications/${first.id}/read`, { token: b.token })).status, 404);
    assert.equal((await t.call('PATCH', `/api/v1/notifications/${first.id}/read`, { token: donor.token })).data.read, true);
    assert.equal((await t.call('POST', '/api/v1/notifications/read-all', { token: donor.token })).status, 204);
    assert.equal((await t.call('GET', '/api/v1/notifications?unread=true', { token: donor.token })).data.length, 0);
  });

  it('mandatory notifications ignore the channel preferences (FR-NTF-03)', async () => {
    await t.call('PUT', '/api/v1/users/me/notification-preferences', { token: a.token, json: { push: false, sms: false, email: false } });
    await t.ctx.repo.insertNotification({ id: 'x', userId: a.id, template: 'safety_reminder', params: {}, mandatory: true, channels: [], readAt: null, createdAt: t.clock.iso() });
    const { notify } = await import('../src/services/notifications.js');
    const optional = await notify(t.ctx, a.id, 'welcome');
    const mandatory = await notify(t.ctx, a.id, 'safety_reminder', {}, { mandatory: true });
    assert.deepEqual(optional.channels, ['in_app']);
    assert.ok(mandatory.channels.includes('push') && mandatory.channels.includes('sms'));
  });

  it('accepts reports and device tokens, and validates them', async () => {
    const donor = await t.makeUser();
    const reviewer = await t.makeUser({ role: 'REVIEWER' });
    const l = await publish(t, donor, reviewer, {});
    const bad = await t.call('POST', '/api/v1/reports', { token: a.token, json: { targetType: 'LISTING', targetId: l.id, category: 'x', description: 'ab' } });
    assert.equal(bad.status, 400);
    const ok = await t.call('POST', '/api/v1/reports', { token: a.token, json: { targetType: 'LISTING', targetId: l.id, category: 'unsafe', description: 'Looks tampered with' } });
    assert.equal(ok.status, 201);
    assert.equal((await t.call('POST', '/api/v1/reports', { token: a.token, json: { targetType: 'LISTING', targetId: 'nope', category: 'unsafe', description: 'Looks tampered' } })).status, 404);
    assert.equal((await t.call('POST', '/api/v1/reports', { json: { targetType: 'LISTING', targetId: l.id, category: 'u', description: 'xxxxx' } })).status, 401);
    assert.equal((await t.call('POST', '/api/v1/devices', { token: a.token, json: { fcmToken: 'token-12345', platform: 'android' } })).status, 204);
    assert.equal((await t.call('POST', '/api/v1/devices', { token: a.token, json: { fcmToken: 'token-12345', platform: 'palm' } })).status, 400);
    assert.equal((await t.ctx.repo.listDevices(a.id)).length, 1);
  });
});

describe('demo mode', () => {
  it('is available in development and absent when disabled', async () => {
    const on = await startApp({ enableDemo: true });
    const off = await startApp({ enableDemo: false });
    try {
      const u = await on.makeUser();
      assert.equal((await on.call('POST', '/api/v1/demo/advance', { token: u.token })).status, 204);
      const v = await off.makeUser();
      assert.equal((await off.call('POST', '/api/v1/demo/advance', { token: v.token })).status, 404);
    } finally {
      await on.close();
      await off.close();
    }
  });

  it('refuses a demo OTP configuration in production', async () => {
    const { loadConfig } = await import('../src/config.js');
    const prev = { ...process.env };
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'a-very-long-production-secret-value';
    process.env.CORS_ORIGINS = 'https://app.pillpal.example';
    process.env.DATABASE_URL = 'postgres://pillpal:pass@localhost:5432/pillpal';
    try {
      assert.equal(loadConfig().demoOtp, null);
      assert.equal(loadConfig().enableDemo, false);
      assert.throws(() => loadConfig({ demoOtp: '123456' }), /DEMO_OTP/);
      delete process.env.JWT_SECRET;
      assert.throws(() => loadConfig(), /JWT_SECRET/);
    } finally {
      process.env = prev;
    }
  });
});
