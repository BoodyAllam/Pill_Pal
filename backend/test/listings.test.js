import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { dateIn, jpeg, listingForm, publish, startApp } from './helpers.js';

const checklist = Object.fromEntries(['medicineIdentity', 'expiry', 'packagingIntegrity', 'storage', 'notRestricted'].map((k) => [k, true]));

describe('listings', () => {
  let t, donor, seeker, reviewer, admin;
  before(async () => {
    t = await startApp();
    donor = await t.makeUser();
    seeker = await t.makeUser();
    reviewer = await t.makeUser({ role: 'REVIEWER' });
    admin = await t.makeUser({ role: 'ADMIN' });
  });
  after(() => t.close());

  const create = async (over, photos = 2, opts) =>
    t.call('POST', '/api/v1/listings', { token: donor.token, form: await listingForm(t, over, photos, opts) });

  it('creates a listing as PENDING_REVIEW and hides it from search until approved', async () => {
    const res = await create({});
    assert.equal(res.status, 201);
    assert.equal(res.data.status, 'PENDING_REVIEW');
    assert.equal(res.data.images.length, 2);
    assert.match(res.data.images[0], /^http:\/\/files\.test\/files\/.+\.jpg$/);
    const search = await t.call('GET', '/api/v1/listings/search', { token: seeker.token });
    assert.ok(!search.data.some((l) => l.id === res.data.id));
    const direct = await t.call('GET', `/api/v1/listings/${res.data.id}`, { token: seeker.token });
    assert.equal(direct.status, 404);
    const own = await t.call('GET', `/api/v1/listings/${res.data.id}`, { token: donor.token });
    assert.equal(own.status, 200);
  });

  it('rejects expiry below the minimum validity, and honours a changed admin parameter', async () => {
    const soon = await create({ expiryDate: dateIn(t.clock, 60) });
    assert.equal(soon.status, 422);
    assert.equal(soon.data.code, 'ERR_EXPIRY_TOO_SOON');
    const set = await t.call('PUT', '/api/v1/admin/params', { token: admin.token, json: { minValidityDays: 30 } });
    assert.equal(set.status, 200);
    assert.equal((await create({ expiryDate: dateIn(t.clock, 60) })).status, 201);
    await t.call('PUT', '/api/v1/admin/params', { token: admin.token, json: { minValidityDays: 90 } });
    assert.equal((await create({ expiryDate: '2026-02-30' })).data.code, 'ERR_EXPIRY_INVALID');
  });

  it('blocks restricted medicines in English and Arabic, and audits the attempt', async () => {
    const en = await create({ catalogId: undefined, nameEn: 'Tramadol Tabs', nameAr: 'دواء', activeIngredient: 'x', strength: '50 mg', dosageForm: 'tablet' });
    assert.equal(en.data.code, 'ERR_RESTRICTED_MEDICINE');
    const ar = await create({ catalogId: undefined, nameEn: 'Pain', nameAr: 'ترامادول 50', activeIngredient: 'x', strength: '50 mg', dosageForm: 'tablet' });
    assert.equal(ar.data.code, 'ERR_RESTRICTED_MEDICINE');
    const log = await t.ctx.repo.listAudit({ action: 'LISTING_BLOCKED_RESTRICTED' });
    assert.ok(log.length >= 2);
  });

  it('validates the photo count, size and content', async () => {
    assert.equal((await create({}, 1)).data.code, 'ERR_PHOTO_COUNT');
    assert.equal((await create({}, 6)).status, 422);
    const f = await listingForm(t, {}, 1);
    f.append('images', new Blob([Buffer.from('not an image at all')], { type: 'image/jpeg' }), 'x.jpg');
    const bad = await t.call('POST', '/api/v1/listings', { token: donor.token, form: f });
    assert.equal(bad.data.code, 'ERR_IMAGE_INVALID');
    const big = await listingForm(t, {}, 1);
    big.append('images', new Blob([Buffer.alloc(5 * 1024 * 1024 + 10, 1)], { type: 'image/jpeg' }), 'big.jpg');
    const tooBig = await t.call('POST', '/api/v1/listings', { token: donor.token, form: big });
    assert.equal(tooBig.data.code, 'ERR_PHOTO_TOO_LARGE');
  });

  it('strips EXIF metadata from stored photos and compresses them', async () => {
    const res = await create({}, 2, { exif: true });
    assert.equal(res.status, 201);
    const file = res.data.images[0].split('/files/')[1];
    const stored = fs.readFileSync(path.join(t.ctx.config.uploadDir, file));
    const meta = await sharp(stored).metadata();
    assert.equal(meta.exif, undefined);
    assert.equal(meta.format, 'jpeg');
    // a large original is resized down
    const big = await sharp({ create: { width: 3200, height: 2400, channels: 3, background: '#fff' } }).jpeg().toBuffer();
    const f = await listingForm(t, {}, 1);
    f.append('images', new Blob([big], { type: 'image/jpeg' }), 'big.jpg');
    const r = await t.call('POST', '/api/v1/listings', { token: donor.token, form: f });
    const m = await sharp(fs.readFileSync(path.join(t.ctx.config.uploadDir, r.data.images[1].split('/files/')[1]))).metadata();
    assert.ok(m.width <= 1600 && m.height <= 1600);
  });

  it('requires the donor declaration and a valid partner', async () => {
    assert.equal((await create({ declaration: false })).data.code, 'ERR_DECLARATION_REQUIRED');
    assert.equal((await create({ partnerId: 'nope' })).data.code, 'ERR_PARTNER_INVALID');
  });

  it('only a MEMBER can create; staff roles get 403 and anonymous gets 401', async () => {
    const f = await listingForm(t);
    assert.equal((await t.call('POST', '/api/v1/listings', { token: reviewer.token, form: f })).status, 403);
    assert.equal((await t.call('POST', '/api/v1/listings', { form: await listingForm(t) })).status, 401);
  });

  it('reviewer approval publishes it; a member cannot approve (403)', async () => {
    const created = await create({});
    const denied = await t.call('PATCH', `/api/v1/reviews/${created.data.id}`, { token: seeker.token, json: { decision: 'APPROVE', checklist } });
    assert.equal(denied.status, 403);
    const incomplete = await t.call('PATCH', `/api/v1/reviews/${created.data.id}`, { token: reviewer.token, json: { decision: 'APPROVE', checklist: { expiry: true } } });
    assert.equal(incomplete.data.code, 'ERR_CHECKLIST_INCOMPLETE');
    const ok = await t.call('PATCH', `/api/v1/reviews/${created.data.id}`, { token: reviewer.token, json: { decision: 'APPROVE', checklist } });
    assert.equal(ok.data.status, 'APPROVED');
    const search = await t.call('GET', '/api/v1/listings/search', { token: seeker.token });
    assert.ok(search.data.some((l) => l.id === created.data.id));
    const notes = await t.call('GET', '/api/v1/notifications', { token: donor.token });
    assert.ok(notes.data.some((n) => n.template === 'listing_approved' && n.en.includes('approved')));
  });

  it('reject and request-info need a note; request-info lets the donor resubmit', async () => {
    const a = await create({});
    assert.equal((await t.call('PATCH', `/api/v1/reviews/${a.data.id}`, { token: reviewer.token, json: { decision: 'REJECT' } })).data.code, 'ERR_NOTE_REQUIRED');
    const info = await t.call('PATCH', `/api/v1/reviews/${a.data.id}`, { token: reviewer.token, json: { decision: 'REQUEST_INFO', note: 'Clearer batch photo' } });
    assert.equal(info.data.status, 'INFO_REQUESTED');
    assert.equal(info.data.reviewNote, 'Clearer batch photo');
    const re = await t.call('PATCH', `/api/v1/listings/${a.data.id}`, { token: donor.token, json: { resubmit: true } });
    assert.equal(re.data.status, 'PENDING_REVIEW');
  });

  it('search never exposes donor identity, exact address or phone; distance is rounded to 0.5 km', async () => {
    const l = await publish(t, donor, reviewer, {});
    const res = await t.call('GET', '/api/v1/listings/search?governorateId=1&lat=30.0444&lng=31.2357', { token: seeker.token });
    const hit = res.data.find((x) => x.id === l.id);
    assert.ok(hit);
    assert.equal((hit.distanceKm * 2) % 1, 0);
    const raw = JSON.stringify(res.data);
    assert.doesNotMatch(raw, /donorId|mobile|lat"|lng"|passwordHash|licenseNo/);
    assert.equal(hit.mine, false);
  });

  it('stores coordinates at reduced precision only', async () => {
    const res = await create({ lat: 30.123456789, lng: 31.987654321 });
    const stored = await t.ctx.repo.getListing(res.data.id);
    assert.equal(stored.lat, 30.12);
    assert.equal(stored.lng, 31.99);
  });

  it('search is fuzzy in English and Arabic (edit distance 2) and filters/sorts', async () => {
    await publish(t, donor, reviewer, { catalogId: 'c2', quantity: 10, expiryDate: dateIn(t.clock, 200) });
    const q = async (s) => (await t.call('GET', `/api/v1/listings/search?q=${encodeURIComponent(s)}`, { token: seeker.token })).data;
    assert.ok((await q('panadl')).some((l) => l.nameEn === 'Panadol'));
    assert.ok((await q('بنادل')).some((l) => l.nameEn === 'Panadol'));
    assert.ok((await q('ibuprofin')).some((l) => l.nameEn === 'Brufen'));
    assert.equal((await q('zzzzzz')).length, 0);
    const byExpiry = (await t.call('GET', '/api/v1/listings/search?sort=expiry', { token: seeker.token })).data;
    const dates = byExpiry.map((l) => l.expiryDate);
    assert.deepEqual(dates, [...dates].sort());
    const minVal = (await t.call('GET', '/api/v1/listings/search?minValidityDays=250', { token: seeker.token })).data;
    assert.ok(minVal.every((l) => l.expiryDate >= dateIn(t.clock, 249)));
    const form = (await t.call('GET', '/api/v1/listings/search?dosageForm=inhaler', { token: seeker.token })).data;
    assert.ok(form.every((l) => l.dosageForm === 'inhaler'));
    assert.equal((await t.call('GET', '/api/v1/listings/search?radiusKm=999')).status, 400);
  });

  it('own listings never show up in the donor\'s own search, but do show in /mine', async () => {
    const l = await publish(t, donor, reviewer, {});
    const search = await t.call('GET', '/api/v1/listings/search', { token: donor.token });
    assert.ok(!search.data.some((x) => x.id === l.id));
    const mine = await t.call('GET', '/api/v1/listings/mine', { token: donor.token });
    assert.ok(mine.data.some((x) => x.id === l.id && x.mine === true));
    const other = await t.call('GET', '/api/v1/listings/mine', { token: seeker.token });
    assert.ok(!other.data.some((x) => x.id === l.id));
  });

  it('edit and withdraw are restricted to the owner', async () => {
    const l = await create({});
    assert.equal((await t.call('PATCH', `/api/v1/listings/${l.data.id}`, { token: seeker.token, json: { quantity: 5 } })).status, 403);
    const edit = await t.call('PATCH', `/api/v1/listings/${l.data.id}`, { token: donor.token, json: { quantity: 12, batchNo: 'Z9' } });
    assert.equal(edit.data.quantity, 12);
    assert.equal(edit.data.batchNo, 'Z9');
    const w = await t.call('PATCH', `/api/v1/listings/${l.data.id}`, { token: donor.token, json: { status: 'WITHDRAWN' } });
    assert.equal(w.data.status, 'WITHDRAWN');
    assert.equal((await t.call('PATCH', `/api/v1/listings/${l.data.id}`, { token: donor.token, json: { quantity: 5 } })).data.code, 'ERR_LISTING_LOCKED');
    assert.equal((await t.call('PATCH', `/api/v1/listings/${l.data.id}`, { token: donor.token, json: { status: 'APPROVED' } })).status, 400);
  });

  it('supports uploading photos after creating the listing', async () => {
    const f = await listingForm(t, {}, 0);
    const created = await t.call('POST', '/api/v1/listings', { token: donor.token, form: f });
    assert.equal(created.data.status, 'DRAFT');
    const up = new FormData();
    for (let i = 0; i < 2; i++) up.append('images', new Blob([await jpeg()], { type: 'image/jpeg' }), `${i}.jpg`);
    const res = await t.call('POST', `/api/v1/listings/${created.data.id}/images`, { token: donor.token, form: up });
    assert.equal(res.status, 201);
    assert.equal(res.data.status, 'PENDING_REVIEW');
    assert.equal(res.data.images.length, 2);
  });
});
