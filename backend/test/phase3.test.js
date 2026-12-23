import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.js';
import { assertSafeUri, createS3Storage, createStorage, signS3Request } from '../src/files.js';
import { jpeg, listingForm, publish, requestForm, startApp } from './helpers.js';

const inspection = { packagingIntact: true, expiryVerified: true, sealIntact: true, matchesListing: true };

describe('phase 3: QR_HMAC_SECRET separation', () => {
  it('validates QR_HMAC_SECRET length and keeps live QR codes valid across JWT_SECRET rotation', async () => {
    const prev = { ...process.env };
    try {
      process.env.QR_HMAC_SECRET = 'too-short';
      assert.throws(() => loadConfig(), /QR_HMAC_SECRET/);
    } finally {
      process.env = prev;
    }

    const t1 = await startApp({ jwtSecret: 'jwt-secret-rotation-one-1234', qrSecret: 'qr-secret-stable-across-rotations' });
    let donor, seeker, reviewer, partner, acc;
    try {
      donor = await t1.makeUser();
      seeker = await t1.makeUser();
      reviewer = await t1.makeUser({ role: 'REVIEWER' });
      partner = await t1.makeUser({ role: 'PARTNER_STAFF', partnerId: 'p1' });

      const l = await publish(t1, donor, reviewer, { quantity: 5 });
      const req = await t1.call('POST', '/api/v1/requests', {
        token: seeker.token,
        form: requestForm({ listingId: l.id, quantity: 5, partnerId: 'p1' }),
      });
      acc = await t1.call('PATCH', `/api/v1/requests/${req.data.id}`, { token: donor.token, json: { action: 'ACCEPT' } });
      assert.ok(acc.data.qr);

      // Simulate server restart with rotated JWT_SECRET while sharing repo and QR_HMAC_SECRET
      const t2 = await startApp(
        { jwtSecret: 'jwt-secret-rotation-two-5678', qrSecret: 'qr-secret-stable-across-rotations' },
        { repo: t1.ctx.repo },
      );
      try {
        // Old access token is rejected (401), new login works
        assert.equal((await t2.call('GET', '/api/v1/users/me', { token: partner.token })).status, 401);
        const relogin = await t2.call('POST', '/api/v1/auth/login', { json: { identifier: partner.mobile, password: 'Password1' } });
        assert.equal(relogin.status, 200);

        // Live QR signed before JWT_SECRET rotation is STILL accepted
        const recv = await t2.call('POST', '/api/v1/handovers/receive', {
          token: relogin.data.accessToken,
          json: { qr: acc.data.qr, result: 'ACCEPTED', checklist: inspection },
        });
        assert.equal(recv.status, 200);
        assert.equal(recv.data.status, 'READY_FOR_COLLECTION');
      } finally {
        await t2.close();
      }
    } finally {
      await t1.close();
    }
  });
});

describe('phase 3: Multer MIME filtering, path traversal protection, and search rate limit', () => {
  it('rejects non-image MIME types early and prevents path traversal in storage keys', async () => {
    for (const bad of ['', '.', '..', '../etc/passwd', 'dir/file.jpg', 'dir\\file.jpg', 'bad\0.jpg']) {
      assert.throws(() => assertSafeUri(bad), /Invalid file identifier/);
    }
    assert.equal(assertSafeUri('abc-123.jpg'), 'abc-123.jpg');

    const t = await startApp();
    try {
      const donor = await t.makeUser();
      const f = await listingForm(t, {}, 1);
      f.append('images', new Blob([Buffer.from('%PDF-1.4 fake')], { type: 'application/pdf' }), 'doc.pdf');
      const pdfRes = await t.call('POST', '/api/v1/listings', { token: donor.token, form: f });
      assert.equal(pdfRes.status, 422);
      assert.equal(pdfRes.data.code, 'ERR_IMAGE_INVALID');

      const svgForm = await listingForm(t, {}, 1);
      svgForm.append('images', new Blob([Buffer.from('<svg></svg>')], { type: 'image/svg+xml' }), 'vec.svg');
      const svgRes = await t.call('POST', '/api/v1/listings', { token: donor.token, form: svgForm });
      assert.equal(svgRes.status, 422);
      assert.equal(svgRes.data.code, 'ERR_IMAGE_INVALID');
    } finally {
      await t.close();
    }
  });

  it('rate-limits search and catalog routes under a shared search bucket', async () => {
    const t = await startApp({ searchRateLimitPerMin: 3 });
    try {
      assert.equal((await t.call('GET', '/api/v1/listings/search?q=panadol')).status, 200);
      assert.equal((await t.call('GET', '/api/v1/catalog?q=panadol')).status, 200);
      assert.equal((await t.call('GET', '/api/v1/listings/search')).status, 200);
      const blocked = await t.call('GET', '/api/v1/listings/search');
      assert.equal(blocked.status, 429);
      assert.equal(blocked.data.code, 'ERR_RATE_LIMIT');
    } finally {
      await t.close();
    }
  });
});

describe('phase 3: S3-compatible object storage adapter and deleteMe cleanup', () => {
  it('validates STORAGE_DRIVER config and supports SigV4 S3-compatible operations', async () => {
    assert.throws(() => loadConfig({ storageDriver: 'ftp' }), /STORAGE_DRIVER/);
    assert.throws(() => loadConfig({ storageDriver: 's3' }), /S3_BUCKET/);

    const cfg = loadConfig({
      storageDriver: 's3',
      s3Bucket: 'pillpal-media',
      s3Region: 'eu-central-1',
      s3Endpoint: 'https://s3.example.com',
      s3AccessKey: 'AKIAEXAMPLE',
      s3SecretKey: 'secret-example-key-123',
      s3PublicBaseUrl: 'https://cdn.pillpal.example/media',
    });
    assert.equal(cfg.storageDriver, 's3');

    const sigHeaders = signS3Request({
      method: 'PUT',
      url: 'https://s3.example.com/pillpal-media/public/a.jpg',
      region: 'eu-central-1',
      accessKey: 'AKIAEXAMPLE',
      secretKey: 'secret-example-key-123',
      payloadHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      contentType: 'image/jpeg',
      now: new Date('2026-12-17T12:00:00.000Z'),
    });
    assert.match(sigHeaders.Authorization, /^AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE\/20261217\/eu-central-1\/s3\/aws4_request/);

    const objects = new Map();
    const mockFetch = async (url, init) => {
      if (init.method === 'PUT') {
        objects.set(url, Buffer.from(init.body));
        return new Response(null, { status: 200 });
      }
      if (init.method === 'GET') {
        const buf = objects.get(url);
        if (!buf) return new Response(null, { status: 404 });
        return new Response(buf, { status: 200 });
      }
      if (init.method === 'DELETE') {
        const existed = objects.delete(url);
        return new Response(null, { status: existed ? 204 : 404 });
      }
      return new Response(null, { status: 405 });
    };

    const s3 = createS3Storage(cfg, { fetchFn: mockFetch });
    assert.equal(s3.kind, 's3');
    const pubUri = await s3.savePublic(Buffer.from('pub-bytes'));
    const privUri = await s3.savePrivate(Buffer.from('priv-bytes'));
    assert.equal(s3.publicUrl(pubUri), `https://cdn.pillpal.example/media/${pubUri}`);
    assert.deepEqual(await s3.readPublic(pubUri), Buffer.from('pub-bytes'));
    assert.deepEqual(await s3.readPrivate(privUri), Buffer.from('priv-bytes'));
    await s3.deletePublic(pubUri);
    await s3.deletePrivate(privUri);
    await assert.rejects(() => s3.readPublic(pubUri), (err) => err.status === 404);
    assert.equal(createStorage(loadConfig()).kind, 'disk');
  });

  it('cleans up registered devices and public files of unreceived listings on account deletion', async () => {
    const t = await startApp();
    try {
      const donor = await t.makeUser();
      const seeker = await t.makeUser();
      const reviewer = await t.makeUser({ role: 'REVIEWER' });
      const partner = await t.makeUser({ role: 'PARTNER_STAFF', partnerId: 'p1' });

      await t.call('POST', '/api/v1/devices', { token: donor.token, json: { fcmToken: 'dev-tok-1', platform: 'android' } });
      assert.equal((await t.ctx.repo.listDevices(donor.id)).length, 1);

      // Listing 1: APPROVED, no READY_FOR_COLLECTION requests -> files cleaned up on deleteMe
      const l1 = await publish(t, donor, reviewer, { quantity: 5 });
      const l1File = l1.images[0].split('/files/')[1];
      assert.equal(fs.existsSync(path.join(t.ctx.config.uploadDir, l1File)), true);

      // Listing 2: has READY_FOR_COLLECTION request -> listing photos preserved for collection audit
      const l2 = await publish(t, donor, reviewer, { quantity: 5 });
      const l2File = l2.images[0].split('/files/')[1];
      const req2 = await t.call('POST', '/api/v1/requests', {
        token: seeker.token,
        form: requestForm({ listingId: l2.id, quantity: 5, partnerId: 'p1' }),
      });
      const acc2 = await t.call('PATCH', `/api/v1/requests/${req2.data.id}`, { token: donor.token, json: { action: 'ACCEPT' } });
      await t.call('POST', '/api/v1/handovers/receive', {
        token: partner.token,
        json: { code: acc2.data.code, result: 'ACCEPTED', checklist: inspection },
      });

      const del = await t.call('DELETE', '/api/v1/users/me', { token: donor.token });
      assert.equal(del.status, 204);

      assert.equal((await t.ctx.repo.listDevices(donor.id)).length, 0);
      assert.equal((await t.ctx.repo.listImages(l1.id)).length, 0);
      assert.equal(fs.existsSync(path.join(t.ctx.config.uploadDir, l1File)), false);
      assert.equal(fs.existsSync(path.join(t.ctx.config.uploadDir, l2File)), true);
    } finally {
      await t.close();
    }
  });
});
