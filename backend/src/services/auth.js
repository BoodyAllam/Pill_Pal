import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { POLICY_VERSION } from '../constants.js';
import {
  badRequest, conflict, forbidden, tooMany, unauthorized, unprocessable,
} from '../errors.js';
import { newId, randomOtp, safeEqual, sha256 } from '../util.js';
import { audit } from './audit.js';
import { notify } from './notifications.js';

const OTP_TTL_MS = 5 * 60 * 1000; // FR-UAM-02
const OTP_MAX_ATTEMPTS = 3;
const OTP_RESEND_MS = 60 * 1000;

export const MOBILE_RE = /^01[0125]\d{8}$/;
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const isStrongPassword = (v) => v.length >= 8 && v.length <= 72 && /[A-Za-z]/.test(v) && /\d/.test(v);

export function serializeUser(u) {
  return {
    id: u.id,
    name: u.name,
    mobile: u.mobile,
    email: u.email ?? null,
    role: u.role,
    governorateId: u.governorateId ?? null,
    area: u.area ?? null,
    language: u.language,
    verificationLevel: u.verificationLevel,
    status: u.status,
    partnerId: u.partnerId ?? null,
  };
}

// ------------------------------------------------------------------ tokens

export function signAccess(ctx, user) {
  return jwt.sign({ role: user.role, tv: user.tokenVersion ?? 0 }, ctx.config.jwtSecret, {
    subject: user.id,
    expiresIn: ctx.config.accessTtlSec,
    issuer: 'pillpal',
  });
}

export function verifyAccess(ctx, token) {
  try {
    return jwt.verify(token, ctx.config.jwtSecret, { issuer: 'pillpal' });
  } catch {
    throw unauthorized('ERR_TOKEN_INVALID', 'Invalid or expired token');
  }
}

async function issueTokens(ctx, user, repo = ctx.repo) {
  const refreshToken = crypto.randomBytes(48).toString('base64url');
  await repo.insertRefresh({
    id: newId(),
    userId: user.id,
    tokenHash: sha256(refreshToken),
    tokenVersion: user.tokenVersion ?? 0,
    expiresAt: new Date(ctx.clock.now().getTime() + ctx.config.refreshTtlSec * 1000).toISOString(),
    revokedAt: null,
  });
  return { accessToken: signAccess(ctx, user), refreshToken, user: serializeUser(user) };
}

// --------------------------------------------------------------------- otp

async function sendOtp(ctx, { purpose, mobile, payload = null }) {
  const key = `${purpose}:${mobile}`;
  const now = ctx.clock.now();
  const existing = await ctx.repo.getOtp(key);
  if (existing && now.getTime() - Date.parse(existing.lastSentAt) < OTP_RESEND_MS) {
    const wait = Math.ceil((OTP_RESEND_MS - (now.getTime() - Date.parse(existing.lastSentAt))) / 1000);
    throw tooMany('ERR_OTP_RESEND_WAIT', `Please wait ${wait} seconds before requesting a new code`, {
      retryAfterSec: wait,
    });
  }
  const code = ctx.config.demoOtp ?? randomOtp();
  await ctx.repo.putOtp({
    key,
    purpose,
    mobile,
    codeHash: sha256(code),
    attempts: 0,
    expiresAt: new Date(now.getTime() + OTP_TTL_MS).toISOString(),
    lastSentAt: now.toISOString(),
    payload: payload ?? existing?.payload ?? null,
  });
  await ctx.sms.send(mobile, `PillPal code: ${code}. Valid for 5 minutes.`);
}

/** Checks the code, enforcing expiry and the 3-attempt limit. Returns the challenge on success. */
async function checkOtp(ctx, key, code) {
  const rec = await ctx.repo.getOtp(key);
  if (!rec) throw badRequest('ERR_OTP_INVALID', 'Invalid or expired code');
  if (ctx.clock.now().getTime() > Date.parse(rec.expiresAt)) {
    await ctx.repo.deleteOtp(key);
    throw badRequest('ERR_OTP_EXPIRED', 'The code has expired. Request a new one.');
  }
  if (rec.attempts >= OTP_MAX_ATTEMPTS) {
    throw tooMany('ERR_OTP_ATTEMPTS', 'Too many wrong attempts. Request a new code.');
  }
  if (!safeEqual(sha256(String(code)), rec.codeHash)) {
    await ctx.repo.putOtp({ ...rec, attempts: rec.attempts + 1 });
    throw badRequest('ERR_OTP_INVALID', 'Incorrect code', { attemptsLeft: OTP_MAX_ATTEMPTS - rec.attempts - 1 });
  }
  return rec;
}

// ------------------------------------------------------------ registration

export async function register(ctx, actor, body) {
  const { name, mobile, password, governorateId, acceptedPolicyVersion } = body;
  if (!MOBILE_RE.test(mobile)) throw unprocessable('ERR_MOBILE_INVALID', 'Enter a valid Egyptian mobile number');
  if (!isStrongPassword(password)) throw unprocessable('ERR_PASSWORD_WEAK', 'Password needs 8+ characters with letters and digits');
  if (acceptedPolicyVersion !== POLICY_VERSION) {
    throw unprocessable('ERR_POLICY_REQUIRED', 'You must accept the current Terms and Privacy Policy', {
      currentVersion: POLICY_VERSION,
    });
  }
  if (!(await ctx.repo.getGovernorate(governorateId))) {
    throw unprocessable('ERR_GOVERNORATE_INVALID', 'Unknown governorate');
  }
  if (await ctx.repo.findUserByMobile(mobile)) {
    throw conflict('ERR_MOBILE_EXISTS', 'An account with this mobile number already exists');
  }
  await sendOtp(ctx, {
    purpose: 'REGISTER',
    mobile,
    payload: {
      name: name.trim(),
      passwordHash: await bcrypt.hash(password, ctx.config.bcryptCost),
      governorateId,
      policyVersion: POLICY_VERSION,
      policyAcceptedAt: ctx.clock.iso(), // FR-UAM-03
    },
  });
  await audit(ctx, actor, 'AUTH_REGISTER_STARTED', 'USER', mobile.slice(-4));
}

export async function verifyOtp(ctx, actor, { mobile, code }) {
  const key = `REGISTER:${mobile}`;
  await checkOtp(ctx, key, code);
  return ctx.repo.tx(async (repo) => {
    const rec = await repo.getOtp(key);
    if (!rec) throw badRequest('ERR_OTP_INVALID', 'Invalid or expired code');
    if (await repo.findUserByMobile(mobile)) {
      throw conflict('ERR_MOBILE_EXISTS', 'An account with this mobile number already exists');
    }
    const p = rec.payload;
    const u = await repo.insertUser({
      id: newId(),
      name: p.name,
      mobile,
      email: null,
      passwordHash: p.passwordHash,
      role: 'MEMBER',
      governorateId: p.governorateId,
      area: null,
      language: 'en',
      verificationLevel: 0,
      status: 'ACTIVE',
      blockReason: null,
      partnerId: null,
      tokenVersion: 0,
      policyVersion: p.policyVersion,
      policyAcceptedAt: p.policyAcceptedAt,
      createdAt: ctx.clock.iso(),
    });
    await repo.deleteOtp(key);
    await repo.setPrefs(u.id, { push: true, sms: true, email: false });
    const c = { ...ctx, repo };
    await notify(c, u.id, 'welcome');
    await notify(c, u.id, 'safety_reminder', {}, { mandatory: true });
    await audit(c, { ...actor, id: u.id, role: u.role }, 'AUTH_REGISTERED', 'USER', u.id, {
      policyVersion: u.policyVersion,
    });
    return issueTokens(ctx, u, repo);
  });
}

export async function resendOtp(ctx, actor, { mobile }) {
  if (await ctx.repo.getOtp(`REGISTER:${mobile}`)) {
    await sendOtp(ctx, { purpose: 'REGISTER', mobile });
  } else if (await ctx.repo.getOtp(`RESET:${mobile}`)) {
    await sendOtp(ctx, { purpose: 'RESET', mobile });
  } else {
    throw badRequest('ERR_OTP_INVALID', 'No pending verification for this number');
  }
}

// ------------------------------------------------------------------- login

const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 4);

export async function login(ctx, actor, { identifier, password }) {
  const id = identifier.trim();
  const pre = id.includes('@') ? await ctx.repo.findUserByEmail(id.toLowerCase()) : await ctx.repo.findUserByMobile(id);
  const ok = await bcrypt.compare(password, pre?.passwordHash ?? DUMMY_HASH);
  if (!pre || !ok || pre.status === 'DELETED') {
    await audit(ctx, actor, 'AUTH_LOGIN_FAILED', 'USER', pre?.id ?? null);
    throw unauthorized('ERR_INVALID_CREDENTIALS', 'Incorrect mobile/email or password');
  }
  if (pre.status === 'BLOCKED') {
    throw forbidden('ERR_ACCOUNT_BLOCKED', 'This account is blocked');
  }
  if (pre.status === 'SUSPENDED') {
    throw forbidden('ERR_ACCOUNT_SUSPENDED', 'This account is suspended');
  }

  let failure = null;
  const issued = await ctx.repo.tx(async (repo) => {
    // Lock order: users row FIRST (FOR UPDATE in Postgres), then insert refresh token atomically.
    const user = await repo.getUser(pre.id);
    if (!user || user.status === 'DELETED' || user.passwordHash !== pre.passwordHash || (user.tokenVersion ?? 0) !== (pre.tokenVersion ?? 0)) {
      failure = 'credentials';
      return null;
    }
    if (user.status === 'BLOCKED') {
      failure = 'blocked';
      return null;
    }
    if (user.status === 'SUSPENDED') {
      failure = 'suspended';
      return null;
    }
    await audit({ ...ctx, repo }, { ...actor, id: user.id, role: user.role }, 'AUTH_LOGIN', 'USER', user.id);
    return issueTokens(ctx, user, repo);
  });

  if (failure === 'credentials') {
    await audit(ctx, actor, 'AUTH_LOGIN_FAILED', 'USER', pre.id);
    throw unauthorized('ERR_INVALID_CREDENTIALS', 'Incorrect mobile/email or password');
  }
  if (failure === 'blocked') {
    throw forbidden('ERR_ACCOUNT_BLOCKED', 'This account is blocked');
  }
  if (failure === 'suspended') {
    throw forbidden('ERR_ACCOUNT_SUSPENDED', 'This account is suspended');
  }
  return issued;
}

/** Refresh-token rotation: locks users row FIRST, then refresh_tokens row to match changePassword/resetPassword/login lock order. */
export async function refresh(ctx, actor, { refreshToken }) {
  const tokenHash = sha256(refreshToken);
  const peek = await ctx.repo.getRefreshByHash(tokenHash);
  if (!peek || peek.revokedAt || Date.parse(peek.expiresAt) < ctx.clock.now().getTime()) {
    throw unauthorized('ERR_REFRESH_INVALID', 'Session expired. Please sign in again.');
  }
  return ctx.repo.tx(async (repo) => {
    const user = await repo.getUser(peek.userId);
    const rec = await repo.getRefreshByHash(tokenHash);
    if (!rec || rec.revokedAt || Date.parse(rec.expiresAt) < ctx.clock.now().getTime()) {
      throw unauthorized('ERR_REFRESH_INVALID', 'Session expired. Please sign in again.');
    }
    if (!user || user.status !== 'ACTIVE' || (rec.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)) {
      throw unauthorized('ERR_REFRESH_INVALID', 'Session expired. Please sign in again.');
    }
    await repo.revokeRefresh(rec.id, ctx.clock.iso());
    return issueTokens(ctx, user, repo);
  });
}

export async function logout(ctx, { refreshToken }) {
  if (!refreshToken) return;
  const tokenHash = sha256(refreshToken);
  const peek = await ctx.repo.getRefreshByHash(tokenHash);
  if (!peek || peek.revokedAt) return;
  await ctx.repo.tx(async (repo) => {
    await repo.getUser(peek.userId);
    const rec = await repo.getRefreshByHash(tokenHash);
    if (rec && !rec.revokedAt) await repo.revokeRefresh(rec.id, ctx.clock.iso());
  });
}

// ---------------------------------------------------------- password reset

/** Always succeeds, so the endpoint cannot be used to discover which numbers are registered. */
export async function forgotPassword(ctx, actor, { mobile }) {
  const user = await ctx.repo.findUserByMobile(mobile);
  if (user && user.status === 'ACTIVE') await sendOtp(ctx, { purpose: 'RESET', mobile });
}

export async function resetPassword(ctx, actor, { mobile, code, newPassword }) {
  if (!isStrongPassword(newPassword)) throw unprocessable('ERR_PASSWORD_WEAK', 'Password needs 8+ characters with letters and digits');
  const key = `RESET:${mobile}`;
  await checkOtp(ctx, key, code);
  const passwordHash = await bcrypt.hash(newPassword, ctx.config.bcryptCost);
  await ctx.repo.tx(async (repo) => {
    const rec = await repo.getOtp(key);
    if (!rec) throw badRequest('ERR_OTP_INVALID', 'Invalid or expired code');
    const found = await repo.findUserByMobile(mobile);
    const user = found ? await repo.getUser(found.id) : null;
    if (!user || user.status !== 'ACTIVE') throw badRequest('ERR_OTP_INVALID', 'Invalid or expired code');
    await repo.updateUser(user.id, { passwordHash, tokenVersion: (user.tokenVersion ?? 0) + 1 });
    await repo.deleteOtp(key);
    await repo.revokeAllRefresh(user.id, ctx.clock.iso()); // old sessions die with the old password
    await audit({ ...ctx, repo }, { ...actor, id: user.id, role: user.role }, 'AUTH_PASSWORD_RESET', 'USER', user.id);
  });
}
