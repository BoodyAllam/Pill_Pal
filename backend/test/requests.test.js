import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { dateIn, jpeg, publish, requestForm, startApp } from './helpers.js';

const inspection = { packagingIntact: true, expiryVerified: true, sealIntact: true, matchesListing: true };

describe('requests and handover', () => {
  let t, donor, seeker, seeker2, reviewer, partner, admin;
  before(async () => {
    t = await startApp();
    donor = await t.makeUser();
    seeker = await t.makeUser();
    seeker2 = await t.makeUser();
    reviewer = await t.makeUser({ role: 'REVIEWER' });
    partner = await t.makeUser({ role: 'PARTNER_STAFF', partnerId: 'p1' });
    admin = await t.makeUser({ role: 'ADMIN' });
  });
  after(() => t.close());
  // Fresh seekers per test: the 3-active-request limit would otherwise leak between tests.
  beforeEach(async () => {
    seeker = await t.makeUser();
    seeker2 = await t.makeUser();
  });

  const ask = (user, listingId, quantity = 5, partnerId = 'p1', rx) =>
    t.call('POST', '/api/v1/requests', { token: user.token, form: requestForm({ listingId, quantity, partnerId }, rx) });
  const respond = (user, id, json) => t.call('PATCH', `/api/v1/requests/${id}`, { token: user.token, json });
  const make = (over) => publish(t, donor, reviewer, over);

  it('creates a SUBMITTED request with a 48 h deadline and notifies both sides', async () => {
    const l = await make({ quantity: 20 });
    const r = await ask(seeker, l.id, 5);
    assert.equal(r.status, 201);
    assert.equal(r.data.status, 'SUBMITTED');
    const hours = (Date.parse(r.data.respondBy) - Date.parse(r.data.createdAt)) / 3600000;
    assert.equal(hours, 48);
    assert.equal(r.data.code, null); // no code until the donor accepts
    const donorNotes = await t.call('GET', '/api/v1/notifications', { token: donor.token });
    assert.ok(donorNotes.data.some((n) => n.template === 'request_received'));
    const incoming = await t.call('GET', '/api/v1/requests?role=donor', { token: donor.token });
    assert.equal(incoming.data[0].incoming, true);
    assert.match(incoming.data[0].otherParty, /^Seeker #\d{4}$/); // seeker stays anonymous to the donor
    assert.equal(JSON.stringify(incoming.data).includes(seeker.mobile), false);
  });

  it('requires a prescription for Rx medicines and keeps it private', async () => {
    const l = await make({ catalogId: 'c3' }); // Augmentin, Rx
    assert.equal(l.rxRequired, true);
    const noRx = await ask(seeker, l.id, 2);
    assert.equal(noRx.data.code, 'ERR_RX_REQUIRED');
    const ok = await ask(seeker, l.id, 2, 'p1', await jpeg());
    assert.equal(ok.status, 201);
    assert.equal(ok.data.hasPrescription, true);
    assert.equal(JSON.stringify(ok.data).includes('prescription"'), false);
    // never reachable through the public static folder
    const stored = (await t.ctx.repo.getRequest(ok.data.id)).prescriptionUri;
    assert.equal(fs.existsSync(path.join(t.ctx.config.privateDir, stored)), true);
    assert.equal(fs.existsSync(path.join(t.ctx.config.uploadDir, stored)), false);
    assert.equal((await t.call('GET', `/files/${stored}`)).status, 404);
    // parties may read it, strangers may not
    assert.equal((await t.call('GET', `/api/v1/requests/${ok.data.id}/prescription`, { token: seeker.token })).status, 200);
    assert.equal((await t.call('GET', `/api/v1/requests/${ok.data.id}/prescription`, { token: donor.token })).status, 200);
    assert.equal((await t.call('GET', `/api/v1/requests/${ok.data.id}/prescription`, { token: seeker2.token })).status, 404);
    assert.equal((await t.call('GET', `/api/v1/requests/${ok.data.id}/prescription`)).status, 401);
  });

  it('limits a seeker to 3 active requests', async () => {
    const s = await t.makeUser();
    const ids = [];
    for (let i = 0; i < 4; i++) ids.push((await make({ quantity: 10 })).id);
    for (let i = 0; i < 3; i++) assert.equal((await ask(s, ids[i], 1)).status, 201);
    const fourth = await ask(s, ids[3], 1);
    assert.equal(fourth.status, 409);
    assert.equal(fourth.data.code, 'ERR_REQUEST_LIMIT');
    // cancelling frees a slot
    const first = (await t.call('GET', '/api/v1/requests', { token: s.token })).data.at(-1);
    await respond(s, first.id, { action: 'CANCEL', reason: 'reason_changed_mind' });
    assert.equal((await ask(s, ids[3], 1)).status, 201);
  });

  it('rejects own listings, duplicates, bad quantities, and unapproved listings', async () => {
    const l = await make({ quantity: 6 });
    assert.equal((await ask(donor, l.id, 1)).data.code, 'ERR_OWN_LISTING');
    assert.equal((await ask(seeker2, l.id, 7)).data.code, 'ERR_QUANTITY');
    assert.equal((await ask(seeker2, l.id, 0)).status, 400);
    assert.equal((await ask(seeker2, l.id, 2)).status, 201);
    assert.equal((await ask(seeker2, l.id, 2)).data.code, 'ERR_DUPLICATE_REQUEST');
    assert.equal((await ask(seeker2, 'does-not-exist', 1)).status, 404);
    assert.equal((await ask(seeker2, l.id, 1, 'bad-partner')).data.code, 'ERR_PARTNER_INVALID');
  });

  it('only the donor can accept/decline and only the seeker can cancel; strangers get 404', async () => {
    const l = await make({ quantity: 10 });
    const r = await ask(seeker, l.id, 3);
    assert.equal((await respond(seeker, r.data.id, { action: 'ACCEPT' })).status, 403);
    assert.equal((await respond(donor, r.data.id, { action: 'CANCEL' })).status, 403);
    assert.equal((await respond(seeker2, r.data.id, { action: 'ACCEPT' })).status, 404);
    assert.equal((await t.call('GET', `/api/v1/requests/${r.data.id}`, { token: seeker2.token })).status, 404);
    assert.equal((await respond(reviewer, r.data.id, { action: 'ACCEPT' })).status, 403);
    assert.equal((await respond(donor, r.data.id, { action: 'NONSENSE' })).status, 400);
  });

  it('decline notifies both sides and frees the quantity', async () => {
    const l = await make({ quantity: 4 });
    const r = await ask(seeker, l.id, 4);
    const d = await respond(donor, r.data.id, { action: 'DECLINE' });
    assert.equal(d.data.status, 'DECLINED');
    const seekerNotes = await t.call('GET', '/api/v1/notifications', { token: seeker.token });
    assert.ok(seekerNotes.data.some((n) => n.template === 'request_declined_seeker'));
    assert.equal((await respond(donor, r.data.id, { action: 'ACCEPT' })).data.code, 'ERR_REQUEST_STATE');
  });

  it('full lifecycle: accept -> drop-off -> inspection -> collection, with single-use codes', async () => {
    const l = await make({ quantity: 10 });
    const r = await ask(seeker, l.id, 10);
    const acc = await respond(donor, r.data.id, { action: 'ACCEPT' });
    assert.equal(acc.data.status, 'AWAITING_DROPOFF');
    assert.equal(acc.data.codeKind, 'DROP');
    assert.match(acc.data.code, /^[A-Z2-9]{6}$/);
    assert.ok(acc.data.qr.startsWith(`PILLPAL|DROP|${r.data.id}|${acc.data.code}|`));
    assert.equal(Date.parse(acc.data.codeExpiresAt) - t.clock.now().getTime() <= 7 * 86400000, true);

    // the seeker must NOT see the drop-off code, and the listing is now reserved and gone from search
    const asSeeker = await t.call('GET', `/api/v1/requests/${r.data.id}`, { token: seeker.token });
    assert.equal(asSeeker.data.code, null);
    const search = await t.call('GET', '/api/v1/listings/search', { token: seeker2.token });
    assert.ok(!search.data.some((x) => x.id === l.id));
    assert.equal((await t.call('GET', `/api/v1/listings/${l.id}`, { token: donor.token })).data.status, 'RESERVED');

    // roles on the handover endpoints
    assert.equal((await t.call('POST', '/api/v1/handovers/receive', { token: seeker.token, json: { code: acc.data.code, result: 'ACCEPTED', checklist: inspection } })).status, 403);

    const wrongKind = await t.call('POST', '/api/v1/handovers/release', { token: partner.token, json: { code: acc.data.code } });
    assert.equal(wrongKind.data.code, 'ERR_CODE_WRONG_KIND');
    const unknown = await t.call('POST', '/api/v1/handovers/receive', { token: partner.token, json: { code: 'ZZZZZZ', result: 'ACCEPTED', checklist: inspection } });
    assert.equal(unknown.status, 404);
    const incomplete = await t.call('POST', '/api/v1/handovers/receive', { token: partner.token, json: { code: acc.data.code, result: 'ACCEPTED', checklist: { packagingIntact: true } } });
    assert.equal(incomplete.data.code, 'ERR_CHECKLIST_INCOMPLETE');
    const preview = await t.call('POST', '/api/v1/handovers/drop/preview', { token: partner.token, json: { qr: acc.data.qr } });
    assert.equal(preview.data.quantity, 10);

    const recv = await t.call('POST', '/api/v1/handovers/receive', { token: partner.token, json: { qr: acc.data.qr, result: 'ACCEPTED', checklist: inspection } });
    assert.equal(recv.data.status, 'READY_FOR_COLLECTION');
    const again = await t.call('POST', '/api/v1/handovers/receive', { token: partner.token, json: { code: acc.data.code, result: 'ACCEPTED', checklist: inspection } });
    assert.equal(again.data.code, 'ERR_CODE_USED'); // single use

    const ready = await t.call('GET', `/api/v1/requests/${r.data.id}`, { token: seeker.token });
    assert.equal(ready.data.codeKind, 'COLLECT');
    assert.ok(ready.data.qr.startsWith('PILLPAL|COLLECT|'));
    const donorView = await t.call('GET', `/api/v1/requests/${r.data.id}`, { token: donor.token });
    assert.equal(donorView.data.code, null); // donor has no further code
    assert.equal((await t.call('GET', `/api/v1/listings/${l.id}`, { token: donor.token })).data.status, 'RECEIVED_BY_PARTNER');
    const notes = await t.call('GET', '/api/v1/notifications', { token: seeker.token });
    assert.ok(notes.data.some((n) => n.template === 'ready_for_collection'));

    // a forged QR (wrong signature) is refused
    const forged = `PILLPAL|COLLECT|${r.data.id}|${ready.data.code}|deadbeefdeadbeef`;
    assert.equal((await t.call('POST', '/api/v1/handovers/release', { token: partner.token, json: { qr: forged } })).data.code, 'ERR_QR_INVALID');

    const rel = await t.call('POST', '/api/v1/handovers/release', { token: partner.token, json: { code: ready.data.code } });
    assert.equal(rel.data.status, 'COMPLETED');
    assert.equal((await t.call('POST', '/api/v1/handovers/release', { token: partner.token, json: { code: ready.data.code } })).data.code, 'ERR_CODE_USED');
    assert.equal((await t.call('GET', `/api/v1/listings/${l.id}`, { token: donor.token })).data.status, 'COMPLETED');
  });

  it('partner staff can only handle their own partner (403 for another partner)', async () => {
    const l = await make({ quantity: 5, partnerId: 'p3' });
    const r = await ask(seeker, l.id, 5, 'p3');
    const acc = await respond(donor, r.data.id, { action: 'ACCEPT' });
    const wrong = await t.call('POST', '/api/v1/handovers/receive', { token: partner.token, json: { code: acc.data.code, result: 'ACCEPTED', checklist: inspection } });
    assert.equal(wrong.status, 403);
    assert.equal(wrong.data.code, 'ERR_WRONG_PARTNER');
    const other = await t.makeUser({ role: 'PARTNER_STAFF', partnerId: 'p3' });
    const ok = await t.call('POST', '/api/v1/handovers/receive', { token: other.token, json: { code: acc.data.code, result: 'ACCEPTED', checklist: inspection } });
    assert.equal(ok.status, 200);
    const list = await t.call('GET', '/api/v1/handovers/worklist', { token: other.token });
    assert.ok(list.data.every((w) => w.partnerId === 'p3'));
  });

  it('failed inspection rejects the request, pulls the listing and cancels other open requests', async () => {
    const l = await make({ quantity: 10 });
    const r1 = await ask(seeker, l.id, 5);
    const r2 = await ask(seeker2, l.id, 5);
    const acc = await respond(donor, r1.data.id, { action: 'ACCEPT' });
    const noNote = await t.call('POST', '/api/v1/handovers/receive', { token: partner.token, json: { code: acc.data.code, result: 'REJECTED' } });
    assert.equal(noNote.data.code, 'ERR_NOTE_REQUIRED');
    const rej = await t.call('POST', '/api/v1/handovers/receive', { token: partner.token, json: { code: acc.data.code, result: 'REJECTED', note: 'Seal broken' } });
    assert.equal(rej.data.status, 'REJECTED_AT_INSPECTION');
    assert.equal((await t.call('GET', `/api/v1/requests/${r2.data.id}`, { token: seeker2.token })).data.status, 'CANCELLED');
    assert.equal((await t.call('GET', `/api/v1/listings/${l.id}`, { token: donor.token })).data.status, 'REJECTED');
  });

  it('never over-allocates under concurrent accepts (FR-REQ-04)', async () => {
    const l = await make({ quantity: 10 });
    const buyers = [];
    for (let i = 0; i < 4; i++) buyers.push(await t.makeUser());
    const created = [];
    for (const b of buyers) created.push((await ask(b, l.id, 6)).data.id);
    const results = await Promise.all(created.map((id) => respond(donor, id, { action: 'ACCEPT' })));
    const accepted = results.filter((r) => r.status === 200);
    const refused = results.filter((r) => r.status === 409);
    assert.equal(accepted.length, 1, JSON.stringify(results.map((r) => r.data)));
    assert.equal(refused.length, 3);
    assert.ok(refused.every((r) => r.data.code === 'ERR_INSUFFICIENT_STOCK' || r.data.code === 'ERR_LISTING_UNAVAILABLE'));
  });

  it('two accepts that both fit are both allowed and stock shows the remainder', async () => {
    const l = await make({ quantity: 10 });
    const a = await ask(seeker, l.id, 4);
    const b = await ask(seeker2, l.id, 6);
    assert.equal((await respond(donor, a.data.id, { action: 'ACCEPT' })).status, 200);
    const mid = await t.call('GET', `/api/v1/listings/${l.id}`, { token: seeker.token });
    assert.equal(mid.data.quantity, 6);
    assert.equal((await respond(donor, b.data.id, { action: 'ACCEPT' })).status, 200);
  });

  it('cancelling an accepted request releases the reserved quantity', async () => {
    const l = await make({ quantity: 8 });
    const r = await ask(seeker, l.id, 8);
    await respond(donor, r.data.id, { action: 'ACCEPT' });
    assert.equal((await t.call('GET', `/api/v1/listings/${l.id}`, { token: donor.token })).data.status, 'RESERVED');
    const c = await respond(seeker, r.data.id, { action: 'CANCEL', reason: 'reason_found_other' });
    assert.equal(c.data.status, 'CANCELLED');
    assert.equal(c.data.cancelReason, 'reason_found_other');
    assert.equal((await t.call('GET', `/api/v1/listings/${l.id}`, { token: donor.token })).data.status, 'APPROVED');
    assert.equal((await respond(seeker, r.data.id, { action: 'CANCEL' })).data.code, 'ERR_REQUEST_STATE');
  });

  it('withdrawing a listing cancels its open requests and notifies seekers', async () => {
    const l = await make({ quantity: 8 });
    const r = await ask(seeker, l.id, 2);
    await t.call('PATCH', `/api/v1/listings/${l.id}`, { token: donor.token, json: { status: 'WITHDRAWN' } });
    assert.equal((await t.call('GET', `/api/v1/requests/${r.data.id}`, { token: seeker.token })).data.status, 'CANCELLED');
  });

  it('the donor cannot lower the quantity below what is already reserved', async () => {
    const l = await make({ quantity: 10 });
    const r = await ask(seeker, l.id, 7);
    await respond(donor, r.data.id, { action: 'ACCEPT' });
    const low = await t.call('PATCH', `/api/v1/listings/${l.id}`, { token: donor.token, json: { quantity: 3 } });
    assert.equal(low.status, 422);
    assert.equal(low.data.code, 'ERR_QUANTITY');
  });

  // ------------------------------------------------------------- scheduled job
  it('expires requests the donor ignored for 48 h and notifies both parties (FR-REQ-03)', async () => {
    const l = await make({ quantity: 5 });
    const r = await ask(seeker, l.id, 5);
    t.advanceHours(47);
    assert.equal((await t.call('POST', '/api/v1/admin/jobs/expiry', { token: admin.token })).data.requestsExpired, 0);
    t.advanceHours(2);
    const job = await t.call('POST', '/api/v1/admin/jobs/expiry', { token: admin.token });
    assert.ok(job.data.requestsExpired >= 1);
    assert.equal((await t.call('GET', `/api/v1/requests/${r.data.id}`, { token: seeker.token })).data.status, 'EXPIRED');
    assert.ok((await t.call('GET', '/api/v1/notifications', { token: donor.token })).data.some((n) => n.template === 'request_expired'));
    assert.equal((await respond(donor, r.data.id, { action: 'ACCEPT' })).data.code, 'ERR_REQUEST_STATE');
    // idempotent
    assert.equal((await t.call('POST', '/api/v1/admin/jobs/expiry', { token: admin.token })).data.requestsExpired, 0);
  });

  it('refuses an accept that arrives after the deadline even before the job ran', async () => {
    const l = await make({ quantity: 5 });
    const r = await ask(seeker, l.id, 5);
    t.advanceHours(49);
    const late = await respond(donor, r.data.id, { action: 'ACCEPT' });
    assert.equal(late.data.code, 'ERR_REQUEST_EXPIRED');
  });

  it('expires an unused drop-off code after 7 days and puts the stock back on sale', async () => {
    const l = await make({ quantity: 5, expiryDate: dateIn(t.clock, 400) });
    const r = await ask(seeker, l.id, 5);
    const acc = await respond(donor, r.data.id, { action: 'ACCEPT' });
    t.advanceDays(8);
    const early = await t.call('POST', '/api/v1/handovers/receive', { token: partner.token, json: { code: acc.data.code, result: 'ACCEPTED', checklist: inspection } });
    assert.equal(early.data.code, 'ERR_CODE_EXPIRED');
    await t.call('POST', '/api/v1/admin/jobs/expiry', { token: admin.token });
    assert.equal((await t.call('GET', `/api/v1/requests/${r.data.id}`, { token: seeker.token })).data.status, 'EXPIRED');
  });

  it('unpublishes listings that fall under the minimum validity and cancels their pending requests (FR-EXP)', async () => {
    const l = await make({ quantity: 5, expiryDate: dateIn(t.clock, 100) });
    const r = await ask(seeker, l.id, 2);
    // Raising the (admin-configurable) minimum validity puts a 100-day listing under the limit while the request is still inside its 48 h window.
    await t.call('PUT', '/api/v1/admin/params', { token: admin.token, json: { minValidityDays: 120 } });
    const job = await t.call('POST', '/api/v1/admin/jobs/expiry', { token: admin.token });
    await t.call('PUT', '/api/v1/admin/params', { token: admin.token, json: { minValidityDays: 90 } });
    assert.ok(job.data.listingsUnpublished >= 1);
    assert.equal((await t.call('GET', `/api/v1/listings/${l.id}`, { token: donor.token })).data.status, 'UNPUBLISHED');
    assert.equal((await t.call('GET', `/api/v1/requests/${r.data.id}`, { token: seeker.token })).data.status, 'CANCELLED');
    assert.equal((await t.call('GET', `/api/v1/listings/${l.id}`, { token: seeker.token })).status, 404);
  });

  it('flags medicine left uncollected beyond the holding period for disposition (FR-HND-05)', async () => {
    const l = await make({ quantity: 3, expiryDate: dateIn(t.clock, 900) });
    const r = await ask(seeker, l.id, 3);
    const acc = await respond(donor, r.data.id, { action: 'ACCEPT' });
    await t.call('POST', '/api/v1/handovers/receive', { token: partner.token, json: { code: acc.data.code, result: 'ACCEPTED', checklist: inspection } });
    t.advanceDays(8);
    const job = await t.call('POST', '/api/v1/admin/jobs/expiry', { token: admin.token });
    assert.ok(job.data.flaggedForDisposition >= 1);
    assert.equal((await t.ctx.repo.getHandover(r.data.id)).needsDisposition, true);
  });
});
