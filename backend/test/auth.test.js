import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { POLICY_VERSION } from '../src/constants.js';
import { PASSWORD, startApp } from './helpers.js';

const reg = { name: 'Sara Ali', mobile: '01012345678', password: PASSWORD, governorateId: 1, acceptedPolicyVersion: POLICY_VERSION };

describe('auth', () => {
  let t;
  before(async () => { t = await startApp(); });
  after(() => t.close());

  it('registers with OTP, stores the policy version and timestamp', async () => {
    assert.equal((await t.call('POST', '/api/v1/auth/register', { json: reg })).status, 202);
    const bad = await t.call('POST', '/api/v1/auth/verify-otp', { json: { mobile: reg.mobile, code: '000000' } });
    assert.equal(bad.status, 400);
    assert.equal(bad.data.code, 'ERR_OTP_INVALID');
    const ok = await t.call('POST', '/api/v1/auth/verify-otp', { json: { mobile: reg.mobile, code: '123456' } });
    assert.equal(ok.status, 201);
    assert.ok(ok.data.accessToken && ok.data.refreshToken);
    assert.equal(ok.data.user.role, 'MEMBER');
    assert.equal(ok.data.user.passwordHash, undefined);
    const stored = await t.ctx.repo.findUserByMobile(reg.mobile);
    assert.equal(stored.policyVersion, POLICY_VERSION);
    assert.ok(stored.policyAcceptedAt);
    assert.notEqual(stored.passwordHash, PASSWORD);
  });

  it('rejects a duplicate mobile, weak password, bad mobile and missing policy acceptance', async () => {
    assert.equal((await t.call('POST', '/api/v1/auth/register', { json: reg })).data.code, 'ERR_MOBILE_EXISTS');
    const other = { ...reg, mobile: '01112345678' };
    assert.equal((await t.call('POST', '/api/v1/auth/register', { json: { ...other, password: 'short' } })).data.code, 'ERR_PASSWORD_WEAK');
    assert.equal((await t.call('POST', '/api/v1/auth/register', { json: { ...other, mobile: '12345' } })).data.code, 'ERR_MOBILE_INVALID');
    assert.equal((await t.call('POST', '/api/v1/auth/register', { json: { ...other, acceptedPolicyVersion: 'old' } })).data.code, 'ERR_POLICY_REQUIRED');
  });

  it('locks the OTP after 3 wrong attempts, even if the right code follows', async () => {
    const m = '01212345678';
    await t.call('POST', '/api/v1/auth/register', { json: { ...reg, mobile: m } });
    for (let i = 0; i < 3; i++) {
      assert.equal((await t.call('POST', '/api/v1/auth/verify-otp', { json: { mobile: m, code: '111111' } })).status, 400);
    }
    const locked = await t.call('POST', '/api/v1/auth/verify-otp', { json: { mobile: m, code: '123456' } });
    assert.equal(locked.status, 429);
    assert.equal(locked.data.code, 'ERR_OTP_ATTEMPTS');
  });

  it('allows resend only after 60 seconds, and a resend resets the attempts', async () => {
    const m = '01212345678';
    const early = await t.call('POST', '/api/v1/auth/resend-otp', { json: { mobile: m } });
    assert.equal(early.status, 429);
    assert.equal(early.data.code, 'ERR_OTP_RESEND_WAIT');
    t.clock.advance(61_000);
    assert.equal((await t.call('POST', '/api/v1/auth/resend-otp', { json: { mobile: m } })).status, 202);
    const ok = await t.call('POST', '/api/v1/auth/verify-otp', { json: { mobile: m, code: '123456' } });
    assert.equal(ok.status, 201);
  });

  it('expires the OTP after 5 minutes', async () => {
    const m = '01512345678';
    await t.call('POST', '/api/v1/auth/register', { json: { ...reg, mobile: m } });
    t.clock.advance(5 * 60_000 + 1000);
    const r = await t.call('POST', '/api/v1/auth/verify-otp', { json: { mobile: m, code: '123456' } });
    assert.equal(r.data.code, 'ERR_OTP_EXPIRED');
  });

  it('logs in by mobile; wrong credentials give the same generic error', async () => {
    const ok = await t.call('POST', '/api/v1/auth/login', { json: { identifier: reg.mobile, password: PASSWORD } });
    assert.equal(ok.status, 200);
    const wrongPw = await t.call('POST', '/api/v1/auth/login', { json: { identifier: reg.mobile, password: 'Wrong123' } });
    const noUser = await t.call('POST', '/api/v1/auth/login', { json: { identifier: '01099990000', password: 'Wrong123' } });
    assert.equal(wrongPw.status, 401);
    assert.equal(noUser.status, 401);
    assert.deepEqual(wrongPw.data, noUser.data);
  });

  it('rotates refresh tokens: a used token cannot be reused', async () => {
    const login = await t.call('POST', '/api/v1/auth/login', { json: { identifier: reg.mobile, password: PASSWORD } });
    const r1 = await t.call('POST', '/api/v1/auth/refresh', { json: { refreshToken: login.data.refreshToken } });
    assert.equal(r1.status, 200);
    assert.notEqual(r1.data.refreshToken, login.data.refreshToken);
    const reuse = await t.call('POST', '/api/v1/auth/refresh', { json: { refreshToken: login.data.refreshToken } });
    assert.equal(reuse.status, 401);
  });

  it('requires a valid access token', async () => {
    assert.equal((await t.call('GET', '/api/v1/users/me')).status, 401);
    assert.equal((await t.call('GET', '/api/v1/users/me', { token: 'garbage' })).status, 401);
  });

  it('password reset revokes existing refresh tokens', async () => {
    const login = await t.call('POST', '/api/v1/auth/login', { json: { identifier: reg.mobile, password: PASSWORD } });
    t.clock.advance(61_000);
    assert.equal((await t.call('POST', '/api/v1/auth/forgot-password', { json: { mobile: reg.mobile } })).status, 202);
    // unknown numbers get the same answer (no account discovery)
    assert.equal((await t.call('POST', '/api/v1/auth/forgot-password', { json: { mobile: '01099990001' } })).status, 202);
    const weak = await t.call('POST', '/api/v1/auth/reset-password', { json: { mobile: reg.mobile, code: '123456', newPassword: 'weak' } });
    assert.equal(weak.data.code, 'ERR_PASSWORD_WEAK');
    const reset = await t.call('POST', '/api/v1/auth/reset-password', { json: { mobile: reg.mobile, code: '123456', newPassword: 'NewPass99' } });
    assert.equal(reset.status, 204);
    assert.equal((await t.call('POST', '/api/v1/auth/refresh', { json: { refreshToken: login.data.refreshToken } })).status, 401);
    assert.equal((await t.call('POST', '/api/v1/auth/login', { json: { identifier: reg.mobile, password: PASSWORD } })).status, 401);
    assert.equal((await t.call('POST', '/api/v1/auth/login', { json: { identifier: reg.mobile, password: 'NewPass99' } })).status, 200);
  });

  it('rate-limits the auth routes', async () => {
    const limited = await startApp({ authRateLimitPerMin: 3 });
    try {
      const codes = [];
      for (let i = 0; i < 5; i++) {
        codes.push((await limited.call('POST', '/api/v1/auth/login', { json: { identifier: '01000000000', password: 'x' } })).status);
      }
      assert.deepEqual(codes, [401, 401, 401, 429, 429]);
    } finally {
      await limited.close();
    }
  });

  it('never audits secrets', async () => {
    const entries = await t.ctx.repo.listAudit({ limit: 500 });
    assert.ok(entries.length > 0);
    assert.doesNotMatch(JSON.stringify(entries), /Password1|NewPass99|123456|passwordHash/);
  });
});

describe('users', () => {
  let t;
  before(async () => { t = await startApp(); });
  after(() => t.close());

  it('updates the profile, validates email uniqueness, and persists preferences', async () => {
    const a = await t.makeUser();
    const b = await t.makeUser();
    const upd = await t.call('PATCH', '/api/v1/users/me', { token: a.token, json: { name: 'New Name', email: 'A@Example.com', language: 'ar' } });
    assert.equal(upd.status, 200);
    assert.equal(upd.data.email, 'a@example.com');
    assert.equal(upd.data.language, 'ar');
    const dup = await t.call('PATCH', '/api/v1/users/me', { token: b.token, json: { email: 'a@example.com' } });
    assert.equal(dup.data.code, 'ERR_EMAIL_EXISTS');
    const unknown = await t.call('PATCH', '/api/v1/users/me', { token: a.token, json: { role: 'ADMIN' } });
    assert.equal(unknown.status, 400); // cannot escalate privileges through the profile
    const pref = await t.call('PUT', '/api/v1/users/me/notification-preferences', { token: a.token, json: { email: true, sms: false } });
    assert.deepEqual(pref.data, { push: true, sms: false, email: true });
  });

  it('changes password and revokes sessions', async () => {
    const a = await t.makeUser();
    const wrong = await t.call('POST', '/api/v1/users/me/change-password', { token: a.token, json: { currentPassword: 'nope1234', newPassword: 'Another123' } });
    assert.equal(wrong.status, 401);
    const ok = await t.call('POST', '/api/v1/users/me/change-password', { token: a.token, json: { currentPassword: PASSWORD, newPassword: 'Another123' } });
    assert.equal(ok.status, 204);
    assert.equal((await t.call('POST', '/api/v1/auth/refresh', { json: { refreshToken: a.refreshToken } })).status, 401);
  });

  it('deletion anonymises the account and blocks further access', async () => {
    const a = await t.makeUser();
    assert.equal((await t.call('DELETE', '/api/v1/users/me', { token: a.token })).status, 204);
    const stored = await t.ctx.repo.getUser(a.id);
    assert.equal(stored.status, 'DELETED');
    assert.equal(stored.name, 'Deleted user');
    assert.notEqual(stored.mobile, a.mobile);
    assert.equal((await t.call('GET', '/api/v1/users/me', { token: a.token })).status, 401);
  });

  it('serves reference data publicly', async () => {
    assert.equal((await t.call('GET', '/api/v1/governorates')).data.length, 19);
    const partners = await t.call('GET', '/api/v1/partners?governorateId=1');
    assert.ok(partners.data.length >= 2);
    assert.ok(partners.data.every((p) => p.governorateId === 1 && p.licenseNo === undefined));
    const cat = await t.call('GET', '/api/v1/catalog?q=بنادول');
    assert.equal(cat.data[0].nameEn, 'Panadol');
  });
});
