import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import sharp from 'sharp';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { seedReference } from '../src/db/seed.js';
import { POLICY_VERSION } from '../src/constants.js';
import { DAY_MS, createClock, newId } from '../src/util.js';

import { createPgRepo } from '../src/db/pg-repo.js';
import { assertSafeTestDatabaseUrl } from '../src/db/test-safety.js';

export const PASSWORD = 'Password1';

/**
 * Conformance hook for PostgreSQL: when TEST_DATABASE_URL is set, every test app runs against
 * src/db/pg-repo.js using an isolated schema (t_<random>) dropped on close().
 */
async function testRepo() {
  const url = process.env.TEST_DATABASE_URL?.trim();
  if (!url) return undefined;
  assertSafeTestDatabaseUrl(url, process.env.DATABASE_URL);
  return createPgRepo(url, { isolatedSchema: true });
}

/** Boots the real app on a random port with an in-memory repo, temp upload dirs and a movable clock. */
export async function startApp(overrides = {}, { repo } = {}) {
  repo ??= await testRepo();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pillpal-'));
  const config = loadConfig({
    uploadDir: path.join(tmp, 'public'),
    privateDir: path.join(tmp, 'private'),
    bcryptCost: 4,
    logRequests: false,
    seed: false,
    authRateLimitPerMin: 1000,
    writeRateLimitPerMin: 1000,
    handoverRateLimitPerMin: 1000,
    adminRateLimitPerMin: 1000,
    searchRateLimitPerMin: 1000,
    publicBaseUrl: 'http://files.test',
    ...overrides,
  });
  const clock = createClock();
  const { app, ctx } = createApp(config, { clock, repo });
  await seedReference(ctx.repo);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(method, url, { token, json, form } = {}) {
    const headers = {};
    if (token) headers.authorization = `Bearer ${token}`;
    let body;
    if (json !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(json);
    } else if (form) body = form;
    const res = await fetch(base + url, { method, headers, body });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, data, headers: res.headers, text };
  }

  const hash = await bcrypt.hash(PASSWORD, 4);
  let counter = 0;
  /** Creates an account directly in the repo and returns a logged-in handle. */
  async function makeUser(over = {}) {
    counter += 1;
    const u = await ctx.repo.insertUser({
      id: newId(), name: `User ${counter}`, mobile: `0100000${String(1000 + counter)}`, email: null,
      passwordHash: hash, role: 'MEMBER', governorateId: 1, area: null, language: 'en',
      verificationLevel: 0, status: 'ACTIVE', blockReason: null, partnerId: null,
      policyVersion: POLICY_VERSION, policyAcceptedAt: clock.iso(), createdAt: clock.iso(), ...over,
    });
    await ctx.repo.setPrefs(u.id, { push: true, sms: true, email: false });
    const login = await call('POST', '/api/v1/auth/login', { json: { identifier: u.mobile, password: PASSWORD } });
    return { ...u, token: login.data.accessToken, refreshToken: login.data.refreshToken };
  }

  let closed = false;
  return {
    base, ctx, clock, call, makeUser,
    advanceDays: (d) => clock.advance(d * DAY_MS),
    advanceHours: (h) => clock.advance(h * 3600 * 1000),
    close: async () => {
      if (closed) return;
      closed = true;
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
      await ctx.repo.close?.(); // a SQL repo ends its pool (and drops its test schema) here
      fs.rmSync(tmp, { recursive: true, force: true });
    },
  };
}

export async function jpeg(w = 800, h = 600, withExif = false) {
  let img = sharp({ create: { width: w, height: h, channels: 3, background: { r: 30, g: 120, b: 200 } } });
  if (withExif) img = img.withExif({ IFD0: { Copyright: 'secret-owner' } });
  return img.jpeg().toBuffer();
}

export const dateIn = (clock, days) => new Date(clock.now().getTime() + days * DAY_MS).toISOString().slice(0, 10);

/** Multipart body for POST /listings. */
export async function listingForm(t, over = {}, photos = 2, { exif = false } = {}) {
  const f = new FormData();
  const fields = {
    catalogId: 'c1', quantity: 20, expiryDate: dateIn(t.clock, 300), batchNo: 'B1234',
    storageCondition: 'room_temp', packStatus: 'sealed_original', governorateId: 1, area: 'Nasr City',
    partnerId: 'p1', declaration: true, ...over,
  };
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) f.append(k, String(v));
  for (let i = 0; i < photos; i++) {
    f.append('images', new Blob([await jpeg(800, 600, exif)], { type: 'image/jpeg' }), `p${i}.jpg`);
  }
  return f;
}

/** Creates a listing, has the reviewer approve it, and returns the approved listing. */
export async function publish(t, donor, reviewer, over = {}) {
  const created = await t.call('POST', '/api/v1/listings', { token: donor.token, form: await listingForm(t, over) });
  if (created.status !== 201) throw new Error(`create failed ${created.status} ${JSON.stringify(created.data)}`);
  const checklist = Object.fromEntries(['medicineIdentity', 'expiry', 'packagingIntegrity', 'storage', 'notRestricted'].map((k) => [k, true]));
  const r = await t.call('PATCH', `/api/v1/reviews/${created.data.id}`, { token: reviewer.token, json: { decision: 'APPROVE', checklist } });
  if (r.status !== 200) throw new Error(`review failed ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}

export function requestForm(fields, prescription) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, String(v));
  if (prescription) f.append('prescription', new Blob([prescription], { type: 'image/jpeg' }), 'rx.jpg');
  return f;
}
