# PillPal API reference

Base URL: `http://localhost:3000/api/v1` (production: your `PUBLIC_BASE_URL` + `/api/v1`).
Four routes live outside the prefix: `GET /health`, `GET /ready`, `GET /live`, and `GET /files/<uuid>.jpg` (public listing photos).
Machine-readable specs: [`openapi.json`](openapi.json) (OpenAPI 3.0.3) and [`postman/PillPal_API.postman_collection.json`](postman/PillPal_API.postman_collection.json) + [`postman/PillPal_Local.postman_environment.json`](postman/PillPal_Local.postman_environment.json).

This file is generated from the code (`src/app.js`, `src/schemas.js`, `src/services/*`). If code and doc ever disagree, the code wins. Please fix the doc.

## 1. Conventions

| Topic | Rule |
|---|---|
| Format | JSON in and out (`Content-Type: application/json`). Body limit 100 kb. Photo endpoints use `multipart/form-data` |
| Auth | `Authorization: Bearer <accessToken>`. Access token lives 15 min (`ACCESS_TTL_SEC`). Renew with `/auth/refresh` |
| Roles | `MEMBER` (donor + seeker are the same account), `REVIEWER`, `PARTNER_STAFF`, `ADMIN`, `AUDITOR`. The role is read from the database on every request |
| IDs | UUID strings. Exceptions: partners `p1`..`p4`, catalogue `c1`..`c10`, governorates `1`..`19` (integers) |
| Dates | Timestamps are ISO-8601 UTC (`2026-12-10T10:00:00.000Z`). `expiryDate` is `YYYY-MM-DD` |
| Language | The API returns both languages (`nameEn`/`nameAr`, notification `en`/`ar`). The app picks one |
| Empty success | `204 No Content`, no body |
| Rate limits | Shared per-scope fixed windows (exceeded: `429 ERR_RATE_LIMIT`): `/auth/*` + `change-password` (`AUTH_RATE_LIMIT`, 30/min/IP), write routes (`WRITE_RATE_LIMIT`, 30/min), `/handovers/*` (`HANDOVER_RATE_LIMIT`, 60/min), `/admin/*` (`ADMIN_RATE_LIMIT`, 120/min) |

### Error format (every error, always)

```json
{ "code": "ERR_QUANTITY", "message": "Only 4 available", "details": { "available": 4 } }
```

`code` is stable and is what the Flutter app translates. `message` is English text for developers. `details` is optional.
Validation errors (`ERR_VALIDATION`) carry `details: [{ "field": "mobile", "message": "..." }]`.

### Auth column legend

`public` = no token. `optional` = works without a token, personalised with one. `any` = any logged-in user.
`MEMBER`, `REVIEWER`, `PARTNER_STAFF`, `ADMIN` = that role (see each row). `ADMIN` can also use reviewer and partner-staff routes.

## 2. Endpoint index

| Method | Path | Auth | Success |
|---|---|---|---|
| GET | `/health` (no prefix) | public | 200 `{status, repo}` / 503 if DB unreachable |
| GET | `/ready` (no prefix) | public | 200 `{status:'ready', repo}` / 503 if DB unreachable |
| GET | `/live` (no prefix) | public | 200 `{status:'alive', repo}` |
| POST | `/auth/register` | public | 202 |
| POST | `/auth/verify-otp` | public | 201 tokens |
| POST | `/auth/resend-otp` | public | 202 |
| POST | `/auth/login` | public | 200 tokens |
| POST | `/auth/refresh` | public | 200 tokens |
| POST | `/auth/logout` | public | 204 |
| POST | `/auth/forgot-password` | public | 202 |
| POST | `/auth/reset-password` | public | 204 |
| GET | `/governorates` | public | 200 list |
| GET | `/catalog?q=` | public | 200 list |
| GET | `/partners?governorateId=` | public | 200 list |
| GET / PATCH / DELETE | `/users/me` | any | 200 / 200 / 204 |
| POST | `/users/me/change-password` | any | 204 |
| GET / PUT | `/users/me/notification-preferences` | any | 200 |
| GET | `/listings/search` | optional | 200 list |
| GET | `/listings/mine` | MEMBER | 200 list |
| POST | `/listings` | MEMBER | 201 listing (multipart) |
| GET | `/listings/:id` | optional | 200 listing |
| POST | `/listings/:id/images` | MEMBER (owner) | 201 listing (multipart) |
| PATCH | `/listings/:id` | MEMBER (owner) | 200 listing |
| POST | `/requests` | MEMBER | 201 request (multipart) |
| GET | `/requests?role=seeker\|donor` | MEMBER | 200 list |
| GET | `/requests/:id` | any (party or staff) | 200 request |
| GET | `/requests/:id/prescription` | any (party or staff) | 200 `image/jpeg` |
| PATCH | `/requests/:id` | MEMBER (party) | 200 request |
| GET | `/notifications?unread=true` | any | 200 list |
| PATCH | `/notifications/:id/read` | any | 200 notification |
| POST | `/notifications/read-all` | any | 204 |
| POST | `/reports` | any | 201 `{id, status}` |
| POST | `/devices` | any | 204 |
| GET | `/reviews/queue` | REVIEWER, ADMIN | 200 list |
| PATCH | `/reviews/:listingId` | REVIEWER, ADMIN | 200 listing |
| GET | `/handovers/worklist` | PARTNER_STAFF, ADMIN | 200 list |
| POST | `/handovers/drop/preview` | PARTNER_STAFF, ADMIN | 200 summary |
| POST | `/handovers/collect/preview` | PARTNER_STAFF, ADMIN | 200 summary |
| POST | `/handovers/receive` | PARTNER_STAFF, ADMIN | 200 `{requestId, status}` |
| POST | `/handovers/release` | PARTNER_STAFF, ADMIN | 200 `{requestId, status}` |
| GET | `/admin/dashboard` | ADMIN | 200 |
| GET / PUT | `/admin/params` | ADMIN | 200 |
| GET / POST | `/admin/restricted` | ADMIN | 200 / 201 list of terms |
| DELETE | `/admin/restricted/:term` | ADMIN | 200 list of terms |
| GET | `/admin/partners` | ADMIN | 200 list |
| GET | `/admin/reports` | ADMIN | 200 list |
| POST | `/admin/jobs/expiry` | ADMIN | 200 counts |
| GET | `/admin/audit` | ADMIN, AUDITOR | 200 list |
| POST | `/demo/advance` | MEMBER | 204 (only when `ENABLE_DEMO=true`) |

## 3. Authentication

### Shapes

```jsonc
// Tokens response (verify-otp, login, refresh)
{
  "accessToken": "eyJ...",
  "refreshToken": "r4nd0m...",          // opaque, store securely. Rotates on every use
  "user": {
    "id": "uuid", "name": "Demo User", "mobile": "01000000000", "email": null,
    "role": "MEMBER", "governorateId": 1, "area": "Nasr City", "language": "en",
    "verificationLevel": 0, "status": "ACTIVE", "partnerId": null
  }
}
```

### `POST /auth/register` (202)

Starts registration and sends an OTP by SMS. **No account exists until the code is verified.**

```json
{ "name": "Sara Ali", "mobile": "01012345678", "password": "Passw0rdX", "governorateId": 1, "acceptedPolicyVersion": "2026-12-v1" }
```

Rules: mobile `^01[0125]\d{8}$`. Password 8-72 chars with at least one letter and one digit. `acceptedPolicyVersion` must equal the current version (`2026-12-v1`).
Errors: `ERR_VALIDATION`, `ERR_MOBILE_INVALID`, `ERR_PASSWORD_WEAK`, `ERR_POLICY_REQUIRED` (details `currentVersion`), `ERR_GOVERNORATE_INVALID`, `ERR_MOBILE_EXISTS` (409), `ERR_OTP_RESEND_WAIT` (429).

### `POST /auth/verify-otp` (201)

`{ "mobile": "01012345678", "code": "123456" }` returns the tokens response and creates the account.
OTP: 6 digits, valid 5 min, 3 attempts. Wrong code: `400 ERR_OTP_INVALID` with `details.attemptsLeft`. After 3 wrong codes `429 ERR_OTP_ATTEMPTS`. Late: `400 ERR_OTP_EXPIRED`.

### `POST /auth/resend-otp` (202)

`{ "mobile": "..." }`. Works while a register or reset challenge is pending, otherwise `400 ERR_OTP_INVALID`. Wait 60 s between sends: `429 ERR_OTP_RESEND_WAIT` with `details.retryAfterSec`.

### `POST /auth/login` (200)

`{ "identifier": "01000000000", "password": "Password1" }`. `identifier` is a mobile number **or** an email address.
Errors: `401 ERR_INVALID_CREDENTIALS` (same message for unknown user and wrong password), `403 ERR_ACCOUNT_BLOCKED`.

### `POST /auth/refresh` (200)

`{ "refreshToken": "..." }` returns a **new pair**. The old refresh token is revoked immediately, so a client must save the new one. Errors: `401 ERR_REFRESH_INVALID` (expired, revoked, unknown, or the user is no longer active). On this error the app must send the user to login.

### `POST /auth/logout` (204)

`{ "refreshToken": "..." }` revokes it. Always 204, even for an unknown token.

### `POST /auth/forgot-password` (202) and `POST /auth/reset-password` (204)

Forgot: `{ "mobile": "..." }`. **Always 202**, whether or not the number is registered (no account probing).
Reset: `{ "mobile": "...", "code": "123456", "newPassword": "NewPass123" }`. Revokes all refresh tokens of the user. Errors: `ERR_PASSWORD_WEAK`, `ERR_OTP_INVALID`, `ERR_OTP_EXPIRED`, `ERR_OTP_ATTEMPTS`.

## 4. Reference data (public)

```
GET /governorates          -> [{ "id": 1, "nameEn": "Cairo", "nameAr": "القاهرة" }, ...]            19 items
GET /catalog?q=panadol     -> [{ "id": "c1", "nameEn", "nameAr", "activeIngredient", "strength", "dosageForm", "rxRequired" }]
GET /partners?governorateId=1 -> [{ "id": "p1", "type": "PHARMACY", "nameEn", "nameAr", "addressEn", "addressAr", "governorateId", "workingHours" }]
```

- `/catalog` fuzzy-matches (typos up to 2 edits, Arabic letter variants) and **hides restricted medicines**.
- `/partners` returns **active partners only** (status `ACTIVE` and licence not expired). Licence data is never public.

## 5. Users

| Call | Body | Result |
|---|---|---|
| `GET /users/me` | none | the `user` object above |
| `PATCH /users/me` | any of `name`, `email` (or `null`), `governorateId`, `area`, `language` (`en`\|`ar`). Unknown keys are rejected | updated user. Errors: `ERR_EMAIL_INVALID`, `ERR_EMAIL_EXISTS` (409), `ERR_GOVERNORATE_INVALID`, `ERR_LANGUAGE_INVALID` |
| `POST /users/me/change-password` | `{ currentPassword, newPassword }` | 204. Revokes all refresh tokens. `401 ERR_INVALID_CREDENTIALS`, `422 ERR_PASSWORD_WEAK` |
| `DELETE /users/me` | none | 204. Anonymises the account (`name` = "Deleted user"), withdraws open listings, cancels open requests, revokes sessions |
| `GET /users/me/notification-preferences` | none | `{ "push": true, "sms": true, "email": false }` |
| `PUT /users/me/notification-preferences` | any of `push`, `sms`, `email` (booleans) | the merged preferences |

## 6. Listings

### Listing object

```jsonc
{
  "id": "uuid", "catalogId": "c1",
  "nameEn": "Panadol", "nameAr": "بنادول", "activeIngredient": "Paracetamol", "strength": "500 mg",
  "dosageForm": "tablet",
  "quantity": 20,                 // search/detail for non-owners: quantity STILL AVAILABLE. For the owner: total
  "expiryDate": "2027-10-01", "batchNo": "B1234",
  "storageCondition": "room_temp", "packStatus": "sealed_original",
  "governorateId": 1, "area": "Nasr City",
  "distanceKm": 2.5,              // null when no reference point. Rounded to 0.5 km
  "rxRequired": false,
  "status": "APPROVED",
  "reviewNote": null,             // only filled for the owner
  "images": ["http://host/files/<uuid>.jpg"],
  "partner": { /* partner object, section 4 */ },
  "mine": false,
  "createdAt": "..."
}
```

`GET /listings/mine` adds `pendingRequests` (number of `SUBMITTED` requests). The reviewer queue adds `donorId`, `slaDeadline`, `slaBreached`.
The listing **never** contains donor identity, exact address or exact coordinates.

### `GET /listings/search` (optional auth)

| Query | Meaning |
|---|---|
| `q` | Fuzzy match on English name, Arabic name, active ingredient |
| `governorateId` | Filter by governorate. Also the reference point for distance when no `lat/lng` |
| `lat`, `lng` | Reference point for distance. If missing: the chosen governorate centre, else the logged-in user's governorate centre |
| `radiusKm` | 1-50. Drops listings farther away |
| `minValidityDays` | Raise the minimum remaining shelf life (cannot go below the admin parameter, default 90) |
| `dosageForm` | `tablet\|capsule\|syrup\|injection\|cream\|drops\|inhaler` |
| `sort` | `distance` (default, then soonest expiry) or `expiry` |

Only `APPROVED` listings with stock left and enough shelf life are returned. A logged-in user's own listings are excluded.

### `POST /listings` (MEMBER, multipart, 201)

| Field | Required | Notes |
|---|---|---|
| `catalogId` **or** `nameEn`, `nameAr`, `activeIngredient`, `strength`, `dosageForm` | yes | A catalogue id fills the identity fields. Explicit fields override it |
| `quantity` | yes | 1-10000 |
| `expiryDate` | yes | `YYYY-MM-DD`, a real date, at least `minValidityDays` (90) from today |
| `storageCondition` | yes | `room_temp\|cool_dry\|protected_light` |
| `packStatus` | yes | `sealed_original\|sealed_blister` (opened packs cannot be donated) |
| `governorateId`, `area`, `partnerId` | yes | `area` is free text (2-100). Partner must be active |
| `declaration` | yes | Must be `true` (donor declaration, timestamp stored) |
| `batchNo`, `lat`, `lng`, `rxRequired` | no | Coordinates are rounded to ~1 km before storing. `rxRequired` defaults to the catalogue value |
| `photoTypes` | no | Comma separated `FRONT,EXPIRY,SEAL,OTHER`, same order as `images` |
| `images` | file(s) | 2-5 files, JPEG/PNG/HEIC, 5 MB each |

- With 2-5 images the listing is created and submitted: status `PENDING_REVIEW`.
- With no images it stays `DRAFT`. Add photos with `POST /listings/:id/images`. The second photo submits it.
- Photos are re-encoded (EXIF and GPS removed, max 1600 px).
- Errors: `ERR_VALIDATION`, `ERR_FIELD_REQUIRED`, `ERR_CATALOG_INVALID`, `ERR_DOSAGE_FORM_INVALID`, `ERR_STORAGE_INVALID`, `ERR_PACK_STATUS_INVALID`, `ERR_DECLARATION_REQUIRED`, `ERR_EXPIRY_INVALID`, `ERR_EXPIRY_TOO_SOON` (details `minValidityDays`), `ERR_RESTRICTED_MEDICINE`, `ERR_GOVERNORATE_INVALID`, `ERR_PARTNER_INVALID`, `ERR_PHOTO_COUNT`, `ERR_PHOTO_TOO_LARGE`, `ERR_IMAGE_INVALID`.

### Other listing calls

| Call | Details |
|---|---|
| `GET /listings/:id` | Visible if `APPROVED`, or you are the owner, reviewer or admin. Otherwise `404 ERR_NOT_FOUND` |
| `POST /listings/:id/images` | Owner only, status `DRAFT\|PENDING_REVIEW\|INFO_REQUESTED`, max 5 photos in total. Supports `replace=true` (replaces all photos with 2–5 new uploads) or `removeImages` (removes listed filenames/IDs while adding new photos), deleting old files after commit. Else `409 ERR_LISTING_LOCKED`. Returns 201 + listing |
| `PATCH /listings/:id` `{quantity?, batchNo?}` | Owner. Allowed in `DRAFT, PENDING_REVIEW, INFO_REQUESTED, APPROVED`. Quantity cannot go below what is already reserved (`ERR_QUANTITY`). Else `409 ERR_LISTING_LOCKED` |
| `PATCH /listings/:id` `{status:"WITHDRAWN"}` | Owner. Allowed in `DRAFT, PENDING_REVIEW, INFO_REQUESTED, APPROVED, RESERVED`. **Cancels all open requests** on it and notifies the seekers |
| `PATCH /listings/:id` `{resubmit:true}` | Owner, only from `INFO_REQUESTED`, goes back to `PENDING_REVIEW` |

Someone else's listing: `403 ERR_FORBIDDEN`.

### Listing status machine

```mermaid
stateDiagram-v2
    [*] --> DRAFT: created without photos
    [*] --> PENDING_REVIEW: created with 2-5 photos
    DRAFT --> PENDING_REVIEW: 2nd photo uploaded
    PENDING_REVIEW --> APPROVED: reviewer approves
    PENDING_REVIEW --> REJECTED: reviewer rejects
    PENDING_REVIEW --> INFO_REQUESTED: reviewer asks for info
    INFO_REQUESTED --> PENDING_REVIEW: donor resubmits
    APPROVED --> RESERVED: all stock promised
    RESERVED --> APPROVED: request cancelled / stock back
    RESERVED --> RECEIVED_BY_PARTNER: partner received and inspected
    RECEIVED_BY_PARTNER --> COMPLETED: seeker collected
    APPROVED --> WITHDRAWN: donor withdraws
    RESERVED --> WITHDRAWN: donor withdraws
    APPROVED --> UNPUBLISHED: shelf life below minimum (job)
    RESERVED --> REJECTED: partner inspection rejected
```

After `APPROVED`, the status is **derived from the requests** (`refreshListingStatus` in `services/shared.js`): quantity left means `APPROVED`; nothing left means `RESERVED`, `RECEIVED_BY_PARTNER` or `COMPLETED` depending on the requests.
`EXPIRED` exists in the enum and schema but no code path sets it yet.

## 7. Requests

### Request object

```jsonc
{
  "id": "uuid", "listingId": "uuid", "quantity": 10,
  "partnerId": "p1", "partner": { /* partner object */ },
  "status": "READY_FOR_COLLECTION",
  "createdAt": "...", "respondBy": "...",      // respondBy = createdAt + 48 h
  "incoming": false,                            // true when the viewer is the donor
  "otherParty": "Donor",                        // seeker sees "Donor"; donor sees "Seeker #4821"
  "code": "PL4N8R", "codeKind": "COLLECT",      // see below. null otherwise
  "qr": "PILLPAL|COLLECT|<requestId>|PL4N8R|<hmac16>",
  "codeExpiresAt": "...",
  "hasPrescription": false,
  "cancelReason": null,
  "listing": { "id", "nameEn", "nameAr", "strength", "dosageForm", "expiryDate", "rxRequired", "area", "governorateId" }
}
```

**Who sees which code:** the donor gets the drop-off code (`codeKind: "DROP"`) only while the request is `AWAITING_DROPOFF`. The seeker gets the collection code (`"COLLECT"`) only while it is `READY_FOR_COLLECTION`. Every other time `code`, `codeKind`, `qr` are `null`.
Codes are 6 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (no 0/O/1/I), single use, valid `codeValidityDays` (7). The QR text is the code plus an HMAC signature.

### `POST /requests` (MEMBER, multipart, 201)

Fields: `listingId`, `quantity`, `partnerId`, optional file `prescription` (JPEG/PNG/HEIC, 5 MB).

Checks, in order: listing is `APPROVED` (else `404 ERR_NOT_FOUND`), not your own (`403 ERR_OWN_LISTING`), partner active (`422 ERR_PARTNER_INVALID`), active requests below the limit (`409 ERR_REQUEST_LIMIT`, details `max`), no duplicate active request for the same listing (`409 ERR_DUPLICATE_REQUEST`), prescription present when `rxRequired` (`422 ERR_RX_REQUIRED`), quantity within what is left (`422 ERR_QUANTITY`, details `available`).
Active = `SUBMITTED, ACCEPTED, AWAITING_DROPOFF, READY_FOR_COLLECTION`. Limit default 3 (`maxActiveRequests`).
The prescription is stored privately and only kept when the medicine needs one.

### Other request calls

| Call | Details |
|---|---|
| `GET /requests?role=seeker` (default) | Requests I made, newest first |
| `GET /requests?role=donor` | Requests on my listings, newest first |
| `GET /requests/:id` | Seeker, the listing's donor, reviewer/admin, or partner staff of that partner. Anyone else gets **404** (not 403) so ids cannot be probed |
| `GET /requests/:id/prescription` | Same visibility. Returns the image. Each read is written to the audit log. `404` when none |
| `PATCH /requests/:id` `{action:"ACCEPT"}` | Donor only. From `SUBMITTED`. Creates the two codes, status `AWAITING_DROPOFF`. Errors: `ERR_REQUEST_STATE`, `ERR_REQUEST_EXPIRED` (window passed), `ERR_LISTING_UNAVAILABLE`, `ERR_INSUFFICIENT_STOCK` (details `available`) |
| `PATCH /requests/:id` `{action:"DECLINE"}` | Donor only. From `SUBMITTED` |
| `PATCH /requests/:id` `{action:"CANCEL", reason?}` | Seeker only. From `SUBMITTED, ACCEPTED, AWAITING_DROPOFF`. `reason` is one of `reason_changed_mind`, `reason_found_other`, `reason_cant_reach`, `reason_other` |

A donor trying `CANCEL` or a seeker trying `ACCEPT/DECLINE` gets `403 ERR_FORBIDDEN`. A stranger gets `404`.

### Request status machine

```mermaid
stateDiagram-v2
    [*] --> SUBMITTED: seeker requests
    SUBMITTED --> AWAITING_DROPOFF: donor accepts (codes created)
    SUBMITTED --> DECLINED: donor declines
    SUBMITTED --> EXPIRED: 48 h without answer (job)
    SUBMITTED --> CANCELLED: seeker cancels / listing withdrawn / unpublished
    AWAITING_DROPOFF --> READY_FOR_COLLECTION: partner receives, inspection ACCEPTED
    AWAITING_DROPOFF --> REJECTED_AT_INSPECTION: partner rejects
    AWAITING_DROPOFF --> EXPIRED: drop-off code unused for 7 days (job)
    AWAITING_DROPOFF --> CANCELLED: seeker cancels
    READY_FOR_COLLECTION --> COMPLETED: partner releases to seeker
```

`ACCEPTED` exists in the enum and is treated as "reserved", but `ACCEPT` moves straight to `AWAITING_DROPOFF`.

## 8. Notifications, reports, devices

```jsonc
// GET /notifications?unread=true   (newest first, max 100)
[{ "id": "uuid", "en": "...", "ar": "...", "template": "request_received", "mandatory": false, "read": false, "createdAt": "..." }]
```

- `PATCH /notifications/:id/read` returns the notification. Someone else's: `404`.
- `POST /notifications/read-all` returns 204.
- `POST /reports` `{ targetType: "LISTING"|"USER"|"REQUEST", targetId, category, description }` (description 5-1000 chars) returns `201 {id, status:"OPEN"}`. Unknown target: `404`.
- `POST /devices` `{ fcmToken, platform: "android"|"ios"|"web" }` returns 204 and upserts the token. **Push is not sent yet**, tokens are only stored.
- Mandatory notifications (safety reminders) ignore the user's channel preferences.

## 9. Reviewer (REVIEWER, ADMIN)

- `GET /reviews/queue` returns `PENDING_REVIEW` listings, oldest first, with `donorId`, `slaDeadline`, `slaBreached` (`reviewSlaHours`, default 24).
- `PATCH /reviews/:listingId` body:

```json
{ "decision": "APPROVE", "checklist": { "medicineIdentity": true, "expiry": true, "packagingIntegrity": true, "storage": true, "notRestricted": true } }
{ "decision": "REJECT", "note": "Photo is blurry" }
{ "decision": "REQUEST_INFO", "note": "Please upload the batch number" }
```

`APPROVE` needs all five checklist keys `true` (`422 ERR_CHECKLIST_INCOMPLETE`, details `missing`) and revalidates minimum remaining validity (`ERR_EXPIRY_TOO_SOON`), restricted terms (`ERR_RESTRICTED_MEDICINE`), active partner (`ERR_PARTNER_INVALID`), and photo count (`ERR_PHOTO_COUNT`). `REJECT` and `REQUEST_INFO` need a `note` (`422 ERR_NOTE_REQUIRED`). Not pending: `409 ERR_LISTING_STATE`. Reviewing your own listing: `403 ERR_OWN_LISTING`. Returns the listing. **Approval is the only way a listing becomes visible.**

## 10. Partner staff (PARTNER_STAFF, ADMIN)

Staff only act on handovers of **their own partner** (`user.partnerId`), else `403 ERR_WRONG_PARTNER`. `ADMIN` can act on any partner.

| Call | Body | Result |
|---|---|---|
| `GET /handovers/worklist` | none | Summaries of requests `AWAITING_DROPOFF` or `READY_FOR_COLLECTION` at this partner, plus `partnerId`, `codesExpireAt`, `needsDisposition` |
| `POST /handovers/drop/preview` | `{ code }` or `{ qr }` | What the donor is dropping off (summary) |
| `POST /handovers/collect/preview` | `{ code }` or `{ qr }` | What the seeker is collecting (summary) |
| `POST /handovers/receive` | `{ code\|qr, result: "ACCEPTED"\|"REJECTED", checklist?, note? }` | `{ requestId, status }` |
| `POST /handovers/release` | `{ code\|qr }` | `{ requestId, status: "COMPLETED" }` |

Summary: `{ requestId, status, quantity, listing: {id, nameEn, nameAr, strength, dosageForm, expiryDate, batchNo}, rxRequired, prescriptionOnFile }`.

- `receive` with `ACCEPTED` needs the inspection checklist `packagingIntact, expiryVerified, sealIntact, matchesListing` all `true` (`ERR_CHECKLIST_INCOMPLETE`). Result: `READY_FOR_COLLECTION`, seeker notified.
- `receive` with `REJECTED` needs a `note` (`ERR_NOTE_REQUIRED`). Result: request `REJECTED_AT_INSPECTION`, the **listing becomes `REJECTED`**, unreceived open requests (`SUBMITTED`, `ACCEPTED`, `AWAITING_DROPOFF`) on it are cancelled, and both parties are notified. Requests already in `READY_FOR_COLLECTION` remain valid for pickup.
- Code errors: `404 ERR_CODE_INVALID`, `422 ERR_CODE_WRONG_KIND` (drop code used for collect, or the reverse), `422 ERR_QR_INVALID` (bad signature), `409 ERR_CODE_USED`, `409 ERR_CODE_EXPIRED`, `409 ERR_REQUEST_STATE`.
- Codes are upper-cased and trimmed before lookup.

## 11. Admin

| Call | Body / result |
|---|---|
| `GET /admin/dashboard` | `{ users, listingsByStatus: {status: n}, requestsByStatus: {status: n}, openReports, completedHandovers }` (`users` = active accounts) |
| `GET /admin/params` | `{ minValidityDays: 90, reviewSlaHours: 24, donorResponseHours: 48, holdingDays: 7, maxActiveRequests: 3, codeValidityDays: 7 }` |
| `PUT /admin/params` | Any subset. Integers within limits: `minValidityDays` 1-730, `reviewSlaHours` 1-240, `donorResponseHours` 1-240, `holdingDays` 1-60, `maxActiveRequests` 1-20, `codeValidityDays` 1-60. `ERR_PARAM_UNKNOWN` / `ERR_PARAM_RANGE` (422). Effective immediately, audited with before/after |
| `GET /admin/restricted` | `["term", ...]` |
| `POST /admin/restricted` | `{ "term": "tramadol" }` returns 201 + full list. Stored lower-case. Matched as a substring of English name, Arabic name or active ingredient |
| `DELETE /admin/restricted/:term` | Returns the list. `404` if absent. (URL-encode Arabic terms) |
| `GET /admin/partners` | Partners including `licenseNo`, `licenseExpiry`, `status` |
| `GET /admin/reports` | Raw report records, newest first |
| `POST /admin/jobs/expiry` | Runs the expiry job now: `{ requestsExpired, listingsUnpublished, codesExpired, flaggedForDisposition }` |
| `GET /admin/audit?limit=&action=&objectId=` | ADMIN or AUDITOR. Newest first, `limit` 1-500 (default 100). Records: `{id, actorId, role, action, objectType, objectId, ip, details, createdAt}` |

New parameter values only affect new actions (for example `donorResponseHours` applies to requests created afterwards).

## 12. Demo endpoint

`POST /demo/advance` (MEMBER, 204) exists only when `ENABLE_DEMO=true` (default off in production). It plays reviewer and partner for the caller's own data (approves pending listings, accepts/receives/releases the caller's requests) so the app can be demoed without the web portals. **Never enable in production.**

## 13. Error code table

| HTTP | Code | When |
|---|---|---|
| 400 | `ERR_VALIDATION` | Body or query failed validation (`details` lists fields) |
| 400 | `ERR_BAD_JSON` | Body is not valid JSON |
| 400 | `ERR_OTP_INVALID` | Wrong or missing code (`details.attemptsLeft`) |
| 400 | `ERR_OTP_EXPIRED` | Code older than 5 min |
| 401 | `ERR_UNAUTHORIZED` | No `Bearer` token on a protected route |
| 401 | `ERR_TOKEN_INVALID` | Token expired, forged, or the user is no longer active |
| 401 | `ERR_REFRESH_INVALID` | Refresh token unknown, used, expired |
| 401 | `ERR_INVALID_CREDENTIALS` | Wrong login or wrong current password |
| 403 | `ERR_FORBIDDEN` | Role not allowed, or not the owner |
| 403 | `ERR_ACCOUNT_BLOCKED` | Blocked account tried to log in |
| 403 | `ERR_OWN_LISTING` | Requesting or reviewing your own listing |
| 403 | `ERR_WRONG_PARTNER` | Staff scanned another partner's code |
| 404 | `ERR_NOT_FOUND` | Missing, or hidden from you on purpose |
| 404 | `ERR_CODE_INVALID` | Handover code does not exist |
| 409 | `ERR_MOBILE_EXISTS` / `ERR_EMAIL_EXISTS` | Already registered |
| 409 | `ERR_REQUEST_LIMIT` | Too many active requests (`details.max`) |
| 409 | `ERR_DUPLICATE_REQUEST` | Active request for this listing already exists |
| 409 | `ERR_REQUEST_STATE` | Action not allowed in the current request status |
| 409 | `ERR_REQUEST_EXPIRED` | Donor answered after the 48 h window |
| 409 | `ERR_INSUFFICIENT_STOCK` | Stock changed since the request (`details.available`) |
| 409 | `ERR_LISTING_UNAVAILABLE` | Listing is no longer `APPROVED` |
| 409 | `ERR_LISTING_LOCKED` | Listing can no longer be edited, withdrawn or given photos |
| 409 | `ERR_LISTING_STATE` | Listing is not waiting for review |
| 409 | `ERR_CODE_USED` / `ERR_CODE_EXPIRED` | Handover code already used, or older than 7 days |
| 413 | `ERR_TOO_LARGE` | JSON body over 100 kb |
| 422 | `ERR_PASSWORD_WEAK`, `ERR_MOBILE_INVALID`, `ERR_EMAIL_INVALID`, `ERR_LANGUAGE_INVALID`, `ERR_POLICY_REQUIRED` | Account field rules |
| 422 | `ERR_GOVERNORATE_INVALID`, `ERR_PARTNER_INVALID`, `ERR_CATALOG_INVALID` | Unknown or inactive reference id |
| 422 | `ERR_FIELD_REQUIRED`, `ERR_DOSAGE_FORM_INVALID`, `ERR_STORAGE_INVALID`, `ERR_PACK_STATUS_INVALID`, `ERR_DECLARATION_REQUIRED` | Listing fields |
| 422 | `ERR_EXPIRY_INVALID`, `ERR_EXPIRY_TOO_SOON` | Expiry date rules (`details.minValidityDays`) |
| 422 | `ERR_RESTRICTED_MEDICINE` | On the restricted list |
| 422 | `ERR_PHOTO_COUNT`, `ERR_PHOTO_TOO_LARGE`, `ERR_IMAGE_INVALID` | Photo rules |
| 422 | `ERR_RX_REQUIRED` | Prescription missing |
| 422 | `ERR_QUANTITY` | Quantity out of range (`details.available` on requests) |
| 422 | `ERR_CHECKLIST_INCOMPLETE` | Review or inspection checklist (`details.missing`) |
| 422 | `ERR_NOTE_REQUIRED` | Reject / request-info needs a note |
| 422 | `ERR_QR_INVALID`, `ERR_CODE_WRONG_KIND` | QR signature bad, or code used in the wrong step |
| 422 | `ERR_PARAM_UNKNOWN`, `ERR_PARAM_RANGE` | Admin parameters |
| 429 | `ERR_RATE_LIMIT` | Auth rate limit |
| 429 | `ERR_OTP_RESEND_WAIT` | Resend before 60 s (`details.retryAfterSec`) |
| 429 | `ERR_OTP_ATTEMPTS` | 3 wrong codes |
| 500 | `ERR_INTERNAL` | Unexpected. Stack goes to the server log only |

Upload errors from the multipart parser are mapped to `422 ERR_PHOTO_TOO_LARGE` (file over 5 MB) or `422 ERR_PHOTO_COUNT` (too many files). Unsupported MIME types return `422 ERR_IMAGE_INVALID`.
Unknown routes return `404 ERR_NOT_FOUND`.

## 14. Mobile Connection & Integration Examples

### Client Base URLs (`API_URL` / `PUBLIC_BASE_URL`)

| Target | Mobile `API_URL` | Backend `PUBLIC_BASE_URL` |
|---|---|---|
| Flutter Web / Desktop | `http://localhost:3000` | `http://localhost:3000` |
| Android Emulator | `http://10.0.2.2:3000` | `http://10.0.2.2:3000` |
| iOS Simulator | `http://localhost:3000` | `http://localhost:3000` |
| Physical Mobile Device (LAN) | `http://<PC_LAN_IP>:3000` | `http://<PC_LAN_IP>:3000` |
| Production | `https://api.pillpal.example` | `https://api.pillpal.example` |

### Role & Permission Summary

| Role | Allowed Capabilities |
|---|---|
| `MEMBER` | Unified donor & seeker account: create/edit/withdraw listings, search, create/cancel/accept/decline requests, read party prescriptions, notifications, devices, reports |
| `REVIEWER` | `GET /reviews/queue`, `PATCH /reviews/:listingId`, view listing/request/prescription |
| `PARTNER_STAFF` | `GET /handovers/worklist`, `drop/preview`, `collect/preview`, `receive`, `release`, view partner requests/prescriptions |
| `ADMIN` | All `/admin/*`, `/reviews/*`, `/handovers/*` across any partner; cannot donate/request on `MEMBER`-only endpoints |
| `AUDITOR` | Read-only `GET /admin/audit` + general profile/notification endpoints |

### Workflow Examples (`curl`)

```bash
# 1. Register + Verify OTP
curl -s -X POST http://localhost:3000/api/v1/auth/register -H "Content-Type: application/json" \
  -d '{"name":"Sara Ali","mobile":"01012345678","password":"Password1","governorateId":1,"acceptedPolicyVersion":"2026-12-v1"}'
curl -s -X POST http://localhost:3000/api/v1/auth/verify-otp -H "Content-Type: application/json" \
  -d '{"mobile":"01012345678","code":"123456"}'

# 2. Refresh Token Rotation (serialize concurrent 401 refreshes on mobile)
curl -s -X POST http://localhost:3000/api/v1/auth/refresh -H "Content-Type: application/json" \
  -d '{"refreshToken":"<REFRESH_TOKEN>"}'

# 3. Multipart Listing Upload (2-5 JPEG/PNG/HEIC photos)
curl -s -X POST http://localhost:3000/api/v1/listings -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -F "catalogId=c1" -F "quantity=10" -F "expiryDate=2027-12-31" \
  -F "storageCondition=room_temp" -F "packStatus=sealed_original" \
  -F "governorateId=1" -F "area=Nasr City" -F "partnerId=p1" -F "declaration=true" \
  -F "images=@front.jpg" -F "images=@expiry.jpg"

# 4. Multipart Request with Private Prescription
curl -s -X POST http://localhost:3000/api/v1/requests -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -F "listingId=<LISTING_ID>" -F "quantity=2" -F "partnerId=p1" -F "prescription=@rx.jpg"
```
