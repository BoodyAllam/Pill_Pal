import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.js';
import { createEmailProvider, createWebhookEmailProvider } from '../src/email.js';
import { createFcmHttpProvider, createPushProvider } from '../src/push.js';
import { createSmsLogger, createSmsProvider, createTwilioSmsProvider, createWebhookSmsProvider } from '../src/sms.js';
import { notify } from '../src/services/notifications.js';
import { startApp } from './helpers.js';

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('external providers: SMS, Push (FCM), Email, and API specs', () => {
  it('validates external provider configuration fail-closed', () => {
    assert.throws(() => loadConfig({ smsProvider: 'carrier' }), /SMS_PROVIDER/);
    assert.throws(() => loadConfig({ smsProvider: 'webhook' }), /SMS_WEBHOOK_URL/);
    assert.throws(() => loadConfig({ smsProvider: 'twilio' }), /TWILIO_ACCOUNT_SID/);
    assert.throws(() => loadConfig({ pushProvider: 'apns-direct' }), /PUSH_PROVIDER/);
    assert.throws(() => loadConfig({ pushProvider: 'fcm' }), /FCM_PROJECT_ID/);
    assert.throws(() => loadConfig({ pushProvider: 'webhook' }), /PUSH_WEBHOOK_URL/);
    assert.throws(() => loadConfig({ emailProvider: 'smtp' }), /EMAIL_PROVIDER/);
    assert.throws(() => loadConfig({ emailProvider: 'webhook' }), /EMAIL_WEBHOOK_URL/);
  });

  it('redacts OTP bodies in production SMS logger and dispatches webhook/Twilio with safe errors', async () => {
    const logged = [];
    const origLog = console.log;
    console.log = (...args) => logged.push(args.join(' '));
    try {
      const prodLogger = createSmsLogger({ log: true, allowBodyLog: false });
      await prodLogger.send('01012345678', 'PillPal code: 987654. Valid for 5 minutes.');
      assert.equal(logged.length, 1);
      assert.doesNotMatch(logged[0], /987654/);
      assert.match(logged[0], /\*\*\*5678/);
    } finally {
      console.log = origLog;
    }

    const calls = [];
    const webhookSms = createWebhookSmsProvider({
      webhookUrl: 'https://sms.example/send',
      apiKey: 'secret-sms-key',
      senderId: 'PillPal',
      fetchFn: async (url, init) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ id: 'msg1' }), { status: 200 });
      },
    });
    await webhookSms.send('01012345678', 'Code 123456');
    assert.equal(calls[0].url, 'https://sms.example/send');
    assert.equal(calls[0].init.headers.authorization, 'Bearer secret-sms-key');

    const failSms = createWebhookSmsProvider({
      webhookUrl: 'https://sms.example/send',
      fetchFn: async () => new Response('down', { status: 503 }),
    });
    await assert.rejects(() => failSms.send('01012345678', 'x'), (e) => e.status === 502 && e.code === 'ERR_SMS_DELIVERY_FAILED');

    const twilioCalls = [];
    const twilioSms = createTwilioSmsProvider({
      accountSid: 'AC123',
      authToken: 'tok456',
      from: '+15550001111',
      fetchFn: async (url, init) => {
        twilioCalls.push({ url, init });
        return new Response('{}', { status: 201 });
      },
    });
    await twilioSms.send('01012345678', 'Hello');
    assert.match(twilioCalls[0].url, /AC123\/Messages\.json$/);
    assert.match(twilioCalls[0].init.body, /To=%2B201012345678/);

    assert.equal(createSmsProvider(loadConfig()).kind, 'log');
  });

  it('dispatches localized FCM push and email notifications, prunes unregistered tokens, and isolates failures', async () => {
    const fcmRequests = [];
    const fcm = createFcmHttpProvider({
      projectId: 'pillpal-proj',
      accessToken: 'fcm-bearer',
      fetchFn: async (url, init) => {
        fcmRequests.push({ url, body: JSON.parse(init.body) });
        if (JSON.parse(init.body).message.token === 'dead-tok') {
          return new Response('UNREGISTERED', { status: 404 });
        }
        return new Response('{}', { status: 200 });
      },
    });

    const emailRequests = [];
    const email = createWebhookEmailProvider({
      webhookUrl: 'https://mail.example/send',
      from: 'noreply@pillpal.example',
      fetchFn: async (url, init) => {
        emailRequests.push({ url, body: JSON.parse(init.body) });
        return new Response('{}', { status: 202 });
      },
    });

    const t = await startApp({}, {});
    t.ctx.push = fcm;
    t.ctx.email = email;
    try {
      const u = await t.makeUser({ language: 'ar', email: 'sara@pillpal.example' });
      await t.call('PUT', '/api/v1/users/me/notification-preferences', {
        token: u.token,
        json: { push: true, sms: true, email: true },
      });
      await t.call('POST', '/api/v1/devices', { token: u.token, json: { fcmToken: 'live-tok', platform: 'android' } });
      await t.call('POST', '/api/v1/devices', { token: u.token, json: { fcmToken: 'dead-tok', platform: 'ios' } });

      await notify(t.ctx, u.id, 'welcome');
      assert.equal(fcmRequests.length, 2);
      assert.match(fcmRequests[0].body.message.notification.body, /مرحباً بك في بيلبال/);
      assert.equal(emailRequests.length, 1);
      assert.equal(emailRequests[0].body.to, 'sara@pillpal.example');

      // Dead token was automatically pruned
      const remaining = await t.ctx.repo.listDevices(u.id);
      assert.deepEqual(remaining.map((d) => d.token), ['live-tok']);

      // Provider outage must not throw or break notification persistence
      t.ctx.push = { async send() { throw new Error('Network down'); } };
      t.ctx.email = { async send() { throw new Error('SMTP down'); } };
      const saved = await notify(t.ctx, u.id, 'safety_reminder', {}, { mandatory: true });
      assert.ok(saved.id);
    } finally {
      await t.close();
    }

    assert.equal(createPushProvider(loadConfig()).kind, 'noop');
    assert.equal(createEmailProvider(loadConfig()).kind, 'noop');
  });

  it('keeps OpenAPI 3.0.3 and Postman artifacts valid and synchronized with Express routes', () => {
    const openapi = JSON.parse(fs.readFileSync(path.join(backendRoot, 'docs/openapi.json'), 'utf8'));
    assert.equal(openapi.openapi, '3.0.3');
    const appSrc = fs.readFileSync(path.join(backendRoot, 'src/app.js'), 'utf8');

    // Every /api/v1 route in app.js must exist in openapi.json paths
    const routeRe = /\b(?:api|a)\.(get|post|patch|put|delete)\('([^']+)'/g;
    for (const m of appSrc.matchAll(routeRe)) {
      const method = m[1];
      let p = m[2].replace(/:([A-Za-z0-9_]+)/g, '{$1}');
      // auth router mounts under /auth
      if (m[0].startsWith('a.')) p = `/api/v1/auth${p}`;
      else p = `/api/v1${p}`;
      assert.ok(openapi.paths[p]?.[method], `Missing OpenAPI operation: ${method.toUpperCase()} ${p}`);
    }

    const col = JSON.parse(fs.readFileSync(path.join(backendRoot, 'docs/postman/PillPal_API.postman_collection.json'), 'utf8'));
    const env = JSON.parse(fs.readFileSync(path.join(backendRoot, 'docs/postman/PillPal_Local.postman_environment.json'), 'utf8'));
    assert.ok(col.item.length >= 10);
    assert.ok(env.values.some((v) => v.key === 'baseUrl'));
  });
});
