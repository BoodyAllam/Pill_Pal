# Architecture

How the backend is organised, why, and how to change it safely. Read this before adding a feature.

## 1. The big picture

```mermaid
flowchart LR
  App[Flutter app] -->|HTTPS JSON| Routes
  Web[Future web portals] -->|HTTPS JSON| Routes
  subgraph API [Node / Express]
    Routes[app.js<br/>routes + validation] --> Services[services/*<br/>ALL business rules]
    Services --> Repo[(ctx.repo)]
    Services --> Storage[ctx.storage<br/>photos, prescriptions]
    Services --> Sms[ctx.sms<br/>OTP]
    Services --> Clock[ctx.clock]
  end
  Repo --> Mem[memory-repo.js<br/>dev / fallback]
  Repo --> Pg[pg-repo.js<br/>PostgreSQL]
  Storage --> Disk[(uploads/ folder)]
```

Three layers, one direction only (top to bottom):

| Layer | Files | Allowed to | Not allowed to |
|---|---|---|---|
| **Routes** | `src/app.js`, `middleware.js`, `schemas.js` | Check the token and role, validate input (zod), call one service function, choose the HTTP status | Contain business rules, touch `repo` |
| **Services** | `src/services/*.js` | Enforce every business rule, call `ctx.repo`, `ctx.storage`, `ctx.sms`, `ctx.clock`, write notifications and audit entries | Know about Express (`req`/`res`), write SQL, call `Date.now()` |
| **Repository** | `src/db/*-repo.js` | Read and write records | Contain business rules or decide anything |

This is why PostgreSQL can be added by writing one file: the services only know the repository interface.

## 2. Dependency injection: `createApp(config, deps)`

`createApp` builds a `ctx` object that every service receives as its first argument:

```js
ctx = { config, repo, clock, storage, sms }
```

| Part | Default | Replace it with |
|---|---|---|
| `repo` | `createMemoryRepo()` | `createPgRepo(url)` (via `DATABASE_URL`, see `server.js`) |
| `storage` | `createDiskStorage(config)` | An S3 / MinIO object with the same methods |
| `sms` | `createSmsLogger()` | A real provider |
| `clock` | `createClock()` (real time, can be advanced) | Tests move it forward to test 48 h / 7 day rules in milliseconds |

`server.js` and the test helper `startApp()` only differ in what they pass in. That is the whole trick that makes the tests fast and the code swappable.

## 3. Life of a request

`PATCH /api/v1/requests/:id` with `{ "action": "ACCEPT" }`:

1. `helmet`, `cors`, `express.json` (100 kb limit), optional request log.
2. `authenticate`: reads the Bearer token, verifies the JWT, **loads the user from the repo** and checks `claims.tv === user.tokenVersion` (so blocked, deleted, or password-changed/reset sessions are rejected immediately), sets `req.user`.
3. `requireRole(MEMBER)`.
4. `parse(S.respondRequest, req.body)`: zod validation. A failure becomes `400 ERR_VALIDATION`.
5. `requests.respond(ctx, user, id, body)`: opens `repo.tx`, loads the request and listing, checks ownership, status, the 48 h window and stock, creates the handover codes, changes the status, writes notifications and an audit entry. Everything inside one transaction.
6. Result is serialised (`serializeRequest`) and sent. The serializer decides what each viewer may see (codes, names).
7. Any thrown `ApiError` goes to `errorHandler`, which returns `{code, message, details?}`. Unknown errors become `500 ERR_INTERNAL` and the stack is logged, never sent.

Express 5 forwards errors thrown inside `async` handlers automatically, so routes do not need try/catch.

## 4. Folder guide

| Path | Purpose |
|---|---|
| `src/server.js` | Process entry: loads `.env`, picks the repo (`DATABASE_URL`), seeds, starts the HTTP server and the expiry timer, handles SIGTERM |
| `src/config.js` | Environment to config. Refuses unsafe production settings |
| `src/constants.js` | Roles, listing / request statuses, default business parameters, limits |
| `src/errors.js` | `ApiError` and helpers (`notFound`, `conflict`, `unprocessable`, ...). Every error has a stable `code` |
| `src/schemas.js` | All request validation (zod). One place to see what each endpoint accepts |
| `src/middleware.js` | Auth, roles, rate limit, multipart upload, error handler |
| `src/util.js` | Clock, ids, hashing, code and OTP generation, dates, distance, fuzzy search |
| `src/files.js` | Image validation and re-encoding, disk storage |
| `src/sms.js` | SMS seam |
| `src/services/auth.js` | Register / OTP / login / refresh / reset, token signing |
| `src/services/users.js` | Profile, password, deletion, preferences, devices, reports |
| `src/services/listings.js` | Create, photos, edit, withdraw, detail, search |
| `src/services/requests.js` | Create, accept / decline / cancel, codes and QR, prescription access |
| `src/services/staff.js` | Reviewer, partner handover, admin, **expiry job**, demo |
| `src/services/shared.js` | Quantity maths, listing status derivation, partner activity, status setter |
| `src/services/notifications.js` | Message templates (EN + AR), `notify()` |
| `src/services/audit.js` | `audit()` append helper |
| `src/services/reference.js` | Governorates, partners, catalogue, restricted-term matching |
| `src/db/` | Repository interface doc, memory repo, SQL schema, seed data |
| `test/` | `node:test` integration tests that start the real app over HTTP |

## 5. Business rules and where they live

Rule ids are from `PillPal_SRS.docx`.

| Rule | Where enforced |
|---|---|
| OTP 6 digits, 5 min, 3 attempts, 60 s resend (FR-UAM-02) | `services/auth.js` |
| Policy acceptance recorded with version and time (FR-UAM-03) | `auth.register` / `verifyOtp` |
| Roles and 403 (FR-UAM-06) | `middleware.requireRole`, role read from DB per request |
| Account deletion anonymises (FR-UAM-08) | `users.deleteMe` |
| Photos 2-5, EXIF/GPS removed, resized (FR-LST-02) | `listings.storeImages`, `files.processImage` |
| Minimum remaining validity, default 90 days (FR-LST-03) | `listings.createListing`, expiry job |
| Restricted medicines blocked (FR-LST-04, BR-02) | `listings.createListing`, `reference.isRestricted` |
| Donor declaration stored (FR-LST-05) | `createListing` (`declaredAt`) |
| **Only reviewer-approved listings are visible (FR-LST-06)** | `listings.searchListings` / `getListing`, `staff.reviewListing` (revalidates validity, restricted list, partner, photos on approve) |
| Fuzzy search, distance rounded, coarse location (FR-SRC-01/03/04) | `util.fuzzyMatch`, `roundHalfKm`, `reduceCoord` |
| Rx medicines need a prescription, kept private (FR-REQ-02) | `requests.createRequest`, `files.createDiskStorage` |
| 48 h donor response window (FR-REQ-03) | `createRequest` sets `respondBy`; `respond` and the job enforce it |
| No over-allocation (FR-REQ-04) | Quantity check inside `repo.tx` with a row lock (`takenQty`) |
| Max 3 active requests, no duplicates (FR-REQ-05, BR-06) | `requests.createRequest` |
| Codes: single use, 7 days, signed QR (FR-HND-01..03) | `requests.respond(ACCEPT)`, `staff.lookup` |
| Inspection checklist and rejection (FR-HND-03) | `staff.receiveHandover` |
| Uncollected medicine flagged for disposition (FR-HND-05) | `staff.runExpiryJob` |
| Expired partner licence means inactive (FR-HND-06) | `shared.partnerActive` |
| Admin parameters, effective immediately, audited (FR-ADM-02) | `staff.setParams` |
| Audit trail, append-only | `services/audit.js`, repo has no update / delete |
| Mandatory notifications ignore preferences (FR-NTF-03) | `notifications.notify` |

## 6. Two state machines (details in the API reference)

- **Listing:** `DRAFT / PENDING_REVIEW -> APPROVED -> RESERVED -> RECEIVED_BY_PARTNER -> COMPLETED`, with `REJECTED`, `INFO_REQUESTED`, `WITHDRAWN`, `UNPUBLISHED` as side exits.
- **Request:** `SUBMITTED -> AWAITING_DROPOFF -> READY_FOR_COLLECTION -> COMPLETED`, with `DECLINED`, `EXPIRED`, `CANCELLED`, `REJECTED_AT_INSPECTION`.

Important design choice: **after approval, a listing's status is derived from its requests**, not set by hand. `shared.setRequestStatus` always calls `refreshListingStatus`, which recomputes the listing status from the quantity still free. So the two can never drift apart. Always change request status through `setRequestStatus`, never with a bare `repo.updateRequest`, unless you intentionally skip the sync (the code does that in a few cancel loops where the listing status changes in the same step).

## 7. Handover codes and QR

On accept, two codes are created: a **drop-off** code (for the donor to show the partner) and a **collection** code (for the seeker to show the partner). Both are 6 characters from an alphabet without look-alikes, unique across the table, single use, valid `codeValidityDays`.

QR payload: `PILLPAL|<DROP|COLLECT>|<requestId>|<code>|<hmac16>`, where `hmac16` is the first 16 hex characters of HMAC-SHA256 with `JWT_SECRET`. Staff can scan the QR or type the code. The API verifies the signature first, then looks the code up.
Who can see a code is decided in `serializeRequest` (donor: drop-off only while awaiting drop-off; seeker: collection only when ready for collection).

## 8. Privacy by construction

- Seekers see the donor as `"Donor"`. Donors see seekers as `"Seeker #NNNN"`, a stable number derived from a hash of the id.
- No response contains a phone number, email or street address of another user. Listings carry `area` and a distance rounded to 0.5 km. Stored coordinates are rounded to about 1 km.
- Requests of other people return **404, not 403**, so ids cannot be probed.
- Prescriptions are stored in a private folder, never under `/files`, and every read is audited.
- OTP codes, passwords, tokens are never written to the audit log. OTP and refresh tokens are stored only as hashes.

## 9. Transactions and the "validate first" rule

`repo.tx(fn)` is the unit of work. The memory repo serialises units one at a time but **cannot roll back**; PostgreSQL will. So services are written as **validate everything, then write**. When you add a rule that can fail, put the check **before** the first write. That keeps both repos correct.

Heavy or slow work (image re-encoding) is done **before** opening a transaction so locks are held briefly (see `createRequest`).

## 10. Testing strategy

- `npm test` runs `node:test` files in `test/`. Each test boots the **real app** on a random port with `startApp()` and talks to it with `fetch`. No mocks of the services.
- `createClock()` is injectable. Tests call `t.advanceHours(49)` or `t.advanceDays(8)` instead of waiting, then trigger `runExpiryJob`.
- `makeUser()` inserts a user straight into the repo, so most tests skip the OTP flow. `auth.test.js` covers the OTP flow itself.
- `publish()` creates a listing and has a reviewer approve it. `listingForm()` and `requestForm()` build multipart bodies.
- Set `TEST_DATABASE_URL` to run the same suite against PostgreSQL (see the database guide).

| File | Covers |
|---|---|
| `auth.test.js` | Registration, OTP limits, login, refresh rotation, reset, rate limit |
| `listings.test.js` | Create, validation, photos, restricted list, review, search, withdraw |
| `requests.test.js` | Create, limits, Rx, accept / decline / cancel, handover, expiry job |
| `security.test.js` | Role checks and blocked users, admin parameters / restricted list / audit log, notifications, devices, reports, demo flag |
| `stabilization.test.js` | Production CORS fail-closed, approval revalidation, handover rejection isolation, `tx()` rollback, scoped rate limits, image replacement |
| `pg-repo.test.js` | Repository contract parity (memory vs pg-mem/Postgres), migrations, `tx()`/`ROLLBACK` lifecycle, restart persistence, `TEST_DATABASE_URL` safety |
| `phase3.test.js` | `QR_HMAC_SECRET` rotation isolation, Multer MIME filter, path traversal, search rate limit, S3 SigV4 storage adapter, `deleteMe` cleanup |
| `external-providers.test.js` | SMS (`log`/webhook/Twilio) & OTP redaction, FCM push dispatch & dead-token pruning, Email webhook, OpenAPI/Postman parity |
| `e2e-journey.test.js` | Complete 14-step medicine donation & handover journey over HTTP on both `memory-repo` and `pg-repo` |

## 11. How to add an endpoint (recipe)

Example: "a donor can update the area of a listing".

1. **Validate:** add or extend a zod schema in `src/schemas.js`.
2. **Rule:** write the service function in the right `services/*.js` file. Take `(ctx, user, ...)`. Check ownership and status, throw `ApiError` helpers with a **new stable code** (`ERR_...`), write inside `ctx.repo.tx` if several writes must be atomic, add a `notify(...)` if someone should be told, and always `audit(...)`.
3. **Route:** add one line in `src/app.js` with the right guards (`member`, `reviewer`, ...), `parse(...)`, and the service call. Put fixed paths before `/:id` paths.
4. **Storage:** if you need a new query or field, add it to the repository interface, then implement it in **both** `memory-repo.js` and `pg-repo.js`, and add the column or index in `schema.sql` (run `npm run db:check`).
5. **Tests:** add a test next to the closest existing one. Cover the happy path, the permission failure, and one validation failure.
6. **Docs:** add the endpoint and any new error code to `docs/API_REFERENCE.md`, and tell the Flutter developer (the app translates error codes in `lib/core/strings.dart`).
7. `npm test` must stay green.

## 12. Conventions

- ES modules (`import`), no TypeScript, no build step. Node 20.12+.
- Services are plain `async` functions, not classes. Pass `ctx` first.
- Errors are **only** thrown through `src/errors.js` helpers so the code and HTTP status stay consistent. Messages are English, for developers. The app shows translated text from the `code`.
- Money, time and randomness never come from globals inside services: use `ctx.clock`, `newId()`, `randomCode()` (they are testable).
- Records are camelCase JS objects. SQL stays inside the repo.
- Never put secrets, OTPs or password hashes into `audit(...)` details or logs. Never return `passwordHash` (always use `serializeUser`).
- Keep responses stable. The mobile app depends on field names. Add fields, do not rename or remove them without updating `pillpal/docs/API_CONTRACT.md` and the app.

## 13. Known limits (honest list)

| Limit | Impact | Fix |
|---|---|---|
| Memory repo has no rollback | Only matters until PostgreSQL is connected | The SQL repo rolls back |
| Auth rate limiter is per process | Weaker with several instances | Redis store |
| `searchListings` and `dashboard` filter in Node | Slow beyond roughly tens of thousands of rows | SQL queries (database guide, section 10) |
| Listing status `EXPIRED` and request status `ACCEPTED` exist but are never set | None. They are reserved enum values | Remove or use later |
| No push, no real SMS | OTP cannot reach real phones | Deployment guide, section 6 |
| Photos on local disk | Single server only | Object storage |
| Admin cannot block or unblock users via the API | `status = 'BLOCKED'` is set in the database (the API enforces it) | Add an admin endpoint |
| Reports have no resolve endpoint | `GET /admin/reports` is read-only | Add a status update endpoint |
| `verificationLevel` is always 0 | National-ID verification is a Phase 2 item in the SRS | Later |
